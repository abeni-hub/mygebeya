from datetime import date, datetime, time, timedelta
from decimal import Decimal
from unittest.mock import patch

import pytest
from django.utils import timezone

from apps.accounts.models import ResellerProfile, User
from apps.audit.models import AuditLog
from apps.integrations.models import TelegramIdentity
from apps.inventory.models import BranchStock, Product, ProductOptionChoice, ProductOptionGroup, StockMovement
from apps.inventory.services import create_product
from apps.notifications.models import Notification
from apps.orders.models import Order, Reservation
from apps.orders.services import approve_reservation, request_reservation
from apps.rewards.models import PointTransaction
from apps.rewards.services import get_point_balance
from apps.sales.models import Sale
from apps.sales.services import create_in_shop_checkout, create_sale
from apps.settlements.models import WeeklyCommissionReport


def _make_completed_sale_at(
    *,
    organization,
    reseller,
    product,
    branch,
    unit_price,
    completed_local_dt: datetime,
    additional_expense: Decimal = Decimal('0.00'),
    expense_note: str = '',
    points_per_unit: int | None = None,
):
    tz = timezone.get_current_timezone()
    aware_dt = timezone.make_aware(completed_local_dt, tz) if timezone.is_naive(completed_local_dt) else completed_local_dt
    sale = create_sale(
        organization=organization,
        reseller=reseller,
        product=product,
        branch=branch,
        quantity=1,
        unit_price=Decimal(str(unit_price)),
        customer_name='Customer Test',
        customer_phone='+251911000001',
        delivery_method='pickup',
        complete_immediately=True,
        additional_expense=Decimal(str(additional_expense)),
        expense_note=expense_note,
    )
    if points_per_unit is not None:
        sale.points_per_unit = points_per_unit
        sale.points_earned = points_per_unit * sale.quantity
        sale.save(update_fields=['points_per_unit', 'points_earned'])
    Sale.objects.filter(id=sale.id).update(completed_at=aware_dt, created_at=aware_dt)
    sale.refresh_from_db()
    return sale


@pytest.mark.django_db
def test_weekly_commission_report_cutoff_exact_format_and_bonus_rules(
    api_client, org, owner_user, stock_operator, reseller_one, reseller_two, branches
):
    branch = branches['main']
    org_settings = org.settings
    org_settings.weekly_bonus_points = 5
    org_settings.weekly_bonus_min_points = 10
    org_settings.save(update_fields=['weekly_bonus_points', 'weekly_bonus_min_points'])

    p_watch, _ = create_product(
        organization=org,
        user=owner_user,
        name='TK 800 Smartwatch',
        category='Watches',
        wholesale_price=Decimal('4500.00'),
        points=3,
        branch=branch,
        initial_quantity=10,
    )
    p_rolex, _ = create_product(
        organization=org,
        user=owner_user,
        name='Rolex Automatic (Outsourced)',
        category='Watches',
        wholesale_price=Decimal('3400.00'),
        points=3,
        branch=branch,
        initial_quantity=10,
    )
    p_perfume, _ = create_product(
        organization=org,
        user=owner_user,
        name='Allure Perfume',
        category='Perfumes',
        wholesale_price=Decimal('3400.00'),
        points=5,
        branch=branch,
        initial_quantity=10,
    )
    p_box, _ = create_product(
        organization=org,
        user=owner_user,
        name='Green Box',
        category='Watches',
        wholesale_price=Decimal('3500.00'),
        points=4,
        branch=branch,
        initial_quantity=10,
    )

    # Reporting week: Monday June 19 2023 .. Sunday June 25 2023 (June 19 was a Monday!)
    period_start = date(2023, 6, 19)
    period_end = date(2023, 6, 25)

    _make_completed_sale_at(
        organization=org,
        reseller=reseller_one,
        product=p_watch,
        branch=branch,
        unit_price=5500,
        completed_local_dt=datetime(2023, 6, 19, 10, 0),
    )
    _make_completed_sale_at(
        organization=org,
        reseller=reseller_one,
        product=p_rolex,
        branch=branch,
        unit_price=5500,
        completed_local_dt=datetime(2023, 6, 20, 14, 0),
    )
    _make_completed_sale_at(
        organization=org,
        reseller=reseller_one,
        product=p_perfume,
        branch=branch,
        unit_price=5500,
        completed_local_dt=datetime(2023, 6, 21, 16, 0),
    )
    _make_completed_sale_at(
        organization=org,
        reseller=reseller_one,
        product=p_box,
        branch=branch,
        unit_price=5000,
        additional_expense=Decimal('150.00'),
        expense_note='Gift delivery deduction',
        completed_local_dt=datetime(2023, 6, 22, 18, 0),
    )
    # CRITICAL boundary check: Monday 00:05 AM local time MUST NOT enter June 19-25 report
    monday_sale = _make_completed_sale_at(
        organization=org,
        reseller=reseller_one,
        product=p_watch,
        branch=branch,
        unit_price=6000,
        completed_local_dt=datetime(2023, 6, 26, 0, 5),
    )

    # Save reseller bank details via /auth/me/
    api_client.force_authenticate(user=reseller_one)
    me_patch = api_client.patch(
        '/api/v1/auth/me/',
        {
            'bank_name': 'CBE',
            'bank_account_number': '1000123456789',
            'bank_account_name': 'Selam Bekele',
        },
        format='json',
    )
    assert me_patch.status_code == 200
    assert me_patch.data['reseller_profile']['bank_account_number'] == '1000123456789'

    # Privacy check: reseller_two cannot list /users/, and non-owner staff cannot see reseller bank info
    api_client.force_authenticate(user=reseller_two)
    assert api_client.get('/api/v1/users/').status_code == 403

    api_client.force_authenticate(user=stock_operator)
    staff_users = api_client.get('/api/v1/users/?role=reseller')
    assert staff_users.status_code == 200
    r1_staff_view = next(r for r in staff_users.data['results'] if r['id'] == str(reseller_one.id))
    assert 'bank_account_number' not in r1_staff_view['reseller_profile']
    assert 'bank_account_name' not in r1_staff_view['reseller_profile']

    # Owner CAN see reseller bank details for payout
    api_client.force_authenticate(user=owner_user)
    owner_users = api_client.get('/api/v1/users/?role=reseller')
    assert owner_users.status_code == 200
    r1_owner_view = next(r for r in owner_users.data['results'] if r['id'] == str(reseller_one.id))
    assert r1_owner_view['reseller_profile']['bank_account_number'] == '1000123456789'

    # Change product wholesale price AFTER the sales occurred -> old commission MUST remain preserved!
    p_watch.wholesale_price = Decimal('4900.00')
    p_watch.points = 10
    p_watch.save(update_fields=['wholesale_price', 'points'])

    api_client.force_authenticate(user=reseller_one)
    gen_res = api_client.post(
        '/api/v1/weekly-commission-reports/generate/',
        {'period_start': str(period_start), 'period_end': str(period_end), 'refresh': True},
        format='json',
    )
    assert gen_res.status_code == 200
    data = gen_res.data
    assert data['sales_count'] == 4
    assert Decimal(data['total_commission']) == Decimal('6550.00')
    assert data['earned_points'] == 15
    assert data['bonus_points'] == 5
    assert data['total_weekly_points'] == 20
    assert str(monday_sale.id) not in {item['sale'] for item in data['items']}

    expected_lines = [
        '😊 Monday is here, guys!',
        '💰 Payday time!',
        '',
        'Please find my weekly commission details below.',
        '',
        'June 19',
        '• TK 800 Smartwatch 5500 - 4500 = 1000',
        '',
        'June 20',
        '• Rolex Automatic (Outsourced) 5500 - 3400 = 2100',
        '',
        'June 21',
        '• Allure Perfume 5500 - 3400 = 2100',
        '',
        'June 22',
        '• Green Box 5000 - 3500 - 150 = 1350',
        '',
        'Total: 1000 + 2100 + 2100 + 1350 = 6550',
        '',
        'Points: 3 + 3 + 5 + 4 = 15 Points',
        'Bonus: +5',
        'Total Weekly Points: 20',
        '',
        'Account Number: 1000123456789 (CBE)',
        'Full Name: Selam Bekele',
    ]
    assert data['rendered_message'] == '\n'.join(expected_lines)

    # Empty week handled gracefully (week with zero sales)
    empty_res = api_client.post(
        '/api/v1/weekly-commission-reports/generate/',
        {'period_start': '2023-05-01', 'period_end': '2023-05-07', 'refresh': True},
        format='json',
    )
    assert empty_res.status_code == 200
    assert empty_res.data['sales_count'] == 0
    assert empty_res.data['status'] == 'draft'
    assert empty_res.data['bonus_points'] == 0
    assert 'No eligible completed sales' in empty_res.data['rendered_message']

    # Reseller_two cannot read reseller_one's report
    api_client.force_authenticate(user=reseller_two)
    assert api_client.get(f"/api/v1/weekly-commission-reports/{data['id']}/").status_code == 404


@pytest.mark.django_db
def test_weekly_report_telegram_submissions_failures_duplicates_revisions_and_reconciliation(
    api_client, settings, org, owner_user, reseller_one, branches
):
    settings.TELEGRAM_BOT_TOKEN = '999:TEST_TOKEN'
    settings.TELEGRAM_BOT_USERNAME = 'MyGebeyaBot'
    org.settings.telegram_owner_group_id = '-1001234567890'
    org.settings.save(update_fields=['telegram_owner_group_id'])

    prod, _ = create_product(
        organization=org,
        user=owner_user,
        name='Allure Perfume',
        category='Perfumes',
        wholesale_price=Decimal('3400.00'),
        points=5,
        branch=branches['main'],
        initial_quantity=10,
    )
    _make_completed_sale_at(
        organization=org,
        reseller=reseller_one,
        product=prod,
        branch=branches['main'],
        unit_price=5500,
        completed_local_dt=datetime(2023, 7, 4, 15, 0),
    )

    api_client.force_authenticate(user=reseller_one)
    gen = api_client.post(
        '/api/v1/weekly-commission-reports/generate/',
        {'period_start': '2023-07-03', 'period_end': '2023-07-09', 'refresh': True},
        format='json',
    )
    report_id = gen.data['id']

    # 1. Failed private submission when owner hasn't linked / started the bot -> persists FAILED + 502
    fail_priv = api_client.post(
        f'/api/v1/weekly-commission-reports/{report_id}/submit/',
        {'destination': 'owner-private'},
        format='json',
    )
    assert fail_priv.status_code == 502
    assert 'start' in fail_priv.data['detail'].lower()
    report_obj = WeeklyCommissionReport.objects.get(id=report_id)
    assert report_obj.status == WeeklyCommissionReport.Status.FAILED
    assert report_obj.delivery_error

    # 2. Failed group delivery when bot lacks permission -> persists FAILED
    with patch(
        'apps.settlements.commission_reports.inspect_telegram_chat_permissions',
        return_value={'ok': False, 'can_send_messages': False, 'detail': 'Bot is restricted from sending messages.'},
    ):
        fail_grp = api_client.post(
            f'/api/v1/weekly-commission-reports/{report_id}/submit/',
            {'destination': 'owner-group'},
            format='json',
        )
        assert fail_grp.status_code == 502
        assert 'restricted' in fail_grp.data['detail'].lower()

    # 3. Successful group submission -> SENT + duplicate send blocked (409)
    with patch(
        'apps.settlements.commission_reports.inspect_telegram_chat_permissions',
        return_value={'ok': True, 'can_send_messages': True, 'chat_title': 'Aurora Owners'},
    ), patch(
        'apps.settlements.commission_reports.send_telegram_message_detailed',
        return_value={'ok': True, 'status_code': 200, 'message_id': 77, 'error': ''},
    ):
        ok_grp = api_client.post(
            f'/api/v1/weekly-commission-reports/{report_id}/submit/',
            {'destination': 'owner-group'},
            format='json',
        )
        assert ok_grp.status_code == 200
        assert ok_grp.data['status'] == 'sent'
        assert ok_grp.data['delivery_result']['owner_group']['message_id'] == 77

    dup = api_client.post(
        f'/api/v1/weekly-commission-reports/{report_id}/submit/',
        {'destination': 'owner-group'},
        format='json',
    )
    assert dup.status_code == 409

    # 4. Private submission works once owner links Telegram account (new week)
    TelegramIdentity.objects.create(
        user=owner_user,
        telegram_user_id=555000111,
        username='kidusowner',
        notifications_enabled=True,
    )
    _make_completed_sale_at(
        organization=org,
        reseller=reseller_one,
        product=prod,
        branch=branches['main'],
        unit_price=5000,
        completed_local_dt=datetime(2023, 7, 11, 11, 0),
    )
    gen2 = api_client.post(
        '/api/v1/weekly-commission-reports/generate/',
        {'period_start': '2023-07-10', 'period_end': '2023-07-16', 'refresh': True},
        format='json',
    )
    with patch(
        'apps.settlements.commission_reports.send_telegram_message_detailed',
        return_value={'ok': True, 'status_code': 200, 'message_id': 88, 'error': ''},
    ):
        ok_priv = api_client.post(
            f"/api/v1/weekly-commission-reports/{gen2.data['id']}/submit/",
            {'destination': 'owner-private'},
            format='json',
        )
        assert ok_priv.status_code == 200
        assert ok_priv.data['status'] == 'sent'

    # 5. Historical report MUST NOT mutate silently when a backdated sale is added; live reconciliation detects drift
    _make_completed_sale_at(
        organization=org,
        reseller=reseller_one,
        product=prod,
        branch=branches['main'],
        unit_price=5200,
        completed_local_dt=datetime(2023, 7, 5, 12, 0),
    )
    old_snapshot = WeeklyCommissionReport.objects.get(id=report_id)
    assert old_snapshot.sales_count == 1
    assert old_snapshot.total_commission == Decimal('2100.00')

    api_client.force_authenticate(user=owner_user)
    owner_view = api_client.get(f'/api/v1/weekly-commission-reports/{report_id}/')
    assert owner_view.data['live_comparison']['has_drift'] is True
    assert owner_view.data['live_comparison']['live_sales_count'] == 2
    assert Decimal(owner_view.data['live_comparison']['live_total_commission']) == Decimal('3900.00')

    rec_res = api_client.post(
        f'/api/v1/weekly-commission-reports/{report_id}/reconcile/',
        {'reconciliation_status': 'discrepancy', 'reconciliation_notes': 'Added missed July 5 sale'},
        format='json',
    )
    assert rec_res.status_code == 200
    assert rec_res.data['reconciliation_status'] == 'discrepancy'

    rev_res = api_client.post(
        f'/api/v1/weekly-commission-reports/{report_id}/revise/',
        {'reason': 'Include July 5 in-shop attributed sale'},
        format='json',
    )
    assert rev_res.status_code == 201
    assert rev_res.data['revision_number'] == 2
    assert rev_res.data['sales_count'] == 2
    assert Decimal(rev_res.data['total_commission']) == Decimal('3900.00')

    old_snapshot.refresh_from_db()
    assert old_snapshot.is_latest is False
    assert old_snapshot.sales_count == 1  # Original frozen history preserved!

    # 6. Telegram delivery-status and verify-group permission checks
    deliv_status = api_client.get('/api/v1/integrations/telegram/delivery-status/')
    assert deliv_status.status_code == 200
    assert deliv_status.data['group_configured'] is True
    assert deliv_status.data['owner_linked'] is True

    with patch(
        'apps.integrations.views.inspect_telegram_chat_permissions',
        return_value={'ok': True, 'can_send_messages': True, 'chat_title': 'Aurora Owners', 'detail': 'Ready'},
    ):
        vg = api_client.post('/api/v1/integrations/telegram/verify-group/', {}, format='json')
        assert vg.status_code == 200
        assert vg.data['can_send_messages'] is True

    with patch(
        'apps.integrations.views.send_telegram_message_detailed',
        return_value={'ok': True, 'status_code': 200, 'message_id': 91, 'error': ''},
    ):
        vp = api_client.post('/api/v1/integrations/telegram/verify-private/', {}, format='json')
        assert vp.status_code == 200
        assert vp.data['ok'] is True
        assert vp.data['owner_private_ready'] is True

    api_client.force_authenticate(user=reseller_one)
    assert api_client.post('/api/v1/integrations/telegram/verify-group/', {}, format='json').status_code == 403
    assert api_client.post('/api/v1/integrations/telegram/verify-private/', {}, format='json').status_code == 403


@pytest.mark.django_db
def test_in_shop_assisted_multi_product_direct_shop_and_attribution_correction(
    api_client, org, owner_user, stock_operator, reseller_one, reseller_two, branches
):
    branch = branches['main']
    p_watch, _ = create_product(
        organization=org,
        user=owner_user,
        name='Seiko Presage',
        category='Watches',
        wholesale_price=Decimal('4000.00'),
        points=4,
        branch=branch,
        initial_quantity=5,
    )
    p_perfume, _ = create_product(
        organization=org,
        user=owner_user,
        name='Bleu de Chanel',
        category='Perfumes',
        wholesale_price=Decimal('3000.00'),
        points=3,
        branch=branch,
        initial_quantity=5,
    )

    # 1. Owner records multi-product In-Shop Assisted Sale attributed to reseller_one
    api_client.force_authenticate(user=owner_user)
    checkout_res = api_client.post(
        '/api/v1/sales/in-shop-checkout/',
        {
            'sales_channel': 'in-shop-assisted',
            'reseller': str(reseller_one.id),
            'branch': str(branch.id),
            'customer_name': 'Hanna Shop Visitor',
            'customer_phone': '+251911777888',
            'customer_reference': 'Originally came for Seiko via Selam, added Bleu perfume in shop',
            'delivery_method': 'pickup',
            'complete_immediately': True,
            'items': [
                {'product': str(p_watch.id), 'quantity': 1, 'unit_price': '5200.00'},
                {'product': str(p_perfume.id), 'quantity': 1, 'unit_price': '4100.00', 'additional_expense': '100.00', 'expense_note': 'Gift ribbon'},
            ],
        },
        format='json',
    )
    assert checkout_res.status_code == 201
    order_data = checkout_res.data['order']
    sales_data = checkout_res.data['sales']
    assert order_data['sales_channel'] == 'in-shop-assisted'
    assert str(order_data['reseller']) == str(reseller_one.id)
    assert str(order_data['assisted_by']) == str(owner_user.id)
    assert len(sales_data) == 2

    # Reseller_one receives total commission 1200 + (1100 - 100) = 2200 & 7 points
    assert Decimal(sales_data[0]['reseller_earning']) == Decimal('1200.00')
    assert Decimal(sales_data[1]['reseller_earning']) == Decimal('1000.00')
    assert get_point_balance(reseller_one) == 7

    # Reseller_one sees both items in sales history & received notification
    api_client.force_authenticate(user=reseller_one)
    my_sales = api_client.get('/api/v1/sales/')
    assert my_sales.status_code == 200
    assert my_sales.data['count'] == 2
    assert Notification.objects.filter(reseller=reseller_one, title__icontains='In-shop').exists()

    # 2. Direct Shop Sale MUST NOT be attributed to any reseller or earn commission/points
    api_client.force_authenticate(user=stock_operator)
    direct_res = api_client.post(
        '/api/v1/sales/in-shop-checkout/',
        {
            'sales_channel': 'direct-shop',
            'branch': str(branch.id),
            'customer_name': 'Walk-in Direct',
            'delivery_method': 'pickup',
            'complete_immediately': True,
            'items': [{'product': str(p_perfume.id), 'quantity': 1, 'unit_price': '4200.00'}],
        },
        format='json',
    )
    assert direct_res.status_code == 201
    direct_sale = direct_res.data['sales'][0]
    assert direct_sale['reseller'] is None
    assert direct_sale['sales_channel'] == 'direct-shop'
    assert str(direct_sale['assisted_by']) == str(stock_operator.id)
    assert Decimal(direct_sale['reseller_earning']) == Decimal('0.00')
    assert direct_sale['points_earned'] == 0
    assert PointTransaction.objects.filter(sale_id=direct_sale['id']).count() == 0

    # Non-owner cannot correct attribution
    assert api_client.post(
        f"/api/v1/sales/{direct_sale['id']}/correct-attribution/",
        {'sales_channel': 'in-shop-assisted', 'reseller': str(reseller_two.id), 'reason': 'Test'},
        format='json',
    ).status_code == 403

    # 3. Owner corrects attribution from direct-shop -> reseller_two safely with PointTransaction adjustment & AuditLog
    api_client.force_authenticate(user=owner_user)
    corr = api_client.post(
        f"/api/v1/sales/{direct_sale['id']}/correct-attribution/",
        {
            'sales_channel': 'in-shop-assisted',
            'reseller': str(reseller_two.id),
            'reason': 'Verified walk-in customer came via Dawit referral',
        },
        format='json',
    )
    assert corr.status_code == 200
    assert str(corr.data['reseller']) == str(reseller_two.id)
    assert Decimal(corr.data['reseller_earning']) == Decimal('1200.00')
    assert corr.data['points_earned'] == 3
    assert get_point_balance(reseller_two) == 3
    assert AuditLog.objects.filter(action='sale.attribution_corrected', entity_id=direct_sale['id']).exists()

    # Reassigning to another reseller rebalances points cleanly without UniqueConstraint violation
    corr2 = api_client.post(
        f"/api/v1/sales/{direct_sale['id']}/correct-attribution/",
        {
            'sales_channel': 'in-shop-assisted',
            'reseller': str(reseller_one.id),
            'reason': 'Updated attribution after receipt check',
        },
        format='json',
    )
    assert corr2.status_code == 200
    assert get_point_balance(reseller_two) == 0
    assert get_point_balance(reseller_one) == 10

    # 4. Stock lock protection prevents selling reserved items
    bs_watch = BranchStock.objects.get(product=p_watch, branch=branch)
    # 5 - 1 sold = 4 physical left; reserve 3 -> only 1 unreserved available
    rsv = request_reservation(
        organization=org,
        reseller=reseller_one,
        product=p_watch,
        branch=branch,
        quantity=3,
    )
    approve_reservation(reservation=rsv, user=owner_user)
    assert bs_watch.available_quantity == 4  # before refresh
    bs_watch.refresh_from_db()
    assert bs_watch.available_quantity == 1

    oversell = api_client.post(
        '/api/v1/sales/in-shop-checkout/',
        {
            'sales_channel': 'in-shop-assisted',
            'reseller': str(reseller_one.id),
            'branch': str(branch.id),
            'customer_name': 'Blocked Oversell',
            'items': [
                {'product': str(p_perfume.id), 'quantity': 1, 'unit_price': '4200.00'},
                {'product': str(p_watch.id), 'quantity': 2, 'unit_price': '5200.00'},
            ],
        },
        format='json',
    )
    assert oversell.status_code == 409
    assert BranchStock.objects.get(product=p_perfume, branch=branch).available_quantity == 3  # Rolled back atomically!


@pytest.mark.django_db
def test_packaging_options_required_optional_snapshots_and_tracked_inventory(
    api_client, org, owner_user, reseller_one, branches
):
    branch = branches['main']
    watch, _ = create_product(
        organization=org,
        user=owner_user,
        name='Tissot PRX',
        category='Watches',
        wholesale_price=Decimal('6000.00'),
        points=5,
        branch=branch,
        initial_quantity=5,
    )
    perfume, _ = create_product(
        organization=org,
        user=owner_user,
        name='Oud Wood',
        category='Perfumes',
        wholesale_price=Decimal('3000.00'),
        points=3,
        branch=branch,
        initial_quantity=5,
    )
    box_sku, _ = create_product(
        organization=org,
        user=owner_user,
        name='Premium Watch Box SKU',
        category='Accessories',
        wholesale_price=Decimal('250.00'),
        points=0,
        branch=branch,
        initial_quantity=4,
    )

    api_client.force_authenticate(user=owner_user)
    watch_box_grp = api_client.post(
        '/api/v1/product-options/',
        {
            'name': 'Watch Packaging',
            'selection_mode': 'single',
            'is_required': True,
            'allow_custom_note': True,
            'categories': ['Watches'],
            'choices': [
                {'label': 'With original box', 'tracked_product': str(box_sku.id), 'tracked_quantity_per_unit': 1},
                {'label': 'Without original box'},
            ],
        },
        format='json',
    )
    assert watch_box_grp.status_code == 201
    with_box_id = watch_box_grp.data['choices'][0]['id']

    gift_grp = api_client.post(
        '/api/v1/product-options/',
        {
            'name': 'Gift Wrapping',
            'selection_mode': 'single',
            'is_required': False,
            'categories': ['Watches', 'Perfumes'],
            'choices': [
                {'label': 'Gift wrapped'},
                {'label': 'Not gift wrapped'},
            ],
        },
        format='json',
    )
    assert gift_grp.status_code == 201
    wrapped_id = gift_grp.data['choices'][0]['id']

    # Required option missing for Watch -> 400
    api_client.force_authenticate(user=reseller_one)
    missing_req = api_client.post(
        '/api/v1/sales/',
        {
            'product': str(watch.id),
            'branch': str(branch.id),
            'quantity': 1,
            'unit_price': '7500.00',
            'customer_name': 'Watch Buyer',
            'delivery_method': 'pickup',
            'complete_immediately': True,
            'selected_options': [],
        },
        format='json',
    )
    assert missing_req.status_code == 400
    assert 'watch packaging' in missing_req.data['detail'].lower()

    # Perfume skips Watch Packaging (category-scoped) and omits optional Gift Wrapping -> succeeds!
    perfume_sale = api_client.post(
        '/api/v1/sales/',
        {
            'product': str(perfume.id),
            'branch': str(branch.id),
            'quantity': 1,
            'unit_price': '4000.00',
            'customer_name': 'Perfume Buyer',
            'delivery_method': 'pickup',
            'complete_immediately': True,
            'selected_options': [],
            'packaging_notes': 'Standard bag only',
        },
        format='json',
    )
    assert perfume_sale.status_code == 201
    assert perfume_sale.data['packaging_notes'] == 'Standard bag only'

    # Watch sale with required tracked Box option + optional Gift Wrapping -> deducts tracked box SKU & saves snapshot!
    watch_sale = api_client.post(
        '/api/v1/sales/',
        {
            'product': str(watch.id),
            'branch': str(branch.id),
            'quantity': 2,
            'unit_price': '7500.00',
            'customer_name': 'VIP Watch Buyer',
            'delivery_method': 'pickup',
            'complete_immediately': True,
            'selected_options': [
                {'group_id': watch_box_grp.data['id'], 'choice_id': with_box_id},
                {'group_id': gift_grp.data['id'], 'choice_id': wrapped_id},
            ],
            'packaging_notes': 'Add warranty card inside box',
        },
        format='json',
    )
    assert watch_sale.status_code == 201
    assert len(watch_sale.data['selected_options']) == 2
    assert watch_sale.data['packaging_notes'] == 'Add warranty card inside box'

    # Tracked box stock dropped 4 -> 2!
    box_stock = BranchStock.objects.get(product=box_sku, branch=branch)
    assert box_stock.physical_quantity == 2
    assert StockMovement.objects.filter(product=box_sku, kind=StockMovement.Kind.SALE, quantity=-2).exists()

    # Modifying/deleting option group later MUST NOT alter historical sale snapshot!
    ProductOptionGroup.objects.filter(id=watch_box_grp.data['id']).delete()
    stored_sale = Sale.objects.get(id=watch_sale.data['id'])
    assert len(stored_sale.selected_options) == 2
    assert stored_sale.reseller_id == reseller_one.id
    assert {o['choice_label'] for o in stored_sale.selected_options} == {'With original box', 'Gift wrapped'}


@pytest.mark.django_db
def test_dynamic_packaging_prices_and_owner_username_redirect(
    api_client, org, owner_user, reseller_one, branches
):
    from apps.inventory.services import seed_packaging_option_templates

    branch = branches['main']
    seed_packaging_option_templates(organization=org)

    watch_grp = ProductOptionGroup.objects.get(organization=org, name='Watch Packaging')
    assert watch_grp.is_required is True
    small_box = watch_grp.choices.get(label='Small Watch Box')
    large_box = watch_grp.choices.get(label='Large Watch Box')
    no_box = watch_grp.choices.get(label='Without original box')
    assert small_box.price == Decimal('300.00')
    assert large_box.price == Decimal('450.00')
    assert no_box.price == Decimal('0.00')

    gift_grp = ProductOptionGroup.objects.get(organization=org, name='Gift Wrapping')
    gift_yes = gift_grp.choices.get(label='Gift wrapped')
    assert gift_yes.allow_custom_price is True

    watch, _ = create_product(
        organization=org,
        user=owner_user,
        name='Chronograph Watch Dynamic',
        category='Watches',
        wholesale_price=Decimal('4600.00'),
        points=3,
        branch=branch,
        initial_quantity=5,
    )

    api_client.force_authenticate(user=reseller_one)
    # Omitting required Watch Packaging must fail validation
    missing_watch_pkg = api_client.post(
        '/api/v1/sales/',
        {
            'product': str(watch.id),
            'branch': str(branch.id),
            'quantity': 1,
            'unit_price': '6600.00',
            'customer_name': 'Missing Packaging Buyer',
            'delivery_method': 'pickup',
            'complete_immediately': True,
            'selected_options': [],
        },
        format='json',
    )
    assert missing_watch_pkg.status_code == 400
    assert 'watch packaging' in missing_watch_pkg.data['detail'].lower()

    # Selecting "Without original box" (0 ETB) gives full 2,000 ETB margin
    no_box_sale = api_client.post(
        '/api/v1/sales/',
        {
            'product': str(watch.id),
            'branch': str(branch.id),
            'quantity': 1,
            'unit_price': '6600.00',
            'customer_name': 'No Box Buyer',
            'delivery_method': 'pickup',
            'complete_immediately': True,
            'selected_options': [
                {'group_id': str(watch_grp.id), 'choice_id': str(no_box.id)},
            ],
        },
        format='json',
    )
    assert no_box_sale.status_code == 201
    assert Decimal(no_box_sale.data['packaging_fee']) == Decimal('0.00')
    assert Decimal(no_box_sale.data['reseller_earning']) == Decimal('2000.00')
    assert Decimal(no_box_sale.data['owner_due']) == Decimal('4600.00')

    # Reseller sells 1 watch @ 6600 + Small Watch Box (300) + Gift Wrapped (custom 50) -> 350 box/wrap deducted from 2000 earnings = 1650
    sale_res = api_client.post(
        '/api/v1/sales/',
        {
            'product': str(watch.id),
            'branch': str(branch.id),
            'quantity': 1,
            'unit_price': '6600.00',
            'customer_name': 'Dynamic Package Buyer',
            'delivery_method': 'pickup',
            'complete_immediately': True,
            'selected_options': [
                {'group_id': str(watch_grp.id), 'choice_id': str(small_box.id)},
                {'group_id': str(gift_grp.id), 'choice_id': str(gift_yes.id), 'price': '50.00'},
            ],
            'packaging_notes': 'Small box + gift wrap',
        },
        format='json',
    )
    assert sale_res.status_code == 201
    # Total packaging deduction = 300 + 50 = 350.00 ETB; Total sale = 6600; Owner due = 4600 + 350 = 4950; Earnings = 1650
    assert Decimal(sale_res.data['packaging_fee']) == Decimal('350.00')
    assert Decimal(sale_res.data['owner_due']) == Decimal('4950.00')
    assert Decimal(sale_res.data['reseller_earning']) == Decimal('1650.00')
    assert Decimal(sale_res.data['selected_options'][0]['price']) == Decimal('300.00')
    assert Decimal(sale_res.data['selected_options'][1]['price']) == Decimal('50.00')

    # Pin the 350-ETB packaging sale inside an explicit Mon-Sun week and verify commission report & @Aben14i redirect
    monday = date(2024, 1, 1)
    sunday = date(2024, 1, 7)
    Sale.objects.filter(id=sale_res.data['id']).update(
        completed_at=timezone.make_aware(datetime(2024, 1, 3, 12, 0), timezone.get_current_timezone())
    )

    gen = api_client.post(
        '/api/v1/weekly-commission-reports/generate/',
        {'period_start': str(monday), 'period_end': str(sunday), 'refresh': True},
        format='json',
    )
    assert gen.status_code == 200
    assert Decimal(gen.data['gross_sales_total']) == Decimal('6600.00')
    assert Decimal(gen.data['wholesale_cost_total']) == Decimal('4600.00')
    assert Decimal(gen.data['deductions_total']) == Decimal('350.00')
    assert Decimal(gen.data['total_commission']) == Decimal('1650.00')
    assert '6600 - 4600 - 350 = 1650' in gen.data['rendered_message']
    assert 'Small Watch Box (300 ETB)' in gen.data['items'][0]['packaging_summary']

    deliv = api_client.get('/api/v1/integrations/telegram/delivery-status/')
    assert deliv.status_code == 200
    assert deliv.data['owner_username'] == 'Aben14i'

    from django.db import connection
    from django.test.utils import CaptureQueriesContext

    with CaptureQueriesContext(connection) as ctx:
        sub = api_client.post(
            f"/api/v1/weekly-commission-reports/{gen.data['id']}/submit/",
            {'destination': 'owner-username'},
            format='json',
        )
    assert sub.status_code == 200
    assert sub.data['status'] == 'sent'
    assert sub.data['submission_destination'] == 'owner-username'
    redir = sub.data['delivery_result']['owner_username']
    assert redir['username'] == 'Aben14i'
    assert redir['redirect_url'].startswith('https://t.me/Aben14i?text=')
    # PostgreSQL FOR UPDATE rejects LEFT OUTER JOIN on reverse OneToOne (organization__settings)
    for q in ctx.captured_queries:
        sql = q['sql']
        if 'FROM "settlements_weeklycommissionreport"' in sql:
            assert 'organizations_organizationsettings' not in sql

    # Owner can update target username via settings
    api_client.force_authenticate(user=owner_user)
    upd = api_client.patch('/api/v1/organizations/settings/', {'telegram_owner_username': '@NewOwner'}, format='json')
    assert upd.status_code == 200
    assert upd.data['telegram_owner_username'] == 'NewOwner'


@pytest.mark.django_db
def test_delivery_area_auto_fee_and_required_customer_phone(api_client, org, owner_user, reseller_one, branches):
    from apps.delivery.models import DeliveryZone

    branch = branches['main']
    zone = DeliveryZone.objects.create(
        organization=org,
        name='Bole',
        sub_city='Bole',
        estimated_fee=Decimal('150.00'),
    )
    perfume, _ = create_product(
        organization=org,
        user=owner_user,
        name='Bleu Perfume',
        category='Perfumes',
        wholesale_price=Decimal('3000.00'),
        points=2,
        branch=branch,
        initial_quantity=5,
    )

    api_client.force_authenticate(user=reseller_one)
    # Delivery sale without customer_phone must be rejected
    missing_phone = api_client.post(
        '/api/v1/sales/',
        {
            'product': str(perfume.id),
            'branch': str(branch.id),
            'quantity': 1,
            'unit_price': '4200.00',
            'customer_name': 'Kebede Tadesse',
            'customer_phone': '',
            'delivery_method': 'delivery',
            'delivery_zone': str(zone.id),
        },
        format='json',
    )
    assert missing_phone.status_code == 400

    # Delivery sale omitting delivery_fee and delivery_fee_payer uses zone.estimated_fee automatically
    ok_res = api_client.post(
        '/api/v1/sales/',
        {
            'product': str(perfume.id),
            'branch': str(branch.id),
            'quantity': 1,
            'unit_price': '4200.00',
            'customer_name': 'Kebede Tadesse',
            'customer_phone': '+251911223344',
            'delivery_method': 'delivery',
            'delivery_fee_method': 'separate',
            'delivery_zone': str(zone.id),
            'customer_address': 'Bole Michael near Edna Mall',
        },
        format='json',
    )
    assert ok_res.status_code == 201
    assert Decimal(ok_res.data['delivery_fee']) == Decimal('150.00')
    assert ok_res.data['delivery_fee_payer'] == 'customer'
    assert Decimal(ok_res.data['reseller_earning']) == Decimal('1200.00')


@pytest.mark.django_db
def test_phase1_pricing_owner_profit_stock_in_unit_sales_and_reseller_items(
    api_client, org, owner_user, reseller_one, reseller_two, branches
):
    branch = branches['main']
    api_client.force_authenticate(user=owner_user)

    # 1. Create product with buying_price, selling_price, initial stock, and primary reseller assignment
    prod_res = api_client.post(
        '/api/v1/products/',
        {
            'name': 'Omega Seamaster Gold',
            'category': 'Watches',
            'buying_price': '3200.00',
            'selling_price': '4600.00',
            'points': 4,
            'branch_id': str(branch.id),
            'initial_quantity': 3,
            'assigned_resellers': [str(reseller_one.id)],
            'is_reseller_exclusive': False,
        },
        format='json',
    )
    assert prod_res.status_code == 201
    prod_id = prod_res.data['id']
    assert Decimal(prod_res.data['buying_price']) == Decimal('3200.00')
    assert Decimal(prod_res.data['selling_price']) == Decimal('4600.00')
    assert Decimal(prod_res.data['wholesale_price']) == Decimal('4600.00')
    assert Decimal(prod_res.data['owner_profit']) == Decimal('1400.00')
    assert [str(x) for x in prod_res.data['assigned_resellers']] == [str(reseller_one.id)]
    assert prod_res.data['is_reseller_exclusive'] is False

    # Create exclusive product assigned only to reseller_one
    excl_res = api_client.post(
        '/api/v1/products/',
        {
            'name': 'Exclusive Rolex Daytona',
            'category': 'Watches',
            'buying_price': '5000.00',
            'selling_price': '7000.00',
            'points': 6,
            'branch_id': str(branch.id),
            'initial_quantity': 2,
            'assigned_resellers': [str(reseller_one.id)],
            'is_reseller_exclusive': True,
        },
        format='json',
    )
    assert excl_res.status_code == 201
    excl_id = excl_res.data['id']

    # Invalid: exclusive product with no assigned_resellers must be rejected
    bad_excl = api_client.post(
        '/api/v1/products/',
        {
            'name': 'Invalid Exclusive',
            'selling_price': '5000.00',
            'is_reseller_exclusive': True,
            'assigned_resellers': [],
        },
        format='json',
    )
    assert bad_excl.status_code == 400

    # Log additional Stock-In batch (+2 units -> total 5 stocked)
    restock = api_client.post(
        '/api/v1/stock-batches/receive/',
        {
            'product': prod_id,
            'branch': str(branch.id),
            'quantity': 2,
            'unit_price': '3200.00',
            'note': 'Batch #2 replenishment',
        },
        format='json',
    )
    assert restock.status_code == 201

    # Owner filtering by assigned_reseller & reseller_scope
    tagged_list = api_client.get(f'/api/v1/products/?assigned_reseller={reseller_one.id}').data['results']
    assert {p['id'] for p in tagged_list} == {prod_id, excl_id}
    excl_only = api_client.get('/api/v1/products/?reseller_scope=exclusive').data['results']
    assert [p['id'] for p in excl_only] == [excl_id]

    # 2. Reseller privacy & exclusive access checks
    api_client.force_authenticate(user=reseller_two)
    r2_catalog = api_client.get('/api/v1/products/').data['results']
    assert any(p['id'] == prod_id for p in r2_catalog)
    assert all(p['id'] != excl_id for p in r2_catalog)
    # Reseller cannot see buying_price or owner_profit or other reseller details
    prod_for_r2 = next(p for p in r2_catalog if p['id'] == prod_id)
    assert 'buying_price' not in prod_for_r2
    assert 'owner_profit' not in prod_for_r2
    assert prod_for_r2['assigned_to_me'] is False
    # Reseller cannot access history endpoint
    assert api_client.get(f'/api/v1/products/{prod_id}/history/').status_code == 403
    # Reseller_two cannot reserve or sell reseller_one's exclusive item
    assert api_client.post(
        '/api/v1/reservations/',
        {'product': excl_id, 'branch': str(branch.id), 'quantity': 1, 'customer_name': 'X'},
        format='json',
    ).status_code == 400
    assert api_client.post(
        '/api/v1/sales/',
        {'product': excl_id, 'branch': str(branch.id), 'quantity': 1, 'unit_price': '8000.00', 'customer_name': 'Y'},
        format='json',
    ).status_code == 400

    # 3. Assigned reseller (reseller_one) CAN view & sell 2 units of Omega Seamaster Gold
    api_client.force_authenticate(user=reseller_one)
    r1_catalog = api_client.get('/api/v1/products/').data['results']
    omega_r1 = next(p for p in r1_catalog if p['id'] == prod_id)
    excl_r1 = next(p for p in r1_catalog if p['id'] == excl_id)
    assert omega_r1['assigned_to_me'] is True
    assert excl_r1['assigned_to_me'] is True

    sale_res = api_client.post(
        '/api/v1/sales/',
        {
            'product': prod_id,
            'branch': str(branch.id),
            'quantity': 2,
            'unit_price': '6800.00',
            'customer_name': 'Samuel Tesfaye',
            'customer_phone': '+251911777999',
            'delivery_method': 'pickup',
            'complete_immediately': True,
            'additional_expense': '350.00',
            'expense_note': 'Packaging box',
        },
        format='json',
    )
    assert sale_res.status_code == 201
    # Reseller view hides buying_price & owner_profit even on sales endpoint
    assert 'buying_price' not in sale_res.data
    assert 'owner_profit' not in sale_res.data
    assert Decimal(sale_res.data['reseller_earning']) == Decimal('4050.00')  # 2*(6800-4600) - 350

    # 4. Owner verifies strict Owner Profit on Sale AND full Stock-In + Piece-Level Unit Sales History
    api_client.force_authenticate(user=owner_user)
    sale_owner = api_client.get(f"/api/v1/sales/{sale_res.data['id']}/").data
    assert Decimal(sale_owner['buying_price']) == Decimal('3200.00')
    assert Decimal(sale_owner['selling_price']) == Decimal('4600.00')
    # Strictly (4600 - 3200) * 2 = 2800.00, excluding any reseller margin/payout
    assert Decimal(sale_owner['owner_profit']) == Decimal('2800.00')

    hist = api_client.get(f'/api/v1/products/{prod_id}/history/').data
    assert Decimal(hist['summary']['buying_price']) == Decimal('3200.00')
    assert Decimal(hist['summary']['selling_price']) == Decimal('4600.00')
    assert Decimal(hist['summary']['owner_profit_per_unit']) == Decimal('1400.00')
    assert hist['summary']['total_stock_in'] == 5
    assert hist['summary']['total_units_sold'] == 2
    assert hist['summary']['total_available'] == 3
    assert Decimal(hist['summary']['realized_owner_profit']) == Decimal('2800.00')

    assert len(hist['stock_in_history']) == 2
    assert {s['quantity'] for s in hist['stock_in_history']} == {3, 2}

    assert len(hist['unit_sales_history']) == 2
    assert [u['unit_number'] for u in hist['unit_sales_history']] == [1, 2]
    for unit_row in hist['unit_sales_history']:
        assert unit_row['buyer_name'] == 'Samuel Tesfaye'
        assert unit_row['buyer_phone'] == '+251911777999'
        assert unit_row['reseller_name'] == 'Selam Bekele'
        assert unit_row['status'] == 'sold'
        assert Decimal(unit_row['owner_profit']) == Decimal('1400.00')

    # Partial return (1 of 2 pieces) marks 1 unit returned and updates realized_owner_profit cleanly
    ret = api_client.post(
        f"/api/v1/sales/{sale_res.data['id']}/return/",
        {'quantity': 1, 'reason': 'One piece returned', 'physical_returned': True},
        format='json',
    )
    assert ret.status_code == 201
    hist_after_ret = api_client.get(f'/api/v1/products/{prod_id}/history/').data
    statuses = [u['status'] for u in hist_after_ret['unit_sales_history']]
    assert statuses.count('sold') == 1
    assert statuses.count('returned') == 1
    assert Decimal(hist_after_ret['summary']['realized_owner_profit']) == Decimal('1400.00')


@pytest.mark.django_db
def test_phase2_standardized_order_caption_photo_sharing_and_bot_send(
    api_client, org, owner_user, reseller_one, reseller_two, branches, settings, tmp_path
):
    from io import BytesIO
    from PIL import Image
    from django.core.files.uploadedfile import SimpleUploadedFile
    from apps.delivery.models import DeliveryZone

    settings.MEDIA_ROOT = str(tmp_path)
    settings.TELEGRAM_BOT_TOKEN = '999999:PHASE2_TEST_TOKEN'
    settings.TELEGRAM_BOT_USERNAME = 'MyGebeyaTestBot'

    branch = branches['main']
    zone = DeliveryZone.objects.create(
        organization=org,
        name='Bole Medhanialem',
        sub_city='Bole',
        estimated_fee=Decimal('200.00'),
    )
    prod, _ = create_product(
        organization=org,
        user=owner_user,
        name='Tissot PRX Powermatic 80',
        category='Watches',
        buying_price=4200,
        selling_price=5800,
        wholesale_price=5800,
        points=4,
        branch=branch,
        initial_quantity=5,
    )
    excl_prod, _ = create_product(
        organization=org,
        user=owner_user,
        name='Private VIP Watch',
        category='Watches',
        buying_price=6000,
        selling_price=8000,
        wholesale_price=8000,
        points=5,
        branch=branch,
        initial_quantity=2,
        assigned_resellers=[reseller_two],
        is_reseller_exclusive=True,
    )

    # Upload a real raster photo via upload-direct so default_storage file exists on disk
    img_buf = BytesIO()
    Image.new('RGB', (120, 120), color=(28, 130, 95)).save(img_buf, format='JPEG')
    uploaded = SimpleUploadedFile('tissot.jpg', img_buf.getvalue(), content_type='image/jpeg')

    api_client.force_authenticate(user=owner_user)
    up_res = api_client.post(
        '/api/v1/product-images/upload-direct/',
        {'product': str(prod.id), 'file': uploaded, 'angle': 'Front', 'is_primary': 'true'},
        format='multipart',
    )
    assert up_res.status_code == 201
    uploaded_img_id = up_res.data['id']

    # 1. Reseller records a delivery sale -> linked Order is created automatically with item photo, phone, address, and standard_caption
    api_client.force_authenticate(user=reseller_one)
    sale_res = api_client.post(
        '/api/v1/sales/',
        {
            'product': str(prod.id),
            'branch': str(branch.id),
            'quantity': 1,
            'unit_price': '7500.00',
            'customer_name': 'Hanna Tadesse',
            'customer_phone': '+251911223344',
            'delivery_method': 'delivery',
            'delivery_fee_method': 'separate',
            'delivery_zone': str(zone.id),
            'customer_address': 'Atlas Hotel Road, Bldg 4',
        },
        format='json',
    )
    assert sale_res.status_code == 201
    assert sale_res.data['order'] is not None
    assert sale_res.data['order_code'].startswith('ORD-')
    assert sale_res.data['customer_address'] == 'Atlas Hotel Road, Bldg 4'
    assert sale_res.data['delivery_zone_name'] == 'Bole Medhanialem'
    assert uploaded_img_id or sale_res.data['product_image_url']
    assert sale_res.data['product_image_url']
    for expected in (
        'Tissot PRX Powermatic 80 ×1',
        '📞 Phone: +251911223344',
        '💰 Price: 7,700 ETB (Item: 7,500 ETB · Delivery: 200 ETB)',
        '📍 Address: Atlas Hotel Road, Bldg 4 (Bole Medhanialem)',
    ):
        assert expected in sale_res.data['standard_caption']
    for unwanted in ('👤 Customer:', '🤝 Reseller:', '🏬 Channel:', '🏬 Branch:'):
        assert unwanted not in sale_res.data['standard_caption']

    # Order endpoint returns matching item photo URLs, delivery details, and identical standard_caption
    order_res = api_client.get(f"/api/v1/orders/{sale_res.data['order']}/")
    assert order_res.status_code == 200
    assert order_res.data['item_photo_url'] == sale_res.data['product_image_url']
    assert order_res.data['items'][0]['product_image_url'] == sale_res.data['product_image_url']
    assert order_res.data['customer_phone'] == '+251911223344'
    assert order_res.data['customer_address'] == 'Atlas Hotel Road, Bldg 4'
    assert order_res.data['standard_caption'] == sale_res.data['standard_caption']

    # 2. Send Watch/Product Photo from System via Telegram Bot endpoint
    # Unlinked reseller receives clear 400 instruction when trying my-telegram
    no_link = api_client.post(
        '/api/v1/integrations/telegram/send-photo/',
        {'product': str(prod.id), 'destination': 'my-telegram'},
        format='json',
    )
    assert no_link.status_code == 400

    # Exclusive item blocked for reseller_one (403)
    excl_blocked = api_client.post(
        '/api/v1/integrations/telegram/send-photo/',
        {'product': str(excl_prod.id), 'destination': 'chat', 'chat_id': '@customer_demo'},
        format='json',
    )
    assert excl_blocked.status_code == 403

    # Link reseller_one and test real multipart sendPhoto upload (converted JPEG from stored WEBP!)
    TelegramIdentity.objects.create(
        user=reseller_one,
        telegram_user_id=777111,
        chat_id=777111,
        username='selam_tg',
        notifications_enabled=True,
    )

    class _FakeResp:
        def __init__(self, status_code=200, payload=None):
            self.status_code = status_code
            self.ok = 200 <= status_code < 300
            self._payload = payload or {}

        def json(self):
            return self._payload

    captured_calls = []

    def fake_post(url, data=None, json=None, files=None, timeout=12):
        captured_calls.append({'url': url, 'data': data, 'json': json, 'has_file': bool(files)})
        return _FakeResp(200, {'ok': True, 'result': {'message_id': 9876}})

    with patch('apps.integrations.telegram.requests.post', side_effect=fake_post):
        ok_send = api_client.post(
            '/api/v1/integrations/telegram/send-photo/',
            {
                'product': str(prod.id),
                'image_id': uploaded_img_id,
                'order': sale_res.data['order'],
                'destination': 'my-telegram',
            },
            format='json',
        )
    assert ok_send.status_code == 200
    assert ok_send.data['ok'] is True
    assert ok_send.data['message_id'] == 9876
    assert len(captured_calls) == 1
    assert captured_calls[0]['url'].endswith('/sendPhoto')
    assert captured_calls[0]['has_file'] is True
    assert captured_calls[0]['data']['chat_id'] == '777111'
    assert '+251911223344' in captured_calls[0]['data']['caption']
    assert 'Atlas Hotel Road, Bldg 4' in captured_calls[0]['data']['caption']
    assert AuditLog.objects.filter(organization=org, action='telegram.photo_sent').exists()

    # Telegram API error surfaces 502 cleanly
    with patch(
        'apps.integrations.telegram.requests.post',
        return_value=_FakeResp(400, {'ok': False, 'description': 'Bad Request: chat not found'}),
    ):
        bad_send = api_client.post(
            '/api/v1/integrations/telegram/send-photo/',
            {'product': str(prod.id), 'destination': 'chat', 'chat_id': '@missing_chat'},
            format='json',
        )
    assert bad_send.status_code == 502
    assert 'chat not found' in bad_send.data['detail']

    # Cancelling the linked confirmed order cleanly restores committed stock
    api_client.force_authenticate(user=owner_user)
    cancel_res = api_client.post(
        f"/api/v1/orders/{sale_res.data['order']}/status/",
        {'order_status': 'cancelled'},
        format='json',
    )
    assert cancel_res.status_code == 200
    assert cancel_res.data['order_status'] == 'cancelled'
    bs = BranchStock.objects.get(product=prod, branch=branch)
    assert bs.committed_quantity == 0
    assert bs.available_quantity == 5


@pytest.mark.django_db
def test_phase3_telegram_posting_and_scheduling_workflows(
    api_client, org, owner_user, stock_operator, reseller_one, branches, settings, tmp_path
):
    from io import BytesIO
    from PIL import Image
    from django.core.files.uploadedfile import SimpleUploadedFile
    from apps.integrations.models import ScheduledTelegramPost
    from apps.integrations.posting import process_due_scheduled_posts

    settings.MEDIA_ROOT = str(tmp_path)
    settings.TELEGRAM_BOT_TOKEN = '999999:PHASE3_BOT_TOKEN'
    settings.TELEGRAM_BOT_USERNAME = 'MyGebeyaPhase3Bot'

    branch = branches['main']
    prod, _ = create_product(
        organization=org,
        user=owner_user,
        name='Seiko Presage Cocktail',
        category='Watches',
        buying_price=4000,
        selling_price=6200,
        wholesale_price=6200,
        points=4,
        branch=branch,
        initial_quantity=3,
    )

    img_buf = BytesIO()
    Image.new('RGB', (100, 100), color=(31, 138, 102)).save(img_buf, format='JPEG')
    uploaded = SimpleUploadedFile('seiko.jpg', img_buf.getvalue(), content_type='image/jpeg')

    api_client.force_authenticate(user=owner_user)
    up_res = api_client.post(
        '/api/v1/product-images/upload-direct/',
        {'product': str(prod.id), 'file': uploaded, 'angle': 'Front', 'is_primary': 'true'},
        format='multipart',
    )
    assert up_res.status_code == 201
    img_id = up_res.data['id']

    # 1. Configure default posting channel via Settings + verify channel permissions
    set_res = api_client.patch(
        '/api/v1/organizations/settings/',
        {'telegram_posting_channel_id': 'https://t.me/mygebeya_watches'},
        format='json',
    )
    assert set_res.status_code == 200
    assert set_res.data['telegram_posting_channel_id'] == '@mygebeya_watches'
    assert set_res.data['telegram_channel_configured'] is True

    class _FakeResp:
        def __init__(self, status_code=200, payload=None):
            self.status_code = status_code
            self.ok = 200 <= status_code < 300
            self._payload = payload or {}

        def json(self):
            return self._payload

    def fake_get(url, params=None, timeout=6):
        if url.endswith('/getMe'):
            return _FakeResp(200, {'ok': True, 'result': {'id': 999999, 'username': 'MyGebeyaPhase3Bot'}})
        if url.endswith('/getChat'):
            return _FakeResp(200, {'ok': True, 'result': {'id': -100555666, 'type': 'channel', 'title': 'MyGebeya Watches'}})
        if url.endswith('/getChatMember'):
            return _FakeResp(200, {'ok': True, 'result': {'status': 'administrator', 'can_post_messages': True}})
        raise AssertionError(f'Unexpected GET {url}')

    with patch('apps.integrations.telegram.requests.get', side_effect=fake_get):
        ver = api_client.post('/api/v1/integrations/telegram/verify-group/', {'target': 'channel'}, format='json')
    assert ver.status_code == 200
    assert ver.data['ok'] is True
    assert ver.data['chat_title'] == 'MyGebeya Watches'

    status_res = api_client.get('/api/v1/integrations/telegram/delivery-status/')
    assert status_res.status_code == 200
    assert status_res.data['channel_configured'] is True
    assert status_res.data['channel_id'] == '@mygebeya_watches'
    assert status_res.data['channel_title'] == 'MyGebeya Watches'

    # 2. Resellers are blocked from scheduled-posts management (403)
    api_client.force_authenticate(user=reseller_one)
    assert api_client.get('/api/v1/integrations/telegram/scheduled-posts/').status_code == 403

    # 3. Stock operator can post immediately ('now') using default channel
    api_client.force_authenticate(user=stock_operator)
    sent_calls = []

    def fake_post(url, data=None, json=None, files=None, timeout=12):
        sent_calls.append({'url': url, 'data': data, 'has_file': bool(files)})
        return _FakeResp(200, {'ok': True, 'result': {'message_id': 4000 + len(sent_calls)}})

    with patch('apps.integrations.telegram.requests.post', side_effect=fake_post):
        now_res = api_client.post(
            '/api/v1/integrations/telegram/scheduled-posts/',
            {
                'product': str(prod.id),
                'image': img_id,
                'destination': 'channel',
                'caption': 'New Seiko Presage Cocktail in stock!',
                'mode': 'now',
            },
            format='json',
        )
    assert now_res.status_code == 201
    assert now_res.data['status'] == 'sent'
    assert now_res.data['target_chat_id'] == '@mygebeya_watches'
    assert now_res.data['telegram_message_id'] == 4001
    assert len(sent_calls) == 1
    assert '4000' not in (sent_calls[0]['data']['caption'] or '')

    # Already-sent post cannot be edited or cancelled (409)
    assert api_client.patch(
        f"/api/v1/integrations/telegram/scheduled-posts/{now_res.data['id']}/",
        {'caption': 'Tamper'},
        format='json',
    ).status_code == 409
    assert api_client.post(
        f"/api/v1/integrations/telegram/scheduled-posts/{now_res.data['id']}/cancel/",
    ).status_code == 409

    # 4. Schedule for tomorrow -> past timestamp rejected (400), future succeeds as PENDING without immediate send
    api_client.force_authenticate(user=owner_user)
    past_dt = (timezone.now() - timedelta(minutes=10)).isoformat()
    assert api_client.post(
        '/api/v1/integrations/telegram/scheduled-posts/',
        {'product': str(prod.id), 'destination': 'channel', 'mode': 'scheduled', 'scheduled_for': past_dt},
        format='json',
    ).status_code == 400

    tomorrow_dt = (timezone.now() + timedelta(days=1)).isoformat()
    with patch('apps.integrations.telegram.requests.post', side_effect=fake_post):
        sched_res = api_client.post(
            '/api/v1/integrations/telegram/scheduled-posts/',
            {
                'product': str(prod.id),
                'destination': 'channel',
                'target_chat_id': 'mygebeya_vip',
                'caption': 'Tomorrow drop: Seiko Presage',
                'mode': 'scheduled',
                'scheduled_for': tomorrow_dt,
            },
            format='json',
        )
    assert sched_res.status_code == 201
    assert sched_res.data['status'] == 'pending'
    assert sched_res.data['target_chat_id'] == '@mygebeya_vip'
    assert len(sent_calls) == 1  # Not sent early

    # 5. Edit pending scheduled post (caption + destination channel)
    in_two_days = (timezone.now() + timedelta(days=2)).isoformat()
    edit_res = api_client.patch(
        f"/api/v1/integrations/telegram/scheduled-posts/{sched_res.data['id']}/",
        {'caption': 'Updated tomorrow caption', 'target_chat_id': '@mygebeya_main', 'scheduled_for': in_two_days},
        format='json',
    )
    assert edit_res.status_code == 200
    assert edit_res.data['caption'] == 'Updated tomorrow caption'
    assert edit_res.data['target_chat_id'] == '@mygebeya_main'

    # 6. Simulate scheduled time arriving -> due processor dispatches strictly once & emits notification
    ScheduledTelegramPost.objects.filter(id=sched_res.data['id']).update(scheduled_for=timezone.now() - timedelta(seconds=5))
    with patch('apps.integrations.telegram.requests.post', side_effect=fake_post):
        dispatched = process_due_scheduled_posts(organization=org)
        assert len(dispatched) == 1
        assert dispatched[0].status == ScheduledTelegramPost.Status.SENT
        # Re-running is idempotent (0 duplicate sends)
        assert process_due_scheduled_posts(organization=org) == []
    assert len(sent_calls) == 2
    assert Notification.objects.filter(organization=org, title='Scheduled Telegram post published').exists()

    # 7. Cancel pending scheduled post + retry failed post via send-now
    cancel_sched = api_client.post(
        '/api/v1/integrations/telegram/scheduled-posts/',
        {'product': str(prod.id), 'destination': 'channel', 'mode': 'scheduled', 'scheduled_for': tomorrow_dt},
        format='json',
    ).data
    cancelled = api_client.post(f"/api/v1/integrations/telegram/scheduled-posts/{cancel_sched['id']}/cancel/")
    assert cancelled.status_code == 200
    assert cancelled.data['status'] == 'cancelled'

    with patch(
        'apps.integrations.telegram.requests.post',
        return_value=_FakeResp(400, {'ok': False, 'description': 'Forbidden: bot is not an admin'}),
    ):
        failed_post = api_client.post(
            '/api/v1/integrations/telegram/scheduled-posts/',
            {'product': str(prod.id), 'destination': 'channel', 'mode': 'now'},
            format='json',
        )
    assert failed_post.status_code == 201
    assert failed_post.data['status'] == 'failed'
    assert 'not an admin' in failed_post.data['error_message']

    with patch('apps.integrations.telegram.requests.post', side_effect=fake_post):
        retried = api_client.post(f"/api/v1/integrations/telegram/scheduled-posts/{failed_post.data['id']}/send-now/")
    assert retried.status_code == 200
    assert retried.data['status'] == 'sent'


@pytest.mark.django_db
def test_phase4_customer_promotions_happy_hour_and_custom_bundles(api_client, org, owner_user, reseller_one, branches):
    from datetime import datetime
    from zoneinfo import ZoneInfo
    from apps.integrations.posting import format_default_product_post_caption

    branch = branches['main']
    arabic_perfume, _ = create_product(
        organization=org,
        user=owner_user,
        name='Khamrah Qahwa Perfume',
        category='Perfumes',
        brand='Lattafa',
        tags=['Arabic Perfumes'],
        buying_price=2000,
        selling_price=5000,
        wholesale_price=5000,
        points=4,
        branch=branch,
        initial_quantity=10,
    )
    turkey_perfume, _ = create_product(
        organization=org,
        user=owner_user,
        name='Bargello No.56',
        category='Perfumes',
        brand='Bargello',
        tags=['Turkey Perfumes'],
        buying_price=1500,
        selling_price=4000,
        wholesale_price=4000,
        points=3,
        branch=branch,
        initial_quantity=10,
    )
    original_perfume, _ = create_product(
        organization=org,
        user=owner_user,
        name='Sauvage EDP',
        category='Perfumes',
        brand='Dior',
        tags=['Original Perfumes'],
        buying_price=6000,
        selling_price=9000,
        wholesale_price=9000,
        points=6,
        branch=branch,
        initial_quantity=10,
    )
    outsourced_watch, _ = create_product(
        organization=org,
        user=owner_user,
        name='Outsourced Datejust',
        category='Watches',
        brand='Outsourced',
        tags=['Outsourced Watches'],
        buying_price=3000,
        selling_price=6000,
        wholesale_price=6000,
        points=5,
        branch=branch,
        initial_quantity=10,
    )

    today = timezone.localdate()
    tz = ZoneInfo('Africa/Addis_Ababa')

    # Reseller cannot manage promotions or Happy Hour rules (403)
    api_client.force_authenticate(user=reseller_one)
    assert api_client.post('/api/v1/promotions/', {
        'name': 'Forbidden',
        'start_date': str(today),
        'end_date': str(today),
        'scope': 'categories',
        'tags': ['Arabic Perfumes'],
        'audience': 'customer-discount',
        'discount_type': 'percent-off',
        'discount_value': '10.00',
    }, format='json').status_code == 403

    api_client.force_authenticate(user=owner_user)

    # Targeting options endpoint exposes categories, brands, and source tags
    opts = api_client.get('/api/v1/promotions/targeting-options/')
    assert opts.status_code == 200
    assert 'Arabic Perfumes' in opts.data['tags']
    assert 'Turkey Perfumes' in opts.data['tags']
    assert 'Lattafa' in opts.data['brands']

    # Half-defined Happy Hour time window rejected cleanly (400)
    assert api_client.post('/api/v1/promotions/', {
        'name': 'Invalid window',
        'start_date': str(today),
        'end_date': str(today),
        'daily_start_time': '10:45',
        'scope': 'single-product',
        'products': [str(arabic_perfume.id)],
        'audience': 'customer-discount',
        'discount_type': 'fixed-off',
        'discount_value': '500.00',
    }, format='json').status_code == 400

    # 1. Source-tag percentage discount: All Arabic Perfumes -10% (5000 -> 4500)
    tag_promo = api_client.post('/api/v1/promotions/', {
        'name': 'Arabic Perfumes -10%',
        'start_date': str(today - timedelta(days=1)),
        'end_date': str(today + timedelta(days=3)),
        'scope': 'categories',
        'tags': ['Arabic Perfumes'],
        'audience': 'customer-discount',
        'discount_type': 'percent-off',
        'discount_value': '10.00',
        'active': True,
    }, format='json')
    assert tag_promo.status_code == 201
    assert tag_promo.data['matching_product_count'] == 1

    # 2. Happy Hour time-windowed flat override price on Outsourced Watches (10:45-11:30 -> Flat 4500 ETB)
    hh_promo = api_client.post('/api/v1/promotions/', {
        'name': 'Watch Flash Hour',
        'start_date': str(today - timedelta(days=1)),
        'end_date': str(today + timedelta(days=3)),
        'daily_start_time': '10:45',
        'daily_end_time': '11:30',
        'scope': 'categories',
        'tags': ['Outsourced Watches'],
        'audience': 'customer-discount',
        'discount_type': 'override-price',
        'discount_value': '4500.00',
        'active': True,
    }, format='json')
    assert hh_promo.status_code == 201

    # Outside window (10:44): watch stays 6000.00, while Arabic Perfume gets -10% -> 4500.00
    before_hh = datetime(today.year, today.month, today.day, 10, 44, tzinfo=tz)
    with patch('apps.promotions.services.timezone.localtime', return_value=before_hh):
        prod_list = api_client.get('/api/v1/products/').data['results']
        by_id = {p['id']: p for p in prod_list}
        assert by_id[str(arabic_perfume.id)]['effective_customer_price'] == '4500.00'
        assert by_id[str(turkey_perfume.id)]['effective_customer_price'] == '4000.00'
        assert by_id[str(outsourced_watch.id)]['effective_customer_price'] == '6000.00'
        assert by_id[str(outsourced_watch.id)]['active_promotion'] is None

    # Inside Happy Hour (11:00): Outsourced Watch drops to 4500.00 AND Telegram caption reflects Happy Hour
    inside_hh = datetime(today.year, today.month, today.day, 11, 0, tzinfo=tz)
    with patch('apps.promotions.services.timezone.localtime', return_value=inside_hh):
        hh_watch = api_client.get(f'/api/v1/products/{outsourced_watch.id}/').data
        assert hh_watch['promotional_price'] == '4500.00'
        assert hh_watch['effective_customer_price'] == '4500.00'
        assert hh_watch['active_promotion']['is_happy_hour'] is True
        assert hh_watch['active_promotion']['savings_amount'] == '1500.00'

        tg_caption = format_default_product_post_caption(outsourced_watch)
        assert 'Happy Hour (10:45–11:30): 4,500 ETB' in tg_caption
        assert 'was 6,000 ETB · Save 1,500 ETB' in tg_caption
        assert '3,000' not in tg_caption  # buying price never leaked

        # Direct Shop Sale inside Happy Hour applies discounted selling price (4500) and owner profit (4500 - 3000 = 1500)
        direct_sale = api_client.post('/api/v1/sales/in-shop-checkout/', {
            'sales_channel': 'direct-shop',
            'branch': str(branch.id),
            'customer_name': 'Happy Hour Walkin',
            'customer_phone': '+251911223344',
            'delivery_method': 'pickup',
            'complete_immediately': True,
            'items': [{'product': str(outsourced_watch.id), 'quantity': 1, 'unit_price': '4500.00'}],
        }, format='json')
        assert direct_sale.status_code == 201
        hh_sale = direct_sale.data['sales'][0]
        assert hh_sale['selling_price'] == '4500.00'
        assert hh_sale['promotion_discount'] == '1500.00'
        assert hh_sale['owner_profit'] == '1500.00'

    # Pause Happy Hour promo and test multi-product custom bundle with per-rule discounts
    assert api_client.patch(
        f"/api/v1/promotions/{hh_promo.data['id']}/",
        {'active': False},
        format='json',
    ).status_code == 200

    bundle = api_client.post('/api/v1/promotions/', {
        'name': 'Custom Eid Perfume Bundle',
        'start_date': str(today - timedelta(days=1)),
        'end_date': str(today + timedelta(days=5)),
        'scope': 'custom-bundle',
        'audience': 'customer-discount',
        'active': True,
        'rules': [
            {
                'target_type': 'product',
                'product': str(original_perfume.id),
                'discount_type': 'fixed-off',
                'discount_value': '2500.00',
            },
            {
                'target_type': 'tag',
                'source_tag': 'Turkey Perfumes',
                'discount_type': 'fixed-off',
                'discount_value': '500.00',
            },
        ],
    }, format='json')
    assert bundle.status_code == 201
    assert bundle.data['matching_product_count'] == 2

    bundle_prods = {p['id']: p for p in api_client.get('/api/v1/products/').data['results']}
    assert bundle_prods[str(original_perfume.id)]['effective_customer_price'] == '6500.00'  # 9000 - 2500
    assert bundle_prods[str(turkey_perfume.id)]['effective_customer_price'] == '3500.00'    # 4000 - 500
    assert bundle_prods[str(outsourced_watch.id)]['effective_customer_price'] == '6000.00'  # paused

    # Reseller selling Turkey Perfume uses promo wholesale base (3500); customer pays 3700 -> earning 200
    api_client.force_authenticate(user=reseller_one)
    res_sale = api_client.post('/api/v1/sales/', {
        'product': str(turkey_perfume.id),
        'branch': str(branch.id),
        'quantity': 1,
        'unit_price': '3700.00',
        'customer_name': 'Promo Buyer',
        'customer_phone': '+251911554433',
        'delivery_method': 'pickup',
        'complete_immediately': True,
    }, format='json')
    assert res_sale.status_code == 201
    assert res_sale.data['wholesale_price'] == '3500.00'
    assert res_sale.data['owner_due'] == '3500.00'
    assert res_sale.data['reseller_earning'] == '200.00'
    assert res_sale.data['promotion_discount'] == '500.00'


@pytest.mark.django_db
def test_phase4_sales_challenges_weekly_daily_single_order_and_prizes(api_client, org, owner_user, reseller_one, branches):
    branch = branches['main']
    arabic_perfume, _ = create_product(
        organization=org,
        user=owner_user,
        name='Asad Arabic Eau',
        category='Perfumes',
        tags=['Arabic Perfumes'],
        selling_price=4200,
        points=4,
        branch=branch,
        initial_quantity=20,
    )
    watch, _ = create_product(
        organization=org,
        user=owner_user,
        name='Tissot PRX',
        category='Watches',
        selling_price=5500,
        points=3,
        branch=branch,
        initial_quantity=20,
    )
    today = timezone.localdate()

    # Reseller cannot create challenges (403)
    api_client.force_authenticate(user=reseller_one)
    assert api_client.post('/api/v1/challenges/', {
        'name': 'Forbidden',
        'timeframe': 'daily',
        'start_date': str(today),
        'scope': 'all',
        'target_quantity': 2,
        'reward_type': 'bonus-points',
        'bonus_points': 10,
    }, format='json').status_code == 403

    api_client.force_authenticate(user=owner_user)
    c_weekly_arabic = api_client.post('/api/v1/challenges/', {
        'name': 'Sell 3 Arabic Perfumes Weekly',
        'timeframe': 'weekly',
        'start_date': str(today - timedelta(days=1)),
        'end_date': str(today + timedelta(days=7)),
        'scope': 'categories',
        'tags': ['Arabic Perfumes'],
        'target_quantity': 3,
        'reward_type': 'bonus-points',
        'bonus_points': 50,
        'active': True,
    }, format='json').data

    c_daily = api_client.post('/api/v1/challenges/', {
        'name': 'Daily 4 Items Hustle',
        'timeframe': 'daily',
        'start_date': str(today),
        'scope': 'all',
        'target_quantity': 4,
        'reward_type': 'bonus-points',
        'bonus_points': 15,
        'active': True,
    }, format='json').data

    c_single_prize = api_client.post('/api/v1/challenges/', {
        'name': '3+ Items Single Order Prize',
        'timeframe': 'single-order',
        'start_date': str(today),
        'scope': 'all',
        'target_quantity': 3,
        'reward_type': 'prize',
        'prize_note': 'Free watch',
        'bonus_points': 20,
        'active': True,
    }, format='json').data

    c_watch_mult = api_client.post('/api/v1/challenges/', {
        'name': '2x Watch Points Week',
        'timeframe': 'weekly',
        'start_date': str(today - timedelta(days=1)),
        'scope': 'categories',
        'categories': ['Watches'],
        'target_quantity': 2,
        'reward_type': 'multiplier',
        'points_multiplier': '2.00',
        'active': True,
    }, format='json').data

    # Reseller completes Sale 1: 2x Arabic Perfumes (+8 base pts; weekly Arabic 2/3, daily 2/4)
    api_client.force_authenticate(user=reseller_one)
    s1 = api_client.post('/api/v1/sales/', {
        'product': str(arabic_perfume.id),
        'branch': str(branch.id),
        'quantity': 2,
        'unit_price': '5000.00',
        'customer_name': 'Buyer One',
        'customer_phone': '+251911600001',
        'delivery_method': 'pickup',
        'complete_immediately': True,
    }, format='json')
    assert s1.status_code == 201
    assert api_client.get('/api/v1/points/balance/').data['balance'] == 8

    ch_map = {c['id']: c for c in api_client.get('/api/v1/challenges/').data['results']}
    assert ch_map[c_weekly_arabic['id']]['my_progress']['current_value'] == 2
    assert ch_map[c_weekly_arabic['id']]['my_progress']['remaining'] == 1
    assert ch_map[c_weekly_arabic['id']]['my_progress']['achieved'] is False
    assert ch_map[c_daily['id']]['my_progress']['current_value'] == 2

    # Reseller completes Sale 2: 2x Watches -> unlocks Watch 2x (+6 extra) AND Daily 4 items (+15)
    # Total balance: 8 + 6 + 6 + 15 = 35
    s2 = api_client.post('/api/v1/sales/', {
        'product': str(watch.id),
        'branch': str(branch.id),
        'quantity': 2,
        'unit_price': '6800.00',
        'customer_name': 'Buyer Two',
        'customer_phone': '+251911600002',
        'delivery_method': 'pickup',
        'complete_immediately': True,
    }, format='json')
    assert s2.status_code == 201
    assert api_client.get('/api/v1/points/balance/').data['balance'] == 35

    # Reseller completes Sale 3: 3x Arabic Perfumes in a single order ->
    # +12 base pts + Weekly Arabic bonus (+50, once) + Single-order prize bonus (+20 & pending Free watch)
    # Balance: 35 + 12 + 50 + 20 = 117
    s3 = api_client.post('/api/v1/sales/', {
        'product': str(arabic_perfume.id),
        'branch': str(branch.id),
        'quantity': 3,
        'unit_price': '5000.00',
        'customer_name': 'Buyer Three',
        'customer_phone': '+251911600003',
        'delivery_method': 'pickup',
        'complete_immediately': True,
    }, format='json')
    assert s3.status_code == 201
    assert api_client.get('/api/v1/points/balance/').data['balance'] == 117

    # Reseller completes Sale 4: 1 more Watch -> Watch 2x awards ONLY incremental +3 extra (3 base + 3 extra = 6)
    # Weekly Arabic & Daily do NOT re-award -> Balance: 117 + 6 = 123
    s4 = api_client.post('/api/v1/sales/', {
        'product': str(watch.id),
        'branch': str(branch.id),
        'quantity': 1,
        'unit_price': '6800.00',
        'customer_name': 'Buyer Four',
        'customer_phone': '+251911600004',
        'delivery_method': 'pickup',
        'complete_immediately': True,
    }, format='json')
    assert s4.status_code == 201
    assert api_client.get('/api/v1/points/balance/').data['balance'] == 123

    ch_after = {c['id']: c for c in api_client.get('/api/v1/challenges/').data['results']}
    assert ch_after[c_weekly_arabic['id']]['my_progress']['achieved'] is True
    assert ch_after[c_weekly_arabic['id']]['my_progress']['bonus_points_awarded'] == 50
    assert ch_after[c_watch_mult['id']]['my_progress']['bonus_points_awarded'] == 9
    assert ch_after[c_single_prize['id']]['my_progress']['prize_status'] == 'pending'

    # Owner fulfills pending custom prize ("Free watch"), duplicate returns 409
    ach_id = ch_after[c_single_prize['id']]['my_progress']['achievement_id']
    api_client.force_authenticate(user=owner_user)
    fulfill = api_client.post(f'/api/v1/challenge-achievements/{ach_id}/fulfill/')
    assert fulfill.status_code == 200
    assert fulfill.data['prize_status'] == 'fulfilled'
    assert api_client.post(f'/api/v1/challenge-achievements/{ach_id}/fulfill/').status_code == 409

    # Return Sale 4 (1 watch) -> reverses 3 base points AND incremental 3 multiplier bonus points -> 123 - 6 = 117
    ret = api_client.post(f"/api/v1/sales/{s4.data['id']}/return/", {
        'quantity': 1,
        'reason': 'Customer changed mind',
        'physical_returned': True,
    }, format='json')
    assert ret.status_code == 201
    api_client.force_authenticate(user=reseller_one)
    assert api_client.get('/api/v1/points/balance/').data['balance'] == 117


@pytest.mark.django_db
def test_phase5_manual_sale_entry_and_reseller_leaderboard(
    api_client, org, owner_user, stock_operator, reseller_one, reseller_two, branches
):
    branch = branches['main']
    today = timezone.localdate()
    monday = today - timedelta(days=today.weekday())
    month_first = today.replace(day=1)

    # Reseller cannot submit manual sale entries (403 Forbidden)
    api_client.force_authenticate(user=reseller_one)
    forbidden = api_client.post('/api/v1/sales/manual-entry/', {
        'reseller': str(reseller_one.id),
        'product_name': 'Unauthorized Manual Watch',
        'quantity': 1,
        'unit_price': '5000.00',
        'points_per_unit': 5,
    }, format='json')
    assert forbidden.status_code == 403

    # Owner creates an "all"-scope daily challenge to verify manual sales increment it
    api_client.force_authenticate(user=owner_user)
    daily_challenge = api_client.post('/api/v1/challenges/', {
        'name': 'Phase 5 Daily Any-Item Push',
        'timeframe': 'daily',
        'start_date': str(today),
        'scope': 'all',
        'target_quantity': 2,
        'reward_type': 'bonus-points',
        'bonus_points': 7,
        'active': True,
    }, format='json')
    assert daily_challenge.status_code == 201
    challenge_id = daily_challenge.data['id']

    # Owner logs a completed Manual Sale Entry (unposted product) for reseller_one today
    manual_res = api_client.post('/api/v1/sales/manual-entry/', {
        'reseller': str(reseller_one.id),
        'branch': str(branch.id),
        'product_name': 'Unposted Vintage Watch',
        'product_code': 'MAN-WATCH-01',
        'quantity': 3,
        'unit_price': '4500.00',
        'wholesale_price': '3200.00',
        'buying_price': '2500.00',
        'points_per_unit': 10,
        'customer_name': 'Walk-in VIP',
        'customer_phone': '+251911700001',
        'customer_address': 'Bole',
        'delivery_method': 'pickup',
        'complete_immediately': True,
    }, format='json')
    assert manual_res.status_code == 201, manual_res.data
    assert manual_res.data['product'] is None
    assert manual_res.data['is_manual'] is True
    assert manual_res.data['product_name_snapshot'] == 'Unposted Vintage Watch'
    assert manual_res.data['product_code_snapshot'] == 'MAN-WATCH-01'

    sale_obj = Sale.objects.get(id=manual_res.data['id'])
    assert sale_obj.product is None
    assert sale_obj.is_manual is True
    assert sale_obj.order.items.first().product is None
    assert AuditLog.objects.filter(organization=org, action='sale.manual_entry', entity_id=str(sale_obj.id)).exists()

    # Verify reseller points (+30 base + 7 daily challenge bonus = 37), challenge achievement, sales list & weekly report
    api_client.force_authenticate(user=reseller_one)
    assert api_client.get('/api/v1/points/balance/').data['balance'] == 37

    ch_map = {c['id']: c for c in api_client.get('/api/v1/challenges/').data['results']}
    assert ch_map[challenge_id]['my_progress']['current_value'] == 3
    assert ch_map[challenge_id]['my_progress']['achieved'] is True

    sales_list = api_client.get('/api/v1/sales/').data['results']
    assert any(
        s['id'] == str(sale_obj.id)
        and s['product'] is None
        and s['is_manual'] is True
        and s['product_name_snapshot'] == 'Unposted Vintage Watch'
        for s in sales_list
    )

    sunday = monday + timedelta(days=6)
    weekly_res = api_client.post(
        '/api/v1/weekly-commission-reports/generate/',
        {'period_start': monday.isoformat(), 'period_end': sunday.isoformat(), 'refresh': True},
        format='json',
    )
    assert weekly_res.status_code == 200, weekly_res.data
    assert any(
        str(item['sale']) == str(sale_obj.id) and 'Unposted Vintage Watch' in item['product_name_snapshot']
        for item in weekly_res.data['items']
    )
    assert Decimal(weekly_res.data['total_commission']) == Decimal('3900.00')

    # Backdated manual sale for reseller_two earlier this month (outside this week if possible)
    # plus a massive manual sale 45 days ago for all-time leaderboard testing
    api_client.force_authenticate(user=stock_operator)
    if month_first < monday:
        month_res = api_client.post('/api/v1/sales/manual-entry/', {
            'reseller': str(reseller_two.id),
            'branch': str(branch.id),
            'product_name': 'Month-Only Unposted Perfume',
            'quantity': 1,
            'unit_price': '5000.00',
            'wholesale_price': '3500.00',
            'points_per_unit': 4,
            'customer_name': 'Month Buyer',
            'delivery_method': 'pickup',
            'complete_immediately': True,
            'sale_date': month_first.isoformat(),
        }, format='json')
        assert month_res.status_code == 201, month_res.data

    old_date = today - timedelta(days=45)
    old_res = api_client.post('/api/v1/sales/manual-entry/', {
        'reseller': str(reseller_two.id),
        'branch': str(branch.id),
        'product_name': 'Legacy Unposted Luxury Bag',
        'quantity': 1,
        'unit_price': '50000.00',
        'wholesale_price': '40000.00',
        'points_per_unit': 1,
        'customer_name': 'Legacy Buyer',
        'delivery_method': 'pickup',
        'complete_immediately': True,
        'sale_date': old_date.isoformat(),
    }, format='json')
    assert old_res.status_code == 201, old_res.data

    # Leaderboard: This week (reseller_one = #1; reseller_two has 0 weekly revenue)
    api_client.force_authenticate(user=owner_user)
    lb_week = api_client.get('/api/v1/sales/leaderboard/?period=week&sort_by=revenue')
    assert lb_week.status_code == 200
    assert lb_week.data['results'][0]['reseller_id'] == str(reseller_one.id)
    assert Decimal(lb_week.data['results'][0]['total_revenue']) == Decimal('13500.00')
    assert lb_week.data['results'][0]['items_sold'] == 3
    assert lb_week.data['results'][0]['manual_sales_count'] == 1
    r2_week = next(e for e in lb_week.data['results'] if e['reseller_id'] == str(reseller_two.id))
    assert Decimal(r2_week['total_revenue']) == Decimal('0.00')
    assert r2_week['phone'] == reseller_two.phone
    assert Decimal(r2_week['total_commission']) == Decimal('0.00')

    # Leaderboard: This month (includes month_first sale when month_first < monday)
    lb_month = api_client.get('/api/v1/sales/leaderboard/?period=month&sort_by=revenue')
    assert lb_month.status_code == 200
    r2_month = next(e for e in lb_month.data['results'] if e['reseller_id'] == str(reseller_two.id))
    if month_first < monday:
        assert r2_month['sales_count'] == 1
        assert Decimal(r2_month['total_revenue']) == Decimal('5000.00')
    else:
        assert r2_month['sales_count'] == 0

    # Leaderboard: All time sorted by revenue -> reseller_two #1 (50k+ vs 13.5k); sorted by points/items -> reseller_one #1
    lb_all_rev = api_client.get('/api/v1/sales/leaderboard/?period=all&sort_by=revenue')
    assert lb_all_rev.status_code == 200
    assert lb_all_rev.data['results'][0]['reseller_id'] == str(reseller_two.id)

    lb_all_pts = api_client.get('/api/v1/sales/leaderboard/?period=all&sort_by=points')
    assert lb_all_pts.status_code == 200
    assert lb_all_pts.data['results'][0]['reseller_id'] == str(reseller_one.id)

    lb_all_items = api_client.get('/api/v1/sales/leaderboard/?period=all&sort_by=items')
    assert lb_all_items.status_code == 200
    assert lb_all_items.data['results'][0]['reseller_id'] == str(reseller_one.id)

    lb_all_sales = api_client.get('/api/v1/sales/leaderboard/?period=all&sort_by=sales')
    assert lb_all_sales.status_code == 200
    if month_first < monday:
        assert lb_all_sales.data['results'][0]['reseller_id'] == str(reseller_two.id)
        assert lb_all_sales.data['results'][0]['sales_count'] == 2

    # Reseller privacy check: phone & teammate total_commission are redacted for other resellers
    api_client.force_authenticate(user=reseller_one)
    lb_reseller = api_client.get('/api/v1/sales/leaderboard/?period=all&sort_by=revenue')
    assert lb_reseller.status_code == 200
    me_entry = next(e for e in lb_reseller.data['results'] if e['reseller_id'] == str(reseller_one.id))
    other_entry = next(e for e in lb_reseller.data['results'] if e['reseller_id'] == str(reseller_two.id))
    assert me_entry['is_me'] is True
    assert me_entry['phone'] == reseller_one.phone
    assert Decimal(me_entry['total_commission']) == Decimal('3900.00')
    assert other_entry['is_me'] is False
    assert other_entry['phone'] == ''
    assert other_entry['total_commission'] is None


@pytest.mark.django_db
def test_telegram_chat_discovery_and_streamlined_order_validation(
    api_client, org, owner_user, reseller_one, branches, settings, tmp_path
):
    from io import BytesIO
    from PIL import Image
    from django.core.files.uploadedfile import SimpleUploadedFile
    from apps.delivery.models import DeliveryZone
    from apps.integrations.models import TelegramDiscoveredChat
    from apps.organizations.models import OrganizationSettings

    settings.MEDIA_ROOT = str(tmp_path)
    settings.TELEGRAM_BOT_TOKEN = '999999:CHAT_FIX_TOKEN'
    settings.TELEGRAM_BOT_USERNAME = 'MyGebeyaFixBot'
    settings.TELEGRAM_WEBHOOK_SECRET = 'webhook-secret-test-999'

    branch = branches['main']
    zone = DeliveryZone.objects.create(organization=org, name='Bole', sub_city='Bole', estimated_fee=Decimal('150.00'))

    group = ProductOptionGroup.objects.create(
        organization=org, name='Watch Packaging', selection_mode='single', is_required=True, categories=['Watches'], active=True
    )
    small_box = ProductOptionChoice.objects.create(group=group, label='Small Watch Box', price=Decimal('300.00'), display_order=1)

    watch, _ = create_product(
        organization=org,
        user=owner_user,
        name='Citizen Eco-Drive',
        category='Watches',
        buying_price=3500,
        selling_price=5000,
        wholesale_price=5000,
        points=3,
        branch=branch,
        initial_quantity=5,
    )
    buf = BytesIO()
    Image.new('RGB', (32, 32), color=(40, 80, 120)).save(buf, format='JPEG')
    buf.seek(0)
    api_client.force_authenticate(user=owner_user)
    api_client.post(
        '/api/v1/product-images/upload-direct/',
        {'product': str(watch.id), 'file': SimpleUploadedFile('citizen.jpg', buf.getvalue(), content_type='image/jpeg'), 'is_primary': 'true'},
        format='multipart',
    )

    # 1. Pickup sale requires NEITHER customer_name NOR customer_phone across Reseller, In-Shop, and Manual flows
    api_client.force_authenticate(user=reseller_one)
    pickup_res = api_client.post('/api/v1/sales/', {
        'product': str(watch.id),
        'branch': str(branch.id),
        'quantity': 1,
        'unit_price': '6200.00',
        'delivery_method': 'pickup',
        'complete_immediately': True,
        'selected_options': [{'group_id': str(group.id), 'choice_id': str(small_box.id)}],
    }, format='json')
    assert pickup_res.status_code == 201, pickup_res.data
    assert pickup_res.data['customer_name'] == ''
    assert pickup_res.data['customer_phone'] == ''
    assert '📞 Phone:' not in pickup_res.data['standard_caption']
    assert 'Citizen Eco-Drive ×1' in pickup_res.data['standard_caption']
    assert 'Small Watch Box (300 ETB)' in pickup_res.data['standard_caption']
    assert '📍 Address: Shop pickup' in pickup_res.data['standard_caption']

    api_client.force_authenticate(user=owner_user)
    inshop_pickup = api_client.post('/api/v1/sales/in-shop-checkout/', {
        'sales_channel': 'direct-shop',
        'branch': str(branch.id),
        'delivery_method': 'pickup',
        'items': [{'product': str(watch.id), 'quantity': 1, 'unit_price': '6000.00', 'selected_options': [{'group_id': str(group.id), 'choice_id': str(small_box.id)}]}],
    }, format='json')
    assert inshop_pickup.status_code == 201, inshop_pickup.data

    manual_pickup = api_client.post('/api/v1/sales/manual-entry/', {
        'reseller': str(reseller_one.id),
        'branch': str(branch.id),
        'product_name': 'Unposted Band',
        'quantity': 1,
        'unit_price': '1500.00',
        'wholesale_price': '1000.00',
        'points_per_unit': 1,
        'delivery_method': 'pickup',
    }, format='json')
    assert manual_pickup.status_code == 201, manual_pickup.data
    assert manual_pickup.data['customer_name'] == ''
    assert manual_pickup.data['customer_phone'] == ''

    # 2. Delivery sale removes customer_name requirement; ONLY customer_phone is required
    api_client.force_authenticate(user=reseller_one)
    del_missing_phone = api_client.post('/api/v1/sales/', {
        'product': str(watch.id),
        'branch': str(branch.id),
        'quantity': 1,
        'unit_price': '6500.00',
        'delivery_method': 'delivery',
        'delivery_zone': str(zone.id),
        'selected_options': [{'group_id': str(group.id), 'choice_id': str(small_box.id)}],
    }, format='json')
    assert del_missing_phone.status_code == 400
    assert 'customer_phone' in str(del_missing_phone.data)

    del_ok = api_client.post('/api/v1/sales/', {
        'product': str(watch.id),
        'branch': str(branch.id),
        'quantity': 1,
        'unit_price': '6500.00',
        'customer_phone': '+251911445566',
        'delivery_method': 'delivery',
        'delivery_fee_method': 'separate',
        'delivery_zone': str(zone.id),
        'customer_address': 'Atlas Street 12',
        'selected_options': [{'group_id': str(group.id), 'choice_id': str(small_box.id)}],
    }, format='json')
    assert del_ok.status_code == 201, del_ok.data
    cap = del_ok.data['standard_caption']
    assert 'Citizen Eco-Drive ×1' in cap
    assert '📞 Phone: +251911445566' in cap
    assert '💰 Price: 6,650 ETB (Item: 6,500 ETB · Box/Packaging: Watch Packaging: Small Watch Box (300 ETB) · Delivery: 150 ETB)' in cap
    assert '📍 Address: Atlas Street 12 (Bole)' in cap
    assert '👤 Customer:' not in cap

    # 3. Telegram Webhook auto-discovers channels from my_chat_member + /integrations/telegram/detect-chats/
    TelegramIdentity.objects.create(
        user=owner_user, telegram_user_id=900100, chat_id=900100, username='owner_tg', notifications_enabled=True
    )
    wh_res = api_client.post(
        '/api/v1/integrations/telegram/webhook/',
        {
            'update_id': 998877,
            'my_chat_member': {
                'chat': {'id': -1002198765432, 'title': 'MyGebeya Catalog', 'username': 'mygebeyacat', 'type': 'channel'},
                'from': {'id': 900100, 'username': 'owner_tg'},
                'new_chat_member': {'user': {'id': 999999, 'is_bot': True}, 'status': 'administrator', 'can_post_messages': True},
            },
        },
        format='json',
        HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN='webhook-secret-test-999',
    )
    assert wh_res.status_code == 200
    disc = TelegramDiscoveredChat.objects.get(chat_id='-1002198765432')
    assert disc.organization_id == org.id
    assert disc.can_post_messages is True

    class _FakeResp:
        def __init__(self, status_code=200, payload=None):
            self.status_code = status_code
            self._payload = payload or {}
            self.ok = 200 <= status_code < 300

        def json(self):
            return self._payload

    def fake_tg_get(url, params=None, timeout=6):
        if url.endswith('/getWebhookInfo'):
            return _FakeResp(200, {'ok': True, 'result': {'url': 'https://api.example.com/webhook'}})
        if url.endswith('/getMe'):
            return _FakeResp(200, {'ok': True, 'result': {'id': 999999, 'username': 'MyGebeyaFixBot'}})
        if url.endswith('/getChat'):
            cid = str((params or {}).get('chat_id', ''))
            if cid == '-1002198765432' or cid == '@mygebeyacat':
                return _FakeResp(200, {'ok': True, 'result': {'id': -1002198765432, 'type': 'channel', 'title': 'MyGebeya Catalog', 'username': 'mygebeyacat'}})
            return _FakeResp(400, {'ok': False, 'description': 'Bad Request: chat not found'})
        if url.endswith('/getChatMember'):
            return _FakeResp(200, {'ok': True, 'result': {'status': 'administrator', 'can_post_messages': True}})
        return _FakeResp(200, {'ok': True, 'result': []})

    api_client.force_authenticate(user=owner_user)
    with patch('apps.integrations.telegram.requests.get', side_effect=fake_tg_get):
        detect_res = api_client.post(
            '/api/v1/integrations/telegram/detect-chats/',
            {'chat_input': '2198765432', 'save_as_default': True},
            format='json',
        )
    assert detect_res.status_code == 200, detect_res.data
    assert detect_res.data['verification']['ok'] is True
    assert detect_res.data['verification']['chat_id'] == '-1002198765432'
    assert OrganizationSettings.objects.get(organization=org).telegram_posting_channel_id == '@mygebeyacat'

    # 4. Invite links and unreachable phone/personal @username give clear chat-not-found guidance instead of raw failure
    invite_err = api_client.post('/api/v1/integrations/telegram/send-photo/', {
        'product': str(watch.id), 'destination': 'chat', 'chat_id': 'https://t.me/+SecretInvite123',
    }, format='json')
    assert invite_err.status_code == 400
    assert 'chat not found' in str(invite_err.data).lower()

    phone_err = api_client.post('/api/v1/integrations/telegram/send-photo/', {
        'product': str(watch.id), 'destination': 'chat', 'chat_id': '0999887766',
    }, format='json')
    assert phone_err.status_code == 400
    assert 'chat not found' in str(phone_err.data).lower()

    # Sending to discovered @mygebeyacat or linked owner @owner_tg resolves numeric chat_id cleanly!
    sent_calls = []

    def fake_tg_post(url, data=None, json=None, files=None, timeout=12):
        sent_calls.append((url, data))
        return _FakeResp(200, {'ok': True, 'result': {'message_id': 5432}})

    with patch('apps.integrations.telegram.requests.post', side_effect=fake_tg_post):
        ok_chan = api_client.post('/api/v1/integrations/telegram/send-photo/', {
            'product': str(watch.id), 'destination': 'chat', 'chat_id': '@mygebeyacat',
        }, format='json')
        ok_ident = api_client.post('/api/v1/integrations/telegram/send-photo/', {
            'product': str(watch.id), 'destination': 'chat', 'chat_id': '@owner_tg',
        }, format='json')
    assert ok_chan.status_code == 200
    assert ok_ident.status_code == 200
    assert sent_calls[0][1]['chat_id'] == '-1002198765432'
    assert sent_calls[1][1]['chat_id'] == '900100'




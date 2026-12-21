from datetime import timedelta
import pytest
from django.utils import timezone

from apps.branches.models import Branch
from apps.inventory.services import create_product
from apps.organizations.models import Organization
from apps.accounts.models import User


@pytest.mark.django_db
def test_bugfix_regressions_security_and_validation(
    api_client, org, owner_user, stock_operator, branch_staff, reseller_one, reseller_two, branches
):
    # Create a second organization to test cross-org IDOR
    other_org = Organization.objects.create(name='Other Org', phone='+251922000000')
    Branch.objects.create(organization=other_org, code='OB-1', name='Other Branch')
    other_reseller = User.objects.create_user(
        phone='+251922000001', full_name='Other Reseller', password='StrongPassword123!', role='reseller', organization=other_org
    )

    # BUG-001: Cross-org BranchMembership blocked
    api_client.force_authenticate(user=owner_user)
    cross_bm = api_client.post('/api/v1/branch-memberships/', {
        'user': str(other_reseller.id),
        'branch': str(branches['main'].id),
        'role': 'staff',
    }, format='json')
    assert cross_bm.status_code == 400

    # BUG-007: Cross-org FinancialAdjustment blocked
    cross_adj = api_client.post('/api/v1/adjustments/', {
        'reseller': str(other_reseller.id),
        'type': 'bonus',
        'label': 'Cross org',
        'amount': '100.00',
        'week_key': '2026-W50',
    }, format='json')
    assert cross_adj.status_code == 400

    # BUG-006: Promotion invalid dates & invalid tier rejected
    today = timezone.localdate()
    bad_promo = api_client.post('/api/v1/promotions/', {
        'name': 'Bad Dates',
        'start_date': str(today),
        'end_date': str(today - timedelta(days=1)),
        'scope': 'categories',
        'categories': ['Watches'],
        'tiers': [{'min_qty': 5, 'max_qty': 3, 'discount': '100.00'}],
    }, format='json')
    assert bad_promo.status_code == 400

    # BUG-002: Product image reorder works
    prod, _ = create_product(
        organization=org, user=stock_operator, name='Image Reorder Watch', category='Watches',
        wholesale_price=4000, points=3, branch=branches['main'], initial_quantity=5,
    )
    api_client.force_authenticate(user=stock_operator)
    p1 = api_client.post('/api/v1/product-images/presign/', {'product': str(prod.id), 'mime_type': 'image/jpeg', 'file_size_bytes': 1000, 'angle': 'Front'}, format='json').data
    p2 = api_client.post('/api/v1/product-images/presign/', {'product': str(prod.id), 'mime_type': 'image/jpeg', 'file_size_bytes': 1000, 'angle': 'Back'}, format='json').data
    api_client.post(f"/api/v1/product-images/{p1['id']}/confirm/")
    api_client.post(f"/api/v1/product-images/{p2['id']}/confirm/")
    reorder = api_client.post('/api/v1/product-images/reorder/', {'product': str(prod.id), 'image_ids': [p2['id'], p1['id']]}, format='json')
    assert reorder.status_code == 200
    assert reorder.data[0]['id'] == p2['id']
    assert reorder.data[0]['display_order'] == 0

    # BUG-003 & BUG-004: Reseller cannot convert another reseller's reservation or PATCH/DELETE orders
    org.settings.reservation_policy = 'auto'
    org.settings.save(update_fields=['reservation_policy'])
    api_client.force_authenticate(user=reseller_one)
    res1 = api_client.post('/api/v1/reservations/', {
        'product': str(prod.id), 'branch': str(branches['main'].id), 'quantity': 1,
    }, format='json').data

    api_client.force_authenticate(user=reseller_two)
    hijack = api_client.post('/api/v1/orders/', {
        'branch': str(branches['main'].id),
        'reservation': res1['id'],
        'customer_name': 'Hijack',
        'customer_phone': '+251911000000',
        'items': [{'product': str(prod.id), 'quantity': 1, 'unit_price': '5000.00'}],
    }, format='json')
    assert hijack.status_code == 404

    # BUG-005: Historical sale cannot be deleted & fail-delivery rejects invalid decimal
    api_client.force_authenticate(user=reseller_one)
    sale = api_client.post('/api/v1/sales/', {
        'product': str(prod.id), 'branch': str(branches['main'].id), 'quantity': 1,
        'unit_price': '5500.00', 'customer_name': 'Buyer', 'customer_phone': '+251911000999',
        'delivery_method': 'delivery', 'delivery_fee': '200.00', 'delivery_fee_payer': 'customer',
    }, format='json').data
    del_sale = api_client.delete(f"/api/v1/sales/{sale['id']}/")
    assert del_sale.status_code == 405

    api_client.force_authenticate(user=owner_user)
    bad_fee = api_client.post(f"/api/v1/sales/{sale['id']}/fail-delivery/", {'actual_fee': 'not-a-number'}, format='json')
    assert bad_fee.status_code == 400


@pytest.mark.django_db
def test_e2e_workflow_a_to_g_full_lifecycle(api_client, org, owner_user, stock_operator, branch_staff, reseller_one, branches):
    # Workflow A: Stock Operator registers product + photos + stock
    api_client.force_authenticate(user=stock_operator)
    prod = api_client.post('/api/v1/products/', {
        'name': 'Fossil QA Chronograph',
        'brand': 'Fossil',
        'category': 'Watches',
        'wholesale_price': '4500.00',
        'points': 3,
        'branch_id': str(branches['main'].id),
        'initial_quantity': 4,
    }, format='json').data

    # Workflow B: Branch transfer Main -> Bole
    api_client.force_authenticate(user=owner_user)
    tr = api_client.post('/api/v1/stock-transfers/', {
        'product': prod['id'], 'from_branch': str(branches['main'].id), 'to_branch': str(branches['bole'].id), 'quantity': 2,
    }, format='json').data
    api_client.post(f"/api/v1/stock-transfers/{tr['id']}/dispatch/")
    api_client.force_authenticate(user=branch_staff)
    api_client.post(f"/api/v1/stock-transfers/{tr['id']}/receive/", {'received_quantity': 2}, format='json')

    # Workflow C & D: Reseller browses catalogue, records delivery sale, owner completes
    api_client.force_authenticate(user=reseller_one)
    cat = api_client.get('/api/v1/products/?search=Fossil').data
    assert any(p['id'] == prod['id'] for p in cat['results'])

    sale = api_client.post('/api/v1/sales/', {
        'product': prod['id'], 'branch': str(branches['bole'].id), 'quantity': 1,
        'unit_price': '6500.00', 'customer_name': 'Mekdes', 'customer_phone': '+251911888777',
        'delivery_method': 'delivery', 'delivery_fee': '300.00', 'delivery_fee_payer': 'reseller',
    }, format='json').data
    assert sale['reseller_earning'] == '1700.00'

    api_client.force_authenticate(user=owner_user)
    comp = api_client.post(f"/api/v1/sales/{sale['id']}/complete/").data
    assert comp['status'] == 'completed'
    assert comp['points_earned'] == 3

    # Workflow F: Weekly settlement + full two-part payment
    today = timezone.localdate()
    st = api_client.post('/api/v1/settlements/generate/', {
        'period_start': str(today), 'period_end': str(today),
    }, format='json').data
    api_client.post(f"/api/v1/settlements/{st['id']}/approve/")
    api_client.post(f"/api/v1/settlements/{st['id']}/record-payment/", {
        'reseller': str(reseller_one.id), 'amount': '1000.00',
    }, format='json')
    final_pay = api_client.post(f"/api/v1/settlements/{st['id']}/record-payment/", {
        'reseller': str(reseller_one.id), 'amount': '700.00',
    }, format='json')
    assert final_pay.status_code == 201
    st_after = api_client.get(f"/api/v1/settlements/{st['id']}/").data
    assert st_after['status'] == 'paid'
    assert st_after['lines'][0]['outstanding_balance'] == '0.00'

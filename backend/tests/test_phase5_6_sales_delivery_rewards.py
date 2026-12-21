from datetime import timedelta
import pytest
from django.utils import timezone

from apps.inventory.models import BranchStock
from apps.inventory.services import create_product


@pytest.mark.django_db
def test_delivery_sale_earnings_and_duplicate_completion_prevented(api_client, org, owner_user, reseller_one, branches):
    prod, _ = create_product(
        organization=org,
        user=owner_user,
        name='Fossil Grant Chronograph',
        category='Watches',
        wholesale_price=4500,
        points=3,
        branch=branches['main'],
        initial_quantity=5,
    )

    api_client.force_authenticate(user=reseller_one)
    # Delivery sale where reseller bears 350 ETB delivery fee
    sale_res = api_client.post('/api/v1/sales/', {
        'product': str(prod.id),
        'branch': str(branches['main'].id),
        'quantity': 1,
        'unit_price': '6500.00',
        'customer_name': 'Biniyam',
        'customer_phone': '+251911334455',
        'delivery_method': 'delivery',
        'delivery_fee_method': 'separate',
        'delivery_fee': '350.00',
        'delivery_fee_payer': 'reseller',
    }, format='json')
    assert sale_res.status_code == 201
    assert sale_res.data['status'] == 'pending-approval'
    assert sale_res.data['reseller_earning'] == '1650.00'
    assert sale_res.data['points_earned'] == 0

    # Complete sale as owner
    api_client.force_authenticate(user=owner_user)
    comp = api_client.post(f"/api/v1/sales/{sale_res.data['id']}/complete/")
    assert comp.status_code == 200
    assert comp.data['status'] == 'completed'
    assert comp.data['points_earned'] == 3

    # Duplicate completion rejected
    dup = api_client.post(f"/api/v1/sales/{sale_res.data['id']}/complete/")
    assert dup.status_code == 409

    # Check points balance
    api_client.force_authenticate(user=reseller_one)
    bal = api_client.get('/api/v1/points/balance/').data
    assert bal['balance'] == 3


@pytest.mark.django_db
def test_failed_delivery_keeps_stock_committed_until_physical_return(api_client, org, owner_user, reseller_one, branches):
    prod, _ = create_product(
        organization=org,
        user=owner_user,
        name='Perfume Noir',
        category='Perfumes',
        wholesale_price=2000,
        points=2,
        branch=branches['main'],
        initial_quantity=3,
    )
    api_client.force_authenticate(user=reseller_one)
    sale = api_client.post('/api/v1/sales/', {
        'product': str(prod.id),
        'branch': str(branches['main'].id),
        'quantity': 1,
        'unit_price': '3000.00',
        'customer_name': 'Sara',
        'customer_phone': '+251911556677',
        'delivery_method': 'delivery',
        'delivery_fee': '200.00',
        'delivery_fee_payer': 'customer',
    }, format='json').data

    api_client.force_authenticate(user=owner_user)
    fail = api_client.post(f"/api/v1/sales/{sale['id']}/fail-delivery/", {'reason': 'Unreachable'}, format='json')
    assert fail.status_code == 200
    bs = BranchStock.objects.get(product=prod, branch=branches['main'])
    assert bs.committed_quantity == 1
    assert bs.available_quantity == 2

    # Return without physical inspection -> stock NOT restored
    ret_no = api_client.post(f"/api/v1/sales/{sale['id']}/return/", {
        'quantity': 1,
        'reason': 'In transit back',
        'physical_returned': False,
    }, format='json')
    assert ret_no.status_code == 201
    assert ret_no.data['stock_restored'] is False
    bs.refresh_from_db()
    assert bs.available_quantity == 2

    # Physical return inspected -> stock restored
    ret_yes = api_client.post(f"/api/v1/sales/{sale['id']}/return/", {
        'quantity': 1,
        'reason': 'Returned intact',
        'physical_returned': True,
    }, format='json')
    assert ret_yes.status_code == 201
    assert ret_yes.data['stock_restored'] is True
    bs.refresh_from_db()
    assert bs.available_quantity == 3


@pytest.mark.django_db
def test_promotion_tier_and_completed_sale_return_reverses_points(api_client, org, owner_user, reseller_one, branches):
    prod, _ = create_product(
        organization=org,
        user=owner_user,
        name='Fossil Multi-Buy',
        category='Watches',
        wholesale_price=4000,
        points=3,
        branch=branches['main'],
        initial_quantity=10,
    )
    today = timezone.localdate()
    api_client.force_authenticate(user=owner_user)
    promo = api_client.post('/api/v1/promotions/', {
        'name': '5+ Watches Bonus',
        'start_date': str(today - timedelta(days=1)),
        'end_date': str(today + timedelta(days=5)),
        'scope': 'categories',
        'categories': ['Watches'],
        'min_quantity': 5,
        'per_item': False,
        'audience': 'reseller-incentive',
        'active': True,
        'tiers': [
            {'min_qty': 5, 'max_qty': 6, 'discount': '150.00'},
            {'min_qty': 7, 'max_qty': None, 'discount': '300.00'},
        ],
    }, format='json')
    assert promo.status_code == 201

    api_client.force_authenticate(user=reseller_one)
    sale = api_client.post('/api/v1/sales/', {
        'product': str(prod.id),
        'branch': str(branches['main'].id),
        'quantity': 5,
        'unit_price': '5000.00',
        'customer_name': 'Corporate Buyer',
        'customer_phone': '+251911778899',
        'delivery_method': 'pickup',
        'complete_immediately': True,
    }, format='json').data
    assert sale['status'] == 'completed'
    # Margin: (5000 - 4000) * 5 = 5000 + 150 promo bonus = 5150.00
    assert sale['reseller_earning'] == '5150.00'
    assert sale['points_earned'] == 15

    # Owner records physical return -> points reversed
    api_client.force_authenticate(user=owner_user)
    ret = api_client.post(f"/api/v1/sales/{sale['id']}/return/", {
        'quantity': 5,
        'reason': 'Order returned',
        'physical_returned': True,
    }, format='json')
    assert ret.status_code == 201
    assert ret.data['points_reversed'] == 15

    api_client.force_authenticate(user=reseller_one)
    assert api_client.get('/api/v1/points/balance/').data['balance'] == 0

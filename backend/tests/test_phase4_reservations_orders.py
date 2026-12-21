from datetime import timedelta
import pytest
from django.utils import timezone

from apps.inventory.models import BranchStock
from apps.inventory.services import create_product
from apps.orders.models import Reservation
from apps.orders.services import expire_overdue_reservations


@pytest.mark.django_db
def test_customer_interest_does_not_reserve_stock(api_client, org, owner_user, reseller_one, branches):
    prod, _ = create_product(
        organization=org,
        user=owner_user,
        name='Fossil Battery',
        category='Watches',
        wholesale_price=4000,
        points=3,
        branch=branches['main'],
        initial_quantity=1,
    )
    api_client.force_authenticate(user=reseller_one)
    res = api_client.post('/api/v1/interests/', {
        'product': str(prod.id),
        'customer_name': 'Abebe',
        'customer_phone': '+251911000001',
    }, format='json')
    assert res.status_code == 201
    bs = BranchStock.objects.get(product=prod, branch=branches['main'])
    assert bs.reserved_quantity == 0
    assert bs.available_quantity == 1


@pytest.mark.django_db
def test_last_piece_reservation_conflict_auto_policy(api_client, org, owner_user, reseller_one, reseller_two, branches):
    org.settings.reservation_policy = 'auto'
    org.settings.save(update_fields=['reservation_policy'])

    prod, _ = create_product(
        organization=org,
        user=owner_user,
        name='Last Piece Watch',
        category='Watches',
        wholesale_price=5000,
        points=4,
        branch=branches['main'],
        initial_quantity=1,
    )

    # Reseller 1 reserves last piece
    api_client.force_authenticate(user=reseller_one)
    r1 = api_client.post('/api/v1/reservations/', {
        'product': str(prod.id),
        'branch': str(branches['main'].id),
        'quantity': 1,
        'customer_name': 'Customer A',
    }, format='json')
    assert r1.status_code == 201
    assert r1.data['status'] == 'approved'

    # Reseller 2 tries to reserve the same last piece -> 409 Conflict
    api_client.force_authenticate(user=reseller_two)
    r2 = api_client.post('/api/v1/reservations/', {
        'product': str(prod.id),
        'branch': str(branches['main'].id),
        'quantity': 1,
        'customer_name': 'Customer B',
    }, format='json')
    assert r2.status_code == 409

    # Expire reservation -> stock released
    Reservation.objects.filter(id=r1.data['id']).update(expires_at=timezone.now() - timedelta(minutes=1))
    expired = expire_overdue_reservations()
    assert expired == 1
    bs = BranchStock.objects.get(product=prod, branch=branches['main'])
    assert bs.available_quantity == 1


@pytest.mark.django_db
def test_order_snapshots_preserved_after_product_edit(api_client, org, owner_user, reseller_one, branches):
    prod, _ = create_product(
        organization=org,
        user=owner_user,
        name='Original Name',
        category='Watches',
        wholesale_price=4500,
        points=3,
        branch=branches['main'],
        initial_quantity=5,
    )
    api_client.force_authenticate(user=reseller_one)
    order_res = api_client.post('/api/v1/orders/', {
        'branch': str(branches['main'].id),
        'customer_name': 'Hanna',
        'customer_phone': '+251911223344',
        'items': [{'product': str(prod.id), 'quantity': 2, 'unit_price': '6200.00'}],
    }, format='json')
    assert order_res.status_code == 201

    # Owner updates product price and name later
    prod.name = 'Updated Name'
    prod.wholesale_price = 5200
    prod.points = 10
    prod.save()

    fetched = api_client.get(f"/api/v1/orders/{order_res.data['id']}/").data
    item = fetched['items'][0]
    assert item['product_name_snapshot'] == 'Original Name'
    assert item['wholesale_price_snapshot'] == '4500.00'
    assert item['points_per_unit_snapshot'] == 3

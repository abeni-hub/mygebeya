from datetime import timedelta
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone

from apps.accounts.models import User
from apps.audit.models import AuditLog
from apps.inventory.models import BranchStock
from apps.inventory.services import create_product
from apps.notifications.models import Notification
from apps.orders.models import Reservation
from apps.rewards.models import Reward, RewardRedemption


@pytest.mark.django_db
def test_delivery_records_visible_for_direct_reseller_sales_and_status_updates(
    api_client, org, owner_user, reseller_one, branches
):
    prod, _ = create_product(
        organization=org, user=owner_user, name='Delivery Watch', category='Watches',
        wholesale_price=3000, points=2, branch=branches['main'], initial_quantity=5,
    )
    api_client.force_authenticate(user=reseller_one)
    sale = api_client.post('/api/v1/sales/', {
        'product': str(prod.id),
        'branch': str(branches['main'].id),
        'quantity': 1,
        'unit_price': '4200.00',
        'customer_name': 'Kebede',
        'customer_phone': '+251911667788',
        'delivery_method': 'delivery',
        'delivery_fee': '200.00',
        'delivery_fee_payer': 'customer',
        'customer_address': 'Bole',
    }, format='json')
    assert sale.status_code == 201
    sale_id = sale.data['id']

    # Reseller can see delivery record created by direct sale
    deliveries = api_client.get('/api/v1/delivery/')
    assert deliveries.status_code == 200
    assert len(deliveries.data['results']) == 1
    assert deliveries.data['results'][0]['sale_id'] == sale_id

    # Owner marks sale delivery in-transit then delivered via delivery-status endpoint
    api_client.force_authenticate(user=owner_user)
    transit = api_client.post(f'/api/v1/sales/{sale_id}/delivery-status/', {'delivery_status': 'in-transit'}, format='json')
    assert transit.status_code == 200
    assert transit.data['delivery_status'] == 'in-transit'

    done = api_client.post(f'/api/v1/sales/{sale_id}/delivery-status/', {'delivery_status': 'delivered'}, format='json')
    assert done.status_code == 200
    assert done.data['status'] == 'completed'
    assert done.data['delivery_status'] == 'delivered'


@pytest.mark.django_db
def test_reservation_to_order_releases_reserved_stock_and_blocks_unsafe_mutations(
    api_client, org, owner_user, branch_staff, reseller_one, branches
):
    org.settings.reservation_policy = 'auto'
    org.settings.save(update_fields=['reservation_policy'])

    prod, _ = create_product(
        organization=org, user=owner_user, name='Reserve Watch', category='Watches',
        wholesale_price=4000, points=3, branch=branches['main'], initial_quantity=2,
    )
    api_client.force_authenticate(user=reseller_one)
    res = api_client.post('/api/v1/reservations/', {
        'product': str(prod.id),
        'branch': str(branches['main'].id),
        'quantity': 1,
        'customer_name': 'Almaz',
    }, format='json').data
    bs = BranchStock.objects.get(product=prod, branch=branches['main'])
    assert bs.reserved_quantity == 1

    # DELETE/PATCH on reservation is blocked (405) so stock cannot leak
    assert api_client.delete(f"/api/v1/reservations/{res['id']}/").status_code == 405
    assert api_client.patch(f"/api/v1/reservations/{res['id']}/", {'quantity': 2}, format='json').status_code == 405

    # Converting reservation to order releases reserved hold and marks reservation converted
    order = api_client.post('/api/v1/orders/', {
        'branch': str(branches['main'].id),
        'reservation': res['id'],
        'customer_name': 'Almaz',
        'customer_phone': '+251911000123',
        'items': [{'product': str(prod.id), 'quantity': 1, 'unit_price': '5000.00'}],
    }, format='json')
    assert order.status_code == 201
    bs.refresh_from_db()
    assert bs.reserved_quantity == 0
    assert Reservation.objects.get(id=res['id']).status == Reservation.Status.CONVERTED

    # Re-using converted reservation fails with 409 Conflict
    dup_order = api_client.post('/api/v1/orders/', {
        'branch': str(branches['main'].id),
        'reservation': res['id'],
        'customer_name': 'Almaz',
        'customer_phone': '+251911000123',
        'items': [{'product': str(prod.id), 'quantity': 1, 'unit_price': '5000.00'}],
    }, format='json')
    assert dup_order.status_code == 409

    # StockTransfer PATCH/DELETE blocked & unauthorized branch cancel blocked
    api_client.force_authenticate(user=owner_user)
    tr = api_client.post('/api/v1/stock-transfers/', {
        'product': str(prod.id),
        'from_branch': str(branches['main'].id),
        'to_branch': str(branches['merkato'].id),
        'quantity': 1,
    }, format='json').data
    assert api_client.delete(f"/api/v1/stock-transfers/{tr['id']}/").status_code == 405
    api_client.force_authenticate(user=branch_staff)
    assert api_client.post(f"/api/v1/stock-transfers/{tr['id']}/cancel/").status_code == 403


@pytest.mark.django_db
def test_promotion_period_scope_and_reward_redemption_and_notifications(
    api_client, org, owner_user, reseller_one, branches
):
    prod, _ = create_product(
        organization=org, user=owner_user, name='Period Watch', category='Watches',
        wholesale_price=1000, points=10, branch=branches['main'], initial_quantity=10,
    )
    today = timezone.localdate()
    api_client.force_authenticate(user=owner_user)
    api_client.post('/api/v1/promotions/', {
        'name': 'Weekly Cumulative Watch Promo',
        'start_date': str(today - timedelta(days=1)),
        'end_date': str(today + timedelta(days=5)),
        'scope': 'categories',
        'categories': ['Watches'],
        'min_quantity': 3,
        'per_item': False,
        'period_scope': 'per-week',
        'audience': 'reseller-incentive',
        'active': True,
        'tiers': [{'min_qty': 3, 'max_qty': None, 'discount': '200.00'}],
    }, format='json')

    # Sale 1 (qty 2): below 3, no bonus
    api_client.force_authenticate(user=reseller_one)
    s1 = api_client.post('/api/v1/sales/', {
        'product': str(prod.id), 'branch': str(branches['main'].id), 'quantity': 2,
        'unit_price': '1500.00', 'customer_name': 'C1', 'customer_phone': '+251911000101',
        'complete_immediately': True,
    }, format='json').data
    assert s1['promotion_discount'] == '0.00'

    # Sale 2 (qty 1): cumulative weekly qty = 3 -> qualifies for +200.00 bonus
    s2 = api_client.post('/api/v1/sales/', {
        'product': str(prod.id), 'branch': str(branches['main'].id), 'quantity': 1,
        'unit_price': '1500.00', 'customer_name': 'C2', 'customer_phone': '+251911000102',
        'complete_immediately': True,
    }, format='json').data
    assert s2['promotion_discount'] == '200.00'

    # Redeem reward then reject -> points refunded
    reward = Reward.objects.create(organization=org, name='Test Reward', points_cost=20, active=True)
    redemption = api_client.post(f'/api/v1/rewards/{reward.id}/redeem/')
    assert redemption.status_code == 201
    assert api_client.get('/api/v1/points/balance/').data['balance'] == 10

    api_client.force_authenticate(user=owner_user)
    rej = api_client.post(f"/api/v1/reward-redemptions/{redemption.data['id']}/reject/")
    assert rej.status_code == 200
    assert rej.data['status'] == RewardRedemption.Status.REJECTED

    api_client.force_authenticate(user=reseller_one)
    assert api_client.get('/api/v1/points/balance/').data['balance'] == 30

    # Notifications and Audit logs were created
    assert Notification.objects.filter(organization=org).exists()
    assert AuditLog.objects.filter(organization=org).exists()


@pytest.mark.django_db
def test_superuser_auto_gets_organization_and_can_create_reseller_and_product(api_client):
    su = User.objects.create_superuser(phone='+251999111222', password='StrongPassword123!', full_name='Girum Admin')
    assert su.organization_id is not None
    assert su.role == User.Role.OWNER

    api_client.force_authenticate(user=su)
    reseller = api_client.post('/api/v1/users/', {
        'full_name': 'New Reseller',
        'phone': '+251911777000',
        'town': 'Bole',
        'role': 'reseller',
        'password': 'ResellerPass123!',
    }, format='json')
    assert reseller.status_code == 201

    branches = api_client.get('/api/v1/branches/').data['results']
    assert len(branches) >= 1

    product = api_client.post('/api/v1/products/', {
        'name': 'Admin Watch',
        'brand': 'Casio',
        'category': 'Watches',
        'wholesale_price': '3500.00',
        'points': 3,
        'branch_id': branches[0]['id'],
        'initial_quantity': 4,
    }, format='json')
    assert product.status_code == 201


@pytest.mark.django_db
def test_superuser_explicitly_without_organization_gets_clean_403_not_500(api_client):
    su = User.objects.create_superuser(
        phone='+251999000000', password='StrongPassword123!', full_name='Super Admin', organization=None
    )
    api_client.force_authenticate(user=su)
    res = api_client.get('/api/v1/organizations/current/')
    assert res.status_code == 403
    assert 'organization' in res.data['detail'].lower()
    assert api_client.get('/api/v1/products/').status_code == 403
    assert api_client.post('/api/v1/users/', {}).status_code == 403
    assert api_client.get('/api/v1/notifications/').status_code == 403


@pytest.mark.django_db
def test_health_endpoint_and_local_image_upload_fallback(api_client, org, owner_user, branches, settings, tmp_path):
    from django.core.files.storage import default_storage
    from django.utils.functional import empty

    settings.MEDIA_ROOT = str(tmp_path)
    default_storage._wrapped = empty
    health = api_client.get('/health/')
    assert health.status_code == 200
    assert health.json() == {'status': 'ok'}

    prod, _ = create_product(
        organization=org, user=owner_user, name='Local Photo Watch', category='Watches',
        wholesale_price=2500, points=2, branch=branches['main'], initial_quantity=2,
    )
    api_client.force_authenticate(user=owner_user)
    me = api_client.get('/api/v1/auth/me/').data
    assert me['telegram'] == {'linked': False, 'username': '', 'notifications_enabled': False}

    presign = api_client.post('/api/v1/product-images/presign/', {
        'product': str(prod.id),
        'mime_type': 'image/jpeg',
        'file_size_bytes': 128,
        'angle': 'Front',
        'is_primary': True,
    }, format='json')
    assert presign.status_code == 201
    assert presign.data['storage_mode'] == 'local'

    img_file = SimpleUploadedFile('watch.jpg', b'\xff\xd8\xff\xe0testjpeg', content_type='image/jpeg')
    up = api_client.post(f"/api/v1/product-images/{presign.data['id']}/upload/", {'file': img_file}, format='multipart')
    assert up.status_code == 200
    assert up.data['upload_status'] == 'confirmed'
    assert '/media/products/' in up.data['url']

    # Real raster upload via single-step upload-direct creates optimized WebP + thumbnail + immutable cache headers
    from io import BytesIO
    from PIL import Image

    buf = BytesIO()
    Image.new('RGB', (1600, 1200), color=(31, 102, 81)).save(buf, format='JPEG', quality=90)
    real_file = SimpleUploadedFile('real_watch.jpg', buf.getvalue(), content_type='image/jpeg')
    direct = api_client.post('/api/v1/product-images/upload-direct/', {
        'product': str(prod.id),
        'file': real_file,
        'is_primary': 'true',
        'display_order': '0',
    }, format='multipart')
    assert direct.status_code == 201
    assert direct.data['upload_status'] == 'confirmed'
    assert direct.data['thumbnail_url']
    assert direct.data['width'] <= 1400 and direct.data['height'] <= 1400

    media_path = direct.data['thumbnail_url'].split('http://testserver', 1)[-1]
    media_resp = api_client.get(media_path)
    assert media_resp.status_code == 200
    assert 'immutable' in media_resp.headers.get('Cache-Control', '')

import hashlib
import hmac
import json
import time
from urllib.parse import urlencode
import pytest
from django.utils import timezone

from apps.common.utils import week_key_of
from apps.inventory.services import create_product
from apps.sales.services import create_sale


def _build_telegram_init_data(bot_token: str, user_dict: dict) -> str:
    params = {
        'auth_date': str(int(time.time())),
        'user': json.dumps(user_dict, separators=(',', ':')),
    }
    data_check_string = '\n'.join(f'{k}={v}' for k, v in sorted(params.items()))
    secret_key = hmac.new(b'WebAppData', bot_token.encode('utf-8'), hashlib.sha256).digest()
    params['hash'] = hmac.new(secret_key, data_check_string.encode('utf-8'), hashlib.sha256).hexdigest()
    return urlencode(params)


@pytest.mark.django_db
def test_weekly_settlement_partial_payment_and_duplicate_prevention(api_client, org, owner_user, reseller_one, reseller_two, branches):
    prod, _ = create_product(
        organization=org,
        user=owner_user,
        name='Fossil Chronograph',
        category='Watches',
        wholesale_price=4000,
        points=3,
        branch=branches['main'],
        initial_quantity=10,
    )
    create_sale(
        organization=org,
        reseller=reseller_one,
        product=prod,
        branch=branches['main'],
        quantity=1,
        unit_price=5500,
        customer_name='Tesfaye',
        customer_phone='+251911000111',
        delivery_method='pickup',
        complete_immediately=True,
    )
    today = timezone.localdate()

    api_client.force_authenticate(user=owner_user)
    # Add approved bonus adjustment
    adj = api_client.post('/api/v1/adjustments/', {
        'reseller': str(reseller_one.id),
        'type': 'bonus',
        'label': 'Top seller bonus',
        'amount': '200.00',
        'week_key': week_key_of(today),
    }, format='json').data
    api_client.post(f"/api/v1/adjustments/{adj['id']}/approve/")

    # Generate settlement
    st = api_client.post('/api/v1/settlements/generate/', {
        'period_start': str(today),
        'period_end': str(today),
        'week_key': week_key_of(today),
    }, format='json')
    assert st.status_code == 201
    st_id = st.data['id']
    line = st.data['lines'][0]
    assert line['reseller_earnings'] == '1500.00'
    assert line['adjustments_total'] == '200.00'
    assert line['total_payable'] == '1700.00'

    # Duplicate settlement generation for same period finds no unsettled sales -> 400
    dup_st = api_client.post('/api/v1/settlements/generate/', {
        'period_start': str(today),
        'period_end': str(today),
        'week_key': week_key_of(today),
    }, format='json')
    assert dup_st.status_code == 400

    # Approve & record partial payment of 1000 ETB
    api_client.post(f'/api/v1/settlements/{st_id}/approve/')
    pay1 = api_client.post(f'/api/v1/settlements/{st_id}/record-payment/', {
        'reseller': str(reseller_one.id),
        'amount': '1000.00',
        'payment_method': 'telebirr',
        'reference': 'TX-1001',
    }, format='json')
    assert pay1.status_code == 201

    st_detail = api_client.get(f'/api/v1/settlements/{st_id}/').data
    assert st_detail['status'] == 'partially-paid'
    assert st_detail['lines'][0]['outstanding_balance'] == '700.00'

    # Reseller 2 cannot see Reseller 1's settlement or sales
    api_client.force_authenticate(user=reseller_two)
    r2_settlements = api_client.get('/api/v1/settlements/').data
    assert len(r2_settlements['results']) == 0
    r2_sales = api_client.get('/api/v1/sales/').data
    assert len(r2_sales['results']) == 0


@pytest.mark.django_db
def test_telegram_init_data_verification_and_account_takeover_prevention(api_client, settings, reseller_one, reseller_two):
    settings.TELEGRAM_BOT_TOKEN = '123456:TEST_BOT_TOKEN'
    init_data = _build_telegram_init_data(settings.TELEGRAM_BOT_TOKEN, {'id': 987654321, 'username': 'selam_tg', 'first_name': 'Selam'})

    api_client.force_authenticate(user=reseller_one)
    res = api_client.post('/api/v1/integrations/telegram/link/', {'init_data': init_data}, format='json')
    assert res.status_code == 200
    assert res.data['telegram_user_id'] == 987654321

    # Reseller 2 cannot link the same Telegram ID
    api_client.force_authenticate(user=reseller_two)
    takeover = api_client.post('/api/v1/integrations/telegram/link/', {'init_data': init_data}, format='json')
    assert takeover.status_code == 409

    # Tampered init_data rejected
    bad = api_client.post('/api/v1/integrations/telegram/link/', {'init_data': init_data + 'x'}, format='json')
    assert bad.status_code == 400


@pytest.mark.django_db
def test_openapi_schema_and_audit_log_access(api_client, owner_user, stock_operator):
    api_client.force_authenticate(user=stock_operator)
    assert api_client.get('/api/v1/audit/').status_code == 403

    api_client.force_authenticate(user=owner_user)
    assert api_client.get('/api/v1/audit/').status_code == 200
    schema_res = api_client.get('/api/schema/')
    assert schema_res.status_code == 200

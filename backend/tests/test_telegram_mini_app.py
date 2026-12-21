import hashlib
import hmac
import json
import time
from urllib.parse import urlencode
import pytest

from apps.integrations.models import TelegramIdentity
from apps.inventory.services import create_product


def _sign_init_data(bot_token: str, user_dict: dict, *, auth_date: int | None = None, start_param: str = '') -> str:
    params = {
        'auth_date': str(auth_date if auth_date is not None else int(time.time())),
        'user': json.dumps(user_dict, separators=(',', ':')),
    }
    if start_param:
        params['start_param'] = start_param
    data_check_string = '\n'.join(f'{k}={v}' for k, v in sorted(params.items()))
    secret_key = hmac.new(b'WebAppData', bot_token.encode('utf-8'), hashlib.sha256).digest()
    params['hash'] = hmac.new(secret_key, data_check_string.encode('utf-8'), hashlib.sha256).hexdigest()
    return urlencode(params)


@pytest.mark.django_db
def test_telegram_auth_validation_and_unknown_or_inactive_users(api_client, settings, reseller_one):
    settings.TELEGRAM_BOT_TOKEN = '999999:TEST_TOKEN'
    settings.TELEGRAM_AUTH_MAX_AGE = 300

    # 1. Missing init_data
    assert api_client.post('/api/v1/auth/telegram/', {}, format='json').status_code == 400

    # 2. Invalid hash
    valid = _sign_init_data(settings.TELEGRAM_BOT_TOKEN, {'id': 111222, 'username': 'selam'})
    assert api_client.post('/api/v1/auth/telegram/', {'init_data': valid + 'tamper'}, format='json').status_code == 400

    # 3. Expired auth_date
    expired = _sign_init_data(settings.TELEGRAM_BOT_TOKEN, {'id': 111222}, auth_date=int(time.time()) - 1000)
    assert api_client.post('/api/v1/auth/telegram/', {'init_data': expired}, format='json').status_code == 400

    # 4. Unknown Telegram account -> 403 telegram_not_linked
    unknown_res = api_client.post('/api/v1/auth/telegram/', {'init_data': valid}, format='json')
    assert unknown_res.status_code == 403
    assert unknown_res.data['code'] == 'telegram_not_linked'

    # 5. Link account, then deactivate user -> 403 account_inactive
    api_client.force_authenticate(user=reseller_one)
    link_res = api_client.post('/api/v1/auth/telegram/link/', {'init_data': valid, 'notifications_enabled': True}, format='json')
    assert link_res.status_code == 200
    assert link_res.data['notifications_enabled'] is True

    reseller_one.is_active = False
    reseller_one.save(update_fields=['is_active'])
    api_client.force_authenticate(user=None)
    inactive_res = api_client.post('/api/v1/auth/telegram/', {'init_data': valid}, format='json')
    assert inactive_res.status_code == 403
    assert inactive_res.data['code'] == 'account_inactive'


@pytest.mark.django_db
def test_telegram_auth_issues_tokens_for_all_roles_and_unlink(
    api_client, settings, owner_user, stock_operator, branch_staff, reseller_one
):
    settings.TELEGRAM_BOT_TOKEN = '999999:TEST_TOKEN'
    role_users = [
        (owner_user, 1001, 'owner'),
        (stock_operator, 1002, 'stock-operator'),
        (branch_staff, 1003, 'branch-staff'),
        (reseller_one, 1004, 'reseller'),
    ]
    for user, tg_id, expected_role in role_users:
        TelegramIdentity.objects.create(user=user, telegram_user_id=tg_id, username=f'u{tg_id}')
        init_data = _sign_init_data(settings.TELEGRAM_BOT_TOKEN, {'id': tg_id, 'username': f'u{tg_id}'}, start_param='sales')
        res = api_client.post('/api/v1/auth/telegram/', {'init_data': init_data}, format='json')
        assert res.status_code == 200
        assert res.data['user']['role'] == expected_role
        assert res.data['start_param'] == 'sales'
        assert 'access' in res.data and 'refresh' in res.data

    # Unlink reseller_one
    api_client.force_authenticate(user=reseller_one)
    unlink = api_client.post('/api/v1/auth/telegram/unlink/')
    assert unlink.status_code == 200
    assert not TelegramIdentity.objects.filter(user=reseller_one).exists()


@pytest.mark.django_db
def test_telegram_webhook_security_commands_dedup_and_e2e_sale(
    api_client, settings, org, owner_user, reseller_one, branches
):
    settings.TELEGRAM_BOT_TOKEN = '999999:TEST_TOKEN'
    settings.TELEGRAM_WEBHOOK_SECRET = 'super-secret-webhook-token'
    settings.TELEGRAM_MINI_APP_URL = 'https://miniapp.aurora.et'

    # 1. Invalid webhook secret rejected
    bad_wh = api_client.post('/api/v1/integrations/telegram/webhook/', {'update_id': 1}, format='json')
    assert bad_wh.status_code == 403

    # 2. Unknown user /start
    wh_unknown = api_client.post(
        '/api/v1/integrations/telegram/webhook/',
        {
            'update_id': 101,
            'message': {'chat': {'id': 55501, 'type': 'private'}, 'from': {'id': 55501}, 'text': '/start'},
        },
        format='json',
        HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=settings.TELEGRAM_WEBHOOK_SECRET,
    )
    assert wh_unknown.status_code == 200
    assert wh_unknown.data['reply']['reply_markup']['inline_keyboard'][0][0]['text'] == 'Open Reseller App'

    # 3. Duplicate update_id ignored
    dup = api_client.post(
        '/api/v1/integrations/telegram/webhook/',
        {'update_id': 101, 'message': {'chat': {'id': 55501, 'type': 'private'}, 'from': {'id': 55501}, 'text': '/start'}},
        format='json',
        HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=settings.TELEGRAM_WEBHOOK_SECRET,
    )
    assert dup.status_code == 200
    assert dup.data.get('duplicate') is True

    # 4. Group chat ignored
    grp = api_client.post(
        '/api/v1/integrations/telegram/webhook/',
        {'update_id': 102, 'message': {'chat': {'id': -100999, 'type': 'supergroup'}, 'from': {'id': 55501}, 'text': '/app'}},
        format='json',
        HTTP_X_TELEGRAM_BOT_API_SECRET_TOKEN=settings.TELEGRAM_WEBHOOK_SECRET,
    )
    assert grp.status_code == 200
    assert grp.data.get('ignored_group') is True

    # 5. E2E: Linked reseller launches Mini App, authenticates, and records a sale
    TelegramIdentity.objects.create(user=reseller_one, telegram_user_id=777888, username='selam_reseller')
    prod, _ = create_product(
        organization=org, user=owner_user, name='MiniApp Watch', category='Watches',
        wholesale_price=3000, points=2, branch=branches['main'], initial_quantity=5,
    )
    init_data = _sign_init_data(settings.TELEGRAM_BOT_TOKEN, {'id': 777888, 'username': 'selam_reseller'})
    auth_res = api_client.post('/api/v1/auth/telegram/', {'init_data': init_data}, format='json')
    assert auth_res.status_code == 200

    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {auth_res.data['access']}")
    sale_res = api_client.post('/api/v1/sales/', {
        'product': str(prod.id),
        'branch': str(branches['main'].id),
        'quantity': 1,
        'unit_price': '4200.00',
        'customer_name': 'Telegram Customer',
        'customer_phone': '+251911223344',
        'delivery_method': 'pickup',
    }, format='json')
    assert sale_res.status_code == 201
    assert sale_res.data['reseller_earning'] == '1200.00'


@pytest.mark.django_db
def test_reseller_self_registration_pending_approval_and_username_login(api_client, settings, org, owner_user):
    settings.TELEGRAM_BOT_TOKEN = '999999:TEST_TOKEN'
    settings.TELEGRAM_AUTH_MAX_AGE = 300

    init_data = _sign_init_data(
        settings.TELEGRAM_BOT_TOKEN,
        {'id': 444555, 'username': 'AbebePartner', 'first_name': 'Abebe'},
    )

    # 1. Self-register inside Telegram Mini App -> pending owner approval
    reg_res = api_client.post('/api/v1/auth/register/', {
        'full_name': 'Abebe Kebede',
        'phone': '+251911556677',
        'town': 'Piassa',
        'telegram_username': '@ignored_override',
        'password': 'PartnerPassword123!',
        'init_data': init_data,
    }, format='json')
    assert reg_res.status_code == 201
    assert reg_res.data['pending_approval'] is True
    assert reg_res.data['user']['is_active'] is False
    assert reg_res.data['user']['telegram_username'] == 'AbebePartner'
    user_id = reg_res.data['user']['id']

    # 2. Cannot sign in by password or Telegram auto-auth until Owner approves
    pending_login = api_client.post('/api/v1/auth/login/', {
        'identifier': '@abebepartner',
        'password': 'PartnerPassword123!',
    }, format='json')
    assert pending_login.status_code == 400

    pending_tg = api_client.post('/api/v1/auth/telegram/', {'init_data': init_data}, format='json')
    assert pending_tg.status_code == 403
    assert pending_tg.data['code'] == 'account_inactive'

    # 3. '@' alone must never match blank usernames
    blank_at = api_client.post('/api/v1/auth/login/', {'identifier': '@', 'password': 'PartnerPassword123!'}, format='json')
    assert blank_at.status_code == 400

    # 4. Owner approves reseller
    api_client.force_authenticate(user=owner_user)
    approve_res = api_client.post(f'/api/v1/users/{user_id}/activate/', {}, format='json')
    assert approve_res.status_code == 200
    assert approve_res.data['is_active'] is True

    # 5. Approved reseller can sign in using cached @telegram_username OR auto-login via Telegram initData
    api_client.force_authenticate(user=None)
    login_at = api_client.post('/api/v1/auth/login/', {
        'identifier': '@AbebePartner',
        'password': 'PartnerPassword123!',
    }, format='json')
    assert login_at.status_code == 200
    assert login_at.data['user']['telegram_username'] == 'AbebePartner'

    auto_tg = api_client.post('/api/v1/auth/telegram/', {'init_data': init_data}, format='json')
    assert auto_tg.status_code == 200
    assert auto_tg.data['user']['id'] == user_id


@pytest.mark.django_db
def test_self_registration_targets_populated_org_when_empty_superuser_org_exists(api_client):
    from apps.accounts.models import User
    from apps.branches.models import Branch
    from apps.inventory.models import Product
    from apps.organizations.models import Organization

    empty_first_org = Organization.objects.create(name='Empty Early Shop', phone='+251900000001')
    active_org = Organization.objects.create(name='Aurora Style House', phone='+251911100100')
    shop_owner = User.objects.create_user(
        phone='+251911100100',
        email='owner@aurora.et',
        full_name='Kidus Haile',
        role=User.Role.OWNER,
        organization=active_org,
        password='OwnerPassword123!',
    )
    active_org.owner = shop_owner
    active_org.save(update_fields=['owner'])
    Branch.objects.create(organization=active_org, code='BR-01', name='Main Shop')
    Product.objects.create(
        organization=active_org,
        code='PRD-01',
        name='Fossil Watch',
        wholesale_price='4500.00',
    )

    reg_res = api_client.post('/api/v1/auth/register/', {
        'full_name': 'Hanna Tesfaye',
        'phone': '+251911223344',
        'town': 'Bole',
        'telegram_username': '@hannapartner',
        'password': 'PartnerPassword123!',
    }, format='json')
    assert reg_res.status_code == 201
    reseller_id = reg_res.data['user']['id']
    assert reg_res.data['user']['organization'] == active_org.id
    assert reg_res.data['user']['organization'] != empty_first_org.id

    # Pending login unwraps string detail cleanly
    pending_login = api_client.post('/api/v1/auth/login/', {
        'identifier': '0911223344',
        'password': 'PartnerPassword123!',
    }, format='json')
    assert pending_login.status_code == 400
    assert isinstance(pending_login.data['detail'], str)
    assert 'pending owner approval' in pending_login.data['detail'].lower()

    # Owner of Aurora Style House sees and approves the pending reseller
    api_client.force_authenticate(user=shop_owner)
    listed = api_client.get('/api/v1/users/?role=reseller')
    assert listed.status_code == 200
    assert any(u['id'] == reseller_id and u['is_active'] is False for u in listed.data['results'])
    approved = api_client.post(f'/api/v1/users/{reseller_id}/activate/', {}, format='json')
    assert approved.status_code == 200

    # Reseller can sign in using local phone alias OR @telegram_username
    api_client.force_authenticate(user=None)
    phone_login = api_client.post('/api/v1/auth/login/', {
        'identifier': '0911223344',
        'password': 'PartnerPassword123!',
    }, format='json')
    assert phone_login.status_code == 200

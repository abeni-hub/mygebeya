import pytest


@pytest.mark.django_db
def test_login_and_refresh_and_logout(api_client, owner_user):
    res = api_client.post('/api/v1/auth/login/', {
        'identifier': 'owner@aurora.et',
        'password': 'StrongPassword123!',
    }, format='json')
    assert res.status_code == 200
    assert 'access' in res.data and 'refresh' in res.data
    assert res.data['user']['role'] == 'owner'

    refresh_res = api_client.post('/api/v1/auth/refresh/', {'refresh': res.data['refresh']}, format='json')
    assert refresh_res.status_code == 200
    assert 'access' in refresh_res.data

    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {refresh_res.data['access']}")
    me_res = api_client.get('/api/v1/auth/me/')
    assert me_res.status_code == 200
    assert me_res.data['full_name'] == 'Kidus Haile'

    logout_res = api_client.post('/api/v1/auth/logout/', {'refresh': refresh_res.data['refresh']}, format='json')
    assert logout_res.status_code == 200


@pytest.mark.django_db
def test_deactivated_user_cannot_login(api_client, reseller_one):
    reseller_one.is_active = False
    reseller_one.save(update_fields=['is_active'])
    res = api_client.post('/api/v1/auth/login/', {
        'phone': reseller_one.phone,
        'password': 'StrongPassword123!',
    }, format='json')
    assert res.status_code == 400


@pytest.mark.django_db
def test_invalid_credentials_rejected(api_client, owner_user):
    res = api_client.post('/api/v1/auth/login/', {
        'phone': owner_user.phone,
        'password': 'WrongPassword!',
    }, format='json')
    assert res.status_code == 400


@pytest.mark.django_db
def test_reseller_cannot_create_branch_or_manage_users(api_client, reseller_one):
    api_client.force_authenticate(user=reseller_one)
    res_branch = api_client.post('/api/v1/branches/', {'name': 'Rogue Branch'}, format='json')
    assert res_branch.status_code == 403

    res_users = api_client.get('/api/v1/users/')
    assert res_users.status_code == 403


@pytest.mark.django_db
def test_owner_can_create_branch_and_assign_staff(api_client, owner_user, branch_staff):
    api_client.force_authenticate(user=owner_user)
    res = api_client.post('/api/v1/branches/', {
        'name': 'Kazanchis Branch',
        'city': 'Addis Ababa',
        'area': 'Kazanchis',
    }, format='json')
    assert res.status_code == 201
    branch_id = res.data['id']

    assign_res = api_client.post('/api/v1/branch-memberships/', {
        'user': str(branch_staff.id),
        'branch': branch_id,
        'role': 'staff',
    }, format='json')
    assert assign_res.status_code == 201

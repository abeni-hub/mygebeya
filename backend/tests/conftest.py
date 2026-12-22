import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.accounts.models import ResellerProfile, User
from apps.branches.models import Branch, BranchMembership, BranchSettings
from apps.organizations.models import Organization, OrganizationSettings


@pytest.fixture
def org(db):
    organization = Organization.objects.create(name='Aurora Style House', phone='+251911100100')
    OrganizationSettings.objects.create(
        organization=organization,
        shop_name='Aurora Style House',
        owner_name='Kidus Haile',
        phone='+251911100100',
    )
    return organization


@pytest.fixture
def owner_user(org):
    user = User.objects.create_user(
        phone='+251911100100',
        email='owner@aurora.et',
        full_name='Kidus Haile',
        password='StrongPassword123!',
        role=User.Role.OWNER,
        organization=org,
    )
    org.owner = user
    org.save(update_fields=['owner'])
    return user


@pytest.fixture
def stock_operator(org):
    return User.objects.create_user(
        phone='+251911100101',
        email='stock@aurora.et',
        full_name='Abdi StockOp',
        password='StrongPassword123!',
        role=User.Role.STOCK_OPERATOR,
        organization=org,
    )


@pytest.fixture
def branches(org):
    b1 = Branch.objects.create(organization=org, code='BR-01', name='Main Shop', city='Addis Ababa')
    b2 = Branch.objects.create(organization=org, code='BR-02', name='Bole Branch', city='Addis Ababa')
    b3 = Branch.objects.create(organization=org, code='BR-03', name='Merkato Branch', city='Addis Ababa')
    for b in (b1, b2, b3):
        BranchSettings.objects.create(branch=b)
    return {'main': b1, 'bole': b2, 'merkato': b3}


@pytest.fixture
def branch_staff(org, branches):
    user = User.objects.create_user(
        phone='+251911200200',
        email='bole@aurora.et',
        full_name='Rediet Assefa',
        password='StrongPassword123!',
        role=User.Role.BRANCH_STAFF,
        organization=org,
    )
    BranchMembership.objects.create(user=user, branch=branches['bole'], role=BranchMembership.BranchRole.MANAGER)
    return user


@pytest.fixture
def reseller_one(org):
    user = User.objects.create_user(
        phone='+251911400401',
        email='selam@reseller.et',
        full_name='Selam Bekele',
        password='StrongPassword123!',
        role=User.Role.RESELLER,
        organization=org,
    )
    ResellerProfile.objects.create(user=user, code='RS-001', town='Bole')
    return user


@pytest.fixture
def reseller_two(org):
    user = User.objects.create_user(
        phone='+251911400402',
        email='dawit@reseller.et',
        full_name='Dawit Mengistu',
        password='StrongPassword123!',
        role=User.Role.RESELLER,
        organization=org,
    )
    ResellerProfile.objects.create(user=user, code='RS-002', town='Piassa')
    return user


@pytest.fixture(autouse=True)
def clear_throttle_cache():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def api_client():
    return APIClient()

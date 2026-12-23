from datetime import timedelta
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import ResellerProfile, User
from apps.branches.models import Branch, BranchMembership, BranchSettings
from apps.delivery.models import DeliveryZone
from apps.inventory.models import Product, ProductImage
from apps.inventory.services import create_product
from apps.organizations.models import Organization, OrganizationSettings
from apps.promotions.models import DiscountTier, Promotion
from apps.rewards.models import Reward


DEMO_USERS = [
    ('+251911100100', 'owner@aurora.et', 'Kidus Haile', User.Role.OWNER, ''),
    ('+251911100101', 'stock@aurora.et', 'Abdi Tadesse', User.Role.STOCK_OPERATOR, ''),
    ('+251911200200', 'bole@aurora.et', 'Rediet Assefa', User.Role.BRANCH_STAFF, ''),
    ('+251911400401', 'selam@reseller.et', 'Selam Bekele', User.Role.RESELLER, 'Bole'),
    ('+251911400402', 'dawit@reseller.et', 'Dawit Mengistu', User.Role.RESELLER, 'Piassa'),
]


class Command(BaseCommand):
    help = 'Seed idempotent local development data (Aurora Style House).'

    @transaction.atomic
    def handle(self, *args, **options):
        org, _ = Organization.objects.get_or_create(
            name='Aurora Style House',
            defaults={'phone': '+251911100100', 'currency': 'ETB'},
        )
        OrganizationSettings.objects.get_or_create(
            organization=org,
            defaults={
                'shop_name': 'Aurora Style House',
                'owner_name': 'Kidus Haile',
                'phone': '+251911100100',
                'currency': 'ETB',
            },
        )

        users = {}
        for phone, email, full_name, role, town in DEMO_USERS:
            user, created = User.objects.get_or_create(
                phone=phone,
                defaults={'email': email, 'full_name': full_name, 'role': role, 'organization': org},
            )
            if created:
                user.set_password('DemoPass123!')
                user.save(update_fields=['password'])
            if role == User.Role.RESELLER:
                ResellerProfile.objects.get_or_create(
                    user=user,
                    defaults={'code': f'RS-{phone[-3:]}', 'town': town},
                )
            users[role + ':' + phone] = user

        owner = users[f'{User.Role.OWNER}:+251911100100']
        if not org.owner_id:
            org.owner = owner
            org.save(update_fields=['owner'])

        # Ensure any superuser created before seeding is also linked to the shop organization.
        User.objects.filter(is_superuser=True, organization__isnull=True).update(organization=org)

        b1, _ = Branch.objects.get_or_create(
            organization=org,
            code='BR-01',
            defaults={'name': 'Main Shop', 'area': 'Bole Medhanialem', 'city': 'Addis Ababa', 'phone': '+251911100100', 'staff_name': 'Kidus Haile'},
        )
        b2, _ = Branch.objects.get_or_create(
            organization=org,
            code='BR-02',
            defaults={'name': 'Bole Branch', 'area': 'Bole Atlas', 'city': 'Addis Ababa', 'phone': '+251911200200', 'staff_name': 'Rediet Assefa'},
        )
        for b in (b1, b2):
            BranchSettings.objects.get_or_create(branch=b)
        BranchMembership.objects.get_or_create(
            user=users[f'{User.Role.BRANCH_STAFF}:+251911200200'],
            branch=b2,
            defaults={'role': BranchMembership.BranchRole.MANAGER},
        )

        if not Product.objects.filter(organization=org).exists():
            p1, _ = create_product(
                organization=org, user=owner, name='Fossil Grant Chronograph', brand='Fossil',
                model='Grant Chronograph', variant='Black Leather 44mm', category='Watches',
                wholesale_price=4500, points=3, branch=b1, initial_quantity=8,
                description='Classic Roman numeral chronograph watch with genuine leather strap.',
            )
            ProductImage.objects.create(
                product=p1, storage_key='seed/fossil-grant', is_primary=True, angle='Front',
                url='https://images.pexels.com/photos/8839887/pexels-photo-8839887.jpeg?auto=compress&cs=tinysrgb&h=650&w=940',
                alt='Fossil Grant Chronograph',
            )
            p2, _ = create_product(
                organization=org, user=owner, name='Noir Oud Eau de Parfum', brand='Aurora Scents',
                model='Noir Oud', variant='100ml', category='Perfumes',
                wholesale_price=2400, points=2, branch=b2, initial_quantity=12,
                description='Long-lasting woody amber fragrance.',
            )
            ProductImage.objects.create(
                product=p2, storage_key='seed/noir-oud', is_primary=True, angle='Front',
                url='https://images.pexels.com/photos/36339051/pexels-photo-36339051.jpeg?auto=compress&cs=tinysrgb&h=650&w=940',
                alt='Noir Oud Perfume',
            )

        for z_name, sub_city, fee in [('Bole', 'Bole', 200), ('Piassa', 'Arada', 150), ('CMC / Ayat', 'Yeka', 300)]:
            DeliveryZone.objects.get_or_create(
                organization=org, name=z_name, defaults={'sub_city': sub_city, 'estimated_fee': fee}
            )

        if not Promotion.objects.filter(organization=org).exists():
            today = timezone.localdate()
            promo = Promotion.objects.create(
                organization=org, name='Multi-Buy Watch Bonus', start_date=today - timedelta(days=1),
                end_date=today + timedelta(days=30), scope=Promotion.Scope.CATEGORIES,
                categories=['Watches'], min_quantity=5, per_item=False,
                audience=Promotion.Audience.RESELLER_INCENTIVE, active=True,
            )
            DiscountTier.objects.create(promotion=promo, min_qty=5, max_qty=6, discount=150)
            DiscountTier.objects.create(promotion=promo, min_qty=7, max_qty=None, discount=300)

        Reward.objects.get_or_create(organization=org, name='100 ETB Airtime', defaults={'points_cost': 50, 'active': True})
        Reward.objects.get_or_create(organization=org, name='Branded Shop Tote', defaults={'points_cost': 150, 'active': True})

        from apps.inventory.services import seed_packaging_option_templates
        seed_packaging_option_templates(organization=org)

        self.stdout.write(self.style.SUCCESS('Demo data ready. Login password for all demo users: DemoPass123!'))

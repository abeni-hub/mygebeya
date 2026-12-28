from decimal import Decimal
from rest_framework import serializers

from apps.inventory.models import Product
from .matching import normalize_str_list, product_matches_target
from .models import DiscountTier, Promotion, PromotionRule
from .services import is_promotion_active_at


class DiscountTierSerializer(serializers.ModelSerializer):
    class Meta:
        model = DiscountTier
        fields = ['id', 'min_qty', 'max_qty', 'discount']


class PromotionRuleSerializer(serializers.ModelSerializer):
    product_name = serializers.SerializerMethodField()
    product_code = serializers.SerializerMethodField()

    class Meta:
        model = PromotionRule
        fields = [
            'id',
            'target_type',
            'product',
            'product_name',
            'product_code',
            'category',
            'brand',
            'source_tag',
            'discount_type',
            'discount_value',
            'display_order',
        ]
        read_only_fields = ['id', 'product_name', 'product_code']

    def get_product_name(self, obj) -> str:
        return obj.product.name if obj.product_id else ''

    def get_product_code(self, obj) -> str:
        return obj.product.code if obj.product_id else ''


class PromotionSerializer(serializers.ModelSerializer):
    tiers = DiscountTierSerializer(many=True, required=False)
    rules = PromotionRuleSerializer(many=True, required=False)
    is_live_now = serializers.SerializerMethodField()
    matching_product_count = serializers.SerializerMethodField()

    class Meta:
        model = Promotion
        fields = [
            'id',
            'name',
            'description',
            'start_date',
            'end_date',
            'daily_start_time',
            'daily_end_time',
            'scope',
            'products',
            'categories',
            'brands',
            'tags',
            'min_quantity',
            'per_item',
            'period_scope',
            'audience',
            'discount_type',
            'discount_value',
            'active',
            'is_live_now',
            'matching_product_count',
            'tiers',
            'rules',
            'created_at',
        ]
        read_only_fields = ['id', 'is_live_now', 'matching_product_count', 'created_at']

    def get_is_live_now(self, obj: Promotion) -> bool:
        return is_promotion_active_at(obj)

    def get_matching_product_count(self, obj: Promotion) -> int:
        org_prods = self.context.get('org_products')
        if org_prods is None:
            org_prods = list(
                Product.objects.filter(organization_id=obj.organization_id)
                .exclude(status=Product.Status.ARCHIVED)
            )
        if obj.scope == Promotion.Scope.CUSTOM_BUNDLE:
            rules = list(obj.rules.all())
            matched = set()
            for prod in org_prods:
                for r in rules:
                    if r.target_type == 'product' and r.product_id == prod.id:
                        matched.add(prod.id)
                        break
                    if r.target_type == 'category' and r.category and product_matches_target(
                        product=prod, scope='categories', categories=[r.category]
                    ):
                        matched.add(prod.id)
                        break
                    if r.target_type == 'brand' and r.brand and product_matches_target(
                        product=prod, scope='categories', brands=[r.brand]
                    ):
                        matched.add(prod.id)
                        break
                    if r.target_type == 'tag' and r.source_tag and product_matches_target(
                        product=prod, scope='categories', tags=[r.source_tag]
                    ):
                        matched.add(prod.id)
                        break
            return len(matched)

        prod_ids = {p.id for p in obj.products.all()}
        return sum(
            1
            for prod in org_prods
            if product_matches_target(
                product=prod,
                scope=obj.scope,
                product_ids=prod_ids,
                categories=obj.categories,
                brands=obj.brands,
                tags=obj.tags,
            )
        )

    def _validate_discount_rule(self, dtype: str, val: Decimal, field_name: str):
        if dtype == Promotion.DiscountType.PERCENT_OFF:
            if val <= Decimal('0.00') or val > Decimal('100.00'):
                raise serializers.ValidationError({field_name: 'Percentage off must be greater than 0 and at most 100.'})
        elif dtype == Promotion.DiscountType.FIXED_OFF:
            if val <= Decimal('0.00'):
                raise serializers.ValidationError({field_name: 'Fixed discount amount must be greater than 0 ETB.'})
        elif dtype == Promotion.DiscountType.OVERRIDE_PRICE:
            if val < Decimal('0.00'):
                raise serializers.ValidationError({field_name: 'Override price cannot be negative.'})

    def validate(self, attrs):
        start = attrs.get('start_date', getattr(self.instance, 'start_date', None))
        end = attrs.get('end_date', getattr(self.instance, 'end_date', None))
        if start and end and end < start:
            raise serializers.ValidationError({'end_date': 'end_date must be on or after start_date.'})

        t_start = attrs.get('daily_start_time', getattr(self.instance, 'daily_start_time', None))
        t_end = attrs.get('daily_end_time', getattr(self.instance, 'daily_end_time', None))
        if (t_start is None) != (t_end is None):
            raise serializers.ValidationError({
                'daily_end_time': 'Provide both daily_start_time and daily_end_time for a Happy Hour window.'
            })

        for tier in attrs.get('tiers', []):
            if tier.get('max_qty') is not None and tier['max_qty'] < tier['min_qty']:
                raise serializers.ValidationError({'tiers': 'max_qty must be >= min_qty.'})

        if 'brands' in attrs:
            attrs['brands'] = normalize_str_list(attrs['brands'])
        if 'tags' in attrs:
            attrs['tags'] = normalize_str_list(attrs['tags'])
        if 'categories' in attrs:
            attrs['categories'] = normalize_str_list(attrs['categories'])

        audience = attrs.get('audience', getattr(self.instance, 'audience', Promotion.Audience.RESELLER_INCENTIVE))
        scope = attrs.get('scope', getattr(self.instance, 'scope', Promotion.Scope.PRODUCTS))
        dtype = attrs.get('discount_type', getattr(self.instance, 'discount_type', Promotion.DiscountType.NONE))
        dval = Decimal(attrs.get('discount_value', getattr(self.instance, 'discount_value', Decimal('0.00'))))

        products_in = attrs.get('products', None)
        if products_in is None and self.instance is not None:
            products_in = list(self.instance.products.all())
        categories_in = attrs.get('categories', getattr(self.instance, 'categories', []))
        brands_in = attrs.get('brands', getattr(self.instance, 'brands', []))
        tags_in = attrs.get('tags', getattr(self.instance, 'tags', []))
        rules_in = attrs.get('rules', None)

        if scope == Promotion.Scope.SINGLE_PRODUCT and products_in is not None and len(products_in) != 1:
            raise serializers.ValidationError({'products': 'Select exactly 1 product for a single-product promotion.'})
        if scope == Promotion.Scope.PRODUCTS and products_in is not None and len(products_in) == 0:
            raise serializers.ValidationError({'products': 'Pick at least one product.'})
        if scope == Promotion.Scope.CATEGORIES and not (categories_in or brands_in or tags_in):
            raise serializers.ValidationError({
                'categories': 'Select at least one category, brand, or source tag.'
            })

        if scope == Promotion.Scope.CUSTOM_BUNDLE:
            effective_rules = rules_in if rules_in is not None else (
                list(self.instance.rules.all()) if self.instance else []
            )
            if not effective_rules:
                raise serializers.ValidationError({'rules': 'Add at least one product/category discount rule to the custom bundle.'})
            for r in (rules_in or []):
                ttype = r.get('target_type', 'product')
                if ttype == 'product' and not r.get('product'):
                    raise serializers.ValidationError({'rules': 'Every product rule in a bundle must select a product.'})
                if ttype == 'category' and not (r.get('category') or '').strip():
                    raise serializers.ValidationError({'rules': 'Every category rule in a bundle must specify a category.'})
                if ttype == 'brand' and not (r.get('brand') or '').strip():
                    raise serializers.ValidationError({'rules': 'Every brand rule in a bundle must specify a brand.'})
                if ttype == 'tag' and not (r.get('source_tag') or '').strip():
                    raise serializers.ValidationError({'rules': 'Every tag rule in a bundle must specify a source tag.'})
                self._validate_discount_rule(
                    r.get('discount_type', Promotion.DiscountType.FIXED_OFF),
                    Decimal(r.get('discount_value', 0)),
                    'rules',
                )
        elif audience == Promotion.Audience.CUSTOMER_DISCOUNT:
            if dtype == Promotion.DiscountType.NONE:
                raise serializers.ValidationError({'discount_type': 'Choose Fixed Off, Percentage Off, or Fixed Override Price.'})
            self._validate_discount_rule(dtype, dval, 'discount_value')

        return attrs

    def create(self, validated_data):
        tiers_data = validated_data.pop('tiers', [])
        rules_data = validated_data.pop('rules', [])
        products_data = validated_data.pop('products', [])
        promo = Promotion.objects.create(**validated_data)
        if products_data:
            promo.products.set(products_data)
        for t in tiers_data:
            DiscountTier.objects.create(promotion=promo, **t)
        for idx, r in enumerate(rules_data):
            PromotionRule.objects.create(promotion=promo, display_order=r.pop('display_order', idx), **r)
        return promo

    def update(self, instance, validated_data):
        tiers_data = validated_data.pop('tiers', None)
        rules_data = validated_data.pop('rules', None)
        products_data = validated_data.pop('products', None)
        for attr, val in validated_data.items():
            setattr(instance, attr, val)
        instance.save()
        if products_data is not None:
            instance.products.set(products_data)
        if tiers_data is not None:
            instance.tiers.all().delete()
            for t in tiers_data:
                DiscountTier.objects.create(promotion=instance, **t)
        if rules_data is not None:
            instance.rules.all().delete()
            for idx, r in enumerate(rules_data):
                PromotionRule.objects.create(promotion=instance, display_order=r.pop('display_order', idx), **r)
        return instance

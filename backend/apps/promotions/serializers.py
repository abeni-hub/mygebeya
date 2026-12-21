from rest_framework import serializers
from .models import DiscountTier, Promotion


class DiscountTierSerializer(serializers.ModelSerializer):
    class Meta:
        model = DiscountTier
        fields = ['id', 'min_qty', 'max_qty', 'discount']


class PromotionSerializer(serializers.ModelSerializer):
    tiers = DiscountTierSerializer(many=True)

    class Meta:
        model = Promotion
        fields = [
            'id',
            'name',
            'description',
            'start_date',
            'end_date',
            'scope',
            'products',
            'categories',
            'min_quantity',
            'per_item',
            'period_scope',
            'audience',
            'active',
            'tiers',
            'created_at',
        ]
        read_only_fields = ['id', 'created_at']

    def validate(self, attrs):
        start = attrs.get('start_date', getattr(self.instance, 'start_date', None))
        end = attrs.get('end_date', getattr(self.instance, 'end_date', None))
        if start and end and end < start:
            raise serializers.ValidationError({'end_date': 'end_date must be on or after start_date.'})
        for tier in attrs.get('tiers', []):
            if tier.get('max_qty') is not None and tier['max_qty'] < tier['min_qty']:
                raise serializers.ValidationError({'tiers': 'max_qty must be >= min_qty.'})
        return attrs

    def create(self, validated_data):
        tiers_data = validated_data.pop('tiers', [])
        products_data = validated_data.pop('products', [])
        promo = Promotion.objects.create(**validated_data)
        if products_data:
            promo.products.set(products_data)
        for t in tiers_data:
            DiscountTier.objects.create(promotion=promo, **t)
        return promo

    def update(self, instance, validated_data):
        tiers_data = validated_data.pop('tiers', None)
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
        return instance

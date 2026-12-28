from decimal import Decimal
from rest_framework import serializers

from apps.promotions.matching import normalize_str_list
from .challenges import (
    _reward_summary,
    build_challenge_leaderboard,
    build_challenge_progress_for_reseller,
)
from .models import (
    ChallengeAchievement,
    PointTransaction,
    Reward,
    RewardRedemption,
    SalesChallenge,
)


class PointTransactionSerializer(serializers.ModelSerializer):
    reseller_name = serializers.CharField(source='reseller.full_name', read_only=True)

    class Meta:
        model = PointTransaction
        fields = ['id', 'reseller', 'reseller_name', 'sale', 'kind', 'label', 'points', 'created_at']
        read_only_fields = fields


class RewardSerializer(serializers.ModelSerializer):
    class Meta:
        model = Reward
        fields = ['id', 'name', 'description', 'points_cost', 'active', 'created_at']
        read_only_fields = ['id', 'created_at']


class RewardRedemptionSerializer(serializers.ModelSerializer):
    reward_name = serializers.CharField(source='reward.name', read_only=True)

    class Meta:
        model = RewardRedemption
        fields = ['id', 'reward', 'reward_name', 'reseller', 'points_spent', 'status', 'created_at']
        read_only_fields = fields


class ChallengeAchievementSerializer(serializers.ModelSerializer):
    challenge_name = serializers.CharField(source='challenge.name', read_only=True)
    reseller_name = serializers.CharField(source='reseller.full_name', read_only=True)

    class Meta:
        model = ChallengeAchievement
        fields = [
            'id',
            'challenge',
            'challenge_name',
            'reseller',
            'reseller_name',
            'period_key',
            'progress_quantity',
            'bonus_points_awarded',
            'prize_status',
            'prize_note_snapshot',
            'unlocked_at',
            'fulfilled_at',
        ]
        read_only_fields = fields


class SalesChallengeSerializer(serializers.ModelSerializer):
    reward_summary = serializers.SerializerMethodField()
    my_progress = serializers.SerializerMethodField()
    reseller_progress = serializers.SerializerMethodField()

    class Meta:
        model = SalesChallenge
        fields = [
            'id',
            'name',
            'description',
            'timeframe',
            'start_date',
            'end_date',
            'scope',
            'products',
            'categories',
            'brands',
            'tags',
            'target_quantity',
            'reward_type',
            'bonus_points',
            'points_multiplier',
            'prize_note',
            'active',
            'reward_summary',
            'my_progress',
            'reseller_progress',
            'created_at',
        ]
        read_only_fields = ['id', 'reward_summary', 'my_progress', 'reseller_progress', 'created_at']

    def get_reward_summary(self, obj: SalesChallenge) -> str:
        return _reward_summary(obj)

    def get_my_progress(self, obj: SalesChallenge):
        request = self.context.get('request')
        if not (request and request.user.is_authenticated and request.user.role == 'reseller'):
            return None
        return build_challenge_progress_for_reseller(challenge=obj, reseller=request.user)

    def get_reseller_progress(self, obj: SalesChallenge):
        request = self.context.get('request')
        if not (request and request.user.is_authenticated and request.user.role != 'reseller'):
            return []
        return build_challenge_leaderboard(challenge=obj)

    def validate(self, attrs):
        start = attrs.get('start_date', getattr(self.instance, 'start_date', None))
        end = attrs.get('end_date', getattr(self.instance, 'end_date', None))
        if start and end and end < start:
            raise serializers.ValidationError({'end_date': 'end_date must be on or after start_date.'})

        if 'categories' in attrs:
            attrs['categories'] = normalize_str_list(attrs['categories'])
        if 'brands' in attrs:
            attrs['brands'] = normalize_str_list(attrs['brands'])
        if 'tags' in attrs:
            attrs['tags'] = normalize_str_list(attrs['tags'])

        scope = attrs.get('scope', getattr(self.instance, 'scope', SalesChallenge.Scope.ALL))
        products_in = attrs.get('products', None)
        if products_in is None and self.instance is not None:
            products_in = list(self.instance.products.all())
        cats = attrs.get('categories', getattr(self.instance, 'categories', []))
        brands = attrs.get('brands', getattr(self.instance, 'brands', []))
        tags = attrs.get('tags', getattr(self.instance, 'tags', []))

        if scope == SalesChallenge.Scope.SINGLE_PRODUCT and products_in is not None and len(products_in) != 1:
            raise serializers.ValidationError({'products': 'Select exactly 1 product for a single-product challenge.'})
        if scope == SalesChallenge.Scope.PRODUCTS and products_in is not None and len(products_in) == 0:
            raise serializers.ValidationError({'products': 'Pick at least one product for this challenge.'})
        if scope == SalesChallenge.Scope.CATEGORIES and not (cats or brands or tags):
            raise serializers.ValidationError({'categories': 'Pick at least one category, brand, or source tag.'})

        reward_type = attrs.get('reward_type', getattr(self.instance, 'reward_type', SalesChallenge.RewardType.BONUS_POINTS))
        bonus_pts = int(attrs.get('bonus_points', getattr(self.instance, 'bonus_points', 0)))
        mult = Decimal(attrs.get('points_multiplier', getattr(self.instance, 'points_multiplier', Decimal('1.00'))))
        prize = (attrs.get('prize_note', getattr(self.instance, 'prize_note', '')) or '').strip()

        if reward_type == SalesChallenge.RewardType.BONUS_POINTS and bonus_pts <= 0:
            raise serializers.ValidationError({'bonus_points': 'Enter bonus points greater than 0.'})
        if reward_type == SalesChallenge.RewardType.MULTIPLIER and mult <= Decimal('1.00'):
            raise serializers.ValidationError({'points_multiplier': 'Point multiplier must be greater than 1.0x (e.g. 2).'})
        if reward_type == SalesChallenge.RewardType.PRIZE and not prize:
            raise serializers.ValidationError({'prize_note': 'Describe the physical or custom prize.'})
        return attrs

    def create(self, validated_data):
        products_data = validated_data.pop('products', [])
        challenge = SalesChallenge.objects.create(**validated_data)
        if products_data:
            challenge.products.set(products_data)
        return challenge

    def update(self, instance, validated_data):
        products_data = validated_data.pop('products', None)
        for attr, val in validated_data.items():
            setattr(instance, attr, val)
        instance.save()
        if products_data is not None:
            instance.products.set(products_data)
        return instance

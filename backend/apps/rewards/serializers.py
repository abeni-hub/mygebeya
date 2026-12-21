from rest_framework import serializers
from .models import PointTransaction, Reward, RewardRedemption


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

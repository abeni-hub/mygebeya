from rest_framework import serializers
from .models import Branch, BranchMembership, BranchSettings


class BranchSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = BranchSettings
        fields = ['allow_reseller_pickup', 'allow_transfers', 'low_stock_threshold_override']


class BranchSerializer(serializers.ModelSerializer):
    settings = BranchSettingsSerializer(read_only=True)

    class Meta:
        model = Branch
        fields = [
            'id',
            'code',
            'name',
            'area',
            'address',
            'city',
            'phone',
            'description',
            'staff_name',
            'active',
            'settings',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']
        extra_kwargs = {'code': {'required': False, 'allow_blank': True}}


class BranchMembershipSerializer(serializers.ModelSerializer):
    user_name = serializers.CharField(source='user.full_name', read_only=True)
    branch_name = serializers.CharField(source='branch.name', read_only=True)

    class Meta:
        model = BranchMembership
        fields = ['id', 'user', 'user_name', 'branch', 'branch_name', 'role', 'is_active', 'created_at']
        read_only_fields = ['id', 'created_at']

    def validate(self, attrs):
        request = self.context.get('request')
        if request and request.user.is_authenticated:
            org_id = request.user.organization_id
            user = attrs.get('user')
            branch = attrs.get('branch')
            if user and user.organization_id != org_id:
                raise serializers.ValidationError({'user': 'User does not belong to your organization.'})
            if branch and branch.organization_id != org_id:
                raise serializers.ValidationError({'branch': 'Branch does not belong to your organization.'})
        return attrs

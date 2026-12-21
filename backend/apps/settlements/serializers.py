from decimal import Decimal
from rest_framework import serializers
from .models import FinancialAdjustment, Settlement, SettlementLine, SettlementPayment


class SettlementLineSerializer(serializers.ModelSerializer):
    reseller_name = serializers.CharField(source='reseller.full_name', read_only=True)
    total_payable = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    outstanding_balance = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)

    class Meta:
        model = SettlementLine
        fields = [
            'id',
            'reseller',
            'reseller_name',
            'sales_total',
            'reseller_earnings',
            'adjustments_total',
            'total_payable',
            'paid_total',
            'outstanding_balance',
            'points_earned',
            'sales_count',
        ]


class SettlementPaymentSerializer(serializers.ModelSerializer):
    reseller_name = serializers.CharField(source='reseller.full_name', read_only=True)

    class Meta:
        model = SettlementPayment
        fields = [
            'id',
            'reseller',
            'reseller_name',
            'amount',
            'kind',
            'payment_method',
            'reference',
            'paid_at',
            'note',
        ]


class SettlementSerializer(serializers.ModelSerializer):
    lines = serializers.SerializerMethodField()
    payments = serializers.SerializerMethodField()

    class Meta:
        model = Settlement
        fields = [
            'id',
            'week_key',
            'period_start',
            'period_end',
            'status',
            'approved_at',
            'lines',
            'payments',
            'created_at',
        ]

    def get_lines(self, obj: Settlement):
        request = self.context.get('request')
        qs = obj.lines.select_related('reseller').all()
        if request and request.user.role == 'reseller':
            qs = qs.filter(reseller=request.user)
        return SettlementLineSerializer(qs, many=True).data

    def get_payments(self, obj: Settlement):
        request = self.context.get('request')
        qs = obj.payments.select_related('reseller').all()
        if request and request.user.role == 'reseller':
            qs = qs.filter(reseller=request.user)
        return SettlementPaymentSerializer(qs, many=True).data


class GenerateSettlementSerializer(serializers.Serializer):
    period_start = serializers.DateField()
    period_end = serializers.DateField()
    week_key = serializers.CharField(required=False, allow_blank=True, default='')


class RecordPaymentInputSerializer(serializers.Serializer):
    reseller = serializers.UUIDField()
    amount = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal('0.01'))
    payment_method = serializers.CharField(required=False, default='bank-transfer')
    reference = serializers.CharField(required=False, allow_blank=True, default='')
    note = serializers.CharField(required=False, allow_blank=True, default='')


class FinancialAdjustmentSerializer(serializers.ModelSerializer):
    reseller_name = serializers.CharField(source='reseller.full_name', read_only=True)

    class Meta:
        model = FinancialAdjustment
        fields = [
            'id',
            'reseller',
            'reseller_name',
            'sale',
            'settlement',
            'type',
            'label',
            'amount',
            'status',
            'week_key',
            'created_at',
        ]
        read_only_fields = ['id', 'settlement', 'status', 'created_at']

    def validate(self, attrs):
        request = self.context.get('request')
        if request and request.user.is_authenticated:
            org_id = request.user.organization_id
            reseller = attrs.get('reseller')
            sale = attrs.get('sale')
            if reseller and reseller.organization_id != org_id:
                raise serializers.ValidationError({'reseller': 'Reseller does not belong to your organization.'})
            if sale and sale.organization_id != org_id:
                raise serializers.ValidationError({'sale': 'Sale does not belong to your organization.'})
        return attrs

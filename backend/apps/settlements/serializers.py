from decimal import Decimal
from rest_framework import serializers
from .commission_reports import compute_live_reconciliation
from .models import (
    FinancialAdjustment,
    Settlement,
    SettlementLine,
    SettlementPayment,
    WeeklyCommissionReport,
    WeeklyCommissionReportItem,
)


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


class WeeklyCommissionReportItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = WeeklyCommissionReportItem
        fields = [
            'id',
            'sale',
            'sale_date',
            'completed_at_snapshot',
            'product_name_snapshot',
            'product_code_snapshot',
            'quantity',
            'selling_total',
            'cost_total',
            'deduction_total',
            'promotion_bonus',
            'commission_amount',
            'points_earned',
            'packaging_summary',
        ]


class WeeklyCommissionReportSerializer(serializers.ModelSerializer):
    reseller_name = serializers.CharField(source='reseller.full_name', read_only=True)
    reseller_phone = serializers.CharField(source='reseller.phone', read_only=True)
    submitted_by_name = serializers.SerializerMethodField()
    reconciled_by_name = serializers.SerializerMethodField()
    items = WeeklyCommissionReportItemSerializer(many=True, read_only=True)
    live_comparison = serializers.SerializerMethodField()

    class Meta:
        model = WeeklyCommissionReport
        fields = [
            'id',
            'reseller',
            'reseller_name',
            'reseller_phone',
            'week_key',
            'period_start',
            'period_end',
            'revision_number',
            'parent_report',
            'is_latest',
            'revision_reason',
            'status',
            'sales_count',
            'gross_sales_total',
            'wholesale_cost_total',
            'deductions_total',
            'promotion_bonus_total',
            'total_commission',
            'earned_points',
            'bonus_points',
            'total_weekly_points',
            'bank_name',
            'bank_account_number',
            'bank_account_name',
            'rendered_message',
            'submission_destination',
            'submitted_at',
            'submitted_by',
            'submitted_by_name',
            'delivery_result',
            'delivery_error',
            'reconciliation_status',
            'reconciliation_notes',
            'reconciled_by',
            'reconciled_by_name',
            'reconciled_at',
            'items',
            'live_comparison',
            'created_at',
            'updated_at',
        ]

    def get_submitted_by_name(self, obj) -> str:
        return obj.submitted_by.full_name if obj.submitted_by_id else ''

    def get_reconciled_by_name(self, obj) -> str:
        return obj.reconciled_by.full_name if obj.reconciled_by_id else ''

    def get_live_comparison(self, obj):
        request = self.context.get('request')
        if request and request.user.is_authenticated and request.user.role == 'owner':
            return compute_live_reconciliation(obj)
        return None


class GenerateCommissionReportSerializer(serializers.Serializer):
    period_start = serializers.DateField(required=False, allow_null=True)
    period_end = serializers.DateField(required=False, allow_null=True)
    reseller = serializers.UUIDField(required=False, allow_null=True)
    refresh = serializers.BooleanField(required=False, default=False)


class SubmitCommissionReportSerializer(serializers.Serializer):
    destination = serializers.ChoiceField(
        choices=[
            WeeklyCommissionReport.Destination.OWNER_USERNAME,
            WeeklyCommissionReport.Destination.OWNER_GROUP,
            WeeklyCommissionReport.Destination.OWNER_PRIVATE,
            WeeklyCommissionReport.Destination.BOTH,
        ]
    )


class ReviseCommissionReportSerializer(serializers.Serializer):
    reason = serializers.CharField(min_length=3, max_length=500)


class ReconcileCommissionReportSerializer(serializers.Serializer):
    reconciliation_status = serializers.ChoiceField(
        choices=[
            WeeklyCommissionReport.ReconciliationStatus.MATCHED,
            WeeklyCommissionReport.ReconciliationStatus.DISCREPANCY,
        ]
    )
    reconciliation_notes = serializers.CharField(required=False, allow_blank=True, default='')

from django.shortcuts import get_object_or_404
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.accounts.models import User
from apps.common.permissions import HasOrganization, IsOwner
from .commission_reports import (
    get_or_generate_commission_report,
    reconcile_commission_report,
    revise_commission_report,
    submit_commission_report,
)
from .models import FinancialAdjustment, Settlement, WeeklyCommissionReport
from .serializers import (
    FinancialAdjustmentSerializer,
    GenerateCommissionReportSerializer,
    GenerateSettlementSerializer,
    ReconcileCommissionReportSerializer,
    RecordPaymentInputSerializer,
    ReviseCommissionReportSerializer,
    SettlementPaymentSerializer,
    SettlementSerializer,
    SubmitCommissionReportSerializer,
    WeeklyCommissionReportSerializer,
)
from .services import approve_settlement, generate_settlement, record_settlement_payment


class SettlementViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = SettlementSerializer
    filterset_fields = ['status', 'week_key']

    def get_permissions(self):
        if self.action in ('generate', 'approve', 'record_payment'):
            return [IsOwner()]
        return [HasOrganization()]

    def get_queryset(self):
        qs = Settlement.objects.filter(organization=self.request.user.organization)
        if self.request.user.role == 'reseller':
            qs = qs.filter(lines__reseller=self.request.user).distinct()
        return qs

    @action(detail=False, methods=['post'])
    def generate(self, request):
        serializer = GenerateSettlementSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        settlement = generate_settlement(
            organization=request.user.organization,
            user=request.user,
            **serializer.validated_data,
        )
        return Response(SettlementSerializer(settlement, context={'request': request}).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'])
    def approve(self, request, pk=None):
        settlement = approve_settlement(settlement=self.get_object(), user=request.user)
        return Response(SettlementSerializer(settlement, context={'request': request}).data)

    @action(detail=True, methods=['post'], url_path='record-payment')
    def record_payment(self, request, pk=None):
        serializer = RecordPaymentInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        reseller = get_object_or_404(User, id=data['reseller'], organization=request.user.organization)
        payment = record_settlement_payment(
            settlement=self.get_object(),
            reseller=reseller,
            amount=data['amount'],
            payment_method=data['payment_method'],
            reference=data['reference'],
            note=data['note'],
            user=request.user,
        )
        return Response(SettlementPaymentSerializer(payment).data, status=status.HTTP_201_CREATED)


class FinancialAdjustmentViewSet(viewsets.ModelViewSet):
    serializer_class = FinancialAdjustmentSerializer
    filterset_fields = ['reseller', 'status', 'type', 'week_key']

    def get_permissions(self):
        if self.action in ('create', 'update', 'partial_update', 'destroy', 'approve', 'reject'):
            return [IsOwner()]
        return [HasOrganization()]

    def get_queryset(self):
        qs = FinancialAdjustment.objects.filter(organization=self.request.user.organization).select_related('reseller')
        if self.request.user.role == 'reseller':
            qs = qs.filter(reseller=self.request.user)
        return qs

    def perform_create(self, serializer):
        serializer.save(organization=self.request.user.organization)

    @action(detail=True, methods=['post'])
    def approve(self, request, pk=None):
        adj = self.get_object()
        adj.status = FinancialAdjustment.Status.APPROVED
        adj.approved_by = request.user
        adj.save(update_fields=['status', 'approved_by', 'updated_at'])
        return Response(FinancialAdjustmentSerializer(adj).data)

    @action(detail=True, methods=['post'])
    def reject(self, request, pk=None):
        adj = self.get_object()
        adj.status = FinancialAdjustment.Status.REJECTED
        adj.approved_by = request.user
        adj.save(update_fields=['status', 'approved_by', 'updated_at'])
        return Response(FinancialAdjustmentSerializer(adj).data)


class WeeklyCommissionReportViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = WeeklyCommissionReportSerializer
    filterset_fields = ['reseller', 'status', 'reconciliation_status', 'week_key', 'is_latest']

    def get_permissions(self):
        if self.action == 'reconcile':
            return [IsOwner()]
        return [HasOrganization()]

    def get_queryset(self):
        qs = (
            WeeklyCommissionReport.objects.filter(organization=self.request.user.organization)
            .select_related('reseller', 'submitted_by', 'reconciled_by')
            .prefetch_related('items')
        )
        if self.request.user.role == 'reseller':
            qs = qs.filter(reseller=self.request.user)
        elif self.request.user.role != 'owner':
            return qs.none()
        return qs

    @action(detail=False, methods=['post'])
    def generate(self, request):
        serializer = GenerateCommissionReportSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        target_reseller = request.user
        if request.user.role == 'owner':
            if not data.get('reseller'):
                return Response({'detail': 'Specify a reseller ID.'}, status=status.HTTP_400_BAD_REQUEST)
            target_reseller = get_object_or_404(
                User,
                id=data['reseller'],
                organization=request.user.organization,
                role=User.Role.RESELLER,
            )
        elif request.user.role != 'reseller':
            return Response({'detail': 'Only resellers or owners can generate commission reports.'}, status=status.HTTP_403_FORBIDDEN)

        report = get_or_generate_commission_report(
            organization=request.user.organization,
            reseller=target_reseller,
            period_start=data.get('period_start'),
            period_end=data.get('period_end'),
            refresh=data.get('refresh', False),
        )
        return Response(WeeklyCommissionReportSerializer(report, context={'request': request}).data)

    @action(detail=True, methods=['post'])
    def submit(self, request, pk=None):
        report = self.get_object()
        if request.user.role == 'reseller' and report.reseller_id != request.user.id:
            return Response({'detail': 'Not allowed.'}, status=status.HTTP_403_FORBIDDEN)
        serializer = SubmitCommissionReportSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        updated = submit_commission_report(
            report=report,
            destination=serializer.validated_data['destination'],
            actor=request.user,
        )
        payload = WeeklyCommissionReportSerializer(updated, context={'request': request}).data
        if updated.status == WeeklyCommissionReport.Status.FAILED:
            return Response(
                {'detail': updated.delivery_error or 'Telegram delivery failed.', 'report': payload},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        return Response(payload)

    @action(detail=True, methods=['post'])
    def revise(self, request, pk=None):
        report = self.get_object()
        if request.user.role == 'reseller' and report.reseller_id != request.user.id:
            return Response({'detail': 'Not allowed.'}, status=status.HTTP_403_FORBIDDEN)
        serializer = ReviseCommissionReportSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        new_report = revise_commission_report(
            report=report,
            user=request.user,
            reason=serializer.validated_data['reason'],
        )
        return Response(
            WeeklyCommissionReportSerializer(new_report, context={'request': request}).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=['post'])
    def reconcile(self, request, pk=None):
        serializer = ReconcileCommissionReportSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        updated = reconcile_commission_report(
            report=self.get_object(),
            user=request.user,
            reconciliation_status=data['reconciliation_status'],
            notes=data.get('reconciliation_notes', ''),
        )
        return Response(WeeklyCommissionReportSerializer(updated, context={'request': request}).data)

from django.shortcuts import get_object_or_404
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.accounts.models import User
from apps.common.permissions import HasOrganization, IsOwner
from .models import FinancialAdjustment, Settlement
from .serializers import (
    FinancialAdjustmentSerializer,
    GenerateSettlementSerializer,
    RecordPaymentInputSerializer,
    SettlementPaymentSerializer,
    SettlementSerializer,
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

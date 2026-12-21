from decimal import Decimal, InvalidOperation
from django.db.models import Q
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.common.permissions import HasOrganization, IsOwner
from .models import DeliveryRecord, DeliveryZone
from .serializers import DeliveryRecordSerializer, DeliveryZoneSerializer


class DeliveryZoneViewSet(viewsets.ModelViewSet):
    serializer_class = DeliveryZoneSerializer
    filterset_fields = ['active', 'sub_city']
    search_fields = ['name', 'name_am', 'sub_city']

    def get_permissions(self):
        if self.action in ('create', 'update', 'partial_update', 'destroy'):
            return [IsOwner()]
        return [HasOrganization()]

    def get_queryset(self):
        qs = DeliveryZone.objects.filter(organization=self.request.user.organization)
        if self.request.user.role == 'reseller':
            qs = qs.filter(active=True)
        return qs

    def perform_create(self, serializer):
        serializer.save(organization=self.request.user.organization)


class DeliveryRecordViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = DeliveryRecordSerializer
    filterset_fields = ['status', 'method', 'fee_payer', 'zone']

    def get_permissions(self):
        if self.action in ('update_fee',):
            return [IsOwner()]
        return [HasOrganization()]

    def get_queryset(self):
        qs = DeliveryRecord.objects.filter(organization=self.request.user.organization).select_related(
            'zone', 'order', 'sale'
        )
        if self.request.user.role == 'reseller':
            qs = qs.filter(Q(order__reseller=self.request.user) | Q(sale__reseller=self.request.user)).distinct()
        return qs

    @action(detail=True, methods=['post'], url_path='update-fee')
    def update_fee(self, request, pk=None):
        rec = self.get_object()
        actual_fee = request.data.get('actual_fee')
        if actual_fee is not None:
            try:
                fee_dec = Decimal(str(actual_fee))
            except InvalidOperation:
                return Response({'detail': 'actual_fee must be a valid decimal.'}, status=status.HTTP_400_BAD_REQUEST)
            if fee_dec < Decimal('0.00'):
                return Response({'detail': 'actual_fee cannot be negative.'}, status=status.HTTP_400_BAD_REQUEST)
            rec.actual_fee = fee_dec
        if 'notes' in request.data:
            rec.notes = request.data['notes']
        rec.save(update_fields=['actual_fee', 'notes', 'updated_at'])
        return Response(DeliveryRecordSerializer(rec).data)

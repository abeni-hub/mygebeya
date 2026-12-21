from decimal import Decimal, InvalidOperation
from django.shortcuts import get_object_or_404
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.branches.models import Branch
from apps.common.permissions import HasOrganization, IsBranchStaffOrAbove, IsOwner
from apps.delivery.models import DeliveryZone
from apps.inventory.models import Product
from apps.orders.models import Order
from .models import Sale
from .serializers import (
    SaleCreateInputSerializer,
    SaleDeliveryStatusInputSerializer,
    SaleReturnInputSerializer,
    SaleReturnSerializer,
    SaleSerializer,
)
from .services import (
    complete_sale,
    create_sale,
    mark_delivery_failed,
    record_product_return,
    update_sale_delivery_status,
)


class SaleViewSet(mixins.CreateModelMixin, viewsets.ReadOnlyModelViewSet):
    serializer_class = SaleSerializer
    permission_classes = [HasOrganization]
    filterset_fields = ['status', 'delivery_status', 'delivery_method', 'week_key', 'branch', 'reseller']
    search_fields = ['code', 'customer_name', 'customer_phone', 'product_name_snapshot']

    def get_queryset(self):
        qs = Sale.objects.filter(organization=self.request.user.organization).select_related(
            'reseller', 'branch', 'product', 'delivery_zone'
        )
        if self.request.user.role == 'reseller':
            qs = qs.filter(reseller=self.request.user)
        return qs

    def create(self, request, *args, **kwargs):
        serializer = SaleCreateInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        product = get_object_or_404(Product, id=data['product'], organization=request.user.organization)
        branch = get_object_or_404(Branch, id=data['branch'], organization=request.user.organization)
        zone = None
        if data.get('delivery_zone'):
            zone = get_object_or_404(DeliveryZone, id=data['delivery_zone'], organization=request.user.organization)
        order = None
        if data.get('order'):
            order_filters = {'id': data['order'], 'organization': request.user.organization}
            if request.user.role == 'reseller':
                order_filters['reseller'] = request.user
            order = get_object_or_404(Order, **order_filters)

        sale = create_sale(
            organization=request.user.organization,
            reseller=request.user,
            product=product,
            branch=branch,
            quantity=data['quantity'],
            unit_price=data['unit_price'],
            customer_name=data['customer_name'],
            customer_phone=data['customer_phone'],
            delivery_method=data['delivery_method'],
            delivery_fee_method=data['delivery_fee_method'],
            delivery_fee=data['delivery_fee'],
            delivery_fee_payer=data['delivery_fee_payer'],
            delivery_zone=zone,
            customer_address=data['customer_address'],
            complete_immediately=data['complete_immediately'],
            order=order,
        )
        return Response(SaleSerializer(sale).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'], permission_classes=[IsBranchStaffOrAbove])
    def complete(self, request, pk=None):
        sale = complete_sale(sale=self.get_object(), user=request.user)
        return Response(SaleSerializer(sale).data)

    @action(detail=True, methods=['post'], url_path='delivery-status', permission_classes=[IsBranchStaffOrAbove])
    def delivery_status(self, request, pk=None):
        serializer = SaleDeliveryStatusInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        sale = update_sale_delivery_status(
            sale=self.get_object(),
            user=request.user,
            **serializer.validated_data,
        )
        return Response(SaleSerializer(sale).data)

    @action(detail=True, methods=['post'], url_path='fail-delivery', permission_classes=[IsBranchStaffOrAbove])
    def fail_delivery(self, request, pk=None):
        raw_fee = request.data.get('actual_fee')
        actual_fee = None
        if raw_fee is not None and raw_fee != '':
            try:
                actual_fee = Decimal(str(raw_fee))
            except InvalidOperation:
                return Response({'detail': 'actual_fee must be a valid decimal.'}, status=status.HTTP_400_BAD_REQUEST)
            if actual_fee < Decimal('0.00'):
                return Response({'detail': 'actual_fee cannot be negative.'}, status=status.HTTP_400_BAD_REQUEST)
        sale = mark_delivery_failed(
            sale=self.get_object(),
            reason=request.data.get('reason', 'Customer unreachable'),
            actual_fee=actual_fee,
        )
        return Response(SaleSerializer(sale).data)

    @action(detail=True, methods=['post'], url_path='return', permission_classes=[IsOwner])
    def record_return(self, request, pk=None):
        serializer = SaleReturnInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        ret = record_product_return(sale=self.get_object(), user=request.user, **serializer.validated_data)
        return Response(SaleReturnSerializer(ret).data, status=status.HTTP_201_CREATED)

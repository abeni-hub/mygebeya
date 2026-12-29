from decimal import Decimal, InvalidOperation
from django.shortcuts import get_object_or_404
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.accounts.models import User
from apps.branches.models import Branch
from apps.common.permissions import HasOrganization, IsBranchStaffOrAbove, IsOwner
from apps.delivery.models import DeliveryZone
from apps.inventory.models import Product
from apps.orders.models import Order
from apps.orders.serializers import AttributionCorrectionSerializer, OrderSerializer
from .leaderboard import build_reseller_leaderboard
from .models import Sale
from .serializers import (
    InShopCheckoutInputSerializer,
    ManualSaleEntryInputSerializer,
    SaleCreateInputSerializer,
    SaleDeliveryStatusInputSerializer,
    SaleReturnInputSerializer,
    SaleReturnSerializer,
    SaleSerializer,
)
from .services import (
    complete_sale,
    correct_sale_attribution,
    create_in_shop_checkout,
    create_manual_sale,
    create_sale,
    mark_delivery_failed,
    record_product_return,
    update_sale_delivery_status,
)


class SaleViewSet(mixins.CreateModelMixin, viewsets.ReadOnlyModelViewSet):
    serializer_class = SaleSerializer
    permission_classes = [HasOrganization]
    filterset_fields = ['status', 'delivery_status', 'delivery_method', 'week_key', 'branch', 'reseller', 'sales_channel']
    search_fields = ['code', 'customer_name', 'customer_phone', 'customer_reference', 'product_name_snapshot']

    def get_queryset(self):
        qs = (
            Sale.objects.filter(organization=self.request.user.organization)
            .select_related('reseller', 'assisted_by', 'order', 'branch', 'product', 'delivery_zone', 'delivery_record')
            .prefetch_related('product__images')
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

        sales_channel = Sale.SalesChannel.RESELLER_DIRECT
        reseller = request.user
        assisted_by = None
        if request.user.role != User.Role.RESELLER:
            sales_channel = data.get('sales_channel') or Sale.SalesChannel.IN_SHOP_ASSISTED
            assisted_by = request.user
            if sales_channel == Sale.SalesChannel.DIRECT_SHOP:
                reseller = None
            elif data.get('reseller'):
                reseller = get_object_or_404(
                    User,
                    id=data['reseller'],
                    organization=request.user.organization,
                    role=User.Role.RESELLER,
                )
            else:
                reseller = None

        delivery_fee = data['delivery_fee']
        if data['delivery_method'] == 'delivery' and zone is not None and 'delivery_fee' not in request.data:
            delivery_fee = zone.estimated_fee

        sale = create_sale(
            organization=request.user.organization,
            reseller=reseller,
            product=product,
            branch=branch,
            quantity=data['quantity'],
            unit_price=data['unit_price'],
            customer_name=data.get('customer_name', ''),
            customer_phone=data.get('customer_phone', ''),
            customer_reference=data.get('customer_reference', ''),
            delivery_method=data['delivery_method'],
            delivery_fee_method=data['delivery_fee_method'],
            delivery_fee=delivery_fee,
            delivery_fee_payer=data['delivery_fee_payer'],
            delivery_zone=zone,
            customer_address=data['customer_address'],
            complete_immediately=data['complete_immediately'],
            order=order,
            additional_expense=data.get('additional_expense', Decimal('0.00')),
            expense_note=data.get('expense_note', ''),
            selected_options=data.get('selected_options', []),
            packaging_notes=data.get('packaging_notes', ''),
            extra_packaging_fee=data.get('extra_packaging_fee', Decimal('0.00')),
            sales_channel=sales_channel,
            assisted_by=assisted_by,
        )
        return Response(SaleSerializer(sale, context={'request': request}).data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=['post'], url_path='in-shop-checkout', permission_classes=[IsBranchStaffOrAbove])
    def in_shop_checkout(self, request):
        serializer = InShopCheckoutInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        branch = get_object_or_404(Branch, id=data['branch'], organization=request.user.organization)
        zone = None
        if data.get('delivery_zone'):
            zone = get_object_or_404(DeliveryZone, id=data['delivery_zone'], organization=request.user.organization)
        reseller = None
        if data.get('reseller'):
            reseller = get_object_or_404(
                User,
                id=data['reseller'],
                organization=request.user.organization,
                role=User.Role.RESELLER,
            )

        items_input = []
        for item in data['items']:
            product = get_object_or_404(Product, id=item['product'], organization=request.user.organization)
            items_input.append({
                'product': product,
                'quantity': item['quantity'],
                'unit_price': item['unit_price'],
                'additional_expense': item.get('additional_expense', Decimal('0.00')),
                'expense_note': item.get('expense_note', ''),
                'selected_options': item.get('selected_options', []),
                'packaging_notes': item.get('packaging_notes', ''),
                'extra_packaging_fee': item.get('extra_packaging_fee', Decimal('0.00')),
            })

        delivery_fee = data['delivery_fee']
        if data['delivery_method'] == 'delivery' and zone is not None and 'delivery_fee' not in request.data:
            delivery_fee = zone.estimated_fee

        order, created_sales = create_in_shop_checkout(
            organization=request.user.organization,
            assisted_by=request.user,
            branch=branch,
            sales_channel=data['sales_channel'],
            reseller=reseller,
            customer_name=data.get('customer_name', ''),
            customer_phone=data.get('customer_phone', ''),
            customer_address=data.get('customer_address', ''),
            customer_reference=data.get('customer_reference', ''),
            delivery_method=data['delivery_method'],
            delivery_fee_method=data['delivery_fee_method'],
            delivery_fee=delivery_fee,
            delivery_fee_payer=data['delivery_fee_payer'],
            delivery_zone=zone,
            complete_immediately=data['complete_immediately'],
            items_input=items_input,
        )
        return Response(
            {
                'order': OrderSerializer(order).data,
                'sales': SaleSerializer(created_sales, many=True, context={'request': request}).data,
            },
            status=status.HTTP_201_CREATED,
        )

    @action(detail=False, methods=['get'])
    def leaderboard(self, request):
        period = request.query_params.get('period', 'week')
        sort_by = request.query_params.get('sort_by', 'revenue')
        data = build_reseller_leaderboard(
            organization=request.user.organization,
            period=period,
            sort_by=sort_by,
            requesting_user=request.user,
        )
        return Response(data)

    @action(detail=False, methods=['post'], url_path='manual-entry', permission_classes=[IsBranchStaffOrAbove])
    def manual_entry(self, request):
        serializer = ManualSaleEntryInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        reseller = get_object_or_404(
            User,
            id=data['reseller'],
            organization=request.user.organization,
            role=User.Role.RESELLER,
        )
        if data.get('branch'):
            branch = get_object_or_404(Branch, id=data['branch'], organization=request.user.organization)
        else:
            branch = (
                Branch.objects.filter(organization=request.user.organization, active=True)
                .order_by('created_at')
                .first()
            )
            if branch is None:
                return Response({'detail': 'Create a branch first before logging sales.'}, status=status.HTTP_400_BAD_REQUEST)
        zone = None
        if data.get('delivery_zone'):
            zone = get_object_or_404(DeliveryZone, id=data['delivery_zone'], organization=request.user.organization)

        delivery_fee = data['delivery_fee']
        if data['delivery_method'] == 'delivery' and zone is not None and 'delivery_fee' not in request.data:
            delivery_fee = zone.estimated_fee

        sale = create_manual_sale(
            organization=request.user.organization,
            recorded_by=request.user,
            reseller=reseller,
            branch=branch,
            product_name=data['product_name'],
            product_code=data.get('product_code', ''),
            quantity=data['quantity'],
            unit_price=data['unit_price'],
            wholesale_price=data.get('wholesale_price'),
            buying_price=data.get('buying_price', Decimal('0.00')),
            points_per_unit=data.get('points_per_unit', 0),
            customer_name=data.get('customer_name', ''),
            customer_phone=data.get('customer_phone', ''),
            customer_address=data.get('customer_address', ''),
            customer_reference=data.get('customer_reference', ''),
            delivery_method=data['delivery_method'],
            delivery_fee_method=data['delivery_fee_method'],
            delivery_fee=delivery_fee,
            delivery_fee_payer=data['delivery_fee_payer'],
            delivery_zone=zone,
            additional_expense=data.get('additional_expense', Decimal('0.00')),
            expense_note=data.get('expense_note', ''),
            packaging_fee=data.get('packaging_fee', Decimal('0.00')),
            packaging_notes=data.get('packaging_notes', ''),
            complete_immediately=data.get('complete_immediately', True),
            sale_date=data.get('sale_date'),
        )
        return Response(SaleSerializer(sale, context={'request': request}).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'], url_path='correct-attribution', permission_classes=[IsOwner])
    def correct_attribution(self, request, pk=None):
        serializer = AttributionCorrectionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        new_reseller = None
        if data.get('reseller'):
            new_reseller = get_object_or_404(
                User,
                id=data['reseller'],
                organization=request.user.organization,
                role=User.Role.RESELLER,
            )
        sale = correct_sale_attribution(
            sale=self.get_object(),
            new_reseller=new_reseller,
            sales_channel=data['sales_channel'],
            user=request.user,
            reason=data['reason'],
        )
        return Response(SaleSerializer(sale, context={'request': request}).data)

    @action(detail=True, methods=['post'], permission_classes=[IsBranchStaffOrAbove])
    def complete(self, request, pk=None):
        sale = complete_sale(sale=self.get_object(), user=request.user)
        return Response(SaleSerializer(sale, context={'request': request}).data)

    @action(detail=True, methods=['post'], url_path='delivery-status', permission_classes=[IsBranchStaffOrAbove])
    def delivery_status(self, request, pk=None):
        serializer = SaleDeliveryStatusInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        sale = update_sale_delivery_status(
            sale=self.get_object(),
            user=request.user,
            **serializer.validated_data,
        )
        return Response(SaleSerializer(sale, context={'request': request}).data)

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
        return Response(SaleSerializer(sale, context={'request': request}).data)

    @action(detail=True, methods=['post'], url_path='return', permission_classes=[IsOwner])
    def record_return(self, request, pk=None):
        serializer = SaleReturnInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        ret = record_product_return(sale=self.get_object(), user=request.user, **serializer.validated_data)
        return Response(SaleReturnSerializer(ret).data, status=status.HTTP_201_CREATED)

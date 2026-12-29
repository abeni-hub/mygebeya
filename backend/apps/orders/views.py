from django.shortcuts import get_object_or_404
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.accounts.models import User
from apps.branches.models import Branch
from apps.common.permissions import HasOrganization, IsBranchStaffOrAbove, IsOwner
from apps.inventory.models import Product
from .models import CustomerInterest, Order, Reservation
from .serializers import (
    AttributionCorrectionSerializer,
    CustomerInterestSerializer,
    OrderCreateSerializer,
    OrderSerializer,
    ReservationSerializer,
)
from .services import (
    approve_reservation,
    create_order,
    reject_reservation,
    release_reservation,
    request_reservation,
    transition_order_status,
)


class CustomerInterestViewSet(mixins.CreateModelMixin, viewsets.ReadOnlyModelViewSet):
    serializer_class = CustomerInterestSerializer
    permission_classes = [HasOrganization]

    def get_queryset(self):
        qs = CustomerInterest.objects.filter(organization=self.request.user.organization)
        if self.request.user.role == 'reseller':
            qs = qs.filter(reseller=self.request.user)
        return qs

    def perform_create(self, serializer):
        serializer.save(organization=self.request.user.organization, reseller=self.request.user)


class ReservationViewSet(mixins.CreateModelMixin, viewsets.ReadOnlyModelViewSet):
    serializer_class = ReservationSerializer
    permission_classes = [HasOrganization]
    filterset_fields = ['status', 'product', 'branch']

    def get_queryset(self):
        qs = Reservation.objects.filter(organization=self.request.user.organization).select_related(
            'product', 'branch', 'reseller'
        )
        if self.request.user.role == 'reseller':
            qs = qs.filter(reseller=self.request.user)
        return qs

    def create(self, request, *args, **kwargs):
        serializer = ReservationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        product = get_object_or_404(Product, id=data['product'].id, organization=request.user.organization)
        branch = get_object_or_404(Branch, id=data['branch'].id, organization=request.user.organization)
        reservation = request_reservation(
            organization=request.user.organization,
            reseller=request.user,
            product=product,
            branch=branch,
            quantity=data['quantity'],
            customer_name=data.get('customer_name', ''),
            customer_phone=data.get('customer_phone', ''),
            note=data.get('note', ''),
        )
        return Response(ReservationSerializer(reservation).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'], permission_classes=[IsBranchStaffOrAbove])
    def approve(self, request, pk=None):
        res = approve_reservation(reservation=self.get_object(), user=request.user)
        return Response(ReservationSerializer(res).data)

    @action(detail=True, methods=['post'], permission_classes=[IsBranchStaffOrAbove])
    def reject(self, request, pk=None):
        res = reject_reservation(reservation=self.get_object(), user=request.user)
        return Response(ReservationSerializer(res).data)

    @action(detail=True, methods=['post'])
    def cancel(self, request, pk=None):
        reservation = self.get_object()
        if request.user.role == 'reseller' and reservation.reseller_id != request.user.id:
            return Response({'detail': 'Not allowed.'}, status=status.HTTP_403_FORBIDDEN)
        res = release_reservation(reservation=reservation, user=request.user, new_status=Reservation.Status.CANCELLED)
        return Response(ReservationSerializer(res).data)


class OrderViewSet(mixins.CreateModelMixin, viewsets.ReadOnlyModelViewSet):
    serializer_class = OrderSerializer
    permission_classes = [HasOrganization]
    filterset_fields = ['order_status', 'delivery_status', 'payment_status', 'branch']

    def get_queryset(self):
        qs = (
            Order.objects.filter(organization=self.request.user.organization)
            .select_related('reseller', 'assisted_by', 'branch', 'delivery_record', 'delivery_record__zone')
            .prefetch_related('items__product__images', 'sales__delivery_zone')
        )
        if self.request.user.role == 'reseller':
            qs = qs.filter(reseller=self.request.user)
        return qs

    def create(self, request, *args, **kwargs):
        serializer = OrderCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        branch = get_object_or_404(Branch, id=data['branch'], organization=request.user.organization)

        sales_channel = Order.SalesChannel.RESELLER_DIRECT
        reseller = request.user
        assisted_by = None
        if request.user.role != User.Role.RESELLER:
            sales_channel = data.get('sales_channel') or Order.SalesChannel.IN_SHOP_ASSISTED
            assisted_by = request.user
            if sales_channel == Order.SalesChannel.DIRECT_SHOP:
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

        reservation = None
        if data.get('reservation'):
            res_filters = {'id': data['reservation'], 'organization': request.user.organization}
            if request.user.role == 'reseller':
                res_filters['reseller'] = request.user
            reservation = get_object_or_404(Reservation, **res_filters)
        items_input = []
        for item in data['items']:
            prod = get_object_or_404(Product, id=item['product'], organization=request.user.organization)
            items_input.append({
                'product': prod,
                'quantity': item['quantity'],
                'unit_price': item['unit_price'],
                'selected_options': item.get('selected_options', []),
                'packaging_notes': item.get('packaging_notes', ''),
                'extra_packaging_fee': item.get('extra_packaging_fee', 0),
            })

        order = create_order(
            organization=request.user.organization,
            reseller=reseller,
            branch=branch,
            customer_name=data.get('customer_name', ''),
            customer_phone=data.get('customer_phone', ''),
            customer_address=data.get('customer_address', ''),
            customer_reference=data.get('customer_reference', ''),
            items_input=items_input,
            reservation=reservation,
            sales_channel=sales_channel,
            assisted_by=assisted_by,
        )
        return Response(OrderSerializer(order).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'], permission_classes=[IsOwner])
    def status(self, request, pk=None):
        new_status = request.data.get('order_status')
        if new_status not in Order.OrderStatus.values:
            return Response({'detail': 'Invalid order status.'}, status=status.HTTP_400_BAD_REQUEST)
        order = transition_order_status(order=self.get_object(), new_status=new_status, user=request.user)
        return Response(OrderSerializer(order).data)

    @action(detail=True, methods=['post'], url_path='correct-attribution', permission_classes=[IsOwner])
    def correct_attribution(self, request, pk=None):
        from apps.sales.services import correct_order_attribution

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
        order = correct_order_attribution(
            order=self.get_object(),
            new_reseller=new_reseller,
            sales_channel=data['sales_channel'],
            user=request.user,
            reason=data['reason'],
        )
        return Response(OrderSerializer(order).data)

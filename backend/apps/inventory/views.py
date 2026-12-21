import uuid
from django.core.files.storage import default_storage
from django.shortcuts import get_object_or_404
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response

from apps.branches.models import Branch, BranchMembership
from apps.common.permissions import HasOrganization, IsBranchStaffOrAbove, IsStockOperatorOrOwner
from apps.integrations.r2 import r2_storage
from .models import Product, ProductImage, StockBatch, StockMovement, StockTransfer
from .selectors import get_products_queryset
from .serializers import (
    ConfirmImageSerializer,
    PresignImageSerializer,
    ProductCreateInputSerializer,
    ProductImageSerializer,
    ProductListSerializer,
    ProductSerializer,
    ReceiveStockSerializer,
    ReceiveTransferSerializer,
    ReorderImagesSerializer,
    StockAdjustmentInputSerializer,
    StockBatchSerializer,
    StockMovementSerializer,
    StockTransferSerializer,
)
from .services import (
    adjust_stock,
    approve_stock_transfer,
    cancel_stock_transfer,
    create_product,
    dispatch_stock_transfer,
    receive_stock,
    receive_stock_transfer,
    request_stock_transfer,
    set_primary_product_image,
)


def _check_branch_access(user, branch: Branch) -> bool:
    if user.role in ('owner', 'stock-operator'):
        return branch.organization_id == user.organization_id
    if user.role == 'branch-staff':
        return BranchMembership.objects.filter(user=user, branch=branch, is_active=True).exists()
    return False


class ProductViewSet(viewsets.ModelViewSet):
    search_fields = ['name', 'brand', 'model', 'variant', 'code', 'barcode']
    filterset_fields = ['category', 'status', 'stock_mode', 'brand']
    ordering_fields = ['created_at', 'wholesale_price', 'name']

    def get_permissions(self):
        if self.action in ('create', 'update', 'partial_update', 'destroy'):
            return [IsStockOperatorOrOwner()]
        return [HasOrganization()]

    def get_queryset(self):
        include_sold_out = self.request.query_params.get('include_sold_out', 'false').lower() == 'true'
        if self.request.user.role != 'reseller' and 'include_sold_out' not in self.request.query_params:
            include_sold_out = True
        branch_id = self.request.query_params.get('branch')
        status_filter = self.request.query_params.get('availability', '')
        return get_products_queryset(
            self.request.user.organization,
            include_sold_out=include_sold_out,
            branch_id=branch_id,
            status_filter=status_filter,
        )

    def get_serializer_class(self):
        if self.action == 'list':
            return ProductListSerializer
        if self.action == 'create':
            return ProductCreateInputSerializer
        return ProductSerializer

    def create(self, request, *args, **kwargs):
        serializer = ProductCreateInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        branch = None
        if data.get('branch_id'):
            branch = get_object_or_404(Branch, id=data['branch_id'], organization=request.user.organization)

        product, similar = create_product(
            organization=request.user.organization,
            user=request.user,
            name=data['name'],
            category=data['category'],
            wholesale_price=data['wholesale_price'],
            points=data['points'],
            brand=data['brand'],
            model=data['model'],
            variant=data['variant'],
            barcode=data['barcode'],
            manufacturer_model_number=data['manufacturer_model_number'],
            description=data['description'],
            stock_mode=data['stock_mode'],
            branch=branch,
            initial_quantity=data['initial_quantity'],
            note=data['note'],
        )
        out = ProductSerializer(product).data
        out['similar_products_warning'] = [
            {'id': str(p.id), 'code': p.code, 'name': p.name, 'wholesale_price': str(p.wholesale_price)}
            for p in similar
        ]
        return Response(out, status=status.HTTP_201_CREATED)

    def perform_update(self, serializer):
        serializer.save(updated_by=self.request.user)

    def perform_destroy(self, instance):
        instance.status = Product.Status.ARCHIVED
        instance.updated_by = self.request.user
        instance.save(update_fields=['status', 'updated_by', 'updated_at'])


class ProductImageViewSet(viewsets.ModelViewSet):
    serializer_class = ProductImageSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [HasOrganization()]
        return [IsStockOperatorOrOwner()]

    def get_queryset(self):
        return ProductImage.objects.filter(product__organization=self.request.user.organization)

    def perform_create(self, serializer):
        product = serializer.validated_data['product']
        if product.organization_id != self.request.user.organization_id:
            raise PermissionDenied('Product does not belong to your organization.')
        img = serializer.save(
            storage_key=f'external/{uuid.uuid4().hex}',
            upload_status=ProductImage.UploadStatus.CONFIRMED,
            uploaded_by=self.request.user,
        )
        if img.is_primary or not product.images.filter(upload_status=ProductImage.UploadStatus.CONFIRMED, is_primary=True).exists():
            set_primary_product_image(img)

    @action(detail=False, methods=['post'])
    def presign(self, request):
        serializer = PresignImageSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        product = get_object_or_404(Product, id=data['product'], organization=request.user.organization)

        org_settings = getattr(request.user.organization, 'settings', None)
        max_kb = org_settings.max_photo_kb if org_settings else 5120

        presigned = r2_storage.create_presigned_upload(
            org_id=request.user.organization_id,
            product_id=product.id,
            mime_type=data['mime_type'],
            file_size_bytes=data['file_size_bytes'],
            max_kb=max_kb,
        )
        img = ProductImage.objects.create(
            product=product,
            storage_key=presigned.storage_key,
            url=presigned.public_url,
            angle=data['angle'],
            alt=data['alt'] or f'{product.name} ({data["angle"]})',
            is_primary=data['is_primary'],
            file_size_bytes=data['file_size_bytes'],
            mime_type=data['mime_type'],
            upload_status=ProductImage.UploadStatus.PENDING,
            uploaded_by=request.user,
        )
        return Response({
            'id': str(img.id),
            'storage_key': presigned.storage_key,
            'upload_url': presigned.upload_url,
            'public_url': presigned.public_url,
            'expires_in': presigned.expires_in,
            'storage_mode': 'r2' if r2_storage.is_configured else 'local',
        }, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'], parser_classes=[MultiPartParser, FormParser])
    def upload(self, request, pk=None):
        img = self.get_object()
        uploaded = request.FILES.get('file')
        if not uploaded:
            return Response({'detail': 'Image file is required.'}, status=status.HTTP_400_BAD_REQUEST)
        org_settings = getattr(request.user.organization, 'settings', None)
        max_kb = org_settings.max_photo_kb if org_settings else 5120
        mime = uploaded.content_type or img.mime_type
        ext = r2_storage.validate_image_metadata(mime, uploaded.size, max_kb=max_kb)
        rel_path = f'products/{img.product_id}/{uuid.uuid4().hex}.{ext}'
        saved_path = default_storage.save(rel_path, uploaded)
        img.storage_key = saved_path
        img.url = request.build_absolute_uri(default_storage.url(saved_path))
        img.file_size_bytes = uploaded.size
        img.mime_type = mime
        img.upload_status = ProductImage.UploadStatus.CONFIRMED
        img.save(update_fields=['storage_key', 'url', 'file_size_bytes', 'mime_type', 'upload_status', 'updated_at'])
        if img.is_primary or not img.product.images.filter(upload_status=ProductImage.UploadStatus.CONFIRMED, is_primary=True).exists():
            set_primary_product_image(img)
        return Response(ProductImageSerializer(img).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=['post'])
    def confirm(self, request, pk=None):
        img = self.get_object()
        serializer = ConfirmImageSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        img.upload_status = ProductImage.UploadStatus.CONFIRMED
        if serializer.validated_data.get('width') is not None:
            img.width = serializer.validated_data['width']
        if serializer.validated_data.get('height') is not None:
            img.height = serializer.validated_data['height']
        img.save(update_fields=['upload_status', 'width', 'height', 'updated_at'])
        if img.is_primary or not img.product.images.filter(upload_status=ProductImage.UploadStatus.CONFIRMED, is_primary=True).exists():
            set_primary_product_image(img)
        return Response(ProductImageSerializer(img).data)

    @action(detail=True, methods=['post'], url_path='set-primary')
    def set_primary(self, request, pk=None):
        img = self.get_object()
        set_primary_product_image(img)
        return Response(ProductImageSerializer(img).data)

    @action(detail=False, methods=['post'])
    def reorder(self, request):
        serializer = ReorderImagesSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        product_id = serializer.validated_data['product']
        image_ids = serializer.validated_data['image_ids']
        product = get_object_or_404(Product, id=product_id, organization=request.user.organization)
        for idx, img_id in enumerate(image_ids):
            ProductImage.objects.filter(id=img_id, product=product).update(display_order=idx)
        imgs = product.images.filter(upload_status=ProductImage.UploadStatus.CONFIRMED)
        return Response(ProductImageSerializer(imgs, many=True).data)

    def perform_destroy(self, instance):
        r2_storage.delete_object(instance.storage_key)
        if not r2_storage.is_configured and instance.storage_key and default_storage.exists(instance.storage_key):
            default_storage.delete(instance.storage_key)
        instance.delete()


class StockBatchViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = StockBatchSerializer
    permission_classes = [IsBranchStaffOrAbove]
    filterset_fields = ['product', 'branch']

    def get_queryset(self):
        return StockBatch.objects.filter(product__organization=self.request.user.organization).select_related('product', 'branch')

    @action(detail=False, methods=['post'], permission_classes=[IsStockOperatorOrOwner])
    def receive(self, request):
        serializer = ReceiveStockSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        product = get_object_or_404(Product, id=data['product'], organization=request.user.organization)
        branch = get_object_or_404(Branch, id=data['branch'], organization=request.user.organization)
        batch = receive_stock(
            product=product,
            branch=branch,
            quantity=data['quantity'],
            unit_price=data.get('unit_price'),
            user=request.user,
            note=data['note'],
            kind=StockMovement.Kind.RESTOCK,
        )
        return Response(StockBatchSerializer(batch).data, status=status.HTTP_201_CREATED)


class StockMovementViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = StockMovementSerializer
    permission_classes = [IsBranchStaffOrAbove]
    filterset_fields = ['product', 'branch', 'kind']

    def get_queryset(self):
        return StockMovement.objects.filter(organization=self.request.user.organization).select_related('product', 'branch', 'recorded_by')

    @action(detail=False, methods=['post'])
    def adjust(self, request):
        serializer = StockAdjustmentInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        product = get_object_or_404(Product, id=data['product'], organization=request.user.organization)
        branch = get_object_or_404(Branch, id=data['branch'], organization=request.user.organization)
        if not _check_branch_access(request.user, branch):
            return Response({'detail': 'You do not have permission for this branch.'}, status=status.HTTP_403_FORBIDDEN)
        bs = adjust_stock(
            product=product,
            branch=branch,
            delta=data['delta'],
            user=request.user,
            note=data['note'],
            kind=data['kind'],
        )
        return Response({'branch_id': str(branch.id), 'physical_quantity': bs.physical_quantity, 'available_quantity': bs.available_quantity})


class StockTransferViewSet(mixins.CreateModelMixin, viewsets.ReadOnlyModelViewSet):
    serializer_class = StockTransferSerializer
    permission_classes = [IsBranchStaffOrAbove]
    filterset_fields = ['product', 'from_branch', 'to_branch', 'status']

    def get_queryset(self):
        return StockTransfer.objects.filter(organization=self.request.user.organization).select_related('product', 'from_branch', 'to_branch')

    def create(self, request, *args, **kwargs):
        serializer = StockTransferSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        product = get_object_or_404(Product, id=data['product'].id, organization=request.user.organization)
        from_b = get_object_or_404(Branch, id=data['from_branch'].id, organization=request.user.organization)
        to_b = get_object_or_404(Branch, id=data['to_branch'].id, organization=request.user.organization)
        if not _check_branch_access(request.user, from_b):
            return Response({'detail': 'Not authorized for source branch.'}, status=status.HTTP_403_FORBIDDEN)
        transfer = request_stock_transfer(
            product=product,
            from_branch=from_b,
            to_branch=to_b,
            quantity=data['quantity'],
            user=request.user,
            note=data.get('note', ''),
        )
        return Response(StockTransferSerializer(transfer).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'], permission_classes=[IsStockOperatorOrOwner])
    def approve(self, request, pk=None):
        transfer = approve_stock_transfer(transfer=self.get_object(), user=request.user)
        return Response(StockTransferSerializer(transfer).data)

    @action(detail=True, methods=['post'], url_path='dispatch')
    def mark_dispatched(self, request, pk=None):
        transfer = self.get_object()
        if not _check_branch_access(request.user, transfer.from_branch):
            return Response({'detail': 'Not authorized for source branch.'}, status=status.HTTP_403_FORBIDDEN)
        transfer = dispatch_stock_transfer(transfer=transfer, user=request.user)
        return Response(StockTransferSerializer(transfer).data)

    @action(detail=True, methods=['post'])
    def receive(self, request, pk=None):
        transfer = self.get_object()
        if not _check_branch_access(request.user, transfer.to_branch):
            return Response({'detail': 'Not authorized for destination branch.'}, status=status.HTTP_403_FORBIDDEN)
        serializer = ReceiveTransferSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        transfer = receive_stock_transfer(transfer=transfer, user=request.user, **serializer.validated_data)
        return Response(StockTransferSerializer(transfer).data)

    @action(detail=True, methods=['post'])
    def cancel(self, request, pk=None):
        transfer = self.get_object()
        if not (_check_branch_access(request.user, transfer.from_branch) or _check_branch_access(request.user, transfer.to_branch)):
            return Response({'detail': 'Not authorized for this branch transfer.'}, status=status.HTTP_403_FORBIDDEN)
        transfer = cancel_stock_transfer(transfer=transfer, user=request.user, note=request.data.get('note', ''))
        return Response(StockTransferSerializer(transfer).data)

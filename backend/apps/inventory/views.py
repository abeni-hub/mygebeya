from decimal import Decimal
from io import BytesIO
import uuid
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.db import transaction
from django.shortcuts import get_object_or_404
from PIL import Image, ImageOps
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response

from django.utils import timezone
from apps.branches.models import Branch, BranchMembership
from apps.common.permissions import HasOrganization, IsBranchStaffOrAbove, IsStockOperatorOrOwner
from apps.integrations.r2 import r2_storage
from apps.promotions.models import Promotion
from .models import (
    Product,
    ProductImage,
    ProductOptionChoice,
    ProductOptionGroup,
    StockBatch,
    StockMovement,
    StockTransfer,
)
from .selectors import get_products_queryset
from .serializers import (
    ConfirmImageSerializer,
    PresignImageSerializer,
    ProductCreateInputSerializer,
    ProductImageSerializer,
    ProductListSerializer,
    ProductOptionGroupSerializer,
    ProductOptionGroupWriteSerializer,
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
    get_applicable_option_groups,
    get_product_history_data,
    receive_stock,
    receive_stock_transfer,
    request_stock_transfer,
    seed_packaging_option_templates,
    set_primary_product_image,
)


def _check_branch_access(user, branch: Branch) -> bool:
    if user.role in ('owner', 'stock-operator'):
        return branch.organization_id == user.organization_id
    if user.role == 'branch-staff':
        return BranchMembership.objects.filter(user=user, branch=branch, is_active=True).exists()
    return False


class ProductViewSet(viewsets.ModelViewSet):
    search_fields = ['name', 'brand', 'model', 'variant', 'category', 'description', 'code', 'barcode']
    filterset_fields = ['category', 'status', 'stock_mode', 'brand', 'is_reseller_exclusive']
    ordering_fields = ['created_at', 'wholesale_price', 'selling_price', 'buying_price', 'name']

    def get_permissions(self):
        if self.action in ('create', 'update', 'partial_update', 'destroy'):
            return [IsStockOperatorOrOwner()]
        if self.action == 'history':
            return [IsBranchStaffOrAbove()]
        return [HasOrganization()]

    def get_queryset(self):
        include_sold_out = self.request.query_params.get('include_sold_out', 'false').lower() == 'true'
        if self.request.user.role != 'reseller' and 'include_sold_out' not in self.request.query_params:
            include_sold_out = True
        branch_id = self.request.query_params.get('branch')
        status_filter = self.request.query_params.get('availability', '')
        assigned_reseller_id = self.request.query_params.get('assigned_reseller')
        reseller_scope = self.request.query_params.get('reseller_scope', '')
        return get_products_queryset(
            self.request.user.organization,
            user=self.request.user,
            include_sold_out=include_sold_out,
            branch_id=branch_id,
            status_filter=status_filter,
            assigned_reseller_id=assigned_reseller_id,
            reseller_scope=reseller_scope,
        )

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        user = getattr(self.request, 'user', None)
        if user and user.is_authenticated and user.organization_id:
            today = timezone.localdate()
            ctx['active_customer_promos'] = list(
                Promotion.objects.filter(
                    organization_id=user.organization_id,
                    audience=Promotion.Audience.CUSTOMER_DISCOUNT,
                    active=True,
                    start_date__lte=today,
                    end_date__gte=today,
                ).prefetch_related('products', 'rules')
            )
        return ctx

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
            tags=data.get('tags', []),
            buying_price=data.get('buying_price', Decimal('0.00')),
            selling_price=data.get('selling_price'),
            wholesale_price=data.get('wholesale_price'),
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
            assigned_resellers=data.get('assigned_resellers', []),
            is_reseller_exclusive=data.get('is_reseller_exclusive', False),
        )
        out = ProductSerializer(product, context={'request': request}).data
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

    @action(detail=True, methods=['get'], url_path='history', permission_classes=[IsBranchStaffOrAbove])
    def history(self, request, pk=None):
        product = self.get_object()
        return Response(get_product_history_data(product=product))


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

    @action(detail=False, methods=['post'], url_path='upload-direct', parser_classes=[MultiPartParser, FormParser])
    def upload_direct(self, request):
        """Create, optimize, thumbnail, and confirm a local image in one request."""
        if r2_storage.is_configured:
            return Response({'detail': 'Use presigned upload for R2 storage.', 'storage_mode': 'r2'}, status=status.HTTP_409_CONFLICT)
        product_id = request.data.get('product')
        uploaded = request.FILES.get('file')
        if not product_id or not uploaded:
            return Response({'detail': 'Both product and file are required.'}, status=status.HTTP_400_BAD_REQUEST)
        product = get_object_or_404(Product, id=product_id, organization=request.user.organization)
        angle = request.data.get('angle') or ProductImage.Angle.FRONT
        if angle not in ProductImage.Angle.values:
            angle = ProductImage.Angle.FRONT
        alt = (request.data.get('alt') or '').strip() or f'{product.name} ({angle})'
        try:
            display_order = max(0, int(request.data.get('display_order', 0)))
        except (TypeError, ValueError):
            display_order = 0
        is_primary = str(request.data.get('is_primary', '')).lower() in ('1', 'true', 'yes')

        img = ProductImage(
            product=product,
            storage_key=f'pending/{uuid.uuid4().hex}',
            url='https://pending.local/placeholder',
            angle=angle,
            alt=alt,
            display_order=display_order,
            is_primary=is_primary,
            upload_status=ProductImage.UploadStatus.CONFIRMED,
            uploaded_by=request.user,
        )
        self._store_processed_file(request, img, uploaded)
        with transaction.atomic():
            Product.objects.select_for_update().get(id=product.id)
            img.save()
            if img.is_primary or not product.images.filter(upload_status=ProductImage.UploadStatus.CONFIRMED, is_primary=True).exclude(id=img.id).exists():
                set_primary_product_image(img)
        return Response(ProductImageSerializer(img).data, status=status.HTTP_201_CREATED)

    @staticmethod
    def _store_processed_file(request, img: ProductImage, uploaded) -> None:
        org_settings = getattr(request.user.organization, 'settings', None)
        max_upload_kb = max(org_settings.max_photo_kb if org_settings else 5120, 5120)
        optimize = org_settings.optimize_images if org_settings else True
        make_thumb = org_settings.generate_thumbnails if org_settings else True
        mime = uploaded.content_type or img.mime_type or 'image/jpeg'
        ext = r2_storage.validate_image_metadata(mime, uploaded.size, max_kb=max_upload_kb)
        raw_bytes = uploaded.read()

        main_bytes = raw_bytes
        main_ext = ext
        main_mime = mime
        thumb_bytes = None
        width = None
        height = None

        try:
            with Image.open(BytesIO(raw_bytes)) as parsed:
                oriented = ImageOps.exif_transpose(parsed)
                if oriented.mode not in ('RGB', 'RGBA'):
                    oriented = oriented.convert('RGBA' if 'A' in oriented.getbands() else 'RGB')
                width, height = oriented.size

                if optimize:
                    main_img = oriented.copy()
                    main_img.thumbnail((1400, 1400), Image.Resampling.LANCZOS)
                    width, height = main_img.size
                    buf = BytesIO()
                    main_img.save(buf, format='WEBP', quality=82, method=4)
                    main_bytes = buf.getvalue()
                    main_ext = 'webp'
                    main_mime = 'image/webp'

                if make_thumb:
                    thumb_img = oriented.copy()
                    thumb_img.thumbnail((400, 400), Image.Resampling.LANCZOS)
                    tbuf = BytesIO()
                    thumb_img.save(tbuf, format='WEBP', quality=76, method=4)
                    thumb_bytes = tbuf.getvalue()
        except Exception:
            # Keep raw bytes if non-raster or synthetic test payload cannot be decoded
            thumb_bytes = None

        file_token = uuid.uuid4().hex
        rel_path = f'products/{img.product_id}/{file_token}.{main_ext}'
        saved_path = default_storage.save(rel_path, ContentFile(main_bytes))
        img.storage_key = saved_path
        img.url = request.build_absolute_uri(default_storage.url(saved_path))
        img.file_size_bytes = len(main_bytes)
        img.mime_type = main_mime
        img.width = width
        img.height = height
        img.upload_status = ProductImage.UploadStatus.CONFIRMED

        if thumb_bytes:
            thumb_rel = f'products/{img.product_id}/thumbs/{file_token}.webp'
            thumb_saved = default_storage.save(thumb_rel, ContentFile(thumb_bytes))
            img.thumbnail_key = thumb_saved
            img.thumbnail_url = request.build_absolute_uri(default_storage.url(thumb_saved))

    @action(detail=True, methods=['post'], parser_classes=[MultiPartParser, FormParser])
    def upload(self, request, pk=None):
        img = self.get_object()
        uploaded = request.FILES.get('file')
        if not uploaded:
            return Response({'detail': 'Image file is required.'}, status=status.HTTP_400_BAD_REQUEST)
        self._store_processed_file(request, img, uploaded)
        with transaction.atomic():
            Product.objects.select_for_update().get(id=img.product_id)
            img.save()
            if img.is_primary or not img.product.images.filter(upload_status=ProductImage.UploadStatus.CONFIRMED, is_primary=True).exclude(id=img.id).exists():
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
        for key in (instance.storage_key, instance.thumbnail_key):
            if not key:
                continue
            r2_storage.delete_object(key)
            if not r2_storage.is_configured and default_storage.exists(key):
                default_storage.delete(key)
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


class ProductOptionGroupViewSet(viewsets.ModelViewSet):
    serializer_class = ProductOptionGroupSerializer
    filterset_fields = ['active', 'is_required', 'selection_mode']

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [HasOrganization()]
        return [IsStockOperatorOrOwner()]

    def get_queryset(self):
        return (
            ProductOptionGroup.objects.filter(organization=self.request.user.organization)
            .prefetch_related('choices', 'choices__tracked_product', 'products')
            .order_by('display_order', 'name')
        )

    def list(self, request, *args, **kwargs):
        product_id = request.query_params.get('product')
        category = request.query_params.get('category')
        if product_id:
            product = get_object_or_404(Product, id=product_id, organization=request.user.organization)
            groups = get_applicable_option_groups(organization=request.user.organization, product=product)
            return Response(ProductOptionGroupSerializer(groups, many=True).data)
        qs = self.filter_queryset(self.get_queryset())
        if category:
            groups = [g for g in qs if g.apply_to_all or category in (g.categories or [])]
            return Response(ProductOptionGroupSerializer(groups, many=True).data)
        page = self.paginate_queryset(qs)
        if page is not None:
            return self.get_paginated_response(ProductOptionGroupSerializer(page, many=True).data)
        return Response(ProductOptionGroupSerializer(qs, many=True).data)

    @transaction.atomic
    def _save_group(self, *, instance: ProductOptionGroup | None, data: dict, organization) -> ProductOptionGroup:
        prod_ids = data.pop('products', [])
        choices_data = data.pop('choices', [])
        products_qs = Product.objects.filter(id__in=prod_ids, organization=organization) if prod_ids else Product.objects.none()

        if instance is None:
            grp = ProductOptionGroup.objects.create(organization=organization, **data)
        else:
            for k, v in data.items():
                setattr(instance, k, v)
            instance.save()
            grp = instance

        grp.products.set(products_qs)
        existing_choices = {str(c.id): c for c in grp.choices.all()}
        kept_ids = set()
        for idx, c in enumerate(choices_data):
            cid = str(c['id']) if c.get('id') else ''
            tracked_id = c.get('tracked_product')
            tracked_prod = None
            if tracked_id:
                tracked_prod = get_object_or_404(Product, id=tracked_id, organization=organization)
            fields = {
                'label': c['label'].strip(),
                'price': c.get('price', Decimal('0.00')),
                'allow_custom_price': bool(c.get('allow_custom_price', False)),
                'display_order': c.get('display_order', idx),
                'active': c.get('active', True),
                'tracked_product': tracked_prod,
                'tracked_quantity_per_unit': c.get('tracked_quantity_per_unit', 1),
            }
            if cid and cid in existing_choices:
                obj = existing_choices[cid]
                for fk, fv in fields.items():
                    setattr(obj, fk, fv)
                obj.save()
                kept_ids.add(obj.id)
            else:
                obj = ProductOptionChoice.objects.create(group=grp, **fields)
                kept_ids.add(obj.id)
        grp.choices.exclude(id__in=kept_ids).delete()
        return grp

    def create(self, request, *args, **kwargs):
        serializer = ProductOptionGroupWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        grp = self._save_group(instance=None, data=serializer.validated_data, organization=request.user.organization)
        return Response(ProductOptionGroupSerializer(grp).data, status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        instance = self.get_object()
        serializer = ProductOptionGroupWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        grp = self._save_group(instance=instance, data=serializer.validated_data, organization=request.user.organization)
        return Response(ProductOptionGroupSerializer(grp).data)

    def partial_update(self, request, *args, **kwargs):
        instance = self.get_object()
        if 'active' in request.data and len(request.data) == 1:
            instance.active = bool(request.data['active'])
            instance.save(update_fields=['active', 'updated_at'])
            return Response(ProductOptionGroupSerializer(instance).data)
        serializer = ProductOptionGroupWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        grp = self._save_group(instance=instance, data=serializer.validated_data, organization=request.user.organization)
        return Response(ProductOptionGroupSerializer(grp).data)

    @action(detail=False, methods=['post'], url_path='seed-defaults')
    def seed_defaults(self, request):
        groups = seed_packaging_option_templates(organization=request.user.organization)
        return Response(ProductOptionGroupSerializer(groups, many=True).data)

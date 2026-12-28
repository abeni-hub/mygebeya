from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.common.permissions import HasOrganization, IsOwner
from apps.inventory.models import Product
from .matching import normalize_str_list
from .models import Promotion
from .serializers import PromotionSerializer

PRESET_SOURCE_TAGS = [
    'Turkey Perfumes',
    'Arabic Perfumes',
    'Original Perfumes',
    'Ibraq Perfumes',
    'Outsourced Watches',
]


class PromotionViewSet(viewsets.ModelViewSet):
    serializer_class = PromotionSerializer
    filterset_fields = ['active', 'scope', 'audience']

    def get_permissions(self):
        if self.action in ('create', 'update', 'partial_update', 'destroy'):
            return [IsOwner()]
        return [HasOrganization()]

    def get_queryset(self):
        qs = (
            Promotion.objects.filter(organization=self.request.user.organization)
            .prefetch_related('tiers', 'products', 'rules__product')
        )
        if self.request.user.role == 'reseller':
            qs = qs.filter(active=True)
        return qs

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        user = getattr(self.request, 'user', None)
        if user and user.is_authenticated and user.organization_id:
            ctx['org_products'] = list(
                Product.objects.filter(organization_id=user.organization_id)
                .exclude(status=Product.Status.ARCHIVED)
            )
        return ctx

    def perform_create(self, serializer):
        serializer.save(organization=self.request.user.organization)

    @action(detail=False, methods=['get'], url_path='targeting-options')
    def targeting_options(self, request):
        prods = Product.objects.filter(organization=request.user.organization).exclude(status=Product.Status.ARCHIVED)
        brands = normalize_str_list([p.brand for p in prods])
        raw_tags = list(PRESET_SOURCE_TAGS)
        for p in prods:
            raw_tags.extend(p.tags or [])
        tags = normalize_str_list(raw_tags)
        return Response({
            'categories': [choice[0] for choice in Product.Category.choices],
            'brands': sorted(brands),
            'tags': tags,
        })

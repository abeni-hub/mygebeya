from rest_framework import viewsets

from apps.common.permissions import HasOrganization, IsOwner
from .models import Promotion
from .serializers import PromotionSerializer


class PromotionViewSet(viewsets.ModelViewSet):
    serializer_class = PromotionSerializer
    filterset_fields = ['active', 'scope', 'audience']

    def get_permissions(self):
        if self.action in ('create', 'update', 'partial_update', 'destroy'):
            return [IsOwner()]
        return [HasOrganization()]

    def get_queryset(self):
        qs = Promotion.objects.filter(organization=self.request.user.organization).prefetch_related('tiers', 'products')
        if self.request.user.role == 'reseller':
            qs = qs.filter(active=True)
        return qs

    def perform_create(self, serializer):
        serializer.save(organization=self.request.user.organization)

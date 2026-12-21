from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.common.permissions import HasOrganization, IsOwner
from .models import Branch, BranchMembership, BranchSettings
from .serializers import BranchMembershipSerializer, BranchSerializer


class BranchViewSet(viewsets.ModelViewSet):
    serializer_class = BranchSerializer
    filterset_fields = ['active', 'city']
    search_fields = ['name', 'code', 'area', 'city']

    def get_permissions(self):
        if self.action in ('create', 'update', 'partial_update', 'destroy', 'activate', 'deactivate'):
            return [IsOwner()]
        return [HasOrganization()]

    def get_queryset(self):
        qs = Branch.objects.filter(organization=self.request.user.organization).select_related('settings')
        if self.request.user.role == 'reseller':
            qs = qs.filter(active=True)
        return qs

    def perform_create(self, serializer):
        branch = serializer.save(organization=self.request.user.organization)
        BranchSettings.objects.get_or_create(branch=branch)

    @action(detail=True, methods=['post'])
    def activate(self, request, pk=None):
        branch = self.get_object()
        branch.active = True
        branch.save(update_fields=['active'])
        return Response(BranchSerializer(branch).data)

    @action(detail=True, methods=['post'])
    def deactivate(self, request, pk=None):
        branch = self.get_object()
        branch.active = False
        branch.save(update_fields=['active'])
        return Response(BranchSerializer(branch).data)


class BranchMembershipViewSet(viewsets.ModelViewSet):
    serializer_class = BranchMembershipSerializer
    permission_classes = [IsOwner]
    filterset_fields = ['branch', 'user', 'role', 'is_active']

    def get_queryset(self):
        return BranchMembership.objects.filter(
            branch__organization=self.request.user.organization
        ).select_related('user', 'branch')

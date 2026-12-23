from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit.services import log_audit
from apps.common.permissions import HasOrganization, IsOwner
from .models import OrganizationSettings
from .serializers import OrganizationSerializer, OrganizationSettingsSerializer


class CurrentOrganizationView(APIView):
    permission_classes = [HasOrganization]

    def get(self, request):
        org = request.user.organization
        return Response(OrganizationSerializer(org).data)

    def patch(self, request):
        if request.user.role != 'owner':
            return Response({'detail': 'Only owners can update organization details.'}, status=status.HTTP_403_FORBIDDEN)
        org = request.user.organization
        serializer = OrganizationSerializer(org, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        log_audit(
            organization=org,
            user=request.user,
            action='organization.updated',
            entity_type='Organization',
            entity_id=str(org.id),
            after_data=serializer.data,
        )
        return Response(serializer.data)


class OrganizationSettingsView(APIView):
    def get_permissions(self):
        if self.request.method in ('PUT', 'PATCH'):
            return [IsOwner()]
        return [HasOrganization()]

    def get(self, request):
        org = request.user.organization
        settings_obj, _ = OrganizationSettings.objects.get_or_create(
            organization=org,
            defaults={'shop_name': org.name, 'phone': org.phone, 'currency': org.currency},
        )
        return Response(OrganizationSettingsSerializer(settings_obj, context={'request': request}).data)

    def patch(self, request):
        org = request.user.organization
        settings_obj, _ = OrganizationSettings.objects.get_or_create(
            organization=org,
            defaults={'shop_name': org.name, 'phone': org.phone, 'currency': org.currency},
        )
        serializer = OrganizationSettingsSerializer(settings_obj, data=request.data, partial=True, context={'request': request})
        serializer.is_valid(raise_exception=True)
        serializer.save()
        log_audit(
            organization=org,
            user=request.user,
            action='organization_settings.updated',
            entity_type='OrganizationSettings',
            entity_id=str(settings_obj.id),
            after_data=serializer.data,
        )
        return Response(serializer.data)

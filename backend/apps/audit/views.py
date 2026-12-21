from rest_framework import serializers, viewsets
from apps.common.permissions import IsOwner
from .models import AuditLog


class AuditLogSerializer(serializers.ModelSerializer):
    user_name = serializers.CharField(source='user.full_name', read_only=True)

    class Meta:
        model = AuditLog
        fields = [
            'id',
            'user',
            'user_name',
            'role',
            'branch',
            'action',
            'entity_type',
            'entity_id',
            'before_data',
            'after_data',
            'reason',
            'created_at',
        ]
        read_only_fields = fields


class AuditLogViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = AuditLogSerializer
    permission_classes = [IsOwner]
    filterset_fields = ['action', 'entity_type', 'branch', 'user']
    search_fields = ['entity_id', 'reason', 'action']

    def get_queryset(self):
        return AuditLog.objects.filter(organization=self.request.user.organization).select_related('user', 'branch')

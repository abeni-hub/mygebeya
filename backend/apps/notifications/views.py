from django.db.models import Q
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.common.permissions import HasOrganization
from .models import Notification


class NotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Notification
        fields = ['id', 'audience', 'reseller', 'title', 'body', 'kind', 'read', 'created_at']
        read_only_fields = ['id', 'audience', 'reseller', 'title', 'body', 'kind', 'created_at']


class NotificationViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = NotificationSerializer
    permission_classes = [HasOrganization]
    filterset_fields = ['read', 'kind']

    def get_queryset(self):
        user = self.request.user
        qs = Notification.objects.filter(organization=user.organization)
        if user.role == 'reseller':
            qs = qs.filter(audience='reseller').filter(Q(reseller=user) | Q(reseller__isnull=True))
        elif user.role == 'owner':
            qs = qs.filter(Q(audience='owner') | Q(recipient=user))
        else:
            qs = qs.filter(Q(audience=user.role) | Q(recipient=user))
        return qs

    @action(detail=True, methods=['post'], url_path='mark-read')
    def mark_read(self, request, pk=None):
        notif = self.get_object()
        notif.read = True
        notif.save(update_fields=['read', 'updated_at'])
        return Response(NotificationSerializer(notif).data)

    @action(detail=False, methods=['post'], url_path='mark-all-read')
    def mark_all_read(self, request):
        updated = self.get_queryset().filter(read=False).update(read=True)
        return Response({'updated': updated})

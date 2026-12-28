from rest_framework import serializers
from apps.inventory.serializers import primary_product_image_urls
from .models import ScheduledTelegramPost


class ScheduledTelegramPostSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source='product.name', read_only=True)
    product_code = serializers.CharField(source='product.code', read_only=True)
    product_image_url = serializers.SerializerMethodField()
    image_url = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = ScheduledTelegramPost
        fields = [
            'id',
            'product',
            'product_name',
            'product_code',
            'product_image_url',
            'image',
            'image_url',
            'destination',
            'target_chat_id',
            'caption',
            'mode',
            'scheduled_for',
            'status',
            'attempts',
            'sent_at',
            'cancelled_at',
            'telegram_message_id',
            'error_message',
            'created_by',
            'created_by_name',
            'created_at',
            'updated_at',
        ]
        read_only_fields = fields

    def get_image_url(self, obj: ScheduledTelegramPost) -> str:
        if obj.image_id:
            return obj.image.thumbnail_url or obj.image.url or ''
        url, thumb = primary_product_image_urls(obj.product)
        return thumb or url

    def get_product_image_url(self, obj: ScheduledTelegramPost) -> str:
        if obj.image_id and obj.image.url:
            return obj.image.url
        url, _ = primary_product_image_urls(obj.product)
        return url

    def get_created_by_name(self, obj: ScheduledTelegramPost) -> str:
        return obj.created_by.full_name if obj.created_by_id else ''


class ScheduledTelegramPostCreateSerializer(serializers.Serializer):
    product = serializers.UUIDField()
    image = serializers.UUIDField(required=False, allow_null=True)
    destination = serializers.ChoiceField(
        choices=ScheduledTelegramPost.Destination.choices,
        default=ScheduledTelegramPost.Destination.CHANNEL,
    )
    target_chat_id = serializers.CharField(max_length=128, required=False, allow_blank=True, default='')
    caption = serializers.CharField(max_length=1024, required=False, allow_blank=True, default='')
    mode = serializers.ChoiceField(
        choices=ScheduledTelegramPost.Mode.choices,
        default=ScheduledTelegramPost.Mode.NOW,
    )
    scheduled_for = serializers.DateTimeField(required=False, allow_null=True)


class ScheduledTelegramPostUpdateSerializer(serializers.Serializer):
    image = serializers.UUIDField(required=False, allow_null=True)
    destination = serializers.ChoiceField(choices=ScheduledTelegramPost.Destination.choices, required=False)
    target_chat_id = serializers.CharField(max_length=128, required=False, allow_blank=True)
    caption = serializers.CharField(max_length=1024, required=False, allow_blank=True)
    mode = serializers.ChoiceField(choices=ScheduledTelegramPost.Mode.choices, required=False)
    scheduled_for = serializers.DateTimeField(required=False, allow_null=True)

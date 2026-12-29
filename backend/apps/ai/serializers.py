from decimal import Decimal
from rest_framework import serializers


class ProductDraftInputSerializer(serializers.Serializer):
    image = serializers.FileField(required=False, allow_null=True)
    image_id = serializers.UUIDField(required=False, allow_null=True)
    image_url = serializers.CharField(required=False, allow_blank=True, default='')
    hint_name = serializers.CharField(max_length=150, required=False, allow_blank=True, default='')
    selling_price = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal('0.00'),
        required=False,
        allow_null=True,
    )
    language = serializers.ChoiceField(choices=['en', 'bilingual', 'am'], default='en', required=False)

    def validate(self, attrs):
        has_file = attrs.get('image') is not None
        has_id = attrs.get('image_id') is not None
        has_url = bool((attrs.get('image_url') or '').strip())
        if not (has_file or has_id or has_url):
            raise serializers.ValidationError('Attach a product photo (image, image_id, or image_url) for AI analysis.')
        return attrs

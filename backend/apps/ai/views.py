from django.conf import settings
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.audit.services import log_audit
from apps.common.permissions import IsBranchStaffOrAbove
from .providers import AIServiceError, _candidate_models, generate_structured_product_draft
from .serializers import ProductDraftInputSerializer


class AIStatusView(APIView):
    """Report whether the free-tier Gemini AI integration is configured without exposing secrets."""

    permission_classes = [IsBranchStaffOrAbove]

    def get(self, request):
        api_key = (getattr(settings, 'GEMINI_API_KEY', '') or '').strip()
        models = _candidate_models()
        return Response(
            {
                'configured': bool(api_key),
                'provider': 'google-gemini',
                'model': models[0] if models else 'gemini-3.5-flash-lite',
                'fallback_models': models[1:],
                'free_tier': True,
                'setup_url': 'https://aistudio.google.com/apikey',
                'setup_hint': (
                    'Ready (Google Gemini Free Tier).'
                    if api_key
                    else 'Add a free GEMINI_API_KEY from https://aistudio.google.com/apikey to backend/.env to enable AI photo drafting.'
                ),
            }
        )


class ProductDraftAIView(APIView):
    """Analyze a product photo with Gemini Vision to draft structured catalog details + Telegram caption."""

    permission_classes = [IsBranchStaffOrAbove]
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'ai'

    def post(self, request):
        serializer = ProductDraftInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            draft = generate_structured_product_draft(
                organization=request.user.organization,
                uploaded_file=data.get('image'),
                image_id=data.get('image_id'),
                image_url=data.get('image_url', ''),
                hint_name=data.get('hint_name', ''),
                selling_price=data.get('selling_price'),
                language=data.get('language', 'en'),
            )
        except AIServiceError as exc:
            return Response({'detail': exc.detail}, status=exc.status_code)

        log_audit(
            organization=request.user.organization,
            user=request.user,
            action='ai.product_draft_generated',
            entity_type='AIDraft',
            entity_id=draft['category'],
            after_data={
                'name': draft['name'],
                'category': draft['category'],
                'brand': draft['brand'],
                **draft['meta'],
            },
        )
        return Response(draft, status=status.HTTP_200_OK)

import json
from io import BytesIO
from unittest.mock import patch

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image

from apps.audit.models import AuditLog
from apps.inventory.services import create_product


def _make_test_image_file(name: str = 'watch.webp', fmt: str = 'WEBP') -> SimpleUploadedFile:
    buf = BytesIO()
    Image.new('RGB', (160, 160), color=(30, 90, 70)).save(buf, format=fmt)
    buf.seek(0)
    mime = 'image/webp' if fmt == 'WEBP' else 'image/jpeg'
    return SimpleUploadedFile(name, buf.getvalue(), content_type=mime)


class _FakeGeminiResp:
    def __init__(self, status_code: int = 200, payload: dict | None = None):
        self.status_code = status_code
        self._payload = payload or {}
        self.ok = 200 <= status_code < 300

    def json(self):
        return self._payload


@pytest.mark.django_db
def test_ai_permissions_and_unconfigured_state(api_client, owner_user, branch_staff, reseller_one, settings):
    settings.GEMINI_API_KEY = ''

    # Reseller blocked from staff/owner AI endpoints
    api_client.force_authenticate(user=reseller_one)
    assert api_client.get('/api/v1/ai/status/').status_code == 403
    assert api_client.post('/api/v1/ai/draft-product/', {'image': _make_test_image_file()}, format='multipart').status_code == 403

    # Staff & owner get clean unconfigured status + 503 actionable instruction
    api_client.force_authenticate(user=branch_staff)
    st = api_client.get('/api/v1/ai/status/')
    assert st.status_code == 200
    assert st.data['configured'] is False
    assert st.data['free_tier'] is True
    assert 'aistudio.google.com/apikey' in st.data['setup_url']

    api_client.force_authenticate(user=owner_user)
    unconf = api_client.post('/api/v1/ai/draft-product/', {'image': _make_test_image_file()}, format='multipart')
    assert unconf.status_code == 503
    assert 'GEMINI_API_KEY' in unconf.data['detail']


@pytest.mark.django_db
def test_ai_product_draft_validation_and_ssrf_guard(api_client, owner_user, settings):
    settings.GEMINI_API_KEY = 'free-test-key'
    api_client.force_authenticate(user=owner_user)

    missing_photo = api_client.post('/api/v1/ai/draft-product/', {'hint_name': 'Watch'}, format='json')
    assert missing_photo.status_code == 400

    ssrf_attempt = api_client.post(
        '/api/v1/ai/draft-product/',
        {'image_url': 'http://127.0.0.1:8000/private.jpg'},
        format='json',
    )
    assert ssrf_attempt.status_code == 400


@pytest.mark.django_db
def test_ai_product_draft_gemini_vision_structured_output_and_audit(
    api_client, org, owner_user, settings, tmp_path
):
    settings.MEDIA_ROOT = str(tmp_path)
    settings.GEMINI_API_KEY = 'AIzaFakeFreeTierKey'
    settings.GEMINI_MODEL = 'gemini-3.5-flash-lite'
    settings.GEMINI_FALLBACK_MODELS = ['gemini-4-hydrogen', 'gemini-3.8-flash']

    captured_calls = []

    def fake_gemini_post(url, headers=None, json=None, timeout=25):
        captured_calls.append({'url': url, 'headers': headers, 'json': json})
        return _FakeGeminiResp(
            200,
            {
                'candidates': [
                    {
                        'content': {
                            'parts': [
                                {
                                    'text': (
                                        '{\n'
                                        '  "name": "Lattafa Khamrah Qahwa EDP",\n'
                                        '  "category": "Perfumes",\n'
                                        '  "brand": "Lattafa",\n'
                                        '  "tags": ["Arabic Perfumes", "arabic perfumes", "Original Perfumes"],\n'
                                        '  "description": "Warm spiced vanilla and coffee Arabian Eau de Parfum in a faceted amber glass bottle.",\n'
                                        '  "telegram_caption": "✨ Lattafa Khamrah Qahwa (Original Arabic Perfume)\\n💰 Price: 5,200 ETB\\nአዲስ ኦሪጅናል የአረብ ሽቶ!"\n'
                                        '}'
                                    )
                                }
                            ]
                        }
                    }
                ],
                'usageMetadata': {
                    'promptTokenCount': 310,
                    'candidatesTokenCount': 110,
                    'totalTokenCount': 420,
                },
            },
        )

    api_client.force_authenticate(user=owner_user)
    with patch('apps.ai.providers.requests.post', side_effect=fake_gemini_post):
        res = api_client.post(
            '/api/v1/ai/draft-product/',
            {
                'image': _make_test_image_file('lattafa.webp', 'WEBP'),
                'hint_name': 'Khamrah coffee',
                'selling_price': '5200.00',
                'language': 'bilingual',
            },
            format='multipart',
        )

    assert res.status_code == 200, res.data
    assert res.data['name'] == 'Lattafa Khamrah Qahwa EDP'
    assert res.data['category'] == 'Perfumes'
    assert res.data['brand'] == 'Lattafa'
    assert res.data['tags'] == ['Arabic Perfumes', 'Original Perfumes']
    assert '5,200 ETB' in res.data['telegram_caption']
    assert res.data['meta']['model'] == 'gemini-3.5-flash-lite'
    assert res.data['meta']['free_tier'] is True
    assert res.data['meta']['total_tokens'] == 420

    # Ensure key sent in header (never query string) & image normalized to JPEG + JSON schema used
    assert len(captured_calls) == 1
    assert captured_calls[0]['url'].endswith('/models/gemini-3.5-flash-lite:generateContent')
    assert 'AIzaFakeFreeTierKey' not in captured_calls[0]['url']
    assert captured_calls[0]['headers']['x-goog-api-key'] == 'AIzaFakeFreeTierKey'
    parts = captured_calls[0]['json']['contents'][0]['parts']
    assert parts[0]['inlineData']['mimeType'] == 'image/jpeg'
    assert captured_calls[0]['json']['generationConfig']['responseMimeType'] == 'application/json'
    assert 'Amharic' in parts[1]['text']

    assert AuditLog.objects.filter(organization=org, action='ai.product_draft_generated').exists()


@pytest.mark.django_db
def test_ai_gemini_free_tier_fallback_and_stored_image_id(
    api_client, org, owner_user, branches, settings, tmp_path
):
    settings.MEDIA_ROOT = str(tmp_path)
    settings.GEMINI_API_KEY = 'AIzaFakeFreeTierKey'
    settings.GEMINI_MODEL = 'gemini-3.5-flash-lite'
    settings.GEMINI_FALLBACK_MODELS = ['gemini-4-hydrogen']

    branch = branches['main']
    prod, _ = create_product(
        organization=org,
        user=owner_user,
        name='Draft Watch',
        category='Watches',
        selling_price=4800,
        wholesale_price=4800,
        branch=branch,
        initial_quantity=2,
    )
    api_client.force_authenticate(user=owner_user)
    up = api_client.post(
        '/api/v1/product-images/upload-direct/',
        {'product': str(prod.id), 'file': _make_test_image_file('watch.jpg', 'JPEG'), 'is_primary': 'true'},
        format='multipart',
    )
    assert up.status_code == 201
    img_id = up.data['id']

    attempts = []

    def fallback_post(url, headers=None, json=None, timeout=25):
        attempts.append(url)
        if 'gemini-3.5-flash-lite:' in url:
            return _FakeGeminiResp(429, {'error': {'message': 'Quota exceeded'}})
        return _FakeGeminiResp(
            200,
            {
                'candidates': [
                    {
                        'content': {
                            'parts': [
                                {
                                    'text': '```json\n' + json_module.dumps({
                                        'name': 'Classic Stainless Watch',
                                        'category': 'UnknownWeirdCategory',
                                        'brand': '',
                                        'tags': ['Outsourced Watches'],
                                        'description': 'Brushed stainless watch with black dial.',
                                        'telegram_caption': '⌚ Classic Stainless Watch\n✅ Available now',
                                    }) + '\n```'
                                }
                            ]
                        }
                    }
                ],
                'usageMetadata': {'promptTokenCount': 200, 'candidatesTokenCount': 60, 'totalTokenCount': 260},
            },
        )

    import json as json_module

    with patch('apps.ai.providers.requests.post', side_effect=fallback_post):
        res = api_client.post('/api/v1/ai/draft-product/', {'image_id': img_id}, format='json')

    assert res.status_code == 200, res.data
    assert len(attempts) == 2
    assert res.data['meta']['model'] == 'gemini-4-hydrogen'
    assert res.data['category'] == 'Other'

    # If all models return 429, surface clean 429 rate-limit error
    with patch(
        'apps.ai.providers.requests.post',
        return_value=_FakeGeminiResp(429, {'error': {'message': 'Quota exceeded'}}),
    ):
        rate_limited = api_client.post('/api/v1/ai/draft-product/', {'image_id': img_id}, format='json')
    assert rate_limited.status_code == 429
    assert 'rate limit' in rate_limited.data['detail'].lower()

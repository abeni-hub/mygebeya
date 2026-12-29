from django.urls import path
from .views import AIStatusView, ProductDraftAIView

urlpatterns = [
    path('ai/status/', AIStatusView.as_view(), name='ai-status'),
    path('ai/draft-product/', ProductDraftAIView.as_view(), name='ai-draft-product'),
]

from django.urls import include, path
from rest_framework.routers import DefaultRouter
from .views import PromotionViewSet

router = DefaultRouter()
router.register('promotions', PromotionViewSet, basename='promotions')

urlpatterns = [
    path('', include(router.urls)),
]

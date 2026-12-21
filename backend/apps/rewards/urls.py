from django.urls import include, path
from rest_framework.routers import DefaultRouter
from .views import PointViewSet, RewardRedemptionViewSet, RewardViewSet

router = DefaultRouter()
router.register('points', PointViewSet, basename='points')
router.register('rewards', RewardViewSet, basename='rewards')
router.register('reward-redemptions', RewardRedemptionViewSet, basename='reward-redemptions')

urlpatterns = [
    path('', include(router.urls)),
]

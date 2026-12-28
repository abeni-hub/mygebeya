from django.urls import include, path
from rest_framework.routers import DefaultRouter
from .views import (
    ChallengeAchievementViewSet,
    PointViewSet,
    RewardRedemptionViewSet,
    RewardViewSet,
    SalesChallengeViewSet,
)

router = DefaultRouter()
router.register('points', PointViewSet, basename='points')
router.register('rewards', RewardViewSet, basename='rewards')
router.register('reward-redemptions', RewardRedemptionViewSet, basename='reward-redemptions')
router.register('challenges', SalesChallengeViewSet, basename='challenges')
router.register('challenge-achievements', ChallengeAchievementViewSet, basename='challenge-achievements')

urlpatterns = [
    path('', include(router.urls)),
]

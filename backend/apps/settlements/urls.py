from django.urls import include, path
from rest_framework.routers import DefaultRouter
from .views import FinancialAdjustmentViewSet, SettlementViewSet

router = DefaultRouter()
router.register('settlements', SettlementViewSet, basename='settlements')
router.register('adjustments', FinancialAdjustmentViewSet, basename='adjustments')

urlpatterns = [
    path('', include(router.urls)),
]

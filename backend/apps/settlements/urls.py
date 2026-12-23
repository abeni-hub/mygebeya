from django.urls import include, path
from rest_framework.routers import DefaultRouter
from .views import FinancialAdjustmentViewSet, SettlementViewSet, WeeklyCommissionReportViewSet

router = DefaultRouter()
router.register('settlements', SettlementViewSet, basename='settlements')
router.register('adjustments', FinancialAdjustmentViewSet, basename='adjustments')
router.register('weekly-commission-reports', WeeklyCommissionReportViewSet, basename='weekly-commission-reports')

urlpatterns = [
    path('', include(router.urls)),
]

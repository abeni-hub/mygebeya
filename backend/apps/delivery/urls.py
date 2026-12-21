from django.urls import include, path
from rest_framework.routers import DefaultRouter
from .views import DeliveryRecordViewSet, DeliveryZoneViewSet

router = DefaultRouter()
router.register('delivery-locations', DeliveryZoneViewSet, basename='delivery-locations')
router.register('delivery', DeliveryRecordViewSet, basename='delivery')

urlpatterns = [
    path('', include(router.urls)),
]

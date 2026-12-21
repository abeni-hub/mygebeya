from django.urls import include, path
from rest_framework.routers import DefaultRouter
from .views import CustomerInterestViewSet, OrderViewSet, ReservationViewSet

router = DefaultRouter()
router.register('interests', CustomerInterestViewSet, basename='interests')
router.register('reservations', ReservationViewSet, basename='reservations')
router.register('orders', OrderViewSet, basename='orders')

urlpatterns = [
    path('', include(router.urls)),
]

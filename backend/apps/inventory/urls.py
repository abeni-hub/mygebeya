from django.urls import include, path
from rest_framework.routers import DefaultRouter
from .views import (
    ProductImageViewSet,
    ProductOptionGroupViewSet,
    ProductViewSet,
    StockBatchViewSet,
    StockMovementViewSet,
    StockTransferViewSet,
)

router = DefaultRouter()
router.register('products', ProductViewSet, basename='products')
router.register('product-options', ProductOptionGroupViewSet, basename='product-options')
router.register('product-images', ProductImageViewSet, basename='product-images')
router.register('stock-batches', StockBatchViewSet, basename='stock-batches')
router.register('stock-movements', StockMovementViewSet, basename='stock-movements')
router.register('stock-transfers', StockTransferViewSet, basename='stock-transfers')

urlpatterns = [
    path('', include(router.urls)),
]

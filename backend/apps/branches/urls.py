from django.urls import include, path
from rest_framework.routers import DefaultRouter
from .views import BranchMembershipViewSet, BranchViewSet

router = DefaultRouter()
router.register('branches', BranchViewSet, basename='branches')
router.register('branch-memberships', BranchMembershipViewSet, basename='branch-memberships')

urlpatterns = [
    path('', include(router.urls)),
]

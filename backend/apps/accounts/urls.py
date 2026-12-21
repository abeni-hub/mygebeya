from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    ChangePasswordView,
    LoginView,
    LogoutView,
    MeView,
    PasswordResetRequestView,
    RefreshView,
    ResellerRegisterView,
    UserViewSet,
)

router = DefaultRouter()
router.register('users', UserViewSet, basename='users')

auth_urlpatterns = [
    path('login/', LoginView.as_view(), name='auth-login'),
    path('register/', ResellerRegisterView.as_view(), name='auth-register'),
    path('refresh/', RefreshView.as_view(), name='auth-refresh'),
    path('logout/', LogoutView.as_view(), name='auth-logout'),
    path('me/', MeView.as_view(), name='auth-me'),
    path('change-password/', ChangePasswordView.as_view(), name='auth-change-password'),
    path('password-reset/', PasswordResetRequestView.as_view(), name='auth-password-reset'),
]

users_urlpatterns = [
    path('', include(router.urls)),
]

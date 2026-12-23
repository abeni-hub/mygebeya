from django.contrib.auth.tokens import default_token_generator
from django.db.models import Q
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenRefreshView

from apps.audit.services import log_audit
from apps.common.permissions import IsBranchStaffOrAbove, IsOwner
from .models import ResellerProfile, User
from .serializers import (
    ChangePasswordSerializer,
    LoginSerializer,
    PasswordResetRequestSerializer,
    ResellerRegisterSerializer,
    UserCreateSerializer,
    UserSerializer,
)


class LoginView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'auth'

    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return Response(serializer.validated_data, status=status.HTTP_200_OK)


class ResellerRegisterView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'auth'

    def post(self, request):
        serializer = ResellerRegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        return Response(
            {
                'detail': 'Registration submitted and pending owner approval.',
                'pending_approval': True,
                'user': UserSerializer(user).data,
            },
            status=status.HTTP_201_CREATED,
        )


class RefreshView(TokenRefreshView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'auth'


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        refresh_token = request.data.get('refresh')
        if not refresh_token:
            return Response({'detail': 'Refresh token is required.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            token = RefreshToken(refresh_token)
            token.blacklist()
        except Exception:
            return Response({'detail': 'Invalid refresh token.'}, status=status.HTTP_400_BAD_REQUEST)
        return Response({'detail': 'Logged out successfully.'}, status=status.HTTP_200_OK)


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(UserSerializer(request.user, context={'request': request}).data)

    def patch(self, request):
        serializer = UserSerializer(request.user, data=request.data, partial=True, context={'request': request})
        serializer.is_valid(raise_exception=True)
        # Prevent non-owners from changing their own role or active status
        serializer.save(role=request.user.role, is_active=request.user.is_active)
        return Response(serializer.data)


class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = ChangePasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if not request.user.check_password(serializer.validated_data['old_password']):
            return Response({'detail': 'Old password is incorrect.'}, status=status.HTTP_400_BAD_REQUEST)
        request.user.set_password(serializer.validated_data['new_password'])
        request.user.save(update_fields=['password'])
        return Response({'detail': 'Password updated.'})


class PasswordResetRequestView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'auth'

    def post(self, request):
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        identifier = serializer.validated_data['identifier']
        user = User.objects.filter(Q(phone=identifier) | Q(email__iexact=identifier), is_active=True).first()
        if user:
            # Token generated for out-of-band delivery (email/SMS/Telegram)
            default_token_generator.make_token(user)
        return Response({'detail': 'If an active account exists, password reset instructions have been issued.'})


class UserViewSet(viewsets.ModelViewSet):
    filterset_fields = ['role', 'is_active']
    search_fields = ['full_name', 'phone', 'email']

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [IsBranchStaffOrAbove()]
        return [IsOwner()]

    def get_queryset(self):
        qs = User.objects.filter(organization=self.request.user.organization).select_related('reseller_profile')
        if self.request.user.role != User.Role.OWNER:
            qs = qs.filter(role=User.Role.RESELLER, is_active=True)
        return qs

    def get_serializer_class(self):
        if self.action == 'create':
            return UserCreateSerializer
        return UserSerializer

    @action(detail=True, methods=['post'])
    def deactivate(self, request, pk=None):
        user = self.get_object()
        if user == request.user:
            return Response({'detail': 'Cannot deactivate yourself.'}, status=status.HTTP_400_BAD_REQUEST)
        user.is_active = False
        user.save(update_fields=['is_active'])
        if hasattr(user, 'reseller_profile'):
            user.reseller_profile.status = ResellerProfile.Status.INACTIVE
            user.reseller_profile.save(update_fields=['status'])
        log_audit(
            organization=request.user.organization,
            user=request.user,
            action='user.deactivated',
            entity_type='User',
            entity_id=str(user.id),
            after_data={'is_active': False},
        )
        return Response(UserSerializer(user, context={'request': request}).data)

    @action(detail=True, methods=['post'])
    def activate(self, request, pk=None):
        user = self.get_object()
        user.is_active = True
        user.save(update_fields=['is_active'])
        if hasattr(user, 'reseller_profile'):
            user.reseller_profile.status = ResellerProfile.Status.ACTIVE
            user.reseller_profile.save(update_fields=['status'])
        log_audit(
            organization=request.user.organization,
            user=request.user,
            action='user.activated',
            entity_type='User',
            entity_id=str(user.id),
            after_data={'is_active': True},
        )
        return Response(UserSerializer(user, context={'request': request}).data)

import uuid
from django.shortcuts import get_object_or_404
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from apps.accounts.models import User
from apps.common.permissions import HasOrganization, IsOwner
from .challenges import fulfill_challenge_prize
from .models import (
    ChallengeAchievement,
    PointTransaction,
    Reward,
    RewardRedemption,
    SalesChallenge,
)
from .serializers import (
    ChallengeAchievementSerializer,
    PointTransactionSerializer,
    RewardRedemptionSerializer,
    RewardSerializer,
    SalesChallengeSerializer,
)
from .services import get_point_balance, redeem_reward, transition_reward_redemption


class PointViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = PointTransactionSerializer
    permission_classes = [HasOrganization]
    filterset_fields = ['reseller', 'kind']

    def get_queryset(self):
        qs = PointTransaction.objects.filter(organization=self.request.user.organization).select_related('reseller')
        if self.request.user.role == 'reseller':
            qs = qs.filter(reseller=self.request.user)
        return qs

    @action(detail=False, methods=['get'])
    def balance(self, request):
        reseller = request.user
        if request.user.role == 'owner' and request.query_params.get('reseller'):
            reseller = get_object_or_404(User, id=request.query_params['reseller'], organization=request.user.organization)
        return Response({'reseller_id': str(reseller.id), 'balance': get_point_balance(reseller)})

    @action(detail=False, methods=['post'], permission_classes=[IsOwner])
    def adjust(self, request):
        reseller_raw = request.data.get('reseller')
        try:
            reseller_id = uuid.UUID(str(reseller_raw))
        except (TypeError, ValueError):
            return Response({'detail': 'Valid reseller UUID is required.'}, status=status.HTTP_400_BAD_REQUEST)
        reseller = get_object_or_404(User, id=reseller_id, organization=request.user.organization)
        try:
            points = int(request.data.get('points'))
        except (TypeError, ValueError):
            return Response({'detail': 'points must be an integer.'}, status=status.HTTP_400_BAD_REQUEST)
        label = str(request.data.get('label') or 'Manual point adjustment')
        if points == 0:
            return Response({'detail': 'Points cannot be zero.'}, status=status.HTTP_400_BAD_REQUEST)
        tx = PointTransaction.objects.create(
            organization=request.user.organization,
            reseller=reseller,
            kind=PointTransaction.Kind.ADJUSTMENT,
            label=label,
            points=points,
            created_by=request.user,
        )
        return Response(PointTransactionSerializer(tx).data, status=status.HTTP_201_CREATED)


class RewardViewSet(viewsets.ModelViewSet):
    serializer_class = RewardSerializer

    def get_permissions(self):
        if self.action in ('create', 'update', 'partial_update', 'destroy'):
            return [IsOwner()]
        return [HasOrganization()]

    def get_queryset(self):
        qs = Reward.objects.filter(organization=self.request.user.organization)
        if self.request.user.role == 'reseller':
            qs = qs.filter(active=True)
        return qs

    def perform_create(self, serializer):
        serializer.save(organization=self.request.user.organization)

    @action(detail=True, methods=['post'])
    def redeem(self, request, pk=None):
        redemption = redeem_reward(reseller=request.user, reward=self.get_object())
        return Response(RewardRedemptionSerializer(redemption).data, status=status.HTTP_201_CREATED)


class RewardRedemptionViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = RewardRedemptionSerializer
    filterset_fields = ['reseller', 'status']

    def get_permissions(self):
        if self.action in ('approve', 'fulfill', 'reject'):
            return [IsOwner()]
        return [HasOrganization()]

    def get_queryset(self):
        qs = RewardRedemption.objects.filter(organization=self.request.user.organization).select_related('reward', 'reseller')
        if self.request.user.role == 'reseller':
            qs = qs.filter(reseller=self.request.user)
        return qs

    @action(detail=True, methods=['post'])
    def approve(self, request, pk=None):
        redemption = transition_reward_redemption(
            redemption=self.get_object(), new_status=RewardRedemption.Status.APPROVED, user=request.user
        )
        return Response(RewardRedemptionSerializer(redemption).data)

    @action(detail=True, methods=['post'])
    def fulfill(self, request, pk=None):
        redemption = transition_reward_redemption(
            redemption=self.get_object(), new_status=RewardRedemption.Status.FULFILLED, user=request.user
        )
        return Response(RewardRedemptionSerializer(redemption).data)

    @action(detail=True, methods=['post'])
    def reject(self, request, pk=None):
        redemption = transition_reward_redemption(
            redemption=self.get_object(), new_status=RewardRedemption.Status.REJECTED, user=request.user
        )
        return Response(RewardRedemptionSerializer(redemption).data)


class SalesChallengeViewSet(viewsets.ModelViewSet):
    serializer_class = SalesChallengeSerializer
    filterset_fields = ['active', 'timeframe', 'reward_type', 'scope']

    def get_permissions(self):
        if self.action in ('create', 'update', 'partial_update', 'destroy'):
            return [IsOwner()]
        return [HasOrganization()]

    def get_queryset(self):
        qs = (
            SalesChallenge.objects.filter(organization=self.request.user.organization)
            .prefetch_related('products', 'achievements')
        )
        if self.request.user.role == 'reseller':
            qs = qs.filter(active=True)
        return qs

    def perform_create(self, serializer):
        serializer.save(organization=self.request.user.organization, created_by=self.request.user)


class ChallengeAchievementViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = ChallengeAchievementSerializer
    filterset_fields = ['challenge', 'reseller', 'prize_status']

    def get_permissions(self):
        if self.action == 'fulfill':
            return [IsOwner()]
        return [HasOrganization()]

    def get_queryset(self):
        qs = ChallengeAchievement.objects.filter(organization=self.request.user.organization).select_related('challenge', 'reseller')
        if self.request.user.role == 'reseller':
            qs = qs.filter(reseller=self.request.user)
        return qs

    @action(detail=True, methods=['post'])
    def fulfill(self, request, pk=None):
        ach = fulfill_challenge_prize(achievement=self.get_object(), user=request.user)
        return Response(ChallengeAchievementSerializer(ach).data)

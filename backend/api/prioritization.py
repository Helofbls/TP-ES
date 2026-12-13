"""
P14 - Priorização (UC-PO-01, UC-PO-02, UC-PO-03).

  GET  /api/prioritization/                 lista ordenada + estimativas + ROI
  PUT  /api/prioritization/order/           guarda a nova ordem {"order": [ids]}
  PUT  /api/prioritization/<id>/estimate/   guarda impacto + story points
  GET  /api/prioritization/ai-suggestion/   ordem sugerida (heurística por ROI)

ROI = pontuação do impacto (High 30, Medium 20, Low 10) / story points.
A "sugestão de IA" é uma heurística local (votos, impacto e esforço), não um
modelo externo; precisa de pelo menos MIN_ESTIMATED pedidos estimados.
"""
from django.db import transaction
from django.db.models import Count
from django.shortcuts import get_object_or_404
from rest_framework import permissions, serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import (
    AcceptanceCriterion, FeatureEstimate, FeatureRequest, FeatureRequestActivity,
    PriorityRank, UserStory,
)
from .story_suggestions import suggest_stories

IMPACT_SCORE = {'high': 30, 'medium': 20, 'low': 10}
PLANNER_ROLES = ('product_owner', 'scrum_master')
ESTIMATOR_ROLES = PLANNER_ROLES + ('developer',)
MIN_ESTIMATED = 3


def _is_admin(user):
    return user.is_staff or user.is_superuser


class CanPrioritize(permissions.BasePermission):
    """Todos leem; só PO, SM e admin reordenam."""

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            return False
        if request.method in permissions.SAFE_METHODS:
            return True
        return _is_admin(user) or user.role in PLANNER_ROLES


def _roi(impact, points):
    if not impact or not points:
        return None
    return round(IMPACT_SCORE[impact] / points, 1)


def _serialize(fr):
    estimate = getattr(fr, 'estimate', None)
    rank = getattr(fr, 'priority_rank', None)
    impact = estimate.impact if estimate else None
    points = estimate.story_points if estimate else None
    return {
        'id': fr.id,
        'title': fr.title,
        'votes': fr.vote_count,
        'status': fr.status,
        'status_display': fr.get_status_display(),
        'category': fr.category,
        'category_label': fr.get_category_display(),
        'in_backlog': bool(fr.user_stories.all()),
        'position': rank.position if rank else None,
        'impact': impact,
        'story_points': points,
        'roi': _roi(impact, points),
        'estimated_by': estimate.estimated_by.full_name if estimate and estimate.estimated_by else None,
        'estimated_at': estimate.estimated_at.isoformat() if estimate else None,
    }


def _queryset():
    return (
        FeatureRequest.objects.exclude(status__in=['completed', 'rejected'])
        .select_related('estimate__estimated_by', 'priority_rank')
        .prefetch_related('user_stories')
        .annotate(vote_count=Count('votes', distinct=True))
    )


def _items():
    """Pedidos com posição guardada primeiro (por ordem); os restantes por votos."""
    def key(fr):
        rank = getattr(fr, 'priority_rank', None)
        return (0, rank.position, fr.id) if rank else (1, -fr.vote_count, fr.id)

    return [_serialize(fr) for fr in sorted(_queryset(), key=key)]


class PrioritizationListView(APIView):
    permission_classes = [CanPrioritize]

    def get(self, request):
        return Response({'items': _items()})


class OrderSerializer(serializers.Serializer):
    order = serializers.ListField(child=serializers.IntegerField(), allow_empty=False)

    def validate_order(self, value):
        if len(set(value)) != len(value):
            raise serializers.ValidationError('Repeated requests in the order.')
        existing = set(FeatureRequest.objects.filter(pk__in=value).values_list('pk', flat=True))
        missing = [pk for pk in value if pk not in existing]
        if missing:
            raise serializers.ValidationError(f'Unknown requests: {missing}')
        return value


class PrioritizationOrderView(APIView):
    permission_classes = [CanPrioritize]

    def put(self, request):
        serializer = OrderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        order = serializer.validated_data['order']
        with transaction.atomic():
            PriorityRank.objects.filter(feature_request_id__in=order).delete()
            PriorityRank.objects.bulk_create(
                [
                    PriorityRank(feature_request_id=pk, position=index, updated_by=request.user)
                    for index, pk in enumerate(order, start=1)
                ]
            )
        return Response({'items': _items()})


class EstimateSerializer(serializers.Serializer):
    impact = serializers.ChoiceField(choices=list(IMPACT_SCORE))
    story_points = serializers.IntegerField(min_value=1, max_value=100)


class FeatureEstimateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def put(self, request, pk):
        user = request.user
        if not (_is_admin(user) or user.role in ESTIMATOR_ROLES):
            return Response(
                {'detail': 'Only developers, Product Owners, Scrum Masters and admins can estimate.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        feature = get_object_or_404(_queryset(), pk=pk)
        serializer = EstimateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        FeatureEstimate.objects.update_or_create(
            feature_request=feature,
            defaults={**serializer.validated_data, 'estimated_by': user},
        )
        refreshed = _queryset().get(pk=pk)
        return Response(_serialize(refreshed))


def _why(item, max_votes):
    if item['roi'] is None:
        return 'Needs an estimate first.'
    reasons = []
    if max_votes > 0 and item['votes'] == max_votes:
        reasons.append('most voted')
    if item['impact'] == 'high':
        reasons.append('high impact')
    if item['story_points'] <= 3:
        reasons.append('low effort')
    elif item['story_points'] >= 13:
        reasons.append('large effort')
    if not reasons:
        reasons.append('balanced impact and effort')
    text = ', '.join(reasons)
    return text[0].upper() + text[1:] + '.'


class AiSuggestionView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        items = _items()
        estimated = [i for i in items if i['roi'] is not None]
        if len(estimated) < MIN_ESTIMATED:
            return Response(
                {'sufficient': False, 'estimated': len(estimated), 'needed': MIN_ESTIMATED}
            )
        ranked = sorted(
            items,
            key=lambda i: (i['roi'] is None, -(i['roi'] or 0), -i['votes'], i['id']),
        )
        max_votes = max(i['votes'] for i in items)
        return Response(
            {
                'sufficient': True,
                'suggestion': [
                    {'id': i['id'], 'title': i['title'], 'why': _why(i, max_votes)} for i in ranked
                ],
            }
        )


def _is_planner(user):
    return _is_admin(user) or user.role in PLANNER_ROLES


def _log(feature, user, description):
    FeatureRequestActivity.objects.create(feature_request=feature, actor=user, description=description)


class SendToBacklogView(APIView):
    """POST {"ids": [...]}: aprova os pedidos e cria a user story que aparece no Backlog."""
    permission_classes = [CanPrioritize]

    def post(self, request):
        serializer = OrderSerializer(data={'order': request.data.get('ids', [])})
        serializer.is_valid(raise_exception=True)
        features = list(_queryset().filter(pk__in=serializer.validated_data['order']))

        # O Backlog mostra as stories por equipa: sem equipa o pedido não aparecia lá
        without_team = [f.title for f in features if not f.assigned_team_id]
        if without_team:
            return Response(
                {'detail': 'Atribui primeiro uma equipa a: ' + ', '.join(without_team) + '.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        allowed_points = [value for value, _ in UserStory.POINT_CHOICES]
        with transaction.atomic():
            for feature in features:
                if feature.status in ('new', 'under_review'):
                    feature.status = 'approved'
                    feature.save(update_fields=['status'])
                    _log(feature, request.user, f'Status changed to Approved by {request.user.full_name}')
                if feature.user_stories.all():
                    continue  # já está no backlog
                draft = suggest_stories(feature)[0]
                estimate = getattr(feature, 'estimate', None)
                points = estimate.story_points if estimate else None
                story = UserStory.objects.create(
                    feature_request=feature,
                    role=draft['role'],
                    goal=draft['goal'],
                    benefit=draft['benefit'],
                    story_points=points if points in allowed_points else None,
                    is_suggested=True,
                    created_by=request.user,
                )
                for order, text in enumerate(draft['criteria']):
                    AcceptanceCriterion.objects.create(story=story, text=text, order=order)
        return Response({'items': _items()})


class MergeSerializer(serializers.Serializer):
    source = serializers.IntegerField()
    target = serializers.IntegerField()


class MergeRequestsView(APIView):
    """Junta um pedido repetido a outro: os votos passam e o repetido fica Rejected."""
    permission_classes = [CanPrioritize]

    def post(self, request):
        if not _is_planner(request.user):
            return Response(status=status.HTTP_403_FORBIDDEN)
        serializer = MergeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if data['source'] == data['target']:
            raise serializers.ValidationError('Choose two different requests.')
        source = get_object_or_404(_queryset(), pk=data['source'])
        target = get_object_or_404(_queryset(), pk=data['target'])
        with transaction.atomic():
            target.votes.add(*source.votes.all())
            source.status = 'rejected'
            source.save(update_fields=['status'])
            _log(source, request.user, f'Merged into "{target.title}"'[:255])
            _log(target, request.user, f'Merged with "{source.title}"'[:255])
        return Response({'items': _items()})

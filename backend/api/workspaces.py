"""
P23 - Administração: workspaces (UC-SM-09).

Um workspace é uma equipa (Team) gerida por um administrador. Nada do que já
existe em Team muda: as definições extra (arquivada, duração do sprint,
estimativa) ficam em WorkspaceSettings.

  GET  /api/workspaces/                lista (ativos primeiro, arquivados no fim)
  POST /api/workspaces/                cria e notifica os membros
  POST /api/workspaces/<id>/archive/   arquiva (mantém histórico e métricas)
  POST /api/workspaces/<id>/restore/   volta a ativar
"""
from django.core.exceptions import ObjectDoesNotExist
from django.db import transaction
from django.db.models import Count
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from .models import CustomUser, Team, TeamActivity, UserStory, WorkspaceSettings
from .notifications import _notify
from .views import IsAdministrator

DEFAULT_SPRINT_LENGTH = 2
DEFAULT_ESTIMATION = 'story_points'


def _settings_of(team):
    try:
        return team.workspace_settings
    except ObjectDoesNotExist:
        return None  # equipa criada no P12: conta como ativa, com as definições por omissão


def _backlog_counts():
    """Quantas user stories tem cada equipa (as dos pedidos atribuídos a ela)."""
    rows = (
        UserStory.objects.filter(feature_request__assigned_team__isnull=False)
        .values('feature_request__assigned_team')
        .annotate(total=Count('id'))
    )
    return {row['feature_request__assigned_team']: row['total'] for row in rows}


def serialize_workspace(team, backlog_counts=None):
    cfg = _settings_of(team)
    counts = backlog_counts if backlog_counts is not None else _backlog_counts()
    return {
        'id': team.id,
        'name': team.name,
        'description': team.description,
        'members_count': len(team.members.all()),
        'backlog_items': counts.get(team.id, 0),
        'is_archived': bool(cfg and cfg.is_archived),
        'sprint_length_weeks': cfg.sprint_length_weeks if cfg else DEFAULT_SPRINT_LENGTH,
        'estimation': cfg.estimation if cfg else DEFAULT_ESTIMATION,
    }


class WorkspaceCreateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=80)
    description = serializers.CharField(max_length=255, allow_blank=True, required=False, default='')
    sprint_length_weeks = serializers.ChoiceField(
        choices=[value for value, _ in WorkspaceSettings.SPRINT_LENGTH_CHOICES], default=DEFAULT_SPRINT_LENGTH
    )
    estimation = serializers.ChoiceField(
        choices=[value for value, _ in WorkspaceSettings.ESTIMATION_CHOICES], default=DEFAULT_ESTIMATION
    )
    members = serializers.ListField(child=serializers.IntegerField(), required=False, default=list)

    def validate_name(self, value):
        if Team.objects.filter(name__iexact=value).exists():
            raise serializers.ValidationError('A workspace with this name already exists.')
        return value

    def validate_members(self, value):
        found = set(CustomUser.objects.filter(pk__in=value, is_active=True).values_list('pk', flat=True))
        unknown = [pk for pk in value if pk not in found]
        if unknown:
            raise serializers.ValidationError(f'Unknown or inactive users: {unknown}')
        return value


class WorkspaceViewSet(viewsets.ViewSet):
    """Só administradores gerem workspaces."""
    permission_classes = [IsAdministrator]

    def list(self, request):
        teams = list(Team.objects.prefetch_related('members').select_related('workspace_settings'))
        counts = _backlog_counts()
        items = [serialize_workspace(team, counts) for team in teams]
        items.sort(key=lambda item: (item['is_archived'], item['id']))
        return Response(items)

    def create(self, request):
        serializer = WorkspaceCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        with transaction.atomic():
            team = Team.objects.create(
                name=data['name'], description=data['description'], created_by=request.user
            )
            members = set(CustomUser.objects.filter(pk__in=data['members'], is_active=True))
            members.add(request.user)
            team.members.add(*members)
            WorkspaceSettings.objects.create(
                team=team,
                sprint_length_weeks=data['sprint_length_weeks'],
                estimation=data['estimation'],
            )
            TeamActivity.objects.create(
                team=team, actor=request.user, description=f'Workspace created by {request.user.full_name}.'
            )

        for member in members:
            if member.pk != request.user.pk:
                _notify(member, 'status', f'You were added to the workspace {team.name}', team=team)

        team = Team.objects.prefetch_related('members').get(pk=team.pk)
        return Response(serialize_workspace(team), status=status.HTTP_201_CREATED)

    def _set_archived(self, request, pk, archived):
        team = get_object_or_404(Team.objects.prefetch_related('members'), pk=pk)
        cfg, _ = WorkspaceSettings.objects.get_or_create(team=team)
        cfg.is_archived = archived
        cfg.archived_at = timezone.now() if archived else None
        cfg.save(update_fields=['is_archived', 'archived_at'])
        verb = 'archived' if archived else 'restored'
        TeamActivity.objects.create(
            team=team, actor=request.user, description=f'Workspace {verb} by {request.user.full_name}.'
        )
        team = Team.objects.prefetch_related('members').get(pk=team.pk)
        return Response(serialize_workspace(team))

    @action(detail=True, methods=['post'])
    def archive(self, request, pk=None):
        return self._set_archived(request, pk, True)

    @action(detail=True, methods=['post'])
    def restore(self, request, pk=None):
        return self._set_archived(request, pk, False)

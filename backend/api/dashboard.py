"""Números do dashboard, calculados a partir do que está na base de dados."""
from datetime import timedelta

from django.utils import timezone
from rest_framework import permissions
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import FeatureRequest, FeatureRequestActivity, Release, Team

PERIODS = (7, 30, 90)
# Um pedido já concluído ou em curso também foi aprovado
APPROVED_STATUSES = ['approved', 'planned', 'in_progress', 'completed']
MAX_RELEASES = 4


def status_dates(requests, status_label):
    """Para cada pedido, as datas em que passou para este estado (vêm do histórico)."""
    rows = FeatureRequestActivity.objects.filter(
        feature_request__in=requests,
        description__startswith=f'Status changed to {status_label} by ',
    ).order_by('created_at').values_list('feature_request_id', 'created_at')
    dates = {}
    for request_id, created_at in rows:
        dates.setdefault(request_id, []).append(created_at)
    return dates


def average_days(durations):
    if not durations:
        return None
    seconds = sum(d.total_seconds() for d in durations) / len(durations)
    return round(seconds / 86400, 1)


def delivery_times(requests, first_day):
    """Lead time: criação até concluído. Cycle time: em curso até concluído."""
    completed = requests.filter(status='completed')
    done_dates = status_dates(completed, 'Completed')
    started_dates = status_dates(completed, 'In progress')
    lead, cycle = [], []
    for request in completed:
        if request.id not in done_dates:
            continue  # sem histórico não se sabe quando foi concluído
        done = done_dates[request.id][-1]
        if timezone.localtime(done).date() < first_day:
            continue
        lead.append(done - request.created_at)
        started = [d for d in started_dates.get(request.id, []) if d <= done]
        if started:
            cycle.append(done - started[0])
    return average_days(lead), average_days(cycle)


def submitted_chart(submitted_days, today, period):
    """Uma barra por dia (7 dias) ou por semana (30 e 90 dias). A soma dá o total."""
    size = 1 if period == 7 else 7
    first_day = today - timedelta(days=period - 1)
    bars = []
    end = today
    while end >= first_day:
        start = max(first_day, end - timedelta(days=size - 1))
        bars.append({
            'label': start.strftime('%d/%m'),
            'value': sum(1 for day in submitted_days if start <= day <= end),
        })
        end = start - timedelta(days=1)
    return bars[::-1]


def release_rows(product):
    # As releases mais recentes, da mais antiga para a mais nova
    releases = list(Release.objects.prefetch_related('features').order_by('-target_date', '-id')[:MAX_RELEASES])
    rows = []
    for release in releases[::-1]:
        features = [f for f in release.features.all() if product == 'all' or f.product_module == product]
        done = sum(1 for f in features if f.status == 'completed')
        rows.append({
            'id': release.id,
            'name': release.name,
            'version': release.version,
            'status': release.status,
            'features': len(features),
            'progress': round(done * 100 / len(features)) if features else 0,
        })
    return rows


def team_workload(user, today):
    """Story points do sprint ativo a dividir pela capacidade desse sprint."""
    teams = Team.objects.all()
    if not (user.is_staff or user.is_superuser):
        teams = teams.filter(members=user)
    rows = []
    for team in teams:
        sprints = team.sprints.filter(start_date__lte=today, end_date__gte=today).prefetch_related('stories')
        capacity = sum(s.capacity_points for s in sprints)
        points = sum(story.story_points or 0 for s in sprints for story in s.stories.all())
        rows.append({
            'id': team.id,
            'name': team.name,
            'value': round(points * 100 / capacity) if capacity else None,  # None = sem sprint ativo
        })
    return rows


class DashboardView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        product = request.query_params.get('product', 'all')
        try:
            period = int(request.query_params.get('period', 30))
        except ValueError:
            period = None
        if period not in PERIODS:
            raise ValidationError({'period': 'O período tem de ser 7, 30 ou 90.'})

        requests = FeatureRequest.objects.all()
        if product != 'all':
            requests = requests.filter(product_module=product)

        today = timezone.localdate()
        first_day = today - timedelta(days=period - 1)

        submitted = [
            (timezone.localtime(created).date(), status)
            for created, status in requests.values_list('created_at', 'status')
        ]
        submitted = [(day, status) for day, status in submitted if first_day <= day <= today]
        lead_time, cycle_time = delivery_times(requests, first_day)

        return Response({
            'submitted': len(submitted),
            'approved': sum(1 for _, status in submitted if status in APPROVED_STATUSES),
            'rejected': sum(1 for _, status in submitted if status == 'rejected'),
            'lead_time': lead_time,
            'cycle_time': cycle_time,
            'requests_chart': submitted_chart([day for day, _ in submitted], today, period),
            'releases': release_rows(product),
            'workload': team_workload(request.user, today),
        })

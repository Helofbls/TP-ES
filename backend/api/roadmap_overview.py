"""
P15 - Roadmap (UC-PO-06, UC-SM-07).

  GET /api/roadmap/   releases, milestones, progresso e dados para a projeção
"""
from django.utils import timezone
from rest_framework import permissions
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Milestone, Release

SPRINT_DAYS = 14
DEFAULT_VELOCITY = 30
DEFAULT_POINTS = 3


class RoadmapOverviewView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        today = timezone.localdate()
        releases = Release.objects.prefetch_related('features__estimate').order_by('target_date', 'id')

        data = []
        cumulative = 0
        previous_end = None
        for release in releases:
            features = list(release.features.all())
            done = sum(1 for f in features if f.status == 'completed')
            remaining = 0
            assumed = 0
            for feature in features:
                if feature.status == 'completed':
                    continue
                estimate = getattr(feature, 'estimate', None)
                if estimate:
                    remaining += estimate.story_points
                else:
                    remaining += DEFAULT_POINTS
                    assumed += 1
            cumulative += remaining

            start = previous_end or release.start_date or timezone.localtime(release.created_at).date()
            if start > release.target_date:
                start = release.target_date
            previous_end = release.target_date

            data.append(
                {
                    'id': release.id,
                    'name': release.name,
                    'version': release.version,
                    'start_date': start.isoformat(),
                    'planned_date': release.target_date.isoformat(),
                    'total_features': len(features),
                    'done_features': done,
                    'percent': round(done * 100 / len(features)) if features else 0,
                    'remaining_points': remaining,
                    'cumulative_remaining_points': cumulative,
                    'unestimated_features': assumed,
                }
            )

        milestones = [
            {
                'id': m.id,
                'title': m.title,
                'target_date': m.target_date.isoformat(),
                'total_features': m.features.count(),
                'done_features': m.features.filter(status='completed').count(),
            }
            for m in Milestone.objects.prefetch_related('features')
        ]

        return Response(
            {
                'today': today.isoformat(),
                'sprint_days': SPRINT_DAYS,
                'default_velocity': DEFAULT_VELOCITY,
                'default_points': DEFAULT_POINTS,
                'releases': data,
                'milestones': milestones,
            }
        )
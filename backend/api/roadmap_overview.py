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
        releases = (
            Release.objects
            .prefetch_related('features__estimate', 'features__user_stories__sprint')
            .order_by('target_date', 'id')
        )

        data = []
        cumulative = 0
        previous_end = None
        for release in releases:
            features = list(release.features.all())
            done = sum(1 for f in features if f.status == 'completed')
            remaining = 0
            assumed = 0
            stories_total = 0
            stories_done = 0
            sprint_end = None
            for feature in features:
                # Stories do pedido (P11) e as sprints onde estão (P9)
                stories = list(feature.user_stories.all())
                open_stories = [story for story in stories if story.status != 'done']
                stories_total += len(stories)
                stories_done += len(stories) - len(open_stories)

                if feature.status == 'completed' or (stories and not open_stories):
                    continue
                if open_stories and all(story.sprint for story in open_stories):
                    # Já está planeado nas sprints: conta a data em que a última sprint acaba
                    end = max(story.sprint.end_date for story in open_stories)
                    sprint_end = max(sprint_end, end) if sprint_end else end
                    continue
                # Ainda sem sprint: estima pelos pontos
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
                    'stories_total': stories_total,
                    'stories_done': stories_done,
                    'sprint_end': sprint_end.isoformat() if sprint_end else None,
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
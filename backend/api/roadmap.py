"""
P16 - Releases e milestones (UC-PO-07 e UC-PO-08).

Tudo o que é novo está neste ficheiro para não mexer em views.py nem em
serializers.py. Só o Product Owner, o Scrum Master e os admins podem criar,
editar ou apagar; todos os utilizadores autenticados podem ler.
"""
from django.utils import timezone
from rest_framework import permissions, serializers, viewsets

from .models import FeatureRequest, Milestone, Release

PLANNER_ROLES = ('product_owner', 'scrum_master')


class CanPlanReleases(permissions.BasePermission):
    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            return False
        if request.method in permissions.SAFE_METHODS:
            return True
        return user.is_staff or user.is_superuser or user.role in PLANNER_ROLES


class ReleaseSerializer(serializers.ModelSerializer):
    features = serializers.PrimaryKeyRelatedField(
        many=True, queryset=FeatureRequest.objects.all(), required=False
    )
    created_by_name = serializers.CharField(source='created_by.full_name', read_only=True)

    class Meta:
        model = Release
        fields = [
            'id', 'name', 'version', 'planned_date', 'description',
            'features', 'created_by_name', 'created_at',
        ]
        read_only_fields = ['id', 'created_by_name', 'created_at']

    def validate_planned_date(self, value):
        changed = self.instance is None or self.instance.planned_date != value
        if changed and value < timezone.localdate():
            raise serializers.ValidationError('The release date cannot be earlier than today.')
        return value


class MilestoneSerializer(serializers.ModelSerializer):
    features = serializers.PrimaryKeyRelatedField(
        many=True, queryset=FeatureRequest.objects.all(), required=False
    )
    created_by_name = serializers.CharField(source='created_by.full_name', read_only=True)

    class Meta:
        model = Milestone
        fields = [
            'id', 'title', 'target_date', 'description',
            'features', 'created_by_name', 'created_at',
        ]
        read_only_fields = ['id', 'created_by_name', 'created_at']


class ReleaseViewSet(viewsets.ModelViewSet):
    queryset = Release.objects.select_related('created_by').prefetch_related('features')
    serializer_class = ReleaseSerializer
    permission_classes = [CanPlanReleases]

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)


class MilestoneViewSet(viewsets.ModelViewSet):
    queryset = Milestone.objects.select_related('created_by').prefetch_related('features')
    serializer_class = MilestoneSerializer
    permission_classes = [CanPlanReleases]

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)
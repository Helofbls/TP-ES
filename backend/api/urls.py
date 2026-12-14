from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    FeatureRequestViewSet,
    RegisterView,
    CustomLoginView,
    CookieTokenRefreshView,
    LogoutView,
    UserManagementViewSet,
    CurrentUserView,
    PasswordResetRequestView,
    PasswordResetConfirmView,
    TeamViewSet,
    MyTeamInvitationViewSet,
    ReleaseViewSet,
    MilestoneViewSet,
    UserStoryViewSet,
    SprintViewSet,
)
from .notifications import NotificationPreferenceView, NotificationViewSet
from .prioritization import (
    AiSuggestionView,
    FeatureEstimateView,
    PrioritizationListView,
    PrioritizationOrderView,
    SendToBacklogView,
    MergeRequestsView,
)
from .roadmap_overview import RoadmapOverviewView

from .dashboard import DashboardView

#--------------------------- P23 / P24 ------------------------------
from .workspaces import WorkspaceViewSet
from .impediments import AlertSettingsView, ImpedimentCreateView, ImpedimentResolveView

router = DefaultRouter()
router.register(r'requests', FeatureRequestViewSet)
router.register(r'users', UserManagementViewSet)
router.register(r'teams', TeamViewSet, basename='team')
router.register(r'team-invitations', MyTeamInvitationViewSet, basename='team-invitation')
router.register(r'releases', ReleaseViewSet, basename='release')
router.register(r'milestones', MilestoneViewSet, basename='milestone')
router.register(r'user-stories', UserStoryViewSet, basename='user-story')
router.register(r'sprints', SprintViewSet, basename='sprint')
router.register(r'notifications', NotificationViewSet, basename='notification')
router.register(r'workspaces', WorkspaceViewSet, basename='workspace')

urlpatterns = [
    path('auth/register/', RegisterView.as_view(), name='auth_register'),
    path('auth/login/', CustomLoginView.as_view(), name='auth_login'),
    path('auth/refresh/', CookieTokenRefreshView.as_view(), name='auth_refresh'),
    path('auth/logout/', LogoutView.as_view(), name='auth_logout'),
    path('auth/me/', CurrentUserView.as_view(), name='auth_me'),
    # P3
    path('auth/password-reset/', PasswordResetRequestView.as_view(), name='auth_password_reset'),
    path('auth/password-reset/confirm/', PasswordResetConfirmView.as_view(), name='auth_password_reset_confirm'),
    path('notification-preferences/', NotificationPreferenceView.as_view(), name='notification-preferences'),
    path('notification-preferences/alerts/', AlertSettingsView.as_view(), name='notification-alert-settings'),
    path('impediments/', ImpedimentCreateView.as_view(), name='impediment-create'),
    path('impediments/<int:pk>/resolve/', ImpedimentResolveView.as_view(), name='impediment-resolve'),
    path('prioritization/', PrioritizationListView.as_view(), name='prioritization-list'),
    path('prioritization/backlog/', SendToBacklogView.as_view(), name='prioritization-backlog'),
    path('prioritization/merge/', MergeRequestsView.as_view(), name='prioritization-merge'),
    path('prioritization/order/', PrioritizationOrderView.as_view(), name='prioritization-order'),
    path('prioritization/<int:pk>/estimate/', FeatureEstimateView.as_view(), name='prioritization-estimate'),
    path('prioritization/ai-suggestion/', AiSuggestionView.as_view(), name='prioritization-ai-suggestion'),
    path('roadmap/', RoadmapOverviewView.as_view(), name='roadmap-overview'),

    path('dashboard/', DashboardView.as_view(), name='dashboard'),

    path('', include(router.urls)),
]
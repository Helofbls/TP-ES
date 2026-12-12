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

from .dashboard import DashboardView

router = DefaultRouter()
router.register(r'requests', FeatureRequestViewSet)
router.register(r'users', UserManagementViewSet)
router.register(r'teams', TeamViewSet, basename='team')
router.register(r'team-invitations', MyTeamInvitationViewSet, basename='team-invitation')
router.register(r'releases', ReleaseViewSet, basename='release')
router.register(r'milestones', MilestoneViewSet, basename='milestone')
router.register(r'user-stories', UserStoryViewSet, basename='user-story')
router.register(r'sprints', SprintViewSet, basename='sprint')

urlpatterns = [
    path('auth/register/', RegisterView.as_view(), name='auth_register'),
    path('auth/login/', CustomLoginView.as_view(), name='auth_login'),
    path('auth/refresh/', CookieTokenRefreshView.as_view(), name='auth_refresh'),
    path('auth/logout/', LogoutView.as_view(), name='auth_logout'),
    path('auth/me/', CurrentUserView.as_view(), name='auth_me'),
    # P3
    path('auth/password-reset/', PasswordResetRequestView.as_view(), name='auth_password_reset'),
    path('auth/password-reset/confirm/', PasswordResetConfirmView.as_view(), name='auth_password_reset_confirm'),

    path('dashboard/', DashboardView.as_view(), name='dashboard'),

    path('', include(router.urls)),
]

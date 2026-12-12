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
    DashboardAnalyticsView,
    SavedViewViewSet,
    BacklogSearchView,
    MyWorkView,
    MyWorkStoryActionView,
    DependenciesGraphView,
    DependencyLinkView,
    StartDependencyTaskView,
    StoryTraceabilityListView,
    StoryTraceabilityDetailView,
    StoryCodeLinkCreateView,
    StoryCodeLinkDeleteView,
    StoryCommentCreateView,
)

router = DefaultRouter()
router.register(r'requests', FeatureRequestViewSet)
router.register(r'users', UserManagementViewSet)
router.register(r'teams', TeamViewSet, basename='team')
router.register(r'team-invitations', MyTeamInvitationViewSet, basename='team-invitation')
router.register(r'releases', ReleaseViewSet, basename='release')
router.register(r'milestones', MilestoneViewSet, basename='milestone')
router.register(r'user-stories', UserStoryViewSet, basename='user-story')
router.register(r'sprints', SprintViewSet, basename='sprint')
router.register(r'saved-views', SavedViewViewSet, basename='saved-view')



urlpatterns = [
    path('auth/register/', RegisterView.as_view(), name='auth_register'),
    path('auth/login/', CustomLoginView.as_view(), name='auth_login'),
    path('auth/refresh/', CookieTokenRefreshView.as_view(), name='auth_refresh'),
    path('auth/logout/', LogoutView.as_view(), name='auth_logout'),
    path('auth/me/', CurrentUserView.as_view(), name='auth_me'),
    # P3
    path('auth/password-reset/', PasswordResetRequestView.as_view(), name='auth_password_reset'),
    path('auth/password-reset/confirm/', PasswordResetConfirmView.as_view(), name='auth_password_reset_confirm'),

    path('', include(router.urls)),
    #P17
    path('dashboard/analytics/', DashboardAnalyticsView.as_view(), name='dashboard-analytics'),
    #p18
    path('backlog/search/', BacklogSearchView.as_view(), name='backlog-search'),
    #p19
    path('my-work/', MyWorkView.as_view(), name='my-work'),
    path('my-work/stories/<int:pk>/', MyWorkStoryActionView.as_view(), name='my-work-story-action'),
    #20
    path('dependencies/', DependenciesGraphView.as_view(), name='dependencies-graph'),
    path('dependencies/links/', DependencyLinkView.as_view(), name='dependencies-links'),
    path('dependencies/stories/<int:pk>/start/', StartDependencyTaskView.as_view(), name='dependencies-start-task'),
    #p21
    path('traceability/', StoryTraceabilityListView.as_view(), name='traceability-list'),
    path('traceability/<int:pk>/', StoryTraceabilityDetailView.as_view(), name='traceability-detail'),
    path('traceability/<int:pk>/code-links/', StoryCodeLinkCreateView.as_view(), name='traceability-add-link'),
    path('traceability/<int:pk>/code-links/<int:link_id>/', StoryCodeLinkDeleteView.as_view(), name='traceability-del-link'),
    path('traceability/<int:pk>/comments/', StoryCommentCreateView.as_view(), name='traceability-add-comment'),
    
]

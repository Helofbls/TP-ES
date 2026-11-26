from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    FeatureRequestViewSet,
    RegisterView,
    CustomLoginView,
    CookieTokenRefreshView,
    LogoutView,
    UserManagementViewSet,
    CurrentUserView

)

router = DefaultRouter()
router.register(r'requests', FeatureRequestViewSet)
router.register(r'users', UserManagementViewSet)

urlpatterns = [
   path('auth/register/', RegisterView.as_view(), name='auth_register'),
    path('auth/login/', CustomLoginView.as_view(), name='auth_login'),
    path('auth/refresh/', CookieTokenRefreshView.as_view(), name='auth_refresh'),
    path('auth/logout/', LogoutView.as_view(), name='auth_logout'),
    path('auth/me/', CurrentUserView.as_view(), name='auth_me'),
    path('', include(router.urls)),
]
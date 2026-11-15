from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import FeatureRequestViewSet

# O Router cria automaticamente os URLs para GET, POST, PUT e DELETE
router = DefaultRouter()
router.register(r'requests', FeatureRequestViewSet)

urlpatterns = [
    path('', include(router.urls)),
]
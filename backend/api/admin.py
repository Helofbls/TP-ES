from django.contrib import admin
from .models import CustomUser, FeatureRequest

admin.site.register(CustomUser)
admin.site.register(FeatureRequest)
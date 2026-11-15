from django.db import models

class FeatureRequest(models.Model):
    STATUS_CHOICES = [
        ('under_review', 'Under Review'),
        ('planned', 'Planned'),
        ('in_progress', 'In Progress'),
        ('completed', 'Completed'),
    ]

    CATEGORY_CHOICES = [
       ('bug', 'Bug / Error'),
        ('feature', 'New Feature'),
        ('enhancement', 'Enhancement'),
        ('ui_ux', 'UI / UX Design'),
        ('other', 'Other Category')
    ]

    PRODUCT_CHOICES = [
       ('auth', 'Authentication & Users'),
        ('dashboard', 'Dashboard & Core'),
        ('reports', 'Reports & Analytics'),
        ('settings', 'System Settings'),
        ('integrations', 'Integrations (API, Email, etc)'),
        ('other', 'Other Module')
    ]
    # Fazer Validacao aqui tambem!!!
    title = models.CharField(max_length=80)
    description = models.TextField()
    
    product_module = models.CharField(max_length=50, choices=PRODUCT_CHOICES, default='reports')
    category = models.CharField(max_length=20, choices=CATEGORY_CHOICES, default='reporting')
    tags = models.CharField(max_length=255, blank=True, help_text="Tags separadas por vírgula")
    attachment = models.FileField(upload_to='attachments/', null=True, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='under_review')
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.title
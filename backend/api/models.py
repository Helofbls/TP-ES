from django.db import models
from django.contrib.auth.models import AbstractBaseUser, BaseUserManager, PermissionsMixin
from django.conf import settings


class CustomUserManager(BaseUserManager):
    def create_user(self, email, full_name, password=None, role='customer', **extra_fields):
        if not email:
            raise ValueError('O email é obrigatório')
        email = self.normalize_email(email)
        user = self.model(email=email, full_name=full_name, role=role, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, email, full_name, password=None, **extra_fields):
        extra_fields.setdefault('is_staff', True)
        extra_fields.setdefault('is_superuser', True)
        extra_fields.setdefault('is_active', True)
        return self.create_user(email, full_name, password, **extra_fields)


class CustomUser(AbstractBaseUser, PermissionsMixin):
    ROLE_CHOICES = [
        ('customer', 'Customer'),
        ('developer', 'Developer'),
        ('product_owner', 'Product Owner'),
        ('scrum_master', 'Scrum Master'),
    ]

    email = models.EmailField(unique=True)
    full_name = models.CharField(max_length=150)
    role = models.CharField(max_length=20, choices=ROLE_CHOICES, default='customer')
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    date_joined = models.DateTimeField(auto_now_add=True)

    objects = CustomUserManager()

    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = ['full_name']

    def __str__(self):
        admin_tag = " [Admin]" if self.is_staff else ""
        return f"{self.full_name} ({self.get_role_display()}){admin_tag}"


class FeatureRequest(models.Model):
    STATUS_CHOICES = [
        ('new', 'New'),
        ('under_review', 'Under review'),
        ('approved', 'Approved'),
        ('planned', 'Planned'),
        ('in_progress', 'In progress'),
        ('completed', 'Completed'),
    ]

    CATEGORY_CHOICES = [
        ('feature', 'New Feature'),
        ('bug', 'Bug / Error'),
        ('enhancement', 'Enhancement'),
        ('ui_ux', 'UI / UX'),
        ('reporting', 'Reporting'),
        ('integration', 'Integration'),
        ('performance', 'Performance'),
        ('other', 'Other'),
    ]

    PRODUCT_CHOICES = [
        ('auth', 'Authentication & Users'),
        ('dashboard', 'Dashboard & Core'),
        ('reports', 'Reports & Analytics'),
        ('settings', 'System Settings'),
        ('integrations', 'Integrations (API, Email, etc)'),
        ('other', 'Other Module'),
    ]

    title = models.CharField(max_length=80)
    description = models.TextField()
    product_module = models.CharField(max_length=50, choices=PRODUCT_CHOICES, default='reports')
    category = models.CharField(max_length=20, choices=CATEGORY_CHOICES, default='feature')
    tags = models.CharField(max_length=255, blank=True, help_text="Tags separadas por vírgula")
    attachment = models.FileField(upload_to='attachments/', null=True, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='new')
    created_at = models.DateTimeField(auto_now_add=True)

    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='feature_requests',
        null=True,
        blank=True
    )

    votes = models.ManyToManyField(
        settings.AUTH_USER_MODEL,
        related_name='voted_requests',
        blank=True
    )

    def __str__(self):
        return self.title


class FeatureRequestComment(models.Model):
    feature_request = models.ForeignKey(
        FeatureRequest,
        on_delete=models.CASCADE,
        related_name='comments'
    )
    parent = models.ForeignKey(
        'self',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='replies'
    )
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='request_comments'
    )
    content = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at']

    def __str__(self):
        return f"Comment by {self.author.full_name} on {self.feature_request.title}"


class FeatureRequestActivity(models.Model):
    feature_request = models.ForeignKey(
        FeatureRequest,
        on_delete=models.CASCADE,
        related_name='activities'
    )
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True
    )
    description = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return self.description


class Team(models.Model):
    name = models.CharField(max_length=80, unique=True)
    description = models.CharField(max_length=255, blank=True)
    members = models.ManyToManyField(
        settings.AUTH_USER_MODEL,
        related_name='teams',
        blank=True
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_teams'
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return self.name


class TeamMessage(models.Model):
    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name='messages')
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='team_messages'
    )
    content = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at']

    def __str__(self):
        return f"{self.author.full_name} em {self.team.name}"


class TeamInvitation(models.Model):
    STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('accepted', 'Accepted'),
        ('declined', 'Declined'),
        ('cancelled', 'Cancelled'),
    ]

    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name='invitations')
    invited_user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='team_invitations'
    )
    invited_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='sent_team_invitations'
    )
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending')
    created_at = models.DateTimeField(auto_now_add=True)
    responded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(
                fields=['team', 'invited_user'],
                condition=models.Q(status='pending'),
                name='unique_pending_team_invitation',
            ),
        ]

    def __str__(self):
        return f"{self.invited_user.full_name} -> {self.team.name} ({self.status})"


class Release(models.Model):
    name = models.CharField(max_length=120)
    version = models.CharField(max_length=30)
    planned_date = models.DateField()
    description = models.TextField(blank=True)
    features = models.ManyToManyField(
        FeatureRequest,
        related_name='releases',
        blank=True
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_releases'
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['planned_date', 'name']

    def __str__(self):
        return f"{self.name} ({self.version})"


class Milestone(models.Model):
    title = models.CharField(max_length=120)
    target_date = models.DateField()
    description = models.TextField(blank=True)
    features = models.ManyToManyField(
        FeatureRequest,
        related_name='milestones',
        blank=True
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_milestones'
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['target_date', 'title']

    def __str__(self):
        return self.title

class Notification(models.Model):
    KIND_CHOICES = [
        ('mention', 'Mention'),
        ('status', 'Status change'),
        ('comment', 'Comment'),
    ]

    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='notifications'
    )
    kind = models.CharField(max_length=10, choices=KIND_CHOICES)
    text = models.CharField(max_length=255)
    feature_request = models.ForeignKey(
        FeatureRequest,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='notifications'
    )
    team = models.ForeignKey(
        Team,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='notifications'
    )
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [models.Index(fields=['recipient', 'is_read'])]

    def __str__(self):
        return f"{self.recipient.full_name}: {self.text}"


class NotificationPreference(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='notification_preferences'
    )
    email_enabled = models.BooleanField(default=True)
    notify_mentions = models.BooleanField(default=True)
    notify_status = models.BooleanField(default=True)
    weekly_digest = models.BooleanField(default=False)

    def __str__(self):
        return f"Preferências de {self.user.full_name}"
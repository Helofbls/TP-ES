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
        ('rejected', 'Rejected'),
        ('planned', 'Planned'),
        ('in_progress', 'In progress'),
        ('completed', 'Completed'),
        ('rejected', 'Rejected'),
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
    updated_at = models.DateTimeField(auto_now=True)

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

    # P12: equipa responsável pelo pedido ('Team' está definido mais abaixo no ficheiro)
    assigned_team = models.ForeignKey(
        'Team',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='assigned_requests'
    )

    def __str__(self):
        return self.title


class FeatureRequestVersion(models.Model):
    """P7: cópia do conteúdo de um pedido sempre que é editado."""
    feature_request = models.ForeignKey(FeatureRequest, on_delete=models.CASCADE, related_name='versions')
    number = models.PositiveIntegerField()
    title = models.CharField(max_length=80)
    description = models.TextField()
    product_module = models.CharField(max_length=50)
    category = models.CharField(max_length=20)
    tags = models.CharField(max_length=255, blank=True)
    summary = models.CharField(max_length=200)
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True)
    saved_at = models.DateTimeField()

    class Meta:
        ordering = ['-number']
        constraints = [
            models.UniqueConstraint(fields=['feature_request', 'number'], name='unique_request_version'),
        ]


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


class TeamActivity(models.Model):
    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name='activities')
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='team_activities'
    )
    description = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return self.description


def team_file_path(instance, filename):
    # Cada equipa tem a sua pasta: media/team_files/team_<id>/<ficheiro>
    return f'team_files/team_{instance.team_id}/{filename}'


class TeamFile(models.Model):
    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name='files')
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='team_files'
    )
    file = models.FileField(upload_to=team_file_path, max_length=255)
    name = models.CharField(max_length=255)
    size = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return self.name


#--------------------------- P10 ------------------------------
class Release(models.Model):
    STATUS_CHOICES = [
        ('planned', 'Planned'),
        ('in_progress', 'In progress'),
        ('released', 'Released'),
    ]

    name = models.CharField(max_length=80)
    version = models.CharField(max_length=20, unique=True)
    description = models.TextField(blank=True)
    team = models.ForeignKey(
        Team,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='releases'
    )
    start_date = models.DateField()
    target_date = models.DateField()
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='planned')
    features = models.ManyToManyField(FeatureRequest, related_name='releases', blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_releases'
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['target_date', 'name']

    def __str__(self):
        return f"{self.version} - {self.name}"


class Milestone(models.Model):
    title = models.CharField(max_length=100)
    description = models.TextField(blank=True)
    target_date = models.DateField()
    release = models.ForeignKey(
        Release,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='milestones'
    )
    features = models.ManyToManyField(FeatureRequest, related_name='milestones', blank=True)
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


#--------------------------- P11 ------------------------------
class UserStory(models.Model):
    STATUS_CHOICES = [
        ('todo', 'To do'),
        ('in_progress', 'In progress'),
        ('in_review', 'In review'),
        ('done', 'Done'),
    ]
    # Pontos na escala de Fibonacci, a mais usada em Scrum
    POINT_CHOICES = [(n, str(n)) for n in (1, 2, 3, 5, 8, 13, 21)]

    feature_request = models.ForeignKey(
        FeatureRequest,
        on_delete=models.CASCADE,
        related_name='user_stories'
    )
    role = models.CharField(max_length=100)               # As a …
    goal = models.CharField(max_length=255)               # I want …
    benefit = models.CharField(max_length=255, blank=True)  # So that …
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='todo')
    story_points = models.PositiveSmallIntegerField(choices=POINT_CHOICES, null=True, blank=True)
    is_suggested = models.BooleanField(default=False)  # criada pela sugestão automática
    # P9: sprint onde a story está; vazio = está no product backlog
    sprint = models.ForeignKey(
        'Sprint',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='stories'
    )

    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='assigned_stories'
    )

    depends_on = models.ManyToManyField(
        'self',
        symmetrical=False,
        blank=True,
        related_name='blocking'
    )

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_user_stories'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['created_at', 'id']

    @property
    def code(self):
        return f"US-{self.id}"

    def __str__(self):
        return f"{self.code}: As a {self.role}, I want {self.goal}"


class AcceptanceCriterion(models.Model):
    story = models.ForeignKey(UserStory, on_delete=models.CASCADE, related_name='criteria')
    text = models.CharField(max_length=300)
    is_met = models.BooleanField(default=False)
    order = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ['order', 'id']

    def __str__(self):
        return self.text


#--------------------------- P9 ------------------------------
class Sprint(models.Model):
    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name='sprints')
    name = models.CharField(max_length=80)
    goal = models.CharField(max_length=255, blank=True)
    start_date = models.DateField()
    end_date = models.DateField()
    capacity_points = models.PositiveSmallIntegerField(default=30)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['start_date']

    def __str__(self):
        return f"{self.name} ({self.team.name})"


class FeatureEstimate(models.Model):
    IMPACT_CHOICES = [
        ('low', 'Low'),
        ('medium', 'Medium'),
        ('high', 'High'),
    ]

    feature_request = models.OneToOneField(
        FeatureRequest,
        on_delete=models.CASCADE,
        related_name='estimate'
    )
    impact = models.CharField(max_length=10, choices=IMPACT_CHOICES)
    story_points = models.PositiveSmallIntegerField()
    estimated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='feature_estimates'
    )
    estimated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.feature_request.title}: {self.story_points} SP ({self.impact})"


class PriorityRank(models.Model):
    feature_request = models.OneToOneField(
        FeatureRequest,
        on_delete=models.CASCADE,
        related_name='priority_rank'
    )
    position = models.PositiveIntegerField()
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='+'
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['position']

    def __str__(self):
        return f"#{self.position} {self.feature_request.title}"


#--------------------------- P23 ------------------------------
class WorkspaceSettings(models.Model):
    """Definições extra de uma equipa quando é gerida como workspace (administração)."""
    ESTIMATION_CHOICES = [
        ('story_points', 'Story points'),
        ('hours', 'Hours'),
    ]
    SPRINT_LENGTH_CHOICES = [(1, '1 week'), (2, '2 weeks'), (3, '3 weeks')]

    team = models.OneToOneField(Team, on_delete=models.CASCADE, related_name='workspace_settings')
    is_archived = models.BooleanField(default=False)
    archived_at = models.DateTimeField(null=True, blank=True)
    sprint_length_weeks = models.PositiveSmallIntegerField(choices=SPRINT_LENGTH_CHOICES, default=2)
    estimation = models.CharField(max_length=20, choices=ESTIMATION_CHOICES, default='story_points')

    def __str__(self):
        return f"{self.team.name} ({'archived' if self.is_archived else 'active'})"


#--------------------------- P24 ------------------------------
class Impediment(models.Model):
    """Um pedido marcado como bloqueado. Está aberto enquanto resolved_at estiver vazio."""
    feature_request = models.ForeignKey(
        FeatureRequest,
        on_delete=models.CASCADE,
        related_name='impediments'
    )
    reported_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='reported_impediments'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    resolved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"Blocked: {self.feature_request.title}"


class AlertSettings(models.Model):
    """Alertas de impedimentos e integrações externas de cada utilizador."""
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='alert_settings'
    )
    notify_impediments = models.BooleanField(default=True)
    inapp_enabled = models.BooleanField(default=True)
    slack_connected = models.BooleanField(default=False)
    slack_channel = models.CharField(max_length=80, blank=True)
    teams_connected = models.BooleanField(default=False)

    def __str__(self):
        return f"Alertas de {self.user.full_name}"


#.............P18.................
class SavedView(models.Model):
    OPERATOR_CHOICES = [
        ('AND', 'AND'),
        ('OR', 'OR'),
    ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='saved_views'
    )
    name = models.CharField(max_length=80)
    query = models.CharField(max_length=150, blank=True)
    status = models.CharField(max_length=30, blank=True)
    category = models.CharField(max_length=30, blank=True)
    tags = models.CharField(max_length=255, blank=True)
    operator = models.CharField(max_length=3, choices=OPERATOR_CHOICES, default='AND')
    is_quick_filter = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at', 'id']

    def __str__(self):
        return f"{self.name} ({self.user.email})"

#------P21----------
class StoryCodeLink(models.Model):
    ARTIFACT_CHOICES = [
        ('commit', 'Commit'),
        ('branch', 'Branch'),
        ('pr', 'Pull Request'),
    ]
    STATUS_CHOICES = [
        ('pushed', 'Pushed'),
        ('open', 'Open'),
        ('merged', 'Merged'),
        ('closed', 'Closed'),
    ]
    story = models.ForeignKey(UserStory, on_delete=models.CASCADE, related_name='code_links')
    artifact_type = models.CharField(max_length=20, choices=ARTIFACT_CHOICES, default='commit')
    reference = models.CharField(max_length=120)
    title = models.CharField(max_length=255)
    url = models.URLField(blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pushed')
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']


class StoryComment(models.Model):
    story = models.ForeignKey(UserStory, on_delete=models.CASCADE, related_name='comments')
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    body = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at']


class StoryHistory(models.Model):
    story = models.ForeignKey(UserStory, on_delete=models.CASCADE, related_name='history_entries')
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True)
    action = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

from django.contrib.auth.password_validation import validate_password
from django.utils import timezone
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from .models import (
    CustomUser,
    FeatureRequest,
    FeatureRequestComment,
    FeatureRequestActivity,
    Team,
    TeamMessage,
    TeamInvitation,
    TeamActivity,
    TeamFile,
    Release,
    Milestone,
    UserStory,
    AcceptanceCriterion,
    Sprint,
)

#--------------------------- P3 ------------------------------
from django.contrib.auth.tokens import default_token_generator
from django.utils.encoding import force_str
from django.utils.http import urlsafe_base64_decode


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8)
    confirm_password = serializers.CharField(write_only=True)

    class Meta:
        model = CustomUser
        fields = ['id', 'full_name', 'email', 'password', 'confirm_password']

    def validate_full_name(self, value):
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise serializers.ValidationError("O nome deve ter pelo menos 2 caracteres.")
        if any(char.isdigit() for char in cleaned):
            raise serializers.ValidationError("O nome não pode conter números.")
        return cleaned

    def validate_password(self, value):
        validate_password(value)
        return value

    def validate(self, attrs):
        if attrs['password'] != attrs['confirm_password']:
            raise serializers.ValidationError(
                {'confirm_password': 'As palavras-passe não coincidem.'}
            )
        return attrs

    def create(self, validated_data):
        return CustomUser.objects.create_user(
            email=validated_data['email'],
            full_name=validated_data['full_name'],
            role='customer',
            password=validated_data['password']
        )


class CustomTokenObtainPairSerializer(TokenObtainPairSerializer):
    def validate(self, attrs):
        data = super().validate(attrs)
        data['user'] = {
            'id': self.user.id,
            'email': self.user.email,
            'full_name': self.user.full_name,
            'role': self.user.role,
            'is_admin': self.user.is_staff or self.user.is_superuser,
        }
        return data


class UserManagementSerializer(serializers.ModelSerializer):
    class Meta:
        model = CustomUser
        fields = ['id', 'full_name', 'email', 'role', 'is_active', 'is_staff', 'date_joined']
        read_only_fields = ['id', 'email', 'date_joined']


class FeatureRequestReplySerializer(serializers.ModelSerializer):
    author_name = serializers.ReadOnlyField(source='author.full_name')
    author_role = serializers.CharField(source='author.get_role_display', read_only=True)
    can_delete = serializers.SerializerMethodField()

    class Meta:
        model = FeatureRequestComment
        fields = [
            'id', 'parent', 'author', 'author_name',
            'author_role', 'content', 'created_at', 'can_delete'
        ]
        read_only_fields = ['id', 'author', 'created_at', 'can_delete']

    def get_can_delete(self, obj):
        request = self.context.get('request')
        if not request or not request.user.is_authenticated:
            return False
        return obj.author == request.user or request.user.is_staff or request.user.is_superuser


class FeatureRequestCommentSerializer(serializers.ModelSerializer):
    author_name = serializers.ReadOnlyField(source='author.full_name')
    author_role = serializers.CharField(source='author.get_role_display', read_only=True)
    replies = FeatureRequestReplySerializer(many=True, read_only=True)
    can_delete = serializers.SerializerMethodField()

    class Meta:
        model = FeatureRequestComment
        fields = [
            'id', 'parent', 'author', 'author_name',
            'author_role', 'content', 'created_at', 'replies', 'can_delete'
        ]
        read_only_fields = ['id', 'author', 'created_at', 'replies', 'can_delete']

    def get_can_delete(self, obj):
        request = self.context.get('request')
        if not request or not request.user.is_authenticated:
            return False
        return obj.author == request.user or request.user.is_staff or request.user.is_superuser


class FeatureRequestActivitySerializer(serializers.ModelSerializer):
    actor_name = serializers.ReadOnlyField(source='actor.full_name')

    class Meta:
        model = FeatureRequestActivity
        fields = ['id', 'description', 'actor_name', 'created_at']


class FeatureRequestSerializer(serializers.ModelSerializer):
    author_name = serializers.ReadOnlyField(source='author.full_name')
    votes_count = serializers.SerializerMethodField()
    has_voted = serializers.SerializerMethodField()
    comments_count = serializers.SerializerMethodField()
    can_edit = serializers.SerializerMethodField()
    can_change_status = serializers.SerializerMethodField()
    status_label = serializers.CharField(source='get_status_display', read_only=True)
    category_label = serializers.CharField(source='get_category_display', read_only=True)
    product_label = serializers.CharField(source='get_product_module_display', read_only=True)
    assigned_team_name = serializers.ReadOnlyField(source='assigned_team.name')

    class Meta:
        model = FeatureRequest
        exclude = ['votes']
        read_only_fields = ['author', 'created_at']

    def get_votes_count(self, obj):
        return obj.votes.count()

    def get_has_voted(self, obj):
        request = self.context.get('request')
        if request and request.user.is_authenticated:
            return obj.votes.filter(id=request.user.id).exists()
        return False

    def get_comments_count(self, obj):
        return obj.comments.count()

    def get_can_edit(self, obj):
        request = self.context.get('request')
        if not request or not request.user.is_authenticated:
            return False
        return obj.author == request.user or request.user.is_staff or request.user.is_superuser

    def get_can_change_status(self, obj):
        request = self.context.get('request')
        if not request or not request.user.is_authenticated:
            return False
        return (
            request.user.is_staff
            or request.user.is_superuser
            or request.user.role in ['product_owner', 'scrum_master', 'developer']
        )


#P3
class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()


class PasswordResetConfirmSerializer(serializers.Serializer):
    uid = serializers.CharField()
    token = serializers.CharField()
    password = serializers.CharField(write_only=True, min_length=8)

    def validate_password(self, value):
        validate_password(value)
        return value

    def validate(self, attrs):
        try:
            user_id = force_str(urlsafe_base64_decode(attrs['uid']))
            user = CustomUser.objects.get(pk=user_id)
        except (ValueError, TypeError, OverflowError, CustomUser.DoesNotExist):
            raise serializers.ValidationError({'token': 'O link é inválido ou expirou.'})

        if not default_token_generator.check_token(user, attrs['token']):
            raise serializers.ValidationError({'token': 'O link é inválido ou expirou.'})

        attrs['user'] = user
        return attrs


class TeamMemberSerializer(serializers.ModelSerializer):
    role_label = serializers.CharField(source='get_role_display', read_only=True)
    is_admin = serializers.SerializerMethodField()

    class Meta:
        model = CustomUser
        fields = ['id', 'full_name', 'email', 'role', 'role_label', 'is_admin']

    def get_is_admin(self, obj):
        return bool(obj.is_staff or obj.is_superuser)


class TeamSerializer(serializers.ModelSerializer):
    members = TeamMemberSerializer(many=True, read_only=True)
    members_count = serializers.IntegerField(source='members.count', read_only=True)
    owner = serializers.IntegerField(source='created_by_id', read_only=True)

    class Meta:
        model = Team
        fields = ['id', 'name', 'description', 'owner', 'members', 'members_count', 'created_at']
        read_only_fields = ['created_at']


class TeamMessageSerializer(serializers.ModelSerializer):
    author_name = serializers.ReadOnlyField(source='author.full_name')

    class Meta:
        model = TeamMessage
        fields = ['id', 'content', 'author', 'author_name', 'created_at']
        read_only_fields = ['author', 'created_at']

    def validate_content(self, value):
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError('A mensagem não pode estar vazia.')
        return cleaned


class TeamInvitationSerializer(serializers.ModelSerializer):
    team_name = serializers.ReadOnlyField(source='team.name')
    invited_user_name = serializers.ReadOnlyField(source='invited_user.full_name')
    invited_user_email = serializers.ReadOnlyField(source='invited_user.email')
    invited_by_name = serializers.ReadOnlyField(source='invited_by.full_name')

    class Meta:
        model = TeamInvitation
        fields = [
            'id', 'team', 'team_name', 'invited_user', 'invited_user_name',
            'invited_user_email', 'invited_by_name', 'status', 'created_at', 'responded_at',
        ]
        read_only_fields = fields


class TeamActivitySerializer(serializers.ModelSerializer):
    actor_name = serializers.ReadOnlyField(source='actor.full_name')

    class Meta:
        model = TeamActivity
        fields = ['id', 'description', 'actor_name', 'created_at']


class TeamFileSerializer(serializers.ModelSerializer):
    uploaded_by_name = serializers.ReadOnlyField(source='uploaded_by.full_name')

    class Meta:
        model = TeamFile
        fields = ['id', 'name', 'size', 'uploaded_by', 'uploaded_by_name', 'created_at']
        read_only_fields = fields


#--------------------------- P10 ------------------------------
# Só pedidos já aceites pela equipa podem entrar no roadmap
ROADMAP_FEATURE_STATUSES = ['approved', 'planned', 'in_progress', 'completed']
ROADMAP_FEATURE_ERROR = 'Só pedidos aprovados, planeados, em curso ou concluídos podem entrar no roadmap.'


def release_health(release, progress, total_features=None, today=None):
    """Estado da release: done, late, no_features, at_risk ou on_track."""
    today = today or timezone.localdate()
    if release.status == 'released':
        return 'done'
    if today > release.target_date:
        return 'late'
    if total_features == 0:
        # Sem pedidos não há progresso para comparar com o tempo
        return 'no_features'
    total_days = (release.target_date - release.start_date).days
    if total_days <= 0:
        return 'on_track'
    elapsed = max(0, (today - release.start_date).days) / total_days
    # Em risco quando o tempo já gasto passa o trabalho feito por mais de 15 pontos percentuais
    return 'at_risk' if progress / 100 + 0.15 < elapsed else 'on_track'


class RoadmapFeatureSerializer(serializers.ModelSerializer):
    status_label = serializers.CharField(source='get_status_display', read_only=True)

    class Meta:
        model = FeatureRequest
        fields = ['id', 'title', 'status', 'status_label']


def roadmap_feature_ids_field():
    return serializers.PrimaryKeyRelatedField(
        many=True,
        write_only=True,
        required=False,
        source='features',
        queryset=FeatureRequest.objects.filter(status__in=ROADMAP_FEATURE_STATUSES),
        error_messages={'does_not_exist': ROADMAP_FEATURE_ERROR},
    )


def validate_future_date(value, instance, field_name='target_date'):
    # Uma data já guardada pode ficar como está; só não se aceitam datas novas no passado
    if value < timezone.localdate() and (instance is None or value != getattr(instance, field_name)):
        raise serializers.ValidationError('A data não pode estar no passado.')
    return value


class ReleaseSerializer(serializers.ModelSerializer):
    features = RoadmapFeatureSerializer(many=True, read_only=True)
    feature_ids = roadmap_feature_ids_field()
    planned_date = serializers.DateField(write_only=True, required=False)
    team_name = serializers.ReadOnlyField(source='team.name')
    status_label = serializers.CharField(source='get_status_display', read_only=True)
    progress = serializers.SerializerMethodField()
    health = serializers.SerializerMethodField()

    class Meta:
        model = Release
        fields = [
            'id', 'name', 'version', 'description', 'team', 'team_name',
            'start_date', 'target_date', 'planned_date', 'status', 'status_label',
            'features', 'feature_ids', 'progress', 'health', 'created_at',
        ]
        read_only_fields = ['created_at']
        extra_kwargs = {
            'start_date': {'required': False},
            'target_date': {'required': False},
        }

    def run_validation(self, data=serializers.empty):
        try:
            return super().run_validation(data)
        except serializers.ValidationError as exc:
            errors = dict(exc.detail) if isinstance(exc.detail, dict) else {'non_field_errors': exc.detail}
            if self.instance is None and isinstance(data, dict):
                has_target = bool(data.get('target_date') or data.get('planned_date'))
                if not has_target:
                    errors.setdefault('target_date', ['This field is required.'])
                    errors.setdefault('planned_date', ['This field is required.'])
                if not data.get('start_date') and not data.get('planned_date'):
                    errors.setdefault('start_date', ['This field is required.'])
            raise serializers.ValidationError(errors)

    def to_internal_value(self, data):
        mutable = dict(data)
        using_planned_date = 'planned_date' in mutable and 'target_date' not in mutable
        if using_planned_date:
            mutable['target_date'] = mutable['planned_date']
            mutable.setdefault('start_date', str(timezone.localdate()))
        if 'features' in mutable and 'feature_ids' not in mutable:
            mutable['feature_ids'] = mutable['features']

        try:
            validated = super().to_internal_value(mutable)
        except serializers.ValidationError as exc:
            errors = dict(exc.detail)
            if using_planned_date and 'target_date' in errors:
                errors['planned_date'] = errors.pop('target_date')
            raise serializers.ValidationError(errors)

        if using_planned_date:
            validated['_using_planned_date'] = True
        return validated

    def to_representation(self, instance):
        rep = super().to_representation(instance)
        rep['planned_date'] = rep['target_date']
        return rep

    def get_progress(self, obj):
        features = list(obj.features.all())
        if not features:
            return 0
        done = sum(1 for feature in features if feature.status == 'completed')
        return round(done * 100 / len(features))

    def get_health(self, obj):
        return release_health(obj, self.get_progress(obj), total_features=len(obj.features.all()))

    def validate(self, attrs):
        using_planned_date = attrs.pop('_using_planned_date', False)
        attrs.pop('planned_date', None)

        if self.instance is None:
            missing = {}
            if 'start_date' not in attrs:
                missing['start_date'] = ['This field is required.']
            if 'target_date' not in attrs:
                missing['target_date'] = ['This field is required.']
                missing['planned_date'] = ['This field is required.']
            if missing:
                raise serializers.ValidationError(missing)

        target = attrs.get('target_date')
        if target is not None:
            try:
                validate_future_date(target, self.instance)
            except serializers.ValidationError as exc:
                field = 'planned_date' if using_planned_date else 'target_date'
                raise serializers.ValidationError({field: exc.detail})

        start = attrs.get('start_date', getattr(self.instance, 'start_date', None))
        target = attrs.get('target_date', getattr(self.instance, 'target_date', None))
        if start and target and target < start:
            raise serializers.ValidationError(
                {'target_date': 'A data prevista tem de ser igual ou posterior à data de início.'}
            )

        # Cada pedido só pode estar numa release
        for feature in attrs.get('features', []):
            other = feature.releases.exclude(pk=self.instance.pk if self.instance else None).first()
            if other:
                raise serializers.ValidationError(
                    {'feature_ids': f'"{feature.title}" já está na release {other.name}.'}
                )
        return attrs

class MilestoneSerializer(serializers.ModelSerializer):
    features = RoadmapFeatureSerializer(many=True, read_only=True)
    feature_ids = roadmap_feature_ids_field()
    release_name = serializers.ReadOnlyField(source='release.name')

    class Meta:
        model = Milestone
        fields = [
            'id', 'title', 'description', 'target_date', 'release', 'release_name',
            'features', 'feature_ids', 'created_at',
        ]
        read_only_fields = ['created_at']

    def to_internal_value(self, data):
        mutable = dict(data)
        if 'features' in mutable and 'feature_ids' not in mutable:
            mutable['feature_ids'] = mutable['features']
        return super().to_internal_value(mutable)

    def validate_target_date(self, value):
        return validate_future_date(value, self.instance)


#--------------------------- P11 ------------------------------
class AcceptanceCriterionSerializer(serializers.ModelSerializer):
    id = serializers.IntegerField(required=False)

    class Meta:
        model = AcceptanceCriterion
        fields = ['id', 'text', 'is_met']

    def validate_text(self, value):
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError('O critério de aceitação não pode estar vazio.')
        return cleaned


class UserStorySerializer(serializers.ModelSerializer):
    code = serializers.ReadOnlyField()
    criteria = AcceptanceCriterionSerializer(many=True, required=False)
    status_label = serializers.CharField(source='get_status_display', read_only=True)
    feature_request = serializers.PrimaryKeyRelatedField(
        queryset=FeatureRequest.objects.filter(status__in=ROADMAP_FEATURE_STATUSES),
        error_messages={'does_not_exist': 'Só pedidos aprovados, planeados, em curso ou concluídos podem ter user stories.'},
    )
    feature_request_title = serializers.ReadOnlyField(source='feature_request.title')
    release = serializers.SerializerMethodField()
    created_by_name = serializers.ReadOnlyField(source='created_by.full_name')
    sprint_name = serializers.ReadOnlyField(source='sprint.name')
    team = serializers.ReadOnlyField(source='feature_request.assigned_team_id')

    class Meta:
        model = UserStory
        fields = [
            'id', 'code', 'feature_request', 'feature_request_title', 'role', 'goal', 'benefit',
            'status', 'status_label', 'story_points', 'is_suggested', 'criteria', 'release',
            'sprint', 'sprint_name', 'team', 'created_by_name', 'created_at', 'updated_at',
        ]
        read_only_fields = ['is_suggested', 'created_at', 'updated_at']

    def get_release(self, obj):
        # Para a rastreabilidade: em que release (P10) está o pedido desta story
        release = obj.feature_request.releases.first()
        if not release:
            return None
        return {'id': release.id, 'name': release.name, 'version': release.version}

    def validate(self, attrs):
        for field in ('role', 'goal'):
            if field in attrs:
                attrs[field] = attrs[field].strip()
                if not attrs[field]:
                    raise serializers.ValidationError({field: 'Este campo é obrigatório.'})
        if 'benefit' in attrs:
            attrs['benefit'] = attrs['benefit'].strip()

        # P9: a story só entra numa sprint da equipa a que o pedido foi atribuído
        sprint = attrs.get('sprint', getattr(self.instance, 'sprint', None))
        feature_request = attrs.get('feature_request', getattr(self.instance, 'feature_request', None))
        if sprint and feature_request and feature_request.assigned_team_id != sprint.team_id:
            raise serializers.ValidationError({'sprint': 'O pedido desta story não está atribuído à equipa desta sprint.'})
        return attrs

    def _save_criteria(self, story, criteria_data):
        # Substitui a lista de critérios pela que veio do formulário, pela ordem recebida
        keep_ids = []
        for order, item in enumerate(criteria_data):
            criterion = None
            if item.get('id'):
                criterion = story.criteria.filter(id=item['id']).first()
            if criterion:
                criterion.text = item['text']
                criterion.is_met = item.get('is_met', criterion.is_met)
                criterion.order = order
                criterion.save()
            else:
                criterion = AcceptanceCriterion.objects.create(
                    story=story, text=item['text'], is_met=item.get('is_met', False), order=order
                )
            keep_ids.append(criterion.id)
        story.criteria.exclude(id__in=keep_ids).delete()

    def create(self, validated_data):
        criteria_data = validated_data.pop('criteria', [])
        story = UserStory.objects.create(**validated_data)
        self._save_criteria(story, criteria_data)
        return story

    def update(self, instance, validated_data):
        criteria_data = validated_data.pop('criteria', None)
        instance = super().update(instance, validated_data)
        if criteria_data is not None:
            self._save_criteria(instance, criteria_data)
        return instance


#--------------------------- P9 ------------------------------
class SprintSerializer(serializers.ModelSerializer):
    team_name = serializers.ReadOnlyField(source='team.name')
    committed_points = serializers.SerializerMethodField()
    status = serializers.SerializerMethodField()

    class Meta:
        model = Sprint
        fields = [
            'id', 'team', 'team_name', 'name', 'goal', 'start_date', 'end_date',
            'capacity_points', 'committed_points', 'status', 'created_at',
        ]
        read_only_fields = ['created_at']

    def get_committed_points(self, obj):
        return sum(story.story_points or 0 for story in obj.stories.all())

    def get_status(self, obj):
        # O estado sai das datas: não há nada para atualizar à mão
        today = timezone.localdate()
        if today < obj.start_date:
            return 'planned'
        if today > obj.end_date:
            return 'closed'
        return 'active'

    def validate(self, attrs):
        start = attrs.get('start_date', getattr(self.instance, 'start_date', None))
        end = attrs.get('end_date', getattr(self.instance, 'end_date', None))
        if start and end and end < start:
            raise serializers.ValidationError({'end_date': 'A data de fim tem de ser igual ou posterior à de início.'})
        return attrs
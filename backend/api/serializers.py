from django.contrib.auth.password_validation import validate_password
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
)

#--------------------------- P3 ------------------------------
from django.contrib.auth.tokens import default_token_generator
from django.utils.encoding import force_str
from django.utils.http import urlsafe_base64_decode

class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8)

    class Meta:
        model = CustomUser
        fields = ['id', 'full_name', 'email', 'role', 'password']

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

    def create(self, validated_data):
        return CustomUser.objects.create_user(
            email=validated_data['email'],
            full_name=validated_data['full_name'],
            role=validated_data.get('role', 'customer'),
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
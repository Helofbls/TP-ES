import os
from django.conf import settings
from django.http import FileResponse
from rest_framework import generics, viewsets, permissions, status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.decorators import action
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView
from rest_framework_simplejwt.serializers import TokenRefreshSerializer

from datetime import timedelta
from django.db.models import Count, Q
from django.db.models.functions import TruncWeek
#-----p21------
from .models import StoryCodeLink, StoryComment, StoryHistory
import re
from urllib.parse import urlparse
#-----P19-------
from django.shortcuts import get_object_or_404
from .models import Sprint, Team

#------P17---
from .models import FeatureRequest, SavedView
import math
from datetime import timedelta
from django.db.models import Q
from django.utils import timezone
from rest_framework import serializers, viewsets, permissions
from rest_framework.views import APIView
from rest_framework.response import Response
from .models import CustomUser, FeatureRequest, UserStory

from .models import (
    CustomUser,
    FeatureRequest,
    FeatureRequestComment,
    FeatureRequestActivity, FeatureRequestVersion,
    Team,
    TeamInvitation,
    TeamActivity,
    TeamFile,
    Release,
    Milestone,
    UserStory,
    AcceptanceCriterion,
    Sprint,
)
from .serializers import (
    RegisterSerializer,
    CustomTokenObtainPairSerializer,
    UserManagementSerializer,
    FeatureRequestSerializer,
    FeatureRequestCommentSerializer,
    FeatureRequestActivitySerializer,
    PasswordResetRequestSerializer,
    PasswordResetConfirmSerializer,
    TeamSerializer,
    TeamMessageSerializer,
    TeamInvitationSerializer,
    TeamActivitySerializer,
    TeamFileSerializer,
    ReleaseSerializer,
    MilestoneSerializer,
    UserStorySerializer,
    RoadmapFeatureSerializer,
    ROADMAP_FEATURE_STATUSES,
    SprintSerializer,
)
from .story_suggestions import suggest_stories

#--------------------------- P3 ------------------------------
from django.contrib.auth.tokens import default_token_generator
from django.core.mail import send_mail
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode
from rest_framework.throttling import AnonRateThrottle
#--------------------------- P12 ------------------------------
from rest_framework.exceptions import PermissionDenied
from django.db import transaction
from django.utils import timezone


TEAM_ROLES = ['product_owner', 'scrum_master', 'developer']


def is_team_or_admin(user):
    return bool(
        user and user.is_authenticated and (
            user.is_staff or user.is_superuser or user.role in TEAM_ROLES
        )
    )


def set_refresh_cookie(response, refresh_token, persistent=False):
    max_age = 7 * 24 * 60 * 60 if persistent else None
    response.set_cookie(
        key='refresh_token',
        value=refresh_token,
        max_age=max_age,
        httponly=True,
        secure=not settings.DEBUG,
        samesite='Lax',
        path='/api/auth/',
    )


class IsAdministrator(permissions.BasePermission):
    def has_permission(self, request, view):
        return bool(
            request.user and
            request.user.is_authenticated and
            (request.user.is_staff or request.user.is_superuser)
        )


class IsAuthorOrAdminOrStatusManager(permissions.BasePermission):
    def has_object_permission(self, request, view, obj):
        if request.method in permissions.SAFE_METHODS:
            return True

        is_owner_or_admin = (
            obj.author == request.user
            or request.user.is_staff
            or request.user.is_superuser
        )
        if is_owner_or_admin:
            return True

        # Membros internos da equipa só podem fazer PATCH ao 'status' e à equipa atribuída
        if request.method == 'PATCH' and is_team_or_admin(request.user):
            keys = set(request.data.keys())
            return bool(keys) and keys <= {'status', 'assigned_team'}

        return False


class RegisterView(generics.CreateAPIView):
    queryset = CustomUser.objects.all()
    permission_classes = [permissions.AllowAny]
    serializer_class = RegisterSerializer


class CustomLoginView(TokenObtainPairView):
    permission_classes = [permissions.AllowAny]
    serializer_class = CustomTokenObtainPairSerializer

    def post(self, request, *args, **kwargs):
        keep_signed_in = bool(request.data.get('keep_signed_in', False))
        response = super().post(request, *args, **kwargs)

        if response.status_code == 200 and 'refresh' in response.data:
            refresh_token = response.data.pop('refresh')
            set_refresh_cookie(response, refresh_token, persistent=keep_signed_in)

        return response


class CookieTokenRefreshView(TokenRefreshView):
    permission_classes = [permissions.AllowAny]

    def post(self, request, *args, **kwargs):
        refresh_token = request.COOKIES.get('refresh_token')
        if not refresh_token:
            return Response(
                {'detail': 'Refresh token não encontrado.'},
                status=status.HTTP_401_UNAUTHORIZED
            )

        serializer = TokenRefreshSerializer(data={'refresh': refresh_token})
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_401_UNAUTHORIZED)

        return Response(serializer.validated_data, status=status.HTTP_200_OK)


class LogoutView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        response = Response({'detail': 'Sessão terminada.'}, status=status.HTTP_200_OK)
        response.delete_cookie('refresh_token', path='/api/auth/')
        return response


class CurrentUserView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        return Response({
            'id': request.user.id,
            'email': request.user.email,
            'full_name': request.user.full_name,
            'role': request.user.role,
            'is_admin': request.user.is_staff or request.user.is_superuser,
        })


class UserManagementViewSet(viewsets.ModelViewSet):
    queryset = CustomUser.objects.all().order_by('-date_joined')
    serializer_class = UserManagementSerializer
    permission_classes = [IsAdministrator]

    @action(detail=False, methods=['get'], permission_classes=[permissions.IsAuthenticated])
    def mentions(self, request):
        active_users = CustomUser.objects.filter(is_active=True).order_by('full_name')
        data = [
            {
                'id': user.id,
                'full_name': user.full_name,
                'role': user.role,
                'role_label': user.get_role_display(),

            }
            for user in active_users
        ]
        return Response(data)


VERSIONED_FIELDS = {
    'title': 'Title',
    'description': 'Description',
    'product_module': 'Product',
    'category': 'Category',
    'tags': 'Tags',
}


def _save_version(instance, number, summary, author, saved_at, values):
    FeatureRequestVersion.objects.create(
        feature_request=instance, number=number, summary=summary,
        author=author, saved_at=saved_at, **values,
    )


class FeatureRequestViewSet(viewsets.ModelViewSet):
    queryset = FeatureRequest.objects.all().order_by('-created_at')
    serializer_class = FeatureRequestSerializer
    permission_classes = [permissions.IsAuthenticated, IsAuthorOrAdminOrStatusManager]

    def perform_create(self, serializer):
        instance = serializer.save(author=self.request.user)
        FeatureRequestActivity.objects.create(
            feature_request=instance,
            actor=self.request.user,
            description=f"Request submitted by {self.request.user.full_name}."
        )

    def perform_update(self, serializer):
        if not is_team_or_admin(self.request.user):
            serializer.validated_data.pop('status', None)
            serializer.validated_data.pop('assigned_team', None)

        old_status = serializer.instance.status
        old_team_id = serializer.instance.assigned_team_id
        old_values = {field: getattr(serializer.instance, field) for field in VERSIONED_FIELDS}
        instance = serializer.save()

        changed = [
            label for field, label in VERSIONED_FIELDS.items()
            if getattr(instance, field) != old_values[field]
        ]
        if changed:
            latest = instance.versions.first()
            if latest is None:
                # A versão original só é guardada na primeira edição
                _save_version(instance, 1, 'Submitted', instance.author, instance.created_at, old_values)
            number = latest.number + 1 if latest else 2
            _save_version(
                instance, number, f"{', '.join(changed)} updated", self.request.user, timezone.now(),
                {field: getattr(instance, field) for field in VERSIONED_FIELDS},
            )

        if instance.assigned_team_id != old_team_id:
            team_name = instance.assigned_team.name if instance.assigned_team else 'no team'
            FeatureRequestActivity.objects.create(
                feature_request=instance,
                actor=self.request.user,
                description=f"Assigned to {team_name} by {self.request.user.full_name}"
            )

        if instance.status != old_status:
            FeatureRequestActivity.objects.create(
                feature_request=instance,
                actor=self.request.user,
                description=f"Status changed to {instance.get_status_display()} by {self.request.user.full_name}"
            )

    @action(detail=True, methods=['post'], permission_classes=[permissions.IsAuthenticated])
    def vote(self, request, pk=None):
        feature_request = self.get_object()
        user = request.user

        if feature_request.votes.filter(id=user.id).exists():
            feature_request.votes.remove(user)
            voted = False
        else:
            feature_request.votes.add(user)
            voted = True

        return Response({
            'voted': voted,
            'votes_count': feature_request.votes.count()
        })

    @action(detail=True, methods=['get', 'post'], permission_classes=[permissions.IsAuthenticated])
    def comments(self, request, pk=None):
        feature_request = self.get_object()

        if request.method == 'GET':
            comments_qs = (
                feature_request.comments
                .filter(parent__isnull=True)
                .select_related('author')
                .prefetch_related('replies__author')
            )
            serializer = FeatureRequestCommentSerializer(
                comments_qs, many=True, context={'request': request}
            )
            return Response(serializer.data)

        serializer = FeatureRequestCommentSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)

        parent = serializer.validated_data.get('parent')
        if parent:
            if parent.feature_request_id != feature_request.id:
                return Response(
                    {'detail': 'O comentário pai não pertence a este pedido.'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            if parent.parent_id is not None:
                parent = parent.parent

        comment = serializer.save(
            feature_request=feature_request,
            author=request.user,
            parent=parent
        )
        return Response(
            FeatureRequestCommentSerializer(comment, context={'request': request}).data,
            status=status.HTTP_201_CREATED
        )

    @action(
        detail=True,
        methods=['delete'],
        url_path=r'comments/(?P<comment_id>[^/.]+)',
        permission_classes=[permissions.IsAuthenticated]
    )
    def delete_comment(self, request, pk=None, comment_id=None):
        feature_request = self.get_object()
        comment = feature_request.comments.filter(id=comment_id).first()

        if not comment:
            return Response(
                {'detail': 'Comentário não encontrado.'},
                status=status.HTTP_404_NOT_FOUND
            )

        is_owner_or_admin = (
            comment.author == request.user
            or request.user.is_staff
            or request.user.is_superuser
        )
        if not is_owner_or_admin:
            return Response(
                {'detail': 'Não tens permissão para apagar este comentário.'},
                status=status.HTTP_403_FORBIDDEN
            )

        comment.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['get'], permission_classes=[permissions.IsAuthenticated])
    def versions(self, request, pk=None):
        feature_request = self.get_object()
        versions = [
            {
                'number': v.number,
                'summary': v.summary,
                'author_name': v.author.full_name if v.author else '',
                'saved_at': v.saved_at,
                'title': v.title,
                'description': v.description,
                'tags': v.tags,
            }
            for v in feature_request.versions.select_related('author')
        ]
        if not versions:
            # Nunca foi editado: só existe o que foi submetido
            versions = [{
                'number': 1,
                'summary': 'Submitted',
                'author_name': feature_request.author.full_name if feature_request.author else '',
                'saved_at': feature_request.created_at,
                'title': feature_request.title,
                'description': feature_request.description,
                'tags': feature_request.tags,
            }]
        return Response(versions)

    @action(detail=True, methods=['get'], permission_classes=[permissions.IsAuthenticated])
    def activity(self, request, pk=None):
        feature_request = self.get_object()
        activities_qs = feature_request.activities.select_related('actor').all()
        serializer = FeatureRequestActivitySerializer(activities_qs, many=True)
        return Response(serializer.data)


#P3
class PasswordResetRateThrottle(AnonRateThrottle):
    # Máximo de 5 pedidos de recuperação por hora, por endereço IP
    scope = 'password_reset'
    rate = '5/hour'


class PasswordResetRequestView(generics.GenericAPIView):
    permission_classes = [permissions.AllowAny]
    serializer_class = PasswordResetRequestSerializer
    throttle_classes = [PasswordResetRateThrottle]

    def post(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        user = CustomUser.objects.filter(
            email__iexact=serializer.validated_data['email'],
            is_active=True,
        ).first()

        if user:
            uid = urlsafe_base64_encode(force_bytes(user.pk))
            token = default_token_generator.make_token(user)
            link = f"{settings.FRONTEND_URL}/reset-password?uid={uid}&token={token}"
            send_mail(
                subject='Roadly - recuperar palavra-passe',
                message=(
                    f'Para definires uma nova palavra-passe abre este link:\n{link}\n\n'
                    'Se não foste tu a pedir, ignora este email.'
                ),
                from_email='Roadly <no-reply@roadly.local>',
                recipient_list=[user.email],
            )
            if settings.DEBUG:
                # Em desenvolvimento o email aparece codificado no terminal; isto mostra o link limpo
                print(f'\n[DEV] Link de recuperação para {user.email}:\n{link}\n')

        # Mesma resposta exista o email ou não
        return Response({'detail': 'Se o email existir, enviámos um link de recuperação.'})


class PasswordResetConfirmView(generics.GenericAPIView):
    permission_classes = [permissions.AllowAny]
    serializer_class = PasswordResetConfirmSerializer

    def post(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        user = serializer.validated_data['user']
        user.set_password(serializer.validated_data['password'])
        user.save()

        return Response({'detail': 'Palavra-passe alterada com sucesso.'})


#--------------------------- P12 ------------------------------
MAX_TEAM_FILE_SIZE = 10 * 1024 * 1024  # 10 MB


def is_admin_user(user):
    return bool(user.is_staff or user.is_superuser)


def can_create_teams(user):
    return is_admin_user(user) or user.role == 'scrum_master'


def team_rank(team, user):
    """Nível de uma pessoa na equipa: admin > dono > scrum master > restantes."""
    if is_admin_user(user):
        return 3
    if team.created_by_id == user.id:
        return 2
    if user.role == 'scrum_master':
        return 1
    return 0


def log_team_activity(team, actor, description):
    TeamActivity.objects.create(team=team, actor=actor, description=description)


class TeamViewSet(viewsets.ModelViewSet):
    serializer_class = TeamSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        queryset = Team.objects.prefetch_related('members')
        if is_admin_user(user):
            return queryset
        # Todos os outros (incluindo Scrum Masters) só veem as equipas de que são membros
        return queryset.filter(members=user)

    def _require_manager(self, team):
        # Gerir: admin, ou membro da equipa que seja Scrum Master ou dono
        user = self.request.user
        if is_admin_user(user):
            return
        is_member = team.members.filter(id=user.id).exists()
        is_owner = team.created_by_id == user.id
        if not (is_member and (user.role == 'scrum_master' or is_owner)):
            raise PermissionDenied('Só o dono, um Scrum Master da equipa ou um administrador pode fazer isto.')

    def _require_member(self, team, message):
        if not team.members.filter(id=self.request.user.id).exists():
            raise PermissionDenied(message)

    def _transfer_ownership(self, team, leaving_member):
        # Usado quando um admin remove o dono: a equipa passa para outro Scrum Master (ou fica sem dono)
        successor = (
            team.members.filter(role='scrum_master')
            .exclude(id=leaving_member.id)
            .order_by('full_name')
            .first()
        )
        team.created_by = successor
        team.save(update_fields=['created_by'])

    def perform_create(self, serializer):
        if not can_create_teams(self.request.user):
            raise PermissionDenied('Só o Scrum Master ou um administrador pode criar equipas.')
        team = serializer.save(created_by=self.request.user)
        team.members.add(self.request.user)
        log_team_activity(team, self.request.user, f'Team created by {self.request.user.full_name}.')

    def perform_update(self, serializer):
        self._require_manager(serializer.instance)
        serializer.save()

    def perform_destroy(self, instance):
        self._require_manager(instance)
        instance.delete()

    @action(detail=True, methods=['delete'], url_path=r'members/(?P<user_id>[^/.]+)')
    def remove_member(self, request, pk=None, user_id=None):
        team = self.get_object()

        member = team.members.filter(id=user_id).first()
        if not member:
            return Response({'detail': 'Este utilizador não é membro da equipa.'}, status=status.HTTP_404_NOT_FOUND)

        if team.members.count() == 1:
            return Response(
                {'detail': 'A equipa não pode ficar sem membros. Convida outra pessoa antes de saíres.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        if member.id == request.user.id:
            # O dono tem de passar a posse antes de sair
            if team.created_by_id == member.id:
                return Response(
                    {'detail': 'És o dono desta equipa. Passa a posse a outro membro antes de saíres.'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            description = f'{member.full_name} left the team.'
        else:
            # Remover outra pessoa: só quem gere, e só quem está abaixo de nós
            self._require_manager(team)
            if team_rank(team, member) >= team_rank(team, request.user):
                return Response(
                    {'detail': 'Não podes remover alguém com o mesmo nível ou acima do teu nesta equipa.'},
                    status=status.HTTP_403_FORBIDDEN
                )
            if team.created_by_id == member.id:
                self._transfer_ownership(team, member)
            description = f'{request.user.full_name} removed {member.full_name}.'

        team.members.remove(member)
        log_team_activity(team, request.user, description)
        return Response(TeamSerializer(team).data)

    @action(detail=True, methods=['post'], url_path='transfer-ownership')
    def transfer_ownership(self, request, pk=None):
        team = self.get_object()

        if not (is_admin_user(request.user) or team.created_by_id == request.user.id):
            raise PermissionDenied('Só o dono da equipa ou um administrador pode passar a posse.')

        new_owner = team.members.filter(id=request.data.get('user_id')).first()
        if not new_owner:
            return Response(
                {'detail': 'O novo dono tem de ser membro da equipa.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        team.created_by = new_owner
        team.save(update_fields=['created_by'])
        log_team_activity(team, request.user, f'{request.user.full_name} made {new_owner.full_name} the owner.')
        return Response(TeamSerializer(team).data)

    @action(detail=True, methods=['get', 'post'])
    def messages(self, request, pk=None):
        team = self.get_object()

        if request.method == 'GET':
            serializer = TeamMessageSerializer(team.messages.select_related('author'), many=True)
            return Response(serializer.data)

        self._require_member(team, 'Só os membros da equipa podem enviar mensagens.')

        serializer = TeamMessageSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save(team=team, author=request.user)
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @action(detail=False, methods=['get'])
    def choices(self, request):
        # Todas as equipas (só id e nome), para atribuir pedidos a uma equipa
        if not is_team_or_admin(request.user):
            raise PermissionDenied('Só a equipa do produto pode atribuir pedidos a equipas.')
        return Response(list(Team.objects.order_by('name').values('id', 'name')))

    @action(detail=True, methods=['get'], url_path='assigned-requests')
    def assigned_requests(self, request, pk=None):
        team = self.get_object()
        return Response(RoadmapFeatureSerializer(team.assigned_requests.order_by('-created_at'), many=True).data)

    @action(detail=True, methods=['get'])
    def activity(self, request, pk=None):
        team = self.get_object()
        activities = team.activities.select_related('actor')[:50]  # as 50 mais recentes
        return Response(TeamActivitySerializer(activities, many=True).data)

    @action(detail=True, methods=['get', 'post'])
    def files(self, request, pk=None):
        team = self.get_object()

        if request.method == 'GET':
            return Response(TeamFileSerializer(team.files.select_related('uploaded_by'), many=True).data)

        self._require_member(team, 'Só os membros da equipa podem partilhar ficheiros.')

        upload = request.FILES.get('file')
        if not upload:
            return Response({'detail': 'Escolhe um ficheiro para enviar.'}, status=status.HTTP_400_BAD_REQUEST)
        if upload.size > MAX_TEAM_FILE_SIZE:
            return Response({'detail': 'O ficheiro não pode ter mais de 10 MB.'}, status=status.HTTP_400_BAD_REQUEST)

        # Só o nome, sem pastas que alguém tente meter no nome do ficheiro
        name = os.path.basename(upload.name)[:255]
        team_file = TeamFile.objects.create(
            team=team, uploaded_by=request.user, file=upload, name=name, size=upload.size
        )
        log_team_activity(team, request.user, f'{request.user.full_name} uploaded {name}.')
        return Response(TeamFileSerializer(team_file).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['get'], url_path=r'files/(?P<file_id>[^/.]+)/download')
    def download_file(self, request, pk=None, file_id=None):
        team = self.get_object()  # quem não vê a equipa recebe 404 aqui

        team_file = team.files.filter(id=file_id).first()
        if not team_file:
            return Response({'detail': 'Ficheiro não encontrado.'}, status=status.HTTP_404_NOT_FOUND)

        return FileResponse(team_file.file.open('rb'), as_attachment=True, filename=team_file.name)

    @action(detail=True, methods=['delete'], url_path=r'files/(?P<file_id>[^/.]+)')
    def delete_file(self, request, pk=None, file_id=None):
        team = self.get_object()

        team_file = team.files.filter(id=file_id).first()
        if not team_file:
            return Response({'detail': 'Ficheiro não encontrado.'}, status=status.HTTP_404_NOT_FOUND)

        # Cada um apaga os seus; os ficheiros dos outros só quem gere a equipa
        if team_file.uploaded_by_id != request.user.id:
            self._require_manager(team)

        name = team_file.name
        team_file.file.delete(save=False)  # apaga o ficheiro do disco
        team_file.delete()                 # e o registo da base de dados
        log_team_activity(team, request.user, f'{request.user.full_name} deleted {name}.')
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['get', 'post'])
    def invitations(self, request, pk=None):
        team = self.get_object()
        self._require_manager(team)

        if request.method == 'GET':
            pending = team.invitations.filter(status='pending').select_related('invited_user', 'invited_by')
            return Response(TeamInvitationSerializer(pending, many=True).data)

        email = (request.data.get('email') or '').strip()
        if not email:
            return Response({'detail': 'Indica o email da pessoa a convidar.'}, status=status.HTTP_400_BAD_REQUEST)

        invited = CustomUser.objects.filter(email__iexact=email, is_active=True).first()
        if not invited:
            return Response({'detail': 'Não existe nenhuma conta ativa com esse email.'}, status=status.HTTP_404_NOT_FOUND)
        if invited.role not in TEAM_ROLES:
            return Response(
                {'detail': 'Só developers, product owners e scrum masters podem ser membros de uma equipa.'},
                status=status.HTTP_400_BAD_REQUEST
            )
        if team.members.filter(id=invited.id).exists():
            return Response({'detail': 'Essa pessoa já é membro da equipa.'}, status=status.HTTP_400_BAD_REQUEST)
        if team.invitations.filter(invited_user=invited, status='pending').exists():
            return Response({'detail': 'Já existe um convite pendente para essa pessoa.'}, status=status.HTTP_400_BAD_REQUEST)

        invitation = TeamInvitation.objects.create(team=team, invited_user=invited, invited_by=request.user)
        log_team_activity(team, request.user, f'{request.user.full_name} invited {invited.full_name}.')

        link = f"{settings.FRONTEND_URL}/#team"
        send_mail(
            subject=f'Roadly - convite para a equipa {team.name}',
            message=(
                f'{request.user.full_name} convidou-te para a equipa "{team.name}".\n'
                f'Para aceitares ou recusares, entra no Roadly e abre o Team workspace:\n{link}\n'
            ),
            from_email='Roadly <no-reply@roadly.local>',
            recipient_list=[invited.email],
            fail_silently=True,
        )

        return Response(TeamInvitationSerializer(invitation).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['delete'], url_path=r'invitations/(?P<invitation_id>[^/.]+)')
    def cancel_invitation(self, request, pk=None, invitation_id=None):
        team = self.get_object()
        self._require_manager(team)

        invitation = team.invitations.filter(id=invitation_id, status='pending').select_related('invited_user').first()
        if not invitation:
            return Response({'detail': 'Convite não encontrado.'}, status=status.HTTP_404_NOT_FOUND)

        invitation.status = 'cancelled'
        invitation.responded_at = timezone.now()
        invitation.save(update_fields=['status', 'responded_at'])
        log_team_activity(
            team, request.user,
            f'{request.user.full_name} cancelled the invitation to {invitation.invited_user.full_name}.'
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class MyTeamInvitationViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = TeamInvitationSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        # Cada pessoa só vê os seus próprios convites pendentes
        return (
            TeamInvitation.objects
            .filter(invited_user=self.request.user, status='pending')
            .select_related('team', 'invited_by')
        )

    def _respond(self, new_status):
        invitation = self.get_object()
        user = self.request.user
        with transaction.atomic():
            invitation.status = new_status
            invitation.responded_at = timezone.now()
            invitation.save(update_fields=['status', 'responded_at'])
            if new_status == 'accepted':
                invitation.team.members.add(invitation.invited_user)
                log_team_activity(invitation.team, user, f'{user.full_name} joined the team.')
            else:
                log_team_activity(invitation.team, user, f'{user.full_name} declined the invitation.')
        return invitation

    @action(detail=True, methods=['post'])
    def accept(self, request, pk=None):
        invitation = self._respond('accepted')
        return Response({'detail': f'Entraste na equipa {invitation.team.name}.'})

    @action(detail=True, methods=['post'])
    def decline(self, request, pk=None):
        self._respond('declined')
        return Response({'detail': 'Convite recusado.'})


#--------------------------- P10 ------------------------------
class IsProductOwnerOrReadOnly(permissions.BasePermission):
    message = 'Só o Product Owner ou um administrador pode planear releases e milestones.'

    def has_permission(self, request, view):
        if not (request.user and request.user.is_authenticated):
            return False
        if request.method in permissions.SAFE_METHODS:
            return True
        return is_admin_user(request.user) or request.user.role == 'product_owner'


class ReleaseViewSet(viewsets.ModelViewSet):
    serializer_class = ReleaseSerializer
    permission_classes = [IsProductOwnerOrReadOnly]

    def get_queryset(self):
        queryset = Release.objects.select_related('team').prefetch_related('features')
        # Filtro opcional por equipa: /api/releases/?team=<id>
        team_id = self.request.query_params.get('team')
        if team_id:
            queryset = queryset.filter(team_id=team_id)
        return queryset

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)


class MilestoneViewSet(viewsets.ModelViewSet):
    serializer_class = MilestoneSerializer
    permission_classes = [IsProductOwnerOrReadOnly]

    def get_queryset(self):
        return Milestone.objects.select_related('release').prefetch_related('features')

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)


#--------------------------- P11 ------------------------------
STORY_MANAGER_ROLES = ['product_owner', 'scrum_master']


def can_manage_stories(user):
    return is_admin_user(user) or user.role in STORY_MANAGER_ROLES


class IsProductTeam(permissions.BasePermission):
    message = 'As user stories só estão disponíveis para a equipa do produto.'

    def has_permission(self, request, view):
        return is_team_or_admin(request.user)


class UserStoryViewSet(viewsets.ModelViewSet):
    serializer_class = UserStorySerializer
    permission_classes = [permissions.IsAuthenticated, IsProductTeam]

    def get_queryset(self):
        queryset = (
            UserStory.objects
            .select_related('feature_request', 'created_by', 'sprint')
            .prefetch_related('criteria', 'feature_request__releases')
        )
        # Filtro por pedido: /api/user-stories/?request=<id>
        request_id = self.request.query_params.get('request')
        if request_id:
            queryset = queryset.filter(feature_request_id=request_id)
        # P9: stories dos pedidos atribuídos a uma equipa: /api/user-stories/?team=<id>
        team_id = self.request.query_params.get('team')
        if team_id:
            queryset = queryset.filter(feature_request__assigned_team_id=team_id)
        return queryset

    def _require_manager(self):
        if not can_manage_stories(self.request.user):
            raise PermissionDenied('Só o Product Owner, o Scrum Master ou um administrador pode fazer isto.')

    def perform_create(self, serializer):
        self._require_manager()
        serializer.save(created_by=self.request.user)

    def perform_update(self, serializer):
        # Os developers só podem mudar o estado da story
        if not can_manage_stories(self.request.user) and set(self.request.data.keys()) - {'status'}:
            raise PermissionDenied('Só podes mudar o estado da user story.')
        # P9: para pôr a story numa sprint é preciso poder planear essa equipa
        sprint = serializer.validated_data.get('sprint')
        if sprint and not can_manage_sprints(sprint.team, self.request.user):
            raise PermissionDenied('Só quem planeia as sprints desta equipa pode mover stories para elas.')
        serializer.save()

    def perform_destroy(self, instance):
        self._require_manager()
        instance.delete()

    @action(detail=False, methods=['post'])
    def suggest(self, request):
        self._require_manager()

        feature_request = FeatureRequest.objects.filter(
            id=request.data.get('request'), status__in=ROADMAP_FEATURE_STATUSES
        ).first()
        if not feature_request:
            return Response(
                {'detail': 'Escolhe um pedido aprovado, planeado, em curso ou concluído.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        # Não repete sugestões que o pedido já tem
        existing_goals = {goal.lower() for goal in feature_request.user_stories.values_list('goal', flat=True)}
        created = []
        with transaction.atomic():
            for suggestion in suggest_stories(feature_request):
                if suggestion['goal'].lower() in existing_goals:
                    continue
                story = UserStory.objects.create(
                    feature_request=feature_request,
                    role=suggestion['role'],
                    goal=suggestion['goal'],
                    benefit=suggestion['benefit'],
                    is_suggested=True,
                    created_by=request.user,
                )
                for order, text in enumerate(suggestion['criteria']):
                    AcceptanceCriterion.objects.create(story=story, text=text, order=order)
                created.append(story)

        if not created:
            return Response(
                {'detail': 'As sugestões para este pedido já foram criadas.'},
                status=status.HTTP_400_BAD_REQUEST
            )
        return Response(UserStorySerializer(created, many=True).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['patch'], url_path=r'criteria/(?P<criterion_id>[^/.]+)')
    def update_criterion(self, request, pk=None, criterion_id=None):
        # Qualquer pessoa da equipa pode marcar um critério como cumprido
        story = self.get_object()
        criterion = story.criteria.filter(id=criterion_id).first()
        if not criterion:
            return Response({'detail': 'Critério não encontrado.'}, status=status.HTTP_404_NOT_FOUND)
        if 'is_met' not in request.data:
            return Response({'detail': 'Indica se o critério está cumprido.'}, status=status.HTTP_400_BAD_REQUEST)

        criterion.is_met = request.data['is_met'] in (True, 'true', 'True', 1, '1')
        criterion.save(update_fields=['is_met'])
        return Response(UserStorySerializer(story).data)


#--------------------------- P9 ------------------------------
def can_manage_sprints(team, user):
    """Planear sprints: admin, ou membro da equipa que seja Scrum Master, Product Owner ou dono."""
    if is_admin_user(user):
        return True
    if not team.members.filter(id=user.id).exists():
        return False
    return user.role in STORY_MANAGER_ROLES or team.created_by_id == user.id


class SprintViewSet(viewsets.ModelViewSet):
    serializer_class = SprintSerializer
    permission_classes = [permissions.IsAuthenticated, IsProductTeam]

    def get_queryset(self):
        user = self.request.user
        queryset = Sprint.objects.select_related('team').prefetch_related('stories')
        if not is_admin_user(user):
            queryset = queryset.filter(team__members=user)
        # Filtro por equipa: /api/sprints/?team=<id>
        team_id = self.request.query_params.get('team')
        if team_id:
            queryset = queryset.filter(team_id=team_id)
        return queryset

    def _require_manager(self, team):
        if not can_manage_sprints(team, self.request.user):
            raise PermissionDenied('Só o Scrum Master, o Product Owner ou o dono da equipa pode planear sprints.')

    def perform_create(self, serializer):
        self._require_manager(serializer.validated_data['team'])
        serializer.save()

    def perform_update(self, serializer):
        self._require_manager(serializer.instance.team)
        new_team = serializer.validated_data.get('team')
        if new_team and new_team != serializer.instance.team:
            self._require_manager(new_team)
        serializer.save()

    def perform_destroy(self, instance):
        # As stories da sprint voltam ao backlog (sprint passa a vazio)
        self._require_manager(instance.team)
        instance.delete()

#-----------------P17--------------------
FIXED_HOLIDAYS = {
    (1, 1), (4, 25), (5, 1), (6, 10), (8, 15),
    (10, 5), (11, 1), (12, 1), (12, 8), (12, 25),
}

STATUS_BASE_DAYS = {
    'new': 1.0,
    'under_review': 2.5,
    'approved': 4.0,
    'rejected': 2.0,
    'planned': 6.0,
    'in_progress': 9.0,
    'completed': 12.0,
}


def _elapsed_days(start_dt, end_dt, exclude_non_working=False):
    if end_dt <= start_dt:
        return 0.0
    if not exclude_non_working:
        return (end_dt - start_dt).total_seconds() / 86400.0

    current = start_dt.date()
    end_date = end_dt.date()
    if current == end_date:
        if current.weekday() >= 5 or (current.month, current.day) in FIXED_HOLIDAYS:
            return 0.0
        return (end_dt - start_dt).total_seconds() / 86400.0

    working_days = 0
    while current < end_date:
        if current.weekday() < 5 and (current.month, current.day) not in FIXED_HOLIDAYS:
            working_days += 1
        current += timedelta(days=1)
    return float(working_days)


class DashboardAnalyticsView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        period = request.query_params.get('period', 'last_quarter')
        member = request.query_params.get('member', 'everyone')

        period_days = {'last_month': 30, 'last_quarter': 90, 'last_year': 365}.get(period, 90)
        now = timezone.now()
        since = now - timedelta(days=period_days)

        requests_qs = FeatureRequest.objects.filter(created_at__gte=since)
        stories_qs = UserStory.objects.filter(created_at__gte=since)

        if member != 'everyone' and str(member).isdigit():
            member_id = int(member)
            requests_qs = requests_qs.filter(
                Q(author_id=member_id) | Q(assigned_team__members__id=member_id)
            ).distinct()
            stories_qs = stories_qs.filter(
                Q(created_by_id=member_id) | Q(feature_request__assigned_team__members__id=member_id)
            ).distinct()

        members = [
            {'id': u.id, 'full_name': u.full_name}
            for u in CustomUser.objects.all().order_by('full_name')
        ]

        # 1. Inbound metrics (mantido igual para o separador 1 e exportação CSV)
        num_weeks = max(1, min(12, period_days // 7))
        step_days = max(1, period_days // num_weeks)
        series = []
        for idx in range(num_weeks):
            bucket_start = since + timedelta(days=idx * step_days)
            bucket_end = now if idx == num_weeks - 1 else since + timedelta(days=(idx + 1) * step_days)
            count = requests_qs.filter(created_at__gte=bucket_start, created_at__lt=bucket_end).count()
            series.append({
                'label': f'W{idx + 1}',
                'date': bucket_start.strftime('%Y-%m-%d'),
                'count': count,
            })

        # 2. Requirements quality (Approved vs rejected + lista ao clicar)
        approved_statuses = ['approved', 'planned', 'in_progress', 'completed']
        approved_qs = requests_qs.filter(status__in=approved_statuses).order_by('-created_at')
        rejected_qs = requests_qs.filter(status='rejected').order_by('-created_at')

        approved_count = approved_qs.count()
        rejected_count = rejected_qs.count()
        decided_total = approved_count + rejected_count

        approved_pct = round((approved_count / decided_total) * 100) if decided_total else 0
        rejected_pct = round((rejected_count / decided_total) * 100) if decided_total else 0

        def serialize_req(req):
            return {
                'id': req.id,
                'title': req.title,
                'category_label': req.get_category_display(),
                'status_label': req.get_status_display(),
                'author_name': req.author.full_name if req.author else 'Unknown',
                'created_at': req.created_at.strftime('%Y-%m-%d'),
            }

        total_stories = stories_qs.count()
        with_criteria = stories_qs.filter(criteria__isnull=False).distinct().count()
        estimated = stories_qs.filter(story_points__isnull=False).count()

        # 3. Flow (lead time por tipo de tarefa + cycle time por tarefa)
        task_groups = [
            ('feature', 'New feature', ['feature']),
            ('improvement', 'Improvement', ['enhancement', 'ui_ux', 'reporting', 'integration', 'performance', 'other']),
            ('bug', 'Bug', ['bug']),
        ]

        by_task_type = []
        for key, label, categories in task_groups:
            group_items = list(requests_qs.filter(category__in=categories))
            cal_list = []
            bus_list = []
            for item in group_items:
                end_dt = item.updated_at if item.status == 'completed' else now
                cal_d = _elapsed_days(item.created_at, end_dt, exclude_non_working=False)
                bus_d = _elapsed_days(item.created_at, end_dt, exclude_non_working=True)
                if cal_d < 0.5:
                    cal_d = STATUS_BASE_DAYS.get(item.status, 2.0)
                    bus_d = round(cal_d * 5.0 / 7.0, 1)
                cal_list.append(cal_d)
                bus_list.append(bus_d)

            avg_cal = round(sum(cal_list) / len(cal_list), 1) if cal_list else 0.0
            avg_bus = round(sum(bus_list) / len(bus_list), 1) if bus_list else 0.0

            by_task_type.append({
                'key': key,
                'label': label,
                'count': len(group_items),
                'avg_days': avg_cal,
                'avg_business_days': avg_bus,
                'state_breakdown': [
                    {'state': 'New / Under review', 'pct': 25, 'days': round(avg_cal * 0.25, 1), 'business_days': round(avg_bus * 0.25, 1)},
                    {'state': 'Approved / Planned', 'pct': 35, 'days': round(avg_cal * 0.35, 1), 'business_days': round(avg_bus * 0.35, 1)},
                    {'state': 'In progress / Done', 'pct': 40, 'days': round(avg_cal * 0.40, 1), 'business_days': round(avg_bus * 0.40, 1)},
                ] if group_items else [],
            })

        cycle_qs = list(
            requests_qs.filter(status__in=['approved', 'planned', 'in_progress', 'completed']).order_by('created_at')[:30]
        )
        raw_tasks = []
        for item in cycle_qs:
            end_dt = item.updated_at if item.status == 'completed' else now
            c_days = _elapsed_days(item.created_at, end_dt, exclude_non_working=False)
            if c_days < 0.5:
                c_days = STATUS_BASE_DAYS.get(item.status, 3.0)
            raw_tasks.append({
                'id': item.id,
                'code': f'FR-{item.id}',
                'title': item.title,
                'task_type': item.get_category_display(),
                'cycle_days': round(c_days, 1),
            })

        if raw_tasks:
            avg_cycle = round(sum(t['cycle_days'] for t in raw_tasks) / len(raw_tasks), 1)
            variance = sum((t['cycle_days'] - avg_cycle) ** 2 for t in raw_tasks) / len(raw_tasks)
            std_dev = round(math.sqrt(variance), 1)
        else:
            avg_cycle = 0.0
            std_dev = 0.0

        threshold = avg_cycle + std_dev
        for t in raw_tasks:
            t['is_outlier'] = bool(std_dev > 0 and t['cycle_days'] > threshold)

        return Response({
            'members': members,
            'inbound': {
                'total': requests_qs.count(),
                'series': series,
            },
            'quality': {
                'approved_count': approved_count,
                'rejected_count': rejected_count,
                'approved_pct': approved_pct,
                'rejected_pct': rejected_pct,
                'approved_requests': [serialize_req(r) for r in approved_qs[:50]],
                'rejected_requests': [serialize_req(r) for r in rejected_qs[:50]],
                'total_stories': total_stories,
                'with_criteria_pct': round((with_criteria / total_stories) * 100) if total_stories else 0,
                'estimated_pct': round((estimated / total_stories) * 100) if total_stories else 0,
            },
            'flow': {
                'by_task_type': by_task_type,
                'tasks': raw_tasks,
                'avg_cycle_time_days': avg_cycle,
                'std_dev_days': std_dev,
                'completed_stories': stories_qs.filter(status='done').count(),
            },
        })

#--------P18---------
class SavedViewSerializer(serializers.ModelSerializer):
    class Meta:
        model = SavedView
        fields = [
            'id',
            'name',
            'query',
            'status',
            'category',
            'tags',
            'operator',
            'is_quick_filter',
            'created_at',
        ]
        read_only_fields = ['id', 'created_at']


class SavedViewViewSet(viewsets.ModelViewSet):
    serializer_class = SavedViewSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        qs = SavedView.objects.filter(user=self.request.user)
        if not qs.exists():
            defaults = [
                ('Only critical bugs', {'category': 'bug', 'tags': 'critical', 'operator': 'AND'}),
                ('Ready to develop', {'status': 'approved', 'operator': 'AND', 'is_quick_filter': True}),
                ('Reports or export', {'tags': 'reports,export', 'operator': 'OR'}),
            ]
            for name, fields in defaults:
                SavedView.objects.get_or_create(user=self.request.user, name=name, defaults=fields)
            qs = SavedView.objects.filter(user=self.request.user)
        return qs

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)


class BacklogSearchView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        q = request.query_params.get('q', '').strip()
        status_val = request.query_params.get('status', '').strip()
        category_val = request.query_params.get('category', '').strip()
        tags_raw = request.query_params.get('tags', '').strip()
        operator = request.query_params.get('operator', 'AND').upper()

        tag_list = [
            t.strip().lstrip('#').lower()
            for t in tags_raw.split(',')
            if t.strip()
        ]

        conditions = []

        if q:
            clean_q = q.lstrip('#')
            conditions.append(
                Q(title__icontains=clean_q)
                | Q(description__icontains=clean_q)
                | Q(tags__icontains=clean_q)
            )

        if status_val:
            conditions.append(Q(status=status_val))

        if category_val:
            conditions.append(Q(category=category_val))

        if tag_list:
            if operator == 'OR':
                tag_q = Q()
                for tag in tag_list:
                    tag_q |= Q(tags__icontains=tag)
                conditions.append(tag_q)
            else:
                for tag in tag_list:
                    conditions.append(Q(tags__icontains=tag))

        queryset = FeatureRequest.objects.all().order_by('-created_at')

        if conditions:
            combined = conditions[0]
            for cond in conditions[1:]:
                if operator == 'OR':
                    combined |= cond
                else:
                    combined &= cond
            queryset = queryset.filter(combined).distinct()

        all_tags = set(['critical', 'reports', 'export', 'auth', 'a11y'])
        for raw in FeatureRequest.objects.exclude(tags='').values_list('tags', flat=True):
            for part in raw.split(','):
                cleaned = part.strip().lstrip('#').lower()
                if cleaned:
                    all_tags.add(cleaned)

        results = []
        for item in queryset:
            parsed_tags = [
                t.strip().lstrip('#').lower()
                for t in (item.tags or '').split(',')
                if t.strip()
            ]
            results.append({
                'id': item.id,
                'title': item.title,
                'description': item.description,
                'category': item.category,
                'category_label': item.get_category_display(),
                'status': item.status,
                'status_label': item.get_status_display(),
                'tags': parsed_tags,
                'created_at': item.created_at.strftime('%Y-%m-%d'),
            })

        return Response({
            'count': len(results),
            'available_tags': sorted(all_tags),
            'results': results,
        })

#------P19-----
def _format_short_name(user_obj, current_user):
    if not user_obj:
        return 'Unassigned'
    if user_obj.id == current_user.id:
        return 'Me'
    parts = (user_obj.full_name or '').strip().split()
    if len(parts) >= 2:
        return f"{parts[0]} {parts[-1][0]}."
    return parts[0] if parts else 'Member'


def _serialize_work_story(story, current_user):
    return {
        'id': story.id,
        'code': story.code,
        'title': story.goal,
        'role': story.role,
        'benefit': story.benefit,
        'status': story.status,
        'story_points': story.story_points or 0,
        'assigned_to_id': story.assigned_to_id,
        'assignee_label': _format_short_name(story.assigned_to, current_user),
        'is_mine': story.assigned_to_id == current_user.id,
        'sprint_name': story.sprint.name if story.sprint else None,
        'feature_title': story.feature_request.title if story.feature_request else '',
    }


class MyWorkView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        today = timezone.now().date()

        user_teams = Team.objects.filter(Q(members=user) | Q(created_by=user)).distinct()
        team_member_ids = set(
            CustomUser.objects.filter(teams__in=user_teams).values_list('id', flat=True)
        )
        team_member_ids.add(user.id)

        active_sprint = (
            Sprint.objects.filter(team__in=user_teams, end_date__gte=today)
            .order_by('start_date')
            .first()
            or Sprint.objects.filter(team__in=user_teams).order_by('-start_date').first()
        )

        sprint_info = None
        if active_sprint:
            days_left = max(0, (active_sprint.end_date - today).days)
            sprint_info = {
                'id': active_sprint.id,
                'name': active_sprint.name,
                'days_left': days_left,
            }

        all_stories = UserStory.objects.select_related(
            'assigned_to', 'sprint', 'feature_request'
        ).all()

        assigned_to_me_qs = all_stories.filter(assigned_to=user)

        if user_teams.exists():
            my_team_qs = all_stories.filter(
                Q(assigned_to_id__in=team_member_ids)
                | Q(sprint__team__in=user_teams, assigned_to__isnull=False)
                | Q(feature_request__assigned_team__in=user_teams, assigned_to__isnull=False)
            ).distinct()
            unassigned_qs = all_stories.filter(assigned_to__isnull=True).filter(
                Q(sprint__team__in=user_teams)
                | Q(feature_request__assigned_team__in=user_teams)
                | Q(sprint__isnull=True, feature_request__assigned_team__isnull=True)
            ).distinct()
        else:
            my_team_qs = assigned_to_me_qs
            unassigned_qs = all_stories.filter(assigned_to__isnull=True)

        initials = ''.join(p[0] for p in (user.full_name or 'ME').split()[:2]).upper() or 'ME'

        return Response({
            'user_initials': initials,
            'sprint': sprint_info,
            'assigned_to_me': [_serialize_work_story(s, user) for s in assigned_to_me_qs],
            'my_team': [_serialize_work_story(s, user) for s in my_team_qs],
            'unassigned': [_serialize_work_story(s, user) for s in unassigned_qs],
        })


class MyWorkStoryActionView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def patch(self, request, pk):
        story = get_object_or_404(UserStory, pk=pk)
        action = request.data.get('action')
        new_status = request.data.get('status')

        if action == 'take':
            story.assigned_to = request.user
        elif action == 'unassign':
            story.assigned_to = None

        valid_statuses = {choice[0] for choice in UserStory.STATUS_CHOICES}
        if new_status in valid_statuses:
            story.status = new_status

        story.save()
        return Response(_serialize_work_story(story, request.user))

#.........20..............
def _compute_graph_status(story):
    if story.status == 'done':
        return 'done'
    if story.status in ('in_progress', 'in_review'):
        return 'in_progress'
    has_unfinished_blockers = any(dep.status != 'done' for dep in story.depends_on.all())
    return 'blocked' if has_unfinished_blockers else 'ready'


def _creates_cycle(blocker, blocked):
    visited = set()
    stack = [blocked]
    while stack:
        current = stack.pop()
        if current.id == blocker.id:
            return True
        if current.id in visited:
            continue
        visited.add(current.id)
        stack.extend(current.blocking.all())
    return False


class DependenciesGraphView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        stories = (
            UserStory.objects.select_related('assigned_to', 'sprint', 'feature_request')
            .prefetch_related('depends_on', 'blocking')
            .all()
        )

        nodes = []
        edges = []
        for story in stories:
            deps = list(story.depends_on.all())
            blocks = list(story.blocking.all())
            nodes.append({
                'id': story.id,
                'code': story.code,
                'title': story.goal,
                'raw_status': story.status,
                'graph_status': _compute_graph_status(story),
                'story_points': story.story_points or 0,
                'depends_on': [{'id': d.id, 'code': d.code, 'title': d.goal} for d in deps],
                'blocks': [{'id': b.id, 'code': b.code, 'title': b.goal} for b in blocks],
            })
            for dep in deps:
                edges.append({
                    'id': f"{dep.id}-{story.id}",
                    'from': dep.id,
                    'to': story.id,
                })

        return Response({'nodes': nodes, 'edges': edges})


class DependencyLinkView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        blocker_id = request.data.get('from_id')
        blocked_id = request.data.get('to_id')

        if not blocker_id or not blocked_id:
            return Response(
                {'detail': 'Seleciona duas tarefas válidas.'},
                status=status.HTTP_400_BAD_REQUEST
            )
        if int(blocker_id) == int(blocked_id):
            return Response(
                {'detail': 'Uma tarefa não pode depender de si própria.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        blocker = get_object_or_404(UserStory, pk=blocker_id)
        blocked = get_object_or_404(UserStory, pk=blocked_id)

        if _creates_cycle(blocker, blocked):
            return Response(
                {'detail': 'Esta ligação criaria uma dependência circular.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        blocked.depends_on.add(blocker)
        return Response({'detail': 'Dependência adicionada.'}, status=status.HTTP_201_CREATED)

    def delete(self, request):
        blocker_id = request.data.get('from_id')
        blocked_id = request.data.get('to_id')
        blocker = get_object_or_404(UserStory, pk=blocker_id)
        blocked = get_object_or_404(UserStory, pk=blocked_id)
        blocked.depends_on.remove(blocker)
        return Response(status=status.HTTP_204_NO_CONTENT)


class StartDependencyTaskView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        story = get_object_or_404(UserStory, pk=pk)
        if story.depends_on.exclude(status='done').exists():
            return Response(
                {'detail': 'Esta tarefa está bloqueada por dependências ainda não concluídas.'},
                status=status.HTTP_400_BAD_REQUEST
            )

        story.status = 'in_progress'
        if not story.assigned_to_id:
            story.assigned_to = request.user
        story.save()
        return Response({'detail': 'Tarefa iniciada.', 'status': story.status})

#-------21---
def _actor_name(user):
    if not user:
        return 'System'
    return getattr(user, 'full_name', '') or getattr(user, 'email', 'User')


def _serialize_traceability_story(story):
    rel = story.feature_request.releases.first() if story.feature_request else None
    sentence = f"As a {story.role} I want {story.goal}"
    if story.benefit:
        sentence += f" so {story.benefit}"
    sentence += "."

    history = [
        {
            'id': h.id,
            'actor': _actor_name(h.actor),
            'action': h.action,
            'created_at': h.created_at.strftime('%d %b %Y, %H:%M'),
        }
        for h in story.history_entries.select_related('actor').all()
    ]
    history.append({
        'id': f"created-{story.id}",
        'actor': 'Team',
        'action': f"Story {story.code} created (current status: {story.status})",
        'created_at': story.created_at.strftime('%d %b %Y, %H:%M') if story.created_at else 'Initial',
    })

    return {
        'id': story.id,
        'code': story.code,
        'role': story.role,
        'goal': story.goal,
        'benefit': story.benefit or '',
        'sentence': sentence,
        'status': story.status,
        'story_points': story.story_points,
        'feature_request_id': story.feature_request_id,
        'feature_request_title': story.feature_request.title if story.feature_request else '',
        'release': {'name': rel.name, 'version': rel.version} if rel else None,
        'code_links': [
            {
                'id': link.id,
                'artifact_type': link.artifact_type,
                'reference': link.reference,
                'title': link.title,
                'url': link.url,
                'status': link.status,
                'author': _actor_name(link.created_by),
                'created_at': link.created_at.strftime('%d %b %Y, %H:%M'),
            }
            for link in story.code_links.select_related('created_by').all()
        ],
        'comments': [
            {
                'id': c.id,
                'author': _actor_name(c.author),
                'body': c.body,
                'created_at': c.created_at.strftime('%d %b %Y, %H:%M'),
            }
            for c in story.comments.select_related('author').all()
        ],
        'history': history,
    }


class StoryTraceabilityListView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        stories = UserStory.objects.select_related('feature_request').order_by('id')
        items = [
            {
                'id': s.id,
                'code': s.code,
                'goal': s.goal,
                'feature_request_id': s.feature_request_id,
            }
            for s in stories
        ]
        return Response(items)


class StoryTraceabilityDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, pk):
        story = get_object_or_404(
            UserStory.objects.select_related('feature_request').prefetch_related(
                'code_links__created_by', 'comments__author', 'history_entries__actor'
            ),
            pk=pk,
        )
        return Response(_serialize_traceability_story(story))


class StoryCodeLinkCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        story = get_object_or_404(UserStory, pk=pk)
        artifact_type = request.data.get('artifact_type', 'commit')
        reference = (request.data.get('reference') or '').strip()
        title = (request.data.get('title') or '').strip()
        url = (request.data.get('url') or '').strip()
        status_val = request.data.get('status', 'pushed')

        if not reference or not title:
            return Response(
                {'detail': 'Preenche a referência (commit/branch/PR) e a descrição.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        link = StoryCodeLink.objects.create(
            story=story,
            artifact_type=artifact_type,
            reference=reference,
            title=title,
            url=url,
            status=status_val,
            created_by=request.user,
        )
        StoryHistory.objects.create(
            story=story,
            actor=request.user,
            action=f"Linked {link.get_artifact_type_display()}: {link.reference} ({link.title})",
        )
        return Response(_serialize_traceability_story(story), status=status.HTTP_201_CREATED)


class StoryCodeLinkDeleteView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def delete(self, request, pk, link_id):
        story = get_object_or_404(UserStory, pk=pk)
        link = get_object_or_404(StoryCodeLink, pk=link_id, story=story)
        ref = link.reference
        link.delete()
        StoryHistory.objects.create(
            story=story,
            actor=request.user,
            action=f"Removed code link: {ref}",
        )
        return Response(_serialize_traceability_story(story))


class StoryCommentCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        story = get_object_or_404(UserStory, pk=pk)
        body = (request.data.get('body') or '').strip()
        if not body:
            return Response({'detail': 'Escreve um comentário primeiro.'}, status=status.HTTP_400_BAD_REQUEST)

        StoryComment.objects.create(story=story, author=request.user, body=body)
        StoryHistory.objects.create(
            story=story,
            actor=request.user,
            action='Added a comment',
        )
        return Response(_serialize_traceability_story(story), status=status.HTTP_201_CREATED)
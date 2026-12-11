import os
from django.conf import settings
from django.http import FileResponse
from rest_framework import generics, viewsets, permissions, status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.decorators import action
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from .models import (
    CustomUser,
    FeatureRequest,
    FeatureRequestComment,
    FeatureRequestActivity,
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
        instance = serializer.save()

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

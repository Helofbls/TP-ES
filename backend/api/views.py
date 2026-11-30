from django.conf import settings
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
)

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

        # Membros internos da equipa só podem fazer PATCH exclusivamente ao campo 'status'
        if request.method == 'PATCH' and is_team_or_admin(request.user):
            return set(request.data.keys()) == {'status'}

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
        if 'status' in serializer.validated_data and not is_team_or_admin(self.request.user):
            serializer.validated_data.pop('status')

        old_status = serializer.instance.status
        instance = serializer.save()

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

        team.members.remove(member)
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
        return Response(TeamSerializer(team).data)

    @action(detail=True, methods=['get', 'post'])
    def messages(self, request, pk=None):
        team = self.get_object()

        if request.method == 'GET':
            serializer = TeamMessageSerializer(team.messages.select_related('author'), many=True)
            return Response(serializer.data)

        if not team.members.filter(id=request.user.id).exists():
            return Response(
                {'detail': 'Só os membros da equipa podem enviar mensagens.'},
                status=status.HTTP_403_FORBIDDEN
            )

        serializer = TeamMessageSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save(team=team, author=request.user)
        return Response(serializer.data, status=status.HTTP_201_CREATED)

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

        invitation = team.invitations.filter(id=invitation_id, status='pending').first()
        if not invitation:
            return Response({'detail': 'Convite não encontrado.'}, status=status.HTTP_404_NOT_FOUND)

        invitation.status = 'cancelled'
        invitation.responded_at = timezone.now()
        invitation.save(update_fields=['status', 'responded_at'])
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
        with transaction.atomic():
            invitation.status = new_status
            invitation.responded_at = timezone.now()
            invitation.save(update_fields=['status', 'responded_at'])
            if new_status == 'accepted':
                invitation.team.members.add(invitation.invited_user)
        return invitation

    @action(detail=True, methods=['post'])
    def accept(self, request, pk=None):
        invitation = self._respond('accepted')
        return Response({'detail': f'Entraste na equipa {invitation.team.name}.'})

    @action(detail=True, methods=['post'])
    def decline(self, request, pk=None):
        self._respond('declined')
        return Response({'detail': 'Convite recusado.'})
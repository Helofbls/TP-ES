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
)

#--------------------------- P3 ------------------------------
from django.contrib.auth.tokens import default_token_generator
from django.core.mail import send_mail
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode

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
class PasswordResetRequestView(generics.GenericAPIView):
    permission_classes = [permissions.AllowAny]
    serializer_class = PasswordResetRequestSerializer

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
"""
P13 - Notificações.

Este ficheiro tem tudo o que é novo no backend:
  * os "sinais" que criam notificações quando alguém comenta, muda o estado de
    um pedido ou menciona outra pessoa (@Nome) — por isso não é preciso mexer
    em views.py;
  * o serializer e as views da API (/api/notifications/ e
    /api/notification-preferences/).

Os sinais são ligados em apps.py (método ready).
"""
import logging
import re
import unicodedata

from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver
from rest_framework import mixins, permissions, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import (
    CustomUser,
    FeatureRequest,
    FeatureRequestComment,
    Notification,
    NotificationPreference,
    TeamInvitation,
    TeamMessage,
)

logger = logging.getLogger(__name__)

MENTION_RE = re.compile(r'@(\w+)')
KINDS = [k for k, _ in Notification.KIND_CHOICES]


# --------------------------------------------------------------------------
# Auxiliares
# --------------------------------------------------------------------------
def _norm(text):
    """Minúsculas e sem acentos, para comparar 'Inês' com '@ines'."""
    decomposed = unicodedata.normalize('NFKD', text)
    return ''.join(c for c in decomposed if not unicodedata.combining(c)).casefold()


def _mentioned_users(content, candidates):
    """Devolve os candidatos cujo primeiro nome aparece como @Nome no texto."""
    tokens = {_norm(t) for t in MENTION_RE.findall(content or '')}
    if not tokens:
        return []
    found = []
    for user in candidates:
        parts = user.full_name.split()
        if parts and _norm(parts[0]) in tokens:
            found.append(user)
    return found


def _snippet(content, size=100):
    one_line = ' '.join((content or '').split())
    return one_line if len(one_line) <= size else one_line[: size - 1] + '…'


def _wants(user, kind):
    prefs = NotificationPreference.objects.filter(user=user).first()
    if prefs is None:
        return True
    if kind == 'mention':
        return prefs.notify_mentions
    if kind == 'status':
        return prefs.notify_status
    return True


def _notify(recipient, kind, text, feature_request=None, team=None):
    """Cria a notificação (respeitando as preferências). Devolve True se criou."""
    if not _wants(recipient, kind):
        return False
    Notification.objects.create(
        recipient=recipient,
        kind=kind,
        text=text[:255],
        feature_request=feature_request,
        team=team,
    )
    return True


# --------------------------------------------------------------------------
# Sinais
# --------------------------------------------------------------------------
@receiver(pre_save, sender=FeatureRequest)
def remember_old_status(sender, instance, **kwargs):
    instance._old_status = None
    if instance.pk:
        instance._old_status = (
            FeatureRequest.objects.filter(pk=instance.pk)
            .values_list('status', flat=True)
            .first()
        )


@receiver(post_save, sender=FeatureRequest)
def notify_status_change(sender, instance, created, **kwargs):
    old = getattr(instance, '_old_status', None)
    if created or old is None or old == instance.status:
        return
    try:
        recipients = {}
        if instance.author_id:
            recipients[instance.author_id] = instance.author
        for voter in instance.votes.all():
            recipients[voter.pk] = voter
        text = f'{instance.title} moved to {instance.get_status_display()}'
        for user in recipients.values():
            _notify(user, 'status', text, feature_request=instance)
    except Exception:  # nunca deixar uma notificação estragar a gravação do pedido
        logger.exception('Falha ao criar notificações de mudança de estado')


@receiver(post_save, sender=FeatureRequestComment)
def notify_comment(sender, instance, created, **kwargs):
    if not created:
        return
    try:
        request_obj = instance.feature_request
        actor = instance.author
        title = request_obj.title

        done = set()

        # 1) Menções (@Nome): qualquer utilizador ativo, não só quem já participa
        candidates = CustomUser.objects.filter(is_active=True).exclude(pk=actor.pk)
        for user in _mentioned_users(instance.content, candidates):
            text = f'{actor.full_name} mentioned you on {title}: "{_snippet(instance.content)}"'
            if _notify(user, 'mention', text, feature_request=request_obj):
                done.add(user.pk)

        # 2) Comentário no pedido do próprio / resposta ao comentário de alguém
        targets = {}
        if request_obj.author_id and request_obj.author_id != actor.pk:
            targets[request_obj.author_id] = (request_obj.author, 'commented on')
        if instance.parent_id and instance.parent.author_id != actor.pk:
            targets[instance.parent.author_id] = (instance.parent.author, 'replied on')
        for user_id, (user, verb) in targets.items():
            if user_id in done:
                continue
            _notify(user, 'comment', f'{actor.full_name} {verb} {title}', feature_request=request_obj)
    except Exception:
        logger.exception('Falha ao criar notificações de comentário')


@receiver(post_save, sender=TeamMessage)
def notify_team_mention(sender, instance, created, **kwargs):
    if not created:
        return
    try:
        team = instance.team
        author = instance.author
        members = team.members.exclude(pk=author.pk)
        for user in _mentioned_users(instance.content, members):
            text = f'{author.full_name} mentioned you in {team.name}: "{_snippet(instance.content)}"'
            _notify(user, 'mention', text, team=team)
    except Exception:
        logger.exception('Falha ao criar notificações de menção na equipa')


@receiver(post_save, sender=TeamInvitation)
def notify_team_invitation(sender, instance, created, **kwargs):
    # P12: o convite para entrar numa equipa também aparece nas notificações
    if not created:
        return
    try:
        inviter = instance.invited_by.full_name if instance.invited_by else 'Someone'
        _notify(instance.invited_user, 'invite', f'{inviter} invited you to join {instance.team.name}', team=instance.team)
    except Exception:
        logger.exception('Falha ao criar notificação de convite de equipa')


# --------------------------------------------------------------------------
# API
# --------------------------------------------------------------------------
class NotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Notification
        fields = ['id', 'kind', 'text', 'is_read', 'created_at', 'feature_request', 'team']
        read_only_fields = fields


class NotificationPreferenceSerializer(serializers.ModelSerializer):
    class Meta:
        model = NotificationPreference
        fields = ['email_enabled', 'notify_mentions', 'notify_status', 'weekly_digest']


class NotificationViewSet(
    mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet
):
    """Cada utilizador só vê e altera as suas próprias notificações."""

    serializer_class = NotificationSerializer
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = None

    def get_queryset(self):
        return Notification.objects.filter(recipient=self.request.user)

    def list(self, request, *args, **kwargs):
        queryset = self.get_queryset()
        kind = request.query_params.get('kind')
        if kind in KINDS:
            queryset = queryset.filter(kind=kind)
        return Response(self.get_serializer(queryset[:100], many=True).data)

    @action(detail=True, methods=['post'])
    def read(self, request, pk=None):
        notification = self.get_object()
        if not notification.is_read:
            notification.is_read = True
            notification.save(update_fields=['is_read'])
        return Response(self.get_serializer(notification).data)

    @action(detail=False, methods=['post'], url_path='mark-all-read')
    def mark_all_read(self, request):
        updated = self.get_queryset().filter(is_read=False).update(is_read=True)
        return Response({'updated': updated})

    @action(detail=False, methods=['get'], url_path='unread-count')
    def unread_count(self, request):
        return Response({'count': self.get_queryset().filter(is_read=False).count()})


class NotificationPreferenceView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def _prefs(self, request):
        prefs, _ = NotificationPreference.objects.get_or_create(user=request.user)
        return prefs

    def get(self, request):
        return Response(NotificationPreferenceSerializer(self._prefs(request)).data)

    def patch(self, request):
        serializer = NotificationPreferenceSerializer(
            self._prefs(request), data=request.data, partial=True
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)
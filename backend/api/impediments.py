"""
P24 - Notificações: impedimentos (UC-SM-08).

Marcar um pedido como bloqueado cria um Impediment e avisa quem precisa de saber.
Nada do que já existe muda: as notificações usam o modelo Notification com
kind='blocker' e os alertas de cada utilizador ficam em AlertSettings.

  POST /api/impediments/                      marca um pedido como bloqueado
  POST /api/impediments/<id>/resolve/         dá o impedimento por resolvido
  GET/PATCH /api/notification-preferences/alerts/   alertas e integrações

Slack e Microsoft Teams recebem a mensagem por webhook. Os endereços ficam no
ficheiro .env (SLACK_WEBHOOK_URL e TEAMS_WEBHOOK_URL); sem eles, a notificação
continua a chegar à aplicação e ao email.
"""
import json
import logging
import os
import urllib.request

from django.conf import settings
from django.core.mail import send_mail
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import permissions, serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import (
    AlertSettings,
    CustomUser,
    FeatureRequest,
    FeatureRequestActivity,
    Impediment,
    Notification,
    NotificationPreference,
)
from .views import is_team_or_admin

logger = logging.getLogger(__name__)

BLOCKER_KIND = 'blocker'
BLOCKABLE_STATUSES = ['approved', 'planned', 'in_progress']
WATCHER_ROLES = ('product_owner', 'scrum_master')
WEBHOOK_TIMEOUT = 3


class CanReportImpediment(permissions.BasePermission):
    """Developers, Product Owners, Scrum Masters e administradores."""

    def has_permission(self, request, view):
        return is_team_or_admin(request.user)


# --------------------------------------------------------------------------
# Alertas e integrações do utilizador
# --------------------------------------------------------------------------
class AlertSettingsSerializer(serializers.Serializer):
    notify_impediments = serializers.BooleanField(required=False)
    inapp_enabled = serializers.BooleanField(required=False)
    email_enabled = serializers.BooleanField(required=False)
    slack_connected = serializers.BooleanField(required=False)
    slack_channel = serializers.CharField(max_length=80, allow_blank=True, required=False)
    teams_connected = serializers.BooleanField(required=False)


ALERT_FIELDS = ('notify_impediments', 'inapp_enabled', 'slack_connected', 'slack_channel', 'teams_connected')


def _alert_data(user):
    alerts, _ = AlertSettings.objects.get_or_create(user=user)
    prefs, _ = NotificationPreference.objects.get_or_create(user=user)
    data = {name: getattr(alerts, name) for name in ALERT_FIELDS}
    data['email_enabled'] = prefs.email_enabled
    return data


class AlertSettingsView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        return Response(_alert_data(request.user))

    def patch(self, request):
        serializer = AlertSettingsSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        alerts, _ = AlertSettings.objects.get_or_create(user=request.user)
        for name in ALERT_FIELDS:
            if name in data:
                setattr(alerts, name, data[name])
        alerts.save()
        if 'email_enabled' in data:
            prefs, _ = NotificationPreference.objects.get_or_create(user=request.user)
            prefs.email_enabled = data['email_enabled']
            prefs.save(update_fields=['email_enabled'])
        return Response(_alert_data(request.user))


# --------------------------------------------------------------------------
# Envio
# --------------------------------------------------------------------------
def _post_webhook(env_name, text):
    """Devolve True se enviou, False se não há webhook configurado ou falhou."""
    url = os.environ.get(env_name)
    if not url:
        return False
    try:
        request = urllib.request.Request(
            url,
            data=json.dumps({'text': text}).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
        )
        urllib.request.urlopen(request, timeout=WEBHOOK_TIMEOUT).close()
        return True
    except Exception:
        logger.exception('Falha ao enviar para %s', env_name)
        return False


def _recipients(feature):
    """Equipa atribuída, autor do pedido e quem planeia (PO e Scrum Master)."""
    ids = set()
    if feature.assigned_team_id:
        ids |= set(feature.assigned_team.members.values_list('pk', flat=True))
    if feature.author_id:
        ids.add(feature.author_id)
    return CustomUser.objects.filter(is_active=True).filter(Q(pk__in=ids) | Q(role__in=WATCHER_ROLES))


def notify_blocker(feature, actor):
    """Cria as notificações e envia email, Slack e Teams. Devolve o resumo para mostrar."""
    text = f'{feature.title} was marked Blocked by {actor.full_name}'[:255]
    link = f'{settings.FRONTEND_URL}/#notifications-impediments'
    emails = 0
    channels, teams = set(), False

    for user in _recipients(feature):
        alerts, _ = AlertSettings.objects.get_or_create(user=user)
        if not alerts.notify_impediments:
            continue
        if alerts.inapp_enabled:
            Notification.objects.create(
                recipient=user, kind=BLOCKER_KIND, text=text,
                feature_request=feature, team=feature.assigned_team,
            )
        prefs = NotificationPreference.objects.filter(user=user).first()
        if (prefs is None or prefs.email_enabled) and user.email:
            sent = send_mail(
                subject=f'Roadly - impediment: {feature.title}',
                message=f'{text}.\n\nOpen the impediment:\n{link}\n',
                from_email='Roadly <no-reply@roadly.local>',
                recipient_list=[user.email],
                fail_silently=True,
            )
            emails += sent
        if alerts.slack_connected and alerts.slack_channel:
            channels.add(alerts.slack_channel)
        if alerts.teams_connected:
            teams = True

    message = f'{text}. {link}'
    lines, problems = [], []
    for channel in sorted(channels):
        if _post_webhook('SLACK_WEBHOOK_URL', f'{channel}: {message}'):
            lines.append(f'Sent to Slack {channel}.')
        else:
            problems.append('Slack is connected, but the server could not send the message.')
    if teams:
        if _post_webhook('TEAMS_WEBHOOK_URL', message):
            lines.append('Sent to Microsoft Teams.')
        else:
            problems.append('Microsoft Teams is connected, but the server could not send the message.')
    if emails:
        lines.append('Email sent.')
    lines += sorted(set(problems))
    return ' '.join(lines) or 'Shown in the app only.'


# --------------------------------------------------------------------------
# API
# --------------------------------------------------------------------------
def _open_impediment(feature):
    return feature.impediments.filter(resolved_at__isnull=True).first()


class ImpedimentCreateView(APIView):
    """POST {"feature_request": id}. Sem id, escolhe o pedido ativo mais recente que ainda não está bloqueado."""
    permission_classes = [CanReportImpediment]

    def post(self, request):
        feature_id = request.data.get('feature_request')
        if feature_id in (None, ''):
            feature = (
                FeatureRequest.objects.filter(status__in=BLOCKABLE_STATUSES)
                .exclude(pk__in=Impediment.objects.filter(resolved_at__isnull=True).values('feature_request_id'))
                .order_by('-created_at', '-id')
                .first()
            )
            if feature is None:
                return Response(
                    {'detail': 'There is no active request left to mark as blocked.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        else:
            try:
                feature = get_object_or_404(FeatureRequest, pk=int(feature_id))
            except (TypeError, ValueError):
                return Response({'feature_request': ['Invalid request id.']}, status=status.HTTP_400_BAD_REQUEST)
            if _open_impediment(feature):
                return Response(
                    {'detail': 'This request is already marked as blocked.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        impediment = Impediment.objects.create(feature_request=feature, reported_by=request.user)
        FeatureRequestActivity.objects.create(
            feature_request=feature, actor=request.user,
            description=f'Marked as Blocked by {request.user.full_name}',
        )
        delivery = notify_blocker(feature, request.user)
        return Response(
            {
                'id': impediment.id,
                'feature_request': feature.id,
                'title': feature.title,
                'delivery': delivery,
            },
            status=status.HTTP_201_CREATED,
        )


class ImpedimentResolveView(APIView):
    permission_classes = [CanReportImpediment]

    def post(self, request, pk):
        impediment = get_object_or_404(Impediment, pk=pk)
        if impediment.resolved_at is None:
            impediment.resolved_at = timezone.now()
            impediment.save(update_fields=['resolved_at'])
            FeatureRequestActivity.objects.create(
                feature_request=impediment.feature_request, actor=request.user,
                description=f'Unblocked by {request.user.full_name}',
            )
        return Response({'id': impediment.id, 'resolved_at': impediment.resolved_at})

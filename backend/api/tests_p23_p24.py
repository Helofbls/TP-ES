"""
Testes do P23 (workspaces) e do P24 (impedimentos).
Correr com: python manage.py test api
"""
from unittest import mock

from django.contrib.auth import get_user_model
from django.core import mail
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from .models import (
    AlertSettings,
    FeatureRequest,
    Impediment,
    Notification,
    NotificationPreference,
    Sprint,
    Team,
    UserStory,
    WorkspaceSettings,
)

User = get_user_model()


def make_user(email, name, role='customer', **extra):
    return User.objects.create_user(email=email, full_name=name, password=None, role=role, **extra)


def client_for(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


class WorkspaceTests(TestCase):
    def setUp(self):
        self.admin = make_user('admin@test.pt', 'Maria Santos', 'product_owner', is_staff=True)
        self.dev = make_user('dev@test.pt', 'Diogo Ferreira', 'developer')
        self.ines = make_user('ines@test.pt', 'Inês Tavares', 'developer')
        self.team = Team.objects.create(name='Team A - Web', created_by=self.admin)
        self.team.members.add(self.admin, self.dev)

    def test_only_administrators_can_manage_workspaces(self):
        self.assertEqual(client_for(self.dev).get('/api/workspaces/').status_code, 403)
        self.assertEqual(client_for(self.dev).post('/api/workspaces/', {'name': 'X'}, format='json').status_code, 403)
        self.assertEqual(APIClient().get('/api/workspaces/').status_code, 401)

    def test_list_shows_members_backlog_items_and_status(self):
        feature = FeatureRequest.objects.create(
            title='Dark mode', description='d', author=self.dev, assigned_team=self.team
        )
        UserStory.objects.create(feature_request=feature, role='user', goal='switch theme')
        UserStory.objects.create(feature_request=feature, role='user', goal='remember theme')
        old = Team.objects.create(name='Pilot 2025')
        WorkspaceSettings.objects.create(team=old, is_archived=True)

        response = client_for(self.admin).get('/api/workspaces/')

        self.assertEqual(response.status_code, 200)
        names = [w['name'] for w in response.data]
        self.assertEqual(names, ['Team A - Web', 'Pilot 2025'])  # arquivados no fim
        first = response.data[0]
        self.assertEqual(first['members_count'], 2)
        self.assertEqual(first['backlog_items'], 2)
        self.assertFalse(first['is_archived'])
        self.assertTrue(response.data[1]['is_archived'])

    def test_create_adds_members_settings_and_notifies_them(self):
        response = client_for(self.admin).post(
            '/api/workspaces/',
            {
                'name': 'Team B - Mobile', 'description': 'Apps', 'sprint_length_weeks': 3,
                'estimation': 'hours', 'members': [self.dev.id, self.ines.id],
            },
            format='json',
        )

        self.assertEqual(response.status_code, 201)
        team = Team.objects.get(name='Team B - Mobile')
        self.assertEqual(team.created_by, self.admin)
        self.assertEqual(set(team.members.all()), {self.admin, self.dev, self.ines})  # quem cria também entra
        self.assertEqual(team.workspace_settings.sprint_length_weeks, 3)
        self.assertEqual(team.workspace_settings.estimation, 'hours')
        self.assertEqual(response.data['members_count'], 3)
        self.assertTrue(Notification.objects.filter(recipient=self.ines, team=team).exists())
        self.assertFalse(Notification.objects.filter(recipient=self.admin, team=team).exists())

    def test_create_rejects_duplicate_name_ignoring_case(self):
        response = client_for(self.admin).post('/api/workspaces/', {'name': 'team a - web'}, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertIn('name', response.data)

    def test_create_requires_a_name_and_known_members(self):
        client = client_for(self.admin)
        self.assertEqual(client.post('/api/workspaces/', {'name': '  '}, format='json').status_code, 400)
        response = client.post('/api/workspaces/', {'name': 'Z', 'members': [9999]}, format='json')
        self.assertEqual(response.status_code, 400)
        self.assertFalse(Team.objects.filter(name='Z').exists())

    def test_archive_keeps_history_and_restore_brings_it_back(self):
        feature = FeatureRequest.objects.create(
            title='Dark mode', description='d', author=self.dev, assigned_team=self.team
        )
        UserStory.objects.create(feature_request=feature, role='user', goal='switch theme')
        Sprint.objects.create(team=self.team, name='Sprint 1', start_date='2026-12-01', end_date='2026-12-14')
        client = client_for(self.admin)

        archived = client.post(f'/api/workspaces/{self.team.id}/archive/')
        self.assertEqual(archived.status_code, 200)
        self.assertTrue(archived.data['is_archived'])
        self.assertEqual(archived.data['backlog_items'], 1)  # histórico e métricas mantêm-se
        self.assertEqual(self.team.sprints.count(), 1)
        self.assertTrue(Team.objects.filter(pk=self.team.pk).exists())

        restored = client.post(f'/api/workspaces/{self.team.id}/restore/')
        self.assertFalse(restored.data['is_archived'])

    def test_archive_unknown_workspace_is_404(self):
        self.assertEqual(client_for(self.admin).post('/api/workspaces/9999/archive/').status_code, 404)


class AlertSettingsTests(TestCase):
    def setUp(self):
        self.user = make_user('rui@test.pt', 'Rui Pereira', 'developer')

    def test_defaults_and_partial_update(self):
        client = client_for(self.user)
        data = client.get('/api/notification-preferences/alerts/').data
        self.assertEqual(
            data,
            {
                'notify_impediments': True, 'inapp_enabled': True, 'email_enabled': True,
                'slack_connected': False, 'slack_channel': '', 'teams_connected': False,
            },
        )

        response = client.patch(
            '/api/notification-preferences/alerts/',
            {'slack_connected': True, 'slack_channel': '#team-a-blockers', 'email_enabled': False},
            format='json',
        )

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data['slack_connected'])
        self.assertEqual(response.data['slack_channel'], '#team-a-blockers')
        self.assertTrue(response.data['inapp_enabled'])  # o que não se enviou não muda
        self.assertFalse(NotificationPreference.objects.get(user=self.user).email_enabled)
        self.assertTrue(AlertSettings.objects.get(user=self.user).slack_connected)

    def test_requires_login(self):
        self.assertEqual(APIClient().get('/api/notification-preferences/alerts/').status_code, 401)


@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend')
class ImpedimentTests(TestCase):
    def setUp(self):
        self.po = make_user('po@test.pt', 'Maria Santos', 'product_owner')
        self.dev = make_user('dev@test.pt', 'Diogo Ferreira', 'developer')
        self.ines = make_user('ines@test.pt', 'Inês Tavares', 'developer')
        self.customer = make_user('cu@test.pt', 'Rui Pereira', 'customer')
        self.outsider = make_user('out@test.pt', 'Paula Outra', 'developer')
        self.team = Team.objects.create(name='Team A', created_by=self.po)
        self.team.members.add(self.dev, self.ines)
        self.feature = FeatureRequest.objects.create(
            title='Export reports to PDF', description='d', author=self.customer,
            status='in_progress', assigned_team=self.team,
        )

    def block(self, user=None, **body):
        return client_for(user or self.dev).post('/api/impediments/', body, format='json')

    def test_customers_cannot_report_impediments(self):
        self.assertEqual(self.block(self.customer, feature_request=self.feature.id).status_code, 403)

    def test_blocking_notifies_team_author_and_planners_only(self):
        response = self.block(feature_request=self.feature.id)

        self.assertEqual(response.status_code, 201)
        self.assertEqual(Impediment.objects.filter(feature_request=self.feature, resolved_at=None).count(), 1)
        notified = set(
            Notification.objects.filter(kind='blocker').values_list('recipient__email', flat=True)
        )
        self.assertEqual(notified, {'dev@test.pt', 'ines@test.pt', 'cu@test.pt', 'po@test.pt'})
        note = Notification.objects.get(kind='blocker', recipient=self.ines)
        self.assertEqual(note.text, 'Export reports to PDF was marked Blocked by Diogo Ferreira')
        self.assertEqual(note.feature_request, self.feature)
        self.assertEqual(note.team, self.team)
        self.assertTrue(self.feature.activities.filter(description__startswith='Marked as Blocked').exists())

    def test_blocker_counts_in_the_unread_counter(self):
        self.block(feature_request=self.feature.id)
        response = client_for(self.ines).get('/api/notifications/unread-count/')
        self.assertEqual(response.data['count'], 1)
        listed = client_for(self.ines).get('/api/notifications/?kind=blocker').data
        self.assertEqual(len(listed), 1)

    def test_alert_settings_decide_what_each_person_receives(self):
        AlertSettings.objects.create(user=self.ines, notify_impediments=False)
        AlertSettings.objects.create(user=self.po, inapp_enabled=False)
        NotificationPreference.objects.create(user=self.customer, email_enabled=False)

        self.block(feature_request=self.feature.id)

        self.assertFalse(Notification.objects.filter(recipient=self.ines).exists())
        self.assertFalse(Notification.objects.filter(recipient=self.po).exists())  # sem sino
        self.assertTrue(Notification.objects.filter(recipient=self.customer).exists())
        recipients = [m.to[0] for m in mail.outbox]
        self.assertIn('po@test.pt', recipients)  # o PO só desligou o sino
        self.assertNotIn('ines@test.pt', recipients)
        self.assertNotIn('cu@test.pt', recipients)  # email desligado

    def test_delivery_summary_names_each_channel(self):
        AlertSettings.objects.create(user=self.dev, slack_connected=True, slack_channel='#team-a-blockers')
        AlertSettings.objects.create(user=self.ines, teams_connected=True)

        with mock.patch.dict('os.environ', {'SLACK_WEBHOOK_URL': 'https://x.test/s', 'TEAMS_WEBHOOK_URL': 'https://x.test/t'}):
            with mock.patch('api.impediments.urllib.request.urlopen') as opened:
                response = self.block(feature_request=self.feature.id)

        self.assertEqual(opened.call_count, 2)
        self.assertEqual(
            response.data['delivery'], 'Sent to Slack #team-a-blockers. Sent to Microsoft Teams. Email sent.'
        )

    def test_missing_webhook_is_reported_not_hidden(self):
        AlertSettings.objects.create(user=self.dev, slack_connected=True, slack_channel='#blockers')
        with mock.patch.dict('os.environ', {}, clear=False):
            import os
            os.environ.pop('SLACK_WEBHOOK_URL', None)
            response = self.block(feature_request=self.feature.id)
        self.assertIn('Slack is connected, but the server could not send', response.data['delivery'])

    def test_app_only_when_nothing_else_is_on(self):
        for user in (self.dev, self.ines, self.customer, self.po):
            NotificationPreference.objects.create(user=user, email_enabled=False)
        response = self.block(feature_request=self.feature.id)
        self.assertEqual(response.data['delivery'], 'Shown in the app only.')

    def test_same_request_cannot_be_blocked_twice_until_resolved(self):
        first = self.block(feature_request=self.feature.id)
        self.assertEqual(self.block(feature_request=self.feature.id).status_code, 400)

        resolved = client_for(self.dev).post(f"/api/impediments/{first.data['id']}/resolve/")
        self.assertEqual(resolved.status_code, 200)
        self.assertIsNotNone(Impediment.objects.get(pk=first.data['id']).resolved_at)
        self.assertEqual(self.block(feature_request=self.feature.id).status_code, 201)

    def test_without_an_id_it_picks_the_latest_active_unblocked_request(self):
        other = FeatureRequest.objects.create(
            title='Slack integration', description='d', author=self.customer, status='planned'
        )
        FeatureRequest.objects.create(title='Old idea', description='d', author=self.customer, status='new')

        first = self.block()
        second = self.block()

        self.assertEqual(first.data['feature_request'], other.id)
        self.assertEqual(second.data['feature_request'], self.feature.id)
        self.assertEqual(self.block().status_code, 400)  # já não sobra nenhum ativo por bloquear

    def test_unknown_request_is_404_and_bad_id_is_400(self):
        self.assertEqual(self.block(feature_request=9999).status_code, 404)
        self.assertEqual(self.block(feature_request='abc').status_code, 400)

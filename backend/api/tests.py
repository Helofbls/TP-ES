"""
Testes completos da API:
- P13 (notificações), P14 (priorização), P15 (roadmap), P16 (releases e milestones)
- Autenticação, Feature Requests, Reset Password, Team Workspace, Roadmap, User Stories e Sprints
Correr com: python manage.py test api
"""
import shutil
import tempfile
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.contrib.auth.tokens import default_token_generator
from django.core import mail
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from .models import (
    AcceptanceCriterion,
    CustomUser,
    FeatureEstimate,
    FeatureRequest,
    FeatureRequestActivity,
    FeatureRequestComment,
    Milestone,
    Notification,
    NotificationPreference,
    PriorityRank,
    Release,
    Sprint,
    Team,
    TeamInvitation,
    TeamMessage,
    UserStory,
)

User = get_user_model()


def make_user(email, name, role='customer'):
    return User.objects.create_user(email=email, full_name=name, password=None, role=role)


def client_for(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


class PlanningTestCase(TestCase):
    def setUp(self):
        self.po = make_user('po@test.pt', 'Maria Santos', 'product_owner')
        self.sm = make_user('sm@test.pt', 'Sara Matos', 'scrum_master')
        self.dev = make_user('dev@test.pt', 'Diogo Ferreira', 'developer')
        self.ines = make_user('ines@test.pt', 'Inês Tavares', 'developer')
        self.customer = make_user('cu@test.pt', 'Rui Pereira', 'customer')
        self.today = timezone.localdate()

    def feature(self, title='Dark mode', author=None, **extra):
        return FeatureRequest.objects.create(
            title=title, description='desc', author=author or self.customer, **extra
        )


# --------------------------------------------------------------------------
# P16 - releases e milestones
# --------------------------------------------------------------------------
class ReleaseAndMilestoneTests(PlanningTestCase):
    def test_po_creates_release_with_features(self):
        feature = self.feature(status='approved')
        response = client_for(self.po).post(
            '/api/releases/',
            {
                'name': 'Spring',
                'version': '1.2.0',
                'planned_date': str(self.today + timedelta(days=10)),
                'features': [feature.id],
            },
            format='json',
        )
        self.assertEqual(response.status_code, 201)
        release = Release.objects.get()
        self.assertEqual(release.created_by, self.po)
        self.assertEqual(list(release.features.all()), [feature])

    def test_past_date_is_rejected(self):
        response = client_for(self.po).post(
            '/api/releases/',
            {'name': 'Old', 'version': '0.1', 'planned_date': str(self.today - timedelta(days=1))},
            format='json',
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn('planned_date', response.json())
        self.assertEqual(Release.objects.count(), 0)

    def test_required_fields(self):
        response = client_for(self.po).post('/api/releases/', {}, format='json')
        self.assertEqual(response.status_code, 400)
        for field in ('name', 'version', 'planned_date'):
            self.assertIn(field, response.json())

    def test_customer_can_read_but_not_create(self):
        client = client_for(self.customer)
        self.assertEqual(client.get('/api/releases/').status_code, 200)
        response = client.post(
            '/api/releases/',
            {'name': 'X', 'version': '1', 'planned_date': str(self.today)},
            format='json',
        )
        self.assertEqual(response.status_code, 403)

    def test_anonymous_is_rejected(self):
        self.assertIn(APIClient().get('/api/releases/').status_code, (401, 403))

    def test_milestone_on_a_weekend_is_allowed(self):
        saturday = self.today + timedelta(days=(5 - self.today.weekday()) % 7 or 7)
        response = client_for(self.po).post(
            '/api/milestones/',
            {'title': 'Beta', 'target_date': str(saturday)},
            format='json',
        )
        self.assertEqual(response.status_code, 201)

# --------------------------------------------------------------------------
# P13 - notificações
# --------------------------------------------------------------------------
class NotificationSignalTests(PlanningTestCase):
    def texts(self, user, kind=None):
        qs = user.notifications.all()
        if kind:
            qs = qs.filter(kind=kind)
        return [n.text for n in qs.order_by('id')]

    def test_comment_notifies_the_request_author(self):
        feature = self.feature(author=self.po)
        FeatureRequestComment.objects.create(feature_request=feature, author=self.dev, content='Looks good')
        self.assertEqual(self.texts(self.po, 'comment'), ['Diogo Ferreira commented on Dark mode'])
        self.assertEqual(self.dev.notifications.count(), 0)

    def test_own_comment_does_not_notify_yourself(self):
        feature = self.feature(author=self.po)
        FeatureRequestComment.objects.create(feature_request=feature, author=self.po, content='note')
        self.assertEqual(self.po.notifications.count(), 0)

    def test_reply_notifies_the_parent_author(self):
        feature = self.feature(author=self.customer)
        parent = FeatureRequestComment.objects.create(feature_request=feature, author=self.dev, content='?')
        FeatureRequestComment.objects.create(
            feature_request=feature, author=self.po, content='yes', parent=parent
        )
        self.assertEqual(self.texts(self.dev, 'comment'), ['Maria Santos replied on Dark mode'])

    def test_mention_beats_plain_comment_and_notifies_non_participants(self):
        feature = self.feature(author=self.po)
        FeatureRequestComment.objects.create(
            feature_request=feature, author=self.dev, content='@Maria can you check? @Inês too'
        )
        self.assertEqual(self.po.notifications.count(), 1)
        self.assertEqual(self.po.notifications.get().kind, 'mention')
        self.assertEqual(self.ines.notifications.get().kind, 'mention')
        self.assertEqual(self.dev.notifications.count(), 0)

    def test_mentions_ignore_accents_and_case(self):
        team = Team.objects.create(name='Team A')
        team.members.set([self.dev, self.ines])
        TeamMessage.objects.create(team=team, author=self.dev, content='@ines are charts in scope?')
        notification = self.ines.notifications.get()
        self.assertEqual(notification.kind, 'mention')
        self.assertEqual(notification.team, team)

    def test_mention_preference_is_respected(self):
        team = Team.objects.create(name='Team A')
        team.members.set([self.dev, self.ines])
        NotificationPreference.objects.create(user=self.ines, notify_mentions=False)
        TeamMessage.objects.create(team=team, author=self.dev, content='@Inês hello')
        self.assertEqual(self.ines.notifications.count(), 0)

    def test_status_change_notifies_author_and_voters_once(self):
        feature = self.feature(author=self.customer)
        feature.votes.add(self.ines)
        feature.status = 'in_progress'
        feature.save()
        self.assertEqual(self.texts(self.customer, 'status'), ['Dark mode moved to In progress'])
        self.assertEqual(self.texts(self.ines, 'status'), ['Dark mode moved to In progress'])

        feature.save()  # sem mudança de estado
        self.assertEqual(self.customer.notifications.count(), 1)

    def test_new_request_does_not_notify(self):
        self.feature()
        self.assertEqual(Notification.objects.count(), 0)

    def test_status_preference_is_respected(self):
        feature = self.feature(author=self.customer)
        NotificationPreference.objects.create(user=self.customer, notify_status=False)
        feature.status = 'approved'
        feature.save()
        self.assertEqual(self.customer.notifications.count(), 0)


class NotificationApiTests(PlanningTestCase):
    def setUp(self):
        super().setUp()
        self.feature_obj = self.feature(author=self.po)
        self.n1 = Notification.objects.create(
            recipient=self.po, kind='mention', text='one', feature_request=self.feature_obj
        )
        self.n2 = Notification.objects.create(recipient=self.po, kind='status', text='two')
        self.other = Notification.objects.create(recipient=self.dev, kind='comment', text='not yours')
        self.client = client_for(self.po)

    def test_list_only_returns_my_notifications(self):
        data = self.client.get('/api/notifications/').json()
        self.assertEqual({n['text'] for n in data}, {'one', 'two'})

    def test_filter_by_kind(self):
        data = self.client.get('/api/notifications/?kind=status').json()
        self.assertEqual([n['text'] for n in data], ['two'])

    def test_unread_count_and_mark_read(self):
        self.assertEqual(self.client.get('/api/notifications/unread-count/').json(), {'count': 2})
        response = self.client.post(f'/api/notifications/{self.n1.id}/read/')
        self.assertTrue(response.json()['is_read'])
        self.assertEqual(self.client.get('/api/notifications/unread-count/').json(), {'count': 1})

    def test_mark_all_read(self):
        response = self.client.post('/api/notifications/mark-all-read/')
        self.assertEqual(response.json(), {'updated': 2})
        self.assertEqual(self.client.get('/api/notifications/unread-count/').json(), {'count': 0})
        self.other.refresh_from_db()
        self.assertFalse(self.other.is_read)  # as dos outros ficam como estavam

    def test_cannot_touch_someone_elses_notification(self):
        self.assertEqual(self.client.post(f'/api/notifications/{self.other.id}/read/').status_code, 404)

    def test_preferences_defaults_and_update(self):
        self.assertEqual(
            self.client.get('/api/notification-preferences/').json(),
            {'email_enabled': True, 'notify_mentions': True, 'notify_status': True, 'weekly_digest': False},
        )
        response = self.client.patch('/api/notification-preferences/', {'weekly_digest': True}, format='json')
        self.assertTrue(response.json()['weekly_digest'])
        self.assertTrue(NotificationPreference.objects.get(user=self.po).weekly_digest)

    def test_anonymous_is_rejected(self):
        self.assertIn(APIClient().get('/api/notifications/').status_code, (401, 403))


# --------------------------------------------------------------------------
# P14 - priorização
# --------------------------------------------------------------------------
class PrioritizationTests(PlanningTestCase):
    def setUp(self):
        super().setUp()
        self.a = self.feature('A')
        self.b = self.feature('B')
        self.c = self.feature('C')
        for index, feature in enumerate((self.a, self.b, self.c)):
            for n in range(3 - index):
                feature.votes.add(make_user(f'v{index}{n}@test.pt', 'Voter'))

    def estimate(self, feature, impact, points, user=None):
        return client_for(user or self.dev).put(
            f'/api/prioritization/{feature.id}/estimate/',
            {'impact': impact, 'story_points': points},
            format='json',
        )

    def titles(self, response):
        return [i['title'] for i in response.json()['items']]

    def test_default_order_is_by_votes(self):
        response = client_for(self.po).get('/api/prioritization/')
        self.assertEqual(self.titles(response), ['A', 'B', 'C'])

    def test_completed_requests_are_left_out(self):
        self.c.status = 'completed'
        self.c.save()
        self.assertEqual(self.titles(client_for(self.po).get('/api/prioritization/')), ['A', 'B'])

    def test_po_saves_a_new_order(self):
        response = client_for(self.po).put(
            '/api/prioritization/order/', {'order': [self.c.id, self.a.id, self.b.id]}, format='json'
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.titles(response), ['C', 'A', 'B'])
        self.assertEqual(PriorityRank.objects.get(feature_request=self.c).position, 1)
        self.assertEqual(self.titles(client_for(self.po).get('/api/prioritization/')), ['C', 'A', 'B'])

    def test_only_planners_can_reorder(self):
        for user in (self.dev, self.customer):
            response = client_for(user).put(
                '/api/prioritization/order/', {'order': [self.a.id]}, format='json'
            )
            self.assertEqual(response.status_code, 403)
        self.assertEqual(PriorityRank.objects.count(), 0)

    def test_invalid_orders_are_rejected(self):
        client = client_for(self.po)
        self.assertEqual(client.put('/api/prioritization/order/', {'order': [9999]}, format='json').status_code, 400)
        self.assertEqual(
            client.put('/api/prioritization/order/', {'order': [self.a.id, self.a.id]}, format='json').status_code, 400
        )
        self.assertEqual(client.put('/api/prioritization/order/', {'order': []}, format='json').status_code, 400)

    def test_estimate_computes_roi(self):
        response = self.estimate(self.a, 'high', 8)
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body['roi'], 3.8)  # 30 / 8
        self.assertEqual(body['estimated_by'], 'Diogo Ferreira')
        self.assertEqual(self.estimate(self.b, 'low', 2).json()['roi'], 5.0)  # 10 / 2

    def test_estimate_is_updated_not_duplicated(self):
        self.estimate(self.a, 'high', 8)
        self.estimate(self.a, 'medium', 4)
        self.assertEqual(FeatureEstimate.objects.filter(feature_request=self.a).count(), 1)
        self.assertEqual(FeatureEstimate.objects.get(feature_request=self.a).story_points, 4)

    def test_estimate_validation_and_permissions(self):
        self.assertEqual(self.estimate(self.a, 'huge', 3).status_code, 400)
        self.assertEqual(self.estimate(self.a, 'high', 0).status_code, 400)
        self.assertEqual(self.estimate(self.a, 'high', 3, user=self.customer).status_code, 403)

    def test_ai_needs_enough_estimates(self):
        self.estimate(self.a, 'high', 8)
        data = client_for(self.po).get('/api/prioritization/ai-suggestion/').json()
        self.assertEqual(data, {'sufficient': False, 'estimated': 1, 'needed': 3})

    def test_ai_orders_by_roi_with_unestimated_last(self):
        d = self.feature('D')
        self.estimate(self.a, 'high', 8)    # 3.8
        self.estimate(self.b, 'high', 3)    # 10.0
        self.estimate(self.c, 'medium', 4)  # 5.0
        data = client_for(self.po).get('/api/prioritization/ai-suggestion/').json()
        self.assertTrue(data['sufficient'])
        self.assertEqual([s['title'] for s in data['suggestion']], ['B', 'C', 'A', 'D'])
        self.assertEqual(data['suggestion'][-1]['why'], 'Needs an estimate first.')
        self.assertEqual(d.title, 'D')


# --------------------------------------------------------------------------
# P15 - roadmap
# --------------------------------------------------------------------------
class RoadmapOverviewTests(PlanningTestCase):
    def test_empty_roadmap(self):
        data = client_for(self.po).get('/api/roadmap/').json()
        self.assertEqual(data['releases'], [])
        self.assertEqual(data['milestones'], [])
        self.assertEqual(data['default_velocity'], 30)

    def test_progress_and_cumulative_points(self):
        done = self.feature('Done', status='completed')
        estimated = self.feature('Estimated')
        FeatureEstimate.objects.create(feature_request=estimated, impact='high', story_points=8, estimated_by=self.dev)
        unestimated = self.feature('Unestimated')
        later = self.feature('Later')
        FeatureEstimate.objects.create(feature_request=later, impact='low', story_points=5, estimated_by=self.dev)

        first = Release.objects.create(
            name='R1',
            version='1.0',
            start_date=self.today,
            target_date=self.today + timedelta(days=20),
        )
        first.features.set([done, estimated, unestimated])
        second = Release.objects.create(
            name='R2',
            version='2.0',
            start_date=self.today + timedelta(days=20),
            target_date=self.today + timedelta(days=60),
        )
        second.features.set([later])

        data = client_for(self.po).get('/api/roadmap/').json()
        r1, r2 = data['releases']
        self.assertEqual((r1['name'], r2['name']), ('R1', 'R2'))
        self.assertEqual((r1['done_features'], r1['total_features'], r1['percent']), (1, 3, 33))
        self.assertEqual(r1['remaining_points'], 8 + 3)  # estimada + 3 pontos por defeito
        self.assertEqual(r1['unestimated_features'], 1)
        self.assertEqual(r2['remaining_points'], 5)
        self.assertEqual(r2['cumulative_remaining_points'], 16)  # acumula a release anterior
        self.assertEqual(r2['start_date'], r1['planned_date'])   # começa quando a anterior acaba

    def test_stories_in_sprints_drive_progress_and_projection(self):
        team = Team.objects.create(name='Team A')
        feature = self.feature('Planned', status='approved', assigned_team=team)
        sprint = Sprint.objects.create(
            team=team, name='Sprint 1', start_date=self.today, end_date=self.today + timedelta(days=13)
        )
        UserStory.objects.create(feature_request=feature, role='user', goal='a', status='done', sprint=sprint)
        UserStory.objects.create(feature_request=feature, role='user', goal='b', status='in_progress', sprint=sprint)
        release = Release.objects.create(
            name='R', version='1', start_date=self.today, target_date=self.today + timedelta(days=5)
        )
        release.features.set([feature])

        data = client_for(self.po).get('/api/roadmap/').json()['releases'][0]
        self.assertEqual((data['stories_done'], data['stories_total']), (1, 2))
        self.assertEqual(data['sprint_end'], str(sprint.end_date))
        self.assertEqual(data['remaining_points'], 0)  # já está numa sprint, não usa a estimativa

        # Story fora de sprint: volta a contar pelos pontos
        UserStory.objects.create(feature_request=feature, role='user', goal='c')
        data = client_for(self.po).get('/api/roadmap/').json()['releases'][0]
        self.assertEqual(data['remaining_points'], 3)
        self.assertIsNone(data['sprint_end'])

    def test_release_without_features_has_zero_progress(self):
        Release.objects.create(
            name='Empty',
            version='0',
            start_date=self.today,
            target_date=self.today + timedelta(days=5),
        )
        release = client_for(self.po).get('/api/roadmap/').json()['releases'][0]
        self.assertEqual((release['total_features'], release['percent']), (0, 0))

    def test_milestones_are_listed(self):
        feature = self.feature(status='completed')
        milestone = Milestone.objects.create(title='Beta', target_date=self.today + timedelta(days=30))
        milestone.features.set([feature])
        data = client_for(self.dev).get('/api/roadmap/').json()
        self.assertEqual(data['milestones'][0]['title'], 'Beta')
        self.assertEqual(data['milestones'][0]['done_features'], 1)

    def test_anonymous_is_rejected(self):
        self.assertIn(APIClient().get('/api/roadmap/').status_code, (401, 403))


# --------------------------------------------------------------------------
# Testes existentes da main (Auth, Requests, Teams, Roadmap, Stories, Sprints)
# --------------------------------------------------------------------------
class AuthAndFeatureRequestTests(APITestCase):

    def setUp(self):
        self.register_url = reverse('auth_register')
        self.login_url = reverse('auth_login')
        self.requests_url = reverse('featurerequest-list')
        self.users_url = reverse('customuser-list')

        self.customer = CustomUser.objects.create_user(
            email='cliente@roadly.com',
            full_name='Carla Matos',
            role='customer',
            password='PasswordForte123!'
        )
        self.other_customer = CustomUser.objects.create_user(
            email='outro@roadly.com',
            full_name='Rui Pereira',
            role='customer',
            password='PasswordForte123!'
        )
        self.po = CustomUser.objects.create_user(
            email='po@roadly.com',
            full_name='Maria Santos',
            role='product_owner',
            password='PasswordForte123!'
        )
        self.admin = CustomUser.objects.create_superuser(
            email='admin@roadly.com',
            full_name='Admin Roadly',
            password='PasswordAdmin123!'
        )

    # --- TESTES DE REGISTO ---

    def test_1_registo_com_sucesso(self):
        data = {
            "full_name": "Diogo Ferreira",
            "email": "diogo@roadly.com",
            "password": "PasswordSegura99!",
            "confirm_password": "PasswordSegura99!"
        }
        response = self.client.post(self.register_url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual(CustomUser.objects.count(), 5)
        created_user = CustomUser.objects.get(email="diogo@roadly.com")
        self.assertEqual(created_user.role, "customer")

    def test_2_bloquear_passwords_diferentes_ou_email_duplicado(self):
        # Passwords diferentes
        data_mismatch = {
            "full_name": "Diogo Ferreira",
            "email": "diogo@roadly.com",
            "password": "PasswordSegura99!",
            "confirm_password": "OutraPassword99!"
        }
        res_mismatch = self.client.post(self.register_url, data_mismatch, format='json')
        self.assertEqual(res_mismatch.status_code, status.HTTP_400_BAD_REQUEST)

        # Email já registado (cliente@roadly.com criado no setUp)
        data_duplicate = {
            "full_name": "Carla Matos",
            "email": "cliente@roadly.com",
            "password": "PasswordSegura99!",
            "confirm_password": "PasswordSegura99!"
        }
        res_duplicate = self.client.post(self.register_url, data_duplicate, format='json')
        self.assertEqual(res_duplicate.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('email', res_duplicate.data)

    def test_3_bloquear_password_fraca_e_nome_invalido(self):
        data = {
            "full_name": "123",
            "email": "teste@roadly.com",
            "password": "12345678",
            "confirm_password": "12345678"
        }
        response = self.client.post(self.register_url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('full_name', response.data)
        self.assertIn('password', response.data)

    # --- TESTES DE LOGIN ---

    def test_4_login_sucesso_retorna_token_e_dados_utilizador(self):
        data = {
            "email": "cliente@roadly.com",
            "password": "PasswordForte123!"
        }
        response = self.client.post(self.login_url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn('access', response.data)
        self.assertEqual(response.data['user']['role'], 'customer')
        self.assertFalse(response.data['user']['is_admin'])

    def test_5_login_bloqueado_se_conta_inativa(self):
        self.customer.is_active = False
        self.customer.save()

        data = {
            "email": "cliente@roadly.com",
            "password": "PasswordForte123!"
        }
        response = self.client.post(self.login_url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    # --- TESTES DE FEATURE REQUESTS (CRIAÇÃO E LISTAGEM) ---

    def test_6_bloquear_pedido_sem_login(self):
        data = {
            "title": "Exportar para PDF",
            "description": "Relatórios em PDF",
            "product_module": "reports",
            "category": "feature"
        }
        response = self.client.post(self.requests_url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_7_criar_pedido_autenticado_associa_autor_e_regista_activity(self):
        self.client.force_authenticate(user=self.customer)
        data = {
            "title": "Modo Escuro",
            "description": "Adicionar dark mode na interface.",
            "product_module": "dashboard",
            "category": "ui_ux"
        }
        response = self.client.post(self.requests_url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(FeatureRequest.objects.count(), 1)

        created = FeatureRequest.objects.get()
        self.assertEqual(created.author, self.customer)
        self.assertEqual(created.activities.count(), 1)
        self.assertIn("Carla Matos", created.activities.first().description)

    # --- TESTES DE ADMINISTRAÇÃO ---

    def test_8_apenas_administrador_acede_gestao_utilizadores(self):
        self.client.force_authenticate(user=self.customer)
        res_customer = self.client.get(self.users_url)
        self.assertEqual(res_customer.status_code, status.HTTP_403_FORBIDDEN)

        self.client.force_authenticate(user=self.admin)
        res_admin = self.client.get(self.users_url)
        self.assertEqual(res_admin.status_code, status.HTTP_200_OK)

    # --- TESTES DE DETALHE, PERMISSÕES E WORKFLOW ---

    def test_9_permissoes_edicao_vs_mudanca_de_estado(self):
        req = FeatureRequest.objects.create(
            title="Exportar CSV",
            description="Exportação simples",
            author=self.customer
        )
        detail_url = reverse('featurerequest-detail', args=[req.id])

        # 1. Outro customer não pode editar nem mudar estado -> 403
        self.client.force_authenticate(user=self.other_customer)
        res_other = self.client.patch(detail_url, {"title": "Hack"}, format='json')
        self.assertEqual(res_other.status_code, status.HTTP_403_FORBIDDEN)

        # 2. Autor (customer) pode editar o título, mas tentativa de mudar status é ignorada
        self.client.force_authenticate(user=self.customer)
        res_owner = self.client.patch(
            detail_url,
            {"title": "Exportar CSV e Excel", "status": "approved"},
            format='json'
        )
        self.assertEqual(res_owner.status_code, status.HTTP_200_OK)
        req.refresh_from_db()
        self.assertEqual(req.title, "Exportar CSV e Excel")
        self.assertEqual(req.status, "new")

        # 3. PO não pode editar o título, mas pode mudar o status e gera Activity
        self.client.force_authenticate(user=self.po)
        res_po_title = self.client.patch(detail_url, {"title": "Outro título"}, format='json')
        self.assertEqual(res_po_title.status_code, status.HTTP_403_FORBIDDEN)

        res_po_status = self.client.patch(detail_url, {"status": "under_review"}, format='json')
        self.assertEqual(res_po_status.status_code, status.HTTP_200_OK)
        req.refresh_from_db()
        self.assertEqual(req.status, "under_review")
        self.assertTrue(
            FeatureRequestActivity.objects.filter(
                feature_request=req,
                description__icontains="Under review"
            ).exists()
        )

    def test_10_votar_e_remover_voto(self):
        req = FeatureRequest.objects.create(
            title="Integração Slack",
            description="Notificações no Slack",
            author=self.customer
        )
        vote_url = reverse('featurerequest-vote', args=[req.id])
        self.client.force_authenticate(user=self.other_customer)

        res_add = self.client.post(vote_url)
        self.assertEqual(res_add.status_code, status.HTTP_200_OK)
        self.assertTrue(res_add.data['voted'])
        self.assertEqual(res_add.data['votes_count'], 1)

        res_remove = self.client.post(vote_url)
        self.assertEqual(res_remove.status_code, status.HTTP_200_OK)
        self.assertFalse(res_remove.data['voted'])
        self.assertEqual(res_remove.data['votes_count'], 0)

    # --- TESTES DE COMENTÁRIOS, SUBCOMENTÁRIOS, DELETE E MENÇÕES ---

    def test_11_comentarios_subcomentarios_e_permissoes_delete(self):
        req = FeatureRequest.objects.create(
            title="Filtros avançados",
            description="Filtrar por data",
            author=self.customer
        )
        comments_url = reverse('featurerequest-comments', args=[req.id])

        # Criar comentário principal como customer
        self.client.force_authenticate(user=self.customer)
        res_main = self.client.post(
            comments_url,
            {"content": "Isto dava muito jeito!"},
            format='json'
        )
        self.assertEqual(res_main.status_code, status.HTTP_201_CREATED)
        main_id = res_main.data['id']

        # Criar resposta (subcomentário) como PO
        self.client.force_authenticate(user=self.po)
        res_reply = self.client.post(
            comments_url,
            {"content": "@Carla Matos Vamos analisar.", "parent": main_id},
            format='json'
        )
        self.assertEqual(res_reply.status_code, status.HTTP_201_CREATED)
        reply_id = res_reply.data['id']

        # Responder a uma resposta mantém 1 nível (associa ao comentário pai)
        res_nested = self.client.post(
            comments_url,
            {"content": "Obrigado!", "parent": reply_id},
            format='json'
        )
        self.assertEqual(res_nested.status_code, status.HTTP_201_CREATED)
        self.assertEqual(res_nested.data['parent'], main_id)

        # GET devolve apenas comentários raiz com as respostas aninhadas
        res_list = self.client.get(comments_url)
        self.assertEqual(res_list.status_code, status.HTTP_200_OK)
        self.assertEqual(len(res_list.data), 1)
        self.assertEqual(len(res_list.data[0]['replies']), 2)

        # Outro utilizador não pode apagar o comentário da Carla -> 403
        delete_main_url = f"{comments_url}{main_id}/"
        self.client.force_authenticate(user=self.other_customer)
        res_forbidden = self.client.delete(delete_main_url)
        self.assertEqual(res_forbidden.status_code, status.HTTP_403_FORBIDDEN)

        # Admin pode apagar o comentário principal (e em cascata as respostas) -> 204
        self.client.force_authenticate(user=self.admin)
        res_admin_del = self.client.delete(delete_main_url)
        self.assertEqual(res_admin_del.status_code, status.HTTP_204_NO_CONTENT)
        self.assertEqual(FeatureRequestComment.objects.count(), 0)

    def test_12_endpoint_mentions_apenas_ativos_sem_expor_email(self):
        self.other_customer.is_active = False
        self.other_customer.save()

        mentions_url = reverse('customuser-mentions')
        self.client.force_authenticate(user=self.customer)
        res = self.client.get(mentions_url)

        self.assertEqual(res.status_code, status.HTTP_200_OK)
        names = [u['full_name'] for u in res.data]
        self.assertIn('Carla Matos', names)
        self.assertIn('Maria Santos', names)
        self.assertNotIn('Rui Pereira', names)
        for user_item in res.data:
            self.assertNotIn('email', user_item)


# --- Teste de Reset Password ---
class PasswordResetTests(APITestCase):

    def setUp(self):
        cache.clear()
        self.user = CustomUser.objects.create_user(
            email='cliente@roadly.com', full_name='Carla Matos', password='PasswordForte123!'
        )
        self.request_url = reverse('auth_password_reset')
        self.confirm_url = reverse('auth_password_reset_confirm')

    def test_pedido_com_email_existente_envia_email(self):
        response = self.client.post(self.request_url, {'email': 'cliente@roadly.com'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 1)

    def test_pedido_com_email_inexistente_responde_igual_sem_enviar(self):
        response = self.client.post(self.request_url, {'email': 'ninguem@roadly.com'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(mail.outbox), 0)

    def test_confirmar_com_token_invalido_falha(self):
        data = {'uid': 'abc', 'token': 'invalido', 'password': 'NovaPassword123!'}
        response = self.client.post(self.confirm_url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_confirmar_com_token_valido_altera_password_e_invalida_link(self):
        uid = urlsafe_base64_encode(force_bytes(self.user.pk))
        token = default_token_generator.make_token(self.user)
        data = {'uid': uid, 'token': token, 'password': 'NovaPassword123!'}

        response = self.client.post(self.confirm_url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password('NovaPassword123!'))

        # O mesmo link não pode ser reutilizado
        data['password'] = 'OutraPassword123!'
        response2 = self.client.post(self.confirm_url, data, format='json')
        self.assertEqual(response2.status_code, status.HTTP_400_BAD_REQUEST)

    def test_pedidos_em_excesso_sao_bloqueados(self):
        for _ in range(5):
            self.client.post(self.request_url, {'email': 'cliente@roadly.com'}, format='json')
        response = self.client.post(self.request_url, {'email': 'cliente@roadly.com'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_429_TOO_MANY_REQUESTS)


# P12
class TeamWorkspaceTests(APITestCase):

    def setUp(self):
        self.scrum_master = CustomUser.objects.create_user(
            email='sm@roadly.com', full_name='Sara Mendes', role='scrum_master', password='PasswordForte123!'
        )
        self.developer = CustomUser.objects.create_user(
            email='dev@roadly.com', full_name='Diogo Ferreira', role='developer', password='PasswordForte123!'
        )
        self.other_developer = CustomUser.objects.create_user(
            email='dev2@roadly.com', full_name='Ines Tavares', role='developer', password='PasswordForte123!'
        )
        self.customer = CustomUser.objects.create_user(
            email='cliente2@roadly.com', full_name='Carla Matos', role='customer', password='PasswordForte123!'
        )
        self.other_scrum_master = CustomUser.objects.create_user(
            email='sm2@roadly.com', full_name='Rui Pereira', role='scrum_master', password='PasswordForte123!'
        )
        self.list_url = reverse('team-list')

    def test_scrum_master_cria_equipa_e_fica_membro(self):
        self.client.force_authenticate(self.scrum_master)
        response = self.client.post(self.list_url, {'name': 'Team A'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertIn(self.scrum_master, Team.objects.get(name='Team A').members.all())

    def test_developer_nao_pode_criar_equipa(self):
        self.client.force_authenticate(self.developer)
        response = self.client.post(self.list_url, {'name': 'Team B'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_membro_ve_equipa_e_envia_mensagem(self):
        team = Team.objects.create(name='Team A')
        team.members.add(self.developer)
        self.client.force_authenticate(self.developer)

        response = self.client.get(self.list_url)
        self.assertEqual(len(response.data), 1)

        messages_url = reverse('team-messages', args=[team.id])
        response = self.client.post(messages_url, {'content': 'Olá equipa'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(len(self.client.get(messages_url).data), 1)

    def test_nao_membro_nao_ve_equipa(self):
        team = Team.objects.create(name='Team A')
        team.members.add(self.developer)
        self.client.force_authenticate(self.other_developer)
        response = self.client.get(reverse('team-detail', args=[team.id]))
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def _invite(self, team, email):
        team.members.add(self.scrum_master)
        self.client.force_authenticate(self.scrum_master)
        return self.client.post(reverse('team-invitations', args=[team.id]), {'email': email}, format='json')

    def test_convite_fica_pendente_ate_ser_aceite(self):
        team = Team.objects.create(name='Team A')
        team.members.add(self.scrum_master)

        response = self._invite(team, 'dev@roadly.com')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertNotIn(self.developer, team.members.all())

        self.client.force_authenticate(self.developer)
        invitation_id = response.data['id']
        response = self.client.post(reverse('team-invitation-accept', args=[invitation_id]))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn(self.developer, team.members.all())

    def test_convite_recusado_nao_entra_na_equipa(self):
        team = Team.objects.create(name='Team A')
        response = self._invite(team, 'dev@roadly.com')

        self.client.force_authenticate(self.developer)
        self.client.post(reverse('team-invitation-decline', args=[response.data['id']]))
        self.assertNotIn(self.developer, team.members.all())
        self.assertEqual(TeamInvitation.objects.get().status, 'declined')

    def test_cliente_nao_pode_ser_convidado(self):
        team = Team.objects.create(name='Team A')
        response = self._invite(team, 'cliente2@roadly.com')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_outra_pessoa_nao_pode_aceitar_convite_alheio(self):
        team = Team.objects.create(name='Team A')
        response = self._invite(team, 'dev@roadly.com')

        self.client.force_authenticate(self.other_developer)
        response = self.client.post(reverse('team-invitation-accept', args=[response.data['id']]))
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_ultimo_membro_nao_pode_sair(self):
        team = Team.objects.create(name='Team A')
        team.members.add(self.scrum_master)
        self.client.force_authenticate(self.scrum_master)
        url = reverse('team-remove-member', args=[team.id, self.scrum_master.id])
        response = self.client.delete(url)
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_developer_pode_sair_mas_nao_remover_outros(self):
        team = Team.objects.create(name='Team A')
        team.members.add(self.scrum_master, self.developer, self.other_developer)
        self.client.force_authenticate(self.developer)

        response = self.client.delete(reverse('team-remove-member', args=[team.id, self.other_developer.id]))
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

        response = self.client.delete(reverse('team-remove-member', args=[team.id, self.developer.id]))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertNotIn(self.developer, team.members.all())

    def test_scrum_master_fora_da_equipa_nao_a_ve(self):
        team = Team.objects.create(name='Team A')
        team.members.add(self.developer)
        self.client.force_authenticate(self.scrum_master)
        response = self.client.get(reverse('team-detail', args=[team.id]))
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_scrum_master_nao_remove_o_dono(self):
        team = Team.objects.create(name='Team A', created_by=self.scrum_master)
        team.members.add(self.scrum_master, self.other_scrum_master)
        self.client.force_authenticate(self.other_scrum_master)
        response = self.client.delete(reverse('team-remove-member', args=[team.id, self.scrum_master.id]))
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_dono_remove_outro_scrum_master(self):
        team = Team.objects.create(name='Team A', created_by=self.scrum_master)
        team.members.add(self.scrum_master, self.other_scrum_master)
        self.client.force_authenticate(self.scrum_master)
        response = self.client.delete(reverse('team-remove-member', args=[team.id, self.other_scrum_master.id]))
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_dono_nao_sai_sem_passar_a_posse(self):
        team = Team.objects.create(name='Team A', created_by=self.scrum_master)
        team.members.add(self.scrum_master, self.other_scrum_master, self.developer)
        self.client.force_authenticate(self.scrum_master)
        response = self.client.delete(reverse('team-remove-member', args=[team.id, self.scrum_master.id]))
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_dono_passa_a_posse_a_um_developer_e_depois_sai(self):
        team = Team.objects.create(name='Team A', created_by=self.scrum_master)
        team.members.add(self.scrum_master, self.developer)
        self.client.force_authenticate(self.scrum_master)

        response = self.client.post(
            reverse('team-transfer-ownership', args=[team.id]), {'user_id': self.developer.id}, format='json'
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        team.refresh_from_db()
        self.assertEqual(team.created_by, self.developer)

        response = self.client.delete(reverse('team-remove-member', args=[team.id, self.scrum_master.id]))
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_developer_dono_pode_convidar(self):
        team = Team.objects.create(name='Team A', created_by=self.developer)
        team.members.add(self.developer)
        self.client.force_authenticate(self.developer)
        response = self.client.post(
            reverse('team-invitations', args=[team.id]), {'email': 'dev2@roadly.com'}, format='json'
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

    def test_quem_nao_e_dono_nao_passa_a_posse(self):
        team = Team.objects.create(name='Team A', created_by=self.scrum_master)
        team.members.add(self.scrum_master, self.other_scrum_master)
        self.client.force_authenticate(self.other_scrum_master)
        response = self.client.post(
            reverse('team-transfer-ownership', args=[team.id]), {'user_id': self.other_scrum_master.id}, format='json'
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)


# Os testes guardam os ficheiros numa pasta temporária, que é apagada no fim
TEST_MEDIA_ROOT = tempfile.mkdtemp()


@override_settings(MEDIA_ROOT=TEST_MEDIA_ROOT)
class TeamFilesAndActivityTests(APITestCase):

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(TEST_MEDIA_ROOT, ignore_errors=True)
        super().tearDownClass()

    def setUp(self):
        self.owner = CustomUser.objects.create_user(
            email='owner@roadly.com', full_name='Sara Mendes', role='scrum_master', password='PasswordForte123!'
        )
        self.developer = CustomUser.objects.create_user(
            email='dev3@roadly.com', full_name='Diogo Ferreira', role='developer', password='PasswordForte123!'
        )
        self.outsider = CustomUser.objects.create_user(
            email='dev4@roadly.com', full_name='Ines Tavares', role='developer', password='PasswordForte123!'
        )
        self.team = Team.objects.create(name='Team A', created_by=self.owner)
        self.team.members.add(self.owner, self.developer)
        self.files_url = reverse('team-files', args=[self.team.id])

    def _upload(self, user, content=b'hello', name='notes.txt'):
        self.client.force_authenticate(user)
        return self.client.post(self.files_url, {'file': SimpleUploadedFile(name, content)}, format='multipart')

    def test_membro_envia_e_descarrega_ficheiro(self):
        response = self._upload(self.developer)
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        download_url = reverse('team-download-file', args=[self.team.id, response.data['id']])
        response = self.client.get(download_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(b''.join(response.streaming_content), b'hello')

    def test_quem_nao_e_membro_nao_descarrega(self):
        response = self._upload(self.developer)
        download_url = reverse('team-download-file', args=[self.team.id, response.data['id']])

        self.client.force_authenticate(self.outsider)
        response = self.client.get(download_url)
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_ficheiro_grande_e_recusado(self):
        response = self._upload(self.developer, content=b'x' * (10 * 1024 * 1024 + 1))
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_developer_nao_apaga_ficheiro_de_outro(self):
        response = self._upload(self.owner)
        delete_url = reverse('team-delete-file', args=[self.team.id, response.data['id']])

        self.client.force_authenticate(self.developer)
        response = self.client.delete(delete_url)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_atividade_regista_acoes(self):
        self._upload(self.developer)
        self.client.force_authenticate(self.owner)
        self.client.post(
            reverse('team-transfer-ownership', args=[self.team.id]), {'user_id': self.developer.id}, format='json'
        )

        response = self.client.get(reverse('team-activity', args=[self.team.id]))
        descriptions = [item['description'] for item in response.data]
        self.assertIn('Diogo Ferreira uploaded notes.txt.', descriptions)
        self.assertIn('Sara Mendes made Diogo Ferreira the owner.', descriptions)


class RoadmapTests(APITestCase):

    def setUp(self):
        self.product_owner = CustomUser.objects.create_user(
            email='po@roadly.com', full_name='Maria Santos', role='product_owner', password='PasswordForte123!'
        )
        self.developer = CustomUser.objects.create_user(
            email='dev5@roadly.com', full_name='Rui Costa', role='developer', password='PasswordForte123!'
        )
        self.customer = CustomUser.objects.create_user(
            email='cliente5@roadly.com', full_name='Ana Lopes', role='customer', password='PasswordForte123!'
        )
        self.today = timezone.localdate()
        self.approved = FeatureRequest.objects.create(
            title='Export reports to PDF', description='x', status='approved', author=self.customer
        )
        self.completed = FeatureRequest.objects.create(
            title='Dark mode', description='x', status='completed', author=self.customer
        )
        self.new_request = FeatureRequest.objects.create(
            title='Slack integration', description='x', status='new', author=self.customer
        )
        self.releases_url = reverse('release-list')
        self.milestones_url = reverse('milestone-list')

    def _release_data(self, **overrides):
        data = {
            'name': 'Spring release',
            'version': '1.2.0',
            'start_date': str(self.today),
            'target_date': str(self.today + timedelta(days=30)),
            'feature_ids': [self.approved.id, self.completed.id],
        }
        data.update(overrides)
        return data

    def test_po_cria_release_com_progresso(self):
        self.client.force_authenticate(self.product_owner)
        response = self.client.post(self.releases_url, self._release_data(), format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(len(response.data['features']), 2)
        self.assertEqual(response.data['progress'], 50)
        self.assertEqual(response.data['health'], 'on_track')

    def test_developer_nao_cria_release(self):
        self.client.force_authenticate(self.developer)
        response = self.client.post(self.releases_url, self._release_data(), format='json')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_cliente_ve_o_roadmap(self):
        Release.objects.create(
            name='Spring release', version='1.2.0',
            start_date=self.today, target_date=self.today + timedelta(days=30)
        )
        self.client.force_authenticate(self.customer)
        response = self.client.get(self.releases_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 1)

    def test_data_prevista_no_passado_e_recusada(self):
        self.client.force_authenticate(self.product_owner)
        data = self._release_data(
            start_date=str(self.today - timedelta(days=10)),
            target_date=str(self.today - timedelta(days=1)),
        )
        response = self.client.post(self.releases_url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_data_prevista_antes_do_inicio_e_recusada(self):
        self.client.force_authenticate(self.product_owner)
        data = self._release_data(
            start_date=str(self.today + timedelta(days=10)),
            target_date=str(self.today + timedelta(days=5)),
        )
        response = self.client.post(self.releases_url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_pedido_novo_nao_entra_no_roadmap(self):
        self.client.force_authenticate(self.product_owner)
        response = self.client.post(
            self.releases_url, self._release_data(feature_ids=[self.new_request.id]), format='json'
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_pedido_so_pode_estar_numa_release(self):
        self.client.force_authenticate(self.product_owner)
        self.client.post(self.releases_url, self._release_data(feature_ids=[self.approved.id]), format='json')
        response = self.client.post(
            self.releases_url,
            self._release_data(version='1.3.0', feature_ids=[self.approved.id]),
            format='json'
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_release_fora_de_prazo_fica_atrasada(self):
        release = Release.objects.create(
            name='Old release', version='1.0.0',
            start_date=self.today - timedelta(days=30), target_date=self.today - timedelta(days=1)
        )
        self.client.force_authenticate(self.customer)
        response = self.client.get(reverse('release-detail', args=[release.id]))
        self.assertEqual(response.data['health'], 'late')

    def test_release_sem_pedidos_nao_fica_em_risco(self):
        release = Release.objects.create(
            name='Empty release', version='2.0.0',
            start_date=self.today - timedelta(days=20), target_date=self.today + timedelta(days=2)
        )
        self.client.force_authenticate(self.customer)
        response = self.client.get(reverse('release-detail', args=[release.id]))
        self.assertEqual(response.data['health'], 'no_features')

    def test_po_cria_milestone(self):
        self.client.force_authenticate(self.product_owner)
        data = {
            'title': 'Beta launch',
            'target_date': str(self.today + timedelta(days=20)),
            'feature_ids': [self.approved.id],
        }
        response = self.client.post(self.milestones_url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['features'][0]['title'], 'Export reports to PDF')


class UserStoryTests(APITestCase):

    def setUp(self):
        self.product_owner = CustomUser.objects.create_user(
            email='po2@roadly.com', full_name='Maria Santos', role='product_owner', password='PasswordForte123!'
        )
        self.developer = CustomUser.objects.create_user(
            email='dev6@roadly.com', full_name='Rui Costa', role='developer', password='PasswordForte123!'
        )
        self.customer = CustomUser.objects.create_user(
            email='cliente6@roadly.com', full_name='Ana Lopes', role='customer', password='PasswordForte123!'
        )
        self.approved = FeatureRequest.objects.create(
            title='Export reports to PDF',
            description='Allow managers to export any report. Charts must be included.',
            category='reporting', status='approved', author=self.customer
        )
        self.new_request = FeatureRequest.objects.create(
            title='Slack integration', description='x', status='new', author=self.customer
        )
        self.list_url = reverse('user-story-list')

    def _story(self, **overrides):
        data = dict(feature_request=self.approved, role='manager', goal='to export a report as PDF')
        data.update(overrides)
        return UserStory.objects.create(**data)

    def test_po_cria_story_com_criterios(self):
        self.client.force_authenticate(self.product_owner)
        data = {
            'feature_request': self.approved.id,
            'role': 'manager',
            'goal': 'to export a report as PDF',
            'benefit': 'I can share it',
            'story_points': 5,
            'criteria': [{'text': 'Given a report, when I export, then a PDF downloads.'}, {'text': 'Charts appear.'}],
        }
        response = self.client.post(self.list_url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertTrue(response.data['code'].startswith('US-'))
        self.assertEqual(len(response.data['criteria']), 2)

    def test_cliente_nao_ve_stories(self):
        self.client.force_authenticate(self.customer)
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_developer_so_muda_o_estado(self):
        story = self._story()
        self.client.force_authenticate(self.developer)
        url = reverse('user-story-detail', args=[story.id])

        response = self.client.patch(url, {'status': 'done'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        response = self.client.patch(url, {'goal': 'outra coisa'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_developer_marca_criterio_como_cumprido(self):
        story = self._story()
        criterion = AcceptanceCriterion.objects.create(story=story, text='Given ... then ...')
        self.client.force_authenticate(self.developer)
        url = reverse('user-story-update-criterion', args=[story.id, criterion.id])
        response = self.client.patch(url, {'is_met': True}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        criterion.refresh_from_db()
        self.assertTrue(criterion.is_met)

    def test_story_para_pedido_nao_aprovado_e_recusada(self):
        self.client.force_authenticate(self.product_owner)
        data = {'feature_request': self.new_request.id, 'role': 'user', 'goal': 'to chat'}
        response = self.client.post(self.list_url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_sugestao_cria_rascunhos_sem_repetir(self):
        self.client.force_authenticate(self.product_owner)
        url = reverse('user-story-suggest')

        response = self.client.post(url, {'request': self.approved.id}, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertGreaterEqual(len(response.data), 2)
        self.assertTrue(all(story['is_suggested'] for story in response.data))
        self.assertTrue(all(story['criteria'] for story in response.data))
        self.assertEqual(response.data[0]['goal'], 'to export reports to PDF')

        response = self.client.post(url, {'request': self.approved.id}, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_developer_nao_pede_sugestoes(self):
        self.client.force_authenticate(self.developer)
        response = self.client.post(reverse('user-story-suggest'), {'request': self.approved.id}, format='json')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_editar_criterios_substitui_a_lista(self):
        story = self._story()
        first = AcceptanceCriterion.objects.create(story=story, text='Primeiro', order=0)
        AcceptanceCriterion.objects.create(story=story, text='Segundo', order=1)

        self.client.force_authenticate(self.product_owner)
        url = reverse('user-story-detail', args=[story.id])
        data = {'criteria': [{'id': first.id, 'text': 'Primeiro (editado)', 'is_met': True}]}
        response = self.client.patch(url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(story.criteria.count(), 1)
        self.assertEqual(story.criteria.first().text, 'Primeiro (editado)')

    def test_filtro_por_pedido(self):
        other = FeatureRequest.objects.create(
            title='Dark mode', description='x', status='approved', author=self.customer
        )
        self._story()
        self._story(feature_request=other, goal='a dark theme')
        self.client.force_authenticate(self.developer)
        response = self.client.get(self.list_url, {'request': other.id})
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]['goal'], 'a dark theme')


class AssignedTeamTests(APITestCase):

    def setUp(self):
        self.developer = CustomUser.objects.create_user(
            email='dev7@roadly.com', full_name='Rui Costa', role='developer', password='PasswordForte123!'
        )
        self.customer = CustomUser.objects.create_user(
            email='cliente7@roadly.com', full_name='Ana Lopes', role='customer', password='PasswordForte123!'
        )
        self.team = Team.objects.create(name='Team A')
        self.team.members.add(self.developer)
        self.feature = FeatureRequest.objects.create(
            title='Dark mode', description='x', status='approved', author=self.customer
        )
        self.detail_url = reverse('featurerequest-detail', args=[self.feature.id])

    def test_equipa_atribui_pedido_e_aparece_no_workspace(self):
        self.client.force_authenticate(self.developer)
        response = self.client.patch(self.detail_url, {'assigned_team': self.team.id}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['assigned_team_name'], 'Team A')

        response = self.client.get(reverse('team-assigned-requests', args=[self.team.id]))
        self.assertEqual([item['title'] for item in response.data], ['Dark mode'])

    def test_autor_cliente_nao_atribui_equipa(self):
        self.client.force_authenticate(self.customer)
        self.client.patch(self.detail_url, {'assigned_team': self.team.id}, format='json')
        self.feature.refresh_from_db()
        self.assertIsNone(self.feature.assigned_team)

    def test_cliente_nao_ve_lista_de_equipas(self):
        self.client.force_authenticate(self.customer)
        response = self.client.get(reverse('team-choices'))
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)


class SprintTests(APITestCase):

    def setUp(self):
        self.scrum_master = CustomUser.objects.create_user(
            email='sm9@roadly.com', full_name='Sofia Reis', role='scrum_master', password='PasswordForte123!'
        )
        self.developer = CustomUser.objects.create_user(
            email='dev9@roadly.com', full_name='Rui Costa', role='developer', password='PasswordForte123!'
        )
        self.customer = CustomUser.objects.create_user(
            email='cliente9@roadly.com', full_name='Ana Lopes', role='customer', password='PasswordForte123!'
        )
        self.team = Team.objects.create(name='Team A', created_by=self.scrum_master)
        self.team.members.add(self.scrum_master, self.developer)
        self.other_team = Team.objects.create(name='Team B')
        self.other_team.members.add(self.scrum_master)

        self.feature = FeatureRequest.objects.create(
            title='Dark mode', description='x', status='approved', author=self.customer, assigned_team=self.team
        )
        self.story = UserStory.objects.create(
            feature_request=self.feature, role='user', goal='to use dark mode', story_points=5
        )
        today = timezone.localdate()
        self.sprint = Sprint.objects.create(
            team=self.team, name='Sprint 1', start_date=today, end_date=today + timedelta(days=13)
        )
        self.list_url = reverse('sprint-list')
        self.story_url = reverse('user-story-detail', args=[self.story.id])

    def test_scrum_master_cria_sprint(self):
        self.client.force_authenticate(self.scrum_master)
        today = timezone.localdate()
        response = self.client.post(self.list_url, {
            'team': self.team.id, 'name': 'Sprint 2',
            'start_date': today + timedelta(days=14), 'end_date': today + timedelta(days=27),
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['status'], 'planned')

    def test_developer_nao_cria_sprint(self):
        self.client.force_authenticate(self.developer)
        today = timezone.localdate()
        response = self.client.post(self.list_url, {
            'team': self.team.id, 'name': 'Sprint 2', 'start_date': today, 'end_date': today,
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_fim_antes_do_inicio_e_rejeitado(self):
        self.client.force_authenticate(self.scrum_master)
        today = timezone.localdate()
        response = self.client.post(self.list_url, {
            'team': self.team.id, 'name': 'Sprint 2', 'start_date': today, 'end_date': today - timedelta(days=1),
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_mover_story_para_sprint_conta_pontos(self):
        self.client.force_authenticate(self.scrum_master)
        response = self.client.patch(self.story_url, {'sprint': self.sprint.id}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['sprint_name'], 'Sprint 1')

        response = self.client.get(reverse('sprint-detail', args=[self.sprint.id]))
        self.assertEqual(response.data['committed_points'], 5)
        self.assertEqual(response.data['status'], 'active')

    def test_story_nao_entra_em_sprint_de_outra_equipa(self):
        other_sprint = Sprint.objects.create(
            team=self.other_team, name='Sprint X', start_date=self.sprint.start_date, end_date=self.sprint.end_date
        )
        self.client.force_authenticate(self.scrum_master)
        response = self.client.patch(self.story_url, {'sprint': other_sprint.id}, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_developer_nao_move_story_mas_muda_estado(self):
        self.client.force_authenticate(self.developer)
        response = self.client.patch(self.story_url, {'sprint': self.sprint.id}, format='json')
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        response = self.client.patch(self.story_url, {'status': 'in_progress'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_apagar_sprint_devolve_stories_ao_backlog(self):
        self.story.sprint = self.sprint
        self.story.save()
        self.client.force_authenticate(self.scrum_master)
        response = self.client.delete(reverse('sprint-detail', args=[self.sprint.id]))
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        self.story.refresh_from_db()
        self.assertIsNone(self.story.sprint)

    def test_filtro_de_stories_por_equipa(self):
        self.client.force_authenticate(self.developer)
        response = self.client.get(reverse('user-story-list'), {'team': self.team.id})
        self.assertEqual([item['id'] for item in response.data], [self.story.id])
        response = self.client.get(reverse('user-story-list'), {'team': self.other_team.id})
        self.assertEqual(response.data, [])

    def test_cliente_nao_ve_sprints(self):
        self.client.force_authenticate(self.customer)
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)


class DashboardTests(APITestCase):

    def setUp(self):
        self.po = CustomUser.objects.create_user(
            email='po@roadly.com', full_name='Maria Santos',
            role='product_owner', password='PasswordForte123!'
        )
        self.client.force_authenticate(self.po)

    def make(self, status_value, age_days=0, product='reports'):
        item = FeatureRequest.objects.create(
            title='Pedido', description='x', status=status_value,
            product_module=product, author=self.po,
        )
        FeatureRequest.objects.filter(pk=item.pk).update(created_at=timezone.now() - timedelta(days=age_days))
        return item

    def log(self, item, label, age_days):
        activity = FeatureRequestActivity.objects.create(
            feature_request=item, description=f'Status changed to {label} by Maria Santos'
        )
        FeatureRequestActivity.objects.filter(pk=activity.pk).update(
            created_at=timezone.now() - timedelta(days=age_days)
        )

    def test_contagens_respeitam_periodo_e_produto(self):
        self.make('new')
        self.make('approved')
        self.make('rejected', product='auth')
        self.make('completed', age_days=60)

        data = self.client.get(reverse('dashboard'), {'period': 30}).data
        self.assertEqual((data['submitted'], data['approved'], data['rejected']), (3, 1, 1))
        self.assertEqual(sum(bar['value'] for bar in data['requests_chart']), 3)

        data = self.client.get(reverse('dashboard'), {'period': 90, 'product': 'reports'}).data
        self.assertEqual((data['submitted'], data['approved'], data['rejected']), (3, 2, 0))

    def test_lead_e_cycle_time_saem_do_historico(self):
        item = self.make('completed', age_days=10)
        self.log(item, 'In progress', 6)
        self.log(item, 'Completed', 2)

        data = self.client.get(reverse('dashboard')).data
        self.assertEqual(data['lead_time'], 8.0)
        self.assertEqual(data['cycle_time'], 4.0)

    def test_sem_dados_e_periodo_invalido(self):
        data = self.client.get(reverse('dashboard')).data
        self.assertIsNone(data['lead_time'])
        self.assertEqual(data['releases'], [])
        response = self.client.get(reverse('dashboard'), {'period': 12})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


class PrioritizationBoardTests(APITestCase):

    def setUp(self):
        self.po = CustomUser.objects.create_user(
            email='po2@roadly.com', full_name='Maria Santos',
            role='product_owner', password='PasswordForte123!'
        )
        self.team = Team.objects.create(name='Team A')
        self.client.force_authenticate(self.po)

    def make(self, title, **extra):
        return FeatureRequest.objects.create(title=title, description='x', author=self.po, **extra)

    def test_enviar_para_o_backlog_aprova_e_cria_story(self):
        item = self.make('Export reports', assigned_team=self.team)
        response = self.client.post(reverse('prioritization-backlog'), {'ids': [item.id]}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        item.refresh_from_db()
        self.assertEqual(item.status, 'approved')
        self.assertEqual(item.user_stories.count(), 1)
        self.assertTrue(response.data['items'][0]['in_backlog'])

    def test_sem_equipa_nao_vai_para_o_backlog(self):
        item = self.make('Dark mode')
        response = self.client.post(reverse('prioritization-backlog'), {'ids': [item.id]}, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(UserStory.objects.count(), 0)

    def test_juntar_pedidos_passa_os_votos(self):
        source, target = self.make('Report emails'), self.make('Export reports')
        source.votes.add(self.po)
        response = self.client.post(
            reverse('prioritization-merge'), {'source': source.id, 'target': target.id}, format='json'
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        source.refresh_from_db()
        self.assertEqual(source.status, 'rejected')
        self.assertEqual(target.votes.count(), 1)
        self.assertEqual([i['id'] for i in response.data['items']], [target.id])

    def test_cliente_nao_pode_juntar(self):
        source, target = self.make('A'), self.make('B')
        client = CustomUser.objects.create_user(
            email='c2@roadly.com', full_name='Carla', role='customer', password='PasswordForte123!'
        )
        self.client.force_authenticate(client)
        response = self.client.post(
            reverse('prioritization-merge'), {'source': source.id, 'target': target.id}, format='json'
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)


class RequestVersionTests(APITestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(
            email='versions@example.com', password='Segredo123!', full_name='Vera Versao'
        )
        self.client.force_authenticate(self.user)
        self.item = FeatureRequest.objects.create(title='Old', description='Text', author=self.user)

    def versions(self):
        return self.client.get(f'/api/requests/{self.item.id}/versions/').data

    def test_unedited_request_has_only_the_submitted_version(self):
        self.assertEqual([v['number'] for v in self.versions()], [1])

    def test_editing_keeps_the_previous_content(self):
        self.client.patch(f'/api/requests/{self.item.id}/', {'title': 'New title'})
        self.client.patch(f'/api/requests/{self.item.id}/', {'tags': 'ui'})
        versions = self.versions()
        self.assertEqual([v['number'] for v in versions], [3, 2, 1])
        self.assertEqual(versions[0]['summary'], 'Tags updated')
        self.assertEqual(versions[2]['title'], 'Old')

    def test_saving_without_changes_creates_no_version(self):
        self.client.patch(f'/api/requests/{self.item.id}/', {'title': 'Old'})
        self.assertEqual(len(self.versions()), 1)


class TeamInvitationNotificationTests(PlanningTestCase):
    def test_invite_creates_notification(self):
        team = Team.objects.create(name='Team A', created_by=self.sm)
        TeamInvitation.objects.create(team=team, invited_user=self.dev, invited_by=self.sm)
        notification = Notification.objects.get(recipient=self.dev)
        self.assertEqual(notification.kind, 'invite')
        self.assertEqual(notification.team, team)
        self.assertEqual(notification.text, 'Sara Matos invited you to join Team A')

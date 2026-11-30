from django.urls import reverse
from rest_framework.test import APITestCase
from rest_framework import status
from .models import CustomUser, FeatureRequest, FeatureRequestComment, FeatureRequestActivity, Team, TeamInvitation
from django.core import mail
from django.contrib.auth.tokens import default_token_generator
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode
from django.core.cache import cache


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
            "role": "developer",
            "password": "PasswordSegura99!"
        }
        response = self.client.post(self.register_url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(CustomUser.objects.count(), 5)

    def test_2_bloquear_registo_como_administrator_ou_role_invalido(self):
        data = {
            "full_name": "Hacker",
            "email": "hacker@roadly.com",
            "role": "administrator",
            "password": "PasswordSegura99!"
        }
        response = self.client.post(self.register_url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_3_bloquear_password_fraca_e_nome_invalido(self):
        data = {
            "full_name": "123",
            "email": "teste@roadly.com",
            "role": "customer",
            "password": "12345678"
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

#P12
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
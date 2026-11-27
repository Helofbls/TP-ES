from django.urls import reverse
from rest_framework.test import APITestCase
from rest_framework import status
from .models import CustomUser, FeatureRequest


class AuthAndFeatureRequestTests(APITestCase):

    def setUp(self):
        self.register_url = reverse('auth_register')
        self.login_url = reverse('auth_login')
        self.requests_url = reverse('featurerequest-list')
        self.users_url = reverse('customuser-list')

        # Criar um utilizador normal e um administrador para os testes
        self.customer = CustomUser.objects.create_user(
            email='cliente@roadly.com',
            full_name='Carla Matos',
            role='customer',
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
        self.assertEqual(CustomUser.objects.count(), 3)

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
            "password": "12345678"  # Password comum/só números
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

    # --- TESTES DE FEATURE REQUESTS (COM AUTENTICAÇÃO) ---

    def test_6_bloquear_pedido_sem_login(self):
        data = {
            "title": "Exportar para PDF",
            "description": "Relatórios em PDF",
            "product_module": "reports",
            "category": "feature"
        }
        response = self.client.post(self.requests_url, data, format='json')
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_7_criar_pedido_autenticado_associa_autor(self):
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
        self.assertEqual(FeatureRequest.objects.get().author, self.customer)

    # --- TESTES DE ADMINISTRAÇÃO ---

    def test_8_apenas_administrador_acede_gestao_utilizadores(self):
        # Customer tenta aceder -> 403 Forbidden
        self.client.force_authenticate(user=self.customer)
        res_customer = self.client.get(self.users_url)
        self.assertEqual(res_customer.status_code, status.HTTP_403_FORBIDDEN)

        # Administrator acede -> 200 OK
        self.client.force_authenticate(user=self.admin)
        res_admin = self.client.get(self.users_url)
        self.assertEqual(res_admin.status_code, status.HTTP_200_OK)

# --- Teste de Reset Password ---

from django.core import mail


class PasswordResetTests(APITestCase):

    def setUp(self):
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
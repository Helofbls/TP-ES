from django.urls import reverse
from rest_framework.test import APITestCase
from rest_framework import status
from .models import FeatureRequest

class FeatureRequestTests(APITestCase):
    
    def setUp(self):
        # Em vez de escrever a morada à mão, pedimos ao GPS do Django:
        self.url = reverse('featurerequest-list')

    def test_1_criar_pedido_com_sucesso(self):
        """Cenário 1: O robô envia dados perfeitos. O Django tem de aceitar (201)."""
        data = {
            "title": "Adicionar botão de exportar para PDF",
            "description": "Os clientes precisam de exportar os relatórios.",
            "product_module": "reports",
            "category": "feature"
        }
        
        response = self.client.post(self.url, data, format='json')
        
        self.assertEqual(response.status_code, status.HTTP_201_CREATED) 
        self.assertEqual(FeatureRequest.objects.count(), 1) 
        self.assertEqual(FeatureRequest.objects.get().title, "Adicionar botão de exportar para PDF")

    def test_2_rejeitar_pedido_sem_titulo(self):
        """Cenário 2: O robô tenta enviar um pedido com título em branco. O Django tem de bloquear (400)."""
        data = {
            "title": "", 
            "description": "Isto não deve passar na segurança.",
            "product_module": "dashboard",
            "category": "bug"
        }
        
        response = self.client.post(self.url, data, format='json')
        
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST) 
        self.assertEqual(FeatureRequest.objects.count(), 0) 

    def test_3_rejeitar_categoria_invalida(self):
        """Cenário 3: O robô inventa uma categoria que não existe no models.py. O Django bloqueia (400)."""
        data = {
            "title": "Bug na matriz",
            "description": "Corrigir falha gráfica",
            "product_module": "reports",
            "category": "categoria_batata" 
        }
        
        response = self.client.post(self.url, data, format='json')
        
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(FeatureRequest.objects.count(), 0)
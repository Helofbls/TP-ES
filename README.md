Guia de Configuração do Projeto

Bem-vindos ao repositório do nosso projeto! Este documento explica passo a passo como preparar o ambiente de trabalho local pela primeira vez.

⚠️ REGRA DE OURO DO GIT: Nunca trabalhes diretamente na branch master (ou main). Cria sempre uma branch nova para as tuas alterações!

Passo 1: Obter o Código e Preparar o Git

Antes de fazeres qualquer coisa, garante que tens a versão mais recente do código e cria a tua área de trabalho isolada (branch).
Abre o terminal na raiz do projeto:

# 1. Atualiza o teu código com a versão principal
git pull origin master

# 2. Cria e muda para uma branch nova para a tua tarefa
git checkout -b nome-da-tua-branch
# Exemplo: git checkout -b frontend-formularios


Passo 2: Configurar Variáveis de Ambiente (.env)

O nosso projeto precisa de saber as credenciais para se ligar à base de dados. Nós não guardamos passwords no Git por segurança.

Na pasta principal do projeto (raiz), vais encontrar um ficheiro chamado .env.example.

Faz uma cópia desse ficheiro nessa mesma pasta.

Muda o nome dessa cópia para .env (exatamente assim, com o ponto no início).

O Docker e o Django vão ler as configurações diretamente daqui.

Passo 3: Ligar a Base de Dados (Docker)

Com o ficheiro .env criado, já podemos arrancar com a base de dados PostgreSQL.
Pré-requisito: O Docker Desktop tem de estar aberto no teu computador.

Abre o terminal na raiz do projeto e corre:

docker-compose up -d


(O -d faz a base de dados correr de forma invisível em pano de fundo).

Passo 4: Preparar o Backend (Django / Python)

Agora que a base de dados está a correr, vamos preparar o motor do projeto.
Abre um terminal:

# 1. Entra na pasta do backend
cd backend

# 2. Cria o teu ambiente virtual (só precisas de fazer isto na 1ª vez)
python -m venv venv

# 3. Ativa o ambiente virtual
# No Windows:
venv\Scripts\activate
# No Mac ou Linux:
source venv/bin/activate

# 4. Instala os pacotes necessários
pip install -r requirements.txt

# 5. Cria as tabelas na base de dados (Migrações)
python manage.py migrate

# 6. Liga o servidor do Backend
python manage.py runserver


Passo 5: Preparar o Frontend (React / Node)

Com o backend a correr, vamos ligar a interface visual.
Pré-requisito: Ter o Node.js instalado.
Abre outro terminal (para não fechares o do backend) na raiz do projeto:

# 1. Entra na pasta do frontend
cd frontend

# 2. Instala as dependências (recria a pasta node_modules)
npm install

# 3. Liga o servidor do Frontend
npm start


O browser vai abrir automaticamente em http://localhost:3000.

🧪 Testes Automatizados (A nossa rede de segurança)

Para garantirmos que o nosso Refactoring não estraga código antigo, temos testes automáticos. Deves corrê-los regularmente antes de finalizares as tuas tarefas.

Testar o Backend (Django)

Os testes validam regras de negócio e a comunicação da API usando uma base de dados fantasma temporária.
No terminal do backend (com o venv ativado), corre:

python manage.py test api


Testar o Frontend (React)

Os testes validam a interface (UI/UX) simulando o comportamento de um utilizador, sem precisar de internet ou base de dados.
No terminal do frontend, corre:

npm test


(Carrega na tecla a se ele perguntar se queres correr todos os testes).

📌 Resumo para o Dia-a-Dia

Depois da primeira configuração, o teu dia-a-dia será apenas isto:

Docker: Abre o Docker Desktop e verifica se o contentor da BD está a correr.

Backend: Entra na pasta, corre venv\Scripts\activate e depois python manage.py runserver.

Frontend: Entra na pasta e corre npm start.

Git: Faz os teus commits sempre na tua branch!

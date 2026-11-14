# Guia de Configuração do Projeto

Bem-vindos ao repositório do nosso projeto! Este documento explica como preparar o ambiente de trabalho local e instalar todas as dependências para o Backend (Django) e Frontend (React).

⚠️ **REGRA DE OURO DO GIT:** Nunca trabalhes diretamente na branch `master` (ou `main`). Cria sempre uma branch nova para as tuas alterações!

---

## 1. Como começar a trabalhar (Git)

Antes de escreveres qualquer linha de código, tens de criar a tua própria "ramificação" (branch) a partir da versão mais recente. Abre o terminal na raiz do projeto e segue estes passos:

```bash
# 1. Garante que tens a versão mais atualizada do código
git pull origin master

# 2. Cria uma branch nova para a funcionalidade que vais fazer
git checkout -b nome-da-tua-branch
# Exemplo: git checkout -b frontend-login ou git checkout -b joao-backend
```

*Dica:* Para saberes em que branch estás a trabalhar a qualquer momento, escreve `git branch` no terminal.

---

## 2. Configurar o Backend (Django / Python)

O nosso backend usa Python. Para que o projeto funcione na tua máquina sem dar erros de incompatibilidade, tens de usar o ambiente virtual.

Abre um terminal e executa:

```bash
# 1. Entrar na pasta do backend
cd backend

# 2. Criar o teu ambiente virtual isolado (só precisas de fazer isto na 1ª vez)
python -m venv venv

# 3. Ativar o ambiente virtual
# Se usas Windows:
venv\Scripts\activate
# Se usas Mac ou Linux:
source venv/bin/activate

# 4. Instalar as dependências exatas do projeto
pip install -r requirements.txt
```

Para ligar o servidor do Backend (lembra-te de ativar sempre o `venv` antes), executa:
```bash
python manage.py runserver
```

---

## 3. Configurar o Frontend (React / Node)

O nosso frontend usa React. **Pré-requisito:** Tens de ter o Node.js instalado no teu computador.

Abre **outro terminal** (para não fechares o do backend) na raiz do projeto e executa:

```bash
# 1. Entrar na pasta do frontend
cd frontend

# 2. Instalar todas as dependências do React (vai recriar a pasta node_modules)
npm install
```

Para ligar o servidor do Frontend, executa:
```bash
npm start
```
O browser deverá abrir automaticamente o projeto no endereço `http://localhost:3000`.

---

## Resumo para o Dia-a-Dia
- **Git:** Verifica sempre se estás na tua branch antes de fazeres `git commit`.
- **Backend:** Executa `venv\Scripts\activate` e depois `python manage.py runserver`.
- **Frontend:** Entra na pasta e executa `npm start`.
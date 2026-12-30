# 🚀 MockForge - Gerador de Mock Server Dinâmico & Painel Visual

🌐 **Language / Idioma / Idioma:**
[English](README.md) | [Português (Brasil)](README.pt-BR.md) | [Español](README.es.md)

---

[![CI/CD Docker Build](https://github.com/GFTech-dev/MockForge/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/GFTech-dev/MockForge/actions/workflows/docker-publish.yml)
[![Docker Image](https://img.shields.io/badge/Docker-Docker%20Hub-blue?logo=docker)](https://hub.docker.com/r/devfurtado/mockforge)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**MockForge** é uma solução completa e de alta performance para simulação de APIs instáveis, em desenvolvimento ou externas.
Ele recebe a estrutura de qualquer classe ou contrato da documentação (JSON / OpenAPI / Schemas) e gera automaticamente massas de dados realistas (nomes, e-mails, UUIDs, CPFs, CNPJs, preços, datas, códigos) via **Faker**, além de oferecer **persistência stateful no SQLite**, **ajuste fino de tipagem de campos**, e **engenharia de caos** (simulação de latência e erros).

---

## 📸 Telas

Painel de administração rodando localmente com os três mocks de exemplo.

| | |
|---|---|
| ![Login](docs/prints/01-login.png) **Login** | ![Configurações do mock: caminho, método, modo (SQLite com estado ou Faker dinâmico), status, latência e caos](docs/prints/02-configuracoes.png) **Configurações do mock: caminho, método, modo (SQLite com estado ou Faker dinâmico), status, latência e caos** |
| ![Modelo JSON e schema usados para gerar os dados](docs/prints/03-modelo-json.png) **Modelo JSON e schema usados para gerar os dados** | ![Tipagem dos campos e escolha do gerador](docs/prints/04-overrides.png) **Tipagem dos campos e escolha do gerador** |
| ![Testador: envia a requisição e mostra os headers e o corpo gerado](docs/prints/08-playground-faker.png) **Testador: envia a requisição e mostra os headers e o corpo gerado** | ![Telemetria e logs das chamadas](docs/prints/06-logs.png) **Telemetria e logs das chamadas** |
| ![Histórico de versões de cada mock](docs/prints/07-versoes.png) **Histórico de versões de cada mock** | ![Configurações de acesso (perfil, workspaces e usuários)](docs/prints/09-ajustes.png) **Configurações de acesso (perfil, workspaces e usuários)** |

---

## 🏗️ Arquitetura

```mermaid
graph LR
    subgraph Docker["Container Docker"]
        UI["Painel Admin (React)"]
        API["Mock Engine (Fastify)"]
        DB[("SQLite Database")]
        
        UI --- API
        API --- DB
    end

    User["Desenvolvedor / QA"] -->|"Navegador"| UI
    App["Aplicação / Frontend"] -->|"Requisições HTTP"| API
```

---

## ✨ Principais Recursos

- **🎨 Painel Web Visual Integrado**:
  - Editor de código estilo VS Code (**Monaco Editor**) com Syntax Highlighting.
  - **Sidebar Colapsável** para maximizar o espaço de trabalho.
  - **Barra de Abas Responsiva com Navegação por Setinhas** (`<` e `>`).
  - **Playground estilo Postman** integrado para disparar requisições em tempo real.
  - Painel de telemetria com histórico e filtro de logs por mock específico e limpeza de histórico.

- **🎯 Tipagem & Overrides de Campos**:
  - Extrai automaticamente todos os campos da estrutura JSON em uma tabela de mapeamento visual.
  - Altere o gerador de cada campo: CNPJ (Formatado/Numérico), CPF, UUID, String Numérica, Código Alfanumérico, E-mail, Nome Completo, Empresa, Datas, Valores Monetários, Inteiros, Booleans.

- **⚙️ 3 Modos de Operação por Rota**:
  - **🎲 Dynamic Faker**: Gera massa de dados novos e dinâmicos a cada requisição `GET`.
  - **💾 Stateful SQLite**: Simula banco de dados real. `POST /recurso` salva; `GET /recurso` lista; `GET/PUT/PATCH/DELETE /recurso/:id` buscam, substituem, mesclam e removem. Rotas aninhadas (`/usuarios/:userId/pedidos`) guardam os registros separados por pai.
  - **📌 Estático**: Retorna um JSON estático pré-configurado.

- **🧭 Rotas e respostas**:
  - Parâmetros no caminho (`/clientes/:id`) e mocks diferentes por query string (`/clientes?status=ativo`).
  - Headers de resposta customizados por mock (ex.: `X-Total-Count`).
  - Exportação da especificação OpenAPI por workspace (`/_admin/workspaces/:id/openapi.json`).
  - Exportar e importar os mocks de um workspace em JSON (botões ao lado de "Novo Mock"), para levar mocks entre instâncias ou times.

- **⚡ Engenharia de Caos & Simulação de Resiliência**:
  - **Latência Artificial**: De `0ms` a `5000ms`.
  - **Taxa de Erro Simulado**: De `0%` a `100%` para simular falhas `500 Internal Server Error`.

---

## 📦 Como Executar

### 1. Direct Pull do Docker Hub (Recomendado para Portainer / Produção)

```bash
docker run -d \
  -p 3001:3001 \
  -e ADMIN_EMAIL='voce@exemplo.com' \
  -e ADMIN_PASSWORD='defina-uma-senha-forte' \
  -v $(pwd)/data:/app/data \
  --name mockforge \
  devfurtado/mockforge:latest
```

#### No Portainer / Docker Compose Stack:
```yaml
services:
  mockforge:
    image: devfurtado/mockforge:latest
    container_name: mockforge
    restart: unless-stopped
    ports:
      - "3001:3001"
    environment:
      - ADMIN_EMAIL=voce@exemplo.com
      - ADMIN_PASSWORD=defina-uma-senha-forte
    volumes:
      - ./data:/app/data
```

Acesse o Painel Web em: **`http://localhost:3001`**

#### 🔐 Primeiro acesso

- Usuário: o e-mail definido em **`ADMIN_EMAIL`**. Não existe mais e-mail padrão: sem essa variável, nenhum administrador é criado no primeiro boot (o log avisa) e o primeiro administrador só entra pelo SSO, com o papel de administrador do projeto. Instalações antigas mantêm o administrador que já tinham.
- Senha: a definida em `ADMIN_PASSWORD` (mínimo 8 caracteres). Sem essa variável, o MockForge gera uma senha aleatória e a mostra **uma única vez** no log do container (`docker logs mockforge`). Troque-a em **Ajustes & Conta**.
- Não existe senha padrão fixa.

#### ⚙️ Variáveis de ambiente

| Variável | Para que serve |
|---|---|
| `ADMIN_PASSWORD` | Senha do administrador criado no primeiro boot. |
| `ADMIN_EMAIL` | E-mail do administrador criado no primeiro boot. Obrigatória para criar esse administrador; não há valor padrão. |
| `JWT_SECRET` | Segredo das sessões (use 32+ caracteres aleatórios). Sem ele, um segredo é gerado e salvo em `data/.jwt-secret`. |
| `ALLOWED_ORIGIN` | Origens (separadas por vírgula) que podem chamar o painel `/_admin` de outro domínio. Sem ela, só o próprio painel acessa. As rotas de mock continuam abertas a qualquer origem. |
| `COOKIE_SECURE` | `true` para marcar o cookie de sessão como `Secure` (use com HTTPS). |
| `TRUST_PROXY` | De quais redes aceitar o `X-Forwarded-For` (IP real do cliente). Vazio ou `true`: loopback e a rede de pods do k3s (`10.42.0.0/16`, de onde vem o Traefik do cluster); `false`: nenhuma; ou uma lista de IPs/CIDRs separados por vírgula. Nunca confia em qualquer origem. |
| `PUBLIC_URL` | Endereço público do painel (ex.: `https://mock.exemplo.com`); obrigatório para o login pelo SSO. |
| `SSO_ISSUER`, `SSO_CLIENT_ID`, `SSO_CLIENT_SECRET` | SSO da casa (OIDC, ex.: Zitadel), opcional: põe o botão "Entrar com {SSO_NAME}". Retorno `{PUBLIC_URL}/_admin/auth/sso/callback`. O e-mail do SSO precisa estar verificado. A conta casa primeiro pelo identificador do SSO (`sub`) e, na primeira vez, pelo e-mail, só se o e-mail do usuário local estiver confirmado. Com o cadastro desligado, só entra quem já tem usuário (ou quem tem o papel de administrador do projeto). |
| `SSO_NAME` | Nome do provedor nos botões e em **Ajustes & Conta** ("Entrar com {SSO_NAME}"). Padrão: `SSO`. |
| `SUPPORT_EMAIL` | E-mail de suporte da instância, opcional e sem padrão (ex.: `suporte@exemplo.com`). Com ele, as mensagens da tela de entrar que mandam falar com alguém (conta desativada, sem permissão, sem usuário, conta sem e-mail confirmado) mostram o e-mail como link `mailto:`. Sem ele, ou com um valor que não é e-mail, as mensagens ficam como sempre. |
| `SSO_PROJECT_ID`, `SSO_REQUIRED_ROLE`, `SSO_ONLY` | Id do projeto no SSO, o papel exigido para entrar e `true` para desligar o login por senha (a tela de entrar fica só com o botão do SSO; o cadastro por e-mail e senha, a redefinição de senha e os links dos e-mails deles fecham). Os papéis são lidos só da claim desse projeto (`urn:zitadel:iam:org:project:<id>:roles`); papéis de outros projetos não contam. |
| `SSO_ADMIN_ROLE` | Papel do projeto (`SSO_PROJECT_ID`) que faz de alguém administrador do MockForge (padrão `admin`). Vale a cada entrada pelo SSO: quem perde o papel deixa de ser administrador na entrada seguinte. Sem `SSO_PROJECT_ID`, o SSO não mexe em perfis. |
| `SIGNUP_ENABLED` | `true` abre o cadastro público (padrão: desligado). Quem entra pelo SSO sem ter usuário ganha uma conta comum com um workspace só dela; com o envio de e-mail (serviço de envio ou SMTP, abaixo) e `PUBLIC_URL` configurados, também há cadastro por e-mail e senha com confirmação do e-mail. As contas criadas assim têm cotas e os mocks delas respondem em `/w/<id do workspace>/...`. |
| `NOTIFIER_URL`, `NOTIFIER_KEY`, `NOTIFIER_TIMEOUT_SECONDS` | Opcional: envia os e-mails (confirmação de cadastro e redefinição de senha) por um serviço de envio compatível com a API do Notifier, por HTTP, em vez de SMTP. `NOTIFIER_URL` é o endereço base do serviço (ex.: `https://notifier.example.com`; só `https`, `http` apenas em `localhost`/`127.0.0.1`) e `NOTIFIER_KEY` é a chave da aplicação (segredo). Com as duas definidas é o caminho usado e `SMTP_*` é ignorado; com só uma delas nenhum e-mail sai e o motivo aparece no log da subida. Tempo máximo do pedido em segundos, padrão `10`. Veja [Envio de e-mail](#envio-de-e-mail). |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Servidor de envio de e-mail, usado quando o serviço acima não está configurado. Porta padrão `587` com STARTTLS; `SMTP_FROM` é o remetente (padrão: `SMTP_USER`). Sem nenhum dos dois, o cadastro por senha e o "Esqueci minha senha" ficam desligados. `SMTP_PASSWORD` é segredo. |
| `SMTP_TLS` | `starttls` (padrão), `ssl` (padrão na porta 465) ou `none` (só para servidor de teste local). |
| `EMAIL_MAX_PER_HOUR` | Teto de e-mails enviados por hora pela instância (padrão `60`). Além dele, cada destinatário recebe no máximo 1 e-mail por minuto. |
| `QUOTA_WORKSPACES_PER_USER`, `QUOTA_ENDPOINTS_PER_WORKSPACE`, `QUOTA_SCHEMA_CHARS` | Cotas das contas de cadastro público: workspaces por conta (padrão `3`), mocks por workspace (`30`) e tamanho do modelo de um mock em caracteres (`50000`). |
| `QUOTA_RECORDS_PER_WORKSPACE`, `QUOTA_RECORD_CHARS`, `QUOTA_LOGS_PER_ENDPOINT` | Registros guardados pelos mocks stateful por workspace (`1000`), tamanho de um registro (`16000`) e logs mantidos por mock (`1000`). |
| `QUOTA_DELAY_MS`, `QUOTA_MOCK_REQUESTS_PER_MINUTE` | Atraso máximo de resposta (`10000` ms) e chamadas de mock por minuto por workspace (`300`, contadas por réplica). |
| `LOGS_PER_ENDPOINT` | Logs mantidos por mock nos workspaces sem cota (os do administrador e os das contas criadas por ele). Padrão `10000`; os mais antigos são apagados. `0` desliga a poda. |
| `DATABASE_URL` | Postgres (`postgres://usuario:senha@host:5432/banco`). Definida, o MockForge usa o Postgres; sem ela, o SQLite de `DB_PATH`. Para levar os dados de um para o outro: `npm run importar-sqlite -- caminho/mockforge.db`. |
| `PORT` / `DB_PATH` | Porta (padrão `3001`) e caminho do banco SQLite (padrão `/app/data/mockforge.db`). |
| `LANDING_PAGE` | `true` mostra uma página de apresentação do MockForge na raiz para quem não está logado, com o comando Docker e o botão **Entrar** (que leva ao login). Desligada por padrão: sem ela, a raiz abre direto no login, como sempre. Quem já tem sessão vai direto ao painel nos dois casos. Lida quando o servidor sobe, sem rebuild da imagem. Com `PUBLIC_URL` definida, a página também ganha `og:url` e `og:image` para pré-visualização de links. |

> O container roda como o usuário sem privilégios `node` (uid 1000). Se o volume `./data` pertencer a outro usuário no host, ajuste com `sudo chown -R 1000:1000 ./data`.

---

### 2. GitHub Container Registry (GHCR)

O workflow `docker-publish.yml` publica a mesma imagem em `ghcr.io/gftech-dev/mockforge`. O pacote é privado da
organização: antes do `docker run`, faça `docker login ghcr.io` com um token que tenha `read:packages`.

```bash
docker run -d \
  -p 3001:3001 \
  -v $(pwd)/data:/app/data \
  --name mockforge \
  ghcr.io/gftech-dev/mockforge:latest
```

---

### 3. Desenvolvimento Local

#### Backend (Fastify + SQLite):
```bash
cd backend
npm install
npm run dev
```

#### Frontend (React + Vite):
```bash
cd frontend
npm install
npm run dev   # o Vite repassa /_admin e /api para o backend em :3001
LANDING_PAGE=true npm run dev   # o mesmo, com a página de apresentação ligada
```

#### Testes do backend:
```bash
cd backend
npm test
```

Requer Node.js 22.13 ou superior (o banco usa o SQLite embutido no Node, sem dependências nativas).

---

### 4. Instância publicada (Pilar)

Instância em produção: **https://mockforge.apps.gftech.dev.br** (homologação:
https://mockforge-staging.apps.gftech.dev.br). Roda no cluster do Pilar e é publicada pelo pipeline do Pilar:
`develop` → `release` → `main`, com o Pilar promovendo a mesma imagem de um ambiente para o seguinte.

- **Build:** `apps/web/Dockerfile`, montado pelo `build.yml`. O contêiner escuta na porta `8080`. Verificação de
  saúde em `/_admin/health`.
- **Banco:** o serviço tem um componente `postgres` (`catalog.yaml`). O MockForge usa o Postgres quando
  `DATABASE_URL` está definida, então não precisa de volume.
- **Variáveis:** `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `JWT_SECRET`, `COOKIE_SECURE=true` e `TRUST_PROXY` (vazio ou `true` cobre
  loopback e `10.42.0.0/16`, de onde o Traefik do cluster conecta). `ALLOWED_ORIGIN` fica vazio: painel e API estão
  no mesmo domínio.
- **Página de apresentação:** `LANDING_PAGE=true` (e `PUBLIC_URL=https://mockforge.apps.gftech.dev.br` para a
  pré-visualização de links). É lida quando o servidor sobe; não precisa de novo build.
- **Login:** o administrador de `ADMIN_EMAIL`, com a senha de `ADMIN_PASSWORD` (as duas só valem no primeiro
  boot: depois, troque a senha em **Ajustes & Conta**), ou pelo SSO com o papel de administrador do projeto. Um
  banco criado antes desta versão mantém o administrador `admin@mockforge.com`: ele continua entrando com a senha,
  mas esse e-mail não é tratado como confirmado (não casa com o SSO nem recebe link de redefinição).

#### Envio de e-mail

O MockForge envia dois e-mails: o link de confirmação do cadastro e o link de redefinição de senha. Há dois
caminhos, escolhidos pelas variáveis de ambiente:

| Definido | Caminho |
|---|---|
| `NOTIFIER_URL` **e** `NOTIFIER_KEY` | Um serviço de envio compatível com a API do Notifier. `SMTP_*` é ignorado. |
| nenhuma das duas, com `SMTP_HOST` e um remetente | SMTP, direto no seu servidor de e-mail. |
| só uma das duas, URL que não é `https` (fora `localhost`/`127.0.0.1`) ou tempo inválido | Erro de configuração: nenhum e-mail sai (o SMTP não entra no lugar em silêncio), o cadastro por senha e a redefinição ficam desligados, e o motivo aparece no log da subida. |

O que o MockForge espera do serviço:

- `POST {NOTIFIER_URL}/api/v1/mensagens` com `Authorization: Bearer <NOTIFIER_KEY>` e o corpo JSON
  `{"para": ["pessoa@example.com"], "assunto": "...", "texto": "...", "html": "..."}` (destinatários, assunto, texto
  puro e HTML). O remetente é o do serviço: o MockForge não escolhe o endereço de origem, e `SMTP_FROM` não vale aqui.
- Qualquer resposta `2xx` (o serviço responde `202`) quer dizer que a mensagem foi **aceita na fila do serviço**, não
  que foi entregue; a entrega e as novas tentativas são dele.
- Os dois links vão com o cabeçalho `Idempotency-Key`, derivado do token do link: o mesmo link nunca sai duas vezes.
  Pedir o link de novo gera um token novo e uma chave nova.
- Falha de rede, tempo esgotado ou `5xx`: uma nova tentativa imediata, com a mesma `Idempotency-Key`. Respostas `4xx`
  e `429` (limite de envios) não são repetidas. A falha nunca muda o que a tela de cadastro ou de redefinição
  responde; a pessoa pode pedir o link de novo.
- A chave, o endereço do destinatário e o conteúdo da mensagem nunca vão para o log: só o status e o código de erro
  do serviço.

`EMAIL_MAX_PER_HOUR` e o limite de um e-mail por minuto por destinatário valem nos dois caminhos.

#### Cadastro público e isolamento

- Desligado por padrão. `SIGNUP_ENABLED=true` liga; sem envio de e-mail, só o caminho pelo SSO.
- O pedido de cadastro recebe só o e-mail. A conta nasce quando a pessoa abre o link (24 h, uso único) e escolhe
  nome e senha. O link de redefinição de senha vale 1 h.
- Cada conta nasce com um workspace só dela. Os mocks das contas de cadastro público respondem em
  `/w/<id do workspace>/<caminho>`; a raiz do host fica com os workspaces de quem opera a instância.
- Em **Ajustes & Conta**, a pessoa vincula a conta ao SSO (indo ao SSO e voltando) e desvincula confirmando a senha.
- O administrador vê as contas, quanto cada uma ocupa, e pode desativar uma conta: ela deixa de entrar e os mocks
  dela saem do ar, sem apagar nada.

---

## 📝 Exemplo de Estrutura JSON

Cole qualquer estrutura JSON na aba **Modelo JSON & Schema**:

```json
{
  "cnpjEmpresa": "00000000000191",
  "tokenConexao": "123e4567-e89b-12d3-a456-426614174000",
  "numeroPedido": "PED-2026-0001",
  "codigoAgencia": 1001,
  "codigoPosto": 501,
  "dataAtendimento": "2026-08-01T10:00:00.000Z",
  "itens": [
    {
      "codigoItem": "ITEM-001",
      "valorUnitario": 150.00
    }
  ]
}
```

O MockForge preserva rigorosamente os tipos primitivos (números permanecem números) e gera dados mockados coerentes.

---

## 🤝 Como Contribuir

Contribuições de desenvolvedores de todo o mundo são super bem-vindas! Seja corrigindo bugs, adicionando novos presets de geradores ou traduzindo a documentação para novas línguas.

1. Faça um Fork do repositório
2. Crie sua branch de funcionalidade (`git checkout -b feature/minha-funcionalidade`)
3. Faça o commit das suas alterações (`git commit -m 'feat: minha nova funcionalidade'`)
4. Faça o push para a branch (`git push origin feature/minha-funcionalidade`)
5. Abra um Pull Request

---

## 📄 Licença

Este projeto está licenciado sob a licença MIT - consulte o arquivo [LICENSE](LICENSE) para obter detalhes.

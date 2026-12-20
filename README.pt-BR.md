# 🚀 MockForge - Gerador de Mock Server Dinâmico & Painel Visual

🌐 **Language / Idioma / Idioma:**
[English](README.md) | [Português (Brasil)](README.pt-BR.md) | [Español](README.es.md)

---

[![CI/CD Docker Build](https://github.com/viniciusfurtado/mockforge/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/viniciusfurtado/mockforge/actions/workflows/docker-publish.yml)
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
      - ADMIN_PASSWORD=defina-uma-senha-forte
    volumes:
      - ./data:/app/data
```

Acesse o Painel Web em: **`http://localhost:3001`**

#### 🔐 Primeiro acesso

- Usuário: **`admin@mockforge.com`** (ou o valor de `ADMIN_EMAIL`).
- Senha: a definida em `ADMIN_PASSWORD` (mínimo 8 caracteres). Sem essa variável, o MockForge gera uma senha aleatória e a mostra **uma única vez** no log do container (`docker logs mockforge`). Troque-a em **Ajustes & Conta**.
- Não existe senha padrão fixa.

#### ⚙️ Variáveis de ambiente

| Variável | Para que serve |
|---|---|
| `ADMIN_PASSWORD` | Senha do administrador criado no primeiro boot. |
| `ADMIN_EMAIL` | E-mail do administrador criado no primeiro boot (padrão `admin@mockforge.com`). |
| `JWT_SECRET` | Segredo das sessões (use 32+ caracteres aleatórios). Sem ele, um segredo é gerado e salvo em `data/.jwt-secret`. |
| `ALLOWED_ORIGIN` | Origens (separadas por vírgula) que podem chamar o painel `/_admin` de outro domínio. Sem ela, só o próprio painel acessa. As rotas de mock continuam abertas a qualquer origem. |
| `COOKIE_SECURE` | `true` para marcar o cookie de sessão como `Secure` (use com HTTPS). |
| `TRUST_PROXY` | De quais redes aceitar o `X-Forwarded-For` (IP real do cliente). Vazio ou `true`: loopback e a rede de pods do k3s (`10.42.0.0/16`, de onde vem o Traefik do cluster); `false`: nenhuma; ou uma lista de IPs/CIDRs separados por vírgula. Nunca confia em qualquer origem. |
| `PUBLIC_URL` | Endereço público do painel (ex.: `https://mock.exemplo.com`); obrigatório para o login pelo SSO. |
| `SSO_ISSUER`, `SSO_CLIENT_ID`, `SSO_CLIENT_SECRET` | SSO da casa (OIDC, ex.: Zitadel), opcional: põe "Entrar com GFTech SSO". Retorno `{PUBLIC_URL}/_admin/auth/sso/callback`. Só entra quem já tem usuário com o mesmo e-mail (verificado). |
| `SSO_PROJECT_ID`, `SSO_REQUIRED_ROLE`, `SSO_ONLY` | Id do projeto (papéis no token), o papel exigido para entrar e `true` para desligar o login por senha. |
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

### 4. Railway

Instância em produção: **https://mockforge-production-9f1db2c2.up.railway.app** (projeto `mockforge` no Railway,
deploy automático da branch `main`).

- **Build:** o `Dockerfile` da raiz. Healthcheck `/_admin/health`, reinício em falha (5 tentativas).
- **Volume** em `/data`, com `DB_PATH=/data/mockforge.db`. Como o volume chega com dono root e a imagem roda como
  `node`, use `RAILWAY_RUN_UID=0`.
- **Variáveis:** `PORT=3001` (o Railway injeta `PORT`; fixe para bater com a porta do domínio), `ADMIN_PASSWORD`,
  `JWT_SECRET`, `COOKIE_SECURE=true`, `TRUST_PROXY=<rede de onde o proxy do Railway conecta>` (`true` agora vale só loopback e `10.42.0.0/16`). `ALLOWED_ORIGIN` fica vazio: painel e API estão no mesmo domínio.
- **Página de apresentação:** `LANDING_PAGE=true` (e `PUBLIC_URL=https://mockforge-production-9f1db2c2.up.railway.app` para
  a pré-visualização de links). O Railway reinicia o serviço ao salvar a variável; não precisa de novo build.
- **Login:** `admin@mockforge.com`, com a senha de `ADMIN_PASSWORD`. Os valores de `ADMIN_PASSWORD` e `JWT_SECRET`
  estão em `.env.railway` na raiz do clone local (fora do git). A senha só vale no primeiro boot: depois, troque em
  **Ajustes & Conta**.
- **Pela CLI:** `railway variable set ...`; no Git Bash do Windows, prefixe com `MSYS_NO_PATHCONV=1` qualquer comando
  com caminho (`/data`), senão ele vira `C:/Program Files/Git/data`.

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

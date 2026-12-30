# 🚀 MockForge - Dynamic Mock Server Engine & Visual Dashboard

🌐 **Language / Idioma / Idioma:**
[English](README.md) | [Português (Brasil)](README.pt-BR.md) | [Español](README.es.md)

---

[![CI/CD Docker Build](https://github.com/GFTech-dev/MockForge/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/GFTech-dev/MockForge/actions/workflows/docker-publish.yml)
[![Docker Image](https://img.shields.io/badge/Docker-Docker%20Hub-blue?logo=docker)](https://hub.docker.com/r/devfurtado/mockforge)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**MockForge** is a complete, high-performance solution for simulating unstable, in-development, or third-party APIs.
It takes any class or documentation contract structure (JSON / OpenAPI / Schemas) and automatically generates realistic mock datasets (names, emails, UUIDs, CPFs, CNPJs, prices, dates, codes) using **Faker**, along with **SQLite stateful persistence**, **field-level generator overrides**, and **chaos engineering** (latency & error rates).

---

## 📸 Screenshots

Admin panel running locally with the three sample mocks.

| | |
|---|---|
| ![Login](docs/prints/01-login.png) **Login** | ![Mock settings: path, method, mode (stateful SQLite or dynamic Faker), status, latency and chaos](docs/prints/02-configuracoes.png) **Mock settings: path, method, mode (stateful SQLite or dynamic Faker), status, latency and chaos** |
| ![JSON model and schema used to generate the data](docs/prints/03-modelo-json.png) **JSON model and schema used to generate the data** | ![Field typing and generator overrides](docs/prints/04-overrides.png) **Field typing and generator overrides** |
| ![Playground: send a request and inspect headers and the generated body](docs/prints/08-playground-faker.png) **Playground: send a request and inspect headers and the generated body** | ![Request telemetry and logs](docs/prints/06-logs.png) **Request telemetry and logs** |
| ![Version history of each mock](docs/prints/07-versoes.png) **Version history of each mock** | ![Account and access settings (profile, workspaces and users)](docs/prints/09-ajustes.png) **Account and access settings (profile, workspaces and users)** |

---

## 🏗️ Architecture

```mermaid
graph LR
    subgraph Docker["Docker Container"]
        UI["Admin Panel (React)"]
        API["Mock Engine (Fastify)"]
        DB[("SQLite Database")]
        
        UI --- API
        API --- DB
    end

    User["Developer / QA"] -->|"Browser"| UI
    App["App / Frontend"] -->|"HTTP Requests"| API
```

---

## ✨ Features

- **🎨 Integrated Visual Web Dashboard**:
  - Code editor with VS Code syntax highlighting (**Monaco Editor**).
  - **Collapsible Sidebar** for maximizing workspace width.
  - **Scrollable Tabs Navigation** with arrow controls.
  - Built-in **Postman-style API Playground** to fire live requests directly from the UI.
  - Real-time telemetry dashboard with logs filtering per mock and log cleanup.

- **🎯 Field Schema Customizer & Overrides**:
  - Automatically extracts all fields from your JSON model into a visual mapping table.
  - Override generator types per field: CNPJ (Formatted/Numeric), CPF, UUID, Numeric String, Alphanumeric Code, Email, Full Name, Company, Dates, Currency, Integers, Booleans.

- **⚙️ 3 Operating Modes per Mock**:
  - **🎲 Dynamic Faker**: Generates fresh, realistic mock data on every `GET` request.
  - **💾 Stateful SQLite**: Simulates real database behaviour (`POST` inserts into SQLite, `GET` queries inserted items, `PUT/DELETE` update and remove).
  - **📌 Static**: Returns a custom fixed JSON payload.

- **📦 Import / Export**: Export a workspace's mocks to JSON and import them into another MockForge instance (buttons next to "Novo Mock").

- **⚡ Chaos Engineering & Latency Simulation**:
  - **Artificial Latency**: Configurable delay from `0ms` to `5000ms`.
  - **Error Rate Simulation**: Configurable percentage (`0%` to `100%`) of simulated `500 Internal Server Error` responses.

---

## 📦 Quick Start & Deployment

### 1. Docker Hub Pull (Recommended for Portainer / Production)

```bash
docker run -d \
  -p 3001:3001 \
  -e ADMIN_EMAIL='you@example.com' \
  -e ADMIN_PASSWORD='set-a-strong-password' \
  -v $(pwd)/data:/app/data \
  --name mockforge \
  devfurtado/mockforge:latest
```

#### Portainer / Docker Compose Stack:
```yaml
services:
  mockforge:
    image: devfurtado/mockforge:latest
    container_name: mockforge
    restart: unless-stopped
    ports:
      - "3001:3001"
    environment:
      - ADMIN_EMAIL=you@example.com
      - ADMIN_PASSWORD=set-a-strong-password
    volumes:
      - ./data:/app/data
```

Access the Web Dashboard at: **`http://localhost:3001`**

#### 🔐 First login

- User: the e-mail set in **`ADMIN_EMAIL`**. There is no default e-mail anymore: without it no admin is created on first boot (the log says so) and the first admin can only come in through SSO, with the project's admin role. Existing installations keep the admin they already had.
- Password: the value of `ADMIN_PASSWORD` (at least 8 characters). Without it, MockForge generates a random password and prints it **once** in the container log (`docker logs mockforge`). Change it under **Ajustes & Conta**.
- There is no hardcoded default password.

#### ⚙️ Environment variables

| Variable | Purpose |
|---|---|
| `ADMIN_PASSWORD` | Password of the admin created on first boot. |
| `ADMIN_EMAIL` | E-mail of the admin created on first boot. Required to create that admin; there is no default. |
| `JWT_SECRET` | Session signing secret (32+ random characters). Without it, a secret is generated and stored in `data/.jwt-secret`. |
| `ALLOWED_ORIGIN` | Comma-separated origins allowed to call the `/_admin` API cross-site. Unset = same-origin only. Mock routes stay open to any origin. |
| `COOKIE_SECURE` | `true` to mark the session cookie as `Secure` (use behind HTTPS). |
| `TRUST_PROXY` | Networks whose `X-Forwarded-For` is trusted (real client IP). Empty or `true`: loopback and the k3s pod network (`10.42.0.0/16`, where the cluster Traefik connects from); `false`: none; or a comma-separated list of IPs/CIDRs. Never trusts any origin. |
| `PUBLIC_URL` | Public dashboard address (e.g. `https://mock.example.com`); required for SSO sign-in. |
| `SSO_ISSUER`, `SSO_CLIENT_ID`, `SSO_CLIENT_SECRET` | Optional company SSO (OIDC, e.g. Zitadel): adds the "Entrar com {SSO_NAME}" ("Sign in with") button. Redirect URI `{PUBLIC_URL}/_admin/auth/sso/callback`. The SSO e-mail must be verified. Accounts match first by the SSO identifier (`sub`) and, the first time, by e-mail, only if the local user's e-mail is confirmed. With signup off, only existing users get in (or whoever holds the project's admin role). |
| `SSO_NAME` | Provider name shown on the buttons and in **Ajustes & Conta** ("Entrar com {SSO_NAME}"). Default: `SSO`. |
| `SUPPORT_EMAIL` | Optional support e-mail of the instance, no default (e.g. `suporte@exemplo.com`). When set, the sign-in messages that tell the person to talk to someone (account disabled, no permission, no user, unconfirmed account) show it as a `mailto:` link. Unset, or not an e-mail, the messages stay as they are. |
| `SSO_PROJECT_ID`, `SSO_REQUIRED_ROLE`, `SSO_ONLY` | SSO project id, the role required to get in, and `true` to turn password sign-in off (the sign-in screen then shows only the SSO button; e-mail + password signup, password reset and their e-mail links close). Roles are read only from that project's claim (`urn:zitadel:iam:org:project:<id>:roles`); roles from other projects do not count. |
| `SSO_ADMIN_ROLE` | Role of the project (`SSO_PROJECT_ID`) that makes someone a MockForge admin (default `admin`). Applied on every SSO sign-in: losing the role removes admin on the next sign-in. Without `SSO_PROJECT_ID`, SSO does not touch profiles. |
| `SIGNUP_ENABLED` | `true` opens public signup (default: off). Signing in through SSO without a user creates a regular account with a workspace of its own; with e-mail sending (a sending service or SMTP, below) and `PUBLIC_URL` set there is also e-mail + password signup with e-mail confirmation. Accounts created this way have quotas and their mocks answer at `/w/<workspace id>/...`. |
| `NOTIFIER_URL`, `NOTIFIER_KEY`, `NOTIFIER_TIMEOUT_SECONDS` | Optional: send e-mail (signup confirmation and password reset) through a mail-sending service compatible with the Notifier API, over HTTP, instead of SMTP. `NOTIFIER_URL` is the service base address (e.g. `https://notifier.example.com`; `https` only, `http` just for `localhost`/`127.0.0.1`) and `NOTIFIER_KEY` is the application key (a secret). With both set this is the path used and `SMTP_*` is ignored; with only one of them no e-mail is sent and the reason is logged at startup. Request timeout in seconds, default `10`. See [E-mail sending](#e-mail-sending). |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Mail server, used when the sending service above is not set. Default port `587` with STARTTLS; `SMTP_FROM` is the sender (default: `SMTP_USER`). Without either, password signup and "forgot my password" are off. `SMTP_PASSWORD` is a secret. |
| `SMTP_TLS` | `starttls` (default), `ssl` (default on port 465) or `none` (local test server only). |
| `EMAIL_MAX_PER_HOUR` | Cap on e-mails sent per hour by the instance (default `60`). Besides it, each recipient gets at most 1 e-mail per minute. |
| `QUOTA_WORKSPACES_PER_USER`, `QUOTA_ENDPOINTS_PER_WORKSPACE`, `QUOTA_SCHEMA_CHARS` | Quotas of public-signup accounts: workspaces per account (default `3`), mocks per workspace (`30`) and size of a mock's model in characters (`50000`). |
| `QUOTA_RECORDS_PER_WORKSPACE`, `QUOTA_RECORD_CHARS`, `QUOTA_LOGS_PER_ENDPOINT` | Records kept by stateful mocks per workspace (`1000`), size of one record (`16000`) and logs kept per mock (`1000`). |
| `QUOTA_DELAY_MS`, `QUOTA_MOCK_REQUESTS_PER_MINUTE` | Maximum response delay (`10000` ms) and mock calls per minute per workspace (`300`, counted per replica). |
| `LOGS_PER_ENDPOINT` | Logs kept per mock in workspaces without quotas (the administrator's and those of accounts the administrator created). Default `10000`; the oldest are deleted. `0` turns pruning off. |
| `DATABASE_URL` | Postgres (`postgres://user:password@host:5432/db`). When set, MockForge uses Postgres; otherwise the SQLite file at `DB_PATH`. To move the data across: `npm run importar-sqlite -- path/mockforge.db`. |
| `PORT` / `DB_PATH` | Port (default `3001`) and SQLite path (default `/app/data/mockforge.db`). |
| `LANDING_PAGE` | `true` shows a MockForge presentation page (in Brazilian Portuguese) at the root for signed-out visitors, with the Docker command and an **Entrar** button that leads to the login. Off by default: without it the root opens the login, as always. Signed-in users go straight to the dashboard either way. Read when the server starts, no image rebuild. With `PUBLIC_URL` set, the page also gets `og:url` and `og:image` for link previews. |

> The container runs as the unprivileged `node` user (uid 1000). If `./data` belongs to another host user, run `sudo chown -R 1000:1000 ./data`.

---

### 2. GitHub Container Registry (GHCR)

The `docker-publish.yml` workflow publishes the same image to `ghcr.io/gftech-dev/mockforge`. The package is private
to the organization: before `docker run`, log in with `docker login ghcr.io` using a token with `read:packages`.

```bash
docker run -d \
  -p 3001:3001 \
  -v $(pwd)/data:/app/data \
  --name mockforge \
  ghcr.io/gftech-dev/mockforge:latest
```

---

### 3. Local Development Setup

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
npm run dev   # Vite proxies /_admin and /api to the backend on :3001
LANDING_PAGE=true npm run dev   # same, with the presentation page on
```

#### Backend tests:
```bash
cd backend
npm test
```

Requires Node.js 22.13+ (the database uses Node's built-in SQLite, no native dependencies).

---

### 4. Hosted instance (Pilar)

Production instance: **https://mockforge.apps.gftech.dev.br** (staging:
https://mockforge-staging.apps.gftech.dev.br). It runs on the Pilar cluster and is published by the Pilar pipeline:
`develop` → `release` → `main`, with Pilar promoting the same image from one environment to the next.

- **Build:** `apps/web/Dockerfile`, built by `build.yml`. The container listens on port `8080`. Health check
  `/_admin/health`.
- **Database:** the service has a `postgres` component (`catalog.yaml`). MockForge uses Postgres when `DATABASE_URL`
  is set, so no volume is needed.
- **Variables:** `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `JWT_SECRET`, `COOKIE_SECURE=true` and `TRUST_PROXY` (empty or `true` covers
  loopback and `10.42.0.0/16`, where the cluster Traefik connects from). `ALLOWED_ORIGIN` stays empty: dashboard and
  API share one domain.
- **Presentation page:** `LANDING_PAGE=true` (plus `PUBLIC_URL=https://mockforge.apps.gftech.dev.br` for link
  previews). It is read when the server starts; no new build needed.
- **Login:** the admin of `ADMIN_EMAIL` with the `ADMIN_PASSWORD` password (both only apply on first boot;
  afterwards change the password under **Ajustes & Conta**), or through SSO with the project's admin role. A
  database created before this version keeps the `admin@mockforge.com` admin: it still signs in with its password,
  but that e-mail is not treated as confirmed (it does not match SSO and gets no reset link).

#### E-mail sending

MockForge sends two e-mails: the signup confirmation link and the password reset link. There are two ways out,
picked by the environment:

| Set | Path |
|---|---|
| `NOTIFIER_URL` **and** `NOTIFIER_KEY` | A mail-sending service compatible with the Notifier API. `SMTP_*` is ignored. |
| neither, plus `SMTP_HOST` and a sender | SMTP, straight to your mail server. |
| only one of the two, a URL that is not `https` (except `localhost`/`127.0.0.1`), or an invalid timeout | Configuration error: no e-mail is sent (SMTP does not silently take over), password signup and reset are off, and the reason is logged at startup. |

What MockForge expects from the service:

- `POST {NOTIFIER_URL}/api/v1/mensagens` with `Authorization: Bearer <NOTIFIER_KEY>` and the JSON body
  `{"para": ["person@example.com"], "assunto": "...", "texto": "...", "html": "..."}` (recipients, subject, plain text
  and HTML). The sender address is the service's: MockForge does not choose it, and `SMTP_FROM` does not apply.
- Any `2xx` answer (the service answers `202`) means the message was **accepted into the service's queue**, not that
  it was delivered; delivery and its retries belong to the service.
- Both links go with an `Idempotency-Key` header derived from the link's token, so the same link is never sent
  twice. Asking for the link again issues a new token and a new key.
- A network error, a timeout or a `5xx` gets one immediate retry with the same `Idempotency-Key`. `4xx` answers and
  `429` (sending limit) are not retried. A failure never changes what the signup or reset screen answers; the
  person can ask for the link again.
- The key, the recipient address and the message content never go to the log: only the status and the service's
  error code do.

`EMAIL_MAX_PER_HOUR` and the one-e-mail-per-minute-per-recipient limit apply on both paths.

#### Public signup and isolation

- Off by default. `SIGNUP_ENABLED=true` turns it on; without e-mail sending, only the SSO path.
- The signup request takes only the e-mail. The account is created when the person opens the link (24 h, single
  use) and picks a name and a password. The password reset link lasts 1 h.
- Every account starts with a workspace of its own. Mocks of public-signup accounts answer at
  `/w/<workspace id>/<path>`; the host root stays with the workspaces of whoever runs the instance.
- Under **Ajustes & Conta** a person links the account to SSO (going to SSO and back) and unlinks it by confirming
  the password.
- The admin sees the accounts, how much each one uses, and can disable an account: it can no longer sign in and
  its mocks go offline, with nothing deleted.

---

## 📝 Example JSON Input

Paste any JSON example into the **JSON Model & Schema** tab:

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

MockForge automatically preserves strict primitive types (numbers stay numbers) and generates valid matching domain mock data.

---

## 🤝 Contributing

Contributions from all over the world are welcome! Whether you are fixing a bug, adding generator presets, or translating documentation into new languages.

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'feat: add awesome new feature'`)
4. Push to the branch (`git checkout -b feature/amazing-feature`)
5. Open a Pull Request

---

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

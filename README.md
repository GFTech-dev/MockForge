# 🚀 MockForge - Dynamic Mock Server Engine & Visual Dashboard

🌐 **Language / Idioma / Idioma:**
[English](README.md) | [Português (Brasil)](README.pt-BR.md) | [Español](README.es.md)

---

[![CI/CD Docker Build](https://github.com/viniciusfurtado/mockforge/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/viniciusfurtado/mockforge/actions/workflows/docker-publish.yml)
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
      - ADMIN_PASSWORD=set-a-strong-password
    volumes:
      - ./data:/app/data
```

Access the Web Dashboard at: **`http://localhost:3001`**

#### 🔐 First login

- User: **`admin@mockforge.com`** (or the value of `ADMIN_EMAIL`).
- Password: the value of `ADMIN_PASSWORD` (at least 8 characters). Without it, MockForge generates a random password and prints it **once** in the container log (`docker logs mockforge`). Change it under **Ajustes & Conta**.
- There is no hardcoded default password.

#### ⚙️ Environment variables

| Variable | Purpose |
|---|---|
| `ADMIN_PASSWORD` | Password of the admin created on first boot. |
| `ADMIN_EMAIL` | E-mail of the admin created on first boot (default `admin@mockforge.com`). |
| `JWT_SECRET` | Session signing secret (32+ random characters). Without it, a secret is generated and stored in `data/.jwt-secret`. |
| `ALLOWED_ORIGIN` | Comma-separated origins allowed to call the `/_admin` API cross-site. Unset = same-origin only. Mock routes stay open to any origin. |
| `COOKIE_SECURE` | `true` to mark the session cookie as `Secure` (use behind HTTPS). |
| `TRUST_PROXY` | Networks whose `X-Forwarded-For` is trusted (real client IP). Empty or `true`: loopback and the k3s pod network (`10.42.0.0/16`, where the cluster Traefik connects from); `false`: none; or a comma-separated list of IPs/CIDRs. Never trusts any origin. |
| `PUBLIC_URL` | Public dashboard address (e.g. `https://mock.example.com`); required for SSO sign-in. |
| `SSO_ISSUER`, `SSO_CLIENT_ID`, `SSO_CLIENT_SECRET` | Optional company SSO (OIDC, e.g. Zitadel): adds "Sign in with GFTech SSO". Redirect URI `{PUBLIC_URL}/_admin/auth/sso/callback`. Only users that already exist with the same (verified) email get in. |
| `SSO_PROJECT_ID`, `SSO_REQUIRED_ROLE`, `SSO_ONLY` | Project id (roles in the token), the role required to get in, and `true` to turn password sign-in off. |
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

### 4. Railway

Production instance: **https://mockforge-production-9f1db2c2.up.railway.app** (Railway project `mockforge`,
auto-deployed from the `main` branch).

- **Build:** the root `Dockerfile`. Healthcheck `/_admin/health`, restart on failure (5 retries).
- **Volume** at `/data`, with `DB_PATH=/data/mockforge.db`. The volume is mounted as root and the image runs as
  `node`, so set `RAILWAY_RUN_UID=0`.
- **Variables:** `PORT=3001` (Railway injects `PORT`; pin it to match the domain's target port), `ADMIN_PASSWORD`,
  `JWT_SECRET`, `COOKIE_SECURE=true`, `TRUST_PROXY=<network the Railway proxy connects from>` (`true` now means only loopback and `10.42.0.0/16`). `ALLOWED_ORIGIN` stays empty: dashboard and API share one domain.
- **Presentation page:** `LANDING_PAGE=true` (plus `PUBLIC_URL=https://mockforge-production-9f1db2c2.up.railway.app` for
  link previews). Railway restarts the service when the variable is saved; no new build needed.
- **Login:** `admin@mockforge.com` with the `ADMIN_PASSWORD` password. The `ADMIN_PASSWORD` and `JWT_SECRET` values
  are in `.env.railway` at the root of the local clone (not in git). The password only applies on first boot;
  afterwards change it under **Ajustes & Conta**.
- **CLI:** `railway variable set ...`; in Git Bash on Windows, prefix any command with a path (`/data`) with
  `MSYS_NO_PATHCONV=1`, otherwise it becomes `C:/Program Files/Git/data`.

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

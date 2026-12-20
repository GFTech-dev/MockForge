# 🚀 MockForge - Motor de Servidor Mock Dinámico & Panel Visual

🌐 **Language / Idioma / Idioma:**
[English](README.md) | [Português (Brasil)](README.pt-BR.md) | [Español](README.es.md)

---

[![CI/CD Docker Build](https://github.com/viniciusfurtado/mockforge/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/viniciusfurtado/mockforge/actions/workflows/docker-publish.yml)
[![Docker Image](https://img.shields.io/badge/Docker-Docker%20Hub-blue?logo=docker)](https://hub.docker.com/r/devfurtado/mockforge)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**MockForge** es una solución completa y de alto rendimiento para la simulación de APIs inestables, en desarrollo o de terceros.
Recibe la estructura de cualquier modelo o contrato de documentación (JSON / OpenAPI / Schemas) y genera automáticamente datos falsos realistas (nombres, correos electrónicos, UUIDs, identificadores, precios, fechas, códigos) mediante **Faker**, con **persistencia stateful en SQLite**, **ajuste fino de tipos de campo** e **ingeniería de caos** (simulación de latencia y errores).

---

## 📸 Capturas

Panel de administración ejecutándose localmente con los tres mocks de ejemplo.

| | |
|---|---|
| ![Inicio de sesión](docs/prints/01-login.png) **Inicio de sesión** | ![Configuración del mock: ruta, método, modo (SQLite con estado o Faker dinámico), estado, latencia y caos](docs/prints/02-configuracoes.png) **Configuración del mock: ruta, método, modo (SQLite con estado o Faker dinámico), estado, latencia y caos** |
| ![Modelo JSON y schema usados para generar los datos](docs/prints/03-modelo-json.png) **Modelo JSON y schema usados para generar los datos** | ![Tipado de los campos y elección del generador](docs/prints/04-overrides.png) **Tipado de los campos y elección del generador** |
| ![Probador: envía la petición y muestra los headers y el cuerpo generado](docs/prints/08-playground-faker.png) **Probador: envía la petición y muestra los headers y el cuerpo generado** | ![Telemetría y logs de las llamadas](docs/prints/06-logs.png) **Telemetría y logs de las llamadas** |
| ![Historial de versiones de cada mock](docs/prints/07-versoes.png) **Historial de versiones de cada mock** | ![Configuración de acceso (perfil, workspaces y usuarios)](docs/prints/09-ajustes.png) **Configuración de acceso (perfil, workspaces y usuarios)** |

---

## 🏗️ Arquitectura

```mermaid
flowchart TD
    subgraph Container [Contenedor Docker]
        UI[Panel Web Admin - React + Monaco Editor]
        API[Motor Mock Server - Fastify + TypeScript]
        DB[(Base de datos SQLite Stateful)]
        
        UI <-->|Gestiona Mocks & Reglas| API
        API <-->|Persiste Registros & Logs| DB
    end

    Dev[Desarrollador / QA] -->|Navegador| UI
    App[Aplicación Cliente / Móvil / Frontend] -->|Llamadas HTTP GET / POST / PUT / DELETE| API
```

---

## ✨ Características Principales

- **🎨 Panel Web Visual Integrado**:
  - Editor de código tipo VS Code (**Monaco Editor**) con resaltado de sintaxis.
  - **Barra lateral colapsable** para maximizar el espacio de trabajo.
  - **Navegación de pestañas con flechas** (`<` y `>`).
  - **Playground tipo Postman** integrado para probar peticiones en tiempo real.
  - Panel de telemetría con filtrado de registros por mock específico y limpieza de historial.

- **🎯 Ajuste Fino de Tipos de Campo (Field Overrides)**:
  - Extrae automáticamente todos los campos de tu JSON en una tabla interactiva.
  - Personaliza el generador de cada campo: CNPJ, CPF, UUID, Cadena Numérica, Código Alfanumérico, Correo Electrónico, Nombre Completo, Empresa, Fechas, Moneda, Enteros, Booleanos.

- **⚙️ 3 Modos de Operación por Ruta**:
  - **🎲 Dynamic Faker**: Genera datos dinámicos y realistas en cada petición `GET`.
  - **💾 Stateful SQLite**: Simula el comportamiento de una base de datos real (`POST` guarda en SQLite; `GET` consulta guardados; `PUT/DELETE` actualizan y eliminan).
  - **📌 Estático**: Devuelve una respuesta JSON fija configurada.

- **⚡ Ingeniería de Caos & Simulación de Latencia**:
  - **Latencia Artificial**: Configurable de `0ms` a `5000ms`.
  - **Simulación de Errores**: Porcentaje configurable (`0%` a `100%`) de respuestas `500 Internal Server Error`.

---

## 📦 Guía de Instalación

### 1. Direct Pull de Docker Hub (Recomendado)

#### 🛡️ Imagen Multi-Tenant / Autenticada (Recomendado):
```bash
docker run -d \
  -p 3001:3001 \
  -e ADMIN_PASSWORD='defina-una-contrasena-fuerte' \
  -v $(pwd)/data:/app/data \
  --name mockforge \
  devfurtado/mockforge:latest
```

> 🔑 **Primer acceso:**
> - **Correo:** `admin@mockforge.com` (o el valor de `ADMIN_EMAIL`)
> - **Contraseña:** el valor de `ADMIN_PASSWORD` (mínimo 8 caracteres). Si no se define, MockForge genera una contraseña aleatoria y la muestra **una sola vez** en el log del contenedor (`docker logs mockforge`). No existe contraseña predeterminada.
>
> Otras variables: `JWT_SECRET` (secreto de sesión; si falta, se genera y guarda en `data/.jwt-secret`), `ALLOWED_ORIGIN` (orígenes permitidos para `/_admin`), `COOKIE_SECURE=true` (detrás de HTTPS), `TRUST_PROXY` (redes cuyo `X-Forwarded-For` se acepta: vacío o `true` = loopback y `10.42.0.0/16`, la red de pods del k3s; `false` = ninguna; o una lista de IPs/CIDRs).
> `LANDING_PAGE=true` muestra una página de presentación de MockForge (en portugués de Brasil) en la raíz para quien no ha iniciado sesión, con el comando Docker y el botón **Entrar**, que lleva al login. Desactivada por defecto: sin ella, la raíz abre el login como siempre. Quien ya tiene sesión va directo al panel en ambos casos. Se lee al arrancar el servidor, sin reconstruir la imagen. Con `PUBLIC_URL`, la página también tiene `og:url` y `og:image` para vistas previas de enlaces.
> Inicio de sesión por el SSO de la empresa (opcional, OIDC/Zitadel): `PUBLIC_URL`, `SSO_ISSUER`, `SSO_CLIENT_ID` y `SSO_CLIENT_SECRET` (redirección `{PUBLIC_URL}/_admin/auth/sso/callback`); solo entra quien ya tiene usuario con el mismo correo verificado. `SSO_PROJECT_ID` + `SSO_REQUIRED_ROLE` exigen un rol y `SSO_ONLY=true` desactiva la contraseña.
>
> El contenedor se ejecuta con el usuario sin privilegios `node` (uid 1000). Si `./data` pertenece a otro usuario: `sudo chown -R 1000:1000 ./data`.

#### 🚀 Etiqueta Legada sin Autenticación:
```bash
docker run -d \
  -p 3001:3001 \
  -v $(pwd)/data:/app/data \
  --name mockforge \
  devfurtado/mockforge:v1.0.0
```

#### En Portainer / Docker Compose Stack:
```yaml
services:
  mockforge:
    image: devfurtado/mockforge:latest
    container_name: mockforge
    restart: unless-stopped
    ports:
      - "3001:3001"
    environment:
      - ADMIN_PASSWORD=defina-una-contrasena-fuerte
    volumes:
      - ./data:/app/data
```

Accede al Panel Web en: **`http://localhost:3001`**

---

### 2. GitHub Container Registry (GHCR)

El workflow `docker-publish.yml` publica la misma imagen en `ghcr.io/gftech-dev/mockforge`. El paquete es privado de la
organización: antes del `docker run`, inicia sesión con `docker login ghcr.io` usando un token con `read:packages`.

```bash
docker run -d \
  -p 3001:3001 \
  -v $(pwd)/data:/app/data \
  --name mockforge \
  ghcr.io/gftech-dev/mockforge:latest
```

---

### 3. Desarrollo Local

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
npm run dev
```

---

### 4. Railway

Instancia en producción: **https://mockforge-production-9f1db2c2.up.railway.app** (proyecto `mockforge` en Railway,
despliegue automático desde la rama `main`).

- **Build:** el `Dockerfile` de la raíz. Healthcheck `/_admin/health`, reinicio ante fallo (5 intentos).
- **Volumen** en `/data`, con `DB_PATH=/data/mockforge.db`. El volumen se monta como root y la imagen corre como
  `node`, así que use `RAILWAY_RUN_UID=0`.
- **Variables:** `PORT=3001` (Railway inyecta `PORT`; fíjelo para que coincida con el puerto del dominio),
  `ADMIN_PASSWORD`, `JWT_SECRET`, `COOKIE_SECURE=true`, `TRUST_PROXY=<red desde la que conecta el proxy de Railway>` (`true` ahora vale solo loopback y `10.42.0.0/16`). `ALLOWED_ORIGIN` queda vacío: panel y API
  comparten dominio.
- **Página de presentación:** `LANDING_PAGE=true` (y `PUBLIC_URL=https://mockforge-production-9f1db2c2.up.railway.app`
  para las vistas previas de enlaces). Railway reinicia el servicio al guardar la variable; no hace falta otro build.
- **Acceso:** `admin@mockforge.com` con la contraseña de `ADMIN_PASSWORD`. Los valores de `ADMIN_PASSWORD` y
  `JWT_SECRET` están en `.env.railway` en la raíz del clon local (fuera de git). La contraseña solo vale en el primer
  arranque; después, cámbiela en **Ajustes & Conta**.
- **CLI:** `railway variable set ...`; en Git Bash de Windows, anteponga `MSYS_NO_PATHCONV=1` a cualquier comando con
  una ruta (`/data`), si no se convierte en `C:/Program Files/Git/data`.

---

## 📝 Ejemplo de Estructura JSON

Pega cualquier JSON de ejemplo en la pestaña **Modelo JSON & Schema**:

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

MockForge preserva estrictamente los tipos primitivos (los números siguen siendo números) y genera datos coherentes.

---

## 🤝 Cómo Contribuir

¡Las contribuciones de desarrolladores de todo el mundo son bienvenidas! Ya sea solucionando errores, agregando nuevos generadores o traduciendo la documentación a nuevos idiomas.

1. Haz un Fork del repositorio
2. Crea tu rama de características (`git checkout -b feature/nueva-caracteristica`)
3. Realiza tus cambios (`git commit -m 'feat: agregar nueva caracteristica'`)
4. Haz push a la rama (`git push origin feature/nueva-caracteristica`)
5. Abre un Pull Request

---

## 📄 Licencia

Este proyecto está bajo la Licencia MIT - consulta el archivo [LICENSE](LICENSE) para más detalles.

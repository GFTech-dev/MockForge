# 🚀 MockForge - Motor de Servidor Mock Dinámico & Panel Visual

🌐 **Language / Idioma / Idioma:**
[English](README.md) | [Português (Brasil)](README.pt-BR.md) | [Español](README.es.md)

---

[![CI/CD Docker Build](https://github.com/GFTech-dev/MockForge/actions/workflows/docker-publish.yml/badge.svg)](https://github.com/GFTech-dev/MockForge/actions/workflows/docker-publish.yml)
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
  -e ADMIN_EMAIL='usted@ejemplo.com' \
  -e ADMIN_PASSWORD='defina-una-contrasena-fuerte' \
  -v $(pwd)/data:/app/data \
  --name mockforge \
  devfurtado/mockforge:latest
```

> 🔑 **Primer acceso:**
> - **Correo:** el definido en `ADMIN_EMAIL`. Ya no existe correo predeterminado: sin esa variable no se crea ningún administrador en el primer arranque (el log lo avisa) y el primer administrador solo entra por el SSO, con el rol de administrador del proyecto. Las instalaciones antiguas conservan el administrador que ya tenían.
> - **Contraseña:** el valor de `ADMIN_PASSWORD` (mínimo 8 caracteres). Si no se define, MockForge genera una contraseña aleatoria y la muestra **una sola vez** en el log del contenedor (`docker logs mockforge`). No existe contraseña predeterminada.
>
> Otras variables: `JWT_SECRET` (secreto de sesión; si falta, se genera y guarda en `data/.jwt-secret`), `ALLOWED_ORIGIN` (orígenes permitidos para `/_admin`), `COOKIE_SECURE=true` (detrás de HTTPS), `TRUST_PROXY` (redes cuyo `X-Forwarded-For` se acepta: vacío o `true` = loopback y `10.42.0.0/16`, la red de pods del k3s; `false` = ninguna; o una lista de IPs/CIDRs).
> `LANDING_PAGE=true` muestra una página de presentación de MockForge (en portugués de Brasil) en la raíz para quien no ha iniciado sesión, con el comando Docker y el botón **Entrar**, que lleva al login. Desactivada por defecto: sin ella, la raíz abre el login como siempre. Quien ya tiene sesión va directo al panel en ambos casos. Se lee al arrancar el servidor, sin reconstruir la imagen. Con `PUBLIC_URL`, la página también tiene `og:url` y `og:image` para vistas previas de enlaces.
> Inicio de sesión por el SSO de la empresa (opcional, OIDC/Zitadel): `PUBLIC_URL`, `SSO_ISSUER`, `SSO_CLIENT_ID` y `SSO_CLIENT_SECRET` (redirección `{PUBLIC_URL}/_admin/auth/sso/callback`); el correo del SSO debe estar verificado; la cuenta se asocia primero por el identificador del SSO (`sub`) y, la primera vez, por el correo, solo si el correo del usuario local está confirmado. `SSO_PROJECT_ID` + `SSO_REQUIRED_ROLE` exigen un rol (leído solo de la claim de ese proyecto) y `SSO_ONLY=true` desactiva la contraseña. `SSO_NAME` es el nombre del proveedor en los botones ("Entrar com {SSO_NAME}"; por defecto `SSO`). `SUPPORT_EMAIL` (opcional, sin valor por defecto, p. ej. `suporte@exemplo.com`) es el correo de soporte de la instancia: con él, los avisos de la pantalla de entrar que mandan hablar con alguien (cuenta desactivada, sin permiso, sin usuario, cuenta sin confirmar) muestran el correo como enlace `mailto:`; sin él, o con un valor que no es un correo, los avisos quedan como siempre. `SSO_ADMIN_ROLE` (por defecto `admin`) es el rol del proyecto que da el perfil de administrador; quien lo pierde deja de serlo en el siguiente inicio de sesión.
> Registro público (desactivado por defecto): `SIGNUP_ENABLED=true`. Quien entra por el SSO sin usuario recibe una cuenta común con un workspace propio; con SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`; puerto 587 con STARTTLS) y `PUBLIC_URL` hay también registro por correo y contraseña con confirmación del correo, y recuperación de contraseña. En lugar de SMTP, el correo puede salir por un servicio de envío compatible con la API de Notifier: `NOTIFIER_URL` (dirección base, solo `https`, p. ej. `https://notifier.example.com`) y `NOTIFIER_KEY` (clave de la aplicación, secreta); con las dos definidas se usa el servicio y `SMTP_*` se ignora, y con solo una no se envía ningún correo (el motivo aparece en el log al arrancar). `NOTIFIER_TIMEOUT_SECONDS` (por defecto `10`) es el tiempo máximo de la petición; el contrato está en el README en portugués o inglés. Esas cuentas tienen cuotas (`QUOTA_*`, vea el README en portugués o inglés) y sus mocks responden en `/w/<id del workspace>/...`. El administrador puede desactivar una cuenta.
>
> El contenedor se ejecuta con el usuario sin privilegios `node` (uid 1000). Si `./data` pertenece a otro usuario: `sudo chown -R 1000:1000 ./data`.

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
      - ADMIN_EMAIL=usted@ejemplo.com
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

### 4. Instancia publicada (Pilar)

Instancia en producción: **https://mockforge.apps.gftech.dev.br** (staging:
https://mockforge-staging.apps.gftech.dev.br). Corre en el clúster de Pilar y la publica el pipeline de Pilar:
`develop` → `release` → `main`, con Pilar promoviendo la misma imagen de un entorno al siguiente.

- **Build:** `apps/web/Dockerfile`, construido por `build.yml`. El contenedor escucha en el puerto `8080`.
  Comprobación de salud en `/_admin/health`.
- **Base de datos:** el servicio tiene un componente `postgres` (`catalog.yaml`). MockForge usa Postgres cuando
  `DATABASE_URL` está definida, así que no hace falta volumen.
- **Variables:** `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `JWT_SECRET`, `COOKIE_SECURE=true` y `TRUST_PROXY` (vacío o `true` cubre
  loopback y `10.42.0.0/16`, desde donde conecta el Traefik del clúster). `ALLOWED_ORIGIN` queda vacío: panel y API
  comparten dominio.
- **Página de presentación:** `LANDING_PAGE=true` (y `PUBLIC_URL=https://mockforge.apps.gftech.dev.br` para las
  vistas previas de enlaces). Se lee cuando arranca el servidor; no hace falta otro build.
- **Acceso:** el administrador de `ADMIN_EMAIL` con la contraseña de `ADMIN_PASSWORD` (ambas solo valen en el
  primer arranque; después, cambie la contraseña en **Ajustes & Conta**), o por el SSO con el rol de administrador
  del proyecto. Una base creada antes de esta versión conserva el administrador `admin@mockforge.com`: sigue
  entrando con su contraseña, pero ese correo no se trata como confirmado.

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

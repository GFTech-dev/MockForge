# contexto: raiz
# STAGE 1: build do frontend (React + Vite)
FROM node:24-bookworm-slim AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
# Lint e testes antes de compilar: erro de um deles não deixa a imagem sair (avisos do lint passam).
RUN npm run lint && npm test && npm run build

# STAGE 2: build do backend (TypeScript)
FROM node:24-bookworm-slim AS backend-builder
WORKDIR /app
COPY backend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY backend/ ./
# Lint, typecheck e testes do backend antes de compilar: a imagem não sai se algum falhar (o CI só monta a imagem).
RUN npm run lint && npm run typecheck && npm test
RUN npm run build && npm prune --omit=dev

# STAGE 3: imagem final (sem compiladores nem dependências de desenvolvimento)
FROM node:24-bookworm-slim AS final
ENV NODE_ENV=production \
    PORT=8080 \
    DB_PATH=/app/data/mockforge.db
WORKDIR /app

COPY --from=backend-builder --chown=node:node /app/package.json ./
COPY --from=backend-builder --chown=node:node /app/node_modules ./node_modules
COPY --from=backend-builder --chown=node:node /app/dist ./dist
COPY --from=frontend-builder --chown=node:node /app/frontend/dist ./public

# Pasta do volume SQLite, gravável pelo usuário sem privilégios "node" (uid 1000)
RUN mkdir -p /app/data && chown node:node /app/data
USER node

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/_admin/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/index.js"]

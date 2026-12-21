import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
// Em desenvolvimento (npm run dev), o painel e os mocks são servidos pelo backend em :3001.
// O proxy mantém tudo same-origin, como em produção (o cookie de sessão depende disso).
const backend = process.env.MOCKFORGE_BACKEND || 'http://localhost:3001'

// Em produção quem liga a landing é o backend (LANDING_PAGE=true injeta a meta no index.html servido). No
// `npm run dev`, o Vite serve o próprio index.html: LANDING_PAGE=true npm run dev faz a mesma injeção. Não vale no build.
const landingInDev: Plugin = {
  name: 'mockforge-landing-dev',
  apply: 'serve',
  transformIndexHtml: (html) =>
    process.env.LANDING_PAGE === 'true' ? html.replace('</head>', '  <meta name="mockforge-landing" content="on" />\n  </head>') : html
}

export default defineConfig({
  plugins: [react(), landingInDev],
  server: {
    proxy: {
      '/_admin': backend,
      '/api': backend
    }
  }
})

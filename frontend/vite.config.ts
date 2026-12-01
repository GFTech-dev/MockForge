import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
// Em desenvolvimento (npm run dev), o painel e os mocks são servidos pelo backend em :3001.
// O proxy mantém tudo same-origin, como em produção (o cookie de sessão depende disso).
const backend = process.env.MOCKFORGE_BACKEND || 'http://localhost:3001'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/_admin': backend,
      '/api': backend
    }
  }
})

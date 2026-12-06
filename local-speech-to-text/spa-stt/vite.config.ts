import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// El mismo puerto en desarrollo y en la versión compilada: el core solo acepta
// orígenes conocidos y el permiso del micrófono se guarda por origen.
const server = { host: '127.0.0.1', port: 5173, strictPort: true }

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server,
  preview: server,
  test: {
    include: ['test/**/*.test.{ts,tsx}'],
    environment: 'jsdom',
    restoreMocks: true,
    unstubGlobals: true,
  },
})

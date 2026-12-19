import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
  server: {
    port: 5173,
    // Frontend calls /api/... ; Vite forwards to FastAPI so there are no CORS headaches.
    proxy: { '/api': 'http://127.0.0.1:8000' },
  },
})

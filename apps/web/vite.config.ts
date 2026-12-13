import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'
import { defineConfig } from 'vite'

// The dev server forwards /api to the FastAPI backend on port 8000.
// base './': built asset URLs are relative, so the app also works under Home Assistant's ingress
// path (the server sets <base href> in index.html).
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  server: {
    host: true,
    proxy: { '/api': 'http://localhost:8000' },
  },
})

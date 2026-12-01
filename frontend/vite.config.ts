import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: false, // Allow Vite to use alternative ports if 5173 is taken
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
        secure: false
      },
      // Shared recap links: the backend adds link-preview tags to the app page.
      '^/r/[0-9a-fA-F-]{36}/?$': {
        target: 'http://localhost:3001',
        secure: false
      }
    }
  }
})

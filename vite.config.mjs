import { defineConfig } from 'vite'

const apiTarget = 'http://127.0.0.1:3001'

export default defineConfig({
  base: '/semester-1_final-project/',
  server: {
    host: '0.0.0.0',
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
      },
    },
  },
  preview: {
    host: '0.0.0.0',
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
      },
    },
  },
})

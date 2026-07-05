import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@poetry/core': path.resolve(__dirname, 'packages/core/src/index.ts'),
    },
  },
})

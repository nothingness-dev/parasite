import { defineConfig } from 'vite'

export default defineConfig({
  base: '/build/',
  publicDir: false,
  build: {
    target: 'es2022',
    outDir: 'public/build',
    manifest: 'manifest.json',
    rollupOptions: { input: 'client/main.ts' }
  }
})

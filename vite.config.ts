// Copyright (c) 2026 KOLAB. All rights reserved.
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Относительные пути: сборку можно открыть с любого хостинга (GitHub Pages, свой домен)
  base: './',
  resolve: {
    // @breezystack/lamejs 1.2.6 has a typo in its "exports" (lampjs.js); point at its real ES build.
    alias: { '@breezystack/lamejs': fileURLToPath(new URL('./node_modules/@breezystack/lamejs/dist/lamejs.js', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'supabase/functions/**/*.test.ts'],
  },
})

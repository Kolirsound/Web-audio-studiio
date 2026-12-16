// Copyright (c) 2026 KOLAB. All rights reserved.
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Относительные пути: сборку можно открыть с любого хостинга (GitHub Pages, свой домен)
  base: './',
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'supabase/functions/**/*.test.ts'],
  },
})

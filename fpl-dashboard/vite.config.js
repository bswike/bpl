import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { restore } from './scripts/family-parts.mjs'
import { sectionPages } from './scripts/section-pages.mjs'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), sectionPages(), {
    name: 'family-assets',
    configResolved() { if (!process.env.VITEST) restore() },
  }],
  test: {
    environment: 'node',
    include: ['src/**/*.test.js'],
  },
})

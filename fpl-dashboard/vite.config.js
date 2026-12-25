import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { restore } from './scripts/family-parts.mjs'
import { prepareWadeVideo } from './scripts/wade-video.mjs'
import { prepareMomAndDadVideo } from './scripts/momanddad-video.mjs'
import { sectionPages } from './scripts/section-pages.mjs'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), sectionPages(), {
    name: 'family-assets',
    configResolved() { if (!process.env.VITEST) restore() },
  }, {
    name: 'wade-video',
    configResolved() { if (!process.env.VITEST) prepareWadeVideo() },
  }, {
    name: 'momanddad-video',
    configResolved() { if (!process.env.VITEST) prepareMomAndDadVideo() },
  }],
  test: {
    environment: 'node',
    include: ['src/**/*.test.js'],
  },
})

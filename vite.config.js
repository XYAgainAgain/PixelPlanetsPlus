import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'

// data-pg-only tags are the static Tailwind build Pinegrow's offline preview needs; strip them so Vite never serves/ships them
const stripPgOnly = () => ({
  name: 'strip-pg-only',
  // 'pre' runs before Vite's asset scan, so the stripped stylesheet isn't bundled
  transformIndexHtml: {
    order: 'pre',
    handler: (html) => html.replace(/<[^>]*\bdata-pg-only\b[^>]*>\s*/g, ''),
  },
})

// Relative asset paths for GitHub Pages project hosting
export default defineConfig({
  base: './',
  plugins: [tailwindcss(), stripPgOnly()],
  build: {
    rolldownOptions: {
      output: {
        // Separate chunk: three changes far less often, so it stays cached across deploys
        codeSplitting: { groups: [{ name: 'three', test: /[\\/]node_modules[\\/]three[\\/]/ }] },
      },
    },
  },
})

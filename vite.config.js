import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'

// Relative asset paths for GitHub Pages project hosting
export default defineConfig({
  base: './',
  plugins: [tailwindcss()],
  build: {
    rolldownOptions: {
      output: {
        // Separate chunk: three changes far less often, so it stays cached across deploys
        codeSplitting: { groups: [{ name: 'three', test: /[\\/]node_modules[\\/]three[\\/]/ }] },
      },
    },
  },
})

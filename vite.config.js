import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'

// Relative asset paths for GitHub Pages project hosting
export default defineConfig({
  base: './',
  plugins: [tailwindcss()],
  // A file that another program holds open crashes the watcher on Windows
  server: { watch: { ignored: ['**/.dev/**'] } },
  build: {
    rolldownOptions: {
      output: {
        // three changes rarely, so a separate chunk stays cached across deploys
        codeSplitting: { groups: [{ name: 'three', test: /[\\/]node_modules[\\/]three[\\/]/ }] },
      },
    },
  },
})

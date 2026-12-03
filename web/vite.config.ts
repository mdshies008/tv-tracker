import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base './' makes every asset URL relative, so the same build works on GitHub Pages
// whether it is served from https://user.github.io/ or https://user.github.io/repo-name/
export default defineConfig({
  base: './',
  plugins: [react()],
})

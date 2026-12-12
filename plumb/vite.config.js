import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { rmSync } from 'node:fs'
import { resolve } from 'node:path'

// public/dev-scan holds test photos for local tuning; they never ship.
const dropDevFiles = {
  name: 'drop-dev-files',
  apply: 'build',
  closeBundle() {
    rmSync(resolve(__dirname, 'dist/dev-scan'), { recursive: true, force: true })
  },
}

export default defineConfig({
  plugins: [react(), dropDevFiles],
  base: './',
  server: { port: 5173 },
})

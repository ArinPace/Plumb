import { defineConfig, loadEnv } from 'vite'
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

const localApi = {
  name: 'plumb-local-api',
  apply: 'serve',
  async configureServer(server) {
    await install(server)
  },
  async configurePreviewServer(server) {
    await install(server)
  },
}
async function install(server) {
  const vars = loadEnv(server.config.mode, process.cwd(), ['PLUMB_', 'STRING_', 'RESEND_', 'OPENAI_', 'BILT_', 'PINTEREST_'])
  for (const [key, value] of Object.entries(vars)) process.env[key] ??= value
  const { apiMiddleware } = await import(new URL('./server/local.mjs', import.meta.url).href)
  apiMiddleware(server)
}

export default defineConfig({
  plugins: [react(), dropDevFiles, localApi],
  base: '/',
  server: {
    port: 5173,
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/server/**', '**/netlify/**'] },
  },
})

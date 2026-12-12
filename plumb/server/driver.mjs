import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { x } from 'tar'

let runtime
const root = ['server', 'plumb/server'].find((p) => existsSync(join(process.cwd(), p, 'driver.py')))
const localPython = () => !process.env.NETLIFY && !process.env.SITE_ID && process.env.PLUMB_BROWSER_PYTHON
export const hasDriver = () => root && (existsSync(join(root, 'browser-runtime.tar.gz')) || Boolean(localPython() && existsSync(localPython())))
async function install() {
  const path = await mkdtemp(join(tmpdir(), 'plumb-py-'))
  await x({ file: join(root, 'browser-runtime.tar.gz'), cwd: path })
  return path
}
export async function driveCart(job, signal, onStart) {
  const python = localPython()
  const path = python ? null : await (runtime ??= install().catch(err => { runtime = undefined; throw err }))
  const home = await mkdtemp('/tmp/plumb-cart-')
  try {
    const child = spawn(python || join(path, 'bin/python3.12'), ['-B', join(process.cwd(), root, 'driver.py')], {
      cwd: home,
      detached: true,
      stdio: ['pipe', 'pipe', 'ignore'],
      env: {
        ...(path ? { PYTHONHOME:path, LD_LIBRARY_PATH:join(path,'lib'), SSL_CERT_FILE:join(path,'lib/python3.12/site-packages/certifi/cacert.pem') } : {}),
        PATH: (path ? join(path, 'bin') : join(python, '..')) + ':/usr/bin:/bin',
        HOME: home,
        BH_RUNTIME_DIR: home,
        BH_TMP_DIR: home,
        TMPDIR: home,
        ANONYMIZED_TELEMETRY: 'false',
        BROWSER_USE_SETUP_LOGGING: 'false',
        BU_CAPTCHA_SOLVER: 'off',
      },
    })
    let started = false
    const stop = () => {
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {}
    }
    try {
      return await new Promise((resolve, reject) => {
        let output = ''
        child.once('error', reject)
        child.stdout.on('data', (buf) => {
          output += buf
          if (!started && output.includes('PLUMB_STARTED')) {
            started = true
            onStart()
          }
          if (output.length > 65536) stop()
        })
        child.once('close', () => {
          try {
            resolve(JSON.parse(output.split('PLUMB_RESULT ').at(-1).trim().split('\n')[0]))
          } catch {
            resolve({ error: 'driver' })
          }
        })
        child.stdin.on('error', () => {})
        child.stdin.end(JSON.stringify(job))
        signal.addEventListener('abort', stop, { once: true })
        if (signal.aborted) stop()
      })
    } finally {
      signal.removeEventListener('abort', stop)
    }
  } finally {
    await rm(home, { force: true, recursive: true })
  }
}

// Main-thread side of the vision worker: one shared worker, results cached per photo and task.

let worker = null
let seq = 0
const pending = new Map()
const cache = new Map()

function key(src, task) {
  // Cheap, stable fingerprint of a data URL.
  let h = 2166136261
  const step = Math.max(1, Math.floor(src.length / 4096))
  for (let i = 0; i < src.length; i += step) h = Math.imul(h ^ src.charCodeAt(i), 16777619)
  return `${task}:${src.length}:${h >>> 0}`
}

function getWorker() {
  if (worker) return worker
  worker = new Worker(new URL('./depth.worker.js', import.meta.url), { type: 'module' })
  worker.onmessage = (e) => {
    const msg = e.data
    const job = pending.get(msg.id)
    if (!job) return
    if (msg.type === 'progress') job.onProgress && job.onProgress(msg)
    else if (msg.type === 'result') {
      pending.delete(msg.id)
      job.resolve({ data: msg.data, w: msg.w, h: msg.h, labels: msg.labels })
    } else if (msg.type === 'error') {
      pending.delete(msg.id)
      job.reject(new Error(msg.message))
    }
  }
  worker.onerror = (e) => {
    for (const [, job] of pending) job.reject(new Error(e.message || 'The vision models could not start.'))
    pending.clear()
    worker = null
  }
  return worker
}

function run(task, src, onProgress, model) {
  const k = key(src, task) + (model ? ':' + model : '')
  if (cache.has(k)) return cache.get(k)
  const job = (async () => {
    const blob = await (await fetch(src)).blob()
    const base = new URL(import.meta.env.BASE_URL || './', window.location.href).href
    const id = ++seq
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject, onProgress })
      getWorker().postMessage({ type: 'run', id, blob, base, task, model })
    })
  })()
  cache.set(k, job)
  job.catch(() => cache.delete(k))
  return job
}

export const estimateDepth = (src, onProgress) => run('depth', src, onProgress)
export const segment = (src, onProgress, model) => run('segment', src, onProgress, model)

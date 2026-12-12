// Runs the two on-device vision models off the main thread. Model and runtime files ship with the app.
//   depth:   Depth Anything V2 Small, relative depth
//   segment: SegFormer-B4 trained on ADE20K, a 150-class label for every pixel (wall, floor, window, sofa…)
import { pipeline, env, RawImage, AutoProcessor, AutoModelForSemanticSegmentation } from '@huggingface/transformers'

const DEPTH_MODEL = 'onnx-community/depth-anything-v2-small'
const SEG_MODEL = 'Xenova/segformer-b4-finetuned-ade-512-512'
const MISSING = 'the vision models aren’t available on this host. Run Plumb from its folder to scan a room in 3D.'

let configured = false
function configure(base) {
  if (configured) return
  configured = true
  env.allowRemoteModels = false
  env.allowLocalModels = true
  env.localModelPath = new URL('models/', base).href
  env.useBrowserCache = false
  env.backends.onnx.wasm.wasmPaths = new URL('ort/', base).href
  env.backends.onnx.wasm.numThreads = 1
  env.backends.onnx.wasm.proxy = false
}

function progressReporter(id, stage) {
  const files = {}
  return (p) => {
    if (p.status === 'progress' && p.file) {
      files[p.file] = { loaded: p.loaded || 0, total: p.total || 0 }
      const loaded = Object.values(files).reduce((s, f) => s + f.loaded, 0)
      const total = Object.values(files).reduce((s, f) => s + f.total, 0)
      if (total > 0) self.postMessage({ type: 'progress', id, stage, progress: loaded / total })
    }
  }
}

const cache = {}
function once(name, make) {
  if (!cache[name]) {
    cache[name] = make().catch(() => {
      cache[name] = null
      throw new Error(MISSING)
    })
  }
  return cache[name]
}

const loadDepth = (id) =>
  once('depth', () => pipeline('depth-estimation', DEPTH_MODEL, { dtype: 'q8', device: 'wasm', progress_callback: progressReporter(id, 'loading') }))

const loadSeg = (id, name = SEG_MODEL) =>
  once('seg:' + name, async () => {
    const SEG_MODEL = name
    const opts = { progress_callback: progressReporter(id, 'loading-seg') }
    const [processor, model] = await Promise.all([
      AutoProcessor.from_pretrained(SEG_MODEL, opts),
      AutoModelForSemanticSegmentation.from_pretrained(SEG_MODEL, { ...opts, dtype: 'q8', device: 'wasm' }),
    ])
    return { processor, model, labels: model.config.id2label }
  })

async function runDepth(id, image) {
  const depth = await loadDepth(id)
  self.postMessage({ type: 'progress', id, stage: 'running', progress: 1 })
  const out = await depth(image)
  const t = out.predicted_depth
  const h = t.dims[t.dims.length - 2]
  const w = t.dims[t.dims.length - 1]
  const data = Float32Array.from(t.data)
  self.postMessage({ type: 'result', id, data, w, h }, [data.buffer])
}

async function runSegment(id, image, name) {
  const { processor, model, labels } = await loadSeg(id, name)
  self.postMessage({ type: 'progress', id, stage: 'running-seg', progress: 1 })
  const inputs = await processor(image)
  const { logits } = await model(inputs)
  const [, C, h, w] = logits.dims
  const src = logits.data
  const plane = w * h
  const map = new Uint8Array(plane)
  for (let p = 0; p < plane; p++) {
    let best = 0, bv = -Infinity
    for (let c = 0; c < C; c++) {
      const v = src[c * plane + p]
      if (v > bv) { bv = v; best = c }
    }
    map[p] = best
  }
  const names = Array.from({ length: C }, (_, i) => String(labels[i] || '').trim())
  self.postMessage({ type: 'result', id, data: map, w, h, labels: names }, [map.buffer])
}

self.onmessage = async (e) => {
  const { type, id, blob, base, task = 'depth', model } = e.data || {}
  if (type !== 'run') return
  try {
    configure(base)
    const seg = task === 'segment'
    self.postMessage({ type: 'progress', id, stage: seg ? 'loading-seg' : 'loading', progress: cache[seg ? 'seg:' + (model || SEG_MODEL) : 'depth'] ? 1 : 0 })
    const image = await RawImage.fromBlob(blob)
    if (seg) await runSegment(id, image, model || SEG_MODEL)
    else await runDepth(id, image)
  } catch (err) {
    self.postMessage({ type: 'error', id, message: (err && err.message) || String(err) })
  }
}

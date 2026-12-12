// Vite copies onnxruntime's WASM into assets/ because the library references it with new URL().
// Plumb loads the runtime from ort/ instead (see src/lib/depth.worker.js), so the copy is dead weight.
import { readdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
const dir = join('dist', 'assets')
for (const f of readdirSync(dir)) if (/^ort-wasm.*\.wasm$/.test(f)) unlinkSync(join(dir, f))

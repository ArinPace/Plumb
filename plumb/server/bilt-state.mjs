import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { getStore } from '@netlify/blobs'
import { localStore } from './account.mjs'
import { homedir } from 'node:os'
import { join } from 'node:path'
export const digest = value => createHash('sha256').update(value).digest('hex')
export const biltSessionConfigured = () => (process.env.BILT_SESSION_SECRET?.trim().length || 0) >= 32
export function biltStore() {
  return process.env.NETLIFY || process.env.SITE_ID || globalThis.Netlify?.context
    ? getStore({ name: 'inlay-bilt', consistency: 'strong' })
    : localStore(join(homedir(), '.plumb', 'bilt-state'))
}
function key() {
  if (!biltSessionConfigured()) throw Error('Bilt session encryption is not configured')
  return createHash('sha256').update(process.env.BILT_SESSION_SECRET).digest()
}
export function seal(value) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key(), iv)
  return Buffer.concat([iv, cipher.update(JSON.stringify(value)), cipher.final(), cipher.getAuthTag()]).toString('base64url')
}
export function unseal(value) {
  try {
    const raw = Buffer.from(value, 'base64url'), decipher = createDecipheriv('aes-256-gcm', key(), raw.subarray(0,12))
    decipher.setAuthTag(raw.subarray(-16))
    return JSON.parse(Buffer.concat([decipher.update(raw.subarray(12,-16)), decipher.final()]))
  } catch { return null }
}

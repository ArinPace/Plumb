import { handle } from '../../server/api.mjs'
export default (request) => handle(request)
// Agent features run on Netlify Server. Avoid a catch-all Function that would
// intercept their requests before Server gets a chance to handle them.
export const config = { path: ['/api/status', '/api/account/*', '/api/watch', '/api/search', '/api/cart', '/api/bilt', '/api/bilt/*', '/api/hosted', '/api/hosted/*', '/api/pinterest/*', '/api/model', '/api/confirmation'] }

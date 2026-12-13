import { handle } from '../../server/api.mjs'
export default (request) => handle(request)
export const config = { path: '/api/*' }

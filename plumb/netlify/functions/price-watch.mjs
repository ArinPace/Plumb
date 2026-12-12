import { runPriceChecks } from '../../server/watch.mjs'

export const config = { schedule: '17 * * * *' }

export default async function priceWatch() {
  if (!(process.env.STRING_API_KEY || process.env.STRING_KEY)) return
  const count = await runPriceChecks()
  console.info('Price watch lists checked', count)
}

// Guest flows work on the deployed site. The optional OTP/save check runs on loopback only.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { preview } from 'vite'
import { exampleRoom } from '../src/lib/rooms.js'

const target = process.env.PLUMB_TEST_URL
if (!target) process.env.PLUMB_LOCAL_AUTH ??= '1' // Only the loopback preview accepts local test codes.
const server = target
  ? null
  : await preview({
      preview: { host: '127.0.0.1', port: 5178, strictPort: true },
    })
const base = target || 'http://127.0.0.1:5178'
const screenshots = process.env.PLUMB_SCREENSHOTS
const project = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('plumb.studio.v1')))
const shot = async (page, name) => {
  if (screenshots) {
    await mkdir(screenshots, { recursive: true })
    await page.screenshot({
      path: join(screenshots, name + '.png'),
      timeout: 20000,
    })
  }
}
async function hasDrawing(page) {
  return page.locator('.stage-canvas').evaluate((canvas) => {
    const small = document.createElement('canvas')
    small.width = 80
    small.height = 64
    const ctx = small.getContext('2d')
    ctx.drawImage(canvas, 0, 0, 80, 64)
    const data = ctx.getImageData(0, 0, 80, 64).data,
      colors = new Set()
    for (let i = 0; i < data.length; i += 4)
      if (data[i + 3] > 80) colors.add([data[i] >> 3, data[i + 1] >> 3, data[i + 2] >> 3].join(','))
    return colors.size > 22
  })
}
async function signedInspiration(context) {
  // This local browser has no String credential. Provide fixed search results and
  // exercise the actual signed interpreter, attach/remove controls and project persistence.
  const page = await context.newPage()
  const pin = { source: 'Pinterest', url: 'https://www.pinterest.com/pin/17944098512927269/',
    title: 'Cosmic bedroom', image: '', description: 'Midnight blue with silver accents' }
  const journal = { source: 'Architectural Digest',
    url: 'https://www.architecturaldigest.com/gallery/midcentury-modern-bedrooms-that-will-never-go-out-of-style',
    title: 'Midcentury bedrooms', image: '', description: 'Walnut furniture and linen' }
  await page.route('**/api/status', async route => {
    const response = await route.fetch()
    return route.fulfill({ json: { ...await response.json(), live: true } })
  })
  await page.route('**/api/inspiration', route => {
    const body = route.request().postDataJSON()
    if (['interpret', 'chat'].includes(body.action)) return route.continue()
    return route.fulfill({ json: { results: body.action === 'link' ? [journal] : [pin] } })
  })
  await page.goto(base)
  const click = name => page.getByRole('button', { name, exact: true }).first().click()
  if (await page.getByRole('button', { name: 'New room', exact: true }).isVisible()) {
    await click('New room')
    await click('Clear')
    await click('Explore with saved prices')
  }
  await page.getByRole('radio', { name: 'Bedroom' }).click()
  await click('Continue')
  if (await page.getByText('Choose furniture (optional)', { exact: true }).count()) await page.getByText('Choose furniture (optional)', { exact: true }).click()
  await click('Add Bed')
  await click('Continue')
  const field = page.getByLabel('Search room inspiration')
  await field.fill('space themed bedroom')
  await field.press('Enter')
  await click('Attach Cosmic bedroom')
  await field.fill(journal.url)
  await click('Search inspiration')
  await click('Attach Midcentury bedrooms')
  await click('Remove Midcentury bedrooms')
  await click('Talk to Inlay')
  await page.getByLabel('Message the design agent').fill('Space-themed with brushed metal')
  await click('Send message')
  await page.getByText('Your design direction', { exact: true }).waitFor()
  await click('Continue')
  await page.getByRole('heading', { name: 'Show us your room.' }).waitFor()
  assert.equal((await project(page)).brief.inspiration.references[0].url, pin.url)
  await page.reload()
  assert.equal((await project(page)).brief.inspiration.direction.engine, 'local')
  assert.deepEqual((await project(page)).brief.kinds, ['bed'])
  await page.close()
}
async function signedRoom(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
  await page.goto(base)
  if (await page.getByRole('button', { name: 'New room', exact: true }).isVisible()) {
    await click('New room')
    await click('Clear')
  }
  await click('Sign in with email')
  const dialog = page.locator('dialog[open]')
  await page.getByLabel('Email address').fill('plumb-qa-' + Date.now() + '@example.test')
  await click('Get local code')
  await page.getByLabel('Sign-in code').fill(await page.locator('.pa-local b').innerText())
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click()
  await signedInspiration(context)
  await page.getByRole('radio', { name: 'Bedroom', exact: true }).click()
  await click('Continue')
  assert.deepEqual((await project(page)).brief.kinds, [])
  assert.equal(await page.locator('.piece-library button').count(), 44)
  if (await page.getByText('Choose furniture (optional)', { exact: true }).count()) await page.getByText('Choose furniture (optional)', { exact: true }).click()
  await click('Add Bed')
  await page.getByLabel('Bed size', { exact: true }).selectOption('Twin')
  await click('Increase Bed quantity')
  await click('Continue')
  await click('Japandi')
  await click('Continue')
  // Four perspective views, turning clockwise from one spot in the repository's small_empty_room_3 panorama.
  const photos = [1, 2, 3, 4].map((i) =>
    fileURLToPath(new URL('../tests/fixtures/four-walls/wall-' + i + '.jpg', import.meta.url)),
  )
  const input = page.locator('input[type=file]')
  await input.setInputFiles(photos.slice(0, 1))
  await page.getByText('Which wall is in each photo?').waitFor()
  assert.ok(await page.getByRole('button', { name: 'Build room from 1 photo' }).isDisabled())
  await input.setInputFiles(photos.slice(1))
  await page.getByText('4 of 4 walls ready').waitFor()
  const photoBefore = await page.locator('.upload-row img').evaluateAll((imgs) => imgs.map((img) => img.src))
  assert.equal(new Set(photoBefore).size, 4)
  await page.getByLabel('Wall in photo 4').selectOption('0')
  assert.ok(await page.getByRole('button', { name: 'Build room from 4 photos' }).isDisabled())
  await page.getByLabel('Wall in photo 4').selectOption('3')
  await click('Add a floor plan')
  await page.getByLabel('Street address and city').fill('5 University Place, New York, NY 10003')
  await click('Find my plan')
  const floors = page.getByLabel('Floor and tower', { exact: true })
  await floors.selectOption({ label: 'Weinstein Tower East 02' })
  await page.waitForFunction(() => document.querySelector('.plan-result img')?.naturalWidth > 0)
  await shot(page, 'nyu-mobile')
  await click('Attach floor plan')
  assert.deepEqual(
    await page.locator('.upload-row img').evaluateAll((imgs) => imgs.map((img) => img.src)),
    photoBefore,
  )
  await click('Build room from 4 photos')
  await page.locator('.plumb-loader').waitFor()
  assert.equal(await page.locator('.plumb-loader').getAttribute('src'), '/plumb-loading-animation.svg')
  await shot(page, 'sofa-loading-animation')
  await page.waitForSelector('.stage-canvas[data-renderer="software"], .build-panel .form-error', {
    timeout: 360000,
  })
  const scanError = page.locator('.build-panel .form-error')
  if (await scanError.isVisible()) throw Error('Photo reconstruction: ' + (await scanError.innerText()))
  const first = await project(page)
  assert.equal(first.floorPlan.kind, 'unscaled')
  assert.equal(first.room.provenance, 'photo')
  assert.deepEqual(
    first.scan.shots.map((s) => s.src),
    photoBefore,
  )
  assert.equal(first.room.cameras.length, 4)
  assert.doesNotMatch(JSON.stringify(first), /University Place|Weinstein|FloorPlans/)
  await shot(page, 'photo-with-floor-plan')
  await click('My rooms')
  await page.getByLabel('Save a copy of this room').fill('Twin beds QA')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await dialog.locator('.pa-open').filter({ hasText: 'Twin beds QA' }).click()
  await click('Open room')
  await page.reload()
  await page.waitForSelector('.stage-canvas[data-renderer="software"]')
  const restored = await project(page)
  assert.equal(restored.brief.sizes.bed, 'Twin')
  assert.equal(restored.brief.quantities.bed, 2)
  assert.deepEqual(
    restored.scan.shots.map((s) => s.src),
    photoBefore,
  )
  assert.deepEqual([restored.room.width, restored.room.depth], [first.room.width, first.room.depth])
  await context.close()
  console.log(
    'Four-wall photo inference, NYU plan attachment, save and reopen passed',
  )
}
async function automaticRoom(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const click = name => page.getByRole('button', { name, exact: true }).first().click()
  await page.goto(base)
  if (await page.getByRole('button', { name: 'New room', exact: true }).isVisible()) {
    await click('New room')
    await click('Clear')
  }
  await click('Explore with saved prices')
  await page.getByRole('radio', { name: 'Bedroom', exact: true }).click()
  await click('Continue')
  assert.deepEqual((await project(page)).brief.kinds, [])
  assert.equal(await page.getByRole('button', { name: 'Continue', exact: true }).isEnabled(), true)
  await page.getByText('Choose furniture (optional)', { exact: true }).click()
  await page.getByText('Leave this empty and Inlay will choose furniture to fit your room, theme and budget.').waitFor()
  await click('Continue')
  await click('Talk to Inlay')
  await page.getByLabel('Message the design agent').fill('A space-themed bedroom')
  await click('Send message')
  await page.getByText('Your design direction', { exact: true }).waitFor()
  await click('Continue')
  await page.evaluate(room => {
    const data = JSON.parse(sessionStorage.getItem('plumb.studio.v1'))
    data.room = room
    sessionStorage.setItem('plumb.studio.v1', JSON.stringify(data))
  }, exampleRoom())
  await page.reload()
  await page.getByRole('tab', { name: 'Brief', exact: true }).click()
  await click('Generate designs')
  await page.locator('.concept-grid button').first().waitFor()
  const saved = await project(page)
  assert.ok(saved.brief.kinds.includes('bed'))
  assert.ok(saved.brief.kinds.includes('floorlamp'))
  assert.ok(saved.lines.length > 0)
  assert.ok(saved.results.designs.every(d => d.total <= saved.brief.budget))
  await shot(page, 'automatic-themed-bedroom')
  await page.reload()
  assert.deepEqual((await project(page)).brief.kinds, saved.brief.kinds)
  await page.getByRole('tab', { name: 'Brief', exact: true }).click()
  await page.getByLabel('Search room inspiration').fill('A botanical jungle bedroom')
  await click('Search inspiration')
  await click('Generate designs')
  await page.locator('.concept-grid button').first().waitFor()
  const botanical = await project(page)
  assert.equal(botanical.brief.autoFurniture, true)
  assert.ok(botanical.brief.kinds.includes('plant'))
  assert.ok(!botanical.brief.kinds.includes('floorlamp'))
  await page.getByRole('tab', { name: 'Brief', exact: true }).click()
  await page.getByLabel('Bed size', { exact: true }).selectOption('Twin')
  await click('Increase Bed quantity')
  assert.equal((await project(page)).brief.autoFurniture, false)
  await click('Generate designs')
  await page.locator('.concept-grid button').first().waitFor()
  const manual = await project(page)
  assert.equal(manual.lines.filter(l => l.product.kind === 'bed').length, 2)
  assert.ok(manual.lines.filter(l => l.product.kind === 'bed').every(l => l.product.name.endsWith('Twin')))
  await page.close()
  console.log('Optional furniture picks generate a themed room within budget and survive reload')
}
async function run(software) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    args: software
      ? ['--disable-webgl', '--disable-webgl2']
      : ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  })
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 930 },
    })
    page.setDefaultTimeout(12000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
    const canvas = page.locator('.stage-canvas')
    await page.goto(base, { waitUntil: 'domcontentloaded' })
    const status = await page.request.get(new URL('/api/status', base).href)
    assert.equal(status.status(), 200)
    const features = await status.json()
    assert.equal(typeof features.live, 'boolean')
    assert.equal(
      (
        await page.request.post(new URL('/api/cart', base).href, {
          data: { lines: [] },
        })
      ).status(),
      401,
    )
    await shot(page, 'welcome')
    if (await page.getByRole('button', { name: 'New room', exact: true }).isVisible()) {
      await click('New room')
      await click('Clear')
    }
    await click('Try a home office')
    await page.waitForSelector('.concept-grid button')
    assert.equal(await page.locator('.concept-grid button').count(), 3)
    await page.waitForSelector('.stage-canvas[data-renderer="' + (software ? 'software' : 'webgl') + '"]')
    await page.waitForFunction(() => document.querySelector('.stage-canvas')?.width > 150)
    await page.waitForTimeout(240)
    assert.ok(await hasDrawing(page), 'empty rendered room')
    await shot(page, software ? 'office-software' : 'office-webgl')
    await click('View room from above')
    await click('Tags')
    const tag = page.locator('.room-tag').first()
    await tag.click()
    await page.waitForSelector('.studio-product')
    // Top-view tags are projected from the exact world center of each piece.
    const uid = await tag.getAttribute('data-uid')
    const before = (await project(page)).lines.find((l) => l.uid === uid).placed
    const snap = page.getByRole('button', { name: 'Snap to grid (10 cm)' })
    assert.equal(await snap.getAttribute('aria-pressed'), 'false')
    await snap.click()
    assert.equal(await snap.getAttribute('aria-pressed'), 'true')
    assert.deepEqual((await project(page)).lines.find(l => l.uid === uid).placed, before)
    const c = await tag.boundingBox()
    await click('Tags')
    const origin = { x: c.x + c.width / 2, y: c.y + c.height / 2 + 9 }
    await page.mouse.move(origin.x, origin.y)
    await page.mouse.down()
    await page.mouse.move(origin.x + 34, origin.y + 15, { steps: 6 })
    await page.mouse.up()
    const after = (await project(page)).lines.find((l) => l.uid === uid).placed
    assert.ok(
      Math.hypot(after.x - before.x, after.z - before.z) > 0.01,
      'drag did not move selected furniture',
    )
    assert.ok([after.x, after.z].every(v => Math.abs(v * 10 - Math.round(v * 10)) < 1e-7))
    await page.keyboard.press('ArrowLeft')
    const nudge = (await project(page)).lines.find(l => l.uid === uid).placed
    assert.equal(Math.round((after.x - nudge.x) * 100), 10)
    await snap.click()
    await page.keyboard.press('ArrowRight')
    const free = (await project(page)).lines.find(l => l.uid === uid).placed
    assert.equal(Math.round((free.x - nudge.x) * 100), 5)
    await snap.click()
    await click('Reset camera')
    await shot(page, software ? 'snap-software' : 'snap-webgl')
    const frame = await canvas.boundingBox()
    const initial = await canvas.evaluate((el) => el.toDataURL())
    await page.mouse.move(frame.x + frame.width * 0.13, frame.y + frame.height * 0.22)
    await page.mouse.down()
    await page.mouse.move(frame.x + frame.width * 0.31, frame.y + frame.height * 0.34, { steps: 8 })
    await page.mouse.up()
    await page.waitForTimeout(120)
    assert.notEqual(await canvas.evaluate((el) => el.toDataURL()), initial, 'orbit did not redraw')
    for (const name of ['Room', 'Measure', 'Upload photos', 'Add a floor plan', 'Rescan', 'Save image'])
      assert.equal(await page.getByRole('button', { name, exact: true }).count(), 0)
    assert.equal(await page.locator('.stage-tools').count(), 0)
    await click('Compare')
    await page.waitForSelector('input[type=range]')
    await click('Done')
    await page.locator('.panel-foot button').click()
    assert.equal(await page.locator('.cart-line').count(), 3)
    const direct = page.locator('.cart-store a.btn')
    assert.equal(
      await direct.getAttribute('href'),
      'https://nathanjames.com/cart/40110879014998:1,40526020313174:1,41608875671638:1?storefront=true',
    )
    const checkout = page.getByRole('region', { name: 'Bilt Checkout' })
    assert.equal(await checkout.count(), 1)
    assert.equal(await page.getByText(/agent card|proposed pts|example sponsor|checkout limit/i).count(), 0)
    if (!features.hosted) {
      assert.equal(await checkout.getByRole('button', { name: 'Checkout with Bilt' }).isEnabled(), false)
      await checkout.getByText('Bilt staging is not configured', { exact: true }).waitFor()
    }
    assert.equal(await direct.count(), 1)
    await shot(page, 'checkout')
    await page.locator('.checkout-dialog .icon-btn').click()
    if (!software) {
      await canvas.evaluate((el) =>
        el.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext(),
      )
      await page.waitForSelector('.stage-canvas[data-renderer="software"]')
      await page.waitForTimeout(220)
      assert.ok(await hasDrawing(page), 'blank after WebGL context loss')
    }
    await page.reload()
    assert.equal(await snap.getAttribute('aria-pressed'), 'true')
    const example = (await project(page)).room
    await click('New room')
    await click('Clear')
    await page.setViewportSize({ width: 390, height: 844 })
    await click('Explore with saved prices')
    for (const [name, id] of [
      ['Kitchen', 'kitchen'],
      ['Dining room', 'dining'],
      ['Home office', 'office'],
      ['Living room', 'living'],
      ['Bedroom', 'bedroom'],
    ]) {
      await page.getByRole('radio', { name, exact: true }).click()
      if (id !== 'living')
        assert.equal(await page.locator('.inspiration img').getAttribute('src'), '/' + id + '.jpg')
    }
    await click('Continue')
    assert.deepEqual((await project(page)).brief.kinds, [])
    assert.equal(await page.locator('.piece-library button').count(), 44)
    await page.getByText('Choose furniture (optional)', { exact: true }).click()
    await shot(page, 'furniture-empty-mobile')
    await click('Add Bed')
    await page.getByLabel('Bed size', { exact: true }).selectOption('Twin')
    await click('Increase Bed quantity')
    await click('Add Nightstand')
    assert.equal(await page.getByLabel('Nightstand quantity', { exact: true }).inputValue(), '1')
    await click('Remove Nightstand')
    for (const name of ['Wardrobe', 'Desk']) {
      await page.getByRole('searchbox', { name: 'Search furniture' }).fill(name)
      await click('Add ' + name)
    }
    await page.getByRole('searchbox', { name: 'Search furniture' }).fill('')
    for (const width of [1440, 1366, 683, 390]) {
      await page.setViewportSize({ width, height: 844 })
      for (const selector of ['.piece-row', '.piece-controls select', '.check-name', '.field .label']) {
        const heights = await page.locator(selector).evaluateAll((ns) => ns.map((n) => n.offsetHeight))
        assert.ok(heights.length && heights.every((h) => h > 10), selector + ' clipped at ' + width)
      }
      assert.equal(await page.evaluate(() => document.body.scrollWidth), width)
    }
    await shot(page, 'preferences-mobile')
    await click('Continue')
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.mood-examples img')).every(img => img.complete && img.naturalWidth > 0))
    await shot(page, 'mood-photo-examples-mobile')
    await click('Talk to Inlay')
    await page.getByLabel('Message the design agent').fill('Space-themed bedroom')
    await click('Send message')
    await page.getByText('Your design direction', { exact: true }).waitFor()
    await page.getByLabel('Message the design agent').fill('Make it cozy')
    await click('Send message')
    await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('plumb.studio.v1')).brief.inspiration.messages.length === 4)
    await click('Pinterest')
    await page.getByLabel('Or import a public board').waitFor()
    await shot(page, 'pinterest-import-mobile')
    await click('Explore ideas')
    assert.ok((await project(page)).brief.inspiration.direction.terms.includes('silver'))
    assert.equal(await page.getByLabel('Search room inspiration').count(), 1)
    await shot(page, 'inspiration-mobile')
    await click('Japandi')
    assert.match(await page.locator('.inspiration img').getAttribute('src'), /bedroom-japandi/)
    await click('Continue')
    assert.equal(await page.getByRole('button', { name: 'Use a 5.4 × 4.3 m example' }).count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Test a four-photo scan' }).count(), 0)
    await shot(page, 'room-input-mobile')
    assert.equal(await page.getByRole('button', { name: 'Enter dimensions' }).count(), 0)
    // Reopen the example shell with the custom brief to exercise generated layouts.
    // The signed-in check below uses the actual four-photo reconstruction.
    await page.evaluate(room => {
      const project = JSON.parse(sessionStorage.getItem('plumb.studio.v1'))
      project.room = room
      sessionStorage.setItem('plumb.studio.v1', JSON.stringify(project))
    }, example)
    await page.reload()
    await page.getByRole('tab', { name: 'Brief', exact: true }).click()
    await click('Generate designs')
    await page.waitForSelector('.concept-grid button')
    let saved = await project(page)
    assert.equal(
      saved.lines.filter((l) => l.product.kind === 'bed' && l.product.name.endsWith('Twin')).length,
      2,
    )
    await shot(page, 'bedroom-mobile')
    await page.reload()
    await page.waitForSelector('.stage-canvas')
    assert.deepEqual((await project(page)).brief.sizes, { bed: 'Twin' })
    await page.getByRole('tab', { name: /Designs/ }).click()
    await page.getByLabel('Edit design').fill('Change the beds to Queen')
    await click('Apply design edit')
    await page.waitForFunction(
      () =>
        JSON.parse(sessionStorage.getItem('plumb.studio.v1')).lines.filter(
          (l) => l.product.kind === 'bed' && /Queen/.test(l.product.name),
        ).length === 2,
    )
    await page.getByRole('tab', { name: /Shopping list/ }).click()
    assert.equal(await page.locator('.item-name').filter({ hasText: /Queen/ }).count(), 2)
    await page.getByRole('tab', { name: 'Brief', exact: true }).click()
    await page.getByLabel('Bed size', { exact: true }).selectOption('Twin XL')
    assert.equal((await project(page)).lines.length, 0)
    assert.equal(await page.locator('.panel-foot button').count(), 0)
    assert.deepEqual(errors, [])
    if (software) await automaticRoom(browser)
    if (
      software &&
      features.auth === 'local' &&
      !features.live &&
      ['localhost', '127.0.0.1'].includes(new URL(base).hostname)
    )
      await signedRoom(browser)
    console.log(software ? 'Software rendering' : 'WebGL and context-loss recovery', 'passed on', base)
  } finally {
    await browser.close()
  }
}
try {
  await run(false)
  await run(true)
} finally {
  if (server) server.httpServer.close()
}

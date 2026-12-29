import assert from 'node:assert/strict'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const server = await createServer({ root: process.cwd(), configFile: false, plugins: [vue()], server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 820 } })
const errors = []
page.on('pageerror', error => errors.push(error.message))
try {
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/ui-fixture/index.html`)
  await page.waitForFunction(() => !!window.__qa)
  await page.evaluate(async () => {
    const { ctx } = window.__qa
    await ctx.chat.open(ctx.chat.state.conversations.find(c => c.id === 'normal'))
    const channel = { id: 'normal', type: 2 }
    const emit = (name, id, content, type = 1) => ctx.emit(name, { id, channel,
      user: { id: 'test-user', name: '虚拟用户' }, timestamp: Date.now(),
      raw: { id, type, content }, elements: [], recalled: name === 'message-recalled' })
    emit('message-created', 'retained-text', { text: '这是保留的消息正文' })
    emit('message-created', 'retained-image', { image_url: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==' }, 2)
    emit('message-recalled', 'retained-text', {})
    emit('message-recalled', 'retained-image', {}, 2)
    emit('message-recalled', 'no-local-match', {})
  })
  const text = page.locator('[data-mid="retained-text"]')
  await text.waitFor()
  assert.doesNotMatch(await text.innerText(), /这是保留的消息正文/)
  await page.locator('[data-mid="retained-image"] .recall-capsule').waitFor()
  await page.locator('[data-mid="no-local-match"] .recall-capsule').waitFor()
  assert.equal(await page.locator('[data-mid="retained-image"] .bubble img').count(), 0)
  const requests = []
  let deny = true
  await page.route('**/qa-api/v1/msg/recall-msg*', async route => {
    const request = route.request()
    const bytes = request.postDataBuffer()
    const id = bytes.subarray(2, 2 + bytes[1]).toString('utf8')
    requests.push({ path: new URL(request.url()).pathname, id })
    if (id === 'denied' && deny) return route.fulfill({ json: { code: -1, msg: '权限不足' } })
    await route.fulfill({ body: Buffer.from([0x0a, 0x02, 0x10, 0x01]), contentType: 'application/x-protobuf' })
  })
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/ui-fixture/index.html?batch-recall`)
  await page.waitForFunction(() => !!window.__qa)
  await page.evaluate(async () => {
    const { ctx } = window.__qa
    await ctx.chat.open(ctx.chat.state.conversations.find(c => c.id === 'normal'))
    const messages = ['first', 'denied', 'last', 'already'].map(id => ({ id, senderId: 'me', content: { text: id }, type: 1, ts: Date.now(), recalled: id === 'already' }))
    ctx.chat.state.messages = messages
    ctx.chat.state.selected = messages.map(message => message.id)
    ctx.chat.state.selecting = true
  })
  const bar = page.locator('.selbar')
  const confirm = page.getByRole('dialog', { name: '批量撤回' })
  await bar.getByRole('button', { name: '撤回', exact: true }).click()
  await confirm.getByText('确定撤回选中的 3 条可撤回消息？').waitFor()
  await confirm.getByRole('button', { name: '确定', exact: true }).click()
  await page.waitForFunction(() => JSON.stringify(window.__qa.ctx.chat.state.selected) === '["denied"]')
  assert.deepEqual(requests.map(request => request.id), ['first', 'denied', 'last'])
  assert.ok(requests.every(request => request.path.endsWith('/recall-msg')))
  assert.deepEqual(await page.evaluate(() => window.__qa.ctx.chat.state.messages.filter(message => message.recalled).map(message => message.id)), ['first', 'last', 'already'])
  deny = false
  await bar.getByRole('button', { name: '撤回', exact: true }).click()
  await confirm.getByRole('button', { name: '确定', exact: true }).click()
  await bar.waitFor({ state: 'hidden' })
  assert.equal(requests.at(-1).id, 'denied')
  assert.deepEqual(errors, [])
  console.log('PASS: real Vue UI hides recalled text and images, and retains failed selections on a partial recall')
} finally { await browser.close(); await server.close() }

// Browser regression against the actual message renderer, with offline bot data.
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const server = await createServer({ root: process.cwd(), configFile: false, plugins: [vue()], server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] })
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
const errors = []
page.on('pageerror', error => errors.push(error.message))
try {
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/ui-fixture/index.html`)
  await page.waitForFunction(() => !!window.__qa)
  await page.evaluate(() => {
    const rows = [[{ text: '复制按钮', actionType: 2, value: '复制的内容' },
      { text: '打开链接', actionType: 1, url: 'https://example.com/test' }],
      [{ text: '签到', actionType: 3, value: 'checkin' }, { text: '打开群', actionType: 1, url: 'yunhu://chat-add?id=12345&type=group' }, { text: '旧格式按钮' }]]
    window.__qa.buttonCalls = []
    window.__qa.ctx.api.buttonReport = async data => { window.__qa.buttonCalls.push(data) }
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.__qa.copied = text } } })
    window.open = url => { window.__qa.opened = url; return null }
    window.__qa.messages.push(
      { id: 'web-text', type: 1, ts: Date.now() + 10, senderId: 'bot', sender: '机器人', content: { text: 'www.example.net/text' } },
      { id: 'web-markdown', type: 3, ts: Date.now() + 11, senderId: 'bot', sender: '机器人', content: { text: '[Markdown 外链](https://example.net/md)' } },
      { id: 'web-html', type: 8, ts: Date.now() + 12, senderId: 'bot', sender: '机器人', content: { text: '<a href="https://chat-img.jwznb.com/a.png" target="_blank">资源链接</a>' } },
    )
    const link = document.createElement('a')
    link.href = '//example.net/outside'
    link.textContent = '聊天外的应用链接'
    document.body.append(link)
    window.__qa.messages.push({ id: 'bot-buttons', type: 8, ts: Date.now() + 20, senderId: 'bot', sender: '机器人',
      content: { text: '<p><strong>机器人投票</strong></p>', buttons: JSON.stringify(rows) } })
  })
  await page.locator('.convs .cname').filter({ hasText: '云湖群' }).click()
  const message = page.locator('[data-mid="bot-buttons"]')
  await message.waitFor()
  assert.equal(await message.locator('.msg-btn-row').count(), 2)
  assert.deepEqual(await message.locator('.msg-btn').allTextContents(), ['复制按钮', '打开链接', '签到', '打开群', '旧格式按钮'])
  assert.equal((await message.textContent()).includes('[object Object]'), false)
  await message.getByRole('button', { name: '复制按钮' }).click()
  assert.equal(await page.evaluate(() => window.__qa.copied), '复制的内容')
  const confirm = page.getByRole('dialog', { name: '打开外部链接' })
  const checkLink = async (locator, url, options = {}) => {
    await page.evaluate(() => { window.__qa.opened = undefined })
    await locator.click(options)
    await confirm.getByText(url, { exact: false }).waitFor()
    assert.equal(await page.evaluate(() => window.__qa.opened), undefined)
  }
  const linkButton = message.getByRole('button', { name: '打开链接' })
  await checkLink(linkButton, 'https://example.com/test')
  await confirm.getByRole('button', { name: '取消', exact: true }).click()
  assert.equal(await page.evaluate(() => window.__qa.opened), undefined)
  await checkLink(linkButton, 'https://example.com/test')
  await confirm.getByRole('button', { name: '继续打开' }).click()
  assert.equal(await page.evaluate(() => window.__qa.opened), 'https://example.com/test')
  await checkLink(page.getByRole('link', { name: 'www.example.net/text' }), 'https://www.example.net/text')
  await page.keyboard.press('Escape')
  await checkLink(page.getByRole('link', { name: 'Markdown 外链' }), 'https://example.net/md', { button: 'middle' })
  await page.keyboard.press('Escape')
  await checkLink(page.getByRole('link', { name: '资源链接' }), 'https://chat-img.jwznb.com/a.png')
  await page.keyboard.press('Escape')
  const globalLink = page.getByRole('link', { name: '聊天外的应用链接' })
  await page.evaluate(() => {
    window.__TAURI__ = { core: { invoke: async (cmd, value) => { window.__qa.opened = [cmd, value.url] } } }
  })
  await globalLink.focus()
  await page.keyboard.press('Enter')
  await confirm.getByText('http://example.net/outside', { exact: false }).waitFor()
  assert.equal(await page.evaluate(() => window.__qa.opened), undefined)
  await confirm.getByRole('button', { name: '继续打开' }).click()
  assert.deepEqual(await page.evaluate(() => window.__qa.opened), ['open_external_url', 'http://example.net/outside'])
  await page.evaluate(() => {
    localStorage.setItem('yh.links.confirmHtml', 'false')
    window.dispatchEvent(new StorageEvent('storage', { key: 'yh.links.confirmHtml' }))
    delete window.__TAURI__
  })
  await linkButton.click()
  assert.equal(await page.evaluate(() => window.__qa.opened), 'https://example.com/test')
  assert.equal(await confirm.isVisible(), false)
  await globalLink.evaluate(link => link.remove())
  await message.getByRole('button', { name: '签到' }).click()
  assert.deepEqual(await page.evaluate(() => window.__qa.buttonCalls), [{ chatId: 'normal', chatType: 2, msgId: 'bot-buttons', senderId: 'bot', value: 'checkin' }])
  await message.getByRole('button', { name: '旧格式按钮' }).click()
  assert.equal(await page.evaluate(() => window.__qa.buttonCalls.at(-1).value), '旧格式按钮')
  await message.getByRole('button', { name: '打开群' }).click()
  const groupJoin = page.getByRole('dialog', { name: '群聊 12345' })
  await groupJoin.getByText(/群号 12345/).waitFor()
  await groupJoin.getByRole('button', { name: '取消', exact: true }).click()
  await page.evaluate(() => { window.__qa.ctx.api.buttonReport = async () => { throw new Error('回调失败') } })
  await message.getByRole('button', { name: '签到' }).click()
  await page.waitForFunction(() => window.__qa.ctx.ui.state.toasts.some(t => t.text.includes('回调失败')))
  await page.setViewportSize({ width: 420, height: 800 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  assert.deepEqual(errors, [])
  console.log('PASS: two button rows render correctly; HTML, Markdown, text and app links require confirmation, including middle-click and native opening, and in-app links and bot actions still work')
} finally { await browser.close(); await server.close() }

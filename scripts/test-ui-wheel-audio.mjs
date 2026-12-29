import assert from 'node:assert/strict'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const server = await createServer({ root: process.cwd(), configFile: false, plugins: [vue()], server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE || undefined, args: ['--no-sandbox','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream', '--disable-dev-shm-usage'] })
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
const errors = []
page.on('pageerror', error => errors.push(error.message))
const settle = () => page.waitForTimeout(350)
try {
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/ui-fixture/index.html`)
  await page.waitForFunction(() => !!window.__qa)
  await page.locator('.convs .cname').filter({ hasText: '云湖群' }).click()
  await page.evaluate(() => {
    const { chat } = window.__qa.ctx
    chat.state.hasMore = false
    chat.state.messages = Array.from({ length: 700 }, (_, i) => ({ id: 'burst-' + i, type: 1,
      ts: Date.now() + i, senderId: 'peer', sender: '测试用户',
      content: { text: ('消息 ' + i + '：快速滚动期间保持阅读位置。\n').repeat(1 + i % 15) } }))
    window.__qa.ctx.emit('chat/scroll-bottom')
    window.__qa.reading = () => {
      const box = document.querySelector('.messages'), top = box.getBoundingClientRect().top
      const row = [...box.children].find(row => row.getBoundingClientRect().bottom > top)
      return { id: row.dataset.historyId || row.textContent, top: row.getBoundingClientRect().top - top }
    }
  })
  await settle()
  // Reproduce the race: a previously queued auto-follow must yield to wheel input.
  await page.evaluate(() => {
    const box = document.querySelector('.messages'), { ctx } = window.__qa
    ctx.emit('chat/scroll-bottom')
    box.dispatchEvent(new WheelEvent('wheel', { deltaY: -900, bubbles: true }))
    box.scrollTop -= 900
  })
  await settle()
  assert.ok(await page.locator('.messages').evaluate(e => e.scrollHeight - e.clientHeight - e.scrollTop > 400), 'upward wheel cancels queued bottom-follow')
  // Large jumps over unmeasured, differently sized rows must not move the visible anchor.
  for (const fraction of [0.35, 0.7, 0.12, 0.6]) {
    const before = await page.evaluate(fraction => {
      const box = document.querySelector('.messages')
      box.scrollTop = (box.scrollHeight - box.clientHeight) * fraction
      box.dispatchEvent(new Event('scroll'))
      return window.__qa.reading()
    }, fraction)
    await settle()
    const after = await page.evaluate(() => window.__qa.reading())
    assert.equal(after.id, before.id, 'mounting estimated-height messages preserves the visible message')
    assert.ok(Math.abs(after.top - before.top) < 3, JSON.stringify({ before, after }))
  }
  await page.locator('.messages').hover()
  for (let i = 0; i < 16; i++) await page.mouse.wheel(0, i < 8 ? -1100 : 850)
  await settle()
  const stopped = await page.evaluate(() => window.__qa.reading())
  await settle()
  assert.deepEqual(await page.evaluate(() => window.__qa.reading()), stopped)
  assert.ok(await page.locator('.message-row').count() < 100)
  console.log('PASS: queued bottom-follow cancellation; four large jumps through variable-height messages; rapid bidirectional wheel; bounded mounted rows')

  await page.evaluate(() => {
    const { ctx } = window.__qa, box = document.querySelector('.messages')
    ctx.chat.state.messages = ctx.chat.state.messages.slice(0, 40)
    ctx.api.messagesBefore = () => new Promise(resolve => {
      window.__qa.finishWheelHistory = () => resolve(Array.from({ length: 30 }, (_, i) => ({
        id: 'prepended-' + i, type: 1, ts: Date.now() - 60000 + i, senderId: 'peer', sender: '测试用户', content: { text: '更早历史 ' + i } })))
    })
    ctx.chat.state.hasMore = true
  })
  await settle()
  await page.evaluate(() => {
    const box = document.querySelector('.messages')
    box.scrollTop = 0; box.dispatchEvent(new Event('scroll'))
  })
  await page.waitForFunction(() => !!window.__qa.finishWheelHistory)
  const loadingAnchor = await page.evaluate(() => {
    const box = document.querySelector('.messages')
    box.scrollTop = 160
    box.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true }))
    return window.__qa.reading()
  })
  await page.evaluate(() => window.__qa.finishWheelHistory())
  await settle()
  const loadedAnchor = await page.evaluate(() => window.__qa.reading())
  assert.equal(loadedAnchor.id, loadingAnchor.id)
  assert.ok(Math.abs(loadedAnchor.top - loadingAnchor.top) < 3)
  console.log('PASS: continued upward wheel during delayed history fetch preserves the anchor after prepend')

  // Register the production sticker plugin to verify the actual audio tool registration.
  await page.evaluate(async () => {
    const { ctx } = window.__qa
    ctx.console.addEntry = () => {}
    const { stickersPlugin } = await import('/src/plugins/stickers.ts')
    stickersPlugin.apply(ctx)
    window.__qa.audioUploads = []; window.__qa.audioSends = []
    ctx.api.uploadFile = async (file, kind) => {
      window.__qa.audioUploads.push({ name: file.name, kind })
      return { key: 'voice-test.wav' }
    }
    ctx.api.send = async (...args) => {
      window.__qa.audioSends.push(args)
      if (window.__qa.failVoice) throw new Error('发送超时')
      return 'voice-' + window.__qa.audioSends.length
    }
  })
  await page.getByRole('button', { name: '语音消息', exact: true }).click()
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('button', { name: '选择音频文件', exact: true }).click(),
  ])
  // Small valid PCM WAV, 1.25 s -> audio_time must be 2, even without a MIME hint.
  const samples = 10000, wav = Buffer.alloc(44 + samples * 2)
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34)
  wav.write('data', 36); wav.writeUInt32LE(samples * 2, 40)
  await chooser.setFiles({ name: 'voice.wav', mimeType: 'application/octet-stream', buffer: wav })
  await page.locator('.pending').getByText('语音消息', { exact: true }).waitFor()
  assert.equal(await page.evaluate(() => window.__qa.audioSends.length), 0, 'picking only stages the file')
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.waitForFunction(() => window.__qa.audioSends.length === 1)
  const sent = await page.evaluate(() => window.__qa.audioSends[0])
  assert.equal(sent[2], 11)
  assert.equal(sent[3].audio_url, 'voice-test.wav')
  assert.equal(sent[3].audio_time, 2)
  assert.deepEqual(await page.evaluate(() => window.__qa.audioUploads), [{ name: 'voice.wav', kind: 'audio' }])
  await page.waitForFunction(() => !document.querySelector('.pending'))

  // Generic pick and paste/drop classification uses the extension when MIME is absent.
  await page.locator('input[type=file]:not([accept])').setInputFiles({ name: 'fallback.wav', mimeType: '', buffer: wav })
  await page.locator('.pending').getByText('语音消息', { exact: true }).waitFor()
  await page.evaluate(() => { window.__qa.failVoice = true })
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.locator('.pend-err').waitFor()
  await page.evaluate(() => { window.__qa.failVoice = false })
  await page.getByRole('button', { name: '重试', exact: true }).click()
  await page.waitForFunction(() => !document.querySelector('.pending'))
  assert.equal(await page.evaluate(() => window.__qa.audioUploads.length), 2, 'retry reuses uploaded bytes')
  const retries = await page.evaluate(() => window.__qa.audioSends.slice(1))
  assert.equal(retries.length, 2)
  assert.equal(retries[0][4].msgId, retries[1][4].msgId, 'retry reuses the same message ID')

  await page.locator('input[aria-label="上传音频为语音"]').setInputFiles({ name: 'broken.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('invalid audio') })
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.locator('.pend-err').filter({ hasText: '无法读取音频时长' }).waitFor()
  assert.equal(await page.evaluate(() => window.__qa.audioUploads.length), 2, 'invalid audio is rejected before upload')
  assert.equal(await page.evaluate(() => window.__qa.audioSends.length), 3)
  await page.getByRole('button', { name: '移除附件' }).click()
  await page.getByRole('button', { name: '语音消息', exact: true }).click()
  await page.getByRole('button', { name: '录音', exact: true }).click()
  await page.getByRole('button', { name: '结束录音', exact: true }).waitFor()
  await page.waitForFunction(() => document.querySelector('.rec-dot')?.textContent.includes('1s'))
  await page.getByRole('button', { name: '结束录音', exact: true }).click()
  await page.locator('.pending').getByText(/语音消息 · .*s/).waitFor()
  assert.equal(await page.evaluate(() => window.__qa.audioSends.length), 3)
  await page.getByRole('button', { name: '发送', exact: true }).click()
  await page.waitForFunction(() => window.__qa.audioSends.length === 4)
  const recorded = await page.evaluate(() => window.__qa.audioSends.at(-1))
  assert.equal(recorded[2], 11)
  assert.ok(recorded[3].audio_time >= 1)
  await page.waitForFunction(() => !document.querySelector('.pending'))
  await page.getByRole('button', { name: '语音消息', exact: true }).click()
  await page.getByRole('button', { name: '录音', exact: true }).click()
  await page.getByRole('button', { name: '取消录音', exact: true }).click()
  await page.waitForFunction(() => !document.querySelector('.rec-dot'))
  assert.equal(await page.locator('.pending').count(), 0)
  assert.deepEqual(errors, [])
  console.log('PASS: voice picker and microphone recording with staging/cancel; WAV without audio MIME -> type 11 and real duration; staged send; extension fallback; same-ID retry without reupload; invalid audio retained without upload/send')
} finally { await browser.close(); await server.close() }

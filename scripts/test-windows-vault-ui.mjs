import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const net = createServer()
await new Promise(resolve => net.listen(0, '127.0.0.1', resolve))
const port = net.address().port
await new Promise(resolve => net.close(resolve))
const data = await mkdtemp(join(tmpdir(), 'yh-private-test-'))
const fakeFile = join(data, 'session.json')
await writeFile(fakeFile, '{"fixture":true}')
const url = `http://127.0.0.1:${port}`
const processHandle = spawn(process.execPath, [resolve('src-tauri/resources/server-bundle.mjs')], {
  env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), HTTPS_PORT: '0',
    YH_ROOT: process.cwd(), YH_PRIVATE_DATA_DIR: data, YH_DESKTOP_WATCH_PARENT: '1' },
  stdio: ['pipe', 'ignore', 'inherit'],
})
let browser
try {
  let ready = false
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(url + '/data-dir')).ok) { ready = true; break } } catch {}
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  assert.ok(ready)
  for (const name of ['session', 'accounts', 'relay', 'pin', 'lock', 'cache', 'recall']) {
    for (const method of ['GET', 'PUT', 'DELETE']) {
      const response = await fetch(url + '/data/' + name, { method, ...(method === 'PUT' ? { body: '{}' } : {}) })
      assert.equal(response.status, 404, name + ' ' + method)
    }
  }
  assert.equal((await fetch(url + '/data-dir', { method: 'PUT', body: '{}' })).status, 403)
  assert.equal(await readFile(fakeFile, 'utf8'), '{"fixture":true}')

  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  const page = await browser.newPage({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/141.0.0.0 Safari/537.36' })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.exposeFunction('mockNative', (command, args) => {
    if (command !== 'desktop_security') { calls.push(command); return null }
    const { action, values = {}, pin } = args.request
    calls.push(action)
    if (action === 'importLegacy' && !calls.includes('repairLegacy')) return { fixtureError: '旧版 JSON 文件损坏：cache.json、recall.json' }
    if (action === 'importLegacy') imported ||= values.session
    if (action === 'unlock') {
      if (pin === '3214') upgrade = true
      else { retryUntil = Date.now() + 850; throw new Error('PIN 不正确') }
    }
    if (action === 'setPin') {
      assert.equal(pin, '483629')
      upgrade = false
      locked = false
    }
    return {
      hasPin: true, locked, needsUpgrade: upgrade, retryMs: Math.max(0, retryUntil - Date.now()),
      preferences: { minimize: false, blurMinutes: 0, captureProtection: false },
    }
  })
  let locked = true
  let upgrade = false
  let imported
  let retryUntil = 0
  const calls = []
  await page.addInitScript(() => {
    window.__TAURI_INTERNALS__ = { invoke: window.mockNative }
    window.__TAURI__ = { core: { invoke: async (...args) => {
      const result = await window.mockNative(...args)
      if (result?.fixtureError) throw new Error(result.fixtureError)
      return result
    } } }
    if (!sessionStorage.getItem('test-fixture')) {
      localStorage.setItem('yh.data.session', '{"test":true}')
      sessionStorage.setItem('test-fixture', '1')
    }
  })
  await page.goto(url)
  await page.getByText(/cache.json、recall.json/).waitFor()
  assert.equal(await page.evaluate(() => localStorage.getItem('yh.data.session')), '{"test":true}')
  await page.getByText('一键清理损坏文件').click()
  await page.getByText('取消', { exact: true }).click()
  assert.deepEqual(calls, ['importLegacy'])
  await page.getByText('一键清理损坏文件').click()
  await page.getByText('确认移除并重试').click()
  await page.getByRole('heading', { name: '设备已锁定' }).waitFor()
  assert.equal(imported, '{"test":true}')
  assert.equal(await page.evaluate(() => localStorage.getItem('yh.data.session')), null)
  assert.deepEqual(calls, ['importLegacy', 'repairLegacy', 'importLegacy'])
  assert.equal(await page.getByText('忘记密码', { exact: true }).count(), 0)
  assert.equal(await page.evaluate(() => window.__yunhu), undefined)
  await page.getByLabel('锁屏 PIN').fill('1111')
  await page.getByRole('button', { name: '解锁' }).click()
  await page.getByRole('alert').filter({ hasText: 'PIN 不正确' }).waitFor()
  assert.equal(await page.getByRole('button', { name: /等待/ }).isDisabled(), true)
  await page.getByRole('button', { name: '解锁' }).waitFor()
  await page.getByLabel('锁屏 PIN').fill('3214')
  await page.getByRole('button', { name: '解锁' }).click()
  await page.getByRole('heading', { name: '更新锁屏 PIN' }).waitFor()
  assert.ok(!calls.includes('secure_read'))
  await page.getByLabel('新 PIN', { exact: true }).fill('483629')
  await page.getByLabel('确认 PIN', { exact: true }).fill('483629')
  await page.getByRole('button', { name: '保存并解锁' }).click()
  await page.waitForFunction(() => !document.querySelector('.desktop-lock'))
  await page.waitForFunction(() => document.querySelector('.login-wrap'))
  assert.deepEqual(errors, [])
  console.log('PASS: Windows sidecar data routes blocked, legacy import, lock before auth, backoff, PIN upgrade and post-unlock login')
} finally {
  await browser?.close()
  if (processHandle.exitCode === null) {
    const exited = once(processHandle, 'exit')
    processHandle.stdin.end()
    await exited
  }
  await rm(data, { recursive: true, force: true })
}

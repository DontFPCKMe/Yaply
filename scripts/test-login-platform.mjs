/** Exercise the actual login request and socket frames without real credentials. */
import assert from 'node:assert/strict'
import { test, after } from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const temp = await mkdtemp(join(process.cwd(), 'node_modules', '.login-platform-'))
after(() => rm(temp, { recursive: true, force: true }))
await build({ stdin: { contents: "export { apiPlugin } from './src/plugins/api'; export { wsPlugin } from './src/plugins/ws'", resolveDir: process.cwd() },
  outfile: join(temp, 'subject.mjs'), bundle: true, platform: 'node', format: 'esm', packages: 'external' })
const { apiPlugin, wsPlugin } = await import(pathToFileURL(join(temp, 'subject.mjs')))

await test('email login sends Windows while retaining the saved device and active account token', async () => {
  const original = globalThis.fetch, requests = [], ctx = { set(k, v) { this[k] = v } }
  apiPlugin.apply(ctx, { base: '/api' })
  ctx.api.setToken('active-account')
  globalThis.fetch = async (url, init) => {
    requests.push([url, init])
    return Response.json({ code: 1, data: { token: 'new-account' } })
  }
  try {
    // Both new and pre-upgrade device IDs must work without resetting accounts.
    for (const deviceId of ['new-device', 'web-saved-device']) {
      assert.equal(await ctx.api.login('offline@example.test', 'offline-password', deviceId), 'new-account')
      const [url, init] = requests.at(-1)
      assert.equal(url, '/api/v1/user/email-login')
      assert.equal(init.headers.token, undefined)
      assert.deepEqual(JSON.parse(init.body), { email: 'offline@example.test', password: 'offline-password', deviceId, platform: 'Windows' })
      assert.equal(ctx.api.token, 'active-account')
    }
  } finally { globalThis.fetch = original }
})

await test('phone login and registration use their respective SMS and account endpoints without an active token', async () => {
  const original = globalThis.fetch, requests = [], ctx = { set(k, v) { this[k] = v } }
  apiPlugin.apply(ctx, { base: '/api' })
  ctx.api.setToken('active-account')
  globalThis.fetch = async (url, init) => {
    requests.push({ url, body: init.body && JSON.parse(init.body), token: init.headers.token })
    return Response.json({ code: 1, data: url.endsWith('/captcha/get') ? { id: 'challenge' } : { token: 'phone-account' } })
  }
  try {
    const mobile = '10000000000', captcha = '012345', deviceId = 'existing-device'
    assert.equal((await ctx.api.phoneCaptcha()).id, 'challenge')
    await ctx.api.sendPhoneCode(mobile, 'challenge', 'drag', { x: 32, y: 16 }, 'login')
    assert.equal(await ctx.api.verifyPhone(mobile, captcha, deviceId, 'login'), 'phone-account')
    await ctx.api.sendPhoneCode(mobile, 'challenge', 'click', { points: [{ x: 12, y: 24 }] }, 'register')
    assert.equal(await ctx.api.verifyPhone(mobile, captcha, deviceId, 'register', '测试用户', 'optional'), 'phone-account')
    assert.deepEqual(requests.map(entry => [entry.url, entry.body]), [
      ['/api/v1/captcha/get', undefined],
      ['/api/v1/verification/get-verification-code', { mobile, id: 'challenge', captcha_type: 'drag', x: 32, y: 16, platform: 'windows' }],
      ['/api/v1/user/verification-login', { mobile, captcha, deviceId, platform: 'windows' }],
      ['/api/v1/verification/get-verification-code', { mobile, id: 'challenge', captcha_type: 'click', points: [{ x: 12, y: 24 }] }],
      ['/api/v1/user/verification-register', { mobile, captcha, deviceId, platform: 'android', nickname: '测试用户', inviteCode: 'optional' }],
    ])
    assert.ok(requests.every(entry => entry.token === undefined))
    assert.equal(ctx.api.token, 'active-account')
    globalThis.fetch = async () => Response.json({ code: 1, data: {} })
    await assert.rejects(ctx.api.verifyPhone(mobile, captcha, deviceId, 'register'), /未返回登录凭据/)
  } finally { globalThis.fetch = original }
})

await test('initial, restored, reconnected and switched socket sessions all authenticate as Windows', async () => {
  const original = globalThis.WebSocket, sockets = [], cleanups = []
  globalThis.WebSocket = class {
    static OPEN = 1
    readyState = 0
    sent = []
    constructor() { sockets.push(this) }
    send(value) { this.sent.push(JSON.parse(value)) }
    close() { this.readyState = 3 }
  }
  const ctx = {
    auth: { state: { status: 'idle', user: { id: 'account-a' } }, deviceId: 'web-saved-device' },
    api: { token: 'token-a', wsAddress: async () => 'wss://offline.invalid/ws' },
    set(k, v) { this[k] = v }, effect(fn) { cleanups.push(fn()) }, emit() {}, logger: { info() {} },
  }
  try {
    wsPlugin.apply(ctx)
    for (const id of ['account-a', 'account-a', 'account-b']) {
      ctx.auth.state.user.id = id
      ctx.api.token = 'token-' + id
      if (sockets.length) {
        ctx.ws.reconnect()
        await new Promise(resolve => setImmediate(resolve))
      } else await ctx.ws.connect()
      const socket = sockets.at(-1)
      socket.readyState = 1
      socket.onopen()
      assert.equal(socket.sent[0].cmd, 'login')
      assert.deepEqual(socket.sent[0].data, { userId: id, token: 'token-' + id, platform: 'Windows', deviceId: 'web-saved-device' })
    }
    assert.equal(sockets.length, 3)
  } finally {
    ctx.ws?.close()
    for (const cleanup of cleanups) cleanup?.()
    globalThis.WebSocket = original
  }
})

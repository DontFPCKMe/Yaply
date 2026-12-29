import assert from 'node:assert/strict'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
import * as pb from '../src/core/pb.ts'

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const server = await createServer({ configFile: false, plugins: [vue()], server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
await server.listen()
let browser
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  const page = await browser.newPage({ viewport: { width: 1100, height: 720 } })
  page.setDefaultTimeout(7000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const incoming = (id, sender, name, receiver, result = 0, targetType = 1, target = '', group = '') => pb.fBytes(2, pb.build(
    pb.fStr(3, name), pb.fStr(5, group), pb.fStr(7, sender), pb.fNum(10, targetType), pb.fStr(11, target),
    pb.fStr(12, receiver), pb.fNum(13, result), pb.fStr(17, '今天 12:30'), pb.fNum(18, id), pb.fStr(23, '验证消息'),
  ))
  const changes = []
  let result = 0
  let mirrorInvite = false
  let railInvite = false
  let windowsInvite = false
  let fail = false
  let fetches = 0
  await page.route('**/qa-api/v1/friend/*', async route => {
    const request = route.request()
    if (request.url().endsWith('/request-list')) {
      fetches++
      assert.equal(request.headers().token, 'fixture')
      assert.equal(request.headers()['content-type'], 'application/x-protobuf')
      assert.equal(request.postDataBuffer()?.length ?? 0, 0)
      if (fail) return route.fulfill({ json: { code: 1100, msg: '申请暂不可读' } })
      const rows = [
        incoming(1, 'sender', '申请人甲', '', result, 1, 'me'),
        incoming(2, 'me', '我的发出申请', 'other', 0, 1, 'other'),
        incoming(4, 'group-peer', '加群的用户', 'me', 0, 2, 'normal', '测试群'),
        incoming(5, 'outsider', '发给其他账号的申请', '', 0, 1, 'someone-else'),
      ]
      if (mirrorInvite) rows.push(incoming(3, 'new', '申请人乙', 'me'))
      if (railInvite) rows.push(incoming(6, 'new-friend', '新申请人丙', '', 0, 1, 'me'))
      if (windowsInvite) rows.push(incoming(7, 'new-group', '新申请人丁', 'me', 0, 2, 'normal', '测试群'))
      return route.fulfill({ contentType: 'application/x-protobuf', body: Buffer.from(pb.build(pb.fBytes(1, pb.fNum(2, 1)), ...rows)) })
    }
    changes.push([new URL(request.url()).pathname.split('/').at(-1), request.postDataJSON()])
    if (request.url().endsWith('/agree-apply')) result = 1
    return route.fulfill({ json: { code: 1 } })
  })

  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/ui-fixture/index.html?people`)
  await page.getByText('已加载 50 / 102 人').waitFor()
  assert.deepEqual(await page.evaluate(() => window.__qa.ctx.peopleFixture.memberPages), [1])
  const dock = page.locator('.dock-body')
  await dock.hover()
  await page.mouse.wheel(0, 6000)
  await dock.getByRole('alert').getByText('成员列表暂不可用', { exact: false }).waitFor()
  await dock.getByRole('button', { name: '重试' }).click()
  await page.getByText('已加载 100 / 102 人').waitFor()
  assert.ok(await dock.locator('.member-row').count() < 40)
  await dock.getByRole('button', { name: '群主与管理员' }).click()
  await dock.getByText('已加载的成员中没有匹配项').waitFor()
  await dock.hover()
  await page.mouse.wheel(0, 500)
  await dock.getByText('群成员 101', { exact: true }).waitFor()
  assert.deepEqual(await page.evaluate(() => window.__qa.ctx.peopleFixture.memberPages), [1, 2, 2, 3])
  assert.equal(await dock.getByRole('button', { name: /加载更多/ }).count(), 0)

  await page.evaluate(() => { window.__qa.ctx.peopleFixture.contacts.value = true })
  await page.getByRole('button', { name: /好友申请/ }).click()
  await page.getByText('申请人甲').waitFor()
  assert.match(await page.locator('.req').filter({ hasText: '申请人甲' }).innerText(), /好友申请.*验证消息/s)
  assert.match(await page.locator('.req').filter({ hasText: '加群的用户' }).innerText(), /入群申请.*测试群/s)
  assert.equal(await page.getByText('发给其他账号的申请').count(), 0)
  assert.equal(await page.getByText('我的发出申请').count(), 0)
  await page.locator('.req').filter({ hasText: '申请人甲' }).getByRole('button', { name: '同意' }).click()
  await page.locator('.req').getByText('已同意').waitFor()
  mirrorInvite = true
  await page.evaluate(() => window.__qa.ctx.emit('ws/invite-apply'))
  await page.getByText('申请人乙').waitFor()
  await page.locator('.req').filter({ hasText: '申请人乙' }).getByRole('button', { name: '忽略' }).click()
  await page.waitForFunction(() => !window.__qa.ctx.social.state.requestsLoading && !window.__qa.ctx.social.state.requestActions.size)
  await page.locator('.req').filter({ hasText: '申请人甲' }).getByRole('button', { name: '删除申请' }).click()
  await page.waitForFunction(() => !window.__qa.ctx.social.state.requestsLoading && !window.__qa.ctx.social.state.requestActions.size)
  assert.deepEqual(changes, [['agree-apply', { id: 1, agree: 1 }], ['ignore-apply', { id: 3, ignore: 1 }], ['delete-request', { id: 1 }]])
  fail = true
  const before = fetches
  await page.getByRole('button', { name: '刷新' }).click()
  await page.getByRole('alert').getByText('申请暂不可读', { exact: false }).waitFor()
  assert.equal(fetches, before + 1)
  assert.equal(await page.getByText('申请人乙').count(), 1)
  fail = false
  await page.getByRole('alert').getByRole('button', { name: '重试' }).click()
  await page.getByRole('alert').waitFor({ state: 'detached' })
  await page.evaluate(() => localStorage.removeItem('yh.social.seenRequests:me'))
  await page.addInitScript(() => {
    if (!location.search.includes('requests-rail')) return
    const events = new Map()
    window.__nativeRequests = []
    window.__TAURI__ = {
      core: { async invoke(command, payload) {
        if (command === 'native_notifications_supported') return true
        if (command === 'show_message_notification') window.__nativeRequests.push(payload)
      } },
      event: { async listen(name, callback) { events.set(name, callback); return () => events.delete(name) } },
    }
    window.__activateNativeRequest = id => events.get('message-notification-activated')({ payload: id })
  })
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/ui-fixture/index.html?people&requests-rail`)
  const rail = page.locator('.rail-items button[title="通讯录"]')
  await rail.locator('.request-dot').waitFor()
  await rail.click()
  await page.getByText('加群的用户').waitFor()
  await rail.locator('.request-dot').waitFor({ state: 'detached' })
  assert.equal(await page.locator('.toast.message').count(), 0)
  await page.locator('.rail-items button[title="消息"]').click()
  railInvite = true
  await page.evaluate(() => {
    window.__qa.ctx.ui.setNotificationMode('in-app')
    window.__qa.ctx.emit('ws/invite-apply')
  })
  await rail.locator('.request-dot[aria-label="1 条新申请"]').waitFor()
  const toast = page.locator('.toast.message')
  await toast.waitFor()
  assert.match(await toast.innerText(), /新好友申请.*新申请人丙.*点击查看申请/s)
  await toast.getByRole('button', { name: /新好友申请/ }).click()
  await page.getByText('新申请人丙', { exact: true }).waitFor()
  await rail.locator('.request-dot').waitFor({ state: 'detached' })
  await toast.waitFor({ state: 'detached' })
  await page.locator('.rail-items button[title="消息"]').click()
  await page.evaluate(() => window.__qa.ctx.social.loadRequests())
  assert.equal(await toast.count(), 0)
  assert.equal(await rail.locator('.request-dot').count(), 0)
  await page.evaluate(() => {
    window.__qa.ctx.ui.setNotificationMode('windows')
    window.__qa.ctx.ui.setSystemToastInFocus(true)
  })
  windowsInvite = true
  await page.evaluate(() => window.__qa.ctx.emit('ws/invite-apply'))
  await page.waitForFunction(() => window.__nativeRequests.length === 1)
  assert.equal(await toast.count(), 0)
  await page.evaluate(() => {
    const [notification] = window.__nativeRequests
    if (notification.title !== '新入群申请' || !notification.body.includes('新申请人丁')) throw new Error('申请 Toast 内容错误')
    window.__activateNativeRequest(notification.id)
  })
  await page.getByText('新申请人丁').waitFor()
  await rail.locator('.request-dot').waitFor({ state: 'detached' })
  await page.reload()
  await page.waitForFunction(() => window.__qa?.ctx.social.state.requests.some(row => row.id === 7))
  assert.equal(await rail.locator('.request-dot').count(), 0)
  assert.deepEqual(errors, [])
  console.log('PASS: member scroll/virtualization, same-page retry, sparse filter, incoming protobuf requests, WebSocket refresh, request actions, unread badge and both notification modes')
} finally {
  await browser?.close()
  await server.close()
}

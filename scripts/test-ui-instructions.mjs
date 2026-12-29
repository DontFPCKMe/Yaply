import assert from 'node:assert/strict'
import { fixturePackage } from './ui-fixture/design.ts'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
import * as pb from '../src/core/pb.ts'

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const server = await createServer({ configFile: false, plugins: [vue()], server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
const requests = [], errors = []
page.on('pageerror', error => errors.push(error.message))
const form = JSON.stringify([{ id: 'question', type: 'input', title: '问题', propsValue: { required: true } }])
const status = pb.fBytes(1, pb.fNum(2, 1))
const instruction = (id, name, type, extra = []) => pb.fBytes(3, pb.build(
  pb.fNum(1, id), pb.fStr(2, 'helper'), pb.fStr(3, name), pb.fNum(5, type), pb.fStr(11, '机器人'), extra))
try {
  await page.route('**/qa-api/**', async route => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const protobuf = body => route.fulfill({ contentType: 'application/x-protobuf', body: Buffer.from(body) })
    if (path.endsWith('/group/instruction-list')) return route.fulfill({ json: { code: 1, data: { instructions: [
      { id: 17, botId: 'helper', botName: '机器人', name: '查询', auth: 0 },
      { id: 18, botId: 'helper', botName: '机器人', name: '签到', auth: 0 },
      { id: 19, botId: 'helper', botName: '机器人', name: '反馈', auth: 0 },
      { id: 20, botId: 'helper', botName: '机器人', name: '禁用', auth: 1 },
    ] } } })
    const body = pb.decode(req.postDataBuffer())
    if (path.endsWith('/group/bot-list')) {
      assert.equal(pb.str(body, 2), 'normal')
      return protobuf(pb.build(status, instruction(17, '查询', 1, [pb.fStr(7, '默认值')]),
        instruction(18, '签到', 2), instruction(19, '反馈', 5, [pb.fStr(10, form)]), instruction(20, '禁用', 2)))
    }
    if (path.endsWith('/instruction/list')) {
      assert.equal(pb.str(body, 3), 'helper')
      return protobuf(pb.build(status, pb.fBytes(2, pb.build(pb.fNum(1, 41), pb.fStr(3, '帮助'), pb.fNum(5, 2)))))
    }
    if (path.endsWith('/send-message')) {
      const content = pb.msg(body, 5)
      requests.push({ chat: pb.str(body, 3), type: pb.num(body, 6), instruction: pb.num(body, 7), text: pb.str(content, 1), form: pb.str(content, 7) })
      return protobuf(status)
    }
    throw new Error('Unexpected API: ' + path)
  })

  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/scripts/ui-fixture/index.html?ui-system`)
  await page.waitForFunction(() => window.__qa?.ctx.uiSystem?.state.loaded)
  await page.evaluate(async () => {
    const { ctx } = window.__qa
    const [{ apiPlugin }, { adapterPlugin }, { commandsPlugin }] = await Promise.all([
      import('/src/plugins/api.ts'), import('/src/plugins/adapter.ts'), import('/src/plugins/commands.ts'),
    ])
    const wire = { set(k, v) { this[k] = v } }
    apiPlugin.apply(wire, { base: '/qa-api' })
    for (const key of ['send', 'groupInstructions', 'privateInstructions']) ctx.api[key] = wire.api[key]
    adapterPlugin.apply(ctx)
    commandsPlugin.apply(ctx)
    await ctx.chat.open(ctx.chat.state.conversations.find(c => c.id === 'normal'))
  })

  const composer = page.getByRole('textbox', { name: '聊天消息' })
  const send = page.getByRole('button', { name: '发送', exact: true })
  const expectCount = async count => {
    await page.waitForFunction(() => !window.__qa.ctx.chat.state.sending && !window.__qa.ctx.chat.drafts.get(window.__qa.ctx.chat.state.current).uploading)
    assert.equal(requests.length, count)
  }
  await composer.pressSequentially('/查')
  await page.getByRole('button', { name: '/查询', exact: true }).click()
  await page.getByRole('button', { name: '取消选中的指令' }).waitFor()
  assert.equal(await composer.inputValue(), '默认值')
  await composer.fill('  保留  参数  ')
  await send.click()
  await expectCount(1)
  assert.deepEqual(requests[0], { chat: 'normal', type: 1, instruction: 17, text: '  保留  参数  ', form: '' })

  await composer.fill('/签到')
  await composer.press('Enter')
  await expectCount(2)
  assert.equal(requests[1].instruction, 18)

  await page.getByRole('button', { name: /^指令/ }).first().click()
  assert.equal(await page.getByRole('button', { name: /\/禁用/ }).isDisabled(), true)
  await page.getByRole('button', { name: '/反馈', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '/反馈' })
  await dialog.getByRole('textbox', { name: '问题' }).fill('测试内容')
  await dialog.getByRole('button', { name: '提交指令' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await expectCount(3)
  assert.equal(requests[2].type, 5)
  assert.equal(requests[2].instruction, 19)
  assert.deepEqual(JSON.parse(requests[2].form).question, { id: 'question', type: 'input', label: '问题', value: '测试内容' })

  await composer.fill('  ')
  await send.click()
  await expectCount(4)
  assert.equal(requests[3].text, '  ')
  assert.equal(requests[3].instruction, 0)

  await page.evaluate(() => window.__qa.ctx.chat.open({ id: 'helper', type: 3, name: '机器人' }))
  await page.getByRole('button', { name: /^指令/ }).first().click()
  await page.getByRole('button', { name: '/帮助', exact: true }).click()
  await expectCount(5)
  assert.equal(requests[4].chat, 'helper')
  assert.equal(requests[4].instruction, 41)

  const pack = Buffer.from(JSON.stringify(fixturePackage()))
  await page.getByRole('button', { name: '账号与配置', exact: true }).click()
  await page.getByRole('button', { name: 'UI 设置', exact: true }).click()
  await page.locator('.yh-ui-file input').setInputFiles({ name: 'fixture.yh-ui.json', mimeType: 'application/json', buffer: pack })
  await page.getByRole('status').filter({ hasText: '全界面设计包已应用' }).waitFor()
  await page.evaluate(() => window.__qa.ctx.console.goto('/'))
  assert.equal(await page.locator('[data-ui-id="conversations"]').evaluate(el => getComputedStyle(el).borderRadius), '14px')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 420, height: 800 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  assert.deepEqual(errors, [])
  console.log('PASS: group and private commands, field 7 and form payload, all-space text, commands draft and importable fixture design')
} finally {
  await browser.close()
  await server.close()
}

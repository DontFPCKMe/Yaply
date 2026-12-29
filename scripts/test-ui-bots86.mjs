import assert from 'node:assert/strict'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const server = await createServer({
  configFile: false,
  plugins: [vue()],
  server: { host: '127.0.0.1', port: 0 },
  logLevel: 'error',
})
await server.listen()
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
  args: ['--no-sandbox'],
})
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(4000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  const pkg = JSON.parse(
    (await import('node:fs')).readFileSync('examples/ui-designs/TG-Desktop-1.0.85.yh-ui.json', 'utf8'),
  )
  await page.goto(
    'http://127.0.0.1:' +
      server.httpServer.address().port +
      '/scripts/ui-fixture/index.html?ui-system&ui-design',
  )
  await page.waitForFunction(() => window.__qa?.ctx.uiSystem?.state.loaded)
  await page.evaluate(async () => {
    const c = window.__qa.ctx
    const { default: Page } = await import('/src/console/pages/BotConsolePage.vue')

    const mine = {
      name: '测试助手',
      id: '112233',
      isPrivate: false,
      introduction: '管理你的日程',
      token: 'not-for-display',
    }
    c.botconsole = {
      state: { list: [mine], total: 1 },
      load: async () => {},
      edit: async () => true,
      create: async () => true,
    }
    c.api.botInfo = async (id) => ({ id, avatar: 'avatar.png', introduction: '补充简介' })
    c.api.botOperation = async (path, params) => {
      if (path.endsWith('banner'))
        return { banners: [{ id: 1, title: '开发指南', introduction: '了解机器人开发' }] }
      if (path.endsWith('new-list'))
        return {
          bots: [
            {
              chatId: '77164932',
              nickname: 'AI 用户',
              avatarUrl: 'avatar.png',
              introduction: '帮助处理问答，支持多轮会话。',
            },
            {
              botId: '46171159',
              name: '群搜索机器人',
              avatar_url: 'bad.png',
              introduction: '长简介'.repeat(95),
            },
            { id: '67330917', nickname: '日历助手' },
            {
              chatId: '44999',
              name: '测试特别长的机器人名称'.repeat(5),
              avatar: 'avatar.png',
              introduction: 'abc'.repeat(100),
            },
          ],
        }
      if (path.endsWith('bot-detail'))
        return {
          bot: { nickname: '机器人资料', chatId: params.id, introduction: '完整简介'.repeat(60) },
          groups: [{ groupId: '334455', name: '测试群' }],
        }
      return { list: [] }
    }
    c.api.botAudience = async () => ({ total: 1, rows: [{ id: '424242', name: '群聊测试' }] })
    c.api.botInstructions = async () => []
    c.console.pages.find((p) => p.path === '/bots').component = Object.freeze(Page)
    c.console.goto('/bots')
  })
  await page.route('**/avatar.png', (r) =>
    r.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><rect width="48" height="48" fill="#1488ba"/></svg>',
    }),
  )
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  await page.getByText('测试助手', { exact: true }).waitFor()
  await click('创建机器人')
  await page.getByPlaceholder('机器人名称').fill('测试')
  await click('创建')
  await click('编辑')
  await click('保存')
  await click('管理')
  await click('群聊')
  await page.getByText('群聊测试', { exact: true }).waitFor()
  for (const width of [1100, 390, 320]) {
    await page.setViewportSize({ width, height: 820 })
    for (const name of ['概览', '指令', '使用者', '群聊', '群设置', '智能体', '消息', '订阅']) {
      await page.locator('nav[aria-label="机器人管理"]').getByText(name, { exact: true }).click()
      await page.locator('fieldset:enabled').waitFor()
      assert.ok(
        await page.locator('.bot-content').evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
        name + ' overflow ' + width,
      )
    }
    await page.waitForTimeout(260)
    assert.ok(await page.locator('nav[aria-label="机器人管理"]').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
    await page.screenshot({ path: '/tmp/management-' + width + '.png' })
  }
  await click('返回列表')
  await click('机器人商店')
  await page.getByText('补充简介').waitFor()
  for (const theme of ['default', 'tg']) {
    if (theme === 'tg') await page.evaluate((pkg) => window.__qa.ctx.uiSystem.importDesign(pkg), pkg)
    for (const width of [1100, 390, 320]) {
      await page.setViewportSize({ width, height: 850 })
      await page.waitForTimeout(400)
      const cards = page.locator('.store-row .bot-person')
      assert.equal(await cards.count(), 4)
      await page.screenshot({ path: '/tmp/store-' + theme + width + '.png' })
      const issues = await cards.evaluateAll((cards) =>
        cards
          .filter((c) => {
            const r = c.getBoundingClientRect(),
              img = c.querySelector('img'),
              desc = c.querySelector('p'),
              button = c.querySelector('button').getBoundingClientRect()
            return (
              !c.querySelector('.bot-id') ||
              !img.naturalWidth ||
              desc.offsetHeight > 46 ||
              c.scrollWidth > c.clientWidth + 1 ||
              button.right > r.right + 1 ||
              r.right > innerWidth + 1
            )
          })
          .map((c) => c.innerText.slice(0, 35)),
      )
      assert.deepEqual(issues, [])
    }
  }
  const input = page.getByLabel('搜索商店')
  await input.fill('AI')
  assert.equal(await page.locator('.store-row').count(), 1)
  await click('资料与群组')
  await page.getByText('测试群', { exact: true }).waitFor()
  await click('返回商店')
  await input.fill('123456')
  await click('按 ID 查询')
  await page.getByText('ID 123456', { exact: true }).waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS shop, identities, details, management, create/edit forms and responsive widths')
} finally {
  await browser.close()
  await server.close()
}

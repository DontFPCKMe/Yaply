import assert from 'node:assert/strict'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const server = await createServer({ configFile: false, plugins: [vue()], server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
await server.listen()
let browser
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  const page = await browser.newPage()
  const base = 'http://127.0.0.1:' + server.httpServer.address().port
  const errors = []
  page.on('pageerror', error => errors.push(error.message))

  await page.goto(base + '/scripts/ui-fixture/index.html')
  await page.waitForFunction(() => window.__qa)
  await page.evaluate(() => {
    const { ctx, messages } = window.__qa
    window.reports = []
    ctx.api.a2uiFormReport = body => {
      window.reports.push(body)
      return new Promise(resolve => { window.finishReport = resolve })
    }
    const sample = { senderId: 'sender-bot', sender: '测试机器人', ts: Date.now() + 100 }
    const frames = [
      { version: 'v0.9.1', createSurface: { surfaceId: 'survey', catalogId: 'https://a2ui.org/specification/v0_9/standard_catalog_definition.json' } },
      { version: 'v0.9.1', updateComponents: { surfaceId: 'survey', components: [
        { id: 'root', component: 'Column', children: ['answer', 'submit'] },
        { id: 'answer', component: 'TextField', label: '你的答案', text: { path: '/form/answer' } },
        { id: 'submit', component: 'Button', label: '提交问卷', action: { event: { name: 'send', context: { answer: { path: '/form/answer' } } } } },
      ] } },
      { version: 'v0.9.1', updateDataModel: { surfaceId: 'survey', path: '/form', value: { answer: '初始值' } } },
    ]
    messages.push({ ...sample, id: 'a2ui-43', type: 14, content: { text: frames.map(x => JSON.stringify(x)).join('\n') } })
    const fence = String.fromCharCode(96).repeat(3)
    messages.push({ ...sample, id: 'markdown-43', type: 3,
      content: { text: fence + 'js\nconst answer = 42\n' + fence } })
    messages.push({ ...sample, id: 'html-43', type: 8, content: { text:
      '<h2>HTML 消息</h2><table style="min-width:150vw"><tr><th>表头</th></tr></table><script>window.unsafeHtml = true</script>' +
      '<button data-a2ui-action="next" data-a2ui-id="next-button" data-a2ui-context=\'{"page":2}\'><span>下一页</span></button>',
    } })
  })
  await page.locator('.convs .cname').filter({ hasText: '云湖群' }).click()
  const card = page.locator('[data-mid="a2ui-43"]')
  assert.equal(await card.getByLabel('你的答案').inputValue(), '初始值')
  await card.getByLabel('你的答案').fill('更新后的答案')
  const submit = card.getByRole('button', { name: '提交问卷' })
  await submit.click()
  assert.equal(await submit.getAttribute('aria-busy'), 'true')
  const report = await page.evaluate(() => window.reports[0])
  assert.deepEqual([report.msgId, report.senderId, report.chatType, report.chatId, report.formContext],
    ['a2ui-43', 'sender-bot', 2, 'normal', { answer: '更新后的答案' }])
  assert.equal(JSON.parse(report.interactionJson).action.surfaceId, 'survey')
  await page.evaluate(() => window.finishReport())
  await page.waitForFunction(() => !document.querySelector('[data-mid="a2ui-43"] button[aria-busy]'))

  const html = page.locator('[data-mid="html-43"]')
  const next = html.getByRole('button', { name: '下一页' })
  await next.click()
  assert.equal(await next.getAttribute('aria-busy'), 'true')
  await next.click()
  assert.equal(await page.evaluate(() => window.reports.length), 2)
  assert.deepEqual(await page.evaluate(() => window.reports[1].formContext), { page: 2 })
  assert.equal(await page.evaluate(() => window.unsafeHtml), undefined)
  assert.equal(await html.locator('table').evaluate(el => el.style.minWidth), '')
  await page.evaluate(() => window.finishReport())
  await page.waitForFunction(() => !document.querySelector('[data-mid="html-43"] button[aria-busy]'))

  const snippet = page.locator('[data-mid="markdown-43"] pre code')
  await snippet.locator('.chat-code-token').first().waitFor()
  assert.match(await snippet.textContent(), /const answer = 42/)
  assert.ok(await snippet.locator('.chat-code-token').evaluateAll(tokens =>
    new Set(tokens.map(token => getComputedStyle(token).color)).size > 1))
  await page.getByRole('button', { name: '消息格式' }).click()
  await page.getByRole('option', { name: 'Markdown', exact: true }).click()
  const composer = page.getByRole('textbox', { name: '聊天消息' })
  await composer.pressSequentially('#')
  const completion = page.getByLabel('Markdown 自动补全', { exact: true })
  await completion.getByRole('button', { name: /一级标题/ }).waitFor()
  await composer.press('Tab')
  assert.equal(await composer.inputValue(), '# ')
  const chatFence = String.fromCharCode(96).repeat(3)
  await composer.fill(chatFence + 'js\n')
  await composer.press('End')
  await composer.pressSequentially('ret')
  await completion.getByRole('button', { name: /return/ }).waitFor()
  await composer.press('Tab')
  assert.equal(await composer.inputValue(), chatFence + 'js\nreturn')

  await page.goto(base + '/scripts/ui-fixture/community.html')
  await page.getByRole('button', { name: '进入板块 笔记 / 随感', exact: true }).click()
  await page.getByRole('button', { name: '发布文章', exact: true }).click()
  await page.getByRole('button', { name: '源文', exact: true }).click()
  const source = page.getByLabel('Markdown 源文', { exact: true })
  const popup = page.getByLabel('Markdown 自动补全', { exact: true })
  await source.pressSequentially('#')
  await popup.getByRole('button', { name: /一级标题/ }).waitFor()
  await source.press('Tab')
  assert.equal(await source.inputValue(), '# ')
  const fence = String.fromCharCode(96).repeat(3)
  const codePrefix = fence + 'cpp\n'
  await source.fill(codePrefix + '\n' + fence)
  await source.evaluate((el, cursor) => el.setSelectionRange(cursor, cursor), codePrefix.length)
  await source.pressSequentially('#inc')
  await popup.getByRole('button', { name: /#include/ }).waitFor()
  await source.press('Tab')
  assert.equal(await source.evaluate(el => el.value[el.selectionStart]), '>')
  await source.pressSequentially('iostr')
  await popup.getByRole('button', { name: /iostream/ }).waitFor()
  await source.press('Tab')
  assert.ok((await source.inputValue()).includes('#include <iostream>'))
  await source.fill(codePrefix + 're\n' + fence)
  await page.getByRole('button', { name: '实时写作', exact: true }).click()
  const richCode = page.locator('.markdown-canvas .code-input code')
  await richCode.click()
  await page.keyboard.press('End')
  await page.keyboard.type('t')
  await popup.getByRole('button', { name: /return/ }).waitFor()
  await page.keyboard.press('Tab')
  await page.keyboard.type(' (')
  assert.equal(await richCode.textContent(), 'return ()')
  await page.evaluate(() => {
    localStorage.setItem('yh.editor.markdown-completion', '0')
    window.dispatchEvent(new Event('yh-markdown-completion'))
  })
  await page.keyboard.press('End')
  await page.keyboard.type(' {')
  assert.equal(await richCode.textContent(), 'return () {')
  assert.deepEqual(errors, [])
  console.log('PASS: Yunhu A2UI form context, immediate HTML feedback, Markdown syntax, C++ directives/headers/keywords, pairing and the live setting')
} finally {
  await browser?.close()
  await server.close()
}

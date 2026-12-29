import assert from 'node:assert/strict'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
import { mkdir, writeFile } from 'node:fs/promises'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const server = await createServer({
  root: process.env.UI_SYSTEM_ROOT || process.cwd(),
  configFile: false,
  plugins: [vue()],
  server: { host: '127.0.0.1', port: 0 },
  logLevel: 'error',
})
await server.listen()
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_EXECUTABLE,
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
  ],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } }),
  errors = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.error('PAGE', e.message)
})
page.setDefaultTimeout(15000)
const qa = process.env.UI_DESIGN_QA_DIR || '/tmp/yh-ui-design-qa'
await mkdir(qa, { recursive: true })
const base = 'http://127.0.0.1:' + server.httpServer.address().port
const gotoChat = () => page.evaluate(() => window.__qa.ctx.console.goto('/'))
const style = (selector, key) =>
  page
    .locator(selector)
    .first()
    .evaluate((el, key) => getComputedStyle(el)[key], key)
try {
  await page.route('**/*wallpaper.png', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="#e3d9ff"/><stop offset="1" stop-color="#cde9ef"/></linearGradient></defs><path fill="url(#g)" d="M0 0H800V600H0Z"/></svg>',
    }),
  )
  await page.goto(base + '/scripts/ui-fixture/index.html?ui-system&ui-design')
  await page.waitForFunction(() => window.__qa?.ctx.uiSystem?.state.loaded)
  await page.evaluate(async () => {
    const c = window.__qa.ctx
    const { stickersPlugin } = await import('/src/plugins/stickers.ts')
    c.console.addEntry = () => {}
    stickersPlugin.apply(c)
  })
  await page.evaluate(() =>
    window.__qa.ctx.chat.open(
      window.__qa.ctx.chat.state.conversations.find((c) => c.id === 'normal'),
    ),
  )
  const pkg = JSON.parse(
    await (
      await import('node:fs/promises')
    ).readFile('examples/ui-designs/Declarative.yh-ui.json', 'utf8'),
  )
  await page.evaluate((pkg) => {
    const c = window.__qa.ctx
    c.chat.state.messages = ['a', 'b', 'c'].map((id, i) => ({
      id,
      sender: 'Ada',
      senderId: i === 2 ? '2' : '1',
      right: i === 2,
      ts: Date.now() - 6000 + i * 1000,
      type: 1,
      content: { text: id },
    }))
    c.uiSystem.installPackage(pkg)
  }, pkg)
  await page.waitForTimeout(500)
  console.log(
    'initial',
    await page.evaluate(() => [
      window.__qa.ctx.uiSystem.state.error,
      document.querySelector('.bubble')?.outerHTML.slice(0, 350),
    ]),
  )
  assert.equal(await style('.bubble', 'borderTopRightRadius'), '17px')
  assert.equal(await style('[data-mid=b] .av', 'display'), 'none')
  assert.equal(
    await page
      .locator('.composer textarea')
      .first()
      .getAttribute('placeholder'),
    '写消息…',
  )
  await page.locator('.chat-header').dblclick({ position: { x: 5, y: 5 } })
  await page.waitForTimeout(350)
  assert.equal(await style('.composer', 'paddingTop'), '22px')
  await page.setViewportSize({ width: 740, height: 800 })
  await page.waitForTimeout(350)
  assert.equal(await style('.bubble', 'borderTopRightRadius'), '11px')
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.evaluate(() =>
    window.__qa.ctx.uiSystem.notify('message.received', 'a'),
  )
  await page.waitForTimeout(1200)
  console.log(await page.evaluate(() => window.__qa.ctx.uiSystem.motionStats()))
  const vector = JSON.parse(
    await (
      await import('node:fs/promises')
    ).readFile('examples/ui-designs/Motion.yh-ui.json', 'utf8'),
  )
  await page.evaluate((p) => window.__qa.ctx.uiSystem.installPackage(p), vector)
  const icon = page.locator(
    '[data-ui-id="send-button"] span[aria-hidden=true] svg path',
  )
  await icon.first().waitFor({ state: 'attached', timeout: 6000 })
  const frame0 = await icon
    .first()
    .evaluate((el) => el.parentElement.getAttribute('transform'))
  await page.waitForTimeout(580)
  const frame1 = await icon
    .first()
    .evaluate((el) => el.parentElement.getAttribute('transform'))
  assert.notEqual(frame0, frame1)
  await page.evaluate(
    (pkg) => window.__qa.ctx.uiSystem.removePackage('example.motion'),
    pkg,
  )
  assert.equal(await icon.count(), 0)
  console.log('PASS vector animation and removal')
  await page.evaluate(async (vector) => {
    const rt = window.__qa.ctx.uiSystem
    rt.installPackage(vector)
    await new Promise((r) => setTimeout(r, 130))
    const ta = document.querySelector('.composer textarea')
    const h = parseFloat(getComputedStyle(ta).maxHeight)
    if (!(h > 60 && h < 400) || !ta.style.minHeight.includes('lh'))
      throw Error('autoGrow ' + ta.style.cssText)
    ta.blur()
    ta.focus()
    await new Promise((r) => requestAnimationFrame(r))
    if (!ta.getAnimations().some((a) => a.effect.getTiming().duration === 190))
      throw Error('focus track missing')
    rt.removePackage(vector.id)
    await new Promise((r) => setTimeout(r, 100))
    if (ta.style.minHeight.includes('lh')) throw Error('autoGrow retained')
  }, vector)
  console.log('PASS composer growth and triggered tracks')
  await page.evaluate(async () => {
    const { player } = await import('/src/ui-system/behavior/motion.ts')
    const a = document.createElement('div'),
      b = document.createElement('div')
    document.body.append(a, b)
    const moves = {
      leaf: { duration: 500, frames: [{ opacity: 0 }, { opacity: 1 }] },
      pair: {
        tracks: [
          { target: 'a', animation: 'leaf', at: 0 },
          { target: 'b', animation: 'leaf', at: 125 },
        ],
      },
    }
    const m = player(
      () => ({ moves }),
      (k) => (k === 'a' ? a : b),
      () => false,
      () => {},
    )
    const play = m.play(a, 'pair', {})
    m.control(a, 'pair', 'pause')
    if (
      [a, b].some((el) => el.getAnimations()[0]?.playState !== 'paused') ||
      b.getAnimations()[0].effect.getTiming().delay !== 125
    )
      throw Error('pause / delay')
    m.control(a, 'pair', 'resume')
    m.stop(a, 'pair')
    await play
    if (m.stats().active) throw Error('track leaked')
    a.remove()
    b.remove()
  })
  console.log('PASS coordinated pause, resume and cancellation')
  await page.evaluate(() => {
    const engine = window.__qa.ctx.uiSystem
    engine.installPackage({
      format: 'yh-ui-component',
      version: 1,
      id: 'qa.machine',
      name: 'States',
      components: {
        'chat-header': {
          style: {
            borderLeftWidth: [
              'if',
              ['==', ['get', 'machine.mode'], 'wide'],
              '9px',
              '2px',
            ],
            borderLeftStyle: 'solid',
          },
        },
      },
      responsive: {
        compact: {
          maxWidth: 800,
          components: {
            'composer-frame': {
              style: { borderRightWidth: '6px', borderRightStyle: 'solid' },
            },
          },
        },
      },
      machines: {
        mode: {
          target: 'chat-header',
          initial: 'normal',
          transitions: [
            { event: 'click', from: 'normal', to: 'wide' },
            { event: 'click', from: 'wide', to: 'normal' },
          ],
        },
      },
    })
  })
  for (const width of ['9px', '2px']) {
    await page.locator('.chat-header').click({ position: { x: 8, y: 8 } })
    await page.waitForTimeout(220)
    assert.equal(await style('.chat-header', 'borderLeftWidth'), width)
  }
  await page.setViewportSize({ width: 720, height: 850 })
  await page.waitForTimeout(250)
  assert.equal(
    await style('[data-ui-id="composer-frame"]', 'borderRightWidth'),
    '6px',
  )
  await page.setViewportSize({ width: 1440, height: 960 })
  console.log('PASS state machine and responsive-only controls')
  const result = await page.evaluate(async () => {
    const { player } = await import('/src/ui-system/behavior/motion.ts')
    const el = document.createElement('div')
    document.body.append(el)
    const frames = [
      { transform: 'translateX(0px)' },
      { transform: 'translateX(100px)' },
    ]
    const spring = {
      type: 'spring',
      channel: 'slide',
      duration: 1200,
      inheritVelocity: true,
    }
    const moves = {
      a: { ...spring, frames },
      b: { ...spring, frames: [...frames].reverse() },
      pair: { sequence: ['a', 'b'] },
    }
    const player1 = player(
      () => ({ moves }),
      () => el,
      () => false,
      () => {},
    )
    const x = () => new DOMMatrix(getComputedStyle(el).transform).m41
    const run = player1.play(el, 'a', {})
    const first = el.getAnimations()[0]
    first.pause()
    first.currentTime = 90
    const before = x()
    const reverse = player1.play(el, 'b', {})
    const second = el.getAnimations()[0]
    second.pause()
    second.currentTime = 0
    const after = x()
    second.currentTime = 6
    const follow = x()
    player1.stop(el)
    await Promise.all([run, reverse])
    const seq = player1.play(el, 'pair', {})
    player1.visible(el, false)
    const off = el.getAnimations()[0]?.playState
    player1.visible(el, true)
    const active = el.getAnimations()[0]?.playState
    player1.stop(el, 'pair')
    await seq
    const remaining = el.getAnimations().length
    el.remove()
    return { before, after, follow, off, active, remaining }
  })
  console.log(result)
  assert(
    Math.abs(result.before - result.after) < 0.01 &&
      result.follow > result.after,
  )
  assert.equal(result.off, 'paused')
  assert.equal(result.active, 'running')
  assert.equal(result.remaining, 0)
  await page.evaluate(() => {
    const engine = window.__qa.ctx.uiSystem
    engine.installPackage({
      format: 'yh-ui-component',
      version: 1,
      id: 'test.arbiter',
      name: 'gesture',
      states: { winner: '0px' },
      components: {
        winner: {
          target: 'chat-header',
          style: {
            borderBottomWidth: ['get', 'state.winner'],
            borderBottomStyle: 'solid',
          },
        },
      },
      gestures: {
        outer: {
          target: 'messages',
          event: 'swipe',
          direction: 'right',
          exclusive: true,
          priority: 50,
          distance: 35,
          action: 'outer',
        },
        inner: {
          target: 'message',
          event: 'swipe',
          direction: 'right',
          priority: 1,
          distance: 15,
          action: 'inner',
        },
      },
      actions: {
        outer: [{ do: 'state.set', key: 'winner', value: '7px' }],
        inner: [{ do: 'state.set', key: 'winner', value: '4px' }],
      },
    })
  })
  const box = await page.locator('[data-mid=a] .bubble').boundingBox()
  await page.mouse.move(box.x + 8, box.y + 5)
  await page.mouse.down()
  await page.mouse.move(box.x + 100, box.y + 5, { steps: 6 })
  await page.mouse.up()
  await page.waitForTimeout(300)
  assert.equal(await style('.chat-header', 'borderBottomWidth'), '7px')
  await page.locator('.composer textarea').first().fill('保留草稿')
  await page.evaluate(() => {
    const engine = window.__qa.ctx.uiSystem
    engine.installPackage({
      format: 'yh-ui-component',
      version: 1,
      id: 'moves',
      name: 'Move',
      components: {
        'group:bar': { group: true, parent: 'chat-main' },
        composer: { parent: 'group:bar' },
      },
    })
  })
  await page.waitForTimeout(400)
  assert.equal(
    await page
      .locator('[data-ui-id="group:bar"] textarea')
      .first()
      .inputValue(),
    '保留草稿',
  )
  await page.evaluate(() => window.__qa.ctx.uiSystem.reset())
  await page.waitForTimeout(250)
  assert.equal(
    await page.locator('.composer textarea').first().inputValue(),
    '保留草稿',
  )
  assert.equal(await page.locator('[data-ui-id="group:bar"]').count(), 0)
  await page.evaluate(() => window.__qa.ctx.uiSystem.start())
  await page.locator('.yh-studio-tabs').getByText('组件库').click()
  await page.locator('.yh-studio-layers').getByText('新建组件包').click()
  const studio = page.locator('.package-editor')
  const json = studio.getByLabel('组件包 JSON')
  assert.match(JSON.parse(await json.inputValue()).id, /^local[.]/)
  await studio.locator('.grid select').first().selectOption('animations')
  await studio.getByText('插入帧').click()
  assert.equal(
    JSON.parse(await json.inputValue()).animations.appear.frames.length,
    3,
  )
  await studio.locator('.timeline select').selectOption('keyframes')
  const dragHandle = async (locator, dx, dy) => {
    await locator.scrollIntoViewIfNeeded()
    const b = await locator.boundingBox()
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2 + dy, {
      steps: 5,
    })
    await page.mouse.up()
  }
  await dragHandle(studio.locator('.timeline circle').first(), 20, -15)
  await dragHandle(studio.locator('.track button').nth(1), -14, 0)
  const edited = JSON.parse(await json.inputValue()).animations.appear
  assert(edited.easing.startsWith('cubic-bezier(') && edited.offsets[1] < 0.5)
  await studio.getByText('播放', { exact: true }).click()
  await studio.getByText('实时预览').click()
  await page.waitForFunction(
    () => !!window.__qa.ctx.uiSystem.packagePreview.value,
  )
  await studio.getByText('应用并保存').click()
  await page.waitForFunction(
    () => window.__qa.ctx.uiSystem.scheme.value.packages.length === 1,
  )
  await page.evaluate(() => {
    const c = window.__qa.ctx
    c.uiSystem.reset()
    c.console.goto('/account', 'ui')
  })
  await page.evaluate(() => {
    const engine = window.__qa.ctx.uiSystem
    engine.installPackage({
      format: 'yh-ui-component',
      version: 1,
      id: 'qa.scroll',
      name: 'Scroll',
      navigation: { rememberScroll: ['page:ui-settings:body'] },
      components: {
        'page:ui-settings:body': {
          style: { height: '210px', maxHeight: '210px', overflowY: 'auto' },
        },
      },
    })
  })
  const body = page.locator('[data-ui-id="page:ui-settings:body"]')
  await body.evaluate((el) => (el.scrollTop = 110))
  await page.waitForTimeout(200)
  const previous = await body.evaluate((el) => el.scrollTop)
  assert(previous > 0)
  await gotoChat()
  await body.waitFor({ state: 'detached' })
  await page.evaluate(() => window.__qa.ctx.console.goto('/account', 'ui'))
  await body.waitFor({ state: 'visible' })
  await page.waitForTimeout(350)
  assert.equal(await body.evaluate((el) => el.scrollTop), previous)
  await page.evaluate(() => window.__qa.ctx.uiSystem.reset())
  console.log('PASS scroll restoration')
  const violet = JSON.parse(
    await (
      await import('node:fs/promises')
    ).readFile('examples/ui-designs/Violet-1.0.80.yh-ui.json', 'utf8'),
  )
  await page.evaluate(
    async ({ violet, pkg }) => {
      const rt = window.__qa.ctx.uiSystem
      rt.importDesign(violet)
      const a = rt.scheme.value
      if (!a.design || !rt.rules.value?.rules.length || rt.v2)
        throw Error('unified design')
      rt.newScheme()
      if (rt.rules.value) throw Error('rules leaked')
      rt.activate(a.id)
      rt.importScheme(JSON.parse(JSON.stringify(rt.scheme.value)))
      if (!rt.rules.value?.rules.length) throw Error('rules lost')
      rt.newScheme()
      await rt.saveNow()
      localStorage.setItem(
        'yh.ui.declarative.2',
        JSON.stringify({
          list: [{ ...pkg, version: 2 }],
          permissions: pkg.permissions,
        }),
      )
    },
    { violet, pkg },
  )
  await page.reload()
  await page.waitForFunction(() => window.__qa?.ctx.uiSystem.state.loaded)
  await page.evaluate(async () => {
    const rt = window.__qa.ctx.uiSystem
    const p = rt.scheme.value.packages[0]
    if (
      p?.version !== 1 ||
      localStorage.getItem('yh.ui.declarative.2') ||
      (await rt.grants(p)).length
    )
      throw Error('migration error ' + rt.state.error)
    await rt.setGrant(p, p.permissions[0], true)
    if (!(await rt.grants(p)).length) throw Error('grant not stored')
    rt.installPackage({ ...p, id: 'test.overrides', name: 'Other' })
    if ((await rt.grants(p)).length) throw Error('grant leaked')
  })
  console.log('PASS migration, scheme roundtrip, permission isolation')
  assert.deepEqual(errors, [])
  console.log('PASS UI')
} finally {
  await browser.close()
  await server.close()
}

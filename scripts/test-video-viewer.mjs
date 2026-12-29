import assert from 'node:assert/strict'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const server = await createServer({ root: process.cwd(), configFile: false, plugins: [vue()], server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 820 } }), errors = []
page.on('pageerror', e => errors.push(e.message))
page.setDefaultTimeout(30000); page.on("pageerror",e=>console.log(e.message));page.on("console",m=>{if(m.type()==="error")console.log(m.text().slice(0,120))})
const base = 'http://127.0.0.1:' + server.httpServer.address().port
try {
  await page.route('**/sticker-directory?*', route => {
    const author = new URL(route.request().url()).searchParams.get('author_id')
    return route.fulfill({ json: { total: 2, data: [{ id: 77, name: '自制测试表情', author: { user_id: author } }, { id: 88, name: '其他作者表情', author: { user_id: 'different' } }] } })
  })
  await page.goto(base + '/scripts/ui-fixture/features.html')
  await page.waitForFunction(() => window.__qa?.featuresReady)
  await page.evaluate(async()=>{const ctx=window.__qa.ctx;ctx.console.goto("/");await ctx.chat.open(ctx.chat.state.conversations.find(c=>c.id==="normal"))})
  await page.evaluate(video => {
    window.__nativeFullscreen = 0
    HTMLVideoElement.prototype.requestFullscreen = () => { window.__nativeFullscreen++; return Promise.resolve() }
    window.__qa.ctx.chat.state.messages.push({ id:'video-gestures',ts:Date.now(),type:10,sender:'虚拟用户',senderId:'peer',elements:[{type:'video',attrs:{src:video,time:1}}] })
  }, 'data:video/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAIZEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHYTbuMU6uEElTDZ1OsggEeTbuMU6uEHFO7a1OsggID7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsirXsYMPQkBNgI1MYXZmNjAuMTYuMTAwV0GNTGF2ZjYwLjE2LjEwMESJiEB/QAAAAAAAFlSua8GuAQAAAAAAADjXgQFzxYhzk8KQ/QsX8ZyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhA7msoDgibCBQLqBJJqBAhJUw2f8c3OgY8CAZ8iaRaOHRU5DT0RFUkSHjUxhdmY2MC4xNi4xMDBzc9ZjwItjxYhzk8KQ/QsX8WfIoUWjh0VOQ09ERVJEh5RMYXZjNjAuMzEuMTAyIGxpYnZweGfIoUWjiERVUkFUSU9ORIeTMDA6MDA6MDAuNTAwMDAwMDAwAB9DtnXf54EAo8KBAACAkAMAnQEqQAAkAABHCIWFiIWEiAICAnWqA/gD+gIHO3nizzMeXgD+/W7z/+OZNzDE/45t//FhPA4oyP/xUQCjloEA+gDRAQAFEKwAGAAYWC/0AAiMAAAcU7trkbuPs4EAt4r3gQHxggGf8IED')
  const videoRow = page.locator('[data-mid="video-gestures"]'); await videoRow.scrollIntoViewIfNeeded()
  await videoRow.locator('.video-preview img[src^="data:image/"]').waitFor()
  assert.equal(await videoRow.locator('video').count(),0)
  await videoRow.getByRole('button',{name:'在软件内全屏'}).click()
  assert.equal(await page.evaluate(() => window.__nativeFullscreen),0)
  await page.locator('.viewer-mask.video-full video').waitFor()
  assert.equal(await page.locator('.viewer-mask video').getAttribute('controlslist'),'nofullscreen')
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.viewer-mask.video-full').count(),0)
  await page.locator('.viewer-mask video').hover();await page.keyboard.down('Control');await page.mouse.wheel(0,-40);await page.keyboard.up('Control')
  await page.waitForFunction(()=>parseInt(document.querySelector('.viewer-zoom').textContent)>100)
  const videoStyle=await page.locator('.viewer-mask video').getAttribute('style');await page.mouse.wheel(40,30)
  await page.waitForFunction(style=>document.querySelector('.viewer-mask video').getAttribute('style')!==style,videoStyle)
  await page.locator('.viewer-bar button[title="还原"]').click()
  await page.locator('.viewer-mask video').click({position:{x:80,y:160}})
  assert.equal(await page.locator('.viewer-mask').count(),1)
  await page.locator('.viewer-mask header button[title="关闭"]').click()
 await videoRow.locator('.video-preview').click()
 await page.locator('.captions').getByTitle('字幕设置').click()
 await page.locator('.captions select').first().selectOption('file')
 await page.locator('.captions input[type=file]').setInputFiles({name:'sample.vtt',mimeType:'text/vtt',buffer:Buffer.from('WEBVTT\n\n00:00.000 --> 00:05.000\nHello')})
 await page.locator('.captions').getByText('开启字幕').click()
 await page.locator('.video-stage video').evaluate(v=>{v.currentTime=0.1;v.pause()})
 await page.locator('.captions .line').waitFor({timeout:3000})
 const v=page.locator(".video-stage video"); await v.evaluate(el=>{window.sameVideo=el}); await page.locator('.viewer-bar').getByTitle("小窗播放").click(); await page.locator(".video-mini").waitFor(); await page.locator('.viewer-bar').getByTitle("小窗播放").click(); assert.ok(await v.evaluate(el=>el===window.sameVideo && el.paused)); assert.equal(await v.getAttribute("controls"),null)
 assert.deepEqual(errors,[])
 console.log('PASS viewer')
} finally {await browser.close();await server.close()}

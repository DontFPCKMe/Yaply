import assert from 'node:assert/strict'
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright')
const server = await createServer({ root: process.cwd(), configFile: false, optimizeDeps:{include:['vosk-browser','mediabunny']}, plugins: [vue()], server: {proxy:{'/speech':{target:'http://127.0.0.1:5188',changeOrigin:true,headers:{origin:'http://127.0.0.1:5188'}}}, host: '127.0.0.1', port: 0 }, logLevel: 'error' })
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
  await page.goto(base + '/scripts/ui-fixture/features.html?batch-recall')
  await page.waitForFunction(() => window.__qa?.featuresReady)
  await page.evaluate(async()=>{const ctx=window.__qa.ctx;ctx.console.goto("/");await ctx.chat.open(ctx.chat.state.conversations.find(c=>c.id==="normal"))})
  const {readFile}=await import('node:fs/promises')
  const data=async (file,mime)=>'data:'+mime+';base64,'+(await readFile(file)).toString('base64')
  const wav=await data(process.env.TEST_WAV,'audio/wav')
  const video=await data(process.env.TEST_VIDEO,'video/webm')
  await page.evaluate(async ([wav,video])=>{
    for (const [type,url] of [['audio',wav],['video',video]]){
      const src=URL.createObjectURL(await (await fetch(url)).blob())
      window.__qa.ctx.chat.state.messages.push({id:type+'-offline',ts:Date.now(),type:type==='audio'?11:10,sender:'虚拟用户',senderId:'peer',elements:[{type,attrs:{src,time:6}}]})
    }
  },[wav,video])
  const audio=page.locator('[data-mid="audio-offline"]')
  await audio.locator('audio').click({button:'right'})
  await page.locator('.mm-item').getByText('语音转文字').click()
  await audio.locator('.voice-text').getByText('复制',{exact:true}).waitFor()
  const text=await audio.locator('.voice-text p').innerText()
  assert.ok(text.length)
  console.log('voice',text)
  await audio.getByText('收起',{exact:true}).click()
  await page.locator('[data-mid="video-offline"] .video-preview').click()
  await page.locator('.video-stage video').evaluate(v=>{v.pause();v.currentTime=1.3})
  await page.locator('.captions').getByTitle('字幕设置').click()
  assert.equal(await page.locator('.captions select').first().inputValue(),'offline')
  await page.locator('.captions').getByText('开启字幕').click()
  console.log('subtitle',await page.locator('.captions .line').innerText())
  assert.deepEqual(errors,[])
} catch(e){console.log((await page.locator('body').innerText()).slice(-600));throw e}
finally{await browser.close();await server.close()}

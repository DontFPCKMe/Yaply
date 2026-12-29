/** DOM interaction checks complement browser QA; they do not validate visual layout or WebView2. */
import assert from 'node:assert/strict'
import { readFile, mkdir, rm } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { build } from 'esbuild'
import { parse, compileScript } from '@vue/compiler-sfc'
const {Window}=await import(process.env.HAPPY_DOM_MODULE||'happy-dom')
const window=new Window({url:'http://127.0.0.1:8902'})
for(const key of ['window','document','Node','Element','HTMLElement','SVGElement','CustomEvent','Event','MouseEvent','MutationObserver','HTMLImageElement','HTMLVideoElement','HTMLAudioElement','HTMLMediaElement','Image','getComputedStyle','IntersectionObserver','ResizeObserver','requestAnimationFrame','cancelAnimationFrame'])Object.defineProperty(globalThis,key,{value:key==='window'?window:(window as any)[key],configurable:true})
const target=resolve('node_modules/.cache/transfer-dom/components.mjs');await mkdir(dirname(target),{recursive:true})
await build({stdin:{contents:`export {default as SplitFileCard} from './src/components/SplitFileCard.vue';export {default as TransferSettings} from './src/components/TransferSettings.vue';export {default as TransferTray} from './src/components/TransferTray.vue';export {default as MessageItem} from './src/components/MessageItem.vue'`,resolveDir:process.cwd()},outfile:target,bundle:true,format:'esm',platform:'node',external:['vue'],plugins:[{name:'vue',setup(build){build.onLoad({filter:/\.vue$/},async(args)=>{const source=await readFile(args.path,'utf8'),{descriptor}=parse(source,{filename:args.path});const script=compileScript(descriptor,{id:'dom-check',inlineTemplate:true});return{contents:script.content,loader:'ts',resolveDir:dirname(args.path)}});build.onLoad({filter:/\.css$/},()=>({contents:'',loader:'empty'}))}}],logLevel:'silent'})
const {createApp,h,reactive,nextTick,Fragment}=await import('vue')
const {SplitFileCard,TransferSettings,TransferTray,MessageItem}=await import(target+'?t='+Date.now())
const manifest={type:'split_files',protocol:'yh-laoda',version:1,event:'manifest',id:'a'.repeat(32),name:'example.zip',size:2097152,mime:'application/zip',chunkSize:1048576,count:2,sha256:'b'.repeat(64),md5:'c'.repeat(32)}
const job:any=reactive({key:'k',direction:'download',manifest,name:manifest.name,size:manifest.size,parts:[{index:0,size:1048576,downloaded:false},{index:1,size:1048576,downloaded:false}],status:'ready',error:'',chatId:'group',chatType:2})
const calls:any[]=[]
const state=reactive({jobs:[job],settings:{enabled:true,chunkMiB:8,autoConcurrency:true,uploadConcurrency:3,downloadConcurrency:4,maxTasks:2,bandwidthMiB:0,resume:true,verify:true,autoDownload:false},available:true,discovering:false})
const service:any={state,metrics:()=>({loaded:1048576,speed:1000,progress:.5,eta:10,active:2}),async resume(j:any){calls.push('resume');j.status='running'},async pause(j:any,cancel=false){calls.push(cancel?'cancel':'pause');j.status=cancel?'canceled':'paused'},async discover(){calls.push('discover')},async ensureDownload(){calls.push('ensure')},async downloadCopy(){calls.push('copy')},async open(_j:any,direct:boolean){calls.push(direct?'open':'folder')},async saveSettings(settings:any){calls.push(['settings',settings.uploadConcurrency])},async clear(j:any){calls.push('clear');state.jobs=state.jobs.filter(x=>x!==j)}}
const ctx:any={transfers:service,chat:{state:{current:{id:'group',type:2},selected:[],messages:[]},preferences:{antiRecall:false},findMessage:()=>null},group:{tagsOf:()=>[],roleOf:()=>null},auth:{state:{user:{id:'bob'}}}}
const el=document.createElement('div');document.body.append(el)
const app=createApp({render:()=>h(Fragment,[h(MessageItem,{msg:{id:'msg',senderId:'alice',sender:'Alice',type:1,content:{text:JSON.stringify(manifest)},splitManifest:manifest,splitJob:job}}),h('div',{class:'orphan'},[h(SplitFileCard,{manifest,message:{id:'cleaned',senderId:'alice',chatId:'group',chatType:2}})]),h(TransferSettings),h(TransferTray)])});app.provide('ctx',ctx);app.mount(el)
const tick=async()=>{await nextTick();await new Promise(r=>setTimeout(r,20));await nextTick()}
const click=async(label:string,scope:Element=el)=>{const button=[...scope.querySelectorAll('button')].find(b=>b.textContent?.trim()===label);assert.ok(button,'button '+label);button.click();await tick()}
try{
  await click('下载文件',el.querySelector('.orphan')!);assert.ok(calls.includes('ensure'),'cleared caches retain an on-demand download action')
  assert.equal(el.querySelectorAll('.message-row .split-card').length,1)
  assert.equal(el.querySelectorAll('.message-row .file-attachment').length,0)
  const card=el.querySelector('.message-row .split-card')!
  assert.equal(card.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow'),'50')
  await click('下载文件',card);assert.equal(job.status,'running')
  await click('暂停',card);assert.equal(job.status,'paused')
  await click('继续',card);assert.equal(job.status,'running')
  await click('取消',card);assert.equal(job.status,'canceled')
  job.status='failed';job.error='network lost';await tick();assert.match(card.textContent!,/network lost/)
  await click('重试',card);assert.equal(job.status,'running')
  const detail=card.querySelector('button[aria-label="传输详情"]')as HTMLButtonElement;detail.click();await tick();assert.equal(detail.getAttribute('aria-expanded'),'true');assert.match(card.textContent!,/MD5/);assert.match(card.textContent!,/当前并行 2/)
  job.status='complete';job.output='C:\\Downloads\\example.zip';await tick();await click('打开文件',card);await click('所在文件夹',card);assert.ok(calls.includes('open')&&calls.includes('folder'))
  const label=[...el.querySelectorAll('.transfer-settings label')].find(l=>l.textContent?.includes('上传并发上限'))!,input=label.querySelector('input')!
  input.value='2';input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));await tick();assert.equal(state.settings.uploadConcurrency,2);assert.ok(calls.some(c=>Array.isArray(c)&&c[0]==='settings'&&c[1]===2))
  await click('清理已完成与已取消缓存');assert.equal(state.jobs.length,0)
  assert.equal(el.querySelector('.transfer-tray'),null)
  console.log('PASS: real Vue message card, progress accessibility, download/pause/resume/cancel/retry, details, file/folder actions, live settings and cache cleanup')
}finally{app.unmount();window.happyDOM.abort();await rm(dirname(target),{recursive:true,force:true})}

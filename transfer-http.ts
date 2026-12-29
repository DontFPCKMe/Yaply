import { approveDrop, consume } from './drop-grants.ts'
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createReadStream } from 'node:fs'
import { readFile, writeFile, rename, stat, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { normalizeSplitSettings, partSize, HEX_ID } from './src/core/split-files.ts'
import { MD3_MANIFEST_LIMIT, QINIU_ETAG, md3ResourceTarget } from './src/core/md3-split-files.ts'
import { TransferStore, type TransferJob } from './transfer-store.ts'

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
const stores = new Map<string, Promise<TransferStore>>()
const leases = new Map<string, {owner:string; until:number}>()
const operations = new Map<string, Set<AbortController>>()
export async function stopTransfers() {
  for (const set of operations.values()) for (const controller of set) controller.abort()
  for (const promise of stores.values()) {
    const store = await promise
    for (const j of store.jobs.values()) if (['running','staging','merging','verifying'].includes(j.status)) { j.status = 'paused'; await store.save(j) }
  }
}
async function json(req: IncomingMessage) {
  let text = ''
  for await (const data of req) { text += data; if (Buffer.byteLength(text) > 20000) throw new Error('请求过大') }
  return text ? JSON.parse(text) : {}
}
export async function authenticatedAccount(req: IncomingMessage, directory: string) {
  const address = req.socket.remoteAddress || ''
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address)) throw new Error('仅允许本机访问传输任务')
  if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) throw new Error('跨站请求被拒绝')
  const token = String(req.headers.token || ''), account = String(req.headers['x-yh-account'] || '')
  if (!token || !account || account.length > 128 || account.includes('\0')) throw new Error('请先登录')
  const secret = process.env.YH_BOT_BRIDGE_SECRET || ''
  if (secret) {
    const expected = createHmac('sha256',secret).update(`yh-split-v1\0${account}\0${createHash('sha256').update(token).digest('hex')}`).digest('hex')
    const proof = String(req.headers['x-yh-transfer-proof'] || '')
    if (!/^[a-f0-9]{64}$/.test(proof) || !timingSafeEqual(Buffer.from(expected),Buffer.from(proof))) throw new Error('传输安全会话无效，请重新登录或重启客户端')
    return account
  }
  const session = await readFile(join(directory, 'session.json'), 'utf8').then(JSON.parse).catch(() => null)
  if (session?.token !== token || String(session?.user?.id) !== account) throw new Error('当前账号已切换或登录已失效')
  return account
}
export async function handleTransfers(req: IncomingMessage, res: ServerResponse, dataDir: string,
  downloadDir: (signal: AbortSignal) => string | null | Promise<string | null>, openFile: (path: string, direct?: boolean) => Promise<void>, makeStore: (root: string) => TransferStore = root => new TransferStore(root)) {
  const reply = (value: any, status = 200) => { if (!res.headersSent) res.writeHead(status, JSON_HEADERS); res.end(JSON.stringify(value)) }
  let controller: AbortController | undefined, set: Set<AbortController> | undefined
  try {
    const account = await authenticatedAccount(req, dataDir)
    let init = stores.get(dataDir)
    if (!init) { const store = makeStore(join(dataDir, 'transfers')); init = store.init().then(() => store); stores.set(dataDir, init) }
    const store = await init
    const url = new URL(req.url || '/', 'http://localhost'), segments = url.pathname.split('/').filter(Boolean)
    const key = segments[1], action = segments[2]
    const settingsPath = join(store.root, account.replace(/[^a-zA-Z0-9_-]/g, '_') + '-settings.json')
    async function autoClearCache() {
      const settings = normalizeSplitSettings(await readFile(settingsPath, 'utf8').then(JSON.parse).catch(() => ({})))
      if (!settings.autoClearCache || j.status !== 'complete' || j.cacheCleared) return
      try { await store.clearCompletedCache(j) }
      catch (error: any) { j.cacheError = '缓存清理失败：' + error.message; await store.save(j) }
    }
    if (key === 'settings') {
      if (req.method === 'PUT') {
        const settings = normalizeSplitSettings(await json(req)); const temp = settingsPath + '.tmp'
        await writeFile(temp, JSON.stringify(settings), {mode:0o600}); await rename(temp, settingsPath); reply(settings)
      } else reply(normalizeSplitSettings(await readFile(settingsPath, 'utf8').then(JSON.parse).catch(() => ({}))))
      return
    }
    if (!key && req.method === 'GET') { reply([...store.jobs.values()].filter(j => j.account === account)); return }
    if (key === 'approve-drop' && req.method === 'POST') {
      reply(await approveDrop(account, (await json(req)).path)); return
    }
    if (key === 'read-drop' && req.method === 'POST') {
      const {handle,size} = consume(account, (await json(req)).ticket)
      try {
        if (size > 40 * 1024 * 1024) throw new Error('请使用大文件传输')
        res.writeHead(200, {'content-type':'application/octet-stream','cache-control':'no-store','content-length':size})
        if (!size) res.end()
        else await pipeline(handle.createReadStream({end:size-1}),res)
      } finally { await handle.close() }
      return
    }
    if (key === 'create' && req.method === 'POST') { reply(await store.create(account, await json(req))); return }
    if (key === 'import-md3' && req.method === 'POST') {
      controller = new AbortController()
      set = operations.get(key) || new Set(); operations.set(key, set); set.add(controller)
      res.once('close', () => { if (!res.writableEnded) controller!.abort() })
      reply(await store.importMd3(account, await json(req), controller.signal)); return
    }
    if (!/^[a-f0-9]{64}$/.test(key || '')) throw new Error('无效的传输任务')
    const j = store.jobs.get(key)
    if (!j || j.account !== account) { reply({error:'找不到当前账号的传输任务'}, 404); return }
    if (req.method === 'GET' && !action) { reply(j); return }
    const owner = String(req.headers['x-yh-transfer-client'] || '')
    if (action === 'claim') {
      if (!HEX_ID.test(owner)) throw new Error('传输窗口标识无效')
      const old = leases.get(j.key)
      const owned = !old || old.until < Date.now() || old.owner === owner
      if (owned) leases.set(j.key,{owner,until:Date.now()+15000})
      reply({owned,job:j}); return
    }
    if (action === 'release') { if (leases.get(j.key)?.owner === owner) leases.delete(j.key); reply({ok:true}); return }
    if (action === 'recover') {
      const lease = leases.get(j.key)
      if ((!lease || lease.until < Date.now()) && ['running','staging','merging','verifying'].includes(j.status)) { j.status='paused'; j.leaseEpoch=(j.leaseEpoch||0)+1; await store.save(j) }
      reply(j); return
    }
    controller = new AbortController()
    set = operations.get(key) || new Set(); operations.set(key, set); set.add(controller)
    res.once('close', () => { if (!res.writableEnded) controller!.abort() })
    const signal = controller.signal
    if (action === 'pause' || action === 'cancel') {
      for (const active of set) if (active !== controller) active.abort()
      j.leaseEpoch = (j.leaseEpoch || 0) + 1
      j.status = action === 'pause' ? 'paused' : 'canceled'; await store.save(j); reply(j); return
    }
    if (action === 'source' && req.method === 'PUT') { reply(await store.stage(j, req, signal)); return }
    if (action === 'stage-path' && req.method === 'POST') {
      const {handle,size} = consume(account, (await json(req)).ticket)
      try { reply(await store.stage(j, handle.createReadStream({end:size-1}), signal)) }
      finally { await handle.close() }
      return
    }
    if (action === 'source' && req.method === 'GET') {
      const index = Number(segments[3])
      if (j.direction !== 'upload' || !j.sourceReady || !Number.isSafeInteger(index) || index < 0 || index >= j.manifest!.count || j.status === 'canceled') throw new Error('分块不可读取')
      res.writeHead(200, { ...JSON_HEADERS, 'content-type':'application/octet-stream', 'content-length':partSize(j.manifest!, index) })
      await pipeline(createReadStream(join(store.folder(j),'source'), { start:index * j.chunkSize, end:index * j.chunkSize + partSize(j.manifest!,index) - 1 }), res, { signal }); return
    }
    if (action === 'ingest' && req.method === 'POST') {
      const body = await json(req); if (!Array.isArray(body.parts)) throw new Error('索引无效')
      await store.ingest(j, body.parts); reply(j); return
    }
    if (action === 'checkpoint' && req.method === 'POST') {
      const body = await json(req)
      if (body.epoch != null && body.epoch !== (j.leaseEpoch || 0)) throw new Error('任务状态已在其他窗口改变')
      // Acknowledgements are monotone and scoped to one existing upload piece.
      if (body.index != null) {
        if (j.direction !== 'upload') throw new Error('仅上传任务允许写入发送状态')
        const p = j.parts.find(p => p.index === body.index); if (!p) throw new Error('分块不存在')
        if (body.key != null) {
          if (typeof body.key !== 'string' || (p.key && p.key !== body.key)) throw new Error('上传 key 冲突')
          if (j.wire === 'md3') {
            md3ResourceTarget(body.key)
            if (typeof body.hash !== 'string' || !QINIU_ETAG.test(body.hash) || (p.hash && p.hash !== body.hash)) throw new Error('七牛分块校验值无效')
            p.hash = body.hash
          } else if (!/^[a-zA-Z0-9_.-]{1,240}$/.test(body.key)) throw new Error('上传 key 无效')
          p.key = body.key; p.uploaded = true
        }
        if (j.wire !== 'md3' && body.sent === true && p.key) p.sent = true
      }
      const md3Uploaded = () => j.direction === 'upload' && j.parts.length === j.manifest?.count && j.parts.every(p => p.uploaded && p.key && p.hash)
      if (body.manifestUpload != null) {
        const { key, size } = body.manifestUpload
        if (j.wire !== 'md3' || !md3Uploaded() || !Number.isSafeInteger(size) || size <= 0 || size > MD3_MANIFEST_LIMIT) {
          throw new Error('分块清单尚未就绪或大小无效')
        }
        md3ResourceTarget(key)
        if (j.manifestUpload && (j.manifestUpload.key !== key || j.manifestUpload.size !== size)) throw new Error('清单上传记录冲突')
        j.manifestUpload = { key, size }
      }
      if (HEX_ID.test(body.attemptedId)) { j.attemptedIds ||= []; if (!j.attemptedIds.includes(body.attemptedId)) j.attemptedIds.push(body.attemptedId) }
      if (body.headerSent === true) {
        if (j.wire === 'md3' && (!j.manifestUpload || !md3Uploaded())) throw new Error('分块清单尚未上传')
        j.headerSent = true
      }
      if (body.page != null) {
        const page = Number(body.page)
        if (!Number.isInteger(page) || page < 0 || page >= Math.ceil(j.parts.length/12)) throw new Error('索引页无效')
        if (!j.indexIds[page]) j.indexIds[page] = HEX_ID.test(body.messageId) ? body.messageId : ''
        if (!j.indexIds[page]) throw new Error('索引消息 ID 无效')
        if (body.sent === true && !j.indexSent.includes(page)) j.indexSent.push(page)
      }
      if (body.endSent === true) j.endSent = true
      if (body.status && ['ready','running','paused','failed','complete'].includes(body.status) && j.status !== 'canceled') {
        if (body.status === 'complete') {
          const allUploaded = j.wire === 'md3' ? md3Uploaded() && !!j.manifestUpload
            : j.direction === 'upload' && j.parts.length === j.manifest?.count && j.parts.every(p => p.sent)
          if (!j.headerSent || !allUploaded) throw new Error('传输尚未完成')
        }
        j.status = body.status
      }
      if (typeof body.error === 'string') j.error = body.error.slice(0, 500)
      await store.save(j); await autoClearCache(); reply(j); return
    }
    if (action === 'download' && req.method === 'POST') {
      const index = Number(segments[3])
      if (!['ready','running'].includes(j.status) || Number(req.headers['x-yh-transfer-epoch']) !== (j.leaseEpoch || 0)) throw new Error('任务已暂停或状态已改变')
      j.status = 'running'; await store.save(j)
      signal.throwIfAborted()
      res.writeHead(200, { ...JSON_HEADERS, 'content-type':'application/x-ndjson' })
      let last = 0
      try {
        await store.download(j,index,signal, n => { const now = Date.now(); if (now-last > 250 && !res.destroyed) { res.write(JSON.stringify({loaded:n})+'\n'); last=now } })
        res.end(JSON.stringify({done:true,job:j})+'\n')
      } catch (error:any) { if (!res.destroyed) res.end(JSON.stringify({error:error.message})+'\n') }
      return
    }
    if (action === 'assemble' && req.method === 'POST') {
      const body = await json(req)
      const directory = await downloadDir(signal)
      if (!directory) throw new Error('已取消选择下载目录')
      await store.assemble(j,directory,signal,body.verify !== false); await autoClearCache(); reply(j); return
    }
    if ((action === 'open' || action === 'open-file') && req.method === 'POST') {
      if (j.status !== 'complete' || !j.output || !(await stat(j.output)).isFile()) throw new Error('文件尚未下载或已被移动')
      await openFile(j.output, action === 'open-file'); reply({ok:true}); return
    }
    if (action === 'clear' && req.method === 'POST') { await store.cleanup(j); reply({ok:true}); return }
    if (action === 'restart-download' && req.method === 'POST') {
      if (set.size > 1 || j.direction !== 'download') throw new Error('请先暂停正在运行的任务')
      for (const p of j.parts) { p.downloaded = false; await rm(join(store.folder(j),p.index+'.part'),{force:true}); await rm(join(store.folder(j),p.index+'.part.tmp'),{force:true}) }
      j.status = 'ready'; j.cacheCleared = false; j.cacheError = ''; await store.save(j); reply(j); return
    }
    reply({error:'传输操作不存在'},404)
  } catch (e:any) { if (!res.destroyed) reply({error:e.message},400) }
  finally { if (controller && set) { set.delete(controller); if (!set.size) operations.delete(new URL(req.url || '/', 'http://localhost').pathname.split('/')[2]) } }
}

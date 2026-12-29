/** Disk-backed split transfer store. Authentication and routing live in transfer-http.ts. */
import { createHash, randomBytes } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, readFile, writeFile, rename, rm, stat, readdir, link, statfs } from 'node:fs/promises'
import { join } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { validateManifest, validatePart, safeSplitName, MiB, MAX_PARTS, HEX_ID, SHA256, type SplitPart } from './src/core/split-files.ts'
import { MD3_MANIFEST_LIMIT, MD3_PROTOCOL, MD3_RESOURCE_HOST, md3ResourceTarget, validateMd3Manifest, type Md3Manifest, type TransferManifest } from './src/core/md3-split-files.ts'

export interface TransferPart extends Partial<SplitPart> { index: number; size: number; hash?: string; uploaded?: boolean; sent?: boolean; downloaded?: boolean; attempts?: number }
export interface TransferJob {
  key: string; account: string; chatId: string; chatType: number; sender: string; direction: 'upload' | 'download'
  manifest?: TransferManifest; name: string; size: number; mime: string; chunkSize: number; parts: TransferPart[]
  status: 'staging' | 'ready' | 'running' | 'paused' | 'failed' | 'complete' | 'canceled' | 'merging' | 'verifying'
  error: string; headerId: string; headerSent?: boolean; indexIds: string[]; indexSent: number[]; endId: string; endSent?: boolean
  output?: string; updated: number; anchor?: string; sourceReady?: boolean; cacheCleared?: boolean; cacheError?: string; attemptedIds?: string[]; leaseEpoch?: number
  wire?: 'md3'; manifestUpload?: { key: string; size: number }; createdAt?: number
}
const id = () => randomBytes(16).toString('hex')
const hdr = { 'referer': 'http://myapp.jwznb.com', 'accept-encoding': 'identity' }
const md3Referer = { 'referer': 'https://myapp.jwznb.com' }
export function resourceTarget(key: string) {
  if (!/^[a-zA-Z0-9_.-]{1,240}$/.test(key)) throw new Error('分块地址不合法')
  return 'https://chat-file.jwznb.com/' + encodeURIComponent(key)
}
export async function cloudFile(url: string, options: RequestInit = {}, depth = 0): Promise<Response> {
  const target = new URL(url)
  if (target.protocol !== 'https:' || target.port || target.username || target.password || !MD3_RESOURCE_HOST.test(target.hostname)) throw new Error('禁止的分块下载地址')
  const response = await fetch(target, { ...options, redirect: 'manual', headers: { ...hdr, ...options.headers } })
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    await response.body?.cancel()
    if (depth >= 4 || !response.headers.get('location')) throw new Error('分块重定向次数过多')
    return cloudFile(new URL(response.headers.get('location')!, target).href, options, depth + 1)
  }
  return response
}

/** 七牛 ETag: 4 MiB 内用原始 SHA-1，否则对各 4 MiB 块的 SHA-1 再做一次 SHA-1。 */
function partDigest(part: TransferPart) {
  if (part.sha256) {
    const hash = createHash('sha256')
    return { update: (bytes: Buffer) => { hash.update(bytes) }, valid: () => hash.digest('hex') === part.sha256 }
  }
  let block = createHash('sha1'), used = 0
  const combined = createHash('sha1')
  const blockSize = 4 * MiB
  function finishBlock() {
    combined.update(block.digest())
    block = createHash('sha1')
    used = 0
  }
  return {
    update(bytes: Buffer) {
      if (part.size <= blockSize) { block.update(bytes); return }
      for (let offset = 0; offset < bytes.length;) {
        const length = Math.min(blockSize - used, bytes.length - offset)
        block.update(bytes.subarray(offset, offset + length))
        used += length
        offset += length
        if (used === blockSize) finishBlock()
      }
    },
    valid() {
      if (part.size > blockSize && used) finishBlock()
      const digest = part.size <= blockSize ? block.digest() : combined.digest()
      return Buffer.concat([Buffer.from([part.size <= blockSize ? 0x16 : 0x96]), digest]).toString('base64url') === part.hash
    },
  }
}

function transferManifest(wire: Md3Manifest, transferId: string): TransferManifest {
  return { format: 'md3', id: transferId, name: wire.name, size: wire.size, mime: wire.mime || 'application/octet-stream',
    chunkSize: wire.chunkSize, count: wire.count }
}
export class TransferStore {
  root: string
  jobs = new Map<string, TransferJob>()
  private saves = new Map<string, Promise<void>>()
  private busy = new Set<string>()
  constructor(root: string, private fetchFile = cloudFile) { this.root = root }
  folder(j: TransferJob) { return join(this.root, j.key) }
  async init() {
    await mkdir(this.root, { recursive: true })
    for (const name of await readdir(this.root)) {
      if (!/^[a-f0-9]{64}$/.test(name)) continue
      try {
        const j = JSON.parse(await readFile(join(this.root, name, 'job.json'), 'utf8')) as TransferJob
        if (j.key !== name || !['upload', 'download'].includes(j.direction) || !Array.isArray(j.parts) || j.parts.length > MAX_PARTS) continue
        if (j.manifest?.format === 'md3') {
          if (!HEX_ID.test(j.manifest.id)) continue
          if (j.direction === 'download') {
            validateMd3Manifest({ ...j.manifest, protocol: MD3_PROTOCOL, version: 1, parts: j.parts })
            j.parts.sort((a, b) => a.index - b.index)
          }
          else if (j.wire !== 'md3' || !SHA256.test(j.manifest.sha256) || !/^[a-f0-9]{32}$/.test(j.manifest.md5)) continue
        } else if (j.manifest) j.manifest = validateManifest(j.manifest)
        if (!['complete', 'canceled', 'failed'].includes(j.status)) j.status = 'paused'
        this.jobs.set(j.key, j)
      } catch { /* An interrupted temporary checkpoint never replaces the last good one. */ }
    }
  }
  async save(j: TransferJob) {
    j.updated = Math.max(Date.now(), j.updated + 1)
    const snapshot = JSON.stringify(j)
    const next = (this.saves.get(j.key) || Promise.resolve()).catch(() => {}).then(async () => {
      await mkdir(this.folder(j), { recursive: true })
      const temporary = join(this.folder(j), 'job.json.tmp')
      await writeFile(temporary, snapshot, { mode: 0o600 })
      await rename(temporary, join(this.folder(j), 'job.json'))
    })
    this.saves.set(j.key, next)
    try { await next } finally { if (this.saves.get(j.key) === next) this.saves.delete(j.key) }
  }
  async importMd3(account: string, input: any, signal: AbortSignal): Promise<TransferJob> {
    const anchor = input.anchor
    if (typeof anchor !== 'string' || !anchor || anchor.length > 128) throw new Error('缺少 .splitfiles 消息标识')
    const target = md3ResourceTarget(input.resource)
    const response = await this.fetchFile(target, { signal: AbortSignal.any([signal, AbortSignal.timeout(120000)]), headers: md3Referer })
    if (response.status !== 200 || !response.body || Number(response.headers.get('content-length')) > MD3_MANIFEST_LIMIT) {
      await response.body?.cancel()
      throw new Error('无法读取 .splitfiles 清单，或清单过大')
    }
    const chunks: Uint8Array[] = []
    let size = 0
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      signal.throwIfAborted()
      size += chunk.length
      if (size > MD3_MANIFEST_LIMIT) throw new Error('.splitfiles 清单过大')
      chunks.push(chunk)
    }
    let value: unknown
    try { value = JSON.parse(Buffer.concat(chunks, size).toString('utf8').replace(/^\uFEFF/, '')) }
    catch { throw new Error('.splitfiles 清单不是有效的 JSON 文件') }
    const manifest = validateMd3Manifest(value)
    signal.throwIfAborted()
    return this.create(account, { ...input, direction: 'download' }, manifest)
  }
  async create(account: string, input: any, md3?: Md3Manifest): Promise<TransferJob> {
    const direction = input.direction === 'download' ? 'download' : 'upload'
    const chatId = String(input.chatId || ''), chatType = Number(input.chatType)
    const sender = direction === 'upload' ? account : String(input.sender || '')
    if (!chatId || chatId.length > 128 || !sender || sender.length > 128 || ![1, 2, 3].includes(chatType)) throw new Error('会话信息不合法')
    const md3Id = md3 ? createHash('sha256').update('md3\0' + input.anchor).digest('hex').slice(0, 32) : ''
    const m = md3 ? transferManifest(md3, md3Id) : direction === 'download' ? validateManifest(input.manifest) : undefined
    const transferId = m?.id || id()
    const key = createHash('sha256').update(JSON.stringify([account, chatId, chatType, sender, transferId, direction])).digest('hex')
    const found = this.jobs.get(key)
    if (found) {
      if (JSON.stringify(found.manifest) !== JSON.stringify(m)) throw new Error('同一传输 ID 的清单发生冲突')
      if (md3 && md3.parts.some((p, i) => {
        const previous = found.parts[i]
        return !previous || p.index !== previous.index || p.hash !== previous.hash || p.size !== previous.size || p.key !== previous.key
      })) throw new Error('同一 .splitfiles 消息的分块记录发生冲突')
      return found
    }
    if ([...this.jobs.values()].filter(j => j.account === account && j.status !== 'canceled').length >= 200) throw new Error('传输记录已满，请先清理已完成任务')
    const name = safeSplitName(m?.name || input.name)
    const wire = direction === 'upload' && input.wire === 'md3' ? 'md3' : undefined
    const maxChunkMiB = wire ? 40 : 32
    const size = m?.size || Number(input.size)
    const chunkSize = m?.chunkSize || Math.max(1, Math.min(maxChunkMiB, Math.floor(Number(input.chunkMiB) || (wire ? 32 : 8)))) * MiB
    if (!Number.isSafeInteger(size) || size <= 0 || (!md3 && Math.ceil(size / chunkSize) > MAX_PARTS)) throw new Error('文件过大，请增大分块大小（最多 16384 块）')
    const j: TransferJob = { key, account, chatId, chatType, sender, direction, manifest: m, name, size, mime: m?.mime || String(input.mime || 'application/octet-stream').slice(0,160), chunkSize,
      parts: md3?.parts || [], status: direction === 'upload' ? 'staging' : 'ready', error: '', headerId: id(),
      indexIds: [], indexSent: [], endId: id(), updated: Date.now(), anchor: input.anchor, wire, createdAt: Date.now() }
    // Pending upload's ID must be durable before staging starts.
    ;(j as any).transferId = transferId
    this.jobs.set(key, j); await this.save(j); return j
  }
  async space(bytes: number) {
    const fs = await statfs(this.root)
    if (Number(fs.bavail) * Number(fs.bsize) < bytes + 16 * MiB) throw new Error('磁盘空间不足，请清理传输缓存或更改数据目录')
  }
  async exclusive<T>(key: string, operation: () => Promise<T>): Promise<T> {
    if (this.busy.has(key)) throw new Error('该分块或文件正在处理')
    this.busy.add(key)
    try { return await operation() } finally { this.busy.delete(key) }
  }
  async stage(j: TransferJob, stream: any, signal: AbortSignal) {
    return this.exclusive(j.key + ':source', async () => {
      if (j.direction !== 'upload' || j.sourceReady || j.status === 'canceled') throw new Error('任务不可暂存')
      await this.space(j.size)
      const sha = createHash('sha256'), md5 = createHash('md5')
      let chunkHash = createHash('sha256'), inChunk = 0, total = 0
      const parts: TransferPart[] = []
      const meter = new Transform({ transform(data: Buffer, _encoding, done) {
        total += data.length
        if (total > j.size) { done(new Error('文件长度超过清单')); return }
        sha.update(data); md5.update(data)
        let offset = 0
        while (offset < data.length) {
          const length = Math.min(j.chunkSize - inChunk, data.length - offset)
          chunkHash.update(data.subarray(offset, offset + length)); offset += length; inChunk += length
          if (inChunk === j.chunkSize) { parts.push({ index: parts.length, size: inChunk, sha256: chunkHash.digest('hex'), messageId: id() }); chunkHash = createHash('sha256'); inChunk = 0 }
        }
        done(null, data)
      } })
      const tmp = join(this.folder(j), 'source.tmp')
      try {
        j.status = 'staging'; await this.save(j)
        await pipeline(stream, meter, createWriteStream(tmp, { mode: 0o600 }), { signal })
        if (total !== j.size) throw new Error('文件长度与清单不符')
        if (inChunk) parts.push({ index: parts.length, size: inChunk, sha256: chunkHash.digest('hex'), messageId: id() })
        const metadata = { id: (j as any).transferId, name: j.name, size: j.size, mime: j.mime,
          chunkSize: j.chunkSize, count: parts.length, sha256: sha.digest('hex'), md5: md5.digest('hex') }
        const manifest = j.wire === 'md3' ? { ...metadata, format: 'md3' as const }
          : validateManifest({ ...metadata, type: 'split_files', protocol: 'yh-laoda', version: 1, event: 'manifest' })
        signal.throwIfAborted()
        await rename(tmp, join(this.folder(j), 'source'))
        signal.throwIfAborted()
        j.manifest = manifest; j.parts = parts; j.sourceReady = true; j.status = 'ready'; j.error = ''; await this.save(j)
      } catch (e: any) { await rm(tmp, { force: true }); if ((j as TransferJob).status !== 'canceled') { j.status = signal.aborted ? 'paused' : 'failed'; j.error = e.message }; await this.save(j); throw e }
      return j
    })
  }
  async ingest(j: TransferJob, parts: any[]) {
    const manifest = j.manifest
    if (!manifest || manifest.format === 'md3' || j.direction !== 'download' || parts.length > 12) throw new Error('索引无效')
    // Validate entire update before changing anything.
    const valid = parts.map(p => validatePart(p, manifest))
    for (const p of valid) {
      const old = j.parts.find(x => x.index === p.index)
      if (old && (old.sha256 !== p.sha256 || old.size !== p.size || old.key !== p.key)) throw new Error('分块索引冲突')
    }
    for (const p of valid) if (!j.parts.some(x => x.index === p.index)) j.parts.push(p)
    j.parts.sort((a, b) => a.index - b.index); await this.save(j)
  }
  async checkPart(path: string, part: TransferPart, signal: AbortSignal) {
    const digest = partDigest(part)
    let size = 0
    for await (const data of createReadStream(path, { signal })) {
      const bytes = data as Buffer
      size += bytes.length
      if (size > part.size) return false
      digest.update(bytes)
    }
    return size === part.size && digest.valid()
  }
  async download(j: TransferJob, index: number, signal: AbortSignal, progress?: (n: number) => void) {
    return this.exclusive(j.key + ':part:' + index, async () => {
      signal.throwIfAborted()
      const part = j.parts.find(p => p.index === index)
      if (j.direction !== 'download' || !part?.key || j.status === 'canceled') throw new Error('分块未就绪')
      const path = join(this.folder(j), index + '.part'), temp = path + '.tmp'
      if (part.downloaded) {
        if (await this.checkPart(path, part, signal).catch(() => false)) return
        signal.throwIfAborted()
        part.downloaded = false
      }
      await this.space(part.size)
      let offset = await stat(temp).then(s => s.size).catch(() => 0)
      if (offset > part.size) { await rm(temp, { force: true }); offset = 0 }
      if (offset < part.size) {
        const md3 = j.manifest?.format === 'md3'
        const target = md3 ? md3ResourceTarget(part.key) : resourceTarget(part.key)
        const response = await this.fetchFile(target, {
          headers: { ...(md3 ? md3Referer : {}), ...(offset ? { Range: `bytes=${offset}-` } : {}) }, signal,
        })
        if (offset && response.status === 416) { await response.body?.cancel(); await rm(temp, {force:true}); throw new Error('断点已失效，请重试') }
        if (!response.ok || !response.body) { await response.body?.cancel(); throw new Error('分块下载失败 HTTP ' + response.status) }
        if (response.status === 206) {
          const expected = `bytes ${offset}-${part.size - 1}/${part.size}`
          if (response.headers.get('content-range') !== expected) { await response.body.cancel(); throw new Error('分块 Range 响应不符') }
        } else if (response.status === 200) offset = 0
        else { await response.body.cancel(); throw new Error('分块响应状态不符') }
        let received = offset
        const meter = new Transform({ transform(data: Buffer, _encoding, done) {
          received += data.length
          if (received > part.size) done(new Error('分块长度超过清单'))
          else { progress?.(received); done(null, data) }
        } })
        await pipeline(response.body as any, meter, createWriteStream(temp, { flags: offset ? 'a' : 'w', mode: 0o600 }), { signal })
      }
      if (!(await this.checkPart(temp, part, signal))) {
        await rm(temp, { force: true }); throw new Error(`第 ${index + 1} 块校验失败，已清除损坏块，可重试`)
      }
      signal.throwIfAborted()
      if ((j as TransferJob).status === 'canceled') throw new Error('任务已取消')
      await rename(temp, path); part.downloaded = true; await this.save(j)
    })
  }
  async assemble(j: TransferJob, directory: string, signal: AbortSignal, verify: boolean) {
    return this.exclusive(j.key + ':merge', async () => {
      if (!j.manifest || j.direction !== 'download' || j.parts.length !== j.manifest.count || j.parts.some(p => !p.downloaded)) throw new Error('分块尚未收齐')
      if (!directory) throw new Error('已取消选择下载目录')
      await mkdir(directory, { recursive: true })
      const fs = await statfs(directory)
      if (Number(fs.bavail) * Number(fs.bsize) < j.size + 16 * MiB) throw new Error('下载目录空间不足')
      const temp = join(directory, '.yh-merge-' + id())
      const sha = j.manifest.sha256 && createHash('sha256')
      const md5 = verify && j.manifest.md5 && createHash('md5')
      let total = 0
      const output = createWriteStream(temp, { flags: 'wx', mode: 0o600 })
      // Always observe writer errors, including errors before pipeline attaches listeners.
      output.on('error', () => {})
      const self = this
      async function* chunks() {
        for (let index = 0; index < j.manifest!.count; index++) {
          const p = j.parts[index]
          const partHash = partDigest(p); let bytes = 0
          for await (const data of createReadStream(join(self.folder(j), index + '.part'))) {
            signal.throwIfAborted(); const buffer = data as Buffer; bytes += buffer.length; total += buffer.length
            partHash.update(buffer); if (sha) sha.update(buffer); if (md5) md5.update(buffer); yield buffer
          }
          if (bytes !== p.size || !partHash.valid()) {
            p.downloaded = false; await rm(join(self.folder(j), index + '.part'), { force: true })
            throw new Error(`第 ${index + 1} 块缓存损坏，请重试下载该块`)
          }
        }
      }
      try {
        j.status = 'merging'; await this.save(j)
        await pipeline(chunks(), output, { signal })
        j.status = 'verifying'; await this.save(j)
        if (total !== j.manifest.size || (sha && sha.digest('hex') !== j.manifest.sha256) || (md5 && md5.digest('hex') !== j.manifest.md5)) {
          throw new Error('完整文件校验失败，索引或清单可能损坏；请重新获取清单')
        }
        let dest = ''
        signal.throwIfAborted()
        for (let n = 0; n < 10000; n++) {
          signal.throwIfAborted()
          dest = join(directory, n ? `(${n}) ${j.name}` : j.name)
          try { await link(temp, dest); break } catch (e: any) { if (e.code !== 'EEXIST') throw e; dest = '' }
        }
        if (!dest) throw new Error('同名文件过多')
        await rm(temp, { force: true }); j.output = dest; j.status = 'complete'; j.error = ''; await this.save(j)
      } catch (e: any) {
        output.destroy(); await rm(temp, { force: true }).catch(() => {})
        if (j.status !== 'canceled') { j.status = signal.aborted ? 'paused' : 'failed'; j.error = e.message; await this.save(j) }
        throw e
      }
    })
  }
  async clearCompletedCache(j: TransferJob) {
    if (j.status !== 'complete') throw new Error('仅完成的任务可以自动清除缓存')
    return this.exclusive(j.key + ':cache', async () => {
      if ([...this.busy].some(k => k !== j.key + ':cache' && k.startsWith(j.key + ':'))) throw new Error('任务正在处理，请稍后清理缓存')
      // Delete only known temporary files beneath this task. Never touch j.output or the user's source path.
      await rm(join(this.folder(j), 'source'), { force: true })
      await rm(join(this.folder(j), 'source.tmp'), { force: true })
      for (const p of j.parts) {
        await rm(join(this.folder(j), p.index + '.part'), { force: true })
        await rm(join(this.folder(j), p.index + '.part.tmp'), { force: true })
      }
      j.sourceReady = false; j.cacheCleared = true; j.cacheError = ''; await this.save(j)
    })
  }
  async cleanup(j: TransferJob) {
    if ([...this.busy].some(k => k.startsWith(j.key + ':'))) throw new Error('任务正在运行，请先暂停并等待操作结束')
    if (!['complete', 'canceled'].includes(j.status)) throw new Error('只能清理完成或取消的任务')
    await this.saves.get(j.key)
    await rm(this.folder(j), { recursive: true, force: true }); this.jobs.delete(j.key)
  }
}

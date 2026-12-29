/** Compact v2 wire format, normalized to v1 internally for existing persisted jobs. */
export const MiB = 1024 * 1024
export const SINGLE_FILE_LIMIT = 40 * MiB
export const MAX_PARTS = 16384
export const INDEX_PAGE_SIZE = 12
export interface SplitManifest {
  format?: 'legacy'
  type: 'split_files'; protocol: 'yh-laoda'; version: 1; event: 'manifest'
  id: string; name: string; size: number; mime: string; chunkSize: number; count: number
  sha256: string; md5: string
}
export interface SplitPart { index: number; size: number; sha256: string; key: string; messageId: string }
export interface SplitEnvelope {
  type: 'split_files'; protocol: 'yh-laoda'; version: 1
  event: 'manifest' | 'index' | 'complete'; id: string; manifest?: SplitManifest
  parts?: SplitPart[]; page?: number; pages?: number
}
export const HEX_ID = /^[a-f0-9]{32}$/
export const SHA256 = /^[a-f0-9]{64}$/
export function safeSplitName(input: unknown) {
  if (typeof input !== 'string' || !input || input.length > 240 || /[\x00-\x1f\x7f/\\:<>"|?*]/.test(input)
    || input === '.' || input === '..' || /[. ]$/.test(input) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(input)) throw new Error('文件名不安全或过长')
  return input
}
export function validateManifest(v: any): SplitManifest {
  if (!v || v.type !== 'split_files' || v.protocol !== 'yh-laoda' || v.version !== 1 || v.event !== 'manifest'
    || !HEX_ID.test(v.id) || !Number.isSafeInteger(v.size) || v.size <= 0 || v.size > MAX_PARTS * 32 * MiB
    || !Number.isSafeInteger(v.chunkSize) || v.chunkSize < MiB || v.chunkSize > 32 * MiB
    || v.count !== Math.ceil(v.size / v.chunkSize) || v.count > MAX_PARTS
    || !SHA256.test(v.sha256) || !/^[a-f0-9]{32}$/.test(v.md5)
    || typeof v.mime !== 'string' || v.mime.length > 160 || /[\r\n\0]/.test(v.mime)) throw new Error('无效的大文件清单')
  safeSplitName(v.name)
  // Copy only protocol fields. Never preserve __proto__, paths, URLs or unknown instructions.
  const { id, name, size, mime, chunkSize, count, sha256, md5 } = v
  return { type: 'split_files', protocol: 'yh-laoda', version: 1, event: 'manifest', id, name, size, mime, chunkSize, count, sha256, md5 }
}
export function partSize(m: Pick<SplitManifest, 'chunkSize' | 'size'>, index: number) { return Math.min(m.chunkSize, m.size - index * m.chunkSize) }
export function partName(m: Pick<SplitManifest, 'id'>, index: number, hash: string) {
  return `yh-split-${m.id}-${String(index + 1).padStart(5, '0')}-${hash}.part`
}
export function parsePartName(name: string) {
  const match = /^yh-split-([a-f0-9]{32})-(\d{5})-([a-f0-9]{64})\.part$/.exec(name || '')
  return match ? { id: match[1], index: Number(match[2]) - 1, sha256: match[3] } : null
}
export function validatePart(v: any, m: SplitManifest): SplitPart {
  if (!v || !Number.isSafeInteger(v.index) || v.index < 0 || v.index >= m.count
    || v.size !== partSize(m, v.index) || !SHA256.test(v.sha256)
    || typeof v.key !== 'string' || !/^[a-zA-Z0-9_.-]{1,240}$/.test(v.key)
    || !HEX_ID.test(v.messageId)) throw new Error('无效的分块索引')
  return { index: v.index, size: v.size, sha256: v.sha256, key: v.key, messageId: v.messageId }
}
/** A single small header before the files; file messages carry their own piece indexes. */
export function serializeSplitManifest(input: SplitManifest): string {
  const m = validateManifest(input)
  return JSON.stringify({ type: 'split_files', v: 2, id: m.id, name: m.name, size: m.size,
    chunk: m.chunkSize, sha256: m.sha256, md5: m.md5,
    ...(m.mime === 'application/octet-stream' ? {} : { mime: m.mime }) })
}
export function splitPartFromMessage(message: any, m: SplitManifest): SplitPart | null {
  if (message?.recalled) return null
  const file = message?.elements?.find((e: any) => e.type === 'file'), content = message?.content || {}
  const part = parsePartName(content.file_name || file?.attrs?.name)
  if (!part || part.id !== m.id) return null
  try { return validatePart({ ...part, size: Number(content.file_size ?? file?.attrs?.size),
    key: content.file_url || file?.attrs?.src, messageId: message.id }, m) } catch { return null }
}
export function parseSplitText(text: unknown): { envelope: SplitEnvelope; manifest: SplitManifest } | null {
  if (typeof text !== 'string' || text.length > 12000 || !text.startsWith('{') || !text.includes('split_files')) return null
  try {
    const v = JSON.parse(text)
    if (v.type === 'split_files' && v.v === 2) {
      const m = validateManifest({ type: 'split_files', protocol: 'yh-laoda', version: 1, event: 'manifest',
        id: v.id, name: v.name, size: v.size, chunkSize: v.chunk, count: Math.ceil(v.size / v.chunk),
        sha256: v.sha256, md5: v.md5, mime: v.mime ?? 'application/octet-stream' })
      return { envelope: m, manifest: m }
    }
    if (v.type !== 'split_files' || v.protocol !== 'yh-laoda' || v.version !== 1 || !HEX_ID.test(v.id)) return null
    const m = validateManifest(v.event === 'manifest' ? v : v.manifest)
    if (m.id !== v.id) return null
    if (v.event === 'manifest') return { envelope: m, manifest: m }
    if (v.event === 'index' && Array.isArray(v.parts) && v.parts.length > 0 && v.parts.length <= INDEX_PAGE_SIZE
      && Number.isSafeInteger(v.page) && Number.isSafeInteger(v.pages) && v.pages === Math.ceil(m.count / INDEX_PAGE_SIZE)
      && v.page >= 0 && v.page < v.pages) {
      const parts = v.parts.map((p: any) => validatePart(p, m))
      if (parts.some((p: SplitPart, n: number) => p.index !== v.page * INDEX_PAGE_SIZE + n)
        || parts.length !== Math.min(INDEX_PAGE_SIZE, m.count - v.page * INDEX_PAGE_SIZE)) return null
      return { envelope: { type: 'split_files', protocol: 'yh-laoda', version: 1, event: 'index', id: m.id, manifest: m, parts, page: v.page, pages: v.pages }, manifest: m }
    }
    if (v.event === 'complete') return { envelope: { type: 'split_files', protocol: 'yh-laoda', version: 1, event: 'complete', id: m.id, manifest: m }, manifest: m }
  } catch { /* Unrecognized JSON remains a normal text message. */ }
  return null
}
export interface SplitSettings {
  enabled: boolean; chunkMiB: number; autoConcurrency: boolean; uploadConcurrency: number; downloadConcurrency: number
  resume: boolean; verify: boolean; autoDownload: boolean; autoClearCache: boolean; maxTasks: number; bandwidthMiB: number
}
export const splitDefaults: SplitSettings = { enabled: true, chunkMiB: 32, autoConcurrency: true, uploadConcurrency: 3, downloadConcurrency: 4, resume: true, verify: true, autoDownload: false, autoClearCache: false, maxTasks: 2, bandwidthMiB: 0 }
export function normalizeSplitSettings(v: any = {}): SplitSettings {
  const n = (key: string, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.floor(Number(v[key]) || splitDefaults[key])))
  return { enabled: v.enabled !== false, chunkMiB: n('chunkMiB', 1, 40), autoConcurrency: v.autoConcurrency !== false,
    uploadConcurrency: n('uploadConcurrency', 1, 8), downloadConcurrency: n('downloadConcurrency', 1, 8),
    resume: v.resume !== false, verify: v.verify !== false, autoDownload: v.autoDownload === true, autoClearCache: v.autoClearCache === true,
    maxTasks: n('maxTasks', 1, 4), bandwidthMiB: Number(v.bandwidthMiB) > 0 ? Math.max(0.1, Math.min(1024, Number(v.bandwidthMiB))) : 0 }
}
/** Fair shared slot budget: each pump submits at most one piece per task per round. */
export function adaptiveSlots(settings: SplitSettings, direction: 'upload' | 'download', healthy: number, memoryGiB = 4) {
  const manual = direction === 'upload' ? settings.uploadConcurrency : settings.downloadConcurrency
  return settings.autoConcurrency ? Math.max(1, Math.min(manual, memoryGiB <= 2 ? 2 : 8,
    Math.floor(64 / settings.chunkMiB), 1 + Math.floor(healthy / 3))) : Math.max(1, Math.min(manual, Math.floor(64 / settings.chunkMiB)))
}

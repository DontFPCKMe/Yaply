import { MAX_PARTS, MiB, SINGLE_FILE_LIMIT, safeSplitName, type SplitManifest } from './split-files'

export const MD3_PROTOCOL = 'yhchat-splitfiles'
export const MD3_EXTENSION = '.splitfiles'
export const MD3_MANIFEST_LIMIT = 8 * MiB
export const QINIU_ETAG = /^[A-Za-z0-9_-]{28}$/
export const MD3_RESOURCE_HOST = /^chat-(?:file|file-oss|storage1)\.jwznb\.com$/i

export interface Md3Part { index: number; key: string; hash: string; size: number }
export interface Md3Manifest {
  protocol: typeof MD3_PROTOCOL; version: 1; name: string; size: number; chunkSize: number
  count: number; mime?: string; parts: Md3Part[]; createdAt?: number
}
export type Md3TransferManifest = Pick<Md3Manifest, 'name' | 'size' | 'chunkSize' | 'count' | 'mime'> & {
  format: 'md3'; id: string; sha256?: string; md5?: string
}
export type TransferManifest = SplitManifest | Md3TransferManifest

export function md3FileName(name: string) {
  const limit = 240 - MD3_EXTENSION.length
  return (name.length <= limit ? name : name.slice(0, limit-49) + '…' + name.slice(-48)) + MD3_EXTENSION
}

/** The MD3 client returns disk/<md5>.<ext>. Existing LaoDa uploads use bare keys. */
export function md3ResourceTarget(value: unknown): string {
  if (typeof value !== 'string' || value.length > 300) throw new Error('无效的分块资源地址')
  const full = /^https?:\/\/([^/]+)\/(.+)$/i.exec(value)
  const host = full ? full[1] : 'chat-file.jwznb.com'
  const key = full ? full[2] : value.replace(/^\/(?!\/)/, '')
  if (!MD3_RESOURCE_HOST.test(host) || !/^(?:disk\/)?[A-Za-z0-9_.-]{1,240}$/.test(key) || /(?:^|\/)\.{1,2}$/.test(key)) {
    throw new Error('无效的分块资源地址')
  }
  return `https://${host}/${key}`
}

export function validateMd3Manifest(input: any): Md3Manifest {
  if (!input || input.protocol !== MD3_PROTOCOL || input.version !== 1 ||
    !Number.isSafeInteger(input.size) || input.size <= 0 ||
    !Number.isSafeInteger(input.chunkSize) || input.chunkSize < MiB || input.chunkSize > SINGLE_FILE_LIMIT ||
    !Number.isSafeInteger(input.count) || input.count < 1 || input.count > MAX_PARTS ||
    !Array.isArray(input.parts) || input.parts.length !== input.count ||
    (input.mime != null && (typeof input.mime !== 'string' || input.mime.length > 160 || /[\r\n\0]/.test(input.mime)))) {
    throw new Error('无效的 .splitfiles 清单或协议版本')
  }
  const name = safeSplitName(input.name)
  const parts: Md3Part[] = []
  let total = 0
  for (const part of input.parts) {
    if (!part || !Number.isInteger(part.index) || part.index < 0 || part.index >= input.count || parts[part.index] ||
      !Number.isSafeInteger(part.size) || part.size <= 0 || part.size > input.chunkSize + 64 * 1024 - 1 ||
      typeof part.hash !== 'string' || !QINIU_ETAG.test(part.hash)) throw new Error('无效或重复的分块记录')
    md3ResourceTarget(part.key)
    // Android reads in 64 KiB buffers and may cross a nominal chunk boundary after a short read.
    parts[part.index] = { index: part.index, key: part.key, hash: part.hash, size: part.size }
    total += part.size
  }
  if (total !== input.size) throw new Error('分块总大小与清单不符')
  return { protocol: MD3_PROTOCOL, version: 1, name, size: total, chunkSize: input.chunkSize, count: input.count,
    ...(input.mime ? { mime: input.mime } : {}), parts,
    ...(Number.isSafeInteger(input.createdAt) ? { createdAt: input.createdAt } : {}) }
}

export function md3MessageFile(message: any) {
  if (message?.recalled) return null
  const file = message?.elements?.find((e: any) => e.type === 'file')
  const name = message?.content?.file_name || file?.attrs?.name
  const key = message?.content?.file_url || file?.attrs?.src
  return typeof name === 'string' && name.toLowerCase().endsWith(MD3_EXTENSION) && typeof key === 'string' && key
    ? { name, key } : null
}

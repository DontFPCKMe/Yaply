import { createLakeside } from '../../../core/lakeside.mjs'
import { resUrl } from '../../../core/res'
import { imageSignature } from '../../../core/upload-image'

export const kinds = ['湖畔', '群聊', '板块', '文章', '产品']
export const intents = ['', '分享作品', '招募内测', '寻找合作', '征集反馈']
export const icons = ['lakeside','chat','layers','page','grid']
export const sourceId = (s: any, type: number) => String((type === 1 ? s?.chatId : s?.id) ?? '')
export const sourceName = (s: any) => String(s?.nickname || s?.title || s?.name || '')
export const title = (row: any) => String(row.type === 4 ? row.content?.name || '未命名产品' :
  sourceName(row.source) || row.content?.name || (row.type <= 3 ? '原内容不可用' : '湖畔动态'))
export const intro = (row: any) => String(row.content?.caption || row.content?.introduction || row.source?.introduction || row.source?.desc || '')
export const author = (row: any) => String(row.publisher?.nickname || (row.mine ? '我' : '云湖用户'))
export const when = (row: any) => {
  const date = new Date(Number(row.publishTime) * 1000)
  return row.publishTime && date.getTime() > 0 ? date.toLocaleDateString('zh-CN',{month:'numeric',day:'numeric',year:'numeric'}) : ''
}
export function web(url: string) {
  try {
    const u = new URL(url)
    if (['http:', 'https:'].includes(u.protocol) && !u.username && !u.password) return u.href
  } catch {}
  return ''
}
export const picture = (url: string) => typeof url === 'string' && (web(url) || /^[\w.-]+(?:\/[\w.-]+)*$/.test(url)) ? resUrl(url) : ''
export const avatar = (row: any) => picture(row.content?.icon || row.source?.avatarUrl || row.source?.avatar || row.publisher?.avatarUrl)
export const cover = (row: any) => picture(row.type === 4 ? row.content?.banner :
  +row.content?.coverMode ? row.source?.coverUrl || row.source?.cover || row.source?.imageUrl || row.source?.avatarUrl || row.source?.avatar : '')
export function lakeApi(api: any) {
  // Reuse the desktop API proxy while retaining lossless numeric ID decoding.
  return createLakeside({token: api.token, fetchImpl: (url: string, init: RequestInit) =>
    fetch(api.base + new URL(url).pathname, init)})
}
export function available(s: any, type: number) {
  return !!sourceId(s,type) && !!sourceName(s).trim() && (type === 1 ||
    (Number(s.isDraft ?? 0) !== 1 && Number(s.auditStatus ?? 0) === 0 && Number(s.visibleRange ?? 0) === 0))
}
export function edit(row: any = { type: 1 }, published = false) {
  const c = row.content || {}
  const group = row.group || {}, board = row.board || {}
  return {
    published, id: row.id == null ? '' : String(row.id), type: Number(row.type),
    source: row.source, sourceId: String(row.sourceId || sourceId(row.source,row.type)),
    caption: c.caption || '', coverMode: Number(c.coverMode ?? 0),
    name: c.name || '', introduction: c.introduction || '', description: c.description || '',
    url: c.url || '', intent: Number(c.intent || 1), banner: c.banner || '', icon: c.icon || '',
    screenshots: Array.isArray(c.screenshots) ? [...c.screenshots] as string[] : [] as string[],
    groupId: String(c.groupId || group.chatId || ''), groupName: sourceName(group),
    baId: String(c.baId || board.id || ''), boardName: sourceName(board),
  }
}
export type Form = ReturnType<typeof edit>
export function body(f: Form) {
  const base = { type:f.type, ...(f.id && {id:f.id}) }
  if (f.type !== 4) {
    if (!f.sourceId) throw Error('请先选择要推荐的' + kinds[f.type])
    return { ...base, sourceId:f.sourceId, content:{ caption:f.caption, coverMode:f.coverMode } }
  }
  if (!f.name.trim()) throw Error('请填写产品名称')
  if (f.url && !web(f.url)) throw Error('请填写有效的 HTTP 或 HTTPS 链接')
  return { ...base, content:{
    name:f.name.trim(), introduction:f.introduction, description:f.description, url:f.url.trim(),
    intent:f.intent, icon:f.icon, banner:f.banner, screenshots:f.screenshots,
    ...(f.groupId && {groupId:f.groupId}), ...(f.baId && {baId:Number(f.baId)})
  }}
}
export async function prepare(file: File) {
  const max = 512 * 1024
  if (file.size > 40*1024*1024) throw Error('图片超过 40 MB')
  const format = imageSignature(new Uint8Array(await file.slice(0,32).arrayBuffer()))
  if (!format) throw Error('请选择 PNG、JPEG、WebP 或 GIF 图片')
  if (file.size <= max) return file
  if (format.ext === 'gif') throw Error('动态图请先压缩至 512 KB 以内')
  const img = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const scale = Math.min(1,1920/Math.max(img.width,img.height))
    for (let n=0;n<5;n++) {
      canvas.width = Math.max(1,Math.round(img.width * scale * .8**n))
      canvas.height = Math.max(1,Math.round(img.height * scale * .8**n))
      canvas.getContext('2d')!.drawImage(img,0,0,canvas.width,canvas.height)
      const blob = await new Promise<Blob|null>(done => canvas.toBlob(done,'image/webp',.9-n*.07))
      if (blob && blob.size <= max) return new File([blob],'lake.webp',{type:blob.type})
    }
    throw Error('压缩后图片仍大于 512 KB，请换用较小的图片')
  } finally { img.close() }
}

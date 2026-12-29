import QRCode from 'qrcode'
import { resUrl } from './res'

export async function createGroupShare(api: any, group: { id: string; type?: number; name: string }) {
  const data = await api.shareCreate(group.id, group.type || 2, group.name)
  const shareUrl = data.shareUrl || ''
  let link = ''
  try {
    const returned = new URL(shareUrl)
    if (returned.protocol === 'https:' && returned.hostname === 'yhfx.jwznb.com' && returned.searchParams.get('key') && returned.searchParams.get('ts')) link = returned.href
  } catch { /* Some responses only contain the key. */ }
  if (!link && data.key && data.ts) {
    const url = new URL('https://yhfx.jwznb.com/share')
    url.searchParams.set('key', data.key)
    url.searchParams.set('ts', String(data.ts))
    link = url.href
  }
  const qr = link ? await QRCode.toDataURL(link, { width: 240, margin: 1 }).catch(() => '') : ''
  const url = data.imageKey ? resUrl(data.imageKey) : ''
  if (!link && !url) throw new Error('云湖未返回可分享的链接或二维码')
  return { link, qr, url, shareUrl }
}

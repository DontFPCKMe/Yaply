export type PhoneAuthMode = 'login' | 'register'
type CaptchaType = 'slide' | 'drag' | 'rotate' | 'click'
export interface CaptchaPoint { x: number; y: number }
export type CaptchaAnswer = { x: number; y?: number } | { angle: number } | { points: CaptchaPoint[] }
export interface PhoneCaptcha {
  id: string
  type: CaptchaType
  master: string
  tile: string
  thumb: string
  width: number
  height: number
  tileWidth: number
  tileHeight: number
  tileX: number
  tileY: number
  count: number
}

export const validMobile = (mobile: string) => /^1\d{10}$/.test(mobile)
export const validSms = (code: string) => /^\d{4,10}$/.test(code)
const imageData = (value: unknown) => typeof value === 'string' && /^data:image\/(?:png|jpe?g|webp|gif);base64,/i.test(value) ? value : ''
const integer = (value: unknown, max: number) => Math.max(0, Math.min(max, Math.round(Number(value) || 0)))

export async function readPhoneCaptcha(raw: any): Promise<PhoneCaptcha> {
  const master = imageData(raw?.master_image)
  const tile = imageData(raw?.tile_image)
  const type = raw?.type
  if (!raw?.id || !master || !['slide', 'drag', 'rotate', 'click'].includes(type) || (['slide', 'drag'].includes(type) && !tile)) {
    throw new Error('云湖返回的验证题目不完整，请重新获取')
  }
  async function dimensions(url: string, declared: any) {
    const image = new Image()
    image.src = url
    await image.decode().catch(() => { throw new Error('验证图片无法显示，请重新获取') })
    return {
      width: integer(declared?.width || image.naturalWidth, 8192),
      height: integer(declared?.height || image.naturalHeight, 8192),
    }
  }
  const [{ width, height }, piece] = await Promise.all([
    dimensions(master, raw.master_size),
    tile ? dimensions(tile, raw.tile_size) : { width: 0, height: 0 },
  ])
  if (!width || !height || (['slide', 'drag'].includes(type) && (!piece.width || !piece.height || piece.width > width || piece.height > height))) throw new Error('验证图片尺寸异常，请重新获取')
  return {
    id: String(raw.id), type, master, tile, thumb: imageData(raw.thumb_image), width, height,
    tileWidth: piece.width, tileHeight: piece.height, tileX: integer(raw.tile_x, width - piece.width),
    tileY: integer(raw.tile_y, height - piece.height), count: integer(raw.dot_count, 30),
  }
}

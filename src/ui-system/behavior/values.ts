import {
  Hct,
  argbFromHex,
  hexFromArgb,
  themeFromSourceColor,
  QuantizerCelebi,
  Score,
} from '@material/material-color-utilities'
const hex = (v: any) =>
  typeof v === 'string' && /^#[a-f\d]{6}$/i.test(v) ? v : '#000000'
const clamp = (x: number, max = 1) => Math.min(max, Math.max(0, x || 0))
function contrast(c: any) {
  const [r, g, b] = hex(c)
    .slice(1)
    .match(/../g)!
    .map((x) => parseInt(x, 16) / 255)
    .map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000000' : '#ffffff'
}
export function evaluate(x: any, scope: any, budget = { left: 512 }): any {
  if (--budget.left < 0) throw Error('表达式超出预算')
  if (!Array.isArray(x)) return x
  const [op, ...args] = x,
    read = (i: number) => evaluate(args[i], scope, budget)
  if (op === 'get') {
    const k = String(args[0])
    return Object.hasOwn(scope, k) ? scope[k] : undefined
  }
  if (op === 'if') return read(0) ? read(1) : read(2)
  if (op === 'and') return args.every((_, i) => !!read(i))
  if (op === 'or') return args.some((_, i) => !!read(i))
  const a = read(0),
    b = read(1),
    c = read(2)
  switch (op) {
    case 'not':
      return !a
    case '==':
      return a === b
    case '!=':
      return a !== b
    case '>':
      return a > b
    case '<':
      return a < b
    case '>=':
      return a >= b
    case '<=':
      return a <= b
    case '+':
      return typeof a === 'string' || typeof b === 'string'
        ? String(a + b).slice(0, 512)
        : Number(a) + Number(b)
    case '-':
      return a - b
    case '*':
      return a * b
    case '/':
      return Number(b) ? a / b : 0
    case 'min':
      return Math.min(a, b)
    case 'max':
      return Math.max(a, b)
    case 'contrast':
      return contrast(a)
    case 'mix':
      return (
        '#' +
        hex(a)
          .slice(1)
          .match(/../g)!
          .map((n, i) =>
            Math.round(
              parseInt(n, 16) * (1 - clamp(c)) +
                parseInt(hex(b).slice(1 + 2 * i, 3 + 2 * i), 16) * clamp(c),
            )
              .toString(16)
              .padStart(2, '0'),
          )
          .join('')
      )
    case 'alpha':
      return (
        hex(a) +
        Math.round(255 * clamp(b))
          .toString(16)
          .padStart(2, '0')
      )
    case 'hct':
      return hexFromArgb(
        Hct.from(clamp(a, 360), clamp(b, 150), clamp(c, 100)).toInt(),
      )
    case 'hsl':
      return 'hsl(' + Number(a) + ' ' + Number(b) + '% ' + Number(c) + '%)'
    case 'rgb':
    case 'oklch':
      return op + '(' + Number(a) + ' ' + Number(b) + ' ' + Number(c) + ')'
  }
}
export function safe(v: any) {
  const s = String(v)
  if (
    s.length > 512 ||
    !/^[a-zA-Z0-9 #.,()%+*/_-]+$/.test(s) ||
    /\/\*|\*\//.test(s)
  )
    return ''
  for (const m of s.matchAll(/([\w-]+)\s*\(/g))
    if (
      !/^(?:linear-gradient|radial-gradient|conic-gradient|calc|min|max|clamp|color-mix|rgba?|hsla?|oklch|translate[XY3d]*|rotate[XYZ]?|scale[XY]?|skew[XY]?|blur|saturate|brightness|contrast|grayscale|drop-shadow|inset|polygon|circle|ellipse|repeat|minmax|cubic-bezier|steps)$/i.test(
        m[1],
      )
    )
      return ''
  return s
}
export function styles(obj: any, scope: any) {
  const style: any = {}
  for (const k in obj) {
    const v = safe(evaluate(obj[k], scope))
    if (v) style[k] = v
  }
  return style
}
const cache = new Map<string, any>()
function memo(key: string, make: () => any) {
  if (!cache.has(key)) {
    if (cache.size >= 160) cache.delete(cache.keys().next().value)
    cache.set(key, make())
  }
  return cache.get(key)
}
export function palette(seed: string, dark: boolean, oled: boolean) {
  return memo(seed + dark + oled, () => {
    const t = themeFromSourceColor(argbFromHex(hex(seed))),
      o: any = {}
    for (const [k, v] of Object.entries(
      t.schemes[dark ? 'dark' : 'light'].toJSON(),
    ))
      o[k] = hexFromArgb(v as number)
    for (const [key, p] of Object.entries(t.palettes))
      for (const i of [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 95, 99, 100])
        o[key + i] = hexFromArgb(p.tone(i))
    if (dark && oled) o.background = o.surface = '#000000'
    return o
  })
}
export async function sample(img: HTMLImageElement, n = 24) {
  const src = img?.currentSrc || img?.src
  if (!src) return
  return memo(src + n, async () => {
    try {
      await img.decode()
      await new Promise((resolve) => setTimeout(resolve, 0))
      if ((img.currentSrc || img.src) !== src) return
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = n
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0, n, n)
      const data = ctx.getImageData(0, 0, n, n).data,
        pixels = []
      for (let i = 0; i < data.length; i += 4)
        if (data[i + 3] > 190)
          pixels.push(
            (0xff000000 |
              (data[i] << 16) |
              (data[i + 1] << 8) |
              data[i + 2]) >>>
              0,
          )
      if (pixels.length)
        return hexFromArgb(Score.score(QuantizerCelebi.quantize(pixels, 12))[0])
    } catch {
      /* Cross-origin images keep the package seed. */
    }
  })
}

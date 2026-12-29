import { ref } from 'vue'

export const fontName = ref('')
let active: FontFace | undefined
let revision = 0
type Saved = { name: string, bytes: ArrayBuffer }
function record(value?: Saved | null): Promise<Saved | undefined> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('yh-local-font', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('fonts')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('fonts', value === undefined ? 'readonly' : 'readwrite')
      const store = tx.objectStore('fonts')
      const read = value === undefined ? store.get('current') : null
      if (value === null) store.delete('current')
      else if (value) store.put(value, 'current')
      tx.oncomplete = () => resolve(read?.result)
      tx.onabort = () => reject(tx.error)
      db.close()
    }
  })
}

export async function localFont(file?: File | null) {
  const id = ++revision
  if (file && (!/\.(ttf|otf|woff2?)$/i.test(file.name) || !file.size || file.size > 32 * 1024 ** 2))
    throw Error('请选择不超过 32 MiB 的 TTF、OTF、WOFF 或 WOFF2 字体。')
  const data = file === undefined ? await record() : file && { name: file.name, bytes: await file.arrayBuffer() }
  const face = data ? await new FontFace('YhLocal', data.bytes).load() : undefined
  if (id !== revision) return
  if (file !== undefined) await record(data)
  if (id !== revision) return
  if (active) document.fonts.delete(active)
  if (face) document.fonts.add(face)
  active = face
  fontName.value = data?.name || ''
  document.documentElement.classList.toggle('yh-local-font', !!face)
  if (file !== undefined) localStorage.setItem('yh.font.changed', String(Date.now()))
}
export function watchFont() {
  const refresh = () => void localFont().catch(() => console.warn('未能恢复本地字体'))
  refresh()
  window.addEventListener('storage', event => { if (event.key === 'yh.font.changed') refresh() })
}

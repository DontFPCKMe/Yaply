import { isWindowsDesktop } from './desktop-security'

let session: () => any = () => null
export function bindControlSession(provider: () => any) { session = provider }

// Only send the signed session to exact local control routes, never across redirects.
export async function controlFetch(path: string, init: RequestInit = {}) {
  if (!isWindowsDesktop()) return fetch(path, init)
  const url = new URL(path, location.origin)
  if (url.origin !== location.origin || !/^\/(config|file-dir|pick-dir|local-(open|download|save-image|mx-http))$/.test(url.pathname))
    throw new Error('无效的本地请求')
  const invoke = (window as any).__TAURI__.core.invoke
  let current = session()
  if (!current?.user?.id || !current.token)
    current = JSON.parse(await invoke('secure_read', {name:'session'}) || '{}')
  const account = String(current?.user?.id || '')
  if (!account || !current.token) throw new Error('请先登录')
  const proof = await invoke('transfer_session_proof', {account})
  const headers = new Headers(init.headers)
  headers.set('token',current.token)
  headers.set('x-yh-account',account)
  headers.set('x-yh-transfer-proof',proof)
  return fetch(url, {...init,headers,redirect:'error',cache:'no-store'})
}

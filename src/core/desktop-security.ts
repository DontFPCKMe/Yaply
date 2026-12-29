type Invoke = <T>(command: string, args: object) => Promise<T>

export interface DesktopPreferences {
  minimize: boolean
  blurMinutes: number
  captureProtection: boolean
}

export interface DesktopSecurityStatus {
  hasPin: boolean
  locked: boolean
  needsUpgrade: boolean
  retryMs: number
  preferences: DesktopPreferences
}

type Request =
  | { action: 'status' | 'lock' | 'repairLegacy' }
  | { action: 'importLegacy'; values: Record<string, string> }
  | { action: 'unlock'; pin: string }
  | { action: 'setPin'; pin: string; oldPin?: string }
  | { action: 'preferences'; preferences: DesktopPreferences }

function nativeInvoke(): Invoke | undefined {
  if (!/Windows/i.test(globalThis.navigator?.userAgent || '')) return
  const desktop = globalThis.window as any
  if (typeof desktop?.__TAURI_INTERNALS__?.invoke !== 'function') return
  return desktop.__TAURI__?.core?.invoke
}

export function isWindowsDesktop() { return !!nativeInvoke() }

export function desktopSecurity(request: Request): Promise<DesktopSecurityStatus> {
  const invoke = nativeInvoke()
  if (!invoke) return Promise.reject(new Error('Windows 安全存储不可用'))
  return invoke('desktop_security', { request })
}

export async function initializeDesktopSecurity() {
  const source: Record<string, string> = {
    pin: 'yh.data.pin', lock: 'yh.data.lock', accounts: 'yh.data.accounts', session: 'yh.data.session',
    relay: 'yh.data.relay', cache: 'yh.data.cache', recall: 'yh.data.recall', token: 'yh.token', device: 'yh.device',
  }
  const values: Record<string, string> = {}
  for (const [name, key] of Object.entries(source)) {
    const value = localStorage.getItem(key)
    if (value) values[name] = value
  }
  const status = await desktopSecurity({ action: 'importLegacy', values })
  for (const key of Object.values(source)) localStorage.removeItem(key)
  return status
}

import { onScopeDispose } from 'vue'

// WebView2 can lose pointerup when the user switches windows or minimizes to tray.
// Only cancel transient interactions. Never dismiss locks, confirmations or draft editors.
export function onWindowInterruption(cancel: () => void) {
  const controller = new AbortController()
  const options = { signal: controller.signal }
  const hidden = () => { if (document.hidden) cancel() }
  const native = (event: Event) => {
    const { detail } = event as CustomEvent<boolean>
    if (event.type === 'yh-window-focused' ? detail === false : detail === true) cancel()
  }
  window.addEventListener('blur', cancel, options)
  window.addEventListener('pagehide', cancel, options)
  document.addEventListener('visibilitychange', hidden, options)
  for (const type of ['yh-tray','yh-window-minimized','yh-window-focused']) {
    window.addEventListener(type, native, options)
  }
  onScopeDispose(() => controller.abort())
}

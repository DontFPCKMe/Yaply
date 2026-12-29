import { onScopeDispose, ref } from 'vue'

const key = 'yh.editor.markdown-completion'
const changed = 'yh-markdown-completion'
const indentKey = 'yh.editor.code-indent'
export const minCodeIndent = 1
export const maxCodeIndent = 8
function readIndent() {
  const value = Number(localStorage.getItem(indentKey))
  return Number.isInteger(value) && value >= minCodeIndent && value <= maxCodeIndent ? value : 4
}

function read() { return localStorage.getItem(key) !== '0' }

export function useMarkdownCompletionSetting() {
  const enabled = ref(read())
  const indent = ref(readIndent())
  const sync = () => { enabled.value = read(); indent.value = readIndent() }
  window.addEventListener(changed, sync)
  window.addEventListener('storage', sync)
  onScopeDispose(() => {
    window.removeEventListener(changed, sync)
    window.removeEventListener('storage', sync)
  })
  return { enabled, indent, setIndent(value: number) {
    if (!Number.isInteger(value) || value < minCodeIndent || value > maxCodeIndent) return
    localStorage.setItem(indentKey, String(value))
    window.dispatchEvent(new Event(changed))
  }, set(value: boolean) {
    localStorage.setItem(key, value ? '1' : '0')
    window.dispatchEvent(new Event(changed))
  } }
}

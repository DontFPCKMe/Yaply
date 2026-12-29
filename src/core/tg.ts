import {computed} from 'vue'
export const useTg = (ctx:any) => computed(() => !!ctx.uiSystem?.design?.value?.telegram)
export function memberColor(id:string) {
  let n=0
  for(const ch of String(id)) n=(10*n+(/^[0-9]$/.test(ch)?Number(ch):ch.charCodeAt(0)))%7
  return 'var(--tg-name'+n+')'
}
export function summary(raw:string) {
  return String(raw || '').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
    .replace(/<[^>]*>|[【\[]?(?:Markdown|HTML)\s*消息[】\]]?/gi,'')
    .replace(/!?\[([^\]]*)\]\([^)]+\)/g,'$1').replace(/(^|\s)#+ |[*~`]+/g,'')
    .replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/\s+/g,' ').trim()
}

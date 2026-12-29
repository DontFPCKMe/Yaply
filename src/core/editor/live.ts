import { highlighter } from './render'
import { escapeHtml } from './core'
import type { GrammarState } from 'shiki'
import type { ObjectDirective } from 'vue'

type Input = { text: string; active?: boolean; language?: string }
type Row = { text: string; el: HTMLElement; lang?: string; before?: GrammarState; after?: GrammarState; theme?: string; fence?: string; nextLang?: string }
const grammars = new Map<string, Awaited<ReturnType<typeof highlighter>>>()
function markdown(line: string) {
  const safe = escapeHtml(line)
  if (/^(#{1,6}\s|&gt;|\s*(?:[-*+] |\d+\. )|`{3,}|~{3,}|\$\$)/.test(safe))
    return '<span class="md-marker">' + safe + '</span>'
  return safe.replace(/(\*\*[^*]+\*\*|`[^`]+`|\$[^$]+\$|\[[^\]]+\]\([^)]+\))/g, '<span class="md-token">$1</span>')
}
function same(a?: GrammarState, b?: GrammarState) {
  return a === b || (!!a && !!b && !!a.getInternalStack()?.equals(b.getInternalStack()!))
}
function mount(root: HTMLElement) {
  let rows: Row[] = [], frame = 0, revision = 0, last: Input
  let complete = false
  function render(value: Input) {
    const finished = complete
    complete = false
    const previous = last
    last = value
    const generation = ++revision
    cancelAnimationFrame(frame)
    if (value.active===false) { rows.forEach(row=>row.theme=undefined); return }
    const lines = value.text.split('\n')
    let start = 0, tail = 0
    while (start < rows.length && rows[start].text === lines[start]) start++
    while (tail < Math.min(rows.length, lines.length) - start && rows[rows.length-1-tail].text === lines[lines.length-1-tail]) tail++
    // Reuse the outer node on typing. Only replace its tokens when the
    // line is repainted, keeping the same line box and scroll anchor.
    if (lines.length===rows.length && start+tail===lines.length-1) {
      const row=rows[start]
      row.text=lines[start]
      row.theme=undefined
      row.el.textContent=row.text+'\n'
    } else if (start!==lines.length || rows.length!==lines.length) {
    const changed = document.createDocumentFragment()
    const fresh = lines.slice(start, lines.length-tail).map(text => {
      const el = document.createElement('span')
      el.style.display = 'block'
      el.textContent = text + '\n'
      changed.append(el)
      return { text, el }
    })
    for (let i=start; i<rows.length-tail; i++) rows[i].el.remove()
    root.insertBefore(changed, rows[rows.length-tail]?.el ?? null)
    rows = rows.slice(0,start).concat(fresh, rows.slice(rows.length-tail))
    }
    let lang = value.language, fence = '', state: GrammarState | undefined, i = 0
    const theme = document.documentElement.dataset.theme === 'light' ? 'github-light' : 'github-dark'
    // Resume at the nearest finished line. Re-use the entire suffix as
    // soon as both the fence and TextMate stack converge.
    if (previous?.language === value.language && start && rows[start-1].theme===theme) {
      const prior = rows[start-1]
      i=start; state=prior.after; fence=prior.fence || ''; lang=prior.nextLang
    }
    function step() {
      const until = performance.now() + 5
      for (; i<rows.length; i++) {
        if (i % 16 === 15 && performance.now() >= until) { frame = requestAnimationFrame(step); return }
        const row = rows[i]
        let current = lang
        if (value.language === undefined) {
          const m = /^ {0,3}(`{3,}|~{3,})[ \t]*(.*)$/.exec(row.text)
          if (m && !fence) { fence = m[1]; lang = m[2].split(/\s/)[0]; state = undefined }
          else if (m && m[1][0] === fence[0] && m[1].length >= fence.length && !m[2].trim()) {
            current = lang = undefined; fence = ''; state = undefined
          }
        }
        if (row.lang === current && row.theme === theme && same(row.before,state) && row.fence===fence && row.nextLang===lang) {
          if (i >= rows.length-tail && rows.at(-1)?.theme===theme && previous?.language===value.language && finished) { complete=true; return }
          state = row.after
          continue
        }
        if (current && !grammars.has(current)) {
          highlighter(current).catch(()=>null).then(loaded=>{
            if (loaded) grammars.set(current!, loaded)
            else if (generation === revision) { if(grammars.size > 128) grammars.clear(); grammars.set(current!, null) }
            if (generation === revision) { lang = current; step() }
          })
          return
        }
        row.fence=fence; row.nextLang=lang
        row.before = state
        row.lang = current
        row.theme = theme
        const grammar = current && grammars.get(current)
        let html = current === undefined ? markdown(row.text) : escapeHtml(row.text)
        if (grammar) {
          try {
            const tokens = grammar.h.codeToTokensBase(row.text, {lang:grammar.language, theme, grammarState:state, tokenizeMaxLineLength:4096, tokenizeTimeLimit:8})
            state = grammar.h.getLastGrammarState(tokens)
            html = tokens[0].map((t: {content:string;color?:string}) => {
              const color = /^#[\da-f]{6,8}$/i.test(t.color || '') ? t.color : 'inherit'
              return '<span style="color:'+color+'">'+escapeHtml(t.content)+'</span>'
            }).join('')
          } catch { state = undefined }
        } else state = undefined
        row.after = state
        if (html.includes('<') || row.el.childElementCount) row.el.innerHTML = html + '\n'
      }
      complete=true
    }
    step()
  }
  const refresh = () => render(last)
  window.addEventListener('yh-editor-theme', refresh)
  return { render, stop() { revision++; cancelAnimationFrame(frame); window.removeEventListener('yh-editor-theme',refresh) } }
}
const instances = new WeakMap<HTMLElement, ReturnType<typeof mount>>()
export const vLive: ObjectDirective<HTMLElement, Input> = {
  mounted(el,{value}) { const painter=mount(el); instances.set(el,painter); painter.render(value) },
  updated(el,{value,oldValue}) {
    if (value.active===false && oldValue?.active===false) return
    if (value.active!==oldValue?.active || value.text !== oldValue?.text || value.language !== oldValue?.language) instances.get(el)?.render(value)
  },
  unmounted(el) { instances.get(el)?.stop(); instances.delete(el) }
}

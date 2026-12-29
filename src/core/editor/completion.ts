import { computed, ref, shallowRef } from 'vue'
import type { EditAction } from './core'

export const markdownSnippets: { id: EditAction; label: string; syntax: string; keywords?: string }[] = [
  { id: 'bold', label: '粗体', syntax: '**…**' },
  { id: 'italic', label: '斜体', syntax: '*…*' },
  { id: 'code', label: '行内代码', syntax: '`…`' },
  { id: 'h1', label: '一级标题', syntax: '#', keywords: 'heading 标题' },
  { id: 'h2', label: '二级标题', syntax: '##', keywords: 'heading 标题' },
  { id: 'quote', label: '引用', syntax: '>', keywords: 'blockquote' },
  { id: 'bullet', label: '无序列表', syntax: '-', keywords: 'list' },
  { id: 'ordered', label: '有序列表', syntax: '1.', keywords: 'list' },
  { id: 'task', label: '任务列表', syntax: '- [ ]', keywords: 'todo' },
  { id: 'codeblock', label: '代码块', syntax: '```', keywords: 'code' },
  { id: 'table', label: '表格', syntax: '| … |' },
  { id: 'link', label: '链接', syntax: '[…](…)' },
  { id: 'mathblock', label: '公式块', syntax: '$$', keywords: 'latex 数学' },
  { id: 'rule', label: '分隔线', syntax: '---', keywords: 'horizontal' },
]
export type CompletionEntry = {
  id: string; label: string; syntax: string; edit?: EditAction; insert?: string; caret?: number
}
type CompletionRange = { locals?: string[]; from: number; to: number; query: string; code?: string; kind?: 'header' | 'directive' | 'syntax'; next?: string }

const markers: Record<string, EditAction[]> = {
  '#': ['h1', 'h2'], '##': ['h2'], '>': ['quote'], '-': ['bullet', 'task', 'rule'],
  '*': ['bullet', 'bold', 'italic'], '**': ['bold'], '1.': ['ordered'],
  '- [': ['task'], '`': ['code', 'codeblock'], '``': ['codeblock'], '```': ['codeblock'],
  '|': ['table'], '[': ['link'], '$': ['mathblock'], '$$': ['mathblock'],
}
const codeWords: Record<string, string> = {
  cpp: 'alignas auto bool break case char class const constexpr continue default delete double else enum explicit false float for if inline int long main namespace new noexcept nullptr operator private protected public return short signed sizeof static std struct switch template this throw true try typedef typename union unsigned using vector virtual void while cout cin string endl',
  javascript: 'async await break case catch class const continue debugger default delete do else export extends false finally for function if import instanceof let new null of return static super switch this throw true try typeof undefined var void while yield console document window Promise',
  typescript: 'abstract any as asserts boolean declare enum implements infer interface keyof namespace never number private protected public readonly satisfies string type unknown',
  python: 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass print raise return self True try while with yield',
  rust: 'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return Self self static struct super trait true type unsafe use where while',
  java: 'abstract boolean break byte case catch char class continue default double else enum extends false final finally float for if implements import instanceof int interface long new null package private protected public return short static super switch this throw throws true try void while',
  go: 'break case chan const continue default defer else fallthrough false for func go goto if import interface map nil package range return select struct switch true type var',
  sql: 'SELECT FROM WHERE JOIN LEFT RIGHT INNER OUTER ON AS GROUP BY ORDER HAVING LIMIT OFFSET WITH INSERT INTO UPDATE DELETE CREATE TABLE VALUES UNION DISTINCT ASC DESC NULL',
  bash: 'case do done elif else esac exit export fi for function if local read return then until while echo printf',
}
const aliases: Record<string, string> = {
  c: 'cpp', 'c++': 'cpp', cxx: 'cpp', h: 'cpp', hpp: 'cpp', js: 'javascript', jsx: 'javascript',
  ts: 'typescript', tsx: 'typescript', py: 'python', rs: 'rust', sh: 'bash', shell: 'bash',
}
const commonWords = 'break case class const continue else false for function if import null return true while'
const headers = 'algorithm any array atomic bit bitset cassert cctype cerrno chrono cmath concepts cstddef cstdint cstdio cstdlib cstring deque filesystem fstream functional iomanip ios iostream iterator limits list map memory mutex numeric optional queue random ranges regex set span sstream stack stdexcept string string_view thread tuple type_traits unordered_map unordered_set utility variant vector bits/stdc++.h stdio.h stdlib.h string.h math.h stdint.h'
const directives = '#define #elif #else #endif #error #if #ifdef #ifndef #include #pragma #undef #warning'

export function fencedCodeLanguage(text: string, lineStart: number): string | null {
  let fence: { marker: string; language: string } | undefined
  const lines = text.slice(0, lineStart).matchAll(/^ {0,3}(`{3,}|~{3,})[ 	]*([^\r\n]*)/gm)
  for (const match of lines) {
    if (!fence) fence = { marker: match[1], language: match[2].trim().split(/\s/)[0] }
    else if (match[1][0] === fence.marker[0] && match[1].length >= fence.marker.length && !match[2].trim()) fence = undefined
  }
  if (!fence) return null
  const current = /^ {0,3}(`{3,}|~{3,})[ \t]*\r?(?:\n|$)/.exec(text.slice(lineStart))
  if (current && current[1][0] === fence.marker[0] && current[1].length >= fence.marker.length) return null
  return fence.language
}

export function markdownCompletionRange(line: string, cursor: number, manual = false, language: string | null = null, next = '', context = ''): CompletionRange | null {
  if (language !== null) {
    const normalized = language.toLowerCase()
    const code = Object.hasOwn(aliases, normalized) ? aliases[normalized] : normalized
    const header = code === 'cpp' && /^\s*#\s*include\s*[<"]([\w./+-]*)$/.exec(line)
    if (header) return { from: cursor - header[1].length, to: cursor, query: header[1], code, kind: 'header', next }
    const directive = code === 'cpp' && /^\s*(#[a-z]*)$/i.exec(line)
    if (directive) return { from: cursor - directive[1].length, to: cursor, query: directive[1], code, kind: 'directive' }
    // Ignore comment delimiters inside strings, and don't suggest keywords inside a literal.
    let quote = ''
    for (let i=0; i<line.length; i++) {
      const char=line[i]
      if (quote) {
        if (char==='\\') i++
        else if (char===quote) quote=''
      } else if (char==='"' || char==="'" || char==='`') quote=char
      else if ((char==='#' && /^(python|bash|yaml)$/.test(code)) ||
               (code==='sql' ? line.startsWith('--',i) : line.startsWith('//',i))) return null
    }
    if (quote) return null
    const query = /[a-zA-Z_]\w*$/.exec(line)?.[0] ?? ''
    if (!query && !manual) return null
    const locals = context.match(/\b[a-zA-Z_]\w{1,63}\b/g) || []
    return { from: cursor - query.length, to: cursor, query, code, locals }
  }
  const command = /^\s*\/([\p{L}\p{N}_-]{0,24})$/u.exec(line)
  if (command) return { from: cursor - command[1].length - 1, to: cursor, query: command[1] }
  const marker = line.trimStart()
  if (markers[marker]) return { from: cursor - marker.length, to: cursor, query: marker, kind: 'syntax' }
  return manual ? { from: cursor, to: cursor, query: '' } : null
}

export function codePair(line: string, next: string, key: string, language: string) {
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`' }
  if (/^\s*#\s*include\s*$/.test(line) && ['c', 'cpp', 'c++', 'cxx'].includes(language.toLowerCase())) pairs['<'] = '>'
  if (key === next && /^[)\]}>"'`]$/.test(key)) return { insert: '', move: 1 }
  if (!Object.hasOwn(pairs, key) || (next && !/[\s),\]}>;:]/.test(next))) return null
  if (/['"`]/.test(key) && /[\w\\]$/.test(line)) return null
  return { insert: key + pairs[key], move: 1 }
}

function candidates(range: CompletionRange): CompletionEntry[] {
  const query = range.query.toLowerCase()
  if (range.code !== undefined) {
    const dictionary = range.kind === 'header' ? headers : range.kind === 'directive' ? directives
      : range.code === 'typescript' ? codeWords.javascript + ' ' + codeWords.typescript
      : (Object.hasOwn(codeWords, range.code) ? codeWords[range.code] : commonWords)
    const keywords = dictionary.split(' ')
    return [...new Set([...keywords,...(range.locals || [])])].filter(word => word.toLowerCase().startsWith(query) && word !== range.query).slice(0, 30).map(word => {
      if (word === '#include') return { id: word, label: word, syntax: '<…>', insert: '#include <>', caret: 10 }
      return { id: word, label: word, syntax: range.kind === 'header' ? '头文件' : keywords.includes(word) ? '关键字' : '标识符', insert: word }
    })
  }
  const snippets = range.kind === 'syntax' ? markdownSnippets.filter(x => markers[range.query]?.includes(x.id))
    : markdownSnippets.filter(x => (x.id + ' ' + x.label + ' ' + (x.keywords || '')).includes(query))
  return snippets.map(x => ({ ...x, edit: x.id }))
}

export function useMarkdownCompletion(apply: (entry: CompletionEntry, range: CompletionRange) => void) {
  const range = shallowRef<CompletionRange | null>(null)
  const selected = ref(0)
  const entries = computed(() => range.value ? candidates(range.value) : [])
  function close() { range.value = null }
  function update(next: CompletionRange | null) {
    if (next?.from !== range.value?.from || next?.query !== range.value?.query) selected.value = 0
    range.value = next
  }
  function choose(index = selected.value) {
    const entry = entries.value[index], position = range.value
    close()
    if (entry && position) apply(entry, position)
  }
  function key(event: KeyboardEvent, manualRange: () => CompletionRange | null) {
    if (event.isComposing) return false
    if ((event.ctrlKey || event.metaKey) && event.code === 'Space') update(manualRange())
    else if (!entries.value.length || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false
    else if (event.key === 'ArrowDown') selected.value = (selected.value + 1) % entries.value.length
    else if (event.key === 'ArrowUp') selected.value = (selected.value + entries.value.length - 1) % entries.value.length
    else if ((event.key === 'Enter' && range.value?.kind !== 'syntax') || event.key === 'Tab') {
      const current = manualRange(), previous = range.value
      if (!current || !previous || current.from !== previous.from || current.to !== previous.to
        || current.query !== previous.query || current.code !== previous.code || current.kind !== previous.kind
        || current.next !== previous.next) {
        close()
        return false
      }
      choose()
    }
    else if (event.key === 'Escape') close()
    else return false
    event.preventDefault()
    event.stopPropagation()
    return true
  }
  return { entries, selected, close, update, choose, key }
}

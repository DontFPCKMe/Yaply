// Translate named arguments and interpolated strings while keeping comments and Lua long strings intact.
export function compileLua(source: string, depth = 0): string {
  if (depth > 20) throw Error('Lua 模板嵌套过深')
  const tokens: { text: string; kind: 'code' | 'space' | 'string' }[] = []
  const long = /\[(=*)\[/y
  const basic = /\s+|--[^\r\n]*|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|[A-Za-z_]\w*|==|[\s\S]/y
  for (let offset = 0; offset < source.length;) {
    const comment = source.startsWith('--', offset)
    long.lastIndex = offset + (comment ? 2 : 0)
    const marker = long.exec(source)
    if (marker) {
      const closing = ']' + marker[1] + ']'
      const end = source.indexOf(closing, long.lastIndex)
      if (end < 0) throw Error('Lua 长字符串或注释未闭合')
      const next = end + closing.length
      tokens.push({ text: source.slice(offset, next), kind: comment ? 'space' : 'string' })
      offset = next
      continue
    }
    basic.lastIndex = offset
    const text = basic.exec(source)![0]
    tokens.push({ text, kind: /^\s|^--/.test(text) ? 'space' : text.length > 1 && /^["']/.test(text) ? 'string' : 'code' })
    offset += text.length
  }
  const pairs: boolean[] = []
  return tokens.map(({ text, kind }, i) => {
    if (kind === 'string') return compileString(text, depth)
    if (kind !== 'code') return text
    if (text === '(') {
      let key = i + 1
      while (tokens[key]?.kind === 'space') key++
      let equal = key + 1
      while (tokens[equal]?.kind === 'space') equal++
      const named = /^[A-Za-z_]\w*$/.test(tokens[key]?.text || '') && tokens[equal]?.text === '='
      pairs.push(named)
      return named ? '({' : '('
    }
    return text === ')' && pairs.pop() ? '})' : text
  }).join('')
}
function compileString(token: string, depth: number) {
  const mark = token.startsWith('[') ? token.indexOf('[', 1) + 1 : 1
  const end = token.length - mark
  const piece = (start: number, stop: number) => token.slice(0, mark) + token.slice(start, stop) + token.slice(end)
  const args: string[] = []
  let cursor = mark
  for (let i = mark; i < end - 1; i++) {
    if (token[i] === '\\' && mark === 1) { i++; continue }
    if (token[i] !== '$' || token[i + 1] !== '{') continue
    let nesting = 1, quote = '', j = i + 2
    for (; j < end && nesting; j++) {
      const char = token[j]
      if (char === '\\' && mark === 1 && token[j + 1] === token[0]) {
        j++
        quote = quote === token[j] ? '' : token[j]
      } else if (quote) {
        if (char === '\\') j++
        else if (char === quote) quote = ''
      } else if (char === '"' || char === "'") quote = char
      else if (char === '{') nesting++
      else if (char === '}') nesting--
    }
    if (nesting) continue
    const expr = token.slice(i + 2, j - 1)
    args.push(piece(cursor, i), 'function() return (' + compileLua(mark === 1 ? expr.replace(/\\(["'])/g, '$1') : expr, depth + 1) + ') end')
    cursor = j
    i = j - 1
  }
  return args.length ? '__template(' + [...args, piece(cursor, end)].join(', ') + ')' : token
}

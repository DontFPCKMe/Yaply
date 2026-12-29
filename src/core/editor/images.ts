export interface UploadedEditorImage {
  url: string
  alt: string
}

export interface EditorImageInsertion {
  content: string
  start: number
  end: number
  render: (images: UploadedEditorImage[]) => string
}

export function editorImageFiles(data: DataTransfer | null) {
  if (!data) return []
  const files = Array.from(data.files).filter(file => file.type.startsWith('image/'))
  if (files.length) return files
  return Array.from(data.items).flatMap(item => {
    const file = item.kind === 'file' && item.type.startsWith('image/') ? item.getAsFile() : null
    return file ? [file] : []
  })
}

export function imageMarkdown({ url, alt }: UploadedEditorImage) {
  return '![' + alt.replace(/[\\\[\]\r\n]/g, '') + '](' + url.replace(/[()]/g, char => char === '(' ? '%28' : '%29') + ')'
}

export function textChange(before: string, after: string) {
  let start = 0, end = before.length, resultEnd = after.length
  while (start < Math.min(end, resultEnd) && before[start] === after[start]) start++
  while (end > start && resultEnd > start && before[end - 1] === after[resultEnd - 1]) { end--; resultEnd-- }
  return { start, end, resultEnd }
}

export function rebaseImageInsertion(insertion: EditorImageInsertion, content: string) {
  if (content === insertion.content) return
  const edit = textChange(insertion.content, content)
  const shift = edit.resultEnd - edit.end
  const map = (offset: number) => {
    if (offset <= edit.start) return offset
    return offset >= edit.end ? offset + shift : edit.resultEnd
  }
  if (edit.start === edit.end && edit.start === insertion.start && insertion.start !== insertion.end) {
    insertion.start += shift
  } else {
    insertion.start = map(insertion.start)
  }
  insertion.end = map(insertion.end)
  insertion.content = content
}

// A preview may point at the local referer proxy. That address cannot be
// resolved on the recipient's device. Never send a local preview or blob.
export function publicImageUrl(input:string){
  let raw=input.trim().replace(/\\([()])/g,'$1')
  const proxy=/^(?:https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?)?\/res\/(chat-img[23]?\.jwznb\.com)\/(.+)$/i.exec(raw)
  if(proxy) raw='https://'+proxy[1]+'/'+proxy[2]
  if(/^chat-img[23]?\.jwznb\.com\//i.test(raw))raw='https://'+raw
  if(raw.startsWith('//'))raw='https:'+raw
  if(/^[a-f\d]{32}\.(?:png|jpe?g|gif|webp|avif)$/i.test(raw)) raw='https://chat-img.jwznb.com/'+raw
  let url:URL
  try{url=new URL(raw)}catch{throw Error('图片需要完整网址，请先上传本地图片')}
  if(!/^https?:$/.test(url.protocol)||url.username||url.password||['localhost','127.0.0.1','[::1]'].includes(url.hostname))
    throw Error('图片地址仅在本机可用，请先上传图片')
  if(/^chat-img[23]?\.jwznb\.com$/i.test(url.hostname))url.protocol='https:'
  return url.href.replace(/\(/g,'%28').replace(/\)/g,'%29')
}

// Keep captions in the editable draft. Emit the simple empty-alt form used
// by Yunhu for hosted images, without modifying inline or fenced code.
export function wireMarkdown(text:string) {
  if(!text.includes('!['))return text
  let fence=''
  return text.split('\n').map(line=>{
    const mark=/^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if(fence){
      if(mark && mark[0]===fence[0] && mark.length>=fence.length && !line.trim().slice(mark.length).trim())fence=''
      return line
    }
    if(mark){fence=mark;return line}
    if(/^(?:    |\t)/.test(line))return line
    return line.replace(/(`+).*?\1|(?<!\\)!\[((?:\\.|[^\]\\])*)\]\(\s*(<[^>]*>|(?:\\.|[^()\\]|\([^()]*\))*)\)/g,
      (original,ticks,alt,value)=>{
        if(ticks)return original
        const raw=value.trim().replace(/^<(.+)>$/,'$1').replace(/\s+["'][^"']*["']$/,'')
        const url=publicImageUrl(raw)
        const hosted=/^https:\/\/chat-img[23]?\.jwznb\.com\//i.test(url)
        return '!['+(hosted?'':alt)+']('+url+')'
      })
  }).join('\n')
}

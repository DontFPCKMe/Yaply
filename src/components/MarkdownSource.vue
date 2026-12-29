<script setup lang="ts">
import { codeEdit } from '../core/editor/core'

import { ref,computed,watch,nextTick,shallowRef } from 'vue'
import MarkdownCompletion from './MarkdownCompletion.vue'
import { editorImageFiles } from '../core/editor/images'
import { codePair, fencedCodeLanguage, markdownCompletionRange, useMarkdownCompletion } from '../core/editor/completion'
import { markdownAction,markdownEnter,indentCode,indentMarkdown,type EditAction } from '../core/editor/core'
const props=defineProps<{modelValue:string;disabled?:boolean;active?:boolean;lineNumbers?:boolean;zoom?:number;fontSize?:number;completionEnabled?:boolean;codeIndent?:number}>(),emit=defineEmits(['update:modelValue','undo','redo','images','scroll'])
const input=ref<HTMLTextAreaElement>(),paint=ref<HTMLElement>(),gutter=ref<HTMLElement>(),numbers=ref('1')
import { vLive } from '../core/editor/live'
let lineCount=1
const highlighted=computed(()=>props.codeIndent !== undefined)
let selection={start:0,end:0}
function remember(){if(input.value)selection={start:input.value.selectionStart,end:input.value.selectionEnd}}
watch(()=>[props.modelValue,props.active,props.lineNumbers],()=>{
  if(props.active===false)return
  if(props.lineNumbers) {
    let count=1
    for(let i=props.modelValue.indexOf('\n');i>=0;i=props.modelValue.indexOf('\n',i+1)) count++
    if(count!==lineCount) {
      numbers.value=Array.from({length:count},(_,i)=>i+1).join('\n')
      lineCount=count
    }
  }
  nextTick(()=>{if(paint.value && input.value)paint.value.scrollTop=input.value.scrollTop})
},{immediate:true})
function update(value:string,start?:number,end=start){emit('update:modelValue',value);if(start!=null)void nextTick(()=>{input.value?.focus();input.value?.setSelectionRange(start,end!);remember()})}
function action(id:EditAction){rememberIfFocused();const value=markdownAction(props.modelValue,selection,id);update(value.text,value.start,value.end)}
function rememberIfFocused(){if(document.activeElement===input.value)remember()}
const completion = useMarkdownCompletion((entry, { from, to }) => {
  const value = input.value?.value ?? props.modelValue
  const text = value.slice(0, from) + value.slice(to)
  if (entry.insert !== undefined) {
    const caret = from + (entry.caret ?? entry.insert.length)
    update(text.slice(0, from) + entry.insert + text.slice(from), caret)
  } else if (entry.edit) {
    const result = markdownAction(text, { start: from, end: from }, entry.edit)
    update(result.text, result.start, result.end)
  }
})
function lineContext(field: HTMLTextAreaElement) {
  const end = field.selectionStart
  const start = field.value.slice(0, end).lastIndexOf('\n') + 1
  return { end, line: field.value.slice(start, end), language: fencedCodeLanguage(field.value, start), next: field.value.charAt(end) }
}
function completionRange(manual = false) {
  const field = input.value
  if (props.completionEnabled === false || !field || field.selectionStart !== field.selectionEnd) return null
  const { line, end, language, next } = lineContext(field)
  if (!manual && (language === null ? !!next.trim() : /[\w.]/.test(next))) return null
  return markdownCompletionRange(line, end, manual, language, next, language === null ? '' : field.value.slice(Math.max(0,end-4000),end).split(/^ {0,3}(?:`{3,}|~{3,}).*$/m).at(-1))
}
const caret = shallowRef<{ left: number; top: number; bottom: number; height: number }>()
function placeCompletion() {
  const field = input.value
  if (!field || !completion.entries.value.length) return
  const style = getComputedStyle(field)
  const mirror = document.createElement('div')
  mirror.className = 'source-mirror'
  Object.assign(mirror.style, {
    position: 'absolute', visibility: 'hidden', pointerEvents: 'none', inset: '0 auto auto 0',
    width: field.clientWidth + 'px', boxSizing: 'border-box', padding: style.padding,
    font: style.font, tabSize: style.tabSize, whiteSpace: style.whiteSpace, overflowWrap: style.overflowWrap,
  })
  const mark = document.createElement('span')
  mark.textContent = '\u200b'
  const end = field.selectionStart
  mirror.append(field.value.slice(0, end), mark, field.value.slice(end).split('\n', 1)[0])
  field.parentElement?.append(mirror)
  const rect = mirror.getBoundingClientRect(), point = mark.getBoundingClientRect()
  mirror.remove()
  const top = point.top - rect.top - field.scrollTop
  const bottom = top + point.height
  if (bottom < 0 || top > field.clientHeight) { completion.close(); return }
  caret.value = { left: point.left - rect.left - field.scrollLeft, top, bottom, height: field.clientHeight }
}
function refreshCompletion() {
  completion.update(completionRange())
  placeCompletion()
}
function onSourceInput(event: Event) {
  emit('update:modelValue', (event.target as HTMLTextAreaElement).value)
  remember()
  if (!(event as InputEvent).isComposing) refreshCompletion()
}
watch(() => [props.active, props.disabled, props.completionEnabled], () => completion.close())
function key(e: KeyboardEvent) {
  if (e.isComposing || props.disabled) return
  remember()
  if (props.completionEnabled !== false) {
    if (completion.key(e, () => completionRange(true))) { placeCompletion(); return }
    const field = input.value
    if (field && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key==='Enter'||e.key==='Backspace'||selection.start!==selection.end)) {
      const {language}=lineContext(field)
      const edit=language===null ? null : codeEdit(field.value,selection,e.key,language,props.codeIndent)
      if(edit && (selection.start===selection.end || fencedCodeLanguage(field.value,field.value.slice(0,selection.end).lastIndexOf('\n')+1)!==null)){
        e.preventDefault(); completion.close()
        update(field.value.slice(0,edit.from)+edit.insert+field.value.slice(edit.to),edit.start,edit.end)
        return
      }
    }
    if (field && selection.start === selection.end && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const { line, end, language, next } = lineContext(field)
      const pair = language !== null && (e.key !== String.fromCharCode(96) || !!line.trim()) && codePair(line, next, e.key, language)
      if (pair) {
        e.preventDefault()
        completion.close()
        update(field.value.slice(0, end) + pair.insert + field.value.slice(end), end + pair.move)
        return
      }
    }
  }
  if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'ArrowUp', 'ArrowDown'].includes(e.key)) completion.close()
  if ((e.ctrlKey || e.metaKey) && ['z', 'y'].includes(e.key.toLowerCase())) {
    e.preventDefault()
    emit(e.key.toLowerCase() === 'y' || e.shiftKey ? 'redo' : 'undo')
  } else if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey && input.value) {
    e.preventDefault()
    const field = input.value
    const endLine = field.value.slice(0, Math.max(selection.start, selection.end - 1)).lastIndexOf('\n') + 1
    const inCode = props.codeIndent !== undefined && lineContext(field).language !== null && fencedCodeLanguage(field.value, endLine) !== null
    if (inCode) {
      const edit = indentCode(field.value, selection, props.codeIndent, e.shiftKey)
      update(field.value.slice(0, edit.from) + edit.insert + field.value.slice(edit.to), edit.start, edit.end)
    } else {
      const value = indentMarkdown(field.value, selection, e.shiftKey)
      update(value.text, value.start, value.end)
    }
  } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
    e.preventDefault()
    const value = markdownEnter(props.modelValue, selection)
    update(value.text, value.start)
  }
}
function scroll(){const el=input.value;if(!el)return;placeCompletion();if(paint.value){paint.value.scrollTop=el.scrollTop;paint.value.scrollLeft=el.scrollLeft}if(gutter.value)gutter.value.scrollTop=el.scrollTop;emit('scroll',el.scrollTop/Math.max(1,el.scrollHeight-el.clientHeight))}
function setScroll(ratio:number){const el=input.value;if(el){el.scrollTop=ratio*Math.max(0,el.scrollHeight-el.clientHeight);scroll()}}
function paste(e: ClipboardEvent) {
  const files = editorImageFiles(e.clipboardData)
  if (!files.length) return
  e.preventDefault()
  remember()
  emit('images', files, { ...selection })
}
function drop(e: DragEvent) {
  const files = editorImageFiles(e.dataTransfer)
  if (!files.length) return
  e.preventDefault()
  rememberIfFocused()
  emit('images', files, { ...selection })
}
function select(start:number,end=start){selection={start,end};void nextTick(()=>{input.value?.focus();input.value?.setSelectionRange(start,end);if(input.value){const line=props.modelValue.slice(0,start).split('\n').length-1;input.value.scrollTop=Math.max(0,line*parseFloat(getComputedStyle(input.value).lineHeight)-input.value.clientHeight/3);scroll()}})}
defineExpose({action,select,setScroll,isFocused:()=>document.activeElement===input.value,restoreSelection:(start:number,end:number)=>{input.value?.setSelectionRange(start,end);remember()},focus:()=>input.value?.focus(),selection:()=>{rememberIfFocused();return selection}})

</script>
<template><div class="markdown-source" :style="{'--editor-scale':(zoom||100)/100,'--editor-font':(fontSize||14)+'px','--code-indent':codeIndent||2}" @dragover.prevent @drop="drop"><pre v-if="lineNumbers" ref="gutter" class="source-gutter" aria-hidden="true">{{numbers}}</pre><div class="source-stack"><pre v-if="highlighted" ref="paint" class="source-paint" aria-hidden="true" v-live="{text:modelValue,active:active!==false}"></pre><textarea ref="input" class="source-input" :class="{highlighted}" aria-label="Markdown 源文" :value="modelValue" :disabled="disabled" spellcheck="false" maxlength="200000" placeholder="开始写作…" @input="onSourceInput" @select="remember" @click="remember(); completion.close()" @keyup="remember" @blur="remember(); completion.close()" @compositionend="refreshCompletion" @keydown="key" @scroll="scroll" @paste="paste"></textarea><MarkdownCompletion :entries="completion.entries.value" :selected="completion.selected.value" :caret="caret" @choose="completion.choose" /></div></div></template>
<style scoped>
.markdown-source{display:flex;flex:1;min-width:0;min-height:0;overflow:hidden;background:var(--card);color:var(--fg)}.source-stack{flex:1;position:relative;min-width:0;min-height:0}.source-input,.source-paint,.source-gutter{font:calc(var(--editor-font,14px) * var(--editor-scale))/1.85 ui-monospace,Consolas,monospace!important;tab-size:var(--code-indent, 2);margin:0;box-sizing:border-box;white-space:pre-wrap;overflow-wrap:anywhere;font-variant-ligatures:none;letter-spacing:normal;text-align:left}.source-input,.source-paint{position:absolute;inset:0;width:100%;height:100%;padding:22px 24px;border:0!important;border-radius:0!important;resize:none;overflow:auto;outline:0;background:transparent!important}.source-input{color:var(--fg)!important;caret-color:var(--link,var(--fg));min-height:0!important}.source-input.highlighted{-webkit-text-fill-color:transparent}.source-input::placeholder{-webkit-text-fill-color:var(--fg2)}.source-input::selection{background:var(--acc-soft);-webkit-text-fill-color:var(--fg)}.source-paint{pointer-events:none;color:var(--fg);overflow:auto}.source-paint :deep(.md-marker){color:var(--link,var(--fg));font-weight:inherit}.source-paint :deep(.md-token){color:var(--link,var(--fg));text-decoration:underline;text-decoration-color:var(--line)}.source-gutter{width:48px;flex-shrink:0;padding:22px 8px 22px 0;overflow:hidden;text-align:right;color:var(--fg2);background:var(--card2);user-select:none}@media(max-width:480px){.source-input,.source-paint{padding:16px}.source-gutter{padding-top:16px;width:35px}}
</style>

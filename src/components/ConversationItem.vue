<script setup lang="ts">
import { summary,useTg } from '../core/tg'
import { inject,computed,ref,watch,onMounted,onUnmounted } from 'vue'
import { fmtTime, fallbackAvatar } from '../core/util'
import { resUrl } from '../core/res'
import Icon from '../console/components/Icon.vue'

const props=defineProps<{ c: any }>()
const context=inject<any>('ctx')
import {rowDirective} from '../ui-system/behavior/runtime'
const vDesignRow=rowDirective(context,'conversation')
const tg=useTg(context)
const item=ref<HTMLElement>()
const detail=ref<{text:string,sender:string}>()
const visible=ref(false)
let observer:IntersectionObserver|undefined
onMounted(()=>{
  if(!item.value || typeof IntersectionObserver==='undefined')return
  observer=new IntersectionObserver(([entry])=>visible.value=entry.isIntersecting)
  observer.observe(item.value)
})
onUnmounted(()=>observer?.disconnect())
watch([tg,visible,()=>props.c.ts,()=>props.c.id],([active,inView],_,cleanup)=>{
  const c=props.c
  if(!active||!inView)return
  detail.value=undefined
  if(!/(Markdown|HTML)\s*消息/i.test(c.preview)||!context.api?.messages)return
  const controller=new AbortController()
  const timer=setTimeout(()=>{
    context.api.messages(c.id,c.type,1,{timeout:3500,signal:controller.signal}).then((messages:any[])=>{
      const last=messages.at(-1)
      if(!controller.signal.aborted&&last)detail.value={text:context.chat.previewOf(last),sender:last.sender}
    }).catch(()=>{})
  },180)
  cleanup(()=>{clearTimeout(timer);controller.abort()})
})
const brief=computed(()=>{
  const c=props.c, text=summary(detail.value?.text||c.preview)
  const m=c.type===2 && !detail.value && !c.previewSender && /^([^:：]{1,40})[:：]\s*(.*)$/.exec(text)
  const body=m?m[2]:text
  return {sender:m?m[1]:c.type===2?(detail.value?.sender||c.previewSender):'',icon:/^\[图片\]/.test(body)?'image':/^\[文件\]/.test(body)?'file':'',body:body.replace(/^\[图片\]/,'图片').replace(/^\[文件\]\s*/,'') || (body?'文件':'')}
})
const emit = defineEmits<{
  (e: 'open', c: any): void
  (e: 'drag', c: any, event: PointerEvent): void
  (e: 'menu', c: any, event: MouseEvent): void
}>()
const chat = inject<any>('ctx').chat
const muted = (c: any) => c.noDisturb ?? chat.isMuted(c.id)
const pinned = (c: any) => c.pinned ?? chat.isPinned(c.id)
</script>

<template>
  <li v-design-row="{c,menu:(event:any)=>emit('menu',c,event)}" ref="item" class="conversation-item" :class="{ active: chat.state.current?.id === c.id && chat.state.current?.type === c.type, 'has-unread': !!c.unread, muted: muted(c) }"
      @click="emit('open', c)" @pointerdown="emit('drag', c, $event)" @contextmenu.prevent="emit('menu', c, $event)">
    <img :src="c.avatar ? resUrl(c.avatar) : fallbackAvatar(c.name)" alt="" draggable="false" loading="lazy" decoding="async"
         @error="(e: any) => (e.target.src = fallbackAvatar(c.name))" />
    <div class="mid">
      <div class="top">
        <span class="cname">{{ c.at ? '[有人@我] ' : '' }}{{ c.name }}</span>
        <Icon v-if="muted(c)" name="bellOff" :size="12" class="mute-ico" title="免打扰" />
        <span class="time">{{ fmtTime(c.ts) }}</span>
      </div>
      <div v-if="tg" class="tg-preview"><span class="prev"><b v-if="brief.sender">{{brief.sender}}: </b><Icon v-if="brief.icon" :name="brief.icon" :size="20"/>{{brief.body}}</span><span v-if="c.unread" class="badge">{{c.unread>99?'99+':c.unread}}</span></div>
      <div v-else class="prev">{{ c.preview }}</div>
    </div>
    <span v-if="!tg && c.unread" class="badge" :class="{ 'muted-unread': muted(c) }"
          :aria-label="`${c.unread} 条未读${muted(c) ? '（免打扰）' : ''}`"
          :title="`${c.unread} 条未读${muted(c) ? ' · 免打扰' : ''}`">{{ c.unread > 99 ? '99+' : c.unread }}</span>
    <Icon v-if="pinned(c)" name="pinUp" :size="13" class="pin-ico" role="img" aria-label="已置顶" />
  </li>
</template>

<style scoped>
.conversation-item { content-visibility:auto; contain-intrinsic-block-size:auto 36px; }
</style>

<script setup lang="ts">
import { computed, inject } from 'vue'
import Icon from '../../components/Icon.vue'
import { kinds, intents, icons, sourceId, title, intro, avatar, cover, picture, when, author, web } from './model'
const props = defineProps<{ row:any; draft:boolean; owner:boolean; busy:boolean }>()
defineEmits<{edit:[];remove:[];zoom:[url:string]}>()
const ctx = inject<any>('ctx'), r = props.row, c = r.content || {}, s = r.source
const product = +r.type===4
const group = product ? r.group : +r.type===1 && s
const groupId = product ? group?.chatId || c.groupId : group && (group.chatId || r.sourceId)
const boardId = product ? r.board?.id || c.baId : +r.type===2 && s && (s.id || r.sourceId)
const screens = computed(()=>Array.isArray(c.screenshots) ? c.screenshots.map(picture).filter(Boolean) : [])
function openSource(id:any,post=false) {
  if (!ctx.community || !Number.isSafeInteger(Number(id)) || Number(id)<=0) return ctx.ui.toast('无法打开原内容','warn')
  if (post) ctx.community.openSharedPost({id:Number(id),title:s.title})
  else ctx.community.openSharedBoard(Number(id),product?r.board?.name:s?.name)
}
</script>
<template>
  <div class="lk-scroll">
    <article class="lk-article">
      <button v-if="cover(r) && (product || +c.coverMode===1)" class="lk-cover" aria-label="查看封面" @click="$emit('zoom',cover(r))">
        <img :src="cover(r)" alt="" referrerpolicy="no-referrer" @error="($event.target as HTMLImageElement).parentElement!.hidden=true"/>
      </button>
      <div class="lk-heading">
        <span class="lk-logo" :data-kind="r.type">
          <Icon :name="icons[r.type] || 'lakeside'" :size="30"/>
          <img v-if="avatar(r)" :src="avatar(r)" alt="" referrerpolicy="no-referrer" @error="($event.target as HTMLImageElement).hidden=true"/>
        </span>
        <div><small class="lk-tag">{{ kinds[r.type] || '湖畔动态' }}{{ product && intents[c.intent]?' · '+intents[c.intent]:'' }}</small>
          <h2 class="lk-title">{{ title(r) }}</h2>
        </div>
        <button v-if="!product && +c.coverMode===2 && cover(r)" @click="$emit('zoom',cover(r))" aria-label="查看小图"><img class="lk-thumb" :src="cover(r)" alt="" referrerpolicy="no-referrer"/></button>
      </div>
      <div class="lk-author">
        <img v-if="picture(r.publisher?.avatarUrl)" :src="picture(r.publisher.avatarUrl)" alt="" referrerpolicy="no-referrer" @error="($event.target as HTMLImageElement).hidden=true"/>
        {{ author(r) }}<span>{{ draft?'草稿':when(r) }}</span>
      </div>
      <p v-if="intro(r)" class="lk-lead">{{ intro(r) }}</p>
      <p v-if="product && c.description">{{ c.description }}</p>
      <p v-if="!product && s?.introduction && s.introduction!==intro(r)">{{ s.introduction }}</p>
      <p v-if="group" class="lk-meta">{{ group.headcount != null ? group.headcount+' 人 · ' : '' }}群号 {{ groupId }}
        {{ group.joinWithoutApproval != null ? (Number(group.joinWithoutApproval)?' · 自由加入':' · 需审核'):'' }}
        {{ Number(group.historyVisible)===1 ? ' · 历史消息可见':'' }}</p>
      <div v-if="screens.length" class="lk-gallery">
        <button v-for="(img,i) in screens" :key="i" @click="$emit('zoom',img)"><img :src="img" :alt="'截图 '+(Number(i)+1)" loading="lazy" referrerpolicy="no-referrer"/></button>
      </div>
      <div class="lk-links">
        <button v-if="product && web(c.url)" class="lk-primary" :title="c.url" @click="ctx.ui.openLink(c.url)"><Icon name="popOut" :size="17"/>访问产品</button>
        <button v-if="groupId" @click="ctx.ui.showGroupCard({id:String(groupId),name:group?.nickname,avatar:group?.avatarUrl})"><Icon name="chat" :size="17"/>{{ product?group?.nickname || '交流群':'查看群聊' }}</button>
        <button v-if="boardId" @click="openSource(boardId)"><Icon name="layers" :size="17"/>{{ product?r.board?.name || '关联板块':'进入板块' }}</button>
        <button v-if="+r.type===3 && s && (sourceId(s,3)||r.sourceId)" @click="openSource(s.id||r.sourceId,true)"><Icon name="page" :size="17"/>阅读原文</button>
      </div>
    </article>
  </div>
  <div class="lk-actions" v-if="owner">
    <button class="lk-danger" :disabled="busy" @click="$emit('remove')"><Icon :name="draft?'trash':'undo'" :size="16"/>{{ draft?'删除草稿':'撤下' }}</button>
    <button v-if="kinds[r.type] && +r.type>0" class="lk-primary" :disabled="busy" @click="$emit('edit')"><Icon name="pencil" :size="16"/>{{ draft?'继续编辑':'编辑' }}</button>
  </div>
</template>

<script setup lang="ts">
import { inject, onBeforeUnmount, ref } from 'vue'
import Icon from '../../components/Icon.vue'
import Picker from './Picker.vue'
import { kinds, intents, icons, sourceId, sourceName, picture, prepare, body, web, type Form } from './model'
import { cardBody } from '../../../core/lakeside.mjs'
const props = defineProps<{ form:Form; busy:boolean; error:string }>()
const emit = defineEmits<{close:[]; save:[publish:boolean, payload:any]}>()
const ctx = inject<any>('ctx'), f = props.form
const upload = ref(''), warning = ref(''), io = new AbortController()
const locked = () => props.busy || !!upload.value
onBeforeUnmount(()=>io.abort())
function switchType(i:number) {
  if (f.type === i || f.id) return
  f.type = i; f.source = null; f.sourceId = ''; warning.value = ''
}
function submit(publish:boolean) {
  if (locked()) return
  warning.value = ''
  try { emit('save',publish,cardBody(body(f))) }
  catch (e:any) { warning.value = e.message }
}
async function choose(e:Event, field:'icon'|'banner'|'screenshots') {
  const input = e.target as HTMLInputElement, files = [...(input.files || [])]
  input.value = ''
  if (!files.length || locked()) return
  const signal = io.signal
  warning.value = ''
  try {
    for (const [i,file] of files.entries()) {
      upload.value = '正在处理图片 ' + (i+1) + ' / ' + files.length
      const image = await prepare(file)
      signal.throwIfAborted()
      const {key} = await ctx.api.uploadFile(image,'image',(n:number,t:number)=>{
        upload.value = '上传中 ' + (i+1) + ' / ' + files.length + ' · ' + Math.round(n*100/t) + '%'
      },{ signal, lakeside:true })
      signal.throwIfAborted()
      if (!key) throw Error('未获得图片地址')
      const url = web(key) || 'https://chat-img.jwznb.com/' + key.replace(/^\/+/, '')
      if (field === 'screenshots') f.screenshots.push(url)
      else f[field] = url
    }
  } catch(e:any) { if (!signal.aborted) warning.value = e.message }
  finally { upload.value = '' }
}
const media = ['icon','banner','screenshots'] as const
const labels = ['图标','横幅','截图']
</script>
<template>
  <section class="lk-edit">
    <div class="lk-head">
      <button :disabled="busy" @click="emit('close')" aria-label="返回湖畔"><Icon name="chevronLeft"/></button>
      <b>{{ f.id ? f.published ? '编辑发布' : '编辑草稿' : '发布到湖畔' }}</b>
    </div>
    <div class="lk-scroll">
      <fieldset :disabled="busy || !!upload">
        <div class="lk-type" v-if="!f.id">
          <button v-for="i in 4" :key="i" :aria-pressed="f.type===i" @click="switchType(i)"><Icon :name="icons[i]" :size="17"/>{{ kinds[i] }}</button>
        </div>
        <template v-if="f.type!==4">
          <div>推荐的{{ kinds[f.type] }}
            <Picker :key="f.type" :type="f.type" :selected="f.sourceId" :label="sourceName(f.source)"
              @pick="s=>{ f.source=s; f.sourceId=sourceId(s,f.type) }"/>
            <small>{{ f.type===1 ? '仅可选择自己创建且允许公开推荐的群聊' : '仅展示可公开推荐的内容' }}</small>
          </div>
          <label>推荐语<textarea class="lk-field" v-model="f.caption" rows="5" placeholder="介绍一下它值得关注的地方…"/></label>
          <div>封面
            <div class="lk-type"><button v-for="(label,i) in ['无图','大图','小图']" :key="i" :aria-pressed="f.coverMode===i" @click="f.coverMode=i">{{ label }}</button></div>
          </div>
        </template>
        <template v-else>
          <label>产品名称<input class="lk-field" v-model="f.name" placeholder="输入产品名称"/></label>
          <label>一句话介绍<input class="lk-field" v-model="f.introduction" placeholder="它能帮大家解决什么问题？"/></label>
          <label>详细介绍<textarea class="lk-field" v-model="f.description" rows="4" placeholder="介绍功能、使用方式和最新进展…"/></label>
          <label>产品链接<input class="lk-field" v-model.trim="f.url" type="url" placeholder="https://（选填）"/></label>
          <div>发布目的<div class="lk-type"><button v-for="i in 4" :key="i" :aria-pressed="f.intent===i" @click="f.intent=i">{{ intents[i] }}</button></div></div>
          <div class="lk-material"><div>产品图片 <small>大图自动压缩至 512 KB 以内，截图可多选</small></div>
            <div class="lk-assets" v-for="(field,i) in media" :key="field">
              <label class="lk-file"><Icon name="image" :size="16"/>{{ labels[i] }}
                <input type="file" :aria-label="'上传'+labels[i]" accept="image/jpeg,image/png,image/webp,image/gif" :multiple="i===2" @change="choose($event,field)"/>
              </label>
              <button v-for="(url,n) in field==='screenshots'?f.screenshots:f[field]?[f[field]]:[]" :key="n"
                :aria-label="'移除'+labels[i]+(n+1)" @click="field==='screenshots'?f.screenshots.splice(n,1):f[field]=''">
                <img :src="picture(url)" alt="" referrerpolicy="no-referrer"/><Icon name="close" :size="14"/>
              </button>
            </div>
          </div>
          <div>交流群与板块 <small>选填</small>
            <Picker :type="1" optional :selected="f.groupId" :label="f.groupName" @pick="s=>{ f.groupId=sourceId(s,1);f.groupName=sourceName(s) }"/>
            <Picker :type="2" optional :selected="f.baId" :label="f.boardName" @pick="s=>{ f.baId=sourceId(s,2);f.boardName=sourceName(s) }"/>
          </div>
        </template>
      </fieldset>
    </div>
    <div class="lk-actions">
      <span v-if="warning || error" class="lk-error" role="alert">{{ warning || error }}</span>
      <small v-else-if="upload || busy" role="status">{{ upload || '正在提交…' }}</small>
      <button v-if="!f.published" :disabled="locked()" @click="submit(false)">保存草稿</button>
      <button class="lk-primary" :disabled="locked()" @click="submit(true)"><Icon name="send" :size="16"/>{{ f.published ? '更新发布' : '发布' }}</button>
    </div>
  </section>
</template>

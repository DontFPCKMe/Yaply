<script setup lang="ts">
/** 页面布局：标题栏 + 菜单动作 + 内容区（对标 k-layout） */
import { inject, computed } from 'vue'
import UiNode from '../../ui-system/UiNode.vue'
import KSlot from './KSlot.vue'

const props = defineProps({
  title: { type: String, default: '' },
  desc: { type: String, default: '' },
  menu: { type: String, default: '' },
  /** 插槽命名空间：插件用 ctx.slot({ type: '<ns>-header' 等 }) 注入 */
  ns: { type: String, default: '' },
  hideHeader: { type: Boolean, default: false },
})

/** 该页面的插槽名（未传 ns 时按标题生成，保证每个页面都有独立扩展点） */
const sname = computed(() => {
  if (props.ns) return props.ns
  return (props.title || 'page').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
})

const nodeName = computed(() => { if (/^[a-zA-Z][\w.:-]*$/.test(sname.value)) return sname.value; let hash = 2166136261; for (const c of sname.value) { hash ^= c.charCodeAt(0); hash = Math.imul(hash,16777619) }; return 'title-' + (hash >>> 0).toString(36) })
const ctx = inject<any>('ctx')
const items = computed(() => (props.menu && ctx.console ? ctx.console.state.menus[props.menu] || [] : []))
function run(id) { ctx.console?.run(id) }
</script>

<template>
  <UiNode :id="'page:' + nodeName" :label="title || '功能页面'" class="k-layout">
    <UiNode v-if="!hideHeader" tag="header" :id="'page:' + nodeName + ':header'" :home="'page:' + nodeName" :label="title + '标题栏'" class="k-header">
      <div class="k-title">
        <h2>{{ title }}</h2>
        <p v-if="desc">{{ desc }}</p>
      </div>
      <UiNode :id="'page:' + nodeName + ':actions'" :home="'page:' + nodeName + ':header'" :label="title + '操作栏'" class="k-actions">
        <button v-for="m in items" :key="m.id" class="ghost small" @click="run(m.id)">{{ m.label }}</button>
        <slot name="actions" />
        <!-- 页面级插槽：插件可注入按钮/工具到标题栏 -->
        <KSlot :name="sname + '-header'" />
      </UiNode>
    </UiNode>
    <!-- 内容区上方插槽 -->
    <KSlot :name="sname + '-top'" />
    <UiNode :id="'page:' + nodeName + ':body'" :home="'page:' + nodeName" :label="title + '内容区'" class="k-body"><slot /></UiNode>
    <!-- 内容区下方插槽 -->
    <KSlot :name="sname + '-bottom'" />
  </UiNode>
</template>

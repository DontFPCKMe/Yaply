<script setup lang="ts">
import BotManager from '../../components/BotManager.vue'
import VirtualRows from '../../components/VirtualRows.vue'
/**
 * 机器人控制台（botconsole 插件注册）
 *   我创建的机器人列表（/v1/bot/console/my-bots）
 *   改名字/简介/头像、重置 token、看指令、创建新机器人
 */
import { computed, inject, ref, onMounted } from 'vue'
import KLayout from '../components/KLayout.vue'
import Icon from '../components/Icon.vue'
import BotStore from '../../components/BotStore.vue'
import BotIdentity from '../../components/BotIdentity.vue'

const ctx = inject<any>('ctx')
const bc = ctx.botconsole
const s = bc.state

const panel = ref<any>(),
  shop = ref(false),
  query = ref(''),
  creating = ref(false),
  saving = ref(false)
const directory = ref<InstanceType<typeof BotStore>>()
const filtered = computed(() =>
  s.list.filter((b: any) =>
    [b.name, b.id].join(' ').toLowerCase().includes(query.value.trim().toLowerCase()),
  ),
)
function switchPage(store: boolean) {
  shop.value = store
  creating.value = false
  editing.value = null
}
function manage(bot: any, initial: string) {
  panel.value = { bot, initial }
}
async function submit() {
  if (saving.value) return
  if (editing.value && !editing.value.name?.trim()) return ctx.ui.toast('名称不能为空', 'warn')
  saving.value = true
  try {
    if (editing.value) await save()
    else await create()
  } finally {
    saving.value = false
  }
}
async function beginEdit(b: any) {
  try {
    const isPrivate = b.isPrivate ?? (await ctx.api.botInfo(b.id)).isPrivate
    creating.value = false
    editing.value = { ...b, isPrivate }
  } catch (e: any) {
    ctx.ui.toast('读取公开范围失败：' + e.message, 'error')
  }
}
const editing = ref<any>(null)
const newBot = ref({ name: '', introduction: '', isPrivate: false })

onMounted(() => bc.load())

async function save() {
  if (!editing.value) return
  const ok = await bc.edit(editing.value.id, {
    isPrivate: editing.value.isPrivate,
    name: editing.value.name,
    introduction: editing.value.introduction,
    avatarUrl: editing.value.avatar,
  })
  if (ok) editing.value = null
}
async function create() {
  if (!newBot.value.name.trim()) return ctx.ui.toast('机器人名称不能为空', 'warn')
  if (!(await bc.create(newBot.value.name.trim(), newBot.value.introduction, newBot.value.isPrivate))) return
  creating.value = false
  query.value = ''
  newBot.value = { name: '', introduction: '', isPrivate: false }
}
async function copy(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(String(text))
    ctx.ui.toast('已复制' + label, 'success')
  } catch {
    ctx.ui.toast('复制失败', 'error')
  }
}
</script>
<template>
  <KLayout ns="bots" title="机器人">
    <template #actions>
      <button v-if="panel" class="ghost small" @click="panel = null">返回列表</button>
      <template v-else>
        <button
          class="ghost small"
          :disabled="s.loading || saving"
          @click="shop ? directory?.load() : bc.load()"
        >
          <Icon name="refresh" :size="15" /> 刷新
        </button>
        <button
          class="small"
          @click="switchPage(false); creating = true"
        >
          <Icon name="plus" :size="15" /> 创建机器人
        </button>
      </template>
    </template>
    <div class="bot-page">
      <BotManager v-if="panel" v-bind="panel" @close="panel = null" />
      <template v-else>
        <nav class="bot-sections" aria-label="机器人页面">
          <button class="ghost" :aria-pressed="!shop" @click="switchPage(false)">
            我的机器人 <small>{{ s.total }}</small>
          </button>
          <button class="ghost" :aria-pressed="shop" @click="switchPage(true)">机器人商店</button>
        </nav>
        <BotStore v-if="shop" ref="directory" />
        <section v-else class="mine">
          <form
            v-if="creating || editing"
            @submit.prevent="submit"
            class="bot-form"
            @keydown.esc="creating = false; editing = null"
          >
            <strong>{{ editing ? '编辑机器人' : '创建机器人' }}</strong>
            <fieldset :disabled="saving">
              <template v-if="editing">
                <label>名称<input v-model.trim="editing.name" required /></label>
                <label>头像 URL<input v-model.trim="editing.avatar" /></label>
                <label>简介<textarea rows="3" v-model="editing.introduction" /></label>
                <label><input type="checkbox" v-model="editing.isPrivate" /> 私有机器人</label>
              </template>
              <template v-else>
                <label>名称<input placeholder="机器人名称" required v-model.trim="newBot.name" /></label>
                <label
                  >简介<textarea rows="3" placeholder="简介（可选）" v-model="newBot.introduction" />
                </label>
                <label><input type="checkbox" v-model="newBot.isPrivate" /> 私有机器人</label>
              </template>
              <div>
                <button>{{ saving ? '保存中…' : editing ? '保存' : '创建' }}</button>
                <button
                  type="button"
                  class="ghost"
                  @click="creating = false; editing = null"
                >
                  取消
                </button>
              </div>
            </fieldset>
          </form>
          <template v-else>
            <div class="bot-search">
              <label
                ><Icon name="search" :size="17" /><input
                  type="search"
                  v-model="query"
                  placeholder="搜索我的机器人或 ID"
                  aria-label="搜索我的机器人"
              /></label>
            </div>
            <p v-if="s.createdId">
              已创建 {{ s.createdId }}
              <button class="ghost small" @click="copy(s.createdId, '机器人 ID')">复制 ID</button>
            </p>
            <p v-if="s.loading" role="status">正在加载机器人…</p>
            <p v-else-if="!filtered.length" class="empty">
              {{ query ? '没有匹配的机器人' : '还没有机器人，点击右上角创建。' }}
            </p>
            <VirtualRows
              :items="filtered"
              :item-key="(b) => b.id"
              :estimate="122"
              scroll-root=".page-area"
              v-slot="{ item: b, measure }"
            >
              <div :ref="measure" class="owned">
                <BotIdentity
                  :name="b.name"
                  :avatar="b.avatar"
                  :id="b.id"
                  :intro="b.introduction || ''"
                  :badge="b.isPrivate ? '私有' : b.platform"
                >
                  <button class="ghost small" @click="beginEdit(b)">编辑</button>
                  <button class="ghost small" @click="manage(b, '指令')">指令</button>
                  <button class="small" @click="manage(b, '概览')">管理</button>
                </BotIdentity>
                <details class="credentials">
                  <summary>开发凭据</summary>
                  <button class="small ghost" :disabled="!b.token" @click="copy(b.token, 'Token')">
                    复制 Token
                  </button>
                  <button class="small ghost danger" @click="bc.resetToken(b.id)">重置 Token</button>
                </details>
              </div>
            </VirtualRows>
          </template>
        </section>
      </template>
    </div>
  </KLayout>
</template>
<style scoped>
.bot-page {
  container: botpage / inline-size;
  max-width: 980px;
  width: 100%;
  margin-inline: auto;
  min-width: 0;
}
.bot-sections {
  display: inline-flex;
  gap: 2px;
  padding: 3px;
  background: var(--card2);
  border: 1px solid var(--line);
  border-radius: 9px;
  margin-bottom: 16px;
}
.bot-sections button {
  border: 0;
  border-radius: 7px;
  padding: 6px 14px;
  background: transparent;
  color: var(--fg2);
  font-size: 13px;
  font-weight: 500;
}
.bot-sections button:hover:not([aria-pressed='true']) {
  color: var(--fg);
}
.bot-sections button[aria-pressed='true'] {
  color: var(--fg);
  background: var(--card);
  font-weight: 550;
  box-shadow: 0 1px 2px rgba(0, 0, 0, .08), 0 0 0 .5px rgba(0, 0, 0, .04);
}
.bot-sections small {
  font-variant-numeric: tabular-nums;
  margin-left: 4px;
  opacity: .75;
}
.bot-page :deep(.bot-search) {
  display: flex;
  gap: 8px;
  align-items: center;
  margin: 0 0 14px;
}
.bot-page :deep(.bot-search label) {
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--card2);
  color: var(--fg2);
  border-radius: 8px;
  flex: 1;
  min-width: 0;
  padding: 0 11px;
  border: 1px solid var(--line);
  transition: border-color 140ms, box-shadow 140ms, background-color 140ms;
}
.bot-page :deep(.bot-search label:focus-within) {
  background: var(--card);
  border-color: var(--acc);
  box-shadow: 0 0 0 3px var(--acc-soft);
}
.bot-page :deep(.bot-search input) {
  flex: 1;
  min-width: 0;
  background: transparent !important;
  border: 0 !important;
  outline: 0 !important;
  box-shadow: none;
  padding: 8px 0;
  font-size: 13px;
}
.owned {
  padding-bottom: 12px;
}
.credentials {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 5px 14px 0;
  color: var(--fg2);
  font-size: 12px;
}
.credentials summary {
  cursor: pointer;
  padding: 4px 0;
  width: fit-content;
}
.credentials summary:hover {
  color: var(--link);
}
.bot-form {
  border-radius: 10px;
  padding: 18px;
  background: var(--card);
  border: 1px solid var(--line);
}
.bot-form fieldset {
  border: 0;
  margin: 14px 0 0;
  padding: 0;
  display: grid;
  min-width: 0;
  gap: 15px;
}
.bot-form label {
  font-size: 13px;
  color: var(--fg2);
}
.bot-form :is(input:not([type='checkbox']), textarea) {
  display: block;
  box-sizing: border-box;
  width: 100%;
  margin-top: 6px;
  resize: vertical;
}
.empty {
  color: var(--fg2);
  padding: 32px 0;
  text-align: center;
}
.bot-page :deep(button) {
  transition:
    background-color 0.16s,
    color 0.16s,
    border-color 0.16s,
    scale 0.14s;
}
.bot-page :deep(button:active:enabled) {
  scale: 0.97;
}
@media (prefers-reduced-motion: no-preference) {
  .bot-page > section,
  .bot-form,
  .bot-page :deep(.store-details) {
    animation: enter 0.18s ease-out;
  }
  @keyframes enter {
    from {
      opacity: 0;
      translate: 0 5px;
    }
  }
}
@media (prefers-reduced-motion: reduce) {
  .bot-page :deep(*) {
    transition: none !important;
  }
}
</style>

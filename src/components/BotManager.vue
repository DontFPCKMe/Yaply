<script setup lang="ts">
import BotIdentity from './BotIdentity.vue'
import { inject, onMounted, ref, computed } from 'vue'
const { bot, initial } = defineProps<{ bot: any; initial: string }>()
const showRaw = ref(false)
const ctx = inject<any>('ctx'),
  api = ctx.api,
  botId = String(bot.id || '')
const tabs = ['概览', '指令', '订阅', '使用者', '群聊', '群设置', '智能体', '消息']
const hints: Record<string, string> = {
  概览: '资料、使用范围和机器人配置',
  指令: '选择已有指令进行修改，或新建一条指令。',
  订阅: '设置回调地址，选择要接收的事件。',
  使用者: '查找关注者并管理关联。',
  群聊: '查看已加入的群聊，选择群聊配置权限。',
  群设置: '输入群 ID 后读取权限与配置。',
  智能体: '查看模型配置、会话参数和知识库。',
  消息: '选择操作和接收对象，提交前会再次确认。',
}
const tab = ref(initial),
  busy = ref(false),
  error = ref(''),
  result = ref<any>()
const json = (v: any) =>
  JSON.stringify(v, (key, value) => (/token|secret|password/i.test(key) ? undefined : value), 2)
function array(text: string) {
  const data = JSON.parse(text)
  if (!Array.isArray(data)) throw Error('请填写 JSON 数组')
  return data
}
const call = (path: string, body: any = { botId }) => api.botOperation('/v1/' + path, body)
const web = (path: string) => api.botOperation('/bot-web/v1/bot/' + path, { botId })
async function run(fn: () => Promise<any>, success = '') {
  if (busy.value) return
  busy.value = true
  error.value = ''
  showRaw.value = false
  result.value = undefined
  try {
    result.value = await fn()
    if (result.value != null) requestAnimationFrame(() => output.value?.scrollIntoView({ block: 'nearest' }))
    if (success) ctx.ui.toast(success, 'success')
  } catch (e: any) {
    error.value = e.message || '操作失败'
  } finally {
    busy.value = false
  }
}
const advanced = ref(false)
const settings = ref(typeof bot.settingJson === 'string' ? bot.settingJson : json(bot.settingJson || []))
const link = ref(bot.link || ''),
  mode = ref(bot.subscribeType || 0)
const events = {
  messageReceiveNormal: '普通消息',
  messageReceiveInstruction: '指令消息',
  groupJoin: '加入群聊',
  groupLeave: '退出群聊',
  botFollowed: '关注',
  botUnfollowed: '取关',
  botSetting: '设置变更',
}
const flags = ref<Record<string, number>>()
const permissions = {
  allowEditGroupInfo: '编辑群信息',
  allowGagMember: '禁言成员',
  allowRemoveMember: '移除成员',
  allowGroupTagManage: '管理群标签',
}
const grants = ref<Record<string, number>>(),
  group = ref(''),
  groupSettings = ref(''),
  loadedGroup = ref('')
const keywords = ref(''),
  rows = ref<any[]>([]),
  page = ref(1),
  total = ref(0)
const groups = computed(() => tab.value === '群聊')
const blank = () => ({ name: '', desc: '', hintText: '', defaultText: '', type: 1, customJson: '[]' })
const cmd = ref<any>(blank())
const knowledge = ref(''),
  chatId = ref(''),
  chatType = ref(2)
const output = ref<HTMLElement>()
const labels: Record<string, string> = {
  name: '名称',
  nickname: '昵称',
  id: 'ID',
  botId: '机器人 ID',
  chatId: '会话 ID',
  msgId: '消息 ID',
  introduction: '简介',
  headcount: '使用人数',
  isPrivate: '私有',
  isStopped: '已停用',
  createBy: '创建者',
  createTime: '创建时间',
  groupId: '群 ID',
  groupName: '群名',
  title: '标题',
  description: '说明',
  text: '正文',
  content: '内容',
  model: '模型',
  status: '状态',
  total: '数量',
  link: '订阅地址',
  platform: '平台',
}
const fields = computed(() => {
  const data = result.value
  if (!data || typeof data !== 'object') return []
  const obj = data.bot || data.botInfo || data
  return Object.entries(obj)
    .filter(
      ([key, val]) =>
        !/(token|secret|password|avatar)/i.test(key) && ['string', 'boolean', 'number'].includes(typeof val),
    )
    .map(([key, val]) => [labels[key] || key, typeof val === 'boolean' ? (val ? '是' : '否') : String(val)])
})
const records = computed(() => {
  const data = result.value
  if (!data || typeof data !== 'object') return []
  const list = data.list || data
  return (
    [data, data.bots, data.groups, list.bots, list.groups, list, ...Object.values(data)].find(
      Array.isArray,
    ) || []
  )
})
async function audience(n: number) {
  const r = await api.botAudience(botId, groups.value, n, keywords.value.trim())
  rows.value = r.rows
  total.value = r.total
  page.value = n
}
function select(name: string) {
  if (busy.value) return
  tab.value = name
  rows.value = []
  keywords.value = ''
  page.value = 1
  total.value = 0
  run(async () => {
    if (name === '使用者' || name === '群聊') await audience(1)
    if (name === '指令') rows.value = await api.botInstructions(botId)
    if (name === '订阅') {
      flags.value = undefined
      const data = (await call('event/list')).list
      if (!data) throw Error('未读取到订阅配置')
      flags.value = Object.fromEntries(Object.keys(events).map((k) => [k, Number(data[k] || 0)]))
    }
    if (name === '智能体') return call('bot/llm/llm-setting-ref-info')
  })
}
function toggleEvent(typ: string) {
  const next = { ...flags.value, [typ]: flags.value![typ] ? 0 : 1 }
  run(async () => {
    await call('event/edit', { botId, ...next, typ })
    flags.value = next
  }, '事件订阅已更新')
}
function subscribe() {
  run(async () => {
    const url = new URL(link.value)
    if (!(mode.value === 1 ? ['wss:'] : ['http:', 'https:']).includes(url.protocol))
      throw Error('请检查地址与订阅方式')
    await call('bot/edit-subscribed-link', { botId, link: link.value, subscribeType: mode.value })
    await ctx.botconsole.load()
  }, '订阅已保存')
}
function saveInstruction(del = false) {
  run(async () => {
    const c = cmd.value
    if (!c.name.trim()) throw Error('请填写指令名称')
    const body: any = {
      botId,
      name: c.name.trim(),
      desc: c.desc || '',
      type: Number(c.type),
      hintText: c.hintText || '',
      defaultText: c.defaultText || '',
    }
    if (body.type === 5) body.customJson = JSON.stringify(array(c.customJson))
    if (c.id) {
      if (del && !(await ctx.ui.confirm('删除指令', c.name, { danger: true }))) return
      await api.editInstruction({ ...body, id: Number(c.id), delFlag: Number(del) })
    } else await api.createInstruction(body)
    cmd.value = blank()
    ctx.ui.toast('指令已更新', 'success')
    rows.value = await api.botInstructions(botId)
  })
}
function remove(row: any) {
  run(async () => {
    if (!(await ctx.ui.confirm('解除机器人关联', row.name + ' · ' + row.id, { danger: true }))) return
    await call(groups.value ? 'bot/remove-group' : 'bot/remove-follower', {
      botId,
      [groups.value ? 'groupId' : 'userId']: row.id,
    })
    await audience(rows.value.length === 1 ? Math.max(1, page.value - 1) : page.value)
  })
}
function readGroup() {
  run(async () => {
    const groupId = group.value
    loadedGroup.value = ''
    grants.value = undefined
    groupSettings.value = ''
    const [a, b] = await Promise.allSettled([
      call('bot/group-permission-get', { botId, groupId }),
      api.groupBotSettings(groupId, botId),
    ])
    loadedGroup.value = groupId
    if (a.status === 'fulfilled' && Object.keys(permissions).every((k) => a.value[k] != null))
      grants.value = Object.fromEntries(Object.keys(permissions).map((k) => [k, Number(a.value[k])]))
    if (b.status === 'fulfilled') groupSettings.value = json(b.value)
    if (!grants.value || b.status !== 'fulfilled') throw Error('部分群配置读取失败，请检查群号及权限')
  })
}
const ops = {
  send: '发送',
  batch_send: '批量发送',
  'send-stream': '流式发送',
  edit: '编辑',
  recall: '撤回',
  messages: '查历史',
  menu: '触发菜单',
}
const op = ref<keyof typeof ops>('send'),
  target = ref(''),
  kind = ref('user'),
  msg = ref(''),
  format = ref('text'),
  content = ref(''),
  before = ref(20),
  after = ref(0)
const formats = computed(() =>
  op.value === 'send-stream'
    ? ['text', 'markdown']
    : ['text', 'markdown', 'html', 'image', 'video', 'file', ...(op.value === 'send' ? ['post'] : [])],
)
function message() {
  run(async () => {
    const action = op.value,
      type = kind.value,
      ids = [...new Set(target.value.trim().split(/[,，\s]+/))],
      id = ids[0],
      mid = msg.value.trim()
    if (action === 'menu' && (!Number.isSafeInteger(+mid) || +mid <= 0)) throw Error('菜单 ID 无效')
    if (!id || (action !== 'batch_send' && ids.length !== 1)) throw Error('请检查目标 ID')
    if (['edit', 'recall', 'menu'].includes(action) && !mid) throw Error('请填写消息或菜单 ID')
    const params: Record<string, string> = {}
    let body: any = {}
    if (action === 'messages') {
      Object.assign(params, {
        'chat-id': id,
        'chat-type': type,
        before: String(before.value),
        after: String(after.value),
      })
      if (mid) params['message-id'] = mid
    } else {
      if (action === 'recall') body = { msgId: mid, chatId: id, chatType: type }
      else if (action === 'menu')
        body = { id: Number(mid), chatId: id, chatType: type === 'group' ? 2 : 1, value: content.value }
      else {
        if (!content.value.trim()) throw Error('请填写消息内容')
        const contentType = format.value
        if (action === 'send-stream') {
          Object.assign(params, { recvId: id, recvType: type, contentType })
          body = content.value
        } else {
          const data =
            advanced.value || ['image', 'video', 'file', 'post'].includes(contentType)
              ? JSON.parse(content.value)
              : { text: content.value }
          if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('请填写 content 对象')
          body = {
            recvType: type,
            contentType,
            content: data,
            ...(action === 'batch_send' ? { recvIds: ids } : { recvId: id }),
          }
          if (action === 'edit') body.msgId = mid
        }
      }
      if (
        !(await ctx.ui.confirm(
          ops[action] + ' · ' + bot.name,
          (type === 'group' ? '群聊 ' : '用户 ') + ids.join('、') + (mid ? ' · ' + mid : ''),
        ))
      )
        return
    }
    const response =
      action === 'menu'
        ? await call('menu/event', body)
        : await api.botMessage(bot.token, action, params, body)
    return response ?? '操作成功'
  })
}
onMounted(() => select(initial))
</script>
<template>
  <section class="manager">
    <BotIdentity
      :name="bot.name"
      :avatar="bot.avatar"
      :id="botId"
      :intro="bot.introduction || ''"
      :badge="bot.isPrivate ? '私有' : bot.platform"
    />
    <div class="workbench">
      <nav aria-label="机器人管理">
        <button
          v-for="t in tabs"
          :key="t"
          class="ghost"
          :aria-current="t === tab ? 'page' : undefined"
          :disabled="busy"
          @click="select(t)"
        >
          {{ t }}
        </button>
      </nav>
      <section class="bot-content">
        <header>
          <h3>{{ tab }}</h3>
          <p>{{ hints[tab] }}</p>
        </header>
        <fieldset :disabled="busy" :key="tab">
          <template v-if="tab === '概览'">
            <div class="bot-line">
              <button @click="run(() => api.botInfo(botId))">基本资料</button
              ><button @click="run(() => web('bot-info'))">网页端资料</button
              ><button @click="run(() => call('bot/bot-detail', { id: botId }))">使用群组</button>
              <button class="ghost" @click="run(() => call('bot/bot-group-list', {}))">
                我创建的全部机器人
              </button>
            </div>
            <dl class="summary">
              <dt>公开范围</dt>
              <dd>{{ bot.isPrivate == null ? '未知' : bot.isPrivate ? '私有' : '公开' }}</dd>
              <dt>订阅方式</dt>
              <dd>{{ !link ? '未配置' : mode === 1 ? 'WSS' : 'URL' }}</dd>
              <dt>订阅状态</dt>
              <dd>{{ !link ? '未配置' : Number(bot.linkStop) ? '暂停' : '已配置' }}</dd>
            </dl>
            <details class="config">
              <summary>高级配置</summary>
              <label>机器人设置 · JSON 数组<textarea v-model="settings" rows="7" /></label>
              <button
                @click="
                  run(async () => {
                    await api.editBotSettings(botId, array(settings))
                    await ctx.botconsole.load()
                  }, '配置已保存')
                "
              >
                保存配置
              </button>
            </details>
          </template>
          <template v-if="tab === '订阅'">
            <div class="bot-line">
              <select v-model="mode">
                <option :value="0">URL</option>
                <option :value="1">WSS</option></select
              ><input v-model.trim="link" placeholder="订阅地址" /><button @click="subscribe">保存地址</button
              ><button @click="run(() => web('bot-link-reset'), '已恢复订阅')">恢复订阅</button>
            </div>
            <h4>事件订阅 · 点击立即保存</h4>
            <div class="bot-line switches" v-if="flags">
              <button
                v-for="(label, key) in events"
                :key="key"
                :aria-pressed="!!flags[key]"
                :class="{ ghost: !flags[key] }"
                @click="toggleEvent(key)"
              >
                {{ label }} · {{ flags[key] ? '开' : '关' }}
              </button>
            </div>
          </template>
          <template v-if="tab === '指令'">
            <div class="bot-line">
              <button @click="cmd = blank()">新建指令</button
              ><button class="ghost" @click="run(() => api.privateInstructions(botId))">私聊可用指令</button>
            </div>
            <div class="bot-line">
              <button
                class="ghost"
                :aria-pressed="cmd.id === c.id"
                v-for="c in rows"
                :key="c.id"
                @click="cmd = { ...c, customJson: c.customJson || '[]' }"
              >
                {{ c.name }}
              </button>
            </div>
            <div class="bot-line">
              <input placeholder="指令名称" v-model="cmd.name" /><input
                placeholder="描述"
                v-model="cmd.desc"
              /><select v-model.number="cmd.type">
                <option value="1">普通</option>
                <option value="2">直发</option>
                <option value="5">自定义表单</option>
              </select>
            </div>
            <div class="bot-line">
              <input placeholder="输入提示" v-model="cmd.hintText" /><input
                placeholder="默认文本"
                v-model="cmd.defaultText"
              />
            </div>
            <textarea v-if="Number(cmd.type) === 5" v-model="cmd.customJson" placeholder="表单 JSON 数组" />
            <div class="bot-line">
              <button @click="saveInstruction()">{{ cmd.id ? '保存修改' : '创建指令' }}</button><button
                v-if="cmd.id"
                class="ghost danger"
                @click="saveInstruction(true)"
              >
                删除指令
              </button>
            </div>
          </template>
          <template v-if="tab === '使用者' || groups">
            <form class="bot-line" @submit.prevent="run(() => audience(1))">
              <input v-model="keywords" placeholder="搜索名称或 ID" /><button>搜索</button>
            </form>
            <p v-if="!busy && !rows.length" class="dim">没有匹配记录</p>
            <BotIdentity
              v-for="r in rows"
              :key="r.id"
              :name="r.name || r.id"
              :id="r.id"
              :avatar="r.avatar"
              :badge="r.vip ? 'VIP' : ''"
            >
              <button
                v-if="groups"
                @click="group = r.id; select('群设置')"
              >
                群设置</button
              ><button class="ghost danger" @click="remove(r)">解除关联</button>
            </BotIdentity>
            <div class="bot-line">
              <button :disabled="page <= 1" @click="run(() => audience(page - 1))">上一页</button>第
              {{ page }} 页 · 共 {{ total }} 条<button
                :disabled="page * 20 >= total"
                @click="run(() => audience(page + 1))"
              >
                下一页
              </button>
            </div>
          </template>
          <template v-if="tab === '群设置'">
            <div class="bot-line">
              <input v-model.trim="group" placeholder="群 ID" /><button :disabled="!group" @click="readGroup">
                读取群配置</button
              ><button :disabled="!group" @click="run(() => api.board(group, 2))">群看板</button>
            </div>
            <template v-if="loadedGroup && loadedGroup === group">
              <div class="bot-line switches" v-if="grants">
                <label v-for="(label, key) in permissions" :key="key"
                  ><input type="checkbox" :true-value="1" :false-value="0" v-model="grants[key]" />{{
                    label
                  }}</label
                >
                <button
                  @click="
                    run(
                      () => call('bot/group-permission-edit', { botId, groupId: group, ...grants }),
                      '群权限已保存',
                    )
                  "
                >
                  保存权限
                </button>
              </div>
              <label>群设置 · JSON 数组<textarea rows="5" v-model="groupSettings" /></label>
              <button
                :disabled="!groupSettings"
                @click="
                  run(async () => {
                    await api.saveGroupBotSettings(group, botId, array(groupSettings))
                  }, '群设置已保存')
                "
              >
                保存群设置
              </button>
            </template>
          </template>
          <template v-if="tab === '智能体'">
            <div class="bot-line">
              <button @click="run(() => call('bot/llm/llm-setting-list', {}))">可用模型</button
              ><button @click="select(tab)">当前模型配置</button>
              <button
                @click="
                  run(async () => {
                    if (await ctx.ui.confirm('清除上下文', '清除后无法恢复', { danger: true })) {
                      await call('bot/llm/clean-content')
                      return '已清除'
                    }
                  })
                "
              >
                清除上下文
              </button>
            </div>
            <div class="bot-line">
              <input v-model.trim="chatId" placeholder="会话 ID" /><select v-model="chatType">
                <option :value="1">用户</option>
                <option :value="2">群聊</option>
                <option :value="3">机器人</option></select
              ><button
                :disabled="!chatId"
                @click="run(() => call('bot/llm/llm-setting-ref-params', { chatId, chatType }))"
              >
                参数参考
              </button>
            </div>
            <div class="bot-line">
              <input v-model.trim="knowledge" placeholder="已有知识文件 ID" /><button
                :disabled="!Number.isSafeInteger(+knowledge) || +knowledge <= 0"
                @click="
                  run(
                    () => call('bot/llm/knowledge/create', { botId, knowledgeId: +knowledge }),
                    '文件已关联',
                  )
                "
              >
                加入知识库</button
              ><button @click="run(() => call('bot/llm/knowledge/list'))">查看知识库</button>
            </div>
          </template>
          <template v-if="tab === '消息'">
            <div class="bot-line">
              <select
                v-model="op"
                @change="format = 'text'; advanced = false; result = undefined"
              >
                <option v-for="(label, k) in ops" :key="k" :value="k">{{ label }}</option></select
              ><select v-model="kind">
                <option value="user">用户</option>
                <option value="group">群聊</option></select
              ><input v-model="target" :placeholder="op === 'batch_send' ? '目标 ID，逗号分隔' : '目标 ID'" />
            </div>
            <input
              v-if="['edit', 'recall', 'messages', 'menu'].includes(op)"
              v-model="msg"
              :placeholder="op === 'menu' ? '菜单 ID' : '消息 ID（查历史可留空）'"
            />
            <div v-if="op === 'messages'" class="bot-line">
              之前<input type="number" min="0" v-model.number="before" />之后<input
                type="number"
                min="0"
                v-model.number="after"
              />
            </div>
            <template v-else-if="op !== 'recall'"
              ><select v-if="op !== 'menu'" v-model="format">
                <option v-for="t in formats" :key="t">{{ t }}</option>
              </select>
              <label
                v-if="op !== 'menu' && op !== 'send-stream' && ['text', 'markdown', 'html'].includes(format)"
                ><input type="checkbox" v-model="advanced" /> 自定义 content JSON（含 @ 和按钮）</label
              >
              <textarea
                v-model="content"
                rows="5"
                :placeholder="
                  op === 'menu'
                    ? '菜单值'
                    : ['image', 'video', 'file', 'post'].includes(format)
                      ? 'content 对象 JSON，如 {&quot;imageKey&quot;:&quot;文件键&quot;}'
                      : '消息正文'
                "
              />
            </template>
            <button @click="message">{{ ops[op] }}</button>
          </template>
        </fieldset>
        <p v-if="busy" role="status">处理中…</p>
        <p role="alert" v-if="error">{{ error }}</p>
        <section v-if="result != null" ref="output" class="response" tabindex="0" aria-live="polite">
          <h4>操作结果</h4>
          <p v-if="typeof result !== 'object'">{{ result }}</p>
          <template v-else>
            <dl v-if="fields.length" class="summary">
              <template v-for="[key, value] in fields" :key="key"
                ><dt>{{ key }}</dt>
                <dd>{{ value || '—' }}</dd></template
              >
            </dl>
            <ul v-if="records.length">
              <li v-for="(entry, i) in records" :key="i">
                {{
                  typeof entry === 'object'
                    ? entry?.nickname ||
                      entry?.botName ||
                      entry?.name ||
                      entry?.groupName ||
                      entry?.title ||
                      entry?.text ||
                      entry?.id ||
                      '记录 ' + (i + 1)
                    : entry
                }}
              </li>
            </ul>
            <p v-if="!fields.length && !records.length">暂无可直接展示的字段</p>
            <details @toggle="showRaw = ($event.target as HTMLDetailsElement).open">
              <summary>查看返回数据</summary>
              <pre v-if="showRaw">{{ json(result) }}</pre>
            </details>
          </template>
        </section>
      </section>
    </div>
  </section>
</template>
<style scoped>
.manager {
  min-width: 0;
  container: botpage / inline-size;
}
.workbench {
  display: grid;
  grid-template-columns: 154px minmax(0, 1fr);
  gap: 16px;
  margin-top: 16px;
  align-items: start;
}
nav,
.bot-content {
  border: 1px solid var(--line);
  background: var(--card);
  border-radius: 16px;
  min-width: 0;
}
nav {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px;
}
nav button.ghost {
  display: block;
  text-align: left;
  white-space: nowrap;
  border: none;
  border-radius: 10px;
  padding: 11px 14px;
  font-size: 14px;
}
nav button.ghost[aria-current='page'] {
  background: var(--acc-soft);
  color: var(--link, var(--acc));
  font-weight: 600;
}
.bot-content {
  padding: 20px;
  container: content / inline-size;
}
header {
  margin-bottom: 18px;
  border-bottom: 1px solid var(--line);
  padding-bottom: 14px;
}
h3,
h4,
p {
  margin: 0;
}
header p,
.dim,
dt {
  color: var(--fg2);
  font-size: 13px;
  line-height: 1.6;
}
header p {
  margin-top: 5px;
}
fieldset {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
  padding: 0;
  margin: 0;
  min-width: 0;
  border: 0;
}
fieldset > button {
  justify-self: start;
}
.bot-line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 9px;
}
.bot-line:empty {
  display: none;
}
.bot-line input:not([type='checkbox']) {
  flex: 1 1 145px;
  min-width: 0;
}
.bot-line select {
  min-width: 0;
}
input:not([type='checkbox']),
select,
textarea {
  border: 1px solid var(--line);
  background: var(--card2);
  color: var(--fg);
  border-radius: 10px;
  padding: 9px 11px;
  box-sizing: border-box;
}
input:focus,
textarea:focus,
select:focus {
  outline: 2px solid var(--acc);
  outline-offset: 1px;
}
button,
label,
input,
textarea,
select {
  max-width: 100%;
  overflow-wrap: anywhere;
  transition:
    background-color 0.16s,
    border-color 0.16s,
    scale 0.15s;
}
button {
  font-size: 13px;
}
label {
  font-size: 13px;
  color: var(--fg2);
}
textarea,
pre {
  display: block;
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  resize: vertical;
  line-height: 1.55;
}
pre {
  font-size: 12px;
  max-height: 42vh;
  overflow: auto;
}
.switches {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 165px), 1fr));
}
.bot-line button[aria-pressed='true'] {
  color: var(--link);
  background: var(--acc-soft);
}
.switches button[aria-pressed='false'] {background:var(--card2);color:var(--fg2)}
.switches button[aria-pressed='true'] {border:1px solid var(--acc);color:var(--link,var(--acc))}
.switches label {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 0;
}
.summary {
  margin: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
  gap: 12px;
  overflow-wrap: anywhere;
}
dd {
  margin: 0;
  user-select: text;
}
.response,
.config {
  background: var(--card2);
  padding: 14px;
  border-radius: 12px;
  font-size: 14px;
  overflow-wrap: anywhere;
}
.response {
  margin-top: 16px;
}
.response h4,
.config label,
.config textarea {
  display: block;
  margin-bottom: 12px;
}
summary {
  cursor: pointer;
  color: var(--link, var(--acc));
  padding: 5px 0;
}
.response details {
  margin-top: 12px;
}
[role='alert'] {
  color: var(--err);
  overflow-wrap: anywhere;
  margin-top: 14px;
}
@container botpage (max-width:750px) {
  .workbench {
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
  }
  nav {
    display: grid;
    grid-template-columns: repeat(4,minmax(0,1fr));
    padding: 5px;
    gap: 3px;
  }
  nav button.ghost {
    min-width: 0;
    text-align: center;
    font-size: 13px;
    padding: 9px 1px;
  }
  .bot-content {
    padding: 14px;
  }
}
@container content (max-width:490px) {
  .bot-content :deep(.bot-person) {
    grid-template-columns: 40px minmax(0, 1fr);
  }
  .bot-content :deep(img.contact-avatar) {
    width: 40px;
    height: 40px;
  }
  .bot-content :deep(.bot-actions) {
    grid-column: 2;
    justify-content: flex-start;
  }
}
@media (prefers-reduced-motion: no-preference) {
  fieldset,
  .response {
    animation: appear 0.17s ease-out;
  }
  @keyframes appear {
    from {
      opacity: 0;
      translate: 0 5px;
    }
  }
  button:enabled:active {
    scale: 0.97;
  }
}
</style>

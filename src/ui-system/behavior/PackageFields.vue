<script setup lang="ts">
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import { compose } from './model'
import { validatePackage as parsePack } from '../packages'
import type { UiRuntime } from '../runtime'
import Timeline from './Timeline.vue'
const props = defineProps<{ runtime: UiRuntime; source?: any }>()
const emit = defineEmits<{ close: [] }>()
const rt = props.runtime
const draft = ref(''),
  info = ref(''),
  selected = ref('bubble'),
  section = ref('components'),
  field = ref('borderRadius'),
  value = ref('14px'),
  multi = ref<string[]>([]),
  auto = ref(false),
  stats = ref('')
const past: string[] = [],
  future: string[] = []
const example = {
  format: 'yh-ui-component',
  version: 1,
  id: 'local.design',
  name: '我的组件',
  permissions: [],
  components: {
    bubble: { style: { borderRadius: '14px' } },
    composer: { style: { borderRadius: '18px' } },
  },
  animations: {
    appear: {
      type: 'spring',
      stiffness: 210,
      dampingRatio: 0.76,
      frames: [
        { opacity: 0, transform: 'translateY(12px)' },
        { opacity: 1, transform: 'translateY(0px)' },
      ],
    },
  },
  transitions: {
    incoming: {
      event: 'message.received',
      target: 'message',
      animation: 'appear',
    },
  },
}
const packs = computed(() => rt.scheme.value.packages)
const obj = computed(() => {
  try {
    return JSON.parse(draft.value)
  } catch {
    return null
  }
})
const entries = computed(() => Object.keys(obj.value?.[section.value] || {}))
const node = computed(() => obj.value?.[section.value]?.[selected.value])
const timelineMotion = computed(() => {
  if (section.value !== 'animations' || !node.value) return
  try {
    const p = parsePack(obj.value)
    const a = compose([...packs.value.filter((x) => x.id !== p.id), p]).moves[
      selected.value
    ]
    return a?.frames ? a : undefined
  } catch {
    return
  }
})
const text = ref(''),
  panel = ref<HTMLElement>()
let timer: any,
  drag = ''
function load(p: any) {
  cancel()
  multi.value = []

  past.length = future.length = 0
  draft.value = JSON.stringify(p, null, 2)
  info.value = ''
  section.value = 'components'
  selected.value = Object.keys(p.components || {})[0] || ''
}
function cancel() {
  clearTimeout(timer)
  auto.value = false
  rt.previewPackage()
}
onBeforeUnmount(cancel)
function run(fn: () => void) {
  try {
    fn()
    info.value = ''
  } catch (e) {
    info.value = String(e)
  }
}
function change(next: string) {
  if (next.length > 8388608) {
    info.value = '组件超过编辑上限'
    return
  }
  if (next === draft.value) return
  while (
    past.length &&
    (past.length >= 24 ||
      past.reduce((n, v) => n + v.length, 0) + draft.value.length > 6000000)
  )
    past.shift()
  past.push(draft.value)
  future.length = 0
  draft.value = next
}
function history(from: string[], to: string[]) {
  if (from.length) {
    to.push(draft.value)
    draft.value = from.pop()!
  }
}
function modify(fn: (p: any) => void) {
  run(() => {
    const p = JSON.parse(draft.value)
    fn(p)
    change(JSON.stringify(p, null, 2))
  })
}
function replace() {
  if (
    !/^[a-zA-Z][\w.:-]*$/.test(selected.value) ||
    selected.value in Object.prototype
  ) {
    info.value = '请输入有效属性 ID'
    return
  }
  modify((p) => {
    ;(p[section.value] ??= {})[selected.value] = JSON.parse(text.value)
  })
}
function drop(id: string) {
  if (!drag || drag === id || section.value !== 'components') return
  modify((p) => {
    const list = Object.entries(p.components),
      i = list.findIndex(([k]) => k === drag)
    if (i < 0) return
    const [moved] = list.splice(i, 1)
    list.splice(
      list.findIndex(([k]) => k === id),
      0,
      moved,
    )
    p.components = Object.fromEntries(list)
    list.forEach(([k, v]: any, i) => {
      ;(v.style ??= {}).order = i
    })
  })
  drag = ''
}
function editStyles(reset = false) {
  modify((p) => {
    for (const k of multi.value.length ? multi.value : [selected.value]) {
      const node = p.components[k]
      if (!node) continue
      if (reset) delete node.style
      else (node.style ??= {})[field.value] = value.value
    }
  })
}
function duplicate() {
  modify((p) => {
    const k = selected.value + 'Copy'
    p[section.value][k] = structuredClone(
      JSON.parse(JSON.stringify(node.value)),
    )
    selected.value = k
  })
}
function exportFile() {
  run(() => {
    const p = parsePack(obj.value),
      a = document.createElement('a')
    a.download = p.id + '.yh-ui.json'
    a.href = URL.createObjectURL(
      new Blob([draft.value], { type: 'application/json' }),
    )
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  })
}
function addTracks() {
  const animation = selected.value
  let name = animation + 'Group'
  while (Object.hasOwn(obj.value.animations, name)) name += '2'
  modify((p) => {
    p.animations[name] = {
      tracks: [
        { target: 'composer-text', animation, at: 0 },
        { target: 'send-button', animation, at: 90 },
      ],
    }
  })
  selected.value = name
}
function appendTrack() {
  const tracks = node.value.tracks
  const target = rt.list.value.find(
    (n) => !tracks.some((t) => t.target === n.id),
  )?.id
  if (!target) {
    info.value = '没有更多可用目标'
    return
  }
  updateAnimation({
    tracks: [...tracks, { ...tracks[tracks.length - 1], target }],
  })
}
function editRows(k: string, v: number) {
  modify((p) => {
    const c = p.components[selected.value]
    c.autoGrow = { minRows: 1, maxRows: 6, ...c.autoGrow, [k]: v }
  })
}
function editTrack(i: number, changes: any) {
  modify((p) => Object.assign(p.animations[selected.value].tracks[i], changes))
}
function updateAnimation(changes: any) {
  modify((p) => Object.assign(p.animations[selected.value], changes))
}
watch(
  [node, selected, section],
  () => (text.value = JSON.stringify(node.value ?? {}, null, 2)),
)
watch([draft, auto], () => {
  clearTimeout(timer)
  if (!auto.value) rt.previewPackage()
  timer = setTimeout(
    () =>
      run(() => {
        const p = parsePack(JSON.parse(draft.value))
        compose([...packs.value.filter((x) => x.id !== p.id), p])
        if (auto.value) rt.previewPackage(p)
      }),
    220,
  )
})
async function apply() {
  try {
    const pkg = parsePack(JSON.parse(draft.value))
    if (props.source && props.source.id !== pkg.id)
      throw Error('编辑已有组件时不能修改 ID，请导出为新包')
    rt.installPackage(pkg)
    await rt.saveNow()
    if (!rt.state.saved) throw Error(rt.state.error)
    close()
  } catch (e) {
    info.value = String(e)
  }
}
function close() {
  cancel()
  emit('close')
}
load(props.source || { ...example, id: 'local.' + crypto.randomUUID() })
</script>
<template>
  <section class="package-editor" data-ui-editor aria-label="编辑组件包">
    <div class="bar">
      <strong>组件库 / {{ obj?.name || '组件包' }}</strong>
      <button @click="stats = JSON.stringify(rt.motionStats())">动画统计</button
      ><small>{{ stats }}</small>
    </div>
    <p v-if="info || rt.state.error" role="alert">
      {{ info || rt.state.error }}
    </p>
    <div ref="panel">
      <div class="bar">
        <button @click="history(past, future)">撤销</button
        ><button @click="history(future, past)">重做</button
        ><label><input type="checkbox" v-model="auto" />实时预览</label
        ><select v-if="auto" v-model="rt.simulate.width" aria-label="模拟断点">
          <option :value="0">当前窗口</option>
          <option v-for="n in [390, 720, 960, 1440]" :value="n">
            {{ n }} px 断点
          </option></select
        ><select v-if="auto" v-model="rt.simulate.theme" aria-label="模拟配色">
          <option value="">跟随客户端</option>
          <option value="light">亮色</option>
          <option value="dark">暗色</option></select
        ><button @click="apply">应用并保存</button
        ><button @click="exportFile">导出 JSON</button
        ><button @click="close">取消</button>
      </div>
      <div class="grid">
        <div>
          <select v-model="section" @change="selected = entries[0] || ''">
            <option
              v-for="k in [
                'components',
                'design',
                'properties',
                'controlMotion',
                'layouts',
                'responsive',
                'states',
                'machines',
                'conditions',
                'bindings',
                'gestures',
                'actions',
                'animations',
                'transitions',
                'physics',
                'dynamicColors',
                'palettes',
                'icons',
                'lotties',
                'materials',
                'tokens',
                'resources',
              ]"
            >
              {{ k }}
            </option>
          </select>
          <button
            v-for="k in entries"
            :key="k"
            :class="{ active: selected === k }"
            draggable="true"
            @dragstart="drag = k"
            @dragover.prevent
            @drop.prevent="drop(k)"
            @click="selected = k"
          >
            <input
              v-if="section === 'components'"
              type="checkbox"
              v-model="multi"
              :value="k"
              @click.stop
            />{{ k }} <small>{{ obj[section][k]?.parent }}</small>
          </button>
        </div>
        <div>
          <input v-model="selected" placeholder="属性 ID" />
          <template v-if="section === 'components' && node">
            <div v-if="(node.target || selected) === 'composer-text'">
              <label v-for="k in ['minRows', 'maxRows']"
                >{{ k === 'minRows' ? '最少行数' : '最多行数'
                }}<input
                  type="number"
                  min="1"
                  max="30"
                  :value="node.autoGrow?.[k]"
                  @change="
                    editRows(
                      k,
                      Number(($event.target as HTMLInputElement).value),
                    )
                  "
              /></label>
              <button
                v-if="node.autoGrow"
                @click="modify((p) => delete p.components[selected].autoGrow)"
              >
                恢复默认高度
              </button>
            </div>
            <div class="bar">
              <input v-model="field" placeholder="CSS 属性" /><input
                v-model="value"
                placeholder="值"
              /><button @click="editStyles()">设置</button
              ><button @click="editStyles(true)">重置样式</button>
            </div>
          </template>
          <template v-if="section === 'animations' && node">
            <button
              v-if="!node.tracks && !node.sequence && !node.parallel"
              @click="addTracks"
            >
              新建多轨动画
            </button>
            <button
              v-if="node.tracks"
              :disabled="node.tracks.length >= 16"
              @click="appendTrack"
            >
              添加轨道
            </button>
            <div v-for="(t, i) in node.tracks" :key="i">
              <button
                :disabled="node.tracks.length === 1"
                @click="
                  modify((p) =>
                    p.animations[selected].tracks.splice(Number(i), 1),
                  )
                "
              >
                删除轨道
              </button>
              <label
                >轨道 {{ Number(i) + 1
                }}<input
                  :value="t.target"
                  list="track-targets"
                  @change="
                    editTrack(Number(i), {
                      target: ($event.target as HTMLInputElement).value,
                    })
                  "
              /></label>
              <select
                :value="t.animation"
                @change="
                  editTrack(Number(i), {
                    animation: ($event.target as HTMLSelectElement).value,
                  })
                "
              >
                <option
                  v-for="(_, k) in obj.animations"
                  :key="k"
                  :disabled="
                    obj.animations[k].tracks ||
                    obj.animations[k].parallel ||
                    obj.animations[k].sequence
                  "
                >
                  {{ k }}
                </option>
              </select>
              <label
                >起点 {{ t.at }} ms<input
                  type="range"
                  min="0"
                  max="10000"
                  step="10"
                  :value="t.at"
                  @input="
                    editTrack(Number(i), {
                      at: Number(($event.target as HTMLInputElement).value),
                    })
                  "
              /></label>
            </div>
            <datalist id="track-targets">
              <option
                v-for="item in rt.list.value"
                :key="item.id"
                :value="item.id"
              />
            </datalist>
            <template v-if="!node.tracks">
              <Timeline
                v-if="timelineMotion"
                :key="selected"
                :motion="timelineMotion"
                @update="updateAnimation"
              />
              <label
                v-for="k in ['stiffness', 'dampingRatio', 'mass', 'duration']"
                >{{ k }}
                <input
                  type="number"
                  :step="k === 'dampingRatio' ? 0.05 : 1"
                  :value="node[k]"
                  @change="
                    modify(
                      (p) =>
                        (p.animations[selected][k] = Number(
                          ($event.target as HTMLInputElement).value,
                        )),
                    )
                  "
              /></label>
              <label
                >贝塞尔曲线<input
                  :value="node.easing || 'cubic-bezier(.2,0,0,1)'"
                  @change="
                    modify(
                      (p) =>
                        (p.animations[selected].easing = (
                          $event.target as HTMLInputElement
                        ).value),
                    )
                  "
              /></label>
              <div v-for="(frame, i) in node.frames" class="bar">
                <span>帧 {{ Number(i) + 1 }}</span
                ><input
                  :value="JSON.stringify(frame)"
                  @change="
                    modify(
                      (p) =>
                        (p.animations[selected].frames[i] = JSON.parse(
                          ($event.target as HTMLInputElement).value,
                        )),
                    )
                  "
                />
              </div>
            </template>
          </template>
          <label v-if="section === 'dynamicColors' && node"
            >种子色<input
              type="color"
              :value="node.seed"
              @input="
                modify(
                  (p) =>
                    (p.dynamicColors[selected].seed = (
                      $event.target as HTMLInputElement
                    ).value),
                )
              "
          /></label>
          <button v-if="node" @click="duplicate">复制节点</button>
          <textarea
            aria-label="节点 JSON"
            v-model="text"
            spellcheck="false"
          ></textarea
          ><button @click="replace">写入节点</button>
        </div>
        <textarea
          class="json"
          aria-label="组件包 JSON"
          :value="draft"
          @input="change(($event.target as HTMLTextAreaElement).value)"
          spellcheck="false"
        ></textarea>
      </div>
    </div>
  </section>
</template>
<style scoped>
.package-editor {
  position: absolute;
  inset: 76px 3vw auto;
  max-height: calc(100vh - 120px);
  overflow: auto;
  background: var(--card, #fff);
  color: var(--fg);
  border: 1px solid var(--line);
  border-radius: 18px;
  padding: 18px;
  box-shadow: 0 18px 72px #0003;
  pointer-events: auto;
  z-index: 6;
  animation: package-in 0.16s ease-out;
}
@keyframes package-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .package-editor {
    animation: none;
  }
}
.package-editor {
  display: grid;
  gap: 10px;
  min-width: 0;
}
.bar,
label {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.grid {
  display: grid;
  grid-template-columns: minmax(110px, 1fr) 2fr 3fr;
  gap: 10px;
  margin-top: 10px;
}
.grid > * {
  min-width: 0;
  overflow: auto;
  max-height: 620px;
}
textarea,
select,
input:not([type='checkbox']) {
  max-width: 100%;
  width: 100%;
  box-sizing: border-box;
  padding: 7px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--bg);
  color: inherit;
}
textarea {
  min-height: 155px;
  font:
    12px/1.5 Consolas,
    monospace;
  resize: vertical;
}
.json {
  min-height: 370px;
}
button {
  transition:
    transform 0.15s,
    background-color 0.16s;
  overflow-wrap: anywhere;
}
button:hover,
.active {
  background: color-mix(in srgb, currentColor 12%, transparent);
}
button:active {
  transform: scale(0.96);
}
.grid > div:first-child button {
  width: 100%;
  text-align: left;
}
p {
  color: #d95551;
  overflow-wrap: anywhere;
}
.dot {
  display: inline-block;
  width: 15px;
  height: 15px;
  background: currentColor;
  border-radius: 50%;
}
@media (max-width: 900px) {
  .grid {
    grid-template-columns: 1fr;
  }
}
@media (prefers-reduced-motion: reduce) {
  button {
    transition: none;
  }
}
</style>

<script setup lang="ts">
import { controlFetch } from '../../core/control-fetch'
/**
 * AboutPage —— 「关于」页（☰ 菜单帮助下方）
 * 项目介绍（同 README 摘要）+ 原仓库/本仓库超链接 + 求 star + 数据目录自定义。
 */
import { inject, ref, onMounted } from 'vue'
import DownloadSettings from '../../components/DownloadSettings.vue'
import Icon from '../components/Icon.vue'

const ctx = inject<any>('ctx')
const version = ctx.app?.version || '1.0.1'

const UPSTREAM = 'https://github.com/FLY1919/yunhu-vue'
const FORK = 'https://github.com/yibanm/yunhu-richkobe'

/* ---- 数据目录（用户可自定义，文件夹名建议 yhchat） ---- */
const dirState = ref({ dir: '', custom: false, def: '', fixed: false })
const newDir = ref('')
const dirBusy = ref(false)

onMounted(async () => {
  try {
    const r = await fetch('/data-dir')
    if (r.ok) dirState.value = await r.json()
  } catch { /* 端点不可用（纯静态部署）时不显示该区块 */ }
})

/** 弹系统原生「选择文件夹」对话框，把选中路径回填到对应输入框（也可直接粘贴路径）。
 *  取消/不支持时 dir 为空，静默返回不打扰。 */
async function pickDir() {
  try {
    const r = await controlFetch('/pick-dir')
    const j = await r.json().catch(() => null)
    if (j?.ok && j.dir) newDir.value = j.dir
  } catch { ctx.ui?.toast?.('无法打开目录选择框，请手动粘贴路径', 'warn') }
}

async function saveDir() {
  const d = newDir.value.trim()
  if (!d) return
  dirBusy.value = true
  try {
    const r = await fetch('/data-dir', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ dir: d }) })
    const j = await r.json()
    if (j.ok) {
      dirState.value.dir = j.dir
      dirState.value.custom = true
      newDir.value = ''
      ctx.ui?.toast?.('数据目录已改为 ' + j.dir + '（重启后完全生效）', 'success')
    } else ctx.ui?.toast?.('修改失败：' + j.msg, 'error')
  } catch (e: any) { ctx.ui?.toast?.('修改失败：' + e.message, 'error') }
  finally { dirBusy.value = false }
}
async function resetDir() {
  dirBusy.value = true
  try {
    await fetch('/data-dir', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ dir: dirState.value.def }) })
    dirState.value.dir = dirState.value.def
    dirState.value.custom = false
    ctx.ui?.toast?.('已恢复默认目录', 'success')
  } finally { dirBusy.value = false }
}
</script>

<template>
  <div class="about-page">
    <div class="ab-card">
      <div class="ab-head">
        <img class="ab-logo" src="/A.svg" alt="Yaply" />
        <div>
          <div class="ab-title">Yaply <em>v{{ version }}</em></div>
          <div class="ab-sub">云湖第三方客户端 · Vue3 + cordis 插件内核 + Satori 协议</div>
        </div>
      </div>
      <p class="ab-desc">
        <b>Yaply</b>是云湖的第三方桌面客户端：保留上游消息内核与接口能力，
        按 QQ 的交互习惯重排界面——会话列表与未读角标、输入区暂存预览（裁剪/配文/进度速度）、
        锁屏、主题壁纸自定义、插件化功能宫格与常驻排序。仅供学习交流。
      </p>
      <p class="ab-desc small warn">
        安卓端（Capacitor WebView）bug 较多、体验不佳，后续考虑砍掉；
        需要安卓客户端请移步两个更成熟的原生实现（见下方链接）。
      </p>
      <div class="ab-links">
        <a class="ab-link" :href="UPSTREAM" target="_blank" rel="noreferrer">
          <Icon name="link" :size="14" /> 原仓库 FLY1919/yunhu-vue
        </a>
        <a class="ab-link me" :href="FORK" target="_blank" rel="noreferrer">
          <Icon name="star" :size="14" /> 本仓库 yibanm/yunhu-richkobe
        </a>
        <a class="ab-link" href="https://github.com/Kauid323/Yhchat_md3" target="_blank" rel="noreferrer">
          <Icon name="phone" :size="14" /> 安卓端 Yhchat_md3
        </a>
        <a class="ab-link" href="https://github.com/murexide-project/Murexide" target="_blank" rel="noreferrer">
          <Icon name="phone" :size="14" /> 安卓端 Murexide
        </a>
      </div>
      <p class="ab-star">
        觉得好用的话，去本仓库点个 <b>Star</b> 吧 <Icon name="star" :size="14" class="inline-icon" aria-hidden="true" /> ——
        也欢迎给原仓库一颗星，感谢上游作者的开源。
      </p>
    </div>

    <div v-if="dirState.dir" class="ab-card">
      <div class="ab-sec">数据目录</div>
      <p v-if="dirState.fixed" class="ab-desc small">Windows 在本机保护登录信息、锁屏设置和消息缓存。其他应用数据目录为 <b>{{ dirState.dir }}</b>。</p>
      <p v-else class="ab-desc small">
        登录信息、会话缓存、锁屏 PIN 保存在：<b>{{ dirState.dir }}</b>
        <em v-if="dirState.custom">（自定义）</em><em v-else>（默认）</em>
      </p>
      <div v-if="!dirState.fixed" class="ab-dir-row">
        <input v-model="newDir" class="ab-input" placeholder="自定义目录，如 D:\文档\yhchat" />
        <button class="ab-btn ghost" :disabled="dirBusy" @click="pickDir()">浏览…</button>
        <button class="ab-btn" :disabled="dirBusy || !newDir.trim()" @click="saveDir">保存</button>
        <button v-if="dirState.custom" class="ab-btn ghost" :disabled="dirBusy" @click="resetDir">恢复默认</button>
      </div>
      <p v-if="!dirState.fixed" class="ab-hint">可点「浏览…」选文件夹，也可直接粘贴路径。建议文件夹名用 yhchat；修改后旧目录里的数据会自动搬过去。</p>

      <div class="ab-sec" style="margin-top:14px">下载目录</div>
      <DownloadSettings />
    </div>
  </div>
</template>

<style scoped>
.about-page { padding: 24px 22px; max-width: 640px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
.ab-card {
  background: var(--card); border: 1px solid var(--line); border-radius: 10px;
  padding: 18px 20px; box-shadow: var(--shadow-sm, 0 1px 2px rgba(0,0,0,.04));
}
.ab-head { display: flex; align-items: center; gap: 13px; margin-bottom: 12px; }
.ab-logo {
  width: 48px; height: 48px; border-radius: 11px; box-sizing: border-box;
  background: var(--card2); border: 1px solid var(--line); padding: 4px; object-fit: contain;
}
.ab-title { font-size: 16.5px; font-weight: 600; letter-spacing: -.015em; }
.ab-title em { font-style: normal; font-size: 12px; font-weight: 450; color: var(--fg2); margin-left: 6px; font-variant-numeric: tabular-nums; }
.ab-sub { font-size: 12px; color: var(--fg2); margin-top: 2px; }
.ab-desc { font-size: 13px; line-height: 1.72; color: var(--fg); }
.ab-desc.small { font-size: 12.5px; }
.ab-links { display: flex; gap: 8px; flex-wrap: wrap; margin: 12px 0 8px; }
.ab-link {
  display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; font-weight: 450;
  color: var(--fg); background: var(--card2); border: 1px solid var(--line);
  padding: 6px 11px; border-radius: 8px; text-decoration: none;
  transition: background-color 140ms cubic-bezier(.16,1,.3,1), border-color 140ms, color 140ms;
}
.ab-link:hover { border-color: var(--acc); background: var(--card); color: var(--acc); text-decoration: none; }
.ab-link.me { color: var(--acc); border-color: color-mix(in srgb, var(--acc) 36%, var(--line)); background: var(--acc-soft); }
.ab-star { font-size: 12.5px; color: var(--fg2); line-height: 1.65; }
.ab-sec { font-size: 13.5px; font-weight: 600; margin-bottom: 8px; }
.ab-dir-row { display: flex; gap: 8px; margin-top: 10px; flex-wrap: wrap; }
.ab-input {
  flex: 1; min-width: 180px; background: var(--card2); border: 1px solid var(--line); border-radius: 8px;
  color: var(--fg); padding: 7px 10px; font-size: 13px; outline: none;
  transition: border-color 140ms, box-shadow 140ms, background-color 140ms;
}
.ab-input:focus { background: var(--card); border-color: var(--acc); box-shadow: 0 0 0 3px var(--acc-soft); }
.ab-btn {
  padding: 7px 14px; border-radius: 8px; border: none; background: var(--acc);
  color: var(--on-acc, #fff); font-size: 12.5px; font-weight: 500; cursor: pointer;
}
.ab-btn:disabled { opacity: .5; cursor: not-allowed; }
.ab-btn.ghost { background: var(--card2); color: var(--fg); border: 1px solid var(--line); }
.ab-btn.ghost:hover:not(:disabled) { background: var(--card); border-color: var(--line2); }
.ab-hint { font-size: 11.5px; color: var(--fg2); margin-top: 8px; line-height: 1.55; }
</style>

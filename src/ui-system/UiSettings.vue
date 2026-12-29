<script setup lang="ts">
import { inject, ref, watch } from 'vue'
import type { UiRuntime } from './runtime'
import type { UiPackage, UiPermission } from './schema'
import {actionLabels} from './actions'
import ImportButton from './ImportButton.vue'
import { importPackage } from './packages'
import KLayout from '../console/components/KLayout.vue'
import DesktopOptions from './DesktopOptions.vue'
import Icon from '../console/components/Icon.vue'
const rt = inject<UiRuntime>('uiRuntime', undefined), ctx = inject<any>('ctx'), message = ref(''), name = ref('我的界面'), selected = ref(''), granted = ref<Record<string, UiPermission[]>>({}), busy = ref(false)
const permissions: Record<UiPermission, string> = { ...actionLabels,'conversations.read': '读取会话名称、ID 与未读数量', 'messages.read': '读取当前会话最近的文字消息', 'chat.navigate': '打开已有会话', 'composer.write': '写入当前会话输入框', 'messages.send': '申请发送文字消息（每次确认）', 'navigation.open': '打开已注册的页面' }
watch(() => rt?.scheme.value.packages, async (packages,_,cleanup) => { let stale=false;cleanup(()=>stale=true);const result = Object.create(null); for (const p of packages || []) result[p.id] = await rt!.grants(p); if(!stale)granted.value = result }, { immediate: true })
async function grant(pkg: UiPackage, permission: UiPermission, checked: boolean) { await rt!.setGrant(pkg, permission, checked); granted.value = { ...granted.value, [pkg.id]: await rt!.grants(pkg) } }
async function upload(file: File) {
  if (!rt) return
  busy.value = true
  try {
    const raw = await importPackage(file)
    if (raw.format === 'yh-ui-scheme') {
      rt.importScheme(raw)
      message.value = '界面方案已应用。'
    } else if (raw.design) {
      rt.importDesign(raw)
      message.value = '全界面设计包已应用：布局、图标、交互和动画已更新。'
    } else {
      const p=rt.installPackage(raw)
      message.value=p.entry?'组件已加入组件库，可在编辑器中添加实例。':'已应用到当前方案。业务权限默认关闭。'
    }
    await rt.saveNow()
    if (!rt.state.saved) message.value = rt.state.error
  } catch (e) {
    message.value = '导入失败：' + (e instanceof Error ? e.message : String(e))
  } finally { busy.value = false }
}
function exportScheme() {
  if (!rt) return
  const blob = new Blob([JSON.stringify(rt.scheme.value, null, 2)], { type: 'application/json' }), url = URL.createObjectURL(blob), a = document.createElement('a')
  a.href = url; a.download = rt.scheme.value.id + '.yh-ui.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}
function edit() { ctx.console.goto('/'); rt?.start() }
async function deleteSelected() {
  const id = selected.value || rt?.scheme.value.id, item = rt?.schemes.value.find(s => s.id === id)
  if (!id || !item || !rt) return
  if (!(await ctx.ui.confirm('删除 UI 方案', '删除「' + item.name + '」？当前使用中的方案删除后恢复默认界面。'))) return
  rt.deleteScheme(id); selected.value = ''; await rt.saveNow(); message.value = '方案已删除'
}
function create() { if (rt) { rt.newScheme(name.value.trim() || '我的界面'); void rt.saveNow() } }
async function removePackage(id: string) {
  if (!rt || !(await ctx.ui.confirm('移除组件包', '移除该包的实例及其正在使用的设计和交互？'))) return
  try{rt.removePackage(id); await rt.saveNow(); message.value='组件包已移除'}catch(e){message.value=String(e)}
}
</script>
<template>
  <KLayout class="yh-ui-settings" ns="ui-settings" title="高级 UI" desc="管理字体和界面方案">
    <template #actions><button v-if="rt" class="yh-ui-primary" @click="edit"><Icon name="grid" :size="17" /> 打开可视化编辑器</button></template>
    <div v-if="!rt" class="yh-ui-card"><h3>Windows UI 自定义系统</h3><p>请在 YH LaoDa Windows 客户端中使用此功能。</p></div>
    <template v-else>
    <section class="yh-ui-hero"><div><span>当前方案</span><h3>{{ rt.scheme.value.name }}</h3><p>{{ rt.scheme.value.design?.name || "默认外观" }} · 离线方案</p></div><div class="yh-ui-hero-actions"><button @click="rt.saveNow(); message = '保存完成，请留意保存错误提示'">保存方案</button><button class="ghost" @click="exportScheme">导出方案</button></div></section>
    <DesktopOptions />
    <section v-if="rt.scheme.value.design?.layouts.length" class="yh-ui-card"><h3>当前方案的布局</h3><div v-if="rt.scheme.value.design" class="yh-layout-choices"><button v-for="layout in rt.scheme.value.design.layouts" :key="layout.id" @click="rt.applyLayout(layout.id); message = '已切换：' + layout.name">{{ layout.name }}</button></div></section>
    <section class="yh-ui-card"><h3>方案管理</h3><p>未内置主题包。整套设计会新建方案，单独的组件和交互规则会加入当前方案。导出不含账号或授权记录。</p><div class="yh-ui-row"><input v-model="name" aria-label="新 UI 方案名称" placeholder="新方案名称" /><button @click="create">新建方案</button></div><div class="yh-ui-row"><select v-model="selected" aria-label="已保存 UI 方案"><option value="">选择已保存方案</option><option v-for="s in rt.schemes.value" :key="s.id" :value="s.id">{{ s.name }}</option></select><button :disabled="!selected" @click="rt.activate(selected)">切换方案</button><button :disabled="!rt.schemes.value.some(s => s.id === (selected || rt.scheme.value.id))" @click="deleteSelected">删除方案</button></div><ImportButton class="yh-ui-file" @select="upload" :disabled="busy"><Icon name="folder" :size="18" /><span>{{ busy ? '正在导入…' : '导入 UI 设计包、组件或方案' }}<small>ZIP / JSON / HTML · 最大 8 MiB</small></span></ImportButton><div v-if="rt.state.error || message" class="yh-ui-status" role="status">{{ message || rt.state.error }}</div></section>
    <section class="yh-ui-card"><h3>组件库与权限 <small>{{ rt.scheme.value.packages.length }} 个包</small></h3><p>第三方组件隔离运行，不能读取凭据或调用系统接口。仅开启你允许的业务操作；原生动作与当前组件组合绑定，规则变化后请检查授权。</p><p v-if="!rt.scheme.value.packages.length" class="yh-ui-empty">导入 HTML 或 ZIP 后，可在编辑器组件库中拖入真实界面。</p><div v-for="pkg in rt.scheme.value.packages" :key="pkg.id" class="yh-ui-package"><div><Icon name="puzzle" :size="22" /><span><strong>{{ pkg.name }}</strong><small>{{ pkg.description || pkg.id }}</small></span><button v-if="pkg.design" @click="rt.applyDesign(pkg.design)">应用设计</button><button @click="removePackage(pkg.id)">移除</button></div><label v-for="permission in pkg.permissions" :key="permission"><input type="checkbox" :checked="granted[pkg.id]?.includes(permission)" @change="grant(pkg, permission, ($event.target as HTMLInputElement).checked)" />{{ permissions[permission] }}</label><small v-if="!pkg.permissions.length">无需业务权限</small></div></section>
    <section class="yh-ui-card yh-ui-recovery"><Icon name="refresh" :size="24" /><div><h3>随时回到熟悉的界面</h3><p>恢复默认不会删除保存的方案。右下角 UI 按钮不受自定义布局影响。</p><code>Ctrl + Alt + Shift + R</code></div><button @click="rt.reset()">恢复默认 UI</button></section>
    <section class="yh-ui-card"><h3>为你的控件接入老大</h3><p>随源码提供 UI SDK、TypeScript 类型、HTML 示例和 AI Agent 开发指南。Vue 与外部控件库先构建为本地 HTML/JS/CSS，再打包导入；导入时自动装配本地脚本、样式与资源。</p><p>编辑器按需加载。布局支持 Flex、Grid、自由定位和窄屏覆盖；原生控件保留业务状态，自定义组件经权限桥接接入会话、消息与输入框。</p></section></template>
  </KLayout>
</template>
<style scoped>
.yh-layout-choices{display:flex;gap:8px;flex-wrap:wrap;margin-top:16px}
.yh-ui-settings p{font-size:12px;line-height:1.8;color:var(--fg2);margin:7px 0 14px}.yh-ui-settings button{display:inline-flex;align-items:center;justify-content:center;gap:7px;font-size:12px;padding:9px 13px;border-radius:9px;border:1px solid var(--line);background:var(--card);color:var(--fg);cursor:pointer;transition:background 160ms,transform 120ms cubic-bezier(.23,1,.32,1)}.yh-ui-settings button:hover{background:var(--card2)}.yh-ui-settings button:active{transform:scale(.97)}.yh-ui-settings .yh-ui-primary{background:var(--acc);color:var(--on-acc,var(--bg));border:0;white-space:nowrap}.yh-ui-card,.yh-ui-hero,.yh-ui-status{width:100%;margin:0 0 14px;border:1px solid var(--line);border-radius:16px;background:var(--card);padding:18px 20px}.yh-ui-card h3{font-size:14px;margin:0 0 10px}.yh-ui-card h3 small{font-weight:400;color:var(--fg2);margin-left:8px}.yh-ui-hero{display:flex;position:relative;overflow:hidden;background:linear-gradient(110deg,var(--acc-soft),var(--card));min-height:96px;flex-wrap:wrap;align-items:center;gap:25px}.yh-ui-hero>div:first-child{z-index:1;flex:1}.yh-ui-hero span{color:var(--fg2);font-size:11px}.yh-ui-hero h3{font-size:18px;overflow-wrap:anywhere;letter-spacing:-.6px;margin:8px 0}.yh-ui-hero p{margin-bottom:0}.yh-ui-hero-actions{display:flex;gap:8px;z-index:1}.yh-ui-row{display:flex;gap:9px;margin:12px 0;max-width:100%}.yh-ui-row input,.yh-ui-row select{flex:1;width:0;min-width:0;padding:9px 12px;background:var(--bg);border:1px solid var(--line);border-radius:8px;color:var(--fg);font:inherit;font-size:12px}.yh-ui-file{display:flex;gap:12px;align-items:center;cursor:pointer;border:1px dashed var(--line);border-radius:10px;padding:18px;margin-top:20px;color:var(--fg)}.yh-ui-file{transition:background .16s,border-color .16s,transform .12s}.yh-ui-file:active{transform:scale(.99)}.yh-ui-file:hover{border-color:var(--acc)}.yh-ui-file span{display:grid;gap:5px;font-size:12px}.yh-ui-file small{font-size:10px;color:var(--fg2)}.yh-ui-file input{display:none}.yh-ui-package{padding:18px 0;border-top:1px solid var(--line)}.yh-ui-package>div{display:flex;gap:12px;align-items:center;margin-bottom:14px}.yh-ui-package>div>span{flex:1;display:grid;gap:4px}.yh-ui-package small{color:var(--fg2);font-size:11px}.yh-ui-package label{display:flex;gap:8px;align-items:center;margin-top:10px;font-size:12px}.yh-ui-empty{padding:16px 0}.yh-ui-recovery{display:flex;gap:16px;align-items:center}.yh-ui-recovery>div{flex:1}.yh-ui-recovery code{font-size:11px;color:var(--fg2)}.yh-ui-status{border-color:var(--acc);color:var(--fg);font-size:12px}@media(max-width:850px){.yh-ui-recovery{align-items:flex-start;flex-wrap:wrap}.yh-ui-hero{flex-wrap:wrap}.yh-ui-card{padding:18px}}@media(prefers-reduced-motion:reduce){.yh-ui-settings :is(button,.yh-ui-file){transition:none}}
.yh-ui-settings :deep(.yh-ui-card){width:100%;margin:0 0 14px;padding:18px 20px;border:1px solid var(--line);border-radius:12px;background:var(--card)}
.yh-ui-settings :deep(.yh-ui-card h3){margin:0 0 10px;font-size:14px}
.yh-ui-settings :deep(.yh-ui-card p){font-size:13px;color:var(--fg2);margin:8px 0 0}
.yh-ui-settings :deep(button:not(.tray-row)){white-space:nowrap;transition:background .16s,color .16s,transform .14s}
.yh-ui-settings :deep(button:active:not(:disabled)){transform:scale(.98)}
@media(prefers-reduced-motion:reduce){.yh-ui-settings :deep(button){transition:none!important;transform:none!important}}
.yh-ui-file{display:block;padding:0;border:0;margin-top:14px}
.yh-ui-file span{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.yh-ui-status{margin:10px 0 0;padding:10px 12px;overflow-wrap:anywhere}
</style>

import type { UiPackage, UiPermission } from './schema'
import type { UiRuntime } from './runtime'
const METHODS: Record<string, UiPermission> = { 'conversations.list': 'conversations.read', 'messages.list': 'messages.read', 'chat.open': 'chat.navigate', 'composer.setText': 'composer.write', 'messages.send': 'messages.send', 'navigation.open': 'navigation.open' }
export async function callUiBusiness(ctx: any, runtime: UiRuntime, pkg: UiPackage, method: string, params: any, alive = () => true) {
  const owner = ctx.auth?.state?.user?.id
  if (ctx.auth?.state?.status !== 'ready' || ctx.lock?.isLocked) throw new Error('请先登录并解锁')
  if (!Object.hasOwn(METHODS, method)) throw new Error('SDK 方法不存在')
  const permission = METHODS[method]
  if (!pkg.permissions.includes(permission) || !(await runtime.grants(pkg)).includes(permission)) throw new Error('未授权：' + permission)
  const valid = () => alive() && ctx.auth?.state?.status === 'ready' && !ctx.lock?.isLocked && ctx.auth.state.user?.id === owner
  if (!valid()) throw new Error('账号或组件状态已变化')
  if (!params || typeof params !== 'object' || Array.isArray(params) || JSON.stringify(params).length > 12000) throw new Error('参数无效')
  if (method === 'conversations.list') return (ctx.chat.state.conversations || []).slice(0, 200).map(c => ({ id: String(c.id), type: c.type, name: String(c.name || '').slice(0, 120), unread: Math.min(9999, Number(c.unread) || 0) }))
  if (method === 'messages.list') return (ctx.chat.state.messages || []).slice(-Math.min(100, Math.max(1, Number(params.limit) || 30))).map(m => ({ id: String(m.id), sender: String(m.sender || '').slice(0, 120), type: m.type, text: String(m.content?.text || '').slice(0, 4000), ts: m.ts }))
  if (method === 'navigation.open') {
    if (typeof params.path !== 'string' || !ctx.console.pages.some(p => p.path === params.path)) throw new Error('导航路径未注册')
    ctx.console.goto(params.path); return true
  }
  if (method === 'chat.open') {
    const c = ctx.chat.state.conversations.find(c => String(c.id) === params.id && c.type === params.type)
    if (!c) throw new Error('请选择现有会话')
    await ctx.chat.open(c); ctx.console.goto('/'); return true
  }
  if (typeof params.text !== 'string' || params.text.length > 8000) throw new Error('文字最多 8000 字符')
  const current = ctx.chat.state.current
  if (!current) throw new Error('未选择会话')
  if (method === 'composer.setText') { ctx.emit('ui-system/composer', { text: params.text, chatId: String(current.id), chatType: current.type }); return true }
  if (method === 'messages.send') {
    if (runtime.state?.editing && !runtime.state.preview) throw new Error('请先退出编辑或打开交互预览，再申请发送')
    if (!ctx.ui?.confirm || !(await ctx.ui.confirm('组件请求发送消息', pkg.name + ' 请求向「' + current.name + '」发送：\n\n' + params.text))) throw new Error('已取消发送')
    if (!valid() || !(await runtime.grants(pkg)).includes(permission) || !valid() || ctx.chat.state.current?.id !== current.id || ctx.chat.state.current?.type !== current.type) throw new Error('当前会话、权限或组件状态已变化，请重试')
    await ctx.chat.send(params.text); return true
  }
}

/** Searchable destinations use the same ids as the rendered settings controls. */
export const settingsCategories = [
  { id: 'general', title: '常规', icon: 'settings', group: '日常使用' },
  { id: 'chats', title: '聊天与消息', icon: 'chat', group: '日常使用' },
  { id: 'editor', title: '输入与编辑', icon: 'chat', group: '日常使用' },
  { id: 'notifications', title: '通知', icon: 'bellOn', group: '日常使用' },
  { id: 'files', title: '文件与下载', icon: 'file', group: '日常使用' },
  { id: 'media', title: '音频与视频', icon: 'video', group: '日常使用' },
  { id: 'appearance', title: '外观', icon: 'sun', group: '界面与布局' },
  { id: 'ui', title: '高级 UI', icon: 'sliders', group: '界面与布局' },
  { id: 'profile', title: '个人资料', icon: 'userCircle', group: '账号与隐私' },
  { id: 'account', title: '账号与登录', icon: 'user', group: '账号与隐私' },
  { id: 'security', title: '安全与设备', icon: 'lock', group: '账号与隐私' },
  { id: 'links', title: '链接与跳转', icon: 'link', group: '账号与隐私' },
  { id: 'plugins', title: '插件', icon: 'puzzle', group: '扩展与系统' },
  { id: 'connection', title: '连接', icon: 'activity', group: '扩展与系统' },
  { id: 'advanced', title: '应用配置', icon: 'sliders', group: '扩展与系统' },
  { id: 'about', title: '关于', icon: 'help', group: '扩展与系统' },
]
export const settingsFeatures = [
  { category: 'links', anchor: 'html-link-confirmation', title: '打开外部链接前确认', description: '跳转前显示实际地址', keywords: '安全 HTML 消息 有害链接 打开网页 弹窗' },
  { category: 'links', anchor: 'link-routing', title: '云湖链接跳转', description: '设置在软件内打开云湖文章、板块、群聊、个人资料和机器人', keywords: 'yunhu:// 网页 链接 站内 跳转 浏览器 分享' },
  { category: 'files', anchor: 'split-transfers', title: '大文件分块与传输任务', description: '并行上传下载、并发设置、断点续传、哈希校验和传完自动清理缓存', keywords: '同时上传附件数 大文件 多线程 并发 自动分块 40MB GB 文件 下载 上传 速度 断点 暂停 恢复 SHA256 MD5 缓存 目录' },
  { category: 'ui', anchor: 'local-font', title: '界面字体', description: '导入或恢复本机字体', keywords: '自定义字体 上传 TTF OTF WOFF WOFF2' },
  { category: 'general', anchor: 'tray', title: '系统托盘', description: '关闭窗口或最小化后在后台接收通知', keywords: '隐藏 常驻 退出 托盘' },
  { category: 'ui', anchor: '', title: 'UI 自定义与可视化编辑器', description: '实时编辑原有界面、布局、组件库、方案导入导出与安全恢复', keywords: 'UI Figma HTML CSS JavaScript Vue 控件 SDK 布局 分组 自由拖动 Grid Flex 权限 方案' },
  { category: 'editor', anchor: 'markdown-completion', title: 'Markdown 自动补全', description: 'Markdown 语法、代码关键字、成对符号和缩进宽度', keywords: 'MD 编辑器 文章 Tab 自动补全 代码块' },
  { category: 'media', anchor: 'media-private-call', title: '共享电脑音频与 TTS', description: '屏幕共享声音和通话语音合成', keywords: '系统声音 桌面音频 朗读 文字转语音 麦克风' },
  { category: 'general', anchor: 'resource-mode', title: '节省资源', description: '减少内存、动图解码和后台渲染', keywords: '性能 低占用 RAM CPU GPU 内存 动图 省电 缓存' },
  { category: 'security', anchor: 'auto-lock', title: '安全与锁定', description: 'PIN、启动锁定、最小化锁定、失焦锁定和反截屏', keywords: '安全 最小化 焦点 失焦 分钟 锁屏 隐私 PIN 密码 截图 截屏 启动' },
  { category: 'general', anchor: 'general', title: '性能与资源', description: '后台运行与节省资源', keywords: '性能 内存' },
  { category: 'appearance', anchor: '', title: '主题与外观', description: '配色、主色调、壁纸、圆角与界面偏好', keywords: '暗色 亮色 自动 跟随系统 背景 看板娘 贴纸 字体 模糊 透明度' },
  { category: 'files', anchor: 'downloads', title: '下载目录', description: '每次询问保存位置，或直接保存到指定目录', keywords: '文件 下载 默认路径 保存 视频 选择弹窗' },
  { category: 'media', anchor: 'media-microphone', title: '麦克风与试录', description: '选择输入设备、检测电平并试听录音', keywords: '声音 音量 录音 音频 microphone' },
  { category: 'media', anchor: 'media-camera', title: '摄像头与桌面预览', description: '选择摄像头或本地预览屏幕和窗口', keywords: '视频 虚拟摄像头 分辨率 帧率 桌面采集 camera' },
  { category: 'media', anchor: 'media-private-call', title: '语音与视频通话', description: '私聊和群聊的来电、媒体输入与网络中继', keywords: '私聊通话预览 群通话 呼叫 接听 WebRTC' },
  { category: 'media', anchor: 'media-speaker', title: '扬声器与测试音', description: '选择输出设备和试听提示音', keywords: '音频 声音 音箱 耳机 speaker' },
  { category: 'notifications', anchor: 'notifications', title: '消息通知', description: 'Windows 系统通知、前台通知、软件内 Toast 与通知测试', keywords: 'toast 弹窗 免打扰 桌面 提醒' },
  { category: 'profile', anchor: 'profile', title: '编辑个人资料', description: '头像、昵称、简介、性别、生日与所在地', keywords: '改名 省市 邮编' },
  { category: 'account', anchor: 'saved-accounts', title: '多账号切换与登录', description: '识别本地已保存账号、添加账号和移除凭据', keywords: '邮箱 密码 token 账号 登录 切换 本地 恢复' },
  { category: 'account', anchor: 'account-info', title: '账号信息', description: '用户 ID、Token、VIP 与注册信息', keywords: '金币 邀请码 勋章 在线天数' },
  { category: 'security', anchor: 'devices', title: '在线设备', description: '查看登录设备及在线状态', keywords: '安全 设备' },
  { category: 'account', anchor: 'coins', title: '金币明细', description: '查看金币收支记录', keywords: '账单 收入' },
  { category: 'chats', anchor: 'conversation-list', title: '会话列表与置顶', description: '置顶优先或使用未置顶 / 置顶双 Tab', keywords: '排序 分组 标签 tab 未读' },
  { category: 'editor', anchor: 'image-editor', title: '图片查看与编辑', description: 'Ctrl + 左键查看表情，编辑后保存副本', keywords: '图片 表情 图片编辑器 裁剪 滤镜 旋转 翻转 缩放 下载' },
  { category: 'connection', anchor: 'connection', title: '连接状态', description: 'API 基址、WebSocket 状态与重新连接', keywords: '网络 断线 失败 重连' },
  { category: 'advanced', anchor: 'config-chat', title: '消息轮询', description: '拉取间隔与消息分页配置', keywords: '刷新 轮询 消息 pollMs pageSize' },
  { category: 'advanced', anchor: 'config-stickers', title: '表情包配置', description: '表情包面板、每页数量与加载偏好', keywords: '表情 数量 每页 分页 密度 stickers' },
  { category: 'advanced', anchor: 'config-quickreply', title: '快捷回复', description: '管理快捷回复文本', keywords: '快捷 文本 quickreply' },
  { category: 'advanced', anchor: '', title: '应用配置', description: '插件参数、YAML、保存与重载', keywords: '高级 配置 插件 存储 日志 日志级别 logger yaml' },
  { category: 'plugins', anchor: 'lua-plugins', title: 'Murexide 插件', description: '导入 ZIP、管理权限与调用记录', keywords: 'Lua 扩展 插件 ZIP' },
  { category: 'plugins', anchor: '', title: '插件管理', description: '查看与管理已安装的功能插件', keywords: '功能 扩展 安装 卸载' },
  { category: 'about', anchor: 'about', title: '关于 YH LaoDa', description: '客户端版本与开源组件', keywords: '帮助 协议 许可' },
]
export function searchSettings(query: string, features = settingsFeatures) {
  const words = query.normalize('NFKC').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return features.map(feature => {
    const category = settingsCategories.find(c => c.id === feature.category)?.title || ''
    const title = feature.title.normalize('NFKC').toLocaleLowerCase()
    const text = `${title} ${category} ${feature.description} ${feature.keywords}`.normalize('NFKC').toLocaleLowerCase()
    return { ...feature, categoryTitle: category, score: words.reduce((n, w) => n + (title.includes(w) ? 2 : 1), 0), matches: words.every(w => text.includes(w)) }
  }).filter(f => f.matches).sort((a, b) => b.score - a.score)
}

/** Index plugin-provided controls too, so newly registered functionality is searchable without a manual list. */
export function pluginSettingFeatures(schemas: Array<{ key: string; schema: any }>) {
  const result: typeof settingsFeatures = []
  function visit(schema: any, plugin: string, path: string, depth: number) {
    if (!schema || depth > 5) return
    if (path && schema.meta?.description) {
      const description = String(schema.meta.description)
      result.push({ category: 'advanced', anchor: 'config-' + plugin, title: description.split(/[，。\n]/)[0].slice(0, 60), description, keywords: plugin + ' ' + path })
    }
    for (const [key, child] of Object.entries(schema.dict || {})) visit(child, plugin, path ? path + '.' + key : key, depth + 1)
    if (schema.inner) visit(schema.inner, plugin, path, depth + 1)
  }
  for (const { key, schema } of schemas) visit(schema, key, '', 0)
  return result
}

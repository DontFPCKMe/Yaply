# YH LaoDa Windows UI SDK v1

适用于 Windows 1.0.92。参阅 [UI 接口表与 Agent 提示词](../ui-design-packs.md) 或直接复制 [Agent.txt](Agent.txt)。原生组件行为和动画见 [v1 原生控件](Native.md)。客户端不内置第三方主题。

## 从哪里开始

1. 打开 Windows 客户端的 **设置 → UI 设置 → 打开可视化编辑器**。
2. 从图层树选择现有会话列表、标题栏、消息区、输入区或导航；直接编辑实际运行中的界面。
3. 在“组件库”导入 `quick-note.zip`，拖入真实容器，或点击组件的 `+`。
4. 回到 UI 设置，为“快捷便笺”开启“写入当前会话输入框”权限。
5. 在编辑器点击“交互预览”或“完成编辑”，即可使用真实聊天输入框和新组件。

界面编辑不会复制聊天页面，也不使用模拟消息代替实际业务组件。Vue 原组件的实例、草稿、事件和服务引用继续使用。

## 实现边界与设计原则

系统分为两类节点：

- **结构区域**：通过 `UiNode.vue` 与 Vue Teleport 注册，可改变父容器、嵌套和分组。现已覆盖导航、聊天主区、会话列表、标题栏、消息区、输入区和状态栏。固定的工作区、页面宿主和聊天页外壳作为恢复布局的锚点。
- **细粒度原控件**：通过 `uiEditable` 指令或编辑时自动识别注册。可实时编辑尺寸、颜色、字体、间距、透明度、CSS、transform 与 Flex/Grid 中的 order。它们保留在 Vue 原父级中；不把未知第三方 Vue 子树任意搬出其原来的渲染容器，避免破坏列表 diff、菜单和表单引用。图层标记“固定”表示父级固定，并不表示样式不能编辑。

原生控件复制/粘贴复制设计配置；不会复制一份身份相同的发送按钮和业务状态。自定义组件可复制成独立实例。原生区域如需增加新的可重排边界，按本文的 UiNode 集成方式扩展。

外部 HTML 库可以在沙箱内完整运行；它们不是被直接执行在账号所在的主页面。Vue 单文件组件和带 import 的源码需要先构建成离线 HTML/JS/CSS 包。系统不在客户端安装 npm 包、不编译任意 Vue SFC，也不从 CDN 拉取代码。

## 编辑器交互

| 操作 | 结果 |
|---|---|
| 点击真实控件或图层 | 选中真实 DOM 节点 |
| Shift 点击 | 多选 |
| 拖动选区 | 修改 transform，移动真实控件 |
| 拖动右下角控制点 | 修改宽、高与 flex-shrink |
| Shift 拖动 | 限制主轴方向 |
| Alt 拖动 | 暂停吸附 |
| 吸附 | 8px 网格及附近边缘、中心线，显示参考线 |
| 图层拖到父图层 | 可移动结构区域重新嵌套 |
| Ctrl+G / 分组 | 对同一容器内的可移动区域分组 |
| 删除分组 | 子区域返回上一级；返回原容器时恢复 Vue 原始锚点顺序 |
| Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y | 撤销、重做，最多 60 个设计记录 |
| Ctrl+C / Ctrl+V / Ctrl+D | 复制配置、粘贴、复制组件实例 |
| 方向键 / Shift 方向键 | 1px / 8px 微调 |
| Delete | 删除自定义节点或重置原生节点的设计覆盖 |
| 宽屏 / 窄屏 ≤760 | 编辑基础样式或窄屏覆盖；实际窗口宽度决定应用哪一组 |
| 交互预览 / Ctrl+Alt+I | 在交互预览中打开菜单或弹窗，再用快捷键返回编辑并选择控件 |
| Esc / 完成编辑 | 卸载编辑面板和拦截器 |
| Ctrl+Alt+Shift+R | 即使界面被隐藏，也恢复默认 UI |

可以在属性面板修改 Flex、Grid、自由定位、父容器、对齐、圆角、字体与动画。尺寸请输入 CSS 值，如 `320px`、`30%`、`min(480px,100%)`，不要只填无单位数字。透明度填写 0 到 1。

选中控件后，在「控件动画」中分别编辑入场、悬停、按压和键盘聚焦。每项可单独设定效果、时长、延迟、曲线和强度，或改回跟随方案默认。存于方案的控件动画会随方案导出。导入的组件可分别编辑容器和包内已声明的控件。优先使用当前实例的 UI Studio 设置，其次使用组件包声明，最后使用软件默认动效。

## 组件包规范

ZIP 推荐结构：

```text
manifest.json
index.html
style.css
widget.js
assets/icon.svg
```

ZIP 中允许一个目录前缀，例如 `my-widget/manifest.json`。只允许一个 manifest。路径必须相对，不得使用绝对路径、反斜杠、`..`、URL、查询串或盘符。入口必须是 HTML。

manifest 示例（与交付示例一致）：

```json
{
  "format": "yh-ui-component",
  "version": 1,
  "id": "example.quick-note",
  "name": "快捷便笺",
  "description": "将文字填入真实聊天输入框",
  "entry": "index.html",
  "permissions": ["composer.write"],
  "properties": {
    "title": {"type":"string","label":"标题","default":"写下一点想法"},
    "accent": {"type":"color","label":"强调色","default":"#8b7aff"}
  }
}
```

ID 必须以英文字母开头，后续可用字母、数字、`_ . : -`，最多 120 字符。名称最多 100 字符。属性支持 `string`、`number`、`boolean`、`color`，可定义默认值与编辑器标签。

组件包可在 manifest 的 `motion` 为组件容器声明默认动作，在 `controlMotion` 为包内控件声明默认动作。每个子控件使用 HTML 属性关联，例如 `<button data-yh-motion="fill">填入输入框</button>`。

```json
{
  "motion": {
    "enter": {"effect":"rise","duration":160,"delay":0,"easing":"ease-out","amount":6}
  },
  "controlMotion": {
    "fill": {
      "label":"填入输入框",
      "motion":{"hover":{"effect":"lift","duration":140,"delay":0,"easing":"ease-out","amount":3}}
    }
  }
}
```

可声明的触发项为 `enter`、`hover`、`press` 和 `focus`。省略的项使用软件默认效果，`"effect":"none"` 显式关闭该项。时长与延迟使用毫秒。滑动幅度使用像素，缩放和亮度用百分比。只填写 `label` 也能让控件出现在 UI Studio 下拉列表中，并使用默认效果。组件继续在原有离线沙箱中运行。

支持以下导入形式：

- ZIP：读取 manifest、HTML、本地 JS/CSS 和资源；自动装配入口。
- 独立 HTML：自动创建组件标识，无业务权限；内联 HTML/CSS/JS 可直接使用。
- JSON 组件：manifest 外加 `files` 字典，值为文件文本或资源 data URL。
- JSON 完整方案：`format: "yh-ui-scheme"`，内含节点布局及组件包。
- 无 manifest 的 HTML ZIP：寻找 `index.html`，否则取一个 HTML 入口；自动生成无业务权限的包。正式交付建议提供 manifest。

限制：导入文件最多 8 MiB；单资源解压最多 4 MiB；总解压最多 16 MiB；最多 200 个资源；每方案最多 30 个组件包、600 个配置节点、24 层配置嵌套。资源限制会导致超大 UI 库需要先裁剪构建。PNG/JPG/GIF/WebP/SVG/WOFF/WOFF2 可作为本地资源打包。

## 注册、加载与移植

用户导入后，包进入当前方案组件库；每次拖入创建独立实例。每个实例有独立的双层 iframe、MessageChannel 和属性。更新同 ID 的组件包会更新当前方案对应实例；权限按规范化组件内容 SHA-256 绑定，修改资源后不会继承旧包授权。

运行时会：

1. 校验格式、版本、路径、字节量、权限和属性。
2. 读取本地 script 与 stylesheet，装配到 HTML；图片与字体转为离线 data 资源。
3. 移除 base、iframe/object/embed、表单、远程 link 与 CSS @import；远程依赖不能继续加载。
4. 注入宿主 SDK 和限制性 CSP，在 `sandbox="allow-scripts"` 的不透明源 iframe 中执行；外层可信 iframe 的 frame-src 同时阻止组件自行导航到网络地址。
5. 校验握手来自对应 iframe 后建立专用 MessageChannel。
6. 宿主向组件发送属性、主题；组件获得 ready，然后调用获准的 SDK 方法。

### HTML 库

把库的 JS、CSS、字体和图标放进 ZIP，使用本地相对路径。组件初始化、销毁都在 iframe 内部进行。不要依赖外部 CDN、parent.document、宿主的 jQuery/Vue 全局变量或 Node 模块。

普通 `script src`、本地 stylesheet、媒体资源与 CSS url 会自动装配。库如果使用嵌套 JS import、动态 import、import.meta URL、CSS @import 或运行时 fetch，请在开发端用 Vite/Rollup/esbuild 预先打包为一个 IIFE JS 和 CSS，再导入。客户端适配器不充当通用模块打包器。

### Web Components

把 `customElements.define(...)` 及其依赖打包进 `widget.js`；在 HTML 中放置自定义元素。Shadow DOM 可正常使用。组件仍在 iframe 内运行，以 SDK 连接老大业务；不能跨越沙箱直接读取宿主 DOM。

### Vue 3

以本地工程构建 Vue 组件，设置 Vite 的 library 模式或 Rollup 输出 `format: 'iife'`，将 Vue runtime 一并打包，避免 external Vue。HTML 提供挂载节点与本地脚本；等 SDK ready 后创建应用，on('dispose') 时 app.unmount()。不要直接 ZIP 一个未经构建的 `.vue` 源文件。

```js
await window.yhUI.ready
const app = Vue.createApp(MyWidget, { sdk: window.yhUI })
app.mount('#widget')
window.yhUI.on('dispose', () => app.unmount())
```

这里的 Vue/MyWidget 来自你的离线构建产物，宿主不提供全局 Vue。

## SDK：属性、主题、事件与生命周期

TypeScript 全局声明：[`../../src/ui-system/sdk.d.ts`](../../src/ui-system/sdk.d.ts)。在源码工程内通过相对路径引用它，并加入 tsconfig.include，或使用三斜线引用。SDK 只暴露 JSON 结构与受限业务方法，不暴露 ctx、Token、Tauri、文件系统、账号列表或原始 API 对象。

```js
const sdk = window.yhUI
await sdk.ready
console.log(sdk.props.title)
const off = sdk.on('update', ({ props, theme }) => {
  document.querySelector('h1').textContent = String(props.title || '')
})
sdk.on('dispose', () => { off(); /* 清理定时器、监听器、框架实例 */ })
```

- `ready`：初始属性与主题已收到，只触发一次。
- `props`：编辑器中的组件属性，变化后替换为新对象。
- `theme`：`--bg`、`--fg`、`--fg2`、`--card`、`--card2`、`--line`、`--acc`、`--acc-soft`。宿主也把这些值设置到 iframe 的 documentElement。
- `on('update', fn)`：属性或主题变化；返回取消函数。
- `on('chat.changed', fn)`：会话/消息数量等上下文变化；仅已授权读会话或读消息的组件收到，不广播消息正文，回调中可请求一次快照。它不是上游消息事件的完整订阅流。
- `on('dispose', fn)`：宿主移除、切换方案、锁定、退出等导致实例卸载时，尽力通知清理；组件也应监听 pagehide。不要依赖最终异步网络操作完成。

SDK 没有任意 ctx.emit/execute/invoke API。组件内部自定义事件可使用 DOM EventTarget；宿主业务交互必须经下表接口。

## 业务绑定接口

| 方法 | 权限 | 参数 | 返回 |
|---|---|---|---|
| `conversations.list` | `conversations.read` | `{}` | 当前已加载会话的 `{id,type,name,unread}[]`，最多 200 条 |
| `messages.list` | `messages.read` | `{limit?:number}` | 当前已加载消息的文字投影 `{id,sender,type,text,ts}[]`，最多 100 条；不自动加载历史 |
| `chat.open` | `chat.navigate` | `{id:string,type:1\|2\|3}` | `true`，目标须在已有会话中 |
| `composer.setText` | `composer.write` | `{text:string}` | `true`，写入当前真实输入框，按文字消息处理，不发送 |
| `messages.send` | `messages.send` | `{text:string}` | 用户每次确认后发送，返回 `true` |
| `navigation.open` | `navigation.open` | `{path:string}` | `true`，仅允许已注册页面 |

所有方法为 Promise；未授权、未登录、锁定、参数错误时拒绝。文字最多 8000 字符，桥接参数 JSON 最多 12000 字符；每组件每秒最多 30 条请求、最多 4 个宿主并发请求，SDK 等待中的调用最多约 16 个，超时 30 秒。

发送确认期间切换账号、切换会话、撤销权限或卸载组件，会取消待发送操作。不能用授权绕过发送确认。SDK 暂不暴露原始消息对象、二进制上传、群管理、账号操作、文件和原生窗口操作；仍可继续使用原客户端对应原生控件。

### 完整业务例子：自定义会话列表

```js
const sdk = window.yhUI
await sdk.ready
async function refresh() {
  const list = await sdk.call('conversations.list', {})
  const root = document.querySelector('#list')
  root.replaceChildren(...list.map(item => {
    const button = document.createElement('button')
    button.textContent = item.name + (item.unread ? ' · ' + item.unread : '')
    button.onclick = () => sdk.call('chat.open', {id:item.id,type:item.type})
      .catch(error => { document.querySelector('#status').textContent = error.message })
    return button
  }))
}
const off = sdk.on('chat.changed', () => refresh().catch(showError))
sdk.on('dispose', off)
refresh().catch(showError)
function showError(error) { document.querySelector('#status').textContent = error.message }
```

该组件 manifest 需要 `conversations.read`、`chat.navigate`；用户必须分别授权。将实例放入聊天布局容器，并在“替换原生区域”中选择“会话列表”，即可用第三方 UI 导航真实会话。

## 布局、样式与整套方案

方案是纯 JSON；不含凭据、消息数据或授权记录。版本 0 按 v1 字段迁移；未知未来版本拒绝应用。破损存储会保留到 IndexedDB 的 `corrupt-backup`，使用默认界面启动。导入失败不替换当前方案。

```json
{
  "format":"yh-ui-scheme",
  "version":1,
  "id":"scheme.example",
  "name":"紧凑布局",
  "nodes":{
    "conversations":{
      "style":{"width":"280px","border-radius":"12px"},
      "compactStyle":{"width":"min(85vw,320px)"}
    },
    "chat-main":{"style":{"display":"flex","flex-direction":"column","gap":"6px"}},
    "component.example":{
      "kind":"component",
      "parent":"chat-main",
      "packageId":"example.quick-note",
      "props":{"title":"快速输入","accent":"#8b7aff"},
      "style":{"height":"140px","width":"100%","flex-shrink":"0"}
    }
  },
  "packages":[]
}
```

上例中的组件实例需要同时把对应组件包（含 files）放入 packages。交付的 `compact-layout.yh-ui.json` 是可直接导入、不含组件的布局示例。

常用原生节点：

| ID | 作用 | 结构移动 |
|---|---|---|
| workspace | 工作区 | 固定锚点 |
| navigation | 主导航 | 支持 |
| page-area | 当前页面宿主 | 固定锚点 |
| chat-page | 聊天页布局 | 固定锚点 |
| conversations | 会话列表 | 支持 |
| chat-main | 聊天主区域 | 支持 |
| chat-header | 会话标题 | 支持 |
| messages | 原生消息视区 | 支持，不能接收额外子节点 |
| composer | 原生输入区 | 支持 |
| composer-text | 真实输入框 | 原父级内设计 |
| composer-toolbar | 输入工具栏 | 原父级内设计 |
| send-button | 原生发送按钮 | 原父级内设计 |
| statusbar | 状态栏 | 支持 |
| page:命名空间及其 header/actions/body | 已注册功能页 | 原父级内设计 |
| setting:设置项 ID | 设置卡片 | 原父级内设计 |
| native:自动标识 | 编辑时自动识别的原控件 | 原父级内设计 |

`parent` 指定父容器；循环或超过 24 层的结构会拒绝。动态 group 节点使用 `kind:'group'`，可装入其他结构区与控件实例。`replace` 指定要替换的可移动原生区域；宿主保留原组件状态，只有组件握手成功后才隐藏原区，组件脚本报错或卸载后显示原区。

主界面样式使用属性白名单：尺寸与 min/max、Flex、Grid、order、padding/margin、边框圆角、背景色、文字/字体、行高、透明度、阴影、overflow、transform、transition、visibility、cursor 和 `--yh-*` 自定义变量。属性值不允许 url、expression、@import、分号、花括号、反斜杠或 `!important`；不接受任意 CSS 选择器、z-index 和全局 stylesheet。沙箱内部 CSS 不受主界面白名单限制，但仍受离线 CSP 限制。

各方案与包保存在 WebView 的 IndexedDB；编辑后约 700ms 自动保存，切换前或关闭客户端前可点击“保存方案”确认落盘。权限保存在本机，跟组件内容散列绑定。撤销历史只保存在当前进程，不写入方案文件。

## 给原生插件作者：暴露更多真实节点

可信的源码插件仍使用现有 Cordis 插件生命周期。不要把不可信 ZIP 交给原有共享上下文的插件市场执行；UI ZIP 只能经本系统沙箱加载。

```vue
<script setup lang="ts">
import UiNode from './path/to/ui-system/UiNode.vue'
</script>
<template>
  <UiNode id="my-plugin.panel" label="我的原生面板" home="page-area" class="existing-panel">
    <ExistingBusinessPanel />
  </UiNode>
</template>
```

UiNode 支持 `tag`、`fixed`、`accepts`、`home`。它将 attrs、原始事件和调用者的 Vue scoped CSS 标记传到真实根元素。`home` 指原始容器的稳定 ID；不要根据当前 DOM 父级反向更新它，否则无法恢复原锚点。

只需要设计覆盖时，用 `uiEditable` 指令，设置唯一稳定 ID 与 label。页面生命周期卸载时注册表自动注销。虚拟列表每项不要用变化的数组下标当长期布局 ID。新增业务 API 应在 `bridge.ts` 中建立显式权限映射，投影 JSON 数据，验证登录、锁定、当前账号，并补充确认及权限撤销竞态测试。

## 安全、异常与点击恢复

两层 iframe 都只有 allow-scripts，没有 allow-same-origin、弹窗、顶层导航、表单、下载或设备权限。CSP 禁止联网、嵌套 frame、worker 和外部脚本。宿主不把 ctx 或 Tauri 暴露给组件。主页面消息来自指定 iframe 的不透明源，业务只经独立 MessageChannel 传送。

Windows 壳使用 Tauri 2.12.5。该版本包含 iframe IPC 源验证与 invoke key 保护；不依赖仅隐藏 window.__TAURI__ 来做隔离。参考 Tauri 官方安全说明：[iframe IPC advisory](https://github.com/tauri-apps/tauri/security/advisories/GHSA-57fm-592m-34r7)、[Runtime Authority](https://v2.tauri.app/security/runtime-authority/)。

沙箱是凭据、DOM 与能力隔离，不承诺为任意恶意脚本提供 CPU/内存硬配额。组件作者应避免忙循环、大规模 DOM 和无限动画。组件启动超时、尝试离开离线沙箱或请求过频会被暂停并给出重试/移除入口。

编辑器只在编辑模式接管应用点击。交互预览不接管业务点击；退出编辑、Esc、账号切换、锁定、编辑器异常时卸载拦截器。拖动在 pointerup、pointercancel、窗口失焦及编辑器卸载时释放临时样式。正常聊天没有常驻的编辑全屏遮罩。

右下角 UI 恢复按钮挂在自定义工作区之外；自定义 CSS 无法选中它。快捷键 `Ctrl+Alt+Shift+R` 不依赖菜单可见。调试时 URL `?ui-safe=1` 可跳过活动方案应用并保留方案清单。

## AI Agent 开发指南

复制 [完整提示词](Agent.txt)，在最后追加自然语言需求。可参阅 [接口表、示例和指定文件校验方法](../ui-design-packs.md)。

验收清单：

1. 在空授权状态导入，功能降级且界面可点击；没有账号/网络访问。
2. 逐一授权，实际调用会话导航或输入框；不使用假数据冒充老大业务。
3. 变化 props、切换深浅色、缩到 320px，文本和按钮可见。
4. 快速切换方案、卸载、退出账号、锁屏；清理实例和待处理调用。
5. 对发送请求测试用户取消、会话改变、账号改变、权限撤销。
6. 控件错误时能够恢复默认；反复进入/退出编辑器后主界面仍能输入和点击。
7. 离线打包；不含 node_modules、凭据、聊天记录和无关文件。

本项目回归入口：`npm run test:ui-system-core`、`npm run test:ui-system`、`npm run typecheck`、`npm run build`。浏览器测试运行在真实 Vue 组件与本地虚拟账号服务上；不表示已用真实云湖账号完成在线业务验收。

## 完整示例与设计参考

- `examples/ui/quick-note/`：完整 manifest + HTML + CSS + JavaScript。
- `examples/ui/compact-layout.yh-ui.json`：可直接导入的原生区域布局示例。
- `scripts/pack-ui-component.mjs`：本地检查并打包组件，避免将源码依赖目录带入 ZIP。
- 动画参考：[Emil Kowalski design engineering](https://github.com/emilkowalski/skills/tree/main/skills)。采用短时过渡、按压反馈、可打断拖动与 reduced-motion，未引入额外动画框架。

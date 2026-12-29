# Windows UI 设计包 · 1.0.64

打开「账号与配置 → UI 设置 → 方案管理」，选择「导入 UI 设计包、组件或方案」。Windows 客户端不再预装 UI 设计包。已保存在本机的方案可以继续切换、导出或删除。

## 用示例开始

导入源码中的 `examples/ui-designs/TG-Desktop.yh-ui.json`。这是适配云湖的 Telegram Desktop 风格双栏示例，使用老大的 JSON 格式，不解析 Telegram 原生主题文件。安装包不包含示例。完整设计包会新建独立方案并马上生效，普通组件只加入当前方案的组件库。后续修改可在编辑器内保存并导出。

左上角三横线打开导航，搜索框右侧加号用于添加联系人和创建群聊。回形针展开输入工具，双击普通气泡引用，点击引用条右边的叉取消。焦点在聊天区空白处时按 Ctrl+K 搜索会话。在文本框中保留编辑快捷键，窄窗口先打开会话列表。主题不会读取消息、修改账号权限或自动发送消息。

右下角 UI 按钮和 Ctrl+Alt+Shift+R 可恢复默认界面。恢复后仍可重新选择已保存的方案。删除当前方案将回到默认界面。锁定或退出账号时停用界面定制。云端会话壁纸、云端全局壁纸、本地壁纸的优先级高于设计包聊天底色。

## 文件格式

沿用 `yh-ui-component` v1。JSON 内嵌 files，ZIP 使用 manifest.json 和本地 HTML，单个导入文件最大 8 MiB。纯设计包只需静态 HTML 占位，不需要开启权限。下面的 JSON 可直接导入。

```json
{
  "format": "yh-ui-component",
  "version": 1,
  "id": "demo.mint",
  "name": "薄荷",
  "entry": "index.html",
  "files": { "index.html": "<p>薄荷</p>" },
  "properties": {},
  "permissions": [],
  "design": {
    "name": "薄荷",
    "palette": { "acc": "#167763" },
    "darkPalette": { "acc": "#68daba" },
    "surfaces": {
      "conversationAvatars": { "border-radius": "50%" },
      "outgoingBubbles": { "background": "#dbf9ed", "color": "#14372c" }
    },
    "states": {
      "conversations": {
        "hover": { "background": "var(--card2)" },
        "selected": { "background": "var(--acc-soft)" }
      },
      "outgoingBubbles": { "dark": { "background": "#204437", "color": "#f7fffc" } }
    },
    "interactions": { "messageDoubleClick": "reply", "messageMeta": "inside", "composer": "inline" },
    "motion": { "enabled": true, "duration": 180, "easing": "ease-out", "enter": "fade", "hover": false, "press": true },
    "surfaceMotion": { "chatViewport": { "enter": { "effect": "fromRight", "duration": 190, "easing": "ease-out", "delay": 0, "amount": 14 } } },
    "icons": { "menu": "M3 6H21M3 12H21M3 18H21" },
    "defaultLayout": "wide",
    "layouts": [{
      "id": "wide", "name": "宽会话栏",
      "nodes": { "conversations": { "style": { "width": "340px", "flex-basis": "340px" }, "compactStyle": { "width": "84vw", "flex-basis": "auto" } } }
    }]
  }
}
```

## 原生交互

| interactions 字段 | 可选值 | 行为 |
| --- | --- | --- |
| navigation | drawer / rail | 聊天页折叠导航或使用原导航栏。抽屉按钮位于搜索区，请保留该区域 |
| composer | inline / stacked | 单行输入、按需展开工具，或常驻工具栏 |
| messageMeta | inside / above | 群昵称和时间放在气泡内，或上方。撤回、文件和文章保留原布局 |
| messageDoubleClick | reply / select / default | 双击普通气泡引用、多选或沿用默认操作。跳过链接、媒体控件、代码和引用 |
| chatHeaderClick | details / search / default | 标题打开群资料、历史搜索或保留默认行为。依赖对应业务模块 |
| searchShortcut | ctrl+k / default | 快速聚焦当前可见的会话搜索框 |
| focusOnChat | true / false | 在打开会话时将焦点放到输入框 |
| showChatSearch | true / false | 标题栏增加聊天记录搜索按钮 |
| ripple | true / false | 点击按钮或会话时从指针位置产生波纹 |

## 外观、布局与动画

- `palette` 和 `darkPalette` 使用十六进制色值。后者在深色模式覆盖前者。通过 `var(--acc)` 等变量引用。将组件专用变量放在 workspace 样式下并用 `--yh-` 前缀。
- `surfaces` 覆盖 105 个语义目标。全部名称与宿主选择器在 `src/ui-system/surfaces.ts`，可独立使用的类型在 `src/ui-system/sdk.d.ts`。支持的 CSS 属性以 `schema.ts` 的 CSS_KEYS 为准。禁止任意全局选择器、远程图片和脚本注入。
- `states` 按 dark、compact（≤760px）、hover、focus、selected、press、disabled 顺序叠加，具体节点样式优先。selected 匹配宿主控件自身的选中、展开、按下等标记。选中行内的文字与未读数字分别用 selectedConversationText 和 selectedBadges。
- `icons` 使用原生 Icon 名称作为键，值是 24×24 画布内的单条 SVG path 数据，不含 SVG 标签。支持最多 128 个图标，每条最多 4096 字符。未指定的图标继续沿用宿主图形。
- `surfaceMotion` 支持 enter、hover、press、focus。每项设置 effect、duration、delay、easing 和 amount。时长 0–1000 ms，延时 0–500 ms，幅度 0–40，位移按像素、缩放和亮度按百分比计算。全局 motion.duration 上限 500 ms。系统减少动态效果时关闭波纹，入场简化为淡入。长列表优先给 chatViewport 设入场，避免滚动再挂载时反复播放。
- `layouts` 支持最多 16 套预设。节点可设 parent、style、compactStyle、motion，可使用 Flex、Grid 或分组。每套预设应完整声明需要覆盖的约束。固定区域不可移出工作区，循环父子关系会被拒绝。可视化编辑器中编辑的是同一套原生 Vue 控件。
- 组件脚本仍在隔离环境执行。自定义交互由宿主实现，设计包只能选择支持的动作。不会替换登录、锁屏、原生安装程序和系统托盘。

## 本地回归

安装依赖后运行 npm run typecheck、npm run test:ui-system-core 和 npm run build。提供 Playwright 与 Chromium 后运行 npm run test:ui-design 和 node scripts/test-ui-bluebay.mjs。可使用环境变量 PLAYWRIGHT_MODULE 和 CHROMIUM_EXECUTABLE 指定浏览器工具路径。端口验证运行 npm run test:sidecar-port 及 node scripts/test-port-release.mjs。

## Windows 1.0.66

interactions.desktopControls 为可选布尔值，默认关闭。与 navigation=drawer 一起启用时，所有栏目使用抽屉，聊天以外的页面由顶部菜单打开导航。聊天搜索获得焦点或存在关键词时，菜单变为返回按钮，点击返回或按 Esc 可清空搜索。设置页采用滑动开关，动画受 motion.enabled 及系统减少动态效果设置控制。旧版客户端不识别该字段，需要先升级再导入。

## Windows 1.0.69 动画配置

design.motion.enabled 统一控制主题动画。design.surfaceMotion 适用于通用控件。design.tracks 用于图标、状态变化、页面切换、波纹及新消息等细节，键名见 src/ui-system/tracks.ts。TG-Desktop.yh-ui.json 是可编辑的完整示例。更改 JSON 后重新导入设计。

每个轨道有 duration（0 至 1000 毫秒）和 easing（标准缓动名称或 cubic-bezier）。将 duration 设为 0 可跳过对应轨道。某些控件仍有宿主默认行为。frames 可包含 2 至 8 个等间隔关键帧。hover、press、selected、disabled、focus 为可选的单帧状态。位置 x 和 y 以像素为单位，范围 ±60。scale 和 scaleX 范围 0 至 1.5，rotate 以度为单位，范围 ±360，opacity 范围 0 至 1。系统启用减少动态效果时停用细节轨道。

例如要让发出的消息仅从下方滑入，可以替换 design.tracks.outgoing 为

```json
{
  "duration": 210,
  "easing": "cubic-bezier(0.2,0,0,1)",
  "frames": [{"y":12}, {"y":0}]
}
```

incoming、outgoing、ripple 使用事件触发。屏幕切换、头像选中和弹层由控件挂载或状态变化触发。drawer 负责抽屉时长及曲线，menuIcon、menuStroke 和 switchKnob 负责宿主控件的状态过渡。仅允许宿主预定义的目标和数值属性，包内不能添加选择器或脚本来控制主窗口。

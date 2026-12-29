# Windows 1.0.84 使用和验证

在设置 → 高级 UI → 方案管理中导入 examples/ui-designs/TG-Desktop-1.0.84.yh-ui.json。整套设计会生成一个新方案。可以在此切回已保存的方案。主题文件不进安装包。旧客户端不识别新增的样式目标，请先升级。

## 自定义极夜

继续使用 v1。design.interactions.extendedDesktop 控制扩展布局，配合 telegram 色板、inline 输入框、inside 气泡时间与 drawer 导航。design.surfaces 设置常态，design.states 设置选中、按下、悬停、聚焦和窄屏状态。design.surfaceMotion 指定控件动画。design.motion.enabled 可关闭主题动效。按系统减少动画偏好处理。

在 design.surfaces.workspace 修改下列变量。长度保留单位。

| 变量 | 用途 |
| --- | --- |
| --yh-page、--yh-reading、--yh-settings-width | 通用页面、文章、设置内容的最大宽度 |
| --yh-font、--yh-input-size、--yh-message-size | 界面、输入区和消息字号 |
| --yh-gap、--yh-card-radius、--yh-bubble-radius | 设置组间距、卡片和气泡圆角 |
| --yh-bubble-width、--yh-bubble-limit | 消息区相对宽度和像素上限 |
| --yh-photo、--yh-media-inset、--yh-pattern | 图片宽度、媒体留白与背景网点间距 |
| --yh-tools-width、--yh-tool-size | 悬浮附件栏宽度和工具最小列宽 |

三种布局分别使用 310、268、390 像素初始会话宽度。修改 layouts 中 conversations 的 --yh-side-default 时请使用不带单位的数字。每个预设会记住拖动结果。窄屏自动切换抽屉。

## Murexide

设置 → 插件和插件市场共用一个导入控件。主窗口调用已有的 pick_ui_file，系统对话框沿用 UI 文件筛选名称，支持 ZIP。超过 8 MiB 或原生调用失败时用备用文件选择。插件包与解压总量均受 32 MiB 限制。根目录需要 manifest.json。选择同名文件可重新导入，安装和替换仍需要权限确认。

## 回归测试

使用 npm ci 安装依赖，运行 npm run typecheck、npm run build 和 node scripts/build-server-bundle.mjs。Windows 原生构建流程见 scripts/package-windows-local.sh。在线安装包的桌面壳、WebView2Loader 和 WebView2 引导程序可沿用原版 1.0.83 对应文件。开发时可使用以下命令，Playwright 与 Chromium 路径按环境设置。

```bash
export YH_TEST_THEME=examples/ui-designs/TG-Desktop-1.0.84.yh-ui.json
node --import tsx scripts/check-ui-package.mts
node --import tsx scripts/test-windows81.mts
node scripts/test-tg77.mjs
node scripts/test-tg84.mjs
node scripts/test-murexide-import.mjs
```

浏览器用例在隔离的测试页面运行。下载流和 Windows 对话框返回值为模拟数据，插件 ZIP 解析、Lua 验证和 IndexedDB 写入使用项目实现。原生窗口、系统通知、真实帐号和在线通话需在 Windows 环境另行核验。

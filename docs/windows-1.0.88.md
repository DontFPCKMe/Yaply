# Windows 1.0.88

基于 Windows 1.0.87 和随源码提供的 TG Desktop 1.0.85。先升级客户端，再从高级 UI 导入 TG-Desktop-1.0.88.yh-ui.json。保持原设计 ID，安装包不内置主题。支持通话的会话可在附件工具栏分别选择语音通话或视频通话。TG 群头像使用 CSS sticky，滚动时仅按消息行位置判断是否显示连续消息头像。

聊天输入区点击展开图标，非 TG 的内联布局可在输入工具中找到。全屏复用原输入框，Enter 换行，Ctrl+Enter 发送，Esc 收起（先关补全菜单）。普通输入模式仍用 Shift+Enter 换行。单栏设置在 760px 及以下使用搜索框左侧的分类菜单。

Markdown 源文、实时写作代码块和全屏 Markdown 共用按行着色。使用现有 Shiki 语言包，保留未变化行，跨行语法状态变化时向后重算。未知语言为纯文本。单行达到 4096 字符时限制词法分析。缩进沿用用户设置，支持括号间换行、Python 冒号、空配对删除、选区包裹和近 4000 字符的标识符提示。补全是词法建议，不进行类型推断。

## 验证

npm ci 后运行 npm run typecheck、npm run build、node scripts/build-server-bundle.mjs、node scripts/test-port-release.mjs、npm run test:editor 和 node --import tsx scripts/check-ui-package.mts。设置 PLAYWRIGHT_MODULE 与 CHROMIUM_EXECUTABLE 后分别运行 scripts/test-ui-88.mjs、scripts/test-ui-editor-rebuild.mjs、scripts/test-ui-chat-scroll.mjs。测试使用离线页面和模拟通话。长文测试涉及 88904 字符，8 次 End 加输入的自动化操作在同时构建时中位数为 141ms，最高 247ms，包含自动化和按键开销，不能视为单帧耗时。

原生构建见 scripts/package-windows-local.sh。本次在线包复用 1.0.87 安装包的 Tauri 壳、WebView2Loader、微软引导程序，重新构建前端、服务包与 NSIS 安装程序。壳内文件版本可能为旧值。安装时可能需联网下载 Node 和 WebView2。尚未在 Windows 实机安装或使用真实账户通话。

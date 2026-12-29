# Windows 1.0.91

基于 1.0.90。群资料与个人资料使用同一套居中双栏布局。窗口宽度不超过 710 像素时改成单栏。用户页把主要操作移到头像附近，刷新时同时更新板块和表情目录，异步拉黑结果只写回原用户。群聊提醒只有一个开关，本机隐藏会话移到聊天设置并增加确认。点击群资料右上角的更多按钮可访问搜索、标签和刷新等工具。

## V1 UI 包

在界面设置中导入 examples/ui-designs/Ink-Jade-1.0.91.yh-ui.json。宽度达到 900 像素后，墨玉将两种资料窗口的身份栏移到右侧。宽度在 711 至 899 像素时身份栏在左，窄窗口在上。示例包随源码提供，安装包不内置。新能力限定在登录后且未锁定的客户端界面，Windows 原生菜单、系统通知、登录和锁屏不受这些规则控制。开发说明见 ui-sdk/Parts.md。

## 本地复测

运行 npm ci、npm run typecheck、npm run test:ui-package、npm run build。运行 node scripts/build-server-bundle.mjs 后再运行 node scripts/test-port-release.mjs。浏览器测试使用 PLAYWRIGHT_MODULE 指向 Playwright 的 index.mjs，CHROMIUM_EXECUTABLE 指向 Chromium。

- node scripts/test-ui-group-panels.mjs
- node scripts/test-ui-features.mjs
- node scripts/test-profile-design.mjs

在线包从 1.0.90 安装程序沿用原生启动器、WebView2Loader 和引导组件，重新打包前端与后台服务，启动器文件属性可能是原版本。原生全量编译流程见 scripts/package-windows-local.sh。浏览器测试使用模拟账号，未在 Windows 实机连接真实账号验证。

# Windows 1.0.90

基于 1.0.89 Windows 完整源码。群设置采用群信息、聊天设置、消息通知和按权限显示的群管理分组。点击头像预览条进入成员目录，右击预览成员保留个人操作。群成员列表单击资料、双击私聊、点击 ID 复制，右键或悬浮更多打开共用菜单。紧凑与标准行高为 56 和 64 像素。已加载数据优先过滤，190 毫秒后查询服务端，回车立即查询。管理员和禁言筛选使用已加载页，继续向下滚动追加分页。群卡片和社区分享使用统一 share 图标。

聊天视频查看器使用独立控制栏，CC 可切换离线字幕，旁边的菜单可选来源。首次使用离线字幕会下载语音包。可导入 SRT 和 VTT、导出当前已识别的 VTT。已生成分段仅保存在当前播放会话。应用内小窗、全屏和普通模式共用同一播放器。系统画中画需要 WebView2 支持。

V1 编辑入口包括 group-settings、group-members、MediaViewer、VideoPlayer、VideoControlBar、VideoProgressBar、VideoSubtitleOverlay、VideoSubtitleSettings、VideoMiniPlayer、VideoZoomController 和 MediaViewerMotion。各组件使用现有样式编辑器支持的属性。

## 复测

在项目根目录运行以下命令。浏览器测试需要 Playwright，环境变量 PLAYWRIGHT_MODULE 指向其 index.mjs，CHROMIUM_EXECUTABLE 指向可执行浏览器。

    npm ci
    npm run typecheck
    node scripts/test-ui-group-panels.mjs
    node scripts/test-ui-share-cards.mjs
    node scripts/test-video-viewer.mjs
    node scripts/test-captions.mts
    node scripts/build-server-bundle.mjs
    node scripts/test-port-release.mjs
    npm run build

完整原生编译流程见 scripts/package-windows-local.sh。本次在线版复用 1.0.89 的 Windows 启动器、WebView2Loader 和引导组件，重新构建前端、后台服务和 NSIS 程序。首次安装按需下载并校验 Node 运行时。启动器文件属性可能显示旧版本。测试使用 Chromium 和模拟账号数据，未在 Windows 实机或真实群执行管理操作。

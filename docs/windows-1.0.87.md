# Windows 1.0.87 社区与消息滚动

基于 1.0.86。默认双栏，社区可用宽度不超过 740px 时使用单栏。拖动左侧分隔线或聚焦后按左右键调整宽度。打开普通文章保留导航，宽度达到 1180px 可从文章标题栏开启三栏。Esc 退出专注阅读或返回列表。排序和搜索仅处理已加载的文章，置顶仍使用服务端接口。

## V1 配置

examples/ui-designs/Community-1.0.87.yh-ui.json 是可选示例。通过现有 design.surfaces 修改界面。CommunityPage 上的 --yh-tab-ms 与 --yh-community-ease 控制分类过渡。CommunityColumns 设置 --yh-board-width 和 --yh-three-min（纯数字，最小 1040）。CommunityMotion 中 --yh-focus-ms 使用数值毫秒，--yh-open-ms 和 --yh-return-ms 使用 CSS 时间。ArticleReader 使用 --yh-article-width。全部选择器见 src/ui-system/surfaces.ts。示例不内置到安装包。弹窗焦点由原生 dialog 控制。

## 性能和边界

聊天行读取自身可见状态，保留轻量占位，以及引用定位、播放行和操作中的消息。Telegram 群头像先读位置再写位移。社区保留原有 VirtualRows，板块第一页缓存上限 8 个，90 秒内可先显示再联网。切换时取消详情、评论和板块文章请求。Markdown 使用原净化器，缓存最多 8 份解析结果，单份源码与 HTML 共 50 万字符以上不缓存。每帧插入最多 80 个顶层节点。首次解析和净化仍在主线程，超长单块代码或表格可能耗时。无尺寸图片只能预留最小高度。

npm ci 后运行 npm run typecheck、npm run build、node scripts/build-server-bundle.mjs、node scripts/test-port-release.mjs、node scripts/test-community.mjs。安装 Playwright 并设置 CHROMIUM_EXECUTABLE、PLAYWRIGHT_MODULE 后运行 scripts/test-ui-community.mjs、scripts/test-ui-community-extended.mjs 和 scripts/test-ui-chat-scroll.mjs。测试使用离线数据。600 条文字、连续 120 帧、每帧上移 95px，Chromium 无头对照单次 P50/P95 旧版 16.7/22.3ms，新版 16.6/18.3ms，峰值挂载正文均为 24。需在 Windows 设备复测 WebView2、DPI、媒体消息和高刷新率。

完整原生构建见 scripts/package-windows-local.sh。本次在线安装包使用 1.0.86 同版 Tauri 壳、WebView2Loader 和微软引导程序，重新生成前端、服务和 NSIS 安装程序。壳内版本信息可能保留旧值。首次安装需联网获取并校验 Node，已有相同校验值的运行时可复用。未在 Windows 实机安装或登录。

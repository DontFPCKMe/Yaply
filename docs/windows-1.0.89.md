# Windows 1.0.89

以 1.0.88 完整源码为基础，沿用 TG Desktop 1.0.88 主题和通话以外的动效。通话面板把常用操作放在第一排。点击小窗的切换按钮交换主副画面，Alt+M 切换静音。共享设置在浏览器提供数据时显示发送统计。

私聊和群聊共享屏幕时，拥塞控制优先降低发送帧率，保留文字细节。带宽进一步收窄时降低分辨率。极弱网仍请求发送共享帧，摄像头可以让出带宽。恢复时逐级提速。自动 1080p 30 fps 的码率上限约 3.2 Mbps，实际输出由浏览器、内容和链路共同决定。连接中断时无法保证更新画面。

Markdown 预览按内容复用节点和消毒后的结果。头像定位减少逐行读取布局。Chromium 双栏文章中修改首个标题，1000 个标题复用 999 个。4 次预览完成时间中位数从 926 ms 降至 248 ms，包含预览等待时间。

MX 的 network 权限保持有效。Windows 本地服务支持经认证的标准端口公网 HTTPS 请求，限制地址、请求头、大小和超时，拒绝重定向。谁在线插件由第三方提供，会向 xiao2x.top 发送用户资料和在线状态。测试使用原插件、模拟账号及模拟远端响应。

## 复测

运行 npm ci、npm run typecheck、node scripts/build-server-bundle.mjs、node scripts/test-port-release.mjs、npm run build。运行 node scripts/test-call-network.mjs 验证弱网策略。设置 PLAYWRIGHT_MODULE 和 CHROMIUM_EXECUTABLE 后运行以下命令，最后一项需另行提供插件。
    
    node scripts/test-ui-private-calls.mjs
    node scripts/test-ui-88.mjs
    node scripts/test-ui-chat-scroll.mjs
    node scripts/test-ui-editor-rebuild.mjs
    node scripts/test-render89.mjs
    node scripts/test-mx-online.mjs /path/to/online_status-2026122316.zip

完整原生构建参见 scripts/package-windows-local.sh。本次在线安装包沿用 1.0.88 的 Windows 原生启动程序及 WebView2 引导组件，重新构建前端、服务和 NSIS 安装程序。原生启动程序文件属性可能仍显示旧版本。尚未在 Windows 桌面安装实测。

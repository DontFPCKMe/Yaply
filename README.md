# Yaply

Windows x64 第三方云湖客户端，基于云湖牢大版 1.0.93。

[下载安装包和主题](https://github.com/DontFPCKMe/Yaply/releases) · [更新记录](https://github.com/DontFPCKMe/Yaply/commits/main/) · [第三方声明](THIRD_PARTY_NOTICES.md)

## 功能一览

| 分类 | 可以做什么 |
| --- | --- |
| 账号与安全 | 邮箱、手机号或 Token 登录，注册账号，切换已保存账号，编辑资料，查看在线设备，设置自动锁定 |
| 聊天与消息 | 私聊、群聊，置顶会话，搜索消息，引用回复，多选转发，查看编辑记录 |
| 输入与编辑 | 编写和预览 Markdown，使用自动补全、快捷回复和自定义表情包，发送前编辑图片 |
| 联系人与群组 | 管理通讯录，处理好友申请，创建群聊，管理群成员和群机器人 |
| 通话与共享 | 语音及视频通话，加入群语音房间，共享屏幕和电脑音频，试录麦克风、预览摄像头 |
| 文件传输 | 分块传输大文件，暂停和恢复传输，查看任务进度，自定义下载目录 |
| 板块与湖畔 | 浏览板块，撰写文章，搜索湖畔卡片，保存草稿、发布、更新或撤下内容 |
| 机器人与 AI | 管理机器人，接入自己的 AI 服务，配置人设，按会话授权生成回复草稿或自动回复 |
| 界面与主题 | 跟随系统切换深浅色，导入 TG 主题，更换背景和字体，用可视化编辑器调整布局和动效 |
| 桌面与通知 | 接收 Windows 通知，隐藏到系统托盘，使用独立聊天窗口和通话浮窗 |
| 插件与诊断 | 浏览插件市场，管理插件，查看连接状态、事件和运行日志 |

## 使用提示

- **安装**：在 Releases 下载 `Yaply-Windows-x64-Setup.exe`。安装程序未签名，可用同一版本的 `SHA256SUMS.txt` 校验文件。
- **主题**：在「账号与配置 → UI 设置 → 方案管理」导入[配套 JSON](examples/ui-designs/Yaply-TG-1.0.93.yh-ui.json)。按 `Ctrl+Alt+Shift+R` 停用自定义方案。
- **退出**：隐藏到托盘后仍会接收消息。选择托盘菜单「退出」才会停止本地服务、释放端口 8902 并停止用户 Bot。

## 开发

[维护指南](AGENTS.md) · [用户 Bot](docs/userbot.md) · [界面接口](docs/Tide-UI.md) · [插件开发](docs/plugin-development.md) · [数据存储](docs/data-storage.md)

<details>
<summary>从源码构建 Windows 安装包</summary>

在项目根目录使用 Node 24。先检查并构建前端和本地服务：

```sh
npm ci
npm run typecheck
node --import tsx scripts/validate-ui-file.mts examples/ui-designs/Yaply-TG-1.0.93.yh-ui.json
npm run build
npm run test:sidecar-port
```

Windows x64 完整原生构建需要 Rust stable、Visual Studio C++ 构建工具、Windows SDK 及 WebView2。先构建前端与服务，再在 PowerShell 执行以下命令。

```powershell
node scripts/fetch-windows-node.mjs
node scripts/verify-windows-assets.mjs --runtime-only src-tauri/resources
if (Test-Path src-tauri/resources/dist) { Remove-Item src-tauri/resources/dist -Recurse -Force }
Copy-Item dist src-tauri/resources/dist -Recurse
npx tauri build --target x86_64-pc-windows-msvc --bundles nsis
```

安装包目录：`src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/`。内置 Node 版本由 `scripts/windows-runtime.json` 锁定，独立于构建环境。

</details>

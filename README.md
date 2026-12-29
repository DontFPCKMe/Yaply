# Yaply

<img src="public/A.svg" width="80" alt="Yaply" />

Yaply 是基于云湖牢大版 1.0.93 维护的第三方云湖桌面客户端，使用 Vue、TypeScript、Tauri 2 与本地 Node 服务。非云湖或 Telegram 官方产品，当前构建目标为 Windows x64。

## 下载与使用

从 GitHub **Actions → Build Yaply Windows x64** 打开一次成功运行，在 Artifacts 下载压缩包，解压后运行 NSIS 安装程序。构建未配置代码签名，请确认来源。Actions 产物保留 14 天。[Releases](https://github.com/DontFPCKMe/Yaply/releases) 自动提供安装程序、主题及 SHA256SUMS.txt。main 构建发布为预发布版，推送 v 开头的标签发布正式版；PR 不发布。

支持邮箱、手机号和 Token 登录。要启用 TG 外观，在「账号与配置 → UI 设置 → 方案管理」导入 [Yaply 主题](examples/ui-designs/Yaply-TG-1.0.93.yh-ui.json) 并应用。选择「跟随系统」启用自动明暗切换。按 Ctrl+Alt+Shift+R 可停用自定义方案。

关闭到托盘时服务仍在运行。要释放首选端口 8902，请选择托盘菜单「退出」。运行端口测试前也需退出客户端。

## 本地构建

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

## 开发资料

[维护指南](AGENTS.md) · [界面目标表](docs/Tide-UI.md) · [插件](docs/plugin-development.md) · [数据存储](docs/data-storage.md) · [第三方声明](THIRD_PARTY_NOTICES.md)

历史文档中的旧名称仅供追溯。分发前请核对上游许可与第三方依赖声明。

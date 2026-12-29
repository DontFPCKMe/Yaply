# Yaply 维护指南

适用于整个仓库。先读 README，运行 `git status --short`，保留他人的本地修改。禁止强推、覆盖远端历史或提交个人登录数据。

## 代码入口与约束

- 登录：`src/components/Login.vue`、`PhoneAccountForm.vue`、`SavedAccounts.vue`。保留短信验证、注册、账号切换及嵌入模式。未登录时不能依赖导入主题。
- 配色：`src/plugins/ui.ts` 处理系统与手动模式。新增 UI 目标同步更新 `src/ui-system/surfaces.ts`、`docs/Tide-UI.md` 和示例主题，保留样式白名单。检查浅色、深色、窄窗和减少动效模式。
- 图标源文件 `public/A.svg`，更新时同步生成 `src-tauri/icons/` 的应用、安装程序和托盘图。不要因品牌更名改变应用标识、存储键或用户数据路径。
- 生命周期：`src-tauri/src/main.rs` 管理自有子进程，`server.ts` 管理监听和传输。退出时先停止补拉，再关闭管道，超时只回收自己的进程。隐藏托盘、关闭浮窗不等于退出。禁止按端口杀进程。
- 以 `.github/workflows/windows.yml` 为原生构建入口。不可跳过 Windows Node 大小、架构和哈希验证。升版核对 npm、Cargo、Tauri 配置、锁文件、主题及工作流路径。

## 验收与提交

1. 按 README 运行类型检查、主题校验、生产构建和端口测试。湖畔修改另跑 `npm run test:lakeside`。CI 不使用真实账号和私人证书。
2. Windows 实机检查冷启动、登录方式切换、明暗切换、托盘隐藏、退出及快速重启。退出后用 `Get-NetTCPConnection -LocalPort 8902 -State Listen -ErrorAction SilentlyContinue` 检查监听，并核对进程归属。
3. 删除文件前检查 `git grep`、动态加载、测试与打包配置。保留迁移、许可证和依赖锁。提交前检查 `git diff --cached --stat`。
4. 每次修复后用代码块说明修改、测试结果和未验证项。前端构建成功不表示 Windows 安装包验收通过。

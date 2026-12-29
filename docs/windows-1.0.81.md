# Windows 1.0.81

基于 1.0.80。安装包使用原版桌面壳、WebView2 引导程序和已校验的 Node 运行时，重新构建前端、后台服务和 NSIS。快速打包使用 NSIS 的 -DFASTBUILD，默认脚本保留 LZMA。

## UI 方案

沿用 V1。方案根字段 compactWidth、mediumWidth 默认分别是 760、1200，单位为 CSS 像素，必须为递增的整数且处于 320 至 3840 范围。基础 style 在各宽度均生效。宽度不超过第一个断点叠加 compactStyle，超过第一个且不超过第二个叠加 mediumStyle。编辑器中支持批量清除当前档覆盖、撤销和重做。

## 插件

对照 https://github.com/murexide-project/Murexide/commit/a843625875a48bbda5eecf3ab46c0ec52392685a 适配 versionCode 4。设置中的插件页与插件市场均可导入。按 Windows 页面切换和可见性映射生命周期。记录每个插件最近 80 次宿主调用的事件、函数名、时间及结果，不记录参数。Paste 和 ReadClipboard 需要 clipboard 或 all，限前台点击回调并逐次确认。Android Activity 只映射已有页面，系统重启接口不可用。

## 验证

运行 npm ci、npm run typecheck、npm run build、node scripts/build-server-bundle.mjs。
运行 node --import tsx --test scripts/test-windows81.mts、npm run test:chat、npm run test:recall、npm run test:settings、npm run test:ui-system-core 和 node scripts/test-port-release.mjs。

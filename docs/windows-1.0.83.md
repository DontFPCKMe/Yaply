# Windows 1.0.83

## 语音识别

在视频查看器下方打开“显示字幕”，或右键语音消息选择“语音转文字”。首次使用下载并校验中文模型和浏览器识别引擎，完成后在本机运行。安装包和源码包均不含语音二进制资源。下载不便时将 YH-Chinese-Speech-0.22.zip 解压到安装目录，确保 speech 目录与 yunhulaoda-desktop.exe 同级。音频不会自动转发给云端，只有手动选择云端源并开启视频字幕后才会发送分段音频。语音消息仅使用离线识别。
 
模型来自 https://alphacephei.com/vosk/models/vosk-model-small-cn-0.22.zip，识别运行时来自 vosk-browser 0.0.8 的 dist/vosk.js，均使用 Apache-2.0 许可。校验值在 speech-assets.ts。识别结果受口音、环境噪声、分段影响，普通话以外的语言可在视频字幕设置里选用其他来源。硅基流动预设需要用户自己的 Key，平台可能收费。

## 托盘

设置 → 常规 → 系统托盘，分别启用关闭隐藏或最小化隐藏。进入托盘会卸载界面和非收信插件，结束通话、取消转写、停止机器人和分块任务，保留收信与锁屏需要的 WebView 和 Node 运行环境，保留正在编辑的社区草稿状态。恢复后分块任务可能需要手动继续。启用最小化锁定时，原有安全策略会清除会话凭据并重新加载锁屏页，解锁前不保证继续收信。右键选择退出才完全停止服务并释放 8902。

## Markdown

草稿保留图片说明。发帖、改帖和 Markdown 消息发送、修改时，还原预览代理地址并转换云湖图片链接。快捷键支持重复加粗取消、Ctrl+F 聚焦、Enter 查找下一处、Esc 关闭工具并回到正文。

## 构建与回归

npm ci 后运行 npm run typecheck、npm run build 和 node scripts/build-server-bundle.mjs。原生壳未改动，本次复用上版桌面壳和 WebView2 引导程序。使用 scripts/package-windows-local.sh 的 ONLINE 分支及 LZMA 压缩。首次安装需联网获取 Node，匹配本机已安装的版本时复用并校验。

测试包括 npm run test:chat、node --import tsx --test scripts/test-markdown-wire.mts scripts/test-captions.mts、node scripts/test-port-release.mjs。浏览器脚本需要 Playwright 及 Chromium。运行 scripts/test-offline-speech.mjs 时提供 TEST_WAV 及 TEST_VIDEO 中文语音样本路径，预先在 127.0.0.1:5188 启动 sidecar 并把离线包解压至 YH_ROOT。

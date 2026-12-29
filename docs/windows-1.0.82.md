# Windows 1.0.82 视频与字幕

单击封面进入查看器，左上角可行内播放。行内播放器右上角可迁移播放进度至查看器。字幕在查看器下方开启。系统画中画不包含页面字幕层。

- 本机 STT 需要用户运行兼容服务。示例地址为 http://127.0.0.1:8000/v1/audio/transcriptions，可改端口和路径。
- 自定义 STT 使用 OpenAI 兼容 multipart 请求，填写完整转写地址、模型和可选密钥。密钥只在查看器内暂存，切换来源、改地址或关闭查看器后清除。地址和显示偏好在本机保存。关闭字幕前可能已经发送当前段及两段预读音频。无默认云服务。
- verbose_json 使用相对秒数 segments，json 使用 text。后者按片段显示，不提供逐字时间戳。时间偏移为正时延后显示。识别耗时超过预读缓冲时，视频自动等待。仅支持浏览器可解码、可读取的音轨。
- SRT/VTT 使用 UTF-8，最多 5 MB，不上传。

执行 npm ci、npm run typecheck、npm run build、node scripts/build-server-bundle.mjs，随后沿用 scripts/package-windows-local.sh。此次使用 1.0.81 未改动的桌面壳、WebView2 组件与校验通过的 Node，NSIS 采用 FASTBUILD。原生壳文件版本仍为 1.0.81。

测试命令为 node --import tsx --test scripts/test-captions.mts、node scripts/test-port-release.mjs。另可配置 PLAYWRIGHT_MODULE 和 CHROMIUM_EXECUTABLE 运行 node scripts/test-video-viewer.mjs。

# 湖畔 · Windows 1.0.93

首次升级后，侧栏会在板块旁增加湖畔入口。可在「更多功能」取消常驻或重新添加。页面路径为 `/lakeside`。页面宽度小于 720 像素时，列表和详情分开显示。

## 操作与接口

实现以云湖 Android 1.6.41 Beta 接入指南为依据。使用账号会话经客户端 API 代理发送 POST 请求，服务端以业务码 1 表示成功。下表路径的公共前缀为 `/v1/lakeside/`。

| 方法 | 页面动作 | 分页或提交规则 |
| --- | --- | --- |
| list | 推荐、群聊、社区、产品，按关键词搜索、隐藏社区 | tab 取 0 到 3，每页 20 条，切换条件重置游标，重复游标终止 |
| detail | 选择卡片，读取详情后编辑 | 使用外层卡片 ID，原内容跳转使用来源 ID |
| mine | 我的发布、草稿箱 | tab 分别为 1、2，每页 50 条，切换后重新获取 |
| owned-groups | 推荐群聊、关联产品交流群 | 每页 20 条，取 chatId |
| save-draft | 新建或更新草稿 | 创建时省略 id，保存后读取返回的 id |
| publish | 发布草稿、更新已发布内容 | 确认后提交，按返回的 id 加载详情 |
| withdraw | 撤下发布 | 确认后提交卡片 id，转到草稿箱查看服务器结果 |
| delete-draft | 删除草稿 | 仅在草稿箱中提供，确认后提交卡片 id |

板块和文章通过 `/v1/community/ba/following-ba-list` 和 `/v1/community/posts/my-post-list` 选取。产品支持图标、横幅和多张截图，通过现有七牛上传链路使用专属对象键前缀。未完成的编辑仅在同账号当前窗口中暂存，退出前请先保存草稿。写入超时后先核对云端记录，再决定是否恢复编辑。发布、审核和下架结果以服务端为准。

## UI 接口

默认外观沿用应用主题。完整 TG 方案位于 `examples/ui-designs/TG-Desktop-Lakeside-1.0.93.yh-ui.json`，在 UI 设置的「方案管理」导入。该包延续原 TG Desktop 极夜的全局设置，不需要再叠加旧 TG 包。旧客户端不识别本次添加的目标。

| 区域 | design.surfaces、states、surfaceMotion 可用的目标 |
| --- | --- |
| 页面和导航 | LakePage、LakeHeader、LakeSearch、LakeTabs、LakeAction、LakeBody |
| 列表 | LakeFeed、LakeCard、LakeAvatar、LakeTag、LakeTitle、LakeEmpty |
| 详情 | LakeDetail、LakeCover、LakeArticle、LakeAuthor |
| 发布 | LakeEditor、LakePicker、LakeField、LakeToolbar |

在 LakePage 设置 `--yh-lake-accent`、`--yh-lake-speed` 可调整强调色和控件过渡时长。LakeCard 和 LakeTabs 支持 selected。图标键为 lakeside。

## 验证

完成 README 中的前端和服务构建。运行以下检查，界面测试需要 Playwright 和 Chromium。测试使用隔离目录及模拟数据，阻止外部 HTTP 和 WebSocket 请求，不操作真实账号。

```sh
npm run test:lakeside
npm run test:ui-lakeside
node --import tsx scripts/validate-ui-file.mts examples/ui-designs/TG-Desktop-Lakeside-1.0.93.yh-ui.json
node scripts/test-sidecar-port.mjs
```

真实账号下仍需验证服务器返回字段、群聊推荐资格、素材上传及审核规则。Windows 实机需验证安装、托盘退出和再次启动。

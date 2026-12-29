# v1 组件包与原生控件

Windows 1.0.80 统一使用 yh-ui-component，version 固定为 1。HTML 入口 entry、设计 design 和原生规则可共存。仅提供设计或原生规则时可以省略 entry。整套设计导入为新方案，单独规则加入当前方案。已有用户首次正常启动时会尝试合并旧的本机规则，写入成功后移除旧记录，不继承旧授权。外部文件仅支持 v1。

参见 yh-ui-component.schema.json 和 src/ui-system/sdk.d.ts 的 ComponentManifest。运行 node --import tsx scripts/check-ui-package.mts --write 刷新 Schema。结构校验后，宿主还会校验资源、引用、权限及布局。

## 多轨动画和输入框行数

在可视化编辑器的组件库内编辑 Motion 示例，选择 animations → focusPair。每条轨道的 target 指向一个已挂载的原生控件，animation 引用单个动画，at 为相对组起点的毫秒数（0 至 10000）。同一组最多 16 轨，目标和通道组合不能重复。组内轨道共用播放控制。输入框聚焦时，示例依次点亮输入区和发送按钮。组件条目 composer-text 的 autoGrow.minRows、maxRows 取 1 至 30 的整数，下限不能高于上限。删除 autoGrow 即可恢复宿主尺寸规则。

## 包和授权

导入单个 JSON 或仅含一个 manifest.json 的 ZIP。ZIP 的 resources 将资源 ID 映射到相对 manifest 的文件路径，支持 PNG、JPEG、GIF、WebP、WOFF 和 WOFF2。JSON 使用带 MIME 的 base64 数据。字体名为 yh- 加资源 ID。图标为 icons 内的路径数据，不接收任意 SVG 标记。导入文件限制 8 MiB，ZIP 解压上限 16 MiB，每个包的原生规则序列化后最多 350 万字符。

每个方案最多 30 个包。先导入父包，子包用 extends 指向其 ID。按 priority 从小到大合并，同一节内同名键由后者整项覆盖。继承时先合并父包。相同 ID 再次导入会替换原包。组件的 template 引用另一组件，动画的 extends 引用 physics 或 animations。预览不写入磁盘。业务授权与包内容和原生规则组合顺序绑定，修改后需重新检查授权，建议只组合可信来源。声明 permissions 后仍需在 UI 设置勾选，且需真实交互。不要给不熟悉的包授权。发送、复制、撤回及会话置顶和免打扰另需确认。

## 节点与响应式

组件键默认为目标名，可以显式填写 target 以多次命中同一目标。可用节点包括 workspace、navigation、chat-page、conversations、chat-main、chat-header、messages、composer、composer-frame、composer-text、composer-toolbar、send-button 和 conversation。消息行使用 message，局部样式可用 bubble、avatar、nickname、time、tags、quote、attachment、image、video、audio、html、markdown、a2ui、body、meta、status。局部样式目标的交互请绑定在 message 上。只有原生 UiNode 中允许移动的节点可指定 parent。分组需以 group: 开头并声明 group 为 true 和 parent。样式用 camelCase，长度写单位。split 可指定 axis、min、max、snap、reverse，双击分隔条切换尺寸，拖动或方向键调整。断点 responsive 使用 minWidth 和 maxWidth，后匹配者覆盖同名组件。

表达式使用前缀数组。例如 ["if",["get","message.isSelf"],"#2255aa","#223344"]。可用 token.*、state.*、local.*、condition.*、binding.*、palette.*、color.*、app.*、composer.* 和 message.*。条件和计算项按声明顺序求值。消息分组字段为 isFirst、isMiddle、isLast、isSingle，另有 samePrevious、sameNext、previousGap、nextGap。groupInterval 单位为毫秒。颜色用 color.名称.primary、color.名称.onPrimary 等角色，或 primary40 等色阶。无法读取头像像素时回退 seed。系统强调色直接使用 AccentColor，派生色板按种子生成。

## 动作与动画

gestures 和 transitions 使用 target、event、when、action 或 animation。快捷键示例为 Ctrl+Enter。滑动速度按像素每毫秒计算。动作列表按序执行，使用 when、delay 或 cancel。state.set 和 state.toggle 的 key 默认全局，以 local. 开头则仅作用当前节点。示例包绑定右滑回复、长按多选、双击标题栏切换输入区边距。动画支持关键帧、弹簧、衰减、组合、暂停、恢复、反向和停止。共享元素使用来源与目标的边界矩形。动画统计为已完成次数、在播节点数和平均播放耗时，不表示实际帧率。

## 1.0.80 运行时与编辑器

导入 Motion 示例包后，默认聊天输入区的发送图标会播放纸飞机动画。按下会话条目时轻微缩小，松开时回弹。真正收到的新消息按三帧曲线进入。该包不申请业务权限。进入「UI 设置 → 打开可视化编辑器 → 组件库 → 编辑」，在左侧选择 animations，再选择 arrival 试用时间轴。

### 动画与手势

- offsets 与 frames 一一对应，从 0 严格递增至 1，至少两帧，最多 60 帧。省略后均匀分布。点击菱形定位，拖动中间帧改变时间。插入会复制选中帧，属性可在帧 JSON 中修改。端点不可移除。
- 选择 tween 或 keyframes 可以拖动贝塞尔控制点。弹簧与衰减显示模拟位移曲线。预览使用单个示例元素，不模拟真实页面尺寸、业务状态和并行时间轴。开启系统减少动态效果时可以手动拖动查看各帧。
- 对沿同一路径前进和返回的弹簧，设相同 channel 与 inheritVelocity 为 true，且保证解析后的帧相同或次序正好相反。运行时按中断时的位置和速度重新采样，固定时长下速度为近似值。动画组可以通过组名暂停、恢复、取消或反向当前播放中的子动画。离屏消息和隐藏窗口暂停播放，手动暂停仍保留。
- 滑动手势在匹配方向、距离、速度、鼠标键、when 和 cancelIf 后，按 priority 降序处理，同优先级内层优先。exclusive 为 true 可阻止同类低优先级规则，consume 额外拦截宿主事件。threshold 是起拖像素，distance 是动作距离。双指缩放时暂停单指手势，取消指针、失焦和卸载时清理进度及捕获。

### 组件状态机与滚动恢复

以下片段可以加入示例包。两个同名顶层节需要合并键。状态以组件实例为单位，会话行之间互不共享。一次事件最多让同一个状态机切换一步。边可以用 when 条件、action 动作或 animation 动画。业务权限校验仍然生效。

```json
{
  "navigation": {"rememberScroll": ["page:ui-settings:body"], "historyLimit": 24},
  "machines": {
    "focusMode": {
      "target": "chat-header",
      "initial": "normal",
      "transitions": [
        {"from": "normal", "to": "accent", "event": "dblclick"},
        {"from": "accent", "to": "normal", "event": "dblclick"}
      ]
    }
  },
  "components": {
    "headerStyle": {
      "target": "chat-header",
      "style": {"backgroundColor": ["if", ["==", ["get", "machine.focusMode"], "accent"], "#3366aa", "transparent"]}
    }
  }
}
```

rememberScroll 只支持已注册的 page:名称:body 容器。仅在内存中保存最多 64 个滚动坐标。页面重新挂载时短暂等待内容撑开，用户主动滚动会停止恢复。聊天历史定位仍由宿主管理。historyLimit 允许 1 至 80。

### 本地 Lottie 矢量图标

组件属性 lottie 引用 lotties 下的名称，可设置 loop。JSON 直接放入矢量对象，ZIP 的 manifest.json 也能用相对文件路径。导入器仅重建形状层 ty=4，支持组合、静态路径、椭圆、圆角矩形、填色、描边、修剪路径、变换及数值关键帧。媒体、外部素材和预合成不支持，未列入模型的属性会被移除。播放器按需加载，最多 32 个活动实例，每个动画最多 24 层、1024×1024 和 30 秒。资源加载失败、缺少原生 SVG 或开启低性能模式时保留原界面。

## 本版边界

仅开放已注册节点。原生窗口框架、任意业务组件替换、多级页面缓存、系统 Mica/Acrylic、全面 GPU 分级、跨任意轨迹的速度继承、所有输入工具和消息类型的独立结构仍未覆盖。模拟宽度和亮暗只影响 原生规则的断点和状态。已读回执依赖宿主数据。删除事件不会等待退出动画结束。Windows 实机、重连和真实账号操作仍待验证。

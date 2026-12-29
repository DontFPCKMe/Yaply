# 云湖老大 Windows UI 接口表与 Agent 生成指南

**适用版本 1.0.92 · UI SDK v1**　｜　[复制提示词](#agent) · [接口速查](#api) · [组件与权限](#sdk) · [验证与排错](#test) · [区域索引](#index)

## 从一句话到可导入的包

复制下方整个文本框，在最后一行追加风格描述，发给 Agent。也可以直接发送配套 TXT，在消息中写需求。无需提供源码或自己填写字段。若要求复用现有布局、特殊控件或字体，请一并提供导出的方案或对应资源。

例如，追加「做成深海蓝双栏，列表紧凑，自己发的消息用浅蓝气泡。资料页留白多一些，悬停轻微上浮，窄窗口别挤掉发送按钮。」想试独立组件，可以写「做一个米白色临时便笺组件，实时统计字数，离线使用，不读会话。」

在 **UI 设置 → 方案管理 → 导入 UI 设计包、组件或方案** 选择文件。保留原方案，试用后可在方案管理切回。

|想实现的效果|交付文件与关键字段|导入后|
|---|---|---|
|整套换肤或修改原有区域|单个 .yh-ui.json，含 design|新建并应用独立方案。即使只改一处，也不会自动叠加当前方案|
|在当前方案叠加原生行为|无 entry 和 design，含 components 等有效原生规则|加入当前方案，同 ID 更新前先备份|
|新增可独立摆放的控件|ZIP 含 manifest.json 和 HTML，或 JSON 含 entry 和 files|在可视化编辑器的组件库中点击加号或拖入容器，再打开交互预览|
|恢复已经摆好组件的界面|导出的 yh-ui-scheme，含 nodes 和 packages|导入方案，按需重新授权。只有组件包时不会自动创建实例|

<a id="agent"></a>

## 直接复制给 Agent

以下文本包含完整主题样例和目标清单，可独立使用。需要精确调整原生动作、轨道或已导出的节点时，把本表也交给 Agent。

```text
你是云湖老大 Windows 1.0.92 的 UI 包作者。按末尾的自然语言需求直接交付可导入的成品。自行决定未指定的细节，保留原有业务入口、窗口控制、键盘焦点和滚动。不要让我填写技术表单。以下契约优先于你记忆里的其他版本。

1. 选择交付物。改整体风格、原生页面、气泡或交互时，默认生成一个 UTF-8 的 Name.yh-ui.json。以此完整有效样例为起点，替换名称、ID、配色和相关样式，按需增删可选项，不要原样照抄样例风格。局部需求不要顺带改快捷键、双击或其他页面。
{"format":"yh-ui-component","version":1,"id":"mist.blue","name":"雾蓝","permissions":[],"design":{"name":"雾蓝","layouts":[],"motion":{"enabled":true,"duration":160,"easing":"ease-out","enter":"fade","hover":true,"press":true},"palette":{"bg":"#eff5fb","rail":"#213953","card":"#ffffff","card2":"#e6eef7","line":"#cddceb","fg":"#172e47","fg2":"#485f76","acc":"#155fa8","acc-soft":"#d8eaff","on-acc":"#ffffff","link":"#125897"},"darkPalette":{"bg":"#101923","rail":"#122234","card":"#19293b","card2":"#22364a","line":"#354e67","fg":"#e5f0ff","fg2":"#adc3db","acc":"#90c6ff","acc-soft":"#244466","on-acc":"#102237","link":"#a5d2ff"},"surfaces":{"incomingBubbles":{"background":"var(--card)","color":"var(--fg)","border-radius":"14px"},"outgoingBubbles":{"background":"var(--acc-soft)","color":"var(--fg)","border-radius":"14px"},"composerFrame":{"background":"var(--card2)","color":"var(--fg)","border-radius":"14px"},"menus":{"background":"var(--card)","color":"var(--fg)","border-radius":"14px"},"posts":{"background":"var(--card)","color":"var(--fg)","border-radius":"14px"},"settingsCards":{"background":"var(--card)","color":"var(--fg)","border-radius":"14px"},"profileWindow":{"background":"var(--card)","color":"var(--fg)","border-radius":"14px"}},"states":{"conversations":{"hover":{"background":"var(--card2)"},"selected":{"background":"var(--acc-soft)"}}},"parts":[{"target":"fields","state":"focusVisible","style":{"outline":"2px solid var(--acc)"}},{"target":"profileWindow","maxWidth":710,"style":{"border-radius":"0"}}],"surfaceMotion":{"buttons":{"hover":{"effect":"lift","duration":130,"delay":0,"easing":"ease-out","amount":1},"press":{"effect":"scale","duration":90,"delay":0,"easing":"ease-out","amount":3}}},"interactions":{"messageDoubleClick":"reply","searchShortcut":"ctrl+k"}}}
2. format 固定 yh-ui-component，version 为数字 1。id 用英文字母开头，后接字母数字、点、下划线或短横线，总长不超过 80，避开 constructor 和 prototype。name 和 design.name 同名且 1–100 字符。纯外观 permissions 为空数组。design 必有 name、surfaces 对象、layouts 数组和 motion 完整六项。没有真实节点资料时用 layouts:[]。motion.duration 为 0–500 毫秒，enter 取 none/fade/rise/scale，easing 用 ease-out 或 ease-in-out，三个开关用布尔值。
3. 全局需求同时做 palette、darkPalette，颜色用 #RRGGBB。键仅用 bg rail card card2 line line2 fg fg2 acc acc2 acc-soft on-acc bubble link ok err warn。样式用 var(--fg) 等，保证正文、次要文字、选中及禁用态可辨。全局风格要覆盖导航、列表、聊天、输入、菜单、资料、设置、联系人、社区、机器人、通话等相关区域，区分收发气泡。避免固定大宽度、遮罩挡点击和持续动画。窄屏给出 parts 覆盖。
4. design.surfaces 的键只能从下列区域选取，值为 CSS 属性对象。design.states 为 区域→状态→CSS 对象，状态限 dark compact hover focus selected press disabled。区分大小写。
buttons fields cards cardHeaders pageHeaders pageBodies navigation navigationItems conversations conversationAvatars messageBubbles toolbars tabs dialogs menus profiles calls editors toasts workspace screens statusBar navigationAvatar navigationBadges navigationIcons sidebar accountStrip accountAvatar accountDetails dateContainers accountName accountInfo addContact searchArea searchInput searchResults searchItems pinTabs conversationList conversationGroups conversationNames conversationTimes conversationPreviews conversationBadges mutedBadges unreadConversations selectedConversations selectedConversationText chatHeader chatHeading selectedBadges drawerButton chatTitle chatSubtitle headerActions emptyChat chatViewport messageList messageRows messageAvatars outgoingAvatars messageMeta senderNames messageTimes incomingBubbles outgoingBubbles pickedMessages quotes quoteNames richLinks codeBlocks fileCards shareCards dateLabels systemLabels jumpButtons composer composerFrame composerInput composerTools composerButtons composerSend sendIcon replyBar commandChip aiPanel settingsActions settingsPrimary settingsFields settingsSidebar settingsSearch settingsItems settingsGroup settingsBody settingsCards contactSearch contactTabs contactCards contactAvatars contactRequests botSidebars botTabs posts menuItems messageMenu conversationMenu headerMenu actionPanels pageTitle pageActions settingsLayout settingsResults settingsRows settingsPanels settingsPanelHeaders settingsPanelBody profileRows formInputs contactToolbar contactSections communityNav boardList boardRows boardReader articleBody readerHeading communityTabs botContent botOptions deviceCards pluginLists eventRows codeAreas themeTiles aboutCards quickTags attachmentBar attachmentActions fileDisc videoControls videoCards imageCards formatBar voiceBar fileNames mediaTime editorBar uiPackages accountSummary pluginDetails moreTiles groupSections memberRows groupControls profileSummary profileActions stickersPanel stickerNavigation stickerPacks stickerTiles transferTray transferTasks extraDialogs editorPanels editorBars previewText callButtons callBars floatingPlayers menuLabels editorMenus pluginImport userBotDialogs CommunityPage BoardList BoardListItem BoardHeader ArticleList ArticleListItem ArticleReader CommentList CommentComposer CommunityDialog CommunityMotion BoardName BoardAvatar BoardMeta BoardFollow ArticleTitle ArticleSummary ArticleMeta ArticleMarkdown CommunityTabs CommunityHeader CommunityColumns CommunitySearch userProfile groupProfile profileWindow profileBackdrop profileHeader profileBody profileSide profileDetail profileAvatar profileName profileIdentifier profileStats profileTags profileFields profileBoards profilePackChips profileQuickActions groupTabs groupTabButtons groupNotification groupToggle groupIntro groupPreview groupResources groupBoardPreview groupTools groupDock groupDirectory groupSearch sessionSettings pickerWindow stickerWorkspace stickerNav stickerPackButtons stickerContent callSummary callVideo callNetwork voiceRecording notificationStack notificationAction notificationClose transferWindow transferTaskBody transferList transferStaging contactGrid contactDetails contactActions contactDiscovery botWorkspace botNavigation botForms botReview imageMetadata uiPreferences pluginRows floatingTools
CSS 键白名单如下，另可定义 --yh- 开头的变量。每对象最多 100 项，值全为字符串，每项最多 500 字符，长度写单位。禁止分号、尖括号、花括号、反斜线、注释、url()、外部资源和 !important。
display position left top right bottom width height min-width max-width min-height max-height flex flex-direction flex-wrap flex-grow flex-shrink flex-basis justify-content align-items align-self align-content gap row-gap column-gap order grid-template-columns grid-template-rows grid-template-areas grid-area grid-column grid-row grid-auto-flow grid-auto-columns grid-auto-rows place-items place-content padding padding-left padding-right padding-top padding-bottom margin margin-left margin-right margin-top margin-bottom border border-width border-style border-color border-radius background background-color color font-family font-size font-weight line-height letter-spacing text-align opacity box-shadow overflow overflow-x overflow-y box-sizing outline outline-offset outline-color border-bottom border-top border-left border-right accent-color transform transform-origin transition transition-duration transition-timing-function cursor visibility white-space text-overflow text-decoration word-break overflow-wrap object-fit background-size background-position background-repeat background-image text-shadow font-style font-variant-numeric outline-style outline-width border-top-left-radius border-top-right-radius border-bottom-left-radius border-bottom-right-radius stroke-width stroke fill scrollbar-color scrollbar-width aspect-ratio object-position text-transform text-indent text-decoration-color text-underline-offset justify-self justify-items place-self column-count column-width padding-inline padding-block margin-inline margin-block inset inset-inline inset-block border-inline border-block border-spacing isolation rotate translate scale transition-delay scroll-padding scroll-margin scrollbar-gutter overscroll-behavior resize writing-mode text-wrap
5. design.parts 是最多 800 条规则的数组，每项 target 用上述区域，style 或 motion 至少一个。可选 theme 为 light/dark，minWidth、maxWidth 为 0–16384 的整数且下限不超过上限。可选 state 取 hover press focus focusVisible selected disabled checked empty first last odd even。可选 path 用至多八个单独标签如 ["button"]，不用自创类名。design.surfaceMotion 为 区域→动画对象，parts[].motion 直接写动画对象。动画对象每个触发器按样例填全 effect、duration 0–1000、delay 0–500、amount 0–40、easing。交互控件提供短促悬停、按下、清晰焦点反馈，尊重减少动态效果的需求。安全效果组合为 enter:fade、hover:lift、press:scale、focus:brighten。
6. design.interactions 可选 messageMeta(inside/above)、messageDoubleClick(reply/select/default)、chatHeaderClick(details/search/default)、searchShortcut(ctrl+k/default)、navigation(drawer/rail)、composer(inline/stacked)，以及布尔 focusOnChat、showChatSearch、desktopControls、extendedDesktop、ripple。不要把 CSS、脚本或新业务动作塞入这些字段。
7. 用户明确要独立新控件时，生成离线 ZIP，根目录放 manifest.json 和 index.html。manifest 沿用 format、version、id、name、permissions，另写 entry 为 index.html，省去 design 和 files。HTML 使用内联 CSS/JS、主题变量与回退色，适配 320px，提供键盘与减少动画支持。不能打 ZIP 时生成等价单文件 .yh-ui.json，把完整 HTML 正确转义到 files["index.html"]。不要依赖 CDN、宿主 DOM、凭据或网络。确需业务时先 await window.yhUI.ready，再 await window.yhUI.call(方法,参数对象)，声明最少权限并处理拒绝。可用方法/权限为 conversations.list({})/conversations.read、messages.list({limit:30})/messages.read、chat.open({id,type})/chat.navigate、composer.setText({text})/composer.write、messages.send({text})/messages.send、navigation.open({path})/navigation.open。只用真实会话与已注册路径，发送需用户主动点击并确认。
8. 交付前解析 JSON，逐一核对字段、类型、目标、资源和权限。若有源码，用 importPackage 和 checkedPackages 实测本次生成文件，修复错误后再交付。不得声称做过未执行的测试。遇到超出接口的需求，用最接近的已支持效果并简述差异，不能发明字段。文件小于 8 MiB。优先返回实际文件并简述导入方式，独立组件需在编辑器添加实例。若只能输出文本，严格只输出一个完整 JSON 对象，不要围栏、注释、省略号、尾逗号或多余文字。

我的 UI 需求：
```

<a id="api"></a>

## 接口速查

字段路径中的点表示对象嵌套。区分大小写。提示词里的雾蓝样例可单独保存成 MistBlue.yh-ui.json。下面的局部写法只用于解释字段。

|路径|类型与限制|用途和常见错误|
|---|---|---|
|format、version、id、name|字符串、数字、字符串、字符串|包使用 yh-ui-component 和 1。包 ID 首字符为英文字母，其后允许字母、数字、下划线、点、冒号和短横线，最长 120。原生规则内部 ID 最长 80。避开 __proto__、constructor、prototype|
|description、permissions|字符串最多保留 1000 字符、字符串数组|无业务访问时用空数组，授权由客户端单独管理|
|design.name、design.layouts、design.surfaces、design.motion|必填字符串、数组、对象、对象|motion 即使关闭也要提供六项。不能省略空布局数组|
|design.palette、design.darkPalette|十六进制色值，可用 3、4、6、8 位|前者提供基础变量，后者覆盖深色。bg 背景，rail 导航，card/card2 表面，line/line2 边界，fg/fg2 文字，acc/acc2 强调，acc-soft 淡强调，on-acc 强调色上的文字，bubble 气泡，link 链接，ok/err/warn 反馈|
|design.surfaces、design.states|区域到样式、区域到各状态样式|按宿主注册顺序生成常规样式，再生成状态及 parts。相同优先级下后写规则覆盖前面规则。compact 默认窗口宽度 ≤760px，focus 包括内部焦点|
|design.parts[]|最多 800 条，条件可组合|target 也可用 node: 加真实 data-ui-id。path 每一步是一个标签或点开头的简单类名，默认匹配后代，direct 为 true 时逐级匹配直接子元素。state 作用于末端。宽度边界包含端点|
|design.layouts[]、design.defaultLayout|最多 16 个 {id,name,nodes}，名称 1–80 字符|默认值必须指向已有布局 ID，未指定时导入使用空节点集。预设只放原生区域或分组|
|design.icons|图标名到 SVG 路径 d 字符串，最多 128 项，每项 ≤4096 字符|使用客户端已存在的图标名和 M 或 m 开头的路径，不能填完整 SVG 标签|
|design.interactions|枚举与布尔值见提示词|例如双击引用选 reply，抽屉导航选 drawer，组合前确认不会覆盖用户常用交互|
|design.telegram|旧版专用颜色表|键为 1–20 位英文字母或数字，颜色仅 #RRGGBB 或 rgba(0,0,0,.45)。普通主题优先使用通用色板|
|方案 nodes、compactWidth、mediumWidth|最多 600 节点，树深 ≤24，父级不可成环|默认 760 和 1200，整数满足 320 ≤ 窄屏 < 中屏 ≤ 3840。节点 style、mediumStyle、compactStyle 分别处理基础、中屏、窄屏。组件实例用 kind 为 component，packageId 指向包，props 提供属性|
|包级 motion、controlMotion|容器动画、内部控件映射|HTML 元素标记 data-yh-motion，包级 controlMotion 的对应项为 {label,motion}，方案实例的对应项直接写动画对象。最多 100 项|

### 选对样式层

例如调整资料窗口，用 profileWindow 下的 --yh-profile-width 和 --yh-profile-side 控制窗口与身份栏宽度。只改快捷操作按钮时可写下面的 design.parts 数组。数组第一条控制宽屏，第二条只作用于获得键盘焦点的直接子按钮。

```json
[
  {"target":"profileWindow","minWidth":900,"style":{"--yh-profile-width":"840px","--yh-profile-side":"258px"}},
  {"target":"profileQuickActions","direct":true,"path":["button"],"state":"focusVisible","style":{"outline":"2px solid var(--acc)","outline-offset":"2px"}}
]
```

### 动画与轨道

全局 motion.enter 只有 none、fade、rise、scale。逐控件的 surfaceMotion 和 parts[].motion 使用下表。每步五项必填，范围见提示词。额外曲线可用 ease、ease-in、linear 或 cubic-bezier(x1,y1,x2,y2)，两个 x 在 0–1，两个 y 在 −5 至 5。

|触发键|effect 可选值|
|---|---|
|enter|none、fade、rise、drop、fromLeft、fromRight、scale、grow|
|hover|none、brighten、dim、lift、grow、scale|
|press|none、scale、grow、sink、brighten、dim|
|focus|none、brighten、lift、grow、scale|

design.tracks 使用独立的轨道名。每项包含 duration（0–1000 毫秒，0 跳过）和 easing。可选 frames 为 2–8 帧，也可写 hover、press、selected、disabled、focus 单帧。x、y 范围 −60 至 60，scale、scaleX 为 0–1.5，rotate 为 −360 至 360，opacity 为 0–1。例如 `{"sendIcon":{"duration":120,"easing":"ease-out","press":{"scale":0.94}}}`。

可用轨道为 screen、drawer、shade、menuIcon、menuStroke、switchKnob、search、settingsSearch、settingsEnter、settingsLeave、navigationIcon、actionIcon、toolsIcon、sendIcon、jumpIcon、avatar、selectedAvatar、senderAvatar、bubble、inputLine、selection、checkmark、media、play、viewer、viewerBar、menuRow、contact、tabs、composerMenu、toolbar、searchRow、quote、incoming、outgoing、ripple。

### 原生声明式规则

这一层与 design 并列。design.layouts 是数组，顶层 layouts 是映射。design.states 表示控件外观，顶层 states 存放状态值。design.surfaces 使用带短横线的 CSS 属性，原生 components 的 style 使用 camelCase。不要把区域表中的所有键直接当作原生节点名。

下面的独立 JSON 为当前方案的输入区设置内边距。无需业务授权。

```json
{"format":"yh-ui-component","version":1,"id":"composer.space","name":"输入区留白","permissions":[],"components":{"composer":{"style":{"padding":"10px"}}}}
```

|顶层键|使用范围|
|---|---|
|extends、priority|父包先安装。组合时考虑继承与优先级，同名项可能被覆盖，每方案最多 30 包|
|tokens、palettes、dynamicColors、materials、fallbacks|常量、深浅色对、动态配色、材质及回退样式|
|components、layouts、responsive|目标配置及按窗口宽度覆盖的组件映射。优先用 message、bubble、composer、chat-header 等已注册目标|
|states、conditions、bindings、machines|原始状态、判断、计算及状态机。表达式示例为 `["if",["get","message.isSelf"],"#244466","#19293b"]`|
|gestures、transitions、actions|事件规则引用动作 ID，动作是 1–24 步数组，每步用 do 指定下列动作。业务动作须声明相应权限并经授权|
|animations、physics、icons、lotties、resources|时间线、物理动画、图标、受限矢量动画和资源。ZIP 使用相对路径，JSON 的图片和字体使用带 MIME 的 base64 数据|
|accessibility、navigation、groupInterval|低功耗和减少动画、滚动记忆与历史上限、消息分组毫秒间隔|

原生 do 名称清单如下，仅供原生规则使用。animation.*、state.* 和 cancel 不填入 permissions。可用动作仍受目标、业务状态与确认流程限制。

```text
chat.open chat.close chat.search message.reply message.forward message.copy message.select message.recall message.edit message.jump conversation.pin conversation.markRead conversation.mute conversation.openMenu profile.open group.openSettings composer.focus composer.openAttachments composer.closeAttachments composer.send composer.openEmoji navigation.open navigation.back dialog.open dialog.close panel.expand panel.collapse animation.play animation.stop animation.reverse animation.pause animation.resume state.set state.toggle cancel
```

完整嵌套结构见源码 docs/ui-sdk/yh-ui-component.schema.json、docs/ui-sdk/Native.md 和 examples/ui-designs/Declarative.yh-ui.json。只拿到本表时，优先用提示词里已明确的字段。

<a id="sdk"></a>

## HTML 组件与权限

独立组件也可以用一个 JSON 文件交付。下面是配套 NoteCounter.zip 的等价内容。字数按浏览器 UTF-16 长度统计，临时文本仅保留在当前控件中。

```json
{
  "format": "yh-ui-component",
  "version": 1,
  "id": "note.counter",
  "name": "便笺计数器",
  "permissions": [],
  "entry": "index.html",
  "files": {
    "index.html": "<!doctype html><html lang=\"zh-CN\"><meta charset=\"utf-8\">\n<style>\nbody{margin:8px;background:var(--card,#fff);color:var(--fg,#15324b);font:14px system-ui}\ntextarea{display:block;box-sizing:border-box;width:100%;min-height:68px;margin:6px 0;color:inherit;background:var(--bg,#eff5fb);border:1px solid var(--line,#abc);border-radius:8px;padding:8px;transition:border-color .15s}\ntextarea:hover{border-color:var(--acc,#155fa8)}\ntextarea:focus-visible{outline:2px solid var(--acc,#155fa8)}\n@media(prefers-reduced-motion:reduce){textarea{transition:none}}\n</style>\n<label for=\"note\">临时便笺（关闭即清空）</label>\n<textarea id=\"note\" maxlength=\"800\"></textarea><output for=\"note\">0 / 800</output>\n<script>\nconst box=document.querySelector('textarea'),count=document.querySelector('output')\nbox.oninput=()=>{count.value=box.value.length+' / 800'}\n</script></html>"
  }
}
```

ZIP 解包时只允许一个 manifest.json。路径相对于清单，使用正斜线，禁止空段、点段、上级目录、绝对路径以及反斜线、冒号、井号和问号。入口为非空 .htm 或 .html。支持 HTML、CSS、JS、MJS、JSON、SVG、TXT，以及 PNG、JPG、JPEG、GIF、WebP、WOFF、WOFF2。导入文件 ≤8 MiB，ZIP 最多 200 个文件，单文件 ≤4 MiB，展开总量 ≤16 MiB。files 的字符串长度还会按单项 4×1024² 和合计 16×1024² 复查，图片转 base64 后也要满足限制。

properties 最多 100 项，类型为 string、number、boolean 或 color，默认值须同类型，颜色按字符串。示例为 `{"title":{"type":"string","label":"标题","default":"便笺"}}`。等待 window.yhUI.ready 后读取 props 和 theme。用 on 监听 update、chat.changed、dispose，退出时取消订阅、停止计时器。外来文本用 textContent 渲染。

|yhUI.call 方法|permissions 中的值|参数与结果|
|---|---|---|
|conversations.list|conversations.read|传 {}，最多 200 条，每条含 id、type、name、unread|
|messages.list|messages.read|传 {limit:30}，默认 30，限制 1–100，返回当前消息快照，含 id、sender、type、text、ts，文本最多 4000 字符|
|chat.open|chat.navigate|传已有会话的 {id,type}，保留字符串 ID 与数字类型，成功返回 true|
|composer.setText|composer.write|传 {text}，写入当前会话输入框，最多 8000 字符，成功返回 true|
|messages.send|messages.send|传 {text}，同上限。须在交互预览或退出编辑后操作，每次弹出确认，成功返回 true|
|navigation.open|navigation.open|传 {path}，仅限客户端注册页面，成功返回 true|

调用须已登录、解锁且用户已在组件库授权。参数必须为对象，序列化后最多 12000 字符。原生动作 chat.open 与 HTML 调用 chat.open 的权限写法不同。更新包后重新检查授权。不要把读取失败显示为“暂无消息”。

<a id="test"></a>

## 验证与排错

在配套源码根目录安装项目依赖后执行。第一条运行仓库回归测试，第二条才会校验指定的独立文件。检查依赖父包的组合时还要在实际方案中确认合并结果。

```sh
npm run test:ui-package
node --import tsx scripts/validate-ui-file.mts examples/ui-designs/MistBlue.yh-ui.json examples/ui-designs/NoteCounter.zip
```

|现象|优先检查|
|---|---|
|JSON 可以解析，导入却失败|核对数字版本、design 四个必填项、完整动画、目标大小写和样式字符串|
|提示局部样式第 N 条无效|从 1 开始定位 parts，检查路径、状态、宽度上下限，确保有 style 或 motion|
|导入成功但没变化|检查当前方案、布局 ID、实际页面是否出现该节点、深浅色与宽度条件、编辑器覆盖项。部分未知字段会被忽略|
|组件不可见或按钮无反应|先添加实例，进入交互预览，检查资源相对路径、授权、当前会话和调用异常|
|深色下文字消失或窄屏溢出|成对检查背景与文字，测试长昵称、多行输入、125% 缩放、滚动和焦点。检查 760px 与 1200px 两侧|

校验通过说明文件能通过所测解析步骤。仍须在 Windows 上确认实际控件命中、点击、键盘操作、切换方案和重新启动后的效果。

<a id="index"></a>

## 区域索引 · 254 项

左列才是 JSON 键。右列为 1.0.92 宿主实际定位表达式，便于检查命中范围，不能原样写进 target 或 path。按源码注册顺序排列。

|区域键|宿主定位|
|---|---|
| `buttons` | `:is(.console,.cf-box,.mp-box,.call-panel,.pf,.community-editor,.fd,.ed-box,.ai-command-dialog) button` |
| `fields` | `:is(.console,.cf-box,.call-panel,.pf,.community-editor,.fd,.ed-box,.ai-command-dialog) :is(input:not([type=checkbox]):not([type=radio]):not([type=range]),textarea,select)` |
| `cards` | `.console :is(.k-card,.bot-shell .card,.community-card,.post-card,.split-card)` |
| `cardHeaders` | `.console .k-card-head` |
| `pageHeaders` | `.console :is(.k-header,.bot-main > .heading,.settings-heading)` |
| `pageBodies` | `.console :is(.k-body,.bot-main)` |
| `navigation` | `.console .rail` |
| `navigationItems` | `.console .rail-btn` |
| `conversations` | `.console .convs .conversation-item` |
| `conversationAvatars` | `.console .convs .conversation-item > img` |
| `messageBubbles` | `.console .bubble` |
| `toolbars` | `.console :is(.composer-footer,.bar-row,.editor-toolbar)` |
| `tabs` | `.console :is(.contact-tabs,.settings-nav,.bot-sidebar nav)` |
| `dialogs` | `:is(.cf-box,.mp-box,.qr-box,.fd,.ed-box,.ai-command-dialog,.dlg,.dialog,.modal,.k-dialog)` |
| `menus` | `:is(.rail-menu,.mm,.context-menu,.ctx-menu,.plus-menu,.more-menu,.composer-more-menu,.themed-select-menu)` |
| `profiles` | `:is(.pf,.profile-card,.user-profile,.gp)` |
| `calls` | `.call-panel` |
| `editors` | `:is(.md-editor,.markdown-editor,.editor-shell,.community-editor)` |
| `toasts` | `:is(.toast,.toast-item)` |
| `workspace` | `.console` |
| `screens` | `.console .yh-screen` |
| `statusBar` | `.console .statusbar` |
| `navigationAvatar` | `.console .rail-av` |
| `navigationBadges` | `.console .rail-badge` |
| `navigationIcons` | `.console .rail-btn > svg` |
| `sidebar` | `.console .chat-side .sidebar` |
| `accountStrip` | `.console .sidebar > .me` |
| `accountAvatar` | `.console .sidebar .me-av` |
| `accountDetails` | `.console .sidebar .me .info` |
| `dateContainers` | `.console .messages .time-div` |
| `accountName` | `.console .sidebar .me .name` |
| `accountInfo` | `.console .sidebar .me .sub` |
| `addContact` | `.console .sidebar .plus-btn` |
| `searchArea` | `.console .sidebar > .search` |
| `searchInput` | `.console .sidebar > .search input` |
| `searchResults` | `.console .gs-pop` |
| `searchItems` | `.console .gs-item` |
| `pinTabs` | `.console .pin-tabs button` |
| `conversationList` | `.console .convs` |
| `conversationGroups` | `.console :is(.grp-head,.grp-chip,.pinned-section > button)` |
| `conversationNames` | `.console .conversation-item .cname` |
| `conversationTimes` | `.console .conversation-item .time` |
| `conversationPreviews` | `.console .conversation-item .prev` |
| `conversationBadges` | `.console .conversation-item .badge` |
| `mutedBadges` | `.console .conversation-item.muted .badge` |
| `unreadConversations` | `.console .conversation-item.has-unread` |
| `selectedConversations` | `.console .conversation-item.active` |
| `selectedConversationText` | `.console .conversation-item.active :is(.cname,.prev,.time,.pin-ico,.mute-ico)` |
| `chatHeader` | `.console .chat-header` |
| `chatHeading` | `.console .chat-header .head-main > .t` |
| `selectedBadges` | `.console .conversation-item.active .badge` |
| `drawerButton` | `.console .sidebar-menu` |
| `chatTitle` | `.console .chat-header .nm` |
| `chatSubtitle` | `.console .chat-header .s` |
| `headerActions` | `.console .chat-header button` |
| `emptyChat` | `.console .chat-main > .empty` |
| `chatViewport` | `.console .message-viewport` |
| `messageList` | `.console .messages` |
| `messageRows` | `.console .message-row` |
| `messageAvatars` | `.console .message-row > .av` |
| `outgoingAvatars` | `.console .message-row.right > .av` |
| `messageMeta` | `.console .message-row .meta` |
| `senderNames` | `.console .message-row .who` |
| `messageTimes` | `.console .message-row .meta .t` |
| `incomingBubbles` | `.console .message-row:not(.right) .msg-wrap > .bubble` |
| `outgoingBubbles` | `.console .message-row.right .msg-wrap > .bubble` |
| `pickedMessages` | `.console .message-row.picked .bubble` |
| `quotes` | `.console .bubble .quote` |
| `quoteNames` | `.console .quote .q-name` |
| `richLinks` | `.console .bubble a` |
| `codeBlocks` | `.console .bubble pre` |
| `fileCards` | `.console :is(.file-attachment,.split-card)` |
| `shareCards` | `.console .message-share-card` |
| `dateLabels` | `.console .time-div > span` |
| `systemLabels` | `.console :is(.recall-capsule,.messages .sys:not(.time-div))` |
| `jumpButtons` | `.console .chat-jumps button` |
| `composer` | `.console .composer` |
| `composerFrame` | `.console .composer .line` |
| `composerInput` | `.console .composer .line textarea` |
| `composerTools` | `.console .composer .bar-row` |
| `composerButtons` | `.console .composer .bar-row > button` |
| `composerSend` | `.console .send-row > button` |
| `sendIcon` | `.console .send-row > button > svg` |
| `replyBar` | `.console .quotebar` |
| `commandChip` | `.console .instruction-chip` |
| `aiPanel` | `.console .ai-menu` |
| `settingsActions` | `.console .settings-content :is(button.ghost, .yh-ui-settings button, .k-actions button, .kv button):not(.tray-row,.on,.danger,[role=switch],.icon-only)` |
| `settingsPrimary` | `.console .settings-content button.yh-ui-primary` |
| `settingsFields` | `.console .settings-content .yh-ui-row :is(input,select)` |
| `settingsSidebar` | `.console .settings-sidebar` |
| `settingsSearch` | `.console .settings-search` |
| `settingsItems` | `.console .settings-nav-item` |
| `settingsGroup` | `.console .settings-group` |
| `settingsBody` | `.console .settings-content` |
| `settingsCards` | `.console :is(.yh-ui-card,.yh-ui-hero)` |
| `contactSearch` | `.console .contacts-search` |
| `contactTabs` | `.console .contact-tabs button` |
| `contactCards` | `.console .contact-card` |
| `contactAvatars` | `.console .contact-avatar` |
| `contactRequests` | `.console .contact-requests .req` |
| `botSidebars` | `.console .bot-sidebar` |
| `botTabs` | `.console .bot-sidebar nav button` |
| `posts` | `.console :is(.post-card,.community-card)` |
| `menuItems` | `:is(.rail-menu,.mm,.context-menu,.ctx-menu,.plus-menu,.more-menu,.composer-more-menu,.themed-select-menu) button` |
| `messageMenu` | `.mm` |
| `conversationMenu` | `[data-ui-id="conversation-context-menu"]` |
| `headerMenu` | `.more-menu` |
| `actionPanels` | `:is(.mp-box,.more-panel,.dlg-box)` |
| `pageTitle` | `.console :is(.k-title h1,.k-title h2,.settings-heading h1,.bot-main .heading h2)` |
| `pageActions` | `.console :is(.k-actions)` |
| `settingsLayout` | `.console :is(.settings-shell,.bot-shell)` |
| `settingsResults` | `.console :is(.settings-result,.bot-main .result)` |
| `settingsRows` | `.console :is(.settings-content .kv,.yh-ui-row,.tray-row)` |
| `settingsPanels` | `.console :is(.settings-content .k-card)` |
| `settingsPanelHeaders` | `.console :is(.settings-content .k-card-head)` |
| `settingsPanelBody` | `.console :is(.settings-content .k-card:not(.no-pad) .k-card-body)` |
| `profileRows` | `.console :is(.account,.plugin-item,.lua-plugin)` |
| `formInputs` | `.console :is(.k-body input:not([type]),.k-body input:is([type=text],[type=number],[type=password],[type=search]),.k-body select,.k-body textarea,.bot-main .fields input:not([type=checkbox]),.bot-main .fields textarea,.bot-main .fields select)` |
| `contactToolbar` | `.console :is(.contacts-toolbar)` |
| `contactSections` | `.console :is(.contact-section-title,.disc-category h3)` |
| `communityNav` | `.console :is(.community-toolbar)` |
| `boardList` | `.console :is(.board-library)` |
| `boardRows` | `.console :is(.board-row)` |
| `boardReader` | `.console :is(.board-reader)` |
| `articleBody` | `.console :is(.article-detail)` |
| `readerHeading` | `.console :is(.reader-header)` |
| `communityTabs` | `.console :is(.community-tabs button)` |
| `botContent` | `.console :is(.bot-main)` |
| `botOptions` | `.console :is(.bot-main .list button,.preset-grid button)` |
| `deviceCards` | `.console :is(.device-card)` |
| `pluginLists` | `.console :is(.plugin-list,.lua-market)` |
| `eventRows` | `.console :is(.evt,.logs>div)` |
| `codeAreas` | `.console :is(.yaml,.logs,.lua-log,.evts,.code)` |
| `themeTiles` | `.console :is(.preset,.fav-cell,.po-cell)` |
| `aboutCards` | `.console :is(.ab-card,.ab-sec)` |
| `quickTags` | `.console :is(.tags .tag)` |
| `attachmentBar` | `.console :is(.tg-toolbar)` |
| `attachmentActions` | `.console :is(.tg-toolbar>button)` |
| `fileDisc` | `.console :is(.tg-circle)` |
| `videoControls` | `.console :is(.video-actions button)` |
| `videoCards` | `.console :is(.chat-video)` |
| `imageCards` | `.console :is(.els>img.media)` |
| `formatBar` | `.console :is(.composer-format)` |
| `voiceBar` | `.console :is(.voice-strip)` |
| `fileNames` | `.console :is(.file-attachment .fmeta b)` |
| `mediaTime` | `.console :is(.bubble:has(.els>.media,.els>.video-wrap) .inside-time)` |
| `editorBar` | `.console :is(.editor-toolbar)` |
| `uiPackages` | `.console :is(.yh-ui-package,.yh-ui-empty)` |
| `accountSummary` | `.console :is(.account .acc-main)` |
| `pluginDetails` | `.console :is(.pi-desc,.ab-desc,.contact-info p)` |
| `moreTiles` | `:is(.mp-box .mp-cell)` |
| `groupSections` | `:is(.group-ui .group-card,.group-hero,.group-card-body)` |
| `memberRows` | `:is(.members-list .member-row,.group-voice-row)` |
| `groupControls` | `:is(.gp-toolbar,.members-toolbar,.members-search)` |
| `profileSummary` | `:is(.pf .pf-identity,.pf .pf-intro)` |
| `profileActions` | `:is(.pf .pf-actions,.group-card-dialog .group-actions)` |
| `stickersPanel` | `:is(.sp-mask .sp)` |
| `stickerNavigation` | `:is(.sp .sp-nav)` |
| `stickerPacks` | `:is(.sp .sp-pack)` |
| `stickerTiles` | `:is(.sp-body .cell-send)` |
| `transferTray` | `:is(.transfer-tray)` |
| `transferTasks` | `:is(.transfer-task-head,.transfer-summary)` |
| `extraDialogs` | `:is(.ied-box,.eh-mask .eh,.bg-mask .bg,.cmd-mask .cmd,.bot-review-box,.group-card-dialog,.group-invites)` |
| `editorPanels` | `:is(.community-editor .editor-outline,.ied-box .ied-panel,.ied-tools)` |
| `editorBars` | `:is(.editor-top,.editor-bottom,.editor-tools,.editor-toolbar,.ied-head,.ed-head)` |
| `previewText` | `:is(.community-editor .editor-preview)` |
| `callButtons` | `:is(.call-actions button:not(.call-end),.tg-toolbar>.tg-call-tool)` |
| `callBars` | `:is(.call-panel .call-header,.call-panel .call-actions,.room-roster)` |
| `floatingPlayers` | `:is(.floating-video-player,.lua-floating,.floating-ai)` |
| `menuLabels` | `:is(.mm-item,.more-item,.et-menu button)` |
| `editorMenus` | `:is(.et-menu,.editor-document-menu,.gp-tools-popover)` |
| `pluginImport` | `:is(.lua-import .choose-package)` |
| `userBotDialogs` | `:is(.ai-command-dialog,.bot-review-box,.ai-menu)` |
| `CommunityPage` | `.community-page` |
| `BoardList` | `.board-list` |
| `BoardListItem` | `.board-row` |
| `BoardHeader` | `.reader-header` |
| `ArticleList` | `.posts-view` |
| `ArticleListItem` | `.post-card` |
| `ArticleReader` | `.article-view` |
| `CommentList` | `.article-comments` |
| `CommentComposer` | `.article-dock` |
| `CommunityDialog` | `.community-dialog` |
| `CommunityMotion` | `.community-workspace` |
| `BoardName` | `.board-name` |
| `BoardAvatar` | `.board-open .community-avatar` |
| `BoardMeta` | `.board-id` |
| `BoardFollow` | `.follow-quick` |
| `ArticleTitle` | `.post-card strong` |
| `ArticleSummary` | `.post-excerpt` |
| `ArticleMeta` | `.post-meta` |
| `ArticleMarkdown` | `.article-prose` |
| `CommunityTabs` | `.community-tabs` |
| `CommunityHeader` | `.community-page .k-header` |
| `CommunityColumns` | `.community-workspace` |
| `CommunitySearch` | `.toolbar-search` |
| `userProfile` | `.pf` |
| `groupProfile` | `.gp-group` |
| `profileWindow` | `.dossier` |
| `profileBackdrop` | `:is(.gp-backdrop,.pf-mask)` |
| `profileHeader` | `.dossier > header` |
| `profileBody` | `.dossier :is(.gp-body,.pf-loaded)` |
| `profileSide` | `.dossier-side` |
| `profileDetail` | `.dossier-detail` |
| `profileAvatar` | `.dossier :is(.gp-avatar,.pf-top img)` |
| `profileName` | `.dossier :is(.gp-identity h2,.pf-name)` |
| `profileIdentifier` | `.dossier :is(.gp-id,.pf-id)` |
| `profileStats` | `.pf-highlights` |
| `profileTags` | `.pf-tag` |
| `profileFields` | `.pf-grid .kv` |
| `profileBoards` | `.pf-ba` |
| `profilePackChips` | `.pf-packs .ba-chip` |
| `profileQuickActions` | `.dossier :is(.gp-quick-actions,.pf-actions)` |
| `groupTabs` | `.gp-tabs` |
| `groupTabButtons` | `.gp-tabs button` |
| `groupNotification` | `.notify-status` |
| `groupToggle` | `.group-ui .group-switch` |
| `groupIntro` | `.gp-intro` |
| `groupPreview` | `.gp-grid` |
| `groupResources` | `.gp-resource` |
| `groupBoardPreview` | `.gp-notice` |
| `groupTools` | `.gp-tools-popover` |
| `groupDock` | `.dock` |
| `groupDirectory` | `.dock.directory` |
| `groupSearch` | `.gp-search` |
| `sessionSettings` | `.gp:not(.gp-group)` |
| `pickerWindow` | `:is(.qr-box,.fd,.mp-box)` |
| `stickerWorkspace` | `.sp-workspace` |
| `stickerNav` | `.sp-nav` |
| `stickerPackButtons` | `.sp-pack` |
| `stickerContent` | `.sp-content` |
| `callSummary` | `.call-summary` |
| `callVideo` | `.call-video` |
| `callNetwork` | `.call-network-status` |
| `voiceRecording` | `.voice-strip` |
| `notificationStack` | `.toasts` |
| `notificationAction` | `.toast-action` |
| `notificationClose` | `.toast-close` |
| `transferWindow` | `.transfer-tray` |
| `transferTaskBody` | `.transfer-tasks` |
| `transferList` | `.transfer-list` |
| `transferStaging` | `.transfer-staging` |
| `contactGrid` | `.contact-grid` |
| `contactDetails` | `.contact-info` |
| `contactActions` | `.contact-actions` |
| `contactDiscovery` | `.contact-discovery` |
| `botWorkspace` | `.bot-shell` |
| `botNavigation` | `.bot-sidebar` |
| `botForms` | `.bot-form` |
| `botReview` | `.bot-review-box` |
| `imageMetadata` | `.properties-exif-head` |
| `uiPreferences` | `.yh-ui-settings` |
| `pluginRows` | `:is(.plugin-item,.lua-plugin)` |
| `floatingTools` | `:is(.floating-ai,.lua-floating,.floating-video-player)` |

## Windows 1.0.93 增补

[湖畔的 20 个 UI 目标与主题变量](windows-1.0.93-lakeside.md#ui-接口)

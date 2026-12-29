# V1 分区与控件样式

design.parts 是可选数组，最多 800 条。规则在 surfaces 和 states 之后按顺序生成。可在一个包里配合 layouts、icons、surfaceMotion 和原有交互能力使用。示例见 examples/ui-designs/Ink-Jade-1.0.91.yh-ui.json。

```json
[
  {"target":"profileSide","minWidth":900,"style":{"background":"var(--acc-soft)"}},
  {"target":"groupProfile","path":[".gp-grid","img"],"style":{"border-radius":"12px"}},
  {"target":"node:navigation-items","path":["button"],"state":"hover","style":{"color":"var(--acc)"}}
]
```

- target 取下表中的区域名，或 node: 加已注册的 data-ui-id。后者也可用于动态生成的设置项。优先用区域名，子控件类名可能随版本变化。
- path 可省略。数组最多八步，每步是单个类名（含点）或允许的标签名。默认查找后代，direct 为 true 时每步都查找直接子元素。不能使用属性查询、逗号或任意 CSS 选择器。
- state 对最后一个元素生效。可选 hover、press、focus、focusVisible、selected、checked、disabled、empty、first、last、odd、even。first 和 last 以父元素中的实际子元素位置为准。
- theme 允许 light 或 dark。minWidth 和 maxWidth 都是包含边界的窗口 CSS 像素整数，范围 0 至 16384。
- style 和 motion 至少填写一个。样式值为字符串，允许 CSS 变量引用，可定义 --yh- 前缀变量。动画沿用 surfaceMotion 的 enter、hover、press、focus。请给重要操作保留可见的键盘焦点。
- 内置资料窗口使用 --yh-profile-width 和 --yh-profile-side 控制窗口及身份栏宽度。调整网格时同时检查窄屏、长昵称、管理员与普通成员状态。
- 使用 npm run test:ui-package 检查规范及示例，修改规范后运行 node --import tsx scripts/check-ui-package.mts --write 更新 JSON Schema。

## 区域索引

| 区域 | 组件定位 |
| --- | --- |
| buttons | `:is(.console,.cf-box,.mp-box,.call-panel,.pf,.community-editor,.fd,.ed-box,.ai-command-dialog) button` |
| fields | `:is(.console,.cf-box,.call-panel,.pf,.community-editor,.fd,.ed-box,.ai-command-dialog) :is(input:not([type=checkbox]):not([type=radio]):not([type=range]),textarea,select)` |
| cards | `.console :is(.k-card,.bot-shell .card,.community-card,.post-card,.split-card)` |
| cardHeaders | `.console .k-card-head` |
| pageHeaders | `.console :is(.k-header,.bot-main > .heading,.settings-heading)` |
| pageBodies | `.console :is(.k-body,.bot-main)` |
| navigation | `.console .rail` |
| navigationItems | `.console .rail-btn` |
| conversations | `.console .convs .conversation-item` |
| conversationAvatars | `.console .convs .conversation-item > img` |
| messageBubbles | `.console .bubble` |
| toolbars | `.console :is(.composer-footer,.bar-row,.editor-toolbar)` |
| tabs | `.console :is(.contact-tabs,.settings-nav,.bot-sidebar nav)` |
| dialogs | `:is(.cf-box,.mp-box,.qr-box,.fd,.ed-box,.ai-command-dialog,.dlg,.dialog,.modal,.k-dialog)` |
| menus | `:is(.rail-menu,.mm,.context-menu,.ctx-menu,.plus-menu,.more-menu,.composer-more-menu,.themed-select-menu)` |
| profiles | `:is(.pf,.profile-card,.user-profile,.gp)` |
| calls | `.call-panel` |
| editors | `:is(.md-editor,.markdown-editor,.editor-shell,.community-editor)` |
| toasts | `:is(.toast,.toast-item)` |
| workspace | `.console` |
| screens | `.console .yh-screen` |
| statusBar | `.console .statusbar` |
| navigationAvatar | `.console .rail-av` |
| navigationBadges | `.console .rail-badge` |
| navigationIcons | `.console .rail-btn > svg` |
| sidebar | `.console .chat-side .sidebar` |
| accountStrip | `.console .sidebar > .me` |
| accountAvatar | `.console .sidebar .me-av` |
| accountDetails | `.console .sidebar .me .info` |
| dateContainers | `.console .messages .time-div` |
| accountName | `.console .sidebar .me .name` |
| accountInfo | `.console .sidebar .me .sub` |
| addContact | `.console .sidebar .plus-btn` |
| searchArea | `.console .sidebar > .search` |
| searchInput | `.console .sidebar > .search input` |
| searchResults | `.console .gs-pop` |
| searchItems | `.console .gs-item` |
| pinTabs | `.console .pin-tabs button` |
| conversationList | `.console .convs` |
| conversationGroups | `.console :is(.grp-head,.grp-chip,.pinned-section > button)` |
| conversationNames | `.console .conversation-item .cname` |
| conversationTimes | `.console .conversation-item .time` |
| conversationPreviews | `.console .conversation-item .prev` |
| conversationBadges | `.console .conversation-item .badge` |
| mutedBadges | `.console .conversation-item.muted .badge` |
| unreadConversations | `.console .conversation-item.has-unread` |
| selectedConversations | `.console .conversation-item.active` |
| selectedConversationText | `.console .conversation-item.active :is(.cname,.prev,.time,.pin-ico,.mute-ico)` |
| chatHeader | `.console .chat-header` |
| chatHeading | `.console .chat-header .head-main > .t` |
| selectedBadges | `.console .conversation-item.active .badge` |
| drawerButton | `.console .sidebar-menu` |
| chatTitle | `.console .chat-header .nm` |
| chatSubtitle | `.console .chat-header .s` |
| headerActions | `.console .chat-header button` |
| emptyChat | `.console .chat-main > .empty` |
| chatViewport | `.console .message-viewport` |
| messageList | `.console .messages` |
| messageRows | `.console .message-row` |
| messageAvatars | `.console .message-row > .av` |
| outgoingAvatars | `.console .message-row.right > .av` |
| messageMeta | `.console .message-row .meta` |
| senderNames | `.console .message-row .who` |
| messageTimes | `.console .message-row .meta .t` |
| incomingBubbles | `.console .message-row:not(.right) .msg-wrap > .bubble` |
| outgoingBubbles | `.console .message-row.right .msg-wrap > .bubble` |
| pickedMessages | `.console .message-row.picked .bubble` |
| quotes | `.console .bubble .quote` |
| quoteNames | `.console .quote .q-name` |
| richLinks | `.console .bubble a` |
| codeBlocks | `.console .bubble pre` |
| fileCards | `.console :is(.file-attachment,.split-card)` |
| shareCards | `.console .message-share-card` |
| dateLabels | `.console .time-div > span` |
| systemLabels | `.console :is(.recall-capsule,.messages .sys:not(.time-div))` |
| jumpButtons | `.console .chat-jumps button` |
| composer | `.console .composer` |
| composerFrame | `.console .composer .line` |
| composerInput | `.console .composer .line textarea` |
| composerTools | `.console .composer .bar-row` |
| composerButtons | `.console .composer .bar-row > button` |
| composerSend | `.console .send-row > button` |
| sendIcon | `.console .send-row > button > svg` |
| replyBar | `.console .quotebar` |
| commandChip | `.console .instruction-chip` |
| aiPanel | `.console .ai-menu` |
| settingsActions | `.console .settings-content :is(button.ghost, .yh-ui-settings button, .k-actions button, .kv button):not(.tray-row,.on,.danger,[role=switch],.icon-only)` |
| settingsPrimary | `.console .settings-content button.yh-ui-primary` |
| settingsFields | `.console .settings-content .yh-ui-row :is(input,select)` |
| settingsSidebar | `.console .settings-sidebar` |
| settingsSearch | `.console .settings-search` |
| settingsItems | `.console .settings-nav-item` |
| settingsGroup | `.console .settings-group` |
| settingsBody | `.console .settings-content` |
| settingsCards | `.console :is(.yh-ui-card,.yh-ui-hero)` |
| contactSearch | `.console .contacts-search` |
| contactTabs | `.console .contact-tabs button` |
| contactCards | `.console .contact-card` |
| contactAvatars | `.console .contact-avatar` |
| contactRequests | `.console .contact-requests .req` |
| botSidebars | `.console .bot-sidebar` |
| botTabs | `.console .bot-sidebar nav button` |
| posts | `.console :is(.post-card,.community-card)` |
| menuItems | `:is(.rail-menu,.mm,.context-menu,.ctx-menu,.plus-menu,.more-menu,.composer-more-menu,.themed-select-menu) button` |
| messageMenu | `.mm` |
| conversationMenu | `[data-ui-id="conversation-context-menu"]` |
| headerMenu | `.more-menu` |
| actionPanels | `:is(.mp-box,.more-panel,.dlg-box)` |
| pageTitle | `.console :is(.k-title h1,.k-title h2,.settings-heading h1,.bot-main .heading h2)` |
| pageActions | `.console :is(.k-actions)` |
| settingsLayout | `.console :is(.settings-shell,.bot-shell)` |
| settingsResults | `.console :is(.settings-result,.bot-main .result)` |
| settingsRows | `.console :is(.settings-content .kv,.yh-ui-row,.tray-row)` |
| settingsPanels | `.console :is(.settings-content .k-card)` |
| settingsPanelHeaders | `.console :is(.settings-content .k-card-head)` |
| settingsPanelBody | `.console :is(.settings-content .k-card:not(.no-pad) .k-card-body)` |
| profileRows | `.console :is(.account,.plugin-item,.lua-plugin)` |
| formInputs | `.console :is(.k-body input:not([type]),.k-body input:is([type=text],[type=number],[type=password],[type=search]),.k-body select,.k-body textarea,.bot-main .fields input:not([type=checkbox]),.bot-main .fields textarea,.bot-main .fields select)` |
| contactToolbar | `.console :is(.contacts-toolbar)` |
| contactSections | `.console :is(.contact-section-title,.disc-category h3)` |
| communityNav | `.console :is(.community-toolbar)` |
| boardList | `.console :is(.board-library)` |
| boardRows | `.console :is(.board-row)` |
| boardReader | `.console :is(.board-reader)` |
| articleBody | `.console :is(.article-detail)` |
| readerHeading | `.console :is(.reader-header)` |
| communityTabs | `.console :is(.community-tabs button)` |
| botContent | `.console :is(.bot-main)` |
| botOptions | `.console :is(.bot-main .list button,.preset-grid button)` |
| deviceCards | `.console :is(.device-card)` |
| pluginLists | `.console :is(.plugin-list,.lua-market)` |
| eventRows | `.console :is(.evt,.logs>div)` |
| codeAreas | `.console :is(.yaml,.logs,.lua-log,.evts,.code)` |
| themeTiles | `.console :is(.preset,.fav-cell,.po-cell)` |
| aboutCards | `.console :is(.ab-card,.ab-sec)` |
| quickTags | `.console :is(.tags .tag)` |
| attachmentBar | `.console :is(.tg-toolbar)` |
| attachmentActions | `.console :is(.tg-toolbar>button)` |
| fileDisc | `.console :is(.tg-circle)` |
| videoControls | `.console :is(.video-actions button)` |
| videoCards | `.console :is(.chat-video)` |
| imageCards | `.console :is(.els>img.media)` |
| formatBar | `.console :is(.composer-format)` |
| voiceBar | `.console :is(.voice-strip)` |
| fileNames | `.console :is(.file-attachment .fmeta b)` |
| mediaTime | `.console :is(.bubble:has(.els>.media,.els>.video-wrap) .inside-time)` |
| editorBar | `.console :is(.editor-toolbar)` |
| uiPackages | `.console :is(.yh-ui-package,.yh-ui-empty)` |
| accountSummary | `.console :is(.account .acc-main)` |
| pluginDetails | `.console :is(.pi-desc,.ab-desc,.contact-info p)` |
| moreTiles | `:is(.mp-box .mp-cell)` |
| groupSections | `:is(.group-ui .group-card,.group-hero,.group-card-body)` |
| memberRows | `:is(.members-list .member-row,.group-voice-row)` |
| groupControls | `:is(.gp-toolbar,.members-toolbar,.members-search)` |
| profileSummary | `:is(.pf .pf-identity,.pf .pf-intro)` |
| profileActions | `:is(.pf .pf-actions,.group-card-dialog .group-actions)` |
| stickersPanel | `:is(.sp-mask .sp)` |
| stickerNavigation | `:is(.sp .sp-nav)` |
| stickerPacks | `:is(.sp .sp-pack)` |
| stickerTiles | `:is(.sp-body .cell-send)` |
| transferTray | `:is(.transfer-tray)` |
| transferTasks | `:is(.transfer-task-head,.transfer-summary)` |
| extraDialogs | `:is(.ied-box,.eh-mask .eh,.bg-mask .bg,.cmd-mask .cmd,.bot-review-box,.group-card-dialog,.group-invites)` |
| editorPanels | `:is(.community-editor .editor-outline,.ied-box .ied-panel,.ied-tools)` |
| editorBars | `:is(.editor-top,.editor-bottom,.editor-tools,.editor-toolbar,.ied-head,.ed-head)` |
| previewText | `:is(.community-editor .editor-preview)` |
| callButtons | `:is(.call-actions button:not(.call-end),.tg-toolbar>.tg-call-tool)` |
| callBars | `:is(.call-panel .call-header,.call-panel .call-actions,.room-roster)` |
| floatingPlayers | `:is(.floating-video-player,.lua-floating,.floating-ai)` |
| menuLabels | `:is(.mm-item,.more-item,.et-menu button)` |
| editorMenus | `:is(.et-menu,.editor-document-menu,.gp-tools-popover)` |
| pluginImport | `:is(.lua-import .choose-package)` |
| userBotDialogs | `:is(.ai-command-dialog,.bot-review-box,.ai-menu)` |
| CommunityPage | `.community-page` |
| BoardList | `.board-list` |
| BoardListItem | `.board-row` |
| BoardHeader | `.reader-header` |
| ArticleList | `.posts-view` |
| ArticleListItem | `.post-card` |
| ArticleReader | `.article-view` |
| CommentList | `.article-comments` |
| CommentComposer | `.article-dock` |
| CommunityDialog | `.community-dialog` |
| CommunityMotion | `.community-workspace` |
| BoardName | `.board-name` |
| BoardAvatar | `.board-open .community-avatar` |
| BoardMeta | `.board-id` |
| BoardFollow | `.follow-quick` |
| ArticleTitle | `.post-card strong` |
| ArticleSummary | `.post-excerpt` |
| ArticleMeta | `.post-meta` |
| ArticleMarkdown | `.article-prose` |
| CommunityTabs | `.community-tabs` |
| CommunityHeader | `.community-page .k-header` |
| CommunityColumns | `.community-workspace` |
| CommunitySearch | `.toolbar-search` |
| userProfile | `.pf` |
| groupProfile | `.gp-group` |
| profileWindow | `.dossier` |
| profileBackdrop | `:is(.gp-backdrop,.pf-mask)` |
| profileHeader | `.dossier > header` |
| profileBody | `.dossier :is(.gp-body,.pf-loaded)` |
| profileSide | `.dossier-side` |
| profileDetail | `.dossier-detail` |
| profileAvatar | `.dossier :is(.gp-avatar,.pf-top img)` |
| profileName | `.dossier :is(.gp-identity h2,.pf-name)` |
| profileIdentifier | `.dossier :is(.gp-id,.pf-id)` |
| profileStats | `.pf-highlights` |
| profileTags | `.pf-tag` |
| profileFields | `.pf-grid .kv` |
| profileBoards | `.pf-ba` |
| profilePackChips | `.pf-packs .ba-chip` |
| profileQuickActions | `.dossier :is(.gp-quick-actions,.pf-actions)` |
| groupTabs | `.gp-tabs` |
| groupTabButtons | `.gp-tabs button` |
| groupNotification | `.notify-status` |
| groupToggle | `.group-ui .group-switch` |
| groupIntro | `.gp-intro` |
| groupPreview | `.gp-grid` |
| groupResources | `.gp-resource` |
| groupBoardPreview | `.gp-notice` |
| groupTools | `.gp-tools-popover` |
| groupDock | `.dock` |
| groupDirectory | `.dock.directory` |
| groupSearch | `.gp-search` |
| sessionSettings | `.gp:not(.gp-group)` |
| pickerWindow | `:is(.qr-box,.fd,.mp-box)` |
| stickerWorkspace | `.sp-workspace` |
| stickerNav | `.sp-nav` |
| stickerPackButtons | `.sp-pack` |
| stickerContent | `.sp-content` |
| callSummary | `.call-summary` |
| callVideo | `.call-video` |
| callNetwork | `.call-network-status` |
| voiceRecording | `.voice-strip` |
| notificationStack | `.toasts` |
| notificationAction | `.toast-action` |
| notificationClose | `.toast-close` |
| transferWindow | `.transfer-tray` |
| transferTaskBody | `.transfer-tasks` |
| transferList | `.transfer-list` |
| transferStaging | `.transfer-staging` |
| contactGrid | `.contact-grid` |
| contactDetails | `.contact-info` |
| contactActions | `.contact-actions` |
| contactDiscovery | `.contact-discovery` |
| botWorkspace | `.bot-shell` |
| botNavigation | `.bot-sidebar` |
| botForms | `.bot-form` |
| botReview | `.bot-review-box` |
| imageMetadata | `.properties-exif-head` |
| uiPreferences | `.yh-ui-settings` |
| pluginRows | `:is(.plugin-item,.lua-plugin)` |
| floatingTools | `:is(.floating-ai,.lua-floating,.floating-video-player)` |

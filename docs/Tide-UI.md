# 潮汐 · 1.0.93
在 UI 设置 → 方案管理导入 Yaply-TG-1.0.93.yh-ui.json 并应用，旧版客户端不认识新增目标。切回默认方案使用潮汐基础外观。仅桌面壳真正退出会停止服务，关闭到托盘仍驻留。

新增目标可用于 design.surfaces、states、surfaceMotion 和 parts.target。下表是宿主绑定关系，不接受任意 CSS 选择器。页面目标只匹配实际存在的后代，不包括传送到 body 的弹窗。后者用 dialogs、menus 等独立目标。动态插件使用 screens 或编辑器的 screen:<路由> 节点。

```json
{"surfaces":{"PageChat":{"--yh-bubble-radius":"12px"}},"states":{"PageContactsButtons":{"hover":{"color":"var(--acc)"}}}}
```

目标 | 绑定
---|---
PageChat | `.yh-screen[data-ui-id="screen:chat"]`
PageChatContent | `.yh-screen[data-ui-id="screen:chat"] > *`
PageChatHeading | `.yh-screen[data-ui-id="screen:chat"] :is(.k-header,.settings-heading,.chat-header,.lk-head,.heading)`
PageChatCards | `.yh-screen[data-ui-id="screen:chat"] :is(.k-card,.card,.contact-card,.post-card,.lk-card,.yh-ui-card)`
PageChatButtons | `.yh-screen[data-ui-id="screen:chat"] button`
PageChatFields | `.yh-screen[data-ui-id="screen:chat"] :is(input,textarea,select,[contenteditable=true])`
PageChatLinks | `.yh-screen[data-ui-id="screen:chat"] a[href]`
PageAbout | `.yh-screen[data-ui-id="screen:about"]`
PageAboutContent | `.yh-screen[data-ui-id="screen:about"] > *`
PageAboutHeading | `.yh-screen[data-ui-id="screen:about"] :is(.k-header,.settings-heading,.chat-header,.lk-head,.heading)`
PageAboutCards | `.yh-screen[data-ui-id="screen:about"] :is(.k-card,.card,.contact-card,.post-card,.lk-card,.yh-ui-card)`
PageAboutButtons | `.yh-screen[data-ui-id="screen:about"] button`
PageAboutFields | `.yh-screen[data-ui-id="screen:about"] :is(input,textarea,select,[contenteditable=true])`
PageAboutLinks | `.yh-screen[data-ui-id="screen:about"] a[href]`
PageAccount | `.yh-screen[data-ui-id="screen:account"]`
PageAccountContent | `.yh-screen[data-ui-id="screen:account"] > *`
PageAccountHeading | `.yh-screen[data-ui-id="screen:account"] :is(.k-header,.settings-heading,.chat-header,.lk-head,.heading)`
PageAccountCards | `.yh-screen[data-ui-id="screen:account"] :is(.k-card,.card,.contact-card,.post-card,.lk-card,.yh-ui-card)`
PageAccountButtons | `.yh-screen[data-ui-id="screen:account"] button`
PageAccountFields | `.yh-screen[data-ui-id="screen:account"] :is(input,textarea,select,[contenteditable=true])`
PageAccountLinks | `.yh-screen[data-ui-id="screen:account"] a[href]`
PageBots | `.yh-screen[data-ui-id="screen:bots"]`
PageBotsContent | `.yh-screen[data-ui-id="screen:bots"] > *`
PageBotsHeading | `.yh-screen[data-ui-id="screen:bots"] :is(.k-header,.settings-heading,.chat-header,.lk-head,.heading)`
PageBotsCards | `.yh-screen[data-ui-id="screen:bots"] :is(.k-card,.card,.contact-card,.post-card,.lk-card,.yh-ui-card)`
PageBotsButtons | `.yh-screen[data-ui-id="screen:bots"] button`
PageBotsFields | `.yh-screen[data-ui-id="screen:bots"] :is(input,textarea,select,[contenteditable=true])`
PageBotsLinks | `.yh-screen[data-ui-id="screen:bots"] a[href]`
PageCommunity | `.yh-screen[data-ui-id="screen:community"]`
PageCommunityContent | `.yh-screen[data-ui-id="screen:community"] > *`
PageCommunityHeading | `.yh-screen[data-ui-id="screen:community"] :is(.k-header,.settings-heading,.chat-header,.lk-head,.heading)`
PageCommunityCards | `.yh-screen[data-ui-id="screen:community"] :is(.k-card,.card,.contact-card,.post-card,.lk-card,.yh-ui-card)`
PageCommunityButtons | `.yh-screen[data-ui-id="screen:community"] button`
PageCommunityFields | `.yh-screen[data-ui-id="screen:community"] :is(input,textarea,select,[contenteditable=true])`
PageCommunityLinks | `.yh-screen[data-ui-id="screen:community"] a[href]`
PageConfig | `.yh-screen[data-ui-id="screen:config"]`
PageConfigContent | `.yh-screen[data-ui-id="screen:config"] > *`
PageConfigHeading | `.yh-screen[data-ui-id="screen:config"] :is(.k-header,.settings-heading,.chat-header,.lk-head,.heading)`
PageConfigCards | `.yh-screen[data-ui-id="screen:config"] :is(.k-card,.card,.contact-card,.post-card,.lk-card,.yh-ui-card)`
PageConfigButtons | `.yh-screen[data-ui-id="screen:config"] button`
PageConfigFields | `.yh-screen[data-ui-id="screen:config"] :is(input,textarea,select,[contenteditable=true])`
PageConfigLinks | `.yh-screen[data-ui-id="screen:config"] a[href]`
PageContacts | `.yh-screen[data-ui-id="screen:contacts"]`
PageContactsContent | `.yh-screen[data-ui-id="screen:contacts"] > *`
PageContactsHeading | `.yh-screen[data-ui-id="screen:contacts"] :is(.k-header,.settings-heading,.chat-header,.lk-head,.heading)`
PageContactsCards | `.yh-screen[data-ui-id="screen:contacts"] :is(.k-card,.card,.contact-card,.post-card,.lk-card,.yh-ui-card)`
PageContactsButtons | `.yh-screen[data-ui-id="screen:contacts"] button`
PageContactsFields | `.yh-screen[data-ui-id="screen:contacts"] :is(input,textarea,select,[contenteditable=true])`
PageContactsLinks | `.yh-screen[data-ui-id="screen:contacts"] a[href]`
PageEvents | `.yh-screen[data-ui-id="screen:events"]`
PageEventsContent | `.yh-screen[data-ui-id="screen:events"] > *`
PageEventsHeading | `.yh-screen[data-ui-id="screen:events"] :is(.k-header,.settings-heading,.chat-header,.lk-head,.heading)`
PageEventsCards | `.yh-screen[data-ui-id="screen:events"] :is(.k-card,.card,.contact-card,.post-card,.lk-card,.yh-ui-card)`
PageEventsButtons | `.yh-screen[data-ui-id="screen:events"] button`
PageEventsFields | `.yh-screen[data-ui-id="screen:events"] :is(input,textarea,select,[contenteditable=true])`
PageEventsLinks | `.yh-screen[data-ui-id="screen:events"] a[href]`
PageLakeside | `.yh-screen[data-ui-id="screen:lakeside"]`
PageLakesideContent | `.yh-screen[data-ui-id="screen:lakeside"] > *`
PageLakesideHeading | `.yh-screen[data-ui-id="screen:lakeside"] :is(.k-header,.settings-heading,.chat-header,.lk-head,.heading)`
PageLakesideCards | `.yh-screen[data-ui-id="screen:lakeside"] :is(.k-card,.card,.contact-card,.post-card,.lk-card,.yh-ui-card)`
PageLakesideButtons | `.yh-screen[data-ui-id="screen:lakeside"] button`
PageLakesideFields | `.yh-screen[data-ui-id="screen:lakeside"] :is(input,textarea,select,[contenteditable=true])`
PageLakesideLinks | `.yh-screen[data-ui-id="screen:lakeside"] a[href]`
PageLogs | `.yh-screen[data-ui-id="screen:logs"]`
PageLogsContent | `.yh-screen[data-ui-id="screen:logs"] > *`
PageLogsHeading | `.yh-screen[data-ui-id="screen:logs"] :is(.k-header,.settings-heading,.chat-header,.lk-head,.heading)`
PageLogsCards | `.yh-screen[data-ui-id="screen:logs"] :is(.k-card,.card,.contact-card,.post-card,.lk-card,.yh-ui-card)`
PageLogsButtons | `.yh-screen[data-ui-id="screen:logs"] button`
PageLogsFields | `.yh-screen[data-ui-id="screen:logs"] :is(input,textarea,select,[contenteditable=true])`
PageLogsLinks | `.yh-screen[data-ui-id="screen:logs"] a[href]`
PageMarket | `.yh-screen[data-ui-id="screen:market"]`
PageMarketContent | `.yh-screen[data-ui-id="screen:market"] > *`
PageMarketHeading | `.yh-screen[data-ui-id="screen:market"] :is(.k-header,.settings-heading,.chat-header,.lk-head,.heading)`
PageMarketCards | `.yh-screen[data-ui-id="screen:market"] :is(.k-card,.card,.contact-card,.post-card,.lk-card,.yh-ui-card)`
PageMarketButtons | `.yh-screen[data-ui-id="screen:market"] button`
PageMarketFields | `.yh-screen[data-ui-id="screen:market"] :is(input,textarea,select,[contenteditable=true])`
PageMarketLinks | `.yh-screen[data-ui-id="screen:market"] a[href]`
PagePlugins | `.yh-screen[data-ui-id="screen:plugins"]`
PagePluginsContent | `.yh-screen[data-ui-id="screen:plugins"] > *`
PagePluginsHeading | `.yh-screen[data-ui-id="screen:plugins"] :is(.k-header,.settings-heading,.chat-header,.lk-head,.heading)`
PagePluginsCards | `.yh-screen[data-ui-id="screen:plugins"] :is(.k-card,.card,.contact-card,.post-card,.lk-card,.yh-ui-card)`
PagePluginsButtons | `.yh-screen[data-ui-id="screen:plugins"] button`
PagePluginsFields | `.yh-screen[data-ui-id="screen:plugins"] :is(input,textarea,select,[contenteditable=true])`
PagePluginsLinks | `.yh-screen[data-ui-id="screen:plugins"] a[href]`
PageQuickreply | `.yh-screen[data-ui-id="screen:quickreply"]`
PageQuickreplyContent | `.yh-screen[data-ui-id="screen:quickreply"] > *`
PageQuickreplyHeading | `.yh-screen[data-ui-id="screen:quickreply"] :is(.k-header,.settings-heading,.chat-header,.lk-head,.heading)`
PageQuickreplyCards | `.yh-screen[data-ui-id="screen:quickreply"] :is(.k-card,.card,.contact-card,.post-card,.lk-card,.yh-ui-card)`
PageQuickreplyButtons | `.yh-screen[data-ui-id="screen:quickreply"] button`
PageQuickreplyFields | `.yh-screen[data-ui-id="screen:quickreply"] :is(input,textarea,select,[contenteditable=true])`
PageQuickreplyLinks | `.yh-screen[data-ui-id="screen:quickreply"] a[href]`
PageStickers | `.yh-screen[data-ui-id="screen:stickers"]`
PageStickersContent | `.yh-screen[data-ui-id="screen:stickers"] > *`
PageStickersHeading | `.yh-screen[data-ui-id="screen:stickers"] :is(.k-header,.settings-heading,.chat-header,.lk-head,.heading)`
PageStickersCards | `.yh-screen[data-ui-id="screen:stickers"] :is(.k-card,.card,.contact-card,.post-card,.lk-card,.yh-ui-card)`
PageStickersButtons | `.yh-screen[data-ui-id="screen:stickers"] button`
PageStickersFields | `.yh-screen[data-ui-id="screen:stickers"] :is(input,textarea,select,[contenteditable=true])`
PageStickersLinks | `.yh-screen[data-ui-id="screen:stickers"] a[href]`
PageTheme | `.yh-screen[data-ui-id="screen:theme"]`
PageThemeContent | `.yh-screen[data-ui-id="screen:theme"] > *`
PageThemeHeading | `.yh-screen[data-ui-id="screen:theme"] :is(.k-header,.settings-heading,.chat-header,.lk-head,.heading)`
PageThemeCards | `.yh-screen[data-ui-id="screen:theme"] :is(.k-card,.card,.contact-card,.post-card,.lk-card,.yh-ui-card)`
PageThemeButtons | `.yh-screen[data-ui-id="screen:theme"] button`
PageThemeFields | `.yh-screen[data-ui-id="screen:theme"] :is(input,textarea,select,[contenteditable=true])`
PageThemeLinks | `.yh-screen[data-ui-id="screen:theme"] a[href]`
PageUserbot | `.yh-screen[data-ui-id="screen:userbot"]`
PageUserbotContent | `.yh-screen[data-ui-id="screen:userbot"] > *`
PageUserbotHeading | `.yh-screen[data-ui-id="screen:userbot"] :is(.k-header,.settings-heading,.chat-header,.lk-head,.heading)`
PageUserbotCards | `.yh-screen[data-ui-id="screen:userbot"] :is(.k-card,.card,.contact-card,.post-card,.lk-card,.yh-ui-card)`
PageUserbotButtons | `.yh-screen[data-ui-id="screen:userbot"] button`
PageUserbotFields | `.yh-screen[data-ui-id="screen:userbot"] :is(input,textarea,select,[contenteditable=true])`
PageUserbotLinks | `.yh-screen[data-ui-id="screen:userbot"] a[href]`
SectionAbout | `.settings-page[data-settings-section="about"]`
SectionAccount | `.settings-page[data-settings-section="account"]`
SectionAdvanced | `.settings-page[data-settings-section="advanced"]`
SectionAppearance | `.settings-page[data-settings-section="appearance"]`
SectionChats | `.settings-page[data-settings-section="chats"]`
SectionConnection | `.settings-page[data-settings-section="connection"]`
SectionEditor | `.settings-page[data-settings-section="editor"]`
SectionFiles | `.settings-page[data-settings-section="files"]`
SectionGeneral | `.settings-page[data-settings-section="general"]`
SectionLinks | `.settings-page[data-settings-section="links"]`
SectionMedia | `.settings-page[data-settings-section="media"]`
SectionNotifications | `.settings-page[data-settings-section="notifications"]`
SectionPlugins | `.settings-page[data-settings-section="plugins"]`
SectionProfile | `.settings-page[data-settings-section="profile"]`
SectionSecurity | `.settings-page[data-settings-section="security"]`
SectionUi | `.settings-page[data-settings-section="ui"]`
PageLogin | `.login-wrap`
LoginPanel | `.login-card`
PageDesktopLock | `.desktop-lock-transition,.desktop-lock`
PageEditor | `.community-editor`
PageAssistant | `.floating-ai`
PageVideo | `.floating-video-player`
PageVoice | `.call-panel`
LoginLogo | `.minimal-login .brand`
LoginTitle | `.minimal-login h1`
LoginTabs | `.minimal-login .tabs`
LoginTab | `.minimal-login .tabs button`
LoginForm | `.minimal-login .login-fields`
LoginInput | `.minimal-login input:not([type=checkbox])`
LoginPassword | `.minimal-login #minimal-password`
LoginCaptcha | `.minimal-login .sms-challenge`
LoginSubmit | `.minimal-login button.main`
LoginError | `.minimal-login .err`
LoginRegister | `.minimal-login .register-link`
LoginAccounts | `.minimal-login .login-switcher`
LoginAccountCard | `.minimal-login .saved-account`
LoginFooter | `.minimal-login .account-footer`

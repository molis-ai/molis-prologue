# ui-control

> 层：模块层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/modules/ui-control/`](../../../../docs/product/requirements/modules/ui-control.md)
> 进入队列：第 19 段

## 唯一职责

受控地观察界面并动作：看、点、打字。

## 不拥有

不是产品自己的 UI 框架。换执行位置不改语义，不因「在容器里」跳过门。

## 可配与可换

1. **有没有一段执行逻辑，第二家 App 或另一个场景几乎一定要换掉？** 有两处，都是**构造参数上的插件缝**，不占 `SLOT_NAMES`（那张表是终态的）：`UiSurface`——一台能被观察和操作的界面，浏览器和桌面实现**同一份**，SDK 自己不带任何一个，由 App 或插件经 `runtime.surfaces.attach` 挂上；`redactScreenshot`——截图脱敏器，SDK 认不出屏幕上哪一块是密码框，所以它不假装认得（经 `createRuntime({ surfaces })` 交进来）。`UiSurface` 上有两个**可选**的口也归驱动：`readiness()`（现在能不能用，不能用是哪一种）和 `assess(action)`（这一下做了收不回吗）——驱动最清楚，这一册判不了。
2. **哪些阈值是当前场景的习惯？** 观察的新鲜期（缺省两分钟，原十秒）、单次观察的字节上限（`UiLimits`，经 `createRuntime({ config: { "ui-control": { observationTtlMs, maxObservationBytes } } })` 传）。截图策略（脱敏 / 原图）也在这一档，**默认脱敏**。截图超了字节上限整张按整数倍缩小（`core/screenshot-fit.ts`，只认 8 位不隔行 PNG；带透明度的按透明度加权），倍数记在 `Observation.shrunkBy`；解压后字节（含每行过滤字节）上限 256 MiB 是物理底线（`L5`），不可配。缩图在脱敏之后，所以 `redactScreenshot` 的遮罩**必须是不透明覆盖**（换掉颜色、透明度拉满），不能只把透明度调成零。
3. **哪几样绝对不能配掉？** 动作过副作用链；观察过期或页面跳走就不许点；关掉之后动作次数为零；页面内容只以引用出现；**那一刻的页面身份原样比对，且不跟着观察记录外流**；**每一笔动作的策略主体里带着「对谁动手」**，而且按精确值比，不按前缀；**看也过规则，而且门在拿字节之前**（规则说「问」时，带了等人的门 `gate` + `now` 就照常问一次——这一眼成一笔 `read` 走同一条副作用链，派出前再核一遍那一家和那一页、按此刻的 scope 再过一次规则，人批了派出那一下才拿字节；没带门照旧当场拒）；**切应用按目标应用判，切过之后旧观察不作数**；**驱动说「现在不行」时字节数和动作数为零，拒绝不自动重试、不算做成**；**驱动说收不回或判不出来的那一下归 `destructive`**；**整家的批准盖不住上传，跨源跳页按目的地判**。
4. **人在界面上能改的是哪几样？** 允不允许这一次动作、「这一轮里在这个应用里都准」——那是审批那条链上的事，归消费 App 的 UI（后者经 `runtime.effects.remember(rule, { run })`，主人在副作用与策略）。

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**观察与动作已完成**（第 19 段）：`core/control.ts` 装配目标入口，`surface.ts` 维护合同与动作校验，`control-operations.ts` 依次观察、准备和执行，`control-state.ts` 维护同一套目标索引与关闭/释放。事实仍只归此 owner，不另建审批链。

目标的最终释放由同一 owner 提供 `detach`（原 `close` 仍保留关闭项，不删除历史 `Effect`/`Pending`/`Resource` 事实；`shutdown` 封口新的 `attach`/`detach` 同时保留未 `detach` 的 `closed` 行）。取消原待审、在途准备及派发检查均通过 `prepare(..., assertCurrent)` 同步提交围栏落实（围栏抛错或返回 Promise/thenable 时均在 `Host.commitBatch` 之前拒收；未知准备失败标记阻断同指纹重复提交）。生命周期边界不可配置掉，不增加插件槽或第二套审批。

**接在装配根上，公开入口是 `runtime.surfaces`**，闭集里有 `surface-list` / `surface-observe` / `surface-act` 三样给模型用。这一步是一次明写的决定（`reachability.test.ts` 上那条断言逼出来的）：**「对谁动手」归策略管，而规则表住在 Runtime 上**——接线留给场景，等于每个场景各接一条副作用链。挪上来的是接线，不是驱动。

**会话归属与没有根的运行**（Molis 侧栏，2026-09-30；2026-11-29 113-7 `PS-08` 起不再有 App 模式）：`attach(surface, { owner })` 让一台界面只归一条会话——别的会话在 `surface-list` 里看不见它，拿它的目标或观察也会被拒；不给 `owner` 仍是谁都能用。三样 `surface-*` 和其他系统工具一样，有没有 `rootRef` 都可点名，开跑时不看此刻挂没挂界面。文字类观察只按有效工具观察预算内联，框在 `untrusted-page-content` 里，翻页复用原文资源并在每次使用时核对原目标是否还可用；截图仍只回引用。`surface-act` 落到「问人」时经工具门停下来等答复，等人的时间不计入观察新鲜期，页面身份与 scope 照样在执行前逐项核。

**浏览器和桌面共用一份 `UiSurface`**——这就是「同一套合同」落在代码上的样子，而且这一册不认识任何一个自动化库（净室笔记：不学 Playwright 品牌绑死）。**驱动由 App 或插件提供，SDK 自己不带任何一个。**

核四样才动手：目标还开着吗、观察还新鲜吗、**那一页还是那一页吗**、**它还属于刚才那一家吗**。第三样和前两样是两回事——一个五秒前的观察可能还新鲜，但那一页已经换了，而一次按坐标的点击在跳走之后点到的是另一个东西。第四样又和第三样是两回事：身份是驱动自己定义的不透明串，一台拿标签页 id 当身份的驱动跳站之后照样对得上，而规则是照着 `scope` 判的——判过之后它就不许再变。

`scope` 和 `identity` **是两样东西，两个方向换都错**：前者粗粒度、有含义、进得了回执（浏览器只到 origin，还没打开网站的空白页报 `about:blank`；桌面是 bundle id / AUMID / 签名主体，**不收路径**——按文件位置认应用是可伪造的）；后者不透明、精确、不外流。拿身份当 scope，那个 `?token=` 会从策略主体漏进副作用账；拿 scope 当身份，origin 在站内跳转时不变，于是 `?page=1` 和 `?page=2` 算成同一页。

**桌面一次只对一个应用**（2026-10-09）。桌面界面有一个目标应用：观察只看它自己的窗口，动作只落在它的窗口里，scope 就是它的身份；还没有目标时报 `DESKTOP_NO_APP_SCOPE`（`desktop:no-app`）。换目标是有类型的动作 `{ what: "app", app }`，**策略主体的 scope 是要切过去的那个应用**——否则一条拒绝某应用的规则拦不住「切进去」，对 A 的批准也会顺手放过「切到 B」；浏览器上没有这一种，这一册当场拒。切过之后这一册自己记的「第几次切换」变了，之前的观察一律不作数（不靠驱动的身份变没变）。落点在目标之外（被别的窗口盖着、拖出了这个应用）由驱动在动手之前拒，理由是 `outside-target`。这几条驱动义务写在 `UiSurface` 的注释上。

**浏览器能换个宽度看**：`{ what: "viewport", width, mobile }` 让这一页按给定宽度重新排，高度和像素密度归驱动。它归 `read`（只看不碰），桌面上当场拒。换过之后坐标全变了，所以和切应用一样，之前的观察一律不作数。

**人正在用时给模型的那一句是「再看一次」**：App 可以在 `tool-before` 钩子里让这一次观察一直等到人交还，那一眼回来就是新鲜的；App 不等的话第二次照样被拒，模型就停下等人。

**驱动说「现在不行」是一等的拒绝**：`driver-unavailable` / `person-present` / `screen-locked` / `outside-target`。`readiness()` 在拿字节之前、动手之前各问一次（观察时排在规则那道门后面，动手前那一次和另外几样核在一起；准备不问——一时的「锁着」不该盖掉一条长期的拒绝），答不上来按 `driver-unavailable` 办；驱动也能中途抛 `createSurfaceRefusal(reason, { partial })`——可能已落了一部分的那一笔进对账。回执上的 `refused` 是机器可读的理由；`surface-observe` / `surface-act` 给模型的话按理由各有一句怎么办，而且是一次失败，不是一次成功。

**做了收不回的动作**：`assess(action)` 在进链之前问；说收不回的那一笔归 `destructive`，摘要里写着收不回，记住时只记那一个动作；判不出来（抛了、答得不成形）按收不回办。

第三样那个身份**记在册子里，不在交给 App 的观察记录上**：原文是驱动报回来的，浏览器里就是完整 URL，`?token=` 常待在那儿——和 `redactSurfaceError` 挡的是同一个来源同一个字符串，一册之内不该只关一扇门。比对仍然**照原文**：脱敏之后再比，`?page=1` 和 `?page=2` 会算成同一页。只放过一样不换页的差别（`sameIdentity`，2026-11-30 `PL-34`）：浏览器上 http(s) 身份里的追踪参数（`utm_*`、`gclid`、`fbclid`、`msclkid` 等）。片段（`#…`）一律按原文比——单页应用常拿它当路由（`#inbox`、`#/sent`），认不出哪段只是锚点。交给驱动的 `UiExpectedTarget.identity` 仍是原文。

## 旧实现做过什么（行为参考）

下面是 `ui-control` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **观察。** observation-kind：dom、accessibility-tree、screenshot、window-metadata。observe 留下回执，**不是把整棵 DOM 当聊天记录存**。
- **动作。** pointer、key、text、navigate、wait。先 prepare 成 action-intent（带过期），再 commit。回执记对哪一个 view、产生了什么 effect。文本走资源引用，不把长文散在意图里。
- **动作仍然是副作用**，要过策略/审批，不因为是「点一下」就跳过授权。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

An attaching owner may supply synchronous `UiSurface.assertCurrent()` for its original round authority. The existing target/epoch fences invoke it before new observations, proposals and dispatch, including the EffectChain's final storage check. Promise-returning guards are refused. Composition retains that exact target guard for the system tool's typed-resource publication and observation-body delivery. A failed check denies the operation without implicitly closing or detaching the target; explicit lifecycle calls still own cleanup.

Original observation identity/scope travels in a frozen `UiExpectedTarget` through `observe`, `assess`, and `perform` (carrying original identity/scope plus a synchronous target/epoch/cancellation check). Drivers must compare it and carry the synchronous check through their awaits and final native read/input boundary; `app-switch` invalidates prior observations and allocates a new epoch only for its own dispatch. Trusted approval adapters use `reviewTarget(exactEffectRef)` to locate the original pending plan (rejecting wrong kind/revision, non-awaiting, cancelled, stale, detached, and shutdown plans; its guard remains valid after acceptance for the original plan only). Single-call `cancelled` predicates belong to that `observe` or prepared plan (ORed with `perform`'s predicate; invalid predicates fail closed) and are never global surface state. First accepted preparation fixes the internal effect ref/plan before cleanup/approval waits; shutdown seals new approval-tail cancellations and drains already-accepted ones without waiting on external callbacks.

截图默认只回引用。驱动给了 `UiSurface.showsModel(asking)` 并回 `true` 时，存下的那一份（脱敏、缩小之后的）附在那次 `surface-observe` 的结果里；`asking` 是来看的会话和 Run，子会话用的可能是另一个模型。不给、回别的或抛错都当看不了，观察照常成功。图放进 Host 暂存的这段时间里目标被解绑，图不发，那次调用失败。

观察的字节数由 App 或场景指定，默认不叠加 4 MiB 拒绝。资源库约束照常适用。工具和直调共享目标、观察、动作与审批，每次准备冻结自己的附图预算。截图策略及脱敏器仍属于应用。

文字及文件路径预算在 config.tool.surface 显式指定，不影响真实资源容量或路径安全。菜单、节点与应用身份按有效形状和精确值判断，不截取后匹配。模型的单击、双击、三击协议避免驱动把更多次点击改成其他动作。

完整动作和观察引用共同确定提案身份。翻页的查询、片段及其他动作参数参与身份，展示摘要仍按原规则省略敏感内容。取消和目标变化仍在执行前复核。

模型发出的观察在策略要求询问时会进入原 Run 的审批。批准后再核身份、范围、时钟和取消，拒绝不读画面。直接观察未提供等待入口时，要求询问的操作仍不执行。

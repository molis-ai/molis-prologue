# kernel

> 层：内核层 · 终态分包的一员，不可增删改名
> 需求主人：无对应分册（架构要求的落点）
> 进入队列：第 1～4 段（随主链出现）

## 唯一职责

全模块共用的最小共同语言：应用/Runtime 身份值对象、Host 给的时钟读数、不透明引用、密钥字节的搬运与擦除、公开错误码与错误类型，以及跨过 JS 32 位定时器上限（约 24.85 天）的分段定时 `armBoundedTimeout`——超过上限的延时分段挂接，不在 1ms 后提前触发。内部 `createWakeTimer` 用单调计时比较同一个计时器的相对延时，保留最早的唤醒，不产出业务时间（`L5` 物理底线，不是业务上限）。

## 不拥有

任何状态机、任何 I/O。不认识 Session、Agent 或 Host 实现。审计投影和脱敏归 `observability/`——这里只提供错误的形状。认得出的密钥长什么样只有一份：`SECRET_TOKEN_SHAPES`（`core/secret-shapes.ts`），各处脱敏都从它来，App 自己脱敏时也从公开出口引用，不另抄一张。写前拦截（`workspace/core/secrets.ts`）误拦的代价不同，有意更窄。

Host 时钟与依赖注入使用的既有 `ClockReading` 类型经 kernel API 和 SDK 根入口公开；类型公开不授予读取系统时钟或其他 Host 能力。

## 可配与可换

- **槽（可换执行逻辑）：** **不设槽。** 这是共同语言，不是策略。
- **可配：** 无。这个模块没有随场景变的阈值。
- **不可配（硬边界）：** 引用不透明、错误码闭集、密钥字节搬运与擦除。

判据见 [architecture.md §16.5](../../../../docs/product/architecture.md#165-每个模块开工前必答四问写入模块-readme可配与可换与短合同)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

- `core/error.ts` 的内部判断 `isSafeHttpStatus` 只接受 400 到 599 的整数。错误对象、模型失败回执和事件账读写共用它。
- `core/identity.ts` — 应用身份、不透明引用，以及插件 / 场景包 / 技能共用的**包身份与来源**：身份是一个非空 `id`（`isPackageIdentity`，推荐 UUID，不锁反向域名、没有版本号，同名展示可以重复）；来源是共享的 `PackageSource`（`inline` / `directory` / `git`，Git 收分支、标签或提交），只是出处，不分信任档。`versionedKey`（`id@version`）只剩函数契约和目标两处还在用。

## 旧实现做过什么（行为参考）

下面是 `kernel` 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **谁、哪一版。** `ExactRef` 是 kind + id + revision；`OwnerScope` 是 appId + ownerSubjectId。Runtime 身份由 App 身份和 Host 握手拼出来，JS 不能自己签发 owner。
- **把值钉成同一串字节。** canonical-json / canonical-integer、sha256、atomic-commit-fingerprint。同一份对象在哪台机器上都哈希成一样，对账才有意义。
- **时间不能倒着走。** `ClockReading` 带墙钟、单调钟和 fingerprint，对不上就 `CLOCK_UNSAFE`。
- **secret-ingress 在类型上就没有读回。** 明文只在进 Host 的那一瞬间存在。
- **共用错误与共用消息形。** runtime-error 统一 code / retry / recovery；effect-identity 把副作用输入收成规范哈希，避免同一意图算成两个。
- 旧 kernel 里的 `AtomicStorePort` / Journal / Lease 口现在归 `host/`；`compiled-schema` 归 `function/` 与 `app-data/`；`model-input` 消息零件归 `model/`。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

需要核对已派发操作时，PrologueError.subject 可携带该写主人已知的不可变精确引用。凭该引用仍须按原权限查对象，错误文本不充当查询键。

来自外部的表达式由 `PatternExecutor` 负责执行。内核定义语法校验、取消与按行匹配合同。Host 插件按环境提供执行，模式只作为数据传入，读取和写入仍归原主人。

SourceCitation 只标识源、版本及块，供上下文与来源模块交换。是否可读、引用是否仍有效由来源模块判定。

内部的 operationDigest 为需要精确区分操作的主人复用 UTF-8 JSON 内容摘要。各主人负责固定字段、确定前缀和决定可展示的内容。

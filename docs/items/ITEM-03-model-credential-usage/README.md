# ITEM-03-model-credential-usage

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## 相关但不属于本 Item

- Prompt cache 控制 / usage 归一 / compaction 后失效：**[ITEM-33](../ITEM-33-prompt-cache-usage/README.md)**（M-11 / R11）。本 Item P0 adapter 仍不实现 prompt cache。

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-03-001](./work-orders/WO-ITEM-03-001.md) | `ready` | `blocked` |
| 2 | [WO-ITEM-03-002](./work-orders/WO-ITEM-03-002.md) | `ready` | `blocked` |
| 3 | [WO-ITEM-03-003](./work-orders/WO-ITEM-03-003.md) | `ready` | `blocked` |
| 4 | [WO-ITEM-03-004](./work-orders/WO-ITEM-03-004.md) | `ready` | `blocked` |
| 5 | [WO-ITEM-03-005](./work-orders/WO-ITEM-03-005.md) | `ready` | `blocked` |
| 6 | [WO-ITEM-03-006](./work-orders/WO-ITEM-03-006.md) | `ready` | `blocked` |
| 7 | [WO-ITEM-03-007](./work-orders/WO-ITEM-03-007.md) | `ready` | `blocked` |
| 8 | [WO-ITEM-03-008](./work-orders/WO-ITEM-03-008.md) | `incomplete` | `blocked` |
| 9 | [WO-ITEM-03-009](./work-orders/WO-ITEM-03-009.md) | `incomplete` | `blocked` |
| 10 | [WO-ITEM-03-010](./work-orders/WO-ITEM-03-010.md) | `incomplete` | `blocked` |
| 11 | [WO-ITEM-03-011](./work-orders/WO-ITEM-03-011.md) | `incomplete` | `blocked` |
| 12 | [WO-ITEM-03-012](./work-orders/WO-ITEM-03-012.md) | `incomplete` | `blocked` |
| 13 | [WO-ITEM-03-013](./work-orders/WO-ITEM-03-013.md) | `incomplete` | `blocked` |
| 14 | [WO-ITEM-03-014](./work-orders/WO-ITEM-03-014.md) | `incomplete` | `blocked` |
| 15 | [WO-ITEM-03-015](./work-orders/WO-ITEM-03-015.md) | `incomplete` | `blocked` |
| 16 | [WO-ITEM-03-016](./work-orders/WO-ITEM-03-016.md) | `incomplete` | `blocked` |
| 17 | [WO-ITEM-03-017](./work-orders/WO-ITEM-03-017.md) | `incomplete` | `blocked` |
| 18 | [WO-ITEM-03-018](./work-orders/WO-ITEM-03-018.md) | `incomplete` | `blocked` |
| 19 | [WO-ITEM-03-019](./work-orders/WO-ITEM-03-019.md) | `incomplete` | `blocked` |
| 20 | [WO-ITEM-03-020](./work-orders/WO-ITEM-03-020.md) | `incomplete` | `blocked` |
| 21 | [WO-ITEM-03-021](./work-orders/WO-ITEM-03-021.md) | `incomplete` | `blocked` |
| 22 | [WO-ITEM-03-022](./work-orders/WO-ITEM-03-022.md) | `incomplete` | `blocked` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

`WO-ITEM-03-006` 的技术设计已经闭合，但必须等待 `WO-ITEM-03-005` 与 `WO-ITEM-02-008` 同时 accepted 才能执行。它只拥有 Credential domain 到 accepted SecureContent Port 的两个 TypeScript 文件；真实 Tauri/Rust、Keychain、AEAD、ACL 与 native ledger 仍由 ITEM-02 唯一拥有。

`WO-ITEM-03-007` 现为 `ready / blocked`：它只实现Model typed CRUD/catalog；provider以Model revision内的validated `ProviderAdapterBindingV1`持久化，purpose以同一`model` registration/ledger内的bounded singleton catalog做weak binding。Definition/Patch/Filter/Summary、preimage、error、FX-005、五文件allowlist与focused argv均已冻结。Model只硬编码CTR-ITEM-03-003 no-active declaration，target-row adapter由`WO-ITEM-06-004`唯一交付，因此两者不存在registration/adapter互等。执行只等待`WO-ITEM-03-001`、`WO-ITEM-06-003/004`真实source accepted（`WO-ITEM-02-003`已done）；freeze/use guard精确留给仍为`incomplete / blocked`的WO-008及其`WO-ITEM-06-005`前置。不得用Map、latest/name lookup、第二registry或多行伪事务替代。

`WO-ITEM-03-008` 已完成逐任务审计并写出目标API、控制顺序、错误优先级、race/crash矩阵、独立fixture与focused命令，但仍为 `incomplete / blocked`：CTR-ITEM-06-005 frozen truth、ITEM-03 resolution identity、Provider attachment单owner、ITEM-12 capability proof、ITEM-04/10 dispatch guard及ITEM-03 focused fixture尚未形成accepted source fixed point。执行者不得按WO中的待上收候选先写产品代码。

`WO-ITEM-03-009` 已完成multipart逐任务审计并写出untrusted input→resolved message两层schema、ResultResource metadata-only binding需求、role/Tool grammar、preimage、purge race、FX-021与focused命令，但仍为 `incomplete / blocked`：`WO-ITEM-04-007`尚未冻结resource use binding/guard，ITEM-03当前caller-owned mediaType与错误表未收敛，且三个Provider `1.0.0`均明确拒绝resource而Plan没有M-07 P0 adapter consumer。不得在本WO读取body/path、修改text-only adapter或创建第二resource/use owner。

`WO-ITEM-03-010` 已完成ModelCall逐任务审计并写出single orchestrator、options/Tool preimage、Operation/Attempt fence、两阶段dispatch、single-terminal、crash/response-loss矩阵、FX-006/FX-016与focused命令，但仍为 `incomplete / blocked`：ITEM-04 snapshots缺调用所需revision/prepare outcome且Operation/Event/Resource producer WOs未冻结，WO-008/009 guards未accepted，Tool freeze、safe正文流、ACT-012 dispatch outcome和ACT-011 typed-result seam均未形成source fixed point。不得在本WO创建第二Operation/Event/Resource/Tool owner、直接联网或用JS latch/Map补持久化语义。

`WO-ITEM-03-011` 已完成structured-output逐任务审计并写出ModelCall output plan/receipt、native-required与validated-json encoding、syntax→schema→semantic顺序、Contract/attachment/resource guards、invalid-body retention、crash/restart矩阵、FX-007与focused命令，但仍为 `incomplete / blocked`：ITEM-05唯一Contract/schema/validator producer WOs未冻结且当前semantic callback只支持ProductFunction context，`JsonSchema` owner、Provider schema profile、WO-010 output seam和ITEM-04 validation-read/terminal binding均未形成source fixed point。不得在ITEM-03创建第二schema engine/validator registry、直接读Resource repository或把未验证值cast为typed result。

`WO-ITEM-03-012` 已完成真实Model network Host逐任务审计并写出两阶段prepare/execute/inspect/cancel Port、fixed route与request/guard/dispatch preimage、native at-most-once ledger、DNS/TLS/Policy/credential/fence控制顺序、crash/response-loss矩阵、FX-022与focused TypeScript/Rust命令，但仍为 `incomplete / blocked`：现有CTR-004仍是一阶段dispatch，WO12-005/006未冻结network enforcement，ITEM-02固定16-command Host没有network capability/typed bridge/ACL，P0 built-in route/auth与compatible locator姿态未决，Credential token/Attempt fence/native ledger/stream wire也没有accepted source fixed point。不得在本WO direct invoke/fetch、扩Host manifest/ACL/Cargo、从环境或Model名猜endpoint、创建第二Policy/credential/Operation owner或在unknown窗口重发。

`WO-ITEM-03-013` 已完成P0 immutable usage/cost逐任务审计并写出token与cost分离的closed receipt、frozen pricing与bigint half-up算法、append-once repository/codec、deterministic ref/preimage、terminal binding顺序、crash/response-loss矩阵、FX-008与focused命令，但仍为 `incomplete / blocked`：当前Plan把terminal后append与ITEM-04 terminal原子usage refs写成循环，WO04-004未冻结revision/terminal source，WO06-003只读Admin query不是usage append owner，CTR-005缺time/digest/pricing/codec，WO008无frozen price，ITEM11 estimated observation和one-Attempt ledger也未形成accepted source fixed point。不得把Usage注册成Admin资源、Application direct Store、读取current Model价格、以float/0表示unknown、terminal后回写Attempt或让未绑定receipt进入Budget/query。

`WO-ITEM-03-014` 已完成P0 Model availability逐任务审计并写出configuration-readiness边界、closed五态/reason/digest、单raw-page bounded parallel、Clock/cursor/error优先级、restart/race矩阵、exact 42-case FX-010与focused命令，但仍为 `incomplete / blocked`：WO008没有无session/无bundle的readiness source，CTR-ITEM-06-006没有零lease/callback的read-only attachment inspect，CTR-007的open reason/P1 diagnostic/states cursor binding与Plan四文件/Clock/focused gate尚未收敛。不得用resolution/attachment lease探活、创建availability cache/第二cursor/registry、执行network diagnostic或把unknown/last-known-good当ready。

`WO-ITEM-03-015` 已完成P1 explicit Model diagnostic逐任务审计并写出fixed one-token/reasoning-disabled profile、normal Operation typed projection、closed receipt/error/preimage、Policy/Host/usage控制链、cancel/timeout/crash矩阵、exact 48-case FX-011与TS/Rust focused命令，但仍为 `incomplete / blocked`：ITEM-04没有`model_diagnostic`与safe projection/recovery source，WO010/012/014未accepted，current Provider版本没有可证明的reasoning-disable capability，Plan的独立diagnostic repository会形成第二lifecycle且Cargo target尚不存在，真实请求的usage/budget也未绑定。不得用省略reasoning字段、独立testing/terminal store、floating Promise、direct network或history→availability feedback补实现。

`WO-ITEM-03-016` 已完成P1 explicit Model fallback逐任务审计并写出canonical failed Operation/Attempt evidence、single-page候选、selected-only confirmation、closed schema/preimage/error、Policy/compatibility重验、crash/race矩阵、exact 52-case FX-012与direct Node/Vitest/ES2024 gates，但仍为 `incomplete / blocked`：`WO-ITEM-04-014-A`没有typed failure/retry projection，CTR-ITEM-04-008只接受自由override fingerprint，WO008/010/011/014与ITEM-12 authorization尚未形成accepted source，current caller-supplied failure/capabilities/resolution、single-use cursor和无owner的`idempotencyReplay`也无法证明。不得保存advice/confirmation、为每个candidate创建resolution、自动翻页/retry/failover、接受caller proof，或让confirmation直接创建Operation/Attempt/Provider请求。

`WO-ITEM-03-017` 已完成P0 Runtime/Session UsageBudget逐任务审计并写出trusted ModelCall maximum、multi-budget durable reservation、terminal settle/release/reconcile、closed schema/preimage/error、owner交集、crash/race矩阵、exact 76-case FX-013与direct Node/Vitest/ES2024 gates，但仍为 `incomplete / blocked`：WO013 immutable usage/terminal binding未accepted，current caller-supplied receipt/proposed maximum可漏报低报，ITEM06 matrix没有`usage-budget` registration，Plan缺唯一ledger Port/production transaction，ACT010/ITEM04没有budget guard，ITEM11 tokenizer、frozen pricing与ITEM08 Run-budget对齐也未形成source fixed point。不得把unknown算0、用read-only evaluate授权dispatch、direct AtomicStore/Map逐row伪造原子账本、释放未知dispatch reservation、暂停/停止Run或创建第二Usage/Agent-budget owner。

`WO-ITEM-03-018` 已完成P1 ordered multi-Provider automatic failover逐任务审计并写出default-disabled immutable policy、unique-provider exact targets、closed failure evidence、same-Operation/new-Attempt推进、fresh resolution/guard、attempt/total liability、atomic CAS、crash/restart矩阵、exact 80-case FX-009与direct Node/Vitest/ES2024 gates，但仍为 `incomplete / blocked`：ITEM04没有原子终结失败Attempt并创建下一Attempt的命令/identity/projection，ACT010将unsafe Provider failures压成粗码且没有P1 integration seam，ACT013/017 usage-budget truth未accepted，current enabled/identity/duration/Retry-After/三文件scope也未收敛。不得在policy service dispatch或写Operation、信任`retryEligible` boolean、复用旧resolution/guard/budget、在partial/unknown后切换、skip stale target、用timer/Map补恢复或修改P0/public facade。

`WO-ITEM-03-019` 已完成P0 Model public facade/TestKit/consumer逐任务审计并写出five-service facade、exact P0/P1 split、named export/source-owner矩阵、capability-honest TestKit、four baseline preimages、crash/concurrency边界、exact 76-case FX-022与direct Node/Vitest/ES2024 gates，但仍为 `incomplete / blocked`：ITEM02 Runtime/attachment没有Model facade publish/read机制，current P0 call/error混入P1，Model provider binding无public producer，WO013/014/017 public types未accepted，Plan四文件缺contract test，TestKit缺ITEM04/Host/Policy composition，ITEM01 model/testing entrypoint仍unavailable且example无public-package compile gate。不得用export-star/alias/ambient type、global registry、unsafe evaluate、empty entrypoint、relative/deep import、Mock安全声明或修改package/API Report补实现。

`WO-ITEM-03-020` 已完成additive P1 Model public/testing facade逐任务审计并写出same-module six-service projection、P0/P1 ModelCall与error隔离、exact named source-owner manifest、single-composition P1 TestKit、four additive preimages、crash/concurrency边界、exact 88-case FX-023与direct Node/Vitest/ES2024 gates，但仍为 `incomplete / blocked`：WO019尚无accepted P0 baseline/Runtime acquisition，WO015/016/018/021/022 source designs仍blocked且与current Contract漂移，P1 TestKit/ITEM01 aggregation也无accepted source。不得修改P0五文件或重签baseline、export-star/alias/ambient/module augmentation、外挂第二Runtime、公开internal Port/evidence、伪造Host/network安全或修改package/API Report补实现。

`WO-ITEM-03-021` 已完成P1 Usage detail/trend query逐任务审计并写出terminal-bound receipt交集、Runtime-owner read-only projection Port、half-open time/exact Model/provider filter、snapshot/single-use cursor、bigint aggregate/fixed buckets、closed schema/preimage/error、response-loss/restart/race矩阵、exact 84-case FX-015与direct Node/Vitest/ES2024 gates，但仍为 `incomplete / blocked`：WO013 immutable receipt及WO04-004 terminal binding未accepted，ITEM-04没有跨Session Runtime-owner Usage membership projection，current receipt/query/summary缺time/digest/trend且reported-cost语义与WO013漂移，Plan三文件也没有Domain/Port owner，ACT020/Runtime/package acquisition尚未闭合。不得直接扫receipt Store、让orphan/nonterminal receipt可见、自建第二索引/cursor、silent reopen drifted window、读取current Model/pricing、把unknown当0或写receipt/Attempt/Budget/Event。

`WO-ITEM-03-022` 已完成P1 local/custom OpenAI-compatible endpoint逐任务审计并写出Host-only locator/profile proof、public HTTPS与verified loopback规则、closed auth/route、typed Admin+native dual-ledger、P0-isolated weak Model binding、resolve/retire线性化、closed schema/preimage/error、crash/restart/race矩阵、exact 96-case FX-014与direct Node/Vitest/ES2024/Rust gates，但仍为 `incomplete / blocked`：ACT012/ITEM12 network enforcement未accepted，ITEM02固定Host没有endpoint/network capability且仓库无Rust workspace，WO06-005/006与Provider/Model producer未执行，current `bindModel→ModelMutationReceipt`会破坏P0 Model baseline，local no-auth与强制credential也尚未裁决，Plan七文件缺Admin registration/Tauri adapter。不得公开或重解析executable URL、direct invoke/fetch、改P0 Model/Resolution、自建第二Policy/Model owner、把registration DNS当dispatch授权、在stale/unavailable时fallback Provider default，或用scripted/孤立Rust module冒充Host安全。

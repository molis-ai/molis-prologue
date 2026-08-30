# WO-ITEM-27-008 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-27` / `ACT-ITEM-27-008` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |

## 当前结论

**不可开始开发。** 不得标 `ready/ready`。008-A只关闭了Memory application facade；02-015-B已交付013所需single-record SecureContent stage/recovery，2026-08-28 ITEM-12/02 amendment也已关闭CTR-12-005 applicability。008父ACT当前只因跨行batch/terminal replay/restart inspection及其exact adapter/capability/ACL surface未由foreign owner冻结而继续blocked。

| 精确 blocker | Owner | 状态 |
|---|---|---|
| canonical Host capability/command/resource 未冻 | ITEM-02 | manifest 无 `app-data@1`；`storage.atomic@1` 只有单行 commit。ITEM-02 必须选择并接受唯一方案，冻结 command、ACL、JS→Tauri→Rust owner；ITEM-27 不得代拟 exact ID |
| production atomic batch/restart inspection 未冻 | ITEM-02 | 005 `commitAtomic` 仍是 Memory-only；必须由同一 AtomicStore transaction owner 提供跨行全成全败、durable idempotency ledger、terminal replay 与 inspect/reconcile，禁止 JS 循环 commit |
| production single-record SecureContent stage topology | ITEM-02 | `CTR-ITEM-02-030` / `WO-ITEM-02-015-B`已交付004/013所需`beginStage/inspectStage/publish/listUnpublished`与restart inspection；secure body/key/stage ledger继续归SecureContent owner。该行已关闭，但不得冒充跨行batch |
| `CTR-ITEM-12-005` 对 internal persistence 的适用性 | ITEM-12 + ITEM-02 | 2026-08-28 amendment已关闭：internal persistence不创建第二Effect/Policy/Approval，适用的外层命令authority不得绕过；12-005其余OS/same-command/capability范围仍blocked但不再是008/013 applicability blocker |
| exact ITEM-27 batch adapter surface/allowlist/fixture 未冻 | ITEM-27 | 只能在跨行batch foreign Contract accepted后冻结；此前不得把`app-data@1`缺口标签、single-record stage或Policy amendment当作完整008 Contract |

Memory-only 门面已由独立 `008-A` 切片关闭且 Host N/A；不能把它或本 stub 标 ready。10-002 / 12-005 / 13-004 不得借本页标 ready。

独立切片 [`WO-ITEM-27-008-A`](./WO-ITEM-27-008-A.md) 只做 Memory 门面（Host N/A）。**本页仍 `incomplete/blocked`，不得标 ready。**

### 0.1 2026-08-19 leftover 核对（本轮；不冻）

对照 `03-012-S` / `005-D` / `009-D`：只有独立可观察半边 + 外国 blocker 可诚实标 out of scope 才能冻字母页。**本 leftover 不是那种半边。不建 `008-B`。不解 blocker。不把页首改为 ready。** 不得发明 `app-data@1`。不得把 Memory-only 冒充本 ACT。不得把 008 / 009 / 12-005 / 03-012 整页标 ready。

过期事实（原文 blocker 表）：`BLOCK-12-005-03` 登记半边已由 02-016 关；`04` fence 源 + 产品已由 10-003-A-E/F 关；lease 产品已由 005-D 关「不可达」。**这不解本 leftover。** 12-005 真剩余是 OS / same-command+touch / digest 预像；其 leftover 否决 `005-E`。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| Memory `AppDataCommitPort` | **已关，不再切** | [`008-A`](./WO-ITEM-27-008-A.md) `hostAdapter==="unavailable"`。再包一层 composition / 改名 factory 过薄 |
| Host adapter / `app-data@1` command 表 | **不能冻** | 27 不得发明 Host command/capability。`02-015` 明确不加 `app-data@1`。第二 writer：003/005/006 已用 generic `AtomicStorePort` kind `app-data-record` 写同一批行。再切 Host-private 表冒充 durable AppData 否决 |
| 零 touch 再包 12-005 lease | **过薄 / 错 owner** | 005-D 已接线。AppData 不是 12-005 per-touch leftover 的独立半边 |
| Rust `app_data/**` | **不能冻** | 只写 TS Memory 不是本 ACT。Host crate / command 归 ITEM-02，且 command 表未登记 |

当前外国事实只剩：ITEM-02为跨行batch冻结canonical capability/command/resource、Host adapter与generic Atomic的单一transaction owner、terminal replay/restart inspect。single-record SecureContent stage commands与12-005 internal-persistence applicability均已由accepted foreign owner关闭；它们不得被重复列为当前blocker，也不得冒充跨行batch完成。008不能把Host诚实标out of scope还声称关闭本ACT。

本 leftover 没有产品 allowlist、没有新 CTR/FX。页首保持 `incomplete/blocked`。

### 0.2 2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 产品之后；不冻）

03-010 leftover `structuredOutput.finalize` 已交付。本轮再核 Host adapter / `app-data@1`：

- wrapping leftover-pin finalize 当 AppData Host adapter **过薄**。`02-015` 明确不加 `app-data@1`。
- wrapping Memory `008-A` 再当产品 **过薄**。
- wrapping leftover-pin 当 12-005 OS isolation **过薄**。007-B P1。
- **KEEP_BLOCKED。** 不建 `008-B`。不得把 008 / 009 / 12-005 / 03-010 整页标 ready。

本 leftover 没有产品 allowlist、没有新 CTR/FX。页首保持 `incomplete/blocked`。

### 0.2b leftover remaining unique（2026-08-24；008-A accepted；KEEP_BLOCKED）

Memory-only `008-A` 已关。本 leftover remaining unique **不是**再包 Memory 门面，也不是 ITEM-27 发明 `app-data@1`。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| wrapping Memory `008-A` / `009-D` 再当产品 | **过薄** | `hostAdapter==="unavailable"`。再改名 factory 无新可观察 Host 行为 |
| wrapping leftover-pin finalize 当 AppData Host adapter | **过薄** | leftover-pin 是 ITEM-03 ModelCall 缝。`02-015` 明确不加 `app-data@1` |
| fail-closed Host commands（仿 04-011） | **不能冻** | ITEM-02 未登记 capability/command。ITEM-27 不得代拟 exact ID。04-011 能冻是因为 `WO-ITEM-02-032` 已冻 `item04-session@1` |
| Host-private `app_data/**` 表 | **禁止** | 003/005/006 已用 generic `AtomicStorePort` kind `app-data-record` 写同一批行。第二 writer |
| 零 touch 再包 12-005 lease | **过薄 / 错 owner** | 005-D 已接线。AppData 不是 12-005 per-touch leftover |

**leftover remaining unique exact：** ITEM-02 accepted amendment为跨行metadata batch冻结唯一capability/command/ACL/resource与JS→Tauri→Rust transaction owner（不得第二writer），并冻结全成全败、durable idempotency、terminal exact replay与restart inspect。single-record SecureContent stage/inspect/publish及CTR-12-005 internal-persistence applicability已关闭，不再属于本leftover。跨行batch关闭前不得把Host诚实标out of scope还声称关闭本ACT。

**KEEP_BLOCKED。** 不建 `008-B`。不得发明 `app-data@1`。不得把 Memory-only 冒充本 ACT。不得把 008 / 009 / 12-005 整页标 ready。本 leftover 没有产品 allowlist、没有新 CTR/FX。页首保持 `incomplete/blocked`。迁移分类=`适配复用`（Adeptify `commitAtomic` / `router_atomic.rs` / SecureContent 只作 ITEM-02 foreign amendment 参考；本 leftover 不冻、vendor copy=0）。

### 0.3 2026-08-24 Host topology 核对（blocker-only）

#### 复杂度必要性审查

| 分类 | 本轮裁决 |
|---|---|
| 当前必须 | 保留 003/004/005/006 application single writer；明确 metadata / secure_content / mixed 职责；由 foreign owner 为跨行batch冻结真实 Host command、全成全败、terminal replay/restart/idempotency与安全回执；single-record SecureContent和CTR-12-005 applicability沿用已accepted事实 |
| 可以延后 | public 009、secure/mixed batch、完整 fixture/allowlist、OS isolation 实现细节；等 foreign Contract accepted 后再 JIT 冻结 |
| 应当删除 | ITEM-27 private Rust AppData table、第二 AtomicStore/repository owner、JS 逐条 commit 冒充事务、Memory fallback、假 PolicyReceipt/lease、path/key/plaintext 泄漏 |

迁移分类：**适配复用**。Adeptify 的 `AtomicStoragePort.commitAtomic`、Rust `router_atomic.rs` operation ledger、SecureContent write/inspect/reference mutation 可作为 ITEM-02 foreign amendment 的行为与实现参考；没有可直接搬入 ITEM-27 的 owner-bound `app-data@1`。不做 vendor copy，不在本 WO 登记 VENDOR。

候选责任链是 `App adapter（009，未开工）→ 008-A-shaped application facade → 003/004/005/006 → AtomicStorePort / SecureContentHostPort → ITEM-02 Tauri/Host/Rust owner → safe receipt`。008-A 保持 `hostAdapter==="unavailable"`，不得静默升级成 production adapter。metadata 只走 generic header；secure_content/mixed 复用 SecureContent stage + header/ref + publish，正文和 key 不进入 AppData store。

`prepare`由ITEM-27 application完成；`execute/receipt`由ITEM-02 Host owner完成。ITEM-12/02已冻结internal persistence不重复建立Policy/Approval链；适用的外层命令authority仍必须先完成。unknown一律`APP_DATA_RECONCILIATION_REQUIRED`，只允许重启后按owner + idempotency key + canonical fingerprint inspect，禁止自动replay。

#### 精确退出条件

1. ITEM-02 accepted amendment为跨行batch冻结唯一capability（可以是`app-data@1`，也可以是不会产生第二writer的storage extension）、exact command/ACL/resource、JS Port→Tauri→Rust transaction owner。
2. 同一amendment冻结metadata batch的全旧/全新事务、durable idempotency ledger、terminal exact replay、same-key/different-input conflict与unknown/restart inspect/reconcile。single-record SecureContent stage/inspect/publish及CTR-12-005 internal-persistence applicability是已满足前置，不得重复作为退出条件。
3. 上述完成后，ITEM-27维护者再冻结exact adapter surface、允许文件、fixture/故障点与直接可运行验证命令；fresh review后才可把本页改为`ready/ready`。

## 1. 功能与目标

Implement ITEM-27 Action 8 AppData boundary.

> 这是候选描述，不代表 Contract 已冻结。

## 2. 必要背景与系统边界

待设计：说明为什么做、处于哪一层、真实消费者、上游/下游 owner，以及明确不做什么。

## 3. 架构位置与调用链

待设计：给出实际组件、输入输出、副作用边界，以及从 public/application/domain/port/adapter 到 receipt/event 的完整调用链。

## 4. 技术逻辑

待设计：写清模块职责、关键算法和顺序、状态转换、幂等/并发/失败/恢复机制，以及禁止的替代实现。

## 5. Contract

待设计：逐项写出本任务消费或产出的 Contract，包括 input、output、stable error、Mock、consumer 和 versioning。

Contract 未完成前不得编码；实现者不能自行补猜公共 API 或 Port 语义。

## 6. 行为与边界

待设计：覆盖正常、校验失败、取消/超时、并发、崩溃恢复、安全与隐私行为，并列出唯一允许修改的文件。

## 7. 验收

待设计：至少提供正向、负向、边界、恢复和并发案例，以及可直接运行的 typecheck/lint/test 命令与 Definition of Done。

## 8. 失败与恢复

- 当前状态下任何产品写入都属于越界。
- 若已有试验代码，只能作为设计输入，不能用它反向替代 Contract 或验收标准。
- 设计完成后将本页更新为 `设计状态=ready`；前置完成后再将执行状态更新为 `ready`。

## 9. 开工顺序

1. 维护者补齐第 1～8 节，并确认前置 Work Order。
2. 评审功能目标、技术逻辑、Contract、边界、文件清单和验收案例。
3. 只有页首同时为 `ready / ready` 时，执行者才开始修改代码。

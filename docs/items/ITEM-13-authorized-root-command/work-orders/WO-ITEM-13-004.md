# WO-ITEM-13-004 技术任务书

> 本文件是 ACT-ITEM-13-004 的唯一父页，但整页逐任务设计尚未完成，不能用于开发。**不得把本页标 ready。** 独立切片 [`WO-ITEM-13-004-A`](./WO-ITEM-13-004-A.md) 只关闭 prepare 信封 Domain 半边。独立切片 [`WO-ITEM-13-004-B`](./WO-ITEM-13-004-B.md) 只关闭 commit 信封 Domain 半边。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-13` / `ACT-ITEM-13-004` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M3` |

## 当前结论

**不可开始开发整页。** 完整 ACT-004 是 checkpointed、secret-scanned 的 prepare/commit + mutation queue + atomic replace。12-005 lease 产品、16-001 Host checkpoint、24-009 写闸 receipt、10-003 整页、13-005 queue 与 ITEM-02 file-write topology 仍开；12+13 未通过前禁止真实 touch / 开放写或 command Tool。

独立切片 [`WO-ITEM-13-004-A`](./WO-ITEM-13-004-A.md) 已验收 **不依赖 lease** 的 prepare Domain 信封：闭集七键 + `replace-text-v1` + shape-only `OpaquePathRef`。它不实现 Host prepare、不 persist proposal、不 touch。

独立切片 [`WO-ITEM-13-004-B`](./WO-ITEM-13-004-B.md) 已实现 **不依赖 lease** 的 commit Domain 信封：闭集十一键 + shape-only 八枚 ExactRef。它不实现 Host commit、不 persist proposal、不 lookup lease、不 touch。独立切片 [`WO-ITEM-13-004-HOLD`](./WO-ITEM-13-004-HOLD.md) 已验收 leftover **Host-private PatchProposal 表** 半边（004-A 七键 persist，零写，无 touch，不是 `004-C`）。独立切片 [`WO-ITEM-13-004-GATE`](./WO-ITEM-13-004-GATE.md) 已验收 leftover **same-command lease `assert_active` + CAPTURE 读触点** 半边（零写，不是 `005-E`）。独立切片 [`WO-ITEM-13-004-STAGE`](./WO-ITEM-13-004-STAGE.md) 已验收 leftover **next-content identity bind** 半边（inspect HOLD × inspect 001-K）。独立切片 [`WO-ITEM-13-004-RESULT`](./WO-ITEM-13-004-RESULT.md) 已验收 leftover **replace-text-v1 内存注入下一份 001-K** 半边（零盘写）。独立切片 [`WO-ITEM-13-004-PATH`](./WO-ITEM-13-004-PATH.md) 已验收 leftover **same-command Write `assert_path`** 半边（零内容写，不是 atomic replace）。独立切片 [`WO-ITEM-13-004-PAIR`](./WO-ITEM-13-004-PAIR.md) 已验收 leftover **Write 路径后再 CAPTURE** 半边。独立切片 [`WO-ITEM-13-004-HELD`](./WO-ITEM-13-004-HELD.md) 已验收 leftover **held proposal 再 PATH** 半边。独立切片 [`WO-ITEM-13-004-SCAN`](./WO-ITEM-13-004-SCAN.md) 已验收 leftover **held 后再 PAIR capture** 半边。独立切片 [`WO-ITEM-13-004-LOCK`](./WO-ITEM-13-004-LOCK.md) 已验收 leftover **capture 后再 STAGE CAS** 半边。独立切片 [`WO-ITEM-13-004-NEXT`](./WO-ITEM-13-004-NEXT.md) 已验收 leftover **capture 后再 RESULT 注入** 半边。独立切片 [`WO-ITEM-13-004-NOTE`](./WO-ITEM-13-004-NOTE.md) 已验收 leftover **HOLD inspect 九键 Domain** 半边（无 text，不是 `004-C`）。独立切片 [`WO-ITEM-13-004-GRIP`](./WO-ITEM-13-004-GRIP.md) 已验收 leftover **Host `assert_held` 四键 Domain** 半边（`status` 仅 `held`，不是 NOTE wrap）。独立切片 [`WO-ITEM-13-004-WALK`](./WO-ITEM-13-004-WALK.md) 已验收 leftover **PATH 成功五键 Domain** 半边（`status` 仅 `asserted`，不是 PATH wrap）。独立切片 [`WO-ITEM-13-004-SWAP`](./WO-ITEM-13-004-SWAP.md) 已验收 leftover **Host-internal LOCK 后再 atomic replace** 半边（有内容写，无 command，不是 `FilePort.commitPatch`）。独立切片 [`WO-ITEM-13-004-INK`](./WO-ITEM-13-004-INK.md) 已验收 leftover **SWAP 成功五键 Domain** 半边。独立切片 [`WO-ITEM-13-004-TIE`](./WO-ITEM-13-004-TIE.md) 已验收 leftover **STAGE 成功八键 Domain** 半边。独立切片 [`WO-ITEM-13-004-LACE`](./WO-ITEM-13-004-LACE.md) 已验收 leftover **STAGE/RESULT 输入四键 Domain** 半边。独立切片 [`WO-ITEM-13-004-TREAD`](./WO-ITEM-13-004-TREAD.md) 已验收 leftover **PATH 输入九键 Domain** 半边（不是 PATH wrap，不是 WALK wrap，不是 `004-C`）。独立切片 [`WO-ITEM-13-004-HATCH`](./WO-ITEM-13-004-HATCH.md) 已验收 leftover **GATE 输入十键 Domain** 半边（不是 GATE wrap，不是 TREAD wrap，不是 `004-C`）。独立切片 [`WO-ITEM-13-004-BOLT`](./WO-ITEM-13-004-BOLT.md) 已验收 leftover **SWAP 输入十二键 Domain** 半边（不是 SWAP wrap，不是 INK wrap，不是 `004-C`）。独立切片 [`WO-ITEM-13-004-CLEAT`](./WO-ITEM-13-004-CLEAT.md) 已验收 leftover **SCAN/LOCK 输入十一键 Domain** 半边（不是 SCAN wrap，不是 HATCH wrap，不是 `004-C`）。独立切片 [`WO-ITEM-13-004-YAW`](./WO-ITEM-13-004-YAW.md) 已验收 leftover **NEXT 输入十二键 Domain** 半边（不是 NEXT wrap，不是 CLEAT wrap，不是 `004-C`）。独立切片 [`WO-ITEM-13-004-SPAR`](./WO-ITEM-13-004-SPAR.md) 领取 leftover **HELD 输入十键 Domain** 半边（不是 HELD wrap，不是 TREAD wrap，不是 `004-C`）。整页仍 `incomplete/blocked`。

**本页仍 `incomplete/blocked`。** 不得借 004-A / 004-B、004-TREAD、16-001 字母切片或 24-009-A/B 把本页标 ready。

## 0. Leftover / blocker

| Blocker | 当前缺口 | 唯一 owner | 本页状态 |
|---|---|---|---|
| `BLOCK-13-004-01` prepare 信封 Domain | 七键 + `UnifiedPatch` 闭集 + `OpaquePathRef` 九键拷贝 | ITEM-13 / [`004-A`](./WO-ITEM-13-004-A.md) | **closed**（004-A accepted）。shape-only `targetRef` 不是 path authority |
| `BLOCK-13-004-02` 12-005 lease 产品 + same-command assert+touch | apply/revoke Domain 已由 005-A/B 关；005-C 表已验收；**lease 产品已由 [`005-D`](../../ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005-D.md) 领取 02-016 §4.3**。读触点半边 claimed by [`004-GATE`](./WO-ITEM-13-004-GATE.md)。Write 路径权威半边 closed by [`004-PATH`](./WO-ITEM-13-004-PATH.md)。Write 后再 CAPTURE closed by [`004-PAIR`](./WO-ITEM-13-004-PAIR.md)。held 后再 PAIR closed by [`004-SCAN`](./WO-ITEM-13-004-SCAN.md)。Host-internal 内容写 claimed by [`004-SWAP`](./WO-ITEM-13-004-SWAP.md)。12-005 leftover 否决 `005-E` | ITEM-12 / PATH/PAIR/SCAN/SWAP closed；commit command 仍开 | **open（Host commit command 半边）。** GATE 关读盘。PATH 关 Write `assert_path`。PAIR 关 Write 后再读盘。SCAN 关 held 后再 PAIR。SWAP 关 LOCK 后再 atomic replace。本页不得发明 lease Host，不得把 12-005 标 ready，不得把 SWAP 冒充 `FilePort.commitPatch` |
| `BLOCK-13-004-03` checkpoint Host ready | 16-001-A..J Domain/persist 已验收；001 整页与 Host snapshot/`ready` 仍开。写路径 capture+CAS 半边 closed by LOCK；写前 bind 半边 claimed by [`004-SWAP`](./WO-ITEM-13-004-SWAP.md)（必须先 LOCK） | ITEM-16 / WO-ITEM-16-001 | **open（durable / 整页 `checkpointRef`）。** SWAP 不是 `checkpointRef` ready。004-B 不解本行 |
| `BLOCK-13-004-04` secret-scan 写闸 receipt | 009-A 只 classify；009-B 只 Memory receipt；009 整页 `SecretScanDecisionReceipt` 写闸仍开 | ITEM-24 / WO-ITEM-24-009 | **open。** 本页不得调 `classifySecretScanV1` 当写闸。004-B 不解本行 |
| `BLOCK-13-004-05` Effect / fence / grant 产品 | 003-A-E/F 与 JS Port 已关；003-A 整页与 Grant mint 仍开 | ITEM-10 / WO-ITEM-10-003 | **open。** commit 的 `effectRef` / `authorizationGrantRef` / `dispatchFenceRef` 无整页 source。004-B 不解本行 |
| `BLOCK-13-004-06` mutation queue | [`WO-ITEM-13-005`](./WO-ITEM-13-005.md) 仍是 stub | ITEM-13 / ACT-005 | **open。** 不得在本页冻 queue 表或 FIFO lease |
| `BLOCK-13-004-07` file-write Host topology | 无 008-D 对等的 write capability/command/ACL 委托 | ITEM-02 | **登记半边 closed**（[`WO-ITEM-02-027`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-027.md) `ready/ready`：`file-write@1`、两 command/method、`prologue-host:file-write`、internal `createTauriFileWritePort`）。产品半边仍开。本页不得发明第五/第六 Host command，不得改 default16/root4/file-read4，不得把本页标 ready |
| `BLOCK-13-004-08` 真实 atomic replace / 内容写 | Host-internal same-command 半边 claimed by [`004-SWAP`](./WO-ITEM-13-004-SWAP.md)。`FilePort.commitPatch` / 新 command 仍开 | ITEM-13 / SWAP closed；commit command 仍开 | **open（public commit）。** SWAP 只关 crate-internal atomic replace。不得把 SWAP 冒充 commit command，不得改 42/13 |
| `BLOCK-13-004-09` commit 信封 / hunk apply / PatchProposal persist | commit 十一键 Domain 已由 [`004-B`](./WO-ITEM-13-004-B.md) 实现。proposal persist 表 claimed by [`004-HOLD`](./WO-ITEM-13-004-HOLD.md)。next-content identity bind closed by [`004-STAGE`](./WO-ITEM-13-004-STAGE.md)。replace-text-v1 内存注入 closed by [`004-RESULT`](./WO-ITEM-13-004-RESULT.md)。held 再 PATH closed by [`004-HELD`](./WO-ITEM-13-004-HELD.md)。capture 后再 STAGE closed by [`004-LOCK`](./WO-ITEM-13-004-LOCK.md)。capture 后再 RESULT closed by [`004-NEXT`](./WO-ITEM-13-004-NEXT.md) | ITEM-13 / LOCK closed；NEXT closed | **Domain closed。persist 表 claimed。bind closed。inject closed。held-path closed。capture-then-stage/result closed。Host-internal atomic replace claimed by SWAP。** unified-diff hunk 仍开（P0 grammar 不是 hunk）。Host commit command 仍开。不要假装 SWAP 就是 Host commit。整页仍 blocked |

`BLOCK-13-004-02` 的 **lease 产品不可达** 与 **Host-internal assert+touch** 半边已关（GATE/PATH/PAIR/SCAN/SWAP）。仍卡住整页 ready 的是 secret-scan 写闸、Grant、durable queue、Host commit command、16-001 整页 `checkpointRef`。不要用 fixture/Mock/JS 签名绕过。

### 0.1 2026-08-22 leftover 核对

004-A / 004-B 已抽完不依赖 lease 的 apply/commit Domain 信封。**不得新建 `004-C`（004-A 七键 persist 双胞胎）。** HOLD inspect 九键 Domain leftover-pin claimed by [`004-NOTE`](./WO-ITEM-13-004-NOTE.md)。HOLD `assert_held` 四键 Domain leftover-pin claimed by [`004-GRIP`](./WO-ITEM-13-004-GRIP.md)。PATH 成功五键 Domain leftover-pin claimed by [`004-WALK`](./WO-ITEM-13-004-WALK.md)。NOTE/GRIP/WALK 不是 `004-C`：inspect 无 text，assert 仅 `held`，PATH fact 仅 `asserted`，与 004-A 七键独立可观察。HOLD 领取 proposal persist 表；GATE 领取 assert_active+读盘；STAGE 领取 inspect-only next-content identity bind；RESULT 领取 replace-text-v1 内存注入；PATH 领取 same-command Write `assert_path`（零内容写；不是 GATE+STAGE+RESULT 包）；PAIR 领取 Write 路径后再 CAPTURE；HELD 领取 held proposal 再 PATH；LOCK 关闭 capture 后再 STAGE；NEXT 关闭 capture 后再 RESULT。[`02-027`](../../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-027.md) 已冻 `file-write@1` 登记半边；accepted 仍 42/13。12-005 leftover 否决 `005-E`。卡住整页 ready 的是 **secret-scan 写闸**、Grant、durable queue、Host commit command、16-001 整页 `checkpointRef`。SWAP 关闭 Host-internal LOCK 后再 atomic replace，仍不是 `FilePort.commitPatch`，也不是 `checkpointRef` ready。INK leftover 钉 SWAP 五键 fact。TIE leftover 钉 STAGE 八键 fact。PATH 输入九键 Domain leftover-pin claimed by [`004-TREAD`](./WO-ITEM-13-004-TREAD.md)。GATE 输入十键 Domain leftover-pin claimed by [`004-HATCH`](./WO-ITEM-13-004-HATCH.md)。SWAP 输入十二键 Domain leftover-pin claimed by [`004-BOLT`](./WO-ITEM-13-004-BOLT.md)。SCAN/LOCK 输入十一键 Domain leftover-pin claimed by [`004-CLEAT`](./WO-ITEM-13-004-CLEAT.md)。NEXT 输入十二键 Domain leftover-pin claimed by [`004-YAW`](./WO-ITEM-13-004-YAW.md)。HELD 输入十键 Domain leftover-pin claimed by [`004-SPAR`](./WO-ITEM-13-004-SPAR.md)。STAGE/RESULT/PATH/NOTE/GRIP/WALK/INK/TIE/LACE/TREAD/HATCH/BOLT/CLEAT/YAW/SPAR 都不是 `checkpointRef` ready。

不得开放 command Tool / 新 Tauri command。不得把本页标 ready。SWAP 只允许 crate-internal atomic replace，不得冒充 `FilePort.commitPatch`。

### 为何不能把整页标 ready

1. Commit 输入显式要求 `sandboxLeaseRef` / `checkpointRef` / `secretScanDecisionRef` / `dispatchFenceRef` / `effectRef`。004-B 只校验 kind，对应外国页均未整页 accepted。
2. Plan 的 004 产品文件是 `file-mutation-service.ts` + `file_mutation.rs`，那是 Host apply，不是 Domain 信封。
3. Adeptify write_text 是同一 command 内 assert 后立刻 replace；Prologue 把 prepare/commit 拆开，且 X-08 要求 checkpoint。不能把 Adeptify 单命令 touch 搬进来。
4. 用户硬规则：12-005 lease 产品仍开时，不得把 13-004 / 12-005 / 10-003 整页标 ready。
5. 004-A / 004-B 之后，不依赖 lease 的 apply/commit Domain 信封已抽完。禁止 `004-C`。Host-internal 内容写由 SWAP 领取（LOCK 后再 atomic replace），不解 public commit / secret-scan / Grant。

## 1. 功能与目标（整页候选，未冻）

Deliver Checkpointed and secret-scanned patch prepare/commit with exact refs, bounded outputs, stable errors and evidence for the frozen ACT-ITEM-13-004 boundary.

> 004-A 只冻 prepare Domain 信封。004-B 只冻 commit Domain 信封。上句仍是整页候选，不代表 Contract 已冻结。

## 2. 必要背景与系统边界

整页仍待设计。已冻结的半边只在 [`004-A`](./WO-ITEM-13-004-A.md) 与 [`004-B`](./WO-ITEM-13-004-B.md)。明确整页不做：开放 builtin Tool、shell/eval、把 checkpoint/secret-scan 改可选、领取 12-005 Host plugin、改 roadmap。

## 3. 架构位置与调用链

整页目标链仍是 Item `plan.md` ACT-004：prepare 零写 → commit 前 same-command 复验 lease/Policy/fence/checkpoint/secret-scan → queue → atomic replace。004-A / 004-B 只覆盖链首两条 Domain compile。后续链未冻。

## 4. 技术逻辑

整页未冻。禁止实现者补猜 Host command、queue schema 或 hunk apply。

## 5. Contract

整页仍消费草稿 CTR-ITEM-13-004。已冻子集见 CTR-ITEM-13-014 / CTR-ITEM-13-015。执行者不得自行补 `FilePort.preparePatch` / `commitPatch` 产品语义。

## 6. 行为与边界

整页未冻。004-A / 004-B 产品 allowlist 不得被本页扩大到 Host/crate。

## 7. 验收

整页无开工命令。004-A / 004-B 的门只证明 Domain 信封，不能当本页 DoD。

## 8. 失败与恢复

当前任何整页产品写入都属于越界。需要真实 write touch / 开放 command Tool / 绕过 12-005 时停止。

## 9. 开工顺序

1. 004-A 已 `ready / done`。004-B 已实现 commit Domain 信封。整页仍 `incomplete/blocked`。
2. 外国 02～08 关闭前，本页保持 `incomplete/blocked`。
3. 只有本页页首同时为 `ready / ready` 时，才允许领取 Host prepare/commit 产品。

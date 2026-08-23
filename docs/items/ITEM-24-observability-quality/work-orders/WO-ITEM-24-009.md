# WO-ITEM-24-009 技术任务书

> 本页是 ACT-ITEM-24-009 的 **parent 开工入口**，剩余 **crate-internal Host-known secret-scan decision 表 + `lookup_allow`**。Memory 纵切已交付。**不得**新建 `009-C`。本页 **不发明** Host command / capability / ACL。13-004 `file_write.rs` lookup 接线 **诚实 out of scope**（后继 leftover）。不得把 13-004 / 12-005 / 03-010 / 24-008 整页标 ready。不得把 Memory receipt 当 Host 证据。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-24` / `ACT-ITEM-24-009` leftover Host-known table |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover Host-known `lookup_allow`：allow Ok；missing/block/expired=`SECRET_SCAN_REQUIRED`；focused 4/4；file-write 9/9；ARCHITECTURE_VALID；无 command；无 `009-C`；未改 `file_write.rs` / 49/16 |
| 优先级 / Milestone | `P0` / `M8` |
| Contract / Behavior | CTR-ITEM-24-017；BEH-ITEM-24-015 |
| 前置 | 009-A / 009-B / 002-C `done`；13-004 consume stub `done`；16-001 leftover checkpoint 表姿势 `done` |
| 覆盖 | `SecretScanDecisionState` apply / `lookup_allow` / handshake bind。**不覆盖** 13-004 commit、生产 plant command、ResultResource pending、warn override、Host journal |

## leftover（009 剩余 Host-known 表）

上一轮「不能冻 lookup 体」把 **生产 plant command** 与 **crate-internal 表**绑在一起。本轮 **Contract/owner 纠偏**：ITEM-02 无 secret-scan command 仍诚实 out of scope；剩余 24-owned unique 是 **Host-known process-private 表**，对标 16-001 leftover `CheckpointSnapshotState`（无 Tauri command，测试 crate-internal apply）。Memory `issueSecretScanDecisionV1` **不是** Host 行。禁止 `009-C`。禁止占用 `FX-ITEM-24-007` / `008` / `011`～`014` / `016`。

**已关闭：** 009-A classify；009-B Memory receipt；002-C Port；13-004 无表 fail-closed stub。

**本轮领取：**

```text
HostState.secret_scans: SecretScanDecisionState
handshake bind_transport(attested authority)
apply(authority, {
  schemaVersion, decisionId, revision, decision, expiresAtMs, idempotencyKey
})
lookup_allow(authority, decisionId, revision, nowMs)
→ 恰好 1 行、decision="allow"、nowMs < expiresAtMs → Ok
→ 缺行 / expired / block / unavailable / 错 authority → SECRET_SCAN_REQUIRED
→ extra / 空 id / 非整数 → SECRET_SCAN_INPUT_INVALID
```

- 无 JS export。无 Tauri command。49/16 不变。`COMMAND_NAMES` 不含 `secret`。
- 禁止改 `file_write.rs`。禁止调 `issueSecretScanDecisionV1`。禁止存 content / PEM / token 原文。
- 禁止 `warn` / `overrideApprovalRef` / ResultResource / fingerprint-vs-HOLD（13-004 leftover 后继）。
- `expiresAtMs` leftover 钉整数 `1..9007199254740991` 非 `-0`。禁止 `Date`。
- `decision` leftover 钉 `allow|block|unavailable`。`lookup_allow` 只放行 `allow`。
- `decisionId` leftover 钉 owner_part（UTF-8 `1..256` 无 NUL）。`revision` leftover 钉 `1..2147483647`。
- restart / 新 `HostState` 清空。本表不是 durable journal。

**CTR-ITEM-24-017。** fixture `FX-ITEM-24-015`。

允许修改：

```text
crates/prologue-host-tauri/src/secret_scan.rs
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/tests/item_24_secret_scan.rs
packages/sdk/test/fixtures/item-24/secret-scan-host.v1.json
docs/items/ITEM-24-observability-quality/work-orders/WO-ITEM-24-009.md
docs/items/ITEM-24-observability-quality/contract.md
docs/items/ITEM-24-observability-quality/behavior.md
docs/items/ITEM-24-observability-quality/README.md
```

`lib.rs` 只许：`mod secret_scan;`、`HostState.secret_scans`、production/`in_memory` 初始化、handshake `secret_scans.bind_transport`、`#[cfg(test)]` row_count / restart helper。禁止改 `COMMAND_NAMES`、`default.toml`、`file_write.rs`、009-A/B 产品。禁止 `009-C`。数字字面不得下划线。

### leftover 验收

`secret-scan-host.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-24-015",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-allow` | apply allow 后 `lookup_allow` Ok |
| `missing` | 未 apply → `SECRET_SCAN_REQUIRED` |
| `block` | apply `block` 后 lookup → `SECRET_SCAN_REQUIRED` |
| `expired` | `nowMs >= expiresAtMs` → `SECRET_SCAN_REQUIRED` |
| `extra-key` | apply extra `origin` → `SECRET_SCAN_INPUT_INVALID`，persist=0 |
| `restart` | `restart()` 后 lookup → `SECRET_SCAN_REQUIRED` |

另证：SOURCE 含 `lookup_allow`；不含 `issueSecretScanDecisionV1` / `sandbox-exec` / `Date`；`COMMAND_NAMES.len()==49` 且无 `secret` command。

```bash
cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_24_secret_scan -- --test-threads=1
node scripts/check-architecture.mjs --verify-only
```

DoD：上列门 0；无新 command；不改 `file_write.rs`；13-004 / 12-005 / 03-010 页首未改；无 `009-C`。

## 当前结论（整页仍非全部 ACT）

Memory 纵切已关。本 leftover 只关 Host-known 表。整页 ResultResource pending / warn override / 生产 plant command / 13-004 lookup 接线仍后继。**不得把整页标为已完成写闸。**

独立切片 [`WO-ITEM-24-009-A`](./WO-ITEM-24-009-A.md) 已验收只读 Domain classify。独立切片 [`WO-ITEM-24-009-B`](./WO-ITEM-24-009-B.md) 已验收 Memory drift-safe receipt。相邻 Action [`WO-ITEM-24-002-C`](./WO-ITEM-24-002-C.md) 已验收 Port 包装该 issuer。写前扫描 **Memory 纵切**（classify → receipt → Port）已闭合。

`WO-ITEM-13-004` 父页现为 `ready/done`：`file_commit_patch_v1` 对 `secretScanDecisionRef` 做 Host-known lookup；HostState **无** decision 表 → `SECRET_SCAN_REQUIRED`；公共 `writeCount=0`；accepted 拓扑 **44/14**。ITEM-13 只消费 receipt，不发明 scanner，不调 JS `issueSecretScanDecisionV1`。这关闭本页 **消费 stub**，不解 lookup 体，也不把 Memory receipt 变成 Host 证据。

lookup 体（`decision=allow`、未过期、fingerprint 对 HOLD）要 **Host-known** 行。ITEM-02 没有 secret-scan capability/command；24-008 已声明 Host journal 后置。父页不得猜 Host 拓扑、不得造 plant command、不得把 009-B Memory 行冒充 Host journal。Grant mint / ResultResource pending / warn override 仍是外国 owner。再切 `assertWriteGate` 是微 WO，且测不了 BEH-011 的 Host write=0。

**本页仍 `incomplete/blocked`。** 13-004 落地本身不使 24-009 ready。

## 0. Leftover / blocker

| Blocker | 当前缺口 | 唯一 owner | 本页状态 |
|---|---|---|---|
| `BLOCK-24-009-01` 只读 classify | `classifySecretScanV1`：`allow\|block\|unavailable`；finding 无原文；超预算 `unavailable` | ITEM-24 / [`009-A`](./WO-ITEM-24-009-A.md) | **closed**（009-A accepted）。`warn` 本刀不产出 |
| `BLOCK-24-009-02` Memory drift-safe receipt | `issueSecretScanDecisionV1`：三 fingerprint、稳定 `ref`、`expiresAtMs`；content 漂移必须重扫 | ITEM-24 / [`009-B`](./WO-ITEM-24-009-B.md) | **closed**（009-B accepted）。无 `pendingContentRef` / owner / proposal / policy version / `overrideApprovalRef` |
| `BLOCK-24-009-03` SecretScanner Port | `createMemorySecretScanner().scan` 包装 009-B issuer | ITEM-24 / [`002-C`](./WO-ITEM-24-002-C.md) | **adjacent closed**。属 ACT-002，不归本页 leftover，不解写闸 |
| `BLOCK-24-009-04` ITEM-13 写闸消费 stub | commit 键保留 `secretScanDecisionRef`；生产者不核实则 write=0 | ITEM-13 / [`WO-ITEM-13-004`](../../ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004.md) | **consume stub closed。** 13-004 `ready/done`：`lookup_secret_scan_allow` 无表 → `SECRET_SCAN_REQUIRED`；writeCount=0；44/14。004-B 仍不读 receipt 体。**lookup 体仍开，绑 07。** 本页不得调 classify 当写闸，不得把 13-004 页首改回 |
| `BLOCK-24-009-05` ResultResource pending | CTR-013 要 `pendingContentRef`；scanner 只读已授权 pending bytes，禁止任意文件系统 | ITEM-04 / 后继 ResultResource | **open。** 009-B / 002-C 明确禁止 ResultResource / `/session/`。本页不得发明第四资源权威 |
| `BLOCK-24-009-06` warn / one-shot override | `warn` + same-hash `overrideApprovalRef`；Grant mint 仍开 | ITEM-10 / WO-ITEM-10-003 | **open。** 009-A/B 不产出 `warn`。不得把 block 改写成可 override。不得把 10-003 标 ready |
| `BLOCK-24-009-07` Host-known durable receipt | Memory receipt ≠ Host 安全证据；lookup 体需要 Host-known 表 + 生产 plant | ITEM-24 leftover 表 / ITEM-02 plant | **表半边 closed（本 leftover）。** 生产 plant command 仍诚实 out of scope。008 已声明 Host journal 后置。不得发明 Host command，不得把 009-B / 002-C 成功称为 Host 写闸 |

12-005 lease 接线、16-001 `HostState.checkpoints` 缝、13-005 queue、ITEM-02 file-write 拓扑 **不是**本页 ready blocker。13-004 已 fail-closed 消费那些外国键；本页不得猜它们的后继表形，也不得把它们标 ready。

### 2026-08-23 为何不把 lookup 体冻进父页

1. 可观察产品必须有 Host-known 行从哪来。crate-internal 表若无 ITEM-02 plant command，生产路径永远填不进，只是测试假表。
2. commit 在 secret-scan 之前恒 `lookup_authorization_grant` → `FILE_POLICY_DENIED`，checkpoint 亦 fail-closed。没有 Grant / `checkpointRef` ready 表时，公共 allow 路径 `writeCount=1` 不可观察。不得假装测了 BEH-011 allow。
3. 把 009-B Memory receipt 交给 Host lookup = 把 Memory 当 Host journal。架构禁止。
4. 猜 `secret_scan_*` command / capability = 猜 ITEM-02 拓扑。02-027 只冻了 `file-write@1` 两 command。
5. owner / proposal / policy version 仍不在 009-B receipt 上；Grant mint（10-003）与 ResultResource pending（ITEM-04）仍开。提前冻 exact 匹配键会绑不稳定后继。
6. `AGENTS.md` 禁止再开 `009-C` / `assertWriteGate` 微函数切片。剩余函数并进父页，但并进去的那半边前置未稳，故父页不得 `ready/ready`。

### 2026-08-18 为何不冻 009-C

仍有效。Memory 纵切已抽完。写闸断言会是单个纯函数微 WO。BEH-011 的 write=0 / deny audit 在 ITEM-13 commit 路径。本页 Memory 测不了 Host 写闸。

### 为何不能把整页标 ready

1. CTR-010 / CTR-013 整页仍要 ResultResource 输入、`warn` override、ITEM-13 写入前复验 **receipt 体** 与 Host durable receipt。009-A/B 只覆盖 string content + Memory receipt。
2. `VAL-ITEM-24-003` 的 `item-13-prewrite-gate.test.ts` 仍未交付。13-004 focused 证明的是 **无表 fail-closed**（`SECRET_SCAN_REQUIRED` + write=0），不是 receipt 体 allow/block/stale/drift。
3. 13-004 已冻十一键与 lookup **调用点**；lookup **体**（allow / 未过期 / fingerprint / HOLD `stored_text`）仍开，且绑 07。
4. Memory ≠ Host。010-A 只装配五键，不解本页写闸；010-B 仍 blocked。
5. 外国 05 / 06 / 07 仍开。关闭过时的「13-004 还在等 12-005 / 16-001 / 10-003 / 13-005 / ITEM-02 file-write」**不等于** 24-009 ready。

## 1. 功能与目标（整页候选，未冻）

Issue exact pre-write secret-scan decisions and drift-safe receipts.

> 009-A 只冻 classify。009-B 只冻 Memory receipt。上句仍是整页候选，不代表 Contract 已冻结。13-004 只冻消费 stub。

## 2. 必要背景与系统边界

整页仍待设计。已冻结半边只在 [`009-A`](./WO-ITEM-24-009-A.md) 与 [`009-B`](./WO-ITEM-24-009-B.md)。相邻 Port 在 [`002-C`](./WO-ITEM-24-002-C.md)。ITEM-13 消费 stub 在 13-004：无 Host decision 表则 `SECRET_SCAN_REQUIRED`。

明确整页本轮不做：改 13-004 / 12-005 / 03-012 / 10-003 / 10-002 页首、ResultResource pending、warn/override Grant mint、Host journal / 新 Host command、把 Memory receipt 当 Host 写闸、把 009 / 010-B 标 ready、改 roadmap、改 `packages/**` / `crates/**`。

N/A 于本 leftover 更新：12-005 产品接线、27-008、OS sandbox。禁止把 Memory receipt 冒充 Host 写闸。

## 3. 架构位置与调用链

整页目标链仍是 Item `plan.md` ACT-009：scan pending → immutable receipt → ITEM-13 commit 前复验 → missing/stale/block/unavailable/drift 则 write=0。

已闭合的 Memory 链：

```text
classifySecretScanV1({content})
→ issueSecretScanDecisionV1({content,targetId,nowMs})
→ createMemorySecretScanner().scan(input)
```

已闭合的 ITEM-13 消费 stub（13-004，非本页产品）：

```text
file_commit_patch_v1
→ lookup_secret_scan_allow(secretScanDecisionRef)
→ HostState 无 decision 表 → SECRET_SCAN_REQUIRED；writeCount=0
```

后续链未冻：ResultResource 读 pending → Host-known receipt 表 + 生产 plant（ITEM-02 拓扑未有）→ lookup 体绑定 HOLD/fingerprint/expiry → warn/override Grant → Host write 或 0。

## 4. 技术逻辑

整页未冻。禁止实现者补猜写闸函数、ResultResource 读取、Grant 查找、Host journal、Host command 或 ITEM-13 mutation queue。

已验收文件 owner 仍是 009-A / 009-B / 002-C / 13-004 各自 allowlist。本页不得扩大到 `host/**`、`public/**`、ITEM-13、`file_write.rs`、`file_mutation.rs`。13-004 已声明后继外国页只改 lookup 体、不改 command ID；那一刀的前置是 07，不是本 leftover。

## 5. Contract

整页仍消费草稿 CTR-ITEM-24-010 / CTR-ITEM-24-013。已冻子集见 CTR-ITEM-24-010.1（009-A）与 CTR-ITEM-24-010.2 / CTR-013 Memory 半边（009-B）。13-004 已冻消费 stub 错误码 `SECRET_SCAN_REQUIRED`（无表）。执行者不得自行补 `pendingContentRef`、`warn`、`overrideApprovalRef` 产品语义，也不得把 009-B 的 `SecretScanDecisionReceiptV1` 改成 CTR-013 全量类型，不得把 Memory receipt 写成 Host 可 lookup 行。

## 6. 行为与边界

整页未冻。适用已验收 BEH-009 无原文子集。BEH-011 的 missing-receipt write=0 已由 13-004 fail-closed stub 证明；allow / block-body / stale / drift 的 Host 复验仍归 lookup 体 + 07。009-A / 009-B 产品 allowlist 不得被本页扩大到 Host/crate。

## 7. 验收

整页无开工命令。009-A / 009-B / 002-C 的门只证明 Memory 纵切。13-004 的 `item_13_file_write` 只证明无表 `SECRET_SCAN_REQUIRED`。二者都不能当本页 DoD，也不能关闭 `VAL-ITEM-24-003` 的 `item-13-prewrite-gate.test.ts`。

## 8. 失败与恢复

当前任何整页产品写入都属于越界。需要改 13-004 页首、发明 Host command、ResultResource pending、warn override、Host journal、或把 009 / 010-B 整页标 ready 时停止。

## 9. 开工顺序

1. 009-A / 009-B 已 `ready / done / accepted`。002-C 已验收相邻 Port。13-004 消费 stub 已 `ready/done`。
2. 外国 05～07 关闭前（尤其是 ITEM-02 给出 Host-known plant 拓扑），本页保持 `incomplete/blocked`。不新建 009-C。不把 lookup 体冻成 ready。
3. 只有本页页首同时为 `ready / ready` 时，才允许领取写闸 lookup 体或 ResultResource 产品。

# WO-ITEM-13-004-HOLD Host-private PatchProposal 表（prepare persist / 零写 / 无 touch）

> 本页是 ACT-ITEM-13-004 的 **004-HOLD** 唯一开工入口。实现者只读本页、CTR-ITEM-13-017、已验收 [`004-A`](./WO-ITEM-13-004-A.md) 七键、[`005-A`](./WO-ITEM-13-005-A.md) / [`16-001-K`](../../ITEM-16-checkpoint-rewind/work-orders/WO-ITEM-16-001-K.md) `#[path]` 表姿势。这是一份可独立观察的 **Host-private 表**：apply/inspect/revoke + private `assert_held`。**不是** `004-C` 微 Domain。**不是** `FilePort.preparePatch` command。**不是** atomic replace。**不是** `005-E`。**不得把 13-004 / 12-005 / 10-003 整页标 ready。** 不得 touch、不得领 02-027 §4.3、不得改 `lib.rs` / 42/13。字母名是 **`HOLD`**。不得用 `C`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-HOLD` / `CTR-ITEM-13-017` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/4`；focused Rust 9/9；`COMMAND_NAMES.len()==42`；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Rust `PatchProposalState` apply/inspect/revoke + `assert_held`。**不覆盖** Host command、hunk apply、touch、lease assert、commit、004 整页 |
| 已完成前置 | `004-A` / `004-B` / `005-A` / `001-K` 姿势 `done`。**不**等 12-005 touch / 16 checkpointRef ready / 24 写闸 / 10 Grant |
| 直接后继 | leftover Host commit / touch / hunk apply 仍开。13-004 整页仍 blocked |
| 迁移分类 | `适配复用` 005-A / 001-K 表姿势 + 004-A 七键闭集；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-A 七键 + 005-A/`001-K` 表姿势 | **closed** |
| `02` 02-027 §4.3 command / atomic replace / `005-E` | **out of scope** |
| `03` hunk apply / lease lookup / checkpoint ready / 写闸 / Grant | **out of scope** |
| `04` 13-004 / 12-005 / 10-003 整页 | **out of scope** |

本页关闭 `BLOCK-13-004-09` 的 **PatchProposal persist 表半边**。不关 Host commit、不关 touch、不关 `BLOCK-13-004-08`。禁止 `004-C`。禁止把注入行冒充 `FilePort.preparePatch`。

**实现结果：** focused Rust 9/9；`COMMAND_NAMES.len()==42`；`lib.rs` 未挂模块；`ARCHITECTURE_VALID`。13-004 整页仍 blocked。不得标 ACCEPT。

**为什么能冻：** 004-A 已冻七键；本刀只把该闭集存进 process-private 表并 mint `proposal:` ref。零写、零 path touch、不查 lease。与 004-A 独立：004-A 不 persist；本刀 restart 后旧 ref `NOT_FOUND`。不是 Domain 双胞胎：有状态 mint/replay/容量/revoke。

## 1. 功能与目标

`#[path]` 表，不挂 `lib.rs` / `HostState`。

1. `apply(authority, payload)`：004-A 七键 → 存 patch text 私有 → mint `proposal:`+URL_SAFE_NO_PAD(32) → 九键 snapshot（**不含** text）
2. `inspect(authority, payload)`：两键 ref → 九键，无 text
3. `revoke(authority, payload)`：三键 → `held` 推 `revoked`
4. `assert_held(...)`：同一 mutex；成功四键 `{schemaVersion, snapshotVersion, ref, status}`

### 1.1 控制顺序

apply 七键同 004-A：`schemaVersion, rootRef, targetRef, baseFingerprint, patch, operationRef, idempotencyKey`。

- `schemaVersion=1`
- `rootRef` / `operationRef`：kind + id UTF-8 1..256 无 NUL + revision 1..2147483647 非 `-0`
- `targetRef`：CTR-002 九键拷贝；`kind` 只 `file` / `absent-leaf`；`targetRef.rootRef` 必须等于根 `rootRef`；`grantRevision` 必须等于 `rootRef.revision`；`identityFingerprint` / `baseFingerprint` 均为 `sha256:`+64 小写 hex **原样绑定**，表不得要求二者相等
- `patch`：`{schemaVersion:1, grammar:"replace-text-v1", text}`；text UTF-8 `0..1048576`、无 NUL；其它 grammar=`PATCH_INVALID`
- `idempotencyKey`：ITEM-13 Host safe-ASCII `1..256`，`^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`
- extra `lease` / `fence` / `checkpoint` / `commit` / `execute` / `path` / `touch` / `queue` / `grant` / `content` → `PATCH_INVALID`
- 同 attested + 同 key + 同绑定 replay 同一 ref
- 同 key 换绑定 → `PATCH_IDEMPOTENCY_CONFLICT`
- restart 清空；旧 ref `PATCH_PROPOSAL_NOT_FOUND`
- 每 attested 16384，满则 `PATCH_UNAVAILABLE`
- 不查 lease / checkpoint / files.rs / `assert_path`
- inspect / error 不得含 text / 绝对路径

```text
absent → held
held → revoked
restart → 空表
```

### 1.2 非目标

`FilePort.preparePatch`；02-027 §4.3；atomic replace；hunk；lease `assert_active`；`004-C`；13-004 整页 ready。

## 2–3. 边界与调用链

测试 `#[path]` 直接调 `PatchProposalState`。未来 native prepare 才接线，本页不改 `lib.rs`。COMMAND_NAMES 保持 42。

## 4. 允许修改

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-HOLD.md
crates/prologue-host-tauri/src/patch_proposal.rs
crates/prologue-host-tauri/tests/item_13_patch_proposal.rs
packages/sdk/test/fixtures/item-13/patch-proposal-table.v1.json
```

禁止改 `lib.rs` / `files.rs` / `sandbox.rs` / `checkpoint.rs` / `checkpoint_capture.rs` / `file_mutation_queue.rs` / 004-A/B 产品 / 42/13 / roadmap。禁止占用 `FX-ITEM-13-003` / `008` / `009` / `010`。fixture `FX-ITEM-13-011`。

## 5. Contract

### CTR-ITEM-13-017

**Surface：** `crates/prologue-host-tauri/src/patch_proposal.rs` 的 `PatchProposalState`。无 JS export。无 Tauri command。

**输入 / 输出：** apply 七键 + 私有 text → 九键 snapshot（无 text）；inspect 两键；revoke 三键；`assert_held` 四键 fact。

**稳定错误：** `PATCH_INVALID`、`PATCH_PROPOSAL_NOT_FOUND`、`PATCH_PROPOSAL_REVOKED`、`PATCH_IDEMPOTENCY_CONFLICT`、`PATCH_UNAVAILABLE`、`PATCH_AUTHORITY_INVALID`、`PATCH_PROTOCOL_INVALID`、`PATCH_ASSERT_MISMATCH`。

**Mock：** `FX-ITEM-13-011` + Rust `item_13_patch_proposal`。不要冻 13-004 整页。

## 6. 行为

N/A：OS touch、网络、secret。无 `Date`。同一 mutex。`restart()` 清空。写文件次数=0。

## 7. 验收

至少：apply 空 text；replay 同 ref；换 fingerprint conflict；inspect 九键无 text；revoke 后 assert=`PATCH_PROPOSAL_REVOKED`；restart=`PATCH_PROPOSAL_NOT_FOUND`；extra `lease`/`path`=`PATCH_INVALID`；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_proposal`。

```bash
cargo test -p tauri-plugin-prologue-host --test item_13_patch_proposal --manifest-path crates/prologue-host-tauri/Cargo.toml -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

cwd 若 workspace 不在仓库根，用 `crates/prologue-host-tauri` 跑 `cargo test --test item_13_patch_proposal`。

### Definition of Done

- [x] `#[path]` 表；不改 `lib.rs` / 42/13；零 touch
- [x] inspect/error 无 text；001-K 式 mint/replay/restart
- [x] 不是 `004-C`；13-004 整页仍 blocked
- [x] review Blocker/P1=0

## 8–9

需要 command / touch / `004-C` / 标 13-004 ready 时停止。页首 `ready / done`。整页保持 blocked。不得标 ACCEPT。

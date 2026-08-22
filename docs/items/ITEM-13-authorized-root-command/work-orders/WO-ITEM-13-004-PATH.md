# WO-ITEM-13-004-PATH same-command lease `assert_active` 然后 Write `assert_path`（零内容写）

> 本页是 ACT-ITEM-13-004 的 **004-PATH** 唯一开工入口。实现者只读本页、CTR-ITEM-13-021、已验收 [`12-005-C`](../../ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005-C.md) `assert_active`、已验收 [`WO-ITEM-13-002`](./WO-ITEM-13-002.md) `assert_path`、已验收 [`004-HOLD`](./WO-ITEM-13-004-HOLD.md) `kind` 字面 `file` / `absent-leaf`。这是一份可独立观察的 **Host-internal 组合**：同一函数内先 `SandboxLeaseState.assert_active`，立刻 `assert_path(Write, Existing|CreateLeaf)`。**不是** atomic replace。**不是** 内容写。**不是** `005-E` 零 touch 再 assert。**不是** GATE 读盘。**不是** STAGE/RESULT mega-wrapper。**不是** `004-C`。**不是** 新 Tauri command。**不得把 13-004 / 12-005 / 16-001 / 10-003 整页标 ready。** 字母名是 **`PATH`**。不得用 `C` / `E` / `Z`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-PATH` / `CTR-ITEM-13-021` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused Rust 9/9；GATE 回归 6/6；`COMMAND_NAMES.len()==42`；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | `assert_write_path_with_lease`：assert_active → Write `assert_path`。**不覆盖** atomic replace、读盘、001-K apply、`004-C`、`005-E`、004 整页 |
| 已完成前置 | `12-005-C` / `005-D` / `13-002` / `004-HOLD` kind 字面 `done`。**不**等 12-005 整页 / OS sandbox-exec / 24 写闸 |
| 直接后继 | leftover atomic replace / 内容写仍 forbidden。13-004 整页仍 blocked |
| 迁移分类 | `适配复用` GATE 的 assert_active 顺序 + 13-002 `assert_path` Write/CreateLeaf；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 005-C `assert_active` + 13-002 Write `assert_path` | **closed**（本刀组合） |
| `02` atomic replace / 内容写 / `005-E` / 新 command | **out of scope** |
| `03` 13-004 / 12-005 整页 ready | **out of scope** |

本页关闭 `BLOCK-13-004-02` 的 **same-command lease assert + Write 路径权威** 半边（零内容写）。不关 `BLOCK-13-004-08` atomic replace。禁止 `005-E`：必须在 assert 成功后立刻 `assert_path`；lease 失败则不得 walk。禁止包 GATE+STAGE+RESULT。

**为什么能冻 / 最小设计纠偏：** leftover 把「write touch」写成整块 forbidden，但 GATE 已证明读触点可与 atomic replace 拆开。Write 模式 `assert_path` 是路径权威（no-follow walk + Write capability），不是文件内容 mutation。HOLD 已冻 `kind=file|absent-leaf`。本刀只把二者接到同一函数。

**为什么不是 005-E：** 005-E 是「同一 command 内复验 N 次、仍 0 touch」。本刀有真实 no-follow walk。

**为什么不是 GATE：** GATE 走 Read + 读盘 + 001-K apply。本刀走 Write、不读正文、不加 snapshot 行。只读 grant 对本刀失败，对 GATE 可读。

**为什么不是 atomic replace：** 成功后目标 bytes 不变；CreateLeaf **不创建** 文件。源码不得 `OpenOptions` / `fs::write` / `rename` / `host_path(`。

## 1. 功能与目标

新文件 `patch_write_path.rs`，`#[path]` 测试。不挂 `lib.rs`。

```text
assert_write_path_with_lease(leases, lease_authority, grant, now_ms, payload)
→ 根九键
→ SandboxLeaseState.assert_active(leaseId, root id/revision, mode, digest, now_ms)
→ kind=file → assert_path(Write, Existing)
  kind=absent-leaf → assert_path(Write, CreateLeaf)
→ GuardedPath.kind 必须匹配
→ 五键 fact
```

根闭集九键：`{schemaVersion, rootRef, relativeSegments, targetFingerprint, leaseRef, mode, expectedCapabilityDigest, kind, idempotencyKey}`。

- `schemaVersion=1`
- `rootRef`：`{kind:"authorized-root",id,revision}`；id UTF-8 1..256 无 NUL；revision 1..2147483647 非 `-0`
- `relativeSegments` leftover 钉 CTR-ITEM-13-002：`1..256` 段；每段 UTF-8 `1..255`；合计 `<=4096`；禁止 `.` / `..` / NUL / `/` `\`
- `targetFingerprint` leftover 钉 `sha256:` + 64 小写 hex，**原样交给** `assert_path`；本刀不发明预像
- `leaseRef`：`{kind:"sandbox-lease",id,revision}`；维界同 GATE
- `mode`：非空 string，原样交给 `assert_active`
- `expectedCapabilityDigest`：`sha256:`+64 小写 hex 原样
- `kind` leftover 钉闭集字面 `"file"` / `"absent-leaf"`（HOLD `targetRef.kind`）。其它字面 / 缺省 → `PATCH_INVALID`
- `idempotencyKey`：ITEM-13 Host safe-ASCII `1..256`。本刀不 persist
- `now_ms` 是函数参数，不进 JSON。grant 是函数参数，不进 JSON
- extra `text` / `bytes` / `path` / `execute` / `touch` / `commit` / `queue` / `grant` / `content` / `checkpointId` / `pathRef` / `patch` → `PATCH_INVALID`
- GATE 十键对本刀非法（多 `checkpointId`/`pathRef`）。本刀九键对 GATE 非法
- `assert_active` 错误 **原样**返回 `SANDBOX_*`；此时不得 `assert_path`
- `assert_path` 错误 **原样**返回其 `code`（`ROOT_GRANT_REQUIRED` / `PATH_STALE` / `PATH_OUTSIDE_ROOT` / `PATH_UNSUPPORTED_TYPE` / `PATH_INPUT_INVALID` 等）
- `kind=file` 且 GuardedPath.kind 不是 File → `PATH_UNSUPPORTED_TYPE`
- `kind=absent-leaf` 且 GuardedPath.kind 不是 AbsentLeaf → `PATH_STALE`
- 禁止本文件出现第二次 `assert_active` 循环
- 禁止 `capture_from_path` / `.apply(` / `stored_text` / `stage_proposal` / `host_path(` / `fs::write` / `rename` / `OpenOptions`
- 禁止 `lib.rs` / 新 command / 改 `sandbox.rs` / `root_guard.rs` / `files.rs`
- 写文件次数=0；CreateLeaf 不得创建叶
- 成功五键闭集：`schemaVersion=1`、`snapshotVersion="write-path-v1"`、`rootRef` 回显、`kind` 回显、`status="asserted"`
- inspect / error / fact 不得含绝对路径 / owner body / text / bytes

### 1.2 非目标

atomic replace；内容写；GATE 读盘；STAGE/RESULT 组合；`004-C`；`005-E`；13-004 整页 ready。

## 2–3. 边界与调用链

测试 `#[path]`：`sandbox.rs`、`root_guard.rs`、`patch_write_path.rs`。先 `SandboxLeaseState.apply` 出 lease，再 PATH。grant 用 `FrozenGrantSnapshot` 姿势（同 GATE/CAPTURE）。不得 `#[path]` `checkpoint_capture.rs` / `staged_patch.rs` / `patch_result_snapshot.rs`。COMMAND_NAMES 保持 42。

## 4. 允许修改

```text
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-PATH.md
crates/prologue-host-tauri/src/patch_write_path.rs
crates/prologue-host-tauri/tests/item_13_patch_write_path.rs
packages/sdk/test/fixtures/item-13/patch-write-path.v1.json
```

禁止改 `lib.rs` / `files.rs` / `sandbox.rs` / `root_guard.rs` / `checkpoint.rs` / `checkpoint_capture.rs` / `patch_proposal.rs` / `patch_lease_capture.rs` / `staged_patch.rs` / `patch_result_snapshot.rs` / 42/13 / roadmap。禁止占用 `FX-ITEM-13-003` / `008`～`014`。fixture `FX-ITEM-13-015`。禁止 rustfmt 非 allowlist 文件。

## 5. Contract

### CTR-ITEM-13-021

**Surface：** `crates/prologue-host-tauri/src/patch_write_path.rs#assert_write_path_with_lease`。无 JS export。无 Tauri command。

**输入 / 输出：** closed 九键 + grant + now_ms → 五键 fact 或 `SANDBOX_*` / `ROOT_*` / `PATH_*` / `PATCH_INVALID`。

**Mock：** `FX-ITEM-13-015` + Rust `item_13_patch_write_path`。不要冻 13-004 / 12-005。

## 6. 行为

N/A：内容写、网络、secret。无 `Date`。目标文件 bytes 不变。CreateLeaf 不创建叶。无新 mutex。

## 7. 验收

至少：legal-min `kind=file` 有 lease 且 Write grant → `status=asserted` 且文件 bytes 不变；missing-lease → `SANDBOX_LEASE_NOT_FOUND` 且源码失败路径在 `assert_path` 之前；只读 grant → `ROOT_GRANT_REQUIRED`；`kind=file` 打在目录上失败；`kind=absent-leaf` 打在已存在文件上 → `PATH_STALE` 且文件仍在；extra `bytes`/`path`/`text`/`checkpointId` → `PATCH_INVALID`；GATE 十键对本刀非法；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_write_path`。源码必须含 `assert_active` 与 `assert_path`，且 `RootCapability::Write`。源码不得含 `capture_from_path` / `.apply(` / `stored_text` / `host_path(` / `fs::write` / `rename`。error / fact 无绝对路径。

```bash
cargo test --manifest-path crates/prologue-host-tauri/Cargo.toml --test item_13_patch_write_path --test item_13_patch_lease_capture -- --nocapture
node scripts/check-architecture.mjs --verify-only
```

**执行结果：** focused Rust 9/9；GATE 回归 6/6；`COMMAND_NAMES.len()==42`；`lib.rs` 不含 `patch_write_path` / `assert_write_path_with_lease`；`ARCHITECTURE_VALID`。独立复核 ACCEPT，Blocker/P1/P2=`0/0/0`。

### Definition of Done

- [x] 同一函数 assert_active 然后 Write assert_path；lease 失败 walk=0；零内容写
- [x] 不是 `005-E` / `004-C` / atomic replace / GATE+STAGE+RESULT 包；不改 42/13
- [x] 13-004 / 12-005 整页仍 blocked
- [x] review Blocker/P1=0

## 8–9

需要 atomic replace / 内容写 / `005-E` / 新 command / 标 13-004 ready 时停止。页首实现后改 `ready / done`。整页保持 blocked。不得标 ACCEPT。

# WO-ITEM-10-003-A-D fence retry 表 + mint 字面

> 本页是 ACT-ITEM-10-003-A 的 **A-D** 唯一开工入口。实现者只读本页、CTR-ITEM-10-032、已验收 12-008 `mint_ref_id` 姿势、已写死 003-A-B 八个错误码。这是一份可独立观察的设计切片：冻 Host `retry/recovery` 与 fence `ref.id` 文法。**不得把 10-003-A / 003-A-B / 12-005 / 03-012 / 007 / 008 / 04-011 整页标 ready。** 不得写 Host 表、不得改 31/10、不得发明 digest / `re_evaluate`、不得占用 `FX-ITEM-10-002` / `FX-ITEM-10-003`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-10` / `ACT-ITEM-10-003` 切片 `10-003-A-D` / `CTR-ITEM-10-032` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Host fence 八码 retry/recovery + mint id 文法。**不覆盖** Host 表产品、003-A 整页 |
| 已完成前置 | `WO-ITEM-10-003-A-B` I/O 盘点；`WO-ITEM-12-008` mint 姿势已验收；`WO-ITEM-02-020` union 已关 |
| 直接后继 | 003-A-B / 003-A 产品仍 blocked。不关 `BLOCK-12-005-04` |
| 迁移分类 | `适配复用` 12-008 CSPRNG + URL_SAFE_NO_PAD；不抄 `re_evaluate`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 003-A-B 八码 + 12-008 mint 姿势 + ExactRef 字符集 | **closed** |
| `02` Host 表 / `lib.rs` / 003-A 产品 | **out of scope** |
| `03` 007 / 008 / 03-010 / 03-012 / 04-011 整页 | **out of scope** |

本页关闭 `BLOCK-10-003-A-B-02` 与 `BLOCK-10-003-A-B-03`。不关产品半边。

**最终验收：`ACCEPT`。** docs-only；`ARCHITECTURE_VALID`。产品 allowlist 空。003-A / 003-A-B / 12-005 仍 `incomplete/blocked`。

## 1. 功能与目标

003-A-B 已点名两个缺口：retry 表未冻、mint 字面未冻。本刀把它们写成可引用字面，供未来 Host 表原样消费。本页产品 allowlist 为空。

### 1.1 retry / recovery（`BLOCK-10-003-A-B-02`）

`retry` 只许 `never | same_input | after_restart`。`recovery` 只许已验收 Host 动词 `fix_input | reopen_runtime`。**禁止** `re_evaluate`（那是 PolicyReceipt 语义）。

| code | retry | recovery |
|---|---|---|
| `FENCE_INPUT_INVALID` | `never` | `fix_input` |
| `FENCE_NOT_FOUND` | `never` | `fix_input` |
| `FENCE_REVOKED` | `never` | `fix_input` |
| `FENCE_MISMATCH` | `never` | `fix_input` |
| `FENCE_AUTHORITY_INVALID` | `never` | `reopen_runtime` |
| `FENCE_IDEMPOTENCY_CONFLICT` | `never` | `fix_input` |
| `FENCE_UNAVAILABLE` | `after_restart` | `reopen_runtime` |
| `FENCE_PROTOCOL_INVALID` | `after_restart` | `reopen_runtime` |

`NOT_FOUND` / `REVOKED` 用 `fix_input`：旧 ref 不能复活，caller 必须重新 issue。不是再评一次 Policy。

wire error 闭集键：`code, retry, recovery`。adapter 另加 `operation=issue|inspect|revoke`。assert 的 operation 只留进程内。正文不得含 path / argv / origin / owner / raw hash preimage。

### 1.2 mint 字面（`BLOCK-10-003-A-B-03`）

适配 12-008 `mint_ref_id`，不发明 digest tag：

```text
id = "fence:" || URL_SAFE_NO_PAD(CSPRNG(32 bytes))
kind = "dispatch-fence"
revision = 1
attempts = 8
CSPRNG fail 或 8 次 collision → FENCE_UNAVAILABLE
```

- `URL_SAFE_NO_PAD` = 已验收 `base64` crate `URL_SAFE_NO_PAD`（字母数字 + `-` `_`，无 `/` `+` `=`）
- CSPRNG = 已验收 `getrandom::fill`
- 整串必须过 accepted ExactRef `ID_PATTERN`（允许 `:`，禁止 `/`）
- 禁止 caller id、AtomicStore id、`sha256:` digest、content hash 当 id
- replay 同 attested + 同 key + 同三元组 **不**二次 CSPRNG

### 1.3 非目标

写 `dispatch_fence.rs` / toml / `lib.rs`；冻 capacity `16384`；改 003-A-A 比较；关 `BLOCK-12-005-04`；把 003-A / 007 / 008 / 03-012 / 04-011 标 ready。

## 2. 必要背景与系统边界

ITEM-10 拥有 fence 错误政策与 mint 文法。ITEM-02 拥有 CSPRNG / base64 实现 crate，本页只引用已验收姿势。无产品文件。

## 3. 架构位置与调用链

```text
future Host issue
→ 本页 mint 字面签发 ref.id
→ 失败映射本页 retry/recovery
```

当前不可编码。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-A.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-A-B.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-003-A-D.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

禁止改 `packages/**` / `crates/**` / 003-A-A / 003-A-C 产品。产品 allowlist 空。

## 5. Contract

### CTR-ITEM-10-032

**Surface：** 无代码。只冻 §1.1 表与 §1.2 文法。

**稳定错误：** 八码 + 上表 retry/recovery。

**版本：** `1`。改 mint 前缀 / 字节数 / 尝试次数 / recovery 动词 / 抄入 `re_evaluate` 均 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 digest。

## 7. 验收

docs-only。`cwd=/Users/yijunwang/code/prologue`：

```bash
node scripts/check-architecture.mjs --verify-only
```

- [x] 产品 allowlist 空；未改 `packages/**` / `crates/**`
- [x] 八码 retry/recovery 已写入 Contract；无 `re_evaluate`
- [x] mint 字面是 `fence:` + URL_SAFE_NO_PAD(32) + 8 次；无 digest id
- [x] 003-A / 003-A-B / 12-005 仍 `incomplete/blocked`
- [x] 未把 007 / 008 / 03-010 / 03-012 / 04-011 整页标 ready

## 8. 失败与恢复

需要写 Host 产品、发明 digest id、抄 `re_evaluate`、或把整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。003-A / 003-A-B 保持 blocked。

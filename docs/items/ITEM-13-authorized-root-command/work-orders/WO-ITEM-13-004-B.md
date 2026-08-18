# WO-ITEM-13-004-B commit 信封 Domain 编译

> 本页是 ACT-ITEM-13-004 的 **004-B** 唯一开工入口。实现者只读本页、CTR-ITEM-13-015、已验收 004-A / 001 / 002 / 003 / 010。这是一份可独立观察的组合切片：闭集十一键 → 冻结 commit 写信封。**不得把 13-004 / 12-005 / 10-003 整页标 ready。** 不得调 Host，不得 touch，不得 persist `patch-proposal`，不得开放 `FilePort.preparePatch` / `commitPatch` 或任何 command Tool，不得领取 12-005 Host plugin / 02-016 产品，不得 lookup lease / checkpoint / secret-scan / Effect / fence，不得占用 `FX-ITEM-13-003`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-B` / `CTR-ITEM-13-015` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `compileCommitPatchIntentV1`：commit 写信封。**不覆盖** Host prepare/commit、proposal persist、hunk apply、atomic replace、queue、command argv、lease assert+touch |
| 已完成前置 | `WO-ITEM-13-004-A` / `001` / `002` / `003` / `010` `done/accepted` |
| 直接后继 | 13-004 / 13-005 / 13-006 / 12-005 / 10-003 / 16-001 / 24-009 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `借鉴` Adeptify write_text 的 fail-closed、error 无绝对路径。ExactRef 闭集 / prepare·commit 分相 / checkpoint / secret-scan / lease 原样绑定全新。vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 004-A + ExactRef kinds + fingerprint 文法 | **closed** |
| `02` 12-005 lease 产品 / same-command assert+touch | **out of scope**。`sandboxLeaseRef` 只做 kind 校验 |
| `03` 16-001 Host checkpoint / 24-009 写闸 receipt / 10-003 整页 | **out of scope**。三枚 ref 只做 kind 校验 |
| `04` 13-004 / 13-005 queue / 13-006 command / 02 file-write topology | **out of scope** |

本页关闭 `BLOCK-13-004-09` 的 **commit 信封 Domain 半边**。shape-only 八枚 ExactRef 都不是执行权。Host commit、proposal persist、hunk apply、touch 仍开。

**最终验收：`ACCEPT`。** focused 13/13；004-A 回归 11/11；010 回归 10/10；allowlist tsc 0；`ARCHITECTURE_VALID`。13-004 / 12-005 / 10-003 整页仍 blocked。

## 1. 功能与目标

CTR-ITEM-13-004 的 `CommitPatchInput` 仍是 Item 级草稿：无 `schemaVersion`，十键绑着未整页验收的 lease / checkpoint / secret-scan / Effect / fence / grant。本刀只把 **commit 输入**收成可观察 Domain 编译：合法一次交出冻结信封，供未来 Host `commitPatch` 原样消费；非法一律 `PATCH_INVALID`。不 persist proposal，不读 004-A 信封，不算新内容 hash，不调 `classifySecretScanV1`，不调 `assert_active`。

根闭集 11 键：

`schemaVersion, proposalRef, expectedProposalRevision, expectedTargetFingerprint, effectRef, authorizationGrantRef, policyReceiptRef, sandboxLeaseRef, dispatchFenceRef, checkpointRef, secretScanDecisionRef`

- `schemaVersion=1`
- `proposalRef`：`validateExactRef(..., "patch-proposal")`；Admin 错误收成 `PATCH_INVALID`。本刀不 mint、不 persist 该 kind
- `expectedProposalRevision`：整数、finite、safe、非 `-0`、`1..2147483647`，且 **必须等于** `proposalRef.revision`
- `expectedTargetFingerprint`：`sha256:` + 64 小写 hex，**原样绑定**。Domain **不得**把它和任何其它字段比较，也不得发明内容 / identity 预像
- `effectRef`：`ExactRef<"effect">`
- `authorizationGrantRef`：`ExactRef<"authorization-grant">`
- `policyReceiptRef`：`ExactRef<"policy-receipt">`
- `sandboxLeaseRef`：`ExactRef<"sandbox-lease">`。只证明 own-key + kind，**不是** 12-005 lease 产品，不 lookup 表
- `dispatchFenceRef`：`ExactRef<"dispatch-fence">`
- `checkpointRef`：`ExactRef<"checkpoint">`。不要求 Host `ready`，不读 16-001 行
- `secretScanDecisionRef`：`ExactRef<"secret-scan-decision">`。不读 24-009 receipt 体，不当写闸
- extra-key / `path` / `url` / `cwd` / `argv` / `apply` / `queue` / `prepare` / `patch` / `text` / `execute` / `fetch` / `origin` / `content` / `lease` / `grant` / `policy` / `secret` / `touch` / `command` / `idempotencyKey` / 根级 `rootRef` / `targetRef`：`PATCH_INVALID`，Host=0
- 合法：一次交出冻结十一键信封（八枚 ref 与 caller 别名分离）
- 八枚 ref 之间 **不得**互比 owner / session / proposal / content。那是未来 Host same-command 的事
- 不 persist；无 `Date`；数字字面不得下划线
- 源码不得出现 `https://`、`host/`、`fetch(`、`new Date`

为何不是更窄的三键半边：草稿十键里的七枚外国 ref 已是 required own-key，13-003 对 `sandboxLeaseRef` 也只做 kind。砍掉它们会把 CTR-004 写反。hunk grammar 已被 004-A 拒绝；proposal persist 需要 Host prepare，不是 Domain 信封。

Adeptify write_text 是同一 command 内 fingerprint 核对后立刻 atomic replace。那些同命令 touch **不是** Prologue 数字。本刀只借鉴 fail-closed / 无绝对路径；禁止复制源码。

### 1.1 非目标

Host `preparePatch` / `commitPatch` / `file_mutation.rs`；`FilePort` 两方法；atomic replace；mutation queue；command argv / `CommandPort`；12-005 lease 表 / assert+touch；16-001 Host snapshot / `ready`；24-009 写闸 `SecretScanDecisionReceipt` 消费；10-003 Effect / Grant / fence 产品；02 file-write topology；hunk apply；`FX-ITEM-13-003`；13-004 整页 ready。

## 2. 必要背景与系统边界

ITEM-13 的 Domain 编译落在 `packages/sdk/src/agent/domain/**`。Domain 只许 kernel 或同域 domain。必须调用已验收 `validateExactRef`，catch Admin error 后收成 `PATCH_INVALID`。禁止 import `agent/ports/**`、`host/**`、`policy/**`、`observability/**`、`checkpoint/**`。无 Host。无 13→12→13 环。

004-A 已冻 prepare 七键。本刀 **不得**改 `prepare-patch-intent.ts`，不得把 commit 键写进 prepare，不得把 004-A 信封当 proposal。003 已冻只读四方法；本刀不得改 `file-port.ts`。

12-005 leftover：005-A/B Domain 与 005-C 表已验收，lease **产品接线**仍开。本刀消费的是 kind 字符串 `sandbox-lease`，不是那张表，更不是 02-016 §4.3。

## 3. 架构位置与调用链

```text
compileCommitPatchIntentV1(闭集 11 键)
→ validateExactRef × 8
→ expectedProposalRevision === proposalRef.revision
→ 冻结 commit 信封
```

未来 Host commit 才能 same-command 复验 lease / Policy / fence / checkpoint / secret-scan 并 touch。本页 invoke=0、I/O=0、lookup=0。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-13-authorized-root-command/contract.md
docs/items/ITEM-13-authorized-root-command/behavior.md
docs/items/ITEM-13-authorized-root-command/README.md
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004.md
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-B.md
packages/sdk/src/agent/domain/commit-patch-intent.ts
packages/sdk/test/fixtures/item-13/commit-patch-intent.v1.json
packages/sdk/test/item-13/p0/commit-patch-intent.test.ts
```

禁止改 001/002/003/004-A/010 产品、`file-port.ts`、Host / ACL / `default.toml`、`file_mutation.rs`、`crates/**`、roadmap、12-005 / 10-003 页首。fixture `FX-ITEM-13-009`。禁止占用 `FX-ITEM-13-003`。

闭集读取与 004-A / 12-005-A 同类：`Object.prototype`、exact own enumerable data、descriptor-safe。合法 Array 不出现在本信封根或任一 ref；若实现者误把它们当 array 读，一律 `PATCH_INVALID`。

## 5. Contract

### CTR-ITEM-13-015

**Surface：** `packages/sdk/src/agent/domain/commit-patch-intent.ts#compileCommitPatchIntentV1`。无 public export。不实现 `FilePort.commitPatch`。

**输入 / 输出：** 11 键闭集 → `{schemaVersion:1,proposalRef,expectedProposalRevision,expectedTargetFingerprint,effectRef,authorizationGrantRef,policyReceiptRef,sandboxLeaseRef,dispatchFenceRef,checkpointRef,secretScanDecisionRef}` 或 `PATCH_INVALID`。

**稳定错误：** 只有 `PATCH_INVALID`。不发 `FILE_*` / `CHECKPOINT_*` / `SECRET_SCAN_*` / `FILE_POLICY_DENIED` / `SANDBOX_*`。

**Mock / 消费方：** focused `FX-ITEM-13-009`。004-A + 010 回归。不要冻 13-004 整页。

**版本：** `1`。Host prepare/commit、proposal persist、hunk grammar、lease lookup、touch 进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret（写闸归 24-009，本刀不 classify、不读 receipt 体）。不 persist。无 `Date`。不发明 fingerprint 预像。Provider effect=0。shape-only 八枚 ref 不能授权后续 I/O。并发 / 崩溃 / 回滚 N/A：纯函数，无状态。

## 7. 验收

`commit-patch-intent.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-13-009",contractVersion:1,cases:[...]}`。至少：合法十一键；`expectedProposalRevision` 不等于 `proposalRef.revision` 非法；`expectedProposalRevision=0` 非法；`expectedTargetFingerprint` 非 `sha256:` 非法；`proposalRef.kind` 非 `patch-proposal` 非法；`sandboxLeaseRef.kind` 非 `sandbox-lease` 非法；缺 `checkpointRef` 非法；`path` extra-key 非法；`lease` extra-key 非法；`prepare` extra-key 非法；`authorizationGrantRef.kind` 非 `authorization-grant` 非法。组合：004-A `prepare-patch-intent` 与 010 `authorized-root-input` 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/commit-patch-intent.test.ts packages/sdk/test/item-13/p0/prepare-patch-intent.test.ts packages/sdk/test/item-13/p0/authorized-root-input.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest packages/sdk/src/agent/domain/commit-patch-intent.ts packages/sdk/test/item-13/p0/commit-patch-intent.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：上门 exit 0；无 Host/touch/command Tool / lease lookup；无 vendor copy；13-004 / 12-005 / 10-003 页首仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 Host write touch / 开放 command Tool / 领取 12-005 plugin / 把 13-004 / 12-005 / 10-003 整页标 ready / 把 shape-only ref 当执行权时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / ready`。实现者只领本页。13-004 整页保持 blocked。

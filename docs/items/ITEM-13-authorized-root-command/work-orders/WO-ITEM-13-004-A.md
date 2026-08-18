# WO-ITEM-13-004-A prepare 信封 Domain 编译

> 本页是 ACT-ITEM-13-004 的 **004-A** 唯一开工入口。实现者只读本页、CTR-ITEM-13-014、已验收 001/002/003/010、CTR-ITEM-13-002 `OpaquePathRef` 九键、ITEM-13 Host safe-ASCII idempotency。这是一份可独立观察的组合切片：闭集七键 → 冻结 prepare 写信封。**不得把 13-004 / 12-005 / 10-003 整页标 ready。** 不得调 Host，不得 touch 文件，不得开放 `FilePort.preparePatch` / `commitPatch` 或任何 command Tool，不得领取 12-005 Host plugin / 02-016 产品，不得占用 `FX-ITEM-13-003`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-004` 切片 `13-004-A` / `CTR-ITEM-13-014` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `compilePreparePatchIntentV1`：prepare 写信封。**不覆盖** Host prepare/commit、atomic replace、queue、command argv、lease assert+touch |
| 已完成前置 | `WO-ITEM-13-001` / `002` / `003` / `010` `done/accepted` |
| 直接后继 | 13-004 / 13-005 / 13-006 / 12-005 / 10-003 / 16-001 / 24-009 整页仍 blocked。不得把它们标 ready |
| 迁移分类 | `借鉴` Adeptify `authorized_root_file_commands.rs` write_text 的 fail-closed、fingerprint 原样绑定、NUL/越界拒写、error 无绝对路径。ExactRef / OpaquePathRef / prepare·commit 分相 / checkpoint / secret-scan / 1MiB cap 全新。vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001/002/003/010 + CTR-002 `OpaquePathRef` + Host idempotency | **closed** |
| `02` 12-005 lease 产品 / same-command assert+touch | **out of scope** |
| `03` 16-001 Host checkpoint / 24-009 写闸 receipt / 10-003 整页 | **out of scope** |
| `04` 13-004 / 13-005 queue / 13-006 command / 02 file-write topology | **out of scope** |

本页关闭 `BLOCK-13-004` 的 **prepare 信封 Domain 半边**。shape-only `targetRef` 不是 path authority。Host prepare、commit、touch 仍开。

**最终验收：`ACCEPT`。** focused 11/11；010 回归 10/10；allowlist tsc 0；`ARCHITECTURE_VALID`。13-004 / 12-005 / 10-003 整页仍 blocked。

## 1. 功能与目标

CTR-ITEM-13-004 的 `PreparePatchInput` 仍是 Item 级草稿：无 `schemaVersion`，`UnifiedPatch` 未闭集，commit 还绑着未验收的 lease/checkpoint/secret-scan。本刀只把 **prepare 输入**收成可观察 Domain 编译：合法一次交出冻结信封，供未来 Host `preparePatch` 原样消费；非法一律 `PATCH_INVALID`。不创建 `patch-proposal`，不写盘，不算新内容 hash，不调 `classifySecretScanV1`。

根闭集 7 键：

`schemaVersion, rootRef, targetRef, baseFingerprint, patch, operationRef, idempotencyKey`

- `schemaVersion=1`
- `rootRef`：`validateExactRef(..., "authorized-root")`；Admin 错误收成 `PATCH_INVALID`
- `targetRef`：闭集九键，结构等于 CTR-002 `OpaquePathRef`（本文件本地声明，**禁止** import `agent/ports/file-port.ts`）
  - `schemaVersion=1`
  - `ref`：`ExactRef<"opaque-path">`
  - `rootRef`：`ExactRef<"authorized-root">`，且 kind/id/revision **必须等于** 根 `rootRef`
  - `grantRevision`：整数、finite、safe、非 `-0`、`1..2147483647`，且 **必须等于** `rootRef.revision`
  - `kind`：只允许 `"file"` 或 `"absent-leaf"`；`"directory"`=`PATCH_INVALID`
  - `sizeClass`：`"empty"` / `"bounded"` / `"large"`
  - `mtimeMs`：`null` 或整数、finite、safe、非 `-0`、`0..9007199254740991`
  - `identityFingerprint`：`sha256:` + 64 小写 hex，**原样绑定**，不发明 inode 预像
  - `safeRelativeDisplay`：string、NFC、UTF-8 `1..4351`、无 NUL/C0（含 TAB/LF/CR 也不收）、无 unpaired surrogate
- `baseFingerprint`：`sha256:` + 64 小写 hex，**原样绑定**。它不是 `identityFingerprint`；Domain **不得**要求二者相等，也不得发明内容预像
- `patch`：闭集三键 `{schemaVersion:1, grammar:"replace-text-v1", text}`
  - `text`：string、UTF-8 `0..1048576`、无 NUL、无 unpaired surrogate；TAB/LF/CR 合法。不要求 NFC
  - 任何其它 `grammar`（含自造 `unified-hunks-v1`）=`PATCH_INVALID`。本刀不实现 hunk apply
- `operationRef`：`validateExactRef(..., "operation")`
- `idempotencyKey`：ITEM-13 Host safe-ASCII，UTF-8 `1..256`，文法 `^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`
- extra-key / `lease` / `fence` / `checkpoint` / `secret` / `commit` / `execute` / `path` / `url` / `cwd` / `argv` / `apply` / `queue` / `grant` / `policy` / `origin` / `fetch` / `content` / 根级 `text`：`PATCH_INVALID`，Host=0
- 合法：一次交出冻结七键信封（`targetRef`/`patch` 亦 deep-freeze，与 caller 别名分离）
- 不 persist；无 `Date`；数字字面不得下划线
- 源码不得出现 `https://`、`host/`、`fetch(`、`new Date`

Adeptify write_text 是同一 command 内 fingerprint 核对后 **立刻 atomic replace**（2MiB、`relative_path`、`operation_id` 字符串、`AlreadyApplied`）。那些数字和同命令 touch **不是** Prologue 数字。本刀只借鉴 fail-closed / 原样绑定 / NUL 拒收 / 无绝对路径；禁止复制源码。

### 1.1 非目标

Host `preparePatch` / `commitPatch` / `file_mutation.rs`；`FilePort` 两方法实现；atomic replace；mutation queue；command argv / `CommandPort`；12-005 lease 表 / assert+touch；16-001 Host snapshot；24-009 `SecretScanDecisionReceipt`；10-003 Effect/fence 产品；02 file-write topology；`FX-ITEM-13-003`；13-004 整页 ready。

## 2. 必要背景与系统边界

ITEM-13 的 Domain 编译落在 `packages/sdk/src/agent/domain/**`。Domain 只许 kernel 或同域 domain。必须调用已验收 `validateExactRef`，catch Admin error 后收成 `PATCH_INVALID`。禁止 import `agent/ports/**`、`host/**`、`policy/**`、`observability/**`、`checkpoint/**`。无 Host。无 13→12→13 环。

003 已冻只读四方法；本刀不得改 `file-port.ts` / `file-port-input.ts` / `files.rs`。002 `assert_path` 已含 Write capability，本刀不收窄、不重写 guard。

## 3. 架构位置与调用链

```text
compilePreparePatchIntentV1(闭集 7 键)
→ validateExactRef("authorized-root" | "opaque-path" | "operation")
→ 冻结 prepare 信封
```

未来 Host prepare 才能 assert_path / 出 proposal。本页 invoke=0、I/O=0。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-13-authorized-root-command/contract.md
docs/items/ITEM-13-authorized-root-command/behavior.md
docs/items/ITEM-13-authorized-root-command/README.md
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004.md
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-004-A.md
packages/sdk/src/agent/domain/prepare-patch-intent.ts
packages/sdk/test/fixtures/item-13/prepare-patch-intent.v1.json
packages/sdk/test/item-13/p0/prepare-patch-intent.test.ts
```

禁止改 001/002/003/010 产品、`file-port.ts`、Host / ACL / `default.toml`、`file_mutation.rs`、`crates/**`、roadmap、12-005 / 10-003 页首。fixture `FX-ITEM-13-008`。禁止占用 `FX-ITEM-13-003`。

闭集读取与 010 / 12-005-A 同类：`Object.prototype`、exact own enumerable data、descriptor-safe。合法 Array 不出现在本信封根或 `targetRef`/`patch`；若实现者误把它们当 array 读，一律 `PATCH_INVALID`。

## 5. Contract

### CTR-ITEM-13-014

**Surface：** `packages/sdk/src/agent/domain/prepare-patch-intent.ts#compilePreparePatchIntentV1`。无 public export。不实现 `FilePort.preparePatch`。

**输入 / 输出：** 7 键闭集 → `{schemaVersion:1,rootRef,targetRef,baseFingerprint,patch,operationRef,idempotencyKey}` 或 `PATCH_INVALID`。

**稳定错误：** 只有 `PATCH_INVALID`。不发 `FILE_*` / `CHECKPOINT_*` / `SECRET_SCAN_*` / `FILE_POLICY_DENIED` / `SANDBOX_*`。

**Mock / 消费方：** focused `FX-ITEM-13-008`。010 回归。不要冻 13-004 整页。

**版本：** `1`。Host prepare/commit、hunk grammar、lease lookup、touch 进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret（正文扫描归 24-009，本刀不 classify）。不 persist。无 `Date`。不发明 fingerprint 预像。Provider effect=0。shape-only `targetRef` 不能授权后续 I/O。

## 7. 验收

`prepare-patch-intent.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-13-008",contractVersion:1,cases:[...]}`。至少：合法 `file` + 空 `text`；合法 `absent-leaf`；`text` 恰好 `1048576` 合法；`text` `1048577` 非法；`kind=directory` 非法；`grammar` 非 `replace-text-v1` 非法；NUL `text` 非法；`lease` extra-key 非法；`targetRef.rootRef` 与根 `rootRef` 不等非法；`grantRevision` 不等于 `rootRef.revision` 非法；`baseFingerprint` 非 `sha256:` 非法。组合：010 `authorized-root-input` 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/prepare-patch-intent.test.ts packages/sdk/test/item-13/p0/authorized-root-input.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest packages/sdk/src/agent/domain/prepare-patch-intent.ts packages/sdk/test/item-13/p0/prepare-patch-intent.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：上门 exit 0；无 Host/touch/command Tool；无 vendor copy；13-004 / 12-005 / 10-003 页首仍 `incomplete/blocked`。

## 8. 失败与恢复

需要 Host write touch / 开放 command Tool / 领取 12-005 plugin / 把 13-004 / 12-005 / 10-003 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。13-004 整页保持 blocked。

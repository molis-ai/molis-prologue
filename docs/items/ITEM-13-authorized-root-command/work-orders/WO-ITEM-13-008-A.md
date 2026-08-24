# WO-ITEM-13-008-A leftover unique：Memory Mock AuthorizedRoot

> 本页是 ACT-ITEM-13-008 **P0 leftover unique** 的唯一开工入口。**不得**新建 `008-A-A`。实现者只读本页、CTR-ITEM-13-065、CTR-ITEM-13-001 四 parser、CTR-ITEM-13-010 Mock 两句、已验收 [`WO-ITEM-13-010`](./WO-ITEM-13-010.md)、[`WO-ITEM-12-007-C`](../../ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-007-C.md) bind 姿势。这是一份可独立观察的组合切片：`bindMockAuthorizedRootV1` 消费四 parser，维护 process-memory grant 表，injected chooser 只返回 virtual `selected|cancelled`。**不得** native picker、**不得** 绝对路径、**不得** 声称 symlink/OS sandbox、**不得** mock-command-host / ScriptPort / git-read。**不得把 12-005 / 13-006 Host spawn / 13-007 ScriptPort / 13-008-B 整页标 ready。** 不得占用 `FX-ITEM-13-001`～`013` / `049`～`057`。禁止 `008-A-A`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-13` / `ACT-ITEM-13-008` leftover unique `13-008-A` / `CTR-ITEM-13-065` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover unique Memory Mock AuthorizedRoot：bindMockAuthorizedRootV1 + 四 parser；focused 19/19；010 回归 10/10；isolated tsc 0；ARCHITECTURE_VALID；fresh review Blocker/P1=`0/0`；无 `008-A-A`；未占用 `FX-ITEM-13-001` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | testing `bindMockAuthorizedRootV1`。**不覆盖** mock-command-host、command-script 整表、crate parity、git-read、ScriptPort、OS |
| 已完成前置 | 13-001 / 002 / 010 `done/accepted`；001–007 leftover `done`；12-007-C bind 姿势 `done` |
| 直接后继 | mock-command-host / crate parity / 008-B / 009 仍 blocked。不得把 12-005 整页标 ready |
| 迁移分类 | `适配复用` 007-C bind + 13-010 四 parser；virtual grant 表 `全新实现`；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 13-001 Port 四方法 + 13-010 四 parser | **closed** |
| `02` native picker / Gate4 / `ROOT_NATIVE_PICKER_UNAVAILABLE` | **out of scope**。CTR-010：真实 selected/cancel 不得用 mock chooser 替代 |
| `03` mock-command-host / ScriptPort Host / tree-kill / secret injection | **out of scope**。13-007 Host / 02 script topology 仍开。wrapping `CommandPort.execute` 当 Mock **过薄**且会真 spawn |
| `04` 12-005 OS / 008-B git-read / 13-009 staging | **out of scope** |

**为什么能冻：** 001/010 已关 parser + lifecycle 字面。MemoryHost 的 `authorizedRoot` 是 topology stub（合法 input 仍 `HOST_CAPABILITY_MISSING`），不是 grant 表。本 leftover 是 13-owned 可观察产品：四方法到达 memory 行、chooser 不碰 native picker、error 走 `ROOT_*`。外国 OS / ScriptPort / git 诚实标 out of scope（03-012-S 姿势）。

**为什么不是 wrapping leftover-pin：** 不是 typed `T`、不是 public barrel、不是 MemoryHost 再包一层、不是 001 lifecycle 测试双胞胎。禁止 `008-A-A`。

## 1. 功能与目标

`bindMockAuthorizedRootV1(input)`：

1. 闭集键恰好 `schemaVersion, chooser`。`schemaVersion` 恰好 `1`。
2. `chooser` 必须是可枚举 data-descriptor 函数。`Function.prototype.bind` 捕获一次。
3. extra `origin` / `path` / `list` / `title` / `Date` / `host` / accessor / 非 `Object.prototype` → `RUNTIME_OPTIONS_INVALID`。
4. 合法输出冻结 `{ requestGrant, reauthorize, inspect, revoke, restart }`。前四方法实现 `AuthorizedRootPort`。

### 1.1 chooser

`chooser()` 必须同步返回闭集：

- `{ kind:"cancelled" }`
- `{ kind:"selected", safeDisplayName }`：`safeDisplayName` identity UTF-8 `1..256`，禁止 `/` `\` NUL control、禁止绝对路径字面

其它 shape / extra `path` / `origin` / `handle` → 方法抛 `ROOT_PROTOCOL_INVALID`（operation 为当前方法），**mint=0**。禁止发 `ROOT_NATIVE_PICKER_UNAVAILABLE`。

### 1.2 控制顺序

```text
requestGrant(raw)
→ parseRequestRootGrantInputV1(raw)；undefined → ROOT_INPUT_INVALID，chooser=0
→ 同 idempotencyKey：fingerprint=purpose+canonical capabilities
   同 fingerprint → 原 outcome（含 cancelled），chooser=0
   异 fingerprint → ROOT_IDEMPOTENCY_CONFLICT，chooser=0
→ chooser()
→ cancelled：记 terminal cancelled，无行
→ selected：mint `rootRef={kind:"authorized-root", id:"root:"+seq, revision:1}`
   seq 从 1 递增十进制无前导零；**不得**把 idempotencyKey（可含 `/`）写入 id
→ 回 `{kind:"selected", grant}` 七键 grant 或 `{kind:"cancelled"}`
```

`reauthorize`：先四键+rootRef parser。行缺失（含 restart 后）→ chooser selected 则 **新** id revision=1，不得恢复旧 id。同进程 active 行且 `expectedRevision===row.revision` 且 chooser selected → **同一** id `revision+1`。chooser cancelled 不改旧行。revision 不符 → `ROOT_REVISION_CONFLICT`，chooser=0。

`inspect`：parser 两键。缺行 / restart 后 → `{kind:"reauthorization-required", reason:"host-restarted-or-unknown"}`。revoked 行 → `reason:"revoked"`。active → `{kind:"active", grant}`。

`revoke`：parser 四键。缺行 → `ROOT_GRANT_REQUIRED`。revision 不符 → `ROOT_REVISION_CONFLICT`。成功 tombstone；同 key 同 ref replay 同一 receipt。同 key 换 ref → `ROOT_IDEMPOTENCY_CONFLICT`。

`restart()`：清空表与 idempotency map。之后 inspect 旧 ref 一律 `host-restarted-or-unknown`。无 restore。

Grant 投影闭集：`schemaVersion, rootRef, purpose, capabilities, safeDisplayName`。**无** path / handle / inode。capabilities 必须是 001 canonical tuple 的冻结副本。

### 1.3 非目标

native picker、`ROOT_NATIVE_PICKER_UNAVAILABLE`、mock-command-host、`command-script.test.ts`、`mock-tauri-parity.test.ts`、`item_13_authorized_root_command.rs`、ScriptPort、git-read、FilePort、OS `sandbox-exec`、public `@prologue/sdk/testing`、改 MemoryHost / Tauri / 001 lifecycle 测试。

## 2. 必要背景与系统边界

CTR-001：native picker 是唯一 path authority；JS 只见 ref/safe display。CTR-010：Mock 用 virtual refs；不得执行真实 process 或声称 symlink/OS；WO-001 Gate4 不得用 mock chooser 替代。13-010：Mock 必须调用四 parser，把 `undefined` 映射自身错误（本刀=`ROOT_INPUT_INVALID`），不得复制 grammar。MemoryHost stub 保持 fail-closed topology，本页不得改它。

ITEM-13 独占 `packages/sdk/src/testing/mock-authorized-root.ts`。无 13→12→13 环。不开放 write/command/network Tool。

## 3. 架构位置与调用链

```text
future TestKit
→ bindMockAuthorizedRootV1
→ parse*InputV1（13-010）
→ process-memory grant 行 + injected chooser
→ AuthorizedRootPort
```

必须放在 `packages/sdk/src/testing/mock-authorized-root.ts`。禁止放进 `agent/ports` 产品。禁止 public export。禁止改 `host/tauri/authorized-root.ts` / `testing/memory-host.ts`。

## 4. 技术逻辑

允许修改：

```text
packages/sdk/src/testing/mock-authorized-root.ts
packages/sdk/test/item-13/p0/mock-authorized-root.test.ts
packages/sdk/test/fixtures/item-13/mock-authorized-root.v1.json
docs/items/ITEM-13-authorized-root-command/contract.md
docs/items/ITEM-13-authorized-root-command/behavior.md
docs/items/ITEM-13-authorized-root-command/README.md
docs/items/ITEM-13-authorized-root-command/work-orders/WO-ITEM-13-008-A.md
```

禁止改 001–007 产品、MemoryHost、Tauri、crate、`default.toml`、roadmap。禁止 leftover junk。SOURCE 必须含字面静态 import 四个 `parse*InputV1`。不得 `Date.now` / HMAC / 发明 path digest。并发：单 JS 线程 memory 表；同 key 第二次调用见第一次终态。N/A：Host crash recovery（restart() 是显式测试缝）。

错误对象冻结 `{code, retry, recovery, operation}`，码只许 CTR-009 已有 `ROOT_*`（不含 picker unavailable）。retry/recovery 照抄 CTR-009。

## 5. Contract

本 leftover 冻结 CTR-ITEM-13-065。mock-command-host / 008-B / `008-A-A` 不得由执行者补猜。

## 6. 行为与边界

覆盖：合法 selected mint；cancelled 无行；same-key replay；changed fingerprint conflict；revoke 后 inspect `revoked`；restart 后 inspect `host-restarted-or-unknown`；parser 失败 chooser=0；extra `path` bind 失败。error/grant 无绝对路径。N/A：secret。无 `Date`。

## 7. 验收

`mock-authorized-root.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-13-058",contractVersion:1,cases:[...]}`。至少：selected mint、cancelled、same-key replay、changed-key conflict、revoke→inspect revoked、restart→unknown、parser extra-key、chooser extra path、bind extra origin。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/mock-authorized-root.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-13/p0/authorized-root-input.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/testing/mock-authorized-root.ts packages/sdk/test/item-13/p0/mock-authorized-root.test.ts
node scripts/check-architecture.mjs --verify-only
git diff --check -- packages/sdk/src/testing/mock-authorized-root.ts packages/sdk/test/fixtures/item-13/mock-authorized-root.v1.json packages/sdk/test/item-13/p0/mock-authorized-root.test.ts
```

DoD：必须调用 shipped 四 parser；chooser≠native picker；无 `008-A-A`；无 `FX-ITEM-13-001`；001 input 回归绿；`ARCHITECTURE_VALID`。

## 8. 失败与恢复

需要 native picker / mock-command-host / ScriptPort / OS isolation / git-read，或把 12-005 / 13-008-B 标 ready 时停止 `contract_review`。试验代码不能反向冻结本节。

## 9. 开工顺序

1. 确认页首 `ready/ready`。只实现 §4 allowlist。
2. focused `FX-ITEM-13-058` + 010 input 回归 + isolated tsc 0 + `ARCHITECTURE_VALID`。
3. 不得新建 `008-A-A`。不得领取 mock-command-host。

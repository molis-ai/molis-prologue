# WO-ITEM-15-001-SNAP HookSnapshot 核心信封 Domain（抽出 001-F + DEF / 无 fingerprint / 无 bus）

> 本页是 ACT-ITEM-15-001 的 **001-SNAP** 唯一开工入口。实现者只读本页、CTR-ITEM-15-026、公共类型 `HookSnapshot` 七键、已验收 [`001-F`](./WO-ITEM-15-001-F.md) 与 [`001-DEF`](./WO-ITEM-15-001-DEF.md)。这是一份可独立观察的 **widen/combination 信封** 切片：闭集 `{ schemaVersion, ref, state, revision, definition, registrationSequence }` → **必须抽出** `{ state }` 调用 001-F，**必须抽出** nested `definition` 调用 DEF。**不是** 001-F 再包一层 state。**不是** DEF 再包一层。**不是** leftover 钉 `definitionFingerprint` identity。**不是** leftover 钉 `timeoutMs`。**不是** leftover 钉 `revision === ref.revision`。**不是** leftover 钉 `registrationSequence` 的 `2147483647` 上界。**不是** 001-B 排序。**不是** bus。**不是** persist。**不是** classify 微 WO。**不得把 15-001 / 10-002 / 08-004 整页标 ready。** 不得改 001-A～G / HANDLER / FILTER / ID / DEF 产品函数体。不得占用 `FX-ITEM-15-001`～`021`。字母名是 **`SNAP`**。路径 `WO-ITEM-15-001-SNAP` 与 ITEM-16 / ITEM-17 SNAP 不同。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-15` / `ACT-ITEM-15-001` 切片 `15-001-SNAP` / `CTR-ITEM-15-026` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 14/14 + DEF 8/8；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | Domain `validateHookSnapshotCoreV1`。**不覆盖** timeout / capabilityIsland / definitionFingerprint / bus / persist / 001 整页 |
| 已完成前置 | `WO-ITEM-15-001-DEF` `done/accepted`、`WO-ITEM-15-001-F` `done/accepted`。本刀必须调用 001-F 与 DEF。不得把 SNAP 整包喂给 DEF / 001-F。**禁止**调用 001-B / 001-A / HANDLER / ID / G / FILTER 作为根校验 |
| 直接后继 | leftover HookReceipt 核心信封已由 [`WO-ITEM-15-001-RCPT`](./WO-ITEM-15-001-RCPT.md) 验收。leftover timeout / registry / bus / definitionFingerprint digest / deliveryKey digest 仍开。001 整页仍 blocked。不得把 15-001 / 10-002 / 08-004 标 ready |
| 迁移分类 | `适配复用` 001-F + DEF + ExactRef leftover + schemaVersion leftover + 正整数 leftover + 001-B 安全整数 leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 六键 `{ schemaVersion, ref, state, revision, definition, registrationSequence }` leftover | **closed**（本刀 leftover 钉） |
| `02` timeoutMs 数值界 / capabilityIsland / bus / persist | **out of scope** |
| `03` definitionFingerprint digest / `revision === ref.revision` / 001-B 排序 | **out of scope** |
| `04` 15-001 / 10-002 / 08-004 整页 | **out of scope** |

本页关闭 001 leftover 的 **HookSnapshot 核心信封 Domain** 半边。不把 001 标 ready。timeout / registry / bus / digest 仍开。禁止独立 `{ state }` wrap。禁止整包喂 DEF。禁止发明 `HOOK_SNAPSHOT_INVALID`。禁止 `new Date`。禁止抽出 001-B。禁止 leftover 钉 `definitionFingerprint`。禁止 leftover 钉 `timeoutMs`。禁止发明 `revision === ref.revision`。禁止发明 `registrationSequence` 的 `2147483647` 上界。禁止缺 `definition` 退回 DEF。

001-F 已收口 `{ state }`，FORBIDDEN 含 `handler` / `filter`。DEF FORBIDDEN 含 `registrationSequence`。公共类型七键已写死；本刀 leftover 钉其中六键，`definitionFingerprint` extra。本刀独立可观察：001-F 合法 `{ state }` 对本刀非法。DEF 合法六键对本刀非法。本刀合法六键对 001-F 非法。本刀合法六键对 DEF 非法（根含 `registrationSequence`）。缺 `definition` 不得退回 DEF。缺 `state` 不得退回 001-F 成功。

## 1. 功能与目标

给 Hook snapshot 一条同步 Domain：closed 六键 → 抽出 `{ state }` 与 nested `definition`，leftover 钉 `schemaVersion`、ExactRef `"hook"`、`revision`、`registrationSequence`，冻结六键或稳定错误。不 persist，不算 digest，不解 timeout，不跑 001-B。

### 1.1 leftover 钉

根闭集恰好六键：`schemaVersion`、`ref`、`state`、`revision`、`definition`、`registrationSequence`。

优先级：根信封 → leftover 钉 `schemaVersion` 数字 `1` → 抽出 `{ state }` → leftover 钉 ExactRef `ref` → leftover 钉根 `revision` → 抽出 nested `definition` → leftover 钉 `registrationSequence`。

- **必须**调用 `classifyHookRegistrationStateV1`。只传 `{ state }`。001-F 错误原样返回。**禁止**把 `ref` / `revision` / `definition` / `registrationSequence` / `schemaVersion` 喂给 001-F
- **必须**调用 `validateHookDefinitionP0V1`。只传 nested `definition` 对象（DEF 读根字段 `id`/`version`/`priority`/`events`/`handler`/`retrySafety`/`filter?`）。DEF 错误原样返回（`HOOK_OUTPUT_INVALID` / `HOOK_EVENT_UNSUPPORTED` / `HOOK_HANDLER_UNAVAILABLE`）
- **禁止**把同一根对象整包喂给 DEF 或 001-F。DEF FORBIDDEN 含 `registrationSequence`；整包喂会被拒
- **禁止**独立闭集 `{ state }`（001-F 已验收）。**禁止**独立 DEF 六键 wrap（DEF 已验收）
- **禁止**调用 `orderHooksV1` / `classifyHookOutcomeV1` / `validateHookIdentityV1` / `validateHookEventsV1` / `validateHookHandlerV1` / `validateHookFilterV1` 作为本刀根校验（走 DEF）
- `schemaVersion` leftover 钉数字 `1`。用 `!== 1`（拒绝字符串 `"1"` 与 `-0`）
- `ref` leftover 钉 `ExactRef<"hook">` 三键 `{ kind, id, revision }`：`kind==="hook"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- 嵌套 ExactRef 读取走空 forbidden 集 `Object.freeze([])`，不得把根 FORBIDDEN 套到嵌套 `*.kind`
- 根 `revision` leftover 钉整数 `1..2147483647` 非 `-0`。字符串 `"1"` 非法。**不**要求等于 `ref.revision`。**不**要求等于 `definition.id`
- `registrationSequence` leftover 钉 001-B 安全整数：`Number.isInteger` 且 `Number.isSafeInteger` 且非 `-0`。`0` 合法。负数合法。**不**发明 `2147483647` 上界
- extra-key including `definitionFingerprint` / `timeoutMs` / `capabilityIsland` / `deliveryKey` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `HOOK_OUTPUT_INVALID`，子 Domain=0
- 001-F 合法 `{ state }` 缺五键 → 本刀 `HOOK_OUTPUT_INVALID`（001-F 会接受；本刀独立可观察）
- DEF 合法六键作为根 → 本刀 `HOOK_OUTPUT_INVALID`（DEF 会接受）
- 本刀合法六键对 001-F 非法（001-F extra `ref` / `definition`）
- 本刀合法六键对 DEF 非法（DEF extra `registrationSequence` / `schemaVersion`）
- 不发明 `HOOK_SNAPSHOT_INVALID` / `HOOK_STATE_INVALID` / `HOOK_DEFINITION_INVALID`。001-F / DEF 错误原样
- **禁止** leftover 钉 persist / Date / digest / timeoutMs / `revision === ref.revision` / `registrationSequence` 上界 / 001-B 排序
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `session/**` / `host/` / `agent/**` / `subagent/domain` / `skill/domain` / `delivery/domain` / `checkpoint/domain`

缺必填 → `HOOK_OUTPUT_INVALID`。

成功 `{ status:"ok", value:{ schemaVersion, ref, state, revision, definition, registrationSequence } }`，其中 `state` 为 001-F frozen 成功值，`definition` 为 DEF frozen 成功值，其余 leftover frozen。成功值不得含 `definitionFingerprint` / `timeoutMs`。

### 1.2 非目标

timeoutMs 数值界；capabilityIsland；definitionFingerprint digest；`revision === ref.revision`；001-B 排序；bus；persist；001 整页。

## 2. 必要背景与系统边界

CTR-001 写死 `HookSnapshot` 七键。`definitionFingerprint` 是 digest，不得 leftover 钉 identity。`timeoutMs` 合同无数值界，当 extra。DEF FORBIDDEN 含 `registrationSequence`，必须抽出 nested `definition`。架构 `classifyPath` 只认 `hooks/domain/`。

## 3. 架构位置与调用链

```text
validateHookSnapshotCoreV1({ schemaVersion, ref, state, revision, definition, registrationSequence })
→ 根六键
→ schemaVersion !== 1 拒绝
→ extract { state }
→ classifyHookRegistrationStateV1
→ ExactRef hook
→ integer revision 1..2147483647 非 -0
→ extract nested definition
→ validateHookDefinitionP0V1
→ 安全整数 registrationSequence 禁 -0
→ freeze 001-F state + DEF definition + leftover 四键
   或 HOOK_OUTPUT_INVALID / DEF 原样码
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`HookSnapshot`；001-F；001-DEF；CTR-ITEM-15 `HOOK_OUTPUT_INVALID`。禁止发明 `HOOK_SNAPSHOT_INVALID`。禁止占用 `FX-ITEM-15-001`～`021`。禁止调用 001-B / 001-A 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-15-hooks/contract.md
docs/items/ITEM-15-hooks/behavior.md
docs/items/ITEM-15-hooks/README.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-DEF.md
docs/items/ITEM-15-hooks/work-orders/WO-ITEM-15-001-SNAP.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/hooks/domain/hook-snapshot.ts
packages/sdk/test/fixtures/item-15/hook-snapshot.v1.json
packages/sdk/test/item-15/p0/hook-snapshot.test.ts
```

禁止改 001-A～G / HANDLER / FILTER / ID / DEF 产品函数体。禁止占用 `FX-ITEM-15-001`～`021`。禁止把 15-001 / 10-002 / 08-004 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 ready 一句。禁止改 ITEM-16 / ITEM-17 SNAP 产品或文档。

禁止键：`definitionFingerprint` / `timeoutMs` / `capabilityIsland` / `deliveryKey` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-15-026

**Surface：** `packages/sdk/src/hooks/domain/hook-snapshot.ts#validateHookSnapshotCoreV1`。无 public export。

**输入 / 输出：** closed 六键 → frozen `{ schemaVersion, ref, state, revision, definition, registrationSequence }`。`state` 为 001-F frozen 成功值。`definition` 为 DEF frozen 成功值。

**稳定错误：** `HOOK_OUTPUT_INVALID`、`HOOK_EVENT_UNSUPPORTED`、`HOOK_HANDLER_UNAVAILABLE`。本切片不发 `HOOK_SNAPSHOT_INVALID`。001-F / DEF 错误原样。

**Mock / 消费方：** focused `FX-ITEM-15-022`。001-DEF 回归。后继 timeout / registry。不要冻 001 整页。

**版本：** `1`。timeout / bus / persist / leftover 钉 digest / leftover 钉 `revision === ref.revision` / 独立 `{ state }` / 整包喂 DEF / 缺 definition 退回 DEF / 抽出 001-B / 标 001 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。不解 timeout。

## 7. 验收

`hook-snapshot.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-15-022",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | 六键 + `schemaVersion=1` `ref.kind="hook"` `id="hook.1"` `state="active"` `revision=1` `registrationSequence=0` + DEF `legal-no-filter` nested → `ok` |
| `extra-hash` | 根含 `definitionFingerprint` → `HOOK_OUTPUT_INVALID` |
| `extra-timeout` | 根含 `timeoutMs` → `HOOK_OUTPUT_INVALID` |
| `missing-state` | 无 `state` → `HOOK_OUTPUT_INVALID` |
| `missing-definition` | 无 `definition` → `HOOK_OUTPUT_INVALID` |
| `wrong-kind` | `ref.kind="session"` → `HOOK_OUTPUT_INVALID` |
| `extra-root` | 根含 `persist` → `HOOK_OUTPUT_INVALID` |
| `unknown-state` | `state="running"` → `HOOK_OUTPUT_INVALID` |

另证：源码必须含 `classifyHookRegistrationStateV1` / `validateHookDefinitionP0V1`。源码不得含 `orderHooksV1` / `HOOK_SNAPSHOT_INVALID` / `sha256Digest` / `new Date` / `from "../../session` / `from "../../host` / `subagent/domain`。001-DEF 回归仍绿。001-F 合法 `{ state }` 对本刀非法。DEF 合法六键对本刀非法。本刀合法六键对 001-F / DEF 非法。`revision=-0` 与 `registrationSequence=-0` 在 focused TS 另证。`revision=2` 且 `ref.revision=1` 另证合法（不要求相等）。nested definition `events` 含 P1 → `HOOK_EVENT_UNSUPPORTED` 原样。`schemaVersion="1"` 另证非法。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-15/p0/hook-snapshot.test.ts packages/sdk/test/item-15/p0/hook-definition.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/hooks/domain/hook-snapshot.ts packages/sdk/test/item-15/p0/hook-snapshot.test.ts
git diff --check -- packages/sdk/src/hooks/domain/hook-snapshot.ts packages/sdk/test/fixtures/item-15/hook-snapshot.v1.json packages/sdk/test/item-15/p0/hook-snapshot.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；必须调用 001-F 与 DEF；抽出 `{ state }` 与 nested `definition`，不整包喂；不 persist / digest / Date / timeout；不发明 `HOOK_SNAPSHOT_INVALID`；缺 definition 不得退回 DEF；不调用 001-B；`registrationSequence=0` 合法
- [x] legal-min 合法；extra hash/timeout/root；missing-state / missing-definition / wrong-kind / unknown-state 为 `HOOK_OUTPUT_INVALID`
- [x] 不改 001-F / DEF 产品；15-001 / 10-002 / 08-004 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 timeout 数值界 / bus / persist / leftover 钉 digest / leftover 钉 `revision === ref.revision` / 抽出 001-B / 把 001 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。

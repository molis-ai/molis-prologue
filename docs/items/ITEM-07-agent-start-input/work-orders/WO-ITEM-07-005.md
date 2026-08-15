# WO-ITEM-07-005 verify prepared Skill/Tool intent

> 本页是 ACT-ITEM-07-005 的唯一开工入口。实现者只读本页、`contract.md` CTR-ITEM-07-004 本切片，以及第 3.1 节 listed source。不得从 WO-006～010、ITEM-08 Run 或 Adeptify argsHash 补猜。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-07` / `ACT-ITEM-07-005` / `CTR-ITEM-07-004` |
| 设计状态 | `ready` |
| 执行状态 | `done` |

**最终验收：`ACCEPT`。** focused 13/13；004+001 回归 30/30；allowlist tsc 0。fresh impl review Blocker/P1=`0/0`。
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | BEH-ITEM-07-005；BEH-ITEM-07-011 的 intent 切片 |
| 已完成前置 | `WO-ITEM-07-001`（`PreparedSkillIntent` / `expiresAt` 形状）；`WO-ITEM-07-004` receipt `skillRefs`/`toolRefs`；ITEM-02 Clock；`encodeCanonicalJsonValueV1` |
| 直接后继 | Skill/Tool execution（ITEM-18/20/14）；`resolveContinue` 仍是 WO-006 |
| 迁移分类 | `借鉴`；只借鉴「args/ref/expiry/owner/run 任一变化则 fail closed」。禁止 JCS 第二套 hash。vendor copy=`0` |

## 0. 裁决

**无外国 producer blocker。** ITEM-08 Run 未 accepted：`runRef` 只在 envelope **显式提供** 时校验；缺省不发射 `INTENT_RUN_MISMATCH`。不读 Run repository。

CTR 表旧文 `sha256-jcs-v1` 改为与 001 相同的 house canonical JSON + SHA-256（§4.3）。不得引入 JCS 库。

第二轮 design review `ACCEPT`（Blocker/P1=`0/0`）。页首 `ready / ready`。

## 1. 功能与目标

把一份已 canonicalize 的 prepared intent 收成 **可执行前的 VerifiedPreparedIntent**：hash、expiry、frozen ref、owner、optional run 全部过才放行。之后 Skill/Tool 调用次数在失败路径必须为 0。

用户结果：

- args 被改、hash 被改、过期、ref 不在 004 冻结集、owner 不符、显式 run 不符 → 稳定 `INTENT_*`，无 execution。
- 同 envelope 重跑 byte-equivalent；error 不含 args 正文。

### 1.1 非目标

- 不调用 Skill/Tool/Provider，不写 receipt/Run，不 freeze，不 `resolveContinue`。
- 不解析 `expiresAt` 用 `Date` / `Date.now` / `setTimeout`。
- 不激活 `@prologue/sdk/agent`。

## 2. 背景

004 已把 effective `skillRefs`/`toolRefs` 冻进 receipt。Start `skillIntents` 的 `implementationRef` 必须属于该冻结集。本页是 execution 前的纯校验 + 一次 Clock 采样。

```text
004 committed receipt.skillRefs/toolRefs
+ PreparedSkillIntent / tool twin
+ canonical args
→ verifyPreparedIntentV1
→ ITEM-18/20/14 execution（非本页）
```

## 3. 文件

```text
packages/sdk/src/agent/application/verify-prepared-intent.ts
packages/sdk/test/fixtures/item-07/intent-integrity.v1.json
packages/sdk/test/item-07/p0/verify-intent.test.ts
```

禁止 `public/`、package export、ITEM-08/18/20 source。

### 3.1 只读 source

| Owner | 消费 |
|---|---|
| 001 | `PreparedSkillIntent`；`expiresAt` 形状（001 已拒非法 ISO） |
| 004 | receipt `skillRefs` / `toolRefs` 作为 frozen set（本页只收 `ExactRef[]`，不读 Store） |
| 02 | `ClockPort.now().wallTimeMs`；`encodeCanonicalJsonValueV1`；`sha256Digest`；`ExactRef` |

## 4. 技术逻辑

唯一入口：

```ts
verifyPreparedIntentV1(input: unknown): AgentVerifyIntentResultV1
```

同步；不 throw。`{status:"verified", intent}` 或 `{status:"rejected", error}`。`createAgentIntentError` 唯一 factory（frozen POJO，`name:"AgentIntentError"`）。

### 4.1 控制顺序（first-error）

1. 闭包解码 envelope。未知键 / snapshot 键 → `AGENT_INPUT_INVALID`。
2. `kind` 只允许 `skill` | `tool`。`implementationRef.kind` 必须与 `kind` 一致。
3. `implementationRef` 必须出现在对应 `frozenRefs`（skill→skillRefs，tool→toolRefs），三元组全等；否则 `INTENT_REF_STALE`。
4. `owner` 与 envelope `expectedOwner` 全等；否则 `INTENT_OWNER_MISMATCH`。
5. 若 envelope **有** `expectedRunRef`：`runRef` 必须在且三元组全等；否则 `INTENT_RUN_MISMATCH`。无 `expectedRunRef` 则忽略 `runRef`。
6. `canonicalArgsHash` = §4.3 对 `args` 的独立复算；不等 → `INTENT_HASH_MISMATCH`。
7. Clock **一次**。`parseIsoUtcMs(expiresAt)`（§4.4）≤ `now.wallTimeMs` → `INTENT_EXPIRED`。非法 ISO → `AGENT_INPUT_INVALID` / `expires_at_invalid`。
8. 返回 frozen `VerifiedPreparedIntent`：`kind, implementationRef, canonicalArgsHash, preparedIntentFingerprint, expiresAt`。不含 `intentRef`。

`preparedIntentFingerprint`（品牌 `sha256:${hex}`）：

```text
bytes = encodeCanonicalJsonValueV1({
  schemaVersion: 1,
  value: {
    kind,
    implementationRef: { kind, id, revision },
    canonicalArgsHash,
    expiresAt,
    owner: { appId, ownerSubjectId }
  },
  limits: FINGERPRINT_LIMITS
}).bytes
preparedIntentFingerprint = sha256Digest(UTF8("prologue-agent-verified-intent-v1\0") || bytes)
```

`value` 键序固定如上。不含 `intentRef`、args 正文、Clock。`verify-min` 必须按此独立复算。

禁止：改 frozen set；silent latest；JCS；把 receipt 当 Run。

### 4.2 Envelope

```ts
{
  schemaVersion: 1,
  kind: "skill" | "tool",
  intent: PreparedSkillIntent | PreparedToolIntent, // tool twin：kind:"tool", intentRef tool-intent, implementationRef tool
  args: unknown,                 // 只作 hash，不进 error
  frozenRefs: readonly ExactRef<"skill" | "tool">[],
  expectedOwner: OwnerScope,
  owner: OwnerScope,
  clock: ClockPort,
  expectedRunRef?: ExactRef<"agent-run">,
  runRef?: ExactRef<"agent-run">,
}
```

`PreparedToolIntent` 本页声明，字段同 skill，kind/ref 改为 tool。001 未交付 tool twin；本页最小补齐，不改 001。

### 4.3 args hash（替代 JCS）

`FINGERPRINT_LIMITS` 与 001 相同。

```text
bytes = encodeCanonicalJsonValueV1({schemaVersion:1, value:args, limits:FINGERPRINT_LIMITS}).bytes
canonicalArgsHash = sha256Digest(UTF8("prologue-agent-prepared-intent-args-v1\0") || bytes)
```

encode 失败 → `AGENT_INPUT_INVALID` / `canonical_encode_failed` / `/input/args`。

### 4.4 expiry（无 Date / Date.parse / Date.UTC）

只接受 `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$`。再校验分量：year `0000..9999`，month `01..12`，day 为该月合法日（闰年 `y%4==0 && (y%100!=0 || y%400==0)` 则 2 月 29），hour `00..23`，minute/second `00..59`（**无** leap second 60），ms `000..999`。`2020-02-30` / `24:00` / `60` 秒一律 `AGENT_INPUT_INVALID` / `expires_at_invalid` / `/input/intent/expiresAt`，不得 overflow 成 `INTENT_EXPIRED`。

`parseIsoUtcMs`（Howard Hinnant civil，整数除法向 0 截断；年 ≥ 0）：

```text
Y,M,D,h,min,s,ms = 分量
y = Y - (M <= 2 ? 1 : 0)
era = floor(y / 400)
yoe = y - era * 400
doy = floor((153 * (M + (M > 2 ? -3 : 9)) + 2) / 5) + D - 1
doe = yoe * 365 + floor(yoe/4) - floor(yoe/100) + doy
days = era * 146097 + doe - 719468
expiresAtMs = days * 86400000 + h*3600000 + min*60000 + s*1000 + ms
```

Clock：`now` 必须是函数；`now()` 不得 throw；`wallTimeMs` 必须是安全整数。否则 `AGENT_INPUT_INVALID` / `invalid_shape` / `/input/clock`。只在步骤 6 hash 已匹配后采样 **一次**。`wallTimeMs >= expiresAtMs` → `INTENT_EXPIRED`。

## 5. Contract（CTR-ITEM-07-004 本切片）

**Surface：** `verifyPreparedIntentV1`、`createAgentIntentError`。不进 package public。

**结果：** `{status:"verified", intent}` 物理上无 `error`；`{status:"rejected", error}` 物理上无 `intent`。

**错误：** `createAgentIntentError` own keys 只允许 `name,code,category,retryable,recovery,safeContext`。`INTENT_*` 的 `category="conflict"`；`AGENT_INPUT_INVALID` 的 `category="validation"`。全部 `retryable=false`、`recovery="none"`。非法 factory 输入 → `invalid_shape` / `/input`。`safeContext.field` 匹配 `^/(input)(/[A-Za-z0-9._:-]+)*$`。`INTENT_REF_STALE` / `INTENT_RUN_MISMATCH` 带 `refKind/refId/refRevision`（被拒的 ref）。

Envelope 键允许集：`schemaVersion,kind,intent,args,frozenRefs,expectedOwner,owner,clock` + 可选 `expectedRunRef,runRef`。`expectedRunRef` 以 **own-key 是否存在** 为准。未知键 / snapshot 键（`permissionSnapshot*` / `current` / `composition`）一律 `unknown_key`。声明序：`schemaVersion → kind → intent → args → frozenRefs → expectedOwner → owner → clock → expectedRunRef? → runRef?`。对象规则同 001（plain Object、enumerable data、getter=0）。

| code | reasonCode | field |
|---|---|---|
| `AGENT_INPUT_INVALID` | `unknown_key` / `missing_field` / `invalid_shape` / `invalid_value` / `expires_at_invalid` / `canonical_encode_failed` | 对应指针；encode 失败=`/input/args`；clock=`/input/clock` |
| `INTENT_HASH_MISMATCH` | `intent_hash_mismatch` | `/input/intent/canonicalArgsHash` |
| `INTENT_EXPIRED` | `intent_expired` | `/input/intent/expiresAt` |
| `INTENT_REF_STALE` | `intent_ref_stale` | `/input/intent/implementationRef` |
| `INTENT_OWNER_MISMATCH` | `intent_owner_mismatch` | `/input/owner` |
| `INTENT_RUN_MISMATCH` | `intent_run_mismatch` | `/input/runRef` |

**版本：** schema `1` / fixture `item-07-intent-integrity/1`。hash 算法名 `prologue-agent-prepared-intent-args-v1`，不是 JCS。

## 6. 行为

- 无 I/O（Clock 只读一次）。失败无 side effect。
- 并发两次无 alias。
- error/JSON 不得含 args 正文；测试扫描 token=0。

## 7. 验收

`intent-integrity.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-07-002",contractVersion:1,cases:[...]}`。每行 `{id,operation:"verify-intent",input,expected}`。

`ARGS_OK={n:1}`；`HASH_OK` 由测试按 §4.3 **独立**复算。`EXP_FUTURE=2099-01-01T00:00:00.000Z`；`EXP_PAST=2000-01-01T00:00:00.000Z`。`NOW=2020-01-01T00:00:00.000Z` → `wallTimeMs=1577836800000`。`SKILL_A` 同 003。`OWNER` 同 004。

| id | 区分 | expected |
|---|---|---|
| `verify-min` | skill、HASH_OK、EXP_FUTURE、frozen `[SKILL_A]`、owner 同 | verified；kind skill；hash=HASH_OK；`preparedIntentFingerprint` 按 §4.1 独立复算 |
| `hash-mismatch` | args `{n:2}` 但 hash 仍 HASH_OK | `INTENT_HASH_MISMATCH` |
| `expired` | EXP_PAST | `INTENT_EXPIRED` |
| `ref-stale` | implementationRef 另一 id | `INTENT_REF_STALE` |
| `owner-mismatch` | owner 另一 subject | `INTENT_OWNER_MISMATCH` |
| `run-mismatch` | expectedRunRef 与 runRef 不同 | `INTENT_RUN_MISMATCH` |
| `run-absent-ok` | 无 expectedRunRef | verified |
| `args-not-in-error` | hash-mismatch + args 含 SECRET | JSON(error) 无 SECRET |

test-local：replay 两次 byte-equivalent；concurrent 两次无 alias；hostile getter=0；revoked Proxy rejected；expiry 边界 `wallTimeMs === expiresAtMs` → expired。

`cwd` 仓库根，`CI=1` `NO_COLOR=1`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-07/p0/verify-intent.test.ts"]
```

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-07/p0/resolve-start.test.ts","packages/sdk/test/item-07/p0/start-input.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--strict","--exactOptionalPropertyTypes","--module","NodeNext","--moduleResolution","NodeNext","--target","ES2024","packages/sdk/src/agent/application/verify-prepared-intent.ts","packages/sdk/test/item-07/p0/verify-intent.test.ts"]
```

产品文件禁止 `Date.now` `new Date(` `Date.parse` `Date.UTC` `Date.` `setTimeout(`。

## 8. DoD

设计：hash/expiry/run 缺省已冻；review Blocker/P1=0。  
执行：三文件；focused 全绿；004/001 回归；无 skip/todo。

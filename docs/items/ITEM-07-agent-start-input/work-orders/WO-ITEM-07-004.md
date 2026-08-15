# WO-ITEM-07-004 resolveStart / freeze / committed receipt

> 本页是 ACT-ITEM-07-004 的唯一开工入口。实现者只读本页、`contract.md` CTR-ITEM-07-008 / §3 本切片字段、以及第 3.1 节 listed source。不得从 WO-005～010、ITEM-08 attach、ITEM-12 snapshot 或 Adeptify TaskCommand 补猜 composition DTO / `operationRef` / strategy。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-07` / `ACT-ITEM-07-004` / `CTR-ITEM-07-008` |
| 设计状态 | `ready` |
| 执行状态 | `done` |

**最终验收：`ACCEPT`。** focused 21/21；001–003 回归 30/30；allowlist tsc 0。P1 定点后第二轮 impl review Blocker/P1=`0/0`。
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | BEH-ITEM-07-007～009；BEH-ITEM-07-001 receipt 切片；BEH-ITEM-07-006 freeze 切片；BEH-ITEM-07-011 |
| 已完成前置 | `WO-ITEM-07-001/002/003` `done/accepted`。`WO-ITEM-06-005` freeze `done/accepted`。`WO-ITEM-04-002` Session get `done/accepted`。ITEM-02 AtomicStore / Clock `done/accepted` |
| 直接后继 | `WO-ITEM-07-005` intent；`WO-ITEM-07-007` explain。`resolveContinue` 仍是 `WO-ITEM-07-006`。composition slot DTO / current-ref 仍只由 `WO-ITEM-07-010` 拥有且保持 blocked |
| 迁移分类 | `借鉴`；只借鉴「start 先冻 exact 再交给 Run」。禁止迁入 Adeptify TaskContext / permissionSnapshotRef。vendor copy=`0` |

## 0. 当前裁决

Architecture §8 写「freeze → intersect」。ITEM-07 已 accepted 的 DAG 是 canonicalize → executor → **pure merge** → 本页 freeze。本页冻结 **merge 后的 effective exact refs**，不再重排 003。committed receipt 满足「Run create 前没有 live latest」。composition persisted slot DTO 仍归 CTR-007 / WO-010，本页只把 `receipt.ref` 做成 locator。

**仍阻塞设计/执行的缺口：无。** 前置 source 均 `done/accepted`。第二轮 design review `ACCEPT`（Blocker/P1=`0/0`）。页首 `ready / ready`。

已关闭：

| ID | 关闭依据 |
|---|---|
| `BLOCK-07-004-01` | 001/002/003 accepted；本页只编排，不重写 decode/merge |
| `BLOCK-07-004-02` | 06-005 same-kind freeze accepted；跨 kind aggregate 仍禁止，本页按 kind 分次 freeze |
| `BLOCK-07-004-03` | 010 / CTR-007 composition DTO 保持 blocked；本页 durable record 不写 slot matrix / permission-snapshot |
| `BLOCK-07-004-04` | `operationRef` / `modelReceiptRef` / `strategyResolutionRef` / `sandboxMode` / 默认 `refinement` 归 008/009/03-008/12-003；本页 public projection 不要求这些字段 |

## 1. 功能与目标

把一次 Start 编成 **唯一 committed `AgentResolutionReceipt`**：decode → default-executor → merge → 按 kind freeze effective refs → 写一条 owner-scoped AtomicStore receipt → 返回 frozen projection。

用户结果：

- 同一 `sessionRef + idempotencyKey + inputFingerprint` 只产生一个 receipt；replay 不重读 registry、不第二次 freeze。
- 同 key 不同 fingerprint → `IDEMPOTENCY_CONFLICT`，Store 仍是第一条。
- freeze 中任一种类 `REF_STALE` / disabled / 两遍不一致 → 整单 `rejected`，不发布 receipt，不留 mixed revision。
- 进程在 persist 后、ITEM-12 publish / ITEM-08 Run 前崩溃：restart 读同一 `receipt.ref`；freeze/registry count=0。
- receipt / error 不含 prompt、Character prompt、args、secret、path；不含 permission candidate/current。

### 1.1 明确非目标

- 不实现 `resolveContinue`、intent verify、explain、execution profile / refinement strategy、ITEM-08 Run/attach、ITEM-12 candidate。
- 不创建 `agent_run` Operation，不调用 Provider / Tool / ModelCall。
- 不 freeze 空列表（06-005 要求 `1..64`）；不跨 kind 一个 bundle。
- 不激活 `@prologue/sdk/agent`、API Report、`public/`、testing barrel。
- 不写 composition slot DTO、current-ref、caller digest。

## 2. 必要背景

调用链：

```text
canonicalizeAgentStartInput（001）
→ resolveDefaultExecutorV1（002）
→ mergeResolutionV1（003）
→ freezeEffectiveCapabilities（本页，same-kind 06-005）
→ persist AgentResolutionReceipt row（本页，AtomicStore）
→ ITEM-12 / ITEM-08（非本页）
```

Domain 无 I/O。Application 编排。Port 只有本页注入的 lookup / Session get / freeze service / Store / Clock。

06-005 是 same-kind：Character / skill / tool / mcp-server / artifact / context-source 各最多一次 freeze。empty → 该 kind 调用 0。

## 3. 架构与文件

唯一 write allowlist：

```text
packages/sdk/src/agent/domain/resolution-receipt.ts
packages/sdk/src/agent/application/freeze-capabilities.ts
packages/sdk/src/agent/application/resolve-start-input.ts
packages/sdk/test/fixtures/item-07/start-resolution.v1.json
packages/sdk/test/item-07/p0/resolve-start.test.ts
```

禁止：`public/`、package export、ITEM-08/12/18/20 source、Host network、第二 receipt kind、journal 双写。

### 3.1 只读 accepted source

| Owner | Source | 只消费 |
|---|---|---|
| 001 | `agent/domain/start-input.ts` | `canonicalizeAgentStartInput`、`createAgentStartInputError`、command / fingerprint |
| 002 | `default-executor-resolver.ts` + 三 Port | `resolveDefaultExecutorV1`、`AgentResolverPortsV1` |
| 003 | `resolution-merge.ts` | `mergeResolutionV1`、`createAgentMergeError`、`AgentMergeLayerV1` |
| 06-005 | `kernel/admin/freeze-service.ts` | `createAdminFreezeService` / injected `AdminFreezeService.freeze`；`expectedFingerprint` 来自 lookup，不猜 |
| 04-002 | `session/application/session-service.ts` | `get(sessionRef)`；not-found / 非 active → `SESSION_REF_STALE` |
| 02 | `AtomicStorePort` / `ClockPort` / `ExactRef` / `sha256Digest` / `encodeCanonicalJsonValueV1` | 一条 receipt row；Clock 在全部 freeze 成功后采一次 |

路径漂移则零产品写入。

## 4. 技术逻辑

### 4.1 唯一入口

```ts
resolveStartInputV1(input: unknown): Promise<AgentResolveStartResultV1>
```

不 throw。结果 `{status:"committed", receipt}` 或 `{status:"rejected", error}`。`createAgentResolutionError` 是本页唯一 error factory（frozen POJO）。001/002/003 的 error 按 §5.2 投影，不改 source code。

`resolution-receipt.ts`：closed receipt value、durable record、`receiptFingerprint` preimage、ref id 派生。无 I/O。

`freeze-capabilities.ts`：对非空 effective list 按固定序 `character → skill → tool → mcp-server → artifact → context-source` 调 06-005。lookup 先取 fingerprint；任一步失败整单停。empty kind 跳过。

### 4.2 控制顺序

全程 first-error；getter=0；只用 ownKeys / descriptor。

1. 闭包解码 envelope（§4.3）。未知键 / snapshot·current·owner·composition·hash 键 → `AGENT_INPUT_INVALID`。
2. `canonicalizeAgentStartInput`。invalid → 投影 001 error。
3. Session `get`。throw `SESSION_NOT_FOUND` / `REVISION_CONFLICT` / `SESSION_INVALID`，或 `state !== "active"` → `SESSION_REF_STALE`（§5.2）。
4. `resolveDefaultExecutorV1`。rejected → 投影 002。signal 已 abort → `RESOLUTION_TIMEOUT`，后续 0。
5. `mergeResolutionV1`（layers 由 envelope 注入，与 003 同形）。rejected → 投影 003。
6. **bundle-first receipt get**：`kind="agent-resolution-receipt"`，`id` = `receiptRowId(owner, sessionRef, idempotencyKey)`。同 fingerprint → 原 receipt，freeze/Clock/commit=0。不同 fingerprint → `IDEMPOTENCY_CONFLICT`，freeze=0。
7. 按 kind freeze。lookup 非 `ok` 或 06-005 **throw** 按 §5.2 投影。同命令最多 **一次** 整单重试（第二次仍变化 → `REF_STALE`）。
8. Clock 一次。构造 durable record + public receipt（`state:"committed"`）。`receiptFingerprint` = SHA-256(canonical committed facts，**不含** Clock / Store receipt / bundle Clock)。
9. AtomicStore commit `expectedRevision=0`。response-loss → Runtime error，**不**自动 winner-read / 第二 commit；显式同 input retry 才 bundle-first 恢复。同 command 并发：一个 winner，另一个读到同一 receipt 或 `IDEMPOTENCY_CONFLICT`（仅当已发现不同 fingerprint）。
10. 返回 detached frozen receipt。

禁止：Date/setTimeout；拼新旧 revision；partial receipt；把 freeze bundle 失败当成 committed；写 permission-snapshot。

### 4.3 Envelope 与观察面

```ts
{
  schemaVersion: 1,
  startInput: unknown,
  runtime: { schemaVersion: 1, owner: OwnerScope, hostLimits? },
  ports: AgentResolverPortsV1,
  layers: { runtime: AgentMergeLayerV1, host: AgentMergeLayerV1, character?: AgentMergeLayerV1, parent?: AgentMergeLayerV1 },
  session: { get(ref: ExactRef<"session">): Promise<SessionSnapshot> }, // 与 04-002 同形；失败 throw
  snapshots: ResolutionSnapshotLookupV1,
  freezeByKind: Readonly<Record<FreezeKindV1, { freeze(input: FreezeExactInput<FreezeKindV1>): Promise<FrozenResourceReceipt<FreezeKindV1, unknown>> }>>,
  store: AtomicStorePort,
  clock: ClockPort,
  capabilityContextDigest: `sha256:${string}`,
  signal?: AbortSignal,
}
```

`FreezeKindV1` = `character | skill | tool | mcp-server | artifact | context-source`。每种最多一个已注入 service；缺席且该 list 非空 → `CAPABILITY_UNAVAILABLE`。`freeze(input)` **throw** `AdminError`（与 06-005 同），不返回 status。`input` 无 `operationRef`；`sessionRef` = command；`resources` = 该 kind 的 merged ExactRef + `snapshots.inspect` 的 `expectedFingerprint`；`capabilityContextDigest` = envelope。

`snapshots.inspect(ref)` → `{status:"ok", fingerprint:`sha256:${string}`}` / `{status:"not-found"}` / `{status:"stale"}` / `{status:"disabled"}`。

`session.get` 观察面：成功则 `SessionSnapshot`（无 owner 字段，不得发明）。throw `SESSION_NOT_FOUND` / `REVISION_CONFLICT` / `SESSION_INVALID`，或 `state !== "active"`，一律 `SESSION_REF_STALE`。真实 04-002 已把 owner mismatch 收成 `SESSION_NOT_FOUND`。

Character 资源 = (`executor.kind==="character"` ? `[executor.ref]` : `[]`) 再拼接非空 `collaboratorCharacterRefs`，一次 character freeze。artifact / context-source 用 merge 列表。本切片不 freeze model。

06-005 `idempotencyKey` **不得**用 raw Start key（Start 允许 `/`）。派生：

```text
freezeKey(kind) = sha256Hex(
  UTF8("prologue-agent-start-freeze-key-v1\0")
  || UTF8(ownerNamespaceDigest)
  || UTF8("\0") || UTF8(kind)
  || UTF8("\0") || UTF8(startIdempotencyKey)
)
```

64 位小写 hex，满足 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`。同 Start command ⇒ 每种 key 稳定（004 重试可走 06-005 replay）。

AtomicStore：`kind="agent-resolution-receipt"`，`id=receiptRowId`，`expectedRevision=0`，Store `idempotencyKey` = **Start key**（AtomicStore 允许 `/`），`inputFingerprint` = ITEM-02 `computeAtomicCommitFingerprint`（`prologue-atomic-commit-v1`），**不是** `receiptFingerprint`。durable codec `codecId="agent-resolution-receipt-v1"` / `codecVersion=1`。

### 4.4 两份预像（实现与 fixture 必须独立复算）

`FINGERPRINT_LIMITS` 与 001 相同：`{maxDepth:8,maxNodes:4096,maxObjectProperties:32,maxArrayItems:64,maxStringUtf8Bytes:65536,maxCanonicalBytes:262144}`。

`ownerNamespaceDigest = deriveOwnerNamespaceDigest(owner)`。

**receiptRowId**

```text
bytes = encodeCanonicalJsonValueV1({
  schemaVersion: 1,
  value: {
    ownerNamespaceDigest,
    sessionRef: { kind, id, revision },
    idempotencyKey
  },
  limits: FINGERPRINT_LIMITS
}).bytes
id = sha256Hex(UTF8("prologue-agent-resolution-receipt-row-v1\0") || bytes)
receipt.ref = { kind: "agent-resolution-receipt", id, revision: 1 }
```

`value` 键序固定 `ownerNamespaceDigest, sessionRef, idempotencyKey`。`sessionRef` 三字段序 `kind, id, revision`。fixture 的 `ref.id` 按此复算，禁止用 candidate 回填。

**receiptFingerprint** = `sha256Digest(UTF8("prologue-agent-resolution-receipt-v1\0") || factsBytes)`，品牌 `sha256:${hex}`。

`facts` 键序：`schemaVersion, sessionRef, state, executor, skillRefs, toolRefs, mcpServerRefs, contextMountRefs, mode, inputFingerprint`，若 merge 有 `budget` 则最后加 `budget`。`encodeCanonicalJsonValueV1({schemaVersion:1,value:facts,limits:FINGERPRINT_LIMITS})`。

不含：`ref`、`receiptFingerprint`、Clock、Store receipt、一切 `bundleRef`/`receiptDigest`、durable-only artifact/collaborator。同 command facts、两个不同 `idempotencyKey` 的 fingerprint **必须相等**（row id 不同）。fixture 独立复算，禁止 candidate helper。

### 4.5 Public receipt（本切片必有）

`ref, sessionRef, state:"committed", executor, skillRefs, toolRefs, mcpServerRefs, contextMountRefs, mode, inputFingerprint, receiptFingerprint, schemaVersion:1`。optional：`budget`（merge 有则原样）、`executor.ref`（仅 character）。`contextMountRefs` = merge `contextSourceRefs`。禁止键：任何 `permission-snapshot` / `current` / `composition` / `operationRef` / `modelReceiptRef`。Durable record 另存各 kind `bundleRef`/`receiptDigest`（可空）与 artifact/collaborator lists，不进 public。

## 5. Contract（CTR-ITEM-07-008）

**Surface：** 三生产文件；export `resolveStartInputV1`、`createAgentResolutionError`、receipt types。不进 package public。

**错误（本页发射）：** `AGENT_INPUT_INVALID`、`SESSION_REF_STALE`、`CAPABILITY_UNAVAILABLE`、`REF_STALE`、`RESOLUTION_TIMEOUT`、`RESOLUTION_AMBIGUOUS`、`POLICY_ESCALATION_DENIED`、`IDEMPOTENCY_CONFLICT`。全部 `retryable=false`、`recovery="none"`。Store/Clock 保持 Runtime owner。

**Mock：** fixture 直接驱动 production 函数；scripted ports/store/clock。MemoryHost 可作 Store，不声称 process restart。

**版本：** schema `1` / fixture `item-07-start-resolution/1`。把 `operationRef` 或 permission-snapshot 加回本切片必有字段须 Contract review。预像与 factory 以本节 §5.2 / 第 4.4 节为准。

### 5.2 Error factory 与投影

`createAgentResolutionError({code, reasonCode, field, ...})` → frozen POJO，`name:"AgentResolutionError"`，不是 `Error`。own keys 只允许 `name,code,category,retryable,recovery,safeContext`。`safeContext` own keys 只允许已出现的 `field,reasonCode,capability,limit,refKind,refId,refRevision`（与 002 同形；001/003 已有的 `layer` 在投影 003 时保留）。

`field` 必须匹配 `^/(input|ports|session|freeze)(/[A-Za-z0-9._:-]+)*$`。投影 001/002/003 时 **原样保留** 其 `code`、`reasonCode`、`safeContext`（含 `/input/...` 指针），只换 `name` → `AgentResolutionError` 与本页 `category` 表。不得改写 field 到 `/startInput`。

| code | category | 本页 reasonCode | field | 何时 |
|---|---|---|---|---|
| 001/002/003 原码 | 与源相同映射：001 validation；002 unavailable/timeout/conflict；003 validation/conflict/policy | 源 reasonCode | 源 field | 步骤 2/4/5 |
| `SESSION_REF_STALE` | `conflict` | `session_ref_stale` | `/input/sessionRef` | throw `SESSION_NOT_FOUND`/`REVISION_CONFLICT`/`SESSION_INVALID`，或 snapshot `state!=="active"` |
| `IDEMPOTENCY_CONFLICT` | `conflict` | `idempotency_conflict` | `/input/idempotencyKey` | 已有 row 且 fingerprint 不同 |
| `REF_STALE` | `conflict` | 见下 | inspect/freeze 的 ref 指针 | lookup / 06-005 |
| `RESOLUTION_TIMEOUT` | `timeout` | `cancelled` 或 `timeout`（与 002 同：预中止=`cancelled`，port timeout=`timeout`） | `/input` | signal abort |
| `CAPABILITY_UNAVAILABLE` | `unavailable` | `capability_unavailable` | `/ports` 或源 field | 002 或缺席 freeze service |
| `AGENT_INPUT_INVALID` | `validation` | 源或 `invalid_shape` | 源或 `/input` | envelope / 06-005 `ADMIN_INPUT_INVALID` |

Lookup：`not-found`→`ref_not_found`，`stale`→`ref_stale`，`disabled`→`ref_disabled`；一律 `code:"REF_STALE"`；`ref*` 取被 inspect 的 ExactRef；`field`=`/input` 下该 list（如 `/input/command` 不存在，用 `/freeze/skill` 当 freeze 步，lookup 步用 `/input` + `capability:"skill"`）。

06-005：**catch throw**，不期望返回 status。

| AdminError.code | 本页 |
|---|---|
| `REF_STALE` | `REF_STALE` / `ref_stale` |
| `RESOURCE_DISABLED` | `REF_STALE` / `ref_disabled` |
| `FINGERPRINT_MISMATCH` | `REF_STALE` / `ref_stale` |
| `RESOURCE_TOMBSTONED` | `REF_STALE` / `ref_stale` |
| `IDEMPOTENCY_CONFLICT`（kind bundle） | `REF_STALE` / `ref_stale` |
| `ADMIN_INPUT_INVALID` | `AGENT_INPUT_INVALID` / `invalid_shape` / `/freeze` |
| 其他 Admin / 未识别 | 不得洗成业务码；按 Runtime 或 `AGENT_INPUT_INVALID`/`invalid_shape`/`/freeze` fail closed |

投影 factory 输入 allowlist 与 001 相同风格：只接受上表字段，未知键拒绝（实现时丢弃并 fail closed 为 `invalid_shape`/`/input`，测试不依赖丢弃）。

## 6. 行为

- 无 Provider/Tool。失败补偿 = 不 commit receipt；已成功的 06-005 bundle 可留（immutable），restart 不得当 receipt。
- cancel 与 commit：persist CAS 决定；未 commit 则 rejected。
- 安全：error/receipt JSON 不得含 prompt token；测试扫描 0。
- 并发：同 envelope 两次无 alias；同 key 竞态见 §4.2.9。

## 7. 验收

`start-resolution.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-07-001",contractVersion:1,cases:[...]}`。每行 `{id,operation:"resolve-start",input,expected}`。committed 冻结 `status,ref.kind,ref.id,ref.revision,sessionRef,executor,skillRefs,toolRefs,mcpServerRefs,contextMountRefs,mode,inputFingerprint,receiptFingerprint` 及适用 `budget`。`ref.id` / `receiptFingerprint` 由测试按 §4.4 **独立复算**。rejected 冻结 `status,code,reasonCode,field` 及适用 `capability/ref*`。`test-local` 不进 JSON。

字面量复用 003 的 `START_MIN` / `ENV` / refs。`KEY_A="start-res-a"` 由 `min-default` / `replay-same` / `conflict-different-prompt` **共用**。`min-default` layers = 003 `ENV` 默认 `{runtime:LAYER_EMPTY, host:LAYER_EMPTY}`，不是 `{}`。`inputFingerprint` 独立调用 `canonicalizeAgentStartInput`。

| id | 区分 | expected |
|---|---|---|
| `min-default` | `START_MIN` + `KEY_A`；`ENV` 空层；session active；无 requested modules | committed；default；五 list 空；`mode:"build"`；`ref.revision=1`；freeze calls=0 |
| `replay-same` | 先 `min-default` 再同 envelope | 同一 `ref.id`/`receiptFingerprint`；freeze/Clock/commit Δ=0 |
| `conflict-different-prompt` | `KEY_A`，prompt 不同 | `IDEMPOTENCY_CONFLICT` / `idempotency_conflict` / `/input/idempotencyKey`；freeze=0 |
| `skill-freeze` | merge 出 `[SKILL_A,SKILL_B]`；lookup 两 fingerprint | committed；`skillRefs` 排序后两 ref；skill freeze=1；其他 kind 0 |
| `character-freeze` | executor character；character layer 匹配 | committed；character freeze=1 |
| `empty-tool-skip` | merge `toolRefs:[]` | tool freeze=0 |
| `session-stale` | `session.get` **throw** `SESSION_NOT_FOUND` | `SESSION_REF_STALE` / `session_ref_stale` / `/input/sessionRef`；freeze=0 |
| `unavailable-skill` | 002 requested skill unavailable | `CAPABILITY_UNAVAILABLE`；freeze=0 |
| `merge-escalate` | start skill 超出 runtime max | `POLICY_ESCALATION_DENIED`；freeze=0；field 保持 003 指针 |
| `decode-invalid` | start 缺 `sessionRef` | `AGENT_INPUT_INVALID`；freeze=0；field 保持 001 指针 |
| `lookup-stale` | skill lookup `{status:"stale"}` | `REF_STALE` / `ref_stale`；无 receipt |
| `freeze-stale` | 06-005 **throw** `REF_STALE` | `REF_STALE` / `ref_stale`；无 receipt |
| `pre-abort` | signal 已 abort | `RESOLUTION_TIMEOUT` / `cancelled` / `/input`；freeze=0 |
| `no-snapshot-key` | receipt ownKeys | 无 `permissionSnapshot` / `current` / `operationRef` / `modelReceiptRef` |
| `prompt-not-in-error` | 非法 executor + secret prompt | `AGENT_INPUT_INVALID`；JSON(error) 不含 token |

test-local：`replay-after-commit-loss`（commit 已写入后 throw，显式 retry 从 row 恢复，不自动第二 commit）；`concurrent-min-default` 两次无 alias；hostile getter=0 / revoked Proxy；`two-key-same-facts`（同 command 两 idempotencyKey：`ref.id` 与 `inputFingerprint` 不等，lists/executor 相同，fingerprint 按 §4.4 独立复算）；`two-pass-mixed-rev`（skill 两遍 inspect：pass A fingerprint≠pass B → `REF_STALE`，**freeze 调用 0**，区别于 `freeze-stale`）。

8 个 named kills（无 afterAll 自证 hook；诚实实现必须让下列观察成立，换非法 adapter 才会破坏对应行）：

1. `conflict-different-prompt`：同 key 不同 prompt → `IDEMPOTENCY_CONFLICT`，freeze=0
2. `skill-freeze`：非空 skill 必须 freeze=1；缺 service 不得 committed
3. `two-pass-mixed-rev`：两遍 inspect 不一致 → `REF_STALE` 且 freeze=0
4. `no-snapshot-key`：无 `operationRef` / permission-snapshot
5. 独立复算 `receiptFingerprint`（§4.4 `inputFingerprint`，无 `contentDigest` / `Date.now`）
6. `replay-after-commit-loss`：首次 Runtime throw，无自动第二 commit
7. `replay-same`：同 key+`inputFingerprint` freeze Δ=0
8. `prompt-not-in-error`：error JSON 无 prompt

`cwd` 仓库根，`CI=1` `NO_COLOR=1`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-07/p0/resolve-start.test.ts"]
```

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-07/p0/start-input.test.ts","packages/sdk/test/item-07/p0/default-executor.test.ts","packages/sdk/test/item-07/p0/resolution-merge.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--strict","--exactOptionalPropertyTypes","--module","NodeNext","--moduleResolution","NodeNext","--target","ES2024","packages/sdk/src/agent/domain/resolution-receipt.ts","packages/sdk/src/agent/application/freeze-capabilities.ts","packages/sdk/src/agent/application/resolve-start-input.ts","packages/sdk/test/item-07/p0/resolve-start.test.ts"]
```

另：fixture parse（root keys / caseId 排序 / 15 行）；五生产+测试文件禁止 `Date.now` `Math.random` `setTimeout(`；`git diff --check` allowlist。

## 8. DoD

设计：第 4～7 节与 CTR-008 / BEH-007～009 一致；无 010 DTO；review Blocker/P1=0。

执行：allowlist-only；focused 15 JSON + 所列 test-local 全绿；001～003 回归全绿；无 skip/todo；receipt 无 forbidden keys。`ref.id` / `receiptFingerprint` 由测试按 §4.4 复算。

## 9. 开工顺序

1. design review ACCEPT → 页首 `ready / ready`。
2. 只改五文件。
3. 跑第 7 节 argv。失败不改 Contract 凑绿。

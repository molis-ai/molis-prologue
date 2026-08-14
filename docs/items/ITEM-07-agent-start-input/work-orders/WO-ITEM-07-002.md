# WO-ITEM-07-002 Resolver ports and default executor

> 本文件是 ACT-ITEM-07-002 的唯一开工入口。实现者只读本页、`contract.md` §1.2 和第 3.1 节 listed source；不得从 WO-003～010、ITEM-08 loop、ITEM-18 `resolveExecutor` 或 Adeptify TaskCommand 补猜语义。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-07` / `ACT-ITEM-07-002` / `CTR-ITEM-07-002` |
| 设计状态 | `ready` |
| 执行状态 | `done` |

**最终验收：`ACCEPT`。** focused 10/10；review Blocker/P1=`0/0`。ports + `resolveDefaultExecutorV1`；Character 关闭/未传 ref 时 `{kind:"default"}`，无 synthetic Character。
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | C-08；BEH-ITEM-07-002；BEH-ITEM-07-006 的 port 切片；BEH-ITEM-07-001 仅 source-selection，不含 merge/receipt |
| 已完成前置 | `WO-ITEM-07-001` `done/accepted`（`48740ea`）。kernel：`WO-ITEM-06-001` ExactRef `done/accepted` |
| 直接后继 | `WO-ITEM-07-003`（merge）。`resolveStart` / receipt 仍是 `WO-ITEM-07-004`；current-ref / composition locator 仍只由 `WO-ITEM-07-010` 拥有且保持 blocked |
| 迁移分类 | `借鉴`；只借鉴 C-08「无 Character 也能跑」与「未装配不得伪造」。禁止迁入 ITEM-18 `ResolveExecutorInput.permissionSnapshotRef`。vendor copy=`0` |

**可开始开发。** 本切片只交付三个窄 resolver Port 和 `resolveDefaultExecutorV1`。不创建 Run/Turn/receipt，不 merge 能力集，不读 Admin/Character/Skill/MCP store，不写 permission current。

## 1. 功能与目标

把已 canonicalize 的 Start command 收敛成 executor 选择：`{kind:"default"}` 或 `{kind:"character", ref}`。Character 模块关闭或未传 `characterRef` 时必须是 default，且不得生成 synthetic Character ref。调用方已请求但未装配的 Character/Skill/Tool/MCP/Memory/artifact/permissions 在任何 freeze 前 fail closed。

用户结果：后继 merge/receipt 再也不会在 Character 关闭时拿到假 Character，也不会把未装配模块当成已解析 source。

### 1.1 明确非目标

- 不实现 `resolveStart` / `resolveContinue`、receipt、freeze、merge、Agent loop、ITEM-08 attach。
- 不实现 ITEM-18 Character snapshot/bindings/prompt，不调用 `resolvePermissionProfile`，不投影 sandbox/approval（仍归 009）。
- 不解析 model / refinement / mode 缺省，不把 `contextSourceRefs` 映射成模块（ITEM-01 无该 `RuntimeModuleId`）。
- 不激活 `@prologue/sdk/agent`、API Report、Mock facade 或 `public/`。
- 不冻结 composition persisted DTO 或 current-ref。那些仍是 WO-010，且继续 blocked。

## 2. 必要背景与系统边界

Architecture §8：start 先 freeze exact snapshots，再求交。C-08：Character 可关。Plan：ITEM-18～21 未装配时返回 `CAPABILITY_UNAVAILABLE`，不能构造假 Character/Skill/MCP/Memory。

WO-001 已给出 `CanonicalAgentStartCommandV1` 与 Runtime `OwnerScope`。本切片消费该 command，不再 decode public payload，也不重算 fingerprint。

`CTR-ITEM-07-002` 在本 WO 收敛为 **ports + default-executor**。表中旧的 `resolveStart → AgentResolutionReceipt` 改由 ACT-004 在消费 002+003 之后交付。ITEM-08 不能把本切片输出当成 committed receipt。

CTR-ITEM-06-006 attachment registry **不是**本切片前置；本 WO 不读 attachment/lease。

## 3. 架构位置与调用链

```text
canonicalizeAgentStartInput（WO-001，已完成）
→ resolveDefaultExecutorV1(envelope, ports)   # 本WO
   → CapabilityResolverPort.resolveAssembly
   → CharacterResolverPort.resolveSource      # 仅当 characterRef 存在
   → PolicyResolverPort.resolveSource         # 仅当 permissionProfile 存在
→ future mergeResolution（WO-003）
→ future resolveStart / receipt（WO-004）
→ ITEM-12 candidate / ITEM-08 current attach（非本WO）
```

Port 文件只声明协议；本 WO 不写 adapter。测试注入 fixture-scripted fake。未来 ITEM-18/12/20 adapter 必须满足同一 Port，不得改本页形状。

### 3.1 只读 accepted source

| Owner | Source | 本任务只消费 |
|---|---|---|
| WO-001 | `packages/sdk/src/agent/domain/start-input.ts` | type-only `CanonicalAgentStartCommandV1`、`AgentPermissionProfileRequest`；不调用 canonicalize / fingerprint / `createAgentStartInputError` |
| ITEM-02 | `packages/sdk/src/kernel/identity.ts` | type-only `ExactRef` / `OwnerScope` |
| ITEM-06 | `packages/sdk/src/kernel/admin/exact-ref.ts` | `validateExactRef`；dependency throw 映射本切片 error，不泄漏 Admin/raw cause |

路径或 export 漂移则零产品写入并 `contract_review_required`。禁止 import `character/**`、`policy/**`、`composition/capability-presets.ts`、Admin freeze/attachment。

## 4. 技术逻辑

唯一 write allowlist：

```text
packages/sdk/src/agent/ports/character-resolver.ts
packages/sdk/src/agent/ports/capability-resolver.ts
packages/sdk/src/agent/ports/policy-resolver.ts
packages/sdk/src/agent/application/default-executor-resolver.ts
packages/sdk/test/fixtures/item-07/default-executor.v1.json
packages/sdk/test/item-07/p0/default-executor.test.ts
```

三个 port 文件只导出 §1.2 类型；无 runtime adapter、无 barrel。`default-executor-resolver.ts` 唯一 runtime export：`resolveDefaultExecutorV1`、`createAgentResolverError`。

禁止第五生产文件、package export、receipt、merge、ITEM-08/12/18/20 source、Host/Provider/registry I/O、current-ref。

### 4.1 唯一函数与 result

```ts
resolveDefaultExecutorV1(
  input: unknown,
  ports: unknown,
): Promise<AgentDefaultExecutorResolutionV1>
```

异步；返回 fresh recursively frozen result，**不 throw**。类型、error factory、Port 以 `contract.md` §1.2 为唯一源。invalid/rejected 物理上没有 `executor`。

`ports` 必须是 ordinary object，own keys 恰好 `capability,character,policy`，每个值是带对应方法的 non-null object。否则 `AGENT_INPUT_INVALID` / `invalid_shape` / `/ports`，三 port 调用次数=0。

### 4.2 控制顺序（单一 first-error）

全程单一 first-error；getter 读取 0 次；只用 `Reflect.ownKeys` / `getOwnPropertyDescriptor`。节点 shape 规则与 WO-001 相同（ordinary object / dense array）。abort 与 port 失败的 field/reason 见 §1.2.3。

1. 若 `ports` 非法 → 停。
2. 闭包解码 envelope（§1.2.3 A）。预中止 → `RESOLUTION_TIMEOUT`，三 port 调用=0。
3. 由 command **派生** `requestedModules`（§1.2.2），按固定序去重排序。空列表合法。
4. 恰好一次 `capability.resolveAssembly({schemaVersion:1, owner, requested: requestedModules, signal?})`。
5. 校验 capability 结果后，按固定序取第一个 `unavailable` → `CAPABILITY_UNAVAILABLE`。其后两 port 调用=0。
6. **仅当** `characterRef` 存在：恰好一次 `character.resolveSource`。`collaboratorCharacterRefs` 只参与 requested 派生，**不**调用 Character port，也**不**改变 executor。
7. **仅当** `permissionProfile` 存在：恰好一次 `policy.resolveSource`。
8. 成功：`executor` 在 `characterRef` 存在且 selected 时为 `{kind:"character", ref: detached command.characterRef}`，否则 **必须** `{kind:"default"}` 且无 `ref` 键。`policySource` 在 profile 存在时为 `{kind:"selected", permissionProfile: detached command.permissionProfile}`，否则 `{kind:"absent"}` 且无 profile 键。

禁止：无 `characterRef` 时调用 Character port；无 `permissionProfile` 时调用 Policy port；并行调用三 port；用 collaborators / Runtime / policy 结果捏造 Character id；`min()` / latest / 第二 Character。

Port 必须不 throw。未捕获 throw、selected ref/profile 与 command 不完全同 tuple、availability 行集合 ≠ requested → `AGENT_INPUT_INVALID` / `invalid_shape` / `/ports/<name>`，不泄漏 cause。

### 4.3 Fake ports（仅测试）

测试按 fixture `ports` 构造 fake：`capability.availability` 为稀疏 map，**缺省=assembled**；`character`/`policy` 的 `outcome` 见 §7。create/write 计数必须恒为 0。禁止按 `caseId` 分派 expected，禁止 candidate 回填 oracle。

## 5. Contract

### CTR-ITEM-07-002

**Surface：** internal `agent-default-executor-v1` 四生产文件；exact value exports 为 `resolveDefaultExecutorV1`、`createAgentResolverError`。三 port 文件只导出协议类型。不进入 `@prologue/sdk` / `@prologue/sdk/agent` / testing。

**输入 / 输出：** `{schemaVersion:1, command: CanonicalAgentStartCommandV1, owner: OwnerScope, signal?: AbortSignal}` + 注入三 port → `{status:"resolved", executor, requestedModules, policySource}` 或 `{status:"rejected", error}`。`inputFingerprint` 不进入本切片。不创建 Operation/Run/receipt；Store/Host/Clock/network call=0（除测试 fake 的内存方法）。

**稳定错误：** 发射码只允许 `AGENT_INPUT_INVALID`、`CAPABILITY_UNAVAILABLE`、`REF_STALE`、`RESOLUTION_TIMEOUT`。唯一 factory `createAgentResolverError` 返回 frozen POJO（不是 Error）。本切片 **不发射** `RESOLUTION_AMBIGUOUS`、`POLICY_ESCALATION_DENIED`、`OWNER_MISMATCH`、`SESSION_REF_STALE`、`RUN_REF_STALE`。全部 `retryable=false`、`recovery=none`。`safeContext` 与逐类 payload 以 `contract.md` §1.2.1 为准。prompt 正文、Character prompt、args、secret、path、owner 明文、dependency cause/stack 禁止。

**Mock / 消费方：** §7 literal fixture 直接驱动 production 函数与 scripted fake ports。直接消费者为 WO-003/004。未来真实 adapter 必须满足同一 Port；Mock 不得在 Character 关闭时返回 synthetic ref。

**版本：** schema `1` / fixture `item-07-default-executor/1`。新增 requested module、改 Port 方法/结果、改 default 条件、把 snapshot/current 放回 envelope 或让本函数写 receipt 均须 Contract review。

类型、模块序、派生规则、error 配对以 Item `contract.md` §1.2 为准，本页不复制第二份接口。

## 6. 行为与边界

- 本切片无 durable state、clock、idempotency ledger、CAS。失败无 partial executor。
- 同 envelope + 同 fake 结果重跑 byte-equivalent；并发两次不共享 alias。
- `signal` 已中止或 port 返回 timeout/cancelled → rejected；后续 port 调用=0。
- Character 关闭且无 `characterRef`：`{kind:"default"}`，Character port 调用=0，create=0。
- Character 关闭且有 `characterRef`：`CAPABILITY_UNAVAILABLE`，Character port 调用=0，create=0。
- error/event 不得回显 prompt 正文。测试对 rejected 输出做敏感正文扫描，匹配数=0。
- envelope/command 出现 snapshot/current/composition/hash 键一律拒绝。这只关闭本切片输入面；current relation 仍由 WO-010 拥有。

## 7. 验收

`default-executor.v1.json` root exact `{schemaVersion:1,fixtureId:"FX-ITEM-07-001-executor",contractVersion:1,cases:[...]}`。每行 `{id,operation,input,ports,expected}`；`operation` 只允许 `resolve-default-executor`。resolved 行 `expected` 必须冻结 `status,executor,requestedModules,policySource,calls`。rejected 行必须冻结 `status,code,reasonCode,field,calls` 以及适用的 `capability` / `ref*`。标 `test-local` 的 id **不进 JSON**。

共享字面量（未写 `owner` 的行用 `OWNER_MIN`；`START_MIN` / `CTX` 与 WO-001 相同语义，但本 fixture 的 `input.command` 已是 canonical Start，不再另传 context）：

```text
OWNER_MIN = {appId:"app.example", ownerSubjectId:"owner.example"}
START_MIN = {schemaVersion:1, sessionRef:{kind:"session",id:"session.example",revision:1}, idempotencyKey:"start-min-key", prompt:{kind:"text",text:"ok"}}
CHAR_REF = {kind:"character",id:"character.example",revision:1}
SKILL_REF = {kind:"skill",id:"skill.example",revision:1}
PROFILE_MIN = {schemaVersion:1, posture:"strict", ruleSetRefs:[]}
PORTS_ALL_ON = {capability:{availability:{}}, character:{outcome:"selected"}, policy:{outcome:"selected"}}
```

`requestedModules` 与 `calls` 的模块名/port 名必须按 §1.2 字面量。`executor.kind==="default"` 时 expected **不得**出现 `ref`。`policySource.kind==="absent"` 时 expected **不得**出现 `permissionProfile`。

| id | 区分输入 / ports | expected |
|---|---|---|
| `default-min-all-off` | `START_MIN` + capability 全 `unavailable` | resolved；`executor={kind:"default"}`；`requestedModules=[]`；`policySource={kind:"absent"}`；`calls={capability:1,character:0,policy:0}` |
| `default-min-all-on` | `START_MIN` + `PORTS_ALL_ON` | 同上 resolved/default/absent；`calls` 同上 |
| `character-selected` | `START_MIN+characterRef:CHAR_REF` + all-on + character `selected` | resolved；`executor={kind:"character",ref:CHAR_REF}`；`requestedModules=["character"]`；`calls={capability:1,character:1,policy:0}` |
| `collaborators-only` | `START_MIN+collaboratorCharacterRefs:[CHAR_REF]` + all-on | resolved；**default**（无 ref）；`requestedModules=["character"]`；`calls={capability:1,character:0,policy:0}` |
| `policy-selected` | `START_MIN+permissionProfile:PROFILE_MIN` + all-on | resolved；default；`requestedModules=["permissions"]`；`policySource={kind:"selected",permissionProfile:PROFILE_MIN}`；`calls={capability:1,character:0,policy:1}` |
| `unrequested-skill-off` | `START_MIN`；仅 `skill:unavailable` | resolved；default；`requestedModules=[]`；character/policy 调用=0 |
| `character-ref-module-off` | `characterRef:CHAR_REF`；`character:unavailable` | `CAPABILITY_UNAVAILABLE` / `capability_unavailable` / `/ports/capability/availability/character` / `capability:"character"`；`calls={capability:1,character:0,policy:0}` |
| `collaborators-module-off` | `collaboratorCharacterRefs:[CHAR_REF]`；`character:unavailable` | 同上 `capability:"character"`；`calls={capability:1,character:0,policy:0}` |
| `skill-refs-module-off` | `skillRefs:[SKILL_REF]`；`skill:unavailable` | `CAPABILITY_UNAVAILABLE` / `/ports/capability/availability/skill` / `capability:"skill"`；character=0 |
| `memory-module-off` | `memory:{schemaVersion:1,inject:false}`；`memory:unavailable` | `capability:"memory"`；field `/ports/capability/availability/memory` |
| `mcp-module-off` | `mcpServerRefs:[{kind:"mcp-server",id:"mcp.example",revision:1}]`；`mcp:unavailable` | `capability:"mcp"` |
| `tool-allowlist-module-off` | `toolAllowlist:[{kind:"tool",id:"tool.example",revision:1}]`；`tool:unavailable` | `capability:"tool"` |
| `artifact-refs-module-off` | `artifactRefs:[{kind:"artifact",id:"artifact.example",revision:1}]`；`artifact:unavailable` | `capability:"artifact"` |
| `permissions-module-off` | `permissionProfile:PROFILE_MIN`；`permissions:unavailable` | `capability:"permissions"`；policy=0 |
| `multi-unavailable-first-error` | `characterRef` + `skillRefs`；`character` 与 `skill` 均 unavailable | **character** 赢（固定序）；`capability:"character"`；character/policy 调用=0 |
| `character-stale` | `characterRef:CHAR_REF`；character `outcome:"stale",reasonCode:"ref_stale"` | `REF_STALE` / `ref_stale` / `/ports/character` / `refKind:"character"` / `refId:"character.example"` / `refRevision:1`；`calls={capability:1,character:1,policy:0}` |
| `character-not-found` | 同上 `reasonCode:"ref_not_found"` | `REF_STALE` / `ref_not_found` / 同一 field 与 ref* |
| `character-disabled` | 同上 `reasonCode:"ref_disabled"` | `REF_STALE` / `ref_disabled` / 同一 field 与 ref* |
| `character-silent-latest` | character `outcome:"rewrite-revision",revision:2` | `AGENT_INPUT_INVALID` / `invalid_shape` / `/ports/character`；无 ref* |
| `capability-timeout` | capability `outcome:"timeout"` | `RESOLUTION_TIMEOUT` / `timeout` / `/ports/capability`；`calls={capability:1,character:0,policy:0}` |
| `policy-cancelled` | `permissionProfile:PROFILE_MIN`；policy `outcome:"cancelled"` | `RESOLUTION_TIMEOUT` / `cancelled` / `/ports/policy`；`calls={capability:1,character:0,policy:1}` |
| `envelope-unknown-key` | envelope 多 own key `permissionSnapshotRef` | `AGENT_INPUT_INVALID` / `unknown_key` / `/input/permissionSnapshotRef`；`calls={capability:0,character:0,policy:0}` |
| `command-forbidden-snapshot-key` | command 根多 `effectivePermissionHash` | `AGENT_INPUT_INVALID` / `invalid_shape` / `/input/command/effectivePermissionHash`；三 port=0 |
| `command-prompt-not-in-error` | `prompt.text="SECRET_PROMPT_BODY_TOKEN"` 且 `characterRef` 非 object | `AGENT_INPUT_INVALID` / `invalid_shape` / `/input/command/characterRef`；`JSON.stringify(error)` 不含该 token；三 port=0 |

test-local（不必进 JSON，但 expected 已冻）：

| id | 构造 | expected |
|---|---|---|
| `signal-preabort-cancelled` | 合法 envelope；`signal` 已 `abort("cancelled")` | `RESOLUTION_TIMEOUT` / `cancelled` / `/input/signal`；三 port=0 |
| `signal-preabort-timeout` | 已 `abort("timeout")` | `RESOLUTION_TIMEOUT` / `timeout` / `/input/signal`；三 port=0 |
| `character-port-throws` | `characterRef`；fake throw `new Error("SECRET_CAUSE")` | `invalid_shape` / `/ports/character`；error JSON 不含 `SECRET_CAUSE` |
| `replay-default-min` | `default-min-all-on` 连续两次 | 两次 resolved byte-equivalent；无 alias |
| `concurrent-character-selected` | `character-selected` `Promise.all` 两次 | 两次 resolved；无 alias；各 `calls.character===1` |

hostile：command/ports 上 getter=0、accessor/symbol/inherited/null-prototype、throwing/revoked Proxy。恢复代表：同 literal 重跑。并发代表：上表 `concurrent-character-selected`。

`cwd=/Users/yijunwang/code/prologue`，environment 至少 `CI=1,NO_COLOR=1`，expected exit `0`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-07/p0/default-executor.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/agent/ports/character-resolver.ts","packages/sdk/src/agent/ports/capability-resolver.ts","packages/sdk/src/agent/ports/policy-resolver.ts","packages/sdk/src/agent/application/default-executor-resolver.ts","packages/sdk/test/item-07/p0/default-executor.test.ts"]
```

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-07/p0/start-input.test.ts","packages/sdk/test/item-06/exact-ref.test.ts"]
```

```json
["node","--input-type=module","--eval","import{checkArchitecture}from'./scripts/check-architecture.mjs';const r=await checkArchitecture({mode:'production'});const q=new Set(['packages/sdk/src/agent/ports/character-resolver.ts','packages/sdk/src/agent/ports/capability-resolver.ts','packages/sdk/src/agent/ports/policy-resolver.ts','packages/sdk/src/agent/application/default-executor-resolver.ts']);const bad=r.findings.filter(x=>q.has(x.relativeRef));if(bad.length)throw new Error(JSON.stringify(bad));"]
```

```json
["git","diff","--check","--","packages/sdk/src/agent/ports/character-resolver.ts","packages/sdk/src/agent/ports/capability-resolver.ts","packages/sdk/src/agent/ports/policy-resolver.ts","packages/sdk/src/agent/application/default-executor-resolver.ts","packages/sdk/test/fixtures/item-07/default-executor.v1.json","packages/sdk/test/item-07/p0/default-executor.test.ts"]
```

### 7.1 Definition of Done

- [ ] 仅六文件 allowlist；无 public/merge/receipt/Mock/ITEM-08。
- [ ] 函数/类型/error/控制顺序与 CTR-ITEM-07-002 及 `contract.md` §1.2 一致：无 `characterRef` 必 default 且 Character port=0；关闭 Character 有 ref 必 `CAPABILITY_UNAVAILABLE` 且无 synthetic ref；factory 为 frozen POJO；hostile/throw 不泄漏 cause。
- [ ] fixture 真实驱动 candidate；§7 JSON 行全部在 `default-executor.v1.json`；test-local 五行只在测试构造；invalid 行 expected 与表一致。
- [ ] 五条 direct validation 通过；明确无 durability/current-ref/receipt 声明。
- [ ] 迁移=`借鉴`，vendor copy=`0`。

## 8. 失败与恢复

任一 rejected 都没有 executor/policySource 半成品。健康进程可用同一 literal 重算。验证失败只在六文件内修。需要改 Port 方法、引入 Admin/Character I/O、发射 Ambiguous/Escalation、激活 public export 或实现 attach/receipt 时停止并 `contract_review_required`。回滚范围仅本 WO 六文件，不清理共享脏工作树。

## 9. 开工顺序

1. 核对第 3.1 节 accepted export；漂移即停。
2. 先三个 type-only port 文件，再 `resolveDefaultExecutorV1` / factory，最后 literal fixture/test。
3. 跑第 7 节命令并勾 DoD。
4. ready for review 时只交 scoped diff 与命令结果。accepted 后由主 Session 更新共享状态；本执行者不改 roadmap 或 WO-010。

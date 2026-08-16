# WO-ITEM-14-003 Tool broker prepare/confirm（003-A，无 Host execute）

> 本文件是 ACT-ITEM-14-003 的 **003-A** 唯一开工入口。实现者只读本页、CTR-ITEM-14-003 的 prepare/confirm 段、第 3.1 节 listed source，以及 accepted 14-001/002 与 10-001/12-002。不得从 WO-004～011、ITEM-10 persist、ITEM-13 Host 或 Adeptify executor 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-14` / `ACT-ITEM-14-003` 切片 `14-003-A` / `CTR-ITEM-14-003` 的 prepare/confirm + `CTR-ITEM-14-004` 的无 checkpoint 确认门 |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | T-01/T-07 的 prepare→Policy→pre-dispatch 编排；BEH-ITEM-14-002 的 unknown/invalid/missing-mismatch/Policy deny；BEH-ITEM-14-007 的无 callback/正文；BEH-ITEM-14-008 的 confirm drift。**不覆盖** BEH-001/003/004/005 的 fence/execute/receipt/crash-after-dispatch |
| 已完成前置 | `WO-ITEM-14-001`、`WO-ITEM-14-002` `done/accepted`。`WO-ITEM-10-001`、`WO-ITEM-12-001`、`WO-ITEM-12-002`、`WO-ITEM-05-002-A`、`WO-ITEM-05-002-C` `done/accepted` |
| 直接后继 | 独立切片 [`WO-ITEM-14-003-B`](./WO-ITEM-14-003-B.md) 已 `done/accepted`：只交付 execute 段 Domain 状态。Host execute / observation persist / public 仍 blocked。`WO-ITEM-14-004` **只** 是 scheduler，不得承接 execute |
| 迁移分类 | `借鉴`；vendor copy=`0` |

## 0. Readiness 审计

| 候选外国 producer | 本切片是否需要 | 结论 |
|---|---|---|
| 14-001 decode / 14-002 registry+attach | 是；freeze snapshot / `resolveLease` | accepted |
| ITEM-12-002 `evaluatePolicy` | 是；只经 collaborator 调 production 函数 | accepted |
| ITEM-10-001 `decode*` / `propose*` | 是；只消费 **scripted** record/proposal，不 persist | accepted |
| ITEM-05-002-C instance validator | 是；只经 collaborator | accepted |
| ITEM-05-002-A + ITEM-02 SHA | 是；**tool-local** input/id hash | accepted |
| ITEM-10-002 identity / permission-snapshot hash / persist | **否**。禁止自签 hash、禁止 `ref-as-hash`、禁止实现 `EffectPipeline` | 不阻塞 |
| ITEM-12-009 aggregate / 12-008 issue / 12-005 sandbox | 否。`permissionSnapshotRef` 只做 ExactRef 语法+相等；receipt ref 只当 scripted fact | 不阻塞 |
| ITEM-13 write/command、13-003 file-read、14-006 adapters | 否。本切片 **不开放** 任何 builtin/Host Tool | 不阻塞 |
| ITEM-15 Hook、ITEM-04 `ResultResourceWriter`、`@prologue/sdk/tool` | 否 | 不阻塞 |

无未关闭 blocker。页首 `ready / ready`。M3 对本切片成立：evaluator 已 accepted，且不开放 write/command/network，也不调用 attachment/Host execute。本切片 **不是** 完整 ACT-003；persist/identity/fence/observation/public execute 仍被 `BLOCK-10-002-02`、10-003/004、12-005、13 write/command 挡住。

## 1. 功能与目标

给已登记 Tool 一条进程内、可重复的 **prepare → Policy →（可选）scripted Effect proposal → confirm/cancel** 编排。调用方得到冻结的 `ToolCall` handle：`authorized` / `awaiting-approval` / `failed` / `cancelled`。任意失败路径上 attachment callback、Host executor、write/command dispatch 次数必须为 0。

用户结果：后继 execute 只能消费已经过 Policy 且绑定未漂移的 handle；不能从 catalog 拿到 callback，也不能绕过 broker 直接 invoke。

### 1.1 明确非目标

- 不实现 `ToolsFacade.execute`、attachment.`execute`、Host command、fence、observation、Tool/Effect receipt、ResultResource、scheduler、builtin adapter。
- 不写 `observation.ts`、`public/tool/**`，不激活 `@prologue/sdk/tool` / API Report。
- 不实现 `EffectPipeline`、不 mint Grant/Fence/Pending/PolicyReceipt、不计算 Architecture §9 Effect identity、不解析 snapshot hash。
- 不 import `policy/**`、`agent/**`、`function/**`（测试 collaborator 才直调这些 accepted 函数）。
- 不改 14-001/002 七+四文件，不发明第二 Admin kind / Host command。

## 2. 必要背景与系统边界

Architecture 副作用链是 `prepare → policy → approval → execute → receipt`；X-05 为 ITEM-10 → ITEM-14。Application 不得跨域 import；只能注入 collaborator，由测试/未来 composition 接 12-002 与 10-001。

`permissionSnapshotRef` 只做 ExactRef 语法与 confirm 的 `id+revision` 相等。12-009 未签发 hash，不得自签，也不得拿 PolicyReceipt digest 冒充。

Adeptify 把 schema 与 `executor` 捆在一起。只借鉴「先 prepare/confirm、input 变则旧确认作废」。不迁入 `none|possible`、raw checker、WebCrypto。vendor copy=`0`。ITEM-13-003 正在实现 `file-read`，与本四文件正交；write/command 仍不可用。

## 3. 架构位置与调用链

```text
test / future composition
→ createToolBroker({registry,attachments,collaborators})   # 本WO, application
    → registry.get + attachments.inspect/resolveLease      # 002
    → collaborators.validateInput                          # 测试接 05-002-C
    → kernel encodeCanonicalJsonValueV1 + sha256Digest     # tool-local hash
    → collaborators.evaluateInvoke                         # 测试接 12-002 evaluatePolicy
    → collaborators.proposeEffect                          # 测试接 10-001 decode/propose*
    → decode/propose ToolCall                              # 本WO, domain
→ ToolCallHandle（无 observation/receipt）
→ confirm / cancel                                         # 本WO；仍 0 execute
→ future execute / public facade                           # 非本WO
```

### 3.1 只读 accepted source

| Owner | Source | 本任务只消费 |
|---|---|---|
| 14-001 | `tool/domain/tool-manifest.ts`、`tool-attachment.ts` | types；不改 decode |
| 14-002 | `tool/application/tool-registry.ts`、`tool-attachment-service.ts`、`tool/ports/tool-admin.ts` | `get` / `inspect` / `resolveLease` / `createToolRegistryError` |
| ITEM-02/05/06 | `kernel/{sha256,canonical-json,identity}.ts`、`kernel/admin/exact-ref.ts` | `sha256Digest`、`encodeCanonicalJsonValueV1`、`ExactRef`、`validateExactRef` |
| 12-002 | `policy/application/policy-evaluator.ts` | **仅测试 collaborator** 调 `evaluatePolicy` |
| 10-001 | `agent/domain/{effect,pending}.ts` | **仅测试 collaborator** 调 `decodeEffectRecordV1` / `proposeEffectTransitionV1` / `proposePendingTransitionV1` |
| 05-002-C | `function/domain/compiled-schema-validation.ts` | **仅测试 collaborator** 调 `validateJsonValueAgainstCompiledSchemaV1` |

路径漂移则零产品写入并 `contract_review_required`。

## 4. 技术逻辑

唯一 write allowlist：

```text
packages/sdk/src/tool/domain/tool-call.ts
packages/sdk/src/tool/application/tool-broker.ts
packages/sdk/test/fixtures/item-14/tool-broker-prepare.v1.json
packages/sdk/test/item-14/p0/tool-broker-prepare.test.ts
```

| 文件 | 职责 |
|---|---|
| `tool-call.ts` | `ToolCallRecordV1` / `ToolCallState` / handle / domain error factory / closed decode+proposal。无 I/O |
| `tool-broker.ts` | `createToolBroker`、collaborator 接口、prepare/confirm/cancel、进程内 memo |
| fixture/test | literal oracle；collaborator 直调 production 12-002/10-001/05-002-C |

禁止第五生产文件、`observation.ts`、`public/**`、ITEM-10/12/13 source、Host command。

### 4.1 Collaborator（生产文件不得 import 外域）

```ts
type BrokerApprovalPolicy = "untrusted" | "on_request" | "never";
type BrokerPolicyDecision = "allow" | "ask" | "deny";

interface ToolBrokerCollaborators {
  validateInput(input: { value: unknown; schema: unknown }): 
    | { status: "valid" } | { status: "invalid" };
  evaluateInvoke(input: {
    schemaVersion: 1;
    approvalPolicy: BrokerApprovalPolicy;
    toolRef: ExactRef<"tool">;
    rules: unknown;
  }): {
    decision: BrokerPolicyDecision;
    reasonCode: string;
    hard: boolean;
    targetFingerprint: `sha256:${string}`;
  };
  proposeEffect(input: {
    preparedEffect: unknown;
    command:
      | { kind: "authorize-by-policy"; policyReceiptRef: ExactRef<"policy-receipt"> }
      | { kind: "deny"; reasonCode: string }
      | { kind: "request-approval"; policyReceiptRef: ExactRef<"policy-receipt">; pendingCreate: unknown }
      | { kind: "cancel"; reasonCode?: string };
  }):
    | { status: "ok"; effectRef: ExactRef<"effect">; afterState: string }
    | { status: "error"; code: string };
}
```

测试 adapter：`evaluateInvoke` 组 `{kind:"tool",operation:"invoke"}` + `{kind:"tool",toolRef}` 后调 `evaluatePolicy`。`proposeEffect` 的 allow/deny/cancel 调 `proposeEffectTransitionV1`；`request-approval` 必须调 `proposePendingTransitionV1`（pair-only，standalone 会 `EFFECT_INVALID_TRANSITION`）。`validateInput` 调 `validateJsonValueAgainstCompiledSchemaV1` + `TOOL_CALL_INPUT_LIMITS`。禁止 caseId 分派。

### 4.2 冻结常量

- `TOOL_CALL_INPUT_LIMITS` exact：`maxSchemaBytes=262144`、`maxSchemaDepth=64`、`maxSchemaNodes=4096`、`maxSchemaProperties=4096`、`maxValueBytes=65536`、`maxDepth=16`、`maxNodes=4096`、`maxObjectProperties=512`、`maxArrayItems=512`、`maxStringUtf8Bytes=32768`、`maxIssues=32`
- 输入 canonical limits：`maxDepth=16`、`maxNodes=4096`、`maxObjectProperties=512`、`maxArrayItems=512`、`maxStringUtf8Bytes=32768`、`maxCanonicalBytes=65536`
- `inputHash = sha256Digest(UTF8("prologue-tool-call-input-v1\0") \|\| canonicalBytes)`
- `callRef = { kind:"tool-call", id: callId, revision:1 }`，其中 `callId = sha256Digest(UTF8("prologue-tool-call-id-v1\0") \|\| idBytes)`，`idBytes` 来自对 `{toolId,toolRevision,inputHash,idempotencyKey}` 的同一 encoder（limits：`maxDepth=4,maxNodes=16,maxObjectProperties=8,maxArrayItems=1,maxStringUtf8Bytes=256,maxCanonicalBytes=4096`）
- 这是 ToolCall 本地身份，**不是** Effect identity；不得加入 snapshot hash，不得手写 FRAME/hex oracle

### 4.3 控制顺序

`prepare` 闭集键：`sessionRef,operationRef,toolRef,input,permissionSnapshotRef,idempotencyKey,approvalPolicy,rules,preparedEffect,policyReceiptRef`；可选 `timeoutMs`（只校验 100..300000，不设计时器）、`pendingCreate`（decision=`ask` 时必有）。禁止键：`owner,callback,execute,executor,grant,fence,latest,hook,version`。

1. closed-read → 各 ExactRef `validateExactRef`（kinds：`session`/`operation`/`tool`/`permission-snapshot`/`policy-receipt`）。
2. `registry.get`；失败原样抛 002 码。`inspect` 非 `attached` 或 `resolveLease` 失败 → 对应 002 码；Policy/Effect call=0。
3. `validateInput({value:input, schema:manifest.inputSchema})` invalid → `TOOL_INPUT_INVALID`。再 encode canonical；失败同码。
4. 算 `inputHash` / `callRef`。同 `idempotencyKey`：fingerprint 相同返回原 handle；不同 → `IDEMPOTENCY_CONFLICT`（保持该码，不洗成 `TOOL_*`）。
5. `evaluateInvoke`。collaborator 抛 `POLICY_INPUT_INVALID` → `TOOL_INPUT_INVALID`。
6. `deny`/`hard`：Effect `deny` 后返回 `TOOL_POLICY_DENIED`，**不落 memo**。`ask` 且无 `pendingCreate` → `TOOL_INPUT_INVALID`。`ask` → `request-approval` + handle `awaiting-approval`。`allow` → `authorize-by-policy` + handle `authorized`。Effect `status:"error"` 保持 ITEM-10 原码，不落 memo。
7. 成功 handle 写入 process-local store。全程 callback/Host/write/command = 0。

`confirm`：`callRef+expectedRevision+approvalPolicy+rules`。revision 不符 → `TOOL_VERSION_STALE`。state≠`authorized` → `TOOL_CONFIRMATION_REQUIRED`。重新 get/inspect/evaluate；tool revision、manifestFingerprint、implementationFingerprint、attachment、`inputHash`、`permissionSnapshotRef`、policy `decision`/`reasonCode`/`targetFingerprint` 任一变化 → `TOOL_CONFIRMATION_REQUIRED`，state 不变，execute=0。通过则 `revision+1`，state 仍 `authorized`。

`cancel`：仅 `prepared|awaiting-approval|authorized`；调 Effect `cancel`；state=`cancelled`。

`ToolCallState` 类型可写 CTR 全集，本切片 reducer **只产出** `prepared`（瞬态，不对外）、`awaiting-approval`、`authorized`、`failed`、`cancelled`。禁止进入 `dispatching|observing|succeeded|reconciliation-required`。

### 4.4 错误

`createToolBrokerError` 在 `tool-broker.ts`，frozen POJO。本切片可**新发射**：`TOOL_POLICY_DENIED`、`TOOL_CONFIRMATION_REQUIRED`、`TOOL_CANCELLED`（仅 cancel 已是 terminal 时）。002 五码与 `IDEMPOTENCY_CONFLICT`、ITEM-10 十三码保持原 owner。

## 5. Contract

本切片拥有 CTR-ITEM-14-003 的 pre-dispatch 段与 CTR-ITEM-14-004 中「无 ITEM-13 checkpoint 的 generic confirm」。不拥有 execute/output/receipt。

- **Surface：** 上表四文件；exports=`createToolBroker`、`createToolBrokerError`、`canonicalizeToolCall`/`proposeToolCallTransition`（domain 名可按上表语义命名，不得新增第五文件）。
- **输入 / 输出：** prepare/confirm/cancel → detached `ToolCallHandle` 或稳定错误。Handle 必有 `callRef,operationRef,toolRef,effectRef,state,revision`；禁止 `observationRef`/`receiptRef`/callback。
- **Mock / 消费方：** focused test 接 production 12-002/10-001/05-002-C。未来 Mock 必须同一 collaborator 形状。直接后继是 execute 切片，不是 004。
- **版本：** schema `1` / fixture `item-14-fixture/1` / `FX-ITEM-14-003-A`。改 prefix、collaborator、confirm 绑定集或把 execute 放进本切片，均须 review。

## 6. 行为与边界

无 Clock、无 durable CAS、无 LWW。Kill 只丢 memo。同 input 重跑 handle 字段相等。catalog/error/log 的 callback/execute/title/input 正文出现次数=0。`timeoutMs` 不启动 timer。并发两个 prepare 同 key：本模块不选跨进程 winner；进程内 memo 先写入者保留。

安全：不解析 snapshot hash；不把规则/target/path 写入 handle。写/命令/网络 builtin 调用次数恒 0。

## 7. 验收

`tool-broker-prepare.v1.json` root exact `{schemaVersion:1,fixtureId:"FX-ITEM-14-003-A",contractVersion:1,cases:[...]}`。每行 `{id,operation,input,expected}`。`MANIFEST_MIN`/`SCHEMA_NULL`/`FP_A` 抄 FX-ITEM-14-001。Policy 抄 `FX-ITEM-12-001` 的 `EVAL-ALLOW` / `EVAL-DEFAULT-DENY` / `EVAL-NEVER-ASK-DENY`（只改 `toolRef` 对准已登记 tool）。Effect 抄 FX-ITEM-10-001 `project-effect-omits-expires-at`。`pendingCreate` 抄 `pair-open-effect-approval-from-prepared`。禁止手改 fingerprint hex。`expected` 只冻 state/code/revision。

| id | operation | expected |
|---|---|---|
| `prepare-allow-authorized` | prepare + EVAL-ALLOW | state=`authorized`；callback=0 |
| `prepare-default-deny` | prepare + 空 rules | `TOOL_POLICY_DENIED`；Effect deny；execute=0 |
| `prepare-never-ask-denied` | prepare + EVAL-NEVER-ASK-DENY | `TOOL_POLICY_DENIED` |
| `prepare-ask-awaiting` | ask rules + `pendingCreate` | `awaiting-approval`；execute=0 |
| `confirm-authorized` | allow 后再 confirm 同 rules | revision 2；state 仍 `authorized` |
| `confirm-policy-drift` | allow 后 confirm 改空 rules | `TOOL_CONFIRMATION_REQUIRED`；revision 不变 |
| `confirm-tool-stale` | prepare 后 update tool 再 confirm | `TOOL_CONFIRMATION_REQUIRED` |
| `missing-attachment` | 不 attach | `TOOL_IMPLEMENTATION_UNAVAILABLE`；Policy=0 |
| `unknown-tool` | 坏 toolRef | `TOOL_NOT_FOUND` |
| `schema-invalid-input` | `input:1`（schema=null） | `TOOL_INPUT_INVALID` |
| `replay-same-key` | 同 idempotency+同绑定 | 原 callRef/revision |
| `idempotency-conflict` | 同 key 不同 input | `IDEMPOTENCY_CONFLICT` |
| `cancel-authorized` | allow 后 cancel | `cancelled`；Effect cancel |

hostile：getter=0；error/handle JSON 扫 `callback`/`execute`/`SECRET_TOOL_TITLE_TOKEN`=0。恢复：同 literal 重跑。并发：同 before 两次 prepare 无 alias。

`cwd=/Users/yijunwang/code/prologue`，`CI=1,NO_COLOR=1`，exit `0`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-14/p0/tool-broker-prepare.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/tool/domain/tool-call.ts","packages/sdk/src/tool/application/tool-broker.ts","packages/sdk/test/item-14/p0/tool-broker-prepare.test.ts"]
```

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-14/p0/manifest-attachment.test.ts","packages/sdk/test/item-14/p0/tool-registry-catalog.test.ts"]
```

```json
["node","--input-type=module","--eval","import{checkArchitecture}from'./scripts/check-architecture.mjs';const r=await checkArchitecture({mode:'production'});const q=new Set(['packages/sdk/src/tool/domain/tool-call.ts','packages/sdk/src/tool/application/tool-broker.ts']);const bad=r.findings.filter(x=>q.has(x.relativeRef));if(bad.length)throw new Error(JSON.stringify(bad));"]
```

```json
["git","diff","--check","--","packages/sdk/src/tool/domain/tool-call.ts","packages/sdk/src/tool/application/tool-broker.ts","packages/sdk/test/fixtures/item-14/tool-broker-prepare.v1.json","packages/sdk/test/item-14/p0/tool-broker-prepare.test.ts"]
```

### 7.1 Definition of Done

- [ ] 仅四文件；application 不 import `policy/**`/`agent/**`/`function/**`/`admin-registration.ts`。
- [ ] 不写 public/observation/Host command；callback/execute/write/command count=0。
- [ ] 不计算 permission-snapshot hash，不实现 EffectPipeline。
- [ ] fixture 无 invented hex；§7 行全部消费。
- [ ] 五条命令 exit 0；迁移=`借鉴`，vendor copy=`0`。

## 8. 失败与恢复

invalid 不写 memo。confirm 失败保持原 revision。restart 丢 memo，不回退 latest。验证失败只在四文件内修。需要 persist、hash、fence、execute、Hook 或改 001/002 decode 时停止并 `contract_review_required`。回滚仅本 WO 四文件。

## 9. 开工顺序

1. 核对第 3.1 节 export；漂移即停。
2. 先 domain decode/proposal，再 broker+collaborator，最后 fixture/test。
3. 跑第 7 节命令并勾 DoD。
4. ready for review 只交 scoped diff 与命令结果。accepted 后由主 Session 更新共享状态；本执行者不改 roadmap、Item README 或 WO-004。

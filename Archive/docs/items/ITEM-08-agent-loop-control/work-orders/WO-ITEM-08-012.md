# WO-ITEM-08-012 Owner-bound exact Run-root read source

> 本页是 `ACT-ITEM-08-012` 的唯一开工入口。只交付 `CTR-ITEM-08-033` 的 source-local exact read；不交付 public `runtime.agent.get`、ITEM-09 adapter、TaskBoard 查询、Run list/history 或 lifecycle producer。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-012` / `CTR-ITEM-08-033` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | `ACCEPT`；fresh scoped review Blocker/P1/P2=`0/0/0`；focused `12/12`、相关回归 `44/44`、isolated strict TypeScript、architecture、scoped diff-check 通过 |
| 优先级 / Milestone | `P0` / `M3` |
| 已完成前置 | accepted ITEM-02 owner-bound AtomicStore；`WO-ITEM-08-002` accepted `AGENT_RUN_STORE_CODEC`；`WO-ITEM-08-011` accepted optional `currentBinding` codec shape。该 sibling 只是只读兼容输入而非直接行为前置，本 WO 不消费其 attach/replace/inspect 行为 |
| 直接后继 | ITEM-09-owned `RunRootReadPort` adapter；本 source accepted 已满足 `BLOCK-09-002-01` 的 foreign implementation 前置，但 adapter/composition 仍未实现 |
| 迁移分类 | `适配复用`；复用 Prologue 现有 codec / envelope / AtomicStore / RuntimeIdentity；vendor copy=`0` |

## 0. 复杂度必要性审查

| 结论 | 本 WO |
|---|---|
| **当前必须** | 一个 owner-bound factory、一次 exact Atomic `get`、已冻五键 view、四码 closed result、与 `currentBinding` physical revision 的兼容验证 |
| **可以延后** | ITEM-09 adapter/composition wiring、public facade/barrel、list/history/subscribe、跨 Item 真实消费者 smoke；它们等 source accepted 后由 owner 另行冻结 |
| **应当删除** | caller owner 参数、第二 Run store/codec、latest fallback、历史扫描、自动修复/激活 Turn、Host/Operation/Journal/Clock/Lease 调用、为 bind 另建一套错误事实源 |

当前真实问题是 ITEM-09 只需要证明 exact Run root 存在且属于当前 Runtime owner，却不能 deep import `agent/application/**` 或把 TaskBoard 变成 Run 第二事实源。现有 `AgentRunStoreEnvelopeV1`、`AGENT_RUN_STORE_CODEC`、`AtomicStorePort.get` 和 verified `RuntimeIdentity` 已提供全部必要能力；新增两个 source-local 文件是最小可回滚方案。没有未关闭的 Contract、owner 或 Host topology blocker，因此本页可以 `ready / ready`。

## 1. 功能与目标

实现完成后，Runtime composition 能从已验证 identity 绑定一个只读 source。调用方只交 exact `runRef`，成功得到 copied/deep-frozen `{schemaVersion,runRef,sessionRef,operationRef,state}`；缺失、跨 owner 与 stale 不泄漏 current revision。

非目标：Run/Turn mutation、permission current read/write、public `AgentRunSnapshot`、TaskBoard adapter、composition 改动、lifecycle event、recovery repair、latest/list/history。

## 2. 必要背景与系统边界

ITEM-08 已拥有 root `agent-run` aggregate 和 `agent-run-v1` codec；ITEM-02 AtomicStore 只负责 owner-bound 持久化执行。本 source 是两者之间的窄读组合，不建立新 repository、DTO 或持久化权威。ITEM-09 后续只消费注入的 structural source，不得 deep import 本 implementation。

- `agent/ports/run-root-read-source.ts` 只定义 `AgentRunRootReadInputV1` / `ViewV1` / `ResultV1` / `SourceV1`；不 import application/store codec，不对外 barrel export。
- `agent/application/get-run-root.ts` 实现 `bindAgentRunRootReadSourceV1`、输入闭集、一次读、row relation 核验、错误归一与 fresh freeze。
- ITEM-08 仍是 Run aggregate owner；ITEM-02 只是存储执行边界；后续 ITEM-09 adapter 只做 consumer-side 形状转换，不读 codec/store。

## 3. 架构位置与调用链

```text
verified RuntimeIdentity + AtomicStorePort
→ bindAgentRunRootReadSourceV1（复制 owner，捕获 get）
→ AgentRunRootReadSourceV1.get({schemaVersion:1,runRef})
→ owner-bound AtomicStore.get(kind=agent-run, codec=agent-run-v1)
→ exact relation check
→ frozen five-key view | four-code error

后续：ITEM-09 RunRootReadPort adapter 只消费注入的 source
```
## 4. 技术逻辑

Surface 必须与 `contract.md` §1.4 一致：

```ts
bindAgentRunRootReadSourceV1(input: Readonly<{
  runtimeIdentity: RuntimeIdentity;
  store: AtomicStorePort;
}>): AgentRunRootReadSourceV1;

source.get(input: AgentRunRootReadInputV1): Promise<
  | { status: "ok"; value: AgentRunRootViewV1 }
  | { status: "error"; code:
      | "AGENT_INPUT_INVALID"
      | "RUN_NOT_FOUND"
      | "STORAGE_CORRUPT"
      | "STORAGE_UNAVAILABLE" }
>;
```

Factory 的前置是 composition 已交入 verified `RuntimeIdentity`；它不再建第二 identity handshake。factory 必须立即复制并 freeze `OwnerScope={appId:runtimeIdentity.app.appId,ownerSubjectId:runtimeIdentity.ownerSubjectId}`，并捕获/绑定当前 `store.get`。绑定后修改 caller identity、app 或 store method 不得换 owner/读路径。不新建 bind result/error type；`get` 可观察结果只有上述 union。

`get` first-error 顺序：

1. 非抛错解码 exact root `{schemaVersion,runRef}`；缺键、extra key（含 `owner`）、accessor/symbol/inherited/null-prototype、throwing/revoked Proxy（任一 reflection trap 失败）、非数字1、非法 `ExactRef<"agent-run">` → `AGENT_INPUT_INVALID`，store get=0。透明 Proxy 在 browser-safe JS 中与 target 不可可靠区分，不把“检测任意 Proxy”写成 Contract。
2. 只调一次已捕获 get：`{owner:capturedOwner,kind:"agent-run",id:runRef.id,codec:AGENT_RUN_STORE_CODEC}`。不调 list/commit/latest。
3. `null` → `RUN_NOT_FOUND`。另一 owner namespace 里的同 ID row 对本 owner-bound get 不可见，也是 `RUN_NOT_FOUND`。
4. 对返回 row 重新做防御性闭集 decode。必须同时满足：physical `row.ref` 是闭集 `ExactRef<"agent-run">`（id=请求 ID，revision 整数 `1..2147483647` 且非 `-0`）；`row.ownerDigest===deriveOwnerNamespaceDigest(capturedOwner)`；`row.codecVersion===1`；`decodeAgentRunStoreEnvelopeV1(row.value)` 成功；decoded `run.ref.kind/id` 与 row/request 一致；`run.revision===run.ref.revision`；`row.ref.revision>=run.ref.revision`。任一违反 → `STORAGE_CORRUPT`。若恶意/faulty store 在 owner-bound get 直接返回 foreign `ownerDigest` row，它是 store corruption，不是可探测的 foreign miss。
5. 完整合法 current row 的 decoded `run.ref.revision !== requested runRef.revision` → `RUN_NOT_FOUND`；不返回 latest/current/physical revision，不 silent rebase。
6. exact match → 从 decoded Run fresh-copy refs/state，deep-freeze 五键 view。不返 Turn、mode、resolution receipt、lastCommand、`currentBinding`、owner digest、physical revision 或 raw envelope。

`AGENT_RUN_STORE_CODEC`/Atomic accepted decode fault（含 codec 抛出的 `AGENT_INPUT_INVALID` 或 `STORAGE_CORRUPT`）归一为 `STORAGE_CORRUPT`；accepted `STORAGE_UNAVAILABLE` 与其他未识别 store rejection 归一为 `STORAGE_UNAVAILABLE`。不让 undocumented throw 穿出 `get`。

## 5. Contract

### CTR-ITEM-08-033

**Surface：** `packages/sdk/src/agent/application/get-run-root.ts#bindAgentRunRootReadSourceV1`，返回 `AgentRunRootReadSourceV1`。无 public/barrel export。

**输入 / 输出：** factory 消费 verified `RuntimeIdentity` + `AtomicStorePort`并捕获 owner；`source.get` 消费 closed `{schemaVersion:1,runRef}`，返回 frozen 五键 view 或 closed error。

**稳定错误：** `AGENT_INPUT_INVALID`、`RUN_NOT_FOUND`、`STORAGE_CORRUPT`、`STORAGE_UNAVAILABLE`。不新增 bind error、revision conflict 或 foreign-owner 专用码。

**Mock / 消费方：** `FX-ITEM-08-031` 用受控 AtomicStore fake 验证 production source；真实消费方是后续 ITEM-09-owned `RunRootReadPort` adapter，不在本 WO 伪造。

**版本：** schema `1`。接受 caller owner、返回 latest/current revision、改变 absent/foreign/stale 等价类或新增错误码均需 Contract review。

## 6. 行为与边界

- 单次 get 只观察一个完整 preimage 或 postimage；并发 Run-domain mutation 推进 decoded Run revision 后，旧 exact ref 返 `RUN_NOT_FOUND`。
- 若 row 含 accepted 011 optional `currentBinding` sibling，合法 sibling-only CAS 可以只推进 physical `row.ref.revision`。当 physical revision **大于** Run domain revision 且 decoded Run exact match 时，原 `runRef` 仍必须成功。禁止要求两个 revision 相等；本 source不消费 permission current 行为。
- 只读切片；idempotency/CAS/rollback=`N/A`。重复 get 无 mutation、逐字段相同。
- restart 新建 factory 后按同一 owner/exact ref 重读；不扫历史、不修复 row、不激活 Turn。
- 输出/错误不含 secret、正文、绝对路径、owner digest 或 revision hint。RuntimeIdentity 不进入 get input。

### 6.1 文件边界

实现 write allowlist **恰好四个文件**：

```text
packages/sdk/src/agent/ports/run-root-read-source.ts
packages/sdk/src/agent/application/get-run-root.ts
packages/sdk/test/fixtures/item-08/run-root-read-source.v1.json
packages/sdk/test/item-08/p0/run-root-read-source.test.ts
```

Deny scope：`start-agent.ts`、`permission-current.ts`、`run.ts`、其他 ITEM-08 产品/测试；composition/runtime factory；ITEM-09/TaskBoard；public facade/barrel/API report；`host/**`、`storage/**`、Session/Operation/Journal/Clock/Lease；requirements/architecture/roadmap/其他 Item docs；Adeptify/vendor。实现者不改本 WO 或 Item 状态，由主 Session 验收后串行投影。

## 7. 验收

`FX-ITEM-08-031` 路径见 allowlist。root exact：`{schemaVersion:1,fixtureId:"FX-ITEM-08-031",contractVersion:1,cases:[...]}`。fixture 只提供 literal input/row/expected；candidate 不得按 `caseId` 分派，fake store 不得从 expected 反向返回结果。至少覆盖：

1. exact row 成功；输出五键、fresh copy、deep frozen；get=1，其它 durable/external call=0。
2. 含 current codec 定义的 optional `currentBinding` sibling，physical row revision > Run domain revision；原 exact ref 仍成功，且不把 fixture 解释成 WO-011 acceptance。
3. malformed/缺键/extra `owner`/forged owner/accessor/symbol/throwing 或 revoked Proxy input → `AGENT_INPUT_INVALID`，get=0；透明 Proxy 非拒绝要求。
4. absent、foreign namespace 不可见、stale exact revision → 同一 `RUN_NOT_FOUND`，不泄漏 revision。
5. physical ref/id/ownerDigest/codecVersion、envelope/Run closed decode、Run ref↔revision、physical lower-bound 任一损坏 → `STORAGE_CORRUPT`。
6. accepted codec decode fault → `STORAGE_CORRUPT`；accepted unavailable 与 unknown store rejection → `STORAGE_UNAVAILABLE`。
7. concurrency：fake store 依次交出完整 pre/post Run-domain image；旧 ref 先 ok 后 not-found，不混合两个 image。
8. restart：新 factory + 同 store/identity 重读一致；无 list/history/repair。
9. identity mutation：bind 后修改 caller identity/app/store method，get 仍使用原 captured owner/get。

测试须直接调 production factory/source + 受控 AtomicStore fake，同时记录 `get/list/commit` 与 owner。后续 ITEM-09 adapter 是真实 consumer；本 WO 不用 test-local TaskBoard fake 冒充该消费者。

### 7.1 精确命令

`cwd=/Users/oreal/adeptify-home/repos/prologue`，expected exit `0`：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/run-root-read-source.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/start-agent.test.ts packages/sdk/test/item-08/p0/permission-current.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/agent/ports/run-root-read-source.ts packages/sdk/src/agent/application/get-run-root.ts packages/sdk/test/item-08/p0/run-root-read-source.test.ts
node scripts/check-architecture.mjs --verify-only
git diff --check -- packages/sdk/src/agent/ports/run-root-read-source.ts packages/sdk/src/agent/application/get-run-root.ts packages/sdk/test/fixtures/item-08/run-root-read-source.v1.json packages/sdk/test/item-08/p0/run-root-read-source.test.ts
```

不跑 ITEM-08 全量、API Report 或真 Host：本切片无 public/Host 变更。不用 mock 声称 ITEM-09 消费链已交付。

### 7.2 Definition of Done

- [x] 四文件 allowlist，无 public/Host/TaskBoard/composition/lifecycle 改动。
- [x] factory 从 verified RuntimeIdentity 复制 owner 并捕获 get；`get` input 没有 owner。
- [x] 单次 owner-bound exact read；五键 fresh/deep-frozen view；closed union 只有四码。
- [x] absent/foreign/stale 统一 `RUN_NOT_FOUND`；corrupt/unavailable 按 Contract 归一；无 undocumented throw。
- [x] optional `currentBinding` sibling使 physical revision > Run domain revision时仍成功；Run-domain stale不 silent rebase；不消费 permission current 行为。
- [x] §7.1 全部通过；fresh scoped review Blocker/P1=`0/0`。
- [x] 主 Session 已同步 WO/README/roadmap并建立本地 checkpoint；`BLOCK-09-002-01` foreign source implementation前置已满足。

## 8. 失败与恢复

该 source 无 durable write，运行失败无 partial state。实现回滚只撤销四个 allowlist 文件，不清理共享工作树其他改动。

若实现必须接受 caller owner、新增/改名四码、返回 latest/current revision、要求 physical revision===Run revision、更改 `AgentRunStoreEnvelopeV1`/codec、修改 public/TaskBoard/Host/composition，立即停止并回报 `contract_review`，不写兼容层或第二事实源。

## 9. 开工顺序

1. 只读核对 `contract.md` §1.4、`AgentRunStoreEnvelopeV1`、`AGENT_RUN_STORE_CODEC` 与 Atomic `StoredEnvelope`；漂移即停。
2. 先写 focused 测试的 positive/invalid/corrupt 三个代表场景确认 runner，再扩展矩阵。
3. 先实现 port types，再实现 application factory/read；只在 allowlist 内修复。
4. 跑 §6.1，交 scoped diff 和命令结果给 fresh reviewer；不 stage/commit，不改 roadmap。

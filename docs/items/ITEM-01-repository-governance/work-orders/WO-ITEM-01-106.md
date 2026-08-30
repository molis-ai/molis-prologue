# WO-ITEM-01-106 Host extended Atomic Store 到 Session base Port 的 composition 纠偏

> revision 6 关闭 revision 5 fresh复核唯一P1：repository参数不再只检查`atomicStore`单属性，而冻结完整`Object.freeze(exact object literal)` call shape；exact property kind/name/order、零spread/accessor/method/computed key，阻断后置spread覆盖raw authority。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-106` / `CTR-ITEM-01-121` / `BEH-ITEM-01-103` |
| 设计修订 | `6` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无 |
| Design review | revision 1 `REJECT 0/2/1`；revision 2 `REJECT 0/1/1`；revision 3 `REJECT 0/1/0`；revision 4 `REJECT 0/1/0`；revision 5 `REJECT 0/1/0`；revision 6 fresh `ACCEPT 0/0/0` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/0` |
| Milestone / 风险 / 完成等级 | `Runtime Core 回归收口` / `A` / `功能可用恢复` |
| 前置 | `WO-ITEM-01-026`、`WO-ITEM-01-027`、`WO-ITEM-02-044` 均 `done/accepted` |
| 后继 | 恢复 M2/M3 mandatory observation 与 M8 release gates 的可信绿基线 |
| 迁移分类 | `全新纠偏` |

## 1. 功能与目标

当前 `main@3af81151` 上，Memory Host 已合法携带 hidden atomic-batch companion，但 public `createRuntime` 的 M2/M3 live 启动在 Session adapter attach 阶段失败，对外只见 `RUNTIME_FAILED`。完成后，带该 companion 的 Memory/Tauri Host 仍能创建 M2/M3 Runtime，Session、Operation、Event、ResultResource 与 AppData 各自只消费自己拥有的能力；AppData 后继仍能从原始 Host store 读取 batch companion。

非目标：不改 Host manifest/capability negotiation，不删除或枚举化 `ATOMIC_BATCH_STORE`，不改 atomic-batch transaction/fingerprint/inspection，不放宽Session exact decoder，不改变Operation现有method capture，不改 public export、API Report、状态机、错误码、持久化 schema或 Host command。

## 2. 必要背景与系统边界

首个坏提交已由逐提交组合测试定位为 `02cef203`。其前一提交 M2/M3 `17/17`，从该提交起稳定为 `10/17`。失败调用链：

```text
m2-runtime.createRuntime
→ lifecycle adapter stage
→ m2.session.source
→ composeItem04SessionOperationEventResourceV1
→ createAtomicSessionRepository
→ captureAtomicStore / Reflect.ownKeys
→ hidden Symbol 使 exact 三键变四键
→ RUNTIME_OPTIONS_INVALID
→ adapter-stage normalization 为 RUNTIME_FAILED
```

`WO-ITEM-02-044` 的 producer Contract要求 Memory/Tauri `atomicStore` 始终挂 non-enumerable、non-writable、non-configurable batch companion；是否广告 `storage.atomic-batch@1` 只控制调用可达性，不控制 companion 是否存在。Session repository正确以 `Reflect.ownKeys` 要求exact base Port `{get,list,commit}`，因此是当前direct failure owner。Operation repository只读取三个own methods，不枚举或拒绝extra key；它仍只应获得同一base projection，避免把batch authority交给foreign consumer并统一receiver capture。错误在composition把extended owner object原样交给base consumers，而不是producer或owner Contract错误。

## 3. 架构位置与调用链

层级为 `composition`，唯一修改点是 `packages/sdk/src/composition/item04-result-resource-application.ts`。两个 production composition factory共用一个窄投影 helper：

```text
Host atomicStore（base methods + hidden companion）
→ closed capture own enumerable data methods get/list/commit
→ 每个方法绑定原始 Host store receiver
→ Object.freeze({get,list,commit})
→ Session exact decoder / Operation method consumer
→ ResultResource prerequisite bindings

Host ITEM04_RESULT_RESOURCE_STORE_SOURCE（独立 companion）
→ ResultResource content Store（不变）

原始 Host atomicStore保持identity/descriptor不变
→ 后继AppData batch-aware composition消费hidden companion
```

## 4. 技术逻辑

投影输入必须满足 `typeof input === "object" && input !== null`；function-shaped store即使自带三个合法own methods也拒绝，null与primitive同样拒绝。三个方法都必须是own enumerable data property function；`get/list/commit`每一项分别覆盖missing、accessor、non-function、non-enumerable四类drift，任一descriptor读取异常或callable bind failure也返回invalid，由现有factory在产生repository或副作用前抛`RUNTIME_OPTIONS_INVALID`。投影只复制三项method capability，不复制enumerable/non-enumerable Symbol、额外string key、状态或数据；调用仍以原始store为receiver。投影对象冻结且own keys exact三项。

两个 factory 内原始store局部变量固定为`extendedAtomicStore`，投影必须是恰一个普通identifier declaration `const baseAtomicStore = projectBaseAtomicStore(extendedAtomicStore)`。必须在构造任何Session/Operation owner前完成。每个Session call参数exact为`Object.freeze({ runtimeIdentity, atomicStore: baseAtomicStore })`；每个Operation call参数exact为`Object.freeze({ runtimeIdentity, atomicStore: baseAtomicStore, leaseStore })`。AST property顺序固定，`runtimeIdentity`/`leaseStore`是shorthand，`atomicStore`是唯一显式PropertyAssignment且initializer由TypeChecker解析到该同scope const symbol；object literal零spread、method、accessor、computed/duplicate key，repository call零第二参数。还禁止raw store、另一投影、conditional、wrapper、shadow declaration、assignment、update或destructuring write。Session/Operation源码均不改。`composeTauriItem04ResultResourceStore(host)`继续从独立Host source构造内容Store；raw store只保持未修改，供后继AppData composition消费。

## 5. Contract

### CTR-ITEM-01-121

- **Surface：** `item04-result-resource-application.ts` 两个 production composition factory；每factory恰一个immutable projection const；Session/Operation四个repository call-site使用冻结的exact参数shape且`atomicStore`均解析到对应const symbol。public `createRuntime`、Host store与owner repository surface不变。
- **输入 / 输出：** 输入object Host store可以含enumerable或non-enumerable owner-private string/symbol key；输出给Session exact decoder与Operation method consumer的对象只含bound frozen `get/list/commit`。原始store identity/descriptor不被替换或修改；function-shaped/null/primitive根拒绝。
- **稳定错误：** 非法base method在repository与I/O前沿用 `RUNTIME_OPTIONS_INVALID` fail closed；lifecycle现有归一化不变。
- **Mock / 消费方：** 两个ITEM-04 production factory direct receiver/private-sentinel/descriptor/failure oracle + 四call-site AST data-flow authority oracle + Memory Host M2/M3 live composition + ITEM-02 atomic-batch Contract；Memory不替代Tauri安全证据。
- **版本：** `1`。public/Port/API、Host/Storage、状态机、错误码与持久化均无变化；删除companion、放宽owner decoder或丢失original receiver为breaking且超出本WO。

## 6. 行为与边界

- 安全：隐藏 batch capability不会泄漏给 Session/Operation；base consumer也不能通过 extra key获得跨 owner authority。
- 并发/幂等：N/A；只冻结方法投影，不新增写入、队列或缓存。底层 CAS、transaction 与 idempotency行为不变。
- 权限：Host capability negotiation与owner scope不变；projection不授予batch authority。

### 6.1 允许与禁止修改

允许修改：

```text
packages/sdk/src/composition/item04-result-resource-application.ts
packages/sdk/test/item-04/result-resource-production-composition.test.ts
docs/items/ITEM-01-repository-governance/README.md
docs/items/ITEM-01-repository-governance/plan.md
docs/items/ITEM-01-repository-governance/contract.md
docs/items/ITEM-01-repository-governance/behavior.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-106.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

禁止修改：`packages/sdk/src/testing/memory-host.ts`、`host/**`、`storage/**`、Session/Operation repository decoder、AppData batch adapter、`m2-runtime.ts`、`m3-runtime.ts`、public/API/package files、`crates/**`、fixtures。禁止用 spread 原样复制 extended store，禁止删除 hidden Symbol，禁止将 decoder改为“忽略额外键”。

## 7. 验收

1. 当前失败的 M2/M3 live Memory Host composition从 `10/17` 恢复 `17/17`；finite workflow与local agent均能 ready。
2. ITEM-04 direct test同时导入两个factory。receiver-sensitive raw store要求每次`get/list/commit`的`this`严格等于原对象；第一个factory经ResultResource prerequisite读取触发bound `get`，第二个factory经Session create/get与`recoveryDeps.list`触发bound `commit/get/list`。
3. 合法receiver-sensitive raw store除hidden companion外，还同时挂一个enumerable private string sentinel与一个enumerable private Symbol sentinel；两个factory仍成功且Session exact decoder不见sentinel，独立禁止spread。composition前后逐字段比较hidden companion identity与descriptor（non-enumerable/non-writable/non-configurable）及两sentinel identity；ITEM-02 atomic-batch Contract继续通过。
4. 两个factory的zero-I/O invalid矩阵明确为：`get/list/commit × {missing, accessor, non-function, non-enumerable}`，再加function-shaped store（带三合法own methods）、null/primitive store root、descriptor trap与revoked callable bind failure。全部归一为`RUNTIME_OPTIONS_INVALID`，Clock、secure content、base Store与Host I/O为0。
5. 同一测试以TypeScript Program/TypeChecker遍历两个factory body：每factory内两个repository factory各恰一次；恰一个普通identifier `const baseAtomicStore = projectBaseAtomicStore(extendedAtomicStore)` declaration，且无shadow/assignment/update/destructuring write。每个repository call恰一个参数：外层恰`Object.freeze`单参，内层恰ObjectLiteralExpression；Session property AST sequence exact=`Shorthand(runtimeIdentity), PropertyAssignment(atomicStore: baseAtomicStore)`，Operation exact追加`Shorthand(leaseStore)`。零SpreadAssignment、MethodDeclaration、Get/SetAccessor、computed/duplicate/额外key；四个atomicStore initializer symbol均解析到对应factory const。禁止substring/comment oracle；本门只证明authority routing。
6. strict typecheck、M2/M3 observation、architecture、write-owner、API、docs与 diff gates通过；public/API/Host/Storage diff为0。
7. fresh scoped A 级 implementation review为 `ACCEPT` 且 Blocker/P1=`0/0`。
8. WO、README、plan、Contract、Behavior、roadmap状态一致，形成只含 allowlist 的本地 checkpoint。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-01/m2-runtime-composition.test.ts packages/sdk/test/item-01/p0/m3-runtime-composition.test.ts packages/sdk/test/item-04/result-resource-production-composition.test.ts packages/sdk/test/item-02/atomic-batch.contract.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/verify-m2-gate.mjs
node scripts/verify-m3-gate.mjs
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

## 8. 失败与恢复

- 非法 store在 repository、Clock、secure content或Host I/O前 fail closed；现有外部错误归一化保持不变。
- Session/Operation repository仍调用相同底层 receiver；restart、replay、CAS与 recovery facts不变。
- projection不缓存store状态；shutdown/restart后由新composition重新捕获。
- 单文件composition投影可独立回滚；不得回滚 `02-044` companion或 `27-008` consumer。

## 9. 开工顺序

revision 1设计复核`REJECT 0/2/1` → revision 2 `REJECT 0/1/1` → revision 3 `REJECT 0/1/0` → revision 4 `REJECT 0/1/0` → revision 5 `REJECT 0/1/0` → revision 6 fresh `ACCEPT 0/0/0` → 实现projection与direct/AST tests → gates → fresh A 级实现复核 `ACCEPT 0/0/0` → `ready/done/accepted`。focused四文件`33/33`，strict typecheck、architecture、write-owner、API baseline、docs与diff均通过；M2/M3 composition rows恢复全绿。全仓`verify-m2-gate` / `verify-m3-gate`仍仅由已独立定位且不在本WO allowlist的RC tarball/clean-consumer链阻断，交给后继RC纠偏，不削弱本切片验收。若需改变public/Port/Host companion或owner decoder，停止并回到设计。

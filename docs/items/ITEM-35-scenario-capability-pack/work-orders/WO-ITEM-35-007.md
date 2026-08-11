# WO-ITEM-35-007 技术任务书

> 本文件是这个 Work Order 的唯一开工入口。Production schema、ports、lifecycle reducer 与 official vectors 尚未实现，当前只冻结 TestKit / conformance 设计，不能开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-35` / `ACT-ITEM-35-007` |
| 主题 | Scenario Pack TestKit、Runtime parity 与 adversarial conformance |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 | `P1`（`SCEN-05` P0 security gate） |

## 当前结论

当前仓库不存在 `packages/sdk/src/scenario-pack/**`、`packages/sdk/test/item-35/**` 或 ITEM-35 fixture。WO-001～006 均为 `incomplete / blocked`，因此不存在可复用的 production validator、canonicalizer、lifecycle reducer、query projector 或 owner receipt。此时写 TestKit 只能复制一套假状态机，自证 parity，并可能虚构 Host / Policy / durable store 保证。

**解除阻塞的精确条件：** WO-001～006 完成并冻结 production entrypoints；ITEM-35 Contract 冻结 TestKit input/output、closed fault outcomes、clock/idempotency/CAS/crash-cut 语义和 public version；各 delegate owner 冻结可脚本化的 receipt/error 闭集；测试负责人冻结逐行 case / mutant 数量、fixture bytes 与每个 oracle 的独立事实来源。全部条件满足后，先记录下列候选文件的 exact preimage，再将页首改为 `ready / ready`。

## 1. 功能与目标

交付一个纯测试向的 `createScenarioPackTestKit` 与两组 contract tests，让 App / adapter 作者不需要真实 Provider、Host 或 OS 即可验证 pack manifest、inspect/prepare、lifecycle、query/explain 的合同，同时证明 Runtime 与 Mock 使用同一套 production 纯逻辑。

用户结果是：第三方场景包和未来 adapter 可以在 CI 中稳定发现 schema 漂移、分角色 Skill 串套、Plan 越权、半安装、unknown outcome、CAS 竞争、redaction 与 public projection 问题；测试成功不被误表述为真实 Host 安全、真实持久化或外部副作用成功。

本任务不实现 production schema / state machine，不创建真实 Character / Skill / Memory / Tool，不访问文件、网络、secret 或 Host，不新增 package export，也不修改 official sample bytes。

## 2. 必要背景与系统边界

### 2.1 当前 source audit

| 路径 / surface | 当前事实 | 本任务裁决 |
|---|---|---|
| `packages/sdk/src/scenario-pack/**` | 不存在 | 无 production seam 可复用，保持 blocked |
| `packages/sdk/test/item-35/**` | 不存在 | 不创建占位 test 来伪造完成度 |
| `packages/sdk/test/fixtures/item-35/**` | 不存在 | scenario rows / mutants 尚未冻结 |
| ITEM-35 WO-001～006 | 全部 `incomplete / blocked` | 不能复制候选算法到 TestKit |
| `@prologue/sdk/scenario-pack` | 当前 export truth 不存在 | public activation 归 WO-008 + ITEM-01 owner cut |

### 2.2 不可跨越的边界

- TestKit 只装配 production application service、validator、canonicalizer、reducer 与 projector；不得复制或 fork 这些算法。
- Scripted ports 只返回 Contract 已冻结的 closed outcomes；不得接 callback、raw handler、dynamic import、`eval`、`new Function`、filesystem path 或 repository handle。
- Mock 不拥有 Host、Policy、Approval、OS sandbox、secret、network 或 durable crash recovery；对应结果只能标记 `simulated`，不能标记真实安全保证。
- Hard deny、system-tooling、Effect → Policy / Approval → Host、单写 owner 与 frozen Run 都是 production 不变量；TestKit 不提供 bypass flag。
- Fault row 必须是 bounded inert data；错误只含 stable code、safe refs / digest / counts，不含 body、secret、absolute path、stack 或 raw foreign payload。
- TestKit 的 memory store 只用于同进程 deterministic reducer replay；不得冒充 ITEM-06 durable store 或跨进程事实。

## 3. 架构位置与调用链

```text
Test / adapter conformance author
  → createScenarioPackTestKit(closed configuration)
  → production ScenarioPack application service
       → production manifest validator + canonical fingerprint
       → scripted Source / Truth / Delegate / PackStore ports
       → production lifecycle reducer + query/explain projector
  → bounded operation receipt + deterministic call trace
  → independent row oracle / mutant oracle
```

### 3.1 owner 与真实消费者

| 责任 | 唯一 owner | 本任务如何消费 |
|---|---|---|
| Manifest codec / canonical fingerprint | WO-001 | 直接调用，不复制常量或 canonicalization |
| Source / truth / delegate ports | WO-002 | 提供 closed scripted adapter |
| Inspect / prepare | WO-003 | 跑零 execution / bounded diff parity |
| Lifecycle / journal / reconcile | WO-004 | 跑同一 reducer、CAS 与 crash-cut replay |
| Query / explain projector | WO-005 | 跑 redaction、bounds 与 determinism parity |
| Official coding / research vectors | WO-006 | 作为普通 pack 输入，不走 official 特权路径 |
| Public testing export | WO-008 + ITEM-01 | 本任务只提供 module；不改 export map |
| Consumers | SDK adapter author、App CI、Prologue 自身 contract tests | 只依赖 public TestKit surface 或同包 public test entrypoint |

## 4. 技术逻辑

### 4.1 Closed TestKit protocol

解锁前必须把下列候选协议收敛为 exact DTO；这里冻结语义，不授权实现：

```ts
type ScenarioPackScriptedOutcomeV1 =
  | { readonly kind: "success"; readonly receiptRef: string }
  | { readonly kind: "known_failure"; readonly code: string }
  | { readonly kind: "unknown"; readonly operationRef: string }
  | { readonly kind: "conflict"; readonly actualRevision: string }
  | { readonly kind: "cancelled" }
  | { readonly kind: "timeout" }
  | { readonly kind: "crash_cut"; readonly cut: "before_dispatch" | "after_dispatch_before_record" | "after_record_before_pack_cas" };

interface ScenarioPackTestKitV1 {
  readonly apiVersion: 1;
  loadScenario(row: Readonly<ScenarioPackScenarioRowV1>): void;
  run(command: Readonly<ScenarioPackTestCommandV1>): Promise<Readonly<ScenarioPackTestObservationV1>>;
  restart(): ScenarioPackTestKitV1;
  snapshotTrace(): readonly Readonly<ScenarioPackSafeTraceRowV1>[];
}
```

`ScenarioPackScenarioRowV1`、command、observation、trace 的完整字段、bounds 与 grammar 仍是 blocker；不得用 `Record<string, unknown>` 补洞。`loadScenario` 只装载 inert row，不接受 function。每次 command 只消费明确的下一条 outcome，缺行、余行、乱序或非法枚举均 fail closed。

### 4.2 执行顺序

1. 先对 scenario row 做独立 schema / bound 校验；不消费 production command。
2. 用 row 建立 fresh scripted ports 与 deterministic clock / id sequence；禁止环境时间、随机数或 shared singleton。
3. 调用 production facade/use-case；逐次 delegate call 必须消费一条 exact scripted outcome。
4. 记录 bounded safe trace：operation kind、owner kind、exact safe ref、ordinal、outcome kind；不记录 request body或foreign payload。
5. 对结果跑 independent oracle：基于 Contract 表与输入 row 推导，不调用待测 projector 生成 expected。
6. `restart()` 只能从已冻结的 simulated store/journal bytes 重建 fresh service；module cache / in-memory object 不得成为恢复事实。
7. 每个 case 结束必须证明 scripted outcomes 全部消费、无 unexpected call、无未清理 timer / process / filesystem side effect。

### 4.3 Conformance rows

必须逐行覆盖：最小 content-only；完整 Fleet + per-role Skill Set；Plan planner/builder；app-defined packId；official coding/research；requires unavailable；hard-boundary violation；prepare stale/expired；known partial；unknown dispatch；disable/uninstall shared refs；frozen Run；query redaction/bounds；Mock restart；concurrent same-key与different-key commands。

每行固定 manifest/command/outcomes/expected state/expected trace/expected safe error。不能用 parameter name 代替真实 row 消费；测试须断言每行唯一 sentinel 出现在对应 trace / projection 中。

### 4.4 Mutant 与 oracle 独立性

最少为以下语义各设一处 source mutation，并由不是 production 常量复制品的 oracle 杀死：

- 接受 unknown manifest field；忽略 `+1` bound；canonical key order / digest 漂移；
- Fleet role 重复、Skill 从 A 泄漏到 B、plannerRole 不在 Fleet；
- 允许关闭 hard deny / system-tooling，或允许 Plan 未批准写副作用；
- prepare 期间发生 activate；known partial 被写成 enabled；unknown 自动重放；
- disable 删除共享 foreign entity；uninstall 改写 frozen Run；
- CAS 退化成 last-writer-wins；same idempotency key 不同 input 被当成功；
- explain 回传 secret/path/body/stack；Mock 使用另一套 validator/reducer；
- restart 依赖旧进程对象或 module cache。

Mutant runner 只能改受测 source 的临时副本；不得修改 tracked source、豁免 architecture rule 或把 expected 常量同步改坏。

## 5. Contract

### 5.1 目标合同

实现必须满足 `CTR-ITEM-35-007`，并逐项消费 `CTR-ITEM-35-001`、`CTR-ITEM-35-002-P`、`CTR-ITEM-35-002`～`005`、`CTR-ITEM-35-006-SAMPLE` 与 `BEH-ITEM-35-001`～`014`。TestKit version 独立于 manifest `schemaVersion`；breaking test protocol 变化必须 major，新 optional outcome / trace row 必须 minor。

Public error 只允许 production error 闭集与一个 TestKit input error（名称仍需 Contract 冻结）。Missing / extra / out-of-order outcome 必须在调用 production 前或 exact call boundary 失败，且 trace bounded / redacted。

### 5.2 候选 write allowlist（当前不授权）

当前 allowlist 为 **空集**。解除 blocker 并记录 exact preimage 后，候选范围仅为：

```text
packages/sdk/src/scenario-pack/testing/test-kit.ts
packages/sdk/test/item-35/test-kit-conformance.test.ts
packages/sdk/test/item-35/adversarial.test.ts
packages/sdk/test/fixtures/item-35/scenarios-v1.ts
```

若任一文件在 ready preflight 前已存在，必须完整复读、记录 SHA-256 与 owner，不能覆盖；不存在则 preimage 明确记为 `ABSENT`。任何额外文件先修 WO，不得临场扩 scope。

### 5.3 denylist

- `packages/sdk/src/scenario-pack/**` 中除上列 TestKit 文件外的 production source；
- `packages/sdk/package.json`、root/public entrypoint、API report、generated export truth（归 ITEM-01 / WO-008）；
- ITEM-01/06/09/11/12/18/19/20/22/34 source、tests、fixtures 与 docs；
- Host、Policy、Approval、Effect、secret、OS sandbox、repository implementation；
- product requirements / architecture / roadmap、其他 Item、lockfile、`node_modules`。

## 6. 行为与边界

| 类别 | 场景 | 必须行为 |
|---|---|---|
| 正向 | content-only 与完整 Fleet/Plan rows | production 与 TestKit observation / state / safe trace一致 |
| 负向 | malformed/unknown/extra outcome、hard-boundary、cross-role leak | fail closed；production mutation / Host call 为 0 |
| 边界 | manifest bytes、members、skills、trace rows、error fields 在 max / `+1` | max成功；`+1`按冻结 code 拒绝，无 unbounded allocation |
| 恢复 | 三个 crash cut 后 fresh TestKit restart | before dispatch可安全重试；unknown只reconcile；recorded receipt不双调用 |
| 并发 | same key same input、same key different input、two revisions | replay同receipt；mismatch/conflict稳定；绝不 last-writer-wins |
| 安全 | secret/path/body/stack canary；Mock无Host | public observation / trace 命中0；capability claim保持simulated |
| determinism | input/property/outcome construction order置换 | canonical bytes、state、receipt与trace相同 |
| cleanup | timeout/cancel/crash/malformed后结束 | 无 timer、child、temp path、shared singleton 或未消费 outcome |

## 7. 验收

### 7.1 验收矩阵

- `CASE-001`：content-only、full Fleet/Plan、app-defined packId、official pair逐行真实驱动。
- `CASE-002`：每个 owner outcome kind与missing/extra/out-of-order/invalid enum协议。
- `CASE-003`：hard boundary、Plan gate、role isolation与no-second-owner mutants。
- `CASE-004`：known partial / unknown / cancel / timeout / 三个 crash cut + fresh restart。
- `CASE-005`：same-key / different-key、CAS、shared ref disable/uninstall、frozen Run。
- `CASE-006`：bounds exact / `+1`、redaction canary、input permutation determinism。
- `CASE-007`：所有 mutants逐一失败；恢复原 source 后全 focused suite 再绿。

### 7.2 当前可运行的设计校验

```sh
node scripts/check-docs.mjs
node scripts/check-architecture.mjs --verify-only
node scripts/check-architecture.mjs --verify-only --json
```

### 7.3 解锁后必跑的直接 argv

```sh
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-35/test-kit-conformance.test.ts packages/sdk/test/item-35/adversarial.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --types node,vitest --skipLibCheck false packages/sdk/src/scenario-pack/testing/test-kit.ts packages/sdk/test/item-35/test-kit-conformance.test.ts packages/sdk/test/item-35/adversarial.test.ts packages/sdk/test/fixtures/item-35/scenarios-v1.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-35
node scripts/check-architecture.mjs --verify-only
node scripts/check-architecture.mjs --verify-only --json
node scripts/check-docs.mjs
```

上述 target 路径当前不存在，不能把“命令因 missing file 失败”误报为 candidate failure。Ready revision 必须把 exact case / mutant counts、preimage SHA、focused output 与 strict output写回本 WO。

### 7.4 Definition of Done

- [ ] WO-001～006 与所有 delegate receipt/error contracts 已完成，TestKit DTO / bounds / version 已冻结。
- [ ] TestKit 只装配 production 纯逻辑；AST / import oracle 证明无复制 state machine、Host、dynamic code 或 deep owner import。
- [ ] closed protocol、逐行 sentinel、mutant independence、fresh restart、CAS 与 cleanup 全通过。
- [ ] Runtime / Mock parity 不夸大真实 Host、Policy、durability 或业务正确性。
- [ ] 向 WO-008 handoff exact public TestKit exports、API compatibility与packed consumer rows。

## 8. 失败与恢复

- 任一 production seam或owner outcome仍未冻结：保持 blocked，不用 test-only reducer补齐。
- TestKit command失败不吞 scripted port failure；只返回production stable error与safe trace，foreign payload不透传。
- Unknown dispatch后不得自动重放；restart后走 WO-004 同一 reconcile逻辑。
- Parent cleanup / absence proof失败必须使case失败，不能在`finally`吞掉。
- 若测试必须调用真实Host/网络/secret才可证明，应拆到对应owner smoke；TestKit只保留可诚实模拟的Contract行为。
- 若 mutant 只能由复制production常量的expected杀死，oracle无效，先重设独立fixture事实再实现。

## 9. 开工顺序

1. 完成 WO-001～006，并由各owner提供current Contract revision与通过的直接命令。
2. 冻结 TestKit DTO、fault row、bounds、version、case / mutant closed matrix与所有候选文件preimage。
3. Item设计评审确认无第二state machine / Host claim，再把本 WO 改为 `ready / ready`。
4. 先写independent rows / mutants，再实现最薄scripted adapters与production service装配；按§7运行。
5. 复核zero drift、redaction、cleanup与architecture；将exact public handoff交给WO-008，package/export修改仍由ITEM-01处理。

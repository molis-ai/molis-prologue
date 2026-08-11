# WO-ITEM-33-007 Pure-reducer TestKit / conformance / adversarial suite

> 本文件是 `ACT-ITEM-33-007` 的唯一技术任务书。TestKit 只复用 production pure reducers；它不模拟 application、Provider、Host、Store、Clock、CAS 或真实经济性。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-33` / `ACT-ITEM-33-007` |
| 主题 | pure-reducer TestKit、closed fixtures、mutation / source conformance |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P1` / after `ACT-ITEM-33-001`～`006` |
| Requirement | `M-11` testable、capability-honest prompt-cache semantics |
| 前置 WO | `WO-ITEM-33-001`～`006` 均为 `done`，且 external owner current seams与direct commands可复核 |

## 当前结论

**不可开始实现。** Current repository 尚无 ITEM-33 reducers，ITEM-03/04/06/11/12 也没有本 Contract 要求的 done owner source seams。现在写 TestKit 会复制尚不存在的算法，或把假 Store / Clock / Provider 固化为 runtime 能力。

| Blocker | Owner | Exact unlock |
|---|---|---|
| CTR-001 source / focused tests 不存在 | WO-001 | owner WO `done`；current named exports、source、fixtures 与 focused commands green |
| CTR-002 source / focused tests 不存在 | WO-002 | owner WO `done`；current named exports、source、fixtures 与 focused commands green |
| CTR-003 source / focused tests 不存在 | WO-003 | owner WO `done`；current named exports、source、fixtures 与 focused commands green |
| CTR-004 source / focused tests 不存在 | WO-004 | owner WO `done`；current named exports、source、fixtures 与 focused commands green |
| Provider conformance 未闭合 | WO-005 | test-only WO `done`；declared adapter-family matrix在current source上green |
| Application conformance 未闭合 | WO-006 | test-only WO `done`；settlement schedules在current source上green |
| Attachment receipt/use-lease owner shape 不存在 | ITEM-06 `WO-006` | owner WO `done`；唯一process-local registry的full-descriptor resolve、receipt/use lease与detach/restart facts可逐字段复核 |
| Invocation/capability、prefix、observation owner shapes 不存在 | ITEM-03 | owner WO `done`；消费ITEM-06 proof的Attempt-bound projection、descriptor application/retention/base-token facts、closed observation与serialized-prefix receipt可逐字段复核 |
| Context facts owner shape 不存在 | ITEM-11 | owner WO `done`；Operation-scoped facts source/tests green |
| Application/retention authorization owner shape 不存在 | ITEM-12 | owner WO `done`；explicit-only与selected profile semantics/duration/refresh receipt source/tests green |
| Terminal settle owner shape 不存在 | ITEM-04 | owner WO `done`；atomic usage-ref bind seam与crash/response-loss tests green |
| Case / mutant / import checks 未闭合 | ITEM-33 maintainer | 上述sources完成后，确认closed row/mutant IDs、allowed static import graph、BEH mapping与direct argv |

闭合前，**current implementation write allowlist = `∅`**。

## 1. 功能与目标

本 WO 在 production reducers 完成后交付三件事：

1. `createPromptCacheReducerTestKit`：只把 CTR-001～004 的 validators、canonicalizers、control、usage、projection 与 invalidation pure functions 组成一个窄的 test surface；
2. conformance suite：每一 closed literal row 直接驱动 production function，并将 exact value、canonical bytes、digest、error 与 immutability projection 和 independent oracle 比较；
3. adversarial / source suite：覆盖 hostile JavaScript values、bounds、aliasing、mutation、unknown-version、forbidden imports 与 semantic mutants。

用户结果：App或SDK测试无需Provider key、网络和计费账户，就能可靠验证disabled / best_effort / required、four not-applied reasons、invocation/Attempt-proof vs semantic drift、explicit-only application、retention duration/refresh、base-token relations、unknown/reported-zero与independent public-safe projection；测试通过不会被误读成真实Provider hit、费用、TTL、privacy、Host security或process crash guarantee。

非目标：application orchestration、Provider raw parsing、native control、UsageReceipt writing、terminal settlement、second lifecycle、real network smoke、benchmark、public subpath、package/API Report 写入、独立结果目录或签名链。

## 2. 必要背景与系统边界

- CTR-001～004 都是 pure deterministic functions；TestKit 必须通过 normal static imports 调用同一实现，不能复制 canonicalizer、digest grammar、cause rank 或 projector。
- Default preference 是 disabled。TestKit 不替调用方补 capability、owner receipt、observation、timestamp 或 fingerprint。
- All four control dispositions与observation是独立轴：三个opt-in dispositions在closed absent observation时仍产生typed-unknown public projection，best-effort-not-applied保留reason；`not_requested`无actual observation时public field omitted。
- Safe cache projection接入canonical base proposal属于ITEM-03 future collision-free M-11 UsageReceipt additive WO；append/orphan visibility/ref-bind crash / response-loss / same-key replay仍属于ITEM-03 WO-013 / ITEM-04 owner pipeline，由WO006使用owner TestKit和真实current sources验证；additive不得改变WO-013 P0 completion，本WO不新建fake repository、settlement capability或transaction callback。
- Fixture expected values 必须是 literal，或由功能更窄、实现独立的 minimal oracle 得到。禁止用 production serializer / reducer 生成 expected 再回测自身。

## 3. 架构位置与调用链

```text
closed literal scenario row
  → independent fixture-shape / expected oracle
  → createPromptCacheReducerTestKit()
       → CTR-001 validators / canonicalizers
       → CTR-002 preference / required-control reducers
       → CTR-003 usage normalizer / public projector
       → CTR-004 pure invalidation classifier
  → copied + frozen result / safe error
  ↔ literal expected bytes / value / digest / cause order

current conditional source files
  → TypeScript AST import/export oracle
  → forbidden owner / dynamic-code / I/O scan
  → allowlist and current named-export comparison
```

| 模块 | 唯一责任 | 明确不做 |
|---|---|---|
| `reducer-test-kit.ts` | 静态组合 production pure exports；返回 fresh copied/frozen results | state、call log、reset、Store、Clock、CAS、Host、Provider、callbacks |
| `conformance.test.ts` | literal rows、BEH/CTR mapping、independent expected oracle、mutants | 从 SUT 生成 expected、调用网络、修改 fixtures |
| `adversarial.test.ts` | hostile JS、bounds、mutation、AST/import/export/source checks | substring-only semantic proof、test-only production branches |
| `conformance-v1.ts` | closed immutable rows、mutant IDs、expected values | raw Provider frame、secret、absolute path、mutable global state |

## 4. 技术逻辑

### 4.1 Exact target surface

```ts
export interface PromptCacheReducerTestKitV1 {
  readonly classifyPreference: typeof classifyPromptCachePreference;
  readonly resolveControl: typeof resolvePromptCacheControl;
  readonly normalizeUsage: typeof normalizePromptCacheUsage;
  readonly projectUsage: typeof projectPromptCacheUsage;
  readonly classifyInvalidation: typeof classifyPromptCacheInvalidation;
}

export declare function createPromptCacheReducerTestKit():
  Readonly<PromptCacheReducerTestKitV1>;
```

The factory 接受零参数，返回 fresh deep-frozen wrapper。Methods 保持 production input / output / stable error，不捕获或改写错误，不存储 previous row，不提供 default capability 或 clock。Exact named exports与module paths在WO001～004 source完成后直接通过AST/import assertions核对；任何新增method都需先改CTR-007。

### 4.2 Closed row protocol

每个 row 必须包含且只包含：

```ts
interface PromptCacheConformanceRowV1 {
  readonly schemaVersion: 1;
  readonly rowId: string;
  readonly contractId: "CTR-ITEM-33-001" | "CTR-ITEM-33-002" | "CTR-ITEM-33-003" | "CTR-ITEM-33-004";
  readonly behaviorIds: readonly string[];
  readonly operation: "validate" | "classify_preference" | "resolve_control" | "normalize_usage" | "project_usage" | "classify_invalidation";
  readonly input: unknown;
  readonly expected: Readonly<{ kind: "value"; value: unknown }> | Readonly<{ kind: "error"; code: string; safeContext: unknown }>;
  readonly mutationId: string | null;
}
```

转 `ready` 前将 `unknown` fixture storage 收窄为 operation-specific closed discriminated union，并确认primitive-only `rowId` grammar、array/string/byte limits与exact key sets。Test runner先用independent fixture validator拒绝extra/missing/accessor/symbol/cycle/Proxy，再调用SUT；fixture-invalid是test assertion failure，不制造public runtime result。

### 4.3 Fixture families 与 independent oracle

| Family | Literal input truth | Exact oracle |
|---|---|---|
| Domain | every schema、canonical value、invocation/application/base-token/retention exact/+1 bound | independent key order/NFC/number/UTF-8 bytes + digest literal；copy/freeze |
| Control | disabled、best-effort/required、four reasons、two capability axes、dual Policy、invocation+Attempt proof/semantic fingerprint、explicit-only one breakpoint、stale | exact disposition/owner error、binding fields、zero downstream assumptions |
| Usage | all four dispositions × present/absent × invocation relation、reported zero、partial unknown | exact internal union/independent public projection；reason preserved；no fake observation digest；base sentinel unchanged |
| Invalidation | exact-predecessor relation + previous/current stable semantic fingerprints + different-Attempt integration bindings | reject missing/foreign/nonlinked/caller relation；exact current/stale、same semantic current but old control rejected、fixed rank/dedupe/digest；no I/O/state |
| Source | conditional allowlist static import graph/named exports | TypeScript AST nodes + exact path/symbol sets；no dynamic dependency positions |

All expected bytes/results are literal or independently computed with a minimal implementation that does not import ITEM-33 production modules. A fixture-source mutation must change the independent expectation or fail row validation; it must never silently update both SUT and expected.

### 4.4 Mutation matrix

转 `ready` 时为以下 classes 分配 stable IDs，并逐个证明至少一个 row kills it：

- unknown metric → zero、missing observation → fake digest、not_requested absent → fabricated public record、not_requested carries controlDigest；
- default-on、disabled reads capability/Policy/Context/prefix、best-effort removed/silently disabled/reason dropped、required unsupported silently disables、required failure auto-failover；
- control axis inferred from observation、observation treated as required precondition、automatic/combined冒充explicit-only、two breakpoints、caller index/fingerprint/timestamp；
- wrong Attempt/invocation/attachment receipt/use-lease/descriptor/adapter version allowed、absent from control without proof、semantic current bypasses proof、Attempt/ref/receipt/runtime invocation/attachment identity causes semantic stale、cause rank changed/duplicate cause retained；
- exact predecessor missing/foreign/nonlinked/caller-constructed仍进入compare、no-link伪current、latest/session-wide picker；
- retention semantics/duration/refresh swap、stream delta counted twice、inclusive double-add、disjoint undercount/overflow、ITEM33 changes base、cache subfield error fails valid base result；
- internal invocation/use-lease/ref/version/digest leaks public/durable projection、safe error leaks raw/path/stack、output aliases input or is mutable；
- ledger/Clock/CAS/persistent lease/explicit-clear/remote-delete introduced、fake `provider-attachment` ref、fake settlement capability、warm request introduced、post-dispatch cache settlement error/control-stripping retry introduced。

Mutant implementation可在test-owned closed function table中注入，不能patch production source、rewrite module cache、使用dynamic import、eval或custom loader。AST/import assertions独立检查current conditional files的owner边界。

### 4.5 AST / import / source-conformance

用 installed TypeScript API 解析 conditional implementation allowlist，至少验证：

- TestKit imports 恰来自 CTR-001～004 owner modules，dependency specifiers 和 imported symbols 均为 static string literals；
- 无 `ImportKeyword`、nonliteral dependency position、`require` / `createRequire`、`eval` / `new Function`、`vm`、Worker、custom loader；
- 无 `node:fs`、network、Host、credential、storage/repository、Clock、CAS/lease、Provider adapter、package-private deep import；
- 无 `Date.now`、`Math.random`、timer/sleep、environment override、mutable singleton、test-only production branch；
- production named exports、fixture row IDs、mutant IDs与BEH map exact-set相等；actual Git diff只含conditional allowlist，不读取frozen source table。

AST oracle 证明 source shape；literal rows 证明行为。任一项不能替代另一项。

## 5. Contract

### `CTR-ITEM-33-007`

- **Surface：** internal test-only `createPromptCacheReducerTestKit()` 与 closed scenario types；是否未来公开由 ITEM-03/01 独立 public amendment 决定。
- **输入 / 输出：** factory 无输入；methods 完全沿用 CTR-001～004 exact inputs/outputs，返回 fresh copied/frozen values；无 hidden defaults、state 或 call history。
- **Stable errors：** production internal reducer results原样返回；invalid runtime value=`PROMPT_CACHE_INPUT_INVALID`。Public conformance另断言owner mapping仅为`MODEL_INPUT_INVALID`、`CAPABILITY_UNAVAILABLE`、`MODEL_OPTION_UNSUPPORTED`或ITEM-12 accepted code；fixture exhaustion/schema mismatch是test assertion，不新增public error。
- **Port / Mock：** 无 Port；Mock 只是 production pure reducers 的 wrapper，默认 disabled，不能声称 Provider、Host、retention、cost、TTL、privacy 或 crash guarantees。
- **真实消费者：** ITEM-33 focused/conformance tests、WO008 clean consumer compile/behavior test，以及 future App unit tests；runtime production 不依赖本 TestKit。
- **Version：** follows ITEM-33 contract major；改变 default、method semantics、fixture closed grammar 或 parity projection 是 breaking；新增 closed row 可 additive test revision。

## 6. 行为与边界

### Conditional implementation allowlist

- `packages/sdk/src/prompt-cache/testing/reducer-test-kit.ts`
- `packages/sdk/test/item-33/conformance.test.ts`
- `packages/sdk/test/item-33/adversarial.test.ts`
- `packages/sdk/test/item-33/fixtures/conformance-v1.ts`

### Denylist

- WO001～006 source/tests/fixtures、ITEM-01/03/04/11/12/24 source/docs；
- Provider adapter/raw parser/native request、application service、repository/Store/Clock/CAS/lease/Host/network/credential；
- package exports、API Report、package/lock/config、governance scripts、other Item、`node_modules/**`；
- duplicated production reducer/canonicalizer/projector、generic callback transaction、unsafe cast、mutable global；
- real recording/key/endpoint、benchmark/savings claim、generated result/proof directory。

Coverage inventory 必须 exact-map `BEH-ITEM-33-001`～`044`。Pure rows 直接覆盖各 reducer 可观察语义；WO005/006-owned Provider/application/crash behaviors 由本 suite 运行其 current tests 并引用 exact test name，不能在 TestKit 中伪造第二实现。

## 7. 验收

转 `ready` 前，本 WO 必须确认top-level test names、closed fixture families/IDs、mutant IDs、allowed static import graph、named exports与BEH map；actual Git diff/tests/CI证明范围与行为。

| 类别 | 必验矩阵 |
|---|---|
| 正向 | disabled / best_effort / required；four not-applied reasons；two capability axes；explicit-only application；retention duration/refresh；dual Policy；present/absent invocation-bound observation；both base-token relations；reported zero/unknown；all semantic stale causes；Runtime direct call / TestKit exact parity |
| 负向 | every internal/public owner mapping、wrong invocation/proof/relation/version、missing/foreign/nonlinked exact predecessor、automatic mode applied、required zero dispatch、base hard deny cannot degrade、cache diagnostic preserves valid base sentinel、all mutants killed |
| 边界 | every scalar/string/array/byte/count exact/+1；NFC/noncanonical number/negative zero；empty/max cause list；unknown ≠ zero |
| 恢复 | fresh factory has no prior-row state；repeated same input byte-identical；WO006 append/orphan/ref-bind crash rows remain green without TestKit repository |
| 并发 | parallel independent factory calls do not alias；input mutation cannot race output；same semantic/different Attempt current but controls isolated；cause ordering independent of scheduling；no shared mutable state |
| 安全 | Proxy/accessor/symbol/cycle、copy/freeze/redaction、AST/import deny、no raw/path/secret/invocation/use-lease/internal digest、no `provider-attachment` kind、public aliases不索引Provider union、no real capability claim |

Blocked 阶段 target files 不存在，下列 commands 只作为转 `ready` 后 direct argv；不得记录为 current pass：

```text
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-33/domain.test.ts packages/sdk/test/item-33/control.test.ts packages/sdk/test/item-33/usage.test.ts packages/sdk/test/item-33/invalidation.test.ts packages/sdk/test/item-33/provider-integration.test.ts packages/sdk/test/item-33/application.test.ts packages/sdk/test/item-33/conformance.test.ts packages/sdk/test/item-33/adversarial.test.ts
```

```text
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --skipLibCheck false packages/sdk/src/prompt-cache/testing/reducer-test-kit.ts packages/sdk/test/item-33/conformance.test.ts packages/sdk/test/item-33/adversarial.test.ts packages/sdk/test/item-33/fixtures/conformance-v1.ts
```

```text
node scripts/check-architecture.mjs --verify-only
node scripts/check-architecture.mjs --verify-only --json
node scripts/check-docs.mjs
```

## 8. 失败与恢复

- Fixture/TestKit failure 使 test fail；不生成 runtime receipt、public error、success file 或持久化结果。
- Timeout、signal、nonzero、malformed test child output 不可吞；test-owned OS temp 由同一 test cleanup，absence proof 失败也必须使 test fail。
- A TestKit call has no durable partial state。Crash/restart 只需新 process / fresh factory 完整重算；不能用 reset 模拟 storage recovery。
- Runtime/TestKit divergence、mutant存活、BEH unmapped、import/owner-boundary drift、unknown export或unrelated diff均阻断完成；不得追着candidate改expected。
- Rollback 只移除本 WO 四个 conditional files；production CTR-001～004 与 upstream owner files 保持不动。
- Global docs check 若因其他 Item 同时变化失败，记录 exact external path/error；ITEM-33 local structure、links、fences、whitespace 仍需独立 green。

## 9. 开工顺序

1. Confirm WO001～006和ITEM-03/04/06/11/12 owner WOs are `done`；完整复读current source/test/fixtures并运行owner direct commands。
2. 核对four-file allowlist、exact exports/import graph、fixture/mutant IDs、BEH map、bounds与direct argv；独立review后才可改为`ready / ready`。
3. 实现 TestKit / fixtures / conformance / adversarial tests；逐 mutant、逐 AST deny、逐 focused/strict/architecture/docs command 运行。
4. **DoD：** CTR-007六要素闭合；all 44 BEH有current executable mapping；pure parity、closed fixtures、mutation/AST-import/security/concurrency gates green；actual Git diff仅含allowlist；无真实能力claim。
5. **Handoff to WO008：** named exports、closed preference/usage rows与实际green commands；不修改public/package/API files，不把internal TestKit承诺为public export。

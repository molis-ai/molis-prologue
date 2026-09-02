# WO-ITEM-11-001-E ContextPack prepared builder core（pre-counted；无 Port / I/O / persist）

> 本页是 ACT-ITEM-11-001 的下一份 JIT 切片。它只把已经授权、已经计数的 metadata candidate 组装成确定性 prepared pack；不是最终 `ContextPackSnapshot`，不读取 source body，不调用 TokenizerPort，不写 Session，也不把父 `WO-ITEM-11-001` 或 `WO-ITEM-11-009` 标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-11` / `ACT-ITEM-11-001` 切片 `11-001-E` / `CTR-ITEM-11-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | `ACCEPT`；fresh review Blocker/P1/P2=`0/0/0`；focused `60/60`、isolated strict TypeScript、architecture、scoped diff均通过 |
| 优先级 / Milestone | `P0` / `M4` |
| 已完成前置 | `WO-ITEM-11-001-A/B/C/D` 均 `done/accepted` |
| 可观察交付 | `buildPreparedContextPackV1`：closed candidates + budget → frozen ordered entries、omissions、total 与两枚确定性 fingerprint，或稳定错误 |
| 迁移分类 | `借鉴`；参考 Adeptify `client-core/ts/ai/context-pack/{owner,validation}.ts` 的 immutable manifest / replay fingerprint 思路；vendor copy=`0` |

## 0. 复杂度必要性审查与 Blockers

### 当前必须

- 复用 accepted reducer 与 classification / provenance / TokenCountResult validators，把目前五个孤立 Domain 能力接成一个真实 builder core。
- 对 candidate、ExactRef、token count、fingerprint 与输出关系给出一个闭合算法；否则后继只能再次复制校验或从最终 snapshot 反推字段。
- 保持纯计算。当前没有稳定的 source discovery、最终 canonical model message / Tool definition 类型或 Session pack persistence Contract，加入 I/O 只会猜 foreign owner。

### 可以延后

- ITEM-13 source/path discovery 与 Policy fresh check、ResultResource body read。
- `TokenizerPort.count`、final canonical messages / frozen Tool definitions 与 `TokenCountReceipt`。
- rule / ignore / `system-tooling` producer、Session CAS、idempotent persisted receipt、final `ContextPackSnapshot` ref、public facade 与 composition。

### 应当删除

- 本切片里的 AtomicStore、第二 idempotency ledger、Clock、source-reader callback、repository/outbox、第二套 packing reducer或 provisional public API。
- 任何把 prepared fingerprint 冒充最终 `packFingerprint`，或把 structural ExactRef 校验冒充 owner / Policy / revision freshness 的机制。

| blocker / dependency | 本切片判断 |
|---|---|
| ITEM-04 CTR-002、ITEM-13 CTR-002/003 | 已 accepted；本切片不持久化、不读 path，因此不是前置 |
| ITEM-08 CTR-005 | budget rule 已稳定；本切片直接复用 ITEM-11 accepted budget reducer，不导入 ITEM-08 |
| ITEM-08 CTR-006 | 父 loop driver 仍 `incomplete/blocked`；保持 out of scope |
| ITEM-03 CTR-003/004 | receipt / resolved input 已 accepted；但 ITEM-11 CTR-012 的 `CanonicalModelMessage` / `ModelToolDefinition` 尚未落到唯一 current symbol，不能冻结 TokenizerPort |
| final Session pack writer | 未设计；不得由本切片创建第二事实源 |

## 1. 功能与目标

内部调用方把已在各自 owner 边界完成授权与 token count 的 candidate metadata 交给本函数。本函数严格复制、校验、派生 entry identity，调用 accepted `reduceContextPackV1`，再返回一个不可变的 prepared pack。相同 candidate 集合即使输入顺序不同，也产生完全相同的 entries、omissions 与 fingerprints。

成功不表示 source 仍 fresh、不表示允许读正文、不表示 pack 已写入 Session，也不授权 Provider dispatch。后继最终 builder 必须重新消费 owner / Policy / Session / Tokenizer facts。

### 1.1 非目标

Source discovery/body read；TokenizerPort；rules/ignore/system-tooling 生成；Session/Operation get 或 CAS；final snapshot/receipt；public/composition；取消/超时；Provider dispatch。

## 2. 必要背景与系统边界

- `001-A` 已冻结 tier / priority / provenance / ref 排序、required reservation 与 optional first-fit。
- `001-B/C/D` 已冻结 classification、provenance kind 与 TokenCountResult 的闭集语义。
- 本切片只消费 metadata。`sourceRef` / `resourceRef` 的结构合法不等于 owner、root scope、Policy 或 current revision 已证明；任何未授权 caller 把 candidate 送入本函数，最多得到内存中的 metadata 投影，正文读取与 durable write 仍为零。
- Adeptify 旧 owner 把 Store、Clock、lock、manifest 与 compression 放在同一个 owner 中；Prologue 当前边界与 identity 不同，只借鉴 immutable output 与 fingerprint replay 思路，不复制代码或 Store 模型。

## 3. 架构位置与调用链

```text
future authorized source / rule / transcript producer
→ buildPreparedContextPackV1({ schemaVersion:1, candidates, budget })
  → validateExactRef(sourceRef/resourceRef)
  → accepted classification / provenance / TokenCountResult validators
  → derive content-addressed context-entry refs
  → accepted reduceContextPackV1
  → canonical fingerprints + frozen PreparedContextPackV1
→ future final builder（Tokenizer + system-tooling + Session CAS）
```

实现位于 `agent/application`，只向 `agent/domain` 与 `kernel` 依赖；不得 deep import ITEM-03/04/08/13 application 或 codec。

## 4. 技术逻辑

### 4.1 Exact input / output

```ts
interface PreparedContextPackCandidateV1 {
  sourceRef: ExactRef<"context-source">;
  resourceRef: ExactRef<"result-resource">;
  tier: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  required: boolean;
  priority: number;
  provenanceKind: "explicit-resource" | "authorized-root" | "memory" | "transcript" | "rule";
  provenanceCode: string;
  classification: "system" | "private" | "untrusted" | "public";
  tokenCount: { tokens: number; quality: "exact" | "estimated"; tokenizerFingerprint: string };
}

interface PreparedContextPackEntryV1 extends PreparedContextPackCandidateV1 {
  ref: ExactRef<"context-entry">;
}

interface PreparedContextPackV1 {
  schemaVersion: 1;
  entries: readonly PreparedContextPackEntryV1[];
  omitted: readonly { tier: 1 | 2 | 3 | 4 | 5 | 6 | 7; reasonCode: "budget"; count: number; tokens: number }[];
  totalTokens: number;
  inputFingerprint: `sha256:${string}`;
  preparedPackFingerprint: `sha256:${string}`;
}

function buildPreparedContextPackV1(input: {
  schemaVersion: 1;
  candidates: readonly PreparedContextPackCandidateV1[];
  budget: { maxTokens: number; reservedOutputTokens: number };
}):
  | { status: "ok"; value: PreparedContextPackV1 }
  | { status: "error"; code: "CONTEXT_PACK_INPUT_INVALID" | "CONTEXT_BUDGET_INVALID" | "CONTEXT_REQUIRED_ENTRY_TOO_LARGE" | "TOKEN_COUNT_OVERFLOW" };
```

Root、budget、candidate、refs 与 tokenCount 都是 exact own enumerable data-property closed graph。Array 必须 dense、`Array.prototype`、无 named/symbol/accessor key，`candidates.length` 为 `0..512`。`provenanceCode` 为 UTF-8 `1..256` bytes，无 NUL / unpaired surrogate。`priority` 为 safe integer 且非 `-0`；tier 1～3 必须 required。重复 candidate 或派生 ref 冲突均 `CONTEXT_PACK_INPUT_INVALID`。

### 4.2 控制顺序

1. Descriptor-safe decode root / array / budget；失败不调用任何 accepted validator。
2. 按输入索引逐条 structural copy refs，再调用 `classifyContextClassificationV1`、`classifyContextProvenanceKindV1`、`validateTokenCountResultV1`；首个失败停止，后续 candidate 不检查。
3. 计算每条 canonical candidate bytes 与 content-addressed `context-entry` ref；检测重复。
4. 用 `entryRef.id` 作为 accepted reducer 的唯一 `ref`（所有 entry kind=`context-entry`、revision=`1`，所以 id 顺序等同 exact tuple 顺序），调用一次 `reduceContextPackV1`。错误原样返回。
5. 依 reducer packed 顺序映射回完整 prepared entries，复制 omissions / total，计算 fingerprints，最后 deep-freeze 一次返回。

不得先计算 fingerprint 再验证、不得自己重写 packing 算法、不得在 reducer 成功前调用任何 Port。

### 4.3 确定性 identity / fingerprint

所有字符串用合法 UTF-8；`frame(x) = uint32-be(byteLength(x)) || x`。所有整数用无前导零十进制 UTF-8，boolean 用 `true|false`。ExactRef 只用 accepted `canonicalExactRefBytes(ref, expectedKind)`。

```text
candidateBytes = utf8("prologue-context-pack-prepared-entry-v1\0")
  || frame(sourceRefBytes) || frame(resourceRefBytes)
  || frame(tier) || frame(required) || frame(priority)
  || frame(provenanceKind) || frame(provenanceCode) || frame(classification)
  || frame(tokens) || frame(quality) || frame(tokenizerFingerprint)

entryDigest = sha256Digest(candidateBytes)
entryRef = { kind:"context-entry", id:"entry:" + hex(entryDigest), revision:1 }

inputFingerprint = sha256Digest(
  utf8("prologue-context-pack-prepared-input-v1\0")
  || frame(maxTokens) || frame(reservedOutputTokens)
  || frame(candidateBytes) in entryRef.id ascending order
)

preparedPackFingerprint = sha256Digest(
  utf8("prologue-context-pack-prepared-output-v1\0")
  || frame(inputFingerprint)
  || frame(canonicalExactRefBytes(entry.ref,"context-entry")) in packed order
  || frame(tier)||frame(reasonCode)||frame(count)||frame(tokens) for omissions in reducer order
  || frame(totalTokens)
)
```

`hex(entryDigest)` 是去掉 `sha256:` 前缀的 64 位小写十六进制。这里不派生 final `ExactRef<"context-pack">`，也不生成最终 `packFingerprint`；两者必须在 model/rule/ignore/system-tooling receipts 与 Session CAS Contract 稳定后另行冻结。

### 4.4 精确 allowlist

实现只允许修改：

```text
packages/sdk/src/agent/application/context-pack-builder.ts
packages/sdk/test/fixtures/item-11/context-pack-builder.v1.json
packages/sdk/test/item-11/p0/context-pack-builder.test.ts
```

只读依赖：`kernel/admin/exact-ref.ts`、`kernel/sha256.ts`、`agent/domain/context-pack.ts`、`classification.ts`、`provenance-kind.ts`、`token-count-result.ts`。

禁止修改 accepted Domain 源码、foreign Item、barrel/public/composition、Store/Host、现有 fixture。禁止新增依赖。

## 5. Contract

### CTR-ITEM-11-018

Prepared ContextPack builder core。

- **Surface：** `packages/sdk/src/agent/application/context-pack-builder.ts#buildPreparedContextPackV1`；internal only，无 package export。
- **输入 / 输出：** closed pre-authorized/pre-counted candidates + budget → frozen `PreparedContextPackV1`；输入数组重排不改变输出。
- **稳定错误：** `CONTEXT_PACK_INPUT_INVALID`、`CONTEXT_BUDGET_INVALID`、`CONTEXT_REQUIRED_ENTRY_TOO_LARGE`、`TOKEN_COUNT_OVERFLOW`。不发 source/Policy/Tokenizer/Session 错误。
- **Mock / 消费方：** literal `FX-ITEM-11-013`；future source resolver / Tokenizer orchestrator 与 final ContextPack builder。Mock 不获得 Host/Policy 证明。
- **版本：** prepared schema / canonical preimage / 512 cap / entry identity / reducer mapping 均为 `1`；改变任一项需新版本或 contract review。

## 6. 行为与边界

- 正常：相同语义 candidate 集合与 budget 得到 byte-equal detached frozen output；输入顺序不影响结果。
- 安全：不含正文、prompt、absolute path、secret、callback；任何错误时 Port/read/write/Clock/Date 调用均为零。
- 并发：纯同步函数，无共享 mutable state；并发调用互不影响。
- 崩溃/恢复：没有 durable write，进程终止只丢弃当前返回值；重跑相同输入得到相同结果。
- 幂等：这里的确定性不是 durable replay receipt。同 key 异输入、Session revision conflict 与 response loss 仍由 future single writer 负责。
- 取消/超时：N/A；无异步工作。后继 orchestration 在调用本函数前后检查自己的 AbortSignal。

## 7. 验收

`context-pack-builder.v1.json` 固定 `schemaVersion=1`、`fixtureId="FX-ITEM-11-013"`、`contractVersion=1`。至少覆盖：mixed candidates golden；输入逆序仍 exact-equal；optional omission；required single/sum overflow；estimated quality 保留；invalid ExactRef；invalid classification/provenance/count；duplicate candidate；513 candidates；accessor/hole/custom-prototype；fingerprint/entry-ref golden。

测试必须证明：四个 accepted validator/reducer 都被真实调用；源码不含 `AtomicStore`、`Date`、`Clock`、`TokenizerPort`、`session/`、`model/`、`host/`、`public/`；返回与 nested arrays/objects 全部 frozen 且与 caller mutation 脱钩。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-11/p0/context-pack-builder.test.ts packages/sdk/test/item-11/p0/context-pack-reduce.test.ts packages/sdk/test/item-11/p0/classification.test.ts packages/sdk/test/item-11/p0/provenance-kind.test.ts packages/sdk/test/item-11/p0/token-count-result.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/agent/application/context-pack-builder.ts packages/sdk/test/item-11/p0/context-pack-builder.test.ts
git diff --check -- packages/sdk/src/agent/application/context-pack-builder.ts packages/sdk/test/fixtures/item-11/context-pack-builder.v1.json packages/sdk/test/item-11/p0/context-pack-builder.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] exact allowlist 三文件；无 accepted/foreign source 修改
- [x] prepared schema、entry refs、两 fingerprints 与 reducer mapping 逐 fixture byte-exact
- [x] reordered input exact-equal；required overflow / invalid closed graph fail closed
- [x] I/O、Port、Session/Operation、persist、public/composition 为零
- [x] focused + accepted regression + isolated tsc + architecture + diff-check 通过
- [x] fresh scoped review Blocker/P1=`0/0`

`check-docs` 当前存在大量本 WO 之外的历史失败，不作为实现者无法满足的 DoD；实现者只需确认其输出没有新增 `ITEM-11` / `WO-ITEM-11-001-E` 问题，并单独报告全仓历史基线。

## 8. 失败与恢复

任一结构、ref、validator、digest 或 reducer 异常都收敛为稳定 error，返回 partial value=0。若实现需要 source body、Policy、Tokenizer、Session store、idempotency ledger、final ContextPack ref 或 public export，立即停止并回到 `contract_review`，不得用 callback/duck type/compat shim 绕过。

## 9. 开工顺序

1. 确认本页进入实现时为 `ready / ready`，且 `001-A/B/C/D` 仍 accepted。
2. 先写 `FX-ITEM-11-013` golden 与失败矩阵，再实现单一 builder 文件。
3. 运行 §7；只修本切片新增失败。
4. fresh scoped review 后由主 Session 更新 done/accepted；不得自行改 public surface 或父 WO 状态。

**最终验收：`ACCEPT`。** 实际 diff 严格为三文件；fresh reviewer 以独立 `node:crypto` oracle 复核 canonical frame、entry ID 与两枚 fingerprint，Blocker/P1/P2=`0/0/0`。工程验证通过；本切片没有最终 ContextPack、真实 Host/消费者或用户体验验收范围。

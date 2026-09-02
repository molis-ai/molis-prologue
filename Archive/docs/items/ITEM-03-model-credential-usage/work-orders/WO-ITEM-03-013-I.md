# WO-ITEM-03-013-I Token usage observation digest binding correction

> 本页是 ITEM-03 Usage Domain 的窄 correction 唯一需求书。它只修复 `TokenUsageObservationV1.observationDigest` 可与 observation canonical 字段矛盾、却继续进入 cost/receipt/persist 链的问题。原 ox-function-check 对 pricing 全面失信的扩大判断不属于本任务；pricing snapshot digest、cost 算法和 unknown policy 均保持不变。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-03` / `ACT-ITEM-03-013` correction `03-013-I` / `CTR-ITEM-03-078` / `BEH-ITEM-03-043` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`；fresh Sol review Blocker/P1=`0/0`，canonical 槽位文案 P1 已定点修正并复核关闭 |
| 优先级 / 完成等级 | `P0` / 功能可用（Domain 与既有 Application 链真实拒绝矛盾 observation） |
| 已完成前置 | `WO-ITEM-03-013-A/B/C/D/E/G` `done/accepted` |
| 迁移分类 | `适配复用`：收紧既有 013-A/B canonical FRAME；vendor copy=`0` |

## 1. 功能与目标

当前 `copyObservation` 只验证 `observationDigest` 是 `sha256:` 小写 hex，却不验证它是否等于 `prologue-model-token-usage-observation-v1` FRAME 的 canonical digest。随后 `prepareUsageReceiptV1` 会从 token 字段重算另一个 digest写进 `receiptDigest`，同时把 caller digest 原样复制到 `receipt.tokenUsage`。因此一个 receipt / stored row 能携带互相矛盾的 token evidence；后继 Budget 或 query 若读取 `tokenUsage.observationDigest`，会看到与 receipt binding 不同的事实。

本 correction 采用 **fail-closed**，不采用 canonical replace：reported / estimated / unknown 三种 observation 都必须在任何 cost、receipt 或 Store 行产生前证明 caller digest 与 canonical 字段一致；mismatch 抛既有 `MODEL_INPUT_INVALID`（`retry="never"`, `recovery="fix_input"`）。这样不静默替 observation producer 改写其证据，也不增加错误码或 public 类型。

非目标：改变 pricing digest 或 half-up micros；审计 pricing producer；增加 Tokenizer/Provider producer；改变 receipt identity/tag/字段序；修改 Store codec、Budget ledger、terminal CAS、public facade、ITEM-03 整页状态、roadmap 或 ox 审计文件。

## 2. 必要背景与系统边界

唯一 owner 是 `packages/sdk/src/model/domain/usage.ts`。013-A/B 已冻结 observation schema 与 canonical FRAME，但旧实现只在 receipt digest 内使用复算值，没有把 caller 字段绑定到同一值；013-E 又会把准备好的 receipt 持久化。真实 producer 是 Provider / ITEM-11，真实下游是 013-A/B/E/D、terminal usage binding 与 Budget/query。本 correction 不越过 Domain owner，也不读取 Store 或外国 producer。

## 3. 架构位置与调用链

真实链路：

```text
Provider / ITEM-11 producer
→ TokenUsageObservationV1
→ prepareUsageCostV1
→ prepareUsageReceiptV1
→ bindUsageReceiptCommitV1
→ bindUsageReceiptStoreV1.persist
→ terminal usage ref/digest → Budget/query consumers
```

`prepareUsageCostV1` 与 `prepareUsageReceiptV1` 都经同一个 `copyObservation`，因此校验只实现一次。013-E 的 prepare-before-persist 顺序保证 mismatch 时 AtomicStore `get/commit` 均为 0；013-D 不需要第二次复算，也不得成为第二 observation owner。

## 4. 技术逻辑

### 4.1 输入、输出、错误与控制顺序

canonical formula 保持 013-B 已冻结的 tag + 六个 FRAME（tag 不计入槽）：

```text
SHA256(
  UTF8("prologue-model-token-usage-observation-v1\0")
  || FRAME(provenance)
  || FRAME(inputTokens|null→EMPTY)
  || FRAME(outputTokens|null→EMPTY)
  || FRAME(estimateRuleVersion|EMPTY)
  || FRAME(estimatorFingerprint|EMPTY)
  || FRAME(reasonCode|EMPTY)
)
```

顺序固定：closed shape/variant/range → digest syntax → canonical digest recompute → lowercase digest string 精确比较 → mismatch `MODEL_INPUT_INVALID` → 仅成功 observation 才可进入 cost / receipt / persistence。三种 variant 的字段闭集、数字范围与 unknown `null` 语义不变。

成功输出仍保留 caller 提交且已证明 canonical 的同一 `observationDigest`。不导出 digest helper，不改变 `TokenUsageObservationV1`、`UsageCostV1` 或 `UsageReceiptV1` 形状。pricing snapshot 验证仍只由原 `copyPricing` / `computeUsagePricingSnapshotDigestV1` 执行；missing/mismatch pricing 仍分别产生 `price_unavailable` / `price_mismatch` cost unknown，不因本 correction 改码。

### 4.2 Allowlist 与禁止范围

允许修改：

```text
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013-I.md
packages/sdk/src/model/domain/usage.ts
packages/sdk/test/item-03/usage-domain.test.ts
packages/sdk/test/item-03/usage-receipt-identity.test.ts
packages/sdk/test/item-03/usage-cost-stored-record.test.ts
packages/sdk/test/item-03/usage-receipt-store.test.ts
packages/sdk/test/item-03/usage-receipt-commit.test.ts
```

禁止修改 ITEM-03 README/plan、roadmap、其他 Item、fixtures、application/ports 产品文件、public/API report、ox 审计文件。禁止新增 dependency、I/O、Store read、Clock、Tokenizer、pricing owner、兼容 shim 或 canonical replace 分支。

## 5. Contract

### CTR-ITEM-03-078

- **Surface：** `prepareUsageCostV1` / `prepareUsageReceiptV1` 内部共用 validation；无新 export / Port。
- **输入 / 输出：** 三种 closed observation + canonical digest → 原形 frozen observation进入既有 cost/receipt；mismatch无输出。
- **稳定错误：** digest shape或content mismatch均为 `MODEL_INPUT_INVALID`、`retry="never"`、`recovery="fix_input"`。
- **Mock / 消费方：** ITEM-03 focused Domain/identity/store/commit tests；Budget/query仅消费成功receipt。
- **版本：** schema `1` validation correction；合法输入兼容；canonical replace或新digest公式须Contract/version review。

## 6. 行为与边界

纯 Domain 无 durable 状态、无 crash窗口、无并发 owner。mismatch 可由 producer 用正确 canonical digest重新提交；不得由 consumer静默替换。日志/error只保留稳定码，不回显 token object。由于拒绝发生在 013-E persist 前，矛盾 observation 不会进入 receipt Store、terminal binding、Budget 或 query。

兼容性：这是 schema `1` 的 validation bugfix；合法 canonical输入逐字段不变，过去仅“形似 digest 但内容矛盾”的输入从接受改为稳定拒绝。无需 schema bump；若未来允许 consumer重签 observation，必须新 Contract/version review。

安全：无 secret、正文、路径或网络；canonical digest只绑定已冻结 token metadata。pricing snapshot验证仍为原owner，不能从本 correction 推导 pricing 全面不可信。

## 7. 验收

### 7.1 验收矩阵

| 场景 | 预期 |
|---|---|
| reported canonical digest | cost / receipt 与既有结果相同；输出 digest 等于独立 oracle |
| estimated canonical digest | estimate rule 与 estimator fingerprint 全部绑定；既有 cost 行通过 |
| unknown canonical digest | null counts + reason 全部绑定；cost 仍 `usage_unknown` |
| reported / estimated / unknown 任一 mismatch | `MODEL_INPUT_INVALID`；无 cost / receipt |
| 013-E commit 收 mismatch | `MODEL_INPUT_INVALID`；Store get/commit/list 与 settle 均 0 |
| pricing digest matching / missing / mismatch | 既有 estimated / `price_unavailable` / `price_mismatch` 语义不变 |
| same valid input | receipt ref/digest 与既有 canonical oracle稳定；persist/get round-trip通过 |
| getter / extra / invalid variant | 既有 closed-object失败语义不变 |

测试 oracle 必须用 Node crypto 独立实现 tag + FRAME，不能 import candidate digest helper。fixture 中历史 placeholder digest只作为原始材料；test builder须根据 fixture observation 字段生成 canonical producer输出，不改 expected cost/pricing。

### 7.2 验证命令与 Definition of Done

`cwd=/Users/yijunwang/code/prologue`，expected exit `0`：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/usage-domain.test.ts packages/sdk/test/item-03/usage-receipt-identity.test.ts packages/sdk/test/item-03/usage-cost-stored-record.test.ts packages/sdk/test/item-03/usage-receipt-store.test.ts packages/sdk/test/item-03/usage-receipt-commit.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/model/domain/usage.ts packages/sdk/test/item-03/usage-domain.test.ts packages/sdk/test/item-03/usage-receipt-identity.test.ts packages/sdk/test/item-03/usage-cost-stored-record.test.ts packages/sdk/test/item-03/usage-receipt-store.test.ts packages/sdk/test/item-03/usage-receipt-commit.test.ts
node scripts/check-architecture.mjs --verify-only
git diff --check -- docs/items/ITEM-03-model-credential-usage/contract.md docs/items/ITEM-03-model-credential-usage/behavior.md docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-013-I.md packages/sdk/src/model/domain/usage.ts packages/sdk/test/item-03/usage-domain.test.ts packages/sdk/test/item-03/usage-receipt-identity.test.ts packages/sdk/test/item-03/usage-cost-stored-record.test.ts packages/sdk/test/item-03/usage-receipt-store.test.ts packages/sdk/test/item-03/usage-receipt-commit.test.ts
```

DoD：三 variant canonical pass + mismatch fail；commit mismatch Store=0；pricing/cost/receipt/store regressions通过；diff严格位于allowlist；ITEM-03整页状态不变；不提交 Git commit，由主 Session review/accept/checkpoint。

## 8. 失败与恢复

实现无 durable mutation。若 canonical producer 无法给出匹配 digest，则保持 `MODEL_INPUT_INVALID` 并由 producer修正输入；不得用 replace、unknown降级或重新计价恢复。若实现需要改 pricing、Store、receipt preimage、public schema或外国 producer，停止并回到 Contract review。

## 9. 开工顺序

1. 页首 `ready/ready` 后先冻结 CTR-078 / BEH-043 与 allowlist。
2. 在 `usage.ts` 的唯一 observation closed-copy seam实现三variant digest equality。
3. 更新相关 ITEM-03 test producer与 mismatch/Store-zero oracle。
4. 运行 §7.2；交主 Session fresh scoped review。不得改 README/roadmap，不得 commit。

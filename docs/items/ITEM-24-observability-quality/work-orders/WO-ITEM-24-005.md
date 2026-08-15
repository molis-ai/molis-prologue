# WO-ITEM-24-005 M2 owned error catalog 第一刀

> 唯一开工入口。实现者只读本页、已验收 `WO-ITEM-24-001-A` / `004-A` 与将创建的三文件。禁止从 010 facade、006 Eval、007 Card、009 Scanner、聊天或 CTR-012 `listErrors` 补猜公共 API。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-24` / `ACT-ITEM-24-005` 第一刀（M2 owned catalog） |
| Design anchor / revision | `owned-error-catalog-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 唯一 owner | ITEM-24 Observability Application |
| Contract / Behavior | `CTR-ITEM-24-003/005/007`；只读 `CTR-ITEM-24-001/008/014`；`BEH-ITEM-24-002/007/014` |
| 已完成前置 | `WO-ITEM-24-001-A`、`WO-ITEM-24-004-A` 均 `done/accepted` |
| 解锁消费者 | 后继 `WO-ITEM-24-010` / `011` 内部注入；不关 `OBS-M2` |
| 明确不解锁 | public facade、`006` Eval、`007` Card、`009` Scanner、外域 catalog 刮取 |
| 迁移分类 | `全新实现`；row/index `借鉴` 001-A；`redactSync` `借鉴` 004-A。vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 7/7；predecessor 12/12。内部 catalog only。

**可开始开发。** 内部 `createErrorCatalogService()` 只索引 001-A 已冻结的 10 个 `OBS_*`。不实现 `DiagnosticsFacade.listErrors`，不关 `OBS-M2`。

## 1. 功能与目标

给 M2 纵切一份可查询、不可改语义的 ITEM-24 自有错误 catalog。调用方拿到表序 10 行或按 code 索引；重复 code 与外域行一律 `OBS_EVENT_INVALID`。错误投影先走 `redactSync`，ok 值不含原 payload。

用户结果：10 个 `OBS_*` owner 唯一，retry/reconcile 与 001-A `OWNED_CATALOG_V1` 一致；fixture 证明 duplicate deny；无 raw secret/path/prompt。

### 1.1 非目标

- 不实现 `public/diagnostics.ts`、`DiagnosticsFacade`、`listErrors`、`ErrorCatalogQuery`、`ErrorCatalogPage`、package/API。
- 不刮 ITEM-02～23/25～36 错误码，不发明 100+ domain code，不改 001-A 表序/语义。
- 不实现 Eval/Card/Scanner、sink、subscribe、export、TestKit、`scripts/quality/**`。
- 不改 `schemas.ts`、001-A/002-A/003/004-A 产品文件、roadmap、其他 WO。
- 不声明 `sourceEventRef`，不把 catalog 当第二 journal。
- 不声称 `OBS-M2` 关闭；外域聚合仍归后继刀。

## 2. 必要背景与系统边界

001-A 已有 `listOwnedErrorCatalogEntries` / `indexErrorCatalog` 与 10 行表。004-A 已有生产 `redactSync`。缺的是 application 编排：内部 service 包一层，并 fail-closed 外域/重复。CTR-003「可查询聚合 catalog」在本刀只指这个内部 service；公共查询归 010。

| Current source | 只消费 |
|---|---|
| `observability/domain/schemas.ts` | `listOwnedErrorCatalogEntries`、`indexErrorCatalog`、catalog 类型；禁止改文件 |
| `observability/application/redaction-service.ts` | `redactSync`；禁止改文件 |
| `observability/ports/redactor.ts` | 仅 `import type` `RedactionReceiptV1` |
| 001-A §4.4 / §4.5 | `OWNED_CATALOG_V1` 表序、JSON-normalize |

禁止 import `/session/`、`/host/`、`/public/`、`fs`、`crypto`、`Date`。开工前确认上述路径是 regular file、owner 未变、无其他 writer 占 `observability/**`。

## 3. 架构位置与调用链

```text
001-A listOwnedErrorCatalogEntries / indexErrorCatalog
004-A redactSync
→ createErrorCatalogService()
   → listOwned / indexOwned / index / projectError
→ 后继 010 facade / 011 checker（本任务不写）
```

`create` 与四个 sync 函数之外零副作用。无 I/O、无共享可变。

| 符号 | 输入 → 输出 | 副作用 |
|---|---|---|
| `listOwnedCatalogSync` | 无参 → 001-A 表序 10 行 | 0 |
| `indexOwnedCatalogSync` | 无参 → 10-code `ErrorCatalogIndexV1` | 0 |
| `indexCatalogSync` | unknown dense array → index 或 `OBS_EVENT_INVALID` | 0 |
| `projectErrorSync` | `{privacy,payload}` → `redactSync` 原样 | 0 |
| `createErrorCatalogService` | 无参 → 冻结四方法 | 0 |

## 4. 技术逻辑

唯一 write allowlist：

```text
packages/sdk/src/observability/application/error-catalog-service.ts
packages/sdk/test/item-24/error-catalog.test.ts
packages/sdk/test/item-24/fixtures/error-catalog-v1.json
```

禁止第四生产文件、barrel、class、default export。标识符不得出现 `sourceEventRef`、`SecretScanner`、`EvalReplay`、`CompletionEvidence`、`listErrors`、`ErrorCatalogQuery`、`ErrorCatalogPage`、`DiagnosticsFacade`。

```ts
export type ErrorCatalogServiceErrorCode = "OBS_EVENT_INVALID" | "OBS_PAYLOAD_REDACTED";
export type ErrorCatalogServiceV1 = Readonly<{
  readonly listOwned: typeof listOwnedCatalogSync;
  readonly indexOwned: typeof indexOwnedCatalogSync;
  readonly index: typeof indexCatalogSync;
  readonly projectError: typeof projectErrorSync;
}>;
export function listOwnedCatalogSync(): ObservabilityDomainVerdict<readonly ErrorCatalogEntryV1[]>;
export function indexOwnedCatalogSync(): ObservabilityDomainVerdict<ErrorCatalogIndexV1>;
export function indexCatalogSync(input: unknown): ObservabilityDomainVerdict<ErrorCatalogIndexV1>;
export function projectErrorSync(input: unknown): ObservabilityDomainVerdict<RedactionReceiptV1>;
export function createErrorCatalogService(): ErrorCatalogServiceV1;
```

verdict 恰好 `{status:"ok",value}` 或 `{status:"error",code}`，无 message/cause/原值。不 throw。ok/error 递归冻结，不 alias 输入。

控制顺序：

1. `listOwnedCatalogSync`：直接返回 `listOwnedErrorCatalogEntries()`。生产文件禁止手抄第二份 10 行表。
2. `indexOwnedCatalogSync`：`listed = listOwnedCatalogSync()`；非 ok 原样返回；否则 `indexErrorCatalog(listed.value)`。
3. `indexCatalogSync(input)`：先 `indexErrorCatalog(input)`（sparse/非数组/非法行/重复 code → 已有 `OBS_EVENT_INVALID`）。ok 后再查 `listOwnedCatalogSync()` 的 10 个 code 集合。`byCode` 每个 entry 必须 `ownerItem==="ITEM-24"` 且 `code` ∈ 该集合。外域 owner、非 owned code、或 list 失败 → `OBS_EVENT_INVALID`，不返回部分 index。空数组允许 `byCode:{}`（未引入外域 code）。
4. `projectErrorSync`：`return redactSync(input)`。算法不得分叉。不得把输入 payload 抄进 error verdict。
5. `createErrorCatalogService()`：无参。返回冻结对象，四方法分别调用上述 sync。禁止 factory 入参、第二 catalog、新 Port 文件。

禁止：扫仓库/其他 Item 发明 code；把 `index` 做成 public query；改 retry/reconcile；用 `{redacted:true,class}` 冒充 catalog ok。

## 5. Contract

### CTR-ITEM-24-003

- **Surface：** 内部 `error-catalog-service.ts` 仅上表 exports。无 package/API/Port。无 `listErrors`。
- **输入 / 输出：** `listOwned`/`indexOwned` 无参；`index` 为稠密数组；成功值为 001-A 行或 `ErrorCatalogIndexV1`。`index` 只索引 owned 10 个 `OBS_*`。
- **稳定错误：** 非法/sparse/重复 code/外域 owner/非 owned code → `OBS_EVENT_INVALID`。不 throw。
- **Mock / 消费方：** 生产与测试同一函数。后继 010/011 内部 import。fixture=`FX-ITEM-24-004`。不得伪造 `PrologueError`。
- **版本：** `owned-error-catalog-v1` / schema `1`。新增 OBS code 走 001-A；本刀不得改表序或重解释 retry/reconcile。

### CTR-ITEM-24-005

- **Surface：** `projectErrorSync` 只转调 004-A `redactSync`。不改 redactor 文件。
- **输入 / 输出：** 闭集 `{privacy,payload}` → `RedactionReceiptV1` 或 error。无原 payload。
- **稳定错误：** 与 `redactSync` 相同：`OBS_EVENT_INVALID` / `OBS_PAYLOAD_REDACTED`。
- **Mock / 消费方：** fixture `HAPPY-PROJECT-SAFE` / `NEG-PROJECT-REDACTED`。
- **版本：** 不新增 canary；canary 语义仍归 004-A。

### CTR-ITEM-24-007

- **Surface：** 本刀消费者 = ITEM-24 application / focused test。不是 App UI/CLI public API。
- **输入 / 输出：** 消费者拿冻结 catalog 行或 redacted receipt；不得依赖未知 payload 正文。
- **稳定错误：** 同上两码。未知/外域 code 安全拒绝，不泄漏正文。
- **Mock / 消费方：** `error-catalog.test.ts`。App 不得 deep import 本文件。`DiagnosticsFacade.listErrors` 仍归 010。
- **版本：** 把本页提升为 public `listErrors` 是 010 的设计，本刀禁止。

## 6. 行为与边界

适用：BEH-002 非法/外域 deny；BEH-007 错误投影零泄漏；BEH-014 无 UI/analytics。

N/A：sink（008）；cancel I/O（无 I/O）；Eval/Card（006/007）；secret-scan（009）；public facade（010）。

Happy：表序 10 行；`indexOwned` 10 个唯一 code。Negative：duplicate、ITEM-04 owner、`OBS_NOT_IN_OWNED`、canary payload 均 error。Boundary：空数组 → 空 index。Idempotency：重复调用 JSON-normalize byte-identical。Concurrency：纯函数，无共享可变。崩溃：只丢 in-flight。安全：error JSON 无 secret/绝对路径/reasoning/`SYSTEM PROMPT:`。

永久禁止改 001-A 三文件、002-A 五文件、003 三文件、004-A 三文件、ITEM-02/03/04/05/07/12/13/27、roadmap、其他 ITEM-24 WO、public/composition/scripts。

## 7. 验收

cwd `/Users/yijunwang/code/prologue`，exit `0`。

`FX-ITEM-24-004`=`packages/sdk/test/item-24/fixtures/error-catalog-v1.json`。根 key 恰好且按序 `schemaVersion,fixtureId,rows`；`schemaVersion===1`，`fixtureId==="FX-ITEM-24-004"`。`rows` 恰好 6 元；行 key 恰好且按序 `id,operation,input,expected`。`operation` 闭集 `listOwned|indexOwned|index|projectError`。`listOwned`/`indexOwned` 的 `input` 必须是 `null`。无真实 secret、无 `sourceEventRef` 合同字段、无第 11 个生产 code。

`OWNED` = 001-A `OWNED_CATALOG_V1` 表序 10 行（从 `listOwnedErrorCatalogEntries()` 抄进 fixture，禁止手改）。`DUP` = 两份相同的第一行 `OBS_EVENT_INVALID`。

| id | operation | input | expected |
|---|---|---|---|
| `HAPPY-LIST-OWNED-10` | `listOwned` | `null` | `{status:"ok",value:OWNED}` |
| `HAPPY-INDEX-OWNED` | `indexOwned` | `null` | ok；`byCode` 恰好 10 个 owned code，每行与 `OWNED` jsonNormalize 相等 |
| `NEG-DUPLICATE-CODE` | `index` | `DUP` | `{status:"error",code:"OBS_EVENT_INVALID"}` |
| `HAPPY-PROJECT-SAFE` | `projectError` | `{privacy:"standard",payload:{code:"OBS_EVENT_INVALID"}}` | ok；payload 仅该 code |
| `NEG-PROJECT-REDACTED` | `projectError` | `{privacy:"standard",payload:{note:"SYSTEM PROMPT:"}}` | `{status:"error",code:"OBS_PAYLOAD_REDACTED"}` |
| `REC-REPEAT-IDENTICAL` | `listOwned` | `null` | 同 `HAPPY-LIST-OWNED-10` |

Runner：校验根/行闭集与 6 个 id 顺序 → 按 `operation` 调同名 sync（`null` 则无参）→ jsonNormalize（001-A §4.5）相等。禁止按 `id` 分派或回填 expected。

独立断言：list/indexOwned 与 `OWNED` 一致且 10 code 唯一、`ownerItem==="ITEM-24"`；service 四方法与 sync verdict 相等；`ownerItem:"ITEM-04"` 的 owned 行、以及 `code:"OBS_NOT_IN_OWNED"` 合法行均 `OBS_EVENT_INVALID`；ok 值递归 frozen 且不 alias 输入；`REC-REPEAT-IDENTICAL` 两次 actual+expected 三份 normalize 相等；生产源码零 `/session/` `/host/` `/public/` 与禁止标识符；error JSON 无 `secret`/绝对路径/`reasoning`/`SYSTEM PROMPT:`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache --pool=forks --maxWorkers=1 packages/sdk/test/item-24/error-catalog.test.ts
node node_modules/vitest/vitest.mjs run --no-cache --pool=forks --maxWorkers=1 packages/sdk/test/item-24/core-schema.test.ts packages/sdk/test/item-24/redaction.test.ts
corepack pnpm exec tsc -p packages/sdk/tsconfig.json --noEmit
node scripts/check-docs.mjs
git diff --check -- packages/sdk/src/observability/application/error-catalog-service.ts packages/sdk/test/item-24/error-catalog.test.ts packages/sdk/test/item-24/fixtures/error-catalog-v1.json
```

本刀不跑完整 `VAL-ITEM-24-002`（仍含未冻 eval/card）。DoD：产品 diff 恰好三 allowlist 文件；无 package/API；门全绿；6 行命中；不改 001-A/002-A/003/004-A 产品文件、docs/roadmap；不声明 `OBS-M2` 关闭。

## 8. 失败与恢复

若必须刮其他 Item、改 001-A 表、实现 public `listErrors`、或读文件系统才能完成 catalog，停工 `contract_review_required`。测试失败只改三 allowlist 文件后重跑。禁止 `any`、fixture 自证、scanner ignore。回滚只涉及三文件。不改 roadmap。不把本刀标成 `OBS-M2` 关闭。

## 9. 开工顺序

1. 确认 001-A/004-A `done/accepted`，且无其他 writer 占 allowlist。
2. 先写 6 行 fixture（含 expected），再写 sync + `createErrorCatalogService`，再用 fixture runner，禁止 caseId 分派。
3. 跑 §7。实现者不改 README/roadmap；主 Session 在验收后同步执行状态。

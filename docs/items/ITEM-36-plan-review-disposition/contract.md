# ITEM-36 Plan-review Disposition Contract

## 1. 版本、输入与输出

- Governance schema：`plan-review-disposition/v1`。
- 只读 inputs：`docs/product/plan-review.md`、current requirements / architecture、ITEM-01 roadmap、目标 Item 四文档，以及明确的人类 DecisionInput。
- ITEM36-owned outputs：`disposition.md` 与 `disposition-summary.md`。
- Consumers：一骏、授权维护者、primary Item / APP owner；没有 SDK Runtime、Provider、Host 或 public API consumer。

本 Contract 只约束治理投影。它不授予 product truth、目标 Item 或代码写权限。

## 2. Canonical ID 与 source truth

`ReviewInventoryIdV1` 是 170 项闭集：`R1`～`R135`、`DRAFT-A`～`DRAFT-E`、`F-01`～`F-25`、`SR-01`～`SR-04`、`DECISION-SHELL-01`。输出按该顺序排列，每个 ID 恰好一行。

Source precedence 固定为：current requirements/architecture → current roadmap → current target Item design → later authorized disposition in plan-review → historical suggestion。冲突不能自动择一，必须保留 pending。

## 3. Disposition document

### 3.1 closed values

```ts
type ReviewCurrentTruthV1 =
  | "confirmed_current"
  | "historical_only"
  | "conflict"
  | "not_found";

type ReviewDispositionV1 =
  | "deliver"
  | "defer"
  | "drop"
  | "already_in"
  | "doc_only";

type ReviewPrimaryOwnerV1 =
  | `ITEM-${string}`
  | "APP"
  | "NEW_ITEM_REQUEST";
```

### 3.2 row wire

`disposition.md` 的行表固定为 16 列：

```text
id | topic | summary | currentTruth | decisionState | disposition |
priority | owner | target | pointers | trigger | rationale |
followUp | decidedBy | decisionBasis | decisionRevision
```

- null唯一编码为`—`；table cell禁止`|`、换行、HTML、绝对路径、secret与聊天正文。
- `decisionState=pending`时decision字段为空；`resolved`时必须满足对应 disposition 不变量。
- `deliver`需要existing owner、P0/P1/P2、target与`summary_required`；不能用`NEW_ITEM_REQUEST`。
- `defer`需要owner、priority、target、非空trigger；可用`NEW_ITEM_REQUEST`作proposal routing sentinel。
- `drop`需要current non-goal pointer或explicit product-owner basis；不执行删除。
- `already_in`需要`confirmed_current`、existing owner和current pointer，默认`followUp=none`。
- `doc_only`需要existing doc owner/pointer；不得承诺用户功能。
- row revision从0开始；material decision每次恰加1。Document stage仅`inventory | resolving | resolved`。

## 4. Summary document

`disposition-summary.md` 只接受`stage=resolved`且exact 170 rows的accepted input。

```ts
type ReviewRouteKindV1 =
  | "owner_design_review"
  | "app_owner_review"
  | "trigger_tracking"
  | "new_item_proposal_review"
  | "retirement_review"
  | "documentation_review";

interface DispositionSummaryRouteV1 {
  readonly id: ReviewInventoryIdV1;
  readonly topic: string;
  readonly disposition: Exclude<ReviewDispositionV1, "already_in">;
  readonly priority: "P0" | "P1" | "P2" | null;
  readonly owner: ReviewPrimaryOwnerV1 | null;
  readonly target: string | null;
  readonly routeKind: ReviewRouteKindV1;
  readonly trigger: string | null;
  readonly currentPointers: readonly string[];
}

interface DispositionSummaryDocumentV1 {
  readonly schemaVersion: 1;
  readonly stage: "summary";
  readonly sourceDispositionFingerprint: `sha256:${string}`;
  readonly sourceSetFingerprint: `sha256:${string}`;
  readonly rowsFingerprint: `sha256:${string}`;
  readonly totalRows: 170;
  readonly dispositionCounts: Readonly<Record<ReviewDispositionV1, number>>;
  readonly priorityCounts: Readonly<Record<"P0" | "P1" | "P2" | "unset", number>>;
  readonly ownerCounts: readonly Readonly<{ owner: ReviewPrimaryOwnerV1 | null; count: number }>[];
  readonly followUpCount: number;
  readonly routes: readonly DispositionSummaryRouteV1[];
}
```

Routes恰好等于resolved表中`followUp=summary_required`的ID集。Mapping固定：

1. owner=`NEW_ITEM_REQUEST` → `new_item_proposal_review`；
2. owner=`APP` → `app_owner_review`；
3. disposition=`doc_only` → `documentation_review`；
4. disposition=`defer` → `trigger_tracking`；
5. disposition=`drop` → `retirement_review`；
6. disposition=`deliver` → `owner_design_review`。

`already_in + summary_required`、缺owner的deliver/defer/doc_only、无trigger的defer或任何不能按上表唯一映射的row都是input invariant failure。Route只请求owner review；`currentPointers`不是write target或授权。

## 5. Contract catalog

| ID | Surface | 输出 / owner |
|---|---|---|
| `CTR-ITEM-36-001` | `buildPlanReviewInventory` | ITEM36 `disposition.md` inventory；170 ID/current truth projection |
| `CTR-ITEM-36-002` | `applyPlanReviewDecision` | ITEM36 `disposition.md` resolving/resolved；explicit decision CAS |
| `CTR-ITEM-36-003` | `buildDispositionSummary` | ITEM36 `disposition-summary.md`；counts + owner routes |

三者都是任务级治理Contract，不进入`@prologue/sdk` API Report。

## 6. Errors、Mock 与 versioning

稳定错误闭集：

- `REVIEW_SOURCE_DRIFT`
- `REVIEW_ID_SET_MISMATCH`
- `CURRENT_TRUTH_CONFLICT`
- `DECISION_INPUT_REQUIRED`
- `DECISION_AUTHORITY_REQUIRED`
- `DECISION_SCHEMA_INVALID`
- `DECISION_REVISION_CONFLICT`
- `DISPOSITION_INVARIANT_VIOLATION`
- `OWNER_UNRESOLVED`
- `DISPOSITION_PREIMAGE_CONFLICT`
- `SUMMARY_SOURCE_NOT_RESOLVED`
- `SUMMARY_COUNT_MISMATCH`
- `SUMMARY_ROUTE_MISMATCH`
- `UNSAFE_GOVERNANCE_PROJECTION`

Error context只含canonical ID、safe repo-relative pointer、expected/actual revision或count；不含raw review、聊天正文、个人信息、绝对路径或raw exception。

Mock只可用closed in-memory rows和scripted explicit decisions验证pure projection；不得生成产品决定或声称owner change已执行。增删disposition/authority/route kind、改变source precedence、row columns或route mapping均是schema version change，须先修订本Contract和受影响WO。

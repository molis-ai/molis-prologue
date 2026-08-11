# WO-ITEM-36-003 产出摘要与后续 owner 路由

> 本文件是 ACT-003 的唯一技术任务书。它只从 accepted resolved disposition 确定性生成汇总与 follow-up 路由，不重新裁决产品方向，也不修改任何产品或 Item owner 文件。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-36` / `ACT-003` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `governance` / `M1 fixed point` |
| 唯一输出 | `docs/items/ITEM-36-plan-review-disposition/disposition-summary.md` |
| 直接前置 | `WO-ITEM-36-002 done/accepted`；`disposition.md stage=resolved` |
| Contract / Behavior | `CTR-ITEM-36-003` / `BEH-ITEM-36-010`～`BEH-ITEM-36-013` |

## 0. 当前裁决、source audit 与执行 blocker

本 WO 的设计已闭合，当前执行只因 predecessor 未完成而 blocked。当前 workspace 中 `disposition.md` 与 `disposition-summary.md` 都不存在；WO-001/002 均为 `ready / blocked`，因此没有可合法汇总的 170-row resolved source。缺少 source 时不得从 `plan-review.md`、聊天、相邻 Item 或旧 review 状态直接编一份“总结”。

| Blocker | exact gap | 唯一 owner | 最小解锁条件 |
|---|---|---|---|
| `BLOCK-36-003-01` | accepted `ResolvedDispositionDocumentV1`、exact source/file fingerprints、五类/priority/owner counts 与 `summary_required` ID handoff 尚不存在 | WO-ITEM-36-002 / ITEM36 | WO-002 `done/accepted`；handoff 给出 `disposition.md` SHA-256、sourceSetFingerprint、rowsFingerprint、170 rows、pending=0、五类/priority/owner counts、sorted `summary_required` IDs；本 WO 独立复算完全一致 |

当前 target preimage 是 `ABSENT`。执行时只接受：仍为 absent，或本 WO 先前 response-loss 留下、source disposition fingerprint 相同且 byte-identical 的 valid summary。其他已存在内容一律 `DISPOSITION_PREIMAGE_CONFLICT`，不得覆盖、拼接或保留“看起来合理”的段落。

本轮 source 审计还确认：

- Item Contract 已冻结 `CTR-ITEM-36-003`、六种 closed route kind 与唯一 mapping；
- Behavior 已冻结 exact counts、no-owner-write、invalid input零写、restart/concurrency determinism；
- ACT-003 不需要新的产品决定。若 source row 本身缺 owner/trigger/basis，它是 WO-002 未完成，不是 summary 层可补的文案问题；
- 本任务不会创建 requirements patch、architecture patch、roadmap row、目标 Item WO 或外部 task。它只列出 primary owner 的后续 review 请求。

## 1. 功能与目标

### 1.1 用户结果

维护者得到 `disposition-summary.md`：首屏可以看清 170 条建议的 disposition、priority 与 owner 分布，后续 appendix 精确列出哪些 canonical IDs 需要哪个 primary owner 做哪类 review。

输出必须同时满足：

1. 五种 disposition count、四种 priority bucket（含 unset）与 owner counts 都能从 accepted source逐行复算，总和各为170；
2. follow-up rows与source中`followUp=summary_required`的ID集完全相等，不多、不少、不用range/topic替代；
3. 每个route只使用Contract固定mapping，不从rationale、review热度或实现现状猜目标文件；
4. `already_in`不会出现在follow-up表，也不被写成“已开发”；
5. 一页式overview后可带完整routing appendix；不为追求“一页”而截断ID；
6. 文件byte-deterministic，无生成时间、机器名、随机ID、个人路径或新的产品承诺。

### 1.2 非目标

- 不重新打开/修改 WO-002 的明确decision，不把pending source强制当resolved。
- 不改 `disposition.md`、requirements、architecture、roadmap、目标 Item、代码、tests、package/lock或checker。
- 不创建新的 Item/WO/task文件，不自动发送任务，不修改owner状态。
- 不复制170行的完整summary/rationale/decisionBasis或plan-review正文；route只保留closed safe字段。
- 不删除drop项，不开发deliver项，不触发defer项，不修doc_only项。
- 不生成UI、API、Runtime module、database、额外归档目录或额外状态文件。

## 2. 必要背景与系统边界

### 2.1 accepted input precondition

开工输入必须同时满足：

```text
disposition.md exists
∧ schemaVersion = 1
∧ stage = resolved
∧ canonical IDs = exact 170 in canonical order
∧ pending = 0
∧ sourceSetFingerprint + rowsFingerprint = WO-002 accepted handoff
∧ file SHA-256 = WO-002 accepted handoff
∧ every row satisfies CTR-ITEM-36-001/002 invariants
∧ current source pins have not drifted
```

ACT-003重新验证source，不信任handoff中的预计算counts。任一source pin drift都返回`REVIEW_SOURCE_DRIFT`并交回WO-001/002 refresh；不得只更新hash或继续用旧owner/pointer。

### 2.2 authority boundary

| Fact | producer / unique owner | 本 WO 权限 |
|---|---|---|
| historical review / current truth | product docs、roadmap、target Item | 只通过accepted disposition间接消费；不重新解释 |
| product decision | 一骏 / authorized maintainer，经WO-002记录 | 只投影，不新增、不修正 |
| primary owner / priority / target / trigger | accepted resolved row | exact复制closed字段；不猜第二owner |
| aggregate counts / route kind | ITEM36 / ACT-003 | 确定性复算与生成 |
| follow-up product/doc change | 对应ITEM/APP/product truth owner | 只路由review request；零写 |

`currentPointers`只是source context，不是target write allowlist。`owner=NEW_ITEM_REQUEST`只是proposal routing sentinel，不表示Item已创建或编号已分配。

### 2.3 design pins 与执行重签

本设计基于 current ITEM36 Plan/Contract/Behavior。执行时必须记录它们、WO-002 accepted postimage与summary target preimage的current SHA-256；任一material drift先语义review。WO-003自身不得把过期pin改成新hash后直接执行。

## 3. 架构位置与调用链

### 3.1 唯一调用链

```text
WO-002 accepted ResolvedDispositionDocumentV1
→ source SHA / schema / 170 IDs / all-row invariant validator
→ independent disposition / priority / owner counter
→ exact summary_required ID extractor
→ closed route-kind mapper
→ DispositionSummaryDocumentV1 validator
→ target preimage recheck
→ atomic repository patch of disposition-summary.md
→ independent count / set-equality / mutation oracle
→ handoff summary SHA + counts + routes to product/maintainers
```

这不是SDK Runtime调用链。没有Domain I/O、Port、Host、Provider、Operation、Attempt、Event、public facade或API Report。

### 3.2 unique write allowlist

```text
docs/items/ITEM-36-plan-review-disposition/disposition-summary.md
```

Denylist是仓库其余全部路径，尤其包括：

- `docs/items/ITEM-36-plan-review-disposition/disposition.md`、README/plan/contract/behavior与全部WO；
- `docs/product/**`、ITEM-01 roadmap、ITEM-01～35及其work-orders；
- product source、tests、fixtures、examples、scripts、package/Cargo/lock、`node_modules`；
- 外部taskboard、issue、message、额外归档目录与临时side ledger。

若合法summary需要新增列、route kind、owner语义或target文件，停止并先修订Contract/Behavior/WO；不得临场扩大allowlist。

## 4. 技术逻辑

### 4.1 validation与错误优先级

固定顺序：

1. source file SHA、source pins、schema version与stage；
2. canonical 170 ID set/order、16列、unknown column与safe cell；
3. 每行decision/disposition/authority/owner/priority/target/trigger/pointer/revision不变量；
4. independent disposition/priority/owner counts与handoff counts；
5. `summary_required` exact set与route唯一性；
6. summary DTO own keys、count totals、route order/bounds/redaction；
7. target initial/recheck preimage；
8. write、postimage SHA与independent oracle。

前一层失败时后层执行次数为0。不能因“只是summary”吞掉source不一致。

### 4.2 exact aggregate algorithm

- 按canonical ID顺序逐行解析，不按topic合并。
- `dispositionCounts`恰有`deliver/defer/drop/already_in/doc_only`五行，count为非负整数且和=170。
- `priorityCounts`恰有`P0/P1/P2/unset`四行；Markdown `—`进入unset，和=170。
- `ownerCounts`按owner排序：`APP`，`ITEM-xx`按数值，`NEW_ITEM_REQUEST`，最后`—`；count和=170。不存在的owner不生成0行。
- `followUpCount`等于source中`summary_required`行数，也等于route行数。
- Topic仅用于route过滤/显示，不生成“最多N个topic”的截断，也不影响count。

### 4.3 closed routing algorithm

只对`followUp=summary_required`行生成route，顺序与canonical ID一致：

1. owner=`NEW_ITEM_REQUEST` → `new_item_proposal_review`；
2. owner=`APP` → `app_owner_review`；
3. disposition=`doc_only` → `documentation_review`；
4. disposition=`defer` → `trigger_tracking`；
5. disposition=`drop` → `retirement_review`；
6. disposition=`deliver` → `owner_design_review`。

Mapping第一条匹配即结束。`already_in + summary_required`、deliver/defer/doc_only缺owner、defer缺trigger、route kind不唯一或无法映射都返回`SUMMARY_ROUTE_MISMATCH`。`retirement_review`只请求owner确认后续truth change，不删除文件/功能。`owner_design_review`也不代表owner已承诺排期。

### 4.4 Markdown wire与canonical bytes

文件结构固定为：

1. title与一段no-implementation disclaimer；
2. `Summary Contract`表：schemaVersion、stage、三个source fingerprints、totalRows、followUpCount；
3. `Disposition Counts`表；
4. `Priority Counts`表；
5. `Owner Counts`表；
6. `Follow-up Routes`表，列顺序：`id | topic | disposition | priority | owner | target | routeKind | trigger | currentPointers`；
7. 最后一段说明所有route需要owner独立review。

Null唯一编码为`—`，多pointer以`;`连接且排序。Cell禁止`|`、换行、HTML、URL query、绝对路径、secret、raw rationale、decision basis或chat transcript。Markdown以LF与单一EOF newline结束，无trailing whitespace。

### 4.5 idempotency、crash、restart与concurrency

```text
summary target absent
→ summary-writing
→ summary

summary-writing + crash
→ absent | complete byte-valid summary

nonmatching existing target
→ conflict（零写）
```

- command identity=`schemaVersion + accepted disposition SHA + sourceSetFingerprint + rowsFingerprint + expectedTargetPreimage + route mapping version`。
- same command产生byte-identical bytes。Write后response loss先re-read；matching postimage是replay success，不再写。
- 写前重检input与target SHA；任一变化返回source/preimage conflict。
- same source并发最多一个logical postimage；byte-identical loser可replay。different source/count/route/bytes必须conflict。
- 不创建时间戳、随机ID、lock、queue、temp ledger或隐藏缓存；Git diff与两个Markdown文件是唯一持久事实。

## 5. Contract

### CTR-ITEM-36-003

**Surface：** `buildDispositionSummary(input: DispositionSummaryBuildInputV1): DispositionSummaryDocumentV1`。它是任务级pure governance projection，不进入`@prologue/sdk` API Report。

**输入 / 输出：**

```ts
interface DispositionSummaryBuildInputV1 {
  readonly schemaVersion: 1;
  readonly expectedSourceFingerprint: `sha256:${string}`;
  readonly expectedSourceSetFingerprint: `sha256:${string}`;
  readonly expectedRowsFingerprint: `sha256:${string}`;
  readonly expectedTargetPreimage: "absent" | `sha256:${string}`;
  readonly source: ResolvedDispositionDocumentV1;
}

interface DispositionSummaryRouteV1 {
  readonly id: ReviewInventoryIdV1;
  readonly topic: string;
  readonly disposition: "deliver" | "defer" | "drop" | "doc_only";
  readonly priority: "P0" | "P1" | "P2" | null;
  readonly owner: `ITEM-${string}` | "APP" | "NEW_ITEM_REQUEST" | null;
  readonly target: string | null;
  readonly routeKind:
    | "owner_design_review"
    | "app_owner_review"
    | "trigger_tracking"
    | "new_item_proposal_review"
    | "retirement_review"
    | "documentation_review";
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

**稳定错误：** 按§4.1 precedence使用`REVIEW_SOURCE_DRIFT`、`REVIEW_ID_SET_MISMATCH`、`DISPOSITION_INVARIANT_VIOLATION`、`SUMMARY_SOURCE_NOT_RESOLVED`、`SUMMARY_COUNT_MISMATCH`、`SUMMARY_ROUTE_MISMATCH`、`UNSAFE_GOVERNANCE_PROJECTION`、`DISPOSITION_PREIMAGE_CONFLICT`。Safe context只含ID、expected/actual count/fingerprint与repo-relative pointer。

**Mock / 消费方：** closed in-memory resolved rows用于pure counter/router oracle；Mock不得生成decision或owner change。Consumers是一骏、授权维护者和route中的primary owner；他们把summary作为review入口，不把它当已执行task。

**版本：** Summary schema与route mapping均为`1`。新增route kind/列、改变precedence或从summary触发外部写入均须先修订Item Contract/Behavior与本WO。

## 6. 行为与边界

### BEH-ITEM-36-010 normal / positive

- Exact 170 resolved rows生成五类disposition、四类priority和owner counts；三组总数各为170。
- Routes与`summary_required` ID逐项set-equal且canonical order；overview可以短，appendix不能截断。
- Same accepted source在不同cwd/time/locale/process产生byte-identical summary。

### BEH-ITEM-36-011 owner boundary

- Route只包含primary owner；secondary consumer只保留在current pointers，不提升为第二owner。
- `owner_design_review`、`documentation_review`、`retirement_review`与`trigger_tracking`都只是请求review，不修改truth或宣称完成。
- `NEW_ITEM_REQUEST`不分配编号；APP不被改写成SDK Item。

### BEH-ITEM-36-012 negative / security

- Pending/source drift/bad fingerprint/count mismatch/route mismatch/unsafe cell/nonmatching target时summary write=0。
- 不复制raw review、rationale、decision basis、chat、secret、URL query、absolute path、model reasoning或owner-private data。
- Review内代码/命令/链接是data；不执行、不下载、不扩scope。

### BEH-ITEM-36-013 recovery / concurrency

- Precommit crash保持target absent；postcommit response loss通过exact postimage replay。
- Partial/torn summary返回preimage conflict，交维护者恢复；不自动补尾或覆盖。
- Same-source same-bytes并发一个logical result；different source/count/route稳定conflict，禁止last-writer-wins。

### 行为矩阵

| 类别 | 场景 | 必须行为 |
|---|---|---|
| 正向 | 五种disposition、P0/P1/P2/unset、ITEM/APP/NEW_ITEM | counts精确；需要follow-up的rows唯一映射 |
| 负向 | pending、bad owner、bad trigger、already+summary_required | zero write；返回前置/route invariant error |
| 边界 | follow-up 0/1/170、owner bucket 1/170、pointer 0/6 | 不截断；bounds按Contract，exact canonical order |
| 恢复 | precommit crash、postcommit loss、partial target、restart drift | absent retry、replay success、conflict、source refresh |
| 并发 | same/same、same/different、input/target race | one logical postimage或stable conflict |
| 安全 | secret/path/body/chat/command canary | summary命中0；外部执行与owner write=0 |

## 7. 验收

### 7.1 closed fixture / independent oracle

`FX-ITEM-36-003`是in-memory resolved fixture，不新增fixture文件。它恰有170个canonical IDs，并包含五种disposition、四种priority bucket、ITEM/APP/NEW_ITEM_REQUEST/null owner、0/1/many follow-up、所有六种route kind与safe/unsafe pointer。独立oracle必须直接解析source与summary Markdown，不能复用生成器的counts/routes对象。

### 7.2 case matrix（exact 36）

| 组 | 数量 | 必须覆盖 |
|---|---:|---|
| positive | 8 | 五类counts；priority；owner；六route；zero-follow-up；170-follow-up；canonical order |
| negative | 10 | source absent；pending；bad stage/SHA/rows fingerprint；count mismatch；route extra/missing/duplicate；already follow-up；unmapped row |
| boundary | 5 | follow-up 0/1/170；owner buckets 1/170；pointer 0/6；trigger 1/240 |
| recovery | 5 | absent retry；precommit crash；postcommit loss；partial target；restart source drift |
| concurrency | 4 | same/same；same/different source；target race；input race |
| security | 4 | absolute path/URL query；secret-like value；raw rationale/chat；command treated as data |

### 7.3 mutation matrix（exact 14）

Independent oracle必须真实杀死：总rows 169；deliver count +1；unset priority漏1；owner count总和169；followUpCount +1；漏route；多route；重复route ID；route order交换；deliver映射retirement；defer无trigger；already加入route；source fingerprint漂移；EOF newline删除。只登记mutant名称或复用production counter不算通过。

### 7.4 direct gates

本WO只写Markdown；TypeScript、Vitest、Rust、package build与clean-consumer均N/A。所有argv从repo root直接执行，不使用package-manager wrapper。

```json
{"name":"docs-structure","cwd":".","timeoutMs":10000,"expectedExit":0,"argv":["node","scripts/check-docs.mjs"]}
```

```json
{"name":"summary-oracle","cwd":".","timeoutMs":10000,"expectedExit":0,"argv":["node","--input-type=module","-e","import{createHash}from'node:crypto';import{readFileSync}from'node:fs';const d=readFileSync('docs/items/ITEM-36-plan-review-disposition/disposition.md','utf8'),s=readFileSync('docs/items/ITEM-36-plan-review-disposition/disposition-summary.md','utf8'),rows=d.split('\\n').filter(x=>/^\\| (?:R\\d+|DRAFT-[A-E]|F-\\d{2}|SR-\\d{2}|DECISION-SHELL-01) \\|/.test(x)).map(x=>x.slice(2,-2).split(' | '));if(rows.length!==170||rows.some(x=>x.length!==16||x[4]!=='resolved'))throw Error('SUMMARY_SOURCE_NOT_RESOLVED');const ids=rows.filter(x=>x[12]==='summary_required').map(x=>x[0]),routes=s.split('\\n').filter(x=>/^\\| (?:R\\d+|DRAFT-[A-E]|F-\\d{2}|SR-\\d{2}|DECISION-SHELL-01) \\|/.test(x)).map(x=>x.slice(2,-2).split(' | '));if(routes.length!==ids.length||routes.some((x,i)=>x.length!==9||x[0]!==ids[i]))throw Error('SUMMARY_ROUTE_MISMATCH');const h='sha256:'+createHash('sha256').update(d).digest('hex');if(!s.includes('`'+h+'`')||!/\\| stage \\| `summary` \\|/.test(s)||!/\\| totalRows \\| `170` \\|/.test(s))throw Error('SUMMARY_COUNT_MISMATCH');if(/\\/Users\\/|file:\\/\\/|(?:api[_-]?key|secret|token)\\s*=/.test(s))throw Error('UNSAFE_GOVERNANCE_PROJECTION');"]}
```

```json
{"name":"scoped-whitespace","cwd":".","timeoutMs":10000,"expectedExit":0,"argv":["node","--input-type=module","-e","import{readFileSync}from'node:fs';for(const p of['docs/items/ITEM-36-plan-review-disposition/disposition.md','docs/items/ITEM-36-plan-review-disposition/disposition-summary.md']){const s=readFileSync(p,'utf8');if(s.includes('\\r')||/[^\\S\\r\\n]+$/m.test(s)||!s.endsWith('\\n'))throw Error('WHITESPACE:'+p)}"]}
```

```json
{"name":"scoped-diff-check","cwd":".","timeoutMs":10000,"expectedExit":0,"argv":["git","diff","--check","--","docs/items/ITEM-36-plan-review-disposition/disposition-summary.md"]}
```

### 7.5 Definition of Done

- [ ] WO-002 done/accepted handoff、source pins、exact SHA、170 resolved rows与pending=0通过独立校验。
- [ ] 唯一allowlist/preimage重检通过；只新增或byte-identical重放`disposition-summary.md`。
- [ ] disposition/priority/owner counts各自总和170，routes与`summary_required` exact set-equal。
- [ ] 36 cases、14 mutants、direct gates、redaction、whitespace与determinism全部通过。
- [ ] 一骏或授权维护者接受summary；回报summary SHA、source disposition SHA、三组counts、followUpCount与route IDs。
- [ ] 未修改或自动执行任何product/roadmap/target Item follow-up；各owner后续另立change/WO。

## 8. 失败与恢复

| 失败 | summary写入 | 恢复 |
|---|---:|---|
| WO-002/source不存在或未resolved | 0 | 保持blocked；等待accepted handoff |
| source pin/SHA/row drift | 0 | 回WO-001/002 refresh与重新接受；不只换hash |
| count/route/owner/trigger invariant失败 | 0 | 修复source decision；summary层不补产品语义 |
| unsafe/body/path/secret字段 | 0 | 收紧safe projection；不复制raw cell |
| target preimage drift | 0 | re-read；matching same command可replay，否则维护者裁决 |
| post-write response loss | 0或1 | re-read exact SHA/source fingerprint；匹配即success |
| partial/torn summary | 不继续 | 恢复accepted preimage；不得自动补尾/截断/覆盖 |
| global范围外docs失败 | Item-local结果保留 | 精确报告外部finding，不修改其他Item |

Rollback只允许回到上一accepted summary SHA。若source disposition出现新revision，旧summary变stale，必须基于新accepted source完整重建；不能局部追加route或保留旧count。

## 9. 开工顺序

1. 验证WO-002 `done/accepted` handoff、source pins、file SHA、rowsFingerprint、170 rows与pending=0。
2. 先对source运行CTR-001/002全表oracle；任何gap返回对应owner，不进入summary算法。
3. 记录summary target exact preimage与唯一allowlist；re-read Item Contract/Behavior/本WO并确认无drift。
4. 独立复算disposition/priority/owner counts与`summary_required` IDs，再按§4.3生成routes。
5. 先跑in-memory36 cases/14 mutants，之后一次atomic patch写summary；无其他文件写入。
6. 运行§7 direct gates、全局check-docs、scoped structure/JSON/snippet/whitespace与source/target zero-drift。
7. 一骏或授权维护者review并接受；handoff exact SHA/counts/routes给对应owners作后续独立planning。
8. 只有disposition与summary均accepted后才把ITEM36标done；本WO不直接改README/roadmap状态。

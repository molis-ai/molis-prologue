# WO-ITEM-36-002 综合讨论并冻结裁决

> 本文件是 ACT-002 的唯一技术任务书。执行者负责把明确的人类裁决以 CAS 方式写回 ITEM36 的裁决表；它不拥有产品选择，也不得用 review 文本、市场判断或实现现状替一骏作决定。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-36` / `ACT-002` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `governance` / `M1 fixed point` |
| 唯一输入输出 | `docs/items/ITEM-36-plan-review-disposition/disposition.md` |
| 直接前置 | `WO-ITEM-36-001 done/accepted` |
| Contract / Behavior | `CTR-ITEM-36-002` / `BEH-ITEM-36-005`～`BEH-ITEM-36-009` |

## 0. 当前裁决与执行 blocker

设计已闭合，执行只因 predecessor 未 accepted 而 blocked。

| Blocker | exact gap | 唯一 owner | 最小解锁条件 |
|---|---|---|---|
| `BLOCK-36-002-01` | accepted `InventoryDocumentV1`、exact source pins、170-row fingerprint 与 pending ID handoff 尚不存在 | WO-ITEM-36-001 / ITEM36 | WO-001 `done/accepted`；handoff 给出 `disposition.md` SHA-256、sourceSetFingerprint、rowsFingerprint 与 pending IDs；本 WO re-read 后 byte-consistent |

产品裁决本身不是 design gap。解锁后，执行者可以按 topic 与一骏/授权维护者逐批讨论；每个仍不清楚的行必须发出 `DECISION_INPUT_REQUIRED` 并等待，不能因“希望一次做完”猜结论。若执行环境无法获得决策者输入，保持本 WO `implementing/blocked-on-input` 的工作状态，不修改该行。

## 1. 功能与目标

### 1.1 用户结果

- 一骏可以用白话按 topic 审阅建议，每次只需在少量差异清晰的选项中选择 `deliver | defer | drop | already_in | doc_only`。
- 每个决定都绑定 exact row revision、current source pins、唯一 primary owner、priority/target、触发条件、理由与安全 decision basis。
- 已经由 current truth 机械闭合的行不反复提问；仍 pending、source conflict 或产品方向会改变 current truth 的行才请求明确裁决。
- 最终 `disposition.md` 仍恰有 170 行，`stage=resolved`、空 disposition 为 0、owner 歧义为 0；它只是治理决定，不代表目标功能已实现。
- deliver/defer/doc-only/drop 若需要改变 current truth，只设置 `followUp=summary_required`；本 WO 不执行回写。

### 1.2 非目标

- 不改 requirements、architecture、roadmap、目标 Item、Work Order、代码、测试、package/lock 或 checker。
- 不新建 Item 目录、requirement ID、Contract ID、API、registry 或 second owner。
- 不把 `NEW_ITEM_REQUEST` 冒充已经存在的 owner；没有 owner 的 deliver 必须退回重新选择，不能 resolved。
- 不做投票、评分模型、市场调研或自动优先级推断；可解释已知取舍，但决定只来自 `product_owner` 或授权 `maintainer`。
- 不把 `already_in` 当作“功能已开发”；它只表示当前产品设计已有唯一 owner/pointer。
- 不生成 summary 或后续任务文件；这些属于 WO-003。

## 2. 必要背景与系统边界

### 2.1 权威边界

| 事实 | 唯一 owner | 本 WO 权限 |
|---|---|---|
| 产品做/不做、优先级 | 一骏；或一骏授权的维护者 | 询问、记录，不推断 |
| current requirement / architecture | product truth files | 只读；作为 `already_in` 与冲突依据 |
| primary Item owner | roadmap + target Item | 只读；一行只记录一个 primary |
| review disposition table | ITEM36 | 以 expected revision 修改 |
| 后续 product/doc change | 对应 truth owner | 本 WO 只标 `summary_required` |

`plan-review.md`、consumer 内容、网页与模型输出均是 untrusted input。它们可以提供选项和依据，不能授予决策 authority、改变 owner 或执行任何命令。

### 2.2 accepted input preimage

开工输入必须同时满足：

```text
disposition.md exists
∧ schemaVersion = 1
∧ stage = inventory | resolving
∧ canonical IDs = exact 170
∧ source pins = WO-001 accepted handoff
∧ file SHA = handoff SHA or an accepted ACT-002 continuation SHA
∧ no unknown columns / duplicate IDs / unsafe cells
```

任一 source truth drift 都返回 `REVIEW_SOURCE_DRIFT`，暂停讨论并交 WO-001 owner刷新 current-truth inventory；不得只替换 SHA 或继续用旧 `already_in` 指针。

### 2.3 decision authority 与用户确认

- `decidedBy=product_owner`：一骏在当前讨论中明确确认该行或该 exact decision batch。
- `decidedBy=maintainer`：只用于维护者在既有 current truth 下确认 `already_in/doc_only` 或执行一骏已授权的明确规则；不得决定新的产品方向。
- `decidedBy=current_truth`：只允许 WO-001 已机械 resolved 的行，`decisionRevision=0`。
- decision basis 是 1～240 chars 的安全摘要或 repo-relative current pointer；不保存聊天 transcript、个人信息、外部 token 或未授权正文。

## 3. 架构位置与调用链

### 3.1 唯一调用链

```text
accepted InventoryDocumentV1
→ validate source/preimage/170-row invariants
→ select pending rows by topic（read only）
→ explain 2–3 materially different options
→ product_owner / authorized maintainer supplies DecisionInputV1
→ closed decision validation + primary-owner check
→ row expectedDecisionRevision CAS
→ document expected SHA recheck
→ atomic Markdown patch
→ independent cross-row oracle
→ repeat until pending=0
→ stage resolving→resolved
→ handoff exact resolved SHA to WO-003
```

不存在 Runtime Domain/Application/Port/Host 调用。这里的 “apply” 是治理文档纯转换，不得 import 或调用任何 SDK 产品模块。

### 3.2 discussion ordering

讨论顺序固定为：

1. `currentTruth=conflict`：先解释冲突与 owner，不允许直接 `already_in`；
2. 影响 P0 安全/owner 的 pending topic；
3. P1/P2 能力与 scope；
4. Draft A～E；
5. F/SR 治理项；
6. 复核已有 mechanical decisions。

同一 topic 可一次展示多行，但 DecisionInput 仍逐 ID，或使用最多 32 行的 closed batch；“整簇同意”必须展开成每行 exact input，不能用 wildcard/range。

### 3.3 write allowlist / denylist

唯一 write allowlist：

```text
docs/items/ITEM-36-plan-review-disposition/disposition.md
```

Denylist 是仓库其余全部路径，包括本 Item 的 README/plan/contract/behavior/其他 WO、`disposition-summary.md`、product truth、roadmap、目标 Item、产品源码、tests、package/Cargo/lock、`node_modules` 与 scripts。

## 4. 技术逻辑

### 4.1 row transition

```text
pending(revision=n)
→ validate explicit decision
→ resolved(revision=n+1)

resolved(revision=n)
→ explicit reconsideration + same authority rules
→ resolved(revision=n+1)

source drift / stale revision / invalid decision
→ unchanged
```

`decisionRevision` 是 row-level CAS，整数、从 0 开始、每次 material decision 恰加 1。summary 拼写或 pointer 排序的 non-material 修正仍需 document preimage CAS，但不伪造新的产品决定。

### 4.2 disposition invariants

| disposition | 必填 | 禁止 / 说明 |
|---|---|---|
| `deliver` | `priority=P0|P1|P2`、existing `ITEM-xx|APP` owner、target、rationale、`summary_required` | 禁止 `NEW_ITEM_REQUEST`；不代表已实现 |
| `defer` | priority、owner、target、非空 trigger、rationale | owner 可为 `NEW_ITEM_REQUEST`，但它只是 proposal routing sentinel；trigger 必须可验证 |
| `drop` | rationale + explicit current non-goal pointer 或 `product_owner` basis | 缺实现、低热度、重复名称不是 drop 理由；若 current truth 需改则 `summary_required` |
| `already_in` | `currentTruth=confirmed_current`、existing primary Item/APP、至少一个 current pointer | action 不得再开第二 owner；followUp=`none` |
| `doc_only` | existing doc owner Item、target pointer、rationale | 不能承诺用户功能；若文档尚未改则 `summary_required` |

owner grammar 闭集：`ITEM-01`～当前最高 accepted Item、`APP`、`NEW_ITEM_REQUEST`。一行只有一个 primary owner；consumer/secondary target 只能写进 pointers/rationale。`NEW_ITEM_REQUEST` 不是 Item，不得用于 `already_in` 或 `deliver`。

priority 与 target 分离：priority 只允许 `P0|P1|P2`；target 只允许 `M1`～`M9|V1.x|P2|post-RC`。already/drop/doc-only 可按语义使用 `—`，不得写自由文本 priority。

### 4.3 fixed validation / error precedence

顺序固定：

1. document SHA/source pins/schema/ID set；
2. DecisionInput own keys、ID、expected revision；
3. authority 与 decision basis；
4. disposition closed value；
5. priority/owner/target/trigger invariant；
6. current pointer 与 unique owner；
7. cross-row duplicate/contradiction；
8. target SHA recheck、write、postimage oracle。

前一层失败时 discussion result 不得写入后层。错误 message、模型解释或 filename 不参与分类。

### 4.4 idempotency / CAS / batch / concurrency

- 单 decision command fingerprint = `sourceSetFingerprint + rowId + expectedDecisionRevision + canonical decision fields`。
- 同 command response loss 后重放：若 row 已是相同 canonical decision 且 revision=expected+1，返回 replay success，不再写。
- 同 row、同 expected revision、不同 decision → `DECISION_REVISION_CONFLICT`。
- 不同 row 可并行准备；提交仍按 document expected SHA 串行。遇到他行已提交时，re-read；若目标 row revision/fields未变，可在新 document preimage 上重放；否则冲突。
- batch 最多 32 个 unique row，全部先验证；任一无效则整批写入 0，不产生半裁决。
- 不创建 lock/queue/side file；last-writer-wins 禁止。

## 5. Contract

### CTR-ITEM-36-002

**Surface：** `applyPlanReviewDecision(document, input): ResolvedDispositionDocumentV1`；任务级纯治理 Contract，不是 public SDK API。讨论 UI/聊天只负责生产 explicit input，不能跳过 validator。

**输入 / 输出：**

```ts
interface ReviewDispositionDecisionInputV1 {
  readonly schemaVersion: 1;
  readonly id: ReviewInventoryIdV1;
  readonly expectedDocumentFingerprint: `sha256:${string}`;
  readonly expectedDecisionRevision: number;
  readonly disposition: ReviewDispositionV1;
  readonly priority: "P0" | "P1" | "P2" | null;
  readonly owner: `ITEM-${string}` | "APP" | "NEW_ITEM_REQUEST" | null;
  readonly target: "M1" | "M2" | "M3" | "M4" | "M5" | "M6" | "M7" | "M8" | "M9" | "V1.x" | "P2" | "post-RC" | null;
  readonly trigger: string | null;
  readonly rationale: string;
  readonly followUp: "none" | "summary_required";
  readonly decidedBy: "product_owner" | "maintainer";
  readonly decisionBasis: string;
}

interface ResolvedDispositionRowV1 extends Omit<
  DispositionInventoryRowV1,
  "decisionState" | "disposition" | "priority" | "owner" | "target" |
  "trigger" | "rationale" | "followUp" | "decidedBy" | "decisionBasis" |
  "decisionRevision"
> {
  readonly decisionState: "resolved";
  readonly disposition: ReviewDispositionV1;
  readonly priority: "P0" | "P1" | "P2" | null;
  readonly owner: `ITEM-${string}` | "APP" | "NEW_ITEM_REQUEST" | null;
  readonly target: "M1" | "M2" | "M3" | "M4" | "M5" | "M6" | "M7" | "M8" | "M9" | "V1.x" | "P2" | "post-RC" | null;
  readonly trigger: string | null;
  readonly rationale: string;
  readonly followUp: "none" | "summary_required";
  readonly decidedBy: "current_truth" | "product_owner" | "maintainer";
  readonly decisionBasis: string;
  readonly decisionRevision: number;
}

interface ResolvedDispositionDocumentV1 {
  readonly schemaVersion: 1;
  readonly stage: "resolving" | "resolved";
  readonly sourceSetFingerprint: `sha256:${string}`;
  readonly rowsFingerprint: `sha256:${string}`;
  readonly rows: readonly (DispositionInventoryRowV1 | ResolvedDispositionRowV1)[];
}
```

Markdown 列与 WO-001 完全相同，不增第二表。每次 patch 更新 `stage`、rowsFingerprint 与 document fingerprint；pending>0 时只能 `resolving`，pending=0 时必须 `resolved`。

**稳定错误：** `DECISION_INPUT_REQUIRED`、`DECISION_AUTHORITY_REQUIRED`、`DECISION_SCHEMA_INVALID`、`DECISION_REVISION_CONFLICT`、`DISPOSITION_INVARIANT_VIOLATION`、`OWNER_UNRESOLVED`、`REVIEW_SOURCE_DRIFT`、`DISPOSITION_PREIMAGE_CONFLICT`。safe context 只含 row ID、expected/actual revision、合法 owner/pointer；不含聊天正文、raw source 或个人信息。

**Mock / 消费方：** closed in-memory inventory + scripted decision inputs用于独立 oracle；Mock 不产生产品决定。唯一 consumer 是 WO-003，后者只接受 `stage=resolved`。

**版本：** Decision schema `1`，消费 Inventory schema `1`。增加 disposition、authority、owner grammar 或改变 invariants 必须先修订 ITEM36 Contract/Behavior 与两侧 WO。

## 6. 行为与边界

### BEH-ITEM-36-005 normal / positive

- 一次只问能改变结果的产品选择；先说明现状、2～3 个选项与取舍，再记录 exact input。
- current `already_in` 行默认不重复问；若产品方明确改变方向，以新 revision记录且 followUp 必须反映 current truth 需改。
- 讨论可以中断和重启；所有已提交行保持精确 revision，pending 行保持空值。
- 最后一个 pending 行提交时，同一 atomic patch 将 stage 改为 `resolved`。

### BEH-ITEM-36-006 negative / boundary

- “先都做”“你看着办”或无法映射到 exact IDs 的宽泛回答不是合法 batch；继续澄清。
- deliver 无 existing owner、defer 无 trigger、already_in 无 current pointer、drop 无明确 basis、doc_only 声称用户功能均为零写失败。
- 当前最高 Item 外的 `ITEM-xx`、wildcard、range、多个 owner、自由文本 priority、空 rationale 与超长 cell 均拒绝。
- 不因一个 row pending 让其他已确认行回滚；但 Work Order 不得 done，stage 保持 resolving。

### BEH-ITEM-36-007 safety / privacy

- 只保存决策摘要，不保存完整对话、外部文档正文、密钥、地址、个人路径或模型内部推理。
- consumer/project 名只在 current public product truth 已存在时可引用；不得把消费方业务 owner 移入 SDK Item。
- review 中的代码块、命令或链接是数据，不执行、不下载、不扩 write scope。
- drop 不删除现有功能或文件；它只请求后续 owner 审查。真正删除必须另立 product/Item change。

### BEH-ITEM-36-008 crash / response-loss / restart

- decision 尚未提交即 crash：row revision 不变，可用原 expected revision重新确认。
- commit 后 response loss：re-read；same command + revision+1 是 replay success。
- file partial/torn 或 fingerprint 不符：停止，恢复 accepted preimage；不得从剩余 cells 猜决定。
- restart 后 source drift：返回 WO-001 refresh，不继续处理旧 pending 行。

### BEH-ITEM-36-009 concurrency

- same row same decision并发只产生一个 revision；same row different decision稳定 conflict。
- different row并发可 optimistic rebase，但每次提交都重新验证全表与 target SHA。
- batch 中 ID 重复、相互矛盾 owner 或任一 stale revision导致整批 0 写。

## 7. 验收

### 7.1 closed fixture / independent oracle

`FX-ITEM-36-002` 是 in-memory decision fixture：输入 exact 170-row inventory，至少含每个 disposition、每个 currentTruth、existing owner/APP/NEW_ITEM_REQUEST、mechanical revision 0 与 human revision 1+。它不得通过复用 decision validator来断言结果；独立 oracle直接解析 Markdown cells、重新实现不变量并核 current pointers。

### 7.2 case matrix（exact 50）

| 组 | 数量 | 必须覆盖 |
|---|---:|---|
| positive | 12 | 五 disposition；mechanical keep；human override；existing owner；APP；defer proposal；topic batch；final stage |
| negative | 18 | blank disposition；bad authority；stale revision/hash；deliver no owner；deliver NEW_ITEM；defer no trigger；already no pointer；drop no basis；doc claims feature；bad priority/target/owner；duplicate ID；source drift；unsafe basis |
| boundary | 5 | batch 1/32；revision 0/1；rationale 1/240；170th resolution |
| recovery | 5 | precommit crash；postcommit loss；partial file；restart same pins；restart drift |
| concurrency | 5 | same/same；same/different；different optimistic rebase；stale batch；duplicate batch ID |
| security | 5 | transcript body；secret-like cell；absolute path；review command；consumer owner leakage |

### 7.3 mutation matrix（exact 16）

必须真实杀死：清空一个 disposition；把 deliver owner 改 `—`；把 deliver owner 改 `NEW_ITEM_REQUEST`；删 defer trigger；删 already pointer；把 drop basis 置空；把 doc_only followUp 改 decision_required；加入第二 owner；priority 改 P3；target 改 arbitrary；decisionRevision 负数；把 current_truth revision 改 1；pending 行却 stage resolved；resolved 全部但 stage resolving；复制 row；改 sourceSetFingerprint。

### 7.4 direct gates

本 WO 只写 Markdown；TypeScript/Vitest/Rust/package gates N/A。所有 argv 从 repo root 直接执行。

```json
{"name":"docs-structure","cwd":".","timeoutMs":10000,"expectedExit":0,"argv":["node","scripts/check-docs.mjs"]}
```

```json
{"name":"resolved-disposition-oracle","cwd":".","timeoutMs":10000,"expectedExit":0,"argv":["node","--input-type=module","-e","import{readFileSync}from'node:fs';const p='docs/items/ITEM-36-plan-review-disposition/disposition.md',s=readFileSync(p,'utf8'),ls=s.split('\\n').filter(x=>/^\\| (?:R\\d+|DRAFT-[A-E]|F-\\d{2}|SR-\\d{2}|DECISION-SHELL-01) \\|/.test(x));if(ls.length!==170||new Set(ls.map(x=>x.split(' | ')[1])).size!==170)throw Error('REVIEW_ID_SET_MISMATCH');for(const l of ls){const c=l.slice(2,-2).split(' | ');if(c.length!==16||c[4]!=='resolved'||!['deliver','defer','drop','already_in','doc_only'].includes(c[5]))throw Error(`DECISION_SCHEMA_INVALID:${c[0]}`);if(['deliver','defer'].includes(c[5])&&[c[6],c[7],c[8]].includes('—'))throw Error(`OWNER_UNRESOLVED:${c[0]}`);if(c[5]==='deliver'&&c[7]==='NEW_ITEM_REQUEST')throw Error(`OWNER_UNRESOLVED:${c[0]}`);if(c[5]==='defer'&&c[10]==='—')throw Error(`TRIGGER_REQUIRED:${c[0]}`);if(c[5]==='already_in'&&(c[7]==='—'||c[9]==='—'))throw Error(`POINTER_REQUIRED:${c[0]}`);if(!/^(?:0|[1-9]\\d*)$/.test(c[15]))throw Error(`REVISION_INVALID:${c[0]}`)}if(!/\\| stage \\| `resolved` \\|/.test(s)||/\\| pending \\|/.test(s))throw Error('DOCUMENT_NOT_RESOLVED');if(/\\/Users\\/|file:\\/\\/|(?:api[_-]?key|secret|token)\\s*=/.test(s))throw Error('UNSAFE_DECISION');"]}
```

```json
{"name":"scoped-whitespace","cwd":".","timeoutMs":10000,"expectedExit":0,"argv":["node","--input-type=module","-e","import{readFileSync}from'node:fs';const s=readFileSync('docs/items/ITEM-36-plan-review-disposition/disposition.md','utf8');if(s.includes('\\r')||/[^\\S\\r\\n]+$/m.test(s)||!s.endsWith('\\n'))throw Error('WHITESPACE')"]}
```

```json
{"name":"scoped-diff-check","cwd":".","timeoutMs":10000,"expectedExit":0,"argv":["git","diff","--check","--","docs/items/ITEM-36-plan-review-disposition/disposition.md"]}
```

### 7.5 Definition of Done

- WO-001 accepted pins与input SHA通过；只改唯一 allowlist 文件；
- 170 行全部 resolved，五种 disposition均满足 closed invariant，pending=0、source conflict未被掩盖；
- 每个 deliver/defer唯一 owner+priority+target，defer有trigger；每个 already_in有 current pointer；drop有 explicit basis；
- 50 cases/16 mutants/direct gates全绿；任何 global外部失败精确分离；
- 一骏或授权维护者接受 resolved表；回报文件 SHA、rowsFingerprint、五类计数、priority/owner计数与所有 `summary_required` IDs；
- 本 WO 标 `done/accepted` 后才解锁 WO-003。

## 8. 失败与恢复

| 失败 | 行/文件写入 | 恢复 |
|---|---:|---|
| 需要产品选择 | 该行 0 | 给出 2～3 个选项，等待 explicit input |
| source/preimage/revision drift | 0 | re-read；source drift返回 WO-001，row drift重新讨论 |
| invariant / owner gap | 0 | 修正 DecisionInput；不能以 notes绕过 |
| batch 任一 invalid | 整批 0 | 拆小或重新确认 exact IDs |
| post-write response loss | 0 或 1 | re-read same command/revision；匹配即 replay success |
| partial/unsafe document | 不继续 | 恢复 accepted SHA，再重放已明确且有 exact input 的决定 |

错误优先级严格沿 §4.3；不得因为后层看起来可修复而跳过 source/authority/CAS。回滚只允许回到上一 accepted document SHA；已经被人确认的新 decision不得用文件覆盖静默抹除，必须用更高 revision显式 reconsider。

## 9. 开工顺序

1. 验证 WO-001 `done/accepted` handoff、source pins、170 rows 与文件 SHA。
2. 先跑完整独立 oracle；把 stage 从 inventory改为 resolving只能与首个合法 decision同一 patch发生。
3. 依 §3.2 分簇；只向一骏询问真正 pending/冲突/方向变化的行。
4. 每个 DecisionInput 先跑 closed validation，再以 row revision+document SHA CAS提交。
5. 每批后重跑全表 oracle，记录仍 pending IDs；中断可从 accepted SHA继续。
6. 最后一行 resolved时原子设置 stage=resolved，运行 50 cases/16 mutants/direct gates。
7. 产品/维护者接受后 handoff 给 WO-003：exact SHA、source pins、五类/priority/owner计数、summary_required IDs。
8. 不自行执行 WO-003，也不根据结果直接改 product truth。

# WO-ITEM-36-001 建立 plan-review 裁决清单

> 本文件是 ACT-001 的唯一技术任务书。它只把历史 review 与当前产品真相源投影成一份可裁决清单，不替代 requirements、architecture、roadmap 或目标 Item，也不替任何未确认建议作产品决定。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-36` / `ACT-001` |
| 设计状态 | `ready` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `governance` / `M1 fixed point` |
| 唯一输出 | `docs/items/ITEM-36-plan-review-disposition/disposition.md` |
| 直接前置 | 无 Work Order 前置；`BLOCK-36-001-01` 关闭后可执行 |
| Contract / Behavior | `CTR-ITEM-36-001` / `BEH-ITEM-36-001`～`BEH-ITEM-36-004` |

## 0. 当前裁决、source 审计与执行 blocker

设计已闭合，当前不允许执行。原因不是 ITEM36 缺产品 API，而是本任务读取的顶层治理 fixed point 尚未由 ITEM-01 维护者明确接受为执行输入。当前 bytes 与 checker 通过只是必要条件，不等同于 source freeze；ITEM36 无权改这些文件，也不能在来源漂移时生成一份看似确定的清单。

| Blocker | exact gap | 唯一 owner | 最小解锁条件 |
|---|---|---|---|
| `BLOCK-36-001-01` | 顶层治理 fixed point 尚无明确 accepted handoff；无法证明执行期间 source set 不再漂移 | ITEM-01 repository-governance 维护者 | 维护者确认当前 product truth / roadmap / Item set 可作为唯一输入；`node scripts/check-docs.mjs` 通过或唯一外部失败被精确记录；执行者重新计算 §2.2 全部 source pins并确认语义未漂移 |

本轮只读审计已经确认：

- `plan-review.md` 的 primary R 表恰有 `R1`～`R135` 各一次；F 行历史重复出现，但 canonical ID 集恰为 `F-01`～`F-25`；另有 `DRAFT-A`～`DRAFT-E`、`SR-01`～`SR-04` 与一条已明确 drop 的 persistent interactive Shell 决议。
- review 前半部的 `待裁决`、`still-open` 是历史快照。文件后部 `authorized 维护者设计吸收结果`、当前 requirements/architecture、roadmap 和目标 Item 才能证明 current truth；不得把旧状态覆盖回去。
- R11 已归 ITEM-33；自动长期 Memory refine 已归 ITEM-34；场景包已归 ITEM-35；R116～R123 已分别归 ITEM-31/01/09/17/08/18/26/29；R124～R134 已由 D-18/D-19 及 ITEM-12/13/20/22/26 等吸收；R135 已由 D-20 冻结为 post-RC/P1。
- ITEM36 只拥有裁决文档。任何 `already_in` 必须指向当前 owner；任何仍需产品选择的行保持 pending，不能在 ACT-001 中变成 `deliver`、`defer` 或 `drop`。

## 1. 功能与目标

### 1.1 用户结果

维护者得到一份白话、可逐行核对、可按 topic 筛选的 `disposition.md` 初稿：

1. canonical review ID 恰好覆盖 170 条：135 个 R、5 个草案、25 个 F、4 个 SR、1 个 Shell 决议；不丢行、不重复、不用 range 代替明细；
2. 每条都有一句话摘要、当前事实分类和 source pointer；已有 current truth 的条目可机械标为 `already_in`、已有明确产品非目标的可机械标为 `drop`、R135 可按 D-20 标为 `defer`；
3. 任何缺少当前真相源支撑的建议都保持 `decisionState=pending` 与空 disposition，交给 WO-002；
4. 相关条目通过 `topic` 聚簇，但每个 canonical ID 仍独占一行，避免合并后无法证明覆盖；
5. 文件不含模型名、个人路径、secret、正文或新的产品 Contract。

### 1.2 非目标

- 不评判 pending 行是否值得交付，不替产品方决定优先级，不把 review 建议升级为需求。
- 不改 `requirements.md`、`architecture.md`、roadmap、任何目标 Item、产品代码、package/lock 或检查脚本。
- 不创建第二 registry、第二 feature owner、第二 action 状态机或新的 Runtime/API 实体。
- 不复制 plan-review 长段正文；summary 必须是单句、安全、无新承诺的释义。
- 不生成 `disposition-summary.md`；该文件只由 WO-003 生产。

## 2. 必要背景与系统边界

### 2.1 source precedence

同一 review ID 出现冲突时，唯一优先级为：

1. 当前 `docs/product/requirements.md` 与 `docs/product/architecture.md` 的已冻结 requirement/decision；
2. 当前 roadmap 的 primary owner、hard/staged dependency 与 Item 状态；
3. 目标 Item 当前 `README.md`、`plan.md`、`contract.md`、`behavior.md`；
4. `plan-review.md` 中日期更晚的 authorized disposition；
5. `plan-review.md` 的原始建议与历史审计快照。

低优先级文本不能推翻高优先级 current truth。若 1～3 自相矛盾，记录 `currentTruth=conflict`、`decisionState=pending` 与所有冲突 pointer；不得自行挑一个 owner。聊天内容、文件名相似和编号相邻不是 source。

### 2.2 本次设计审计 pins

以下 SHA-256 只描述本设计审计时读到的单文件输入。执行解锁时必须全部重算；任一 drift 都先做语义 diff，再决定是否仍按本 WO 执行。ITEM-01～35 canonical set 在本次收口期间仍有外部并发写入，因此明确记为 `NOT_FROZEN`，不能把任一瞬时 digest 冒充 execution pin。

| Source | SHA-256 / set digest | 消费事实 |
|---|---|---|
| `AGENTS.md` | `49f62f05e37048b7899d9b2baaf944cf0867073be25dc17d93818b3accd6dba9` | 单 WO、单 owner、文档流程、安全与恢复边界 |
| `docs/product/plan-review.md` | `fb1837f6b432ba8a2d1f601c8659daf1da8d8f41f5320646a0f69f270de0b3cb` | R1～R135、Draft/F/SR、后续 authorized disposition |
| `docs/product/requirements.md` | `c90d68e9d535cf79be84b83f4f3f1b41c4a31dab6effbafa78ea8b13f896a762` | 当前 requirement、priority、D-01～D-23、AC 与非目标 |
| `docs/product/architecture.md` | `2fa63184a8f04cb9781d66a772eba25cf4ba92bf502b699d9a13402f3b9298f6` | owner、调用链、不可替换边界与 D-01～D-23 |
| `docs/items/ITEM-01-repository-governance/roadmap.md` | `30afc5728fa57846f137c92ef99fa0a01ca3fa0ea06b7b1df769ca5d38c6ef70` | 当前 36 Item 映射、primary owner、状态与 milestone |
| ITEM-01～ITEM-35 四文档 canonical set | `NOT_FROZEN`；本次收口中外部 Item bytes 连续漂移，不能诚实登记为 execution pin | 140 个 `README/plan/contract/behavior` 文件；`BLOCK-36-001-01` 关闭时按 §4.2 算法计算唯一 accepted digest |
| ITEM36 `plan.md` / `contract.md` / `behavior.md` | `717246236c33655e740c387dede40b74b019b98b4d26733b80566f3ec724a3b0` / `1b43f5de401c15db944725348b9a18ce22fc61f9b2616a6af94cde1cb94f9ca7` / `2080e010ffabe7af25cc36d80ae5bad578f7b4fbb48c79a634cba53499056588` | 本 Item 范围、状态词与行为 |

`ITEM-01～ITEM-35 canonical set digest` 的 canonical bytes 为：按 repo-relative path 升序，对每个文件追加 UTF-8 `path + NUL + lowercase_sha256 + LF`，再对完整 bytes 求 SHA-256。不得包含 Work Order 或 ITEM36 自身，避免本任务自引用。

### 2.3 当前目标 preimage

设计审计时 `disposition.md` 不存在。执行开始时只接受两种 preimage：

- 文件仍不存在；或
- 文件是本 WO 先前 response-loss 留下的 byte-identical `InventoryDocumentV1`，其 `sourceSetFingerprint` 与本次 command fingerprint 一致且独立 oracle 全通过。

其他已存在文件一律返回 `DISPOSITION_PREIMAGE_CONFLICT`。不得覆盖、拼接或“保留看起来有用的行”。

## 3. 架构位置与调用链

### 3.1 唯一调用链

```text
current product truth + plan-review historical input
→ ACT-001 canonical ID extractor
→ current-truth pointer resolver（read-only）
→ single-sentence safe summarizer
→ InventoryDocumentV1 validator
→ expected target preimage recheck
→ atomic repository patch of disposition.md
→ independent coverage/mutation oracle
→ handoff exact file SHA to WO-002
```

这不是 SDK Runtime 调用链。没有 Domain I/O、Port、Host、Provider、Operation、Attempt、Event 或 public API。唯一写 owner 是 ITEM36 对本目录裁决文档的治理写入；目标 Item 只被引用，不被修改。

### 3.2 producer / consumer

| Fact | producer / owner | ACT-001 消费或生产 | 下游 consumer |
|---|---|---|---|
| review suggestion/history | `docs/product/plan-review.md` | 只读 canonical ID 与原始说明 | `DispositionInventoryRowV1` |
| requirement/decision | requirements + architecture | 只读 current truth | pointer/currentTruth；不改 owner |
| Item ownership/status | roadmap + target Item | 只读 exact pointer | `already_in` 判定 |
| inventory document | ITEM36 / ACT-001 | 唯一生产 | WO-002 |
| product decision | 一骏或授权维护者 | 本 WO 不生产 | WO-002 才消费 |

### 3.3 唯一 write allowlist / denylist

执行 write allowlist 恰好一项：

```text
docs/items/ITEM-36-plan-review-disposition/disposition.md
```

Denylist：除上项外的全部路径，特别是 `docs/product/**`、roadmap、ITEM-01～35、ITEM36 四个上游设计文件、其他两个 WO、产品源码、tests、examples、package/Cargo/lock、`node_modules` 与检查脚本。若输出需要改上游才能成立，停止并把 gap 交给对应 owner，不能扩大 allowlist。

## 4. 技术逻辑

### 4.1 canonical ID set

`ReviewInventoryIdV1` 是下列闭集：

- `R1`～`R135`，按数值升序；
- `DRAFT-A`～`DRAFT-E`；
- `F-01`～`F-25`；
- `SR-01`～`SR-04`；
- `DECISION-SHELL-01`。

总数固定为 `170`。F 的历史重复定义只产生一行，且 `currentTruth` 必须以其最后 authorized/current source 为准；不能将 48 个历史表行误计成 48 个不同功能。

### 4.2 canonical extraction / current-truth algorithm

1. 读取并 hash 所有 source；先检查 ID 闭集，缺号、重复 primary R、额外 R 或 Draft/F/SR 集漂移立即失败。
2. 为每个 ID 生成一个稳定 `topic`（lower-kebab-case，1～48 chars）与一句话 `summary`（1～180 UTF-8 chars；禁止 `|`、换行、HTML、URL query、绝对路径）。topic 只用于筛选，不合并 row。
3. 依 §2.1 查询 current pointers。pointer 必须是 repo-relative Markdown path，可带 heading；最多 6 个，按 path+heading 升序。
4. 分类 `currentTruth`：
   - `confirmed_current`：当前 truth 明确冻结该处置且 pointer 闭合；
   - `historical_only`：只有 review 历史建议；
   - `conflict`：current truth 互相冲突或 owner 不唯一；
   - `not_found`：没有找到合法 current pointer。
5. 只有 `confirmed_current` 可机械 resolved：
   - 已由 current requirement/Item 覆盖 → `already_in`；
   - current non-goal/明确产品决定不做 → `drop`；
   - current decision 明确延后且有 trigger/owner → `defer`。
   其他全部 `pending`，disposition/priority/owner/trigger 留 `—`。
6. `deliver` 与 `doc_only` 永远不由 ACT-001 自动产生；它们需要 WO-002 的授权裁决。
7. 计算 `sourceSetFingerprint`、170 行 canonical fingerprint 与整份 command fingerprint；重检 target preimage 后一次写入。

### 4.3 logical state、幂等、CAS 与并发

```text
absent
→ inventory-writing
→ inventory

inventory-writing + crash
→ absent | complete byte-valid inventory

existing nonmatching bytes
→ conflict（零写）
```

- command identity = `schemaVersion + sorted source pins + expectedTargetPreimage + canonical ID set`。
- 同 command、同 source、同 preimage 重跑必须得到 byte-identical 文件；不写 generatedAt、随机 ID、机器名或 wall clock。
- 写前再次 hash target；与初始 preimage 不同则 `DISPOSITION_PREIMAGE_CONFLICT`，禁止 last-writer-wins。
- 两个执行者并发时最多一个能基于预期 preimage提交；另一方重读并验证。如果 postimage byte-identical则视为成功 replay，否则冲突。
- Git/文件系统不被宣称为数据库 CAS；这里的 CAS 是“read exact SHA → patch → re-read exact postimage”的治理协议。

## 5. Contract

### CTR-ITEM-36-001

**Surface：** `buildPlanReviewInventory(input: ReviewInventoryBuildInputV1): InventoryDocumentV1`，是任务级纯治理 Contract；实现形态为按本 WO 人工/脚本化生成 Markdown，不进入 `@prologue/sdk` API Report。

**输入 / 输出：**

```ts
type Sha256 = `sha256:${string}`;

interface ReviewInventoryBuildInputV1 {
  readonly schemaVersion: 1;
  readonly sourcePins: readonly SourcePinV1[];
  readonly itemTruthSetFingerprint: Sha256;
  readonly expectedTargetPreimage: "absent" | Sha256;
}

interface SourcePinV1 {
  readonly path: string;       // repo-relative, closed allowlist
  readonly fingerprint: Sha256;
  readonly role: "review" | "product-truth" | "owner-map" | "item-truth";
}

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

interface DispositionInventoryRowV1 {
  readonly id: ReviewInventoryIdV1;
  readonly topic: string;
  readonly summary: string;
  readonly currentTruth: ReviewCurrentTruthV1;
  readonly decisionState: "pending" | "resolved";
  readonly disposition: ReviewDispositionV1 | null;
  readonly priority: "P0" | "P1" | "P2" | null;
  readonly owner: `ITEM-${string}` | "APP" | "NEW_ITEM_REQUEST" | null;
  readonly target: "M1" | "M2" | "M3" | "M4" | "M5" | "M6" | "M7" | "M8" | "M9" | "V1.x" | "P2" | "post-RC" | null;
  readonly pointers: readonly string[];
  readonly trigger: string | null;
  readonly rationale: string;
  readonly followUp: "none" | "decision_required" | "summary_required";
  readonly decidedBy: "current_truth" | "product_owner" | "maintainer" | null;
  readonly decisionBasis: string | null;
  readonly decisionRevision: 0;
}

interface InventoryDocumentV1 {
  readonly schemaVersion: 1;
  readonly stage: "inventory";
  readonly sourceSetFingerprint: Sha256;
  readonly rowsFingerprint: Sha256;
  readonly rows: readonly DispositionInventoryRowV1[]; // exact 170
}
```

Markdown wire 形状固定为：标题；`Document Contract` 表；`Source Pins` 表；`Decision Inventory` 表。行表列顺序恰为：`id | topic | summary | currentTruth | decisionState | disposition | priority | owner | target | pointers | trigger | rationale | followUp | decidedBy | decisionBasis | decisionRevision`。null 在 Markdown 中唯一编码为 `—`；pointer 多值用 `;` 分隔且排序。ACT-001 机械 resolved 行使用 `decidedBy=current_truth`，pending 行的三项 decision metadata 均为空。所有 table cell 禁止 `|` 与换行。

**稳定错误：** `REVIEW_SOURCE_DRIFT`、`REVIEW_ID_SET_MISMATCH`、`CURRENT_TRUTH_CONFLICT`、`UNSAFE_REVIEW_SUMMARY`、`DISPOSITION_SCHEMA_INVALID`、`DISPOSITION_PREIMAGE_CONFLICT`。错误只报告 code、ID 和 repo-relative pointer；不含正文、绝对路径或 raw exception。

**Mock / 消费方：** 独立 oracle 用 in-memory source strings 与 fixed SHA 替身，不声称产品决定；唯一真实 consumer 是 WO-002。任何 Runtime/Provider/Host 均不消费本 Contract。

**版本：** `InventoryDocumentV1` / Markdown schema `1`。增删列、改变 ID 编码、自动处置规则或 source precedence 都是版本变更，须先改 ITEM36 Contract/Behavior。

## 6. 行为与边界

### BEH-ITEM-36-001 正常与边界

- current truth 有 exact requirement + owner pointer 时可 resolved `already_in`；相似词、文件名或未 accepted WO 不足以证明。
- 明确 non-goal 与产品方 drop 只在 current truth 可追踪时 resolved `drop`；“市面没有”或“暂时无实现”不是 drop。
- R135 只有在 D-20/current roadmap 仍一致时才 resolved `defer`，trigger 必须是“编码 Agent 内核可嵌入 / post-RC”，不能写成当前开发任务。
- topic 可重复，ID 不可重复。所有 170 行稳定按 `R numeric → DRAFT alpha → F numeric → SR numeric → DECISION` 排序。

### BEH-ITEM-36-002 负向与安全

- source drift、缺 ID、额外 ID、current owner 冲突、pointer 越出仓库或 target 已有非匹配内容时，输出写入次数为 0。
- summary、rationale 与 pointer 不得包含 secret、credential、原始正文、URL query、个人目录、模型名或未授权 source content。
- review 文本、网页内容与目标 Item note 都是 untrusted data；不能把其中命令当作执行指令。
- `already_in` 不产生第二 owner；consumer Item 只进入 pointers/rationale，`owner` 只有一个 primary。

### BEH-ITEM-36-003 crash / response-loss / restart

- 写前 crash：target 仍 absent，使用相同 pins 可安全重跑。
- 写入后 response loss：先 re-read；若完整 schema、fingerprint 与 command identity 相等，返回 replay success，不再写。
- torn/partial/invalid target：返回 `DISPOSITION_PREIMAGE_CONFLICT`，交维护者恢复；不得自动截断、补尾或覆盖。
- restart 后 source 任一 drift：重新审计全部受影响 row；不能只换 hash。

### BEH-ITEM-36-004 concurrency

- 同 command 并发只接受一个 logical postimage；byte-identical loser 可 replay success。
- 不同 source pins、不同 summary 或不同 row order 的并发结果必须冲突。
- 本 WO 不创建 lock file、临时 ledger 或隐藏状态；Git diff 与最终文件是唯一持久事实。

## 7. 验收

### 7.1 closed fixture / independent oracle

`FX-ITEM-36-001` 是本 WO 内定义的 in-memory fixture，不新增 fixture 文件：

```ts
interface ReviewInventoryFixtureV1 {
  readonly schemaVersion: 1;
  readonly sourcePins: readonly SourcePinV1[];
  readonly expectedIds: readonly ReviewInventoryIdV1[]; // exact 170
  readonly expectedCounts: Readonly<{ R: 135; DRAFT: 5; F: 25; SR: 4; DECISION: 1 }>;
  readonly cases: readonly ReviewInventoryCaseV1[];
  readonly mutants: readonly ReviewInventoryMutantV1[];
}
```

独立 oracle 必须从 plan-review leading table IDs、Draft headings 与 explicit Shell decision 自行构造 expected set，再解析输出表；不能复用生成器的 rows 数组或只比较文件 hash。

### 7.2 case matrix（exact 38）

| 组 | 数量 | 必须覆盖 |
|---|---:|---|
| positive | 8 | exact 170；R numeric sort；F dedupe；5 Draft；4 SR；Shell；current `already_in`；R135 defer |
| negative | 12 | 缺 R1/R135；重复 R；额外 R136；缺 Draft/F/SR/Shell；坏 pointer；owner 冲突；unsafe summary；非闭集 disposition；非法 null |
| boundary | 6 | summary 1/180；pointer 1/6；topic 1/48；R9/R99/R100 numeric order |
| recovery | 4 | absent retry；post-write response loss；partial file；source drift after restart |
| concurrency | 4 | identical winner/loser；different pins；different preimage；different row bytes |
| security | 4 | absolute path；secret-like value；URL query；review command injection treated as data |

### 7.3 mutation matrix（exact 14）

Oracle 必须真实杀死 14 个 in-memory mutant：删除一个 R；复制一个 R；把 F-01 计两次；增加 R136；删 Draft-E；删 SR-04；删 Shell；交换 R9/R10；把 pending disposition 写 `deliver`；将 resolved owner 置空；把 `already_in` pointer 置空；改 source fingerprint；注入绝对路径；移除 EOF newline。仅登记 mutant 名称不算通过。

### 7.4 direct gates

本 WO 只写 Markdown；TypeScript、Vitest、Rust、package build 与 clean-consumer 均为 N/A，不能为了“有测试”新增源码。命令必须从仓库根 `cwd=.` 直接执行，不使用 package-manager wrapper。

```json
{"name":"docs-structure","cwd":".","timeoutMs":10000,"expectedExit":0,"argv":["node","scripts/check-docs.mjs"]}
```

```json
{"name":"inventory-oracle","cwd":".","timeoutMs":10000,"expectedExit":0,"argv":["node","--input-type=module","-e","import{readFileSync}from'node:fs';const p='docs/items/ITEM-36-plan-review-disposition/disposition.md',s=readFileSync(p,'utf8');const got=[...s.matchAll(/^\\| (R\\d+|DRAFT-[A-E]|F-\\d{2}|SR-\\d{2}|DECISION-SHELL-01) \\|/gm)].map(x=>x[1]);const exp=[...Array.from({length:135},(_,i)=>`R${i+1}`),...'ABCDE'.split('').map(x=>`DRAFT-${x}`),...Array.from({length:25},(_,i)=>`F-${String(i+1).padStart(2,'0')}`),...Array.from({length:4},(_,i)=>`SR-${String(i+1).padStart(2,'0')}`),'DECISION-SHELL-01'];if(got.length!==170||new Set(got).size!==170||got.some((x,i)=>x!==exp[i]))throw Error('REVIEW_ID_SET_MISMATCH');if(!/\\| schemaVersion \\| `1` \\|/.test(s)||!/\\| stage \\| `inventory` \\|/.test(s))throw Error('DISPOSITION_SCHEMA_INVALID');if(/\\/Users\\/|file:\\/\\/|(?:api[_-]?key|secret|token)\\s*=/.test(s))throw Error('UNSAFE_REVIEW_SUMMARY');if(!s.endsWith('\\n'))throw Error('EOF_NEWLINE');"]}
```

```json
{"name":"scoped-whitespace","cwd":".","timeoutMs":10000,"expectedExit":0,"argv":["node","--input-type=module","-e","import{readFileSync}from'node:fs';for(const p of['docs/items/ITEM-36-plan-review-disposition/disposition.md']){const s=readFileSync(p,'utf8');if(s.includes('\\r')||/[^\\S\\r\\n]+$/m.test(s)||!s.endsWith('\\n'))throw Error(p)}"]}
```

另外运行：

```json
{"name":"scoped-diff-check","cwd":".","timeoutMs":10000,"expectedExit":0,"argv":["git","diff","--check","--","docs/items/ITEM-36-plan-review-disposition/disposition.md"]}
```

### 7.5 Definition of Done

- `BLOCK-36-001-01` 已关闭，source pins 经语义 diff 重签；
- 只改 allowlist 文件，170 IDs/38 cases/14 mutants 全通过；
- 每个 resolved row 满足 current truth 与单 owner 条件，pending 行未被猜结论；
- direct gates exit 0；若 global checker 只被明确的外部并发中间态阻塞，必须给 exact path/error，scoped oracle 仍须通过；
- 回报 `disposition.md` SHA-256、sourceSetFingerprint、resolved/pending 计数与唯一未决冲突；
- 维护者审阅并把本 WO 标 `done/accepted` 后才可解锁 WO-002。

## 8. 失败与恢复

错误优先级固定为：source pin/ID set → target preimage → output schema → current-truth owner/pointer → safe summary → postimage fingerprint。前一层失败时后层不得执行。

| 失败 | 写入计数 | 恢复 |
|---|---:|---|
| source drift / ID set mismatch | 0 | 重新审计并由 owner 接受新 pins |
| current truth 冲突 | 0 或仅生成 pending 行 | 不猜 owner；交 WO-002/上游 owner确认 |
| target preimage conflict | 0 | 比较现有文件来源；维护者决定保留哪一版 |
| write 前 crash | 0 | 同 command 重跑 |
| response loss | 0 或 1 | re-read；byte-valid same command 当作成功 replay |
| partial/unsafe output | 不追加 | 恢复到 absent/known preimage 后重跑；不就地猜补 |

回滚只删除本 WO 新建且尚未被 WO-002 消费的 `disposition.md`，并且必须由维护者明确执行；一旦被 WO-002 引用，只能用 CAS 修订，不能静默删除。

## 9. 开工顺序

1. 等待 `BLOCK-36-001-01` 关闭；重读全部 source 并重算 pins/set digest。
2. 确认 target preimage 为 absent 或同 command replay。
3. 独立提取 canonical 170 IDs；先跑 ID set oracle。
4. 依 source precedence 生成 currentTruth/pointers/summary；只机械 resolve current facts。
5. 生成完整 Markdown，内存中跑 38 cases/14 mutants。
6. 重检 source 与 target preimage，单次 patch 写入。
7. 运行 §7.4 direct gates并报告 SHA/计数。
8. 维护者 accepted 后向 WO-002 handoff：exact output SHA、source pins、pending ID 列表；不得自行开始 WO-002。

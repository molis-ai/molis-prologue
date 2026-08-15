# WO-ITEM-17-017 Child/Subagent permission current owner readiness

> 本文件只冻结 child `subagent-run` 的 owner responsibility 与解除条件；当前不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-17` / `ACT-ITEM-17-017` / `CTR-ITEM-17-018` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M5` |
| 覆盖 | `A-18/C-09/P-01/P-06/P-07/SEC-10`；Architecture §10；不新增requirement ID |
| 迁移分类 | `全新实现`；只借鉴Adeptify与ITEM-04的owner/CAS/replay/restart姿势，不复制源码 |

## 当前结论

**不可开始开发。** child/Subagent context的唯一locator与current permission write owner已经收敛为ITEM-17 `ExactRef<"subagent-run">` aggregate；ITEM-17只拥有该state、immutable ParentLink与current binding，不签发permission content，也不建立latest/shadow mapping。

但现有Contract仍无法证明ParentLink如何定位root `agent-run`、spawn出的child是否另有`agent-run`以及两者的启动顺序；ITEM-07虽已把root receipt收敛为composition locator并移除candidate/current字段，却没有冻结child requested narrowing与ParentLink/assignment的authoritative binding；ITEM-20也没有逐mode current owner，P1 nested lineage bound尚未accepted。因此本WO只缩小`BLOCK-12-009-01/06`的child半边，不冻结API、错误、codec、fixture、实现文件或test argv，也不宣称blocker已关闭。

## 1. 功能与目标

让每个可执行child只有一个稳定、可恢复的“当前权限身份”：`subagent-run`在同一durable aggregate中保存immutable ParentLink、唯一current `permission-snapshot` exact ref与独立relation revision。initial attach、显式narrowing replace、并发winner、response-loss与restart均围绕这一个owner运行；用户不会因为content latest、重启、并发或Skill/Run双写而让同一个child获得另一套权限。

ITEM-12继续唯一拥有immutable permission snapshot value/hash/content publication与source/subset revalidation；ITEM-08只拥有root `agent-run` current；ITEM-07只选择composition/requested narrowing；ITEM-20只裁决Skill mode；ITEM-10只消费verified hash。

## 2. 必要背景与系统边界

### 2.1 Prologue evidence

- `CTR-ITEM-12-011`已经冻结“published candidate ≠ context current ≠ verified handoff”，并要求context owner durable CAS attach/replace、before/after read与bounded parent lineage；它明确不知道child locator/owner。
- `WO-ITEM-08-011`只收敛root `ExactRef<"agent-run">` owner，并把child `subagent-run`/possible child `agent-run`/ParentLink交回ITEM-17。
- ITEM-17当前已有`SubagentSnapshot.ref: ExactRef<"subagent-run">`、ParentLink、repository CAS和P0 `spawn depth=1`，但snapshot没有current ref/relation revision，ParentLink也没有可证明的parent execution-context locator。
- ITEM-07当前已将`AgentResolutionReceipt.ref`收敛为root authoritative composition locator，receipt projection不再含permission candidate/current；但该correction仍是`incomplete/blocked`，且没有冻结child requested narrowing与ParentLink/assignment的exact composition binding。ITEM-20 `SkillIntent.effectivePermissionHash`仍没有authority provenance，FORK虽返回`subagent-run`，但INLINE/FORK/finite/standalone的current owner未逐mode冻结。

### 2.2 Adeptify 两轮 Grok CLI xhigh 结论

第一轮只读定位source/tests，第二轮对照Prologue Contract；均未设置`--max-turns`、未读取或调用Adeptify Skills。Adeptify没有permission snapshot/current relation、独立relation revision、ITEM-12 before/after Port或bounded permission parent lineage，因此迁移分类为`全新实现`。

可借鉴但不能复制对象的窄模式：

- `adeptify-next/client-core/ts/ai/task-board/run-types.ts`与`planning-owner.ts`：planned child有独立Run identity，plan使用expected version与same-key/same-fingerprint replay；
- `task-board/run-records.ts#bindTaskBoardRunRecoverySnapshot`与`execution-store/task-context-snapshot-store.ts`：同一Run owner保存exact pointer，immutable content same-bytes replay、different-bytes conflict；
- `task-command/run-control-delivery.ts`与`public-api/runtime/execution-restore.ts`：response-loss补原outbox，restart从原Run recovery anchor恢复；
- ITEM-04 accepted Operation/Session service：single aggregate CAS、embedded append-only command fact、loser不silent rebase、same-key replay时Clock/effect为0。

Adeptify的`TaskBoardNode.parentNodeId`、`origin="planned_child"`、`TaskContext` recovery anchor、closed capability profile都不是Prologue ParentLink或permission current；其parent traversal有cycle guard但没有hop bound，不能迁入本Contract。

## 3. 架构位置与调用链

```text
authoritative parent context owner（root=ITEM-08；future parent child=ITEM-17）
→ ITEM-12 revalidate parent current → frozen parent ref + hash
→ ITEM-07 resolve child composition + requested narrowing（不写current）
→ ITEM-12 issue/publish immutable child candidate + subset proof
→ ITEM-17 subagent-run owner CAS
   ├─ immutable ParentLink
   ├─ exactly one current permission ref
   ├─ independent relation revision
   └─ same-owner replay fact
→ child becomes claimable/executable
→ ITEM-12 read-only before/after current-binding view
→ ITEM-12 revalidate sources/parent/subset
→ verified ref/hash handoff to ITEM-10 application
```

Publication成功不等于attach。TaskBoard、Session、Operation、child `agent-run`、ITEM-07 receipt、ITEM-12 content/edge、event、hash或latest resolver都不能替代上图的ITEM-17 CAS。

## 4. 技术逻辑

### 4.1 Locator、ParentLink 与单一current

child authoritative context locator固定为`ExactRef<"subagent-run">`。ParentLink必须与child state一起durable提交且之后不可替换；它只描述parent/task lineage，不是permission content或第二current。一个可claim/execute的child必须已有且仅有一个current permission exact ref。

现有ParentLink字段尚不能证明exact parent execution-context locator，child loop是否创建独立`agent-run`也未知。本WO不添加候选字段；accepted correction必须让ParentLink在不扫描TaskBoard/event/latest的前提下定位parent，并明确possible child `agent-run`只消费、不写current。

### 4.2 Parent frozen 与 requested narrowing 的attach precondition

attach/replace不能信任caller hash。它必须同时核对：authoritative parent owner的current binding经ITEM-12复验后得到的parent `ref + hash`；ITEM-07 authoritative composition中与同一ParentLink/assignment绑定的requested narrowing；ITEM-12 candidate stored parent lineage exact匹配该`ref + hash`且已经完成integrity/source/subset preflight；observed `subagent-run` state/current relation仍未漂移。

ITEM-17不读取raw permission aggregate、不选择rule/source layer、不重算subset。`childEffective ⊆ parentFrozen ∩ requested ∩ Host ∩ Policy`由ITEM-12/source owners证明，相等允许，扩大在child Session/Operation claim和Effect之前拒绝。aggregate source kinds/cardinality与ITEM-10 Effect identity不在本WO。

### 4.3 Initial attach / replace / relation revision

initial attach必须与首次可执行state和immutable ParentLink在同一`subagent-run` owner CAS中线性化。publish后attach前crash可留下unattached historical candidate，但child不可claim/execute且verified handoff为0。

replace只允许未来owner Contract明确的显式narrowing/recomposition boundary；同时核对observed child state revision与独立relation revision。一个winner换ref并只推进relation revision，loser零写、不silent rebase。queue/claim/wait/control/result等无关mutation不推进relation revision。旧snapshot content不改写、不删除，仍可exact get做审计但不再通过该child current revalidate。

### 4.4 Replay、restart 与ITEM-12 read

same idempotency identity + same canonical binding input只返回原winner；同key异input冲突。response loss/restart只inspect exact `subagent-run` state与same-owner mutation fact，恢复同一ParentLink/current ref/relation revision；不得查询content latest、edge、receipt、Operation/journal或live Character/Skill registry来补猜。

ITEM-12只获得窄read view：给定exact child locator读取current ref与relation revision；before/after必须一致。该view没有attach/replace/list/latest/repository或owner override。

P0沿既有spawn depth 1只接受`child subagent-run → root agent-run`一条edge；cycle、第二parent或更深ancestor fail closed。P1 nested child需要独立后续Contract冻结exact depth/total/overflow，不能沿用Adeptify无hop bound遍历。

## 5. Contract

| Owner | 当前缺口 | 必须accepted的最小动作 |
|---|---|---|
| ITEM-07 | root composition locator/zero candidate-current receipt字段已收敛；child requested narrowing尚未绑定ParentLink/assignment | 冻结child authoritative composition binding及其与ParentLink/assignment的exact关系；继续不发布candidate、不写current |
| ITEM-08 | root owner方向已定，但exact current read未冻结 | root `agent-run` current ref/relation revision read；不让Operation/receipt代写 |
| ITEM-17 | ParentLink候选字段不能定位authoritative parent context | 冻结exact parent context locator及其与既有parent Session/Operation/assignment的关系；不从TaskBoard/event/latest反推 |
| ITEM-08 + ITEM-17 | possible child `agent-run`与`subagent-run`关系未知 | 冻结存在性、一对一映射、create/start/stop eligibility；只有`subagent-run`持current，child loop在attach前不可执行 |
| ITEM-20 | INLINE/FORK/finite/standalone locator与hash provenance未知 | 逐mode冻结：INLINE继承何种context、FORK只消费哪一个ITEM-17 child locator、finite/standalone是否自有context；任何mode都不建第二current writer |
| ITEM-12 | contextRef kind/read/error仍受BLOCK-01/06约束 | 在上述source accepted后冻结exact before/after read Port、lifecycle stale error与consumer version；ITEM-12保持read-only |
| ITEM-17 P1 | nested lineage未定义 | 只有确需nested时再冻结exact depth/total-node/cycle/overflow；P0 depth 1不扩张 |

以上必须成为对应owner Contract中的accepted事实；聊天约定、shape-valid ref、Mock、Adeptify TaskContext或本WO候选文字不能替代。之后用fresh context重读current source，再冻结exact surface。

### 5.1 BLOCK-12-009-01/06 缩小结果

| Blocker | 本WO已经收敛 | 仍未解除 |
|---|---|---|
| `BLOCK-12-009-01` | child context locator/current write owner固定为ITEM-17 `subagent-run`；ITEM-07 root composition与zero candidate/current receipt字段已收敛；ITEM-12、Operation、receipt、child `agent-run`均非writer | ITEM-07 child requested-narrowing binding、ITEM-08 root read、ITEM-17 ParentLink exact parent locator尚未accepted |
| `BLOCK-12-009-06` | child单current ref、parent `ref + hash` lineage、same-owner attach/replace CAS、独立relation revision、response-loss/restart restore、ITEM-12 before/after read与P0 direct-root bound均已冻结为owner不变量 | exact DTO/error/version、child `agent-run` lifecycle、ITEM-20 mode mapping与P1 nested bound尚未accepted |

两项blocker都只是从“child owner/生命周期未知”缩到上述named corrections，仍保持open；本WO不得被引用为ITEM-12 implementation-ready证明。

## 6. 行为与边界

当前允许写入仅为ITEM-17 `README.md`、`plan.md`、`contract.md`、`behavior.md`与本WO；产品代码、tests/fixtures、roadmap、architecture、requirements、其他Item和提交均为零。future product file allowlist尚未冻结。

非目标：签发/解析permission snapshot；新增latest/shadow mapping或second ledger；修改root owner、Skill mode、composition selection、Effect/approval/fence/reconcile；复制Adeptify source；为P1 nested child猜bounds；删除historical content。

## 7. 验收

blocked阶段只验收文档事实：

1. child locator/current writer唯一指向ITEM-17 `subagent-run`；
2. ParentLink与current binding同aggregate durable，Session/Operation/TaskBoard/child `agent-run`/ITEM-12均不是second writer；
3. parent frozen `ref + hash`与requested narrowing明确进入attach precondition，caller hash不可信；
4. initial attach/replace CAS、独立relation revision、loser零写、historical retention、response-loss/restart exact restore均有oracle；
5. ITEM-12 before/after只有read能力，P0 lineage只有一条root edge；
6. accepted unblock精确，且没有提前冻结API/error/codec/fixture/allowlist/argv。

当前只运行仓库文档检查与scoped diff检查；它们不证明产品行为。把本页改为`ready`前，必须基于accepted source补齐正向、负向、并发、response-loss、restart、before/after drift与historical-retention cases，以及真实实现文件和验证命令。

## 8. 失败与恢复

- 如果ParentLink只能靠TaskBoard/live latest反推parent，保持blocked，不加shadow mapping。
- 如果child `agent-run`也被要求保存current，停止并回到owner Contract；不能用双写/对账补偿。
- 如果candidate没有authoritative parent `ref + hash`或requested narrowing binding，child保持不可执行；不能接受caller digest。
- 如果实现需要顺序写`subagent-run` state与独立relation row，或用Operation/event/receipt恢复current，说明owner设计偏离，停止而不是补ledger。
- 如果nested lineage仍无bound，只保留P0 depth 1；不把未来能力提前混入本WO。

## 9. 开工顺序

1. 完成第5节各owner accepted correction；其中ITEM-17 owner边界由CTR-ITEM-17-018保留，exact surface仍等待其余依赖。
2. fresh designer重读ITEM-07/08/12/20与current source，确认无second writer和循环依赖。
3. 冻结exact ParentLink/child-loop mapping、binding DTO/Port/error/version、relation revision bounds、implementation files、independent fixtures与validation commands。
4. 只有页首同时更新为`ready / ready`后，writer才可实现。

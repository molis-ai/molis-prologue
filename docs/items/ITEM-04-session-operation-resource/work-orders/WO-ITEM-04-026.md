# WO-ITEM-04-026 Operation command-fact replay canonicalization correction

> 修正真实 foreign blocker：event-producing Operation command 首次提交成功后，逐字段相同 command、相同 idempotency key 与原 pre-terminal refs 重进，必须按 retained command fact 返回 `replayed`，不能因 `safePayload` 持久化重建后的对象顺序变化误报 `IDEMPOTENCY_CONFLICT`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-04` / `ACT-ITEM-04-026` / `CTR-ITEM-04-122` / `BEH-ITEM-04-043` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`；fresh scoped A级实现review最终`Blocker/P1/P2=0/0/0` |
| 设计验收 | `BLOCK-04-026-01`已关闭；fresh scoped A级设计review最终`Blocker/P1/P2=0/0/0` |
| 优先级 / Milestone | `P0` / `R-D M2 ModelCall production composition foreign correction` |
| 直接前置 | `WO-ITEM-04-005/005-A/023`均`done/accepted`；`WO-ITEM-03-031`已冻结真实Usage→Operation settle schedule，本WO只运行其test、不修改ITEM-03 |
| 迁移分类 | `全新实现 + accepted Contract correction`；Adeptify只作既有幂等行为参考，vendor copy=`0` |
| 风险 / 完成等级 | `A`：durable command fingerprint、response loss、restart与幂等恢复；恢复既有`internal_implemented`行为，不提升public/Runtime maturity |

## 1. 功能与目标

同一个event-producing Operation command在首次执行、进程内重进、commit response loss后重进及fresh service/repository restart重进时，必须消费同一份canonical command-fact projection bytes并得到同一`commandFingerprint`。retained fact命中返回historical `committedOperationRef/changedAttemptRef`与`disposition="replayed"`，第二次Clock、Domain transition、CAS均为0；同key但任一有效payload事实变化仍为`IDEMPOTENCY_CONFLICT`。

保留public/Port、Operation/Attempt状态机、command/event schema 1、generic Event safe-value排序、source relation、错误、lease/CAS和Usage receipt get顺序。只改变Operation command fingerprint不再依赖输入对象插入顺序。不实现Usage、Journal、Board/Agent、public facade或native ledger。

## 2. 必要背景与系统边界

`operation-service.ts#commandFactProjection`首次构造的safe payload顺序是：

```text
commandKind, commandPayloadDigest, operationKind,
operationRevision, operationState, attemptRevision?
```

首次`commandDigests`在generic validator前做`JSON.stringify`。持久化路径的`validateCanonicalEventIntent`按code-unit key顺序fresh-copy，带Attempt时读回顺序变成：

```text
attemptRevision, commandKind, commandPayloadDigest,
operationKind, operationRevision, operationState
```

repository relation仍合法，但`executeExisting`直接把读回的`prior.eventIntent`放回command preimage，fingerprint因此漂移。受影响闭集是所有生成event且proposal含`changedAttemptRef`的五类command：`mark-receiving`、`settle-attempt`、`mark-unknown`、`reconcile-attempt`、带prepared Attempt的`cancel-operation`。`fail-validation`与无Attempt cancel是negative controls。

## 3. 架构位置与调用链

```text
ITEM-03 Provider Usage terminal test（真实foreign consumer，只运行）
→ OperationApplicationService.settleAttempt
→ closed binding + existing Usage receipt get
→ Operation-specific command-fact projection owner
→ commandDigests / replayFromFact
→ accepted OperationRepository retained aggregate
→ replayed historical receipt | different-payload conflict
```

唯一实现owner位于`packages/sdk/src/session/core/application/operation-service.ts`。Domain继续只拥有transition；Atomic adapter继续只拥有codec/relation；generic Event validator继续拥有通用safe-value canonical copy；Usage不排序Operation payload。依赖方向、一个aggregate写owner和single-CAS边界不变。

## 4. 技术逻辑

Operation Application内部建立唯一command-fact fingerprint projection owner。无论输入是首次provisional intent还是repository读回的validated intent，都重投影为当前schema 1已经使用的exact bytes：outer intent顺序不变；source exact为`kind,ref,commandId`并排除self `commandFingerprint`；safe payload exact为`commandKind,commandPayloadDigest,operationKind,operationRevision,operationState,attemptRevision?`，optional Attempt revision只在存在时置末尾。然后才进入同一个`JSON.stringify`与既有domain separator。

保留当前首次preimage而不改成generic alphabetical order，因此既有schema-1 fingerprints、immutable facts、event wire与aggregate bytes不迁移、不重写。控制顺序固定为：closed decode → settle适用的Usage digest核对 → binding/key派生command ID → open/read。same ID fact存在时，以caller binding + retained intent经唯一projection重算并exact compare；不存在时才检查revision/ref/Attempt、采Clock、跑Domain、从proposal编译intent并经同一projection最多一次CAS。禁止信任stored fingerprint而跳过payload比较、generic recursive sort、双schema/legacy分支或修改Event validator。

所有different-payload case必须是另一个**有效closed command**，不得用missing/extra/非法shape混淆`OPERATION_INVALID`与幂等冲突，也不得用源码文本/AST断言替代行为：

| Command | 必须逐类独立drift的有效payload等价类 |
|---|---|
| `mark-receiving` | `acceptedEventDigest` |
| `settle-attempt` | `outcome`：completed的`terminalResultRef` presence/value，failed的`errorCode`、`causeRef` presence/value及合法`retryEligible/final`组合，cancelled的`reasonCode` presence/value，且completed/failed/cancelled variant互换；`usageReceiptRefs + usageReceiptDigests`从empty pair或等长non-empty pair变为另一组有效pair（ref、digest或顺序变化时同步seed真实Store relation）；`resultResourceRefs`的empty/non-empty、ref/value/order；`terminalFingerprint` |
| `mark-unknown` | `evidenceDigest`；`reasonCode` |
| `reconcile-attempt` | `evidenceDigest`；`outcome`中completed的`terminalResultRef` presence/value、failed的`errorCode`与`causeRef` presence/value、cancelled的`reasonCode` presence/value及三variant互换；`terminalFingerprint` |
| prepared-Attempt `cancel-operation` | optional `reasonCode`的presence/value；`terminalFingerprint` |

positive replay逐字段复用原pre-terminal Operation/Attempt refs；existing binding-mismatch regression继续锁定既有错误与零副作用，但不把foreign aggregate行为扩成新Contract。无Attempt control不得伪造`attemptRevision`。

## 5. Contract

### CTR-ITEM-04-122

- **Surface：** 只修订`packages/sdk/src/session/core/application/operation-service.ts`私有command-fact projection/`commandDigests`路径；无新export、type、Port、factory或public surface。
- **输入 / 输出：** 沿用CTR-ITEM-04-002的closed commands与`OperationMutationReceipt`；same command/key/original pre-terminal refs输出historical `replayed`，new key + current refs的terminal等价投影仍按owner返回`no_change`。
- **稳定错误：** 沿用CTR-002 closed union；same key + 任一§4有效payload drift=`IDEMPOTENCY_CONFLICT`，existing binding mismatch保持原错误；corrupt fact/intent/source/relation仍按既有`STORAGE_CORRUPT|RECONCILIATION_REQUIRED` fail closed。
- **Mock / 消费方：** `FX-ITEM-04-125` focused harness；accepted `canonical-event-source-union.test.ts`为generic Event byte-compat authority；真实consumer为`provider-usage-terminal.test.ts`，必须直接证明`applied → replayed → new-key no_change`。Memory/源码形态断言不能替代行为。
- **版本：** Contract/doc revision `1`；stored aggregate/command/event schema仍`1`，既有first-applied fingerprint、immutable fact、generic Event wire/fingerprint byte-compatible；public/Port/state/security/idempotency语义不变。

## 6. 行为与边界

- response loss或restart后same original command返回`replayed`，Clock/Domain/CAS=0；不重开terminal或自动重发外部effect。
- new key + applied receipt current refs + 相同terminal projection继续采一次Clock、Domain `no_change`、CAS=0；031真实consumer锁定这一三步序列。
- different payload在retained fact compare处conflict，existing binding mismatch保持原错误；settle仍先做既有Usage get，随后Clock/Domain/CAS=0。
- repository corrupt关系不能被projection“修复”为合法；Event source/ref/payload relation与safe error映射不变。
- per-ID FIFO、lease、concurrent winner、resource-use close transaction及command/event append边界不变。
- error、fixture expected与日志不得含raw payload、Usage正文、Resource正文、owner、path或secret。

## 7. 验收

实现exact八路径allowlist；accepted 后补录架构 consumer oracle 时，允许额外修改下列第九条 test-only 路径：

```text
packages/sdk/src/session/core/application/operation-service.ts
packages/sdk/test/fixtures/item-04/operation-command-replay-canonicalization-v1.json
packages/sdk/test/item-04/operation-command-replay-canonicalization.test.ts
docs/items/ITEM-04-session-operation-resource/README.md
docs/items/ITEM-04-session-operation-resource/plan.md
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-026.md
packages/sdk/test/item-04/session-core-boundary.test.ts
```

`FX-ITEM-04-125`为hand-authored schema-1 fixture，只含synthetic refs/digests/safe payload/schedule。覆盖五类command applied→replayed、§4全部有效payload等价类逐类drift、existing binding mismatch regression、settle response loss、fresh repository/service restart、fail-validation/无Attempt cancel controls及exact Clock/Domain/CAS。runner按结构字段执行，不按caseId分派expected。

全部`cwd=/Users/yijunwang/code/prologue`、expected exit `0`：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/operation-command-replay-canonicalization.test.ts packages/sdk/test/item-04/operation-service.test.ts packages/sdk/test/item-04/settle-attempt-usage-receipt-get.test.ts packages/sdk/test/item-04/canonical-event-source-union.test.ts packages/sdk/test/item-04/session-core-boundary.test.ts packages/sdk/test/item-03/provider-usage-terminal.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

`git diff --check`只证明whitespace。allowlist gate使用以下可直接运行的zsh命令；先记录全树并把既有ITEM-03/031 writer dirty标为out-of-scope，再逐项核对八条tracked/untracked path：

```zsh
wo_item04_026_paths=(
  packages/sdk/src/session/core/application/operation-service.ts
  packages/sdk/test/fixtures/item-04/operation-command-replay-canonicalization-v1.json
  packages/sdk/test/item-04/operation-command-replay-canonicalization.test.ts
  docs/items/ITEM-04-session-operation-resource/README.md
  docs/items/ITEM-04-session-operation-resource/plan.md
  docs/items/ITEM-04-session-operation-resource/contract.md
  docs/items/ITEM-04-session-operation-resource/behavior.md
  docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-026.md
)
git status --short
for wo_item04_026_path in "${wo_item04_026_paths[@]}"; do
  git status --short -- "$wo_item04_026_path"
  git diff --name-only -- "$wo_item04_026_path"
  git ls-files --others --exclude-standard -- "$wo_item04_026_path"
done
git diff --cached --name-only -- "${wo_item04_026_paths[@]}"
```

tracked+untracked scoped union必须只包含且最终覆盖八条allowlist；cached输出必须为空。不得用全树031 dirty否定或冒充本WO scope，也不得遗漏untracked fixture/test/WO。

## 8. 失败与恢复

回滚只恢复本WO八路径，不迁移、删除或重写durable fact。若实现要求修改ITEM-03、`event.ts`、Atomic repository/Port、Domain transition、existing fixture golden、public/API/composition/Host/Storage、GOAL/roadmap，或需要新codec/dependency/schema/shim/ledger/generic sorter，立即停止并回到Contract review。031 test只运行，任何为让它通过而修改ITEM-03的动作越界。

## 9. 开工顺序

1. review关闭`BLOCK-04-026-01`并由协调者同步`ready / ready`；2. 先写FX-125失败行为矩阵；3. 实现唯一projection owner；4. 跑focused五test真实组合；5. 跑strict/architecture/API/docs/diff与八路径scope gate；6. fresh A级implementation review后由协调者更新状态。

DoD：五类command first/replay bytes与fingerprint exact一致；§4全部有效drift仍conflict；response-loss/restart=`replayed`；031真实consumer=`applied → replayed → new-key no_change`；generic Event authority无wire/fingerprint漂移；existing schema-1 golden不改；八路径scope exact；fresh review `Blocker/P1=0`。

## 10. 实现候选的 literal byte 证据

`FX-ITEM-04-125` 不从 candidate source 派生 expected。按 `mark-receiving / settle-attempt / mark-unknown / reconcile-attempt / cancel-operation` 顺序，完整 domain-separated command preimage byte length 固定为 `1378 / 1669 / 1397 / 1602 / 1410`，fixture 同时冻结五个 SHA-256 fingerprint。focused runner 以结构字段选择 command/payload，独立重建既有 schema-1 outer intent、无 self fingerprint 的 source 与 exact safe payload 顺序；first、repository read 与 replay 都必须命中这些 literal 值。

有效 payload drift 矩阵共 36 行：mark-receiving 1；settle 19；mark-unknown 2；reconcile 11；prepared-Attempt cancel 3。另有 settle response-loss/restart、binding mismatch、`fail-validation` 与无 Attempt cancel controls。所有 retained-fact replay 和 conflict 行都逐项观察 Clock、Domain transition 与 CAS；settle 另外观察 Usage `get` 先于 retained compare。

## 11. 验收结果

focused 5 files / 132 tests通过，其中FX-125为46个用例；五类literal bytes/fingerprint、36类payload drift、response-loss、fresh restart、negative controls、accepted Event byte gate及真实031 `applied→replayed→new-key no_change`均通过。strict、API baseline、docs/diff与八路径scope通过；architecture唯一finding来自foreign 031 dirty文件，本WO source/test为0 finding。fresh A级实现review最终`0/0/0`。

Accepted 后基线维护（2026-08-26）：本 WO 新增的 `operation-command-replay-canonicalization.test.ts` 是 Operation core 的真实直接 consumer，架构 oracle 漏录导致 frozen count 停在 137。现已将其补入 exact consumer 列表并把 ITEM-04 / total count 修正为 `38 / 138`；这是 test-only C级基线纠偏，不改变产品行为、Contract、public/API、状态机或实现 allowlist。

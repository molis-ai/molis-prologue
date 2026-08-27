# WO-ITEM-01-028 R-F production ownership 与 mutation authority 纠偏

> 关闭 `WO-ITEM-01-025` revision 2 的三个 Contract P1；本刀 accepted 后，025 才能冻结 revision 3 并重跑最终 Gate。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-01` / `ACT-ITEM-01-028` / `CTR-ITEM-01-042` |
| 设计修订 | `10` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `R-F Contract correction` |
| 直接前置 | `WO-ITEM-01-025` revision 2 两轮审查结论；accepted `generate-entrypoints.mjs --verify-only --json`；`CTR-ITEM-06-009` |
| 后继 | `WO-ITEM-01-025` revision 3；不直接解冻 M2/M3 |
| 迁移分类 | `全新实现`；vendor copy=`0` |
| 风险等级 | `A`：全仓架构与单写 owner Gate |
| 完成等级 | `功能可用`：治理门可重复证明 R-F 三项事实；不改变 SDK 产品行为 |

## 1. 功能与目标

Revision 2 已证明路径、依赖、SCC 与 ExactRef owner 的已知计数为零，但仍有三处无法接受：self-package 由测试自己切字符串；root/owner 被测试 fixture 重新声明；write-owner 只看 Admin factory import，漏掉直接 `AtomicStorePort.commit` 与不 import 旧 writer 的 shadow writer。

本刀固定五个结果：

1. self-package 只消费 current entrypoint CLI 输出的 canonical plan，不再复制四条 source binding 或 21-entry truth；
2. `architecture.md` 的 machine-readable block 是 current production owner/reachability 唯一声明，测试没有 current owner fixture；
3. write-owner 先从 TypeScript Program 独立枚举 durable mutation sink edge，再与 architecture authority rows 精确匹配；Contract 缺行、foreign shadow writer、未知 sink、重复 owner 都失败。
4. `packages/sdk/src` 内 `.generated/coverage/dist/node_modules/target` 只按普通目录名处理，architecture 与 mutation scanner 都不得因此跳过 production source；仓库其他 source roots 仍可跳过真实工具产物。
5. testing exclusion 必须消费 `RFProductionOwnership/1` 的已声明 root：只排除 global `testing/**` 或 declared `<root>/testing/**`，`<unknown-root>/testing/**` 与更深 `<root>/**/testing/**` 都是 production。

它只解除 025 revision 3 的设计 blocker；不宣称 R-F accepted，不进入 M2。

## 2. 必要背景与系统边界

本刀只修治理事实源与只读 Gate，不改变 SDK production behavior。既有 entrypoint planner、requirements、roadmap、architecture、TypeScript source 与 `CTR-ITEM-06-009` 分别继续拥有自己的事实；本刀只消费它们，不复制 source-binding、owner registry、Admin graph 或 mutation ledger。Host/Storage adapter 可以实现 owner Port，但不能取得上层 semantic write owner。

## 3. 架构位置与调用链

```text
node scripts/generate-entrypoints.mjs --verify-only --json
→ bounded canonical EntrypointPlan/1
→ exact root/subpath sourceRefs | unavailable/unknown fail closed

architecture.md §3.2 RFProductionOwnership/1
+ requirements.md exact IDs + roadmap owner rows
+ canonical TypeScript source/dependency graph
→ per-production-file owner/layout/disposition verdict

TypeScript Program + checker（独立发现 sink declaration/call/capture/delegate）
+ architecture.md §3.2 mutationFamilies
+ CTR-ITEM-06-009 current Admin graph
→ exact-one semantic family/owner/boundary verdict
→ WO-ITEM-01-025 revision 3 aggregate Gate
```

production abstraction 的核对粒度是 **每个 non-testing production source file**，不是只看顶层目录。testing 只允许 global `packages/sdk/src/testing/**` 或已声明 root 直属 `testing/**`；更深同名目录不豁免。

## 4. 技术逻辑

### 4.1 唯一事实源与 closed schema

`docs/product/architecture.md` §3.2 只含一份 fenced canonical JSON `RFProductionOwnership/1`，root keys exact 为：

`schemaVersion,projectionId,productionRoots,platformRoots,mutationFamilies`。

- `productionRoots[]` exact keys：`root,ownerItem,requirementRefs,allowedLayouts,disposition`。Current row 均为 `requirement-owned`；每个 ID 必须在 requirements §5 唯一存在，并在 roadmap 的同一 `ownerItem` row 出现。未来 `production-consumer` row 必须由 current graph 的 foreign incoming edge证明，不能仅改 JSON 放行。
- `platformRoots[]` exact keys：`root,ownerItem,allowedLayouts,disposition`；disposition 只允许 `architecture-hard-boundary | testing-only`。Platform 没有 requirement 伪引用，也没有整根 blanket exemption。
- root-level source file 不另列白名单，只能来自上述 CLI plan 的 implemented entry `sourceRefs[].path`。Plan 外、unavailable、无 sourceRef 与 sourceRef 不在 `packages/sdk/src` 都 fail closed。
- layout grammar 通常只允许 canonical `*.ts` 或 `<literal>/**`；唯一特殊 token `testing-only` 只允许出现在 `root=testing`、`disposition=testing-only` 且 `allowedLayouts=["testing-only"]` 的 platform row，语义为排除整个 global testing root，不是 glob。其他 row 禁止该 token；所有 row 禁止裸 `**`、`../`、absolute path、backslash、空值与重叠 matcher。每个 production file 必须匹配 exact one row + exact one layout。
- `productionRoots[].root` 与 `platformRoots[].root` 在两个数组的 union 内必须唯一且互不重叠；每个 `ownerItem` 必须命中 roadmap Item Registry exact one row。`requirementRefs` 必须在 requirements §5 唯一存在并关联同一 registry row；mutation row 的 `ownerRoot` 必须命中 exact one root row，且 `ownerItem` 与该 root row 相等。
- `mutationFamilies[]` exact keys：`family,ownerItem,ownerRoot,sinkSymbols,writerBoundaries,adapterImplementationBoundaries,delegationBoundaries,delegationRef`。`sinkSymbols` 使用 `<repo-relative-source>#<declared-type>.<method>`；三个 boundary 数组都只接受 exact file 或以 `/**` 结尾的 closed directory boundary，不含任意 `**`、行号或hash，且各自无重复/重叠。`writerBoundaries` 必须位于同一 `ownerRoot`，授权owner内的semantic caller或physical primitive实现；`adapterImplementationBoundaries` 只授权foreign Host/Storage adapter concrete implementation，不取得semantic owner且不得调用同一sink；`delegationBoundaries` 只授权透传既有callable/whole port，不得调用或实现。`delegationRef` 只允许 `null` 或 accepted Contract ID。所有 family、sink 与 boundary 重复/未知、owner/root 不一致均 fail closed。
- `AtomicStorePort.commit`、`JournalStorePort.append`、ResourceContent authority两方法与ResourceReference transaction三方法各有独立ITEM-02 physical primitive family；它们只拥有底层实现与cross-root wiring，不吸收Admin/Agent/AppData/Session等上层semantic family。`SchemaMigrationHostPort.apply`与SecureContent Host维持现有ITEM-02 physical边界。一个共享primitive sink可以出现在多个family，但同一source edge仍必须依靠互斥boundary命中exact one family。

JSON 只声明架构 owner，不记录状态、里程碑、成熟度、测试结果或 source digest。没有新的 fixture、registry、ledger 或 generated baseline。

### 4.2 Entrypoint seam

Topology test 以 `process.execPath`、repo cwd、exact argv `scripts/generate-entrypoints.mjs --verify-only --json` 启动现有 CLI；非零退出、超过 1 MiB stdout、额外 stdout、closed plan parse失败都直接失败。测试只建立 `specifier → {state,sourceRefs}` map；不得 import `createEntrypointPlan`、不得出现 `sourceBindings` 或四个 current binding path literal。对抗测试修改 raw binding后必须由 CLI plan改变/拒绝，证明 topology 没有第二套 binding truth。

### 4.3 Per-file ownership/reachability

Scanner复用 canonical 八 extension/六 dependency form parser。对每个 production file依次：exact testing判定 → CLI root source判定 → §3.2 unique root/layout判定 → disposition evidence判定。testing exclusion exact 为 global `packages/sdk/src/testing/**`，或某个已声明 root 的直属 `<root>/testing/**`；`<root>/**/testing/**` 更深同名目录不排除。`requirement-owned` 必须通过 requirements/roadmap双向关联；`production-consumer` 必须有foreign incoming production edge；`architecture-hard-boundary` 只可用于platform row。Unknown root、unknown platform child、伪testing目录、orphan requirement、owner Item不匹配、root overlap、mutation owner/root mismatch、零/多layout匹配均为 `RF_GATE_OWNER_UNKNOWN` 或 `RF_GATE_ABSTRACTION_UNREACHABLE`。

### 4.4 Independent durable mutation discovery

`scripts/check-write-owners.mjs` 在保留 `CTR-ITEM-06-009` 检查的同时，以TypeScript config parser完整解析`tsconfig.typecheck.json`及其`extends`后的`compilerOptions`，但禁止复用其 `include/files/rootNames`。Gate先以 canonical 八 extension 枚举 `packages/sdk/src`，应用 §4.2 exact testing exclusion，再把**全部** non-testing production file作为唯一 Program `rootNames`；目录 basename 不改变 production 身份，`.generated/coverage/dist/node_modules/target` 若出现在 `packages/sdk/src` 内仍必须被枚举和判定，不得沿用通用 repo walker 的 skip 规则。Program source set 与 scanner production set 必须 exact 相等。Config/options/global/syntactic diagnostic、production source未进入Program、candidate所在dependency无法resolve、candidate/alias/declaration为零或多义、checker无法把candidate use还原到唯一declaration均fail closed。其他与本Gate owner/sink解析无关的既有semantic diagnostic不改变ownership verdict，也不能被报告为typecheck通过；strict typecheck仍由本WO独立必跑命令判定。不得因current typecheck入口只有两份 `.typecheck.ts` 而漏扫orphan source。发现规则不读取 `mutationFamilies` 来决定“要扫什么”：

1. 独立 discovery 不读取 `mutationFamilies`。它先固定 accepted platform primitives：`AtomicStorePort.commit`、`JournalStorePort.append`、`SchemaMigrationHostPort.apply`、`SecureContentHostPort.beginStage/publish/write/destroy`、`ResourceContentAuthorityPort.destroyContentAuthority/destroyOrphanAuthority`、`ResourceReferenceTxnPort.commitDispatchedWithUse/closeAttemptUses/preparePublishedPurge`；再从全部production declaration独立收集名称以`Port|Repository|Store|Ledger|Queue|Writer|Authority|Guard`加optional schema suffix `V<positive integer>`结尾、method命中closed semantic mutation verb set的callable。任一platform declaration缺失、重复或移位先报Contract invalid；
2. Candidate inventory采用两阶段named-declaration扫描：先登记interface/class/direct type-literal的own members，再由checker枚举每个named interface/class/type alias的callable properties。Readonly、Pick、intersection与inherited property若能通过property/signature唯一锚回已登记sink则复用原sink；无法锚回且当前named owner/method命中closed规则时，以当前declaration形成新candidate。因此`AtomicStorePort["commit"]` wrapper不会产生第二owner，而inline `Readonly<{ commit(...) }>`、inline Pick/intersection与未登记base继承不会漏扫。Property/identifier解析不使用结构相似度猜 sink，nonliteral computed property fail closed；
3. TypeChecker解析 direct call、`.call/.apply`、property/identifier capture、whole-port delegate与concrete implementation assignment；四类路径共用mutation-shaped unique resolver，candidate dependency/symbol/declaration在任一call/capture/delegate/implementation路径零解析或多义都fail closed。每条 source-derived edge canonical key 为 `sourceRef#enclosingTopLevelDeclaration#sinkSymbol#mode`，其中 mode exact `call|call-bound|apply-bound|capture|delegate|implementation`。Gate先从`sinkSymbol`声明source的首层root查§3.2 exact root row，得到`canonicalSinkOwnerItem`；声明不在root projection或owner不唯一立即失败。`call/call-bound/apply-bound`以及不逃逸当前top-level declaration的`capture`按调用方semantic family匹配exact sink与`writerBoundaries`。`typeof`/equality/shape validation只观察callability，不是capture。Interface/type-only method declaration不是`implementation`；本地有body的class/object method、本地function value进入contextual/declared Port return/object slot，以及无explicit `implements`但instance被赋给/返回到declared或contextual Port slot的structural class，才是concrete `implementation`。候选family必须先满足`ownerItem=canonicalSinkOwnerItem`，再匹配`writerBoundaries`或`adapterImplementationBoundaries`，后者所在top-level不得调用同一sink。若来自input/captured dependency的callable或含sink whole port原样跨production root传参，则mode为`delegate`；任何production source把它放入module-exported binding、exported object property、exported return或其他outward assignment slot也必须发delegate，不要求platform/composition身份或current foreign consumer。Helper call只沿可证明的identity/wrapper return lineage传播参数，pure inspector/boolean/digest不算escape。同root helper间移动不单独发whole-port edge，最终实际call/implementation仍会被发现。Delegate同样先筛`ownerItem=canonicalSinkOwnerItem`，再只能命中`delegationBoundaries`；semantic writer/adapter boundary不能取得透传权限，同处调用或实现仍按各自mode重新判定。每个 family 至少有一条current writer/adapter implementation edge；`mutationFamilies`即使漏掉某sink、implementation或caller也不能减少source-derived edge set；
4. Admin semantic factory edge继续由 `CTR-ITEM-06-009` 展开，architecture只引用该 Contract，不能复制六kind。ITEM-02 physical primitive不取得上层semantic owner。

semantic verb exact set为`append|appendChunk|beginStage|bindDispatchedAttempt|bindForResource|bindPreparedAttempt|closeAttemptUses|commit|commitAtomic|commitBatch|commitCreateClaim|commitDispatchedWithUse|commitPatch|commitRecord|commitRetention|commitSession|create|delete|destroy|destroyContentAuthority|destroyOrphanAuthority|destroySecret|finalizeIndex|issue|markAttemptUnknown|markDispatched|mutateGoal|prepareAttempt|prepareOrphanPurge|preparePatch|preparePublishedPurge|publish|replace|reserveCommand|reserveCreateClaim|revoke|settleAttempt|update|write|writeSecret`。普通纯计算方法、Map/Set/TypedArray mutation、其他业务verb不靠近似名字猜测；`purgeGuardDigest`是negative control。若新增platform primitive或semantic mutation verb，必须先改architecture/owner Contract与independent discovery；不能只加family row让candidate自证。

必须有三个不进入import graph的orphan source mutant：foreign module直接调用`AtomicStorePort.commit`；foreign module新建不import原writer的concrete shadow repository；foreign module以exported return/object接收并转存含commit的whole port。三者都必须因为Program `rootNames`来自全量source枚举、只靠source discovery失败。正例必须同时覆盖current `composition/create-runtime.ts` schema callable wiring、Storage Atomic/Journal/Resource physical implementation与Tauri ResultResource adapter implementation，证明三类authority互斥且不会取得别类身份。Expected fixture不能把candidate答案反喂给gate。

## 5. Contract

### CTR-ITEM-01-042

- **Surface：** build/test-only architecture/write-owner gate；不进入 npm/API Report。
- **输入 / 输出：** canonical CLI plan、architecture §3.2 block、requirements、roadmap、从全量non-testing production source构造的Program、`FX-ITEM-06-006` → deep-frozen code-unit ordered findings或 success summary。
- **稳定错误：** `RF_GATE_POLICY_INVALID`、`RF_GATE_OWNER_UNKNOWN`、`RF_GATE_ABSTRACTION_UNREACHABLE`、`RF_GATE_MUTATION_OWNER_INVALID`；既有 planner/architecture/write-owner codes不重写，均非产品错误码。
- **安全/恢复/并发：** 纯读；finding只含relative ref、symbol/family、stable code；两次运行结果相同，失败修正事实源后重跑，不缓存旧 verdict。
- **Mock / 消费方：** synthetic source mutation与raw entrypoint mutation；真实消费者为025 revision 3和CI governance。
- **版本：** `RFProductionOwnership/1`；root/layout/disposition/sink/family/owner/self-package语义变化必须architecture与owner Contract review。

## 6. 行为与边界

### 6.1 文件边界

允许修改：

- `docs/product/architecture.md`
- ITEM-01 `README.md`、`plan.md`、`contract.md`、`behavior.md`、本 WO、`roadmap.md`、`GOAL.md`
- `packages/sdk/test/governance/rf-gate-topology.test.ts`
- `scripts/check-architecture.mjs`
- `packages/sdk/test/governance/architecture.test.ts`
- `scripts/check-write-owners.mjs`
- `packages/sdk/test/item-06/write-owner.test.ts`

禁止修改 production SDK source、public export/package/API baseline、ITEM-06 graph/Contract、Host Rust、M2/M3 WO 状态。禁止新增 `rf-production-ownership*.json`、source/full-file allowlist、source hash、scanner exemption或第二 mutation ledger。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/governance/architecture.test.ts \
  packages/sdk/test/governance/rf-gate-topology.test.ts \
  packages/sdk/test/item-06/write-owner.test.ts \
  --maxWorkers=1 --fileParallelism=false
node scripts/generate-entrypoints.mjs --verify-only --json
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs --verify-only
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
git diff --check
```

focused tests必须覆盖：root/subpath/deep/unavailable self-package；entrypoint binding mutant；每文件 owner与requirement/roadmap关联；`testing-only`唯一特殊token、root union/Item Registry/ownerRoot-ownerItem cross-check、unknown platform child与伪testing；全量Program rootNames与orphan source，并在合法 production layout 下同时注入 `.generated/coverage/dist/node_modules/target` 五个目录名的shadow writer，证明目录名不能逃逸扫描；Admin graph union；direct/`.call`/capture/delegate/implementation与`typeof` callability negative control；current item04中Atomic physical delegate与Session binding delegate exact-one、schema migration wiring、Storage physical primitive、Tauri ResultResource adapter、Host Item04 session bridge及Model raw/Pick admin Port；unregistered Atomic commit、foreign shadow writer、cross-root whole-port delegate，以及放在`session/adapters/**`或Tauri ResultResource authorized path内的shadow Atomic implementation（不得被Session family误收）；Readonly/intersection inline alias、无`implements` structural class、unresolved capture/export、identity wrapper、pure inspector、authorized writer exported assignment mutants；pure `*Digest` negative control。topology/write-owner连续两次 exact一致。

Revision 10另要求：legacy architecture scanner 在 `packages/sdk/src/{.generated,coverage,dist,node_modules,target}/**` 或合法 module layout 下同名目录内必须读取违规 import；`rogue/testing/**` 的 shadow writer 与非法 dependency 必须同时被 ownership topology、dependency topology和mutation Program视为production，而 global `testing/**` 与 declared `<root>/testing/**` 继续排除。

完成清单：

- [x] fresh A级设计复核 Blocker/P1/P2=`0/0/0` 后才改 gate。
- [x] architecture 是唯一 current owner/mutation authority block；没有 current truth fixture。
- [x] self-package只消费 CLI plan。
- [x] per-file ownership/reachability和source-derived mutation edge全闭合。
- [x] focused、architecture、write-owner、docs、strict、diff全绿且重复一致。
- [x] fresh implementation review Blocker/P1=`0/0`。
- [x] 只把025推进到revision 3；M2/M3仍blocked。

## 8. 失败与恢复

Gate 全程只读，不缓存 verdict，也不写 product state。CLI 非零、closed parse 失败、Program 构造/解析失败、owner 或 mutation edge 零/多匹配都以稳定治理错误终止；修正唯一事实源或 source 后从头重跑。并发测试只在临时目录或可回收 orphan source 中注入 mutant，`finally` 删除，不修改 production SDK source。

## 9. 开工顺序

顺序固定为：fresh Contract review通过 → topology seam/per-file owner → mutation discovery与mutants → focused/static/docs gates → fresh implementation review → 同步本WO/README/roadmap → 只解冻`WO-ITEM-01-025` revision 3。任一 Contract 或 owner 缺口出现时回到设计，不以新增豁免继续实现。

2026-08-27 revision 1 fresh A级设计复核为 `REJECT`，Blocker/P1/P2=`0/3/0`：entrypoint seam可能复制binding truth；fixture会成为第二owner事实源；mutation inventory可能自证且漏掉foreign shadow writer。Revision 2再次为`REJECT 0/3/0`：testing token/owner cross-check未闭合；tsconfig root Program只覆盖89/990 production files；composition wiring delegate与semantic writer boundary混淆。Revision 3修正后三项并获fresh A级设计复核`ACCEPT 0/0/0`；首个真实全量扫描随后发现Host/Storage concrete Port implementation既不是semantic writer也不是wiring-only delegate。Revision 4冻结三类authority与四个physical family，但fresh review为`REJECT 0/1/0`：共享Atomic sink的implementation/delegate仍可能被semantic family误收。Revision 5已绑定`canonicalSinkOwnerItem`并冻结authorized-path shadow mutant，fresh A级设计复核为`ACCEPT 0/0/0`。继续扫描发现Agent/Policy七个Tauri adapter files的concrete Port implementation未登记；Revision 6补齐exact foreign adapter boundaries与canonical sinks并获设计复核`ACCEPT 0/0/0`。随后implementation review依次为`REJECT 0/4/0`、`REJECT 0/3/0`、`REJECT 0/3/0`、`REJECT 0/1/0`；修正覆盖named/nested wrapper、all-mode resolver、structural class、identity-only helper、direct/export-list outward escape、multi-anchor与resolved zero-candidate。Revision 7/8将真实发现的Host Item04 session bridge一项与Model raw/Pick admin六项current sink写回唯一projection，并统一任何production exported/outward slot的delegate语义；fresh Contract correction与最终implementation review均为`ACCEPT 0/0/0`。最终focused `36/36`，entrypoint、architecture、write-owner `sources=966 / candidates=87 / edges=223`、docs、strict typecheck与diff-check全绿；现`ready / done`，只解冻025 revision 3，M2/M3仍blocked。

2026-08-27 revision 9：025 final fresh review发现scanner沿用通用`SKIP_DIRS`，会漏掉`packages/sdk/src/**/.generated|coverage|dist|node_modules|target/**`中的合法production source。025终审`REJECT 0/1/0`，本WO回到`ready/implementing`；删除SDK production枚举的目录跳过并补五目录同批shadow-writer mutant后，才允许重新完成本页与025终审。

Revision 9 correction已删除无条件目录跳过；五个合法production目录名同批注入时`sourceCount=971`且五个shadow repository均被发现。focused连续两次`37/37`、Type Errors 0，entrypoint/architecture/write-owner `966/87/223`、docs、strict与diff-check全绿；现`ready/verifying`等待scoped correction review，025与M2/M3仍blocked。

Revision 9 scoped correction review最终`ACCEPT 0/0/0`；本WO现`ready/done/accepted`，只恢复025 revision 3 final Gate，不直接解冻M2/M3。

2026-08-27 revision 10：025新的fresh final review为`REJECT 0/2/0`。其一，legacy architecture scanner仍无条件跳过五个目录名；其二，topology与mutation scanner把unknown root的直属`testing/**`误作testing exclusion。当前重开为`ready/implementing`；只修完整source universe与对应mutant，025及M2/M3继续blocked。

Revision 10 implementation已完成：legacy architecture只在SDK production树内取消五目录skip，仓库其他source roots继续忽略真实工具产物；topology与mutation testing predicate都消费projection declared roots。architecture五目录illegal-import与unknown-root testing owner/dependency mutants已加入；focused连续两次`39/39`、Type Errors 0，entrypoint、`ARCHITECTURE_VALID`、write-owner `966/87/223`、docs、strict与diff-check全绿。当前`ready/verifying`等待fresh scoped A级复核，025与M2/M3仍blocked。

Revision 10 fresh scoped A级复核最终`ACCEPT 0/0/0`；本WO现`ready/done/accepted`，只恢复025 revision 3 final Gate，不直接解冻M2/M3。

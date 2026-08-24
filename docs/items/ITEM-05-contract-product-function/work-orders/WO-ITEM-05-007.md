# WO-ITEM-05-007 Product Function prepare / frozen invocation binding

> 本文件是本 Work Order 的唯一设计入口。真实调用链、source owner、Operation/Attempt、Admin freeze、Model resolution与input persistence已经审计；但当前shared Contract无法把validated input和多份freeze receipt持久绑定到一个prepared Operation。第4～8节给出唯一可接受的最小fixed point，不授权执行者用内存handle、latest lookup、第二Operation writer或顺序Store写入补洞。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-007` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | `CTR-ITEM-05-005` / `BEH-ITEM-05-002`、`BEH-ITEM-05-005`、`BEH-ITEM-05-007`（conditional） |
| Conditional prepare / binding / fixture schema | `1` / `1` / `1` |

**不可开始开发整页。** 已停止继续拆单函数微 WO。已有切片保持 accepted；父级组合验收 `packages/sdk/test/item-05/prepare-pipeline.test.ts` 覆盖 begin → stage → Store/CAS → freeze persist → binding → recovery。architecture application 不得再 import 其他 domain 的 application/domain，只走 kernel / 同域 ports / 对方 public。ACT-007是ProductFunction invocation prepare的唯一application owner，但不是Operation、Attempt、ResultResource、freeze registry、Model resolution或attachment registry owner。当前public `run`只接收Operation ref，而Operation snapshot不保存validated input、freeze bundle refs或Model receipt；`PreparedProductFunctionRun`也不含input/Attempt ref。完整 public prepare / FX-015 / 007 整页仍 blocked。

**2026-08-19 leftover：Function persist / public prepare 不能再冻 ready/ready 字母页。** 本 leftover 不解任何 blocker，不把页首改为 ready。不得新建 `007-PUBLIC` 或下一空非 `G` 字母。不得再拆单函数微 WO。不得占用 `FX-ITEM-05-015`。不得把 `007` / `008` / `04-011` / `03-010` / `03-012` / `12-005` / `10-003` 整页标 ready。

## 0. 当前 blockers 与唯一解锁路径

| ID | exact gap | 唯一 owner | 最小上游修订 | 精确解锁条件 |
|---|---|---|---|---|
| `BLOCK-05-007-01` | Plan只允许application/test，没有pure prepared-binding/preimage owner、narrow Port或closed fixture | ITEM-05 Plan / ACT-007 owner | 接受第3.2/7.1节五文件allowlist与`FX-ITEM-05-015`。**Domain prepare-key 预像半边已由 `WO-ITEM-05-007-A` 关闭**；**command fingerprint 半边由 `WO-ITEM-05-007-B` 收口**；**subkey 半边由 `WO-ITEM-05-007-C` 收口**；**deadline digest 半边由 `WO-ITEM-05-007-D` 收口**。**Domain prepared-core 半边已由 `WO-ITEM-05-007-K` 关闭**。**`preparedCoreBytes` 导出半边已由 `WO-ITEM-05-007-K2` 关闭**。**Domain bindingDigest 半边已由 `WO-ITEM-05-007-L` 关闭**。**K2+L 装配半边已由 `WO-ITEM-05-007-L2` 关闭**。**Application finalize 带 digest 半边已由 `WO-ITEM-04-004-P` 关闭**。**Application finalize 两 digest 转发半边已由 `WO-ITEM-05-007-S` 关闭**。**L2 装配后 finalize 半边已由 `WO-ITEM-05-007-S2` 关闭**。**context finalize 半边已由 `WO-ITEM-05-007-S3` 关闭**。**BindingV1 `inputResource` 闭集/对账半边已由 `WO-ITEM-05-007-AA` 关闭**。**BindingV1 `inputValidationReceipt` 对账半边已由 `WO-ITEM-05-007-AB` 关闭**。**BindingV1 `promptBuilder` 闭集半边已由 `WO-ITEM-05-007-AC` 关闭**。**BindingV1 function/contract refs 闭集半边已由 `WO-ITEM-05-007-AD` 关闭**。**BindingV1 fingerprints / deadline digest 闭集半边已由 `WO-ITEM-05-007-AE` 关闭**。**001 semantic validator descriptor 导出半边已由 `WO-ITEM-05-001-C` 关闭**。**BindingV1 optional `outputSemanticValidator` 半边已由 `WO-ITEM-05-007-AF` 关闭**。**BindingV1 function/contract bundle refs 闭集半边已由 `WO-ITEM-05-007-AG` 关闭**。**BindingV1 `modelResolution` 闭集半边已由 `WO-ITEM-05-007-AH` 关闭**。**BindingV1 schemaVersion / bindingKind 闭集半边已由 `WO-ITEM-05-007-AI` 关闭**。**BindingV1 claimed digests 闭集半边已由 `WO-ITEM-05-007-AJ` 关闭**。**BindingV1 freeze-entry 对账半边已由 `WO-ITEM-05-007-AK` 关闭**。Port / `FX-ITEM-05-015` / 完整 binding 对象 / callContext / 007 整页仍 open | Plan action/fixture/validation表逐字一致；Domain只拥有binding/preimage，Port type-only，application不importrepository/Store |
| `BLOCK-05-007-02` | `PrepareProductFunctionInput`允许无policy依据的`modelOverride`；prepared output只有ambiguous fingerprint array且无schema/session/Attempt/freeze/input-resource cross-links | ITEM-05 CTR-005 owner | 接受第4.1节V1 input/output；P0移除`modelOverride`，只按frozen Function `modelPolicy` resolve。**Application handle 投影半边已由 `WO-ITEM-05-007-PIPE` 收口**；public `prepare` / command schema / 007 整页仍 open。**2026-08-19 leftover：不得再冻 public 包一层 PIPE，见 §0.1** | shared Contract、WO-008～013逐字段一致；direct/command schema拒绝override/extra；prepared output可从Operation binding无损投影 |
| `BLOCK-05-007-03` | public `run`只收Operation ref，但current Operation只存`inputFingerprint`；没有durable ProductFunction preparation binding或按Operation查询它的唯一Port | ITEM-04 CTR-002 Operation aggregate owner + ITEM-05 CTR-005 consumer | 接受第3.3/4.5节bounded `product_function_v1` preparation binding、begin/finalize/fail/inspect outcomes；binding由ITEM-04 aggregate唯一写，ITEM-05只调用Port。**Application finalize 两 digest 半边已由 `WO-ITEM-04-004-P` 关闭**。**inspect binding 投影半边已由 `WO-ITEM-04-004-Q` 关闭**。**Application finalize 两 digest Port 半边已由 `WO-ITEM-05-007-S` 关闭**；完整 binding 对象 / callContext / 007 整页仍 open | restart后只凭exact Operation ref可得到byte-equivalentready/failed/reconciliation truth；无ITEM-05第二row/index、内存token或caller重传input |
| `BLOCK-05-007-04` | architecture要求“create Operation + Attempt(prepared)”后再Model resolution；current `prepare`只建Operation，`beginAttempt`候选又把reserve与dispatch fence耦合 | ITEM-04 CTR-002/ACT-004 owner | 接受第4.5节：begin preparation一次aggregate CAS创建Operation+Attempt prepared但无dispatch fence；WO-008另持有fence。**Domain `begin` 闭集半边已由 `WO-ITEM-04-004-C` 关闭**。**Domain 一次 after-record 半边已由 `WO-ITEM-04-004-D` 关闭**。**Application 一次 CAS 半边已由 `WO-ITEM-04-004-F` 关闭**。**inspect `operation_prepared` 投影半边已由 `WO-ITEM-04-004-H` 关闭**。**Application begin Port 半边已由 `WO-ITEM-05-007-Q` 关闭**。**Application recordStage Port 半边已由 `WO-ITEM-05-007-R` 关闭**。**context recordStage 半边已由 `WO-ITEM-05-007-R2` 关闭**；callContext / 007 整页仍 open | output含exact `attemptRef`；prepare全程Attempt=`prepared`、Provider=0；run才能进入dispatch-fenced，不能用预言ref或先fence后resolve |
| `BLOCK-05-007-05` | validated input最多16MiB；AtomicStore encoded value上限1MiB，prepared output又不携带input。WO-002只给value/CVF fingerprint，不给canonical JSON bytes；ITEM-04 Resource create要求的prepared-input角色未冻结 | WO-002 canonical value owner + ITEM-04 CTR-005 Resource owner | **WO-002 半边已关闭**：`WO-ITEM-05-002-A` `done/accepted` 交付 `encodeCanonicalJsonValueV1`。**Domain receipt digest 半边由 `WO-ITEM-05-007-E` 收口**。**Domain write-intent 字面半边由 `WO-ITEM-04-007-F` 收口**。**Domain persist 记录半边由 `WO-ITEM-04-007-G` 收口**。**Application Store write 半边已由 `WO-ITEM-04-007-H` 关闭**。**recover 半边已由 `WO-ITEM-04-007-I` 关闭**。**body read 半边已由 `WO-ITEM-04-007-J` 关闭**。**Application write Port 半边已由 `WO-ITEM-05-007-T` 关闭**。**context write 半边已由 `WO-ITEM-05-007-T2` 关闭**。**Application recover Port 半边已由 `WO-ITEM-05-007-U` 关闭**。**context recover 半边已由 `WO-ITEM-05-007-U2` 关闭**。**007-E canonical bytes 半边已由 `WO-ITEM-05-007-E2` 关闭**；read Port / callContext / 007 整页仍 open | 16MiB boundary可chunk/persist/read/validate；Operation只存resource ref/digest，不存正文；restart run读同一bytes；无`JSON.stringify`第二语义或unboundedaggregate |
| `BLOCK-05-007-06` | ITEM-06 freeze只支持same-kind bundle；ProductFunction prepare需1个Function bundle+exact 2个distinct Contract entries，并把两receipt与Operation binding关联；current registration未暴露freeze Port/capability truth | ITEM-06 WO-005 + ITEM-05 WO-004/006 registration owners | 接受第3.5/4.5节两个narrow freeze Ports及causal ordering；trusted capability context由composition注入，App不交digest。**Domain 1+2 组合半边已由 `WO-ITEM-06-005-A` 关闭**。**Application 经已有 `freeze()` persist 半边已由 `WO-ITEM-06-005-B` 关闭**。**Domain 1+2 entry 对账半边已由 `WO-ITEM-06-005-C` 关闭**。**BindingV1 消费 005-C 半边已由 `WO-ITEM-05-007-AK` 关闭**。**freezeFunction Application 半边已由 `WO-ITEM-05-007-G` 关闭**。**context freezeFunction 半边已由 `WO-ITEM-05-007-G2` 关闭**。**freezeContracts Application 半边已由 `WO-ITEM-05-007-H` 关闭**。**context freezeContracts 半边已由 `WO-ITEM-05-007-H2` 关闭**。**recoverFunction Application 半边已由 `WO-ITEM-05-007-I` 关闭**。**context recoverFunction 半边已由 `WO-ITEM-05-007-I2` 关闭**。**recoverContracts Application 半边已由 `WO-ITEM-05-007-J` 关闭**。**context recoverContracts 半边已由 `WO-ITEM-05-007-J2` 关闭**；resolveForUse / 007 整页仍 open | Function bundle与Contract bundle各自atomic；final binding同时含两ref/digest；Function→Contract relation证明兼容性，任何stale/delete零Provider且不能混合latest |
| `BLOCK-05-007-07` | ITEM-03 resolution candidate需要session/optional Operation/key与full capability requirement；current Function definition只有incomplete policy，Model source不存在 | ITEM-03 ACT-008 + ITEM-05 WO-006 owners | 关闭WO-006 `modelPolicy`与ITEM-03 requirement/resolution fixed point；按第4.5节在Operation+Attempt prepared后resolve一次。**Application resolve 半边已由 `WO-ITEM-05-007-N` 关闭**。**context resolve 半边已由 `WO-ITEM-05-007-N2` 关闭**；recover / modelPolicy 抽取 / 007 整页仍 open。**2026-08-19 leftover：Function 无 accepted `requiredCapabilities` compiler，见 §0.1** | receipt exact绑定session+operation、frozen Function requirement与derived key；no fallback/latest；resolution failure终结prepared Operation且Provider=0 |
| `BLOCK-05-007-08` | BEH-002仍把builder missing/mismatch写成prepare deny，但WO-003/005已把single resolve owner给WO-008；prepare时resolve再丢lease会产生detach TOCTOU | ITEM-05 Behavior + WO-003/005/008 owners | 保持WO-003/005裁决：prepare只冻结full descriptors；把BEH-002改为pre-dispatch run deny；WO-008在每次dispatch前resolve并stack-hold lease | ACT-007 attachment registry call exact0；prepared binding显式descriptor；detach/restart不改prepared bytes，WO-008 missing/mismatch Provider=0 |
| `BLOCK-05-007-09` | current Operation没有initializing/ready/fail/resume command stage；freeze/resource/model任一步crash后无法same-key恢复或稳定终结 | ITEM-04 CTR-002 command fact owner | 接受第4.6/6.2节stage machine与original terminal outcome retention。**Domain `recordStage` 四邻接半边已由 `WO-ITEM-04-003-D` 关闭**。**Domain after-record（revision +1，状态不变）半边已由 `WO-ITEM-04-004-I` 关闭**。**Application 第一邻接 CAS 半边已由 `WO-ITEM-04-004-J` 关闭**。**后继三边 CAS 半边已由 `WO-ITEM-04-004-K` 关闭**。**inspect 多 stage 半边已由 `WO-ITEM-04-004-L` 关闭**。**Domain finalize after-record 半边已由 `WO-ITEM-04-004-M` 关闭**。**Application finalize CAS 半边已由 `WO-ITEM-04-004-N` 关闭**。**inspect `ready` 投影半边已由 `WO-ITEM-04-004-O` 关闭**。**Domain `fail-preparation` 半边已由 `WO-ITEM-04-003-E` 关闭**。**Domain fail after-record copy 半边已由 `WO-ITEM-04-003-F` 关闭**。**Application fail CAS 半边已由 `WO-ITEM-04-004-R` 关闭**。**Application fail Port 半边已由 `WO-ITEM-05-007-O` 关闭**。**inspect fail 投影半边已由 `WO-ITEM-04-004-S` 关闭**。**Application inspect fail Port 半边已由 `WO-ITEM-05-007-P` 关闭**。**Application finalize 两 digest Port 半边已由 `WO-ITEM-05-007-S` 关闭**。**Application recordStage fact payload 半边已由 `WO-ITEM-04-004-U` 关闭**。**Application inspect `facts` 前缀半边已由 `WO-ITEM-04-004-V` 关闭**；完整 binding 对象 / callContext / 007 整页仍 open | 每个stage单一aggregate CAS/fresh stage key；same key resumes exact next stage；ready/failed immutable；unknown不自动dispatch/replay |
| `BLOCK-05-007-10` | `operationTotalMs`从prepare还是run开始、异步freeze/resource/model如何cancel/timeout未定义；public没有pending handle/signal，upstream Ports没有deadline | ITEM-05 CTR-005 + ITEM-04 Clock/deadline + upstream Port owners | 接受第6.1节：deadline从Operation begin的accepted Clock开始；pending prepare明确不提供caller cancel，只有trusted Session/runtime lifecycle可经ITEM-04 cancel；Port owner接受其deadline/signal，stage边界复验。**Domain `operationDeadlineDigest` 预像半边已由 `WO-ITEM-05-007-D` 关闭**。**Domain checkDeadline 三数闸半边已由 `WO-ITEM-04-004-E` 关闭**。**Application Clock now + `operationTotalMs` 不变量半边已由 `WO-ITEM-04-004-G` 关闭**。**Application checkDeadline 后继 stage 前缀半边已由 `WO-ITEM-04-004-T` 关闭**。**Application checkDeadline Port 半边已由 `WO-ITEM-05-007-V` 关闭**。**context checkDeadline 半边已由 `WO-ITEM-05-007-V2` 关闭**。**Application begin persist `operationTotalMs` 半边已由 `WO-ITEM-04-004-W` 关闭**。**Application checkDeadline 读 stored total 对账半边已由 `WO-ITEM-04-004-X` 关闭**。**Durable deadline Clock 三元组半边已由 `WO-ITEM-04-004-Y` 关闭**。**`DeadlineV1` 装配半边已由 `WO-ITEM-05-007-W` 关闭**。**Application cancelPreparation 半边已由 `WO-ITEM-05-007-X` 关闭**。**inspect cancel 投影半边已由 `WO-ITEM-04-004-Z` 关闭**（`outcome=cancelled` + `FUNCTION_CANCELLED`；无 signal）。**cancelled → 已中止 process-local signal 半边已由 `WO-ITEM-04-004-AA` 关闭**（无 controller 登记 / 无 `callContext`）。**05 cancelled signal 转发半边已由 `WO-ITEM-05-007-Y` 关闭**；**live signal 登记半边已由 `WO-ITEM-04-004-AB` 关闭**（resume 惰性 mint；cancel `applied` 后 abort）。**context 装配半边已由 `WO-ITEM-05-007-Z` 关闭**（007-W + 004-AB；无 phantom own key）；007 整页仍 open | 无JS timer race；slow/hung Port有accepted deadline；lifecycle cancel/expiry Provider=0并返回same terminal truth；Promise drop不取消durable command |
| `BLOCK-05-007-11` | Function/Contract/Admin/freeze/Model/Operation/Resource错误没有prepare-specificclosed mapping、precedence或safe terminalization | ITEM-05 shared error owner + ITEM-04 terminal outcome owner | 接受第5.2/5.3节mapping、safe issue和before/after-begin distinction。**Domain `failureFingerprint` 预像半边已由 `WO-ITEM-05-007-F` 关闭**。**Domain public-error policy 半边已由 `WO-ITEM-05-007-M` 关闭**。**已出现 Port code 的 source→public 半边已由 `WO-ITEM-05-007-ORCH` 关闭**；metadata / WO-002 / public wrapper 全表 / 007 整页仍 open | source code唯一target；created Operation后的deterministic deny有exact failed/cancelled truth；unknown映射reconciliation；无raw body/ref existence oracle |
| `BLOCK-05-007-12` | direct predecessors WO-002～006已`done / accepted`；ITEM-03 resolution、ITEM-04 operation/resource与ProductFunction/Contract freeze composition source仍未全部accepted/落地 | 各上游WO source owner | 只实现各自accepted allowlist；ACT-007不复制Admin/freeze/Operation/Resource/model/attachment | WO-002～006、ITEM-03 ACT-008、ITEM-04 operation/resource、ITEM-06 WO-005均`ready / done`且actual pins填入第2.2节 |
| `BLOCK-05-007-13` | 没有prepare fixture、literal fingerprint/stage oracle、crash/race/mutation strength或direct argv | ITEM-05 Plan / ACT-007 fixture owner | 接受第7.2～7.4节`FX-015`、44 cases、22 mutants与direct gates。**2026-08-19 leftover：44 cases 仍绑未验收外国 owner，不得冻整表，见 §0.1** | fixture root/nested schema/IDs/orderexact；expected不由production helper生成；每个mutant被focused test杀死 |

解锁顺序：先关闭`01～11、13`并同步Plan/Contract/Behavior、README与受影响WO pins；逐字段/byte/owner评审第3～8节，全部等价才把设计改为`ready`。再关闭execution-only `12`、填actual SHA并通过source gate；全部direct predecessor `ready / done`后执行状态才可`ready`。任一上游选择不同input persistence、Operation stage、deadline或binding shape时必须重审，不能只改状态。

### 0.1 2026-08-19 leftover 裁决（本轮结论）

对照 `03-012-S`：只有「独立可观察半边 + 外国 blocker 可诚实标 out of scope」才能冻字母页。本 leftover 不是那种半边。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| Function persist | **已关，不再切** | `007-G` / `007-H` freeze persist + `007-PUT` `binding.object` + `007-PIPE` handle + `prepare-pipeline.test.ts` 已证明 begin → stage → Store/CAS → freeze persist → binding → 同 Store 重启相等 |
| 把已有 PIPE 再包一层 public | **过薄，不新建** | `007-ORCH` / `007-PUT` 已吃预计算键；`007-PIPE` 已从 Operation ref 投影 `PreparedProductFunctionRunV1`。再包一层无新可观察行为 |
| 四键 public `prepare` → 可恢复 handle | **不能冻** | 仍缺外国事实，见下表。不是再切纯函数就能关 |
| `FX-ITEM-05-015` 44 cases | **不能冻整表** | 仍绑未验收外国 owner。fixture 文件不存在、未被已验收切片占用，但本轮不得领取 |

外国事实仍缺（关不了本 leftover）：

| 缺口 | 唯一 owner | 当前事实 |
|---|---|---|
| `modelPolicy` / `requiredCapabilities` 抽取 | ITEM-05 WO-006 leftover + ITEM-03 ACT-008 consumer | Function 只有 `modelSelection`；purpose 只有 opaque `requirementsFingerprint`。`ResolveModelInputV1` 恒要完整 `ModelCapabilityRequirementV1`。`007-N` 把 compiler 标 out of scope |
| BEH-002 builder/validator missing = prepare deny | ITEM-05 Behavior + WO-003/005/008 | `BLOCK-05-007-08` 要求改成 pre-dispatch run deny；未改 |
| CTR-005 public 类型 / command schema | CTR-005 + WO-012/013 | `PrepareProductFunctionInput` 仍有 `modelOverride`；`PreparedProductFunctionRun` 仍是瘦类型。012/013 仍是占位。本页 §1.3 禁止新增 facade/command |
| `ProductFunctionPrepareMetadataPort` | ACT-007 Port | `getFunction` / `getContract` 未验收。ORCH 明确不覆盖 `metadata.getFunction` / WO-002 现场校验 |
| `callContext` / model `recover` / input `read` | ITEM-04 + `007-N` + 008 handoff | 半边仍 open；`read` 是 008，ACT-007 call=0 |
| FX-015 `PREP-24` / `27` / `28` / `34` / `35` / `38` / `39` / `40` / `43` | 04 resource / policy extract / callContext / 06 `resolveForUse` / 008 detach / Host | 16MiB chunk、model exact/purpose、cancel race、delete-after-ready、detach、Host unavailable 都不是本页能单独关的 |

与 `03-012-S` 的差别：`012-S` 能领 JS command 接线、把 HTTP/ledger/三态标 out of scope。四键 public prepare 不能把 `requiredCapabilities` 抽取、BEH-002、CTR-005 public 类型诚实标 out of scope 还声称交出可恢复 handle。

### 0.2 2026-08-19 leftover 核对（本轮；不冻）

对照 `03-012-S` / 009-D / 005-D：本 leftover **仍不是**可冻半边。**不得新建 `007-PUBLIC` 或下一空非 `G` 字母页。** 不解 blocker，不把页首改为 ready。不得占用 `FX-ITEM-05-015`。不得把 `007` / `008` / `04-011` / `03-010` / `03-012` / `12-005` 整页标 ready。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| Function persist | **已关，不再切** | `007-G`/`007-H` freeze persist + `007-PUT` + `007-PIPE` + `prepare-pipeline.test.ts` 已证明 begin → stage → Store/CAS → freeze persist → binding → 同 Store 重启相等 |
| 再包 PIPE 一层 public / 改名 factory | **过薄，不新建** | `007-ORCH`/`007-PUT` 已吃预计算键；`007-PIPE` 已从 Operation ref 投影 `PreparedProductFunctionRunV1` |
| 四键 public `prepare` | **不能冻** | 见下表。不是再切纯函数就能关 |
| `requiredCapabilities` Domain compiler | **不能冻** | ACT-006 明确不声明 capability requirement。exact 变体只有 `modelRef`，须读 ITEM-03 model catalog；purpose 只有 opaque `requirementsFingerprint`，不可反解 `ModelCapabilityRequirementV1`。`007-N` 把 compiler 标 out of scope 且只收已派生输入 |
| `ProductFunctionPrepareMetadataPort` 再包 Admin get | **过薄** | Function/Contract Admin get 已验收。再包一层不解 BEH-002 / CTR-005 public 类型 |
| `FX-ITEM-05-015` 44 cases | **不能冻整表** | 仍绑未验收外国 owner。本轮不得领取 |

外国事实仍缺（与 §0.1 同，本轮无新落地）：`modelPolicy` 抽取、BEH-002 builder missing=prepare deny 未改成 pre-dispatch run deny、CTR-005 仍有 `modelOverride` / 瘦 `PreparedProductFunctionRun`、metadata Port 未验收、`callContext` / model `recover` / input `read` 半边仍开。012/013 仍是占位。本页 §1.3 禁止新增 facade/command。

本 leftover 没有产品 allowlist、没有新 CTR/FX。页首保持 `incomplete/blocked`。

### 0.3 2026-08-23 leftover 核对（本轮；不冻）

03-012 planted live send 与 05-008 Function Host-execute compose 已 `ready/done`。本轮再核：wrapping PIPE 仍过薄；`requiredCapabilities` / BEH-002 / CTR-005 / FX-015 44 cases 仍绑外国 owner。**不得新建 `007-PUBLIC`。** 不解 blocker，不把页首改为 ready。不得占用 `FX-ITEM-05-015`。不得把 `007` / `008` / `04-011` / `03-010` / `12-005` 整页标 ready。

### 0.4 2026-08-23 leftover 核对（03-010 leftover consume 之后；不冻）

03-010 leftover consume 已关。本轮再核：wrapping PIPE / public prepare 仍过薄。`requiredCapabilities` / FX-015 44 cases 仍外国。**不得新建 `007-PUBLIC`。** 不解 blocker。不得占用 `FX-ITEM-05-015`。不得把 `007` / `04-011` / `12-005` 整页标 ready。

### 0.5 2026-08-23 leftover 核对（03-010 leftover settle 之后；不冻）

03-010 leftover settle 已关。本轮再核：wrapping PIPE / public prepare **仍过薄**。`requiredCapabilities` / BEH-002 / CTR-005 / FX-015 44 cases 仍外国。**不得新建 `007-PUBLIC`。** 不解 blocker。不得占用 `FX-ITEM-05-015`。不得把 `007` / `04-011` / `03-010` / `12-005` 整页标 ready。

### 0.6 2026-08-23 leftover 核对（05-012 leftover remaining unique 之后；不冻）

05-012 leftover remaining unique **KEEP_BLOCKED**：wrapping PIPE / leftover-pin finalize / Host execute 当 command **过薄**；envelope-only **微 WO**；public barrel / typed `T` / `requiredCapabilities` 仍外国。本轮再核 007 public prepare：

- wrapping PIPE 当 command / public **过薄**。`007-PIPE` 已投影 `PreparedProductFunctionRunV1`。true owner 仍是本页 leftover，不是 012。
- wrapping leftover-pin finalize 当 typed `T` **过薄**。05-009 仍开。
- wrapping Host execute 当 public **过薄**。05-008 leftover Host execute 已 `ready/done`。
- `requiredCapabilities` / BEH-002 / CTR-005 / FX-015 44 cases **仍外国**。
- **KEEP_BLOCKED。** **不得新建 `007-PUBLIC`。** 不解 blocker。不得占用 `FX-ITEM-05-015`。不得把 `007` / `008` / `009` / `012` / `04-011` / `03-010` / `12-005` 整页标 ready。

### 0.7 leftover remaining unique（2026-08-24；KEEP_BLOCKED；不冻四键 public prepare）

persist 半边已关。05-012 leftover type-only `ProductFunctionP0PartialV1` 已 `ready/done`（prepare+run types）。本 leftover remaining unique **不是**再包 PIPE / type-only。四键 public prepare **仍不能冻**。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| 把已有 PIPE 再包一层 public `prepare` | **过薄，不新建** | `007-PIPE` 已从 Operation ref 投影 `PreparedProductFunctionRunV1`。再包一层无新可观察行为 |
| 四键 public `prepare` → 可恢复 handle | **不能冻** | 仍缺下表外国事实。不能把它们诚实标 out of scope 还声称交出可恢复 handle |
| `requiredCapabilities` Domain compiler | **不能冻** | ACT-006 不声明 capability requirement。exact 变体只有 `modelRef`；purpose 只有 opaque `requirementsFingerprint`。`007-N` 把 compiler 标 out of scope |
| `ProductFunctionPrepareMetadataPort` 再包 Admin get | **过薄** | Function/Contract Admin get 已验收。不解 BEH-002 / CTR-005 public 类型 |
| `FX-ITEM-05-015` 44 cases | **不能冻整表** | 仍绑未验收外国 owner。本轮不得领取 |

**leftover remaining unique exact：** `modelPolicy` / `requiredCapabilities` 抽取；BEH-002 builder missing 改成 pre-dispatch run deny；CTR-005 去掉 `modelOverride` 并补完整 `PreparedProductFunctionRun`；`ProductFunctionPrepareMetadataPort` 验收；`callContext` / model `recover` / input `read`；FX-015 仍绑 04 resource / policy extract / 06 `resolveForUse` / 008 detach / Host 的行。

**KEEP_BLOCKED。** **不得新建 `007-PUBLIC`。** 不解 blocker。不得占用 `FX-ITEM-05-015`。本 leftover 没有产品 allowlist、没有新 CTR/FX。页首保持 `incomplete/blocked`。不得把 `007` / `008` / `009` / `012` / `04-011` 整页标 ready。迁移分类=`全新实现`（本 leftover 不冻；四键 public prepare 不是 Adeptify prepare DTO 可直接搬）。

## 1. 功能与目标

### 1.1 真实职责

本Action把一次typed App input准备为“尚未dispatch、可由Operation ref恢复”的ProductFunction invocation：

1. 精确读取并验证Function及其input/output Contract metadata；
2. 用WO-002 pure validator把input变成canonical immutable value与valid receipt；
3. 经ITEM-04唯一writer创建一个Operation和一个Attempt，二者都处于prepared且无dispatch fence；
4. 冻结exact Function bundle和same-kind Contract bundle；
5. 将canonical input bytes写成ITEM-04 `preparation_input` ResultResource；
6. 用frozen Function model policy取得ITEM-03 exact resolution receipt；
7. 把上述refs/digests/descriptors一次finalize进ITEM-04 Operation preparation binding；
8. 返回可由Operation binding重建的immutable `PreparedProductFunctionRunV1`。

### 1.2 用户结果

- valid prepare返回一个Operation/Attempt prepared handle；PromptBuilder、validator、Provider call均为0。
- same Function/session/input/key并发或restart只产生一个logical Operation/Attempt/input resource/model resolution/binding；different input稳定冲突。
- Function/Contract/model更新或删除不会silent latest；prepare要么冻结请求的exact revisions，要么安全失败。
- prepare进程退出后，WO-008只凭Operation ref即可读回input resource和全部frozen facts，不要求App重传input或callback。

### 1.3 明确非目标

- 不调用PromptBuilder、semantic validator、ModelCall或Provider；不创建dispatch fence、usage、terminal result/event。
- 不attach/resolve/detachcallback；只保存由frozen snapshots给出的full descriptor。
- 不执行Tool/MCP/Agent loop/effect/approval，不访问App repository/entity或UI state。
- 不实现Admin CRUD、generic freeze registry、Model resolution、Operation/Attempt reducer、ResultResource store、Clock、Store、SHA或owner第二版本。
- 不自动retry/fallback、读取latest Function/Contract/Model、重开terminal Operation、rollback已提交resource/freeze receipt或background恢复。
- 不新增public facade/command/export/example、dependency/config/lockfile或修改其他Item source。

## 2. 必要背景与系统边界

### 2.1 架构边界

requirements的S2要求typed Function完成后可restart replay；architecture固定`Function/Input validation → Operation+Attempt prepared → exact Model resolution → later dispatch`。因此prepare不能只是内存对象拼装，也不能把callback或正文塞进Operation。正确分工是：ITEM-05拥有Function-specific顺序和binding schema；ITEM-04拥有Operation/Attempt与input ResultResource写入；ITEM-06拥有immutable resource freeze；ITEM-03拥有Model resolution；WO-008拥有attachment use lease和dispatch fence。

调用方向保持`App adapter → future facade → prepare application → narrow Ports → ITEM-03/04/06 owners → immutable refs/receipts`。Domain prepared-binding helper无I/O；Application不获得Store/Host/repository；Port不实现state。OwnerScope只由Runtime composition注入，public input不能选择。

### 2.2 当前 source pins

这些SHA是审计时current truth，不是执行许可；accepted修订会改变它们。解锁时必须逐项替换literal，不能自动接受目录hash或相近接口。

| Source | 当前事实 | SHA-256（hex） |
|---|---|---|
| `AGENTS.md` | WO/owner/Host/security/verification规则 | `9ec4f5490330206013503e6967609897809a74f2d4892765831411cf4d5399f5` |
| `docs/product/requirements.md` | `F-01～F-03`、S2/AC-4 | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` |
| `docs/product/architecture.md` | ProductFunction调用顺序、Operation/Attempt/ResultResource owner | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` |
| `ITEM-05/README.md` | ACT-006 `done / accepted`；ACT-007 `incomplete / blocked` | `796989a3d6d541c817b6bff6e42b3408b6646474a28daeac03ca4655f8f5dc6f` |
| `ITEM-05/plan.md` / `contract.md` / `behavior.md` | Plan `rc.10` / Contract `rc.9` / Behavior `rc.10`；current prepare gap | `f99c0e4bdbb95898039cd6440cc092f389e9fb1983bd31d68805ddd9a3c0bdd4` / `8e2f10a1fe2b55230056fe19baa33d2c64c4cf4d38e0e8865e636118b696793c` / `e2bce79c014ecac2394e66b2bc9072875e1c53dc40533ce40abf48658d081e4f` |
| `WO-ITEM-05-001.md` | Contract compiler `ready / done`，accepted | `f68732ffc44f62aa104d44b44b1af12a22954206f3acbedbce67239ba53f1961` |
| `WO-ITEM-05-002.md` | value validation `ready / done`，accepted | `9a4906d4d1bb5cec124dafcb263cec854d0dec2dc354a8703a9e0bb481284e10` |
| `WO-ITEM-05-003.md` | validator attachment `ready / done`，accepted | `7e57e76390ec9de8aa41bfde17f102b08be18a6f737f437211a7ae8ce22150e6` |
| `WO-ITEM-05-004.md` | Contract Admin `ready / done`，accepted | `7cd06665cc1fc508c41970261c9a31e3b29bb783171fe6b08d273f8b2bdf22ae` |
| `WO-ITEM-05-005.md` | PromptBuilder attachment `ready / done`，accepted | `eafd84ccce67ac1f36b3475679c41321d76f08d62c1d9d86a3edec2d76157d01` |
| `WO-ITEM-05-006.md` | Function Admin/relation `ready / done`，accepted | `2a193015774104f3140b72a19ff37bf6912c8bbbcce5542425983ee6422209c7` |
| `WO-ITEM-05-008/009/010/011/012/013.md` | execution/validation/recovery/harness/command/public consumers仍placeholder | `8f6c62ef42c081714b2f0f260e3da8beb62c61fcdd5b8da8e1b2fa50a11c8303` / `76982423557128e0fb6c04947c91b298e58ec3a909f8f3670c970797e4fa78b1` / `beaeda4dec019f5df03c05213d3dada0b26cbb33dae5af5b18aae629c6c8b82b` / `f6aba8592f383e4e7c013a48c11748d536f399651e0f70e661a3d1157828d91d` / `8df2bcacb09c53190c27d6212ddd705bcb1c603b67d3bbb63a5ffff8a9efce95` / `8aef4b953c42ff2b752278d58a459838d4e69a0d23829d0d6290d7ade0148eb5` |
| `ITEM-03 contract/WO-008` | Model resolution `rc.10` / `incomplete / blocked` | `bb2ae632a0e1769717bd0597011efab646dd2df37cd40fa8f7498a74585fc4ea` / `7f625ca965d32e18340de4d8a8a6a202b0473604e8a03d46794706b3426255fa` |
| `ITEM-04 contract/behavior/WO-004/WO-007` | Operation/Resource designs均未闭合 | `2c696f27ba54368fcc9d7d94d87e056e7714560fbde6236cdb03f818bbbe91dd` / `baf57d1350b3d008c969533f2d7fcea477647e8d22e81447eeac05c8876af65e` / `43cbcecad9ea25b94d00a1991c43ad21de785043f7c718743e1a89be6ce33928` / `4a6d4d5ade89fd1deeddc91c6fca61b44a0a9ddd9ef65958a9e07d88a2fe51d6` |
| `ITEM-06 contract/behavior/WO-005` | freeze Contract `rc.7`/Behavior `rc.8`；WO incomplete | `73748e8007148dae1082baef9f7939f4a8c55dad02c3feb4ed5a22b4efe2eac4` / `6184404bed53035d48d5ec3e00451a85a2973a24f1673ffeb9f5b9c5e64175cb` / `fa8b4a7a8653919178d1e387dff843ef01f7cf94502249674cd0b7465ec4911f` |
| `packages/sdk/src/session/domain/operation-ref.ts` | accepted exact Operation ref validator only | `bb17eb740e9e57fc7a24ad5c5df3ac021378c42d33ab1aca28c38b65a0b4f54d` |
| `packages/sdk/src/host/contract.ts` / `kernel/sha256.ts` | accepted Host types / SHA helper | `fb5651f6d587db71ecd5cbdc65b9f49050b954e42b5a873568d425ef14dcea83` / `09a9e4645d8f60a6f879fc4934e499c4f848a3727b8682de2b2bec775f4755fc` |

### 2.3 当前真实 source truth

- WO-001～006的`packages/sdk/src/function/`与ITEM-05 focused tests已存在并accepted；prepare service、prepared binding、prepare Port与FX-015仍不存在。
- `packages/sdk/src/model/domain/resolution.ts`、model resolution application不存在。
- ITEM-04只有Session core/application与operation-ref validator；Operation/Attempt reducer/service/repository及ResultResource source不存在。
- ITEM-06 generic Admin/freeze source已存在；当前仍没有ACT-007需要的ProductFunction/Contract freeze composition、narrow Ports、scope truth或联合use decision。
- 因此前置文档中的candidate type不能当import source，Memory/scripted double也不能解锁execution。

### 2.4 真实直接上下游与consumer

| 关系 | 唯一owner | ACT-007 exact消费/提供 |
|---|---|---|
| Function metadata/freeze | WO-006 + ITEM-06 | get exact snapshot→freeze one ProductFunction withprompt descriptor；不读latest、不resolvecallback |
| Contract metadata/value validation/freeze | WO-001/002/004 + ITEM-06 | get exact distinct input/output snapshots、recompile、validate input、freeze exact 2 entries与output validator descriptor |
| Operation/Attempt | ITEM-04 CTR-002 | begin/resume/finalize/fail/inspect；ITEM-04唯一aggregate writer；ACT-007不拿repository |
| prepared input bytes | WO-002 encoder + ITEM-04 CTR-005 | write/read `preparation_input` ResultResource；正文不进Operation/error |
| Model resolution | ITEM-03 ACT-008 | frozen Function selection+requirement、session/Operation/derived key→exact receipt；nofallback |
| attachment lifecycle | WO-003/005 | prepare仅保存descriptor，registry call0；WO-008才resolve lease |
| immediate execution consumer | WO-008 | Operation ref→readybinding→resource read→frozen use decisions→dispatch fence；不读latest metadata |
| result/recovery/harness/command/public | WO-009/010/011/012/013 | consume same binding/validation lineage；inspect/replay同一Operation truth；recording Port parity；不建第二prepare ledger |

## 3. 架构位置与调用链

### 3.1 Conditional完整调用链

```text
App typed input
→ future ProductFunction facade
→ PrepareProductFunctionService（ACT-007唯一Function-specific owner）
→ exact Function/Contract read Ports
→ compile snapshots + validateJsonValueV1 + canonical JSON bytes encoder
→ ProductFunctionOperationPreparationPort.begin
   → ITEM-04 single aggregate: Operation prepared + Attempt prepared + command stage
→ ProductFunction/Contract Freeze Ports
   → ITEM-06 same-kind immutable bundles scoped toSession+Operation
→ PreparedInputResourcePort.write
   → ITEM-04 ResultResource chunks/receipt, role=preparation_input
→ ModelResolutionPort.resolve
   → ITEM-03 exact frozen resolution receipt
→ ProductFunctionOperationPreparationPort.finalize
   → ITEM-04 same aggregate stores bounded product_function_v1 binding
→ PreparedProductFunctionRunV1 immutable projection
```

每一步前后均无Provider/PromptBuilder/validator调用。Operation begin是第一条invocation-visible write；之前invalid input没有Operation。begin之后的deterministic deny必须经ITEM-04 fail stage形成terminal truth；unknown保持reconciliation。Freeze/resource/model各自保持自己的唯一durable owner，Operation只保存refs/digests。

### 3.2 Conditional module owner matrix

| File | 唯一职责 | 永久禁止 |
|---|---|---|
| `function/domain/prepared-function.ts` | V1 prepared binding/output types、closed compiler/cross-link、key/fingerprint preimages | I/O、Store/Clock、Admin/freeze/model/resource calls、input正文、callback |
| `function/ports/prepare-function.ts` | metadata/freeze/Operation/input-resource/model/deadline窄Port与closed outcome declarations | implementation/state、repository/Host、generic invoke、Map/mutex、public export |
| `function/application/prepare-function.ts` | public wrapper顺序、WO-002 validation、derived keys、stage orchestration、safe error/projection | direct Store/repository/Clock、callback resolve、Provider、latest、second ledger |
| `fixtures/item-05/product-function-prepare-v1.json` | closed literal preimage/stage/race/crash/redaction oracle | input正文、prompt/response、secret、owner/path/callback、runtime-generated expected |
| `test/item-05/prepare-function.test.ts` | independent frame/hash/stage oracle、recording Port call order、mutant kill | production implementation、real Host durability claim、写fixture |

### 3.3 Operation preparation Port（等待ITEM-04接受）

```ts
declare const preparationCallContextType: unique symbol;

export interface ProductFunctionPreparationDeadlineV1 {
  readonly schemaVersion: 1;
  readonly startedAtMonotonicMs: number;
  readonly expiresAtMonotonicMs: number;
  readonly clockFingerprint: string;
  readonly deadlineDigest: `sha256:${string}`;
}

export interface ProductFunctionPreparationCallContextV1 {
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly deadline: ProductFunctionPreparationDeadlineV1;
  readonly signal: AbortSignal;
  readonly [preparationCallContextType]: true;
}

export type ProductFunctionPreparationFactV1 =
  | Readonly<{ kind: "function_bundle";
      ref: ExactRef<"frozen-resource-bundle">;
      receiptDigest: `sha256:${string}` }>
  | Readonly<{ kind: "contract_bundle";
      ref: ExactRef<"frozen-resource-bundle">;
      receiptDigest: `sha256:${string}` }>
  | Readonly<{ kind: "input_resource";
      ref: ExactRef<"result-resource">;
      receiptDigest: `sha256:${string}` }>
  | Readonly<{ kind: "model_resolution";
      ref: ExactRef<"model-resolution-receipt">;
      receiptDigest: `sha256:${string}` }>;

export interface ProductFunctionPreparationProgressV1 {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly stage: Exclude<ProductFunctionPreparationStageV1, "ready">;
  readonly facts: readonly ProductFunctionPreparationFactV1[];
  readonly callContext: ProductFunctionPreparationCallContextV1;
}

export type ProductFunctionPreparationTerminalOutcomeV1 =
  | Readonly<{ outcome: "failed";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      errorCode: Exclude<ProductFunctionPrepareTerminalCodeV1,
        "FUNCTION_CANCELLED" | "RECONCILIATION_REQUIRED"> }>
  | Readonly<{ outcome: "cancelled";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      errorCode: "FUNCTION_CANCELLED" }>
  | Readonly<{ outcome: "reconciliation_required";
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt"> }>;

export interface ProductFunctionPreparationBeginUnknownV1 {
  readonly outcome: "begin_unknown";
  readonly operationId: string;
  readonly attemptId: string;
}

export interface ProductFunctionOperationPreparationPort {
  begin(input: Readonly<{
    schemaVersion: 1;
    kind: "product_function";
    sessionRef: ExactRef<"session">;
    operationId: string;
    attemptId: string;
    commandFingerprint: `sha256:${string}`;
    inputValueFingerprint: `sha256:${string}`;
    operationTotalMs: number;
    idempotencyKey: string;
  }>): Promise<
    | Readonly<{ outcome: "new" | "resume";
        progress: ProductFunctionPreparationProgressV1 }>
    | Readonly<{ outcome: "ready";
        binding: ProductFunctionPreparationBindingV1 }>
    | ProductFunctionPreparationTerminalOutcomeV1
    | ProductFunctionPreparationBeginUnknownV1
  >;
  recordStage(input: Readonly<{
    callContext: ProductFunctionPreparationCallContextV1;
    expectedStage: Exclude<ProductFunctionPreparationStageV1, "ready">;
    nextStage: ProductFunctionPreparationStageV1;
    fact: ProductFunctionPreparationFactV1;
    stageIdempotencyKey: string;
  }>): Promise<
    | Readonly<{ outcome: "continue";
        progress: ProductFunctionPreparationProgressV1 }>
    | Readonly<{ outcome: "ready";
        binding: ProductFunctionPreparationBindingV1 }>
    | ProductFunctionPreparationTerminalOutcomeV1
  >;
  finalize(input: Readonly<{
    callContext: ProductFunctionPreparationCallContextV1;
    expectedStage: "model_resolved";
    binding: ProductFunctionPreparationBindingV1;
    stageIdempotencyKey: string;
  }>): Promise<
    | Readonly<{ outcome: "ready";
        binding: ProductFunctionPreparationBindingV1 }>
    | ProductFunctionPreparationTerminalOutcomeV1
  >;
  fail(input: Readonly<{
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    expectedStage: Exclude<ProductFunctionPreparationStageV1,"ready">;
    errorCode: Exclude<ProductFunctionPrepareTerminalCodeV1,
      "FUNCTION_CANCELLED" | "RECONCILIATION_REQUIRED">;
    failureFingerprint: `sha256:${string}`;
    stageIdempotencyKey: string;
  }>): Promise<
    | Readonly<{ outcome: "ready";
        binding: ProductFunctionPreparationBindingV1 }>
    | ProductFunctionPreparationTerminalOutcomeV1
  >;
  checkDeadline(input: Readonly<{
    callContext: ProductFunctionPreparationCallContextV1;
  }>): Promise<
    | Readonly<{ outcome: "active" }>
    | Readonly<{ outcome: "ready";
        binding: ProductFunctionPreparationBindingV1 }>
    | ProductFunctionPreparationTerminalOutcomeV1
  >;
  inspect(input: Readonly<{
    operationRef: ExactRef<"operation">;
  }>): Promise<
    | Readonly<{ outcome: "resume";
        progress: ProductFunctionPreparationProgressV1 }>
    | Readonly<{ outcome: "ready";
        binding: ProductFunctionPreparationBindingV1 }>
    | ProductFunctionPreparationTerminalOutcomeV1
  >;
}
```

ITEM-04 implementation必须一次aggregate CAS创建Operation+Attempt prepared；`recordStage/finalize/fail`也各自只写同aggregate的command fact，不能调用方顺序写Operation row和Attempt row。每stage idempotency key/fingerprint full-retained；ready/failed/cancelled不可回退。Port返回的ref revision必须对应该aggregate outcome，不能预言固定revision或cast Store ref。

`facts`是durable ordered prefix：`operation_prepared=[]`；`function_frozen=[function_bundle]`；`contracts_frozen`再追加`contract_bundle`；`input_persisted`再追加`input_resource`；`model_resolved`再追加`model_resolution`。`recordStage`只接受相邻四对`operation_prepared→function_frozen`、`function_frozen→contracts_frozen`、`contracts_frozen→input_persisted`、`input_persisted→model_resolved`，且fact kind必须等于目标stage新增项；kind、数量、顺序或stage不匹配直接reconciliation，不跳stage。`callContext`只能由ITEM-04根据durable Operation/Attempt/Clock/cancel truth创建；它是process-local capability，symbol与`signal`不编码、不hash、不写binding。restart由`begin/inspect`返回新context。`signal`只中止in-flight work；terminal winner始终由aggregate CAS outcome决定。

`begin_unknown`只允许`begin`在Host无法证明aggregate是否commit且尚不能取得exact refs时返回；Application映射为无`operationRef`的`RECONCILIATION_REQUIRED`，不得自动再调begin或伪造revision。caller之后显式用same public key重试时，ITEM-04 command owner按原key/fingerprint inspect/recover并返回new/resume/terminal；这不是ACT-007第二ledger。

Port input/output必须是fresh closed plain objects；除process-local `AbortSignal`外全部deep-frozen。Operation/Attempt/Session/fact refs逐个走其accepted exact validator；digest exact `sha256:`+64 lowercase hex；derived IDs/keys均服从safe ASCII `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`与UTF-8 `1..256`；`operationTotalMs`为integer `1..900000`且拒绝negative zero。任何unknown outcome/key、extra/undefined、wrong ref kind/revision、deadline overflow/clock mismatch或call-context cross-link mismatch都不能cast成success，统一进入reconciliation。

### 3.4 Prepared input Resource Port（等待ITEM-04接受）

```ts
export interface PreparedInputResourceReceiptV1 {
  readonly schemaVersion: 1;
  readonly resourceRef: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly role: "preparation_input";
  readonly mediaType: "application/json";
  readonly canonicalJsonUtf8Bytes: number;
  readonly valueFingerprint: `sha256:${string}`;
  readonly contentDigest: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}

export interface PreparedInputResourcePort {
  write(input: Readonly<{
    callContext: ProductFunctionPreparationCallContextV1;
    resourceId: string;
    source: Readonly<Uint8Array>;
    canonicalJsonUtf8Bytes: number;
    valueFingerprint: `sha256:${string}`;
    idempotencyKey: string;
  }>): Promise<PreparedInputResourceReceiptV1>;
  recoverReceipt(input: Readonly<{
    callContext: ProductFunctionPreparationCallContextV1;
    resourceRef: ExactRef<"result-resource">;
    expectedReceiptDigest: `sha256:${string}`;
  }>): Promise<PreparedInputResourceReceiptV1>;
  read(input: Readonly<{
    sessionRef: ExactRef<"session">;
    operationRef: ExactRef<"operation">;
    attemptRef: ExactRef<"attempt">;
    resourceRef: ExactRef<"result-resource">;
    expectedReceiptDigest: `sha256:${string}`;
  }>): Promise<Readonly<Uint8Array>>;
}
```

`write`只接受WO-002 accepted canonical JSON bytes，size `1..16777216`且与validation receipt byte count/value fingerprint一致；ITEM-04按其chunk/owner/encryption规则持久化并返回safe receipt。其published resource record固定`kind=json`、same session、`mediaType=application/json`、byteLength/contentDigest exact、`lineage=[]`、`producedByAttemptRef=prepared attempt`、`retention={kind:"session"}`。prepared Attempt是caller input lineage，不是external dispatch proof；这个专用Port用ITEM-04 preparation context代替dispatch fence，普通ResultResource producer不能伪造该role。resource immutable；same key/same bytes返回原receipt，different bytes冲突。Application在`finally`丢弃其byte引用但不声称JS heap zeroization；Operation只存ref/digests。

### 3.5 Metadata/freeze/model窄Ports

```ts
export interface ProductFunctionPrepareMetadataPort {
  getFunction(ref: ExactRef<"product-function">): Promise<ProductFunctionSnapshot>;
  getContract(ref: ExactRef<"contract">): Promise<ContractSnapshot<unknown>>;
}

export interface ProductFunctionPrepareFreezePort {
  freezeFunction(input: Readonly<{
    callContext: ProductFunctionPreparationCallContextV1;
    ref: ExactRef<"product-function">;
    expectedFingerprint: `sha256:${string}`;
    idempotencyKey: string;
  }>): Promise<FrozenResourceReceipt<"product-function", ProductFunctionAdminDefinitionV1>>;
  recoverFunctionBundle(input: Readonly<{
    callContext: ProductFunctionPreparationCallContextV1;
    bundleRef: ExactRef<"frozen-resource-bundle">;
    expectedReceiptDigest: `sha256:${string}`;
  }>): Promise<FrozenResourceReceipt<"product-function", ProductFunctionAdminDefinitionV1>>;
  freezeContracts(input: Readonly<{
    callContext: ProductFunctionPreparationCallContextV1;
    resources: readonly Readonly<{
      ref: ExactRef<"contract">;
      expectedFingerprint: `sha256:${string}`;
    }>[];
    idempotencyKey: string;
  }>): Promise<FrozenResourceReceipt<"contract", ContractAdminDefinitionV1>>;
  recoverContractBundle(input: Readonly<{
    callContext: ProductFunctionPreparationCallContextV1;
    bundleRef: ExactRef<"frozen-resource-bundle">;
    expectedReceiptDigest: `sha256:${string}`;
  }>): Promise<FrozenResourceReceipt<"contract", ContractAdminDefinitionV1>>;
}

export interface ProductFunctionModelResolutionPort {
  resolve(input: Readonly<{
    callContext: ProductFunctionPreparationCallContextV1;
    request: ResolveModelInputV1;
  }>): Promise<ModelResolutionReceiptV1>;
  recover(input: Readonly<{
    callContext: ProductFunctionPreparationCallContextV1;
    resolutionRef: ExactRef<"model-resolution-receipt">;
    expectedReceiptDigest: `sha256:${string}`;
  }>): Promise<ModelResolutionReceiptV1>;
}
```

freeze adapter内部注入registration-fixed policy、trusted capability context与scope truth；public/application不提供capability digest、owner或callback registry。Function bundle必须exact一个entry；Contract bundle必须含input/output两个distinct exact refs，再按id code-unit、revision排序为exact 2 entries。same ref无法同时满足WO-006的input/output direction relation，按corrupt Function snapshot在begin前拒绝。Model Port exact消费frozen Function `modelPolicy`，不接受App override。所有freeze/resource/model方法必须校验call context refs、deadline与abort；`recover*`只取exact committed receipt，禁止latest lookup或新建替代row。`read`是WO-008 handoff，ACT-007 call count恒0。

## 4. 技术逻辑

### 4.1 Conditional public input/output

```ts
export interface PrepareProductFunctionInputV1<TInput> {
  readonly schemaVersion: 1;
  readonly functionRef: ExactRef<"product-function">;
  readonly sessionRef: ExactRef<"session">;
  readonly input: Readonly<TInput>;
  readonly idempotencyKey: string;
}

export interface PreparedProductFunctionRunV1<TOutput> {
  readonly schemaVersion: 1;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly sessionRef: ExactRef<"session">;
  readonly functionRef: ExactRef<"product-function">;
  readonly functionFingerprint: `sha256:${string}`;
  readonly functionBundleRef: ExactRef<"frozen-resource-bundle">;
  readonly functionBundleReceiptDigest: `sha256:${string}`;
  readonly inputContractRef: ExactRef<"contract">;
  readonly inputContractFingerprint: `sha256:${string}`;
  readonly outputContractRef: ExactRef<"contract">;
  readonly outputContractFingerprint: `sha256:${string}`;
  readonly contractBundleRef: ExactRef<"frozen-resource-bundle">;
  readonly contractBundleReceiptDigest: `sha256:${string}`;
  readonly inputResource: PreparedInputResourceReceiptV1;
  readonly inputValidationReceipt: Extract<
    JsonValueValidationReceiptV1,
    { outcome: "valid" }
  >;
  readonly modelResolution: ModelResolutionReceiptV1;
  readonly promptBuilder: PromptBuilderDescriptorV1;
  readonly outputSemanticValidator?: ContractSemanticValidatorDescriptorV1;
  readonly operationDeadlineDigest: `sha256:${string}`;
  readonly preparedFingerprint: `sha256:${string}`;
  readonly [preparedOutputType]?: TOutput;
}
```

phantom symbol是declaration-only，runtime own key中不存在。输入必须plain closed own-enumerable wrapper；key exact safe ASCII `1..256`、regex`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`，不trim/default。Function/Session refs只经accepted exact validators。`input`作为opaque unknown交WO-002，outer capture不读nested getter。`modelOverride`、owner、operationId、attemptId、deadline、signal、capability digest、attachment或fingerprint extra均拒绝。

### 4.2 Durable preparation binding

```ts
export type ProductFunctionPreparationStageV1 =
  | "operation_prepared"
  | "function_frozen"
  | "contracts_frozen"
  | "input_persisted"
  | "model_resolved"
  | "ready";

export type ProductFunctionPrepareTerminalCodeV1 =
  | "FUNCTION_REVISION_UNAVAILABLE"
  | "FUNCTION_NOT_EXECUTABLE"
  | "MODEL_RESOLUTION_FAILED"
  | "FUNCTION_TIMEOUT"
  | "FUNCTION_CANCELLED"
  | "FUNCTION_PREPARE_UNAVAILABLE"
  | "RECONCILIATION_REQUIRED";

export interface ProductFunctionPreparationBindingV1
  extends Omit<PreparedProductFunctionRunV1<never>, typeof preparedOutputType> {
  readonly bindingKind: "product_function_v1";
  readonly commandFingerprint: `sha256:${string}`;
  readonly bindingDigest: `sha256:${string}`;
}

export function compileProductFunctionPreparationBindingV1(
  input: unknown,
): ProductFunctionPreparationBindingV1;
```

binding compiler closed-checks everyref/digest/receipt/descriptor and all in-value cross-links：Operation/Attempt/session一致；Function bundle唯一entry exact匹配function ref/fingerprint/descriptor；Contract bundle entries exact匹配input/output refs/fingerprints/output semantic descriptor；input receipt/resource value fingerprint、byte count与content digest一致；Model receipt session/operation与Function policy resolution一致；deadline digest语法exact；prepared fingerprint/binding digest重算exact。`operation.finalize`再唯一核对deadline digest等于aggregate truth。输出fresh/deep-frozen；不读取resource body、bundle row、callback或latest state。

`preparedCoreBytes`与ITEM-04 encoded binding各自hard max `65536` bytes，必须在append下一frame前拒绝超限；它们只含bounded refs/digests/descriptors/receipts，不含16MiB input。pure compiler standalone以`CONTRACT_MISMATCH`拒绝；ACT-007只在Operation已存在后编译candidate/returned binding，故public映射恒为reconciliation。不能截断或改存第二row。

### 4.3 ID、subkey与command preimages

`UTF8`无BOM；`FRAME`是4-byte unsigned big-endian length+bytes；SHA只用accepted helper。`ownerNamespaceDigest`由verifiedRuntime identity派生并只在factory内部。`digestHex`是`sha256:`后的64 lowercase hex。

```text
prepareKeyDigest = SHA256(
  UTF8("prologue-product-function-prepare-key-v1\0")
  || FRAME(UTF8(ownerNamespaceDigest))
  || FRAME(UTF8(rawIdempotencyKey))
)

operationId = "pfop:" + digestHex(prepareKeyDigest)

attemptId = "pfat:" + digestHex(SHA256(
  UTF8("prologue-product-function-prepare-attempt-v1\0")
  || FRAME(UTF8(prepareKeyDigest))
))

inputResourceId = "pfin:" + digestHex(SHA256(
  UTF8("prologue-product-function-prepared-input-id-v1\0")
  || FRAME(UTF8(prepareKeyDigest))
))

prepareCommandFingerprint = SHA256(
  UTF8("prologue-product-function-prepare-command-v1\0")
  || FRAME(UTF8(ownerNamespaceDigest))
  || FRAME(canonicalExactRefBytes(sessionRef,"session"))
  || FRAME(canonicalExactRefBytes(functionRef,"product-function"))
  || FRAME(UTF8(inputValueFingerprint))
  || FRAME(UTF8(inputValidationReceiptDigest))
)

operationDeadlineDigest = SHA256(
  UTF8("prologue-product-function-operation-deadline-v1\0")
  || FRAME(UTF8(operationId))
  || FRAME(UTF8(attemptId))
  || FRAME(canonicalSafeIntegerDecimalBytes(startedAtMonotonicMs))
  || FRAME(canonicalSafeIntegerDecimalBytes(expiresAtMonotonicMs))
  || FRAME(UTF8(clockFingerprint))
)

subkey(label) = "pfp:" + label + ":" + digestHex(SHA256(
  UTF8("prologue-product-function-prepare-subkey-v1\0")
  || FRAME(UTF8(prepareKeyDigest))
  || FRAME(UTF8(label))
))
```

label闭集=`operation,function,contracts,input,model,stage-function,stage-contracts,stage-input,stage-model,finalize,fail`。所有derived key满足accepted safe key且不包含raw key。`operation.begin.idempotencyKey=subkey(operation)`；各owner write/stage/finalize/fail使用同名subkey。same owner+raw key固定同Operation/Attempt；changed session/function/input/receipt只改变command fingerprint并触发ITEM-04 idempotency conflict，不创建第二Operation。deadline两数必须是`0..Number.MAX_SAFE_INTEGER`整数、同clock且`expires=started+operationTotalMs`无溢出；由ITEM-04 accepted Clock一次产生，Application不自行读取Clock或计算新的截止点。

### 4.4 Input canonical bytes与resource receipt

WO-002最小上游symbol：

```ts
export function encodeCanonicalJsonValueV1(input: Readonly<{
  value: CanonicalJson;
}>): Readonly<Uint8Array>;
```

encoder只接受WO-002 valid result的detached safe graph，并把WO-002已经唯一拥有的byte-count lexical变成bytes：object key按JS UTF-16 code-unit comparator升序、array保序，safe primitive/key/string exact采用ECMAScript `JSON.stringify` lexical/escaping，separator只用`,`/`:`，无whitespace/BOM/newline；实现逐token累计/写入，不能另建超过accepted 16MiB的中间string。UTF-8 length exact等于valid receipt `canonicalJsonUtf8Bytes`。连续两次bytes相同且fresh；decode后再`parseAndValidateJsonValueV1`必须得到same `valueFingerprint/receiptDigest`。Application在resource write前用accepted SHA helper计算`contentDigest`仅作cross-check，resource owner仍产生唯一receipt。

### 4.5 Fixed control order

1. closed-capture wrapper/ref/key；invalid时所有Port/Operation/Provider call0。
2. `metadata.getFunction(functionRef)`一次；not-found/foreign/stale同形。recompiledefinition并核对ID/fingerprint/refs/descriptors/model policy。
3. 先拒绝same input/output exact ref，再按input→output各读取Contract一次。recompile并核对fingerprints/direction/Function cross-links。
4. `validateJsonValueV1({value:input,contract:compiledInput})`一次。invalid返回`FUNCTION_INPUT_INVALID`+bounded issues；不创建Operation/freeze/resource/model。
5. encode canonical JSON bytes；核对byte count/value fingerprint。计算IDs/command/subkeys。
6. `operation.begin`（key=`subkey(operation)`）。ready直接compile/project original binding，后续Port0；failed/cancelled/reconciliation返回original truth；`begin_unknown`返回无ref reconciliation；new/resume验证progress/context/deadline/facts exact prefix后继续。
7. `checkDeadline(callContext)`；active才按stage调用`freezeFunction`，传同一context。receipt必须one entry、scope/ref/fingerprint/prompt descriptorexact；`recordStage(function_frozen,function_bundle)`并使用返回的新progress/context。
8. deadline check→`freezeContracts`。两个distinct resources按canonical顺序；receipt entries/cross-links/output descriptorexact；`recordStage(contracts_frozen,contract_bundle)`。
9. deadline check→`inputResource.write` exactbytes；验证receipt；立即drop local bytes；`recordStage(input_persisted,input_resource)`。
10. deadline check→`model.resolve`，selection/requirements只从frozen Function，session/operation exact，key=`subkey(model)`；验证receipt；`recordStage(model_resolved,model_resolution)`。
11. deadline check；组装binding并独立重算prepared/binding digests；`operation.finalize`一次，验证byte-equivalent outcome。
12. 返回fresh/deep-frozen public projection。PromptBuilder/validator registry与Provider call exact0。

stage resume必须使用progress facts，再按prefix分别调用freeze `recover*`、resource `recoverReceipt`、model `recover`取得并验证已提交receipt；不能重写或相信caller memory。尚未提交的current stage才调用write方法；write owner的same-key response-loss replay返回original receipt。若fact存在但owner row缺失/corrupt，进入reconciliation，不重建latest替代。

### 4.6 State / CAS / idempotency

```text
none --begin aggregate CAS--> Operation prepared + Attempt prepared
  operation_prepared --Function bundle--> function_frozen
  function_frozen --Contract bundle----> contracts_frozen
  contracts_frozen --input resource----> input_persisted
  input_persisted --Model resolution---> model_resolved
  model_resolved --binding CAS----------> ready

any non-ready --known deterministic deny--> Operation/Attempt failed or cancelled
aggregate command corrupt/unknown-------> Operation reconciliation_required + Attempt unknown
external owner outcome unknown----------> retain current prepared stage; public reconcile error
ready/failed/cancelled-------------------> immutable
reconciliation_required --ITEM-04 explicit reconcile only--> failed/cancelled
```

| prepare truth | Operation state | Attempt state |
|---|---|---|
| `operation_prepared..model_resolved`或`ready` binding | `prepared` | `prepared` |
| known business/timeout failure | `failed` | `failed` |
| trusted lifecycle cancel wins | `cancelled` | `cancelled` |
| ITEM-04 aggregate outcome corrupt/unknown | `reconciliation_required` | `unknown` |
| `begin_unknown` | unobserved；可能none/prepared/reconcile | unobserved |

- Operation aggregate是prepare stage与public idempotency唯一owner；freeze/resource/model各自只持有自己的receipt，不建ACT-007 ledger。
- `begin/recordStage/finalize/fail`每edge一个ITEM-04 aggregate CAS与fresh derived stage key。same edge same bytes replay；changed bytes conflict；CAS loser不silent reload/apply到新state。
- same-key concurrent callers可share logical outcome或一个执行、另一个stage replay；different keys same Function可并行创建不同Operations。
- Function/Contract read后update/delete：freeze transaction只允许exact old set或stale/tombstone，不能混合revision；failure终结已创建Operation，Provider0。
- Function bundle和Contract bundle不宣称跨kind同一freeze instant。兼容性由WO-006 durable exact relation在Function snapshot current时证明；两bundle随后各自atomic。WO-008仍在dispatch fence前resolveForUse/recheck current guards。
- result resource/model receipt在Operation finalization前已durable；finalize crash后same key从stage/fact恢复。已经commit的row不rollback/delete；unreferencedrow由其owner quota/retention处理，不由ACT-007扫描清理。
- freeze/resource/model返回unknown时Application不猜commit，也不改stage/fail；本次返回`RECONCILIATION_REQUIRED`。caller显式same-key retry只调用该current stage owner的recover/write same key；若仍不能证明才由ITEM-04转reconciliation。aggregate一旦进入reconciliation，ACT-007停止，只有ITEM-04 accepted reconcile可终结为failed/cancelled，绝不恢复prepared或直接dispatch。

### 4.7 Prepared/binding canonical preimages

descriptor bytes复用各owner acceptedcanonical bytes。optional output validator absent用zero-length `EMPTY`；不是literal null/undefined。

```text
preparedInputResourceReceiptCoreBytes =
  UTF8("prologue-product-function-prepared-input-resource-v1\0")
  || FRAME(canonicalExactRefBytes(resourceRef,"result-resource"))
  || FRAME(canonicalExactRefBytes(sessionRef,"session"))
  || FRAME(canonicalExactRefBytes(operationRef,"operation"))
  || FRAME(canonicalExactRefBytes(attemptRef,"attempt"))
  || FRAME(UTF8("preparation_input"))
  || FRAME(UTF8("application/json"))
  || FRAME(canonicalSafeIntegerDecimalBytes(canonicalJsonUtf8Bytes))
  || FRAME(UTF8(valueFingerprint))
  || FRAME(UTF8(contentDigest))

preparedInputResourceReceiptDigest = SHA256(
  UTF8("prologue-product-function-prepared-input-resource-receipt-v1\0")
  || FRAME(preparedInputResourceReceiptCoreBytes)
)

preparedInputResourceReceiptCanonicalBytes =
  preparedInputResourceReceiptCoreBytes
  || FRAME(UTF8(preparedInputResourceReceiptDigest))

preparedCoreBytes =
  UTF8("prologue-product-function-prepared-core-v1\0")
  || FRAME(canonicalExactRefBytes(operationRef,"operation"))
  || FRAME(canonicalExactRefBytes(attemptRef,"attempt"))
  || FRAME(canonicalExactRefBytes(sessionRef,"session"))
  || FRAME(canonicalExactRefBytes(functionRef,"product-function"))
  || FRAME(UTF8(functionFingerprint))
  || FRAME(canonicalExactRefBytes(functionBundleRef,"frozen-resource-bundle"))
  || FRAME(UTF8(functionBundleReceiptDigest))
  || FRAME(canonicalExactRefBytes(inputContractRef,"contract"))
  || FRAME(UTF8(inputContractFingerprint))
  || FRAME(canonicalExactRefBytes(outputContractRef,"contract"))
  || FRAME(UTF8(outputContractFingerprint))
  || FRAME(canonicalExactRefBytes(contractBundleRef,"frozen-resource-bundle"))
  || FRAME(UTF8(contractBundleReceiptDigest))
  || FRAME(preparedInputResourceReceiptCanonicalBytes)
  || FRAME(UTF8(inputValidationReceipt.receiptDigest))
  || FRAME(canonicalExactRefBytes(modelResolution.ref,"model-resolution-receipt"))
  || FRAME(UTF8(modelResolution.receiptDigest))
  || FRAME(promptBuilderDescriptorCanonicalBytes)
  || FRAME(outputSemanticValidatorDescriptorCanonicalBytesOrEMPTY)
  || FRAME(UTF8(operationDeadlineDigest))

preparedFingerprint = SHA256(
  UTF8("prologue-product-function-prepared-fingerprint-v1\0")
  || FRAME(preparedCoreBytes)
)

bindingDigest = SHA256(
  UTF8("prologue-product-function-preparation-binding-v1\0")
  || FRAME(UTF8("product_function_v1"))
  || FRAME(UTF8(prepareCommandFingerprint))
  || FRAME(UTF8(preparedFingerprint))
  || FRAME(preparedCoreBytes)
)

failureFingerprint = SHA256(
  UTF8("prologue-product-function-prepare-failure-v1\0")
  || FRAME(canonicalExactRefBytes(operationRef,"operation"))
  || FRAME(canonicalExactRefBytes(attemptRef,"attempt"))
  || FRAME(UTF8(currentStage))
  || FRAME(UTF8(publicTerminalCode))
  || FRAME(safeCauseDigest ? UTF8(safeCauseDigest) : EMPTY)
)
```

prepared-input receipt core/digest由本页冻结、由ITEM-04 resource owner产生并由ACT-007重算；validation与model对象先经其owner compiler重算receipt digest，prepared preimage只消费verified digest/ref；descriptor bytes由WO-003/005 accepted encoder提供。ACT-007不得`JSON.stringify`arbitrary receipt。任何ref/digest/descriptor/order/absence/receipt byte变化必须改变prepared/binding digest。phantom symbol、raw key、owner、input bytes/callback不进入preimage。

## 5. Contract

### 5.1 六要素

| Surface | Input | Output | Stable errors | Mock / consumer | Version |
|---|---|---|---|---|---|
| prepare service | closed V1 Function/Session/input/key | ready immutableprepared handle | 第5.3节codes | recording five-Port driver；WO-008/012/013 | protocol1；input/output/order breaking |
| Operation preparation Port | IDs/fingerprint/stage facts/binding | new/resume/ready/terminal/reconcile | ITEM-04 mapped errors | atomic aggregate double；all execution domains | binding kind1；stage/edge breaking |
| freeze Ports | exact Function或Contract set+scope+key | same-kind bundle receipt | ITEM-06 freeze errors | scripted bundle Port；WO-008 use | freeze schema1 |
| input resource Port | canonical JSON bytes+Operation/Attempt/key | immutable resource receipt | ITEM-04 resource errors | chunk/resource double；WO-008 read | role/receipt1 |
| model Port | exact selection+requirements+scope+key | Model resolution receipt | ITEM-03 errors | deterministic resolver；WO-008 | resolution1 |
| prepared compiler | unknown binding | detached frozen exact binding | `CONTRACT_MISMATCH` | independent literal oracle | binding/preimage1 |

### 5.2 Unique error precedence

1. public wrapper/ref/key closed validation；
2. Function get/not-found→snapshot compile/cross-link；
3. input then output Contract get→compile/direction/cross-link；
4. input data validation/encoding；
5. prepare command identity and Operation begin replay/conflict/current terminal；
6. deadline check；
7. Function freeze；
8. Contract freeze；
9. input resource write；
10. Model resolution；
11. binding compile/finalize；
12. success projection。

begin之前任何failure零Operation/resource/freeze/model write。begin之后每个known failure先调用`operation.fail`；只有fail receipt exact后才抛对应public error。fail outcome unknown替换原code为`RECONCILIATION_REQUIRED`。cancel race由ITEM-04 terminal truth优先；ready/terminal replay在begin outcome出现后不重新调用后续Ports。

每个begin后await使用同一裁决序：Port malformed/unknown-commit先进入reconciliation，不能被较晚timeout覆盖；verified committed receipt先尝试`recordStage/finalize`，其aggregate CAS若观察ready/cancelled/timeout/reconciliation即返回该winner；verified known-no-commit error才调用`checkDeadline`，已有cancel/timeout winner优先，否则按上表mapping `fail`。因此raw Promise完成顺序不直接决定public code，唯一线性化点仍是ITEM-04 aggregate。

### 5.3 Stable error mapping/policy

`prepare-function.ts`拥有ACT-007唯一safe factory，只识别accepted branded errors/outcomes，不按message/name/stack猜。mapping：

| Source | Public code |
|---|---|
| malformed wrapper/ref/key/binding invariant | `FUNCTION_NOT_EXECUTABLE`（outer issue path safe）；internal invariant为`CONTRACT_MISMATCH` |
| Function absent/foreign/stale current read | `FUNCTION_NOT_FOUND` |
| malformed/corrupt Function snapshot、same Contract refs或definition cross-link drift | `FUNCTION_NOT_EXECUTABLE` |
| input/output Contract absent、wrong direction、fingerprint或Function cross-link drift | `FUNCTION_NOT_EXECUTABLE` |
| WO-002 invalid data | `FUNCTION_INPUT_INVALID` + copied bounded issues |
| Function/Contract freeze `REF_STALE\|RESOURCE_TOMBSTONED\|FINGERPRINT_MISMATCH` | `FUNCTION_REVISION_UNAVAILABLE` |
| freeze scope/capability/disabled/denied或Contract unavailable | `FUNCTION_NOT_EXECUTABLE` |
| Operation/Resource/Model same key changed | `IDEMPOTENCY_CONFLICT` |
| ITEM-03 resolution business deny/stale/unavailable | `MODEL_RESOLUTION_FAILED` |
| durable deadline expired | `FUNCTION_TIMEOUT` |
| ITEM-04 cancel wins | `FUNCTION_CANCELLED` |
| accepted Host/Port unavailable且known no commit | `FUNCTION_PREPARE_UNAVAILABLE` |
| corrupt/malformed receipt、unknown commit、stage/ref/digest drift、fail/finalize不确定 | `RECONCILIATION_REQUIRED` |

shared error union新增`FUNCTION_PREPARE_UNAVAILABLE`并接受global`IDEMPOTENCY_CONFLICT`；shared issue union新增`FUNCTION_PREPARE_INPUT_INVALID`。policy：

| Code | retry | recovery |
|---|---|---|
| `FUNCTION_NOT_FOUND` | `never` | `refresh_ref` |
| `FUNCTION_INPUT_INVALID` | `never` | `fix_input` |
| `FUNCTION_REVISION_UNAVAILABLE` | `never` | `refresh_ref` |
| `FUNCTION_NOT_EXECUTABLE` | `never` | `refresh_ref` |
| `MODEL_RESOLUTION_FAILED` | `new_operation` | `refresh_ref` |
| `IDEMPOTENCY_CONFLICT` | `never` | `fix_input` |
| `FUNCTION_TIMEOUT` | `new_operation` | `retry_as_new` |
| `FUNCTION_CANCELLED` | `new_operation` | `retry_as_new` |
| `FUNCTION_PREPARE_UNAVAILABLE` | `never` | `reconcile` |
| `RECONCILIATION_REQUIRED` | `never` | `reconcile` |
| `CONTRACT_MISMATCH` | `never` | `contract_review` |

error enumerable own keys只允许`code,retry,recovery`加存在时fresh-copied `functionRef/operationRef/issueRefs/causeRef`；non-enumerable `name="ContractFunctionError"`、`message=code`，`stack=undefined`、cause absent、object frozen。outer issue code固定`FUNCTION_PREPARE_INPUT_INVALID`：root/prototype/accessor/symbol/extra-key=`/`；missing/invalid field按`/schemaVersion → /functionRef → /sessionRef → /input → /idempotencyKey`取first。WO-002 issue code保持不变，public path按`p=="" ? "/input" : "/input"+p`投影；prepared validation receipt仍保留原root-relative path/digest。所有path均受accepted 256 UTF-8 byte cap，不能反射未知key。不得回显input、canonical bytes、Function/Contract definition、Model policy/receipt internals、descriptor fingerprint、key、owner、resource/body、current revision、Host path或raw cause。

## 6. 行为与边界

### 6.1 Cancellation / timeout

- public prepare没有pending handle或`AbortSignal`，direct/command都不能取消一个尚未返回ref的prepare；begin前caller根本不调用即零write，begin后丢弃Promise不取消任何durable stage。这一限制必须进入CTR-005/public docs；若产品要求caller cancel，先另行修订public返回形态，不能偷加signal破坏command parity。
- begin后的cancel只来自trusted Session/runtime lifecycle经ITEM-04 aggregate；`callContext.signal`只是该durable truth的process-local传播。cancel先线性化→后续stage/finalize返回original cancelled；ready先线性化→caller取得ref后可按ITEM-04 prepared cancel，WO-008不得dispatch。
- `operationTotalMs`从`operation.begin`首次accepted Clock reading开始，deadline与command factdurable。ACT-007不用`Date`、timer或`Promise.race`。
- begin前的Function/Contract metadata read不计入尚未知的Function `operationTotalMs`；ITEM-06/Host read必须另有accepted fixed bounded read guarantee，否则BLOCK-10未关闭且prepare可保持pending但零invocation write。
- begin后的每个freeze/resource/model await都接受同一`callContext`；owner用deadline+signal中止bounded work，返回后再调用`checkDeadline`。expiry经ITEM-04 aggregate终结`FUNCTION_TIMEOUT`，Provider/attachment0。
- 若upstream调用可能无限hang且不接受deadline，BLOCK-10未关闭；不能声称operationTotal得到执行。

### 6.2 Crash / restart / response loss

| failure point | durable truth | same-key行为 | Provider |
|---|---|---|---:|
| metadata/input validation前 | none | full revalidate | 0 |
| begin request/commit窗口 | none、prepared或unknown | Port能证明则返回new/resume；否则`begin_unknown`，本次不自动重调且不能猜ref | 0 |
| Operation+Attempt prepared | stage `operation_prepared` | resume Function freeze | 0 |
| Function bundle response loss | bundle row可能存在 | same freeze key get original；record stage | 0 |
| Contract bundle response loss | same | same key recover完整set；无mixed refs | 0 |
| input resource response loss | chunks/receipt可能存在 | resource owner same-key recover；不重写different bytes | 0 |
| Model resolution response loss | resolution receipt可能存在 | ITEM-03 same key recover；no fallback | 0 |
| finalize response loss | ready binding可能durable | begin/inspect返回original binding | 0 |
| deterministic deny后fail response loss | terminal可能durable | inspect original terminal；unknown reconcile | 0 |
| process restart | callback leases absent | binding/input/bundles/model从durable refs恢复；WO-008 reattach gate | 0 until run |

Application不background resume；只有caller显式same prepare或run/recovery inspect触发读取。unknown不自动调用freeze/resource/model/Provider；ready后重放prepare的所有downstream write call增量0。

### 6.3 Concurrency / idempotency

| race | winner | loser/fixed result |
|---|---|---|
| same key/same fingerprint | oneOperation stage chain | join/replay same refs/digests；无duplicatewrite |
| same key/different input/function/session | existing command identity | `IDEMPOTENCY_CONFLICT` before new stage owner write |
| Function update/delete aftermetadata read | freeze or mutation | exact bundle orrevision unavailable；never latest |
| Contract update/delete aftermetadata read | Contract bundle or mutation | complete exact set orfail；never mixed |
| purpose rebind/model update duringresolve | ITEM-03 freeze truth | exact receipt ormodel failure；no alternate selection |
| callback detach/restart duringprepare | n/a | prepared bytes unchanged；registry calls0 |
| cancel vsfinalize | ITEM-04 aggregate CAS | ready orcancelled，not both；Provider0 |
| timeout vsstage commit | ITEM-04 durable order | committed stage retained then terminal timeout；no rollback |
| caller mutates input aftervalidation | detached canonical value/bytes | resource/fingerprint unchanged |

### 6.4 Security / privacy

- Runtime owner/namespace/deadline/capability context只由composition注入；public extra owner/digest/ID/signal/descriptor拒绝。
- input正文只存在于bounded local canonical bytes和ITEM-04 encrypted/controlled resource；不进Operation binding/error/log/event/fixture。
- callback、secret、credential、endpoint、Provider request不存在于prepare；Model receipt仅safe refs/digests。
- Application/Domain不读filesystem/network/environment/clock/random，不使用dynamic code，不解析cursor，不取得Store/repository。
- 不以bundle receipt证明attachment availability，不以CRUD snapshot证明use authorization，不以Memory double证明Host durability/deadline/encryption。
- Function/Contract/model scope cross-owner与不存在同形；error不能成为资源枚举oracle。

### 6.5 Freeze/delete/run handoff

- ProductFunction delete policy preserve：ready binding仍可提供old Function snapshot；WO-008 use decision以tombstone guard继续。
- Contract delete policy deny：prepare bundle本身不是active reference。若delete在prepare后、run fence前成功，WO-008 resolveForUse必须deny且Provider0。
- WO-008取得Function/Contract frozen use decisions后，必须与ITEM-04 dispatch fence同transaction建立WO-006 Contract active-use guards；ACT-007不提前建或释放guard。
- PromptBuilder/output validator descriptors由binding冻结；WO-008每run exact resolve并stack-hold lease。resolve先于detach则该run可继续，detach先则deny。
- Model resolution receipt已Operation-scoped；WO-008仍需ITEM-03 predispatch use lease/guard，不重新purpose resolve或换latest。

## 7. 验收

### 7.1 Conditional唯一 write allowlist / denylist

BLOCK-01/05/13的Plan修订accepted后，执行allowlist恰好：

1. `packages/sdk/src/function/domain/prepared-function.ts`
2. `packages/sdk/src/function/ports/prepare-function.ts`
3. `packages/sdk/src/function/application/prepare-function.ts`
4. `packages/sdk/test/fixtures/item-05/product-function-prepare-v1.json`
5. `packages/sdk/test/item-05/prepare-function.test.ts`

永久deny：WO-001～006和ACT-008以后任何source/test/fixture；ITEM-02/03/04/06 source；public/testing entrypoint、API report、example；Host/Rust/Tauri/Provider/Tool/Agent；package/lock/config/dependency；其他Item与其他fixture。缺upstream seam先回对应owner，不能扩大本allowlist。

### 7.2 `FX-ITEM-05-015` closed schema

root/nested object/union均等价JSON Schema `additionalProperties:false`；array dense且固定顺序；optional用discriminant或absent，不用显式undefined。digest为literal lowercase SHA；fixture没有input正文，只用`inputShape`与literal fingerprints。

```ts
interface FxItem05015V1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-05-015";
  readonly source: Readonly<{
    valueFixtureId: "FX-ITEM-05-001";
    valueFixtureSha256: `sha256:${string}`;
    functionAdminFixtureId: "FX-ITEM-05-014";
    functionAdminFixtureSha256: `sha256:${string}`;
    operationContractSha256: `sha256:${string}`;
    freezeContractSha256: `sha256:${string}`;
    modelResolutionContractSha256: `sha256:${string}`;
  }>;
  readonly seeds: readonly FxPrepareSeedV1[]; // exact 4
  readonly cases: readonly FxPrepareCaseV1[]; // exact 44
  readonly mutants: readonly FxPrepareMutantV1[]; // exact 22
}

interface FxPrepareSeedV1 {
  readonly seedId: "exact-inline" | "purpose-resource" |
    "reverse-contract-order" | "semantic-output";
  readonly functionRef: ExactRef<"product-function">;
  readonly sessionRef: ExactRef<"session">;
  readonly inputShape: "scalar" | "closed-object" | "array" | "nested-object";
  readonly inputValueFingerprint: `sha256:${string}`;
  readonly inputValidationReceiptDigest: `sha256:${string}`;
  readonly prepareKeyDigest: `sha256:${string}`;
  readonly operationId: string;
  readonly attemptId: string;
  readonly inputResourceId: string;
  readonly commandFingerprint: `sha256:${string}`;
  readonly operationDeadlineDigest: `sha256:${string}`;
  readonly preparedCoreBytesHex: string;
  readonly preparedFingerprint: `sha256:${string}`;
  readonly bindingDigest: `sha256:${string}`;
}

type FxPrepareCaseIdV1 =
  | "PREP-01-exact-ready" | "PREP-02-purpose-ready"
  | "PREP-03-reverse-contract-order-ready" | "PREP-04-semantic-output-ready"
  | "PREP-05-same-key-ready-replay" | "PREP-06-same-key-different-input"
  | "PREP-07-invalid-wrapper" | "PREP-08-invalid-function-ref"
  | "PREP-09-invalid-session-ref" | "PREP-10-invalid-key"
  | "PREP-11-function-not-found" | "PREP-12-function-snapshot-drift"
  | "PREP-13-input-contract-not-found" | "PREP-14-output-contract-not-found"
  | "PREP-15-contract-direction-drift" | "PREP-16-input-invalid"
  | "PREP-17-operation-begin-response-loss" | "PREP-18-operation-resume"
  | "PREP-19-function-freeze-stale" | "PREP-20-function-freeze-response-loss"
  | "PREP-21-contract-freeze-stale" | "PREP-22-contract-freeze-response-loss"
  | "PREP-23-same-contract-corrupt-function" | "PREP-24-input-resource-chunk-boundary"
  | "PREP-25-input-resource-response-loss" | "PREP-26-input-resource-conflict"
  | "PREP-27-model-exact" | "PREP-28-model-purpose"
  | "PREP-29-model-resolution-deny" | "PREP-30-model-response-loss"
  | "PREP-31-finalize-response-loss" | "PREP-32-restart-each-stage"
  | "PREP-33-promise-drop-no-cancel" | "PREP-34-cancel-after-begin"
  | "PREP-35-cancel-vs-finalize" | "PREP-36-timeout-before-function-freeze"
  | "PREP-37-timeout-after-input-resource" | "PREP-38-function-delete-after-ready"
  | "PREP-39-contract-delete-after-ready" | "PREP-40-attachment-detach-after-ready"
  | "PREP-41-caller-input-mutation" | "PREP-42-port-malformed-success"
  | "PREP-43-host-unavailable-known" | "PREP-44-unknown-reconciliation";

type FxPrepareMutantIdV1 =
  | "PMUT-01-allow-model-override" | "PMUT-02-no-schema-version"
  | "PMUT-03-latest-function" | "PMUT-04-latest-contract"
  | "PMUT-05-skip-input-validation" | "PMUT-06-json-stringify-insertion-order"
  | "PMUT-07-operation-without-attempt" | "PMUT-08-dispatch-fence-in-prepare"
  | "PMUT-09-memory-only-input" | "PMUT-10-inline-16mib-operation"
  | "PMUT-11-cross-kind-sequential-claimed-atomic" | "PMUT-12-mixed-contract-revisions"
  | "PMUT-13-resolve-builder-in-prepare" | "PMUT-14-resolve-validator-in-prepare"
  | "PMUT-15-model-before-operation" | "PMUT-16-reuse-stage-key"
  | "PMUT-17-restart-from-latest" | "PMUT-18-rollback-resource"
  | "PMUT-19-promise-drop-cancels" | "PMUT-20-js-timer-terminal"
  | "PMUT-21-shallow-binding-freeze" | "PMUT-22-leak-input-or-key";
type FxPrepareObservedCodeV1 =
  | "FUNCTION_NOT_EXECUTABLE" | "FUNCTION_NOT_FOUND"
  | "FUNCTION_INPUT_INVALID" | "FUNCTION_REVISION_UNAVAILABLE"
  | "MODEL_RESOLUTION_FAILED" | "IDEMPOTENCY_CONFLICT"
  | "FUNCTION_TIMEOUT" | "FUNCTION_CANCELLED"
  | "FUNCTION_PREPARE_UNAVAILABLE" | "RECONCILIATION_REQUIRED"
  | "CONTRACT_MISMATCH";
type FxPrepareCallV1 =
  | "metadata" | "operation" | "functionFreeze" | "contractFreeze"
  | "inputResource" | "modelResolution" | "attachmentRegistry" | "provider";

interface FxPrepareCaseV1 {
  readonly caseId: FxPrepareCaseIdV1;
  readonly seedId: FxPrepareSeedV1["seedId"];
  readonly startStage: "none" | ProductFunctionPreparationStageV1 |
    "failed" | "cancelled" | "reconciliation_required";
  readonly fault: FxPrepareCaseIdV1 | null;
  readonly expectedOutcome: "ready" | "error";
  readonly expectedCode: FxPrepareObservedCodeV1 | null;
  readonly expectedFinalStage: ProductFunctionPreparationStageV1 |
    "failed" | "cancelled" | "reconciliation_required";
  readonly expectedCalls: Readonly<{
    metadata: number;
    operation: number;
    functionFreeze: number;
    contractFreeze: number;
    inputResource: number;
    modelResolution: number;
    attachmentRegistry: 0;
    provider: 0;
  }>;
  readonly expectedDigest: `sha256:${string}`;
}

interface FxPrepareMutantV1 {
  readonly mutantId: FxPrepareMutantIdV1;
  readonly mutation: FxPrepareMutantIdV1;
  readonly expectedCode: FxPrepareObservedCodeV1;
  readonly expectedIssuePath: string;
  readonly mustNotCall: readonly FxPrepareCallV1[];
}
```

case IDs/order exact：

```text
PREP-01-exact-ready,PREP-02-purpose-ready,PREP-03-reverse-contract-order-ready,
PREP-04-semantic-output-ready,PREP-05-same-key-ready-replay,
PREP-06-same-key-different-input,PREP-07-invalid-wrapper,PREP-08-invalid-function-ref,
PREP-09-invalid-session-ref,PREP-10-invalid-key,PREP-11-function-not-found,
PREP-12-function-snapshot-drift,PREP-13-input-contract-not-found,
PREP-14-output-contract-not-found,PREP-15-contract-direction-drift,
PREP-16-input-invalid,PREP-17-operation-begin-response-loss,
PREP-18-operation-resume,PREP-19-function-freeze-stale,
PREP-20-function-freeze-response-loss,PREP-21-contract-freeze-stale,
PREP-22-contract-freeze-response-loss,PREP-23-same-contract-corrupt-function,
PREP-24-input-resource-chunk-boundary,PREP-25-input-resource-response-loss,
PREP-26-input-resource-conflict,PREP-27-model-exact,PREP-28-model-purpose,
PREP-29-model-resolution-deny,PREP-30-model-response-loss,
PREP-31-finalize-response-loss,PREP-32-restart-each-stage,
PREP-33-promise-drop-no-cancel,PREP-34-cancel-after-begin,
PREP-35-cancel-vs-finalize,PREP-36-timeout-before-function-freeze,
PREP-37-timeout-after-input-resource,PREP-38-function-delete-after-ready,
PREP-39-contract-delete-after-ready,PREP-40-attachment-detach-after-ready,
PREP-41-caller-input-mutation,PREP-42-port-malformed-success,
PREP-43-host-unavailable-known,PREP-44-unknown-reconciliation
```

`PREP-33`在begin后让caller不await结果（test只挂terminal observer防止runner产生unhandled rejection）并推进deterministic scheduler，断言stage仍到唯一terminal；`PREP-34/35`由recording ITEM-04 owner注入trusted lifecycle cancel，分别覆盖mid-stage与finalize CAS race，不伪造public signal。

mutant IDs/order exact：

```text
PMUT-01-allow-model-override,PMUT-02-no-schema-version,
PMUT-03-latest-function,PMUT-04-latest-contract,PMUT-05-skip-input-validation,
PMUT-06-json-stringify-insertion-order,PMUT-07-operation-without-attempt,
PMUT-08-dispatch-fence-in-prepare,PMUT-09-memory-only-input,
PMUT-10-inline-16mib-operation,PMUT-11-cross-kind-sequential-claimed-atomic,
PMUT-12-mixed-contract-revisions,PMUT-13-resolve-builder-in-prepare,
PMUT-14-resolve-validator-in-prepare,PMUT-15-model-before-operation,
PMUT-16-reuse-stage-key,PMUT-17-restart-from-latest,
PMUT-18-rollback-resource,PMUT-19-promise-drop-cancels,
PMUT-20-js-timer-terminal,PMUT-21-shallow-binding-freeze,
PMUT-22-leak-input-or-key
```

两个ID union的唯一成员分别就是紧邻的44/22个literal。每个case的`fault`只允许`null`或自身caseId；每个mutant的`mutation===mutantId`。nested own keys exact为：source 7项；seed 15项；case 9项；expectedCalls 8项；mutant 5项；任何extra/undefined拒绝。counts是integer `0..16`，两个固定zero字段必须exact 0；prepared core hex是even lowercase、decoded length `1..65536`；issue path是UTF-8≤256 bytes的RFC 6901 pointer，不能含正文。test使用test-only independent UTF-8/frame/SHA与literal receipts；production helper只产actual。每个seed翻转tag、frame order、ref revision、digest、optional absence、descriptor和一个byte，expected digest都必须变化。22个mutant必须逐一运行对应negative trace并失败，不能只检查ID集合。

### 7.3 Acceptance matrix

| 类别 | exact oracle |
|---|---|
| Happy | 四seed完整stage链；Operation+Attempt prepared；readybinding/public projection byte-equivalent；Provider/registry0 |
| Negative | wrapper/ref/key/metadata/contract/input/freeze/resource/model/binding errors按precedence；begin前后terminalization区分 |
| Boundary | key1/256、input canonical bytes1/16MiB、Contract entries exact2、reverse role/sort order、same-ref corruption、revision与digest bounds |
| Idempotency | same/different/A→B→A、每stage response loss、ready/failed replay；无duplicate owner writes |
| Concurrency | Function/Contract mutation、purpose rebind、cancel/finalize、timeout/stage、caller mutation唯一结果 |
| Crash/restart | 每stage恢复、orphan receipt引用、unknown reconcile、no auto Provider/attachment |
| Security | cross-owner同形；正文/key/owner/descriptor digest/raw cause不泄漏；no Store/Host/latest/dynamic effect |
| Mutation | 22 mutants逐一被杀；literal preimage对order/absence/ref/byte敏感 |

### 7.4 Direct exact argv

全部`cwd=/Users/yijunwang/code/prologue`。设计未accepted时第一条必须抛`DESIGN_NOT_ACCEPTED`且后续不得执行；关闭blockers后维护者把`accepted=true`与reviewed actual pins填入，届时全部expected exit0。只用direct Node/Vitest/TypeScript。

```json
["node","--input-type=module","--eval","import{existsSync,readFileSync}from'node:fs';import{createHash}from'node:crypto';const accepted=false,pins={};const required=['packages/sdk/src/kernel/sha256.ts','packages/sdk/src/function/domain/contract.ts','packages/sdk/src/function/domain/schema-validation.ts','packages/sdk/src/function/application/contract-admin.ts','packages/sdk/src/function/ports/contract-repository.ts','packages/sdk/src/function/contract-admin-registration.ts','packages/sdk/src/function/domain/prompt-builder.ts','packages/sdk/src/function/domain/product-function.ts','packages/sdk/src/function/application/function-admin.ts','packages/sdk/src/function/ports/function-repository.ts','packages/sdk/src/function/function-admin-registration.ts','packages/sdk/src/function/domain/prepared-function.ts','packages/sdk/src/function/ports/prepare-function.ts','packages/sdk/src/function/application/prepare-function.ts','packages/sdk/src/model/domain/resolution.ts','packages/sdk/src/model/application/resolve-model.ts','packages/sdk/src/session/domain/operation-ref.ts','packages/sdk/src/session/domain/operation.ts','packages/sdk/src/session/domain/attempt.ts','packages/sdk/src/session/application/operation-service.ts','packages/sdk/src/session/ports/operation-repository.ts','packages/sdk/src/session/domain/result-resource.ts','packages/sdk/src/session/application/resource-service.ts','packages/sdk/src/session/ports/resource-store.ts','packages/sdk/src/kernel/admin/freeze-service.ts'];if(!accepted)throw new Error('DESIGN_NOT_ACCEPTED');for(const p of required){if(!existsSync(p))throw new Error('MISSING:'+p);if(pins[p]!==createHash('sha256').update(readFileSync(p)).digest('hex'))throw new Error('SHA_DRIFT:'+p)}"]
```

```json
["node","--input-type=module","--eval","import{execFileSync}from'node:child_process';const exact=(a,b)=>{if(a.trim()!==b)throw new Error(a+' != '+b)};exact(process.version,'v24.14.0');exact(execFileSync(process.execPath,['node_modules/typescript/bin/tsc','--version'],{encoding:'utf8'}),'Version 5.9.3');if(!execFileSync(process.execPath,['node_modules/vitest/vitest.mjs','--version'],{encoding:'utf8'}).startsWith('vitest/4.1.10 '))throw new Error('VITEST_DRIFT')"]
```

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const x=JSON.parse(readFileSync('packages/sdk/test/fixtures/item-05/product-function-prepare-v1.json','utf8')),keys=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===[...k].sort().join(','),cases='PREP-01-exact-ready,PREP-02-purpose-ready,PREP-03-reverse-contract-order-ready,PREP-04-semantic-output-ready,PREP-05-same-key-ready-replay,PREP-06-same-key-different-input,PREP-07-invalid-wrapper,PREP-08-invalid-function-ref,PREP-09-invalid-session-ref,PREP-10-invalid-key,PREP-11-function-not-found,PREP-12-function-snapshot-drift,PREP-13-input-contract-not-found,PREP-14-output-contract-not-found,PREP-15-contract-direction-drift,PREP-16-input-invalid,PREP-17-operation-begin-response-loss,PREP-18-operation-resume,PREP-19-function-freeze-stale,PREP-20-function-freeze-response-loss,PREP-21-contract-freeze-stale,PREP-22-contract-freeze-response-loss,PREP-23-same-contract-corrupt-function,PREP-24-input-resource-chunk-boundary,PREP-25-input-resource-response-loss,PREP-26-input-resource-conflict,PREP-27-model-exact,PREP-28-model-purpose,PREP-29-model-resolution-deny,PREP-30-model-response-loss,PREP-31-finalize-response-loss,PREP-32-restart-each-stage,PREP-33-promise-drop-no-cancel,PREP-34-cancel-after-begin,PREP-35-cancel-vs-finalize,PREP-36-timeout-before-function-freeze,PREP-37-timeout-after-input-resource,PREP-38-function-delete-after-ready,PREP-39-contract-delete-after-ready,PREP-40-attachment-detach-after-ready,PREP-41-caller-input-mutation,PREP-42-port-malformed-success,PREP-43-host-unavailable-known,PREP-44-unknown-reconciliation'.split(','),mutants='PMUT-01-allow-model-override,PMUT-02-no-schema-version,PMUT-03-latest-function,PMUT-04-latest-contract,PMUT-05-skip-input-validation,PMUT-06-json-stringify-insertion-order,PMUT-07-operation-without-attempt,PMUT-08-dispatch-fence-in-prepare,PMUT-09-memory-only-input,PMUT-10-inline-16mib-operation,PMUT-11-cross-kind-sequential-claimed-atomic,PMUT-12-mixed-contract-revisions,PMUT-13-resolve-builder-in-prepare,PMUT-14-resolve-validator-in-prepare,PMUT-15-model-before-operation,PMUT-16-reuse-stage-key,PMUT-17-restart-from-latest,PMUT-18-rollback-resource,PMUT-19-promise-drop-cancels,PMUT-20-js-timer-terminal,PMUT-21-shallow-binding-freeze,PMUT-22-leak-input-or-key'.split(',');if(!keys(x,['schemaVersion','fixtureId','source','seeds','cases','mutants'])||x.schemaVersion!==1||x.fixtureId!=='FX-ITEM-05-015'||x.seeds.map(v=>v.seedId).join(',')!=='exact-inline,purpose-resource,reverse-contract-order,semantic-output'||x.cases.map(v=>v.caseId).join(',')!==cases.join(',')||x.mutants.map(v=>v.mutantId).join(',')!==mutants.join(',')||new Set(cases).size!==44||new Set(mutants).size!==22)throw new Error('FIXTURE_SHAPE');const raw=JSON.stringify(x);if(/authorization|bearer|secret|responseBody|prompt|endpoint/i.test(raw)||raw.includes('/Users/'))throw new Error('SENSITIVE_FIXTURE')"]
```

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const x=JSON.parse(readFileSync('packages/sdk/test/fixtures/item-05/product-function-prepare-v1.json','utf8')),keys=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===[...k].sort().join(','),dig=v=>typeof v==='string'&&/^sha256:[a-f0-9]{64}$/.test(v),calls=new Set(['metadata','operation','functionFreeze','contractFreeze','inputResource','modelResolution','attachmentRegistry','provider']),codes=new Set(['FUNCTION_NOT_EXECUTABLE','FUNCTION_NOT_FOUND','FUNCTION_INPUT_INVALID','FUNCTION_REVISION_UNAVAILABLE','MODEL_RESOLUTION_FAILED','IDEMPOTENCY_CONFLICT','FUNCTION_TIMEOUT','FUNCTION_CANCELLED','FUNCTION_PREPARE_UNAVAILABLE','RECONCILIATION_REQUIRED','CONTRACT_MISMATCH']),seedIds=new Set(['exact-inline','purpose-resource','reverse-contract-order','semantic-output']),stages=new Set(['none','operation_prepared','function_frozen','contracts_frozen','input_persisted','model_resolved','ready','failed','cancelled','reconciliation_required']),src=x.source;if(!keys(src,['valueFixtureId','valueFixtureSha256','functionAdminFixtureId','functionAdminFixtureSha256','operationContractSha256','freezeContractSha256','modelResolutionContractSha256'])||src.valueFixtureId!=='FX-ITEM-05-001'||src.functionAdminFixtureId!=='FX-ITEM-05-014'||![src.valueFixtureSha256,src.functionAdminFixtureSha256,src.operationContractSha256,src.freezeContractSha256,src.modelResolutionContractSha256].every(dig))throw new Error('SOURCE_KEYS');for(const s of x.seeds)if(!keys(s,['seedId','functionRef','sessionRef','inputShape','inputValueFingerprint','inputValidationReceiptDigest','prepareKeyDigest','operationId','attemptId','inputResourceId','commandFingerprint','operationDeadlineDigest','preparedCoreBytesHex','preparedFingerprint','bindingDigest'])||!seedIds.has(s.seedId)||![s.inputValueFingerprint,s.inputValidationReceiptDigest,s.prepareKeyDigest,s.commandFingerprint,s.operationDeadlineDigest,s.preparedFingerprint,s.bindingDigest].every(dig)||!/^(?:[a-f0-9]{2})+$/.test(s.preparedCoreBytesHex)||s.preparedCoreBytesHex.length>131072)throw new Error('SEED:'+s.seedId);for(const c of x.cases){if(!keys(c,['caseId','seedId','startStage','fault','expectedOutcome','expectedCode','expectedFinalStage','expectedCalls','expectedDigest'])||!seedIds.has(c.seedId)||!stages.has(c.startStage)||!stages.has(c.expectedFinalStage)||!(c.fault===null||c.fault===c.caseId)||!['ready','error'].includes(c.expectedOutcome)||!(c.expectedCode===null||codes.has(c.expectedCode))||(c.expectedOutcome==='ready')!==(c.expectedCode===null)||!keys(c.expectedCalls,[...calls])||!Object.values(c.expectedCalls).every(v=>Number.isInteger(v)&&v>=0&&v<=16)||c.expectedCalls.attachmentRegistry!==0||c.expectedCalls.provider!==0||!dig(c.expectedDigest))throw new Error('CASE:'+c.caseId)}for(const m of x.mutants)if(!keys(m,['mutantId','mutation','expectedCode','expectedIssuePath','mustNotCall'])||m.mutation!==m.mutantId||!codes.has(m.expectedCode)||typeof m.expectedIssuePath!=='string'||(m.expectedIssuePath!==''&&!m.expectedIssuePath.startsWith('/'))||new TextEncoder().encode(m.expectedIssuePath).length>256||!Array.isArray(m.mustNotCall)||!m.mustNotCall.every(v=>calls.has(v))||new Set(m.mustNotCall).size!==m.mustNotCall.length)throw new Error('MUTANT:'+m.mutantId)"]
```

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-05/prepare-function.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/function/domain/prepared-function.ts","packages/sdk/src/function/ports/prepare-function.ts","packages/sdk/src/function/application/prepare-function.ts","packages/sdk/test/item-05/prepare-function.test.ts"]
```

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const fs=['packages/sdk/src/function/domain/prepared-function.ts','packages/sdk/src/function/ports/prepare-function.ts','packages/sdk/src/function/application/prepare-function.ts'],s=fs.map(p=>readFileSync(p,'utf8')).join('\\n');for(const[x,r]of[['node crypto',/node:crypto|createHash\\s*\\(/],['web crypto',/subtle\\.digest|crypto\\.subtle/],['ambient time',/Date\\.now|setTimeout|setInterval/],['dynamic effect',/\\beval\\s*\\(|new Function|\\bfetch\\s*\\(|import\\s*\\(/],['process state',/\\b(?:Weak)?Map\\s*[<(]|mutex|latest/i],['generic bag',/Record\\s*<\\s*string\\s*,\\s*unknown\\s*>/],['direct repository',/OperationRepository|ResourceStore|AtomicStorePort|JournalStorePort/]])if(r.test(s))throw new Error('FORBIDDEN:'+x);if(/resolveUseLease|resolveUse\\s*\\(/.test(readFileSync(fs[2],'utf8')))throw new Error('ATTACHMENT_RESOLVE_IN_PREPARE')"]
```

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const fs=['packages/sdk/src/function/domain/prepared-function.ts','packages/sdk/src/function/ports/prepare-function.ts','packages/sdk/src/function/application/prepare-function.ts','packages/sdk/test/fixtures/item-05/product-function-prepare-v1.json','packages/sdk/test/item-05/prepare-function.test.ts'];for(const p of fs){const s=readFileSync(p,'utf8');if(/\\r/.test(s)||!/\\n$/.test(s)||/[ \\t]+$/m.test(s))throw new Error('WHITESPACE:'+p)}"]
```

## 8. 失败与恢复

第4.6节是唯一stage state machine，第6.2节是逐crash-point恢复表。begin前失败零invocation write；begin后known deny必须经ITEM-04 terminal fact；unknown保持stage或进入reconciliation，按第4.6节区分。已commit的freeze bundle、input resource、Model receipt、Operation/Attempt或ready binding均不可由ACT-007 rollback/删除/覆盖；ready/failed/cancelled不reopen，reconciliation只由ITEM-04显式终结。恢复只由same key或exact Operation inspect触发，自动Provider/attachment调用恒0。

### 8.1 Definition of Done / handoff

- [ ] `DOD-01` BLOCK-01～13全部关闭；shared Plan/Contract/Behavior、README与affected WO pins逐字段/byte一致，设计状态`ready`。
- [ ] `DOD-02` direct predecessor source/test全部accepted，actual pins通过；执行状态才`ready`。
- [ ] `DOD-03` V1 input移除modelOverride；prepared output/binding含Attempt、scope、bundles、resource、validation、model、descriptors与exact cross-links。
- [ ] `DOD-04` Operation+Attempt prepared由ITEM-04 single aggregate创建；六stage、fail/cancel/reconcile、CAS/idempotency/restartexact；无第二writer。
- [ ] `DOD-05` input canonical bytes可到16MiB且只进controlled resource；Operation/error/fixture无正文；restart readback fingerprintexact。
- [ ] `DOD-06` Function/Contract same-kind freezes、causal compatibility、Model resolution与descriptor-only attachment handoff通过；prepare Provider/registry=0。
- [ ] `DOD-07` deadline/cancel/Promise drop/Host hang语义有真实Port支撑；无JS timer伪timeout。
- [ ] `DOD-08` error precedence、before/after-begin terminalization、safe context和reconciliation exact。
- [ ] `DOD-09` FX-015 closed schema、4 seeds、44 cases、22 mutants及independent byte/hash/stage oracle全部通过。
- [ ] `DOD-10` 第7.4节direct argv、`node scripts/check-docs.mjs`、scoped whitespace/diff全部通过且只含五文件allowlist。
- [ ] `DOD-11` review确认无latest、callback resolve、Provider/Tool/effect、raw owner/Store/repository、second ledger、product entity、package/lock或其他Item修改。

Handoff只报告五个allowlist文件、actual source pins、direct命令结果、Operation preparation与input Resource真实owner测试位置、FX-015 SHA、public type review和未决项。任一blocker非空、只能用Memory stage/input、deadline不真实、或需越过allowlist时保持`incomplete / blocked`。

## 9. 开工顺序

1. ITEM-05、ITEM-03、ITEM-04、ITEM-06 owners按第0节关闭design gaps并同步shared docs/consumer WOs。
2. Reviewer逐字段复核第3～6节Port、stage、preimage、deadline、error和restart；近似Operation API或memory-only input不接受。
3. 设计`ready`后等待所有source predecessors `ready / done`，填pins/source gate；之后才能执行`ready`。
4. 执行者只改第7.1节五文件，先写fixture/oracle红灯，再domain/Port/application，不触碰denylist。
5. 运行第7.4节全部direct argv、docs与scoped检查，满足第8.1节DoD后handoff；任何Contract漂移先回唯一owner修订设计。

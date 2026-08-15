# ITEM-33 Prompt Cache / Usage 行为规范

> **状态：target behavior / not executable。** `BEH-ITEM-33-001..044` 是完整行为集合；fixture case必须显式映射这些ID，不能用自由文本替代。

## 1. Resolution、唯一 Model Effect 与 call-count

| ID | Given / when | Then |
|---|---|---|
| `BEH-ITEM-33-001` | preference omitted或disabled | resolved `not_requested`；cache-specific module/effect/policy/capability/context/prefix calls全为0 |
| `BEH-ITEM-33-002` | explicit opt-in但module/core slot unavailable | exact `CAPABILITY_UNAVAILABLE`；model-effect及later calls=0 |
| `BEH-ITEM-33-003` | explicit opt-in且module ready | exact resolution只创建ITEM-10/03唯一 Model Effect；无ITEM33 Effect/Pending |
| `BEH-ITEM-33-004` | base authorization需要approval | 返回现有same-Effect `Pending(kind="effect_approval")` projection；capability及later calls=0 |
| `BEH-ITEM-33-005` | base authorization approval denied/stale | exact owner error；capability及later calls=0 |
| `BEH-ITEM-33-006` | same Model Effect base egress allowed且uncontrolled caching risk acceptable | 才进入capability stage |
| `BEH-ITEM-33-007` | base egress denied | best-effort/required都fail closed；不能转not-applied；later calls=0 |
| `BEH-ITEM-33-008` | uncontrolled Provider caching risk unacceptable | best-effort/required都fail closed；later calls=0 |
| `BEH-ITEM-33-009` | capability control unsupported，best-effort | resolved `best_effort_not_applied/control_unsupported`，带capability owner proof；control-policy/context/prefix calls=0 |
| `BEH-ITEM-33-010` | 同上，required | exact `MODEL_OPTION_UNSUPPORTED`；later calls=0 |
| `BEH-ITEM-33-011` | requested retention profile unavailable | best-effort带retention owner proof not-applied；required exact owner error；不跨profile fallback |
| `BEH-ITEM-33-012` | cache-control approval pending | pending必须绑定same effectRef/revision；context/prefix calls=0 |
| `BEH-ITEM-33-013` | cache-control denied但base allowed+risk acceptable，best-effort | `control_not_authorized`，带same-Effect base与cache-control owner proofs；context/prefix calls=0 |
| `BEH-ITEM-33-014` | 同上，required | exact ITEM-12 error；context/prefix calls=0 |
| `BEH-ITEM-33-015` | Context/prefix/breakpoint unavailable，best-effort | `breakpoint_unavailable`，带serializer owner proof；lease/dispatch尚为0 |
| `BEH-ITEM-33-016` | 同上，required | exact owner error；lease/dispatch=0 |
| `BEH-ITEM-33-017` | 全部stage verified | applied proof绑定同一Attempt、Model Effect、base/cache decisions、capability、Context/prefix与semantic fingerprint |
| `BEH-ITEM-33-018` | 任一stage unavailable/awaiting/denied/invalid | stage之后每个owner call counter都严格为0；不得读取“顺便已有”的receipt |

## 2. Proof、fence、lease 与恢复

| ID | Given / when | Then |
|---|---|---|
| `BEH-ITEM-33-019` | 任一external receipt malformed/stale/corrupt | 只由owner verifier拒绝；不能被ITEM33 codec解析或降为closed not-applied reason |
| `BEH-ITEM-33-020` | applied进入dispatch fence | fence复核current Attempt/effect revision、完整applied owner proof、current ITEM06 receipt/use lease后才dispatch |
| `BEH-ITEM-33-021` | best-effort-not-applied进入dispatch fence | fence同样复核same-Effect base proof与reason-specific owner proof；不是无proof base bypass |
| `BEH-ITEM-33-022` | final resolution完成 | 此时且仅此时通过ITEM06 `resolveUseLease`取得live `AttachmentUseLease`；lease不持久化 |
| `BEH-ITEM-33-023` | lease已取得、fence前crash或detach胜出 | old lease丢弃且dispatch=0；restart用fresh Attempt/resolution/lease |
| `BEH-ITEM-33-024` | fence committed、executor前crash | 进入owner `reconciliation_required`；不得证明未dispatch或自动重放 |
| `BEH-ITEM-33-025` | dispatch outcome unknown且无durable observation binding | reconcile；usage append/settle与second dispatch均为0 |
| `BEH-ITEM-33-026` | durable observation binding已提交、normalize前crash | restart经ITEM03/04 owner verifier取得projection并纯重算；live lease calls=0 |
| `BEH-ITEM-33-027` | observation的Attempt/effect/dispatch binding不匹配 | fail closed/reconcile；不能伪装absence或attach到winner |

## 3. Usage、append 与 public projection

| ID | Given / when | Then |
|---|---|---|
| `BEH-ITEM-33-028` | Provider明确报告read/write tokens为0 | public/internal为reported 0，不转unknown |
| `BEH-ITEM-33-029` | opt-in合法但final cache observation absent | 生成closed absent record与typed unknown public metrics；不伪造observation digest |
| `BEH-ITEM-33-030` | cache detail invalid而base terminal合法 | safe diagnostic + `invalid_cache_detail` typed unknown；base result不反转 |
| `BEH-ITEM-33-031` | not-requested | 有owner-verified observation才投影disabled usage；无observation则omit public field |
| `BEH-ITEM-33-032` | best-effort-not-applied有/无observation | 始终保留requested retention与exact reason；metrics独立reported/unknown |
| `BEH-ITEM-33-033` | native base relation inclusive/disjoint | ITEM03分别不重复加cache detail/安全相加；ITEM33不改base total |
| `BEH-ITEM-33-034` | cache-tier price未冻结 | cost保持owner unknown，不按普通input rate估算 |
| `BEH-ITEM-33-035` | pure usage完成 | future ITEM03 M-11 additive把safe projection接入WO013 base proposal；不改变WO013 P0 completion |
| `BEH-ITEM-33-036` | append成功、ITEM04 terminal bind前crash | durable orphan不可list/public/query；same-key恢复后继续bind |
| `BEH-ITEM-33-037` | terminal bind response lost/competitor wins | 读取ITEM04 winner；不append第二行、不late attach或覆盖winner |

## 4. Invalidation、privacy 与并发

| ID | Given / when | Then |
|---|---|---|
| `BEH-ITEM-33-038` | initial/cross-Operation且无owner exact predecessor | classifier不调用；current facts生成fresh proof/control |
| `BEH-ITEM-33-039` | predecessor projection foreign/nonlinked/corrupt | semantic compare前fail closed；不能当作no-link skip |
| `BEH-ITEM-33-040` | exact predecessor same semantics但different Attempt | `current`；old lease/proof/control仍不可复用 |
| `BEH-ITEM-33-041` | 一个或多个stable semantic component变化 | `stale` causes按closed rank去重；输入顺序不影响bytes/digest |
| `BEH-ITEM-33-042` | public UsageReceipt/event/error | 无prompt/tool/raw frame、secret/path、Attempt/effect/provider/ref/version/binding/digest |
| `BEH-ITEM-33-043` | external owner receipt进入边界 | 只调用owner verifier；ITEM33 codec只接closed projection/digest，raw receipt calls=0 |
| `BEH-ITEM-33-044` | resolveUseLease与detach/replace并发 | 复用ITEM06 winner语义：只有current live lease可过fence；loser dispatch=0且不得用旧lease恢复 |

## 5. Non-behavior claims

以上行为不保证cache hit、首并发命中、费用节省、Provider TTL、remote clear、自动failover或Host安全。TestKit只证明pure reducer；crash/dispatch/append/bind由current owner integration tests证明。

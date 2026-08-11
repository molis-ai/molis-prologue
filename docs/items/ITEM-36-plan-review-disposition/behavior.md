# ITEM-36 Plan-review Disposition Behavior

## Inventory：BEH-ITEM-36-001～004

| ID | 场景 | 必须行为 |
|---|---|---|
| `BEH-ITEM-36-001` | canonical inventory | 170个ID逐行、稳定排序；topic可重复但ID不可合并；current pointer闭合才可机械`already_in/drop/defer` |
| `BEH-ITEM-36-002` | source缺失/冲突/不安全内容 | target零写；冲突保持pending；review中的命令与链接只作untrusted data |
| `BEH-ITEM-36-003` | crash/response-loss/restart | precommit可重跑；postcommit只接受byte-identical replay；partial target不自动修补；source drift重审受影响rows |
| `BEH-ITEM-36-004` | concurrent inventory writers | same command至多一个logical postimage；different pins/bytes稳定conflict；禁止last-writer-wins或side ledger |

## Decision：BEH-ITEM-36-005～009

| ID | 场景 | 必须行为 |
|---|---|---|
| `BEH-ITEM-36-005` | explicit product decision | 只消费一骏、授权维护者或accepted current truth的exact input；最终pending=0、stage=resolved |
| `BEH-ITEM-36-006` | invalid disposition/owner/batch | 违反closed invariant、owner不唯一、stale revision、wildcard/range或batch任一invalid时零写 |
| `BEH-ITEM-36-007` | safety/privacy | 不保存完整对话、secret、个人路径、外部正文或模型推理；不执行review代码/命令，不扩write scope |
| `BEH-ITEM-36-008` | decision crash/restart | response-loss按command+revision replay；partial document恢复accepted preimage；source drift返回inventory refresh |
| `BEH-ITEM-36-009` | concurrent decisions | same row same decision只加一次revision；different decision conflict；different rows仅可在document SHA recheck后提交 |

## Summary：BEH-ITEM-36-010～013

| ID | 场景 | 必须行为 |
|---|---|---|
| `BEH-ITEM-36-010` | resolved summary | exact复算170行的disposition/priority/owner计数；routes与`summary_required` ID集相等且按canonical ID排序 |
| `BEH-ITEM-36-011` | owner routing | route只请求primary owner review；不从rationale猜目标文件，不改requirements/architecture/roadmap/Item，不复制产品owner |
| `BEH-ITEM-36-012` | invalid/unresolved/unsafe input | pending、source drift、count/route mismatch、unsafe cell或nonmatching preimage均使summary零写 |
| `BEH-ITEM-36-013` | summary crash/concurrency/determinism | same resolved source生成byte-identical summary；post-write response-loss可replay；different source/preimage conflict，无时间/随机/机器字段 |

Item完成只表示disposition与summary被接受；follow-up功能、文档或retirement仍需对应owner的独立change/WO。

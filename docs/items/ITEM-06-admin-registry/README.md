# ITEM-06-admin-registry

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-06-001](./work-orders/WO-ITEM-06-001.md) | `ready` | `done` |
| 2 | [WO-ITEM-06-002](./work-orders/WO-ITEM-06-002.md) | `ready` | `done` |
| 3 | [WO-ITEM-06-002-A](./work-orders/WO-ITEM-06-002-A.md) | `ready` | `done` |
| 4 | [WO-ITEM-06-002-B](./work-orders/WO-ITEM-06-002-B.md) | `ready` | `done` |
| 5 | [WO-ITEM-06-003](./work-orders/WO-ITEM-06-003.md) | `ready` | `done` |
| 6 | [WO-ITEM-06-003-A](./work-orders/WO-ITEM-06-003-A.md) | `ready` | `done` |
| 7 | [WO-ITEM-06-004](./work-orders/WO-ITEM-06-004.md) | `ready` | `done` |
| 8 | [WO-ITEM-06-005](./work-orders/WO-ITEM-06-005.md) | `incomplete` | `blocked` |
| 9 | [WO-ITEM-06-006](./work-orders/WO-ITEM-06-006.md) | `ready` | `blocked` |
| 10 | [WO-ITEM-06-007](./work-orders/WO-ITEM-06-007.md) | `incomplete` | `blocked` |
| 11 | [WO-ITEM-06-008-A](./work-orders/WO-ITEM-06-008-A.md) | `ready` | `done` |
| 12 | [WO-ITEM-06-008](./work-orders/WO-ITEM-06-008.md) | `incomplete` | `blocked` |
| 13 | [WO-ITEM-06-009](./work-orders/WO-ITEM-06-009.md) | `incomplete` | `blocked` |
| 14 | [WO-ITEM-06-010](./work-orders/WO-ITEM-06-010.md) | `incomplete` | `blocked` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

WO-ITEM-06-001 已完成：`ExactRef` / `OwnerScope` 直接消费 `packages/sdk/src/kernel/identity.ts` 唯一 declaration，Host contract 仅保留 compatibility type re-export；generic Admin error、exact-ref canonical bytes、不可搬运的 canonical definition issuance 与 immutable snapshot primitive 已通过 closed oracle、mutation、strict typecheck 和必要静态边界检查。后续仍须按各 WO 页首前置解锁，不授权直接跳到 WO-002。

WO-ITEM-06-002 current-owner/readiness revision 3 已`done/accepted`：真实前置WO-ITEM-02-001/002/002-C/002-D/002-E/003与WO-ITEM-06-001均done，未完成的WO-ITEM-02-012不是injected ClockPort前置；Kernel直接消费identity/runtime-error owner，Host只保留真实Port/Clock/receipt types。实现严格限定commands、stored-record、mutation-service、hand-authored closed fixture与focused test五文件；create/update fixed phase codec/max、intent/receipt/error/ledger literal bytes、detached copy、closed fixture rows与direct Node gates均已验收。只有exact resource-row commit site的coherent CAS conflict可新建command-specific Admin error并terminalize `rejected-r2`；其余Store/Clock site按closed matrix保持或归一Runtime error，不新增package export或真实domain consumer。

WO-ITEM-06-002-A 窄兼容correction已`ready/done`并accepted：exact两文件只增加optional registration-fixed definition→`active|disabled` projection，缺省保留旧create-active/update-preserve语义。focused 17/17、strict与scoped diff-check均通过；最终复验确认raw/forged definition先经immutable validation copy，projection failure在Clock/prepared前保持ledger absent，prepared/terminal replay不重算，command/ledger/stored-record与`FX-ITEM-06-001` literal bytes不变。需要阶段化state的domain registration现可消费该accepted seam，但仍不能传public state、拿raw Store或建立第二mutation owner。

WO-ITEM-06-002-B 窄correction已`ready/done`并accepted：exact两文件让exact-current registration reducer把canonical `ADMIN_INPUT_INVALID`写成prepare `rejected-r1`并durable replay；update apply与create/delete仍拒绝该code。focused 17/17、strict、whitespace和独立复审全绿；未新增error/outcome/schema，未改fixture或ITEM-05 consumer。

WO-ITEM-06-003 已完成并通过Grok correction最终复审接受。三文件allowlist交付`queries.ts`、hand-authored cursor-window fixture与focused query test；focused Vitest 9/9和direct strict TypeScript均通过。复审核对401-row fixture、fixed raw-page projection、cursor concurrency/response-loss、sparse/empty continuation、error/redaction与no-second-owner均闭合，未决项为无。

WO-ITEM-06-003-A 窄correction已`ready/done`并accepted：filter ceiling保持65536，summary ceiling独立放宽到524288，以容纳合法Contract完整definition summary。focused 9/9、strict、whitespace和独立复审全绿；exact两文件未改fixture/query fingerprint/cursor/raw-page语义。与WO-002-B共同关闭ITEM-05 WO-004的owner gate。

WO-ITEM-06-004 已完成并通过独立复审。六文件实现交付 typed delete policy、no-active reference production adapter、minimal tombstone codec/preimage 与复用 WO-002 shared ledger 的 delete service；focused Vitest 22/22 和 strict TypeScript 通过。最大 live revision 保持 fresh nonterminal fail-closed，不写 ledger 或 reference effect。

WO-ITEM-06-008-A docs-only topology correction已`ready/done/accepted`：14行矩阵中的ITEM-12行由逐rule `permission-rule`替换为immutable single-row aggregate `permission-rule-set`，owner path仍是ITEM-12的`packages/sdk/src/policy/admin-registration.ts`，delete固定`enabled/revoke_on_next_use`，current no-active declaration资格由`CTR-ITEM-12-006`支撑。该correction没有产品allowlist，不修改generic Kernel或ACT-008 shared matrix文件；ITEM-12 WO-004 exact四文件仍是registration唯一写owner，ACT-008继续等待完整14 factory/N/A前置。

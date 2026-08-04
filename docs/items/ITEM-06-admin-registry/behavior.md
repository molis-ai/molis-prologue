# ITEM-06 Admin Registry Behavior

Behavior version：`1.0.0-rc.1`。

| Behavior ID | 类别 | 场景 | 可观察结果 / oracle |
|---|---|---|---|
| BEH-ITEM-06-001 | Happy path | typed create→get/list→update→delete | revision 单调、page stable、mutation receipt ref exact、tombstone minimal；audit projection 可异步 |
| BEH-ITEM-06-002 | Validation/deny | invalid definition、cross-owner ref、disabled/revoked use | domain execution 前拒绝；cross-owner 与不存在同形 |
| BEH-ITEM-06-003 | Cancel/timeout | large list、impact check、attachment init cancelled | mutation either absent or exact committed receipt；cursor 不前移伪成功 |
| BEH-ITEM-06-004 | Idempotency | duplicate create/update/delete command | same fingerprint returns original receipt；different fingerprint conflict |
| BEH-ITEM-06-005 | Crash/recovery | entity/tombstone commit 成功但 response 丢失 | retry finds durable idempotency receipt；不新建 revision |
| BEH-ITEM-06-006 | Concurrency | two updates same expectedRevision | one success；loser safe current revision/conflict；no last-write-wins |
| BEH-ITEM-06-007 | Frozen delete | resource updated/deleted after Run freeze | exact registration policy yields preserve/revoke/deny；无 runtime choice，无 latest switch |
| BEH-ITEM-06-008 | Restart | definition restored, callback not reattached | Admin inspect/list works；execution `ATTACHMENT_MISSING` until exact attach |
| BEH-ITEM-06-009 | Cursor consistency | mutation between pages or cursor reused for another query | frozen window stable or cursor invalid；never duplicate/skip into another owner |
| BEH-ITEM-06-010 | Redaction | definition has auth ref/prompt/body/private metadata | list/error/tombstone only allowlist summary/fingerprint/safe ref |
| BEH-ITEM-06-011 | Single owner | Admin、Agent Tool、ITEM-30 migration/compat mutate same resource | all call same domain application service/CAS；architecture gate rejects bypass repository |
| BEH-ITEM-06-012 | Mock/domain parity | each of 12 resource kinds runs kit | command/error/revision/delete/cursor/freeze semantics equal；Host-only claims excluded |
| BEH-ITEM-06-013 | AppData/product boundary | ITEM-27 registers collection and four consumers use product data | only collection definition enters Admin; records/product entities stay ITEM-27/App owner |

## 实现期 failure 与 handoff 行为

- Reducer/type/query Action failure has no data effect；mutation outcome only from durable revision/idempotency receipt。
- committed tombstone/revision is immutable and not rolled back；compensation is a new explicit revision where domain permits，never history rewrite。
- attachment registration is process-local and safely retryable only with identical fingerprint；callback effects are outside registry and cannot be replayed here。
- domain matrix row is not pass until exact CTR/delete policy/production+Mock evidence all present；partial aggregate remains failed。
- new kind/policy/error、generic public JSON、cross-owner API or repository bypass triggers contract review and stops execution。
- Handoff must include model-based seeds、delete matrix、12 domain rows、write-owner graph、API diff、validation receipts、unresolved=`[]`; reviewer rejects otherwise。

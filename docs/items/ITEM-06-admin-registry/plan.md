# ITEM-06 Admin Registry Plan

规格版本：`1.0.0-rc.1`。本文冻结 shared primitive 与 conformance 规格，不是 Work Order。

## 目标与 owner 边界

建立 typed Admin mutation/query、exact ref、CAS/idempotency、stable cursor、tombstone/delete policy、运行快照冻结与 executable attachment 的共享语义。ITEM-06 只拥有 generic domain primitives、conformance kit 与 write-owner architecture gate；每个领域 Item 唯一拥有自己的 definition、validator、repository adapter 和 application Admin service。

覆盖 `ADM-01～ADM-10`、`GAP-01`、`SEC-14`。不提供万能 `Record<string, unknown>`、通用 JSON CRUD、跨 owner super-admin 或第二 repository。

## 精确 prerequisites 与消费者

- package/testing：CTR-ITEM-01-001、CTR-ITEM-01-002、CTR-ITEM-01-003、CTR-ITEM-01-005。
- identity/store/lease：CTR-ITEM-02-001、CTR-ITEM-02-003、CTR-ITEM-02-004；BEH-ITEM-02-003、BEH-ITEM-02-005、BEH-ITEM-02-006、BEH-ITEM-02-008、BEH-ITEM-02-009、BEH-ITEM-02-010、BEH-ITEM-02-012。
- model/credential registration：CTR-ITEM-03-002、CTR-ITEM-03-003。
- AppData collection registration：CTR-ITEM-27-001、CTR-ITEM-27-002、CTR-ITEM-27-011、CTR-ITEM-27-012；ITEM-27 只注册 typed collection definition，产品 records/entities 不进入 registry primitive。
- migration/release consumer：CTR-ITEM-30-003、CTR-ITEM-30-004、CTR-ITEM-30-011、CTR-ITEM-30-012、CTR-ITEM-30-013；ITEM-30 读取 conformance/write-owner evidence，不注册 Adeptify product entities 或持有 registry write port。
- 领域 registration prerequisite 与 delete policy 在下表冻结；领域 adapter 只有在对应 CTR 可用后才能宣称 conformance pass。

Pin rule：每个 prerequisite ID 只从同号 Item 的 exact `docs/items/ITEM-xx-*/contract.md` / `behavior.md` 解析；本 Item ID 只从 `docs/items/ITEM-06-admin-registry/` 解析。执行前必须在 action evidence 逐 ID 记录实际 source path、声明版本与 SHA-256；glob 只能定位目录，不能替代 ID。缺 ID、版本/digest 漂移或相近替代 ID 一律 `precondition_failed`、零写入。

## Domain registration 与 delete policy

十个领域 Item、十二个 resource kinds 使用同一 kit。这里的 future path 归对应领域 Item，ITEM-06 不写；它们是唯一 registration owner。

| Resource kind | Owner / prerequisite CTR | Future registration file owner | Delete policy |
|---|---|---|---|
| `model` | ITEM-03 / CTR-ITEM-03-003 | `packages/sdk/src/model/admin-registration.ts` / ITEM-03 | `preserve_frozen_snapshot` |
| `credential` | ITEM-03 / CTR-ITEM-03-002 | `packages/sdk/src/model/admin-registration.ts` / ITEM-03 | `revoke_on_next_use` |
| `permission-rule` | ITEM-12 / CTR-ITEM-12-001、CTR-ITEM-12-006 | `packages/sdk/src/policy/admin-registration.ts` / ITEM-12 | `revoke_on_next_use` |
| `tool` | ITEM-14 / CTR-ITEM-14-001 | `packages/sdk/src/tool/admin-registration.ts` / ITEM-14 | `revoke_on_next_use` |
| `hook` | ITEM-15 / CTR-ITEM-15-001、CTR-ITEM-15-004 | `packages/sdk/src/hook/admin-registration.ts` / ITEM-15 | `revoke_on_next_use` |
| `character` | ITEM-18 / CTR-ITEM-18-001、CTR-ITEM-18-002、CTR-ITEM-18-006 | `packages/sdk/src/character/admin-registration.ts` / ITEM-18 | `preserve_frozen_snapshot` |
| `memory` | ITEM-19 / CTR-ITEM-19-001、CTR-ITEM-19-002、CTR-ITEM-19-008 | `packages/sdk/src/memory/admin-registration.ts` / ITEM-19 | `preserve_frozen_snapshot` |
| `skill` | ITEM-20 / CTR-ITEM-20-001、CTR-ITEM-20-002、CTR-ITEM-20-009、CTR-ITEM-20-010 | `packages/sdk/src/skill/admin-registration.ts` / ITEM-20 | `preserve_frozen_snapshot` |
| `mcp-server` | ITEM-21 / CTR-ITEM-21-001、CTR-ITEM-21-002、CTR-ITEM-21-004、CTR-ITEM-21-009 | `packages/sdk/src/mcp/admin-registration.ts` / ITEM-21 | `revoke_on_next_use` |
| `plugin` | ITEM-22 / CTR-ITEM-22-001、CTR-ITEM-22-002、CTR-ITEM-22-004、CTR-ITEM-22-008 | `packages/sdk/src/plugin/admin-registration.ts` / ITEM-22 | `revoke_on_next_use` |
| `artifact` | ITEM-23 / CTR-ITEM-23-001、CTR-ITEM-23-002、CTR-ITEM-23-004 | `packages/sdk/src/artifact/admin-registration.ts` / ITEM-23 | `deny_while_referenced` |
| `app-data-collection` | ITEM-27 / CTR-ITEM-27-001、CTR-ITEM-27-002、CTR-ITEM-27-011、CTR-ITEM-27-012 | `packages/sdk/src/app-data/admin-registration.ts` / ITEM-27 | `deny_while_referenced` |

Delete policy 只作用于 definition resolution；已 dispatch 外部 effect 的真相由 ITEM-04/10 receipt 决定，不能被 registry delete 改写。

## 原子 Actions

路径相对 `/Users/yijunwang/code/prologue`。所有 prerequisite 与执行证据必须使用表中完整 ID。

| Action | 精确 prerequisite | Input | 单一 outcome / output（唯一 owner） | Deny scope |
|---|---|---|---|---|
| ACT-ITEM-06-001 | CTR-ITEM-02-001；CTR-ITEM-06-001、CTR-ITEM-06-002、CTR-ITEM-06-004；BEH-ITEM-06-001、BEH-ITEM-06-002 | resource kind + typed codec | 写 `packages/sdk/src/kernel/admin/exact-ref.ts`、`packages/sdk/src/kernel/admin/snapshot.ts`、`packages/sdk/test/item-06/exact-ref.test.ts`；owner ITEM-06 | 无 latest/name-only resolve；owner 非 public input |
| ACT-ITEM-06-002 | ACT-ITEM-06-001；CTR-ITEM-02-003；CTR-ITEM-06-001、CTR-ITEM-06-002；BEH-ITEM-06-004、BEH-ITEM-06-005、BEH-ITEM-06-006 | canonical command fingerprint + CAS/key | 写 `packages/sdk/src/kernel/admin/commands.ts`、`packages/sdk/src/kernel/admin/mutation-service.ts`、`packages/sdk/test/item-06/mutation-service.test.ts`；owner ITEM-06 | 无 last-write-wins；不包含领域 validation |
| ACT-ITEM-06-003 | ACT-ITEM-06-001；CTR-ITEM-02-003；CTR-ITEM-06-004；BEH-ITEM-06-002、BEH-ITEM-06-003、BEH-ITEM-06-009、BEH-ITEM-06-010 | typed query codec + stable sort | 写 `packages/sdk/src/kernel/admin/queries.ts`、`packages/sdk/src/kernel/admin/cursor.ts`、`packages/sdk/test/item-06/query-cursor.test.ts`；owner ITEM-06 | 无 arbitrary predicate/SQL；cursor 不跨 owner/filter |
| ACT-ITEM-06-004 | ACT-ITEM-06-002；CTR-ITEM-06-003；BEH-ITEM-06-001、BEH-ITEM-06-005、BEH-ITEM-06-007 | reference index + frozen delete policy | 写 `packages/sdk/src/kernel/admin/delete-policy.ts`、`packages/sdk/src/kernel/admin/tombstone.ts`、`packages/sdk/test/item-06/delete-policy.test.ts`；owner ITEM-06 | executor 不选择 policy；tombstone 无正文/secret |
| ACT-ITEM-06-005 | ACT-ITEM-06-001、ACT-ITEM-06-004；CTR-ITEM-06-005；BEH-ITEM-06-007 | exact refs/fingerprints + capability context | 写 `packages/sdk/src/kernel/admin/freeze-service.ts`、`packages/sdk/test/item-06/freeze-service.test.ts`；owner ITEM-06 | 不复制 callback；不 silent latest；delete 只按矩阵 |
| ACT-ITEM-06-006 | ACT-ITEM-06-001；CTR-ITEM-06-006；BEH-ITEM-06-008、BEH-ITEM-06-010 | descriptor + process callback | 写 `packages/sdk/src/kernel/admin/attachment-registry.ts`、`packages/sdk/test/item-06/attachment-registry.test.ts`；owner ITEM-06 | callback/object 不持久化；mismatch 不自动替换 |
| ACT-ITEM-06-007 | ACT-ITEM-06-001、ACT-ITEM-06-002、ACT-ITEM-06-003、ACT-ITEM-06-004、ACT-ITEM-06-005、ACT-ITEM-06-006；CTR-ITEM-06-007；BEH-ITEM-06-001、BEH-ITEM-06-002、BEH-ITEM-06-003、BEH-ITEM-06-004、BEH-ITEM-06-005、BEH-ITEM-06-006、BEH-ITEM-06-007、BEH-ITEM-06-008、BEH-ITEM-06-009、BEH-ITEM-06-010、BEH-ITEM-06-011、BEH-ITEM-06-012 | typed adapter factory + capability/delete descriptor + scenario seed | 写 `packages/sdk/src/testing/admin-conformance.ts`、`packages/sdk/src/testing/admin-fixtures.ts`、`packages/sdk/test/item-06/conformance-kit.test.ts`；owner ITEM-06 | kit 不实现 adapter/repository；Host-only claims excluded |
| ACT-ITEM-06-008 | ACT-ITEM-06-007；上表每个 exact domain CTR；CTR-ITEM-06-007；BEH-ITEM-06-012 | 12 domain evidence manifests | 写 `packages/sdk/test/manifests/admin-domain-matrix.v1.json`、`packages/sdk/test/item-06/domain-matrix.test.ts`；owner ITEM-06 | 不在此 Action 写领域 registration file；缺证据不能标 pass |
| ACT-ITEM-06-009 | ACT-ITEM-06-002、ACT-ITEM-06-004、ACT-ITEM-06-007；CTR-ITEM-06-001、CTR-ITEM-06-002、CTR-ITEM-06-003、CTR-ITEM-06-004、CTR-ITEM-06-005、CTR-ITEM-06-006、CTR-ITEM-06-007；BEH-ITEM-06-011 | declared resource→application owner graph + `FX-ITEM-06-006` | 写 `scripts/check-write-owners.mjs`、`packages/sdk/test/item-06/write-owner.test.ts`；owner ITEM-06 | 不自动重写 import；compat/Admin/Tool/migration 不得直写 repository |
| ACT-ITEM-06-010 | ACT-ITEM-06-001、ACT-ITEM-06-002、ACT-ITEM-06-003、ACT-ITEM-06-004、ACT-ITEM-06-005、ACT-ITEM-06-006、ACT-ITEM-06-007、ACT-ITEM-06-008、ACT-ITEM-06-009；CTR-ITEM-01-001、CTR-ITEM-01-005；CTR-ITEM-06-001、CTR-ITEM-06-002、CTR-ITEM-06-003、CTR-ITEM-06-004、CTR-ITEM-06-005、CTR-ITEM-06-006、CTR-ITEM-06-007；BEH-ITEM-06-013 | frozen primitive/test surface | 写 `packages/sdk/src/kernel/admin/public.ts`、`packages/sdk/src/testing/item-06.ts`、`packages/sdk/test/item-06/public-contract.test.ts`；owner ITEM-06 | generic primitives 不从 App-friendly root 暴露为 JSON CRUD；无 product entity |

ACT-ITEM-06-008 是证据聚合，不授权 ITEM-06 修改其他 Item 文件；各领域可并行实现不相交 registration file，matrix 由其 evidence digest 更新。任何 shared matrix 更新只由 ACT-ITEM-06-008 owner 串行合并。

## Stable fixtures

| ID | Path | Source / sensitivity / license | Oracle |
|---|---|---|---|
| FX-ITEM-06-001 | `packages/sdk/test/fixtures/item-06/mutation-model-v1.json` | generated command sequences；无敏感；project-owned | create/replay/update/conflict/delete/tombstone exact revision/receipt/error |
| FX-ITEM-06-002 | `packages/sdk/test/fixtures/item-06/cursor-windows-v1.json` | generated snapshots/mutations；无敏感；project-owned | stable sort/window；foreign/changed filter cursor invalid；无 duplicate/leak |
| FX-ITEM-06-003 | `packages/sdk/test/fixtures/item-06/delete-policies-v1.json` | hand-authored 3 policies × reference/use states；无敏感；project-owned | 每格唯一 delete/use verdict；无“继续或失败”分支 |
| FX-ITEM-06-004 | `packages/sdk/test/fixtures/item-06/freeze-races-v1.json` | generated update/delete/freeze interleavings；无敏感；project-owned | receipt exact；preserve/revoke/deny 按 registration matrix |
| FX-ITEM-06-005 | `packages/sdk/test/fixtures/item-06/attachment-restart-v1.json` | generated descriptor/callback states；无敏感；project-owned | restart missing；same fingerprint attach；mismatch/duplicate stable errors |
| FX-ITEM-06-006 | `packages/sdk/test/fixtures/item-06/write-owner-violations-v1.json` | hand-authored import graphs；无敏感；project-owned | Admin/Tool/compat/direct repository bypass 全 fail；同 service success |
| FX-ITEM-06-007 | `packages/sdk/test/fixtures/item-06/domain-matrix-v1.json` | hand-authored expected 12 kinds；无敏感；project-owned | 每 kind exact owner/CTR/delete policy/evidence；missing/duplicate/stale fail |

Fixture 只使用 typed synthetic definition；不得放四消费者产品 entity/schema。v1 oracle 不原地更改。

## Exact validation

全部 `cwd=/Users/yijunwang/code/prologue`、expected exit `0`。

| ID | argv | Timeout | Proves | Evidence |
|---|---|---:|---|---|
| VAL-ITEM-06-001 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-06/exact-ref.test.ts","packages/sdk/test/item-06/mutation-service.test.ts","packages/sdk/test/item-06/query-cursor.test.ts","packages/sdk/test/item-06/delete-policy.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-06/VAL-ITEM-06-001.json"]` | 240s | CTR-ITEM-06-001、CTR-ITEM-06-002、CTR-ITEM-06-003、CTR-ITEM-06-004；BEH-ITEM-06-001、BEH-ITEM-06-002、BEH-ITEM-06-003、BEH-ITEM-06-004、BEH-ITEM-06-005、BEH-ITEM-06-006、BEH-ITEM-06-007、BEH-ITEM-06-009、BEH-ITEM-06-010 | `artifacts/evidence/item-06/VAL-ITEM-06-001.json` |
| VAL-ITEM-06-002 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-06/freeze-service.test.ts","packages/sdk/test/item-06/attachment-registry.test.ts","packages/sdk/test/item-06/conformance-kit.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-06/VAL-ITEM-06-002.json"]` | 240s | CTR-ITEM-06-005、CTR-ITEM-06-006、CTR-ITEM-06-007；BEH-ITEM-06-004、BEH-ITEM-06-005、BEH-ITEM-06-006、BEH-ITEM-06-007、BEH-ITEM-06-008、BEH-ITEM-06-010、BEH-ITEM-06-012 | `artifacts/evidence/item-06/VAL-ITEM-06-002.json` |
| VAL-ITEM-06-003 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-06/domain-matrix.test.ts","packages/sdk/test/item-06/write-owner.test.ts","packages/sdk/test/item-06/public-contract.test.ts","--reporter=json","--outputFile=artifacts/evidence/item-06/VAL-ITEM-06-003.json"]` | 300s | 12 registrations、single owner、public boundary | `artifacts/evidence/item-06/VAL-ITEM-06-003.json` |
| VAL-ITEM-06-004 | `["node","scripts/check-write-owners.mjs","--manifest","packages/sdk/test/manifests/admin-domain-matrix.v1.json","--evidence","artifacts/evidence/item-06/VAL-ITEM-06-004.json"]` | 120s | CTR-ITEM-06-001、CTR-ITEM-06-002、CTR-ITEM-06-003、CTR-ITEM-06-004、CTR-ITEM-06-005、CTR-ITEM-06-006、CTR-ITEM-06-007；BEH-ITEM-06-011、BEH-ITEM-06-013；ITEM-27/30 no bypass | `artifacts/evidence/item-06/VAL-ITEM-06-004.json` |
| VAL-ITEM-06-005 | `["corepack","pnpm","exec","tsc","-p","packages/sdk/tsconfig.json","--noEmit"]` | 120s | generic type constraints、no public unknown bag | `artifacts/evidence/item-06/VAL-ITEM-06-005.command.json` |

## Action failure、partial commit、recovery 与 handoff

- exact-ref/query/reducer Action 在提交前无数据 side effect；类型或 fixture mismatch 只回退该 Action 文件。
- mutation partial/crash 依据 AtomicStore revision + idempotency receipt；commit 成功/response 丢失时重放返回原 receipt，不创建 revision+1。
- delete/tombstone commit 不物理删除 definition；`preserve_frozen` receipt 继续、`revoke_on_next_use` 使用时稳定拒绝、`deny_while_referenced` delete 原子失败。执行者不得选择。
- attachment registry 是 process-local；crash 后 definition 仍可 Admin inspect，execution 在 exact reattach 前 fail closed。
- conformance/domain matrix partial update 不代表领域通过；只有完整 evidence digest + exact CTR set 原子更新 matrix row。
- 出现新 resource kind/delete policy/error、generic JSON public API、跨 owner Admin、第二 repository、或 ITEM-30 compat 要直写 registry 时，停止并写 `artifacts/evidence/item-06/contract-review.json`。
- Handoff：scoped diff、5 validation receipts、model-based seed/replay、delete matrix、12 registration evidence、write-owner graph、API diff、unresolved=`[]`；Sol reviewer 复核类型安全、domain policy、ITEM-27/30 boundary。领域未实现时可接受 ITEM-06 core Actions，但 ITEM-06 总退出门保持未关闭，不能伪造 pass。

## 退出门

generic core 与 12 domain registrations 各有 machine evidence；mutation 强制 key/CAS；delete policy 无二义；freeze exact；cursor stable/owner-bound；Admin/Tool/migration/compat 汇入唯一 domain application service；Mock/production commands/errors/revisions parity；无产品 entities。

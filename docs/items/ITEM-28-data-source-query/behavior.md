# ITEM-28 DataSource / Query Behavior

## 1. 状态约束

`WO-ITEM-28-001-A` 已验收 Domain DataSource `state`：`registered|disabled|ready|degraded|unavailable`。未知字面为 `DATA_SOURCE_INVALID`。转移表 / QueryLimits 仍归 001 整页。

`WO-ITEM-28-001-B` 已验收 Domain statement `kind`：`read|mutation|unknown`。`unknown` 合法。第四字面为 `DATA_QUERY_INVALID`。QueryLimits / driver I/O 仍归 001 整页。

`WO-ITEM-28-001-CORE` 已验收 definition 核心信封：闭集 `{ id, enabled, driverRef }`。`id` leftover 钉 identity。`enabled` leftover 钉 boolean。`driverRef` leftover 钉 ExactRef data-source-driver。`limits` / `connectionRef` extra。不解 QueryLimits 数值界。不 persist。不调用 001-A / 001-B classify。不得把 001 整页标 ready。fixture `FX-ITEM-28-009`。

`WO-ITEM-28-001-POLICY` 只证明 definition policy 信封：闭集 `{ id, enabled, driverRef, policyProfileRef }`。必须抽出 CORE 三键调用 `validateDataSourceDefinitionCoreV1`。不得把 `policyProfileRef` 喂给 CORE。CORE 合法三键缺 `policyProfileRef` 为 `DATA_SOURCE_INVALID`。`policyProfileRef` leftover 钉 ExactRef `"permission-snapshot"`。`limits` / `connectionRef` / `credentialRef` extra。不解 QueryLimits 数值界 / persist。不发明 `DATA_SOURCE_POLICY_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-28-010`。

DataSource lifecycle：`registered → ready | disabled | degraded | unavailable`；每次 health/capability resolution 产生 receipt，不直接改历史 query。Read Query 与 Mutation 分别复用 Operation/Attempt/Effect；schema refresh 只创建新 exact revision。

### BEH-ITEM-28-001 — 正常 inspect/query

Given ready driver、opaque credential、允许 policy 和 exact schema，When inspect schema 并执行 parameterized read query，Then返回 capability truth、exact schema、bounded QueryResult receipt 与 ResultResource lineage，driver cursor/row正文不进 public events。

### BEH-ITEM-28-002 — Validation / deny

Given statement/parameter 不匹配、多 statement、stale schema、跨 owner ref、unknown read classification 或 policy deny，When query，Then在 driver dispatch 前拒绝，调用数为零，不自动改为 mutation或其他 driver。

### BEH-ITEM-28-003 — Cancel / timeout

Given inspect/query/mutation 运行中，When取消或 deadline，Then传播 AbortSignal并停止新 batch；read 已发布完整 batch 可保留、未发布 resource 成 orphan；mutation 结果无法确认时 reconcile，不报告安全 cancelled。

### BEH-ITEM-28-004 — Idempotency

Given相同 source/schema/query/key/fingerprint 重试，Then join/replay 原 Operation，driver 调用不增加；同 key 异参数/statement/schema 返回 `IDEMPOTENCY_CONFLICT`。JSON-RPC/driver cursor 相同不构成 mutation 幂等证明。

### BEH-ITEM-28-005 — Crash / recovery

Given crash 位于 read dispatch、batch/resource commit、mutation dispatch 或 receipt commit，When restart，Then read 只发布完整 manifest；terminal 本地 replay；mutation 无 durable receipt进入 reconciliation，并只调用 driver.reconcile 对账。

### BEH-ITEM-28-006 — Concurrency / schema drift

Given schema refresh、disable/unregister 与多个 query 并发，Then每个 query 使用开始时 frozen source/driver/schema；新 query按最新 committed state；refresh 用 CAS 创建一个 revision，旧 schema 不被 silent 替换。

### BEH-ITEM-28-007 — Mutation approval

Given一个 mutation statement，When prepare，Then只产生 preview/effect；确认前 driver mutation count=0。proposal hash、schema、policy、driver version 任一变化时旧 grant失效并重新 prepare。

### BEH-ITEM-28-008 — Security / hostile data

Given connection、driver error、schema/row 含 secret、prompt injection、URL token 或大正文，When记录 health/event/error/Tool observation，Then只输出 ref/hash/type/count/bytes/redaction marker；数据内容标 untrusted，不能成为 system instruction。

### BEH-ITEM-28-009 — Backpressure / limits

Given slow consumer、超行/列/bytes 或 driver 持续产出，Then Runtime 依据 frozen limits cancel/truncate，返回明确 receipt/cursor/resource；内存不无界增长，不把 truncation 误报完整结果。

### BEH-ITEM-28-010 — Mock/conformance

Given scripted driver 的 normal/slow/cancel/drift/disconnect/partial mutation fixtures，When运行 production conformance 与 TestKit，Then public state/error/receipt一致；Mock 未注入 credential/network/database时 capability unavailable。

### BEH-ITEM-28-011 — Consumer / migration

Given Flyleaf 当前 Data adapter 要迁移，When在 App-owned driver 后接入 Prologue，Then Flyleaf 保留 Data schema/UI/connection experience，Prologue只拥有 exact registry/query/effect receipts；先用录制只读 fixture对比，再单链 cutover，禁止同时向旧/新数据库发 mutation。

### BEH-ITEM-28-012 — Capability truth / P1 unavailable

Given driver 为 undetermined、显式选择不可用或 P0 composition 未装模块，When resolve/query，Then effective 不伪填 ready，返回 structured unavailable/capability mismatch；只有显式 auto policy可另选且生成新 receipt。

## BEH-ITEM-28-013 — module-local core 等价迁移

四个已accepted纯Domain validator迁入`data-source/core/domain`后，所有正常、非法与边界输入结果必须与迁移前逐字等价；definition policy仍调用唯一definition core，旧flat owner、shim、重复decoder与core反向依赖为0。模块仍未装配且public unavailable，迁移不得产生I/O或状态变化。

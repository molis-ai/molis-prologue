# ITEM-05 Contract Product Function Behavior

Behavior version：`1.0.0-rc.1`。

| Behavior ID | 类别 | 场景 | 可观察结果 / oracle |
|---|---|---|---|
| BEH-ITEM-05-001 | Happy path | valid input→prepare→run→valid structured output | one Operation/Attempt；typed/result resource、exact refs、usage、validation lineage 同步可查 |
| BEH-ITEM-05-002 | Pre-dispatch deny | invalid input 或 validator/builder missing/mismatch | prepared Operation failed 或 prepare error；provider call count 0；safe issue only |
| BEH-ITEM-05-003 | Output deny | syntax/schema/semantic validation fails | Operation failed；invalid body only controlled resource evidence；no typed value |
| BEH-ITEM-05-004 | Cancel/timeout | builder、provider、validator、total deadline 超时/cancel | single terminal；pre-dispatch zero call；post-dispatch 按 ITEM-04 receipt cancelled/failed/reconcile |
| BEH-ITEM-05-005 | Idempotency | same function/input/key prepare/run repeated | same Operation join/replay；builder/provider call count 不增；异 input conflict |
| BEH-ITEM-05-006 | Crash/recovery | provider completed、result commit前 crash | durable provider/result receipt→local settle；otherwise reconciliation；never automatic request |
| BEH-ITEM-05-007 | Concurrency/version | Function/Contract/model update/delete while running | Operation uses frozen exact snapshots；new calls explicit new refs；never silent latest |
| BEH-ITEM-05-008 | Retry | terminal failed/cancelled explicit retry | old Operation immutable；new linked Operation；new Attempt only after new run；old evidence retained |
| BEH-ITEM-05-009 | Redaction | builder/validator throw contains input/output/secret | public error only attachment/exact refs、issue code/path、causeRef；body/stack absent |
| BEH-ITEM-05-010 | Mock parity | scripted builder/provider/validator/faults | same Operation/Event/Error/result lineage as production orchestration；no fake Host guarantees |
| BEH-ITEM-05-011 | Product/UI boundary | ITEM-27/30/four consumers compose AppData/product entities or draft/split/status views | App service passes typed input/refs only；view state lives in ITEM-27 typed AppData/view profile and restores from ITEM-04 snapshots；Function domain/commands remain product-neutral |
| BEH-ITEM-05-012 | Typed finite command | 同一 prepare/run/replay/retry 通过 direct method 与 schema-v1 command dispatch | command/direct fingerprint、receipt、state/error 相同；unknown action/version 零副作用；无 Agent/Shell/UI DTO |
| BEH-ITEM-05-013 | Fallback extension split（P1） | P0 retry携带fallback字段、P1 valid/stale/unauthorized confirmation、direct/schema-v2 command replay | P0 schema在写入前拒绝未知字段且不依赖CTR-ITEM-03-008；P1全量重验后只创建new Operation，stale/unauthorized dispatch=0；direct/command receipt相同 |
| BEH-ITEM-05-014 | Agent shared Session/Resource（P1） | 同一owner/session的Agent调用ProductFunction，跨owner/session伪造，Function/Agent并发完成与restart | success只有ITEM-04一个Operation/Attempt/Resource writer与source-first refs；Agent只消费handle/result；跨scope零Provider/写入；restart无duplicate Operation/Resource |

## 实现期 failure 与 handoff 行为

- durable definition commit 与 process attachment registration 分开；attachment failure 不删除 definition，只使其不可执行。
- pre-dispatch builder/validation failure 可本地终止；post-dispatch crash 只能由 ITEM-04 evidence settle/reconcile。
- terminal result、provider request、destroyed key 不可回滚；retry uses new Operation，validation failure保留 immutable evidence。
- 任何 callback serialization、Host/Tool access、product entity、silent latest 或第二 Operation/Event owner 触发 contract review。
- Handoff 缺 attachment restart、provider call-count、crash/replay、invalid-output leakage、consumer-shape、API diff 或 unresolved 非空时 reviewer 拒绝。

# ITEM-05 Contract Product Function Behavior

Behavior version：`1.0.0-rc.2`。

| Behavior ID | 类别 | 场景 | 可观察结果 / oracle |
|---|---|---|---|
| BEH-ITEM-05-001 | Happy path | valid input→prepare→run→valid structured output | one Operation/Attempt；typed/result resource、exact refs、usage、validation lineage 同步可查 |
| BEH-ITEM-05-002 | Pre-dispatch deny | malformed/unsupported Contract schema、bad local ref/limit，invalid instance input，或 validator/builder missing/mismatch | definition compiler 以 `CONTRACT_INVALID` + exactly one safe issue 在 hash/output/Admin I/O 前失败；其他 prepare deny 为 prepare error/failed Operation；provider call count 0 |
| BEH-ITEM-05-003 | Output deny | syntax/schema/semantic validation fails | Operation failed；invalid body only controlled resource evidence；no typed value |
| BEH-ITEM-05-004 | Cancel/timeout | builder、provider、validator、total deadline 超时/cancel | single terminal；pre-dispatch zero call；post-dispatch 按 ITEM-04 receipt cancelled/failed/reconcile |
| BEH-ITEM-05-005 | Idempotency | same function/input/key prepare/run repeated | same Operation join/replay；builder/provider call count 不增；异 input conflict |
| BEH-ITEM-05-006 | Crash/recovery | provider completed、result commit前 crash | durable provider/result receipt→local settle；otherwise reconciliation；never automatic request |
| BEH-ITEM-05-007 | Concurrency/version | 等价 schema 只改 object insertion order，concurrent compile/caller 在返回后修改原 input，或 Function/Contract/model update/delete while running | compile canonical JSON/fingerprints byte-identical 且返回值 detached deep-frozen；Operation uses frozen exact snapshots；new calls explicit new refs；never silent latest |
| BEH-ITEM-05-008 | Retry | terminal failed/cancelled explicit retry | old Operation immutable；new linked Operation；new Attempt only after new run；old evidence retained |
| BEH-ITEM-05-009 | Redaction | builder/validator throw contains input/output/secret | public error only attachment/exact refs、issue code/path、causeRef；body/stack absent |
| BEH-ITEM-05-010 | Mock parity | scripted builder/provider/validator/faults | same Operation/Event/Error/result lineage as production orchestration；no fake Host guarantees |
| BEH-ITEM-05-011 | Product/UI boundary | ITEM-27/30/four consumers compose AppData/product entities or draft/split/status views | App service passes typed input/refs only；view state lives in ITEM-27 typed AppData/view profile and restores from ITEM-04 snapshots；Function domain/commands remain product-neutral |
| BEH-ITEM-05-012 | Typed finite command | 同一 prepare/run/replay/retry 通过 direct method 与 schema-v1 command dispatch | command/direct fingerprint、receipt、state/error 相同；unknown action/version 零副作用；无 Agent/Shell/UI DTO |
| BEH-ITEM-05-013 | Fallback extension split（P1） | P0 retry携带fallback字段、P1 valid/stale/unauthorized confirmation、direct/schema-v2 command replay | P0 schema在写入前拒绝未知字段且不依赖CTR-ITEM-03-008；P1全量重验后只创建new Operation，stale/unauthorized dispatch=0；direct/command receipt相同 |
| BEH-ITEM-05-014 | Agent shared Session/Resource（P1） | 同一owner/session的Agent调用ProductFunction，跨owner/session伪造，Function/Agent并发完成与restart | success只有ITEM-04一个Operation/Attempt/Resource writer与source-first refs；Agent只消费handle/result；跨scope零Provider/写入；restart无duplicate Operation/Resource |

## Contract schema compilation matrix

- Happy path：对 closed dialect-1 definition 做一次纯同步 compile，返回 detached
  deep-frozen definition/schema、canonical JSON、metrics 与三个 domain-separated SHA-256。
- Hostile/boundary：outer shape、descriptor、hard/configured limit、unknown keyword、keyword
  consistency、local-ref missing/cycle 按 Contract 固定优先级只返回第一个 safe
  RFC 6901 path；无 schema fragment、caller value、stack 或 raw cause。
- Idempotency/concurrency：compiler 无 key、clock、random 或 mutable cache；same semantic input
  在任意并发和 object insertion order 下返回 byte-identical canonical/fingerprint。
  改变输入的 schema/limits/descriptor identity 必须改变对应 fingerprint。
- Cancel/timeout：compiler 不接受 `AbortSignal`，不 yield 且不启动外部操作；
  caller 只能在调用前取消。schema hard limits 是 bounded-work 安全门，不是 timeout。
- Crash/recovery：compiler 无 durable/process state 且失败时无部分输出；进程中止后
  以同一 accepted input 重跑即得同一结果，无 reconciliation/replay 状态。
- Security：compiler 只消费由 trusted application boundary 交付的 plain data graph；
  extension/IPC/Host 的 untrusted object 先 JSON-decode/copy。domain 不触碰 network、
  filesystem、secret、absolute path 或 executable callback。

## 实现期 failure 与 handoff 行为

- durable definition commit 与 process attachment registration 分开；attachment failure 不删除 definition，只使其不可执行。
- pre-dispatch builder/validation failure 可本地终止；post-dispatch crash 只能由 ITEM-04 evidence settle/reconcile。
- terminal result、provider request、destroyed key 不可回滚；retry uses new Operation，validation failure保留 immutable evidence。
- 任何 callback serialization、Host/Tool access、product entity、silent latest 或第二 Operation/Event owner 触发 contract review。
- Handoff 缺 attachment restart、provider call-count、crash/replay、invalid-output leakage、consumer-shape、API diff 或 unresolved 非空时 reviewer 拒绝。

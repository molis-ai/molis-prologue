# ITEM-07 Agent Start Input Behavior

## 1. Resolution state machine

```text
validating → freezing → committed
     │           └── CAS/ref/policy change → rejected
     └── invalid/deny/timeout/cancel → rejected
```

`rejected` 不发布 receipt，不创建 Agent Run/Turn，不发 Provider transport，不 prepare Tool。`committed` 是唯一可被 ITEM-08 消费的状态；相同 idempotency key + input fingerprint replay 同一 receipt，不重新读取 registry。

permission链路固定为：`committed AgentResolutionReceipt.ref`（composition locator）→ ITEM-12 published candidate → ITEM-08 root Run create/state-lineage同一CAS initial attach。receipt不携带candidate/current；publication不等于attach；attach前不存在verified current handoff。

Start/Continue public-shaped input 在进入该链路前必须先通过 CTR-ITEM-07-001 closed decode。唯一 result 是 `{status:"valid", value, inputFingerprint}` 或 `{status:"invalid", error}`；fingerprint 不进 command。error 由 `createAgentStartInputError` 生成 frozen POJO，不 throw。first-error 是全序，冻结在 `contract.md` §1.1.3：先 context 树 23 步（一律 `context_invalid` 与表内 field/limit），再 input；嵌套声明序与 `prompt`/`modelResolution`/`continuation` 的 `kind` → 未知键 → 缺变体字段见 §1.1.3.2–1.1.3.3。ExactRef 带 `owner` 且该对象已被访问时赢家是 `OWNER_MISMATCH`；list 已 overflow 则不访问 items。`expiresAt` 不得走 `new Date(raw).toISOString()`。schema 层拒绝 owner 覆盖和任何 permission-snapshot / composition / caller-hash 键；这不等于 current relation 已实现。canonical command 与 002 executor/policySource 之后，WO-003 纯 merge 先求出 effective set，再交给后继 freeze。WO-010 冻结 composition slot record（canonical absent = JSON `null`）。current attach/replace/read 仍由 ITEM-08 `agent-run` owner 负责，且尚未 implementation-ready。

## 2. Behavior matrix

| Behavior ID | 场景 | 必须可观察的 oracle |
|---|---|---|
| BEH-ITEM-07-001 | Runtime defaults + Character bindings + explicit narrower allowlist | 唯一 receipt；refs 稳定排序；effective set 等于逐层交集。WO-002 只证明 source-selection：requested 未装配则在 merge 前 `CAPABILITY_UNAVAILABLE`。WO-003 证明 replace/narrow 矩阵与排序后的 effective set，不证明 receipt |
| BEH-ITEM-07-002 | Character 模块关闭或未传 ref | executor 为 `{kind:"default"}`；durable Character create count=0。WO-002：无 `characterRef` 时 Character port 调用=0；有 ref 且模块关闭时 `CAPABILITY_UNAVAILABLE` 且 port 调用=0 |
| BEH-ITEM-07-003 | owner/snapshot/hash 键、非 exact ref、超限列表、非法 budget；以及后继 live session/run 不匹配 | schema 切片（WO-001）：按 `contract.md` §1.1.2–1.1.3 发射 `AGENT_INPUT_INVALID/OWNER_MISMATCH/BUDGET_INVALID/LIST_LIMIT_EXCEEDED` 与闭集 `reasonCode`；Store/Host/Provider/Tool/Run count=0；error 无 prompt 正文。`SESSION_REF_STALE/RUN_REF_STALE` 仅在后继 WO 注入 Session/Run snapshot 后发射 |
| BEH-ITEM-07-004 | input/Character allow 试图扩大 Host、Runtime 或 parent ceiling | `POLICY_ESCALATION_DENIED`；explanation 指向拒绝层；被拒 capability dispatch=0。WO-003：`safeContext.layer`+`capability` 指向扩张层；Runtime 默认超 ceiling 只 clip；policy absent 不发明 profile |
| BEH-ITEM-07-005 | intent args/input/ref/expiry/owner/run 任一变化 | 对应稳定 `INTENT_*` error；Skill/Tool verifier 后续调用=0。WO-005：hash 用 house canonical JSON；无 `expectedRunRef` 不发 `INTENT_RUN_MISMATCH`；到期当下不可用；无 Date |
| BEH-ITEM-07-006 | resolver read/freeze/policy timeout 或 cancel | resolution 进入 rejected；临时 snapshots 不可查询；Run create=0。WO-002 port 切片：预中止或 port timeout/cancelled → `RESOLUTION_TIMEOUT`，后续 port 调用=0；不证明 freeze journal |
| BEH-ITEM-07-007 | start/continue 相同 key+fingerprint 重复；同 key 不同输入 | 前者原 receipt/turn receipt；后者 `IDEMPOTENCY_CONFLICT`；无重复 freeze。WO-004：bundle-first get；同 fingerprint 则 freeze/Clock/commit Δ=0 |
| BEH-ITEM-07-008 | receipt committed 后、candidate publication或Run create前 crash | restart 读取同一committed composition locator；registry read/freeze count 不增加；未发布则ITEM-12只按该locator继续issue，已发布则复用同candidate；ITEM-08才可继续创建并attach Run。WO-004：persist 后 response-loss 不自动第二 commit；显式同 input retry 从 row 恢复 |
| BEH-ITEM-07-009 | freeze 中 Character/Tool/Skill/MCP 更新/删除 | 要么一个完整 revision set committed，要么 `REF_STALE`；receipt 中不存在混合 snapshot epoch。WO-004：按 kind 分次 06-005；空 list 跳过；跨 kind 不合成一个 bundle |
| BEH-ITEM-07-010 | continue 请求 plan→build、预算增加、新 root/profile/Character 或 ceiling 外 capability | 无 `modeTransitionReceiptRef` own-key 时 `MODE_TRANSITION_REQUIRED`；其他为 `OVERRIDE_NOT_ALLOWED`；本切片不写 Run/turn receipt，baseline 不变。WO-006：ITEM-09 未消费/匹配 plan 不在本页校验 |
| BEH-ITEM-07-011 | prompt、Character prompt、MCP auth、path/args 参与解析 | receipt/event/error 只有 ref/hash/size/reason；敏感正文匹配扫描数=0 |
| BEH-ITEM-07-012 | 同 fixture 在 production pure resolver 与 Mock | receipt fingerprint、effective refs、error code/reason/order byte-equivalent；Host capability 必须显式注入 |
| BEH-ITEM-07-013 | Start 未指定 refinement，或显式指定 `on/off` | 缺省为 `on` 且冻结 `standard` strategy exact ref/fingerprint；`off` 仅使 ITEM-08 的同 Run verification 不调度，其他安全门不变 |
| BEH-ITEM-07-014 | Character/Start/spawn 指定 model effort、sandbox、permission 或 strategy，而 parent/Host/Policy 不支持或更窄 | 不支持值返回稳定 error 且 Run/model dispatch=0；可收窄的值生成唯一 effective profile，receipt 可说明每个排除层 |
| BEH-ITEM-07-015 | ITEM-12解析permission composition | 只exact-get committed `AgentResolutionReceipt.ref` 的七键 slot record；键永不省略；Runtime 为 `runtime-permission-source` ExactRef；Character/Start/parent/Skill 本切片均为 JSON `null`（不是 `"absent"`、不是缺键、Skill 不是 `[]`）；inline object/caller digest/latest lookup次数为0 |
| BEH-ITEM-07-016 | resolution committed、ITEM-12 candidate published、root Run initial attach | receipt 中 `permissionSnapshotRef`/`executionPermissionSnapshotRef`/任何 permission-snapshot ref 字段数=0；ITEM-12 candidate身份数=1；ITEM-08在root Run create/state-lineage同一owner CAS中attach后current数=1；publication后attach前crash时current/handoff均为0。本 Item 不实现 attach |
| BEH-ITEM-07-017 | default 或 Character executor、root parent、Skill refs、caller hash | 本切片 Character/Skill/Start 仍 `null`（executor.character 与 receipt `skillRefs` 都不自动变成 island）；root `parent` 必须 `Object.is(null)`；非 `null` parent / `"absent"` / 省略键 / extra snapshot 键 → `RESOLUTION_RECEIPT_INVALID`；caller composition/candidate/hash/digest 全部拒绝且本切片不 publish snapshot、不 create Run、不 attach |
| BEH-ITEM-07-018 | M3 Start source `prepare` | 合法 Start → 闭集 bootstrap 且 `startAgentRunV1`/Model/Tool/Effect/Host=0；同 key 同 fingerprint replay 同 `receipt.ref`/`bootstrapDigest`；异 input `IDEMPOTENCY_CONFLICT` 且无 bootstrap；004 rejected 不签发 bootstrap；error/bootstrap 无 prompt 正文 |

`WO-ITEM-07-009-A` 已验收：闭集四键算出 `profileFingerprint`。`on` 编码 `strategy="standard"`，`off` 省略该键。不含 permission snapshot。不得把 009 整页标 ready。

`WO-ITEM-07-009-B` 已验收：Character→Start→Runtime merge 后再 009-A。Start 盖 Character，Runtime 补洞。不 clip。不得把 009 整页标 ready。

`WO-ITEM-07-009-C` 已验收：parent/host/policy **deny** 求交。不 clip。不查 registry。不得把 009 整页标 ready。

`WO-ITEM-07-009-D` 已验收：merge 后再 deny。不 clip。不得把 009 整页标 ready。

`WO-ITEM-07-009-E` 已验收：`chosenLayer=runtime|default` 时 refinement clip 成 off。start/character 仍走 009-C deny。不得把 009 整页标 ready。

`WO-ITEM-07-009-F` 已验收：Application 把 009-B→009-E 收成 receipt 片段。`on` 写 `strategy:"standard"`，`off` 省略。不查 live registry。不得把 009 整页标 ready。

`WO-ITEM-07-010-COMP` 已验收 Domain 两键 composition locator：`schemaVersion=1` + `compositionRef` kind=`agent-resolution-receipt`。fixture `FX-ITEM-07-014`。

`WO-ITEM-07-010` 冻结七键 slot DTO、canonical absent=`null`、Runtime singleton mint、durable `permissionComposition` 与 get-by-`compositionRef`。Character/Start/Skill 本切片 explicit `null`，使 12 可对空 island 消费而不等待 18/20 CRUD；以后填充同名字段，不改 locator kind。不是 12 `issue`，不是 08 attach。不得把 12-009 / 08-011 / 10-002 整页标 ready。fixture `FX-ITEM-07-015`。

## 3. Failure, concurrency and recovery rules

- Resolution 不执行外部副作用，失败补偿仅为丢弃未提交 freeze transaction；不得创建“部分可用”receipt。ITEM-12已发布但ITEM-08尚未attach的candidate只是unattached historical content，不由ITEM-07删除、设current或补偿。
- CAS 可在同一 command 内按相同 validated input 最多自动重试一次；第二次变化返回 `REF_STALE`，禁止无界追 latest。
- cancel 与 commit 竞态由 receipt journal CAS 决定：commit 胜则返回 committed receipt；cancel 胜则 rejected。两者不能都成功。
- Continue 只能在 ITEM-08 证明 Run 可继续且无 active Turn lease时 commit；竞争 continue 只有一个得到新 Turn resolution，失败者收到 revision conflict。已冻结 execution profile/refinement 不因 Character 或 Runtime defaults 后续变更而重解析。
- restart 不恢复 executable attachment 或 one-shot approval；composition locator只从committed ITEM-07 receipt恢复，root current只从ITEM-08 exact Run owner恢复。下游必须重新验证attachment availability，Exit Plan receipt由ITEM-09/10原子消费。

## 4. Contract-review triggers

出现以下任一实现需要时必须停止：public owner字段、underscore canonical kind、silent latest、第二merge precedence、continue capability扩张、默认refinement/effort/sandbox/permission放宽、receipt含正文/secret、receipt重新携带permission candidate/current、caller提交composition/candidate hash或ref、ITEM-07/12写root current、在committed前调用Provider/Tool。不得通过新增“内部兼容分支”绕过review。

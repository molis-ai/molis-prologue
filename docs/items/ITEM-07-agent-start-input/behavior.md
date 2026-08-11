# ITEM-07 Agent Start Input Behavior

## 1. Resolution state machine

```text
validating → freezing → committed
     │           └── CAS/ref/policy change → rejected
     └── invalid/deny/timeout/cancel → rejected
```

`rejected` 不发布 receipt，不创建 Agent Run/Turn，不发 Provider transport，不 prepare Tool。`committed` 是唯一可被 ITEM-08 消费的状态；相同 idempotency key + input fingerprint replay 同一 receipt，不重新读取 registry。

## 2. Behavior matrix

| Behavior ID | 场景 | 必须可观察的 oracle |
|---|---|---|
| BEH-ITEM-07-001 | Runtime defaults + Character bindings + explicit narrower allowlist | 唯一 receipt；refs 稳定排序；effective set 等于逐层交集 |
| BEH-ITEM-07-002 | Character 模块关闭或未传 ref | executor 为 `{kind:"default"}`；durable Character create count=0 |
| BEH-ITEM-07-003 | owner/session/run 不匹配、非 exact ref、超限列表、非法 budget | `AGENT_INPUT_INVALID/OWNER_MISMATCH/...`；Operation/Run/Provider/Tool count 全为 0 |
| BEH-ITEM-07-004 | input/Character allow 试图扩大 Host、Runtime 或 parent ceiling | `POLICY_ESCALATION_DENIED`；explanation 指向拒绝层；被拒 capability dispatch=0 |
| BEH-ITEM-07-005 | intent args/input/ref/expiry/owner/run 任一变化 | 对应稳定 `INTENT_*` error；Skill/Tool verifier 后续调用=0 |
| BEH-ITEM-07-006 | resolver read/freeze/policy timeout 或 cancel | resolution 进入 rejected；临时 snapshots 不可查询；Run create=0 |
| BEH-ITEM-07-007 | start/continue 相同 key+fingerprint 重复；同 key 不同输入 | 前者原 receipt/turn receipt；后者 `IDEMPOTENCY_CONFLICT`；无重复 freeze |
| BEH-ITEM-07-008 | receipt committed 后、Run create 前 crash | restart 读取 committed receipt；registry read/freeze count 不增加；ITEM-08 可继续创建 Run |
| BEH-ITEM-07-009 | freeze 中 Character/Tool/Skill/MCP 更新/删除 | 要么一个完整 revision set committed，要么 `REF_STALE`；receipt 中不存在混合 snapshot epoch |
| BEH-ITEM-07-010 | continue 请求 plan→build、预算增加、新 root/profile/Character 或 ceiling 外 capability | 无 matching mode receipt 时 `MODE_TRANSITION_REQUIRED`；其他为 `OVERRIDE_NOT_ALLOWED`；Run baseline 不变 |
| BEH-ITEM-07-011 | prompt、Character prompt、MCP auth、path/args 参与解析 | receipt/event/error 只有 ref/hash/size/reason；敏感正文匹配扫描数=0 |
| BEH-ITEM-07-012 | 同 fixture 在 production pure resolver 与 Mock | receipt fingerprint、effective refs、error code/reason/order byte-equivalent；Host capability 必须显式注入 |
| BEH-ITEM-07-013 | Start 未指定 refinement，或显式指定 `on/off` | 缺省为 `on` 且冻结 `standard` strategy exact ref/fingerprint；`off` 仅使 ITEM-08 的同 Run verification 不调度，其他安全门不变 |
| BEH-ITEM-07-014 | Character/Start/spawn 指定 model effort、sandbox、permission 或 strategy，而 parent/Host/Policy 不支持或更窄 | 不支持值返回稳定 error 且 Run/model dispatch=0；可收窄的值生成唯一 effective profile，receipt 可说明每个排除层 |

## 3. Failure, concurrency and recovery rules

- Resolution 不执行外部副作用，失败补偿仅为丢弃未提交 freeze transaction；不得创建“部分可用”receipt。
- CAS 可在同一 command 内按相同 validated input 最多自动重试一次；第二次变化返回 `REF_STALE`，禁止无界追 latest。
- cancel 与 commit 竞态由 receipt journal CAS 决定：commit 胜则返回 committed receipt；cancel 胜则 rejected。两者不能都成功。
- Continue 只能在 ITEM-08 证明 Run 可继续且无 active Turn lease时 commit；竞争 continue 只有一个得到新 Turn resolution，失败者收到 revision conflict。已冻结 execution profile/refinement 不因 Character 或 Runtime defaults 后续变更而重解析。
- restart 不恢复 executable attachment 或 one-shot approval；下游必须重新验证 attachment availability，Exit Plan receipt 由 ITEM-09/10 原子消费。

## 4. Contract-review triggers

出现以下任一实现需要时必须停止：public owner 字段、underscore canonical kind、silent latest、第二 merge precedence、continue capability 扩张、默认 refinement/effort/sandbox/permission 放宽、receipt 含正文/secret、在 committed 前调用 Provider/Tool。不得通过新增“内部兼容分支”绕过 review。

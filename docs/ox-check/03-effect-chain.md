# 03 · 链路C：统一副作用链 prepare → policy/approval → execute → receipt/reconcile

| 字段 | 内容 |
|---|---|
| 复验日期 | 2026-08-22 |
| 对象 | `agent/domain/effect.ts` 状态机、`agent/application/persist-effect*`、`tool/application/tool-broker.ts`、`policy/application/policy-evaluator.ts`、hooks/mcp 域合同 |
| 结论 | 领域状态机与持久化服务层完整且单一（无第二套执行语义的既成事实）；但 **runtime 级总装（fence 后真正调 attachment execute）尚未实现**，Tool 是当前唯一全程接通的路径；存在一个结构性缺口（builtin invoke 无 SDK 侧 fence 强制） |

## 1. 链的骨架：Effect 状态机

- 状态与边：`EffectStateV1`（prepared → awaiting-approval → authorized → dispatching → succeeded/failed/denied/cancelled/reconciliation-required），边表 `EFFECT_EDGES`（[effect.ts:187-237](../../packages/sdk/src/agent/domain/effect.ts#L187-L237)）；命令应用 `applyEffectCommand`，入口 `proposeEffectTransitionV1`。
- 实现种类闭集七类：tool / mcp-tool / hook / artifact-driver / data-source-driver / command / script（effect.ts:12-19）——四类副作用共用同一 Effect 记录，合同要求的「不建立第二套执行语义」在数据层成立。
- 两阶段幂等基础：`kernel/effect-identity.ts`（request fingerprint / canonical input hash / identity fingerprint）。

## 2. 各阶段的持久化服务（application，全部走状态机 + AtomicStore CAS）

| 阶段 | 服务 |
|---|---|
| prepare 落库 | persist-effect.ts `persistPreparedEffectV1` |
| policy 授权 | persist-effect-authorize.ts `persistPreparedEffectAuthorizeByPolicyV1` |
| 审批开单/响应 | persist-pending.ts / persist-pending-respond.ts（pending 与 effect 联动：open-effect-approval → allow=authorize-by-approval / deny / expire / cancel） |
| begin-dispatch | persist-effect-begin-dispatch.ts（写 dispatch fence，进入 dispatching） |
| settle | persist-effect-settle.ts（**只校验并记录调用方传入的 receipt ref，不铸造 receipt**；重放幂等靠 sameReceipt 比对） |
| reconcile | persist-effect-reconcile.ts / reconcile-settle.ts / keep-reconciliation.ts |
| 终态取消/拒绝 | persist-effect-terminal.ts |
| 恢复 | classify-effect-startup.ts / recover-effect-startup.ts / get-effect-recovery-view.ts |

完整链调用序列示例：test/item-10/p0/persist-effect-begin-dispatch.test.ts:89-210。

## 3. 三条接入路径的现状

| 路径 | 现状 |
|---|---|
| **Tool** | ✅ 唯一全程接通。`tool-broker.ts` prepare（validate→hash→evaluateInvoke→deny/ask-approval/authorize-by-policy，全经 `proposeEffect` 写 Effect）→ confirm → cancel；执行段状态机 tool-call-execute.ts（authorized→dispatching→observing→terminal，unknown→reconciliation-required） |
| **Hook** | ⛔ 无执行体，只有域合同（hook-handler / receipt-core 校验器，receipt 状态含 reconciliation_required）。合同规定 PreToolUse 顺序 schema → Hook chain → ITEM-12 policy → ITEM-10 approval/Effect |
| **MCP tool** | ⛔ 无 transport invoke，只有域类型。合同规定只有 Tool broker 可 dispatch MCP Tool（implementation kind=`mcp-tool` 已在闭集） |

runtime 级总装（ITEM-13 process/script 端口、ITEM-14 broker execute、ITEM-21 transport invoke）均为合同就绪、执行体未实现——这是「已实现部分」的边界，不是 BUG，但意味着**今天不存在任何能真正产生外部副作用的完整链路**。

## 4. Policy 求交与 Sandbox

- 唯一纯求交点：[policy-evaluator.ts:191](../../packages/sdk/src/policy/application/policy-evaluator.ts#L191) `evaluatePolicy`。winner 顺序 hard-deny → deny → ask → allow；无匹配默认 deny；`approvalPolicy:"never"` 把 ask 折叠为 deny。硬拒绝语料 `policy/domain/hard-deny.ts` 以 hard rule 身份进入同一 winner 选择。
- Sandbox 是独立轴：dispatch 时经 `HostSandboxPort.assert` + sandbox lease 在同一 native executor 临界区内复验 receipt/fence/lease（防 TOCTOU，ITEM-12 合同要求）。JS 策略只收紧、OS 强制在 Host，与 architecture.md 一致。
- PolicyReceipt 签发：policy-receipt-service.ts `issue` → Host authority（Rust policy_receipt.rs 表）。

## 5. 发现的问题

| ID | 级别 | 发现 | 证据 |
|---|---|---|---|
| F-11 | P2 | **结构性缺口**：builtin 工具 `invoke` 直连 `FileReadPort`，SDK 内无任何机制强制「只有 fence 后才能调 invoke」——该强制按合同属于尚未实现的 runtime 总装层。当前靠只开放 `safe_read` 类 builtin 兜底；一旦未来写入类 builtin 落地而总装层未跟上，即出现绕链执行面 | [read-file.ts:88-93](../../packages/sdk/src/tool/adapters/builtin/read-file.ts#L88-L93)：`invoke` 直接 `files.readText(parsed)` |
| — | P3 | receipt 生成不在 SDK 单点：SDK 从不铸造 `effect-receipt`，settle 只做校验记录；policy-receipt/fence 铸造权威都在 Rust Host。单点保证实际是「Effect 记录上 terminal receipt 只能经状态机写入」，语义可接受但与「receipt 单一铸造点」的直觉不同，值得在 contract 中显式写明 | persist-effect-settle.ts:173-201 |
| — | P3 | 错误码按 bounded context 分族（HitlDomainErrorCodeV1 / PersistEffect*ErrorCodeV1 / TOOL_* / FENCE_* / POLICY_RECEIPT_* / MCP_* / HOOK_*），风格统一（frozen `{code}`）但枚举各自为政；Host/Runtime 层另有 kernel/runtime-error.ts 统一表。跨层映射目前靠各 persist 服务显式翻译 | 各域 errors 文件 |

## 6. 测试覆盖

- Effect/HITL/fence：test/item-10/p0/（persist-effect*、persist-pending*、dispatch-fence-*、recover-effect-startup 等）
- Policy/sandbox：test/item-12/p0/；Tool：test/item-14/p0/；Hooks：test/item-15/p0/；MCP：test/item-21/p0/；UI-control 挂链：test/item-31/p0/action-receipt-effect.test.ts
- 测试组合器：testing/mock-hitl-kit.ts、mock-effect-ledger.ts（把各阶段服务绑到同一 store）

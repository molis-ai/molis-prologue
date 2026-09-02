# WO-ITEM-07-009 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-07` / `ACT-ITEM-07-009` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M5` |

## 当前结论

**不可开始开发。** 不得标 `ready/ready`。`WO-ITEM-18-001-E` 已验收 preset 三字面，**不解** 本页。本页仍是 refinement + Character execution profile → frozen receipt，不是再切一个 classify。

| ID | 事实 | 状态 |
|---|---|---|
| `BLOCK-07-009-01` | `ModelReasoningEffort` 闭集与非法码的 owner 是 ITEM-03，本页不得复制 | **closed**（`WO-ITEM-03-010-B` `done/accepted`：`classifyModelReasoningEffortV1`。本页只 import，不复制 union） |
| `BLOCK-07-009-02` | `SandboxMode` / posture ceiling 的 owner 是 ITEM-12，本页不得复制 | **closed**（`WO-ITEM-12-001-A` `done/accepted`：`classifySandboxModeV1`。posture→ceiling 已在 12-003。本页只 import，不复制 union） |
| `BLOCK-07-009-03` | profile fingerprint 算法未写死；禁止发明 digest | **公式半边已关**（[`WO-ITEM-07-009-A`](./WO-ITEM-07-009-A.md) `done/accepted`）。**merge 半边已关**（[`WO-ITEM-07-009-B`](./WO-ITEM-07-009-B.md)）。**deny 求交半边已关**（[`WO-ITEM-07-009-C`](./WO-ITEM-07-009-C.md)）。**clip 半边已关**（[`WO-ITEM-07-009-E`](./WO-ITEM-07-009-E.md)）。**receipt 名投影半边已关**（[`WO-ITEM-07-009-F`](./WO-ITEM-07-009-F.md) `done/accepted`）。**非 live ref 绑定半边已关**（[`WO-ITEM-07-009-G`](./WO-ITEM-07-009-G.md) `done/accepted`）。**live-registry Port 半边已关**（[`WO-ITEM-07-009-H`](./WO-ITEM-07-009-H.md) `done/accepted`）。createRuntime 接线仍开 |
| `BLOCK-07-009-04` | 18-E 只证明 `{ preset }`，不解 effort/sandbox/merge/receipt | **closed**（消费方，不是本页开工条件） |
| `BLOCK-07-009-05` | createRuntime 接线仍不是闭集 I/O | **open**。见 §2.1。不得发明 Runtime 字段 / factory dep / current strategy registry getter |
| `BLOCK-07-009-06` | effort/sandbox 全序仍不是闭集 I/O | **open**。见 §2.2。不得发明 rank / `min()` / classify 微 WO |

精确后继：`BLOCK-07-009-01/02` 已关。独立切片 [`WO-ITEM-07-009-A`](./WO-ITEM-07-009-A.md) / [`009-B`](./WO-ITEM-07-009-B.md) / [`009-C`](./WO-ITEM-07-009-C.md) / [`009-D`](./WO-ITEM-07-009-D.md) / [`009-E`](./WO-ITEM-07-009-E.md) / [`009-F`](./WO-ITEM-07-009-F.md) 已验收。[`009-G`](./WO-ITEM-07-009-G.md) 已验收。[`009-H`](./WO-ITEM-07-009-H.md) 已验收。effort/sandbox 全序 / createRuntime 接线仍开，且**现在仍写不成闭集 I/O**。**本页仍 `incomplete/blocked`，不得标 ready。** 不得把 07-009 / 18-001 / 10-002 / 08-004 / 12-005 / 03-012 标 ready。不得冻 001-K / 007-L / 004-AO / 010-H / 012-G。不得占用 `FX-ITEM-07-005`。

### 2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 产品之后；不冻）

03-010 leftover `structuredOutput.finalize` 已交付。本轮再核 createRuntime 接线 / effort-sandbox 全序：

- wrapping leftover-pin finalize 当 createRuntime 接线 **过薄**。`Runtime` / `createRuntimeFactory` 仍无 strategy 键。
- wrapping leftover-pin 009-H Port 再当产品 **过薄**。
- wrapping leftover-pin 当 effort/sandbox 全序 **过薄**。不得发明 rank / `min()`。
- **KEEP_BLOCKED。** 不得把 07-009 / 18-001 / 03-010 整页标 ready。不得占用 `FX-ITEM-07-005`。

### leftover remaining unique（2026-08-24；KEEP_BLOCKED）

本 leftover remaining unique 仍是 createRuntime 接线 / effort-sandbox 全序。009-A～H 已关。本轮再核独立可观察半边：字母 leftover 已 ready/done；08-008 leftover remaining unique `journal.append` 已关；03-010 leftover remaining unique finalize 已关。对照 `03-012-S`：只有「独立可观察半边 + 外国 blocker 可诚实标 out of scope」才能冻。本 leftover 不是那种半边。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| wrapping leftover-pin 009-H Port 当 `createRuntime` / `Runtime` 字段 | **过薄，不冻** | wrapping leftover-pins as factory / `runtime.agents`。`createRuntime` publishReady 仍恰好 `identity, hostCapabilities, capabilityTruth, clockBaseline, readyAt`。`Runtime` 无 strategy 键。`createRuntimeFactory` 闭集不含 strategy。`WO-ITEM-01-015` 仍 `ready/blocked`；`015-E` 只关九槽表，不是 current snapshot。Port.resolve 需要 `runRef`；startup 无 Run。失败码（startup throw / Start reject / `REFINEMENT_STRATEGY_UNAVAILABLE`）无已验收公式 |
| wrapping leftover-pin 009-H / 009-F 当 `resolveStartInputV1` | **过薄，不冻** | 009-H 已是 Port 产品；009-F 已投影 fragment。CTR-008 receipt 明文无 `model/strategy/sandbox`。Start 无 `runRef` |
| wrapping leftover-pin 当 effort/sandbox 全序 / `min()` | **不能冻** | ITEM-03 / ITEM-12 无 accepted `rank(effort)` / `rank(sandboxMode)`。009-C/E 已写死不发明全序。再拆 classify 微 WO |
| wrapping leftover-pin 当 public facade / typed `T` | **不能冻** | 禁止 wrapping leftover-pins as public barrels / typed `T` |

**KEEP_BLOCKED。** 本 leftover 没有产品 allowlist、没有新 CTR/FX。页首保持 `incomplete/blocked`。不得把 07-009 整页标 ready。不得占用 `FX-ITEM-07-005`。禁止 `009-I`。不得把 05-012 / 03-019 / 04-011 整页标 ready。

### 2026-08-24 M3 leftover-check（13-008-A / 14-008 leftover unique 冻结之后；不冻）

本 leftover remaining unique 仍是 createRuntime 接线 / effort-sandbox 全序。009-A～H 已关。对照 `03-012-S`：外国 01-015 current registry、02 Runtime/factory 挂载、03 effort 全序、12 sandboxMode 全序仍开，本页不得发明 seam。wrapping 009-H Port / 009-F fragment 当 `createRuntime` / `Runtime` / public facade / typed `T` **过薄**。**KEEP_BLOCKED。** 页首保持 `incomplete/blocked`。禁止 `009-I`。不得占用 `FX-ITEM-07-005`。

## 1. 功能与目标

Resolve refinement and Character execution profile inputs into the same frozen Agent execution receipt used by the Run.

> 这是候选描述，不代表 Contract 已冻结。009-A～H 已把 fingerprint / merge / deny / clip / receipt 名 / 非 live ref / live-registry Port 收成可观察切片。整页剩余 leftover 是 createRuntime 接线与 effort/sandbox 全序；二者都还缺外国 owner 事实，不能当下一刀 ready 切片。

## 2. 必要背景与系统边界

ITEM-07 独占 `packages/sdk/src/agent/**` 与 `packages/sdk/test/item-07/**`。composition 是装配根，可实现 07 Port；Application 不得 import `composition/`。`createRuntime` 与 `Runtime` 类型的唯一 owner 是 ITEM-02（`WO-ITEM-02-007` / `WO-ITEM-02-006-A`）。strategy registry / standard preset 的整页 owner 是 `WO-ITEM-01-015`（页首仍 `ready/blocked`）。effort 字面 owner 是 ITEM-03；sandbox 字面 owner 是 ITEM-12。

本页只消费已验收字面与 Port，不复制 classify，不发明 digest / origin / path / Host execute / previewDigest。

### 2.1 createRuntime 接线：现有事实 vs 缺口

已验收、可引用的事实：

| 事实 | owner | 本 leftover 能用到哪 |
|---|---|---|
| `createStrategyResolutionPortV1({registry, capabilityTruth})` | 009-H | 调用方已能在测试里组装 Port |
| `resolveExecutionProfileRegistryV1` | 009-H | 已要求调用方注入 `resolveStrategies` + `runtimeInstanceId` + `runRef` |
| `createStrategyRegistryV1(descriptors)` | 015-A | 只插入调用方给的 descriptor；不是 current snapshot |
| `resolveStrategiesV1` | 015-B | Port adapter 已消费；不接线 `createRuntime` |
| `createRuntime` publishReady 键 | 02-007 | 恰好 `identity, hostCapabilities, capabilityTruth, clockBaseline, readyAt` |
| `Runtime` 字段 | 02-006-A | 恰好 `identity, state, hostCapabilities, capabilityTruth, shutdown` |
| `createRuntimeFactory` 依赖键 | 02-007 | 闭集 15 项，不含 strategy |

仍缺、本页不得发明的 seam：

1. **没有** `getCurrentStrategyRegistrySnapshot` 或任何 createRuntime 拥有的 current 九行 registry。`composition/` 里搜不到该 getter。`WO-ITEM-01-015` 整页仍 `ready/blocked`，`standard-preset.ts` 也不是已验收 current source。
2. **`Runtime` 没有** strategy Port / registry 字段。给 Runtime 加键会改 ITEM-02 已冻 surface。
3. **`createRuntimeFactory` 没有** strategy 依赖键。加键会改 02-007 已冻 factory。
4. **Port.resolve 需要 `runRef`**。`createRuntime` 启动链没有 Run；把 Port 挂到 startup 仍不知道何时、用哪条 run 去 resolve。
5. 接线失败码（registry invalid 时是 startup throw、Start reject，还是 `REFINEMENT_STRATEGY_UNAVAILABLE`）没有已验收公式。

因此「createRuntime 接线」现在不是闭集 I/O。下一刀若写成 `createRuntime → createStrategyResolutionPortV1 → Runtime.xxx`，就是发明 seam。保持 blocked。

### 2.2 effort/sandbox 全序：现有事实 vs 缺口

已验收、可引用的事实：

| 事实 | owner | 本 leftover 能用到哪 |
|---|---|---|
| effort 字面 `minimal\|low\|medium\|high\|xhigh` | 03-010-B | 只分类；未知 → `MODEL_INPUT_INVALID` |
| sandbox 字面 `read_only\|workspace_write\|danger_full_access` | 12-001-A | 只分类；未知 → `POLICY_INPUT_INVALID` |
| posture → sandbox 名投影 | 12-003 | `strict/auto/dangerous` 映射，不是 clip rank |
| 009-C deny | 本页已关 | 天花板 own-key 存在且 ≠ profile：effort → `MODEL_REASONING_EFFORT_UNSUPPORTED`；sandbox/preset → `POLICY_ESCALATION_DENIED` |
| 009-E clip | 本页已关 | 只 clip `refinement` `on→off`；preset/effort/sandboxMode 仍只 deny |

Contract §4「后三层只能收紧」和 BEH-014「可收窄的值生成唯一 effective profile」是约束，不是 rank 表。ITEM-03 / ITEM-12 都没有 accepted `rank(effort)` / `rank(sandboxMode)`。009-C / 009-E 已写死：不发明全序，没有 `min()`。

因此「effort/sandbox 全序」现在不是闭集 I/O。下一刀若写成 07-owned rank / classify / `min()`，就是再拆单函数微 WO，且越权 ITEM-03/12。保持 blocked。

## 3. 架构位置与调用链

已验收链（不得改公式）：

```text
resolveExecutionProfileRegistryV1
→ 009-F（009-B merge → 009-E clip → 名投影）
→ Port.resolve（composition: resolveStrategiesV1）
→ 009-G bind
```

未闭合、禁止本页补猜的链：

```text
createRuntime
→ ??? current strategy registry
→ ??? attach Port onto Runtime
→ later Start / Run 取 Port

runtime/default clip
→ ??? owner rank(effort)
→ ??? owner rank(sandboxMode)
→ min(profile, ceiling)
```

`???` 处没有已验收符号。不得在本页画出新函数名、新 Runtime 字段或新 Host command。

## 4. 技术逻辑

本 leftover **没有** 可实现控制顺序。允许改的只有本页 blocker 文字。产品 allowlist 为空。

禁止：

- 把 07-009 / 01-015 / 03-010 / 03-012 / 12-005 整页标 ready
- 发明 digest / origin / path / Host execute / previewDigest
- 发明 Character enable/disable/tombstone 孪生 command
- 发明 008 航海词孪生
- 再拆 `rankEffort` / `rankSandbox` / `classify*` 微 WO
- 占用 `FX-ITEM-07-005` / `FX-ITEM-05-015` / `FX-ITEM-03-022` / `FX-ITEM-12-003` / `FX-ITEM-10-002`
- 改 ITEM-10 正在实现的文件、`scripts/check-docs.mjs`、`docs/wyj-verify/`、roadmap

解锁条件（外国 owner，不是本页可写 I/O）：

1. ITEM-01 给出 createRuntime 可消费的 **current** strategy registry snapshot（015 整页或其后继，不是再发明 getter 名）。
2. ITEM-02 给出 Runtime / factory 上**已冻**的 Port 挂载点，且说明与 `runRef` 的时序。
3. ITEM-03 给出 effort 全序或书面裁定「只允许 equal/deny，永不 clip」。
4. ITEM-12 给出 sandboxMode 全序或同样的 equal/deny 裁定。

四项齐之前，本页不得进入 `ready`。

## 5. Contract

CTR-ITEM-07-006 整页仍开。009-A～H 的 CTR-011～018 保持已验收切片，不在本 leftover 扩键。

本 leftover 没有新 Surface、没有新输入输出、没有新稳定错误、没有新 fixture。`FX-ITEM-07-005` 仍禁止占用。

**版本：** `1`。createRuntime 接线 / effort/sandbox 全序 / 009 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `Date`。不发明 digest。不签发 lease。permission composition / current-ref 仍归 010，本 leftover 不解。

N/A：并发 / 崩溃恢复 / 产品回滚。当前失败恢复是「不开始产品实现」。

## 7. 验收

本 leftover 没有可跑产品命令。唯一验收是：页首保持 `incomplete/blocked`；§2.1 / §2.2 列出的缺口未被本页用新 seam 填上。

不得运行并声称「createRuntime 已接线」或「effort/sandbox 已可 clip」。

## 8. 失败与恢复

- 当前状态下任何产品写入都属于越界。
- 若已有试验代码，只能作为设计输入，不能用它反向替代 Contract 或验收标准。
- 需要 createRuntime 接线 / effort-sandbox 全序 / Host execute，或把 07-009 / 01-015 / 03-012 / 12-005 标 ready 时停止 `contract_review`。
- 设计完成后将本页更新为 `设计状态=ready`；前置完成后再将执行状态更新为 `ready`。现在两者都不成立。

## 9. 开工顺序

1. 本页保持 `incomplete/blocked`。不要为 leftover 再开 009-I classify / rank 微 WO。
2. 外国 owner 先关 §4 四项中能独立交付的那一项（015 current registry、02 Runtime 挂载、03 effort 裁定、12 sandbox 裁定）。
3. 主链缓冲不要指望本页。Host-execute / 12-005 lease 的外国 owner 仍开，见 [`WO-ITEM-12-005`](../../ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005.md) §3.2。
4. 不要冻 `WO-ITEM-18-003-G` persist-delete-from-disabled：产品已能消费 disabled 行，再开测试双胞胎太薄。
5. 只有页首同时为 `ready / ready` 时，执行者才开始修改代码。

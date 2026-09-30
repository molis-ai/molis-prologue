# exporter 槽：审计投影往外送，仍只读、失败不改业务结果、无密钥无裸路径

> 状态：done（2026-09-30）。队列项：[审计与错误](../product/requirements/modules/observability/audit.md)「订阅安全摘要」往外延伸；来源是 2026-09-30 对照别家 harness 的第 17 项。

## 完成后能做什么

App 在 `createRuntime({ slots: { exporter: { implementation, version, impl } } })` 装一份 **exporter**：每一跑的脱敏审计投影（`run-started` / `prompt` / `text` / `tool-activity` / `run-completed`…）和 Runtime 自己的失败记录（落账失败、通知失败、写回失败……）成批交给它往外送（OTel、日志系统、文件——由实现定）。**审计仍是只读投影**：exporter 收到的是 `AuditEntry`，不是事件账；**送出前再脱敏一遍**（`redactAuditEntry`：绝对路径、密钥样式一律 `[redacted]`）；exporter 炸了只记一条 `exporter-failed`、**不改业务结果、不递归导出**。不装就是 `unavailable`，调用次数为零。内置一份 `createLineExporter({ emit })`：JSON Lines 序列化与成批，I/O 由 App 的 `emit` 出，SDK 自己不碰文件和网络。

## 当前问题与证据

- 现役只有 `createRuntime({ audit })` 一个注入口，只收 Runtime 自身的失败记录；每一跑的时间线投影（`createAuditProjection`）由 App 自己接事件才有。observability README 明写「`audit` sink 是注入口，不是槽」。
- 对照：Pi typed telemetry、OpenAI Agents 的 tracing exporter——都是「只读投影 + 可换出口」。

## 调用链与写主人

```text
装配：slots.exporter.impl → slotImpl("exporter")
每一跑：run.subscribe → createAuditProjection(sink) → sink.record(entry) → redactAuditEntry → 成批 → exporter.export(batch)
Runtime 失败记录：recordAudit(entry) → input.audit?.record + 同一条成批出口
exporter 抛错 → ledgerFailures{ kind: "exporter-failed" }（不再导出这一条）
```

- 投影与脱敏归 `observability/core/audit.ts`；成批与接线归装配根；内置实现落 `observability/plugin/`。

## 四层

- **硬边界：** 只读投影；送出前脱敏（无密钥无裸路径）；失败不改业务结果、不递归；不装零调用。
- **可替换：** `exporter` 槽（闭集加一个名字，见 AGENTS §3.7.1 表）。
- **App 可配：** 无阈值（成批大小是实现细节）。
- **用户可调：** 无。

## 包含

- `SLOT_NAMES` 加 `exporter`；`AuditExporter`、`redactAuditEntry`、`createLineExporter`；装配根成批出口与每跑投影接线；审计种类 `exporter-failed`；AGENTS 槽表、extension-seams 表、observability README、分册、队列、切片索引。

## 不包含

- 任何具体后端（OTLP 客户端等）；纯模型调用（非 Agent）那条路的投影；导出的重放与持久缓冲。

## 允许修改路径

`packages/sdk/src/runtime/core/slots.ts`、`observability/core/{audit,index}.ts`、`observability/api/index.ts`、新 `observability/plugin/line-exporter.ts`、`composition/core/runtime.ts`、`src/index.ts`；测试 `packages/sdk/test/observability-exporter.test.ts`、`observability-exporter.live.test.ts`；文档 `AGENTS.md`（槽表）、`docs/product/requirements/programs/extension-seams.md`、`modules/observability/audit.md`、`packages/sdk/src/observability/README.md`、`docs/slices/{requirement-order,README}.md`。

## 正常 / 失败 / 取消 / 恢复

- 正常：装了 exporter 的一跑结束后，它收到按 seq 有序的投影；`detail` 里没有 `/Users/…`、没有 `sk-…`。
- 失败：exporter 抛错 → 跑照常完成，`ledgerFailures` 有一条 `exporter-failed`，之后的批仍尝试送。
- 取消：投影跟随 Run 终态。
- 恢复：不缓冲、不重放。

## 验证与完成标准

1. `tsc` 两份；`vitest run packages/sdk/test/observability-exporter.test.ts packages/sdk/test/observability-exporter.live.test.ts packages/sdk/test/runtime-slots.test.ts packages/sdk/test/slot-wiring.test.ts packages/sdk/test/slot-state.test.ts packages/sdk/test/audit-clean.live.test.ts`。
2. 真实 Node Host + 真文件：`createLineExporter` 经 App 的 `emit` 写出 JSONL，文件里没有裸路径。
3. 变异：去掉脱敏、exporter 失败不隔离、不装也调，对应用例变红。

## 落地记录

- 代码：`SLOT_NAMES` 加 `exporter`，`SlotImplementations.exporter: AuditExporter`；`observability/core/audit.ts` 的 `AuditExporter`、`redactAuditEntry`（绝对路径、密钥样式）、审计种类 `exporter-failed`；`observability/plugin/line-exporter.ts`（JSONL 序列化与成批，I/O 由 `emit` 出）；装配根一条出口 `recordAudit`（App 的 sink + exporter），成批、微任务合并、**批与批串行**（live 测试抓出来的：异步 `emit` 并发会把 seq 顺序写乱），失败记 `exporter-failed` 并经 `recordAudit` 告诉 App 的 sink、exporter 自己按守卫跳过；每一跑在装了 exporter 时订一份 `createAuditProjection`。
- 证据：`observability-exporter.test.ts` 6 条（脱敏纯函数、不装 unavailable 且零失败、装了按 seq 有序成批且无正文、exporter 炸了跑照常且不递归、通知 sink 抛裸路径与密钥样式的错后 exporter 收到的已打码、内置 JSONL 行与截断）；`observability-exporter.live.test.ts` 1 条真实 Node Host（真文件 JSONL，可解析、有序、无裸路径无密钥）。变异：送出前不脱敏 1 红；递归守卫去掉 1 红。「不装零调用」是结构性的（没有实现对象可调），由装配回执断言覆盖，不做变异。
- 未跑：真实后端（OTLP 等，归 App）。

# WO-ITEM-07-011 M3 Start bootstrap source

> 本页是 ACT-ITEM-07-011 的唯一开工入口。它把已验收 `resolveStartInputV1` 收成 composition-facing source：`prepare` 一次产出闭集 bootstrap 请求，供后继 ITEM-08 创建 Run。不写 `src/composition/**`、public/package、不调用 `startAgentRunV1`、不 attach current、不执行 Model/Tool/Effect/Host。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-07` / `ACT-ITEM-07-011` / `CTR-ITEM-07-020` / `BEH-ITEM-07-018` |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/3` |
| Milestone / 风险 / 完成等级 | `M3` / `A` / `module source` |
| 前置 | `WO-ITEM-24-015` accepted；`WO-ITEM-07-004` / `010` / `010-COMP` accepted |
| 后继 | `WO-ITEM-08-016`、`WO-ITEM-01-027`（唯一 composition 接线） |
| 迁移分类 | `全新组装`；复用 004 resolver，不新增 vendor copy |

## 1. 功能与目标

内部调用方（后继 01-027）构造 `createM3StartSourceV1`，注入已捕获的 Session get、resolver ports、layers、freeze/snapshots、Store、Clock 与 Runtime owner。调用方提交闭集 `prepare` 输入（public-shaped Start + optional signal）。source 委托已验收 `resolveStartInputV1`，在 committed receipt 上签发闭集 `M3StartBootstrapRequestV1`。ITEM-08 以后只消费该 DTO 创建 prepared Run；本页不创建 Run。

非目标：不改 001–010 产品公式；不实现 continue/intent/explain；不实现 12 `issue` / 08 attach / Agent loop；不写 composition/public/API；不宣称 `composed/public/consumer_proven`。

## 2. 必要背景与系统边界

M2 `createRuntime` 已存在，但本 WO 不得 import `composition/**`。依赖以 object capture 注入，与 004 envelope 同源。`startAgentRunV1` 是 ITEM-08 owner，本页零调用。permission current 仍由 08 attach。execution-profile live registry 仍 009 leftover；本页不接线 createRuntime、不把 009 整页标 ready。

禁止：第二套 receipt 状态机；伪造 ref/digest；deep import 08 `start-agent.ts`；caller 提交 composition digest / permission-snapshot / Run ref。

## 3. 架构位置与调用链

```text
01-027（后继）捕获 Session/ports/layers/freeze/store/clock/owner
→ createM3StartSourceV1(deps)
→ prepare({schemaVersion,startInput,signal?})
   → resolveStartInputV1(envelope from captured deps + startInput)
   → committed → M3StartBootstrapRequestV1
   → rejected → 原 AgentResolutionError，无 bootstrap
→ ITEM-08 startAgentRunV1(bootstrap.receipt, …)   # 非本页
```

adapter 是 `resolveStartInputV1` 的唯一本切片消费者。core 不 import adapters。`agent/core/index.ts` 只投影 types/digest helper，不投影 factory。

## 4. 技术逻辑

Factory 对 root 做 closed own-data 校验：ordinary object、enumerable string data keys、无 symbol/inherited/accessor/explicit `undefined`。按声明序捕获 own-key **object identity**：`runtime,ports,layers,session,snapshots,freezeByKind,store,clock`。可 bind `session.get`、`snapshots.inspect`、`clock.now`、port methods、freeze services 以固定 receiver。**禁止**读取、bind 或调用 `AtomicStorePort.commit`；把 captured `store` 对象原样交给 `resolveStartInputV1`。运行期不重读 factory 参数。nested ports/session/store/runtime 不在 factory 完整 decode；畸形在 prepare 时作为 004 envelope error 原样出现。

`prepare` 把 caller 当 unknown closed decode，**不得**把 extra prepare keys 拷进 004 envelope。随后组装 004 envelope（captured + `startInput` + optional `signal`）并 await 已验收 `resolveStartInputV1`。committed 时按 CTR-020 唯一算法计算 `bootstrapDigest`，frozen 拷贝 receipt，签发 bootstrap。rejected 原样投影 error，无 `bootstrap` own-key。

`bootstrapDigest` 唯一算法（CTR-020 全文；本段只引用）：

```text
limits = RESOLUTION_RECEIPT_FINGERPRINT_LIMITS
value = {
  schemaVersion: 1,
  kind: "m3-start-bootstrap",
  receiptRef: { kind, id, revision },
  sessionRef: { kind, id, revision },
  idempotencyKey,
  receiptFingerprint
}
bytes = encodeCanonicalJsonValueV1({ schemaVersion: 1, value, limits }).bytes
bootstrapDigest = sha256Digest(UTF8("prologue-m3-start-bootstrap-v1\0") || bytes)
```

`receiptRef` 与 bootstrap `compositionRef` / `receipt.ref` 同一 ExactRef 三键。`sessionRef` 与 `receipt.sessionRef` 同一三键。`idempotencyKey` 为 004 canonical Start key。`receiptFingerprint` 为 branded `sha256:`+64 小写 hex。结果 branded `sha256Digest`。encode 失败 → prepare `{code:"AGENT_INPUT_INVALID",reasonCode:"canonical_encode_failed",field:"/input"}`。digest 只在 004 `committed` 后计算。预像不得含 prompt、layers、snapshots、绝对路径或 receipt 对象。legal-min 测试用 kernel `encodeCanonicalJsonValueV1` + `sha256Digest` 或 `node:crypto` 复算；`computeM3StartBootstrapDigestV1` 不得当唯一 oracle。

011 first-error（factory 与 prepare 各自根）：

- extra key → `unknown_key`，field `/input/<utf16-min extra>`。factory：同步 throw frozen `AgentResolutionError` POJO（`createAgentResolutionError`；`name:"AgentResolutionError"`；`instanceof Error === false`），resolver/Store=0。prepare：`{status:"rejected",error}` 同 payload。
- missing required，factory 声明序 `schemaVersion,runtime,ports,layers,session,snapshots,freezeByKind,store,clock,capabilityContextDigest`；prepare `schemaVersion,startInput`。`missing_field` `/input/<name>`。
- 出现的 `schemaVersion` 不是整数 `1`（拒绝 `-0` / `"1"`）→ `invalid_value` `/input/schemaVersion`。
- factory 与 prepare `schemaVersion` 都必须是 `1`。两者都在且不等：prepare first-error `invalid_value` `/input/schemaVersion`。
- 源码扫描 token 用 `attach(` / `issue(` / `startAgentRunV1` / `composition/`，不用裸 `attach`。

同 key + 同 fingerprint 由 004 bundle-first 决定；本页不得第二 commit。Store writes 只发生在 004 owner 路径。不把 `architecture.md` 列入 allowlist。

## 5. Contract

### CTR-ITEM-07-020

- **Surface：** source-internal `packages/sdk/src/agent/adapters/m3-start-source.ts#createM3StartSourceV1`。`domain/m3-start.ts` 拥有 bootstrap DTO 与 `computeM3StartBootstrapDigestV1`。`ports/m3-start.ts` 拥有 factory/prepare types。经 `agent/core/index.ts` named 投影 types+digest helper。无 public/package/API。factory 不进 core barrel。
- **输入 / 输出：** factory root exact own-data 恰为 `schemaVersion,runtime,ports,layers,session,snapshots,freezeByKind,store,clock,capabilityContextDigest`。`prepare` required 恰为 `schemaVersion,startInput`，optional 恰为 `signal`。success `{status:"prepared",bootstrap}`；`bootstrap` exact 键 `schemaVersion,kind,receipt,sessionRef,idempotencyKey,compositionRef,receiptFingerprint,bootstrapDigest`，`kind` 恒 `"m3-start-bootstrap"`，`compositionRef` 逐字段等于 `receipt.ref`。reject `{status:"rejected",error}`，无 `bootstrap` own-key。receipt 零 permission-snapshot 字段。`bootstrapDigest` 唯一算法见 §4 / CTR-020（`encodeCanonicalJsonValueV1` + tag `prologue-m3-start-bootstrap-v1` + `sha256Digest`）。first-error 与 store capture 见 §4。
- **稳定错误：** 沿用 `AgentResolutionError` 闭集（`AGENT_INPUT_INVALID` / `SESSION_REF_STALE` / `CAPABILITY_UNAVAILABLE` / `REF_STALE` / `RESOLUTION_TIMEOUT` / `RESOLUTION_AMBIGUOUS` / `POLICY_ESCALATION_DENIED` / `IDEMPOTENCY_CONFLICT`）。不发明 `BOOTSTRAP_*`。factory 非法同步 throw `createAgentResolutionError`（非 `instanceof Error`）。
- **Mock / 消费方：** focused `FX-ITEM-07-016` 必须驱动 shipped `createM3StartSourceV1` 并调用真实 `resolveStartInputV1`（Memory Store + 004 同构 ports/session/freeze）。禁止 fake resolver 当主证据。digest 复算不得只用生产 helper。真实后继为 08-016 / 01-027。Memory 不证明 Host。
- **版本：** `1`。改 method 闭集、factory keys、prepare keys、bootstrap 键、digest tag / preimage / branding、或把 factory 升到 core/public/composition 为 breaking。

## 6. 行为与边界

允许修改：

```text
packages/sdk/src/agent/adapters/m3-start-source.ts
packages/sdk/src/agent/core/domain/m3-start.ts
packages/sdk/src/agent/core/ports/m3-start.ts
packages/sdk/src/agent/core/index.ts
packages/sdk/test/item-07/p0/m3-start-source.test.ts
packages/sdk/test/fixtures/item-07/m3-start-bootstrap.v1.json
docs/items/ITEM-07-agent-start-input/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-011.md
docs/items/ITEM-01-repository-governance/roadmap.md
GOAL.md
```

`agent/core/index.ts` 只增加 types 与 `computeM3StartBootstrapDigestV1` named export。禁止改 `resolve-start-input.ts` / `start-agent.ts` / `composition/**` / public / package / 08/12 产品 / `architecture.md`。禁止占用 `FX-ITEM-07-001`～`015`。禁止 `new Date` / `startAgentRunV1` / `issue(` / `attach(`。数字字面不得下划线。

N/A：Host/Provider/Tauri smoke（本页无网络/OS）。secret：error/bootstrap 不得含 prompt 正文。

## 7. 验收

fixture root `{schemaVersion:1,fixtureId:"FX-ITEM-07-016",contractVersion:1,cases:[...]}`。至少：

1. legal-min default executor → `prepared`；bootstrap 八键；`compositionRef===receipt.ref`；digest 复算一致
2. extra prepare key → rejected `AGENT_INPUT_INVALID`
3. extra factory key → factory throw `AGENT_INPUT_INVALID` 且 resolver/Store=0
4. replay 同 key 同 fingerprint → 同 `receipt.ref` / `bootstrapDigest`；freeze Δ=0
5. 同 key 不同 prompt → `IDEMPOTENCY_CONFLICT`，无 bootstrap
6. session stale → `SESSION_REF_STALE`，无 bootstrap
7. 004 decode-invalid 投影 → rejected，无 bootstrap
8. 源码无 `startAgentRunV1` / `composition/` / `issue(` / `attach(`
9. prompt 正文不出现在 error/bootstrap JSON
10. 004 `min-default` 回归仍绿

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-07/p0/m3-start-source.test.ts packages/sdk/test/item-07/p0/resolve-start.test.ts --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-architecture.mjs --verify-only
node scripts/check-write-owners.mjs
node scripts/check-docs.mjs
git diff --check -- packages/sdk/src/agent/adapters/m3-start-source.ts packages/sdk/src/agent/core/domain/m3-start.ts packages/sdk/src/agent/core/ports/m3-start.ts packages/sdk/src/agent/core/index.ts packages/sdk/test/item-07/p0/m3-start-source.test.ts packages/sdk/test/fixtures/item-07/m3-start-bootstrap.v1.json docs/items/ITEM-07-agent-start-input/README.md docs/items/ITEM-07-agent-start-input/plan.md docs/items/ITEM-07-agent-start-input/contract.md docs/items/ITEM-07-agent-start-input/behavior.md docs/items/ITEM-07-agent-start-input/work-orders/WO-ITEM-07-011.md docs/items/ITEM-01-repository-governance/roadmap.md GOAL.md
```

## 8. 失败与恢复

resolver rejected 或 Store conflict 不签发 bootstrap。response-loss 后同 input `prepare` 必须走 004 replay，不得第二 receipt。cancel/timeout 由 004 `RESOLUTION_TIMEOUT` 投影。本页无独立 ledger。回滚只涉及 allowlist。

## 9. 开工顺序

24-015 accepted → 本页冻结 CTR-020 revision 2 → Contract review `ACCEPT 0/0/2` → 页首 `ready/ready` → 实现 adapter + fixture + 测试 → 004 回归 → implementation review → 状态 `done`。当前 `ready/ready`。

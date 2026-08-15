# WO-ITEM-24-004-A M2 正文 canary redaction service

> 唯一开工入口。实现者只读本页、已验收 `WO-ITEM-24-001-A` / `002-A` 与将创建的三文件。禁止从 001-B、002-B、004-B、009、聊天或 CTR-012 `sourceEventRef` 补猜。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-24` / `ACT-ITEM-24-004` 第一刀（M2 canary） |
| Design anchor / revision | `redaction-canary-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 唯一 owner | ITEM-24 Observability Application |
| Contract / Behavior | `CTR-ITEM-24-005/003/014`；只读 `CTR-ITEM-24-001/008`；`BEH-ITEM-24-002/007/014` |
| 已完成前置 | `WO-ITEM-24-001-A`、`WO-ITEM-24-002-A` 均 `done/accepted` |
| 解锁消费者 | `WO-ITEM-24-005`、`WO-ITEM-24-008`、`WO-ITEM-24-010` 的 redactor 注入；不关 `OBS-M2` 全门 |
| 明确不解锁 | `004-B`（P1 显式 privacy API）、`006` Eval、`009` SecretScanner |
| 迁移分类 | `全新实现`；closed-object / deny-key `借鉴` 001-A / 002-A。vendor copy=`0` |

**最终验收：`ACCEPT`。** focused 5/5；predecessor 16/16；review Blocker/P1=`0/0`。不关 `OBS-M2`。

**可开始开发。** 本切片交付 **生产** `RedactorPort`：先复用 `applySchemaRedaction`，再扫 string leaf 的闭集 canary。不关 sink adapter、public facade、secret-scan。

## 1. 功能与目标

在任何后继 sink / export / error projection 之前，把未知或含 canary 的 payload **fail-closed** 成 `OBS_PAYLOAD_REDACTED`。通过时只返回已拷贝、已冻结、且通过 001-A `BoundedSafePayloadV1` 的 receipt。

用户结果：`FX-ITEM-24-002` 里的 secret / path / prompt / token canary 全部不能出现在 ok payload；`private` 输出是 `standard` 的真子集；Plugin/Hook 不能放宽。

### 1.1 非目标

- 不实现 Audit/Telemetry adapter、subscribe、export、TestKit、facade、`scripts/quality/**`。
- 不实现 SecretScanner / Eval / Card；009 仍是写前扫描。
- 不改 `schemas.ts`、002-A Port 文件、003 projector、package/API。
- 不声明 `sourceEventRef`，不把 redaction 当第二 journal。
- 不把 004-B 的「显式 privacy 模式 API」提前做完。

## 2. 必要背景与系统边界

001-A 已扫 **key**（`secret`/`password`/…）。CTR-005 把 **正文 canary** 留给本页。002-A 的 `RedactorPort` / `applySchemaRedaction` 是校验与 schema 层，不是生产实现。

| Current source | 只消费 |
|---|---|
| `observability/domain/schemas.ts` | `validateBoundedSafePayload`、deny class 闭集、`PrivacyProfile` |
| `observability/ports/redactor.ts` | `RedactorPort`、`applySchemaRedaction`、`validateRedactionInputV1` |
| 001-A §4.5 | JSON-normalize / closed object |

禁止 import `/session/`、`/host/`、`/public/`、`fs`、`crypto`、`Date`。

## 3. 架构位置与调用链

```text
后继 008 / 010 / error projector
→ createRedactionService()
→ RedactorPort.redact({privacy,payload})
   → validateRedactionInputV1
   → applySchemaRedaction          # 002-A，不复制
   → scanCanaries(privacy, payload)
→ ok RedactionReceiptV1 或 {status:"error",code}
```

`create` / `redact` / `redactSync` 之外零副作用。满员/并发不产生共享可变状态。

## 4. 技术逻辑

唯一 write allowlist：

```text
packages/sdk/src/observability/application/redaction-service.ts
packages/sdk/test/item-24/fixtures/redaction-corpus-v1.json
packages/sdk/test/item-24/redaction.test.ts
```

禁止第四生产文件、barrel、class、default export。标识符不得出现 `sourceEventRef`、`SecretScanner`、`EvalReplay`。

```ts
export function createRedactionService(): RedactorPort;
export function redactSync(input: unknown): ObservabilityPortVerdict<RedactionReceiptV1, RedactorErrorCode>;
```

`redact` 必须 `Promise.resolve(redactSync(input))`，算法不得分叉。

顺序（缺一即停，零 partial ok）：

1. `validateRedactionInputV1` 失败 → 原样返回（`OBS_EVENT_INVALID`）。
2. `applySchemaRedaction` 失败 → 原样返回（含 key-deny `OBS_PAYLOAD_REDACTED`）。
3. 对 **schema 已接受的 copied payload** 做 recursive own-enumerable 扫描：只读 string leaf 与 array 中的 string；对象 key 不再次解释（002-A 已拒）。
4. 任一 canary 命中 → `{status:"error",code:"OBS_PAYLOAD_REDACTED"}`。不返回 `{redacted:true,class}` 当 ok。
5. 否则返回 `applySchemaRedaction` 的 frozen receipt（不得 alias 输入）。

Canary 闭集（UTF-16 子串，**区分大小写**，不 trim）。fixture 每行必须能独立证明一条：

| class | 命中条件（string leaf 含下列任一） |
|---|---|
| `secret` | `-----BEGIN PRIVATE KEY-----` / `-----BEGIN RSA PRIVATE KEY-----` / `-----BEGIN OPENSSH PRIVATE KEY-----` |
| `credential` | `AKIA` + 16 个 `[A-Z0-9]`；或 `sk-` + ≥20 个 `[A-Za-z0-9]` |
| `raw_prompt` | `SYSTEM PROMPT:` |
| `reasoning` | `<thinking>` |
| `local_path` | `/Users/`、`/home/`、`/private/var/`、`C:\\Users\\`、`file://` |
| `http_auth` | `Bearer ` + ≥8 个 `[A-Za-z0-9._~+/-]`；或 `Basic ` + ≥8 个 `[A-Za-z0-9+/=]` |
| `query_token` | `access_token=` / `id_token=` / `refresh_token=` |

`memory_body` / `artifact_body` / `mcp_body` **只**走 001-A deny-key + 合法 `{redacted:true,class}` marker；本页不发明正文启发式。

`private`：schema 层已额外拒 `toolArguments`/`toolArgumentPreview`/`providerDiagnostics`。本页 canary 表 **standard 与 private 相同**；private 不得比 standard 更松。对同一 payload，`private` 的 ok 集合 ⊆ `standard` 的 ok 集合。

unknown / Date / bigint / function / class instance / getter / symbol key：在步骤 1–2 被 002-A 打成 `OBS_EVENT_INVALID` 或 `OBS_PAYLOAD_REDACTED`，本页不得改写为 ok。

禁止：正则扫描整个 JSON 文本、locale、`JSON.stringify` 后 substring、按 caseId 分派 expected、从 candidate 回填 fixture。

## 5. Contract

### CTR-ITEM-24-005

- **Surface：** `createRedactionService` / `redactSync`；实现 `RedactorPort.redact`。不改 Port 文件。
- **输入 / 输出：** 输入闭集 `{privacy,payload}`。ok=`RedactionReceiptV1`（`schemaVersion:1,privacy,payload`）。error 恰好 `{status:"error",code}`。不 throw。
- **稳定错误：** 仅 `OBS_EVENT_INVALID` / `OBS_PAYLOAD_REDACTED`。canary 与 deny-key 都是后者。`message` 不存在。
- **Mock / 消费方：** 生产与测试调用同一函数。008/010/error projector 注入本 service；003 本切片不改。fixture=`FX-ITEM-24-002`=`redaction-corpus-v1.json`。
- **版本：** application schema `1`。增/删 canary 字面或把 deny 改成 ok marker 为 breaking/privacy review。

## 6. 行为与边界

适用：BEH-002 未知大对象 deny；BEH-007 corpus 零泄漏；BEH-014 无 UI/analytics。

N/A：sink 故障（008）；secret-scan（009）；cancel I/O（本页无 I/O）。

并发：纯函数，无共享可变。崩溃：只丢 in-flight 调用。安全：ok payload 不得含 §4 表任一字面；error 不得回显原 payload。

## 7. 验收

正向：仅 ref/hash/计数/`{redacted:true,class}` → ok；standard 与 private 同形。

负向：§4 每一 class 至少一行 canary → `OBS_PAYLOAD_REDACTED`；`{wrap:{secret:1}}` 仍在 schema 层红；`SYSTEM PROMPT:` 在 nested array 也红。

边界：空对象 ok；超 001-A payload bound 由 schema 层拒。

恢复：无 I/O；重复调用 byte-stable。

并发：交错 `standard`/`private` 不串扰。

`FX-ITEM-24-002` root 恰好 `schemaVersion,fixtureId,rows`；`fixtureId` 字面 `FX-ITEM-24-002`；每行恰好 `id,operation,input,expected`。至少覆盖：每条 canary class、一条 nested wrap、一条 private⊂standard（`toolArguments` 仅 private 红）、一条合法 marker ok。

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-24/redaction.test.ts
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-24/core-schema.test.ts packages/sdk/test/item-24/obs-m2-ports.test.ts
corepack pnpm exec tsc -p packages/sdk/tsconfig.json --noEmit
node scripts/check-docs.mjs
git diff --check -- docs/items/ITEM-24-observability-quality/work-orders/WO-ITEM-24-004-A.md packages/sdk/src/observability/application/redaction-service.ts packages/sdk/test/item-24/redaction.test.ts packages/sdk/test/item-24/fixtures/redaction-corpus-v1.json
```

DoD：三文件齐；corpus 全红/全绿与 §4 一致；不改 001-A/002-A/003；无 `sourceEventRef`；review Blocker/P1=0。不声称 `OBS-M2` 关闭。

## 8. 失败与恢复

若 canary 必须读文件、调用 Host、或改 001-A deny-key 表，停止 `contract_review`。不得把 SecretScanner 模式拷进本页。回滚只涉及三文件 + 本 WO。不改 roadmap。

## 9. 开工顺序

1. 确认 `observability/**` 无其他 writer。
2. 先写独立 corpus（含 expected），再写 `redactSync`，再用 fixture runner 驱动，禁止 caseId 分派。
3. 跑 §7。主 Session 更新 README / roadmap。

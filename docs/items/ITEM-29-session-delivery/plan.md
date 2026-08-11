# ITEM-29 Session Delivery 计划

## 目标与边界

本 Item 为同一 App、同一 OwnerScope 内的 Session / Agent Run 建立可靠的跨执行单元投递能力。它只拥有 delivery envelope、inbox/outbox journal、投递状态机、关联回复和公开 `runtime.deliveries` facade；Session、Agent Run、TaskBoard、Policy 与 ResultResource 仍由各自既有 owner 管理。

### 目标

- 覆盖 `DLV-01`、`DLV-02`、`DLV-03`、`DLV-04`、`DLV-05`、`DLV-06`、`DLV-07`、`DLV-08`、`DLV-09`、`DLV-10`、验收 `AC-25` 与场景 `S15`。
- 交付 `notify | request | response | handoff | status | cancel_request | inject_items` 七类有版本 envelope；`inject_items` 只承载 untrusted data items，不复用普通正文入口。
- 支持 correlation / reply-to、TTL、取消、过期、幂等、批量 fan-out 与有界订阅。
- 大正文只引用 `ResultResourceRef`；小正文使用有界、安全的 inline payload。
- 投递的 durable commit、业务方 accept/respond 与 TaskBoard projection 各自保持单一写 owner。
- P0 只实现本地 durable transport；`DLV-10` 的跨设备、跨进程或远程 transport 只冻结 Port 和 fail-closed 行为，不在本 Item 实现。

### 非目标

- 不创建第二套 Session、Agent Run、Operation、TaskBoard 或 ResultResource repository。
- 不把 Provider raw frame、完整 prompt/reasoning、secret、任意路径或二进制放入 envelope / event / error。
- 不让发送方绕过接收方 policy、mode、budget 或 capability ceiling。
- 不承诺 exactly-once 外部业务副作用；只承诺 durable delivery identity、幂等状态转换与可证明的 receipt。
- 不自动重发 dispatch 结果未知的 delivery；此类记录进入 `reconciliation_required`。
- 不实现 UI、通知中心、远程 broker、push service、多人协作或跨 OwnerScope 路由。
- public command/query 不接受 `owner/appId/ownerSubjectId/principalId/subjectId`；当前 Runtime 从 Host attestation 派生 owner，验证 source/recipient 后才构造 internal resolved command。

## 需求与验收映射

| Requirement / AC | 本 Item 责任 | 关闭证据 |
|---|---|---|
| `DLV-01`、`DLV-02` | typed envelope、exact source/recipient、correlation / reply-to | public contract tests、invalid-ref fixtures |
| `DLV-03` | closed lifecycle + durable inbox/outbox / ordered state journal | transition、receipt、cursor tests |
| `DLV-04` | TTL、derived hop、bounded fan-out、lineage loop detection | virtual-clock、hop ceiling、loop / storm fixtures |
| `DLV-05` | enqueue/respond idempotency 与 CAS races | conflict、replay、concurrent response tests |
| `DLV-06` | restart recovery 与 unknown dispatch | crash-window、restart、zero-auto-resend tests |
| `DLV-07` | TaskBoard / Run 只投影 delivery receipt | one-write-owner、projection replay tests |
| `DLV-08` | permission 与 ref-only context narrowing | boundary、redaction、policy tests |
| `DLV-09` | cancel、expiry、late-response isolation | virtual-clock、race、wrong-Run deny fixtures |
| `DLV-10` | transport Port 与本地/远程 capability negotiation | unsupported transport fixture；无远程实现 |
| `AC-25`、`S15` | Flyleaf-shaped consumer 完成请求、回复、取消、恢复 | consumer conformance + restart evidence |

## 前置 Contract

实现 Work Order 必须冻结并校验以下版本；任一缺失或发生 breaking change 时不得开始实现：

- `CTR-ITEM-01-001`、`CTR-ITEM-01-005`：公开 subpath 与 test surface。
- `CTR-ITEM-04-001`、`CTR-ITEM-04-002`、`CTR-ITEM-04-003`、`CTR-ITEM-04-004`、`CTR-ITEM-04-006`：Session、Operation、event、ResultResource 与 recovery classifier。
- `CTR-ITEM-08-001`、`CTR-ITEM-08-002`、`CTR-ITEM-08-003`、`CTR-ITEM-08-004`：Agent Run identity、continue/control 与 canonical event。
- `CTR-ITEM-09-001`、`CTR-ITEM-09-002`：TaskBoard command/query 的 owner 边界。
- `CTR-ITEM-10-003`、`CTR-ITEM-10-004`、`CTR-ITEM-10-005`、`CTR-ITEM-10-007`、`CTR-ITEM-10-009`、`CTR-ITEM-10-010`：approval/effect、取消不确定性、canonical event 与 consumer 边界。
- `CTR-ITEM-12-001`、`CTR-ITEM-12-002`、`CTR-ITEM-12-003`、`CTR-ITEM-12-004`、`CTR-ITEM-12-005`、`CTR-ITEM-12-008`、`CTR-ITEM-12-009`、`CTR-ITEM-12-010`：Policy / Host enforcement、Mock、consumer 与安全版本语义。
- `CTR-ITEM-17-001`、`CTR-ITEM-17-005`、`CTR-ITEM-17-006`、`CTR-ITEM-17-009`、`CTR-ITEM-17-010`、`CTR-ITEM-17-012`、`CTR-ITEM-17-013`：assignment/result、Worker/Branch/Synthesis 与跨 Session consumer 边界。
- `CTR-ITEM-24-001`、`CTR-ITEM-24-002`、`CTR-ITEM-24-003`、`CTR-ITEM-24-004`、`CTR-ITEM-24-005`、`CTR-ITEM-24-006`、`CTR-ITEM-24-007`、`CTR-ITEM-24-008`、`CTR-ITEM-24-009`：安全 event、durability、redaction、Mock 与证据。

## 唯一文件所有权

本 Item 未来实现时只拥有下列新路径：

```text
packages/sdk/src/delivery/**
packages/sdk/src/public/delivery/**
packages/sdk/src/composition/delivery-module.ts
packages/sdk/src/testing/delivery-test-kit.ts
packages/sdk/test/item-29/**
examples/flyleaf-shaped-consumer/src/session-delivery-adapter.ts
examples/flyleaf-shaped-consumer/test/session-delivery-conformance.test.ts
```

以下共享路径不由本 Item 直接写入：

- root / subpath export map 由 ITEM-01 owner 以独立集成 Action 接入；本 Item 只提供 export fragment fixture。
- Session / Operation / ResultResource repository 由 ITEM-04 owner 提供窄 Port。
- Agent Run 与 control state 由 ITEM-08 owner 修改；delivery 只保存 exact ref。
- TaskBoard mutation 由 ITEM-09 command service 执行；delivery 只发布 projection receipt。
- canonical observability pipeline 由 ITEM-24 owner 接入；delivery 只产生 typed draft。

## Fixture 与证据落点

```text
packages/sdk/test/item-29/fixtures/envelopes/*.json
packages/sdk/test/item-29/fixtures/crash-windows/*.json
packages/sdk/test/item-29/fixtures/races/*.json
packages/sdk/test/item-29/fixtures/security/*.json
packages/sdk/test/item-29/fixtures/transport-capabilities/*.json
packages/sdk/test/item-29/fixtures/inject-items/*.json
packages/sdk/test/item-29/golden/public-api.md
packages/sdk/test/item-29/golden/runtime-mock-parity.json
```

Fixture 必须使用确定时钟、确定 ID、精确 ref/version 和有界正文；不得包含本机绝对路径、secret、真实用户正文或在线 Provider 依赖。

| ID | exact path | kind/source | 验收测试 |
|---|---|---|---|
| `FX-ITEM-29-001` | `packages/sdk/test/item-29/fixtures/envelopes/valid-invalid.json` | golden；project-owned synthetic | exact recipient/ref/revision、body/resource bounds、hop/loop 与 Runtime-derived owner 全部逐例验证；invalid 在 journal/transport 前失败 |
| `FX-ITEM-29-002` | `packages/sdk/test/item-29/fixtures/races/transitions.json` | golden；deterministic transition table | 只允许合同枚举的 request/handoff/response terminal transition；terminal replay 幂等，非法转换零写入 |
| `FX-ITEM-29-004` | `packages/sdk/test/item-29/fixtures/races/cas.json` | golden；generated interleavings | 并发 accept/cancel/respond 只有一个 CAS winner；loser 返回稳定 conflict 且不产生第二事实 |
| `FX-ITEM-29-005` | `packages/sdk/test/item-29/fixtures/security/context-narrowing.json` | hostile synthetic data | Delivery/跨 Session 读回内容永远 untrusted/data-only；不能扩大 capability、root、Policy、approval 或指令优先级 |
| `FX-ITEM-29-006` | `packages/sdk/test/item-29/fixtures/transport-capabilities/local.json` | golden local capability truth | local durable transport 的 requested/effective capability、receipt 与 restart 恢复 byte-stable |
| `FX-ITEM-29-007` | `packages/sdk/test/item-29/fixtures/transport-capabilities/remote-unavailable.json` | negative capability truth | remote 未装配返回 stable unavailable；不 silent fallback 到 local/process callback |
| `FX-ITEM-29-008` | `packages/sdk/test/item-29/fixtures/security/forged-owner.json` | synthetic owner-field matrix | owner 省略时由 Runtime 派生；注入 owner/appId/ownerSubjectId/principalId/subjectId 在 journal/query/transport 前拒绝 |
| `FX-ITEM-29-013` | `packages/sdk/test/item-29/fixtures/inject-items/matrix.v1.json` | hand-authored bounded matrix | 1..64 data-only items 只走 Session single writer；unknown crash status reconcile，automatic replay count=0 |

## 原子 Actions

每个 Action 单独成 Work Order；后一个 Action 只能在前置 receipt 存在后开始。

| Action | 产物 | 前置 / 退出门 |
|---|---|---|
| `ACT-ITEM-29-001` | public types、Runtime-derived owner boundary、internal resolved command、error union、API report fixture | 本文与 `CTR-ITEM-29-001`～`CTR-ITEM-29-013` 冻结；类型测试与 forged-owner negative compile/runtime tests 通过 |
| `ACT-ITEM-29-002` | envelope validator、canonical fingerprint | `ACT-ITEM-29-001`；`CTR-ITEM-29-001`、`CTR-ITEM-29-010`；边界、exact-ref、payload、hop/loop tests 通过 |
| `ACT-ITEM-29-003` | pure delivery state reducer | `ACT-ITEM-29-002`；`CTR-ITEM-29-004`、`CTR-ITEM-29-005`、`CTR-ITEM-29-006`；所有合法/非法转换表覆盖 |
| `ACT-ITEM-29-004` | repository / transport / clock Ports | `ACT-ITEM-29-003`；`CTR-ITEM-29-007`、`CTR-ITEM-29-008`、`CTR-ITEM-29-009`、`CTR-ITEM-29-010`；Port/fake capability tests 通过 |
| `ACT-ITEM-29-005` | durable local inbox/outbox journal adapter | `ACT-ITEM-29-004`；`CTR-ITEM-29-007`、`CTR-ITEM-29-008`；CAS、lease、restart、corruption tests 通过 |
| `ACT-ITEM-29-006` | enqueue、batch、dispatch application services | `ACT-ITEM-29-005`；`CTR-ITEM-29-002`、`CTR-ITEM-29-003`、`CTR-ITEM-29-008`、`CTR-ITEM-29-010`；幂等、fan-out、partial failure tests 通过 |
| `ACT-ITEM-29-007` | accept、reject、respond、cancel、expire services | `ACT-ITEM-29-006`；`CTR-ITEM-29-004`、`CTR-ITEM-29-005`、`CTR-ITEM-29-006`；race、late reply、terminal replay tests 通过 |
| `ACT-ITEM-29-008` | recovery classifier integration | `ACT-ITEM-29-007`；`CTR-ITEM-29-007`、`CTR-ITEM-29-008`；所有 crash window 有 terminal/reconcile 证据 |
| `ACT-ITEM-29-009` | query / subscription 与 safe event drafts | `ACT-ITEM-29-008`；`CTR-ITEM-29-009`、`CTR-ITEM-29-010`；cursor、overflow、redaction tests 通过 |
| `ACT-ITEM-29-010` | `runtime.deliveries` composition 与 test kit | `ACT-ITEM-29-009`；`CTR-ITEM-29-011`；Runtime / Mock parity 通过，不伪造远程 durability |
| `ACT-ITEM-29-011` | ITEM-01 / ITEM-24 owner 集成 fragments | `ACT-ITEM-29-010`；`CTR-ITEM-01-001`、`CTR-ITEM-01-002`、`CTR-ITEM-01-005`、`CTR-ITEM-24-001`、`CTR-ITEM-24-005`；subpath、API report、clean package consumer 通过 |
| `ACT-ITEM-29-012` | Flyleaf-shaped consumer conformance | `ACT-ITEM-29-011`；`CTR-ITEM-29-012`；`AC-25` / `S15`、取消与 restart 流程通过 |
| `ACT-ITEM-29-013` | 完成证据包 | `ACT-ITEM-29-012`、`ACT-ITEM-29-014`；`CTR-ITEM-24-009`、`CTR-ITEM-29-011`、`CTR-ITEM-29-012`、`CTR-ITEM-29-013`；需求映射、tarball consumer、安全扫描无缺口 |
| `ACT-ITEM-29-014` | `inject_items` domain/validator、SessionInjectionPort orchestration 与 system Tool target | `ACT-ITEM-29-009`；`A-44/DLV-02/DLV-08`、`CTR-ITEM-29-013`、ITEM-04/11 Session/Context writer Contract；1..64 bounded、untrusted data-only、crash status/reconcile/no replay tests 通过 |

## 验证命令

实际 package scripts 由 ITEM-01 冻结；若命令名不同，Work Order 必须记录等价命令与 receipt，不得跳过：

```sh
pnpm typecheck
pnpm lint
pnpm test -- item-29
pnpm test:contracts -- session-delivery
pnpm test:parity -- session-delivery
pnpm test:consumer -- flyleaf-shaped-consumer
pnpm test:package
pnpm scan:forbidden
pnpm scan:secrets
```

v1.9 新增切片的 exact command 为：

| ID | argv | cwd | timeout | exit | proves/evidence |
|---|---|---|---:|---:|---|
| `VAL-ITEM-29-004` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-29/inject-items.test.ts"]` | `/Users/yijunwang/code/prologue` | 300s | `0` | `CTR-ITEM-29-013`；`BEH-ITEM-29-016/017`；A-44/DLV-02/DLV-08/AC-27 data-only、single-writer、status/reconcile/no replay |

## 派发、复核与退出门

- 每个 Action 由 实现者 自测并提交 receipt；不得把多个未验收 Action 合并成“实现完成”。
- `CTR-ITEM-29-001`～`CTR-ITEM-29-013`、`BEH-ITEM-29-001`～`BEH-ITEM-29-017`、状态机、安全/兼容性和公开 API 由获得当前review scope授权的 维护者 复核；具体model/reasoning仅作可选provenance。
- 关闭前必须具备 contract tests、behavior tests、Runtime / Mock parity、crash-window、clean consumer、tarball、redaction、forbidden dependency 与 `AC-25` 证据；任何 unresolved evidence gap 都阻止关闭。

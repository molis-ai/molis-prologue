# ITEM-24 Observability / Quality 行为

## 状态约束

ITEM-04 canonical event append 先完成 schema/基础 redaction；本 Item 从已提交 source event 投影 audit/telemetry。关键安全事件在 durable audit receipt 前不得宣称相关 effect commit；每个 Operation 的 sequence/cursor 由 ITEM-04 保证，本 Item 不创建第二 journal。

`WO-ITEM-24-001-A` 只实现纯值校验/投影：适用 `BEH-ITEM-24-002/004/007` 的 schema 子集。`BEH-ITEM-24-003/005/006/008～013` 需要 I/O、sink、scan 或 release checker，对本切片为 N/A。

`WO-ITEM-24-001-C` 已验收 Domain `privacy`：`standard|private`。未知字面为 `OBS_EVENT_INVALID`。private 子集 redaction 仍归 001-A / 004-A。

`WO-ITEM-24-001-D` 已验收 Domain `auditGate`：`auditBeforeCommit|auditAfterCommitRecoverable`。未知字面为 `OBS_EVENT_INVALID`。before-commit 写闸仍归 003 / 008。

`WO-ITEM-24-001-E` 已验收 Domain `auditKind`：15 字面闭集，无 legal `unknown`。未知字面为 `OBS_EVENT_INVALID`。不得从 event `kind` 推断。

`WO-ITEM-24-010-A` 只装配已验收 Memory 五键。不证明 Host journal、Eval、Card 或 ITEM-13 写闸。

001-A schema 子集冻结：deny-key 递归扫描 own-enumerable 对象，`{wrap:{secret:1}}` → `OBS_PAYLOAD_REDACTED`；sequence 在 fixture 里是十进制字符串，运行时为 `bigint`，比较前 coerce 到 `1n..9223372036854775807n`；`listOwnedErrorCatalogEntries` 返回表序 10 行，`indexErrorCatalog` 返回 `ErrorCatalogIndexV1`；三条 HAPPY-AUDIT 行必须抄输入 `auditGate`；`schemas.ts` 不出现 `sourceEventRef`。BEH-004/012 与 CTR-012 现用的 `sourceEventRef` 幂等键留待后继 projector WO 纠偏，本切片不改那些后继条款正文。

### BEH-ITEM-24-001 — happy path

Given 一个含 model、tool、approval 与 completion receipt 的 Operation
When 订阅 trace 并生成 Completion Evidence
Then 事件顺序可恢复、payload 有界且脱敏，evidence 指向真实 receipt，并明确列出未运行或失败的检查。

### BEH-ITEM-24-002 — validation / deny

Given emitter 或 Card 提交任意正文、未知大对象、未注册 action 或越权 export
When schema/redaction/policy 校验
Then 拒绝或替换为 redacted ref，返回稳定错误；未授权数据不会到达任何 sink。

### BEH-ITEM-24-003 — cancel / timeout

Given diagnostic export、Eval replay 或订阅正在运行
When caller 取消或 deadline 到达
Then 停止新读取并返回最后 committed cursor；业务 Operation 不因 best-effort telemetry 取消，关键 audit timeout 按 fail-closed policy 处理。

### BEH-ITEM-24-004 — idempotency

Given 同一 canonical sourceEventRef 或 card action idempotencyKey 被重复投影/提交
When payload 指纹一致
Then sink/action 返回原 receipt；指纹不同则拒绝。CompletionEvidence 重建可重复且不会制造虚假新测试 receipt。

### BEH-ITEM-24-005 — crash / recovery

Given audit append 与业务 commit 之间崩溃
When 重启扫描 journal
Then 按 receipt 对账并补发可证明未分发的事件；未知副作用保持 reconciliation_required，不通过 telemetry 推断成功。cursor 从最后 durable sequence 恢复。

### BEH-ITEM-24-006 — concurrency

Given ITEM-04 为同一 Operation 提交多个并发 source event 且 telemetry subscriber 很慢
When projection 到达
Then保留 source sequence/cursor；sink queue 有界，best-effort telemetry 可产生显式 sink gap，但不能改变 canonical cursor、分配第二 sequence 或静默丢 durable audit。

### BEH-ITEM-24-007 — redaction

Given payload/error 中混入 API key、raw prompt、reasoning、绝对路径、URL token 或 MCP body
When 发事件、导出 bundle 或保存 fixture
Then adversarial corpus 中所有敏感值均不存在，只保留允许的 ref/hash/计数；private 模式输出严格少于 standard。

### BEH-ITEM-24-008 — sink 故障与 replay

Given telemetry sink 不可用而 audit sink 正常
When 普通业务完成
Then 业务可完成并报告 telemetry degraded。Given durable audit sink 不可用且关键 effect 待 commit，Then fail closed。Eval replay 遇到外部 Tool 时使用已记录终态或拒绝，不真正执行。

### BEH-ITEM-24-009 — pre-write secret scan

Given patch 含 synthetic API key/private key、scanner unavailable、规则漂移或内容在扫描后变化，When ITEM-13 尝试 commit，Then high-confidence/unavailable 分别 block/fail-closed，旧 receipt 因 fingerprint 不匹配失效，文件写入次数为零。Given可 override 的 warn，Then only same-hash one-shot approval 可放行，事件中无 secret 原文。

ACT-ITEM-24-009-A 只交付 `classifySecretScanV1`：普通正文 `allow`，高置信 canary `block`，超预算 `unavailable`。finding 无匹配原文。不实现 Port、ITEM-13 写闸或 warn override。控制顺序见 CTR-ITEM-24-010.1。

ACT-ITEM-24-009-B 在 classify 之后签发 Memory receipt：三 fingerprint、稳定 `ref`、`expiresAtMs` 字符串。content 漂移必须重扫。不查 Grant，不写 ITEM-13。控制顺序见 CTR-ITEM-24-010.2。

ACT-ITEM-24-002-C 用 `createMemorySecretScanner().scan` 包装 009-B issuer。不读文件系统，不实现 ITEM-13。

`WO-ITEM-13-004` 已 `ready/done`：Host commit 对缺失 decision 表 fail-closed（`SECRET_SCAN_REQUIRED`，writeCount=0，44/14）。这是消费 stub，不是 receipt 体复验，也不是 Memory receipt 当写闸。009 整页仍 blocked。

### BEH-ITEM-24-010 — requirement-aware release gate

Given 任一 P0 只有 plan 范围、缺 owner/CTR/BEH/非 `incomplete` WO/implementation/passed 必跑命令，或 Mock 被用来替代真实 Host，When 运行 M8 direct release check，Then 稳定 fail 并列出 exact gap。Given P1/P2 明确 gated/deferred/not_required，Then 保留 disposition 而不误报 implemented；相同 current docs/code/test/Git inputs 重复运行产生 byte-stable rows/digest。

### BEH-ITEM-24-011 — scanner receipt/ITEM-13 pre-write gate

Given `secret-scan-decision` missing/expired/block/unavailable、warn无same-hash override，或 pending content/target/ruleset任一 fingerprint漂移，When ITEM-13 file commit，Then mutation queue保持未写、Host write count=0并发出无secret原文的deny audit。Given allow或有效warn override，Then同 receipt只能授权绑定的exact pending bytes/target一次，不授权其他patch/path。

当前：Host-known 表 + unbound `lookup_allow` 已交付。`CTR-ITEM-24-020` leftover 交付三 fingerprint 绑定 + `lookup_allow_bound`。13-004 公共路径仍走 unbound `lookup_allow`（HOLD hash 后继）。warn override 与 ResultResource pending 仍未交付。Memory receipt 不能替代 Host-known 行。

### BEH-ITEM-24-015 leftover Host-known secret-scan 表

Given 同一 Host process 内 attested authority 已 `apply` 一行 `decision="allow"` 且 `nowMs < expiresAtMs`，When `lookup_allow(decisionId, revision, nowMs)`，Then Ok，无 content 原文。

Given 缺行、`restart()`、`decision="block"|"unavailable"`、或 `nowMs >= expiresAtMs`，When lookup_allow，Then `SECRET_SCAN_REQUIRED`。

Given apply extra `origin` / 空 `decisionId` / 非整数 `expiresAtMs`，When apply，Then `SECRET_SCAN_INPUT_INVALID` 且 persist=0。

Given 未 bind 的 transport，When authority_for / apply，Then `SECRET_SCAN_AUTHORITY_INVALID`。禁止 list。禁止新 command。13-004 commit 不在本行为。

### BEH-ITEM-24-016 leftover Host-known fingerprint bind

Given 九键 apply 已存三 fingerprint 且 `decision="allow"` 且 `nowMs < expiresAtMs`，When `lookup_allow_bound` 三 fingerprint 全等，Then Ok，无 content 原文。

Given 六键无指纹行、任一 fingerprint 不等、缺行、expired、block、或 `restart()`，When `lookup_allow_bound`，Then `SECRET_SCAN_REQUIRED`。

Given 九键 extra `origin` 或 fingerprint 非 `sha256:` + 64 小写 hex，When apply，Then `SECRET_SCAN_INPUT_INVALID` 且 persist=0。

禁止 list。禁止新 command。禁止改 `lookup_allow` 函数体。13-004 传 HOLD hash 不在本行为。

### BEH-ITEM-24-012 — audit before/after commit crash windows

Given auditBeforeCommit 事实的 sink append失败，When业务准备 commit，Then业务写/dispatch=0。Given auditAfterCommitRecoverable 业务commit后、audit receipt前崩溃，When重启，Then从ITEM-04 sourceEventRef幂等补投影；重复append返回同receipt，不能生成第二canonical event或从telemetry推断业务结果。

### BEH-ITEM-24-013 — validation freshness

Given required command 未运行、失败或结果来自另一 Git revision，When 生成 release verdict，Then 对应 row=`not_run|failed` 且 P0 不 pass。Given source、fixture、command argv 或 revision 变化，Then 必须重跑并列 exact gap，不能沿用旧绿色结果；相同 current inputs 重复运行 byte-stable。

### BEH-ITEM-24-014 — Nexus privacy/usage and UI exclusion

Given Nexus privacy/usage/diagnostic、`NX-EVL-*` eval/fixture/quality、Card action、completion evidence能力，When映射到SDK，Then只保留usage receipt、安全projection、privacy profile、deterministic eval、declarative action与exact evidence refs；产品analytics/dashboard/Card renderer/copy/Shell UI不进入本Item。每个exact feature仍需逐ID映射，Nexus退役/N/A不构成删除privacy/audit/eval/evidence runtime能力的证据。

### BEH-ITEM-24-017 — OBS-M2 gate判定

Given current M2 commands与consumer receipt完整且Blocker/P1=0，Then deterministic judge产pass。Given任一row缺失、失败、陈旧、wrong revision、Mock替代Host、deep import、workspace link或facade未绑定，Then fail且不沿用旧结果。Given RC/clean-consumer因toolchain不可用，Then 对应 mandatory row=`not_run` 且 overall=`not_run`，不得记pass。optional Host/Provider缺条件时`not_run`，不能替代 mandatory 证据。

### BEH-ITEM-24-018 — OBS-M3 gate判定

Given current M3 composition/source/consumer receipt完整且Blocker/P1=0，Then deterministic judge产pass。Given任一row缺失、失败、陈旧、wrong revision、Mock替代Host、deep import、workspace link或`local_agent` agent/tool/permissions facade未绑定，Then fail且不沿用旧结果。Given RC/clean-consumer因toolchain不可用，Then 对应 mandatory row=`not_run` 且 overall=`not_run`，不得记pass。optional Host/Provider缺条件时`not_run`，不能替代 mandatory 证据。不把 execute/activate-turn 缺失记为 pass。

### BEH-ITEM-24-019 — OBS-M3 inspect leftover-pin Runtime Core

Given current m3-runtime 含 `createM3StartSourceV1` 且无 `activateAgentTurnV1`，When `inspectM3Redlines`，Then `facadeBound=true`。Given `permissionProfile:`，Then `workspaceLink=false`。Given 真 `file:` / `workspace:` 协议，Then `workspaceLink=true`。Host command 增量=0。不声称 OBS-M3 overall pass 直到重跑。

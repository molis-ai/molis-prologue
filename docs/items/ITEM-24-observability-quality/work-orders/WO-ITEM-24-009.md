# WO-ITEM-24-009 技术任务书

> 本文件是 ACT-ITEM-24-009 的唯一父页，但整页逐任务设计尚未完成，不能用于开发。**不得把本页标 ready。** 不得把 `WO-ITEM-13-004` / `WO-ITEM-24-010-B` 整页标 ready。本轮不新建 `009-C`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-24` / `ACT-ITEM-24-009` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M8` |

## 当前结论

**不可开始开发整页。不得新建下一字母切片。**

独立切片 [`WO-ITEM-24-009-A`](./WO-ITEM-24-009-A.md) 已验收只读 Domain classify。独立切片 [`WO-ITEM-24-009-B`](./WO-ITEM-24-009-B.md) 已验收 Memory drift-safe receipt。相邻 Action [`WO-ITEM-24-002-C`](./WO-ITEM-24-002-C.md) 已验收 Port 包装该 issuer。写前扫描 **Memory 纵切**（classify → receipt → Port）已闭合。

009-A 已在，classify 半边不再重做。本轮只把前置已稳的 Memory 半边登记进 leftover，不把它们冒充整页写闸。`SecretScanDecisionReceipt` 的 ITEM-13 写闸消费、ResultResource pending、warn/override Grant、Host journal 仍开，且各自绑着未稳外国 owner。再切 `assertWriteGate` / `warn` / `pendingContentRef` 只会变成单个纯函数微 WO，且解不开 `BLOCK-13-004-04`。

**本页仍 `incomplete/blocked`。** 13-004 commit 仍等写闸 receipt；那半边不在本轮关闭。

## 0. Leftover / blocker

| Blocker | 当前缺口 | 唯一 owner | 本页状态 |
|---|---|---|---|
| `BLOCK-24-009-01` 只读 classify | `classifySecretScanV1`：`allow\|block\|unavailable`；finding 无原文；超预算 `unavailable` | ITEM-24 / [`009-A`](./WO-ITEM-24-009-A.md) | **closed**（009-A accepted）。`warn` 本刀不产出 |
| `BLOCK-24-009-02` Memory drift-safe receipt | `issueSecretScanDecisionV1`：三 fingerprint、稳定 `ref`、`expiresAtMs`；content 漂移必须重扫 | ITEM-24 / [`009-B`](./WO-ITEM-24-009-B.md) | **closed**（009-B accepted）。无 `pendingContentRef` / owner / proposal / policy version / `overrideApprovalRef` |
| `BLOCK-24-009-03` SecretScanner Port | `createMemorySecretScanner().scan` 包装 009-B issuer | ITEM-24 / [`002-C`](./WO-ITEM-24-002-C.md) | **adjacent closed**。属 ACT-002，不归本页 leftover，不解写闸 |
| `BLOCK-24-009-04` ITEM-13 写闸消费 | commit 要读 receipt 体：`decision=allow`、未过期，且 owner / proposal / content / policy version 全匹配；失败 write=0 | ITEM-13 / WO-ITEM-13-004 | **open。** 13-004 整页仍等 12-005 lease、16-001 Host checkpoint、10-003 Grant、13-005 queue、ITEM-02 file-write。004-B 只绑 `secretScanDecisionRef` 形状，不读 receipt。本页不得调 classify 当写闸，不得发明 Host write=0 证明 |
| `BLOCK-24-009-05` ResultResource pending | CTR-013 要 `pendingContentRef`；scanner 只读已授权 pending bytes，禁止任意文件系统 | ITEM-04 / 后继 ResultResource | **open。** 009-B / 002-C 明确禁止 ResultResource / `/session/`。本页不得发明第四资源权威 |
| `BLOCK-24-009-06` warn / one-shot override | `warn` + same-hash `overrideApprovalRef`；Grant mint 仍开 | ITEM-10 / WO-ITEM-10-003 | **open。** 009-A/B 不产出 `warn`。不得把 block 改写成可 override |
| `BLOCK-24-009-07` Host journal durable receipt | Memory receipt ≠ Host 安全证据 | ITEM-02 / 24-008 leftover | **open。** 008 已声明 Host journal 后置。不得把 009-B / 002-C 成功称为 Host 写闸 |

### 2026-08-18 为何不冻 009-C

1. 可独立观察且前置已稳的半边只剩 classify / Memory receipt / Port。前两刀已验收；Port 已由 002-C 关闭。再切 classify 违反「已有 009-A 不要重做」。
2. 写闸断言会是单个纯函数微 WO。`AGENTS.md` 禁止为同一 Action 再开微函数切片。BEH-011 的 write=0、mutation queue、deny audit 都在 ITEM-13 commit 路径，本页 Memory 测不了。
3. owner / proposal fingerprint / policy version 会随 13-004 Host commit、12-005 lease、10-003 Grant 漂移。现在冻 exact 键等于提前设计不稳定后继。
4. 13-004 leftover 写明：不依赖 lease 的 Domain 信封已抽完；下一刀若仍等 12-005，不要再切微 Domain。本页同样：Memory 纵切已抽完，不要再切 `assertSecretScanWriteGateV1`。
5. 用户硬规则：不得把 24-009 / 13-004 / 010-B 整页标 ready。本页 leftover 更新不解 `BLOCK-13-004-04`。

### 为何不能把整页标 ready

1. CTR-010 / CTR-013 整页仍要 ResultResource 输入、`warn` override、ITEM-13 写入前复验与 Host durable receipt。009-A/B 只覆盖 string content + Memory receipt。
2. VAL-ITEM-24-003 的 `item-13-prewrite-gate.test.ts` 证明的是 13 消费后的 zero-write，不是 009-B focused 绿。
3. 13-004 commit 信封已冻 `secretScanDecisionRef` 形状，但 lookup receipt 体、same-command 复验、touch 仍开。
4. Memory ≠ Host。010-A 只装配五键，不解本页写闸；010-B 仍 blocked。

## 1. 功能与目标（整页候选，未冻）

Issue exact pre-write secret-scan decisions and drift-safe receipts.

> 009-A 只冻 classify。009-B 只冻 Memory receipt。上句仍是整页候选，不代表 Contract 已冻结。

## 2. 必要背景与系统边界

整页仍待设计。已冻结半边只在 [`009-A`](./WO-ITEM-24-009-A.md) 与 [`009-B`](./WO-ITEM-24-009-B.md)。相邻 Port 在 [`002-C`](./WO-ITEM-24-002-C.md)。

明确整页本轮不做：ITEM-13 Host commit / write=0、ResultResource pending、warn/override Grant、Host journal、把 009 / 13-004 / 010-B 标 ready、改 roadmap、改 `packages/**` / `crates/**`。

N/A 于本 leftover 更新：12-005 产品接线、27-008、OS sandbox。禁止把 Memory receipt 冒充 Host 写闸。

## 3. 架构位置与调用链

整页目标链仍是 Item `plan.md` ACT-009：scan pending → immutable receipt → ITEM-13 commit 前复验 → missing/stale/block/unavailable/drift 则 write=0。

已闭合的 Memory 链：

```text
classifySecretScanV1({content})
→ issueSecretScanDecisionV1({content,targetId,nowMs})
→ createMemorySecretScanner().scan(input)
```

后续链未冻：ResultResource 读 pending → 写闸断言绑定 owner/proposal/policy version → ITEM-13 same-command 复验 → Host write 或 0。

## 4. 技术逻辑

整页未冻。禁止实现者补猜写闸函数、ResultResource 读取、Grant 查找、Host journal 或 ITEM-13 mutation queue。

已验收文件 owner 仍是 009-A / 009-B / 002-C 各自 allowlist。本页不得扩大到 `host/**`、`public/**`、ITEM-13、`file_mutation.rs`。

## 5. Contract

整页仍消费草稿 CTR-ITEM-24-010 / CTR-ITEM-24-013。已冻子集见 CTR-ITEM-24-010.1（009-A）与 CTR-ITEM-24-010.2 / CTR-013 Memory 半边（009-B）。执行者不得自行补 `pendingContentRef`、`warn`、`overrideApprovalRef` 产品语义，也不得把 009-B 的 `SecretScanDecisionReceiptV1` 改成 CTR-013 全量类型。

## 6. 行为与边界

整页未冻。适用已验收 BEH-009 无原文子集。BEH-011 的 ITEM-13 write=0 / deny audit 仍归 13-004 后继。009-A / 009-B 产品 allowlist 不得被本页扩大到 Host/crate。

## 7. 验收

整页无开工命令。009-A / 009-B / 002-C 的门只证明 Memory 纵切，不能当本页 DoD，也不能关闭 `VAL-ITEM-24-003` 的 `item-13-prewrite-gate.test.ts`。

## 8. 失败与恢复

当前任何整页产品写入都属于越界。需要 ITEM-13 write touch / ResultResource pending / warn override / Host journal / 把 009、13-004 或 010-B 整页标 ready 时停止。

## 9. 开工顺序

1. 009-A / 009-B 已 `ready / done / accepted`。002-C 已验收相邻 Port。
2. 外国 04～07 关闭前，本页保持 `incomplete/blocked`。不新建 009-C。
3. 只有本页页首同时为 `ready / ready` 时，才允许领取写闸消费或 ResultResource 产品。

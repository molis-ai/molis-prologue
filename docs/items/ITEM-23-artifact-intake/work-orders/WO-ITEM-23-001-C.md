# WO-ITEM-23-001-C Artifact publication domain（draft|published|archived，无转移）

> 本页是 ACT-ITEM-23-001 的 **001-C** 唯一开工入口。实现者只读本页、CTR-ITEM-23-013、以及 `ArtifactSnapshot.publication` 三字面。不得从 001-A 整页 registry、001-B built-in type 或 persist 补猜 execute。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-23` / `ACT-ITEM-23-001` 切片 `23-001-C` / `CTR-ITEM-23-013` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M7` |
| 覆盖 | 纯 Domain `classifyArtifactPublicationV1`：闭集 `{ publication }`。**不覆盖** `draft→published→archived` 转移、001-A registry、001-B type |
| 已完成前置 | 无产品代码前置。只读 CTR-ITEM-23-003 错误表 |
| 直接后继 | [`WO-ITEM-23-001-CORE`](./WO-ITEM-23-001-CORE.md) 领取 snapshot 核心信封。001-A / 001-B 整页仍 blocked。不得把 23-001-A / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` publication 分类；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `publication = draft \| published \| archived` | **closed**（本页收窄到 `ARTIFACT_SCHEMA_INVALID`） |
| `02` `draft→published→archived` 转移表 / persist | **out of scope** |
| `03` 001-A extensible type registry / 001-B built-in DTO | **out of scope** |
| `04` 10-002 / 08-004 / 23-001-A 整页 | **out of scope** |

**最终验收：`ACCEPT`。** focused 8/8；allowlist tsc 0；`git diff --check` 0。主 Session scoped self-review Blocker/P1=`0/0`。001-A / 001-B 整页仍 `incomplete/blocked`。

**已完成。** 不得实现转移表 / persist / type registry。不得把 001-A / 001-B 整页或 10-002 / 08-004 标 ready。未知字面与 extra-key 只发 `ARTIFACT_SCHEMA_INVALID`。

## 1. 功能与目标

给 Artifact snapshot 一条同步 Domain 分类：closed `{ publication }` → 冻结字面量或稳定错误。不写 persist，不算 digest，不读 Date。

合同已写死：

- `publication ∈ draft | published | archived`
- 本切片把未知字面钉到已有码 `ARTIFACT_SCHEMA_INVALID`，不发明 `ARTIFACT_PUBLICATION_INVALID`
- 本切片不发 `ARTIFACT_TYPE_UNKNOWN`（那是 type registry 码）

extra-key / 缺字段 / 未知字面 / 禁止键 `fields` / `relations` / `fingerprint` / `callback` / `execute` / `grant` / `path` / `typeRef` → `ARTIFACT_SCHEMA_INVALID`。

成功 `{ status:"ok", value:{ publication } }`，递归 freeze。

### 1.1 非目标

转移表；001-A registry；001-B built-in type；public facade。

## 2. 必要背景与系统边界

`ArtifactSnapshot.publication` 已写死三字面。行为段写 `draft→published→archived`。转移边与 persist 仍归 001-A / 003。本刀只分类字面量。

CTR-ITEM-23-003 已命名 `ARTIFACT_SCHEMA_INVALID`。ITEM-23 独占 `packages/sdk/src/artifact/**` 与 `packages/sdk/test/item-23/**`。本刀产品代码只落在该 allowlist。

## 3. 架构位置与调用链

```text
classifyArtifactPublicationV1({ publication })
→ decode 闭集
→ draft | published | archived
→ frozen { publication } 或 ARTIFACT_SCHEMA_INVALID
```

无 I/O、无 Promise、无 `Date`。不 import ITEM-19 / ITEM-32。

### 3.1 只读 accepted source

`ArtifactSnapshot.publication`；CTR-ITEM-23-003。禁止发明 `ARTIFACT_PUBLICATION_INVALID`。禁止占用 `FX-ITEM-23-001`～`013`。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-23-artifact-intake/contract.md
docs/items/ITEM-23-artifact-intake/behavior.md
docs/items/ITEM-23-artifact-intake/README.md
docs/items/ITEM-23-artifact-intake/work-orders/WO-ITEM-23-001-C.md
packages/sdk/src/artifact/domain/publication.ts
packages/sdk/test/fixtures/item-23/publication.v1.json
packages/sdk/test/item-23/p0/publication.test.ts
```

禁止改 001-A / 001-B 页首为 ready；禁止改 08/10/12/13/19/32 产品文件。

root 闭集：`publication`。

## 5. Contract

### CTR-ITEM-23-013

**Surface：** `packages/sdk/src/artifact/domain/publication.ts#classifyArtifactPublicationV1`。无 public export。

**输入 / 输出：** closed `{ publication }` → frozen `{ publication }` 或 `{ status:"error", code }`。

**稳定错误：** `ARTIFACT_SCHEMA_INVALID`。本切片不发 `ARTIFACT_TYPE_UNKNOWN` / `ARTIFACT_RELATION_INVALID`。

**Mock / 消费方：** focused `FX-ITEM-23-014`。后继 003 publication mutation。Memory ≠ Host。

**版本：** `1`。把转移表 / persist / 001-A 整页放进本切片，或把 23-001-A / 10-002 / 08-004 标 ready，均须 review。

## 6. 行为与边界

每输入结果唯一。N/A：Store、Host、Clock。无 `Date`。不写 persist。

## 7. 验收

`publication.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-23-014",contractVersion:1,cases:[...]}`。至少：`draft` 合法、`published` 合法、`archived` 合法、未知字面非法、extra-key。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-23/p0/publication.test.ts
git diff --check -- packages/sdk/src/artifact/domain/publication.ts packages/sdk/test/fixtures/item-23/publication.v1.json packages/sdk/test/item-23/p0/publication.test.ts
```

DoD：仅本切片；transition/persist=0；001-A / 001-B 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要转移表 / persist / type registry，或把 23-001-A / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 001-A / 001-B 页首。

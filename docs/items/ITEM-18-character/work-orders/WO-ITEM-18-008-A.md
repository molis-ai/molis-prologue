# WO-ITEM-18-008-A Character catalog install persist-intent Domain

> 本页是 ACT-ITEM-18-008 的 **008-A** 唯一开工入口。实现者只读本页、CTR-ITEM-18-033、已验收 [`001-OWNER`](./WO-ITEM-18-001-OWNER.md)、CTR-ITEM-18-011 leftover catalog。这是一份可独立观察的 **组合 Domain** 切片：注入 catalog 条目 + digest/license/latest 预检 + **必须调用** 001-OWNER `create`。**不是** live catalog Port。**不是** builtin adapter。**不是** 再 classify 一次。**不是** 发明 catalog fingerprint tag。**不得把 18-001 / 18-003 / 18-008 整页标 ready。** 不得改 001-OWNER / 003-* 产品。不得占用 `FX-ITEM-18-001`～`026`。字母是 **`A`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-008` 切片 `18-008-A` / `CTR-ITEM-18-033` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 10/10 + 001-OWNER 6/6；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `intersectAndPrepareCharacterCatalogInstallV1`。**不覆盖** Store、live Port、builtin catalog、008 整页 |
| 已完成前置 | `WO-ITEM-18-001-OWNER` `done/accepted`。008 / 003 整页仍 blocked |
| 直接后继 | [`WO-ITEM-18-008-B`](./WO-ITEM-18-008-B.md) 领取注入 list/resolve。003 persist 仍复用 001-OWNER `create` 行。008 / 001 / 003 整页仍 blocked |
| 迁移分类 | `适配复用` CTR-011 install 预检 + 必须调用 001-OWNER create；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 001-OWNER create persist-intent | **closed**（本刀调用，不复制 draft/fingerprint） |
| `02` live `CharacterCatalogSourcePort` / builtin adapter / 签名验算 | **out of scope** |
| `03` `modelBinding` / effort / sandbox / policy 求交 | **out of scope** |
| `04` 18-001 / 003 / 008 整页 / classify 微 WO | **out of scope** |

本页关闭 003 leftover 的 **catalog install persist-intent Domain 半边**。live catalog Port / builtin adapter 仍开。不把 008 标 ready。`disabled→tombstoned` persist-from-disabled 是 003-D + DELETE-B 测试双胞胎，07-009 已否决，本刀不解。

## 1. 功能与目标

调用方注入一份 catalog 条目值和 install 命令。预检通过后委托普通 create：同一组 owner / draft / key 永远得到与直接 001-OWNER `create` 相同的 persist-intent，或稳定拒绝且 persist-intent=0。

合同：catalog 默认未装配；install 复验 exact entry/digest/provenance/license 后委托普通 `create`；不回退同名 `latest`；不得携带 callback / credential / auto-enable。本刀不读 Port。

根闭集恰好四键：`runtimeOwner`、`command`、`install`、`catalogEntry`。

- `command` 必须是 `"install"`
- `runtimeOwner` 规则同 001-OWNER
- `install` 闭集：`catalogEntryRef`、`expectedDigest`、`idempotencyKey`
- `catalogEntry` 闭集：`ref`、`semanticVersion`、`safeMetadata`、`draft`、`contentDigest`、`provenance`、`licenseId`。**install 必须有 draft**（无 draft 只能 list/resolve，本刀不解）
- `catalogEntryRef` / `catalogEntry.ref`：kind=`character-catalog-entry`；三键闭集；二者 `(kind,id,revision)` 必须相等
- `id` 或 `semanticVersion` 等于 `"latest"` → `CHARACTER_CATALOG_ENTRY_INVALID`
- `semanticVersion`：非空 string，UTF-8 `1..64`，无 NUL /  unpaired surrogate。不发明 semver 解析器
- `contentDigest` / `expectedDigest`：只验 `sha256:`+64 小写 hex 形。**禁止计算 SHA**
- 两 digest 形合法但不相等 → `CHARACTER_CATALOG_ENTRY_STALE`
- `provenance`：UTF-8 `1..1024`，无 NUL
- `licenseId`：UTF-8 `1..64`，无 NUL，非空
- `safeMetadata` 闭集：`name` 必有 UTF-8 `1..256`；可选 `role` / `description` UTF-8 `0..1024`
- `draft` 闭集同 001-OWNER：`name` + 三数组必有；可选 `role` / `description` / `promptRef` / `developerInstructionsRef` / `memoryPolicyRef`
- `safeMetadata.name` 必须等于 `draft.name`；`role` / `description` 两边同现且相等，或两边都不出现
- 根 extra-key / 缺键 / 非法 owner / 非法 command → `CHARACTER_INPUT_INVALID`，OWNER=0
- catalogEntry / install / safeMetadata / draft extra-key（含 `callback` / `credential` / `grant` / `autoEnable` / `modelBinding` / `latest` 字段）→ `CHARACTER_CATALOG_ENTRY_INVALID`，OWNER=0
- 畸形 digest / 缺 draft / latest / license 空 / metadata≠draft → `CHARACTER_CATALOG_ENTRY_INVALID`
- **必须**调用 `intersectAndPrepareCharacterWriteV1({ runtimeOwner, command:"create", create:{ ...draft, idempotencyKey } })`。不传 `current`。不复制 fingerprint tag
- OWNER 错误原样返回（`CHARACTER_INPUT_INVALID` / `IDEMPOTENCY_CONFLICT`）
- 成功 persist-intent 就是 OWNER `create` 行：`command="create"`、`revision=1`。禁止新 command / 新 tag
- 成功结果另带只读 `catalogEntryRef` + `contentDigest`（不写入 persist-intent，避免 003-A 扩行）
- 无 `Date`；不 import `host/` / `storage/` / `session/**` / `agent/**` / `memory/**` / `skill/**` / `tool/**` / `model/domain` / `policy/`
- 不发 `CHARACTER_CATALOG_UNAVAILABLE`（那是 live Port）

成功：

```text
{
  status: "accepted",
  owner, state: "active", revision: 1, inputFingerprint,
  persistIntent,          // 001-OWNER create 行
  catalogEntryRef,
  contentDigest
}
```

### 1.1 非目标

live Port / builtin adapter / 签名或 license 表验算；Store / 003 persist；`modelBinding` / effort / sandbox；states 过滤；`disabled→tombstoned` 测试双胞胎；发明 `prologue.character.catalog.v1`；把 001 / 003 / 008 整页标 ready。

## 2. 必要背景与系统边界

ITEM-18 独占 `character/**`。Domain 只许同域或 kernel。catalog 条目是注入值，不是 live checkout。install 的 durable 行仍是普通 Character create；本刀只做预检 + 委托。架构 `classifyPath` 只认 `character/domain/`，不把本刀写进 `adapters/builtin-catalog.ts`。

## 3. 架构位置与调用链

```text
intersectAndPrepareCharacterCatalogInstallV1({
  runtimeOwner, command:"install", install, catalogEntry
})
→ 根闭集
→ catalogEntry / digest / license / latest / metadata∩draft
→ intersectAndPrepareCharacterWriteV1({ command:"create", create })
→ OWNER 错误原样返回
→ accepted create persist-intent + catalogEntryRef + contentDigest
```

无 public facade。无 Promise。无 `Date`。无 Port。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-008.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-008-A.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-003.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/character/domain/catalog-install.ts
packages/sdk/test/fixtures/item-18/catalog-install.v1.json
packages/sdk/test/item-18/p0/catalog-install.test.ts
```

禁止改 001-OWNER / 003-* 产品。禁止占用 `FX-ITEM-18-001`～`026`。禁止把 001 / 003 / 008 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键（根与子对象）：`execute` / `path` / `cursor` / `permissionSnapshot` / `createdAt` / `updatedAt` / `queryFingerprint` / `owner` / `appId` / `subjectId` / `ownerFingerprint` / `latest` / `current` / `modelBinding` / `modelReasoningEffort` / `sandboxMode` / `permissionProfileRef` / `callback` / `credential` / `grant` / `autoEnable` / `uiCopy` / `productCopy`。

## 5. Contract

### CTR-ITEM-18-033

**Surface：** `packages/sdk/src/character/domain/catalog-install.ts#intersectAndPrepareCharacterCatalogInstallV1`。无 public export。

**输入 / 输出：** 上列闭集 → accepted OWNER `create` persist-intent + `catalogEntryRef` + `contentDigest`。

**稳定错误：** `CHARACTER_INPUT_INVALID`、`CHARACTER_CATALOG_ENTRY_INVALID`、`CHARACTER_CATALOG_ENTRY_STALE`、`IDEMPOTENCY_CONFLICT`。不发 `CHARACTER_CATALOG_UNAVAILABLE` / `CHARACTER_NOT_FOUND`。

**Mock / 消费方：** focused `FX-ITEM-18-027`。001-OWNER 回归。后继 003 可把本刀 persist-intent 交给 003-A。不要冻 008 整页。

**版本：** `1`。live Port / Store / 标 008 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。digest 只验注入形。

## 7. 验收

`catalog-install.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-027",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-install` | 合法条目 → accepted，`persistIntent.command=create`，`revision=1` |
| `extra-key` | 根 extra → `CHARACTER_INPUT_INVALID` |
| `digest-mismatch` | 两 digest 形合法但不等 → `CHARACTER_CATALOG_ENTRY_STALE` |
| `latest-id` | `ref.id="latest"` → `CHARACTER_CATALOG_ENTRY_INVALID` |
| `missing-draft` | 无 `draft` → `CHARACTER_CATALOG_ENTRY_INVALID` |
| `extra-callback` | catalogEntry 含 `callback` → `CHARACTER_CATALOG_ENTRY_INVALID` |

另证：`safeMetadata.name` ≠ `draft.name` → `CHARACTER_CATALOG_ENTRY_INVALID`；源码含 `intersectAndPrepareCharacterWriteV1` 调用；不得含 `sha256Digest` / `readFile` / `new Date` / `AtomicStore` / `from "../../memory` / `from "../../skill`。001-OWNER 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/catalog-install.test.ts packages/sdk/test/item-18/p0/owner-cas.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/character/domain/catalog-install.ts packages/sdk/src/character/domain/owner-cas.ts packages/sdk/test/item-18/p0/catalog-install.test.ts
git diff --check -- packages/sdk/src/character/domain/catalog-install.ts packages/sdk/test/fixtures/item-18/catalog-install.v1.json packages/sdk/test/item-18/p0/catalog-install.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain persist-intent；必须调用 001-OWNER；I/O=0；不计算 SHA
- [x] 合法 install → OWNER create；digest 漂移 STALE；latest / 缺 draft / callback 为 ENTRY_INVALID
- [x] 不改 001-OWNER / 003 产品；001 / 003 / 008 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 live Port / Store / `modelBinding`，或把 001 / 003 / 008 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。008 整页保持 blocked。

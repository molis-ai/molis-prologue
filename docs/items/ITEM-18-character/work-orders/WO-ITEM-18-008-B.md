# WO-ITEM-18-008-B Character catalog source Domain（注入 list/resolve，无 live Port）

> 本页是 ACT-ITEM-18-008 的 **008-B** 唯一开工入口。实现者只读本页、CTR-ITEM-18-034、已验收 [`008-A`](./WO-ITEM-18-008-A.md)、[`001-A`](./WO-ITEM-18-001-A.md)、CTR-ITEM-18-011 leftover catalog。这是一份可独立观察的 **组合 Domain** 切片：注入 catalog 表 + `assembled` 门 + **必须调用** 001-A `limit` + exact resolve。**不是** live catalog Port。**不是** 008-A 再包一层。**不是** install。**不是** 发明 catalog fingerprint tag。**不得把 18-001 / 18-003 / 18-008 整页标 ready。** 不得改 008-A / 001-A / 001-OWNER / 003-* 产品函数体。不得占用 `FX-ITEM-18-001`～`027`。字母是 **`B`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-18` / `ACT-ITEM-18-008` 切片 `18-008-B` / `CTR-ITEM-18-034` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT-WITH-P2`（draft 数组已补 freeze）；Blocker/P1/P2=`0/0/0`；focused 15/15 + 001-A 7/7 + 008-A 10/10；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `queryCharacterCatalogSourceV1`。**不覆盖** install、Store、live Port、签名验算、008 整页 |
| 已完成前置 | `WO-ITEM-18-008-A` `done/accepted`；`WO-ITEM-18-001-A` `done/accepted`。008 / 003 / 001 整页仍 blocked |
| 直接后继 | live Port / 签名验算仍开。008 / 001 / 003 整页仍 blocked |
| 迁移分类 | `适配复用` CTR-011 list/resolve + 001-A limit；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-011 list/resolve + `CHARACTER_CATALOG_UNAVAILABLE` + 001-A `limit 1..200` | **closed**（本刀 leftover 钉） |
| `02` live `CharacterCatalogSourcePort` / 签名或 license 表验算 | **out of scope** |
| `03` install / 008-A OWNER create / digest STALE | **out of scope** |
| `04` catalog cursor codec / Host adapter wiring | **out of scope** |
| `05` 18-001 / 003 / 008 整页 / classify 微 WO | **out of scope** |

本页关闭 008 leftover 的 **builtin catalog list/resolve Domain 半边**（注入表，不读网）。不把 008 标 ready。live Port / 签名验算仍开。

## 1. 功能与目标

调用方注入一份 catalog 表和一条 list/resolve 查询。未装配一律 `CHARACTER_CATALOG_UNAVAILABLE`。已装配则按 exact ref 读回只读 descriptor，或按 `limit` 交 first page。不写 Character registry，不 install，不读 `Date`。

合同：catalog 默认未装配且不自动 install/create；list/resolve 只读；不回退同名 `latest`；缺失/离线返回 `CHARACTER_CATALOG_UNAVAILABLE`；畸形条目返回 `CHARACTER_CATALOG_ENTRY_INVALID`。本刀不读 Port。

### 1.1 leftover 钉

根允许键：`catalog`、`command`、`list`、`resolve`。必有 `catalog` 与 `command`。

- `command` ∈ `"list" | "resolve"`。其它字面 → `CHARACTER_INPUT_INVALID`
- `command="list"`：必须有 `list`、禁止 `resolve`
- `command="resolve"`：必须有 `resolve`、禁止 `list`

`catalog` 两变体：

- `{ assembled: false }`：禁止 `entries`
- `{ assembled: true, entries }`：`entries` 必有

`entries`：`Array.prototype`、dense、own keys 仅下标+`length`，长度 leftover 钉 `0..200`。超长 / 非 dense → `CHARACTER_CATALOG_ENTRY_INVALID`。成员 `(kind,id,revision)` 必须唯一；重复 → `CHARACTER_CATALOG_ENTRY_INVALID`。

每条 entry 允许键：`ref`、`semanticVersion`、`safeMetadata`、`contentDigest`、`provenance`、`licenseId`、可选 `draft`。**list/resolve 允许无 draft**（与 008-A install 必须有 draft 相对）。

- `ref`：kind=`character-catalog-entry`；三键闭集；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；revision `1..2147483647` 非 `-0`
- `id` 或 `semanticVersion` 等于 `"latest"` → `CHARACTER_CATALOG_ENTRY_INVALID`
- `semanticVersion`：非空 string，UTF-8 `1..64`，无 NUL / unpaired surrogate。不发明 semver 解析器
- `contentDigest`：只验 `sha256:`+64 小写 hex 形。**禁止计算 SHA**。本刀无 `expectedDigest`，不发 `CHARACTER_CATALOG_ENTRY_STALE`
- `provenance`：UTF-8 `1..1024`，无 NUL
- `licenseId`：UTF-8 `1..64`，无 NUL，非空
- `safeMetadata` 闭集：`name` 必有 UTF-8 `1..256`；可选 `role` / `description` UTF-8 `0..1024`
- 若有 `draft`：闭集同 008-A；`name` + 三数组必有；`safeMetadata.name` 必须等于 `draft.name`；`role` / `description` 两边同现且相等，或两边都不出现。三数组 dense `0..128`，**不**解码数组成员（那是 OWNER leftover）

`list` 闭集恰好 `{ limit }`。**必须**调用 `validateCharacterListLimitV1({ limit })`。001-A 错误原样 `CHARACTER_INPUT_INVALID`。禁止键 `cursor`（不编解码 catalog cursor）。

`resolve` 闭集恰好 `{ ref }`。`ref` 规则同上。查询 `ref.id="latest"` → `CHARACTER_CATALOG_ENTRY_INVALID`。畸形查询 ref → `CHARACTER_INPUT_INVALID`。

优先级：根信封 → command 互斥 → catalog 表 → 查询 → `assembled=false` 才发 `CHARACTER_CATALOG_UNAVAILABLE`。坏查询不得被 UNAVAILABLE 盖住。

- 根 extra-key / 缺 `catalog`/`command` / 非法 command / 同时带 list+resolve → `CHARACTER_INPUT_INVALID`
- catalog extra / `assembled` 非布尔 / 未装配却带 `entries` / 已装配缺 `entries` → `CHARACTER_INPUT_INVALID`
- entry extra（含 `callback` / `credential` / `grant` / `autoEnable` / `latest` 字段）→ `CHARACTER_CATALOG_ENTRY_INVALID`
- **禁止**调用 `intersectAndPrepareCharacterCatalogInstallV1` / `intersectAndPrepareCharacterWriteV1` / `sha256Digest`
- 无 `Date`；不 import `host/` / `storage/` / `session/**` / `agent/**` / `memory/**` / `skill/**` / `tool/**` / `model/domain` / `policy/`
- 不发 `CHARACTER_CATALOG_ENTRY_STALE` / `CHARACTER_NOT_FOUND` / `IDEMPOTENCY_CONFLICT`

`assembled=false` 且查询合法 → `CHARACTER_CATALOG_UNAVAILABLE`。

`command="list"` 且已装配：按输入序取前 `limit` 条，**永远省略** `nextCursor`（不发明 cursor 字节）。空表合法，`items=[]`。

`command="resolve"` 且已装配：精确匹配 `(kind,id,revision)`。命中返回该条；未命中 → `CHARACTER_CATALOG_UNAVAILABLE`。禁止 silent latest。

成功：

```text
{ status: "ok", command: "list", assembled: true, items }
{ status: "ok", command: "resolve", assembled: true, entry }
```

递归 freeze。只回写出现过的 entry 键。

### 1.2 非目标

live Port / 签名或 license 表验算；install / 008-A / OWNER create；Store / 003 persist；catalog cursor codec；Host adapter 接线；发明 `prologue.character.catalog.v1`；把 001 / 003 / 008 整页标 ready。

## 2. 必要背景与系统边界

ITEM-18 独占 `character/**`。Domain 只许同域或 kernel。catalog 表是注入值，不是 live checkout。008-A 关 install persist-intent；本刀关只读 source。架构 `classifyPath` 只认 `character/domain/`，不把本刀写进 `adapters/builtin-catalog.ts`。

## 3. 架构位置与调用链

```text
queryCharacterCatalogSourceV1({ catalog, command, list?|resolve? })
→ 根闭集 + command 互斥
→ catalog assembled / entries
→ list: validateCharacterListLimitV1({ limit })
   resolve: ExactRef
→ assembled=false → CHARACTER_CATALOG_UNAVAILABLE
→ first page 或 exact entry
```

无 public facade。无 Promise。无 Port。无 I/O。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-18-character/contract.md
docs/items/ITEM-18-character/behavior.md
docs/items/ITEM-18-character/README.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-008.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-008-A.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-008-B.md
docs/items/ITEM-18-character/work-orders/WO-ITEM-18-003.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/character/domain/catalog-source.ts
packages/sdk/test/fixtures/item-18/catalog-source.v1.json
packages/sdk/test/item-18/p0/catalog-source.test.ts
```

禁止改 008-A / 001-A / 001-OWNER / 003-* 产品函数体。禁止占用 `FX-ITEM-18-001`～`027`。禁止把 001 / 003 / 008 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。

禁止键（根与子对象）：`execute` / `path` / `cursor` / `permissionSnapshot` / `createdAt` / `updatedAt` / `queryFingerprint` / `owner` / `appId` / `subjectId` / `ownerFingerprint` / `latest` / `current` / `modelBinding` / `modelReasoningEffort` / `sandboxMode` / `permissionProfileRef` / `callback` / `credential` / `grant` / `autoEnable` / `uiCopy` / `productCopy` / `expectedDigest` / `idempotencyKey` / `install` / `runtimeOwner`。

## 5. Contract

### CTR-ITEM-18-034

**Surface：** `packages/sdk/src/character/domain/catalog-source.ts#queryCharacterCatalogSourceV1`。无 public export。

**输入 / 输出：** 上列闭集 → frozen list page 或单条 entry。

**稳定错误：** `CHARACTER_INPUT_INVALID`、`CHARACTER_CATALOG_ENTRY_INVALID`、`CHARACTER_CATALOG_UNAVAILABLE`。不发 `CHARACTER_CATALOG_ENTRY_STALE` / `CHARACTER_NOT_FOUND`。

**Mock / 消费方：** focused `FX-ITEM-18-028`。001-A 与 008-A 回归。后继 live Port 可复用本刀表。不要冻 008 整页。

**版本：** `1`。live Port / cursor codec / 标 008 ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network、secret。无 `Date`。无 Promise。并发：纯函数。不 persist。digest 只验注入形。catalog 写入 Character registry = 0。

## 7. 验收

`catalog-source.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-18-028",contractVersion:1,cases:[...]}`。至少：

| id | expected |
|---|---|
| `legal-list` | 已装配一条 → `ok`，`items.length=1`，无 `nextCursor` |
| `legal-resolve` | 同表 exact ref → `ok`，回该条 |
| `unassembled` | `assembled=false` 且查询合法 → `CHARACTER_CATALOG_UNAVAILABLE` |
| `extra-key` | 根 extra → `CHARACTER_INPUT_INVALID` |
| `latest-id` | resolve `ref.id="latest"` → `CHARACTER_CATALOG_ENTRY_INVALID` |
| `missing-entry` | 已装配但 ref 不在表内 → `CHARACTER_CATALOG_UNAVAILABLE` |
| `extra-callback` | entry 含 `callback` → `CHARACTER_CATALOG_ENTRY_INVALID` |

另证：无 draft 的 resolve 合法；`limit=201` 走 001-A 发 `CHARACTER_INPUT_INVALID`；源码含 `validateCharacterListLimitV1` 调用；不得含 `intersectAndPrepareCharacterCatalogInstallV1` / `intersectAndPrepareCharacterWriteV1` / `sha256Digest` / `readFile` / `new Date` / `AtomicStore` / `from "../../memory` / `from "../../skill`。001-A 与 008-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-18/p0/catalog-source.test.ts packages/sdk/test/item-18/p0/list-limit.test.ts packages/sdk/test/item-18/p0/catalog-install.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/character/domain/catalog-source.ts packages/sdk/src/character/domain/list-limit.ts packages/sdk/test/item-18/p0/catalog-source.test.ts
git diff --check -- packages/sdk/src/character/domain/catalog-source.ts packages/sdk/test/fixtures/item-18/catalog-source.v1.json packages/sdk/test/item-18/p0/catalog-source.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain list/resolve；必须调用 001-A；不调 008-A / OWNER；I/O=0；不计算 SHA
- [x] 未装配 / miss → `UNAVAILABLE`；latest / callback → `ENTRY_INVALID`；无 draft 合法
- [x] 不改 008-A / 001-A 产品；001 / 003 / 008 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 live Port / 签名验算 / cursor codec / install，或把 001 / 003 / 008 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。008 整页保持 blocked。

# WO-ITEM-22-001-TICKET Plugin install intent 核心信封 Domain（无 hash / 无 permissionDiff / 无 persist）

> 本页是 ACT-ITEM-22-001 的 **001-TICKET** 唯一开工入口。实现者只读本页、CTR-ITEM-22-018、公共类型 `PluginInstallIntent` 的 `ref`/`policyRevision`/`expiresAt`、20-001-UPDATE ExactRef leftover、15-001-ID identity leftover、31-001-EXPIRE / 29-001-TIME 时间串 leftover 纪律。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ ref, policyRevision, expiresAt }` → leftover 钉 ExactRef + 两身份串。**不是** 独立 `{ ref }` wrap。**不是** `{ ref, policyRevision }` 过薄两键。**不是** 001-ID 再包一层。**不是** fingerprint digest。**不是** permissionDiff。**不是** Date 解析器。**不是** classify 微 WO。**不得把 22-001-A / 001-B / 001-C / 20-001 / 28-001 / 31-001 / 23-001-A 整页标 ready。** 不得改 001-D / 001-E / 001-F / 001-REQ / 001-ID 产品函数体。不得占用 `FX-ITEM-22-001`～`013`。字母名是 **`TICKET`**。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-22` / `ACT-ITEM-22-001` 切片 `22-001-TICKET` / `CTR-ITEM-22-018` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + ID 11/11；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validatePluginInstallIntentCoreV1`。**不覆盖** hash digest / permissionDiff / Date / persist / 001-A 整页 |
| 已完成前置 | `WO-ITEM-22-001-ID` `done/accepted`。本刀 **禁止** 调用 ID / REQ / 001-D / 001-E / 001-F（install intent 无 schemaVersion/id/version） |
| 直接后继 | leftover requiredSecrets 数组冲突 / Host 注入 / fingerprint digest / permissionDiff 键 / 001-A 整页仍开。001-A / 001-B / 001-C 整页仍 blocked。不得把 20-001 / 28-001 / 31-001 / 23-001-A 标 ready |
| 迁移分类 | `适配复用` ExactRef leftover + identity leftover + EXPIRE/TIME 时间串 leftover；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` 三键 `{ ref, policyRevision, expiresAt }` + ExactRef leftover + identity leftover | **closed**（本刀 leftover 钉） |
| `02` contentHash / manifestHash / dependencyHash digest 公式 | **out of scope** |
| `03` PermissionDiff 键 / persist / Date 文法 | **out of scope** |
| `04` 22-001-A / 001-B / 001-C / 20-001 / 28-001 / 31-001 / 23-001-A 整页 | **out of scope** |

本页关闭 001 leftover 的 **Plugin install intent 核心信封 Domain** 半边。不把 001-A 标 ready。hash / permissionDiff 仍开。禁止独立 `{ ref }`。禁止两键 `{ ref, policyRevision }`（已否决过薄）。禁止发明 `PLUGIN_INTENT_INVALID`。禁止 `new Date`。禁止调用 ID。

001-ID 已收口 `{ schemaVersion, id, version }`。`PluginInstallIntent` 三 leftover 键已写死；三枚 hash 与 `permissionDiff` extra。本刀独立可观察：ID 合法三键对本刀非法。

## 1. 功能与目标

给 Plugin prepareInstall/intent 一条同步 Domain：closed `{ ref, policyRevision, expiresAt }` → 冻结三键信封或稳定错误。不算 digest，不读 permissionDiff，不解析 Date。

### 1.1 leftover 钉

根闭集恰好三键：`ref`、`policyRevision`、`expiresAt`。

优先级：根信封 → leftover 钉 `ref` ExactRef `"plugin-install-intent"` → leftover 钉 `policyRevision` identity → leftover 钉 `expiresAt` identity。

- **禁止**调用 `validatePluginManifestIdentityV1` / `validatePluginSecretRequirementV1` / `classifyPluginSecretKindV1`
- **禁止**独立闭集 `{ ref }`（ExactRef wrap 过薄）。**禁止**独立闭集 `{ ref, policyRevision }`（已否决过薄）
- `ref` leftover 钉 `ExactRef<"plugin-install-intent">` 三键 `{ kind, id, revision }`：`kind==="plugin-install-intent"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`
- `policyRevision` leftover 钉 identity：非空 string，UTF-8 `1..256`，无 NUL，无 unpaired surrogate。**不**发明 ExactRef 正则。**不**当 number
- `expiresAt` leftover 钉同一 identity。**不**解析 Date / ISO。测试可用 `"exp.1"`
- extra-key including `contentHash` / `manifestHash` / `dependencyHash` / `permissionDiff` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path` → `PLUGIN_INVALID_MANIFEST`
- ID 合法三键出现在根 → 本刀 `PLUGIN_INVALID_MANIFEST`
- 本刀合法三键对 ID 非法
- 不发明 `PLUGIN_INTENT_INVALID` / `PLUGIN_TICKET_INVALID`。不发 `PLUGIN_INTENT_EXPIRED`
- **禁止** leftover 钉 digest 公式、PermissionDiff 键、Date 文法、requiredSecrets 数组
- **禁止**调用 `sha256Digest` / `new Date` / persist
- 无 `Date`；不 import `host/` / `session/**` / `agent/**` / `skill/domain` / `delivery/domain`
- 嵌套 ExactRef 读取必须用空 forbidden 集

缺必填 → `PLUGIN_INVALID_MANIFEST`。

成功 `{ status:"ok", value:{ ref, policyRevision, expiresAt } }`，递归 freeze。

### 1.2 非目标

hash digest；permissionDiff；Date；persist；独立 `{ ref }`；两键 `{ ref, policyRevision }`；001-A 整页。

## 2. 必要背景与系统边界

公共类型已写死 `PluginInstallIntent.ref`/`policyRevision`/`expiresAt`。架构 `classifyPath` 只认 `plugin/domain/`。不 import ID 产品。

## 3. 架构位置与调用链

```text
validatePluginInstallIntentCoreV1({ ref, policyRevision, expiresAt })
→ 根三键
→ ExactRef plugin-install-intent
→ identity policyRevision
→ identity expiresAt
→ freeze 或 PLUGIN_INVALID_MANIFEST
```

无 public facade。无 Promise。无 Port。

### 3.1 只读 accepted source

`PluginInstallIntent` 三键；20-001-UPDATE ExactRef leftover；15-001-ID identity leftover；31-001-EXPIRE / 29-001-TIME 时间串 leftover；CTR-ITEM-22-003 `PLUGIN_INVALID_MANIFEST`。禁止发明 `PLUGIN_INTENT_INVALID`。禁止占用 `FX-ITEM-22-001`～`013`。禁止调用 ID / REQ 产品。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-22-plugin-extension/contract.md
docs/items/ITEM-22-plugin-extension/behavior.md
docs/items/ITEM-22-plugin-extension/README.md
docs/items/ITEM-22-plugin-extension/work-orders/WO-ITEM-22-001-A.md
docs/items/ITEM-22-plugin-extension/work-orders/WO-ITEM-22-001-ID.md
docs/items/ITEM-22-plugin-extension/work-orders/WO-ITEM-22-001-TICKET.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/plugin/domain/install-intent.ts
packages/sdk/test/fixtures/item-22/install-intent.v1.json
packages/sdk/test/item-22/p0/install-intent.test.ts
```

禁止改 001-D / 001-E / 001-F / 001-REQ / 001-ID 产品函数体。禁止占用 `FX-ITEM-22-001`～`013`。禁止把 22-001-A / 001-B / 001-C / 20-001 / 28-001 / 31-001 / 23-001-A 整页标 ready。数字字面不得下划线。roadmap 只许追加本刀 accepted 一句。禁止 import `skill/domain` / `delivery/domain`。禁止改 ITEM-29 文档或 `delivery/domain` 产品。

禁止键：`contentHash` / `manifestHash` / `dependencyHash` / `permissionDiff` / `fingerprint` / `persist` / `callback` / `execute` / `grant` / `path`。

## 5. Contract

### CTR-ITEM-22-018

**Surface：** `packages/sdk/src/plugin/domain/install-intent.ts#validatePluginInstallIntentCoreV1`。无 public export。

**输入 / 输出：** closed `{ ref, policyRevision, expiresAt }` → frozen 同三键。

**稳定错误：** `PLUGIN_INVALID_MANIFEST`。本切片不发 `PLUGIN_INTENT_INVALID` / `PLUGIN_INTENT_EXPIRED`。

**Mock / 消费方：** focused `FX-ITEM-22-014`。001-ID 回归。不要冻 001-A 整页。

**版本：** `1`。digest / permissionDiff / Date / persist / 独立 `{ ref }` / 两键 `{ ref, policyRevision }` / 调用 ID / 标 001-A ready 为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、network。无 `Date`。无 Promise。并发：纯函数。不 persist。不算 digest。

## 7. 验收

`install-intent.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-22-014",contractVersion:1,cases:[...]}`。至少（闭序）：

| id | expected |
|---|---|
| `legal-min` | ExactRef intent + 非空 policyRevision + `expiresAt="exp.1"` → `ok` |
| `extra-hash` | 根含 `contentHash` → `PLUGIN_INVALID_MANIFEST` |
| `extra-diff` | 根含 `permissionDiff` → `PLUGIN_INVALID_MANIFEST` |
| `missing-ref` | 无 `ref` → `PLUGIN_INVALID_MANIFEST` |
| `missing-expiry` | 无 `expiresAt` → `PLUGIN_INVALID_MANIFEST` |
| `wrong-kind` | `ref.kind="skill"` → `PLUGIN_INVALID_MANIFEST` |
| `extra-root` | 根含 `persist` → `PLUGIN_INVALID_MANIFEST` |
| `empty-expiry` | `expiresAt=""` → `PLUGIN_INVALID_MANIFEST` |

另证：源码不得含 `validatePluginManifestIdentityV1` / `validatePluginSecretRequirementV1` / `PLUGIN_INTENT_INVALID` / `sha256Digest` / `new Date` / `from "../../host` / `skill/domain` / `delivery/domain`。001-ID 回归仍绿。ID 合法三键对本刀非法。本刀合法三键对 ID 非法。`ref.revision=-0` 在 focused TS 另证，不进 JSON。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-22/p0/install-intent.test.ts packages/sdk/test/item-22/p0/manifest-identity.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/plugin/domain/install-intent.ts packages/sdk/test/item-22/p0/install-intent.test.ts
git diff --check -- packages/sdk/src/plugin/domain/install-intent.ts packages/sdk/test/fixtures/item-22/install-intent.v1.json packages/sdk/test/item-22/p0/install-intent.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 仅 Domain；不调 ID / REQ / digest / Date；不发明 `PLUGIN_INTENT_INVALID`；不解 hash / permissionDiff
- [x] legal-min 合法；extra hash/diff/root；missing-ref / missing-expiry / wrong-kind / empty-expiry 为 `PLUGIN_INVALID_MANIFEST`
- [x] 不改 ID / REQ 产品；22-001-A / 001-B / 001-C / 20-001 / 28-001 / 31-001 / 23-001-A 整页仍 blocked
- [x] review Blocker/P1=0

## 8. 失败与恢复

需要 digest 公式 / PermissionDiff 键 / Date 解析 / 独立 `{ ref }` / 两键 `{ ref, policyRevision }` / 调用 ID / 把 22-001-A 标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认页首 `ready/ready`。
2. 写 Domain + fixture + focused test。
3. 跑 §7。
4. 不得改 22-001-A / 001-B / 001-C / 20-001 / 28-001 / 31-001 / 23-001-A 页首为 ready。

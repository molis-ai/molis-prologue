# WO-ITEM-19-001-INPUT Memory content + inputFingerprint

> 本页是 ACT-ITEM-19-001 的 **001-INPUT** 唯一开工入口。实现者只读本页、CTR-ITEM-19-023、已写入的 CTR-ITEM-19-022，以及已验收 001-A / 001-J。这是一份可独立观察的组合切片：同一 WO 内校验 Memory content 闭集，并用已验收 encoder/SHA 算出 create/update `inputFingerprint`。**不得冻 `001-K`。** 不得 persist，不得调 Host，不得实现 cursor codec，不得把 19-001 / 10-002 / 08-004 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-19` / `ACT-ITEM-19-001` 切片 `19-001-INPUT` / `CTR-ITEM-19-023` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M6` |
| 覆盖 | Domain `validateMemoryContentV1` + `computeMemoryInputFingerprintV1`。**不覆盖** owner 求交、CAS、persist、purge、cursor codec、001 整页 |
| 已完成前置 | `WO-ITEM-19-001-A`～`001-J` `done/accepted`；CTR-ITEM-19-022 已写入 |
| 直接后继 | leftover snapshot content 已由 [`WO-ITEM-19-001-BODY`](./WO-ITEM-19-001-BODY.md) `done/accepted` 领取。[`WO-ITEM-19-001-OWNER`](./WO-ITEM-19-001-OWNER.md) 已 `done`。001 整页仍 blocked。下一步不是 001-K。不得把 19-001 / 10-002 / 08-004 标 ready |
| 迁移分类 | `全新实现` content 闭集 + Memory 自有 fingerprint；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` CTR-ITEM-19-022 裁决 1+2 | **closed** |
| `02` 001-A tags / 001-J scope | **closed** |
| `03` owner 求交 / CAS / persist / purge | **out of scope** |
| `04` list/query cursor codec | **out of scope**（裁决 3 只是文档分叉） |
| `05` 001-K / 10-002 / 08-004 / 19-001 整页 | **out of scope** |

本页关闭 CTR-ITEM-19-022 **裁决 1+2 的实现半边**。裁决 3 保持文档事实。001 整页仍 blocked。

**最终验收：`ACCEPT`。** focused 14/14；001-J 13/13；001-A 8/8；`ARCHITECTURE_VALID`。001 整页仍 `incomplete/blocked`。不得冻 001-K。

## 1. 功能与目标

调用方给出 create/update 的闭集字段后，必须得到同一条可观察结论：content 合法则交出 `sha256:` + 64 lowercase hex；content 或键集非法则 fingerprint 计数为 0。

`validateMemoryContentV1(input)`：

- 闭集 `{ kind:"inline", text } | { kind:"resource", ref: ExactRef<"result-resource"> }`
- `inline.text` well-formed Unicode；UTF-8 `0..16384` 含端点；空串合法；NUL 非法
- 超 16384：`MEMORY_CONTENT_TOO_LARGE`
- NUL / 未知 kind / 变体×字段错配 / extra-key：`MEMORY_INVALID_INPUT`
- `resource.ref` 只接受已落地 ExactRef 形状（与 001-J 相同：仅 `kind`/`id`/`revision`；`id` UTF-8 1..256 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647`，禁 `-0`）。不调用 `validateExactRef`

`computeMemoryInputFingerprintV1(input)`：

- create 必有 `command="create"`、`scope`、`kind`、`content`、`retention`；缺席 `tags`/`artifactRefs` 编码为 `[]`
- update 必有 `command="update"`、`memoryRef`；可选 `kind` / `content` / `tags` / `artifactRefs` / `retention`；缺席键不写 `null`，不与空串互换
- 先校验 content；create 的 scope 走 001-J；update 的 `memoryRef` 走 ExactRef `<"memory">`；tags 走 001-A
- `artifactRefs` 最多 128，每项 ExactRef `<"artifact">`；缺席 `[]`
- `retention` 闭集 `{kind:"keep"} | {kind:"expires-at",expiresAt} | {kind:"max-age-days",days}`。`expiresAt` 为 RFC 3339 UTC（必须以 `Z` 结尾）。`days` 为 `≥1` 安全整数，禁 `-0`。本刀不另发明 days 上限
- `kind` 是 well-formed Unicode 字符串，不含 NUL，空串非法。本刀不发明 kind 枚举
- 禁止键：`ownerFingerprint` / `idempotencyKey` / `expectedRevision` / `cursor` / `permissionSnapshot` / `execute` / `path` / `owner` / `queryFingerprint`
- encoder `invalid` → `MEMORY_INVALID_INPUT`，不算 fingerprint
- query/search 的 `text` 不是本刀 content 判别器

公式按 CTR-ITEM-19-022 字面：

```text
MEMORY_INPUT_ENCODING_LIMITS_V1 = {
  maxDepth: 16,
  maxNodes: 4096,
  maxObjectProperties: 32,
  maxArrayItems: 128,
  maxStringUtf8Bytes: 16384,
  maxCanonicalBytes: 65536
}

inputCanonicalBytes = encodeCanonicalJsonValueV1({
  schemaVersion: 1,
  value: <上列闭集对象>,
  limits: MEMORY_INPUT_ENCODING_LIMITS_V1
}).bytes

inputFingerprint = sha256Digest(
  UTF8("prologue.memory.input.v1\0") || FRAME(inputCanonicalBytes)
)
```

`FRAME` = 4-byte unsigned big-endian length + exact bytes。不手写第二套键序。SHA 只调用 ITEM-02 `sha256Digest`。输出必须带 `sha256:` 前缀。数字字面不得下划线。

### 1.1 非目标

owner 求交；CAS；persist；purge；list/query cursor codec；001-K；Host；把 Architecture §9 Effect identity 七字段套到 Memory；改 001-A/001-J 产品文件。

## 2. 必要背景与系统边界

ITEM-19 独占 `packages/sdk/src/memory/**` 与 `packages/sdk/test/item-19/**`。`memory/domain` 只许同域 domain 或 kernel。001-A / 001-J 只调用，不改。无 `Date`、无 Promise、无 Host。

## 3. 架构位置与调用链

```text
validateMemoryContentV1(input)
→ 闭集 inline|resource
→ frozen MemoryContent 或稳定错误

computeMemoryInputFingerprintV1({ command, ... })
→ 校验 content / scope|memoryRef / tags / artifactRefs / retention
→ encodeCanonicalJsonValueV1
→ sha256Digest(tag || FRAME(bytes))
→ { inputFingerprint }
```

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-19-memory/contract.md
docs/items/ITEM-19-memory/behavior.md
docs/items/ITEM-19-memory/README.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-J.md
docs/items/ITEM-19-memory/work-orders/WO-ITEM-19-001-INPUT.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/src/memory/domain/content.ts
packages/sdk/src/memory/domain/input-fingerprint.ts
packages/sdk/test/fixtures/item-19/input.v1.json
packages/sdk/test/item-19/p0/input.test.ts
```

禁止改 001 整页页首为 ready；禁止新建 `WO-ITEM-19-001-K`；禁止改 001-A～J 产品文件；禁止改 `function/**` / `session/**` / `agent/**`。fixture `FX-ITEM-19-019`。禁止占用 `FX-ITEM-19-001`～`018`。

content 与 fingerprint 必须留在本 WO 内一起验收，不得再拆单函数微 WO。

## 5. Contract

### CTR-ITEM-19-023

**Surface：** `packages/sdk/src/memory/domain/content.ts#validateMemoryContentV1`；`packages/sdk/src/memory/domain/input-fingerprint.ts#computeMemoryInputFingerprintV1`。无 public export。

**输入 / 输出：** closed content → frozen content；closed create/update 键集 → `{ inputFingerprint:"sha256:"+64 hex }`。

**稳定错误：** `MEMORY_INVALID_INPUT`、`MEMORY_CONTENT_TOO_LARGE`。本切片不发 `MEMORY_SCOPE_DENIED`。

**Mock / 消费方：** focused `FX-ITEM-19-019`。后继 001 CAS / persist。不要冻 001-K。

**版本：** `1`。CAS / persist / cursor codec / 001 整页进入本切片为 breaking。

## 6. 行为与边界

不调 Host。N/A：secret。不 persist。无 `execute()`。非法 content 则 fingerprint=0。

## 7. 验收

`input.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-19-019",contractVersion:1,cases:[...]}`。至少：合法 inline / resource 冻结；空串 inline 合法；NUL / 错配 / extra-key 零 hash；16384 合法、16385 → `MEMORY_CONTENT_TOO_LARGE` 且 fingerprint=0；create / update 各一正例交出 `sha256:`+64 hex；update 缺席键与空串不等价；001-J / 001-A 回归仍绿。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-19/p0/input.test.ts packages/sdk/test/item-19/p0/scope.test.ts packages/sdk/test/item-19/p0/tags.test.ts
node scripts/check-architecture.mjs --verify-only
```

## 8. 失败与恢复

需要 owner 求交 / CAS / persist / cursor codec，或把 19-001 / 10-002 / 08-004 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。001 整页保持 blocked。不得冻 001-K。

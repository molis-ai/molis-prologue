# WO-ITEM-14-001 Tool manifest / attachment identity decode

> 本文件是 ACT-ITEM-14-001 的唯一开工入口。实现者只读本页和第 3.1 节 listed source；不得从 WO-002～011、ITEM-10 broker/Effect、ITEM-13 Host 或 Adeptify CapabilityDefinition 补猜语义。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-14` / `ACT-ITEM-14-001` / `CTR-ITEM-14-001` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | T-01 / ADM-03 的 durable identity 切片；BEH-ITEM-14-002 的 schema-invalid / missing-mismatch；BEH-ITEM-14-007 的无 callback |
| 已完成前置 | 无 ITEM-14 predecessor。kernel：`WO-ITEM-02-001`、`WO-ITEM-05-002-A`、`WO-ITEM-05-002-B` 均 `done/accepted`。词汇对照：`WO-ITEM-06-001` id/key grammar、`WO-ITEM-12-001` EffectClass/CapabilityDescriptor 字面闭集 |
| 直接后继 | `WO-ITEM-14-002`（registry / attachment service / catalog）；broker / execute / tool-call / observation 仍只由 `WO-ITEM-14-003` 拥有且保持 blocked |
| 迁移分类 | `借鉴`；只借鉴 Adeptify「definition 与 executor 必须分开、timeout 有硬上限」。无 vendor copy |

**最终验收：`ACCEPT`。** focused 10/10；ITEM-05 回归绿；allowlist tsc 0。review Blocker/P1=`0/0`。无 registry / broker / execute。

## 0. Readiness 审计

| 候选外国 producer | 本切片是否需要 | 结论 |
|---|---|---|
| ITEM-10 Effect / Grant / Fence | 否；execute 留给 003 | 不阻塞 |
| ITEM-12 `policy/domain` source | 否；architecture 禁止 domain→外域。只逐字使用 CTR-ITEM-12-001 字面闭集 | 不阻塞 |
| ITEM-13 File/Command/Script port | 否；builtin adapter 留给 006 | 不阻塞 |
| `ResultResourceWriter` | 否；`ToolExecutionContext.execute` 留给 003。当前仓库无该 type | 缺口已避开 |
| ITEM-06 Admin registration / attachment registry | 否；002 才组合 `{ref,key,version,fingerprint}` 并 attach | 不阻塞 |
| `@prologue/sdk/tool` / API Report | 否；ITEM-01 仍 unavailable。`public/tool/types.ts` 因 public→domain 非法而推迟到 003 | 不阻塞 |
| kernel compiled-schema / canonical-json / sha256 | 是 | accepted |

无未关闭 blocker。页首 `ready / ready`。

## 1. 功能与目标

把 App/composition 交来的 public-shaped Tool 定义收敛成一份可持久化的 canonical manifest，并把 ephemeral attachment 收成「只比 key+fingerprint」的 identity。非法、越界、携带 owner/callback/execute 的输入必须在任何 Admin/Host/Policy 调用前 fail closed。

用户结果：后继 registry 只能保存 detached manifest 与 fingerprint，不能再把 function/object 写进 durable row；restart 后缺 attachment 只能得到 `missing` / `fingerprint-mismatch`，不能 silent latest。

### 1.1 明确非目标

- 不实现 `register/update/unregister/attach/list/get/execute`、broker、scheduler、Hook、Effect prepare、Policy、Host command、builtin adapter。
- 不创建 `tool-call.ts` / `observation.ts`，不声明 `ToolCallState` / `ToolsFacade` / `ResultResourceWriter`。
- 不 import `policy/domain`、`agent/**`、`session/**`、`function/**`、ITEM-06 attachment registry。
- 不激活 `@prologue/sdk/tool`、package export、API Report、Mock facade。
- 不 compile 原始 `JsonSchema`；只复验已 compiled 的 `CompiledJsonSchemaV1`。

## 2. 必要背景与系统边界

Architecture §2：Domain 不做 I/O。§13：Tool 的 durable writer 是未来 registry，本切片只产它能保存的 value。X-03/X-05 的 broker 依赖仍有效，但不进入本 WO。

ITEM-06 已 accepted 且本切片只对照、不调用的部分：

- kind `tool` 是合法 ExactRef kebab；delete 拓扑为 `enabled` / `revoke_on_next_use`（WO-008 矩阵，factory 仍是后继）。
- attachment descriptor 字段 grammar：`key` 1..128 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]*$`；`fingerprint` 为 `sha256:` + 64 lowercase hex。
- durable row 不得保存 callback。`Object.is` registry 仍归 002。

Adeptify `createToolCapabilityDefinition` / `CapabilityDefinition` 把 schema、`sideEffects: none|possible`、`timeoutMs` 与 `executor` 捆在同一 object 里，并给 execute context 注入 `resultResources`。只借鉴「timeout 有硬上限、executor 不能当 durable fact」。不得迁入 `none|possible`、approval-on-definition、ownerSubjectId 或 ResultResource API。分类=`借鉴`，vendor copy=`0`。

## 3. 架构位置与调用链

```text
future runtime.tools.register / Admin definition
→ future application compile JsonSchema（WO-002；本 WO 不存在）
→ canonicalizeToolManifest / canonicalizeToolAttachmentDescriptor   # 本WO，pure
→ matchToolAttachment                                              # 本WO，pure
→ future registry persist manifest + ephemeral attach（WO-002）
→ future broker freeze exact snapshot + execute（WO-003）
```

### 3.1 只读 accepted source

| Owner | Source | 本任务只消费 |
|---|---|---|
| ITEM-02 | `packages/sdk/src/kernel/sha256.ts` | `sha256Digest` |
| ITEM-05 | `packages/sdk/src/kernel/canonical-json.ts` | `encodeCanonicalJsonValueV1` |
| ITEM-05 | `packages/sdk/src/kernel/contract-schema.ts` | type-only `CompiledJsonSchemaV1` |
| ITEM-05 | `packages/sdk/src/kernel/compiled-schema.ts` | `validateCompiledJsonSchemaOutputV1`；禁止 `compileJsonSchemaV1`、禁止信任 caller fingerprint |

路径或 export 漂移则零产品写入并 `contract_review_required`。`policy/domain`、`kernel/admin/**`、ITEM-10/13 都不是 runtime pin。

## 4. 技术逻辑

唯一 write allowlist：

```text
packages/sdk/src/tool/domain/tool-manifest.ts
packages/sdk/src/tool/domain/tool-attachment.ts
packages/sdk/test/fixtures/item-14/manifest-attachment.v1.json
packages/sdk/test/item-14/p0/manifest-attachment.test.ts
```

- `tool-manifest.ts`：`CanonicalToolManifestV1`、唯一 error factory、`canonicalizeToolManifest`、manifest fingerprint。
- `tool-attachment.ts`：`CanonicalToolAttachmentDescriptorV1`、`ToolAttachmentState`、`canonicalizeToolAttachmentDescriptor`、`matchToolAttachment`。可 type-import manifest 的 digest/error 类型；manifest 不得反向 import attachment。
- fixture/test：literal oracle。禁止按 `caseId` 分派、用 expected 配置 fake、扫描 source 或用 candidate 生成 expected。

禁止第五生产文件、barrel、`public/**`、Host command、ITEM-06/10/12/13 source。

### 4.1 唯一 result

三个函数同步，接收 `unknown` 或已 canonical 值，**不 throw**：

```ts
canonicalizeToolManifest(input: unknown): ToolManifestResultV1
canonicalizeToolAttachmentDescriptor(input: unknown): ToolAttachmentDescriptorResultV1
matchToolAttachment(
  manifest: CanonicalToolManifestV1,
  descriptor: CanonicalToolAttachmentDescriptorV1 | undefined,
): ToolAttachmentState

type ToolManifestResultV1 =
  | Readonly<{ status: "valid"; value: CanonicalToolManifestV1; manifestFingerprint: `sha256:${string}` }>
  | Readonly<{ status: "invalid"; error: ToolManifestError }>;
```

`manifestFingerprint` 是 value 的 sibling，不在 manifest 内。invalid 物理上没有 value/fingerprint。输出 detached/deep-frozen。`matchToolAttachment` 只返回 `"attached" | "missing" | "fingerprint-mismatch"`；`descriptor === undefined` → `missing`；key 或 fingerprint 任一不等 → `fingerprint-mismatch`（不新增第四态）。

### 4.2 Error factory

`tool-manifest.ts` 唯一 factory，**frozen POJO，不是 `Error`**：

```ts
function createToolManifestError(input: unknown): ToolManifestError
```

`code` 只允许 `TOOL_INPUT_INVALID`。`category=validation`、`retryable=false`、`recovery=none`。`reasonCode` 闭集：`invalid_shape`、`unknown_key`、`missing_field`、`invalid_value`、`list_limit_exceeded`、`duplicate_value`、`schema_invalid`、`canonical_encode_failed`。`field` 为 RFC 6901。仅 `list_limit_exceeded` 带 `limit`（integer，禁止 `-0`）。无 `ref*`、无 `stack`。`instanceof Error === false`。非法 factory 输入 → `invalid_shape` + `field:"/input"`。

### 4.3 控制顺序

单一 first-error。任意节点先 shape，再键扫描；形状失败不扫键。

1. 根必须是 null-prototype 以外的 plain object；extra/symbol/inherited/accessor/class/Proxy/`undefined` → `invalid_shape` `/input`。
2. 禁止键（先于未知键）：`owner`、`callback`、`execute`、`executor`、`attachment`、`validateInput`、`validateOutput`、`permissionSnapshotRef`、`latest`、`version` → `invalid_value` + 对应 `/input/<key>`（`owner` 仍用本 code，不引入 `OWNER_MISMATCH`）。
3. 未知键 → `unknown_key`；同类取 UTF-16 最小。
4. 缺必填 → `missing_field`。
5. 按声明序读值：`schemaVersion`、`id`、`semanticVersion`、`title`、`inputSchema`、`outputSchema`、`effectClass`、`timeoutMs`、`concurrency`、`requiredCapabilities`、`implementationKey`、`implementationFingerprint`。
6. compiled schema 只经 `validateCompiledJsonSchemaOutputV1`；invalid → `schema_invalid`，`field` 为 `/input/inputSchema` 或 `/input/outputSchema` 加上 kernel issue path。
7. capability 列表：dense → `length > 16` 则 `list_limit_exceeded` `/input/requiredCapabilities` `limit:16` 且不读 items → 再逐项 membership → 再 duplicate。
8. getter=0。kernel/schema 失败不泄漏 raw cause。

Descriptor 声明序：`implementationKey`、`implementationFingerprint`。禁止键同清单。

### 4.4 字段闭集

本页是这些 bounds 的唯一执行源；与 `contract.md` CTR-ITEM-14-001 冲突时停写。

| 字段 | 规则 |
|---|---|
| `schemaVersion` | 恰好 number `1`；禁止 `-0` |
| `id` | 1..256 UTF-8；`^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` |
| `semanticVersion` | 1..64 UTF-8；exact SemVer 2.0.0 **无 build metadata**，regex 与 `packages/sdk/src/model/domain/provider.ts` `SEMVER_PATTERN` 逐字相同。禁止 `v` prefix、range、trim、leading zero、`+build` |
| `title` | 1..256 UTF-8；禁止 U+0000..U+001F、U+007F、unpaired surrogate；不 trim |
| `inputSchema` / `outputSchema` | 完整 `CompiledJsonSchemaV1`；复验后 frozen copy |
| `effectClass` | 仅 `safe_read` / `mutating_local` / `mutating_external` / `user_visible_effect` / `unknown`。本地字面 membership，不 import ITEM-12 |
| `timeoutMs` | integer 100..300000；禁止 `-0`。借鉴 Adeptify CapabilityPolicy 上限，不是 Host command |
| `concurrency` | exact `{ kind: "parallel" \| "serial" }` |
| `requiredCapabilities` | 0..16 dense。每项 exact `{kind,operation}`，membership 与 CTR-ITEM-12-001 相同。canonical value **按 `(kind,operation)` code-unit 升序去重后存放**；输入倒序 fingerprint 与已排序相同。重复 → `duplicate_value` 指向后项 |
| `implementationKey` | 1..128 UTF-8；`^[A-Za-z0-9][A-Za-z0-9._:@-]*$` |
| `implementationFingerprint` | `^sha256:[a-f0-9]{64}$` |

不在本切片推导 effectClass↔capability 相容；那是 Policy evaluator 的事。

### 4.5 Fingerprint

必须：

```ts
encodeCanonicalJsonValueV1({
  schemaVersion: 1,
  value: {
    schemaVersion: 1,
    id: value.id,
    semanticVersion: value.semanticVersion,
    title: value.title,
    inputSchemaFingerprint: value.inputSchema.schemaFingerprint,
    outputSchemaFingerprint: value.outputSchema.schemaFingerprint,
    effectClass: value.effectClass,
    timeoutMs: value.timeoutMs,
    concurrency: value.concurrency,
    requiredCapabilities: value.requiredCapabilities,
    implementationKey: value.implementationKey,
    implementationFingerprint: value.implementationFingerprint,
  },
  limits: {
    maxDepth: 8,
    maxNodes: 4096,
    maxObjectProperties: 32,
    maxArrayItems: 16,
    maxStringUtf8Bytes: 65536,
    maxCanonicalBytes: 262144,
  },
})
```

禁止把含完整 schema body 的 manifest 直接传入。失败 → `canonical_encode_failed` `/input`。

```text
manifestFingerprint = sha256Digest(UTF8("prologue-tool-manifest-v1\0") || encoded.bytes)
```

schema body 已由 kernel 与 `schemaFingerprint` 绑定；换 schema 但 fingerprint 不变在 kernel 侧不可能。

## 5. Contract

### CTR-ITEM-14-001

**Surface：** internal `tool-manifest-v1` 两生产文件；exact value exports 为 `canonicalizeToolManifest`、`canonicalizeToolAttachmentDescriptor`、`matchToolAttachment`、`createToolManifestError`。不进入 `@prologue/sdk` / `@prologue/sdk/tool` / testing。

**输入 / 输出：** public-shaped manifest / descriptor → 第 4.1 节 union，或 `ToolAttachmentState`。不创建 Operation/receipt/ref，Store/Host/Clock/network/Admin call=0。

**稳定错误：** 只发射 `TOOL_INPUT_INVALID`。唯一 factory 返回 frozen POJO。`safeContext` 只有 `reasonCode`/`field`/`limit`。schema 正文、callback、owner、secret、path、dependency cause/stack 禁止。

**Mock / 消费方：** §7 literal fixture 直接驱动 production 函数。直接消费者为 WO-002。未来 Mock / Admin codec 必须调用同一 decoder，不得复制 schema。

**版本：** schema `1` / fixture `item-14-fixture/1`。改 allowlist、bounds、fingerprint prefix、禁止集、result 形状、把 execute/context 放回本切片，或 import `policy/domain`，均须 Contract review。

## 6. 行为与边界

- 本切片无 durable state、clock、idempotency ledger、CAS、cancel、timeout 计时器。失败无 partial manifest。
- 同 input 重跑 byte-equivalent；并发两次不共享 alias，也不选 winner。
- error/event 不得回显 title/schema/callback。测试对 invalid 输出做敏感正文扫描，匹配数=0。
- `matchToolAttachment` 不读 callback、不调用函数、不比较 object identity。

## 7. 验收

`manifest-attachment.v1.json` root exact `{schemaVersion:1,fixtureId:"FX-ITEM-14-001",contractVersion:1,cases:[...]}`。每行 `{id,operation,input,expected}`；`operation` 只允许 `canonicalize-manifest|canonicalize-descriptor|match`。valid 行 `expected` 只冻结 `{status:"valid"}` 或 match 的 `{state}`；fingerprint 可用独立 SHA 补 oracle，不得从 candidate 回填。invalid 行必须带 code / reasonCode / field / limit。标 `test-local` 的 id **不进 JSON**。

共享字面量。`SCHEMA_NULL` / `SCHEMA_OBJECT` 必须逐字段抄自 accepted `packages/sdk/test/fixtures/item-05/compiled-schema-v1.json` 的 `valid-scalar-null` / `valid-object-closed-reversed` input，禁止手改 fingerprint：

```text
SCHEMA_NULL = FX-ITEM-05-017 valid-scalar-null.input
SCHEMA_OBJECT = FX-ITEM-05-017 valid-object-closed-reversed.input
FP_A = "sha256:0000000000000000000000000000000000000000000000000000000000000001"
FP_B = "sha256:0000000000000000000000000000000000000000000000000000000000000002"
MANIFEST_MIN = {schemaVersion:1,id:"tool.example",semanticVersion:"1.0.0",title:"Example",inputSchema:SCHEMA_NULL,outputSchema:SCHEMA_NULL,effectClass:"safe_read",timeoutMs:1000,concurrency:{kind:"parallel"},requiredCapabilities:[],implementationKey:"tool-example",implementationFingerprint:FP_A}
DESCRIPTOR_MIN = {implementationKey:"tool-example",implementationFingerprint:FP_A}
CAP_PATH_READ = {kind:"path",operation:"read"}
CAP_NET = {kind:"network",operation:"connect"}
```

| id | operation | 区分输入 | expected |
|---|---|---|---|
| `manifest-min` | manifest | `MANIFEST_MIN` | `{status:"valid"}` |
| `manifest-capabilities-sorted` | manifest | `requiredCapabilities:[CAP_NET,CAP_PATH_READ]` | `{status:"valid"}` |
| `manifest-capabilities-unsorted` | manifest | 同上两 cap，输入倒序 | `{status:"valid"}`；fingerprint = 上一行 |
| `manifest-schema-object` | manifest | `outputSchema:SCHEMA_OBJECT` | `{status:"valid"}`；fingerprint ≠ `manifest-min` |
| `descriptor-min` | descriptor | `DESCRIPTOR_MIN` | `{status:"valid"}` |
| `match-attached` | match | min manifest + min descriptor | `{state:"attached"}` |
| `match-missing` | match | min manifest + `undefined` | `{state:"missing"}` |
| `match-fingerprint-mismatch` | match | min manifest + `{...DESCRIPTOR_MIN,implementationFingerprint:FP_B}` | `{state:"fingerprint-mismatch"}` |
| `match-key-mismatch` | match | min manifest + `{...DESCRIPTOR_MIN,implementationKey:"other-key"}` | `{state:"fingerprint-mismatch"}` |
| `manifest-unknown-key` | manifest | 根 `extra` | `TOOL_INPUT_INVALID` / `unknown_key` / `/input/extra` |
| `manifest-missing-id` | manifest | 缺 `id` | `TOOL_INPUT_INVALID` / `missing_field` / `/input/id` |
| `manifest-semver-build` | manifest | `semanticVersion:"1.0.0+build"` | `TOOL_INPUT_INVALID` / `invalid_value` / `/input/semanticVersion` |
| `manifest-effect-alias` | manifest | `effectClass:"read"` | `TOOL_INPUT_INVALID` / `invalid_value` / `/input/effectClass` |
| `manifest-timeout-low` | manifest | `timeoutMs:99` | `TOOL_INPUT_INVALID` / `invalid_value` / `/input/timeoutMs` / 无 limit |
| `manifest-timeout-high` | manifest | `timeoutMs:300001` | `TOOL_INPUT_INVALID` / `invalid_value` / `/input/timeoutMs` |
| `manifest-timeout-negative-zero` | manifest | **test-local**：`timeoutMs:-0` | `TOOL_INPUT_INVALID` / `invalid_value` / `/input/timeoutMs` |
| `manifest-capabilities-overflow` | manifest | 17 个不同 cap 组合不够则重复 kind 不同 operation 至 17 | `TOOL_INPUT_INVALID` / `list_limit_exceeded` / `/input/requiredCapabilities` / `limit:16` |
| `manifest-capabilities-duplicate` | manifest | `[CAP_PATH_READ,CAP_PATH_READ]` | `TOOL_INPUT_INVALID` / `duplicate_value` / `/input/requiredCapabilities/1` |
| `manifest-schema-invalid` | manifest | `inputSchema:{schemaDialect:"x"}` | `TOOL_INPUT_INVALID` / `schema_invalid` / 以 `/input/inputSchema` 为前缀 |
| `manifest-forbidden-owner` | manifest | 根 `owner` | `TOOL_INPUT_INVALID` / `invalid_value` / `/input/owner` |
| `manifest-forbidden-callback` | manifest | 根 `callback` | `TOOL_INPUT_INVALID` / `invalid_value` / `/input/callback` |
| `manifest-title-not-in-error` | manifest | `title:"SECRET_TOOL_TITLE_TOKEN"` 且根 `extra:true` | `unknown_key` `/input/extra`；`JSON.stringify(error)` 不含该 token |

test-local：`manifest-timeout-negative-zero`。hostile：getter=0、accessor/symbol/inherited/null-prototype/sparse、throwing/revoked Proxy、caller mutation 后输出不变。恢复代表：同 literal 重跑。并发代表：同 input 两次 valid 且无 alias。

`cwd=/Users/yijunwang/code/prologue`，environment 至少 `CI=1,NO_COLOR=1`，expected exit `0`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-14/p0/manifest-attachment.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/tool/domain/tool-manifest.ts","packages/sdk/src/tool/domain/tool-attachment.ts","packages/sdk/test/item-14/p0/manifest-attachment.test.ts"]
```

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-05/compiled-schema.test.ts","packages/sdk/test/item-05/canonical-json.test.ts","packages/sdk/test/item-02/identity.test.ts"]
```

```json
["node","--input-type=module","--eval","import{checkArchitecture}from'./scripts/check-architecture.mjs';const r=await checkArchitecture({mode:'production'});const q=new Set(['packages/sdk/src/tool/domain/tool-manifest.ts','packages/sdk/src/tool/domain/tool-attachment.ts']);const bad=r.findings.filter(x=>q.has(x.relativeRef));if(bad.length)throw new Error(JSON.stringify(bad));"]
```

```json
["git","diff","--check","--","packages/sdk/src/tool/domain/tool-manifest.ts","packages/sdk/src/tool/domain/tool-attachment.ts","packages/sdk/test/fixtures/item-14/manifest-attachment.v1.json","packages/sdk/test/item-14/p0/manifest-attachment.test.ts"]
```

### 7.1 Definition of Done

- [ ] 仅四文件 allowlist；无 public/application/port/Mock/ITEM-10/12/13。
- [ ] 函数/类型/error/fingerprint 与 CTR-ITEM-14-001 一致；result 为 sibling fingerprint union；factory 为 frozen POJO；hostile input 不 throw。
- [ ] fixture 真实驱动 candidate；§7 JSON 行全部在 `manifest-attachment.v1.json`；`SCHEMA_NULL`/`SCHEMA_OBJECT` 与 ITEM-05 fixture 逐字段相同。
- [ ] 五条 direct validation 通过；明确无 durability/execute/Host 声明。
- [ ] 迁移=`借鉴`，vendor copy=`0`。

## 8. 失败与恢复

任一 invalid 都没有 manifest/fingerprint 半成品。健康进程可用同一 literal 重算。验证失败只在四文件内修。需要改 allowlist、引入 I/O、激活 public export、实现 attach Port/Host command，或 import `policy/domain` 时停止并 `contract_review_required`。回滚范围仅本 WO 四文件，不清理共享脏工作树。

## 9. 开工顺序

1. 核对第 3.1 节 accepted export；漂移即停。
2. 先 `tool-manifest` decoder/fingerprint，再 `tool-attachment` match，最后 literal fixture/test。
3. 跑第 7 节命令并勾 DoD。
4. ready for review 时只交 scoped diff 与命令结果。accepted 后由主 Session 更新共享状态；本执行者不改 roadmap 或 WO-002。

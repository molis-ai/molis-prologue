# WO-ITEM-14-002 Tool registry + attachment service + read-only catalog

> 本页是 ACT-ITEM-14-002 **父页**剩余 Runtime-scoped Tool freeze 的唯一开工入口。**不得**新建 `002-A`。实现者只读本页 §0.7、CTR-ITEM-14-027、已验收 14-001 decode、14-002 registry、06-005 `freeze`/`resolveForUse`。不得把 03-010 / 12-005 / 14-003 整页标 ready。不得 Host execute / observation / public facade。不得占用 `FX-ITEM-14-001` / `003` / `004` / `005`。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-14` / `ACT-ITEM-14-002` leftover freeze-for-dispatch / `CTR-ITEM-14-027` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12 + registry 6/6；isolated tsc 0；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | T-01 / T-09 / ADM-03 的 durable registry + 只读 catalog（已交付）+ leftover `FrozenModelToolBundleV1`。**不覆盖** broker execute / Host Tool / public `@prologue/sdk/tool` |
| 已完成前置 | `WO-ITEM-14-001` `done/accepted`。ITEM-06 `WO-001`～`WO-006-B` 均 `done/accepted`。ITEM-02 AtomicStore/Clock accepted。14-002 registry 已 `done/accepted` |
| 直接后继 | `WO-ITEM-14-003` Host execute / observation 仍 blocked。03-010 只投影本 leftover，不得借本页标 ready |
| 迁移分类 | `借鉴` + `适配复用`；vendor copy=`0` |

**registry 半边已验收：`ACCEPT`。** focused 6/6；14-001 回归 10/10。无 execute / broker / 新 Admin kind。

## leftover（002 剩余唯一产品）

**已关闭：** registry + attachment service + 只读 catalog。kind=`tool`。`createToolAdminRegistration` / `createToolRegistry` / `createToolCatalog` 保持 accepted。

**本轮明确不另冻：**

- **wrapping 06-005 `freeze()` 原样交 `FrozenResourceReceipt`：** 过薄。03-010 要的是 metadata-only `FrozenModelToolBundleV1`，无 attachment/execute capability。
- **Domain classify 非空 Tool 定义：** 03-010 leftover 已否决。不产生 Runtime-scoped freeze / use guard / delete-vs-fence。
- **Host execute / 14-003 broker execute / observation persist / public facade：** out of scope。
- **03-010 ModelCall `execute()` / output sink：** 外国 owner。不得把 03-010 标 ready。
- **`002-A` 字母页：** 禁止。

### 2026-08-23 leftover 核对（本轮；冻父页 leftover）

03-010 leftover 把 `FrozenModelToolBundleV1` 唯一 owner 钉为 ITEM-14 + ITEM-06 freeze。06-005 generic `freeze()` 已 `done`；14-002 registry 已 `done` 且原文把 freeze-for-dispatch 推给后继。14-003-A 只拷贝 catalog snapshot，不是 Admin freeze persist。本轮 **Contract/owner 纠偏**：wrapping catalog 快照过薄；剩余 14-owned unique 现可独立观察：同 Store 上 kind=`tool` 的 `freeze` + `resolveForUse` 交出 metadata-only bundle，fingerprint/tombstone drift 发 `MODEL_TOOL_DEFINITION_STALE`。execute / sink / 03-010 整页 **out of scope**。

### 0.7 剩余产品（本页 `ready/done` 唯一 allowlist）

```text
createToolFreezeService({ owner, store, clock })
→ 与 createToolAdminRegistration 同一 stored-record codec
→ createAdminFreezeService({ resourceKind:"tool", deletePolicy:"revoke_on_next_use" })
→ 无 attachment binding

freezeModelToolBundleV1({
  freeze, sessionRef, operationRef?, tools, capabilityContextDigest, idempotencyKey
})
→ tools 1..128 dense { ref, expectedFingerprint }；ref 唯一
→ duck-type freeze.freeze(...) 恰好一次
→ 每个 frozen snapshot 一次 freeze.resolveForUse(...)
→ 投影 FrozenModelToolBundleV1（无 attachment / callback / execute）
```

- `ref.kind` 仅 `"tool"`。`name` leftover 钉 `manifest.id`；`description` leftover 钉 `manifest.title`。
- `inputSchemaFingerprint` / `outputSchemaFingerprint` leftover 钉 compiled `schemaFingerprint`。
- `snapshotDigest` leftover 钉 Admin snapshot `fingerprint`。
- extra `origin` / `path` / `callback` / `execute` / `attachment` / `Date` / `grant` / `host` → `TOOL_INPUT_INVALID` 且 freeze=0。
- 空 `tools` / duplicate ref / extra tool key → `TOOL_INPUT_INVALID` 且 freeze=0。
- `FINGERPRINT_MISMATCH` / `REF_STALE` / `RESOURCE_TOMBSTONED` / `RESOURCE_REVOKED` / `ATTACHMENT_MISSING` → `MODEL_TOOL_DEFINITION_STALE`。
- 必须调用 shipped `freeze` 与 `resolveForUse`；不得复制 freeze CAS。
- 无 `Date`。application 不得 import `createAdminFreezeService`。architecture：application 只 import 同域 domain/ports/kernel。
- 不得把 03-010 / 12-005 / 14-003 整页标 ready。

**CTR-ITEM-14-027。** fixture `FX-ITEM-14-021`。不得占用 `FX-ITEM-14-001` / `003` / `004` / `005`。

允许修改：

```text
packages/sdk/src/tool/admin-registration.ts
packages/sdk/src/tool/application/freeze-model-tool-bundle.ts
packages/sdk/test/fixtures/item-14/frozen-model-tool-bundle.v1.json
packages/sdk/test/item-14/p0/frozen-model-tool-bundle.test.ts
docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-002.md
docs/items/ITEM-14-tool-runtime/contract.md
docs/items/ITEM-14-tool-runtime/behavior.md
docs/items/ITEM-14-tool-runtime/README.md
docs/items/ITEM-14-tool-runtime/plan.md
```

禁止改 14-001 四文件、14-003 broker、public `@prologue/sdk/tool`、06-005 `freeze-service.ts`。不得新建 `002-A`。

验收：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/frozen-model-tool-bundle.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-14/p0/tool-registry-catalog.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/tool/application/freeze-model-tool-bundle.ts packages/sdk/src/tool/admin-registration.ts packages/sdk/test/item-14/p0/frozen-model-tool-bundle.test.ts
node scripts/check-architecture.mjs --verify-only
```

DoD：legal freeze 交出 `FrozenModelToolBundleV1`；extra origin freeze=0；fingerprint mismatch=`MODEL_TOOL_DEFINITION_STALE`；必须调用 shipped freeze/resolveForUse；无 `002-A`；无 `FX-ITEM-14-001`；03-010 整页仍 blocked。

A 切片不替代本页。registry 已交付。本页剩余唯一产品见 §0.7。

## 0. Readiness 审计

| 候选外国 producer | 本切片是否需要 | 结论 |
|---|---|---|
| ITEM-06 kind / delete | 是；已冻结 kind=`tool`、`enabled` / `revoke_on_next_use`、path `packages/sdk/src/tool/admin-registration.ts` | 不阻塞；禁止新 kind |
| ITEM-06 mutation/query/delete/no-active + attachment registry | 是 | accepted |
| ITEM-06 freeze / ITEM-10 / 12 / 13 production | 否；dispatch 留给 003 | 不阻塞 |
| 14-001 decode | 是；Admin `parse` 只调用它 | accepted |
| catalog codec / hex preimage | 本切片冻结 kind+codec **名字与 decode 入口**；不发明 FRAME/hex oracle | 不阻塞 |
| `@prologue/sdk/tool` / execute / `ToolExecutableAttachment.execute` | 否 | 不阻塞 |

无未关闭 blocker。页首 `ready / ready`。

## 1. 功能与目标

把 14-001 已 decode 的 detached manifest 经 ITEM-06 Admin CAS 写成 kind=`tool` 的 durable row；把 executable 只挂在进程内 ITEM-06 attachment registry。get/list 返回只读 snapshot：revision 与 semanticVersion 两维独立；restart 后缺 attachment 必须是 `missing`，resolve 为 `TOOL_IMPLEMENTATION_UNAVAILABLE`，禁止 silent latest。

### 1.1 明确非目标

- 不实现 `execute` / broker / scheduler / Hook / Effect / Policy / Host command / MCP / builtin。
- 不激活 `@prologue/sdk/tool`、不写 `public/tool/**`、不实现 `ResultResourceWriter`。
- 不 compile 原始 `JsonSchema`；不重写 14-001 四文件 decode。
- 不发明第二 Admin kind、不写 `toolAdminConformanceFactory`、不调用 freeze/resolveForUse。
- fixture/WO **不得** 出现 invented hex / FRAME preimage oracle。

## 2. 必要背景与系统边界

Architecture：Domain 无 I/O；`admin-registration.ts` 是 ITEM-06 指定的 kind=`tool` composition；Application 只经 Port 编排。scanner 把 `tool/admin-registration.ts` 标为 `other`，故 Application **不得** import 它。

Adeptify `CapabilityDefinition` 把 schema 与 `executor` 捆在同一 object。只借鉴「definition 与 executor 分离 + timeout 上限」。分类=`借鉴`/`适配复用`，vendor copy=`0`。

无 active Tool 引用创建路径；freeze bundle 不是 live relation。declaration 硬编码 `activeReferenceCreatePaths:"none"`，只消费 `createNoActiveReferenceTruthAdapter`。未来若 003+ 建 durable active ref，必须先换 declaration。

## 3. 架构位置与调用链

```text
test / future composition
→ createToolAdminRegistration({owner,store,clock})     # 本WO, other
→ createToolAttachmentService({runtimeInstanceId})     # 本WO, application
→ createToolRegistry({admin,attachments})              # 本WO, application
→ createToolCatalog({admin,attachments})               # 本WO, application
    → canonicalizeToolManifest / matchToolAttachment   # 001 only
    → ITEM-06 mutation/query/delete/no-active          # accepted
    → ITEM-06 createExecutableAttachmentRegistry       # accepted, 不 call callback
    → AtomicStorePort / ClockPort                      # accepted ITEM-02
→ ToolSnapshot / ToolCatalogPage                       # 无 callback
```

### 3.1 只读 accepted source

| Owner | Source | 本任务只消费 |
|---|---|---|
| 14-001 | `tool/domain/tool-manifest.ts`、`tool-attachment.ts` | `canonicalizeToolManifest`、`canonicalizeToolAttachmentDescriptor`、`matchToolAttachment`、`createToolManifestError` |
| ITEM-06 | `kernel/admin/{errors,exact-ref,snapshot,stored-record,mutation-service,queries,delete-service,no-active-reference,tombstone,attachment-registry}.ts` | 上表 primitives；`canonicalizeAdminDefinition`；`createExecutableAttachmentRegistry` |
| ITEM-02 | `kernel/identity.ts`、`storage/atomic-store.ts`、Host `AtomicStorePort`/`ClockPort`/`StablePage` | `ExactRef`/`OwnerScope`；测试用 `createAtomicStoreKernel` + `createVirtualClock` |
| ITEM-05 | `kernel/canonical-json.ts` | `encodeCanonicalJsonValueV1` **只** 给 store `canonicalBytes`；decode 仍只走 001 |

路径漂移则零产品写入并 `contract_review_required`。

## 4. 技术逻辑

唯一 write allowlist：

```text
packages/sdk/src/tool/admin-registration.ts
packages/sdk/src/tool/ports/tool-admin.ts
packages/sdk/src/tool/application/tool-registry.ts
packages/sdk/src/tool/application/tool-attachment-service.ts
packages/sdk/src/tool/application/tool-catalog.ts
packages/sdk/test/fixtures/item-14/tool-registry-catalog.v1.json
packages/sdk/test/item-14/p0/tool-registry-catalog.test.ts
```

| 文件 | 职责 |
|---|---|
| `ports/tool-admin.ts` | `ToolAdminPort` / filter / summary **声明** owner |
| `admin-registration.ts` | kind=`tool` 唯一 codec+registration；实现 Port；硬编码 no-active |
| `tool-registry.ts` | `createToolRegistry`、`createToolRegistryError`；register/update/unregister/get |
| `tool-attachment-service.ts` | 进程内 attach/detach/inspect/resolveLease；不 invoke callback |
| `tool-catalog.ts` | 只读 `list` → `ToolCatalogPage` |

禁止改 001 四文件、`public/**`、ITEM-06/10/12/13、barrel/API Report。

### 4.1 冻结常量（无 hex）

- kind=`tool`；registrationVersion=`1`；delete=`enabled`/`revoke_on_next_use`
- snapshot codec id=`admin-snapshot-tool` / version=`1`（registration-private encode；**禁止** fixture hex）
- stored-record id 由 ITEM-06 公式 `admin-stored-record-tool` / `1`
- definition/filter/summary schema 字符串：`tool-definition-v1` / `tool-filter-v1` / `tool-summary-v1`
- sort=`["id","revision"]`；resourceId=`manifest.id`（与 ExactRef id 同一 grammar，无第二 prefix）
- live state 恒 `active`
- `TOOL_NO_ACTIVE_REFERENCE_DECLARATION={schemaVersion:1,kind:"tool",registrationVersion:1,contractId:"CTR-ITEM-14-002",activeReferenceCreatePaths:"none"}`
- digest 前缀只作名字冻结，测试不比 hex：`prologue-tool-create-fields-v1\0`、`prologue-tool-update-payload-v1\0`、`prologue-tool-update-fields-v1\0`

### 4.2 Admin definition codec

`parse(input)` **只** 调用 `canonicalizeToolManifest`；`invalid` → throw，由 `canonicalizeAdminDefinition` 收成 `ADMIN_INPUT_INVALID`。禁止第二 grammar。

`canonicalBytes(value)`：对 **已 canonical** 的 `CanonicalToolManifestV1`（含完整 compiled schema）做

```text
UTF8("prologue-tool-manifest-store-v1\0") || encodeCanonicalJsonValueV1({
  schemaVersion: 1,
  value: CanonicalToolManifestV1,
  limits: {maxDepth:32,maxNodes:65536,maxObjectProperties:4096,
           maxArrayItems:1024,maxStringUtf8Bytes:65536,maxCanonicalBytes:1048576}
}).bytes
```

encode 失败 → `CONTRACT_MISMATCH`。这是 store bytes，**不是** 14-001 `manifestFingerprint`（后者仍只含 schemaFingerprint）。Admin `definitionFingerprint` 继续由 ITEM-06 `canonicalizeAdminDefinition` 计算。不得手写 FRAME/hex。

### 4.3 Filter / summary / catalog

```ts
interface ToolCatalogFilterV1 {
  schemaVersion: 1;
  effectClasses?: readonly EffectClass[];            // 0..5 unique sorted
  requiredCapabilityKinds?: readonly ("path"|"process"|"network"|"tool")[]; // 0..4
}
interface ToolCatalogSummaryV1 {
  schemaVersion: 1;
  ref: ExactRef<"tool">;
  manifest: CanonicalToolManifestV1;
  updatedAtMs: number;
}
```

`matches`：缺省/空数组 = 全收；`effectClasses` 要 membership；`requiredCapabilityKinds` 要 **全部** 出现在 `requiredCapabilities[].kind`。filter/summary canonical 用 `prologue-tool-filter-v1\0` / `prologue-tool-summary-v1\0` + 闭集 `JSON.stringify`，ceiling 65536 / 524288。超限 fail closed。

`ToolCatalogPage.snapshotRevision` = 本页 items 的 max `ref.revision`，空页=`0`。`nextCursor` 原样传递 Admin/Host cursor，不解析、不发明 digest。`limit` 1..500。

### 4.4 Attachment

descriptor 唯一映射（字段均已存在，不新造）：

| ITEM-06 | 来源 |
|---|---|
| `ref` | 当前 `ExactRef<"tool">` |
| `key` | `implementationKey` |
| `version` | `semanticVersion`（grammar 已 ⊆ ITEM-06 version） |
| `fingerprint` | `implementationFingerprint` |

callback = opaque non-null object 或 function；002 **不读、不 call、不进 durable/catalog/error**。service 另存 process-local `ref → descriptor`（无 callback）供 inspect。

- `inspect(ref,manifest)` → `matchToolAttachment`；无 local descriptor = `missing`
- `resolveLease`：missing → `TOOL_IMPLEMENTATION_UNAVAILABLE`；key/fingerprint 不等 → `TOOL_ATTACHMENT_MISMATCH`；不 invoke
- 新进程 = 新 service ⇒ 全 `missing`；durable manifest 仍在

### 4.5 控制顺序

`register`：closed input → 001 decode → Admin create → 可选 attach → `ToolSnapshot`。attach 失败 **不** 回滚 row；state 如实 `missing`/`fingerprint-mismatch`。  
`update`：exact ref + expectedRevision → 001 decode → Admin CAS → 若 fingerprint/key 变，旧 attachment 自然 mismatch，须再 attach。  
`unregister`：Admin delete（tombstone）→ detach miss 可忽略。  
`get`：Admin get + inspect；tombstone/absent → `TOOL_NOT_FOUND`。  
`list`：Admin one-window list + 每项 inspect；**永不** `resolveLease`。

### 4.6 错误映射

`createToolRegistryError` 在 `tool-registry.ts`；frozen POJO，非 `Error`。只发射：`TOOL_INPUT_INVALID`、`TOOL_NOT_FOUND`、`TOOL_VERSION_STALE`、`TOOL_IMPLEMENTATION_UNAVAILABLE`、`TOOL_ATTACHMENT_MISMATCH`。decode 仍用 001 factory。

| 上游 | 投影 |
|---|---|
| 001 invalid / `ADMIN_INPUT_INVALID` | `TOOL_INPUT_INVALID` |
| `RESOURCE_NOT_FOUND` / `RESOURCE_TOMBSTONED` | `TOOL_NOT_FOUND` |
| `REVISION_CONFLICT` | `TOOL_VERSION_STALE` |
| `ATTACHMENT_MISSING` | `TOOL_IMPLEMENTATION_UNAVAILABLE` |
| `ATTACHMENT_MISMATCH` / `ATTACHMENT_DUPLICATE` | `TOOL_ATTACHMENT_MISMATCH` |
| `IDEMPOTENCY_CONFLICT`、Store/Clock/`CONTRACT_MISMATCH` | **保持原 owner**，不洗码 |

## 5. Contract

### CTR-ITEM-14-002（ACT-002 拥有段）

逐字见 `contract.md` ACT-002 段。本页只冻执行细节：七文件 exports 为 `createToolAdminRegistration`、`createToolRegistry`、`createToolAttachmentService`、`createToolCatalog`、`createToolRegistryError`、`ToolAdminPort`。fixture `FX-ITEM-14-008` + `createAtomicStoreKernel` + `createVirtualClock` + 新 attachment service 模拟 restart。直接消费者 = WO-003。不进 public export。

## 6. 行为与边界

无本地 clock/cache/LWW。CAS 与 idempotency 全归 ITEM-06。same key+same fingerprint replay 原 snapshot；same key 不同 definition = `IDEMPOTENCY_CONFLICT`。两 update 同 expectedRevision 一胜一 `TOOL_VERSION_STALE`。response-loss 后 same input 只读 ledger。

catalog/error/log 的 callback/execute/owner 出现次数=0。本切片无 cancel/timeout 状态机。

## 7. 验收

`tool-registry-catalog.v1.json` root exact `{schemaVersion:1,fixtureId:"FX-ITEM-14-008",contractVersion:1,cases:[...]}`。每行 `{id,operation,input,expected}`。`SCHEMA_NULL` / `MANIFEST_MIN` / `FP_A` / `FP_B` 逐字段抄自 `FX-ITEM-14-001`；禁止手改 schema fingerprint。callback 只用 `{tag:"cb-a"|"cb-b"}`。`expected` 冻 status/revision/attachmentState/code，**禁止 hex**。

| id | operation | expected |
|---|---|---|
| `register-get-attached` | register+get | revision 1，`attached` |
| `catalog-list-filter` | list effectClass=`safe_read` | 命中 min；不含 callback |
| `unregister-not-found` | unregister+get | tombstone 后 `TOOL_NOT_FOUND` |
| `restart-missing-unavailable` | 新 attachment service + 同 store | get=`missing`；resolveLease=`TOOL_IMPLEMENTATION_UNAVAILABLE` |
| `replay-same-key` | 同 idempotency+同 manifest | 原 revision；Store commit 不增加 |
| `idempotency-conflict` | 同 key 不同 fingerprint | `IDEMPOTENCY_CONFLICT` |
| `stale-update` | 两 update 同 expectedRevision | 一胜一 `TOOL_VERSION_STALE` |
| `decode-forbidden-callback` | 根 `callback` | `TOOL_INPUT_INVALID`；JSON 无 title token |
| `unknown-tool` | get 不存在 | `TOOL_NOT_FOUND` |
| `attach-mismatch` | 错 fingerprint | `TOOL_ATTACHMENT_MISMATCH`；executor/callback call=0 |
| `catalog-limit` | limit `0`/`501` | `TOOL_INPUT_INVALID` |
| `empty-catalog` | 无 row list | items=`[]`，`snapshotRevision=0` |

hostile：getter=0、catalog/error 扫 `callback`/`execute`/`SECRET_TOOL_TITLE_TOKEN`=0。并发：同 input 两次 register 无 alias。

`cwd=/Users/yijunwang/code/prologue`，`CI=1,NO_COLOR=1`，exit `0`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-14/p0/tool-registry-catalog.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/tool/admin-registration.ts","packages/sdk/src/tool/ports/tool-admin.ts","packages/sdk/src/tool/application/tool-registry.ts","packages/sdk/src/tool/application/tool-attachment-service.ts","packages/sdk/src/tool/application/tool-catalog.ts","packages/sdk/test/item-14/p0/tool-registry-catalog.test.ts"]
```

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-14/p0/manifest-attachment.test.ts"]
```

```json
["node","--input-type=module","--eval","import{checkArchitecture}from'./scripts/check-architecture.mjs';const r=await checkArchitecture({mode:'production'});const q=new Set(['packages/sdk/src/tool/admin-registration.ts','packages/sdk/src/tool/ports/tool-admin.ts','packages/sdk/src/tool/application/tool-registry.ts','packages/sdk/src/tool/application/tool-attachment-service.ts','packages/sdk/src/tool/application/tool-catalog.ts']);const bad=r.findings.filter(x=>q.has(x.relativeRef));if(bad.length)throw new Error(JSON.stringify(bad));"]
```

```json
["git","diff","--check","--","packages/sdk/src/tool/admin-registration.ts","packages/sdk/src/tool/ports/tool-admin.ts","packages/sdk/src/tool/application/tool-registry.ts","packages/sdk/src/tool/application/tool-attachment-service.ts","packages/sdk/src/tool/application/tool-catalog.ts","packages/sdk/test/fixtures/item-14/tool-registry-catalog.v1.json","packages/sdk/test/item-14/p0/tool-registry-catalog.test.ts"]
```

### 7.1 Definition of Done

- [ ] 仅七文件；Application 不 import `admin-registration.ts`；不改 001 decode。
- [ ] kind/codec/delete/no-active/descriptor 映射与 CTR-ITEM-14-002 ACT-002 段一致；decode 只走 001。
- [ ] restart → `missing` + `TOOL_IMPLEMENTATION_UNAVAILABLE`；catalog/error 无 callback。
- [ ] fixture 无 hex；§7 行全部消费。
- [ ] 五条命令 exit 0；迁移=`借鉴`/`适配复用`，vendor copy=`0`。

## 8. 失败与恢复

invalid 不写 row。CAS 失败者保持原 revision。attach 失败不删已 create 的 manifest。restart 只丢 ephemeral slot，不回退 latest。验证失败只在七文件内修。需要改 kind、第二 decode、execute、freeze、Host command 或 import `policy/domain` 时停止并 `contract_review_required`。回滚仅本 WO 七文件。

## 9. 开工顺序

1. 核对第 3.1 节 export；漂移即停。
2. 先 Port + `admin-registration` codec/CRUD，再 attachment service，再 registry/catalog，最后 fixture/test。
3. 跑第 7 节命令并勾 DoD。
4. ready for review 只交 scoped diff 与命令结果。accepted 后由主 Session 更新共享状态；本执行者不改 roadmap 或 WO-003。

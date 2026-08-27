# ITEM-18 Character Contract

Contract version：1。公开入口为 runtime.characters 与 @prologue/sdk/character。

## CTR-ITEM-18-001 Character 创建/更新输入

    interface CharacterDraft {
      name: string;
      role?: string;
      description?: string;
      promptRef?: ExactRef<"prompt-template">;
      developerInstructionsRef?: ExactRef<"result-resource">;
      modelBinding?: ExactModelSelection;
      modelReasoningEffort?: ModelReasoningEffort;
      sandboxMode?: SandboxMode;
      permissionProfileRef?: ExactRef<"permission-profile">;
      skillRefs: readonly ExactRef<"skill">[];
      toolRefs: readonly ExactRef<"tool">[];
      mcpServerRefs: readonly ExactRef<"mcp-server">[];
      memoryPolicyRef?: ExactRef<"memory-policy">;
    }

create 需要 idempotencyKey；update/delete 需要 expectedRevision。所有绑定必须是同 owner 可见的 exact ref，不接受名称/latest。

## CTR-ITEM-18-002 CRUD 输出

create/update/get 返回 immutable CharacterSnapshot，包含 exact ref、safe metadata、binding refs、created/updated timestamps 和 integrity fingerprint。list 返回稳定排序、有界 cursor 和 safe summary；默认不返回 prompt 正文。

## CTR-ITEM-18-003 绑定

绑定 add/remove/replace 通过 Character application service 原子更新一个 revision。Character 不持有目标 implementation；执行前验证目标存在、owner/capability 合法，并冻结 target snapshot fingerprints。

## CTR-ITEM-18-004 Executor resolution

    interface ResolveExecutorInput {
      sessionRef: ExactRef<"session">;
      characterRef?: ExactRef<"character">;
      startOverrides?: ExecutorOverrides;
      permissionSnapshotRef: ExactRef<"permission-snapshot">;
    }

输出 FrozenExecutorSnapshot，包含可选 characterRef、model/Skill/Tool/MCP/Memory exact refs、prompt fingerprint、effective capability set 和 resolution receipt。Start override 按 ITEM-07/12 只能在授权集合内替换或收紧。

## CTR-ITEM-18-005 Default executor

省略 characterRef 且模块允许时，resolver 返回 kind=default 的 FrozenExecutorSnapshot。它不是持久 Character、没有虚构 ID，也不出现在 Character list；能力来自 Runtime default 与 StartInput 的安全交集。

## CTR-ITEM-18-006 删除与运行中 snapshot

delete 使该 Character 对新 resolution 不可用，但不改写已冻结 Run snapshot。若运行依赖未被 snapshot 完整保存，则 Run 明确失败 CHARACTER_SNAPSHOT_UNAVAILABLE，禁止解析其他 revision/latest。

## CTR-ITEM-18-007 错误

| code | category | retryable | recovery |
|---|---|---|---|
| CHARACTER_NOT_FOUND | validation | false | none |
| CHARACTER_STALE_REVISION | conflict | true | resume |
| CHARACTER_INPUT_INVALID | validation | false | none |
| CHARACTER_BINDING_NOT_FOUND | validation | false | none |
| CHARACTER_BINDING_DENIED | policy | false | none |
| CHARACTER_BINDING_STALE | conflict | true | resume |
| CHARACTER_SNAPSHOT_UNAVAILABLE | unavailable | false | none |
| DEFAULT_EXECUTOR_DISABLED | policy | false | none |
| IDEMPOTENCY_CONFLICT | conflict | false | none |
| CHARACTER_CURSOR_INVALID | validation | false | none |

## CTR-ITEM-18-008 Mock

MockCharacterRegistry 使用生产 entity、CAS、binding validation 与 resolver；目标域通过 exact-ref fixture 注入。Mock 不自动创建缺失绑定，也不将名称解析为 latest。

## CTR-ITEM-18-009 Consumer

App 管理 Character metadata/绑定，并在 Agent StartInput/TaskBoard assignment 中传 exact characterRef。App 自行渲染角色 UI/文案。无 Character 的消费者使用 default executor，不需要创建占位对象。

## CTR-ITEM-18-010 Versioning

Character snapshot schema 与 executor resolution receipt 版本化。任何影响 prompt、model、capability 或 Memory policy 的变更都创建新 revision；改变绑定求交/default executor 语义属于 breaking/security review。

## CTR-ITEM-18-011 Optional built-in catalog

`CharacterCatalogSourcePort.list/resolve` 只返回 immutable catalog descriptor、provenance/license/content digest 与可选 CharacterDraft；catalog 默认未装配且不自动 install/create。App 必须显式选择 exact catalog entry version，并通过普通 create/validate/policy 产生 owner-scoped Character。catalog 不能携带 executable callback、credential/root grant、自动启用 Tool/Skill/MCP 或产品专属 UI copy；缺失/离线/签名或 license 不合格返回 `CHARACTER_CATALOG_UNAVAILABLE | CHARACTER_CATALOG_ENTRY_INVALID`，不回退到同名 latest。

## CTR-ITEM-18-012 Character execution profile

Character 可定义 `developerInstructionsRef`、`modelReasoningEffort`、`sandboxMode`、`permissionProfileRef` 作为 Agent 执行档案的可选 defaults。解析结果交给 ITEM-07 冻结，优先级固定为 Character defaults → explicit Start/spawn selection → Runtime defaults → parent → Host/Policy ceiling；后三层只能收紧。不支持的 effort/sandbox/profile 在 Run/model dispatch 前 fail closed，不静默 fallback。

## CTR-ITEM-18-013 Built-in execution-profile presets

Runtime 必须提供 immutable `default | worker | explorer` 三个 versioned execution-profile preset，但 preset 不是 durable Character，不出现在 Character CRUD/list 中。`default` 面向普通 Run；`worker` 默认更窄权限与有界预算；`explorer` 可放宽读取/搜索策略但仍不能超过 parent/Host/Policy，也不授予新 root/network/write。Preset 只是命名组合，不建第三权限 evaluator。

P0 Domain `classifyExecutionProfilePresetV1({ preset })` 只分类该三字面；未知字面 `CHARACTER_INPUT_INVALID`。不实现 fingerprint、effort/sandbox 或第三权限 evaluator。

## CTR-ITEM-18-014 Character list limit domain（001-A）

`WO-ITEM-18-001-A` 已验收 `validateCharacterListLimitV1` 的 `1..200`。不实现 draft、binding 或 fingerprint。

- **Surface：** `packages/sdk/src/character/core/domain/list-limit.ts#validateCharacterListLimitV1`。无 public export。
- **输入 / 输出：** closed `{ limit }` → frozen `{ limit }`。
- **稳定错误：** `CHARACTER_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-18-009`。后继 001 list/catalog。
- **版本：** `1`。draft/binding/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-18-015 Character state domain（001-B）

`WO-ITEM-18-001-B` 已验收 `classifyCharacterStateV1` 的三字面。不实现转移或 persist。

- **Surface：** `packages/sdk/src/character/core/domain/character-state.ts#classifyCharacterStateV1`。无 public export。
- **输入 / 输出：** closed `{ state }` → frozen `{ state }`。
- **稳定错误：** `CHARACTER_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-18-010`。后继 001 persist。
- **版本：** `1`。转移表/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-18-016 Character binding-availability domain（001-C）

`WO-ITEM-18-001-C` 已验收 `classifyCharacterBindingAvailabilityV1` 的五字面。不实现 binding persist 或 fingerprint。

- **Surface：** `packages/sdk/src/character/core/domain/binding-availability.ts#classifyCharacterBindingAvailabilityV1`。无 public export。
- **输入 / 输出：** closed `{ availability }` → frozen `{ availability }`。
- **稳定错误：** `CHARACTER_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-18-011`。后继 001 binding。
- **版本：** `1`。binding persist/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-18-017 Executor kind domain（001-D）

`WO-ITEM-18-001-D` 已验收 `classifyExecutorKindV1` 的二字面。不实现 resolution 或 fingerprint。

- **Surface：** `packages/sdk/src/character/core/domain/executor-kind.ts#classifyExecutorKindV1`。无 public export。
- **输入 / 输出：** closed `{ kind }` → frozen `{ kind }`。
- **稳定错误：** `CHARACTER_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-18-012`。后继 001 resolver。
- **版本：** `1`。resolution/fingerprint/001 整页进入本切片为 breaking。

## CTR-ITEM-18-018 Execution-profile preset domain（001-E）

`WO-ITEM-18-001-E` 已验收 `classifyExecutionProfilePresetV1` 的三字面。不实现 fingerprint、effort/sandbox 或 resolution。

- **Surface：** `packages/sdk/src/character/core/domain/execution-profile-preset.ts#classifyExecutionProfilePresetV1`。无 public export。
- **输入 / 输出：** closed `{ preset }` → frozen `{ preset }`。
- **稳定错误：** `CHARACTER_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-18-013`。后继 001 / 07 profile resolve。
- **版本：** `1`。fingerprint/effort/sandbox/001 整页进入本切片为 breaking。

## CTR-ITEM-18-019 Character owner ∩ CAS persist-intent（001-OWNER）

`WO-ITEM-18-001-OWNER` 已验收 Domain `intersectAndPrepareCharacterWriteV1`：draft 闭集 + Character 自有 fingerprint + owner CAS。不写 Host。不解析 binding 存在性。不验 effort/sandbox/permission。

- **Surface：** `packages/sdk/src/character/core/domain/owner-cas.ts#intersectAndPrepareCharacterWriteV1`。无 public export。
- **输入 / 输出：** Runtime owner + create/update → accepted persist-intent。
- **稳定错误：** `CHARACTER_INPUT_INVALID`、`CHARACTER_STALE_REVISION`、`IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-18-014`。不要冻 001 整页。
- **版本：** `1`。Store 写入 / binding 存在性 / 001 整页进入本切片为 breaking。

## CTR-ITEM-18-020 Character persist-intent store（003-A）

`WO-ITEM-18-003-A` 已验收 Application `persistCharacterWriteV1`：001-OWNER 后再 AtomicStore CAS。不解析 binding 存在性。

- **Surface：** `packages/sdk/src/character/core/application/persist-character.ts#persistCharacterWriteV1`。无 public export。
- **输入 / 输出：** store + OWNER 输入（无 current）→ persistIntent + characterRef + storeRevision。
- **稳定错误：** OWNER 码 + `CHARACTER_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-18-015`。不要冻 003 整页。
- **版本：** `1`。binding 存在性 / catalog / 003 整页进入本切片为 breaking。

## CTR-ITEM-18-021 Character get persist-intent（003-B）

`WO-ITEM-18-003-B` 已验收 Application `getCharacterWriteV1`：按 exact `characterRef` 读回 003-A persist-intent。禁止 silent latest。不投影 CharacterSnapshot。不 list。

- **Surface：** `packages/sdk/src/character/core/application/get-character.ts#getCharacterWriteV1`。无 public export。
- **输入 / 输出：** store + runtimeOwner + exact characterRef → persistIntent + characterRef + storeRevision。
- **稳定错误：** `CHARACTER_INPUT_INVALID`、`CHARACTER_NOT_FOUND`。
- **Mock / 消费方：** focused `FX-ITEM-18-016`。不要冻 003 整页。
- **版本：** `1`。CharacterSnapshot / list / catalog / 003 整页进入本切片为 breaking。

## CTR-ITEM-18-022 Character list persist-intent page（003-C）

`WO-ITEM-18-003-C` 已验收 Application `listCharacterWriteV1`：Runtime owner 的 AtomicStore `character-entry` 窗口 + Host cursor 原样往返。不投影 CharacterSnapshot。不实现 states 过滤。

- **Surface：** `packages/sdk/src/character/core/application/list-character.ts#listCharacterWriteV1`。无 public export。
- **输入 / 输出：** store + runtimeOwner + limit + optional cursor → persist-intent 页 + optional nextCursor。
- **稳定错误：** `CHARACTER_INPUT_INVALID`、`CHARACTER_CURSOR_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-18-017`。不要冻 003 整页。
- **版本：** `1`。states 过滤 / CharacterSnapshot / catalog / 003 整页进入本切片为 breaking。

## CTR-ITEM-18-023 Character public delete 源状态

`001-B` 只分类三字面，不实现转移。公共 facade 只有 `delete()`，receipt `state` 写死 `"tombstoned"`。无第二 `tombstone()` command。

**纠偏（001-DELETE-B）：** 同一条 public `delete` 允许 `active|disabled → tombstoned`。`disabled` 仍不是 delete 的中间态，只是合法源状态。`active→disabled` 仍归 001-DISABLE；`disabled→active` 仍归 001-ENABLE。禁止新 command / 新 tag。非 replay 的 `tombstoned` 仍 `CHARACTER_STALE_REVISION`。不把 001 / 003 整页标 ready。

- **Surface：** 合同纠偏；产品由 [`WO-ITEM-18-001-DELETE-B`](./work-orders/WO-ITEM-18-001-DELETE-B.md) 收口。
- **输入 / 输出：** public delete 边 = `active|disabled → tombstoned`。
- **稳定错误：** 非 `{active,disabled}` 且非合法 delete replay → `CHARACTER_STALE_REVISION`。
- **Mock / 消费方：** `WO-ITEM-18-001-DELETE` / `001-DELETE-B`。
- **版本：** `1`。新 tombstone command / 001 整页进入本切片为 breaking。

## CTR-ITEM-18-030 Character delete 源状态含 disabled（001-DELETE-B）

`WO-ITEM-18-001-DELETE-B` 已验收同一 `intersectAndPrepareCharacterDeleteV1`：`current.state∈{active,disabled}` 可前进到 `tombstoned`。不新 command、不新 tag。

- **Surface：** `packages/sdk/src/character/core/domain/delete-cas.ts#intersectAndPrepareCharacterDeleteV1`。
- **输入 / 输出：** 与 001-DELETE 相同闭集。
- **稳定错误：** `CHARACTER_INPUT_INVALID`、`CHARACTER_STALE_REVISION`、`IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-18-024`。001-DELETE 回归。
- **版本：** `1`。新 tombstone command / 001 整页进入本切片为 breaking。

## CTR-ITEM-18-024 Character delete tombstone persist-intent（001-DELETE）

`WO-ITEM-18-001-DELETE` 已验收 Domain `intersectAndPrepareCharacterDeleteV1`：delete fingerprint + owner CAS + `tombstoned` persist-intent。不写 Host。不 disable。

- **Surface：** `packages/sdk/src/character/core/domain/delete-cas.ts#intersectAndPrepareCharacterDeleteV1`。无 public export。
- **输入 / 输出：** Runtime owner + delete + current → accepted tombstone persist-intent。
- **稳定错误：** `CHARACTER_INPUT_INVALID`、`CHARACTER_STALE_REVISION`、`IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-18-018`。不要冻 001 整页。
- **版本：** `1`。Store 写入 / disable / 001 整页进入本切片为 breaking。

## CTR-ITEM-18-025 Character delete persist-intent store（003-D）

`WO-ITEM-18-003-D` 已验收 Application `persistCharacterDeleteV1`：001-DELETE 后再 AtomicStore CAS。不 disable。

- **Surface：** `packages/sdk/src/character/core/application/persist-delete.ts#persistCharacterDeleteV1`。无 public export。
- **输入 / 输出：** store + DELETE 输入（无 current）→ tombstone persistIntent + characterRef + storeRevision。
- **稳定错误：** DELETE 码 + `CHARACTER_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-18-019`。不要冻 003 整页。
- **版本：** `1`。disable / 003 整页进入本切片为 breaking。

## CTR-ITEM-18-026 Character disable persist-intent（001-DISABLE）

`WO-ITEM-18-001-DISABLE` 已验收 Domain `intersectAndPrepareCharacterDisableV1`：disable fingerprint + owner CAS + `disabled` persist-intent。不写 Host。不 enable。不改 public delete 边。

- **Surface：** `packages/sdk/src/character/core/domain/disable-cas.ts#intersectAndPrepareCharacterDisableV1`。无 public export。
- **输入 / 输出：** Runtime owner + disable + current → accepted disabled persist-intent。
- **稳定错误：** `CHARACTER_INPUT_INVALID`、`CHARACTER_STALE_REVISION`、`IDEMPOTENCY_CONFLICT`。
- **Mock / 消费方：** focused `FX-ITEM-18-020`。不要冻 001 整页。
- **版本：** `1`。Store 写入 / enable / 001 整页进入本切片为 breaking。

## CTR-ITEM-18-027 Character disable persist-intent store（003-E）

`WO-ITEM-18-003-E` 已验收 Application `persistCharacterDisableV1`：001-DISABLE 后再 AtomicStore CAS。不 enable。

- **Surface：** `packages/sdk/src/character/core/application/persist-disable.ts#persistCharacterDisableV1`。无 public export。
- **输入 / 输出：** store + DISABLE 输入（无 current）→ disabled persistIntent + characterRef + storeRevision。
- **稳定错误：** DISABLE 码 + `CHARACTER_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-18-021`。不要冻 003 整页。
- **版本：** `1`。enable / 003 整页进入本切片为 breaking。

## CTR-ITEM-18-028 Character enable persist-intent（001-ENABLE）

`WO-ITEM-18-001-ENABLE` 已验收 Domain `intersectAndPrepareCharacterEnableV1`：enable fingerprint + owner CAS + `active` persist-intent。不写 Host。不改 public delete 边。不复活 `tombstoned`。

- **Surface：** `packages/sdk/src/character/core/domain/enable-cas.ts#intersectAndPrepareCharacterEnableV1`。无 public export。无 public `enable()`。
- **输入 / 输出：** Runtime owner + enable + current → accepted `state=active` persist-intent。根闭集 `runtimeOwner` / `command:"enable"` / `enable:{characterRef,expectedRevision,idempotencyKey}` / `current`。fingerprint tag=`prologue.character.enable.v1\0`；payload `{command:"enable",characterRef}`；limits 同 001-OWNER。`current.state` 必须是 `disabled` 才可前进；合法 replay 保持 `active` 且 revision 不涨；`tombstoned` 或非 replay 的 `active` 发 `CHARACTER_STALE_REVISION`。
- **稳定错误：** `CHARACTER_INPUT_INVALID`、`CHARACTER_STALE_REVISION`、`IDEMPOTENCY_CONFLICT`。不发 `CHARACTER_NOT_FOUND` / `CHARACTER_DISABLED`。
- **Mock / 消费方：** focused `FX-ITEM-18-022`。不要冻 001 整页。
- **版本：** `1`。Store 写入 / `disabled→tombstoned` / 001 整页进入本切片为 breaking。

## CTR-ITEM-18-029 Character enable persist-intent store（003-F）

`WO-ITEM-18-003-F` 已验收 Application `persistCharacterEnableV1`：001-ENABLE 后再 AtomicStore CAS。不复活 tombstone。

- **Surface：** `packages/sdk/src/character/core/application/persist-enable.ts#persistCharacterEnableV1`。无 public export。
- **输入 / 输出：** store + ENABLE 输入（无 current）→ active persistIntent + characterRef + storeRevision。
- **稳定错误：** ENABLE 码 + `CHARACTER_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-18-023`。不要冻 003 整页。
- **版本：** `1`。`disabled→tombstoned` / 003 整页进入本切片为 breaking。

## CTR-ITEM-18-031 Character replaceBindings persist-intent（001-BINDING）

`WO-ITEM-18-001-BINDING` 冻结 Domain `intersectAndPrepareCharacterBindingWriteV1`：`replaceBindings` 闭集 + 注入 `resolvedTargets` + 必须调用 001-C + owner CAS + bindings fingerprint。不写 Host。不读 Skill/Tool/MCP/Memory 仓库。不实现 `modelBinding`。不发明 add/remove。

- **Surface：** `packages/sdk/src/character/core/domain/binding-write.ts#intersectAndPrepareCharacterBindingWriteV1`。无 public export。
- **输入 / 输出：** Runtime owner + `command:"replaceBindings"` + `{characterRef,expectedRevision,idempotencyKey,bindings}` + current + `resolvedTargets` → accepted persist-intent。声明 refs 与 resolved 集合必须相等。`available` 才前进；`missing`→`CHARACTER_BINDING_NOT_FOUND`；`stale`→`CHARACTER_BINDING_STALE`；`denied`/`disabled`→`CHARACTER_BINDING_DENIED`。fingerprint tag=`prologue.character.bindings.v1\0`。
- **稳定错误：** `CHARACTER_INPUT_INVALID`、`CHARACTER_STALE_REVISION`、`IDEMPOTENCY_CONFLICT`、`CHARACTER_BINDING_NOT_FOUND`、`CHARACTER_BINDING_DENIED`、`CHARACTER_BINDING_STALE`。不发 `CHARACTER_NOT_FOUND` / `CHARACTER_DISABLED`。
- **Mock / 消费方：** focused `FX-ITEM-18-025`。001-C 回归。后继 003 binding store。不要冻 001 整页。
- **版本：** `1`。Store 写入 / live Port / 标 001 ready 为 breaking。

## CTR-ITEM-18-032 Character replaceBindings persist-intent store（003-G）

`WO-ITEM-18-003-G` 冻结 Application `persistCharacterBindingWriteV1`：001-BINDING 后再 AtomicStore CAS。不 live resolve。不 `modelBinding`。

- **Surface：** `packages/sdk/src/character/core/application/persist-bindings.ts#persistCharacterBindingWriteV1`。无 public export。
- **输入 / 输出：** store + BINDING 输入（无 current）→ replaceBindings persistIntent + characterRef + storeRevision。
- **稳定错误：** BINDING 码 + `CHARACTER_INPUT_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-18-026`。测试注入 `createAtomicStoreKernel`。不要冻 003 整页。
- **版本：** `1`。live Port / 003 整页进入本切片为 breaking。

## CTR-ITEM-18-033 Character catalog install persist-intent（008-A）

`WO-ITEM-18-008-A` 冻结 Domain `intersectAndPrepareCharacterCatalogInstallV1`：注入 catalog 条目 + digest/license/latest 预检 + 必须调用 001-OWNER `create`。不写 Host。不读 catalog Port。不发明 catalog fingerprint tag。不计算 SHA。

- **Surface：** `packages/sdk/src/character/core/domain/catalog-install.ts#intersectAndPrepareCharacterCatalogInstallV1`。无 public export。
- **输入 / 输出：** Runtime owner + `command:"install"` + `{catalogEntryRef,expectedDigest,idempotencyKey}` + 注入 `catalogEntry` → accepted OWNER `create` persist-intent + `catalogEntryRef` + `contentDigest`。digest 形合法但不相等 → `CHARACTER_CATALOG_ENTRY_STALE`。`latest` / 缺 draft / callback / metadata≠draft → `CHARACTER_CATALOG_ENTRY_INVALID`。
- **稳定错误：** `CHARACTER_INPUT_INVALID`、`CHARACTER_CATALOG_ENTRY_INVALID`、`CHARACTER_CATALOG_ENTRY_STALE`、`IDEMPOTENCY_CONFLICT`。不发 `CHARACTER_CATALOG_UNAVAILABLE`。
- **Mock / 消费方：** focused `FX-ITEM-18-027`。001-OWNER 回归。不要冻 008 整页。
- **版本：** `1`。live Port / Store / 标 008 ready 为 breaking。

## CTR-ITEM-18-034 Character catalog source Domain（008-B）

`WO-ITEM-18-008-B` 冻结 Domain `queryCharacterCatalogSourceV1`：注入 catalog 表 + `assembled` 门 + 必须调用 001-A `limit` + exact resolve。draft 可选。不写 Host。不读 live Port。不调 008-A。不发明 catalog fingerprint tag / cursor。

- **Surface：** `packages/sdk/src/character/core/domain/catalog-source.ts#queryCharacterCatalogSourceV1`。无 public export。
- **输入 / 输出：** `{catalog, command:"list"|"resolve", list?|resolve?}` → frozen first page 或单条 entry。`assembled=false` / miss → `CHARACTER_CATALOG_UNAVAILABLE`。`latest` / 畸形条目 → `CHARACTER_CATALOG_ENTRY_INVALID`。
- **稳定错误：** `CHARACTER_INPUT_INVALID`、`CHARACTER_CATALOG_ENTRY_INVALID`、`CHARACTER_CATALOG_UNAVAILABLE`。不发 `CHARACTER_CATALOG_ENTRY_STALE` / `CHARACTER_NOT_FOUND`。
- **Mock / 消费方：** focused `FX-ITEM-18-028`。001-A / 008-A 回归。不要冻 008 整页。
- **版本：** `1`。live Port / cursor codec / 标 008 ready 为 breaking。

## CTR-ITEM-18-035 CharacterSnapshot 核心信封 domain（001-SNAP）

`WO-ITEM-18-001-SNAP` 冻结 `validateCharacterSnapshotCoreV1`：闭集 `{ schemaVersion, ref, state, revision, metadata }`。必须抽出 `{ state }` 调用 001-B。`schemaVersion` leftover 钉数字 `1`。`ref` leftover 钉 ExactRef `"character"`。`revision` leftover 钉整数 `1..2147483647` 非 `-0`，不要求等于 `ref.revision`。`metadata` leftover 钉 `{ name }` UTF-8 `0..1024`。`integrityFingerprint` / 数组 / `createdAt` extra。不解 persist / digest / Date。不发明 `CHARACTER_SNAPSHOT_INVALID`。001-B 合法 `{ state }` 对本刀非法。

- **Surface：** `packages/sdk/src/character/core/domain/snapshot-core.ts#validateCharacterSnapshotCoreV1`。无 public export。
- **输入 / 输出：** closed 五键 → frozen `{ schemaVersion, ref, state, revision, metadata }`。`state` 为 001-B frozen 成功值。
- **稳定错误：** `CHARACTER_INPUT_INVALID`。本切片不发 `CHARACTER_SNAPSHOT_INVALID`。001-B 错误原样。
- **Mock / 消费方：** focused `FX-ITEM-18-029`。001-B 回归。不要冻 001 整页。
- **版本：** `1`。fingerprint / 数组 / persist / leftover 钉 digest / leftover 钉 `revision === ref.revision` / 独立 `{ state }` / 整包喂 001-B / 标 001 ready 为 breaking。

## CTR-ITEM-18-036 CharacterSnapshot binding 数组信封 domain（001-BIND）

`WO-ITEM-18-001-BIND` 冻结 `validateCharacterSnapshotBindV1`：闭集 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs }`。必须抽出 SNAP 五键。三数组 leftover 钉 dense `0..128` ExactRef `"skill"` / `"tool"` / `"mcp-server"`。空数组合法。不发明 unique。`integrityFingerprint` / `createdAt` extra。不解 persist / digest / Date。不发明 `CHARACTER_SNAPSHOT_INVALID` / `CHARACTER_BIND_INVALID`。SNAP 合法五键对本刀非法。缺三数组不得退回 SNAP。

- **Surface：** `packages/sdk/src/character/core/domain/snapshot-bind.ts#validateCharacterSnapshotBindV1`。无 public export。
- **输入 / 输出：** closed 八键 → frozen `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs }`。前五键为 SNAP frozen 成功值。
- **稳定错误：** `CHARACTER_INPUT_INVALID`。本切片不发 `CHARACTER_SNAPSHOT_INVALID` / `CHARACTER_BIND_INVALID`。SNAP 错误原样。
- **Mock / 消费方：** focused `FX-ITEM-18-030`。SNAP 回归。不要冻 001 整页。
- **版本：** `1`。fingerprint / unique / persist / leftover 钉 digest / leftover 钉 `createdAt` / 独立 `{ skillRefs }` / 整包喂 SNAP / 缺三数组退回 SNAP / 抽出 BINDING / 标 001 ready 为 breaking。

## CTR-ITEM-18-037 CharacterSnapshot createdAt 信封 domain（001-TIME）

`WO-ITEM-18-001-TIME` 冻结 `validateCharacterSnapshotTimeV1`：闭集 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt }`。必须抽出 BIND 八键。`createdAt` leftover 钉 identity UTF-8 `1..256`。不解 Date。`updatedAt` / `integrityFingerprint` extra。不解 persist / digest。不发明 `CHARACTER_TIME_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。BIND 合法八键对本刀非法。缺 `createdAt` 不得退回 BIND。

- **Surface：** `packages/sdk/src/character/core/domain/snapshot-time.ts#validateCharacterSnapshotTimeV1`。无 public export。
- **输入 / 输出：** closed 九键 → frozen `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt }`。前八键为 BIND frozen 成功值。
- **稳定错误：** `CHARACTER_INPUT_INVALID`。本切片不发 `CHARACTER_TIME_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。BIND 错误原样。
- **Mock / 消费方：** focused `FX-ITEM-18-031`。BIND 回归。不要冻 001 整页。
- **版本：** `1`。Date / fingerprint / persist / leftover 钉 digest / leftover 钉 `updatedAt` 双必填 / 独立 `{ createdAt }` / 整包喂 BIND / 缺 createdAt 退回 BIND / 标 001 ready 为 breaking。

## CTR-ITEM-18-038 CharacterSnapshot updatedAt 信封 domain（001-STAMP）

`WO-ITEM-18-001-STAMP` 冻结 `validateCharacterSnapshotStampV1`：闭集 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt }`。必须抽出 TIME 九键。`updatedAt` leftover 钉 identity UTF-8 `1..256`。不解 Date。`integrityFingerprint` extra。不解 persist / digest。不发明 `CHARACTER_STAMP_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。TIME 合法九键对本刀非法。缺 `updatedAt` 不得退回 TIME。

- **Surface：** `packages/sdk/src/character/core/domain/snapshot-stamp.ts#validateCharacterSnapshotStampV1`。无 public export。
- **输入 / 输出：** closed 十键 → frozen `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt }`。前九键为 TIME frozen 成功值。
- **稳定错误：** `CHARACTER_INPUT_INVALID`。本切片不发 `CHARACTER_STAMP_INVALID` / `CHARACTER_TIME_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。TIME 错误原样。
- **Mock / 消费方：** focused `FX-ITEM-18-032`。TIME 回归。不要冻 001 整页。
- **版本：** `1`。Date / fingerprint / persist / leftover 钉 digest / 独立 `{ updatedAt }` / 整包喂 TIME / 缺 updatedAt 退回 TIME / 抽出 BIND/SNAP / 标 001 ready 为 breaking。

## CTR-ITEM-18-039 CharacterSnapshot promptRef 信封 domain（001-PROMPT）

`WO-ITEM-18-001-PROMPT` 冻结 `validateCharacterSnapshotPromptV1`：闭集 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef }`。必须抽出 STAMP 十键。`promptRef` leftover 钉 ExactRef `"prompt-template"`。`integrityFingerprint` extra。不解 persist / digest。不发明 `CHARACTER_PROMPT_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。STAMP 合法十键对本刀非法。缺 `promptRef` 不得退回 STAMP。

- **Surface：** `packages/sdk/src/character/core/domain/snapshot-prompt.ts#validateCharacterSnapshotPromptV1`。无 public export。
- **输入 / 输出：** closed 十一键 → frozen `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef }`。前十键为 STAMP frozen 成功值。`promptRef` leftover ExactRef `"prompt-template"`。
- **稳定错误：** `CHARACTER_INPUT_INVALID`。本切片不发 `CHARACTER_PROMPT_INVALID` / `CHARACTER_STAMP_INVALID` / `CHARACTER_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。STAMP 错误原样。
- **Mock / 消费方：** focused `FX-ITEM-18-033`。STAMP 回归。不要冻 001 整页。
- **版本：** `1`。persist / leftover 钉 digest / leftover 钉 modelBinding / 独立 `{ promptRef }` / 整包喂 STAMP / 缺 promptRef 退回 STAMP / 抽出 TIME/BIND / 标 001 ready 为 breaking。

## CTR-ITEM-18-040 CharacterSnapshot developerInstructionsRef 信封 domain（001-INSTR）

`WO-ITEM-18-001-INSTR` 冻结 `validateCharacterSnapshotInstrV1`：闭集 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef }`。必须抽出 PROMPT 十一键。`developerInstructionsRef` leftover 钉 ExactRef `"result-resource"`。`integrityFingerprint` extra。不解 persist / digest。不发明 `CHARACTER_INSTR_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。PROMPT 合法十一键对本刀非法。缺 `developerInstructionsRef` 不得退回 PROMPT。

- **Surface：** `packages/sdk/src/character/core/domain/snapshot-instr.ts#validateCharacterSnapshotInstrV1`。无 public export。
- **输入 / 输出：** closed 十二键 → frozen `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef }`。前十一键为 PROMPT frozen 成功值。`developerInstructionsRef` leftover ExactRef `"result-resource"`。
- **稳定错误：** `CHARACTER_INPUT_INVALID`。本切片不发 `CHARACTER_INSTR_INVALID` / `CHARACTER_PROMPT_INVALID` / `CHARACTER_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。PROMPT 错误原样。
- **Mock / 消费方：** focused `FX-ITEM-18-034`。PROMPT 回归。不要冻 001 整页。
- **版本：** `1`。persist / leftover 钉 digest / leftover 钉 modelBinding / 独立 `{ developerInstructionsRef }` / 整包喂 PROMPT / 缺 developerInstructionsRef 退回 PROMPT / 抽出 STAMP/TIME / 标 001 ready 为 breaking。

## CTR-ITEM-18-041 CharacterSnapshot permissionProfileRef 信封 domain（001-PERM）

`WO-ITEM-18-001-PERM` 冻结 `validateCharacterSnapshotPermV1`：闭集 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef, permissionProfileRef }`。必须抽出 INSTR 十二键。`permissionProfileRef` leftover 钉 ExactRef `"permission-profile"`。`integrityFingerprint` extra。不解 persist / digest。不发明 `CHARACTER_PERM_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。INSTR 合法十二键对本刀非法。缺 `permissionProfileRef` 不得退回 INSTR。

- **Surface：** `packages/sdk/src/character/core/domain/snapshot-perm.ts#validateCharacterSnapshotPermV1`。无 public export。
- **输入 / 输出：** closed 十三键 → frozen `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef, permissionProfileRef }`。前十二键为 INSTR frozen 成功值。`permissionProfileRef` leftover ExactRef `"permission-profile"`。
- **稳定错误：** `CHARACTER_INPUT_INVALID`。本切片不发 `CHARACTER_PERM_INVALID` / `CHARACTER_INSTR_INVALID` / `CHARACTER_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。INSTR 错误原样。
- **Mock / 消费方：** focused `FX-ITEM-18-035`。INSTR 回归。不要冻 001 整页。
- **版本：** `1`。persist / leftover 钉 digest / leftover 钉 modelBinding / leftover 钉 sandboxMode / leftover 钉 memoryPolicyRef / 独立 `{ permissionProfileRef }` / 整包喂 INSTR / 缺 permissionProfileRef 退回 INSTR / 抽出 PROMPT/STAMP/TIME / 标 001 ready 为 breaking。

## CTR-ITEM-18-042 CharacterSnapshot memoryPolicyRef 信封 domain（001-MPOL）

`WO-ITEM-18-001-MPOL` 冻结 `validateCharacterSnapshotMpolV1`：闭集 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef, permissionProfileRef, memoryPolicyRef }`。必须抽出 PERM 十三键。`memoryPolicyRef` leftover 钉 ExactRef `"memory-policy"`。`integrityFingerprint` extra。不解 persist / digest。不发明 `CHARACTER_MPOL_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。PERM 合法十三键对本刀非法。缺 `memoryPolicyRef` 不得退回 PERM。

- **Surface：** `packages/sdk/src/character/core/domain/snapshot-mpol.ts#validateCharacterSnapshotMpolV1`。无 public export。
- **输入 / 输出：** closed 十四键 → frozen `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef, permissionProfileRef, memoryPolicyRef }`。前十三键为 PERM frozen 成功值。`memoryPolicyRef` leftover ExactRef `"memory-policy"`。
- **稳定错误：** `CHARACTER_INPUT_INVALID`。本切片不发 `CHARACTER_MPOL_INVALID` / `CHARACTER_PERM_INVALID` / `CHARACTER_SNAPSHOT_INVALID` / `ADMIN_INPUT_INVALID`。PERM 错误原样。
- **Mock / 消费方：** focused `FX-ITEM-18-036`。PERM 回归。不要冻 001 整页。
- **版本：** `1`。persist / leftover 钉 digest / leftover 钉 modelBinding / leftover 钉 sandboxMode / 独立 `{ memoryPolicyRef }` / 整包喂 PERM / 缺 memoryPolicyRef 退回 PERM / 抽出 INSTR/PROMPT/STAMP / wrapping INSTR leftover-pin 两枚 NEW optional / 标 001 ready 为 breaking。

## CTR-ITEM-18-043 CharacterSnapshot INSTR+memoryPolicyRef 信封 domain（001-JOIN）

`WO-ITEM-18-001-JOIN` 冻结 `validateCharacterSnapshotJoinV1`：闭集 INSTR 十二键 + `memoryPolicyRef`。必须抽出 INSTR 十二键调用 `validateCharacterSnapshotInstrV1`。`memoryPolicyRef` leftover 钉 ExactRef `"memory-policy"`。PERM 已 leftover 钉 INSTR+permissionProfileRef 兄弟信封；JOIN 抽出 INSTR，不是 wrapping INSTR leftover-pin permissionProfileRef。MPOL wrapping PERM leftover-pin memoryPolicyRef 是另一闭集，不得重冻。不解 persist / Date / digest。不调用 PERM / MPOL / PROMPT / STAMP / kernel `validateExactRef`。不发明 `CHARACTER_JOIN_INVALID` / `CHARACTER_MPOL_INVALID` / `CHARACTER_PERM_INVALID`。缺 `memoryPolicyRef` 不得退回 INSTR。INSTR 合法十二键对本刀非法。本刀合法十三键对 INSTR 非法。PERM 合法十三键对本刀非法。MPOL 合法十四键对本刀非法。禁止 wrapping INSTR leftover-pin permissionProfileRef。禁止 wrapping PERM leftover-pin memoryPolicyRef。禁止 wrapping MPOL leftover-pin digest/modelBinding/sandboxMode。禁止 wrapping PROMPT leftover-pin memoryPolicyRef。禁止 dual-required。

- **Surface：** `packages/sdk/src/character/core/domain/snapshot-join.ts#validateCharacterSnapshotJoinV1`。无 public export。
- **输入 / 输出：** closed 十三键 → frozen INSTR 成功值 + `memoryPolicyRef`。
- **稳定错误：** `CHARACTER_INPUT_INVALID` 及 INSTR 原样码。本切片不发 `CHARACTER_JOIN_INVALID` / `CHARACTER_MPOL_INVALID`。
- **Mock / 消费方：** focused `FX-ITEM-18-037`。001-INSTR 回归。不要冻 001 整页。
- **版本：** `1`。digest / persist / Date / leftover 钉 modelBinding / leftover 钉 sandboxMode / wrapping INSTR leftover-pin permissionProfileRef / wrapping PERM leftover-pin memoryPolicyRef / wrapping MPOL leftover-pin digest/modelBinding/sandboxMode / wrapping PROMPT leftover-pin memoryPolicyRef / 独立 `{ memoryPolicyRef }` / 整包喂 INSTR / 缺 memoryPolicyRef 退回 INSTR / 抽出 PERM/MPOL / dual-required / 重冻 PERM / 重冻 MPOL / 标 001 ready 为 breaking。

## CTR-ITEM-18-044 Character module-local core（013）

`WO-ITEM-18-013` 把已验收 Domain/Application 收入 `character/core/{domain,application,index.ts}`。不改变 persist/get/list/delete/enable/disable/binding/Domain 行为与错误码；无 public export、无 ports/adapter 空壳、无旧路径 shim。

- **Surface：** source-internal `packages/sdk/src/character/core/index.ts`。既有文件改挂 `core/` 下同名路径。不是 package public。
- **输入 / 输出：** 既有函数/类型/错误保持；只改 specifier。core index 精选导出，不用 `export *`。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-18/p0 topology + 既有 focused suites。无真实 public/composition consumer。
- **版本：** topology revision `1`。恢复旧路径 shim、core 再 import Host/Admin/adapters、空 ports 壳为 breaking。

## 完整 public / port signatures

```ts
type CharacterState = "active" | "disabled" | "tombstoned"; // P0 Domain classifyCharacterStateV1({ state })；未知字面 CHARACTER_INPUT_INVALID
type ExecutionProfilePresetKind = "default" | "worker" | "explorer"; // P0 Domain classifyExecutionProfilePresetV1({ preset })；未知字面 CHARACTER_INPUT_INVALID

interface CharacterSnapshot {
  schemaVersion: 1;
  ref: ExactRef<"character">;
  state: CharacterState;
  revision: number;
  metadata: CharacterSafeMetadata;
  promptRef?: ExactRef<"prompt-template">;
  developerInstructionsRef?: ExactRef<"result-resource">;
  modelBinding?: ExactModelSelection;
  modelReasoningEffort?: ModelReasoningEffort;
  sandboxMode?: SandboxMode;
  permissionProfileRef?: ExactRef<"permission-profile">; // leftover 钉 ExactRef<"permission-profile"> 三键；kind==="permission-profile"；snapshot permission 信封 P0 Domain validateCharacterSnapshotPermV1：闭集恰好 INSTR 十二键 + permissionProfileRef。必须抽出 INSTR 十二键调用 validateCharacterSnapshotInstrV1，不得把 permissionProfileRef 喂给 INSTR。禁止独立 { permissionProfileRef }。禁止缺 permissionProfileRef 退回 INSTR。禁止 leftover 钉 sandboxMode / memoryPolicyRef / digest
  skillRefs: readonly ExactRef<"skill">[];
  toolRefs: readonly ExactRef<"tool">[];
  mcpServerRefs: readonly ExactRef<"mcp-server">[];
  memoryPolicyRef?: ExactRef<"memory-policy">; // leftover 钉 ExactRef<"memory-policy"> 三键；kind==="memory-policy"；snapshot memory-policy 信封 P0 Domain validateCharacterSnapshotMpolV1：闭集恰好 PERM 十三键 + memoryPolicyRef。必须抽出 PERM 十三键调用 validateCharacterSnapshotPermV1，不得把 memoryPolicyRef 喂给 PERM。禁止独立 { memoryPolicyRef }。禁止缺 memoryPolicyRef 退回 PERM。禁止 leftover 钉 sandboxMode / digest / modelBinding。禁止 wrapping INSTR leftover-pin permissionProfileRef 与 memoryPolicyRef 两枚 NEW optional。INSTR+memoryPolicyRef 信封 P0 Domain validateCharacterSnapshotJoinV1：闭集恰好 INSTR 十二键 + memoryPolicyRef。JOIN 抽出 INSTR，不是 wrapping INSTR leftover-pin permissionProfileRef。必须抽出 INSTR 十二键调用 validateCharacterSnapshotInstrV1，不得把 memoryPolicyRef 喂给 INSTR。禁止独立 { memoryPolicyRef }。禁止抽出 PERM/MPOL。禁止 wrapping INSTR leftover-pin permissionProfileRef。禁止 wrapping PERM leftover-pin memoryPolicyRef。禁止 wrapping MPOL leftover-pin digest/modelBinding/sandboxMode。禁止 wrapping PROMPT leftover-pin memoryPolicyRef。禁止 dual-required。缺 memoryPolicyRef 不得退回 INSTR。permissionProfileRef extra 仍为本刀 extra；wrapping leftover 已由 001-JOIN 验收
  integrityFingerprint: string;
  createdAt: string;
  updatedAt: string;
}

interface CharacterFacade {
  create(input: { draft: CharacterDraft; idempotencyKey: string }):
    Promise<CharacterSnapshot>;
  update(input: {
    characterRef: ExactRef<"character">;
    draft: CharacterDraft;
    expectedRevision: number;
    idempotencyKey: string;
  }): Promise<CharacterSnapshot>;
  delete(input: {
    characterRef: ExactRef<"character">;
    expectedRevision: number;
    idempotencyKey: string;
  }): Promise<CharacterDeleteReceipt>;
  get(ref: ExactRef<"character">): Promise<CharacterSnapshot>;
  list(input: {
    states?: readonly CharacterState[];
    cursor?: string;
    limit: number;
  }): Promise<{ items: readonly CharacterSnapshot[]; nextCursor?: string }>;
  replaceBindings(input: {
    characterRef: ExactRef<"character">;
    bindings: CharacterBindings;
    expectedRevision: number;
    idempotencyKey: string;
  }): Promise<CharacterSnapshot>;
  resolveExecutor(input: ResolveExecutorInput & { abortSignal?: AbortSignal }):
    Promise<FrozenExecutorSnapshot>;
}

interface CharacterCatalogFacade {
  list(input: { cursor?: string; limit: number }): Promise<CharacterCatalogPage>;
  resolve(ref: ExactRef<"character-catalog-entry">): Promise<CharacterCatalogEntry>;
  install(input: {
    catalogEntryRef: ExactRef<"character-catalog-entry">;
    expectedDigest: string;
    idempotencyKey: string;
  }): Promise<CharacterSnapshot>;
}

interface CharacterRepositoryPort {
  create(input: CharacterCreateRecord): Promise<CharacterSnapshot>;
  compareAndSet(input: CharacterMutationRecord): Promise<CharacterSnapshot>;
  tombstone(input: CharacterDeleteRecord): Promise<CharacterDeleteReceipt>;
  get(ref: ExactRef<"character">): Promise<CharacterSnapshot | undefined>;
  list(input: CharacterRepositoryQuery): Promise<CharacterRepositoryPage>;
}

interface CharacterBindingResolverPort {
  resolve(input: CharacterBindings): Promise<ResolvedCharacterBindings>;
}

interface CharacterPromptSourcePort {
  resolve(ref: ExactRef<"prompt-template">): Promise<{
    contentRef: ExactRef<"result-resource">;
    contentFingerprint: string;
    sourceVersion: string;
  }>;
}

interface CharacterCatalogSourcePort {
  list(input: CharacterCatalogQuery): Promise<CharacterCatalogPage>;
  resolve(ref: ExactRef<"character-catalog-entry">): Promise<CharacterCatalogEntry | undefined>;
}
```

### Item-owned DTO 闭包

```ts
interface CharacterSafeMetadata {
  name: string;
  role?: string;
  description?: string;
}
interface CharacterBindings {
  promptRef?: ExactRef<"prompt-template">;
  modelBinding?: ExactModelSelection;
  skillRefs: readonly ExactRef<"skill">[];
  toolRefs: readonly ExactRef<"tool">[];
  mcpServerRefs: readonly ExactRef<"mcp-server">[];
  memoryPolicyRef?: ExactRef<"memory-policy">;
}
interface ExecutorOverrides {
  modelBinding?: ExactModelSelection;
  skillRefs?: readonly ExactRef<"skill">[];
  toolRefs?: readonly ExactRef<"tool">[];
  mcpServerRefs?: readonly ExactRef<"mcp-server">[];
  memoryPolicyRef?: ExactRef<"memory-policy">;
}
type CharacterBindingRef =
  | ExactRef<"prompt-template"> | ExactRef<"model"> | ExactRef<"skill">
  | ExactRef<"tool"> | ExactRef<"mcp-server"> | ExactRef<"memory-policy">;
interface ResolvedBinding {
  ref: CharacterBindingRef;
  revision: number;
  fingerprint: string;
  availability: "available" | "missing" | "disabled" | "stale" | "denied"; // P0 Domain classifyCharacterBindingAvailabilityV1({ availability })；未知字面 CHARACTER_INPUT_INVALID
}
interface ResolvedCharacterBindings {
  prompt?: ResolvedBinding;
  model?: ResolvedBinding;
  skills: readonly ResolvedBinding[];
  tools: readonly ResolvedBinding[];
  mcpServers: readonly ResolvedBinding[];
  memoryPolicy?: ResolvedBinding;
  bindingsFingerprint: string;
}
interface FrozenExecutorSnapshot {
  ref: ExactRef<"executor-snapshot">;
  kind: "character" | "default"; // P0 Domain classifyExecutorKindV1({ kind })；未知字面 CHARACTER_INPUT_INVALID
  characterRef?: ExactRef<"character">;
  characterRevision?: number;
  promptContentRef?: ExactRef<"result-resource">;
  bindings: ResolvedCharacterBindings;
  effectiveCapabilityFingerprint: string;
  resolutionReceiptRef: ExactRef<"resolution-receipt">;
  snapshotFingerprint: string;
}
interface CharacterDeleteReceipt {
  characterRef: ExactRef<"character">;
  revision: number;
  state: "tombstoned";
  replayed: boolean;
}

interface CharacterCatalogEntry {
  ref: ExactRef<"character-catalog-entry">;
  semanticVersion: string;
  safeMetadata: CharacterSafeMetadata;
  draft?: CharacterDraft;
  contentDigest: string;
  provenance: string;
  licenseId: string;
}
interface CharacterCatalogPage { items: readonly CharacterCatalogEntry[]; nextCursor?: string; }
interface CharacterCatalogQuery { cursor?: string; limit: number; }

interface CharacterCreateRecord {
  ownerFingerprint: string;
  draft: CharacterDraft;
  resolvedBindings: ResolvedCharacterBindings;
  draftFingerprint: string;
  idempotencyKey: string;
}
interface CharacterMutationRecord {
  characterRef: ExactRef<"character">;
  expectedRevision: number;
  draft?: CharacterDraft;
  bindings?: ResolvedCharacterBindings;
  idempotencyKey: string;
}
interface CharacterDeleteRecord {
  characterRef: ExactRef<"character">;
  expectedRevision: number;
  idempotencyKey: string;
}
interface CharacterRepositoryQuery {
  ownerFingerprint: string;
  states?: readonly CharacterState[];
  cursor?: string;
  limit: number;
}
interface CharacterRepositoryPage { items: readonly CharacterSnapshot[]; nextCursor?: string; }
```

`ExactRef`、`ExactModelSelection`、`AbortSignal` 属前置 Contract。safe metadata 各字符串 UTF-8 ≤1024 bytes、每类 binding ≤128、list/catalog limit `1..200`；unknown catalog/DTO field fail closed。

Public facade 无 owner/app/principal override；所有 ref kind lower-kebab。Character owns only Character snapshot/bindings；Prompt/App content、Model、Skill、Tool、MCP、Memory 的写 owner 不变。

## availability、binding 与版本不变量

- create/replaceBindings 在单一 revision commit 前解析全部 bindings；任一 missing/stale/cross-owner/disabled/denied 时零 Character mutation。resolution receipt 固定每个 target exact ref/revision/fingerprint 与 availability reason。
- CharacterState 仍是 `active | disabled | tombstoned`。`tombstoned` 不恢复。`disabled` 与 `tombstoned` 都对新 Run unavailable；既有 Run 只使用已 durable `FrozenExecutorSnapshot`，不查询 registry latest。
- **裁决（CTR-ITEM-18-023 / 001-DELETE-B）：** public `delete` 是一条 CAS：`active|disabled → tombstoned`。`disabled` 不是这条边的中间态。无第二 `tombstone()` command。对 disabled Character 开新 Run 仍发 `CHARACTER_DISABLED`。
- Prompt source callback 是 process attachment；缺失/指纹不匹配返回 `CHARACTER_PROMPT_UNAVAILABLE | CHARACTER_PROMPT_FINGERPRINT_MISMATCH`，不能以内联 prompt 或同名 latest 兜底。
- catalog list/resolve 只读；install 复验 exact entry/digest/provenance/license/policy 后委托普通 `create`。catalog 更新不改写已创建 Character。
- catalog/output metadata、prompt/body、binding descriptions 走 bounded safe projection；正文只用 ResultResourceRef。

扩展错误：

| code | category | retryable | recovery |
|---|---|---:|---|
| `CHARACTER_DISABLED` | policy | false | none |
| `CHARACTER_BINDING_VERSION_MISMATCH` | conflict | true | resume |
| `CHARACTER_PROMPT_UNAVAILABLE` | unavailable | true | retry |
| `CHARACTER_PROMPT_FINGERPRINT_MISMATCH` | conflict | true | resume |
| `CHARACTER_CATALOG_UNAVAILABLE` | unavailable | true | retry |
| `CHARACTER_CATALOG_ENTRY_INVALID` | validation | false | none |
| `CHARACTER_CATALOG_ENTRY_STALE` | conflict | true | resume |
| `CHARACTER_RESOLUTION_TIMEOUT` | unavailable | true | retry |

Character snapshot、bindings、FrozenExecutorSnapshot、prompt attachment、catalog descriptor 分别版本化。改变 availability、delete/frozen-run、binding intersection、default executor、catalog install 或 prompt ownership 属 breaking/security review。

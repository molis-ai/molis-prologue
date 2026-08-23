# WO-ITEM-04-014-A 技术任务书

> 本页是 ACT-ITEM-04-014-A **父页**剩余 **type-only Session/Operation persist+recover partial** 的唯一开工入口。**不得**新建 `014-C`。父页完整 P0 public/TestKit 目标保持 `incomplete / blocked`。实现者只读本 leftover remaining unique、CTR-ITEM-04-110、已验收 `SessionP0ApiV1` / `OperationP0ApiV1` / `RecoveryStatusP0ApiV1`。不得 wrapping leftover-pin handle 当 native Session ledger。不得 wrapping leftover-pin 当 resume/retry/reconcile。不得 wrapping 05-012 command。不得 wrapping five-key / `runtime.sessions` value。不得激活 ITEM-01 barrel。不得发明 public factory / WeakMap。不得改 Runtime / package.json / API Report / Host crate / 既有 `*-p0-api.ts` / `public/session.ts`。不得把 014-A 整页、014-B / 012-A / 011 / 016 / 03-019 / 05-012 整页标 ready。

## leftover（014-A 剩余 unique：type-only SessionRecoverP0PartialV1）

**2026-08-24 leftover 核对（014-A leftover `SessionP0PartialV1` 已 done；冻 Session/Operation persist+recover 三键）：** wrapping leftover-pin handle 当 native Session ledger **过薄**（04-011 KEEP_BLOCKED）。wrapping leftover-pin 当 resume/retry/reconcile **过薄**。wrapping leftover-pin 当 SessionP0PartialV1 第四键 **过薄**。wrapping 05-012 command / five-key / value barrel **过薄**。激活 `@prologue/sdk/session` **本轮禁止**。**剩余 unique 现可独立观察：** 已验收 Session / Operation / Recovery P0 types；`session/public/` 无 persist+recover `SessionRecoverP0PartialV1`；`SessionP0PartialV1` 三键不含 recovery。本 leftover 领取闭集 type-only `SessionRecoverP0PartialV1`。禁止 `014-C` / `04-011-A`。不得 value barrel。不得改 inspect / registry。不得把 04-011 整页标 ready。

```text
packages/sdk/src/session/public/session-recover-p0-partial.ts
→ type-only named exports exact（code-unit 排序）:
   OperationP0ApiV1
   RecoveryStatusP0ApiV1
   SessionP0ApiV1
   SessionRecoverP0PartialV1
→ value=[]
→ 零 import
→ SessionRecoverP0PartialV1 keys exact: sessions, operations, recovery
→ 04-014-A leftover Session/Operation/Recovery producers assignable → 对应 key
→ events / directory / resultResources / resume / retry / reconcile / cleanup exact-absent
```

**CTR-ITEM-04-110。** fixture `FX-ITEM-04-120`。不得占用 `FX-ITEM-04-021` / `113`～`119`。

允许修改：

```text
packages/sdk/src/session/public/session-recover-p0-partial.ts
packages/sdk/test/item-04/session-recover-p0-partial.test.ts
packages/sdk/test/fixtures/item-04/session-recover-p0-partial-v1.json
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-014-A.md
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
```

禁止改 Runtime / package.json / API Report / Host crate / 既有 `*-p0-api.ts` / `public/session.ts` / ITEM-01 barrel / 011。不得新建 `014-C` / `04-011-A`。数字字面不得下划线。

### leftover 验收

1. type exports exact 四名；value=[]
2. keys exact `sessions` / `operations` / `recovery`
3. 三 014-A leftover producer assignable → Partial 对应 key
4. resume / retry / reconcile / cleanup / resultResources exact-absent
5. 零 import

VAL：focused `session-recover-p0-partial.test.ts`；isolated tsc 本 public 文件；`ARCHITECTURE_VALID`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-014` leftover type-only `SessionRecoverP0PartialV1` |
| 设计修订 | leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover type-only SessionRecoverP0PartialV1：四 type export、value=[]、keys sessions/operations/recovery、三 producer assignable；focused 8/8；isolated tsc 0；ARCHITECTURE_VALID；无 `014-C` / `04-011-A`；未占用 `FX-ITEM-04-021` / `113`～`119` |
| 优先级 / Milestone | `P0` / `M2` + Session/Operation persist+recover P0 type |

---

> 本页是 ACT-ITEM-04-014-A **父页**剩余 **type-only Session P0 three-key persist partial** 的已验收 leftover。**不得**新建 `014-C`。父页完整 P0 public/TestKit 目标保持 `incomplete / blocked`。实现者只读本 leftover remaining unique、CTR-ITEM-04-109、已验收 `SessionP0ApiV1` / `OperationP0ApiV1` / `ResultResourceP0ApiV1`。不得 wrapping leftover-pin handle 当 native Session ledger。不得 wrapping 05-012 command。不得 wrapping five-key / `runtime.sessions` value。不得激活 ITEM-01 barrel。不得发明 public factory / WeakMap。不得改 Runtime / package.json / API Report / Host crate / 既有 `*-p0-api.ts` / `public/session.ts`。不得把 014-A 整页、014-B / 012-A / 011 / 016 / 03-019 / 05-012 整页标 ready。

## leftover（014-A 剩余 unique：type-only SessionP0PartialV1）

**2026-08-24 leftover 核对（014-A leftover `SessionDirectoryP0ApiV1` 已 done；冻 three-key persist partial）：** wrapping leftover-pin handle 当 native Session ledger **过薄**（04-011 KEEP_BLOCKED）。wrapping 05-012 command **过薄**。wrapping five-key / `runtime.sessions` value barrel **过薄**。wrapping 22-method / TestKit **过薄**（父页目标）。激活 `@prologue/sdk/session` **本轮禁止**。**剩余 unique 现可独立观察：** 已验收 Session / Operation / ResultResource P0 types；`session/public/` 无 three-key `SessionP0PartialV1`；`/model` 已有 `ModelRuntimeP0PartialV1` 三键。本 leftover 领取闭集 type-only `SessionP0PartialV1`。禁止 `014-C` / `04-011-A` / `012-K`。不得 value barrel。不得改 inspect / registry。

```text
packages/sdk/src/session/public/session-p0-partial.ts
→ type-only named exports exact（code-unit 排序）:
   OperationP0ApiV1
   ResultResourceP0ApiV1
   SessionP0ApiV1
   SessionP0PartialV1
→ value=[]
→ 零 import（closed unknown；不拉 session-p0-api application 进 isolated tsc）
→ SessionP0PartialV1 keys exact: sessions, operations, resultResources
→ 各 key 指向同文件 closed Session / Operation / ResultResource P0
→ 04-014-A leftover Session/Operation/ResultResource producers assignable → 对应 key
→ events / recovery / directory / models / functions exact-absent
```

- 三 producer 必须 assignable 到 Partial 对应 key（method-syntax bivariance；events/recovery/directory 不进入 Partial）。
- leftover exact absent：`events`、`recovery`、`directory`、`models`、`functions`、`runtime.sessions`、`createRuntime`、`projectModule`、`WeakMap`、`markDispatched`、`HMAC`、`list`、`TestKit`。
- 不得 value factory、WeakMap、global registry、`projectModule`、`runtime.sessions` value、`export *` / default / namespace。
- 不得改 `public/session.ts`、既有 `*-p0-api.ts`、Runtime、package、API Report、Host。
- parent 第 5 节 22-method facade / TestKit 仍是父页目标，不由本 leftover 声称完成。
- native Session ledger / 05-012 command / ITEM-01 barrel / five-key **诚实 out of scope**。

**CTR-ITEM-04-109。** fixture `FX-ITEM-04-119`。不得占用 `FX-ITEM-04-021` / `113`～`118`。

允许修改：

```text
packages/sdk/src/session/public/session-p0-partial.ts
packages/sdk/test/item-04/session-p0-partial.test.ts
packages/sdk/test/fixtures/item-04/session-p0-partial-v1.json
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-014-A.md
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
```

禁止改 Runtime / create-runtime / lifecycle / package.json / API Report / Host crate / 既有 `*-p0-api.ts` / `public/session.ts` / ITEM-01 barrel / 014-B / 012-A / 011。不得新建 `014-C` / `012-K`。数字字面不得下划线。

### leftover 验收

`session-p0-partial-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-119",contractVersion:1,cases:[...]}`。至少：

1. type exports exact 四名；value exports `[]`
2. keys exact `sessions` / `operations` / `resultResources`
3. 三 014-A leftover producer assignable → Partial 对应 key
4. `events` / `recovery` / `directory` / `models` / `functions` exact-absent
5. `runtime.sessions` / factory / WeakMap / `markDispatched` / `HMAC` / `list` exact-absent
6. 零 import

focused `session-p0-partial.test.ts`；isolated tsc 本 public 文件；`ARCHITECTURE_VALID`。无 Vitest 业务 runtime；tsc `@ts-expect-error` 证明 negative type。父页 14 个 `json` argv 块不得因本 leftover 增减。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/session-p0-partial.test.ts
node node_modules/typescript/bin/tsc --noEmit --noEmitOnError --pretty false --target ES2024 --lib ES2024,DOM,DOM.Iterable --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --types node,vitest/globals packages/sdk/src/session/public/session-p0-partial.ts
node scripts/check-architecture.mjs --verify-only
git diff --check -- packages/sdk/src/session/public/session-p0-partial.ts packages/sdk/test/item-04/session-p0-partial.test.ts packages/sdk/test/fixtures/item-04/session-p0-partial-v1.json docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-014-A.md docs/items/ITEM-04-session-operation-resource/contract.md docs/items/ITEM-04-session-operation-resource/behavior.md docs/items/ITEM-04-session-operation-resource/README.md
```

### leftover DoD

- [x] type-only `SessionP0PartialV1` 三键，producer types 不 stub
- [x] 不 wrapping leftover-pin handle native ledger / 05-012 command / ITEM-01 barrel / five-key / value barrel
- [x] 无 factory / WeakMap / registry / Runtime / package / Host 改动
- [x] `FX-ITEM-04-119` / `CTR-ITEM-04-109`；未占用 `FX-ITEM-04-021` / `113`～`118`
- [x] 014-A 整页仍 `incomplete / blocked`；无 `014-C`

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-014` leftover type-only `SessionP0PartialV1` |
| 设计修订 | leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover type-only SessionP0PartialV1：四 type export、value=[]、keys sessions/operations/resultResources、三 producer assignable；focused 8/8；isolated tsc 0；ARCHITECTURE_VALID；无 `014-C`；未占用 `FX-ITEM-04-021` / `113`～`118` |
| 优先级 / Milestone | `P0` / `M2` + Session three-key persist P0 type |
| 覆盖 | source-internal type-only `SessionP0PartialV1`（sessions/operations/resultResources）。**不覆盖** native ledger、05-012 command、ITEM-01 barrel、22-method、TestKit、package subpath |
| 当前唯一 owner | ITEM-04 leftover public type shape；不拥有 Runtime/package/Host |
| canonical split | A leftover 只新增 P0 three-key type surface；禁止 `014-C`；B 仍不得改 A |

---

> 本页是 ACT-ITEM-04-014-A **父页**剩余 **type-only Session directory get P0 facade shape** 的已验收 leftover。**不得**新建 `014-C`。父页完整 P0 public/TestKit 目标保持 `incomplete / blocked`。不得 wrapping leftover-pin `markDispatched`。不得 wrapping AtomicStore 当 native Session ledger。不得 wrapping 05-012 command。不得 wrapping list / HMAC / Port.list / purge。不得激活 ITEM-01 model/function/session barrel。不得发明 public factory / WeakMap。不得改 Runtime / package.json / API Report / Host crate / 既有 `*-p0-api.ts` / `public/session.ts`。不得把 014-A 整页、014-B / 012-A / 011 / 016 / 03-019 / 05-012 整页标 ready。

## leftover（014-A 剩余 unique：type-only SessionDirectoryP0ApiV1）

**2026-08-24 leftover 核对（014-A leftover `EventP0ApiV1` 已 done；冻 directory get type）：** wrapping leftover-pin `markDispatched` 当 directory **过薄**。wrapping AtomicStore reopen 当 native Session ledger **过薄**（04-011 KEEP_BLOCKED）。wrapping 05-012 command **过薄**。wrapping list / HMAC / `queryDigest` / Port.list / purge 当 public **过薄**（012 leftover KEEP_BLOCKED native read window）。激活 `@prologue/sdk/session` **本轮禁止**。**剩余 unique 现可独立观察：** 已验收 owner-bound `getDirectoryEntry`；`session/public/` 无 Directory P0 type；SessionP0 leftover 把 directory 标 out of scope。本 leftover 领取闭集 type-only `SessionDirectoryP0ApiV1`。禁止 `014-C` / `04-011-A` / `012-K`。不得 value barrel。不得改 inspect / registry。

```text
packages/sdk/src/session/public/session-directory-p0-api.ts
→ type-only named exports exact:
   SessionDirectoryEntryValueV1
   SessionDirectoryGetErrorV1
   SessionDirectoryGetResultV1
   SessionDirectoryP0ApiV1
   SessionDirectoryP0Input
→ value=[]
→ 零 import（closed unknown；不拉 directory-get 进 isolated tsc）
→ SessionDirectoryP0ApiV1 methods exact: getDirectoryEntry
→ 各 method 输入/输出 closed unknown
→ SessionDirectoryOwnerBoundGetApiV1 assignable → SessionDirectoryP0ApiV1（method bivariance）
→ SessionDirectoryOwnerBoundGetApiV1 / ExactRef 不 public export
```

- `SessionDirectoryOwnerBoundGetApiV1` 必须 assignable 到 `SessionDirectoryP0ApiV1`（method-syntax bivariance；list/purge 不进入 public type）。
- leftover exact absent：`list`、`listDirectory`、`previewPurge`、`purge`、`beginPurge`、`HMAC`、`queryDigest`、`markDispatched`、`ExactRef`、`StablePage`。
- 不得 value factory、WeakMap、global registry、`projectModule`、`runtime.sessions`、`export *` / default / namespace。
- 不得改 `public/session.ts`、既有 `*-p0-api.ts`、Runtime、package、API Report、Host、directory application 产品。
- parent 第 5 节 22-method facade / 三 root property / TestKit 仍是父页目标，不由本 leftover 声称完成。
- native Session ledger / 05-012 command / ITEM-01 barrel / list HMAC **诚实 out of scope**。

**CTR-ITEM-04-108。** fixture `FX-ITEM-04-118`。不得占用 `FX-ITEM-04-021` / `113`～`117`。

允许修改：

```text
packages/sdk/src/session/public/session-directory-p0-api.ts
packages/sdk/test/item-04/session-directory-p0-api.test.ts
packages/sdk/test/fixtures/item-04/session-directory-p0-api-v1.json
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-014-A.md
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
```

禁止改 Runtime / create-runtime / lifecycle / package.json / API Report / Host crate / 既有 `*-p0-api.ts` / `public/session.ts` / directory application 产品 / 014-B / 012-A / 011。不得新建 `014-C` / `012-K`。数字字面不得下划线。

### leftover 验收

`session-directory-p0-api-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-118",contractVersion:1,cases:[...]}`。至少：

1. type exports exact 五名；value exports `[]`
2. methods exact `getDirectoryEntry`
3. `SessionDirectoryOwnerBoundGetApiV1` assignable → `SessionDirectoryP0ApiV1`
4. `list` / `purge` / `HMAC` / `queryDigest` / leftover-pin `markDispatched` exact-absent
5. foreign `ExactRef` / `StablePage` / `SessionDirectoryOwnerBoundGetApiV1` 不从本文件 export
6. 零 import

focused `session-directory-p0-api.test.ts`；isolated tsc 本 public 文件；`ARCHITECTURE_VALID`。无 Vitest 业务 runtime；tsc `@ts-expect-error` 证明 negative type。父页 14 个 `json` argv 块不得因本 leftover 增减。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/session-directory-p0-api.test.ts
node node_modules/typescript/bin/tsc --noEmit --noEmitOnError --pretty false --target ES2024 --lib ES2024,DOM,DOM.Iterable --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --types node,vitest/globals packages/sdk/src/session/public/session-directory-p0-api.ts
node scripts/check-architecture.mjs --verify-only
git diff --check -- packages/sdk/src/session/public/session-directory-p0-api.ts packages/sdk/test/item-04/session-directory-p0-api.test.ts packages/sdk/test/fixtures/item-04/session-directory-p0-api-v1.json docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-014-A.md docs/items/ITEM-04-session-operation-resource/contract.md docs/items/ITEM-04-session-operation-resource/behavior.md docs/items/ITEM-04-session-operation-resource/README.md
```

### leftover DoD

- [x] type-only `SessionDirectoryP0ApiV1` 一方法，producer types 不 stub
- [x] 不 wrapping leftover-pin `markDispatched` / AtomicStore native ledger / 05-012 command / ITEM-01 barrel / list HMAC
- [x] 无 factory / WeakMap / registry / Runtime / package / Host 改动
- [x] `FX-ITEM-04-118` / `CTR-ITEM-04-108`；未占用 `FX-ITEM-04-021` / `113`～`117`
- [x] 014-A 整页仍 `incomplete / blocked`；无 `014-C`

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-014` leftover type-only `SessionDirectoryP0ApiV1` |
| 设计修订 | leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` + Session directory get P0 type |
| 覆盖 | source-internal type-only `SessionDirectoryP0ApiV1`（getDirectoryEntry）。**不覆盖** list/HMAC/purge、native ledger、05-012 command、ITEM-01 barrel、TestKit、package subpath |
| 当前唯一 owner | ITEM-04 leftover public type shape；不拥有 Runtime/package/Host |
| canonical split | A leftover 只新增 P0 Directory type surface；禁止 `014-C`；B 仍不得改 A |

---

> 本页是 ACT-ITEM-04-014-A **父页**剩余 **type-only Event P0 Handle.events facade shape** 的已验收 leftover。**不得**新建 `014-C`。父页完整 P0 public/TestKit 目标保持 `incomplete / blocked`。不得 wrapping leftover-pin `journal.append` / `markDispatched`。不得 wrapping AtomicStore 当 native Session ledger。不得 wrapping 05-012 command。不得把 page `read` 当 App facade（ITEM-24）。不得激活 ITEM-01 model/function/session barrel。不得发明 public factory / WeakMap。不得改 Runtime / package.json / API Report / Host crate / `session-p0-api.ts` / `operation-p0-api.ts` / `result-resource-p0-api.ts` / `recovery-status-p0-api.ts` / `public/session.ts`。不得把 014-A 整页、014-B / 012-A / 011 / 016 / 03-019 / 05-012 整页标 ready。

## leftover（014-A 剩余 unique：type-only EventP0ApiV1）

**2026-08-24 leftover 核对（014-A leftover `RecoveryStatusP0ApiV1` 已 done；冻 Event Handle.events type）：** wrapping leftover-pin `journal.append`（08-008 leftover duck-type）当 public writer **过薄**。wrapping AtomicStore reopen 当 native Session ledger **过薄**（04-011 KEEP_BLOCKED）。wrapping 05-012 command **过薄**。wrapping `CanonicalEventPageReader.read` 当 App facade **过薄**（BLOCK-04-014-A-14：reader 仅 ITEM-24）。激活 `@prologue/sdk/session` **本轮禁止**。**剩余 unique 现可独立观察：** 已验收 `CanonicalEventSubscriber.subscribe`；App 事件只经 `OperationHandle.events`；`session/public/` 无 Event P0 type。本 leftover 领取闭集 type-only `EventP0ApiV1`。禁止 `014-C` / `04-011-A`。不得 value barrel。不得改 inspect / registry。

```text
packages/sdk/src/session/public/event-p0-api.ts
→ type-only named exports exact:
   CanonicalEvent
   CanonicalEventSubscription
   EventCursor
   EventP0ApiV1
   SubscribeCanonicalEventsInput
→ value=[]
→ 零 import（closed unknown；不拉 event-subscription 进 isolated tsc）
→ EventP0ApiV1 methods exact: subscribe
→ 各 method 输入/输出 closed unknown
→ CanonicalEventSubscriber assignable → EventP0ApiV1（method bivariance）
→ CanonicalEventSubscriber / ExactRef 不 public export
```

- `CanonicalEventSubscriber` 必须 assignable 到 `EventP0ApiV1`（method-syntax bivariance；append/read 不进入 public type）。
- leftover exact absent：`append`、`read`、`markDispatched`、`resume`、`retry`、`CanonicalEventSubscriber`、`ExactRef`、`StablePage`。
- 不得 value factory、WeakMap、global registry、`projectModule`、`runtime.sessions`、`export *` / default / namespace。
- 不得改 `public/session.ts`、既有 `*-p0-api.ts`、Runtime、package、API Report、Host、event-journal / event-subscription 产品。
- parent 第 5 节 22-method facade / 三 root property / TestKit 仍是父页目标，不由本 leftover 声称完成。
- native Session ledger / 05-012 command / ITEM-01 barrel / leftover-pin `append` **诚实 out of scope**。

**CTR-ITEM-04-107。** fixture `FX-ITEM-04-117`。不得占用 `FX-ITEM-04-021` / `113`～`116`。

允许修改：

```text
packages/sdk/src/session/public/event-p0-api.ts
packages/sdk/test/item-04/event-p0-api.test.ts
packages/sdk/test/fixtures/item-04/event-p0-api-v1.json
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-014-A.md
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
```

禁止改 Runtime / create-runtime / lifecycle / package.json / API Report / Host crate / 既有 `*-p0-api.ts` / `public/session.ts` / `event-journal.ts` / `event-subscription.ts` / 014-B / 012-A / 011。不得新建 `014-C`。数字字面不得下划线。

### leftover 验收

`event-p0-api-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-117",contractVersion:1,cases:[...]}`。至少：

1. type exports exact 五名；value exports `[]`
2. methods exact `subscribe`
3. `CanonicalEventSubscriber` assignable → `EventP0ApiV1`
4. leftover-pin `append` / page `read` / `markDispatched` exact-absent
5. foreign `ExactRef` / `StablePage` / `CanonicalEventSubscriber` 不从本文件 export
6. 零 import

focused `event-p0-api.test.ts`；isolated tsc 本 public 文件；`ARCHITECTURE_VALID`。无 Vitest 业务 runtime；tsc `@ts-expect-error` 证明 negative type。父页 14 个 `json` argv 块不得因本 leftover 增减。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/event-p0-api.test.ts
node node_modules/typescript/bin/tsc --noEmit --noEmitOnError --pretty false --target ES2024 --lib ES2024,DOM,DOM.Iterable --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --types node,vitest/globals packages/sdk/src/session/public/event-p0-api.ts
node scripts/check-architecture.mjs --verify-only
git diff --check -- packages/sdk/src/session/public/event-p0-api.ts packages/sdk/test/item-04/event-p0-api.test.ts packages/sdk/test/fixtures/item-04/event-p0-api-v1.json docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-014-A.md docs/items/ITEM-04-session-operation-resource/contract.md docs/items/ITEM-04-session-operation-resource/behavior.md docs/items/ITEM-04-session-operation-resource/README.md
```

### leftover DoD

- [x] type-only `EventP0ApiV1` 一方法，producer types 不 stub
- [x] 不 wrapping leftover-pin `append` / `markDispatched` / AtomicStore native ledger / 05-012 command / ITEM-01 barrel
- [x] 无 factory / WeakMap / registry / Runtime / package / Host 改动
- [x] `FX-ITEM-04-117` / `CTR-ITEM-04-107`；未占用 `FX-ITEM-04-021` / `113`～`116`
- [x] 014-A 整页仍 `incomplete / blocked`；无 `014-C`

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-014` leftover type-only `EventP0ApiV1` |
| 设计修订 | leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` + Event Handle.events P0 type |
| 覆盖 | source-internal type-only `EventP0ApiV1`（subscribe）。**不覆盖** leftover-pin `append`、page `read`、native ledger、05-012 command、ITEM-01 barrel、TestKit、package subpath |
| 当前唯一 owner | ITEM-04 leftover public type shape；不拥有 Runtime/package/Host |
| canonical split | A leftover 只新增 P0 Event type surface；禁止 `014-C`；B 仍不得改 A |

---

> 本页是 ACT-ITEM-04-014-A **父页**剩余 **type-only RecoveryStatus P0 persist-recover facade shape** 的已验收 leftover。**不得**新建 `014-C`。父页完整 P0 public/TestKit 目标保持 `incomplete / blocked`。不得 wrapping leftover-pin `markDispatched`。不得 wrapping AtomicStore 当 native Session ledger。不得 wrapping 05-012 command。不得激活 ITEM-01 model/function/session barrel。不得发明 public factory / WeakMap / resume/retry/reconcile。不得改 Runtime / package.json / API Report / Host crate / `session-p0-api.ts` / `operation-p0-api.ts` / `result-resource-p0-api.ts` / `public/session.ts`。不得把 014-A 整页、014-B / 012-A / 011 / 016 / 03-019 / 05-012 整页标 ready。

## leftover（014-A 剩余 unique：type-only RecoveryStatusP0ApiV1）

**2026-08-24 leftover 核对（014-A leftover `ResultResourceP0ApiV1` 已 done；冻 Recovery persist-recover type）：** wrapping leftover-pin `markDispatched` 当 recovery **过薄**。wrapping AtomicStore reopen 当 native Session ledger **过薄**（04-011 KEEP_BLOCKED）。wrapping 05-012 command / typed `T` **过薄**。wrapping resume/retry/reconcile/cleanup 当 public **过薄**（04-009 明确不执行这些）。激活 `@prologue/sdk/session` **本轮禁止**。**剩余 unique 现可独立观察：** 已验收 `RecoveryStatusApi.inspect`；`session/public/` 无 Recovery P0 type。本 leftover 领取闭集 type-only `RecoveryStatusP0ApiV1`。禁止 `014-C` / `04-011-A`。不得 value barrel。不得改 inspect / registry。

```text
packages/sdk/src/session/public/recovery-status-p0-api.ts
→ type-only named exports exact:
   RecoveryStatusInspectInput
   RecoveryStatusKind
   RecoveryStatusP0ApiV1
   RecoveryStatusScope
   RecoveryStatusSnapshot
→ value=[]
→ 零 import（closed unknown；不拉 recovery-status 进 isolated tsc）
→ RecoveryStatusP0ApiV1 methods exact: inspect
→ 各 method 输入/输出 closed unknown
→ RecoveryStatusApi assignable → RecoveryStatusP0ApiV1（method bivariance）
→ RecoveryStatusApi / ExactRef 不 public export
```

- `RecoveryStatusApi` 必须 assignable 到 `RecoveryStatusP0ApiV1`（method-syntax bivariance；resume/retry/reconcile 不进入 public type）。
- leftover exact absent：`resume`、`retry`、`reconcile`、`cleanup`、`gc`、`markDispatched`、`leaseFence`、`RecoveryStatusApi`、`ExactRef`、`StablePage`。
- 不得 value factory、WeakMap、global registry、`projectModule`、`runtime.sessions`、`export *` / default / namespace。
- 不得改 `public/session.ts`、`session-p0-api.ts`、`operation-p0-api.ts`、`result-resource-p0-api.ts`、Runtime、package、API Report、Host、recovery application。
- parent 第 5 节 22-method facade / 三 root property / TestKit 仍是父页目标，不由本 leftover 声称完成。
- native Session ledger / 05-012 command / ITEM-01 barrel **诚实 out of scope**。

**CTR-ITEM-04-106。** fixture `FX-ITEM-04-116`。不得占用 `FX-ITEM-04-021` / `113` / `114` / `115`。

允许修改：

```text
packages/sdk/src/session/public/recovery-status-p0-api.ts
packages/sdk/test/item-04/recovery-status-p0-api.test.ts
packages/sdk/test/fixtures/item-04/recovery-status-p0-api-v1.json
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-014-A.md
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
```

禁止改 Runtime / create-runtime / lifecycle / package.json / API Report / Host crate / `session-p0-api.ts` / `operation-p0-api.ts` / `result-resource-p0-api.ts` / `public/session.ts` / 014-B / 012-A / 011。不得新建 `014-C`。数字字面不得下划线。

### leftover 验收

`recovery-status-p0-api-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-116",contractVersion:1,cases:[...]}`。至少：

1. type exports exact 五名；value exports `[]`
2. methods exact `inspect`
3. `RecoveryStatusApi` assignable → `RecoveryStatusP0ApiV1`
4. `resume` / `retry` / `reconcile` / `cleanup` / `gc` / `markDispatched` exact-absent
5. foreign `ExactRef` / `StablePage` / `RecoveryStatusApi` 不从本文件 export
6. 零 import

focused `recovery-status-p0-api.test.ts`；isolated tsc 本 public 文件；`ARCHITECTURE_VALID`。无 Vitest 业务 runtime；tsc `@ts-expect-error` 证明 negative type。父页 14 个 `json` argv 块不得因本 leftover 增减。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/recovery-status-p0-api.test.ts
node node_modules/typescript/bin/tsc --noEmit --noEmitOnError --pretty false --target ES2024 --lib ES2024,DOM,DOM.Iterable --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --types node,vitest/globals packages/sdk/src/session/public/recovery-status-p0-api.ts
node scripts/check-architecture.mjs --verify-only
git diff --check -- packages/sdk/src/session/public/recovery-status-p0-api.ts packages/sdk/test/item-04/recovery-status-p0-api.test.ts packages/sdk/test/fixtures/item-04/recovery-status-p0-api-v1.json docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-014-A.md docs/items/ITEM-04-session-operation-resource/contract.md docs/items/ITEM-04-session-operation-resource/behavior.md docs/items/ITEM-04-session-operation-resource/README.md
```

### leftover DoD

- [x] type-only `RecoveryStatusP0ApiV1` 一方法，producer types 不 stub
- [x] 不 wrapping leftover-pin `markDispatched` / AtomicStore native ledger / 05-012 command / ITEM-01 barrel
- [x] 无 factory / WeakMap / registry / Runtime / package / Host 改动
- [x] `FX-ITEM-04-116` / `CTR-ITEM-04-106`；未占用 `FX-ITEM-04-021` / `113` / `114` / `115`
- [x] 014-A 整页仍 `incomplete / blocked`；无 `014-C`

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-014` leftover type-only `RecoveryStatusP0ApiV1` |
| 设计修订 | leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` + Recovery persist-recover P0 type |
| 覆盖 | source-internal type-only `RecoveryStatusP0ApiV1`（inspect）。**不覆盖** native ledger、resume/retry/reconcile、05-012 command、ITEM-01 barrel、TestKit、package subpath |
| 当前唯一 owner | ITEM-04 leftover public type shape；不拥有 Runtime/package/Host |
| canonical split | A leftover 只新增 P0 Recovery type surface；禁止 `014-C`；B 仍不得改 A |

---

> 本页是 ACT-ITEM-04-014-A **父页**剩余 **type-only ResultResource P0 persist facade shape** 的已验收 leftover。**不得**新建 `014-C`。父页完整 P0 public/TestKit 目标保持 `incomplete / blocked`。不得 wrapping leftover-pin `markDispatched`。不得 wrapping AtomicStore 当 native Session ledger。不得 wrapping GC / `leaseFence`。不得激活 ITEM-01 barrel / API Report。不得发明 public factory / WeakMap / `runtime.resultResources`。不得改 Runtime / package.json / API Report / Host crate / `session-p0-api.ts` / `operation-p0-api.ts` / `public/session.ts`。不得把 014-A 整页、014-B / 012-A / 011 / 016 / 03-019 / 05-012 整页标 ready。

## leftover（014-A 剩余 unique：type-only ResultResourceP0ApiV1）

**2026-08-24 leftover 核对（014-A leftover `OperationP0ApiV1` 已 done；冻 ResultResource persist type）：** wrapping leftover-pin `markDispatched` 当 Resource **过薄**。wrapping AtomicStore reopen 当 native Session ledger **过薄**（04-011 KEEP_BLOCKED）。wrapping GC / `runGc` / raw `leaseFence` 当 public **过薄**（BLOCK-04-014-A-39：P0 facade 移除 GC）。list / regenerate **诚实 out of scope**。激活 `@prologue/sdk/session` **本轮禁止**。**剩余 unique 现可独立观察：** 已验收 `ResultResourceApi` 有 durable `create` / `get` / `read`；`session/public/` 无 ResultResource P0 type。本 leftover 领取闭集 type-only `ResultResourceP0ApiV1`。禁止 `014-C` / `04-011-A`。不得 value barrel。不得改 inspect / registry。

```text
packages/sdk/src/session/public/result-resource-p0-api.ts
→ type-only named exports exact:
   ResultResourceCreateInput
   ResultResourceP0ApiV1
   ResultResourceReadInput
   ResultResourceReadStream
   ResultResourceSnapshot
→ value=[]
→ 零 import（closed unknown；不拉 resource-service 进 isolated tsc）
→ ResultResourceP0ApiV1 methods exact: create, get, read
→ 各 method 输入/输出 closed unknown
→ ResultResourceApi assignable → ResultResourceP0ApiV1（method bivariance）
→ ResultResourceApi / ExactRef 不 public export
```

- `ResultResourceApi` 必须 assignable 到 `ResultResourceP0ApiV1`（method-syntax bivariance；多出的 list/regenerate 不进入 public type）。
- leftover exact absent：`list`、`regenerate`、`gc`、`runGc`、`leaseFence`、`ResultResourceApi`、`ExactRef`、`StablePage`。
- 不得 value factory、WeakMap、global registry、`projectModule`、`runtime.resultResources`、`export *` / default / namespace。
- 不得改 `public/session.ts`、`session-p0-api.ts`、`operation-p0-api.ts`、Runtime、package、API Report、Host、`resource-service.ts`。
- parent 第 5 节 22-method facade / 三 root property / TestKit 仍是父页目标，不由本 leftover 声称完成。
- native Session ledger / Host ITEM-04 command / ITEM-01 barrel **诚实 out of scope**。

**CTR-ITEM-04-105。** fixture `FX-ITEM-04-115`。不得占用 `FX-ITEM-04-021` / `113` / `114`。

允许修改：

```text
packages/sdk/src/session/public/result-resource-p0-api.ts
packages/sdk/test/item-04/result-resource-p0-api.test.ts
packages/sdk/test/fixtures/item-04/result-resource-p0-api-v1.json
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-014-A.md
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
```

禁止改 Runtime / create-runtime / lifecycle / package.json / API Report / Host crate / `session-p0-api.ts` / `operation-p0-api.ts` / `public/session.ts` / `resource-service.ts` / 014-B / 012-A / 011。不得新建 `014-C`。数字字面不得下划线。

### leftover 验收

`result-resource-p0-api-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-115",contractVersion:1,cases:[...]}`。至少：

1. type exports exact 五名；value exports `[]`
2. methods exact `create,get,read`
3. `ResultResourceApi` assignable → `ResultResourceP0ApiV1`
4. `list` / `regenerate` / `gc` / `runGc` / `leaseFence` exact-absent
5. foreign `ExactRef` / `StablePage` / `ResultResourceApi` 不从本文件 export
6. 零 import

focused `result-resource-p0-api.test.ts`；isolated tsc 本 public 文件；`ARCHITECTURE_VALID`。无 Vitest 业务 runtime；tsc `@ts-expect-error` 证明 negative type。父页 14 个 `json` argv 块不得因本 leftover 增减。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/result-resource-p0-api.test.ts
node node_modules/typescript/bin/tsc --noEmit --noEmitOnError --pretty false --target ES2024 --lib ES2024,DOM,DOM.Iterable --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --types node,vitest/globals packages/sdk/src/session/public/result-resource-p0-api.ts
node scripts/check-architecture.mjs --verify-only
git diff --check -- packages/sdk/src/session/public/result-resource-p0-api.ts packages/sdk/test/item-04/result-resource-p0-api.test.ts packages/sdk/test/fixtures/item-04/result-resource-p0-api-v1.json docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-014-A.md docs/items/ITEM-04-session-operation-resource/contract.md docs/items/ITEM-04-session-operation-resource/behavior.md docs/items/ITEM-04-session-operation-resource/README.md
```

### leftover DoD

- [x] type-only `ResultResourceP0ApiV1` 三方法，producer types 不 stub
- [x] 不 wrapping leftover-pin `markDispatched` / AtomicStore native ledger / ITEM-01 barrel / GC
- [x] 无 factory / WeakMap / registry / Runtime / package / Host 改动
- [x] `FX-ITEM-04-115` / `CTR-ITEM-04-105`；未占用 `FX-ITEM-04-021` / `113` / `114`
- [x] 014-A 整页仍 `incomplete / blocked`；无 `014-C`

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-014` leftover type-only `ResultResourceP0ApiV1` |
| 设计修订 | leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` + ResultResource persist P0 type |
| 覆盖 | source-internal type-only `ResultResourceP0ApiV1`（create/get/read）。**不覆盖** native ledger、GC、list/regenerate、`runtime.resultResources`、TestKit、package subpath |
| 当前唯一 owner | ITEM-04 leftover public type shape；不拥有 Runtime/package/Host |
| canonical split | A leftover 只新增 P0 ResultResource type surface；禁止 `014-C`；B 仍不得改 A |

---

> 本页是 ACT-ITEM-04-014-A **父页**剩余 **type-only Operation P0 persist facade shape** 的已验收 leftover。**不得**新建 `014-C`。父页完整 P0 public/TestKit 目标保持 `incomplete / blocked`。不得 wrapping leftover-pin `markDispatched`。不得 wrapping AtomicStore 当 native Session ledger。不得 wrapping `projectModule`。不得把 Operation 绑成 `@prologue/sdk/session` value barrel。不得发明 public factory / WeakMap / `runtime.operations`。不得改 Runtime / package.json / API Report / Host crate / `session-p0-api.ts` / `public/session.ts`。不得把 014-A 整页、014-B / 012-A / 011 / 016 / 03-019 / 05-012 整页标 ready。

## leftover（014-A 剩余 unique：type-only OperationP0ApiV1）

**2026-08-24 leftover 核对（014-A leftover `SessionP0ApiV1` 已 done；冻 Operation persist type）：** wrapping leftover-pin `markDispatched` / `settleAttempt` 当 public **过薄**。wrapping AtomicStore reopen 当 native Session ledger **过薄**（04-011 KEEP_BLOCKED）。wrapping 整份 `OperationCommandPort`（30+ 方法）当 facade **过薄**。list / `replayTerminal` generic `T` / retry / ProductFunction begin **诚实 out of scope**。**剩余 unique 现可独立观察：** 已验收 `OperationApplicationService` 有 durable `prepare` / `get` / `cancel`；`session/public/` 无 Operation P0 type；clean consumer 不能命名 Operation persist API。本 leftover 领取闭集 type-only `OperationP0ApiV1`。禁止 `014-C` / `04-011-A`。不得 value barrel。不得改 inspect / registry。

```text
packages/sdk/src/session/public/operation-p0-api.ts
→ type-only named exports exact:
   CancelOperationInput
   OperationMutationReceipt
   OperationP0ApiV1
   OperationSnapshot
   PrepareOperationInput
→ value=[]
→ 零 import（closed unknown；不拉 operation-service 进 isolated tsc）
→ OperationP0ApiV1 methods exact: prepare, get, cancel
→ 各 method 输入/输出 closed unknown
→ OperationApplicationService assignable → OperationP0ApiV1（method bivariance）
→ OperationApplicationService / ExactRef 不 public export
```

- `OperationApplicationService` 必须 assignable 到 `OperationP0ApiV1`（method-syntax bivariance；多出的 internal 方法不进入 public type）。
- leftover exact absent：`markDispatched`、`list`、`replayTerminal`、`retryAsNewOperation`、`settleAttempt`、`beginProductFunctionRun`、`prepareAttempt`、`OperationApplicationService`、`ExactRef`、`StablePage`。
- 不得 value factory、WeakMap、global registry、`projectModule`、`runtime.operations`、`export *` / default / namespace。
- 不得改 `public/session.ts`、`session-p0-api.ts`、Runtime、package、API Report、Host、`operation-service.ts`。
- parent 第 5 节 22-method facade / 三 root property / TestKit 仍是父页目标，不由本 leftover 声称完成。
- native Session ledger / Host ITEM-04 command / `StorageTransactionHandle` **诚实 out of scope**。

**CTR-ITEM-04-104。** fixture `FX-ITEM-04-114`。不得占用 `FX-ITEM-04-021` / `113`。

允许修改：

```text
packages/sdk/src/session/public/operation-p0-api.ts
packages/sdk/test/item-04/operation-p0-api.test.ts
packages/sdk/test/fixtures/item-04/operation-p0-api-v1.json
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-014-A.md
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
```

禁止改 Runtime / create-runtime / lifecycle / package.json / API Report / Host crate / `session-p0-api.ts` / `public/session.ts` / `operation-service.ts` / 014-B / 012-A / 011。不得新建 `014-C`。数字字面不得下划线。

### leftover 验收

`operation-p0-api-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-114",contractVersion:1,cases:[...]}`。至少：

1. type exports exact 五名；value exports `[]`
2. methods exact `prepare,get,cancel`
3. `OperationApplicationService` assignable → `OperationP0ApiV1`
4. leftover-pin `markDispatched` / list / replayTerminal / retry exact-absent
5. `settleAttempt` / `beginProductFunctionRun` / `prepareAttempt` exact-absent
6. foreign `ExactRef` / `StablePage` / `OperationApplicationService` 不从本文件 export

focused `operation-p0-api.test.ts`；isolated tsc 本 allowlist；`ARCHITECTURE_VALID`。无 Vitest 业务 runtime；tsc `@ts-expect-error` 证明 negative type。父页 14 个 `json` argv 块不得因本 leftover 增减。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/operation-p0-api.test.ts
node node_modules/typescript/bin/tsc --noEmit --noEmitOnError --pretty false --target ES2024 --lib ES2024,DOM,DOM.Iterable --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --types node,vitest/globals packages/sdk/src/session/public/operation-p0-api.ts
node scripts/check-architecture.mjs --verify-only
git diff --check -- packages/sdk/src/session/public/operation-p0-api.ts packages/sdk/test/item-04/operation-p0-api.test.ts packages/sdk/test/fixtures/item-04/operation-p0-api-v1.json docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-014-A.md docs/items/ITEM-04-session-operation-resource/contract.md docs/items/ITEM-04-session-operation-resource/behavior.md docs/items/ITEM-04-session-operation-resource/README.md
```

### leftover DoD

- [x] type-only `OperationP0ApiV1` 三方法，producer types 不 stub
- [x] 不 wrapping leftover-pin `markDispatched` / AtomicStore native ledger / `@prologue/sdk/session`
- [x] 无 factory / WeakMap / registry / Runtime / package / Host 改动
- [x] `FX-ITEM-04-114` / `CTR-ITEM-04-104`；未占用 `FX-ITEM-04-021` / `113`
- [x] 014-A 整页仍 `incomplete / blocked`；无 `014-C`

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-014` leftover type-only `OperationP0ApiV1` |
| 设计修订 | leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` + Operation persist P0 type |
| 覆盖 | source-internal type-only `OperationP0ApiV1`（prepare/get/cancel）。**不覆盖** native ledger、`markDispatched`、list/replay、`runtime.operations`、TestKit、package subpath |
| 当前唯一 owner | ITEM-04 leftover public type shape；不拥有 Runtime/package/Host |
| canonical split | A leftover 只新增 P0 Operation type surface；禁止 `014-C`；B 仍不得改 A |

---

> 本页是 ACT-ITEM-04-014-A **父页**剩余 **type-only Session P0 runtime facade shape** 的已验收 leftover。**不得**新建 `014-C`。父页完整 P0 public/TestKit 目标保持 `incomplete / blocked`。不得 wrapping `projectModule`。不得把现有 `SessionSnapshot` re-export 绑成 `@prologue/sdk/session`。不得发明 public service-injection factory / global registry / WeakMap。不得改 Runtime types / create-runtime / lifecycle / package.json / API Report / Host crate。不得把 014-A 整页、014-B / 012-A / 011 / 016 / 03-019 / 01-015 整页标 ready。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-014` leftover type-only `SessionP0ApiV1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover type-only SessionP0ApiV1：五 type export、value=[]、methods create/get/setArchiveState、application assignable；focused 8/8；isolated tsc 0；ARCHITECTURE_VALID；无 `014-C`；未占用 `FX-ITEM-04-021` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | source-internal type-only `SessionP0ApiV1`（create/get/setArchiveState）。**不覆盖** `runtime.sessions`、directory/list/purge、Operation/Event/Resource facade、TestKit、package subpath |
| 当前唯一 owner | ITEM-04 leftover public type shape；不拥有 Runtime/package/Host |
| canonical split | A leftover 只新增 P0 Session type surface；禁止 `014-C`；B 仍不得改 A |

## leftover（014-A 剩余 unique：type-only SessionP0ApiV1）

**2026-08-23 leftover 核对（ITEM-02 leftover `projectModule` 在飞；冻 Session type-only facade）：** wrapping `Runtime.projectModule` / `facadeBound:false` 当 `runtime.sessions` **过薄**。wrapping 现有 `public/session.ts` `SessionSnapshot` re-export 当 `@prologue/sdk/session` **过薄**。Architecture `runtime.sessions` 属性、三 property facade、22 method、TestKit、ITEM-01 subpath **诚实 out of scope**。**剩余 unique 现可独立观察：** `packages/sdk/src/session/public/` 没有 Session runtime facade shape；accepted P0 application 已有 `create` / `get` / `setArchiveState` producer types。本 leftover 领取闭集 type-only `SessionP0ApiV1`。禁止 `014-C`。

**本轮领取：**

```text
packages/sdk/src/session/public/session-p0-api.ts
→ type-only named exports exact:
   SessionP0ApiV1
   SessionCreateInput
   SessionArchiveInput
   SessionMutationReceipt
   SessionSnapshot
→ value exports exact 空集
→ SessionP0ApiV1 methods exact: create, get, setArchiveState
→ method 输入/输出 type-import 自 accepted session-service
→ ExactRef 只经 application `get` 参数 type 出现，不从本文件 re-export
→ SessionApplicationService 只 type-import，不 public export
```

- `SessionApplicationService` 必须 assignable 到 `SessionP0ApiV1`（多出的 internal 方法不进入 public type）。
- leftover exact absent：`update`、`list`、`getDirectoryEntry`、`listDirectory`、`previewPurge`、`purge`、`inspectPurge`、`beginPurge`、`finishPurge`、`inspectRecovery`、`SessionUpdateInput`、`ExactRef`、`StablePage`。
- 不得 value factory、WeakMap、global registry、`projectModule`、`runtime.sessions`、`export *` / default / namespace。
- 不得改 `public/session.ts` SessionSnapshot re-export、`preparation-receipts.ts`、Runtime、package、API Report、Host。
- parent 第 5 节 9-method `SessionP0ApiV1` / 三 root facade / TestKit 仍是父页目标，不由本 leftover 声称完成。

整页 SessionP0ApiV1 还缺的 producer（诚实 out of scope，不发明 stub）：

```text
SessionListInput
StablePage
SessionP0DirectoryInputV1
SessionPurgePreviewInput
SessionPurgePreview
SessionPurgeInput
SessionPurgeReceipt
SessionPurgeInspectionInputV1
SessionPurgeInspectionV1
public SessionDirectoryEntry（012 get 现为 verdict union，不是 Promise<SessionDirectoryEntry>）
```

**CTR-ITEM-04-103。** fixture `FX-ITEM-04-113`。不得占用 `FX-ITEM-04-021`。

允许修改：

```text
packages/sdk/src/session/public/session-p0-api.ts
packages/sdk/test/item-04/session-p0-api.test.ts
packages/sdk/test/fixtures/item-04/session-p0-api-v1.json
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-014-A.md
docs/items/ITEM-04-session-operation-resource/contract.md
docs/items/ITEM-04-session-operation-resource/behavior.md
docs/items/ITEM-04-session-operation-resource/README.md
```

禁止改 Runtime / create-runtime / lifecycle / package.json / API Report / Host crate / `public/session.ts` / `preparation-receipts.ts` / 014-B / 012-A / 011。不得新建 `014-C`。数字字面不得下划线。

### leftover 验收

`session-p0-api-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-04-113",contractVersion:1,cases:[...]}`。至少：

1. type exports exact 五名；value exports `[]`
2. methods exact `create,get,setArchiveState`
3. `SessionApplicationService` assignable → `SessionP0ApiV1`
4. internal purge/recovery keys exact absent
5. directory/list/preview/purge/P1 `update` exact absent
6. foreign `ExactRef` / `StablePage` / `SessionApplicationService` 不从本文件 export

focused `session-p0-api.test.ts`；isolated tsc 本 allowlist；`ARCHITECTURE_VALID`。无 Vitest 业务 runtime；tsc `@ts-expect-error` 证明 negative type。父页 14 个 `json` argv 块不得因本 leftover 增减。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/session-p0-api.test.ts
node node_modules/typescript/bin/tsc --noEmit --noEmitOnError --pretty false --target ES2024 --lib ES2024,DOM,DOM.Iterable --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --types node,vitest/globals packages/sdk/src/session/public/session-p0-api.ts packages/sdk/test/item-04/session-p0-api.test.ts
node scripts/check-architecture.mjs --verify-only
git diff --check -- packages/sdk/src/session/public/session-p0-api.ts packages/sdk/test/item-04/session-p0-api.test.ts packages/sdk/test/fixtures/item-04/session-p0-api-v1.json docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-014-A.md docs/items/ITEM-04-session-operation-resource/contract.md docs/items/ITEM-04-session-operation-resource/behavior.md docs/items/ITEM-04-session-operation-resource/README.md
```

### leftover DoD

- [ ] type-only `SessionP0ApiV1` 三方法，producer types 不 stub
- [ ] 不 wrapping `projectModule` / `@prologue/sdk/session`
- [ ] 无 factory / WeakMap / registry / Runtime / package / Host 改动
- [ ] `FX-ITEM-04-113` / `CTR-ITEM-04-103`；未占用 `FX-ITEM-04-021`
- [ ] 014-A 整页仍 `incomplete / blocked`；无 `014-C`

---

> 以下为 ACT-ITEM-04-014-A **父页**完整 P0 public/TestKit 目标。整页仍 `incomplete / blocked`。本 leftover 不得把整页标 ready。current Runtime 没有领域 facade publication/acquisition，ACT-003～012-A/016 尚未 accepted，P0/P1 declarations、Operation reattach/replay、Host intake producer、TestKit composition 与 package source-binding 也没有形成 accepted fixed point。第 4～8 节给出供唯一 owner 上收的最小 target；全部 blocker 关闭前不授权父页产品或 `FX-ITEM-04-021` 写入。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-014` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |
| 当前唯一 owner | ITEM-04 P0 public declaration/facade shape 与 P0 testing fragment；不拥有 Runtime/package/predecessor state |
| canonical split | A 只拥有 P0；B 只在 A accepted 后新增 P1 files，禁止修改 A |

## 0. 当前裁决、source pins 与 exact blockers

### 0.1 canonical split 裁决

1. A 只消费 P0 ACT-002～012-A/016、CTR-001～010/014 与 BEH-001～015/021 的 P0 source；P1 metadata/replay exact absent。
2. A 只拥有 `packages/sdk/src/session/public.ts` 的 P0 declarations/facade shape、`packages/sdk/src/testing/item-04.ts` testing fragment、自己的 fixture/test。
3. production facade publish/read、Runtime lifecycle gate 与 `runtime.sessions/operations/resultResources` properties 归 ITEM-02/01；A 不建 global registry、WeakMap、第二 Runtime 或 public service-injection factory。
4. package subpath、testing aggregation、API Report、tarball 与 clean consumer 归 ITEM-01；source 文件存在不等于 capability implemented。
5. public facade 只保存 accepted application service references并原样委托；不复制 reducer、repository、cursor、preimage、error factory、CAS、idempotency、recovery或Host adapter。
6. `CanonicalEventReader` 的 ITEM-24 read-only capability不是 App global writer/reader facade；App 事件只经 `OperationHandle.events` 或后续明确 public surface。
7. 014-B 只能新增 `public-p1.ts` / `testing/item-04-p1.ts` / P1 test/fixture；不得修改 A 四文件或 P0 baseline digest。

### 0.2 current source pins

下表文件已完整审计；executor 开工前必须重算 SHA，任一变化即停止并重审：

| source | SHA-256 | 结论 |
|---|---|---|
| `AGENTS.md` | `9ec4f5490330206013503e6967609897809a74f2d4892765831411cf4d5399f5` | WO 单文件、public boundary、无额外结果目录 |
| `requirements.md` | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` | S-01～08、SEC-05/06、REL-01～03/05/06、统一 unavailable |
| `architecture.md` | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` | App→public→Application→Port、root Runtime shape、TestKit parity |
| ITEM-04 `plan.md` | `a023c68912f97416ef29540b8096b68b7c2c007fd90620a88f04096c753106c2` | ACT-014 A/B 三文件 split |
| ITEM-04 `contract.md` | `2c696f27ba54368fcc9d7d94d87e056e7714560fbde6236cdb03f818bbbe91dd` | rc.8 mixed-priority public candidates |
| ITEM-04 `behavior.md` | `baf57d1350b3d008c969533f2d7fcea477647e8d22e81447eeac05c8876af65e` | P0 behavior 001～015/021 |
| `WO-ITEM-04-003.md` | `cbb922ee42f32599822eba13d8bfc6cd33ed95675b95568e8ee031ee012c94a9` | Operation Domain incomplete |
| `WO-ITEM-04-004.md` | `43cbcecad9ea25b94d00a1991c43ad21de785043f7c718743e1a89be6ce33928` | Operation Application incomplete |
| `WO-ITEM-04-005.md` | `3b3ae8a0160fb2a3ea45c2cd43129295b8d4decd770b15e7970efa76c1ad01d1` | Event writer/page incomplete |
| `WO-ITEM-04-006.md` | `b8898d18d7950a89a90f94edd40b172c34dbaed3bf6881854ef2974db6ed4acb` | live subscription incomplete |
| `WO-ITEM-04-007.md` | `4a6d4d5ade89fd1deeddc91c6fca61b44a0a9ddd9ef65958a9e07d88a2fe51d6` | ResultResource incomplete |
| `WO-ITEM-04-008.md` | `93d6873791fea1a7508f863f3a33bc25c3c4850223b87530131b6b464d62c92b` | retention/GC incomplete |
| `WO-ITEM-04-009.md` | `c42b3b6012931d55f64e582951ed709b2fd4b3263d42e24153333fa9caf0265a` | recovery/status incomplete |
| `WO-ITEM-04-010.md` | `a025b7907a3737cb2558db896c779e4bb70e2aa9716b1d843c8fc0703bd60cf2` | Memory parity incomplete |
| `WO-ITEM-04-011.md` | `adf07dfd8000ed3e998de2989dfeefda0c7ce03570c5b72e258b3b6715a91b8b` | native storage incomplete |
| `WO-ITEM-04-012-A.md` | `1936b7141a6b536f022a40464d7e8b1170d223355f67680eef3846f9c66a3fa8` | P0 directory/purge scope unresolved |
| `WO-ITEM-04-013.md` | `ad81df97221e222dc312d3f563f8f178311e0f36d8cddee570a2d7e8285c3fe3` | P1，A must not consume |
| `WO-ITEM-04-016.md` | `e7098a1d385cc79913330224ddb73badb42d4abd8e45f4e5fbb1bd6fc7c51938` | P0 Host intake placeholder |
| `WO-ITEM-04-014-B.md` | `3806ed09e7033fd7b813a0a6011dfe6699058831d2e4f0d059246a977ef055ff` | P1 placeholder；本 WO 禁止修改 |

current product source只存在 accepted Session core/service/repository/effects 与 operation-ref；Operation/Event/Resource/Recovery/Directory/Memory/native/public/testing source 全部不存在。

### 0.3 exact blockers

| ID | exact gap | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-04-014-A-01` | ACT-003～012-A/016 没有全部 accepted | 各 predecessor owner | 按 canonical 顺序验收真实 source/fixture/tests；A 不用 local stub 补 |
| `BLOCK-04-014-A-02` | Runtime type只有 identity/state/Host truth/shutdown，没有领域 facade properties | ITEM-02 Runtime contract/lifecycle | 接受 `runtime.sessions/operations/resultResources` publication/acquisition |
| `BLOCK-04-014-A-03` | RuntimeAdapterAttachment没有 facade binding、gate token、detach/stale semantics | ITEM-02 composition | 接受一个 exact binding，shutdown/detach 后 stale call fail closed |
| `BLOCK-04-014-A-04` | session/testing subpath仍需 ITEM-01 explicit source-binding | ITEM-01 package/API owner | A accepted 后独立 cut 绑定 exact path/digest并跑 tarball consumer |
| `BLOCK-04-014-A-05` | current `SessionApi`混入 P1 `update` | CTR-001/012 public owner | 接受独立 `SessionP0ApiV1`，P1 method exact absent |
| `BLOCK-04-014-A-06` | `SessionDirectoryInput`混入 P1 tags/favorite filters | CTR-010/012 | 接受 P0-only input type；不以 optional-never 隐藏 P1 |
| `BLOCK-04-014-A-07` | accepted Session service没有 list/directory/preview/outer purge | ACT-012-A + CTR-010 | 先裁决 preview-only/outer purge并 accepted exact source |
| `BLOCK-04-014-A-08` | `StablePage` public source owner/compat import未冻结 | ITEM-02 shared owner + ITEM-04 | pin 唯一 type-only source；A 不复制 interface |
| `BLOCK-04-014-A-09` | Operation Domain/Application source不存在 | ACT-003/004 | accepted aggregate、query、retry、handle source |
| `BLOCK-04-014-A-10` | `OperationHandle` factory、stream binding与Runtime gate未冻结 | ACT-004/006/014 + ITEM-02 | accepted handle construction/reattach/stale behavior |
| `BLOCK-04-014-A-11` | `OperationQueryApi.replay<T>`允许 caller 自选 T，无 codec/binding proof | CTR-002 terminal projection owner | 冻结 typed terminal binding或安全非泛型 projection；不能 cast |
| `BLOCK-04-014-A-12` | public retry 是 new Operation，但 exact facade method/output/handle未冻结 | CTR-008/ACT-004 | 接受 `retryAsNewOperation` public shape；不暴露 internal failover |
| `BLOCK-04-014-A-13` | recovery status 在 root/facade 中的取得位置未定义 | CTR-007 + architecture | 接受 nested `operations.recoveryStatus` 或唯一替代，不加第四 root 猜测 |
| `BLOCK-04-014-A-14` | Event public boundary只散见 Journal/Reader/Handle，global exposure不清 | CTR-003/004/009 | A只export event DTO给Handle；reader capability仅给 ITEM-24 |
| `BLOCK-04-014-A-15` | ResultResource lifecycle source不存在 | ACT-007/008 | accepted create/read/list/regenerate/retention/purge/GC source |
| `BLOCK-04-014-A-16` | current `ResultResourceApi`组合三个owner但无 accepted composite object | ACT-007/008/016 + ACT-014 | 接受第5.3节 composite facade，service identity不被wrap |
| `BLOCK-04-014-A-17` | ACT-016是placeholder，Host intake application/Port/test均不存在 | ACT-016 | 完整设计并 accepted CTR-014/BEH-021 source |
| `BLOCK-04-014-A-18` | `OpaqueFileRef` producer/public source未accepted | ITEM-13 ACT-009/CTR-013 | accepted opaque picker/source ref；A只type-import，不re-export第二owner |
| `BLOCK-04-014-A-19` | monolithic `SessionOperationError`含P1 replay code | ITEM-04 public error owner | 接受第5.5节 P0-only union，P1 exact absent |
| `BLOCK-04-014-A-20` | requirement写 `CAPABILITY_UNAVAILABLE`，kernel只有 `RUNTIME_CAPABILITY_UNAVAILABLE` | ITEM-01/02 central error policy | 唯一裁决 spelling/mapping/retry/recovery；method calls0 |
| `BLOCK-04-014-A-21` | domain/service private errors与Host errors无单一 public union/source | central error + each ACT | accepted safe composition；public.ts不建factory/wrapper |
| `BLOCK-04-014-A-22` | public property/method/export exact manifest不存在 | CTR-014-A public owner | 接受第5.1～5.6节 exact sets与baseline preimage |
| `BLOCK-04-014-A-23` | public layer是否wrap method会改变 identity/error/stack/this 语义 | ACT-014 facade owner | facade values `Object.is` source service；不wrap/memoize/retry |
| `BLOCK-04-014-A-24` | module unavailable、Runtime not-ready/shutdown/detach precedence缺失 | ITEM-02 lifecycle + ACT-014 | 接受第6.1节 capability gate先于business validation |
| `BLOCK-04-014-A-25` | TestKit API、capability declaration、control/inspect/restart不存在 | ACT-010/014 + CTR-ITEM-01-005 | 接受第5.7节 testing target |
| `BLOCK-04-014-A-26` | ACT-010 Memory target未accepted，不能提供真实same-service composition | ACT-010 | accepted seven-file Memory source与capability truth |
| `BLOCK-04-014-A-27` | TestKit encrypted/native/intake安全证据真假未定义 | ITEM-02/10/11/13/16 testing owners | fixed simulated/scripted/none evidence，不冒充Host |
| `BLOCK-04-014-A-28` | Plan没有 A-owned public fixture producer | ITEM-04 Plan | 增第7.1节 fixture，形成 exact 4-file allowlist |
| `BLOCK-04-014-A-29` | public fixture无schema/count/oracle/mutations | ACT-014-A | 接受144 local cases + 18 mutants |
| `BLOCK-04-014-A-30` | 014-B要求不改A，但没有 P0 export/facade/testing baseline digest | ACT-014-A/B + ITEM-01 | 接受第5.6节 baseline；B只引用 literal digest |
| `BLOCK-04-014-A-31` | public contract test没有 clean consumer/import graph | ACT-014-A + ITEM-01 | A做AST/type/static consumer；package resolution由后置 tarball gate |
| `BLOCK-04-014-A-32` | cancellation/timeout inputs分散且缺统一 facade rule | each source CTR + ACT-014 | facade只透传 source accepted signal/timeout，不新增默认或timer |
| `BLOCK-04-014-A-33` | facade自己的CAS/idempotency/concurrency/recovery N/A未冻结 | ACT-014 behavior | 接受第6.3～6.5节零state/零write规则 |
| `BLOCK-04-014-A-34` | public/test import denylist与正文/secret/path leakage gate缺失 | architecture + ACT-014 | 接受第7.4/7.7 static+runtime deny |
| `BLOCK-04-014-A-35` | P0 public handoff要求 native storage，但 ACT-011/bridge未accepted | ACT-011 + ITEM-02 | accepted storage/transaction/capability adapter |
| `BLOCK-04-014-A-36` | P0 Host intake real Rust gate/Cargo workspace不存在 | ACT-016/ITEM-13/Host owner | accepted真实 Cargo paths/tests，不用JS fake替代 |
| `BLOCK-04-014-A-37` | current Plan三文件没有 fixture，且 testing file与ACT-010 source边界易重叠 | ITEM-04 Plan/file owner | exact 4-file allowlist；testing fragment只组合，不改ACT-010 |
| `BLOCK-04-014-A-38` | API Report/versioning/breaking policy未绑定 A/B split | ITEM-01 API owner + ACT-014 | P0 schema/export digest=1；B additive；method/error/state改变breaking |
| `BLOCK-04-014-A-39` | current `ResultResourceApi.gc`让public caller提交raw `leaseFence`，违反App不持有storage/lease authority | CTR-006/ACT-008/014 | P0 public facade移除GC；GC只由internal maintenance/composition调用窄capability |

解锁顺序：先关闭 `01/07/09/15/17/18/26/35/36` 真实 producer；再由 Runtime/package owner关闭 `02～04/20/24/31`；ITEM-04关闭 `05/06/08/10～16/19/21～23/32/33`；最后关闭 Testing/fixture/baseline `25/27～30/34/37/38`。全部 accepted 前 design不能ready。

## 1. 功能与目标

### 1.1 用户结果

- App从 `runtime.sessions` 使用 owner-bound Session create/exact get/list/directory/archive/restore/preview+purge；
- App从 `runtime.operations` 查询/恢复 Operation，使用 source-owned `OperationHandle` 获取snapshot/events/result/cancel，并显式retry为新Operation；
- App从 `runtime.resultResources` create/get/list/read/regenerate/retention/purge/GC，并以 Host-issued `OpaqueFileRef` 批量 intake；
- module/Host capability不可用时，调用稳定返回统一 unavailable error且application/Host/write calls=0；
- TestKit提供同一public shape与production reducers/services，确定性fault/restart但诚实标记模拟能力；
- P1 metadata/replay在type/value/runtime/API Report中 exact absent，后续B additive且P0 baseline不变。

覆盖 requirement：`S-01～S-08`、`SEC-05`、`SEC-06`、`REL-01～REL-03`、`REL-05`、`REL-06`；Host intake另消费 CTR-014/BEH-021。P1 `S-09/S-10` 不由A声称。

### 1.2 非目标

- 不实现Domain/Application/Port/repository/Store/Host/native/Memory state；
- 不导出 raw repository、writer、cursor codec、lease fence、owner、RuntimeIdentity、SecureContent、staging sink、native handle/path；
- 不导出 P1 update/filter/readonly replay 或 placeholder optional-never；
- 不创建 public facade factory让App注入services；
- 不修改 Runtime/package/API Report/entrypoint/dist/Cargo/lock；
- 不复制 product Thread/Project/Journey/Exhibit/AppData/Nexus UI DTO；
- 不让TestKit宣称真实encryption、Keychain、SQLite durability、multi-process或native stream evidence。

## 2. 必要背景与系统边界

### 2.1 public facade不是barrel

source export不等于public export。Domain/Application文件同时含record、proposal、factory、repository Port、Host seam与test control。A必须按accepted source逐项 explicit type export，并组合只读service references；禁止 `export *`、namespace/default export或目录发现。

public layer不二次validate、catch/remap、缓存latest、生成key/cursor、自动retry或修复gap。business method的Promise/AsyncIterable/value/error必须来自唯一application owner。

### 2.2 owner矩阵

| fact/capability | 唯一owner | A权限 |
|---|---|---|
| Session core/service/directory/purge | ACT-001/002/012-A | type re-export + service reference |
| Operation/Attempt/handle | ACT-003/004/006 | type re-export + query/handle reference |
| Event cursor/envelope/subscriber | ACT-005/006 | event DTO；Handle消费subscriber |
| ResultResource/retention/intake | ACT-007/008/016 | composite public reference |
| Recovery status | ACT-009 | nested read-only reference |
| Memory/testing state | ACT-010 | TestKit composition；不复制state |
| native storage/Host stream | ACT-011/016 + ITEM-13 | capability truth only；不exportPort |
| Runtime lifecycle/publication | ITEM-02 | consume accepted binding/gate |
| package/API/tarball | ITEM-01 | 后置source-binding |
| P1 facade | ACT-014-B | exact deny；P0 baseline |
| App product/UI | App/ITEM-27/30 | consumer only |

### 2.3 consumers

- ITEM-03/05/08/10/14/16/23/25 consume `OperationHandle`、events、ResultResource refs；
- ITEM-24只消费 reader-only event capability，不从public facade获得writer；
- ITEM-27/30与四个App adapter消费Session/directory/resource/recovery snapshots；
- Pocket Museum/Collision/Flyleaf Host intake消费 ITEM-13 opaque ref→ITEM-04 intake链；
- ITEM-30 migration/conformance只能经public surface，不成为runtime dependency。

## 3. 架构位置与调用链

### 3.1 production

```text
App
→ ITEM-01/02 accepted Runtime acquisition
→ runtime.sessions | runtime.operations | runtime.resultResources
→ exact accepted ITEM-04 Application service
→ Domain/state machine
→ narrow Port
→ Host/storage/connector adapter
→ immutable snapshot/receipt/event/handle/error
```

`public.ts`只定义/re-export P0 declarations与facade shape。Runtime publish/read、gate与stale invalidation归BLOCK-02/03 owner；A不能以global map或public dependency factory代替。

### 3.2 OperationHandle

```text
Model/Function/Agent/Effect application
→ ACT-004 prepare/join/replay outcome
→ ACT-014 accepted OperationHandle
→ snapshot(): Operation query
→ events(): ACT-006 operation-bound subscriber
→ result(): terminal projection without Provider call
→ cancel(): ACT-004 verified cancel flow
```

Handle不得持有repository/writer/Provider/Tool。streamRef/filter在construction时由accepted source绑定；App不能提交或反推。

### 3.3 Host intake

```text
App native picker
→ ITEM-13 OpaqueFileRef
→ runtime.resultResources.intakeFromHost
→ ACT-016 Application
→ ITEM-13 inspect/direct-to-staging stream Port
→ ACT-007/011 invisible staging + atomic manifest-set publish
→ immutable ResultResource snapshots + receipt ref
```

file bytes/path/native handle在JS/public/IPC call shape中始终不存在。

### 3.4 TestKit

```text
Test App
→ @prologue/sdk/testing aggregated createSessionOperationResourceTestKit
→ ACT-010 accepted Memory semantic composition
→ same production Domain/Application/error sources
→ SessionOperationResourceP0RuntimeApi
→ test-only control/inspect/restart outside facade
```

Test control不进入production facade；restart只模拟明确test durable state，不证明process/native。

## 4. 技术逻辑

### 4.1 explicit export

1. 校验所有 predecessor accepted source path/export/version/digest；
2. 按第5.4节 manifest 写 explicit `export type { ... }`；
3. foreign shared types仅type-import，不从session subpath重新export；
4. AST/declaration graph同时验证type/value/runtime exact set；
5. import必须side-effect0：无Runtime/Store/clock/env/path/Host call；
6. P1/internal deny在alias、namespace、export-star、declaration merge层验证。

### 4.2 facade binding

1. Runtime owner在ready且capability truth valid后publish一次；
2. facade outer object及nested property descriptors frozen；
3. nested service object必须 `Object.is` accepted source service，不wrap/clone；
4. 每个call先经Runtime gate；unavailable/stale时business call 0；
5. ready期间identity稳定，不per-call lookup latest module；
6. shutdown先阻止new call；in-flight outcome归source fence/recovery。

### 4.3 method delegation

- facade不改input、default、idempotency key、expected revision、signal或timeout；
- source success/error原Promise identity语义保持；不catch unknown转success；
- AsyncIterable lazy/backpressure/cancel来自source；facade不pre-consume；
- same-key replay、CAS winner、response-loss inspect、cleanup/reconcile均由source owner；
- source method missing/shape drift是capability/precondition failure，不用optional chaining静默omit。

### 4.4 P0/P1 partition

- P0 Session input无 `update/title/tags/favorite/tagsAny`；
- P0 facade无 `readProjection/replayEvents`；
- P0 error无 `SESSION_REPLAY_RANGE_INVALID` 或metadata codes；
- A不保留 `metadata?: never` / `replay?: never` placeholder；
- B只新增P1 files与独立acquisition，不能declaration-merge A interfaces。

## 5. Contract

> 本节是 canonical owners 必须接受的唯一最小 target，不是当前实现授权。accepted source若选择不同名字或等价安全shape，必须先同步Contract/Plan/Behavior、本页与fixture，executor不得在 `public.ts` 自行alias或补method。

### 5.1 top-level P0 facade

```ts
export interface SessionOperationResourceP0RuntimeApiV1 {
  readonly sessions: SessionP0ApiV1;
  readonly operations: OperationP0ApiV1;
  readonly resultResources: ResultResourceP0ApiV1;
}
```

exact own enumerable data keys按 `sessions,operations,resultResources` 顺序；outer object frozen。三个值分别是accepted composite service objects，construction时 `Object.is` source binding；无 fourth root recovery/events property、metadata/replay/testing/control/host/repository。

Runtime如何取得/发布该object仍归BLOCK-02/03。A不source-export production factory，不接受public `RuntimeIdentity`、owner、Port或service dependency。

### 5.2 `SessionP0ApiV1`

```ts
export interface SessionP0ApiV1 {
  create(input: SessionCreateInput): Promise<SessionSnapshot>;
  get(ref: ExactRef<"session">): Promise<SessionSnapshot>;
  list(input: SessionListInput): Promise<StablePage<SessionSnapshot>>;
  getDirectoryEntry(
    ref: ExactRef<"session">,
  ): Promise<SessionDirectoryEntry>;
  listDirectory(
    input: SessionP0DirectoryInputV1,
  ): Promise<StablePage<SessionDirectoryEntry>>;
  setArchiveState(
    input: SessionArchiveInput,
  ): Promise<SessionMutationReceipt>;
  previewPurge(
    input: SessionPurgePreviewInput,
  ): Promise<SessionPurgePreview>;
  purge(input: SessionPurgeInput): Promise<SessionPurgeReceipt>;
  inspectPurge(
    input: SessionPurgeInspectionInputV1,
  ): Promise<SessionPurgeInspectionV1>;
}

export interface SessionP0DirectoryInputV1 {
  readonly states?: readonly ("active" | "archived" | "purging")[];
  readonly persistence?: SessionPersistence;
  readonly updatedAfterMs?: number;
  readonly sort: "updated_desc" | "created_desc";
  readonly limit: number;
  readonly cursor?: string;
}
```

`SessionP0DirectoryInputV1`、`SessionPurgeInspectionInputV1` 与 `SessionPurgeInspectionV1` 必须由 accepted ACT-012-A source声明，`public.ts`只named type re-export；上面重复显示是facade method-set target，不授权A建立第二type owner。

P0 exact absent：`update`、title/tags/favorite fields、`tagsAny`、favorite filter、`readProjection`、`replayEvents`、internal `beginPurge/finishPurge/inspectRecovery`、repository/command/claim。

### 5.3 `OperationP0ApiV1` 与 Handle

```ts
export interface OperationTerminalProjectionV1 {
  readonly schemaVersion: 1;
  readonly operationRef: ExactRef<"operation">;
  readonly state: "completed" | "failed" | "cancelled";
  readonly terminalFingerprint: `sha256:${string}`;
  readonly resultResourceRefs: readonly ExactRef<"result-resource">[];
  readonly errorCode?: string;
  readonly causeRef?: string;
}

export interface OperationP0ApiV1 {
  get(ref: ExactRef<"operation">): Promise<OperationSnapshot>;
  list(
    input: OperationListInput,
  ): Promise<StablePage<OperationSnapshot>>;
  replay(
    ref: ExactRef<"operation">,
  ): Promise<OperationTerminalProjectionV1>;
  retryAsNewOperation(
    input: RetryOperationInput,
  ): Promise<OperationSnapshot>;
  readonly recoveryStatus: RecoveryStatusApi;
}
```

`OperationTerminalProjectionV1` 是修复caller-chosen `replay<T>` 所需target：public generic typed result继续只由生产该T的 `OperationHandle<T>.result()` 提供；exact-ref重附查询只返回bounded terminal metadata/refs。该projection必须由ACT-004 source拥有，A只re-export。

`OperationHandle<T>` 保持 source Contract：

```ts
export interface OperationHandle<T> {
  readonly ref: ExactRef<"operation">;
  snapshot(): Promise<OperationSnapshot>;
  events(input?: {
    readonly after?: EventCursor;
    readonly bufferLimit?: number;
    readonly signal?: AbortSignal;
  }): AsyncIterable<CanonicalEvent>;
  result(): Promise<TerminalResult<T>>;
  cancel(input: {
    readonly expectedRevision: number;
    readonly idempotencyKey: string;
    readonly reasonCode?: string;
  }): Promise<OperationSnapshot>;
}
```

Handle source必须绑定 exact Operation/stream/Runtime gate。public operations不暴露prepare/beginAttempt/settle/reconcile/Event writer/reader/repository/internal failover。

### 5.4 `ResultResourceP0ApiV1`

```ts
export interface ResultResourceP0ApiV1 {
  create(input: ResultResourceCreateInput): Promise<ResultResourceSnapshot>;
  intakeFromHost(
    input: HostResultResourceBatchInput,
  ): Promise<Readonly<{
    snapshots: readonly ResultResourceSnapshot[];
    receiptRef: ExactRef<"resource-intake-receipt">;
    totalBytes: number;
    replayed: boolean;
  }>>;
  regenerate(
    input: ResultResourceRegenerateInput,
  ): Promise<ResultResourceSnapshot>;
  get(
    ref: ExactRef<"result-resource">,
  ): Promise<ResultResourceSnapshot>;
  list(
    input: ResultResourceListInput,
  ): Promise<StablePage<ResultResourceSnapshot>>;
  read(input: Readonly<{
    ref: ExactRef<"result-resource">;
    range?: Readonly<{ offset: number; length: number }>;
  }>): AsyncIterable<Uint8Array>;
  setRetention(input: Readonly<{
    ref: ExactRef<"result-resource">;
    expectedRevision: number;
    retention: ResultResourceRetention;
    idempotencyKey: string;
  }>): Promise<ResultResourceSnapshot>;
  purge(input: Readonly<{
    ref: ExactRef<"result-resource">;
    expectedRevision: number;
    idempotencyKey: string;
  }>): Promise<ResultResourcePurgeReceipt>;
}
```

`gc` exact absent：raw lease/fence只归internal maintenance。`HostResultResourceBatchInput`中的 foreign `OpaqueFileRef` 只type-import ITEM-13 accepted source，session subpath不re-export。public input无staging ref/sink、path、bytes、native handle、owner或Host Port。

### 5.5 exact P0 named export manifest

`public.ts` value exports exact为 **空集**；生产 facade从Runtime取得，不用public value factory。type exports exact target：

```text
Facade:
  SessionOperationResourceP0RuntimeApiV1
  SessionP0ApiV1
  OperationP0ApiV1
  ResultResourceP0ApiV1

Session:
  SessionState
  SessionPersistence
  SessionSnapshot
  SessionCreateInput
  SessionArchiveInput
  SessionMutationReceipt
  SessionListInput
  SessionP0DirectoryInputV1
  SessionDirectoryEntry
  SessionPurgePreviewInput
  SessionPurgePreview
  SessionPurgeInput
  SessionPurgeReceipt
  SessionPurgeInspectionInputV1
  SessionPurgeInspectionV1

Operation / Attempt:
  OperationState
  AttemptState
  OperationKind
  OperationSnapshot
  AttemptSnapshot
  OperationHandle
  OperationListInput
  OperationTerminalProjectionV1
  TerminalResult
  CancelOperationInput
  RetryOperationInput

Event:
  EventCursor
  SafeEventValue
  CanonicalEvent

ResultResource:
  ResultResourceRetention
  ResultResourceCreateInput
  HostResultResourceSourceInput
  HostResultResourceBatchInput
  ResultResourceRegenerateInput
  ResultResourceListInput
  ResultResourceSnapshot
  ResultResourcePurgeReceipt

Recovery:
  RecoveryStatusKind
  RecoveryStatusItem
  RecoveryStatusSnapshot
  RecoveryStatusApi

Error:
  SessionOperationResourceP0ErrorCode
  SessionOperationResourceP0Error
```

foreign `ExactRef`、`StablePage`、`OpaqueFileRef`、`RuntimeHostError`只用于declaration type-import；不从session subpath重复export。internal records/commands/proposals/repositories/Ports/factories/leases/cursors codec/GC/intake sink/native DTO exact absent。

### 5.6 P0 public error target

```ts
export type SessionOperationResourceP0ErrorCode =
  | "CAPABILITY_UNAVAILABLE"
  | "SESSION_INVALID"
  | "SESSION_NOT_FOUND"
  | "SESSION_ARCHIVED"
  | "SESSION_PURGING"
  | "SESSION_FILTER_UNSUPPORTED"
  | "SESSION_PURGE_PREVIEW_STALE"
  | "REVISION_CONFLICT"
  | "PURGE_UNCERTAIN"
  | "OPERATION_NOT_FOUND"
  | "OPERATION_NOT_TERMINAL"
  | "INVALID_TRANSITION"
  | "RETRY_NOT_SAFE"
  | "IDEMPOTENCY_CONFLICT"
  | "RECONCILIATION_REQUIRED"
  | "LEASE_LOST"
  | "EVENT_SEQUENCE_CONFLICT"
  | "EVENT_INVALID"
  | "CURSOR_INVALID"
  | "EVENT_GAP"
  | "SUBSCRIPTION_OVERFLOW"
  | "SUBSCRIPTION_CANCELLED"
  | "RESOURCE_INVALID"
  | "RESOURCE_NOT_FOUND"
  | "RESOURCE_INTEGRITY_FAILED"
  | "RESOURCE_EXPIRED"
  | "RESOURCE_REGENERATION_ATTEMPT_INVALID"
  | "RANGE_INVALID"
  | "RESOURCE_IN_USE"
  | "GC_LEASE_LOST"
  | "RESOURCE_SOURCE_INVALID"
  | "RESOURCE_SOURCE_REPLACED"
  | "RESOURCE_SOURCE_DENIED"
  | "RESOURCE_TOO_LARGE"
  | "RESOURCE_BATCH_TOO_LARGE"
  | "RESOURCE_INTAKE_CANCELLED"
  | "RESOURCE_INTAKE_RECONCILIATION_REQUIRED"
  | "RECOVERY_EVIDENCE_CORRUPT"
  | "RECOVERY_CAPABILITY_MISSING";

export interface SessionOperationResourceP0Error extends Error {
  readonly code: SessionOperationResourceP0ErrorCode;
  readonly retry:
    | "never"
    | "same_input"
    | "new_operation"
    | "after_reconcile"
    | "after_capability_change";
  readonly recovery:
    | "fix_input"
    | "refresh_ref"
    | "retry_as_new"
    | "reconcile"
    | "repair_storage"
    | "upgrade_host";
  readonly sessionRef?: ExactRef<"session">;
  readonly operationRef?: ExactRef<"operation">;
  readonly attemptRef?: ExactRef<"attempt">;
  readonly resourceRef?: ExactRef<"result-resource">;
  readonly lastDeliveredCursor?: EventCursor;
  readonly causeRef?: string;
  readonly currentRevision?: number;
}
```

error由source/central factory创建；`public.ts`无class/factory/wrapper。Host/storage safe errors若透出，必须由ITEM-02 public error owner决定组合或映射，不能塞入open string。P1 `SESSION_REPLAY_RANGE_INVALID`、metadata/privacy codes exact absent。

`currentRevision`只在 `REVISION_CONFLICT` 必须存在；其他code不得存在。safe refs/cursor/causeRef有界；无owner、input、title、body、path、key、raw cause/stack/SQL/Host receipt。

### 5.7 facade baseline digest

fixture hand-authored canonical manifest exact keys顺序：

```text
schemaVersion
publicTypeExports
publicValueExports
facadeProperties
sessionMethods
operationMethods
resultResourceMethods
p0ErrorCodes
testingTypeExports
testingValueExports
```

arrays按本节literal顺序；canonical JSON无whitespace，UTF-8前加 domain separator bytes：

```text
prologue.item04.public-p0.v1\0
```

SHA-256输出 `sha256:<64 lowercase hex>`。fixture保存canonical hex与expected digest，test用Node crypto独立计算；production source不生成expected。014-B/ITEM-01必须引用同literal P0 digest，任何A export/property/method/error/testing set变化均breaking review。

### 5.8 Testing target

ACT-010必须先source-export accepted `SessionOperationResourceFaultProgramV1` / testing composition；A testing fragment只组合：

```ts
export type SessionOperationResourceTestCapabilityIdV1 =
  | "session_ephemeral"
  | "session_encrypted_simulated"
  | "operation"
  | "event_journal"
  | "event_subscription"
  | "result_resource"
  | "retention_purge_gc"
  | "recovery_status"
  | "session_directory"
  | "host_intake_scripted";

export interface SessionOperationResourceTestCapabilityDeclarationV1 {
  readonly schemaVersion: 1;
  readonly capabilities: readonly Readonly<{
    id: SessionOperationResourceTestCapabilityIdV1;
    state: "available" | "unavailable";
    reason:
      | "requested_and_composed"
      | "not_requested"
      | "predecessor_unavailable"
      | "host_evidence_absent";
  }>[];
  readonly securityEvidence: "none";
  readonly durabilityEvidence: "simulated" | "none";
  readonly hostIntakeEvidence: "scripted" | "none";
  readonly declarationDigest: `sha256:${string}`;
}

export interface SessionOperationResourceTestInspectionV1 {
  readonly schemaVersion: 1;
  readonly generation: number;
  readonly applicationCalls: number;
  readonly storeReads: number;
  readonly storeWrites: number;
  readonly hostCalls: number;
  readonly eventAppends: number;
  readonly providerCalls: 0;
  readonly toolCalls: 0;
  readonly networkCalls: 0;
  readonly resultBodyBytesExposedToJs: 0;
  readonly activeRefs: readonly (
    | ExactRef<"session">
    | ExactRef<"operation">
    | ExactRef<"result-resource">
  )[];
}

export interface SessionOperationResourceP0TestKitV1 {
  readonly api: SessionOperationResourceP0RuntimeApiV1;
  readonly capabilities: SessionOperationResourceTestCapabilityDeclarationV1;
  inspect(): SessionOperationResourceTestInspectionV1;
  releaseBarrier(input: Readonly<{ barrierId: string }>): void;
  restart(): Promise<Readonly<{
    api: SessionOperationResourceP0RuntimeApiV1;
    generation: number;
  }>>;
}

export function createSessionOperationResourceTestKit(
  input: Readonly<{
    schemaVersion: 1;
    seed: string;
    requestedCapabilities:
      readonly SessionOperationResourceTestCapabilityIdV1[];
    faultProgram: SessionOperationResourceFaultProgramV1;
  }>,
): Promise<SessionOperationResourceP0TestKitV1>;
```

options closed copied/frozen；seed safe ASCII 1..64 bytes；capability IDs按上述rank排序且无duplicate；fault program one-shot、bounded、source-owned。invalid options在任何store/service/Host call前抛central `RUNTIME_OPTIONS_INVALID`。

TestKit public value export exact只有 `createSessionOperationResourceTestKit`；type exports exact为上面五个testing types加source-owned fault program type。control/inspect不进入 `api`。restart返回新generation/api，旧api按stale capability gate失败；不共享隐式global state。

capability declaration digest domain separator `prologue.item04.testing-p0.v1\0`，canonical JSON key order `schemaVersion,capabilities,securityEvidence,durabilityEvidence,hostIntakeEvidence`；digest字段自身不进入preimage。

### 5.9 Contract 六要素

| surface | input | output | errors | mock/consumer | version |
|---|---|---|---|---|---|
| P0 facade acquisition | ready Runtime + accepted binding | frozen three-property API | capability unavailable | ITEM-02 lifecycle fake；App | public facade 1 |
| sessions | source-owned exact inputs | snapshots/pages/receipts | P0 Session + central source | ACT-010 Memory；App/27/30 | Session schemas 1 |
| operations | refs/query/retry/handle | snapshot/page/terminal projection/status | P0 Operation/Event/Recovery | deterministic aggregate/subscriber | aggregate/event/status 1 |
| resultResources | exact refs/chunks/opaque sources/retention | snapshot/stream/receipt | P0 Resource/intake | corruptible resource + scripted intake | manifest/intake 1 |
| TestKit | closed seed/capability/fault program | same P0 API + honest controls | options/capability/source | all local consumers | testing 1 |
| public baseline | literal export/facade/error sets | SHA-256 digest | fixture invalid | 014-B/ITEM-01 | baseline 1 |

## 6. 行为与边界

### 6.1 capability / error precedence

public facade自身只增加 lifecycle gate，不改变business source precedence：

| priority | condition | result | business/Host calls |
|---:|---|---|---:|
| 1 | Runtime不是ready、module disabled/unavailable、binding drift、shutdown/detach/stale generation | accepted unified capability unavailable error | 0 |
| 2 | TestKit factory descriptor invalid | central `RUNTIME_OPTIONS_INVALID` | 0 |
| 3 | ready facade business input malformed | corresponding source input error | source按其preflight；effect 0 |
| 4 | owner/visibility/exact-ref missing | source not-found policy | mutation/effect 0 |
| 5 | revision/cursor/transition/idempotency conflict | source stable code | source-defined |
| 6 | dispatch后response-loss/unknown | source reconcile code/receipt | no automatic replay |
| 7 | fulfilled valid | source immutable result/iterator | exactly source calls |

capability gate必须在读取caller business descriptor前完成，避免unavailable module通过getter/Proxy输入产生side channel。ready后facade不自行validate；source exact precedence保持。

unified unavailable spelling/retry/recovery未由BLOCK-20裁决前，本页不允许实现。不得同时公开 `CAPABILITY_UNAVAILABLE` 与 `RUNTIME_CAPABILITY_UNAVAILABLE` 让consumer猜。

### 6.2 lifecycle state

```text
unpublished
  -- Runtime ready + accepted binding --> published(generation N)
published
  -- call gate open ---------------> source call
  -- shutdown starts / detach ------> stale
stale
  -- any new call ------------------> capability unavailable, source calls 0
Runtime restart
  -- accepted new binding ----------> published(generation N+1)
```

- facade没有public `state` mutation；Runtime state唯一来自ITEM-02；
- same ready Runtime repeated acquisition必须返回same object identity；
- new Runtime instance必须new facade/generation；
- stale facade不可因new Runtime出现而重新授权；
- in-flight source call在gate关闭前已accepted，则由source fence决定complete/reconcile；facade不伪cancel。

### 6.3 state / idempotency / CAS / lease

facade自身：

- 无record、ledger、cursor、clock、random、mutation queue、CAS或lease；
- 不派生/保存idempotency key，不memoize Promise；
- 不改变expectedRevision，不silent refresh stale ref；
- 不serialize并发call，不last-write-wins；
- 不把same-key source replay变成新result，不把different-input conflict吞掉；
- public TestKit control只能驱动accepted source fault/barrier，不能直接改record/revision/sequence。

所有old/new、winner、receipt、cleanup与reconciliation来自对应ACT。public contract test以observed counters证明facade每次只delegate exact一次。

### 6.4 cancel / timeout / backpressure

- Session CRUD/directory/preview没有signal/timeout时，facade不得添加timer或synthetic cancel；
- `OperationHandle.events` 只透传source accepted `AbortSignal`、bufferLimit、after；
- Handle cancel只提交accepted cancel command；dispatch后是否abort/terminal/reconcile归ACT-004；
- ResultResource read的consumer `return()` 语义归ACT-007；facade不pre-read；
- Host intake只透传accepted batch `signal`；pre-dispatch cancel=Host call0，dispatch后unknown=reconcile，不自动重开source；
- subscriber overflow保留last-delivered cursor，journal/producer继续；facade不吞error或重订阅；
- Runtime shutdown不是“撤销已提交副作用”的proof。

### 6.5 concurrency

| race | facade invariant |
|---|---|
| two same-key calls | 两次delegate；source join/replay/one winner |
| mutation vs exact get/list | source snapshot/CAS/cursor truth；facade不合成latest |
| append vs subscriber | ACT-005/006 sequence/backpressure；facade无EventEmitter |
| purge vs resource read/use | ACT-007/008 use/key-first truth；facade不缓存body |
| Host intake vs cancel/replacement | ACT-016 all-or-zero publish；unknown reconcile |
| shutdown vs new call | gate winner；shutdown后source calls0 |
| shutdown vs in-flight | source fence outcome；facade不改写 |
| TestKit restart vs old api | old stale，新generation独立；无global resurrection |
| 014-B load vs P0 call | A object/digest/method set byte-identical |

### 6.6 crash / response loss / restart

- facade construction/publication零durable write，crash前未publish则App拿不到半facade；
- publication response loss由Runtime acquisition identity处理，不由A建registry；
- business response loss按Session command、Operation aggregate、Event receipt、Resource manifest、purge ledger各自inspect；
- facade/TestKit不能自动换key、retry Provider/Tool、reopen file source、重写event或rollbackterminal；
- production restart重新composition并取得新facade；old object永久stale；
- TestKit restart明确 `durabilityEvidence=simulated`，复用accepted Memory durable fake但不声称process/SQLite/Keychain；
- key destroyed、terminal Operation、published manifest、canonical event不可由facade rollback。

### 6.7 security / privacy

1. public source import side-effect0，不读 `process.env`/filesystem/network/clock/random；
2. public input不接受owner、RuntimeIdentity、repository、Store、Port、Host adapter、lease fence、staging sink；
3. `OpaqueFileRef` opaque且foreign-owned；无path/handle/bytes；
4. Event/error/directory只含bounded safe metadata/refs；正文走ResultResource；
5. ResultResource body只经bounded AsyncIterable，intake file bytes永不经JS；
6. public error不含title/tags/body/prompt/secret/key/owner/path/raw cause/SQL/Host receipt；
7. TestKit inspection只有counts/refs/digests，activeRefs≤256，不能返records/payload/body；
8. TestKit `securityEvidence=none` 永不可配置成real；
9. no Adeptify/Nexus/product/UI types or runtime dependency；
10. no deep consumer imports；package activation后consumer只用public specifier。

### 6.8 P1 exact absence

runtime/type/declaration/API fixture必须同时证明以下不存在：

- `SessionUpdateInput`、metadata mutation/filter；
- `SessionReadonlyReplayApi` / projection/gap types；
- `public-p1.ts` / `item-04-p1.ts` symbols；
- P1 error codes；
- optional/undefined placeholder property；
- alias、namespace、declaration merge或 `export *` 间接泄漏。

## 7. 验收

### 7.1 closed fixture header

Plan接受BLOCK-28/37后，唯一 fixture：

`packages/sdk/test/fixtures/item-04/session-public-p0-v1.json`

```ts
export interface SessionPublicP0FixtureHeaderV1 {
  readonly recordType: "header";
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-04-021";
  readonly caseCounts: {
    readonly preimage: 12;
    readonly publicExports: 24;
    readonly typeRelations: 20;
    readonly facadeLifecycle: 24;
    readonly delegationBehavior: 24;
    readonly testingParity: 20;
    readonly securityPriorityDeny: 20;
  };
  readonly localCaseTotal: 144;
  readonly mutationCount: 18;
  readonly predecessorSuites: readonly [
    "session-domain",
    "session-service",
    "operation-ref",
    "operation-state",
    "operation-service",
    "event-journal",
    "event-subscription",
    "result-resource",
    "resource-retention-gc",
    "recovery-classifier",
    "recovery-status",
    "memory-parity",
    "session-directory-core",
    "session-purge-preview",
    "host-resource-intake",
    "native-storage",
    "native-host-intake"
  ];
}
```

predecessor test case counts归各owner，不复制进A fixture；A以suite ID + accepted source/test digest pin。local count恰好144，不能用predecessor数量或parameterized loop虚增。

### 7.2 closed case schema

```ts
export type SessionPublicP0MethodPathV1 =
  | "sessions.create"
  | "sessions.get"
  | "sessions.list"
  | "sessions.getDirectoryEntry"
  | "sessions.listDirectory"
  | "sessions.setArchiveState"
  | "sessions.previewPurge"
  | "sessions.purge"
  | "sessions.inspectPurge"
  | "operations.get"
  | "operations.list"
  | "operations.replay"
  | "operations.retryAsNewOperation"
  | "operations.recoveryStatus.inspect"
  | "resultResources.create"
  | "resultResources.intakeFromHost"
  | "resultResources.regenerate"
  | "resultResources.get"
  | "resultResources.list"
  | "resultResources.read"
  | "resultResources.setRetention"
  | "resultResources.purge";

export type SessionPublicP0FixtureActionV1 =
  | Readonly<{ kind: "inspect-public-exports" }>
  | Readonly<{ kind: "inspect-testing-exports" }>
  | Readonly<{ kind: "acquire-facade"; generation: number }>
  | Readonly<{
      kind: "invoke";
      method: SessionPublicP0MethodPathV1;
      inputCaseRef: string;
    }>
  | Readonly<{ kind: "create-test-kit"; optionCaseRef: string }>
  | Readonly<{ kind: "restart-test-kit" }>
  | Readonly<{ kind: "mutate-returned-alias"; aliasPath: string }>;

export type SessionPublicP0FixtureStepV1 =
  | "runtime.publish"
  | "runtime.shutdown"
  | "binding.detach"
  | "call.start"
  | "source.resolve"
  | "source.reject"
  | "source.response_lost"
  | "iterator.next"
  | "iterator.return"
  | "barrier.release"
  | "testkit.restart";

export interface SessionPublicP0ExpectedCallsV1 {
  readonly facadeGate: number;
  readonly application: number;
  readonly storeRead: number;
  readonly storeWrite: number;
  readonly host: number;
  readonly provider: 0;
  readonly tool: 0;
  readonly network: 0;
  readonly rawRepository: 0;
  readonly resultBodyBytesExposedToJs: 0;
}

export type SessionPublicP0ExpectedV1 =
  | Readonly<{
      kind: "export-manifest";
      typeNames: readonly string[];
      valueNames: readonly string[];
      baselineDigest: `sha256:${string}`;
    }>
  | Readonly<{
      kind: "facade";
      generation: number;
      frozen: true;
      sourceIdentityEqual: true;
      calls: SessionPublicP0ExpectedCallsV1;
    }>
  | Readonly<{
      kind: "result";
      resultCaseRef: string;
      calls: SessionPublicP0ExpectedCallsV1;
    }>
  | Readonly<{
      kind: "error";
      code: SessionOperationResourceP0ErrorCode | "RUNTIME_OPTIONS_INVALID";
      calls: SessionPublicP0ExpectedCallsV1;
    }>
  | Readonly<{
      kind: "testing-declaration";
      declarationCaseRef: string;
      calls: SessionPublicP0ExpectedCallsV1;
    }>;

export interface SessionPublicP0FixtureCaseV1 {
  readonly recordType: "case";
  readonly caseId: `P04-014-A-${string}`;
  readonly category:
    | "preimage"
    | "publicExports"
    | "typeRelations"
    | "facadeLifecycle"
    | "delegationBehavior"
    | "testingParity"
    | "securityPriorityDeny";
  readonly sourcePinsRef: string;
  readonly action: SessionPublicP0FixtureActionV1;
  readonly schedule: readonly SessionPublicP0FixtureStepV1[];
  readonly expected: SessionPublicP0ExpectedV1;
}

export interface SessionPublicP0FixtureV1 {
  readonly header: SessionPublicP0FixtureHeaderV1;
  readonly sourcePinSets: readonly Readonly<{
    pinSetId: string;
    entries: readonly Readonly<{
      path: string;
      sha256: string;
      accepted: true;
    }>[];
  }>[];
  readonly cases: readonly SessionPublicP0FixtureCaseV1[];
}
```

root own keys exact `header,sourcePinSets,cases`。paths只能是repo-relative allowlisted docs/source/test paths，无absolute path；pin set每项accepted必须literal true。case IDs ASCII ascending/unique。input/result/declaration bodies由safe case refs指向test内hand-authored closed builders，不在fixture保存正文、binary、secret、owner、path、Host receipt或raw source record。

### 7.3 independent oracle

test不得import candidate export manifest、baseline preimage helper、facade builder、capability digest helper或candidate error list来生成expected。独立oracle：

1. TypeScript Compiler AST + checker枚举named type/value exports、alias target、declaration merge与foreign duplicate；
2. own property descriptors / `Object.freeze` / `Object.is` 验证facade与source service identity；
3. hand-authored fake service exact method/counter/reject/response-loss schedule；
4. Node crypto从literal canonical hex计算public/testing SHA-256；
5. capability declaration排序、absence、evidence与digest；
6. stale generation、shutdown/detach、concurrent call线性化；
7. caller/source alias mutation不改变返回值；
8. source error identity/code/safe fields不被wrapper改写；
9. static imports/AST验证无repository/Port/Host/internal/P1/export-star；
10. TS consumer只用 `@prologue/sdk/session` type surface + Runtime-obtained facade shape。

### 7.4 mutation oracle

18 mutants必须逐个kill：

1. `export *` 泄漏internal；
2. re-export foreign `ExactRef`；
3. P1 `SessionUpdateInput` 泄漏；
4. P1 replay method泄漏；
5. metadata/replay error泄漏；
6. public value factory接受services；
7. facade clone/wrap source service；
8. facade outer未freeze；
9. property/method多一个或少一个；
10. capability gate在business input getter之后；
11. shutdown后stale facade继续delegate；
12. source rejection被remap/吞掉；
13. same-key Promise在facade memoize；
14. TestKit宣称real security/durability；
15. TestKit restart复活旧api；
16. public ResultResource暴露 `gc(leaseFence)`；
17. OpaqueFileRef/path/body/native Port泄漏；
18. 014-B symbol/declaration merge改变P0 digest。

score必须 `18/18`；snapshot update、candidate-generated expected、string-only scan或unused mutant不算kill。

### 7.5 acceptance matrix

| class | exact cases |
|---|---|
| positive | 三facade acquisition；所有22 method delegates；Handle snapshot/events/result/cancel；TestKit parity |
| negative | unavailable/not-ready/stale；invalid factory/input；source rejects；missing method/binding drift |
| boundary | export exact sets；0/1/256 active refs；list/page/source bounds由predecessor；fixture144 |
| concurrency | same-key calls；shutdown/call；detach/call；restart/old api；014-B load/P0 call |
| cancel/timeout | event signal/overflow；resource iterator return；Host intake cancel/unknown；no synthetic timer |
| recovery | response loss for each mutation family；new Runtime facade；simulated TestKit restart |
| security | no owner/path/body/key/Port/repository/lease/GC/raw error；Host intake JS bytes0 |
| priority | P1 types/values/methods/errors/placeholder/declaration merge exact absent |
| mutation | 18 named mutants killed |

### 7.6 unique write allowlist / denylist

Plan接受fixture producer后，execution唯一allowlist恰好：

1. `packages/sdk/src/session/public.ts`
2. `packages/sdk/src/testing/item-04.ts`
3. `packages/sdk/test/fixtures/item-04/session-public-p0-v1.json`
4. `packages/sdk/test/item-04/public-contract.test.ts`

current Plan仅列1/2/4，漏3，因此以上allowlist当前不生效，产品write exact0。

denylist：

- `WO-ITEM-04-014-B.md`、`public-p1.ts`、`testing/item-04-p1.ts`、P1 fixture/test；
- all Domain/Application/Port/repository/Memory/native/predecessor source/test/fixture；
- Runtime composition/contract/lifecycle、module registry/capability truth；
- root/package exports、package/Cargo/lock/API Report/dist/generated files；
- ITEM-13 Opaque source/Host/Tauri/Rust；
- other Item/WO/README except本轮必要状态投影；
- independent result/archive directories。

### 7.7 direct zero-drift argv

以下只在全部blocker关闭、四文件allowlist生效、真实predecessors accepted后执行。cwd固定repository root；逐元素传参，无shell/package-script/glob；timeout后terminate process tree，exit必须0。

Focused public contract：

```json
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/public-contract.test.ts"],"timeoutMs":180000,"expectedExitCode":0}
```

P0 TypeScript predecessor suites：

```json
{"cwd":".","argv":["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/session-domain.test.ts","packages/sdk/test/item-04/session-service.test.ts","packages/sdk/test/item-04/operation-ref.test.ts","packages/sdk/test/item-04/operation-state.test.ts","packages/sdk/test/item-04/operation-service.test.ts","packages/sdk/test/item-04/event-journal.test.ts","packages/sdk/test/item-04/event-subscription.test.ts","packages/sdk/test/item-04/result-resource.test.ts","packages/sdk/test/item-04/resource-gc-purge.test.ts","packages/sdk/test/item-04/recovery-classifier.test.ts","packages/sdk/test/item-04/recovery-status.test.ts","packages/sdk/test/item-04/memory-parity.test.ts","packages/sdk/test/item-04/session-directory-core.test.ts","packages/sdk/test/item-04/session-purge-preview.test.ts","packages/sdk/test/item-04/host-resource-intake.test.ts"],"timeoutMs":600000,"expectedExitCode":0}
```

ES2024 strict TypeScript exact A files：

```json
{"cwd":".","argv":["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM,DOM.Iterable","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/session/public.ts","packages/sdk/src/testing/item-04.ts","packages/sdk/test/item-04/public-contract.test.ts"],"timeoutMs":180000,"expectedExitCode":0}
```

fixture schema/count/order：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import fs from'node:fs';const p='packages/sdk/test/fixtures/item-04/session-public-p0-v1.json';const x=JSON.parse(fs.readFileSync(p,'utf8'));if(JSON.stringify(Object.keys(x))!==JSON.stringify(['header','sourcePinSets','cases']))throw new Error('ROOT_KEYS');const h=x.header;const counts={preimage:12,publicExports:24,typeRelations:20,facadeLifecycle:24,delegationBehavior:24,testingParity:20,securityPriorityDeny:20};if(h.recordType!=='header'||h.schemaVersion!==1||h.fixtureId!=='FX-ITEM-04-021'||JSON.stringify(h.caseCounts)!==JSON.stringify(counts)||h.localCaseTotal!==144||h.mutationCount!==18)throw new Error('HEADER');if(!Array.isArray(x.cases)||x.cases.length!==144)throw new Error('CASE_COUNT');const ids=x.cases.map(v=>v.caseId);if(new Set(ids).size!==144||ids.some((v,i)=>i>0&&v<=ids[i-1]))throw new Error('CASE_ORDER');for(const [k,n] of Object.entries(counts))if(x.cases.filter(v=>v.category===k).length!==n)throw new Error('CATEGORY_'+k);if(!Array.isArray(x.sourcePinSets)||x.sourcePinSets.some(s=>!Array.isArray(s.entries)||s.entries.some(e=>e.accepted!==true||typeof e.path!=='string'||e.path.startsWith('/')||!/^sha256:[0-9a-f]{64}$/.test(e.sha256))))throw new Error('PINS');"],"timeoutMs":30000,"expectedExitCode":0}
```

public source export/security static gate：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import fs from'node:fs';const p='packages/sdk/src/session/public.ts';const s=fs.readFileSync(p,'utf8');for(const q of ['export *','export default','export as namespace','SessionUpdateInput','SessionReadonlyReplay','SessionMetadata','RuntimeIdentity','Repository','StorePort','LeaseStore','leaseFence','OpaqueFileRef','createSessionApplicationService','createOperation','createResultResource','process.env','node:fs','fetch(','Date.now','Math.random','gc('])if(s.includes(q))throw new Error('PUBLIC_DENY:'+q);for(const q of ['SessionOperationResourceP0RuntimeApiV1','SessionP0ApiV1','OperationP0ApiV1','ResultResourceP0ApiV1'])if(!s.includes(q))throw new Error('PUBLIC_MISSING:'+q);"],"timeoutMs":30000,"expectedExitCode":0}
```

testing capability/security static gate：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import fs from'node:fs';const p='packages/sdk/src/testing/item-04.ts';const s=fs.readFileSync(p,'utf8');for(const q of ['securityEvidence: \"real\"','durabilityEvidence: \"real\"','HostPort','Repository','AtomicStore','LeaseStore','OpaqueFileRef','node:fs','node:path','process.env','fetch(','Date.now','Math.random','@adeptify/','Nexus'])if(s.includes(q))throw new Error('TESTING_DENY:'+q);for(const q of ['createSessionOperationResourceTestKit','securityEvidence','durabilityEvidence','hostIntakeEvidence'])if(!s.includes(q))throw new Error('TESTING_MISSING:'+q);"],"timeoutMs":30000,"expectedExitCode":0}
```

exact four-file product allowlist：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import{spawnSync}from'node:child_process';const allow=['packages/sdk/src/session/public.ts','packages/sdk/src/testing/item-04.ts','packages/sdk/test/fixtures/item-04/session-public-p0-v1.json','packages/sdk/test/item-04/public-contract.test.ts'].sort();const r=spawnSync('git',['diff','--name-only','--','packages/sdk'],{encoding:'utf8'});if(r.status!==0)process.exit(r.status??1);const got=r.stdout.split(/\\r?\\n/u).filter(Boolean).sort();if(JSON.stringify(got)!==JSON.stringify(allow))throw new Error('ALLOWLIST:'+JSON.stringify(got));"],"timeoutMs":30000,"expectedExitCode":0}
```

native storage predecessor：

```json
{"cwd":".","argv":["cargo","test","--locked","--manifest-path","crates/Cargo.toml","-p","prologue-storage","--test","item_04_storage","--","--test-threads=1"],"timeoutMs":900000,"expectedExitCode":0}
```

native Host intake predecessor：

```json
{"cwd":".","argv":["cargo","test","--locked","--manifest-path","crates/Cargo.toml","-p","prologue-host-tauri","--test","item_04_resource_intake","--","--test-threads=1"],"timeoutMs":1200000,"expectedExitCode":0}
```

architecture single-owner gate：

```json
{"cwd":".","argv":["node","scripts/check-architecture.mjs","--fixture","FX-ITEM-04-008"],"timeoutMs":120000,"expectedExitCode":0}
```

本 WO TypeScript snippets：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import fs from'node:fs';import ts from'./node_modules/typescript/lib/typescript.js';const p='docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-014-A.md';const ls=fs.readFileSync(p,'utf8').split(String.fromCharCode(10));const f=String.fromCharCode(96).repeat(3);const bs=[];let b=null;for(const l of ls){if(b===null&&l===f+'ts'){b=[];continue}if(b!==null&&l===f){bs.push(b.join(String.fromCharCode(10)));b=null;continue}if(b!==null)b.push(l)}if(b!==null||bs.length<9)throw new Error('TS_BLOCKS:'+bs.length);for(const [i,s] of bs.entries()){const o=ts.transpileModule(s,{compilerOptions:{target:ts.ScriptTarget.ES2024,module:ts.ModuleKind.NodeNext},reportDiagnostics:true});const ds=(o.diagnostics??[]).filter(d=>d.category===ts.DiagnosticCategory.Error);if(ds.length)throw new Error('TS_'+i+':'+ds.map(d=>d.code).join(','));}"],"timeoutMs":30000,"expectedExitCode":0}
```

exact argv JSON：

```json
{"cwd":".","argv":["node","--input-type=module","--eval","import fs from'node:fs';const p='docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-014-A.md';const ls=fs.readFileSync(p,'utf8').split(String.fromCharCode(10));const f=String.fromCharCode(96).repeat(3);const bs=[];let b=null;for(const l of ls){if(b===null&&l===f+'json'){b=[];continue}if(b!==null&&l===f){bs.push(b.join(String.fromCharCode(10)));b=null;continue}if(b!==null)b.push(l)}if(b!==null)throw new Error('UNCLOSED');const xs=bs.map(JSON.parse);if(xs.length!==14)throw new Error('ARGV_COUNT:'+xs.length);for(const [i,x] of xs.entries())if(x.cwd!=='.'||!Array.isArray(x.argv)||x.argv.length<2||!Number.isInteger(x.timeoutMs)||x.timeoutMs<=0||x.expectedExitCode!==0)throw new Error('ARGV_SCHEMA:'+i);"],"timeoutMs":30000,"expectedExitCode":0}
```

documentation structure：

```json
{"cwd":".","argv":["node","scripts/check-docs.mjs"],"timeoutMs":30000,"expectedExitCode":0}
```

scoped whitespace：

```json
{"cwd":".","argv":["git","diff","--check","--","docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-014-A.md","docs/items/ITEM-04-session-operation-resource/README.md","packages/sdk/src/session/public.ts","packages/sdk/src/testing/item-04.ts","packages/sdk/test/fixtures/item-04/session-public-p0-v1.json","packages/sdk/test/item-04/public-contract.test.ts"],"timeoutMs":30000,"expectedExitCode":0}
```

## 8. 失败与恢复

### 8.1 failure matrix

| failure/window | public outcome | recovery owner |
|---|---|---|
| source pins/predecessor/export drift | precondition failure；A product write0 | canonical source owner重新accept |
| Runtime not ready/module unavailable | unified capability unavailable；business calls0 | ITEM-01/02 recompose/upgrade |
| binding malformed/drift | capability unavailable/fail closed | Runtime attachment owner |
| public input invalid | source stable input error | caller fix input |
| Session mutation response loss | source inspect/replay same key | ACT-002/012-A |
| Operation dispatch/terminal unknown | reconcile-required；不auto retry | ACT-004 |
| Event append/subscription gap/overflow | source cursor/reconnect rules | ACT-005/006 |
| Resource chunk/manifest response loss | unpublished orphan或published exact manifest | ACT-007 |
| resource purge/key destroy unknown | key-first cleanup/reconcile | ACT-008 |
| directory/outer purge response loss | preview refresh/command inspect；不blind effect | ACT-012-A |
| Host intake cancel/replacement/unknown | public snapshots0或atomic set；unknown reconcile | ACT-016/ITEM-13 |
| shutdown during in-flight call | source fence outcome | source + Runtime gate |
| TestKit factory invalid | options error；all calls0 | caller fix options |
| TestKit restart | new generation；oldapi stale | ACT-010/014 testing |
| package binding absent | subpath unavailable，不能把source import当release | ITEM-01 |

### 8.2 rollback boundary

facade/TestKit fragment不写production data，所以没有自己的rollback、compensation、reconciliation ledger。已经durable的Session revision、Operation terminal、Event sequence、published manifest、destroyed key或Host intake receipt不可由A撤销。A只能原样暴露owner的inspect/retry/reconcile方法。

API mismatch的rollback只回退A四文件；不得回退accepted predecessor data/schema。014-B错误只回退B files，不能修改A baseline“修复”。

### 8.3 response-loss invariant

- facade不保存隐藏ack/checkpoint；
- caller idempotency key/expected revision原样进入source；
- response loss后只调用source accepted inspect/replay，不重新生成key；
- unavailable/stale判断本身零business side effect；
- Runtime restart取得new facade，old facade不跟随latest；
- TestKit simulated restart不作为production process evidence；
- no Provider/Tool/network/file reopen triggered by facade recovery。

## 9. 开工顺序

### 9.1 exact unlock sequence

1. accepted ACT-003/004/005/006/007/008/009/010/011/012-A/016与ITEM-13 opaque source，pin真实 exports/tests；
2. ITEM-04上收第5节P0 source types/method/error拆分，解决generic replay、raw GC fence、recovery placement；
3. ITEM-02/01接受Runtime facade binding/gate/unavailable/stale机制；
4. ITEM-04 Plan登记FX-021 producer、四文件allowlist与14 direct argv；
5. ACT-010/014接受TestKit options/capability/control/restart与honest evidence；
6. accepted本页public/testing export manifest与P0 baseline preimage；
7. 逐行关闭39 blockers并重算pins；
8. review后才改 `设计状态=ready`；
9. 所有真实前置accepted后才改 `执行状态=ready`；
10. executor只改四文件，先fixture/test，再explicit public/testing fragment；
11. 14 gates全exit0，reviewer验证18/18 mutants与zero leakage；
12. handoff ITEM-01 source-binding/API/tarball；014-B只引用P0 digest并新增P1 files。

### 9.2 Definition of Done

- [ ] 39 blockers全部accepted关闭；
- [ ] design/execution均ready且predecessors真实accepted；
- [ ] only four product allowlist files changed；
- [ ] public value exports empty；type export exact manifest无internal/foreign duplicate/P1；
- [ ] facade exact three properties，nested service identity `Object.is` source且outer frozen；
- [ ] 22 public method paths exact delegate，无wrap/cache/retry/second validation；
- [ ] capability unavailable/not-ready/shutdown/detach/stale calls全部business0；
- [ ] P0 error set/safe context/precedence exact，P1 codes absent；
- [ ] Operation typed handle与safe reattach replay boundary accepted；
- [ ] public ResultResource无GC/raw lease，Host intake无JS bytes/path；
- [ ] TestKit same production state machines，evidence fixed none/simulated/scripted；
- [ ] fixture 144 cases、18/18 mutants、literal baseline digest；
- [ ] 14 direct argv exit0，ES2024 strict TS、Rust predecessors、architecture/docs/whitespace通过；
- [ ] 014-B及所有upstream/product/package/Cargo/lock/result directories零修改；
- [ ] ITEM-01后置binding引用accepted A source/digest，未提前宣称package implemented。

### 9.3 current handoff

- `design=incomplete`；
- `execution=blocked`；
- 产品/fixture write allowlist=empty；
- current唯一下一步owner：P0 predecessor owners → ITEM-04 Contract/Plan/Behavior → ITEM-02 Runtime binding → ITEM-01 release cut；
- executor不得用barrel/stub/local mock/global registry/service injection/ambient declaration/relative deep import伪造public capability。

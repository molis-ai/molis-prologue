# WO-ITEM-01-002 技术任务书

> 这是本 Work Order 的唯一技术需求书。实现者只需读本页和第 2.2 节列出的 accepted source；不得从旧 generator、历史 17-entry 清单、相邻 WO 或聊天猜 Contract。

## leftover（002 剩余 unique：`/session` additive `SessionRecoverP0PartialV1`）

**2026-08-24 leftover 核对（002 leftover `/session` additive `SessionP0PartialV1` 已 done；冻 persist+recover sibling）：** wrapping leftover-pin handle 当 native Session ledger **过薄**（04-011 KEEP_BLOCKED）。wrapping leftover-pin 当 resume/retry/reconcile **过薄**。把 recovery 加成 SessionP0PartialV1 第四键 **过薄**。**剩余 unique 现可独立观察：** 04-014-A leftover 已验收 type-only `SessionRecoverP0PartialV1`（sessions/operations/recovery）；ITEM-01 `/session` closed projection 仍无 persist+recover sibling，clean consumer 不能 `Session.SessionRecoverP0PartialV1`。本 leftover 领取闭集 sibling type 加到现有 `session-p0.ts`。禁止 `002-B` / `04-011-A` / `014-C`。不得 value barrel。不得改 inspect 行为 / 既有七接口方法。不得把 04-011 / 04-014-A 整页标 ready。

```text
packages/sdk/src/session-p0.ts
→ type exports exact 八名（code-unit 排序）含 SessionRecoverP0PartialV1
→ SessionRecoverP0PartialV1 keys exact: sessions, operations, recovery
→ 既有七接口方法不变
→ value=[]
→ 零 import
→ 04-014-A leftover SessionRecoverP0PartialV1 assignable → 本文件 SessionRecoverP0PartialV1
→ resume / retry / reconcile / runtime.sessions exact-absent as Partial keys
```

**CTR-ITEM-01-038。** fixture `FX-ITEM-01-032`。不得占用 `FX-ITEM-01-001`～`031` 除 `FX-ITEM-01-004` BREAK-04、`FX-ITEM-01-006` `files["src/index.ts"]`、与 `FX-ITEM-01-024` / `026` / `027` / `028` / `029` / `030` / `031` type-exports-exact additive `SessionRecoverP0PartialV1`。

允许修改：与 `/session` additive SessionP0Partial leftover 同一治理 allowlist，另加 `session-recover-p0-partial-surface.test.ts` 与 `session-recover-p0-partial-surface-v1.json`。

禁止改 04-014-A leftover 产品、inspect 行为、Host crate、既有七接口方法、`/session` 以外 subpath body。不得新建 `002-B`。不得把 04-011 / 04-014-A 整页标 ready。

### leftover 验收

1. type exports 含 exact `SessionRecoverP0PartialV1`
2. value=[]
3. 既有七接口方法不变
4. 04-014-A leftover assignable → 本表面
5. Partial keys exact sessions / operations / recovery
6. inspect `{module:"session"}` 仍 CAPABILITY_UNAVAILABLE

VAL：focused `session-recover-p0-partial-surface.test.ts` + 既有 session-p0 表面测试；isolated tsc `session-p0.ts`；`ARCHITECTURE_VALID`；API `/session` additive `SessionRecoverP0PartialV1`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-002` leftover `/session` additive `SessionRecoverP0PartialV1` |
| 设计修订 | leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover `/session` additive SessionRecoverP0PartialV1：type export 八名；既有七接口方法不变；Partial keys sessions/operations/recovery；focused 7/7；entrypoint 18/18；api-report 18/18；clean-consumer 10/10；architecture 21/21；isolated tsc 0；ARCHITECTURE_VALID；inspect session 仍 CAPABILITY_UNAVAILABLE；04-011 / 04-014-A 整页仍 blocked |
| 优先级 / Milestone | `P0` / `M2` |

---

## leftover（002 剩余 unique：`/session` additive `SessionP0PartialV1`）

**2026-08-24 leftover 核对（002 leftover `/session` additive `SessionDirectoryP0ApiV1` 已 done；冻 three-key Partial sibling）：** wrapping leftover-pin handle 当 native Session ledger **过薄**（04-011 KEEP_BLOCKED）。wrapping leftover-pin 当 command / five-key / `runtime.sessions` value **过薄**。把 Recovery/Event/Directory 加成 Partial 第四键 **过薄**。**剩余 unique 现可独立观察：** 04-014-A leftover 已验收 type-only `SessionP0PartialV1`（sessions/operations/resultResources）；ITEM-01 `/session` closed projection 仍无 Partial sibling，clean consumer 不能 `Session.SessionP0PartialV1`。本 leftover 领取闭集 sibling type 加到现有 `session-p0.ts`。禁止 `002-B` / `04-011-A` / `014-C`。不得 value barrel。不得改 inspect 行为 / 既有六接口方法。不得把 04-014-A 整页标 ready。

```text
packages/sdk/src/session-p0.ts
→ type exports exact 七名（code-unit 排序）:
   EventP0ApiV1
   OperationP0ApiV1
   RecoveryStatusP0ApiV1
   ResultResourceP0ApiV1
   SessionDirectoryP0ApiV1
   SessionP0ApiV1
   SessionP0PartialV1
→ SessionP0PartialV1 keys exact: sessions, operations, resultResources
→ 既有 Session / Operation / ResultResource / Recovery / Event / Directory 方法不变
→ value=[]
→ 零 import
→ 04-014-A leftover SessionP0PartialV1 assignable → 本文件 SessionP0PartialV1
→ events / recovery / directory / runtime.sessions exact-absent as Partial keys
```

**CTR-ITEM-01-037。** fixture `FX-ITEM-01-031`。不得占用 `FX-ITEM-01-001`～`030` 除 `FX-ITEM-01-004` BREAK-04、`FX-ITEM-01-006` `files["src/index.ts"]`、与 `FX-ITEM-01-024` / `026` / `027` / `028` / `029` / `030` type-exports-exact additive `SessionP0PartialV1`。

允许修改：与 `/session` additive Directory leftover 同一治理 allowlist，另加 `session-p0-partial-surface.test.ts` 与 `session-p0-partial-surface-v1.json`。

禁止改 04-014-A leftover 产品、inspect 行为、Host crate、既有六接口方法、`/session` 以外 subpath body。不得新建 `002-B`。不得把 04-014-A 整页标 ready。

### leftover 验收

1. type exports 含 exact `SessionP0PartialV1`
2. value=[]
3. 既有六接口方法不变
4. 04-014-A leftover assignable → 本表面
5. Partial keys exact sessions / operations / resultResources
6. events / recovery / directory / runtime.sessions exact-absent as Partial keys
7. inspect `{module:"session"}` 仍 CAPABILITY_UNAVAILABLE

VAL：focused `session-p0-partial-surface.test.ts` + 既有 session-p0 表面测试 + `entrypoint-generation.test.ts` CASE-001；isolated tsc `session-p0.ts`；`ARCHITECTURE_VALID`；API `/session` additive `SessionP0PartialV1`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-002` leftover `/session` additive `SessionP0PartialV1` |
| 设计修订 | leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover `/session` additive SessionP0PartialV1：type export 七名；既有六接口方法不变；Partial keys sessions/operations/resultResources；focused 7/7；entrypoint 18/18；api-report 18/18；clean-consumer 10/10；architecture 21/21；isolated tsc 0；ARCHITECTURE_VALID；inspect session 仍 CAPABILITY_UNAVAILABLE；04-014-A 整页仍 blocked |
| 优先级 / Milestone | `P0` / `M2` |

---

## leftover（002 剩余 unique：`/session` additive `SessionDirectoryP0ApiV1`）

**2026-08-24 leftover 核对（002 leftover `/session` additive `EventP0ApiV1` 已 done；冻 Directory sibling）：** wrapping leftover-pin `markDispatched` 当 directory **过薄**。wrapping leftover-pin handle 当 native Session ledger **过薄**（04-011 KEEP_BLOCKED）。wrapping list / HMAC / purge 当 public **过薄**。**剩余 unique 现可独立观察：** 04-014-A leftover 已验收 type-only `SessionDirectoryP0ApiV1`（getDirectoryEntry）；ITEM-01 `/session` closed projection 仍无 Directory sibling，clean consumer 不能 `Session.SessionDirectoryP0ApiV1`。本 leftover 领取闭集 sibling type 加到现有 `session-p0.ts`。禁止 `002-B` / `04-011-A` / `014-C`。不得 value barrel。不得改 inspect 行为 / 既有五接口方法。

```text
packages/sdk/src/session-p0.ts
→ type exports exact 六名（code-unit 排序）:
   EventP0ApiV1
   OperationP0ApiV1
   RecoveryStatusP0ApiV1
   ResultResourceP0ApiV1
   SessionDirectoryP0ApiV1
   SessionP0ApiV1
→ SessionDirectoryP0ApiV1 methods exact: getDirectoryEntry(input: unknown): Promise<unknown>
→ 既有 Session / Operation / ResultResource / Recovery / Event 方法不变
→ value=[]
→ 零 import
→ 04-014-A leftover SessionDirectoryP0ApiV1 assignable → 本文件 SessionDirectoryP0ApiV1
→ list / listDirectory / previewPurge / purge / beginPurge / HMAC / queryDigest / markDispatched / runtime.sessions exact-absent
```

**CTR-ITEM-01-036。** fixture `FX-ITEM-01-030`。不得占用 `FX-ITEM-01-001`～`029` 除 `FX-ITEM-01-004` BREAK-04、`FX-ITEM-01-006` `files["src/index.ts"]`、与 `FX-ITEM-01-024` / `026` / `027` / `028` / `029` type-exports-exact additive `SessionDirectoryP0ApiV1`。

允许修改：与 `/session` additive Event leftover 同一治理 allowlist，另加 `session-directory-p0-surface.test.ts` 与 `session-directory-p0-surface-v1.json`。

禁止改 04-014-A leftover 产品、inspect 行为、Host crate、既有五接口方法、`/session` 以外 subpath body。不得新建 `002-B`。

### leftover 验收

1. type exports 含 exact `SessionDirectoryP0ApiV1`
2. value=[]
3. 既有五接口方法不变
4. 04-014-A leftover assignable → 本表面
5. list / purge / HMAC / queryDigest / markDispatched / runtime.sessions exact-absent
6. inspect `{module:"session"}` 仍 CAPABILITY_UNAVAILABLE

VAL：focused `session-directory-p0-surface.test.ts` + 既有 session-p0 表面测试 + `entrypoint-generation.test.ts` CASE-001；isolated tsc `session-p0.ts`；`ARCHITECTURE_VALID`；API `/session` additive `SessionDirectoryP0ApiV1`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-002` leftover `/session` additive `SessionDirectoryP0ApiV1` |
| 设计修订 | leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover `/session` additive SessionDirectoryP0ApiV1：type export 六名；既有五接口方法不变；focused 7/7；entrypoint 18/18；api-report 18/18；clean-consumer 10/10；architecture 21/21；isolated tsc 0；ARCHITECTURE_VALID；inspect session 仍 CAPABILITY_UNAVAILABLE |
| 优先级 / Milestone | `P0` / `M2` |

---

## leftover（002 剩余 unique：`/session` additive `EventP0ApiV1`）

**2026-08-24 leftover 核对（002 leftover `/session` additive `RecoveryStatusP0ApiV1` 已 done；冻 Event sibling）：** wrapping leftover-pin `journal.append` 当 public writer **过薄**。wrapping leftover-pin handle 当 native Session ledger **过薄**（04-011 KEEP_BLOCKED）。wrapping page `read` 当 App facade **过薄**（ITEM-24）。**剩余 unique 现可独立观察：** 04-014-A leftover 已验收 type-only `EventP0ApiV1`（subscribe）；ITEM-01 `/session` closed projection 仍无 Event sibling，clean consumer 不能 `Session.EventP0ApiV1`。本 leftover 领取闭集 sibling type 加到现有 `session-p0.ts`。禁止 `002-B` / `04-011-A` / `014-C`。不得 value barrel。不得改 inspect 行为 / 既有四接口方法。

```text
packages/sdk/src/session-p0.ts
→ type exports exact 五名（code-unit 排序）:
   EventP0ApiV1
   OperationP0ApiV1
   RecoveryStatusP0ApiV1
   ResultResourceP0ApiV1
   SessionP0ApiV1
→ EventP0ApiV1 methods exact: subscribe(input: unknown): unknown
→ 既有 Session / Operation / ResultResource / Recovery 方法不变
→ value=[]
→ 零 import
→ 04-014-A leftover EventP0ApiV1 assignable → 本文件 EventP0ApiV1
→ append / markDispatched / runtime.sessions exact-absent
```

**CTR-ITEM-01-035。** fixture `FX-ITEM-01-029`。不得占用 `FX-ITEM-01-001`～`028` 除 `FX-ITEM-01-004` BREAK-04、`FX-ITEM-01-006` `files["src/index.ts"]`、与 `FX-ITEM-01-024` / `026` / `027` / `028` type-exports-exact additive `EventP0ApiV1`。

允许修改：与 `/session` additive Recovery leftover 同一治理 allowlist，另加 `session-event-p0-surface.test.ts` 与 `session-event-p0-surface-v1.json`。

禁止改 04-014-A leftover 产品、inspect 行为、Host crate、既有四接口方法、`/session` 以外 subpath body。不得新建 `002-B`。

### leftover 验收

1. type exports 含 exact `EventP0ApiV1`
2. value=[]
3. 既有四接口方法不变
4. 04-014-A leftover assignable → 本表面
5. append / markDispatched / runtime.sessions exact-absent
6. inspect `{module:"session"}` 仍 CAPABILITY_UNAVAILABLE

VAL：focused `session-event-p0-surface.test.ts` + 既有 session-p0 表面测试 + `entrypoint-generation.test.ts` CASE-001；isolated tsc `session-p0.ts`；`ARCHITECTURE_VALID`；API `/session` additive `EventP0ApiV1`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-002` leftover `/session` additive `EventP0ApiV1` |
| 设计修订 | leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover `/session` additive EventP0ApiV1：type export 五名；既有四接口方法不变；focused 7/7；entrypoint 18/18；api-report 18/18；clean-consumer 10/10；architecture 21/21；isolated tsc 0；ARCHITECTURE_VALID；inspect session 仍 CAPABILITY_UNAVAILABLE |
| 优先级 / Milestone | `P0` / `M2` |

---

## leftover（002 剩余 unique：`/session` additive `RecoveryStatusP0ApiV1`）

**2026-08-24 leftover 核对（002 leftover `/session` additive `ResultResourceP0ApiV1` 已 done；冻 Recovery sibling）：** wrapping leftover-pin handle 当 native Session ledger **过薄**（04-011 KEEP_BLOCKED）。wrapping leftover-pin 当 resume/retry/reconcile/cleanup **过薄**。把 Recovery 加成 SessionP0 第四方法 **过薄**。**剩余 unique 现可独立观察：** 04-014-A leftover 已验收 type-only `RecoveryStatusP0ApiV1`（inspect）；ITEM-01 `/session` closed projection 仍无 Recovery sibling，clean consumer 不能 `Session.RecoveryStatusP0ApiV1`。本 leftover 领取闭集 sibling type 加到现有 `session-p0.ts`。禁止 `002-B` / `04-011-A` / `014-C`。不得 value barrel。不得改 inspect 行为 / SessionP0 / Operation / ResultResource 方法。

```text
packages/sdk/src/session-p0.ts
→ type exports exact 四名（code-unit 排序）:
   OperationP0ApiV1
   RecoveryStatusP0ApiV1
   ResultResourceP0ApiV1
   SessionP0ApiV1
→ RecoveryStatusP0ApiV1 methods exact: inspect
→ 既有 Session / Operation / ResultResource 方法不变
→ value=[]
→ 零 import
→ 04-014-A leftover RecoveryStatusP0ApiV1 assignable → 本文件 RecoveryStatusP0ApiV1
→ resume / retry / reconcile / cleanup / markDispatched / runtime.sessions exact-absent
```

**CTR-ITEM-01-034。** fixture `FX-ITEM-01-028`。不得占用 `FX-ITEM-01-001`～`027` 除 `FX-ITEM-01-004` BREAK-04、`FX-ITEM-01-006` `files["src/index.ts"]`、与 `FX-ITEM-01-024` / `026` / `027` type-exports-exact additive `RecoveryStatusP0ApiV1`。

允许修改：与 `/session` additive ResultResource leftover 同一治理 allowlist，另加 `session-recovery-status-p0-surface.test.ts` 与 `session-recovery-status-p0-surface-v1.json`。

禁止改 04-014-A leftover 产品、inspect 行为、Host crate、既有三接口方法、`/session` 以外 subpath body。不得新建 `002-B`。

### leftover 验收

1. type exports 含 exact `RecoveryStatusP0ApiV1`
2. value=[]
3. SessionP0 / Operation / ResultResource 方法不变
4. 04-014-A leftover assignable → 本表面
5. resume / retry / reconcile / cleanup / runtime.sessions exact-absent
6. inspect `{module:"session"}` 仍 CAPABILITY_UNAVAILABLE

VAL：focused `session-recovery-status-p0-surface.test.ts` + `session-p0-surface.test.ts` + `session-operation-p0-surface.test.ts` + `session-result-resource-p0-surface.test.ts` + `entrypoint-generation.test.ts` CASE-001；isolated tsc `session-p0.ts`；`ARCHITECTURE_VALID`；API `/session` additive `RecoveryStatusP0ApiV1`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-002` leftover `/session` additive `RecoveryStatusP0ApiV1` |
| 设计修订 | leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover `/session` additive RecoveryStatusP0ApiV1：type export 四名；既有三接口方法不变；focused 7/7；entrypoint 18/18；api-report 18/18；clean-consumer 10/10；architecture 21/21；isolated tsc 0；ARCHITECTURE_VALID；inspect session 仍 CAPABILITY_UNAVAILABLE |
| 优先级 / Milestone | `P0` / `M2` |

---

## leftover（002 剩余 unique：`/session` additive `ResultResourceP0ApiV1`）

**2026-08-24 leftover 核对（002 leftover `/session` additive `OperationP0ApiV1` 已 done；冻 ResultResource sibling）：** wrapping leftover-pin handle 当 native Session ledger **过薄**（04-011 KEEP_BLOCKED）。wrapping leftover-pin 当 GC / `leaseFence` / list / regenerate **过薄**。把 Resource 加成 SessionP0 第四方法 **过薄**。**剩余 unique 现可独立观察：** 04-014-A leftover 已验收 type-only `ResultResourceP0ApiV1`（create/get/read）；ITEM-01 `/session` closed projection 仍只导出 Session + Operation，clean consumer 不能 `Session.ResultResourceP0ApiV1`。本 leftover 领取闭集 sibling type 加到现有 `session-p0.ts`。禁止 `002-B` / `04-011-A` / `014-C`。不得 value barrel。不得改 inspect / SessionP0 三方法 / Operation 三方法。

```text
packages/sdk/src/session-p0.ts
→ type exports exact 三名（code-unit 排序）:
   OperationP0ApiV1
   ResultResourceP0ApiV1
   SessionP0ApiV1
→ ResultResourceP0ApiV1 methods exact: create / get / read
→ SessionP0ApiV1 methods exact 仍 create / get / setArchiveState
→ OperationP0ApiV1 methods exact 仍 prepare / get / cancel
→ value=[]
→ 零 import
→ 04-014-A leftover ResultResourceP0ApiV1 assignable → 本文件 ResultResourceP0ApiV1
→ list / regenerate / runGc / leaseFence / runtime.sessions exact-absent
```

**CTR-ITEM-01-033。** fixture `FX-ITEM-01-027`。不得占用 `FX-ITEM-01-001`～`026` 除 `FX-ITEM-01-004` BREAK-04、`FX-ITEM-01-006` `files["src/index.ts"]`、与 `FX-ITEM-01-024` / `026` type-exports-exact additive `ResultResourceP0ApiV1`。

允许修改：与 `/session` additive Operation leftover 同一治理 allowlist，另加 `session-result-resource-p0-surface.test.ts` 与 `session-result-resource-p0-surface-v1.json`。

禁止改 04-014-A leftover 产品、inspect、Host crate、SessionP0/Operation 方法、`/session` 以外 subpath body。不得新建 `002-B`。

### leftover 验收

1. type exports 含 exact `ResultResourceP0ApiV1`
2. value=[]
3. SessionP0 / Operation 方法不变
4. 04-014-A leftover assignable → 本表面
5. list / regenerate / runGc / leaseFence / runtime.sessions exact-absent
6. inspect `{module:"session"}` 仍 CAPABILITY_UNAVAILABLE

VAL：focused `session-result-resource-p0-surface.test.ts` + `session-p0-surface.test.ts` + `session-operation-p0-surface.test.ts` + `entrypoint-generation.test.ts` CASE-001；isolated tsc `session-p0.ts`；`ARCHITECTURE_VALID`；API `/session` additive `ResultResourceP0ApiV1`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-002` leftover `/session` additive `ResultResourceP0ApiV1` |
| 设计修订 | leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover `/session` additive ResultResourceP0ApiV1：type export 三名；SessionP0/Operation 方法不变；focused 7/7；entrypoint 18/18；api-report 18/18；clean-consumer 10/10；architecture 21/21；isolated tsc 0；ARCHITECTURE_VALID；inspect session 仍 CAPABILITY_UNAVAILABLE |
| 优先级 / Milestone | `P0` / `M2` |

---

## leftover（002 剩余 unique：`/session` additive `OperationP0ApiV1`）

**2026-08-24 leftover 核对（002 leftover `/model` additive `ModelResolutionP0ApiV1` 已 done；冻 `/session` 闭集 additive 类型）：** wrapping leftover-pin handle / AtomicStore 当 native Session ledger **过薄**（04-011 KEEP_BLOCKED）。wrapping leftover-pin 当 command / typed `T` / `runtime.sessions` **过薄**。把 Operation 加成 SessionP0 第四方法 **过薄**。**剩余 unique 现可独立观察：** 04-014-A leftover 已验收 type-only `OperationP0ApiV1`（prepare/get/cancel）；ITEM-01 `/session` closed projection 仍只导出 `SessionP0ApiV1`，clean consumer 不能 `Session.OperationP0ApiV1`。本 leftover 领取闭集 sibling type 加到现有 `session-p0.ts`。禁止 `002-B` / `04-011-A` / `014-C`。不得 value barrel。不得改 inspect / SessionP0 三方法。

```text
packages/sdk/src/session-p0.ts
→ type exports exact 两名（code-unit 排序）:
   OperationP0ApiV1
   SessionP0ApiV1
→ OperationP0ApiV1 methods exact: prepare(input: unknown): Promise<unknown>; get(ref: unknown): Promise<unknown>; cancel(input: unknown): Promise<unknown>
→ SessionP0ApiV1 methods exact 仍 create / get / setArchiveState
→ value=[]
→ 零 import
→ 04-014-A leftover OperationP0ApiV1 assignable → 本文件 OperationP0ApiV1
→ list / replay / retry / markDispatched / runtime.sessions exact-absent
```

- 不 wrapping leftover-pin 为 value / SessionP0 第四方法 / factory / `runtime.sessions` / native ledger。
- current registry `session` 行仍 unavailable；`inspectAssembledModuleV1({module:"session"})` 仍 `CAPABILITY_UNAVAILABLE`。
- 禁止改 Host / capability-presets getter / 04-014-A leftover 产品文件。
- 禁止 `002-B`。数字字面不得下划线。

**CTR-ITEM-01-032。** fixture `FX-ITEM-01-026`。不得占用 `FX-ITEM-01-001`～`025` 除 `FX-ITEM-01-004` BREAK-04 expected.changes / fixtureDigest、`FX-ITEM-01-006` `files["src/index.ts"]`、与 `FX-ITEM-01-024` type-exports-exact typeNames additive `OperationP0ApiV1`。

允许修改：

```text
packages/sdk/src/session-p0.ts
packages/sdk/test/governance/session-p0-surface.test.ts
packages/sdk/test/fixtures/item-01/session-p0-surface-v1.json
packages/sdk/test/governance/session-operation-p0-surface.test.ts
packages/sdk/test/fixtures/item-01/session-operation-p0-surface-v1.json
scripts/generate-entrypoints.mjs
scripts/generate-api-report.mjs
scripts/check-architecture.mjs
scripts/build-sdk-rc.mjs
packages/sdk/test/governance/entrypoint-generation.test.ts
packages/sdk/test/governance/api-report.test.ts
packages/sdk/test/governance/architecture.test.ts
packages/sdk/test/governance/reproducible-build.test.ts
scripts/test-clean-consumer.mjs
packages/sdk/test/governance/clean-consumer.test.ts
api-report/@prologue-sdk.api.md
examples/clean-consumer/src/index.ts
packages/sdk/test/fixtures/item-01/clean-consumer-v1.bundle.json
packages/sdk/test/fixtures/item-01/api-breaking-v2.bundle.json
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-002.md
docs/items/ITEM-01-repository-governance/contract.md
docs/items/ITEM-01-repository-governance/behavior.md
docs/items/ITEM-01-repository-governance/README.md
```

禁止改 04-014-A leftover 产品、inspect 行为、Host crate、SessionP0 三方法、`/session` 以外 subpath body。不得新建 `002-B`。整页 002 字母 v4 与 inspect / `/function` / `/model` leftover 仍 `ready/done`。

### leftover 验收

`session-operation-p0-surface-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-01-026",contractVersion:1,cases:[...]}`。至少：

1. type exports 含 exact `OperationP0ApiV1`
2. value=[]
3. SessionP0 methods 仍 exact create / get / setArchiveState
4. 04-014-A leftover assignable → 本表面 `OperationP0ApiV1`
5. extra list / replay / retry / markDispatched / runtime.sessions exact-absent
6. plan `/session` implemented；inspect `{module:"session"}` 仍 CAPABILITY_UNAVAILABLE

VAL：focused `session-operation-p0-surface.test.ts` + `session-p0-surface.test.ts` + `entrypoint-generation.test.ts` CASE-001；isolated tsc 本 allowlist；`ARCHITECTURE_VALID`；API `/session` additive `OperationP0ApiV1`。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-002` leftover `/session` additive `OperationP0ApiV1` |
| 设计修订 | leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover `/session` additive OperationP0ApiV1：type export 两名；SessionP0 三方法不变；focused 7/7 + 7/7；entrypoint 18/18；api-report 18/18；clean-consumer 10/10；architecture 21/21；reproducible-build 14/14；isolated tsc 0；ARCHITECTURE_VALID；inspect session 仍 CAPABILITY_UNAVAILABLE |
| 优先级 / Milestone | `P0` / `M2` |
| 迁移分类 | `借鉴` `/model` additive Resolution；`全新实现` `/session` Operation sibling。vendor copy=`0` |

---

## leftover（002 剩余 unique：`/model` additive `ModelResolutionP0ApiV1`）

**2026-08-24 leftover 核对（002 leftover `/session` type source-binding 已 done；冻 `/model` 闭集 additive 类型）：** wrapping leftover-pin Host execute / 05-012 command / 04-011 native ledger **过薄**。把 `resolution` 加成 `ModelRuntimeP0PartialV1` 第四键 **过薄**（五键 `ModelRuntimeApi` / availability / budget **诚实 out of scope**）。**剩余 unique 现可独立观察：** 03-019 leftover 已验收 type-only `ModelResolutionP0ApiV1`（`resolve` only）；ITEM-01 `/model` closed projection 仍只导出 Partial 三键 sibling types，clean consumer 不能 `Model.ModelResolutionP0ApiV1`。本 leftover 领取闭集 sibling type 加到现有 `model-p0.ts`。禁止 `002-B` / `019-A`。不得 value barrel。不得改 inspect / Partial keys。

```text
packages/sdk/src/model-p0.ts
→ type exports exact 五名（code-unit 排序）:
   CredentialP0ApiV1
   ModelCallP0ApiV1
   ModelCatalogP0ApiV1
   ModelResolutionP0ApiV1
   ModelRuntimeP0PartialV1
→ ModelResolutionP0ApiV1 methods exact: resolve(input: unknown): Promise<unknown>
→ value=[]
→ 零 import
→ ModelRuntimeP0PartialV1 keys exact 仍 credentials / models / modelCalls
→ 03-019 leftover ModelResolutionP0ApiV1 assignable → 本文件 ModelResolutionP0ApiV1
→ prepareUse / modelAvailability / modelUsageBudgets / runtime.models exact-absent
```

- 不 wrapping leftover-pin 为 value / 第四 Partial 键 / factory / `runtime.models`。
- current registry `model` 行仍 unavailable；`inspectAssembledModuleV1({module:"model"})` 仍 `CAPABILITY_UNAVAILABLE`。
- 禁止改 Host / capability-presets getter / 03-019 leftover 产品文件。
- 禁止 `002-B`。数字字面不得下划线。

**CTR-ITEM-01-031。** fixture `FX-ITEM-01-025`。不得占用 `FX-ITEM-01-001`～`024` 除 `FX-ITEM-01-004` BREAK-04 expected.changes / fixtureDigest、`FX-ITEM-01-006` `files["src/index.ts"]`、与 `FX-ITEM-01-022` type-exports-exact typeNames additive `ModelResolutionP0ApiV1`。

允许修改：

```text
packages/sdk/src/model-p0.ts
packages/sdk/test/governance/model-p0-surface.test.ts
packages/sdk/test/fixtures/item-01/model-p0-surface-v1.json
packages/sdk/test/governance/model-resolution-p0-surface.test.ts
packages/sdk/test/fixtures/item-01/model-resolution-p0-surface-v1.json
scripts/generate-entrypoints.mjs
scripts/generate-api-report.mjs
scripts/check-architecture.mjs
scripts/build-sdk-rc.mjs
packages/sdk/test/governance/entrypoint-generation.test.ts
packages/sdk/test/governance/api-report.test.ts
packages/sdk/test/governance/architecture.test.ts
packages/sdk/test/governance/reproducible-build.test.ts
scripts/test-clean-consumer.mjs
packages/sdk/test/governance/clean-consumer.test.ts
api-report/@prologue-sdk.api.md
examples/clean-consumer/src/index.ts
packages/sdk/test/fixtures/item-01/clean-consumer-v1.bundle.json
packages/sdk/test/fixtures/item-01/api-breaking-v2.bundle.json
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-002.md
docs/items/ITEM-01-repository-governance/contract.md
docs/items/ITEM-01-repository-governance/behavior.md
docs/items/ITEM-01-repository-governance/README.md
```

禁止改 03-019 leftover 产品、inspect 行为、Host crate、Partial 三键、`/model` 以外 subpath body。不得新建 `002-B`。整页 002 字母 v4 与 inspect / `/function` / `/session` leftover 仍 `ready/done`。

### leftover 验收

`model-resolution-p0-surface-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-01-025",contractVersion:1,cases:[...]}`。至少：

1. type exports 含 exact `ModelResolutionP0ApiV1`
2. value=[]
3. Partial keys 仍 exact credentials / models / modelCalls
4. 03-019 leftover assignable → 本表面 `ModelResolutionP0ApiV1`
5. extra prepareUse / availability / budget / runtime.models exact-absent
6. plan `/model` implemented；inspect `{module:"model"}` 仍 CAPABILITY_UNAVAILABLE

VAL：focused `model-resolution-p0-surface.test.ts` + `model-p0-surface.test.ts` + `entrypoint-generation.test.ts` CASE-001；isolated tsc 本 allowlist；`ARCHITECTURE_VALID`；API `/model` additive `ModelResolutionP0ApiV1`。

---

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-002` leftover `/model` additive `ModelResolutionP0ApiV1` |
| 设计修订 | `4` + leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover `/model` additive `ModelResolutionP0ApiV1` 已由 `4ddc3aca` 交付；type export 五名、Partial 三键不变；focused 7/7，本轮三份表面合计 21/21；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `governance` / `M2` + model resolution P0 type |
| 迁移分类 | `全新实现`；不复制 Adeptify 源码；vendor copy=`0` |

---

## leftover（002 剩余 unique：`@prologue/sdk/session` type-only source-binding）

**2026-08-23 leftover 核对（002 leftover `/function` type source-binding 已 done；冻 `/session` 类型 source-binding）：** wrapping leftover-pin AtomicStore reopen / native ledger / `projectModule` 当 `@prologue/sdk/session` **过薄**。空 `export {}` 标 implemented **过薄**。directory/list/purge/P1 `update` / factory / `runtime.sessions` **诚实 out of scope**。**剩余 unique 现可独立观察：** 04-014-A leftover 已验收 type-only `SessionP0ApiV1` 三方法；ITEM-01 generator 仍只绑 package-info + function-p0 + model-p0，`/session` 仍 `export {}` / unavailable。本 leftover 领取闭集 type-only source-binding。禁止 `002-B`。不得 value barrel。不得改 inspect / registry getter。

```text
packages/sdk/src/session-p0.ts
→ type exports exact: SessionP0ApiV1
→ value=[]
→ 零 import
→ 04-014-A leftover SessionP0ApiV1 assignable → 本文件 SessionP0ApiV1
→ createSessionApplicationService / projectModule / inspectAssembledModuleV1 / runtime.sessions exact-absent

createEntrypointPlan sourceBindings length=4
→ @prologue/sdk ITEM-01 packages/sdk/src/package-info.ts
→ @prologue/sdk/function ITEM-05 packages/sdk/src/function-p0.ts
→ @prologue/sdk/model ITEM-03 packages/sdk/src/model-p0.ts
→ @prologue/sdk/session ITEM-04 packages/sdk/src/session-p0.ts
→ /session state=implemented reasonCode=null
→ generated payload exact: export * from "./session-p0.js";
→ generatedBodyKind=session-p0-types-reexport-v1
```

- 不 wrapping leftover-pin 为 value。不发明 facade / factory / native ledger。
- current registry `session` 行仍 unavailable；`inspectAssembledModuleV1({module:"session"})` 仍 `CAPABILITY_UNAVAILABLE`。
- 禁止改 Host / capability-presets getter / 04-014-A leftover 产品文件。
- 禁止 `002-B`。数字字面不得下划线。

**CTR-ITEM-01-030。** fixture `FX-ITEM-01-024`。不得占用 `FX-ITEM-01-001`～`023` 除 `FX-ITEM-01-004` BREAK-04 expected.changes / fixtureDigest 与 `FX-ITEM-01-006` `files["src/index.ts"]` + `/session` plannedState。

允许修改：

```text
packages/sdk/src/session-p0.ts
packages/sdk/test/governance/session-p0-surface.test.ts
packages/sdk/test/fixtures/item-01/session-p0-surface-v1.json
scripts/generate-entrypoints.mjs
scripts/generate-api-report.mjs
scripts/check-architecture.mjs
scripts/build-sdk-rc.mjs
packages/sdk/test/governance/entrypoint-generation.test.ts
packages/sdk/test/governance/api-report.test.ts
packages/sdk/test/governance/architecture.test.ts
packages/sdk/test/governance/reproducible-build.test.ts
scripts/test-clean-consumer.mjs
packages/sdk/test/governance/clean-consumer.test.ts
api-report/@prologue-sdk.api.md
examples/clean-consumer/src/index.ts
packages/sdk/test/fixtures/item-01/clean-consumer-v1.bundle.json
packages/sdk/test/fixtures/item-01/api-breaking-v2.bundle.json
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-002.md
docs/items/ITEM-01-repository-governance/contract.md
docs/items/ITEM-01-repository-governance/behavior.md
docs/items/ITEM-01-repository-governance/README.md
```

禁止改 04-014-A leftover 产品、inspect 行为、Host crate、`/session` 以外 subpath body。不得新建 `002-B`。整页 002 字母 v4 与 inspect / `/model` / `/function` leftover 仍 `ready/done`。

### leftover 验收

`session-p0-surface-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-01-024",contractVersion:1,cases:[...]}`。至少：

1. type exports exact `SessionP0ApiV1`
2. value=[]
3. methods exact create / get / setArchiveState
4. 04-014-A leftover assignable → 本表面
5. extra list/update/beginPurge/runtime.sessions exact-absent
6. plan `/session` implemented；root inspect 仍 CAPABILITY_UNAVAILABLE

VAL：focused `session-p0-surface.test.ts` + `entrypoint-generation.test.ts` CASE-001；isolated tsc 本 allowlist；`ARCHITECTURE_VALID`；API `/session` implemented additive。

---

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-002` leftover `@prologue/sdk/session` type-only source-binding |
| 设计修订 | `4` + leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover `@prologue/sdk/session` type-only source-binding 已由 `dd727913` 交付；type export 与 create/get/setArchiveState 闭集不变；focused 7/7，本轮三份表面合计 21/21；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `governance` / `M2` + session P0 type source-binding |
| 迁移分类 | `全新实现`；不复制 Adeptify 源码；vendor copy=`0` |

---

## leftover（002 剩余 unique：`@prologue/sdk/function` type-only source-binding）

**2026-08-23 leftover 核对（002 leftover `/model` type source-binding 已 done；冻 `/function` 类型 source-binding）：** wrapping leftover-pin PIPE / Host execute / command 当 `@prologue/sdk/function` **过薄**。空 `export {}` 标 implemented **过薄**。typed `T` / replay / retry / factory / `runtime.functions` **诚实 out of scope**。**剩余 unique 现可独立观察：** 05-012 leftover 已验收 type-only `ProductFunctionP0PartialV1` 两键；ITEM-01 generator 仍只绑 package-info + model-p0，`/function` 仍 `export {}` / unavailable。本 leftover 领取闭集 type-only source-binding。禁止 `002-B`。不得 value barrel。不得改 inspect / registry getter。

```text
packages/sdk/src/function-p0.ts
→ type exports exact: ProductFunctionPrepareP0ApiV1, ProductFunctionRunP0ApiV1, ProductFunctionP0PartialV1
→ value=[]
→ 零 import
→ 05-012 leftover ProductFunctionP0PartialV1 assignable → 本文件 ProductFunctionP0PartialV1
→ createProductFunctionRun / projectModule / inspectAssembledModuleV1 / runtime.functions exact-absent

createEntrypointPlan sourceBindings length=3
→ @prologue/sdk ITEM-01 packages/sdk/src/package-info.ts
→ @prologue/sdk/function ITEM-05 packages/sdk/src/function-p0.ts
→ @prologue/sdk/model ITEM-03 packages/sdk/src/model-p0.ts
→ /function state=implemented reasonCode=null
→ generated payload exact: export * from "./function-p0.js";
→ generatedBodyKind=function-p0-types-reexport-v1
```

- 不 wrapping leftover-pin 为 value。不发明 facade / factory / command。
- current registry `function` 行仍 unavailable；`inspectAssembledModuleV1({module:"function"})` 仍 `CAPABILITY_UNAVAILABLE`。
- 禁止改 Host / capability-presets getter / 05-012 leftover 产品文件。
- 禁止 `002-B`。数字字面不得下划线。

**CTR-ITEM-01-029。** fixture `FX-ITEM-01-023`。不得占用 `FX-ITEM-01-001`～`022` 除 `FX-ITEM-01-004` BREAK-04 expected.changes / fixtureDigest 与 `FX-ITEM-01-006` `files["src/index.ts"]` + `/function` plannedState。

允许修改：

```text
packages/sdk/src/function-p0.ts
packages/sdk/test/governance/function-p0-surface.test.ts
packages/sdk/test/fixtures/item-01/function-p0-surface-v1.json
scripts/generate-entrypoints.mjs
scripts/generate-api-report.mjs
scripts/check-architecture.mjs
scripts/build-sdk-rc.mjs
packages/sdk/test/governance/entrypoint-generation.test.ts
packages/sdk/test/governance/api-report.test.ts
packages/sdk/test/governance/architecture.test.ts
packages/sdk/test/governance/reproducible-build.test.ts
scripts/test-clean-consumer.mjs
packages/sdk/test/governance/clean-consumer.test.ts
api-report/@prologue-sdk.api.md
examples/clean-consumer/src/index.ts
packages/sdk/test/fixtures/item-01/clean-consumer-v1.bundle.json
packages/sdk/test/fixtures/item-01/api-breaking-v2.bundle.json
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-002.md
docs/items/ITEM-01-repository-governance/contract.md
docs/items/ITEM-01-repository-governance/behavior.md
docs/items/ITEM-01-repository-governance/README.md
```

禁止改 05-012 leftover 产品、inspect 行为、Host crate、`/function` 以外 subpath body。不得新建 `002-B`。整页 002 字母 v4 与 inspect / `/model` leftover 仍 `ready/done`。

### leftover 验收

`function-p0-surface-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-01-023",contractVersion:1,cases:[...]}`。至少：

1. type exports exact 三名
2. value=[]
3. keys exact prepare / run
4. 05-012 leftover assignable → 本表面
5. extra replay/retry/commands/typed T exact-absent
6. plan `/function` implemented；root inspect 仍 CAPABILITY_UNAVAILABLE

VAL：focused `function-p0-surface.test.ts` + `entrypoint-generation.test.ts` CASE-001；isolated tsc 本 allowlist；`ARCHITECTURE_VALID`；API `/function` implemented additive。

---

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-002` leftover `@prologue/sdk/function` type-only source-binding |
| 设计修订 | `4` + leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover `@prologue/sdk/function` type-only source-binding 已由 `ab5e1a3b` 交付；三 type export 与 prepare/run 两键闭集不变；focused 7/7，本轮三份表面合计 21/21；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `governance` / `M2` + function P0 type source-binding |
| 迁移分类 | `全新实现`；不复制 Adeptify 源码；vendor copy=`0` |

---

## leftover（002 剩余 unique：`@prologue/sdk/model` type-only source-binding）

**2026-08-23 leftover 核对（002 leftover inspectAssembledModuleV1 已 done；冻 `/model` 类型 source-binding）：** wrapping leftover-pin inspect / `projectModule` 当 `@prologue/sdk/model` **过薄**。空 `export {}` 标 implemented **过薄**。五键 `ModelRuntimeApi` / availability / budget / factory / `runtime.models` **诚实 out of scope**。**剩余 unique 现可独立观察：** 03-019 leftover 已验收 type-only `ModelRuntimeP0PartialV1` 三键；ITEM-01 generator 仍只绑 package-info，`/model` 仍 `export {}` / unavailable。本 leftover 领取闭集 type-only source-binding。禁止 `002-B`。不得 value barrel。不得改 inspect / registry getter。

```text
packages/sdk/src/model-p0.ts
→ type exports exact: CredentialP0ApiV1, ModelCatalogP0ApiV1, ModelCallP0ApiV1, ModelRuntimeP0PartialV1
→ value=[]
→ 零 import
→ 03-019 leftover ModelRuntimeP0PartialV1 assignable → 本文件 ModelRuntimeP0PartialV1
→ createRuntime / projectModule / inspectAssembledModuleV1 / runtime.models exact-absent

createEntrypointPlan sourceBindings length=2
→ @prologue/sdk ITEM-01 packages/sdk/src/package-info.ts
→ @prologue/sdk/model ITEM-03 packages/sdk/src/model-p0.ts
→ /model state=implemented reasonCode=null
→ generated payload exact: export * from "./model-p0.js";
→ generatedBodyKind=model-p0-types-reexport-v1
```

- 不 wrapping leftover-pin 为 value。不发明 facade / factory。
- current registry `model` 行仍 unavailable；`inspectAssembledModuleV1({module:"model"})` 仍 `CAPABILITY_UNAVAILABLE`。
- 禁止改 Host / capability-presets getter / 03-019 leftover 产品文件。
- 禁止 `002-B`。数字字面不得下划线。

**CTR-ITEM-01-028。** fixture `FX-ITEM-01-022`。不得占用 `FX-ITEM-01-001`～`021` 除 `FX-ITEM-01-004` BREAK-04 expected.changes / fixtureDigest 与 `FX-ITEM-01-006` `files["src/index.ts"]` + `/model` plannedState。

允许修改：

```text
packages/sdk/src/model-p0.ts
packages/sdk/test/governance/model-p0-surface.test.ts
packages/sdk/test/fixtures/item-01/model-p0-surface-v1.json
scripts/generate-entrypoints.mjs
scripts/generate-api-report.mjs
scripts/check-architecture.mjs
scripts/build-sdk-rc.mjs
packages/sdk/test/governance/entrypoint-generation.test.ts
packages/sdk/test/governance/api-report.test.ts
packages/sdk/test/governance/architecture.test.ts
packages/sdk/test/governance/reproducible-build.test.ts
scripts/test-clean-consumer.mjs
packages/sdk/test/governance/clean-consumer.test.ts
api-report/@prologue-sdk.api.md
examples/clean-consumer/src/index.ts
packages/sdk/test/fixtures/item-01/clean-consumer-v1.bundle.json
packages/sdk/test/fixtures/item-01/api-breaking-v2.bundle.json
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-002.md
docs/items/ITEM-01-repository-governance/contract.md
docs/items/ITEM-01-repository-governance/behavior.md
docs/items/ITEM-01-repository-governance/README.md
```

禁止改 03-019 leftover 产品、inspect 行为、Host crate、`/model` 以外 subpath body。不得新建 `002-B`。整页 002 字母 v4 与 inspect leftover 仍 `ready/done`。

### leftover 验收

`model-p0-surface-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-01-022",contractVersion:1,cases:[...]}`。至少：

1. type exports exact 四名
2. value=[]
3. keys exact credentials / models / modelCalls
4. 03-019 leftover assignable → 本表面
5. extra availability/budget/projectModule/createRuntime exact-absent
6. plan `/model` implemented；root inspect 仍 CAPABILITY_UNAVAILABLE

VAL：focused `model-p0-surface.test.ts` + `entrypoint-generation.test.ts` CASE-001；isolated tsc 本 allowlist；`ARCHITECTURE_VALID`；API `/model` implemented additive。

---

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-002` leftover `@prologue/sdk/model` type-only source-binding |
| 设计修订 | `4` + leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `governance` / `M2` + model P0 type source-binding |
| 迁移分类 | `全新实现`；不复制 Adeptify 源码；vendor copy=`0` |

---

## leftover（002 剩余 unique：root `inspectAssembledModuleV1`）

**2026-08-23 leftover 核对（03-019 leftover `ModelRuntimeP0PartialV1` 之后；冻 root inspect）：** wrapping leftover-pin `projectModule` / `getCurrentRuntimeModuleRegistrySnapshot` 当 `@prologue/sdk/model` **过薄**。激活 `/model` 空 barrel、五键 `ModelRuntimeApi`、availability/budget **诚实 out of scope**。03-019 leftover 禁止把 `ModelRuntimeP0PartialV1` 送进 package/API Report。**剩余 unique 现可独立观察：** 已验收 15-row all-unavailable current registry，root `@prologue/sdk` 已 implemented，但 clean consumer 只能 `void` 两个 identity 常量。本 leftover 领取闭集 `inspectAssembledModuleV1`。禁止 `002-B`。不得 `runtime.models`。不得 factory。

```text
inspectAssembledModuleV1({ schemaVersion:1, module })
→ 只存在 packages/sdk/src/package-info.ts（generator 唯一 sourceBinding）
→ 闭集 15 字面 ∩ current registry module 序
→ 合法 module → {status:"ok", value:{schemaVersion:1, module, status:"unavailable", code:"CAPABILITY_UNAVAILABLE"}}
→ extra origin/path/fetch/Date / 未知 module / schemaVersion≠1 / accessor / 非对象
   → {status:"error", code:"CAPABILITY_MODULE_UNKNOWN"}；Host call=0
→ 零 import；不 re-export getter / projectModule / composition
```

- `module` 必须是 current 15 字面之一。
- 不发明 `facadeBound`（那是 02-007 leftover `projectModule` unique）。
- implemented descriptor **诚实 out of scope**（current getter 无此行）；出现则 fail-closed `CAPABILITY_MODULE_UNKNOWN`。
- 禁止把 `ModelRuntimeP0PartialV1` 绑成 public barrel。
- 禁止改 Host command / ACL。禁止 `002-B`。
- 011 四个 composition seam 仍不得 root re-export。

**CTR-ITEM-01-027。** fixture `FX-ITEM-01-021`。不得占用 `FX-ITEM-01-001`～`003` / `005` / `007`～`020`。`FX-ITEM-01-006` 只许改 `files["src/index.ts"]` 调用 inspect，不得改 21-row execution matrix。`FX-ITEM-01-004` 只许改 BREAK-04 因 root member 增加而派生的 expected.changes 与 fixtureDigest。

允许修改：

```text
packages/sdk/src/package-info.ts
packages/sdk/test/governance/assembled-module-inspect.test.ts
packages/sdk/test/fixtures/item-01/assembled-module-inspect-v1.json
packages/sdk/test/fixtures/item-01/api-breaking-v2.bundle.json
scripts/generate-entrypoints.mjs
scripts/generate-api-report.mjs
packages/sdk/test/governance/entrypoint-generation.test.ts
packages/sdk/test/governance/api-report.test.ts
packages/sdk/test/governance/architecture.test.ts
api-report/@prologue-sdk.api.md
examples/clean-consumer/src/index.ts
packages/sdk/test/fixtures/item-01/clean-consumer-v1.bundle.json
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-002.md
docs/items/ITEM-01-repository-governance/contract.md
docs/items/ITEM-01-repository-governance/behavior.md
docs/items/ITEM-01-repository-governance/README.md
```

禁止改 capability-presets current getter、create-runtime、Host crate、`/model` entrypoint body、03-019 / 05-012 / 01-012 整页。不得新建 `002-B`。数字字面不得下划线。整页 002 字母 v4 仍 `ready/done`；本 leftover 另验收。

### leftover 验收

`assembled-module-inspect-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-01-021",contractVersion:1,cases:[...]}`。至少：

1. `{schemaVersion:1, module:"model"}` → `status:"ok"`、`code:"CAPABILITY_UNAVAILABLE"`；Host=0
2. extra `origin` → `CAPABILITY_MODULE_UNKNOWN`
3. `module:"not-a-module"` → `CAPABILITY_MODULE_UNKNOWN`
4. 非对象根 → `CAPABILITY_MODULE_UNKNOWN`
5. current 15 行均 `unavailable` / `CAPABILITY_UNAVAILABLE`
6. package-info 零 import；current getter 15 字面与 inspect 闭集同序

VAL：focused `assembled-module-inspect.test.ts` + `entrypoint-generation.test.ts` CASE-001 pins；isolated tsc 本 allowlist；`ARCHITECTURE_VALID`；API baseline additive `inspectAssembledModuleV1`。

---

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-002` leftover `inspectAssembledModuleV1` |
| 设计修订 | `4` + leftover remaining unique |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover inspectAssembledModuleV1：`module:"model"` → unavailable/`CAPABILITY_UNAVAILABLE`；15 行同；extra/unknown/`-0` → `CAPABILITY_MODULE_UNKNOWN`；focused inspect 9/9 + entrypoint 18/18 + api-report 18/18 + architecture 21/21；isolated tsc 0；ARCHITECTURE_VALID；API baseline additive；无 `002-B` |
| 优先级 / Milestone | `governance` / `M1` + public inspect leftover |
| 迁移分类 | `全新实现`；不复制 Adeptify 源码；vendor copy=`0` |

---

> 这是本 Work Order 的唯一技术需求书。实现者只需读本页和第 2.2 节列出的 accepted source；不得从旧 generator、历史 17-entry 清单、相邻 WO 或聊天猜 Contract。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-002` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 已完成前置 | `WO-ITEM-01-001` 已通过 Terra 实现、自测与 Sol 独立复审，状态为 `done` |
| 优先级 / Milestone | `governance` / `M1` |
| Work Order revision | `4` |
| Design anchor | `entrypoint-generation-v4` |

## 1. 功能与目标

交付 `@prologue/sdk` 的首个可信 package entrypoint 基线：安装者看到 exact 21-entry ESM/types 边界；Node/browser consumer 不会被迫安装 Tauri；Tauri consumer 可明确安装 exact peer；下游 build/API/integrity gate 拿到同一份可复算的 source-binding/generation plan，而不是把“可解析空模块”当成已实现能力。

本 cut 的 capability truth 恰好是：

- `@prologue/sdk` root 绑定 `packages/sdk/src/package-info.ts`，`state=implemented`；
- 其余 20 个 public subpath 都有 package resolution/types target，但 `state=unavailable`、`reasonCode=ENTRYPOINT_SOURCE_UNAVAILABLE`；
- 只有 accepted source-binding cut 才能改变 state；目录、文件名、`export {}` 或 import success 均不是 capability evidence。

**本次产出：** exact package manifest、root metadata source、import-safe planner + explicit external emitter、focused contract test。每个 generated source 的首行都带同一个由 normalized plan semantics 派生的安全 ASCII `generationIdentityDigest` header，因而 direct crash 后的新进程只靠 21 个 target bytes 就能区分 same-plan no-op 与 different-plan conflict。v4 另外冻结 caller-owned scratch 的合作 threat model、Proxy/revoked trap 统一错误、existing target exact-size-before-read 和可执行 mutation/crash oracle。生成的 21-file overlay 和 receipt 只存在验收 harness 的仓库外临时根，不提交。

## 2. 必要背景与系统边界

### 2.1 已审计的旧实现缺口

当前代码只是审计输入，不是需求真相：

1. `scripts/generate-entrypoints.mjs` import 时直接执行 `main()`，没有可 import 的 pure planner/emitter；
2. 旧 CLI 强制 `--output <repo-relative-path>` 并写一份 verification JSON，不能作为只读 CI gate，也没有 generated-source receipt truth；
3. 旧 verifier 只比较 package export map，没有 `implemented/unavailable`、source digest、generated bytes、plan digest、atomic/no-op/concurrency/recovery 语义；
4. `packages/sdk/package.json` 当前虽有 21 exports，但缺 root `types`、exact optional `@tauri-apps/api` peer 与 `peerDependenciesMeta.optional=true`；
5. 现有 governance tests 没有直接 import/验证 generator API；历史 clean-consumer/build 对 20 个 Node subpath 的执行猜测不是本 cut oracle。
6. v2 设计中 root body 固定为一条 re-export、其余 20 个 body 固定为 `export {}`；当 package/source-binding/plan digest 改变但 body 不变时，崩溃后的新进程无法从 target bytes 判定它是 same plan 还是 foreign plan。
7. v3 候选实现的 plain-object/array introspection 会让 revoked Proxy 或 `getPrototypeOf` trap 逃逸 raw `TypeError/Error`，可回显 fake secret/绝对路径，没有统一为 bounded `EntrypointGenerationError`。
8. v3 target verifier 在已取得 `lstat.size` 后仍直接 `readFile`，没有先与该 generated path 的 exact expected byte length 比较，malformed external scratch 可触发无界读。
9. v3 focused test 将 CASE-001～018 压缩为 8 个幸福路径测试，没有杀死 mid-write/pre-rename cancel、late abort、stage-directory fsync、四个 child-process crash、CLI read-window/import probe、closed manifest/package/binding、declaration/API 与 consumer-environment 等关键 mutant。
10. v3 文案同时要求“瞬时 parent-swap 也绝对 no-follow”与“不引入 native helper”，但 Node 只提供重新解析字符串路径的 API，无 dirfd-relative `openat`/`renameat`；另外 stateless/no-sidecar emitter 无法从完全相同的 target bytes 区分“caught post-rename failure 后 caller 违规复用”与“direct crash 后合法恢复”。

这些缺口必须在本 WO 一次性替换，不保留两套 planner/receipt/CLI 真相。v4 不引入 native helper，而是把 scratch 收窄为 caller-owned cooperative boundary；调用期间 caller/非本 emitter 不得交换 root、root parent 或 path component。v4 不使用 process-local `Map`、mtime/xattr、repo-local state 或外部 sidecar；identity 只存在 plan/receipt 字段和 21 个 generated `.ts` 的注释 header 中。

### 2.2 唯一 accepted inputs

页首 blocker 解除后，执行者只得读下列输入：

| ID | Path / identity | 用途 | 权限 |
|---|---|---|---|
| `PRED-001` | accepted `WO-ITEM-01-001` outputs | Node `24.14.0`、Vitest `4.1.10`、TypeScript `5.9.3`、workspace/lock bootstrap truth | read-only predecessor |
| `FX-ITEM-01-001` | `packages/sdk/test/fixtures/item-01/export-manifest.v2.json` | 21 个 specifier/import/types/environment 的唯一 inventory | read-only；raw SHA-256 必须是 `sha256:2b898d6c7ecb4ce94f5415dec7a55c1fa91f2b4e21d08bd0e7891edb6653298b` |
| root tool inputs | `package.json`、`pnpm-lock.yaml`、`tsconfig.base.json`、`node_modules/vitest/package.json`、`node_modules/vitest/vitest.mjs`、`node_modules/typescript/package.json`、`node_modules/typescript/bin/tsc` | 验收 preflight、direct execution 和 zero-drift snapshot | read-only；本 WO 禁止修改 |
| current files | 第 9.1 节 allowlist 中的旧 bytes | replace/audit only | 不能将旧常量、CLI 或 receipt shape 当 oracle |

manifest v2 已最终裁决旧 17-vs-current-21 冲突为 **21**。少一项、多一项、改顺序或使用 v1/17-entry fixture 都是 `ENTRYPOINT_MANIFEST_INVALID`，不是可兼容输入。

### 2.3 非目标

- 不实现 Runtime、Host、Model、Agent、testing facade 或任何领域 API。
- 不编译 JS/d.ts，不生成 API report/SBOM/tarball/RC，不发布 registry。
- 不改 `pnpm-lock.yaml`、root package/workspace config、`node_modules`、下游 builder/tests 或其他 Item source。
- 不为未来 facade 猜 path，不递归扫描 `packages/sdk/src`，不激活偶然存在的文件。
- 不用 sidecar/ledger/Map/mtime/xattr/PID/clock 记忆 emit identity，不将 identity header 宣传为签名或 hostile-owner tamper proof。
- 不引入 native helper/新 dependency，不把 repeated `realpath/lstat/dev/ino` 重读宣传为 dirfd-relative `openat` 级瞬时 parent-swap no-follow 证明。
- 不让 stateless emitter 记忆 caught post-rename failure 的 scratch identity；该 Promise reject 后 discard/quarantine 和不复用属于 caller obligation。
- 不宣称 optional Tauri peer 提供 Host security；本 WO 只冻结 package/build-time boundary。
- 不创建 artifact/evidence/manifest 目录、repo-local scratch、generated entrypoint source 或 receipt 文件。

## 3. 架构位置与调用链

### 3.1 唯一生产/消费链

```text
accepted ExportManifest/2 raw bytes
+ exact packages/sdk/package.json bytes
+ explicit current source binding + package-info source bytes
  → createEntrypointPlan(...)                 [sync pure, ITEM-01]
  → GenerationIdentity/1 canonical preimage
  → generationIdentityDigest
  → exact identity header + exact TS payload bytes
  → generatedSourceDigest[] → EntrypointPlan/1 + planDigest
     ├─→ CLI --verify-only[ --json]            [read-only verification]
     └─→ emitEntrypoints(...)                  [explicit I/O, ITEM-01]
          → external sibling stage + fsync
          → one same-filesystem directory rename
          → external entrypoints/ overlay + EmissionReceipt/1
              ├─→ WO-ITEM-01-003 architecture/resolver gate
              ├─→ WO-ITEM-01-004 declaration/API gate
              ├─→ WO-ITEM-01-005 package-integrity gate
              └─→ WO-ITEM-01-006 RC builder/staging
```

`emitEntrypoints` 只写 caller-owned external scratch，不写 repository。下游 builder 负责把 accepted source tree 和这份 generated overlay 组合到自己的 external build staging；本 WO 不取得领域 source owner。

### 3.2 模块职责

| 模块 / owner | 唯一职责 | 不得承担 |
|---|---|---|
| `packages/sdk/package.json` / ITEM-01 | exact package name/version/type/root types/21 export targets/optional Tauri peer metadata | environment capability state、domain implementation、script/dependency owner |
| `packages/sdk/src/package-info.ts` / ITEM-01 | root 的两个 public metadata constants | Runtime/version negotiation、I/O、side effect |
| `scripts/generate-entrypoints.mjs` planner / ITEM-01 | closed input validation、无循环 `GenerationIdentity/1 → generated bytes → plan` 计算、canonical digest、deep-freeze | fs/env/process/clock/random、directory discovery |
| 同文件 emitter / ITEM-01 | 验证 plan/path，existing target size-before-read，仓库外物化、fsync、atomic rename，receipt/error normalization | repo write、package build、capability activation、瞬时 parent-swap OS sandbox |
| `entrypoint-generation.test.ts` / ITEM-01 | independent literal oracle、real external FS + 唯一 needle 的 temp-copy fault/crash instrumentation、import/CLI/zero-write contract、mutation-kill matrix | 生产真相、第二 generator、production test hook、虚假 Host/security evidence |

## 4. 技术逻辑

### 4.1 exact package metadata

`packages/sdk/package.json` 必须是 UTF-8/LF/two-space pretty JSON + final LF。顶层 key 的顺序和 exact set 是：

```json
{
  "name": "@prologue/sdk",
  "version": "1.0.0-rc.3",
  "type": "module",
  "types": "./dist/index.d.ts",
  "exports": "<21-key object derived exactly from accepted manifest>",
  "peerDependencies": {
    "@tauri-apps/api": "2.11.1"
  },
  "peerDependenciesMeta": {
    "@tauri-apps/api": {
      "optional": true
    }
  }
}
```

上面的 `exports` 占位只为说明顶层 shape，实际文件必须物化完整 object：

- 按 accepted manifest 的 21 行顺序；root export key 为 `.`，其余为 `./<specifier suffix>`；
- 每个 value 只有按 `types`、`import` 顺序的两个 key，值与该 manifest row exact 相等；
- 无 `default/require/node/browser/tauri`、wildcard、deep path、额外 alias；
- 无 `main/module/browser`、scripts/lifecycle、dependencies/devDependencies/optionalDependencies、第二 peer 或额外 top-level key。

package resolver 本身无法阻止 Node import Tauri target，因此 environment truth 不能从 export condition 猜测：`resolveExport` 与下游 execution plan 必须另行消费 manifest/EntrypointPlan 的 environments。`@tauri-apps/api` 是 package-wide optional peer，只有 Tauri consumer 显式安装 exact `2.11.1` 后才可消费 Host subpath；Node/browser install 不自动安装、也不获得 Host capability。

### 4.2 root source 与 current binding

`packages/sdk/src/package-info.ts` raw bytes 恰好为：

```ts
export const PACKAGE_NAME = "@prologue/sdk";
export const SDK_VERSION = "1.0.0-rc.3";
```

代码块后是一个 final LF。无 default export、额外 constant、comment、I/O 或 environment read。

current source binding 恰好一行：

```ts
{
  specifier: "@prologue/sdk",
  ownerItem: "ITEM-01",
  path: "packages/sdk/src/package-info.ts",
  sourceBytes: /* exact bytes above */
}
```

source-binding array 多行、缺 root、duplicate specifier/path、wrong owner/path/body、blank/comment-only/`export {}`、或因 ambient file 自动增加 binding，都在 plan 产生前拒绝。

### 4.3 exact module API

`scripts/generate-entrypoints.mjs` 严格只 export 三个 named binding：

```ts
export class EntrypointGenerationError extends Error {
  readonly code: EntrypointGenerationErrorCode;
  readonly retryable: false;
  readonly causeRef?: EntrypointCauseRef;
}

export function createEntrypointPlan(input: Readonly<{
  readonly exportManifestBytes: Uint8Array;
  readonly packageManifestBytes: Uint8Array;
  readonly sourceBindings: readonly Readonly<{
    readonly specifier: PublicSpecifier;
    readonly ownerItem: string;
    readonly path: string;
    readonly sourceBytes: Uint8Array;
  }>[];
}>): Readonly<EntrypointPlan>;

export function emitEntrypoints(input: Readonly<{
  readonly plan: EntrypointPlan;
  readonly repositoryRoot: string;
  readonly scratchRoot: string;
  readonly abort?: Readonly<{
    readonly signal: AbortSignal;
    readonly code: "ENTRYPOINT_EMIT_CANCELLED" | "ENTRYPOINT_EMIT_TIMEOUT";
  }>;
}>): Promise<Readonly<EntrypointEmissionReceipt>>;
```

module import 不得 read/lstat/realpath/spawn，不得打印、写文件或改 `process.exitCode`。direct-run guard 恰好使用 `process.argv[1] !== undefined && pathToFileURL(resolve(process.argv[1])).href === import.meta.url`；它不做 realpath/fs probe。CLI 只支持从 repository root 按第 4.7 节 exact path 直接执行，不支持 symlink wrapper。

### 4.4 planner 输入、控制顺序与 state

`createEntrypointPlan` 是 synchronous pure function，按下列唯一顺序工作：

1. closed-exact 验证 input own keys/descriptor，拒绝 symbol/getter/proxy-visible extra；`Array.isArray`、prototype、ownKeys、descriptor、length、`instanceof` 等所有 caller-controlled introspection 都在 owner boundary 内捕获，包括 revoked Proxy 与抛 fake-secret/path 的 trap，只返回 bounded `EntrypointGenerationError`；验证每个 bytes 是 `Uint8Array`、最大 1 MiB，入口立即拷贝，不保留 caller alias。
2. fatal UTF-8 解码三类 bytes；拒绝 BOM/CR/NUL/无 final LF；JSON 拒绝 duplicate/extra key、non-plain value、unsafe string/path。
3. 验证 manifest raw digest、closed 21-row exact set/order/targets/environments，再验证第 4.1 节 package raw bytes/semantics。
4. 验证恰好一条 current root binding 与第 4.2 节 source bytes；不查看任何目录或其他 source file。
5. 按 manifest row 构建 21 行 **semantic entry**；root 从 `unvalidated → implemented`，其余从 `unvalidated → unavailable`；每行先派生 `generatedSourcePath` 与不进入 plan 的 closed `generatedBodyKind`，此时禁止构造 generated bytes/digest。
6. 按第 4.5 节构造 `GenerationIdentity/1`，计算 `generationIdentityDigest`；再用该 digest 构造全部 21 个 header + payload bytes，然后才计算 `generatedSourceDigest[]`、`planDigest`。任一输入异常直接 `rejected`，无 partial plan。
7. 从已拷贝的同一输入独立构造完整 plan 两次，canonical bytes 必须 byte-identical；返回 deep-copied/deep-frozen plain object。

plan 类型恰好为：

```ts
interface EntrypointPlan {
  readonly schemaVersion: 1;
  readonly packageName: "@prologue/sdk";
  readonly packageVersion: "1.0.0-rc.3";
  readonly exportManifestDigest: `sha256:${string}`;
  readonly packageManifestDigest: `sha256:${string}`;
  readonly sourceBindingSetDigest: `sha256:${string}`;
  readonly generationIdentityDigest: `sha256:${string}`;
  readonly entries: readonly Readonly<{
    readonly specifier: PublicSpecifier;
    readonly exportKey: string;
    readonly importPath: string;
    readonly typesPath: string;
    readonly environments: readonly ("node" | "browser" | "tauri")[];
    readonly state: "implemented" | "unavailable";
    readonly reasonCode: "ENTRYPOINT_SOURCE_UNAVAILABLE" | null;
    readonly sourceRefs: readonly Readonly<{
      readonly ownerItem: string;
      readonly path: string;
      readonly digest: `sha256:${string}`;
    }>[];
    readonly generatedSourcePath: string;
    readonly generatedSourceDigest: `sha256:${string}`;
  }>[];
  readonly planDigest: `sha256:${string}`;
}
```

entries 按 specifier UTF-16 code-unit 升序，恰好 21 行。`generatedSourcePath` 的唯一映射是：把 `./dist/<suffix>.js` 改为 `packages/sdk/src/<suffix>.ts`；因此 root 是 `packages/sdk/src/index.ts`，Host 是 `packages/sdk/src/host/tauri.ts`。

每个 generated file 的第一行都必须是完全相同的 ASCII header：

```text
// @generated by prologue-entrypoint-v1; identity=sha256:<64 lowercase hex>\n
```

`<64 lowercase hex>` 必须恰好是 plan 的 `generationIdentityDigest` 去掉 `sha256:` 后的部分；整行中只允许上述 ASCII bytes，禁止 BOM、CR、多余空格、第二 identity 或可变时间/PID/path。header 后紧接唯一 payload：

- root 的 `generatedBodyKind="root-package-info-reexport-v1"`，payload 恰好 `export * from "./package-info.js";\n`；
- 其余 20 行的 `generatedBodyKind="unavailable-empty-module-v1"`，payload 恰好 `export {};\n`；
- `generatedBodyKind` 只进入 identity preimage，不是 plan 额外字段；它可由 closed state/specifier 组合唯一重建；
- `generatedSourceDigest` 是 header + payload 全部 raw bytes 的 SHA-256；
- root `sourceRefs` 恰好一行、`reasonCode=null`；其余均 `sourceRefs=[]`、`reasonCode=ENTRYPOINT_SOURCE_UNAVAILABLE`。

该 header 是合法 TypeScript line comment，不新增 export/member、不改变 declaration/API surface；它是 content-addressed build identity，不是密码学签名，不声称阻止拥有 scratch 写权的恶意主体重写整棵 target。

### 4.5 canonical preimages

SHA-256 统一输出 `sha256:` + 64 lowercase hex。canonical JSON 只允许 null/boolean/string/finite safe integer/array/plain object；object key 递归使用 JS UTF-16 code-unit comparator（`a < b`）排序，array 保留合同指定顺序；禁止 `localeCompare`、object insertion order、time、random、PID、absolute path、function identity、undefined/NaN/Infinity/bigint/symbol/accessor。

| 字段 | exact preimage |
|---|---|
| input raw digest | raw bytes |
| `sourceBindingSetDigest` | UTF-8 `prologue-entrypoint-source-bindings-v1\0` + canonical array of `specifier,ownerItem,path,digest` rows |
| `generationIdentityDigest` | UTF-8 `prologue-entrypoint-generation-identity-v1\0` + canonical `GenerationIdentity/1` |
| `planDigest` | UTF-8 `prologue-entrypoint-plan-v1\0` + canonical plan without `planDigest` |
| `fileSetDigest` | UTF-8 `prologue-entrypoint-file-set-v1\0` + canonical path/digest rows |
| `receiptDigest` | UTF-8 `prologue-entrypoint-emission-receipt-v1\0` + canonical receipt without `receiptDigest` |

`GenerationIdentity/1` 是只用于 canonical preimage 的 closed plain object，不作为第四个 runtime export。Work Order/design anchor 已升为 `entrypoint-generation-v4`，但本轮不改 generated wire semantics；因此下列 `generatorContract` 故意保持 `entrypoint-generation-v3` 作为 wire schema identity。它的 exact TypeScript 合同记法为：

```ts
interface GenerationIdentityV1 {
  readonly schemaVersion: 1;
  readonly generatorContract: "entrypoint-generation-v3";
  readonly planSchemaVersion: 1;
  readonly generatedSourceSchemaVersion: 1;
  readonly packageName: "@prologue/sdk";
  readonly packageVersion: "1.0.0-rc.3";
  readonly exportManifestDigest: `sha256:${string}`;
  readonly packageManifestDigest: `sha256:${string}`;
  readonly sourceBindingSetDigest: `sha256:${string}`;
  readonly entries: readonly Readonly<{
    readonly specifier: PublicSpecifier;
    readonly exportKey: string;
    readonly importPath: string;
    readonly typesPath: string;
    readonly environments: readonly ("node" | "browser" | "tauri")[];
    readonly state: "implemented" | "unavailable";
    readonly reasonCode: "ENTRYPOINT_SOURCE_UNAVAILABLE" | null;
    readonly sourceRefs: readonly Readonly<{
      readonly ownerItem: string;
      readonly path: string;
      readonly digest: `sha256:${string}`;
    }>[];
    readonly generatedSourcePath: string;
    readonly generatedBodyKind:
      | "root-package-info-reexport-v1"
      | "unavailable-empty-module-v1";
  }>[];
}
```

`exportManifestDigest`/`packageManifestDigest` 绑定已通过 closed semantic validator 的 exact raw bytes；entries 再显式覆盖所有 normalized manifest rows、state/reason、source refs、path 与 generator body kind。因而 package peer/export/environment、source-binding digest、state、path 或 generator schema 任一改变都会进入 identity，而 whitespace/locale/object insertion order 不会绕过 exact input validator。

计算顺序是唯一的，严禁循环：

```text
validated copied raw inputs
→ raw input digests + normalized semantic entries + generatedBodyKind
→ GenerationIdentity/1 canonical bytes
→ generationIdentityDigest
→ exact header + exact payload
→ generatedSourceDigest[]
→ EntrypointPlan/1 canonical bytes without planDigest
→ planDigest
→ emitted file rows → fileSetDigest
→ receipt without receiptDigest → receiptDigest
```

`GenerationIdentity/1` **不得**包含 `generationIdentityDigest`、任一 `generatedSourceDigest`、`planDigest`、`fileSetDigest`或 `receiptDigest`。plan 必须包含 identity 与 generated digests；receipt 必须包含 identity、plan 与 file-set digests。emitter 从 closed plan 重建 identity preimage/body，任一不一致在 filesystem call 前以 `ENTRYPOINT_PLAN_INVALID` 失败。

### 4.5.1 current M1 cut exact digest pins

下表是上述 bytes 与 preimage 的 independent design oracle；实现必须在测试中从 literal/accepted bytes 重算，不能把表中 digest 直接当生成器输出。

| Pin | exact value |
|---|---|
| export manifest raw digest | `sha256:2b898d6c7ecb4ce94f5415dec7a55c1fa91f2b4e21d08bd0e7891edb6653298b` |
| expected package manifest raw digest | `sha256:1740f9a45a21a27b426198979bbfad33d10da371d4d85fb2652fb71886de6073` |
| package-info raw digest | `sha256:0e446fa1cb1bec7ad76eec126a176bd37c7e3961bbb36f1e8eede7c92578ee6e` |
| `sourceBindingSetDigest` | `sha256:69f640921e8e16b53c160f7333e1275890224d14be5432243808acdeb498d033` |
| `generationIdentityDigest` | `sha256:d428782e68015379f3ca63320a5515c1ffe21560f477e9f60b678e6780460ae6` |
| root generated source digest | `sha256:5996ea3bbff3b709720194a314a4178c0c9e75f83d66b6ddbf15ec28bea96eb5` |
| each unavailable generated source digest | `sha256:b95198dadc4c180bae4c633b343304da69b7a01abd548b3657af5afddc4c42d9` |
| `fileSetDigest` | `sha256:4aa86d3a1f55d2e621e7da8df4a8b086ef397f9a280b236edb52dcb21e85cd33` |
| `planDigest` | `sha256:cd71ad5761ab937fc4be56c5765f5d9a999c3c470c95e116e3e8ef9d94458474` |
| emitted receipt digest | `sha256:7f2bc54305a465bd5822e10a85fd70c9aec9310f5d5e997148e37c6b2fdead15` |
| no-op receipt digest | `sha256:f6cd182cc8271c6bdc3f215e2a0808ee9d1844d7ce4afdbcf5cacb75f406e3d6` |

v4 只修改 threat model、error normalization、bounded I/O 与 test oracle，未修改当时 package-info 两常量 preimage。leftover `inspectAssembledModuleV1` 改变 package-info bytes，因此 identity / generated / plan / receipt pins 必须换成上表 current 值；禁止借机改 payload kind 或 21-entry state。

current header raw bytes 恰好为：

```text
// @generated by prologue-entrypoint-v1; identity=sha256:d428782e68015379f3ca63320a5515c1ffe21560f477e9f60b678e6780460ae6\n
```

expected package raw bytes 长度恰好 `2370`；内容由第 4.1 节的 two-space/final-LF exact object 唯一决定。任一 pin 对不上都是 Contract 或实现错误，不得现场更新 expected。

test oracle 必须自己实现 comparator/canonical JSON/hash/preimage，不得 import generator helper 或用被测返回值生成 expected。

### 4.5.2 downstream compatibility

- WO-003 architecture parser 必须把 identity header 当 inert comment；它消费新 required `generationIdentityDigest`/`planDigest`，不从 header 推断 capability。
- WO-004 declaration/API gate 对 header 无 public member 变化；但必须绑定新 plan digest，不接受 v2 overlay digest。
- WO-005 package-integrity gate 仍只扫描真实 tarball；header 只是 package source/build identity，不是 vendor/security evidence。
- WO-006 builder 只能物化 accepted v4 design 签发、仍使用 wire `generatorContract=entrypoint-generation-v3` 的 overlay，并把 `generationIdentityDigest`、`planDigest`、`fileSetDigest` 三向一致带入 candidate identity。
- 后续 API/BuildManifest/clean-consumer validators 必须将新 required plan 字段作 closed schema 的一部分；它们仍以 state/source refs 判定 `implemented/unavailable`，不以 header 存在判定能力。

本 WO 尚无 accepted implementation/plan/receipt/overlay，003～006 也尚未执行，因此 v4 不需要读取或迁移旧 target。任何旧 v2 bytes 在验收 scratch 中都是 malformed/foreign input，不得降级为 no-op；v3 候选实现更不是 accepted target truth。

### 4.6 explicit emitter、atomic commit 和 receipt

emitter 先从 closed plan 重建 `GenerationIdentity/1`、identity header、全部 payload/entry digests 与 `planDigest`，相同后才做 I/O。`repositoryRoot` 必须是 current cwd 的 absolute real directory，输入字符串 exact 等于 `realpath` result。`scratchRoot` 必须是 caller 通过 `mkdtemp(join(tmpdir(), "prologue-entrypoints-"))` 创建的 absolute real directory，与 repository 无 contains/contained-by 关系。API 在调用边界对 root-to-leaf components 执行 `lstat`/type/identity 检查，拒绝已存在的 symlink、device/socket/FIFO、backslash/NUL/absolute/drive/`.`/`..`；主要 I/O 后再重验可观测的 root/component identity。

**frozen caller precondition：** 从 API 进入到 Promise settle，caller 和非本 emitter 不得 rename/reparent/replace scratch root、root parent 或任一已验证 component，不得在检查间瞬时换入 symlink 后恢复。Node 字符串 path API 没有 dirfd-relative `openat/mkdirat/renameat`；因此下述 checks 只拒绝可观测 existing/drift state，不声称封闭瞬时 swap TOCTOU。验收必须杀死“不检查 existing symlink/type/identity”的 mutant，但不伪造 openat 级 hostile concurrent-swap 证明。

observable check 的最小顺序冻结为：入口逐 component `lstat` 并记录 `type/dev/ino`，再确认 root `realpath`/directory；existing target classification 前、stage creation 前、rename 前、rename 后 target 重验前和任何 no-op/conflict/passed settle 前重读相关 root/component 并比较记录值。已存在或重验时观察到 symlink/special/type或identity变化一律 `ENTRYPOINT_SCRATCH_INVALID`；这些字符串路径重读不能被命名为 lock、lease、sandbox 或 no-follow transaction。

scratch 入口只允许两种状态：

1. empty：可做首次 emit；
2. 恰好只有 `entrypoints/`，其中 regular-file exact set/header/payload/digests 与 plan 完全相等：零写入返回 `no_op`。

若 `entrypoints/` 具有 exact 21-path regular-file set，每个 file 都符合 v1 header grammar、全部 header 指向同一个 lowercase digest、且每个 path 的 payload 符合本 cut closed body grammar，但 digest 不等于当前 plan，它是 **well-formed foreign generation**：稳定 `ENTRYPOINT_EMIT_CONFLICT`，零覆盖。每个 regular file 必须在 read 前先把 `lstat.size` 与 current identity header + closed payload 的 exact expected byte length 比较；不等则零正文读取失败。mixed identity、malformed header、missing/extra path、wrong size/payload、symlink/special file 或任一 bytes 不闭合均为 `ENTRYPOINT_SCRATCH_INVALID`，不修复、不猜测 foreign plan。uniform header 只证明自描述 content identity，不是签名。

首次 emit 的唯一控制顺序：

1. 检查 abort fence；在 scratch 内用 sibling OS `mkdtemp` 创建 `.entrypoints-stage-*`；
2. 按 generated path code-unit 顺序建 directory/文件；文件 exclusive create、write all、`fsync`、close，每个 fence 前检查 abort；
3. 重读 stage 中 21 个 file，验证 exact set/type/size/bytes/digest；把generated parent directories去重后按depth descending、同depth code-unit升序逐个`fsync`，最后单独`fsync` stage root；
4. 再检查 abort；以一次 same-filesystem directory `rename(stage, scratch/entrypoints)` 作 visible commit fence；
5. rename 后 abort 不再生效；`fsync(scratch)`，再重读 target 并验证 exact set/type/size/bytes/digest 与可观测 root/component identity；全部成功后才构造 bounded receipt、返回 `status=passed`。

```ts
interface EntrypointEmissionReceipt {
  readonly schemaVersion: 1;
  readonly status: "passed";
  readonly outcome: "emitted" | "no_op";
  readonly generationIdentityDigest: `sha256:${string}`;
  readonly planDigest: `sha256:${string}`;
  readonly entrypointRoot: "entrypoints";
  readonly files: readonly Readonly<{
    readonly path: string;
    readonly digest: `sha256:${string}`;
  }>[];
  readonly fileSetDigest: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}
```

files 恰好 21 行，按 path code-unit 排序。receipt 的 `generationIdentityDigest` 必须与 plan 以及每个 target header exact 一致。receipt 不含 source body、absolute/temp path、PID、clock、random、abort reason、errno、stdout/stderr。返回对象 deep-frozen，不保留 caller alias。

rename 已成功但随后 parent-directory fsync 或 target 重读失败时，调用必须以 `ENTRYPOINT_EMIT_FAILED` 失败且**不得**返回 passed receipt；从 Promise reject 起，caller 必须 discard/quarantine 整个 scratch，不能把这棵 target 当作本次成功、原地重试或再次传入 emitter。stateless/no-sidecar emitter 不声称能识别 caller 违规复用；post-rename caught failure 与 direct-crash complete target 可能有完全相同的可观测 bytes。只有进程直接崩溃、没有向 caller 返回 caught failure 时，restart 才可用重建的 current plan 重验 21 个 uniform identity header + payload bytes；exact match 返回 no-op，well-formed foreign identity 返回 conflict，absent/leftover/partial/mixed 旧 scratch 由 caller 丢弃并在新 `mkdtemp` 重跑。

### 4.7 CLI grammar

CLI 只允许两种 argv：

```text
node scripts/generate-entrypoints.mjs --verify-only
node scripts/generate-entrypoints.mjs --verify-only --json
```

不接受 `--fixture/--package/--package-info/--output/--emit`、等号形式、重复/额外/换序 argument 或 stdin/env path。argv 必须在任何 `lstat/read/realpath` 或其他 filesystem probe 前验证。CLI 从 fixed repository-relative paths 严格按 manifest → package manifest → package-info 的顺序做 `lstat → bounded read`，要求 regular/non-symlink/每个最大 1 MiB，并记录调用边界可观测的 `type/dev/ino/size` 与 raw bytes；plan 完成后按同顺序重验 identity/type/size/bytes，任一 window drift 失败、不自动重试。这不扩大为 hostile instantaneous-swap guarantee。

- text success stdout 恰好 `ENTRYPOINT_PLAN_VALID\n`；
- JSON success stdout 恰好 canonical compact plan JSON + one LF；
- success stderr empty、exit `0`；
- failure stdout empty、stderr 恰好 `<stable-code>\n`、exit `1`；
- CLI 永不调用 emitter、不写 receipt/output/cache。

## 5. Contract

### CTR-ITEM-01-001

**Surface：** `scripts/generate-entrypoints.mjs` 的 runtime named exports 恰好为 `EntrypointGenerationError`、`createEntrypointPlan`、`emitEntrypoints`；package surface 为 exact 21-entry `@prologue/sdk` ExportManifest/2。

**输入 / 输出：** planner 接收 copied manifest/package/source-binding bytes，按无循环顺序签发 `generationIdentityDigest`、21 个自描述 generated source 与 deep-frozen `EntrypointPlan/1`；emitter 接收 closed plan、exact repository root、caller-owned external scratch与 optional abort，原子物化 `entrypoints/`并返回同时绑定 identity/plan/file set 的 deep-frozen `EntrypointEmissionReceipt/1`；CLI 只读固定三输入并输出 bounded text或 canonical plan。

**稳定错误：** `ENTRYPOINT_INPUT_INVALID`、`ENTRYPOINT_MANIFEST_INVALID`、`ENTRYPOINT_PACKAGE_METADATA_INVALID`、`ENTRYPOINT_SOURCE_BINDING_INVALID`、`ENTRYPOINT_EMPTY_IMPLEMENTATION`、`ENTRYPOINT_PLAN_INVALID`、`ENTRYPOINT_SCRATCH_INVALID`、`ENTRYPOINT_EMIT_CONFLICT`、`ENTRYPOINT_EMIT_CANCELLED`、`ENTRYPOINT_EMIT_TIMEOUT`、`ENTRYPOINT_EMIT_FAILED`、`ENTRYPOINT_CLEANUP_FAILED`；`ENTRYPOINT_SOURCE_UNAVAILABLE` 仅为 plan reason。

**Mock / 消费方：** independent literal/hash/declaration oracle + real external `mkdtemp` + child-process fault/crash instrumentation；真实消费者为 WO-003/004/005/006、resolver/build/clean-consumer 与第三方 App。Mock 不证明 npm/Tauri/Host/security/release durability。

**版本：** design anchor `entrypoint-generation-v4`；wire `GenerationIdentityV1.generatorContract="entrypoint-generation-v3"`、`GenerationIdentity/1`、ExportManifest schema `2`、EntrypointPlan/EntrypointEmissionReceipt schema `1`、generated source/header schema `1`；package `1.0.0-rc.3`。v4 是首次 accepted implementation 前对 threat model、bounded error/I/O 与验收 oracle 的收窄，不改 wire preimage/pins，也不存在可兼容的 accepted v2/v3 implementation/receipt/overlay。specifier/target/environment/state/source binding/identity preimage/header/generated layout/atomic commit/error变化必须先重签 ITEM-01 Contract/Behavior 与受影响下游 WO。

### 5.1 input / output / version

| Surface | Input | Output | Version / consumer |
|---|---|---|---|
| `createEntrypointPlan` | copied manifest/package bytes + explicit binding rows | `GenerationIdentity/1`-bound generated digests + deep-frozen `EntrypointPlan` | plan schema `1`、generated-source schema `1`；WO-003/004/005/006 |
| `emitEntrypoints` | validated self-consistent plan + explicit repo/external scratch roots + optional caller-owned abort | external self-identifying `entrypoints/` + deep-frozen identity/plan/file-set receipt | receipt schema `1`；WO-006/build harness |
| package exports | public specifier + environment | exact import/types resolution metadata | ExportManifest schema `2`；resolver/third-party consumer |
| CLI | exact `--verify-only[ --json]` | bounded text or canonical plan | build-time only；CI/human verifier |

plan/receipt schema 不是 public runtime export。specifier、target、environment、state/reason、source-binding/identity preimage、identity header、generated layout、atomic commit 或 receipt 字段变化必须先修订 ITEM-01 Contract/Behavior/下游 WO；不允许实现者就地升 schema。

### 5.2 exact errors 与 redaction

```ts
type EntrypointGenerationErrorCode =
  | "ENTRYPOINT_INPUT_INVALID"
  | "ENTRYPOINT_MANIFEST_INVALID"
  | "ENTRYPOINT_PACKAGE_METADATA_INVALID"
  | "ENTRYPOINT_SOURCE_BINDING_INVALID"
  | "ENTRYPOINT_EMPTY_IMPLEMENTATION"
  | "ENTRYPOINT_PLAN_INVALID"
  | "ENTRYPOINT_SCRATCH_INVALID"
  | "ENTRYPOINT_EMIT_CONFLICT"
  | "ENTRYPOINT_EMIT_CANCELLED"
  | "ENTRYPOINT_EMIT_TIMEOUT"
  | "ENTRYPOINT_EMIT_FAILED"
  | "ENTRYPOINT_CLEANUP_FAILED";

type EntrypointCauseRef =
  | "argv" | "cwd" | "export-manifest" | "package-manifest"
  | "package-info" | "source-binding" | "plan" | "scratch"
  | "entrypoint-stage" | "entrypoint-target" | "cleanup";
```

`ENTRYPOINT_SOURCE_UNAVAILABLE` 只是 plan row reason，不是 thrown error。所有 thrown error 必须 `name='EntrypointGenerationError'`、`message=code`、`retryable=false`；可枚举 JSON 恰好 `code,retryable,causeRef?`。不暴露 `cause`、stack serialization、raw fs/spawn error、absolute path、source/package body、temp name、env、secret、abort reason 或非闭集 message。

错误选择严格按第 4.4/4.6/4.7 节的控制顺序取第一个失败，并使用下表；不得用一个 generic code 吞掉更具体的合同失败：

| Failure class | exact code / causeRef |
|---|---|
| API own-key/descriptor/proxy-visible-extra、bytes type/size、generic UTF-8 或 CLI argv grammar | `ENTRYPOINT_INPUT_INVALID` / `argv`（CLI）或对应 input ref |
| manifest read/type/raw digest/schema/21-row/order/target/environment | `ENTRYPOINT_MANIFEST_INVALID` / `export-manifest` |
| package read/type/raw bytes/top-level/exports/root types/peer metadata | `ENTRYPOINT_PACKAGE_METADATA_INVALID` / `package-manifest` |
| binding array/cardinality/owner/path/source bytes mismatch | `ENTRYPOINT_SOURCE_BINDING_INVALID` / `source-binding` 或 `package-info` |
| binding shape 合法但 body 是 blank/comment-only/`export {}` | `ENTRYPOINT_EMPTY_IMPLEMENTATION` / `source-binding` |
| emitter 收到的 plan closed shape/order/identity preimage/header/entry digest/planDigest 任一不自洽 | `ENTRYPOINT_PLAN_INVALID` / `plan`；任何 fs call 前 |
| cwd/repository/scratch realpath、包含关系、symlink/type、target mixed/malformed identity、payload 或 path set 不合法 | `ENTRYPOINT_SCRATCH_INVALID` / `cwd`、`scratch` 或 `entrypoint-target` |
| 入口已有或 rename loser 重验到 exact 21-path + uniform well-formed foreign identity target | `ENTRYPOINT_EMIT_CONFLICT` / `entrypoint-target`；不得覆盖 |
| pre-commit abort fence | caller 指定的 cancel/timeout code / `entrypoint-stage` |
| caught mkdir/open/write/read/fsync/rename 或 post-commit verify failure（不含上列 conflict） | `ENTRYPOINT_EMIT_FAILED` / `entrypoint-stage` 或 `entrypoint-target` |
| 原失败后的 stage/temporary cleanup 无法证明完成 | `ENTRYPOINT_CLEANUP_FAILED` / `cleanup`；覆盖原失败并要求 quarantine |

CLI fixed input 的 lstat/read/window drift 归其输入 owner：manifest → manifest code、package → metadata code、package-info → source-binding code；cwd 不等于 repository absolute realpath 为 input code / `cwd`。仅 OS read 的 raw errno 不进入 message。

### 5.3 Mock / oracle 边界

- positive oracle 是 test 内 hand-authored 21-row literal + accepted fixture raw digest + v3 identity projection/body-kind/header literals；不从 generator export 取 expected。
- canonical/digest oracle 由 test 独立实现，必须重算第 4.5.1 节全部 pins；不 import product hash/canonical/path helper。
- emitter happy/no-op/concurrency 用真实 OS external `mkdtemp`。fault/cancel/crash/CLI-window 测试唯一允许的 instrumentation 是：test 读取 production module raw bytes，断言 exact needle `import * as fs from "node:fs/promises";` **恰好出现一次**，复制到另一个 OS `mkdtemp` 后只把该一行换成 external probe module 的 `file:` URL。probe 逐调用转发真实 `node:fs/promises`，只在 test/child process 中按第 7.1.2 节 schedule 注入 reject、abort、crash、operation transcript 或 input mutation；test `finally` 删除整个临时根。needle 缺失/重复、替换第二处、修改 production bytes、以 mock bytes 代替 happy path，验收直接失败。
- child process probe 可以读取 test-owned schedule env 并写 test-owned checkpoint marker；production module 本身不得读该 env、不得 export/register hook、不得读取 marker。验收后 production runtime named exports 必须仍恰好三个，static source 还必须拒绝 module-scoped `Map`、sidecar/xattr/mtime identity 或其他 ambient recovery state。
- descriptor/Proxy/error 测试只以 hand-authored hostile object 与 exact stable code/causeRef 为 oracle；不得把被测 raw `TypeError` 文案登记成 expected。
- declaration oracle 把真实 emitted overlay 与 exact `package-info.ts` 复制到 external TS project，直接运行 accepted `node_modules/typescript/bin/tsc` 5.9.3，再用 TypeScript compiler API 独立枚举 emitted declaration 的 public symbols；parse-only/transpile-only 不计通过。
- Mock 只证明 build-time Contract，不证明 npm install、Tauri runtime、Host/Keychain/sandbox/security 或 release durability。

## 6. 行为与边界

### 6.1 并发、幂等、取消与超时

- 同一 planner input 不受 object insertion order、locale、timezone、cwd spelling 或 caller mutation 影响，两次 `generationIdentityDigest`、generated bytes/digests、plan canonical bytes/digest exact 相等。
- complete exact target 的 21 个 header/bytes 均绑定 current `generationIdentityDigest`时，第二次 emit 不调用 write/rename/fsync，不改 file/dir metadata，返回 `outcome=no_op`。
- 同 plan 并发 emitter 可各自 stage，但最多一个 rename 提交；败者清理自己 stage、验证 winner target 的 uniform identity + exact bytes 后返回 no-op。不同 semantic plan 即使所有 export payload 相同，identity header 仍不同；竞争稳定 `ENTRYPOINT_EMIT_CONFLICT`，绝不覆盖。
- caller 以 `abort.signal` 持有 cancel/timeout authority；`abort.code` 必须二选一，因此 emitter 不读取 raw abort reason。每个 write/fsync/rename 前检查；rename 前 abort 清理 stage并返回对应 code，target absent。
- rename 是不可逆 visible commit fence；其后到达的 abort 不再生效。parent-directory fsync 与 target 重验均成功时返回 passed receipt；任一非 abort 的 post-commit I/O/verify failure 则按第 6.2 节失败并 quarantine，不能伪造 success。

### 6.2 部分失败、崩溃与恢复

- 所有 21 files 在 sibling stage 完成前 target 不存在；不允许逐文件直接写 target 后再用 receipt 猜“大概完成”。
- caught pre-commit failure 删除自己 stage；清理不可证明时 `ENTRYPOINT_CLEANUP_FAILED`，整个 scratch quarantine，不生成 passed/partial receipt。
- caught post-commit fsync/verify failure 返回 `ENTRYPOINT_EMIT_FAILED`、不生成 passed receipt，并 quarantine 整根 scratch；即使 target 看起来完整，也不得在该调用或同一 scratch 中降级为 no-op success。
- 进程崩溃后只接受两个 durable observable state：无 target，或一棵可由 21 个 uniform identity header + closed payload 独立重验的 complete target。对 current plan exact 匹配才 no-op，uniform foreign identity 是 conflict，不会因 body 同为 `export {}` 而误判。如有 `.entrypoints-stage-*`、partial/mixed/malformed target、symlink/额外 entry，不在原 scratch resume；隔离/删除整根，新建 OS `mkdtemp` 并使用同一 accepted plan 重跑。
- 该策略保证 repository/package/lock/API baseline 零 partial write，但不宣称对恶意拥有者持续替换 caller-owned scratch path 提供 OS sandbox。

### 6.3 路径和安全边界

- repo root/scratch root 均必须 exact realpath、directory、non-symlink；拒绝 repository→scratch 或 scratch→repository 包含，包括把 broad ancestor 当 scratch。
- generated/source ref 只是有界 repository-relative POSIX path；receipt 只含 generated relative path/digest。
- stage 只在验证过的 external scratch 内创建，与 target 同 filesystem；不允许 OS temp 跨盘 copy-then-replace 冒充 atomic rename。
- emitter 只收到 plan，因此证明的是 closed internal consistency 与 target content identity，不是 plan 签名/来源认证；dispatcher/build owner 必须传入 accepted planner result。恶意 caller 若同时伪造整份 self-consistent plan 与 caller-owned scratch，不在本 build-time atomicity 承诺内。
- input/错误/receipt 不带 secret/body/absolute path。本 generator 是 build-time package governance，不是 Host 安全边界。

## 7. 验收

### 7.1 focused case matrix

test file 必须注册 **恰好 18 个 top-level Vitest case**，title 分别以 `CASE-001`～`CASE-018` 开头且每个 ID 恰好一次；一个 case 可用 table-driven subcase，但不能只靠 comment、source regex 或另一 case 的 incidental assertion 声称覆盖。每行最后一列是必须由该 case 杀死的代表性 mutant，不要求对无限等价变形穷举。

| Case | executable trigger | independent exact oracle | 必杀 mutant |
|---|---|---|---|
| `CASE-001` | 只用 accepted manifest/package/package-info raw bytes及一条 hand-authored root binding 调 planner | literal specifier顺序/21 export key+types+import+environment exact；package top-level exact set/order、root `types`、peer `2.11.1` + optional `true`；1 implemented + 20 unavailable | 17-entry/22-entry、root types漏项、peer range/mandatory、Host增加`node`、任一 unavailable变implemented |
| `CASE-002` | test-owned canonical/hash实现从 raw literal重算全部 preimage，且调用后改写原 bytes/array | 第4.5.1所有pins、21 header/bytes/digest、plan canonical bytes exact；返回值递归frozen，caller mutation不改变结果 | 从product helper/returned digest取expected、identity包含后续digest成环、locale/insertion-order hash、保留alias |
| `CASE-003` | production module + 真实空 external `mkdtemp` emit一次 | scratch success set只含`entrypoints/`；21项都是regular file且size/bytes/header/payload exact；independent fileset/`emitted` receipt digest exact；repo snapshot零写 | 逐文件直写visible target、漏file/dir fsync、额外receipt/sidecar、header/body漂移 |
| `CASE-004` | child A完成emit并退出；全新child B在同scratch重建同plan；另在同进程重复 | 两次均`no_op`、probe transcript无write/mkdir/rename/fsync；target path/type/mode/size/mtime/ctime/bytes不变；source静态无module-scoped `Map`/xattr/sidecar/mtime/env recovery | 只靠process Map、receipt sidecar、mtime或同进程缓存识别no-op |
| `CASE-005` | 两个合作emitter对同一空scratch并发；再让current plan与test独立重算的different-digest self-consistent plan分别先赢一次 | 每轮恰好一个rename success；same plan结果为`emitted+no_op`；different plan loser为`ENTRYPOINT_EMIT_CONFLICT/entrypoint-target`，winner 21 bytes不变；payload相同但header不同 | last-writer-wins、foreign target按相同`export {}`误判no-op、rename loser覆盖winner |
| `CASE-006` | 对accepted manifest每次只施加第7.1.1 `M1～M8`一个mutation | 每项均`ENTRYPOINT_MANIFEST_INVALID/export-manifest`、无plan且fs probe count 0 | 只数21行、sort后接受reorder、忽略extra/schema/target/environment或raw-byte规范 |
| `CASE-007` | 对accepted package每次只施加第7.1.1 `P1～P8`一个mutation并重新pretty-print对应raw bytes | 每项均`ENTRYPOINT_PACKAGE_METADATA_INVALID/package-manifest`、无emit；accepted bytes raw digest仍等pin | 只比较exports、接受wrong/missing/mandatory/range peer、extra/deep/default/top-level或非exact raw bytes |
| `CASE-008` | 对root-only binding每次只施加第7.1.1 `B1～B8`一个mutation；另在external fake repository放置一个同名ambient source但不传binding | B1～B6为`ENTRYPOINT_SOURCE_BINDING_INVALID`，B7～B8为`ENTRYPOINT_EMPTY_IMPLEMENTATION`；ambient file不激活且plan仍1+20 | 扫目录推断binding、接受duplicate/non-root/wrong owner/path/body或把空模块当implemented |
| `CASE-009` | input、binding row、plan与abort各使用accessor/symbol/non-enumerable extra，以及抛fake secret/absolute path的`ownKeys/getOwnPropertyDescriptor/getPrototypeOf/get/has` Proxy和revoked object/array Proxy；再测oversize/non-Uint8Array/fatal UTF-8 | 每个surface返回其owner的bounded `EntrypointGenerationError`；`name/message/code/retryable/causeRef` exact，`String`与enumerable JSON均不含trap/body/path；合法input permutation同plan | raw `TypeError/Error`逃逸、descriptor/prototype漏检、只catch planner顶层、不copy bytes |
| `CASE-010` | 在independent deep copy上分别改identity projection各field class、source ref、identity digest、entry digest/order、plan digest，再独立构造different-digest但self-consistent foreign plan | 非self-consistent mutation全部在首个fs probe前`ENTRYPOINT_PLAN_INVALID/plan`；foreign plan本身可进入competition/target classification；identity preimage无generated/plan/fileset/receipt digest | 信任caller digest、先I/O后验plan、把后续digest塞进identity、拒绝所有self-consistent foreign plan而无法分类conflict |
| `CASE-011` | 表驱动传relative、trailing/`..` non-real、repo-local、repo broad ancestor、temp broad ancestor、另一个real repositoryRoot、existing symlink scratch；在合法scratch放extra/partial/mixed/malformed/wrong-size target、file symlink、Unix-domain socket；调用前后替换可观察component identity | root/path均`ENTRYPOINT_SCRATCH_INVALID`且repo/target bytes不变；wrong-size file在probe transcript中没有该path `readFile`；uniform foreign仅`ENTRYPOINT_EMIT_CONFLICT`；只要求pre/post可观察swap被拒，**不运行也不声称杀死瞬时换入再恢复mutant** | 接受broad/relative/non-real/root不绑定cwd、follow existing symlink/special、size不符仍read正文、删除observable identity recheck |
| `CASE-012` | real `AbortController`分别在调用前、第一文件完成后、final stage-directory fsync后触发cancel/timeout；另在rename probe成功返回后触发late abort | 三个pre-commit schedule返回caller exact code/`entrypoint-stage`、target absent且stage清净；post-rename late abort仍完成scratch fsync+reread并返回exact`emitted` receipt；cleanup reject升级`ENTRYPOINT_CLEANUP_FAILED/cleanup` | 只检查pre-stage、mid/pre-rename漏fence、rename后因late abort回滚或伪造cancel、泄abort reason |
| `CASE-013` | external probe逐一执行第7.1.2 `F1～F8`，并对一个pre-commit fault叠加cleanup reject | F1～F6 target absent且stage清理；F7/F8 target可见但`ENTRYPOINT_EMIT_FAILED`、零passed receipt且test标记整根quarantine/不复用；叠加cleanup为`ENTRYPOINT_CLEANUP_FAILED`；所有raw fault text脱敏 | 漏写/文件fsync/verify/stage-dir fsync/rename/scratch-dir fsync/post-read任一故障，或post-rename失败降级success/no-op |
| `CASE-014` | 四个独立child按第7.1.2 `C1～C4`由probe直接`SIGKILL`，parent只查看durable filesystem并用新child恢复 | C1 target absent；C2/C3只留下stage且旧scratch由parent discard；C4留下complete current target，新child同plan`no_op`；手工partial/mixed/foreign分别discard/discard/conflict；无caught receipt时才允许C4恢复 | 把leftover stage/partial当success、要求process memory、direct-crash complete不no-op、把caught post-rename failure scratch误列为可复用来源 |
| `CASE-015` | probe-copy dynamic import；CLI两种valid argv；invalid empty/extra/reordered/旧`--output`；invalid argv probe；valid CLI首读package-info后probe同size改bytes再由second window读到 | import child fs probe/stdout/stderr均0且exitCode不变；valid stdout exact、stderr empty/exit0；invalid在任何fs probe前`ENTRYPOINT_INPUT_INVALID\n`/exit1；window drift为`ENTRYPOINT_SOURCE_BINDING_INVALID\n`、无retry/write | import时`main()`、先realpath/read后验argv、CLI只读一次、window drift重试、输出raw path/error |
| `CASE-016` | planner Proxy、JSON decoder、每个owner fixed-file read、F1/F7、cleanup与abort注入含同一fake secret、absolute temp path和source prefix | thrown/CLI stdout+stderr/enumerable serialization全文检索均无三段原文；只出现closed code及allowed causeRef；runtime exports仍exact三个 | 保留raw cause/message/stack JSON、CLI打印errno/path/body、某一error branch漏normalize |
| `CASE-017` | package peer分别改`2.11.0`、`^2.11.1`、optional false/缺失；另以hand-authored environment lookup请求Node执行`@prologue/sdk/host/tauri`，以及Node/browser请求root | wrong peer/meta全部metadata error；Host row exact `environments=['tauri']`且state unavailable，Node lookup在任何import/spawn前`not_applicable`；root对Node/browser仍implemented；明确不把本case冒充真实Tauri Host | optional等于any-version、peer range、Node执行Host subpath、resolution/import success升级capability |
| `CASE-018` | 将真实21-file overlay + exact package-info放进external project，direct tsc 5.9.3以`NodeNext/ES2024/strict/declaration/emitDeclarationOnly`运行，再用独立TS API建立program/type checker枚举每个`.d.ts` export | tsc exit0；root API恰好`PACKAGE_NAME,SDK_VERSION`且literal types exact；20 unavailable declaration各0 member；所有21 source首行header被parser视为comment且不形成import/dependency/member；temp output finally删除 | 只parse/transpile、header进入API、unavailable泄member、root漏/多export、用被测plan state代替declaration oracle |

### 7.1.1 closed input mutation tables

每个 mutation 都从 test 内 accepted raw literal fresh copy 开始，一次只改一项；expected 不从被测 parser/plan派生。

| ID | manifest mutation |
|---|---|
| `M1` | 换成历史17-entry set |
| `M2` | 删除最后一行，再增加duplicate root以仍保持21行 |
| `M3` | 交换相邻两个row顺序 |
| `M4` | root row增加unknown key |
| `M5` | schemaVersion改为1 |
| `M6` | `host/tauri.importPath`改成另一个safe path |
| `M7` | `host/tauri.environments`增加`node` |
| `M8` | 分别以table subcase加入BOM、CR、NUL或移除final LF |

| ID | package mutation |
|---|---|
| `P1` | 删除root top-level `types` |
| `P2` | peer改为`2.11.0`或`^2.11.1` |
| `P3` | peer optional改为false或删除meta |
| `P4` | 增加第二peer |
| `P5` | 增加top-level `main` |
| `P6` | 增加deep/wildcard export |
| `P7` | export value增加`default`或交换`types/import` key order |
| `P8` | 改indent/key order、加入CR/BOM或移除final LF但保持JSON语义 |

| ID | binding mutation |
|---|---|
| `B1` | zero rows |
| `B2` | duplicate root row |
| `B3` | 只传一个non-root specifier |
| `B4` | owner改为`ITEM-02` |
| `B5` | path改为absolute、backslash或含`..`的subcase |
| `B6` | source bytes改掉任一expected constant |
| `B7` | source bytes只含blank/comment |
| `B8` | source bytes恰好`export {};\n` |

### 7.1.2 exact fault / crash schedules

probe 必须记录 operation kind、relative target class与调用序号，不记录absolute path/body。每个schedule从fresh external scratch开始；只在下表指定的唯一调用reject/kill，其余都转发真实filesystem。`F1～F8` 是本 WO 的**八类 exact I/O fault**：

| ID | 唯一注入点 | commit侧 |
|---|---|---|
| `F1` | stage `mkdtemp`/首个stage directory creation在delegation前reject | pre |
| `F2` | 第一个generated regular file的write在部分或零byte后reject | pre |
| `F3` | 第一个generated regular file的`FileHandle.sync()` reject | pre |
| `F4` | stage已写完后的第一个verification `readFile` reject | pre |
| `F5` | final stage-root directory的`FileHandle.sync()` reject | pre |
| `F6` | `rename(stage,target)`在delegation前reject | pre |
| `F7` | rename成功后的scratch-root directory `FileHandle.sync()` reject | post |
| `F8` | F7成功后的第一个target verification `readFile` reject | post |

四个crash schedule必须由独立Node child真实终止，不得throw/catch模拟：

| ID | kill point | parent可观察状态 |
|---|---|---|
| `C1` | 第一次stage `mkdtemp` delegation前 | target absent；无passed receipt |
| `C2` | 第一generated file完成write+file fsync+close后 | target absent；可能有partial stage |
| `C3` | final stage-root fsync成功后、rename delegation前 | target absent；complete stage不是accepted target |
| `C4` | rename delegation成功后、scratch-root fsync前 | complete target可能存在；无caught failure/receipt，允许new-process bytes recovery |

### 7.2 Definition of Done

- [ ] `packages/sdk/package.json` bytes/shape 与 21-entry manifest exact，root types 和 exact optional Tauri peer 完整，无 deep/extra export。
- [ ] `package-info.ts` 只含两个 exact constants；root-only source binding 产生 1 implemented + 20 explicit unavailable。
- [ ] module import-safe且runtime named exports恰好class + planner + emitter三个，无test hook/env schedule；`createEntrypointPlan` 纯函数、可独立复算/deep-freeze；`emitEntrypoints` 是唯一 I/O surface。
- [ ] `GenerationIdentity/1` 精确覆盖 accepted raw/normalized manifest、package、source-binding、entry state/path/body-kind/generator schema，且排除所有后续 digest；21 个 header/bytes 自证同一 identity。
- [ ] plan/receipt/preimage/error/version/CLI 均与本页 exact，第 4.5.1 节 pins 全部独立重算通过；旧 `entrypoint-generation-v2`、`--output`/verification-receipt 真相已删除。
- [ ] external emitter 证明 atomic visible target、cross-process no-op、same/different-semantic-plan concurrency、cancel/timeout/I/O/crash/quarantine/recovery；零 sidecar/Map/mtime/xattr/repo-local scratch。
- [ ] focused test 有恰好18个top-level CASE-001～018，使用independent literal/hash/declaration oracle并执行M/P/B、F1～F8、C1～C4 exact schedules；temp-copy只替换唯一FS import needle；不 export test hook、不伪造 Host/release evidence。
- [ ] 第 7.3 节唯一 wrapper exit `0`；Vitest `--no-cache`、direct strict ES2024 tsc、`pnpm-lock.yaml` + `node_modules` entry count/digest zero drift。
- [ ] scoped diff 恰好是第 9.1 节四个 allowlist file；无 package manager、lock/node_modules/artifact/evidence/generated output 变更。

### 7.2.1 Accepted handoff

Sol XHigh 最终独立复审结论为 `ACCEPT`，`unresolved=[]`。执行时使用的 immutable design SHA-256为 `b0eae32f51eb911958bebc18736f3ab0ebce985f8a19f422c9f0c56ee222e0d3`；accepted outputs如下：

| Path | SHA-256 |
|---|---|
| `packages/sdk/package.json` | `1740f9a45a21a27b426198979bbfad33d10da371d4d85fb2652fb71886de6073` |
| `packages/sdk/src/package-info.ts` | `73fbe2beb0757e042ccf9075616c23284ad5c5cf6e33dc0f8323387c2c8442e0` |
| `scripts/generate-entrypoints.mjs` | `d547ac0e27ac45c6c14a3245dcaf2738cb72fc8d70f67bf6466020fd1125959a` |
| `packages/sdk/test/governance/entrypoint-generation.test.ts` | `8c68b2be35bb050c2011f6ce1484c14e86c838b360b85d5781de428eeee54926` |

验收结果：direct Vitest `--no-cache` 为 `18/18 passed`；direct strict ES2024 TypeScript通过；exact wrapper exit `0`。zero-drift snapshot为 `1433` entries，digest=`3db1ad62309f0b98b14a14b1d3ff51ff077157049e8a1cfebb35316d3116be22`。21-entry package truth、current/foreign identity race、F1～F8、C1～C4、Proxy/redaction/path/special-file与hand-authored environment decision oracle均通过。

**Post-acceptance source-conformance note：** 上表 production 三文件 SHA、wire digests、`18/18` 行为与 historical accepted test SHA 保持不变。Architecture scanner 后续发现本 test 的 `CASE-017` runtime export-set oracle 使用 dependency-position nonliteral URL-query import；只能由 `WO-ITEM-01-002-A` 改为已存在 static literal namespace import，并必须重跑本页 focused、strict 与 zero-drift 验收。002-A accepted 前不更改上表 accepted SHA；accepted 后以该 amendment 任务书中的 exact post-amendment SHA 显式 supersede **test source only**，不覆写 production/wire handoff。

### 7.3 唯一 exact validation wrapper

`cwd=/Users/yijunwang/code/prologue`，timeout `180s`，expected exit `0`。验收前必须确认 process Node 恰好 `v24.14.0`；`node_modules/vitest/vitest.mjs` 与 `node_modules/typescript/bin/tsc` 是 regular file，package versions 恰好 `4.1.10` / `5.9.3`。不满足时直接停止，不运行安装/修复。

只运行下面这一个 wrapper；它以 exact `CI=1 NO_COLOR=1`运行两条 CLI、direct installed Vitest `--no-cache` 与 direct installed TypeScript。禁止 `corepack`、`pnpm`、`npm exec`、`npx`、`.bin` wrapper、任何 install/update/lock sync 或删除 `--no-cache`。

```sh
CI=1 NO_COLOR=1 node --input-type=module <<'NODE'
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, readlinkSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const regular = (path) => {
  const stat = lstatSync(path);
  if (!stat.isFile()) throw new Error(`NOT_REGULAR:${relative(root, path)}`);
};
if (process.version !== "v24.14.0") throw new Error("NODE_VERSION_MISMATCH");
regular(join(root, "node_modules/vitest/vitest.mjs"));
regular(join(root, "node_modules/typescript/bin/tsc"));
const vitestPackage = JSON.parse(readFileSync(join(root, "node_modules/vitest/package.json"), "utf8"));
const typescriptPackage = JSON.parse(readFileSync(join(root, "node_modules/typescript/package.json"), "utf8"));
if (vitestPackage.version !== "4.1.10" || vitestPackage.bin?.vitest !== "./vitest.mjs") {
  throw new Error("VITEST_ENTRY_MISMATCH");
}
if (typescriptPackage.version !== "5.9.3" || typescriptPackage.bin?.tsc !== "./bin/tsc") {
  throw new Error("TSC_ENTRY_MISMATCH");
}

function snapshot() {
  const entries = [];
  const visit = (path) => {
    const stat = lstatSync(path, { bigint: true });
    const type = stat.isFile() ? "file" : stat.isDirectory() ? "directory" : stat.isSymbolicLink() ? "symlink" : "other";
    const target = stat.isSymbolicLink() ? readlinkSync(path) : "";
    const rawDigest = stat.isFile() ? createHash("sha256").update(readFileSync(path)).digest("hex") : "";
    entries.push([
      relative(root, path).replaceAll("\\", "/"), type, stat.mode, stat.uid, stat.gid, stat.size,
      stat.mtimeNs, stat.ctimeNs, stat.birthtimeNs, target, rawDigest,
    ].join("\0"));
    if (stat.isDirectory()) for (const name of readdirSync(path).sort()) visit(join(path, name));
  };
  visit(join(root, "pnpm-lock.yaml"));
  visit(join(root, "node_modules"));
  return {
    count: entries.length,
    digest: createHash("sha256").update(entries.join("\n")).digest("hex"),
  };
}

const commands = [
  ["node", ["scripts/generate-entrypoints.mjs", "--verify-only"]],
  ["node", ["scripts/generate-entrypoints.mjs", "--verify-only", "--json"]],
  ["node", ["node_modules/vitest/vitest.mjs", "run", "--no-cache", "packages/sdk/test/governance/entrypoint-generation.test.ts"]],
  ["node", [
    "node_modules/typescript/bin/tsc", "--noEmit", "--pretty", "false", "--strict",
    "--noUncheckedIndexedAccess", "--exactOptionalPropertyTypes", "--useUnknownInCatchVariables",
    "--module", "NodeNext", "--moduleResolution", "NodeNext", "--target", "ES2024", "--lib", "ES2024",
    "--types", "node,vitest", "--allowJs", "--checkJs", "--skipLibCheck", "false",
    "scripts/generate-entrypoints.mjs", "packages/sdk/test/governance/entrypoint-generation.test.ts",
  ]],
];
const before = snapshot();
for (const [program, args] of commands) {
  const result = spawnSync(program, args, {
    cwd: root,
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
    stdio: "inherit",
  });
  if (result.status !== 0 || result.signal !== null) {
    throw new Error(`COMMAND_FAILED:${program} ${args.join(" ")}`);
  }
}
const after = snapshot();
if (before.count !== after.count || before.digest !== after.digest) {
  throw new Error("VALIDATION_WRITE_DETECTED");
}
console.log(JSON.stringify({
  status: "VALIDATION_ZERO_DRIFT",
  entries: after.count,
  snapshotDigest: after.digest,
}));
NODE
```

wrapper 不建 snapshot/evidence file；`atime` 因验收 read 可改变而明确不入 oracle，其余 path/type/mode/uid/gid/size/mtime/ctime/birthtime/symlink-target/file-bytes 与 entry count 必须前后 exact。

## 8. 失败与恢复

- **前置失败：** `WO-ITEM-01-001` 未 `done`、manifest digest 不等或 installed tool preflight 不符，本 WO 零产品写入；不运行 package manager 修复。
- **planner/CLI 失败：** 无 plan/receipt/output、无重试；纠正 input 后再从头调用。
- **emitter pre-commit 失败：** 清理自己 stage，target absent；清理不可证明则整个 scratch quarantine，新 `mkdtemp` 重跑。
- **emitter caught post-commit 失败：** 返回 `ENTRYPOINT_EMIT_FAILED`，不签 passed receipt，整根 scratch quarantine；不得在原 scratch 原地重验后改写为成功。
- **commit 后崩溃：** 新进程重建 current plan 后，只有 complete exact 21-file same-identity target 才 no-op；uniform well-formed foreign identity 是 conflict，其余整根隔离，不自动回放 partial writes。
- **验收失败：** 只保留 allowlist 内便于 review 的代码 diff；不改 manifest/lock/node_modules/需求、不删断言、不用新 dependency 制造通过。
- **Contract 冲突：** 若必须增 specifier、改 package version/toolchain/peer/environment、写 lock、改 generated layout/error/atomicity/owner，停止实现并交回 ITEM-01 design owner；不在代码里建第二真相。

## 9. 开工顺序

### 9.1 唯一 write allowlist

| Path | 操作 | 唯一 owner |
|---|---|---|
| `packages/sdk/package.json` | modify | ITEM-01 / this WO |
| `packages/sdk/src/package-info.ts` | modify | ITEM-01 / this WO |
| `scripts/generate-entrypoints.mjs` | replace | ITEM-01 / this WO |
| `packages/sdk/test/governance/entrypoint-generation.test.ts` | create | ITEM-01 / this WO |

**禁止修改：** `pnpm-lock.yaml`、root `package.json`、`pnpm-workspace.yaml`、`.npmrc`、`tsconfig.base.json`、`node_modules/**`、其他 script/test/source/docs/workflow/API report，以及所有 artifact/evidence/manifest/generated/cache/scratch path。验收临时文件只在 OS temp 并由 test `finally/afterEach` 清理。

### 9.2 执行步骤与下游 handoff

1. 页首保持 `design=ready/execution=ready`；`WO-ITEM-01-001` 已完成验收，执行者仍须逐项核对第 2.2 节 accepted source，不得沿用旧实现猜测。
2. 开工时记录 scoped status/diff，保留共享脏工作树；不回滚他人 patch。
3. 先写 independent test oracle/cases，再替换 package/root source/generator；不保留旧 `--output` 或第二 receipt path。
4. 运行第 7.3 节唯一 wrapper；失败按第 8 节，不运行 corepack/pnpm/npm/npx/install。
5. handoff 只报告：四个 changed files、wrapper/zero-drift 结果、scoped diff/whitespace 和 unresolved；不生成额外证据目录。
6. reviewer 接受后，向 WO-003/004/005/006 交付 accepted v4 design签发、wire `generatorContract=entrypoint-generation-v3` 的 exact `EntrypointPlan/1`、package manifest digest、source-binding set digest、`generationIdentityDigest`、generated file-set digest 和 focused test result。下游只消费，不重建第二 planner。

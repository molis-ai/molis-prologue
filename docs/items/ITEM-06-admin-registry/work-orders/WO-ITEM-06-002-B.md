# WO-ITEM-06-002-B update reducer deterministic invalid rejection correction

> 这是 accepted WO-ITEM-06-002/002-A 的窄 owner correction：只让 registration-owned update reducer 通过既有 `ADMIN_INPUT_INVALID` 表达“exact current 已证明、但 next definition 是确定性无效变更”。它不新增 error code、callback outcome、command/ledger/stored-record schema或public method。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-06` / `ACT-ITEM-06-002-B` |
| Design anchor / revision | `admin-update-reducer-invalid-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 唯一前置 | `WO-ITEM-06-002`、`WO-ITEM-06-002-A` 均已 `done / accepted` |

**完成状态：`ready / done`。** exact两文件correction已实现并通过focused 17/17、strict TypeScript、scoped whitespace及独立代码复审。update prepare现可durable terminalize canonical `ADMIN_INPUT_INVALID`；update apply与create/delete集合保持关闭，未修改fixture或ITEM-05 consumer。

## 1. 功能与目标

current `AdminMutationService.update.prepareNextDefinition` 已允许registration callback返回closed `{outcome:"rejected",error:AdminError}`，但service-local projector与shared-ledger projector/terminal validator的update allowlist都只接受`RESOURCE_NOT_FOUND|RESOURCE_TOMBSTONED|REVISION_CONFLICT`。因此domain在generic owner完成ledger-first、current live与exact revision检查后，无法表达确定性invalid transition：返回`ADMIN_INPUT_INVALID`会被洗成nonterminal `CONTRACT_MISMATCH`，而把检查提前到domain application的额外`get`会绕开ledger-first、吞掉真实get错误并破坏same-key replay call order。

本correction只把既有`ADMIN_INPUT_INVALID / never / fix_input`加入**update prepare rejection** allowlist：

- domain reducer可在收到exact current snapshot后返回fresh factory-built `ADMIN_INPUT_INVALID`；
- shared ledger将它写成prepare-phase `rejected-r1`，resource row与Clock不变；
- same-key/same-fingerprint replay只读terminal ledger并返回同一safe error，不重读resource、不重跑reducer；
- same key/different command fingerprint仍先返回`IDEMPOTENCY_CONFLICT`；
- create/delete/apply allowlist、callback throw/malformed/forged error处理完全不变。

Contract等价的same-definition/no-op是首个consumer，但ITEM-06不解释definition fingerprint、不生成领域issue path，也不把`ADMIN_INPUT_INVALID`专门命名为no-op。

## 2. 必要背景与系统边界

accepted shared ledger已经能把closed `AdminError`写成durable rejected row；缺口不是新状态机，而是update prepare的phase allowlist没有消费CTR-ITEM-06-002早已公开的`ADMIN_INPUT_INVALID`。因此修正必须留在ITEM-06 mutation owner，domain consumer只在其callback与public error projection中使用结果。

## 3. 架构位置与调用链

```text
domain application compiles typed replacement
→ domain repository adapter calls AdminMutationService.update once
→ shared ledger get / conflict / terminal replay
→ exact current live + revision fence
→ registration prepareNextDefinition(current)
   ├─ ready(definition) → existing Clock/intent/resource CAS path
   └─ rejected(ADMIN_INPUT_INVALID) → rejected-r1
→ domain application maps the safe generic error to its own public error/path
```

- ITEM-06仍唯一拥有ledger、phase allowlist、safe AdminError projection与terminal replay。
- Domain registration仍唯一拥有typed reducer、same-definition判定及public error/path projection。
- App不得提交generic Admin error、owner、ledger、Store或callback；本seam仍是internal registration composition。
- 不允许application pre-get、adapter direct Store read、第二ledger、replay flag或用`CONTRACT_MISMATCH`冒充业务invalid。

## 4. 技术逻辑

### 4.1 Surface

`AdminMutationService.update`与`prepareNextDefinition` TypeScript signature保持不变：

```ts
prepareNextDefinition(current: AdminSnapshot<K, T>): Promise<
  | Readonly<{ outcome: "ready"; definition: CanonicalAdminDefinition<K, T> }>
  | Readonly<{ outcome: "rejected"; error: AdminError }>
>;
```

唯一语义修正是update **prepare**允许集合变为：

```text
ADMIN_INPUT_INVALID
| RESOURCE_NOT_FOUND
| RESOURCE_TOMBSTONED
| REVISION_CONFLICT
```

其中`ADMIN_INPUT_INVALID`只能来自exact current/revision fences之后的registration callback。它必须通过既有closed descriptor projection与唯一`createAdminError`重建；message/retry/recovery exact，不能带`causeRef`，optional kind/ref如存在必须与command绑定，`currentRevision`必须absent。forged/subclass/accessor/extra/symbol/Proxy/policy drift仍为fresh nonterminal `CONTRACT_MISMATCH`且ledger absent。

shared allowlist必须改为phase-aware：prepare projector与`validateTerminalErrorAgainstCommand`对`error.phase="prepare"`接受上述集合；apply projector及durable `error.phase="apply"`继续只接受原`RESOURCE_NOT_FOUND|RESOURCE_TOMBSTONED|REVISION_CONFLICT`。不得把`ADMIN_INPUT_INVALID`加入一个prepare/apply共用的宽集合，否则会把prepared之后的invalid apply verdict错误terminalize为rejected-r2。

### 4.2 Durable truth与优先级

1. method/command validation；
2. ledger get：terminal replay或same-key fingerprint conflict先返回；
3. resource get与exact live/revision fence；
4. callback exact一次；
5. callback返回合法`ADMIN_INPUT_INVALID`时，ledger从absent CAS到`rejected revision 1`，error phase=`prepare`；
6. Clock、state projection、resource commit调用0，resource revision/value不变。

ledger key、command fingerprint、`errorJson`字段顺序、codec version和bytes schema不变。现有rejected record codec已经能编码`AdminErrorCode`与policy，因此不修改`errors.ts`、fixture或任何durable preimage。

若ledger rejection commit response丢失，caller以same command/key重试并先读winner；不能在当次调用内猜成功或自动重写。若commit明确失败且无terminal truth，保持原Runtime owner语义。

## 5. Contract

### CTR-ITEM-06-002

- **Surface：** `AdminMutationService.update` signature、callback union、Admin error vocabulary均不变；只扩update prepare的phase allowlist。
- **输入 / 输出：** exact-current registration callback可返回factory-built`ADMIN_INPUT_INVALID`，输出为durable rejected-r1 safe error；resource不变。
- **稳定错误：** same-key replay返回原terminal；fingerprint drift仍`IDEMPOTENCY_CONFLICT`；malformed/forged callback仍nonterminal`CONTRACT_MISMATCH`。
- **Mock / 消费方：** 原17-case focused test与domain registration消费；Contract Admin是首个no-op consumer，但领域issue/path不进入ITEM-06。
- **版本：** command/ledger/error JSON/stored-record/fixture schema继续version 1；不新增error code或callback outcome。

## 6. 行为与边界

### Exact implementation allowlist

只允许修改：

- `packages/sdk/src/kernel/admin/mutation-service.ts`
- `packages/sdk/test/item-06/mutation-service.test.ts`

禁止修改`errors.ts`、commands/stored-record、`FX-ITEM-06-001`、其他ITEM-06 source/test、任何ITEM-05文件、package export/API Report/config/docs。若实现需要新error code、callback outcome、ledger字段或fixture schema，立即停止回到Contract review。

## 7. 验收

保持现有17个top-level `CASE-01..17`与`FX-ITEM-06-001`逐字不变，只在既有update/rejection/replay CASE内增加手写subcase：

- exact live/current callback返回factory-built `ADMIN_INPUT_INVALID`：resource get=1、callback=1、ledger reject commit=1、Clock/resource commit/state projection=0；resource保持原revision/value，ledger exact为rejected-r1/prepare；
- same-key/same-fingerprint replay：ledger get=1，resource get/callback/Clock/commit=0，返回same code/policy且无raw input；
- same key/different typed payload fingerprint：`IDEMPOTENCY_CONFLICT`优先，resource/callback=0；
- create/delete或update apply阶段尝试该code仍不进入本修正；伪造durable apply-phase `ADMIN_INPUT_INVALID`必须被判corrupt，不能作为terminal winner replay；forged/extra/accessor/policy-drift `ADMIN_INPUT_INVALID`仍`CONTRACT_MISMATCH`且不terminalize；
- existing literal create/update intent/receipt/error/ledger fixture assertions继续全绿，证明schema/preimage零漂移。

全部命令`cwd=/Users/yijunwang/code/prologue`、expected exit 0：

```text
["node","node_modules/vitest/vitest.mjs","run","--no-cache",
 "packages/sdk/test/item-06/mutation-service.test.ts"]

["node","node_modules/typescript/bin/tsc",
 "--noEmit","--pretty","false","--strict","--noUncheckedIndexedAccess",
 "--exactOptionalPropertyTypes","--useUnknownInCatchVariables",
 "--verbatimModuleSyntax","--isolatedModules","--noEmitOnError",
 "--forceConsistentCasingInFileNames","--skipLibCheck","false",
 "--target","ES2024","--module","NodeNext","--moduleResolution","NodeNext",
 "--lib","ES2024,DOM,DOM.Iterable","--types","node,vitest","--resolveJsonModule",
 "packages/sdk/src/kernel/admin/commands.ts",
 "packages/sdk/src/kernel/admin/stored-record.ts",
 "packages/sdk/src/kernel/admin/mutation-service.ts",
 "packages/sdk/test/item-06/mutation-service.test.ts"]

["git","diff","--check","--",
 "packages/sdk/src/kernel/admin/mutation-service.ts",
 "packages/sdk/test/item-06/mutation-service.test.ts"]
```

Definition of Done：actual diff恰好两文件；update prepare的service-local projector、shared projector与durable terminal validator接受合法`ADMIN_INPUT_INVALID`，update apply仍拒绝；terminal/replay/call counts exact；forged error仍关闭；17-case focused、strict tsc、scoped diff-check全绿；fixture/error/schema/preimage零改；未决项为无。

## 8. 失败与恢复

- correction前source仍会把该verdict变成`CONTRACT_MISMATCH`；consumer不得预先用额外get或catch-all吞错绕过。
- prepared之后不会再运行prepare callback，因此本verdict只可能形成rejected-r1，不能写rejected-r2或改resource。
- handoff只报告两文件diff、三条direct gate、fixture零改与未决项；不创建checksum/evidence/spec/model绑定或修改consumer。

## 9. 开工顺序

1. 确认页首仍为`ready / ready`且两前置source accepted。
2. 只扩update prepare的service-local allowlist，并把shared projector/terminal validator改为phase-aware；apply集合不变。
3. 在既有17 CASE内补行为subcase，不改fixture。
4. 依次运行三条direct gate并做scoped diff；成功后由owner复审签收。

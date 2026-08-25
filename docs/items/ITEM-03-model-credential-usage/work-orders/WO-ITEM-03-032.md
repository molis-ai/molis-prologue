# WO-ITEM-03-032 Credential module-core detachment

> 在不改变 Credential 生命周期、secret 安全、public surface 或持久化语义的前提下，把 Credential 的 Domain/Application/Ports 收入 Model module-local core，并把通用 Admin、Host 与 conformance 实现归入 adapter/testing。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-032` / `CTR-ITEM-03-002`（行为保持） |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted` |
| 直接前置 | `WO-ITEM-03-025～028/030/031`、`WO-ITEM-06-011`、`WO-ITEM-02-039` 均 `done/accepted` |
| 迁移分类 | `适配复用 + 机械归位`；不复制外部源码 |
| 风险 / 完成等级 | `A`：secret、CAS、tombstone、crash/replay 与 Admin anti-corruption boundary；目标仍为 `internal_implemented` |

## 1. 功能与目标

现有 Credential 生产逻辑已通过行为验收，但仍散落在 `model/domain`、`model/application`、`model/ports` 和顶层 `model/admin-registration.ts`；Domain/Port 还直接依赖 `kernel/admin` 与 Host DTO，conformance factory 也和生产 adapter 混在同一文件。这使 Model core 无法独立组装，也阻塞 Admin 物理归位。

本 WO 完成一条原子迁移：Credential core 只认识 Model-owned DTO/Port，Admin registration 负责翻译通用 Admin receipt/snapshot/error，Tauri adapter 负责翻译 Host secret ingress，conformance factory 进入 `model/testing`。不改变 create/replace/inspect/delete/authorizeUse 的输入输出、错误码、phase/state、step key、secret copy/zeroize、CAS/revision、tombstone、response-loss 或 restart 行为；不修改 package public/API Report，不实现 `WO-ITEM-03-029`，不创建兼容 shim、第二 Store/ledger/decoder。

## 2. 必要背景与系统边界

Credential 的行为由 `CTR-ITEM-03-002` 及 accepted WO-005/005-A/005-B/006 冻结；本 WO 不重写这些事实，只修正物理 owner 与依赖方向。ITEM-06 Admin 仍是通用 mutation/query/delete/freeze 实现 owner，ITEM-02 Host 仍是 secret 最终执行边界，Model Credential 只拥有领域状态机、用例与其所需 semantic Ports。

## 3. 架构位置与调用链

```text
model/public/credential-p0-api
        ↓
model/core/application/credential-admin
        ↓
model/core/domain/credential
model/core/ports/{credential-admin,credential-host}
        ↑                         ↑
model/adapters/credential-admin-registration
model/adapters/credential-host-tauri

model/testing/credential-admin-conformance
        → production registration + Admin conformance kit
```

迁移后删除旧 `domain/credential.ts`、`application/credential-admin.ts`、`ports/credential-admin.ts`、`ports/credential-host.ts` 与顶层 `model/admin-registration.ts`，全仓真实消费者在同一切片换向，不保留 re-export 壳。

## 4. 技术逻辑

`model/core/ports/credential-admin.ts` 精确声明以下 Model-owned seam；不含`list/page`、Admin codec、Store、ledger或raw class：

```ts
export type CredentialAdminPortErrorCode =
  | "input_invalid" | "not_found" | "tombstoned"
  | "revision_conflict" | "idempotency_conflict"
  | "unavailable" | "reconciliation_required";
export interface CredentialAdminPortError extends Error {
  readonly name: "CredentialAdminPortError";
  readonly code: CredentialAdminPortErrorCode;
}
export type CredentialAdminSnapshot = Readonly<{
  ref: ExactRef<"credential">;
  value: Readonly<CredentialDefinitionV1>;
  createdAtMs: number;
  updatedAtMs: number;
}>;
export type CredentialAdminMutationReceipt = Readonly<{
  ref: ExactRef<"credential">;
  snapshot: CredentialAdminSnapshot;
}>;
export type CredentialAdminDeleteReceipt = Readonly<{
  previousRef: ExactRef<"credential">;
  tombstoneRef: ExactRef<"credential">;
  policy: "revoke_on_next_use";
  referenceCountAtCommit: number;
  commandFingerprint: `sha256:${string}`;
  mutationReceiptRef: ExactRef<"admin-mutation-receipt">;
}>;
export type CredentialAdminRegistration = Readonly<{
  create(input: Readonly<{ resourceId: string; definition: Readonly<CredentialDefinitionV1>; idempotencyKey: string }>): Promise<CredentialAdminMutationReceipt>;
  update(input: Readonly<{ ref: ExactRef<"credential">; expectedRevision: number; patch: Readonly<CredentialPatchV1>; idempotencyKey: string }>): Promise<CredentialAdminMutationReceipt>;
  delete(input: Readonly<{ ref: ExactRef<"credential">; expectedRevision: number; idempotencyKey: string }>): Promise<CredentialAdminDeleteReceipt>;
  get(ref: ExactRef<"credential">): Promise<CredentialAdminSnapshot>;
}>;
```

`model/core/ports/credential-host.ts` 继续直接使用 `WO-ITEM-02-039` 归位后由ITEM-02唯一拥有、从Kernel core导出的 `SecretIngress`，不声明Credential alias，也不import Host。adapter 对 accepted `SecureContentHostPort` 做唯一翻译且不额外包装、复制、hash或cache传入Host的secret对象；既有外层对象与`Uint8Array`身份测试必须保持。Credential Domain 的snapshot/delete projection和错误映射只消费上述Model-local DTO/error。

Admin translator映射精确为：`ADMIN_INPUT_INVALID|QUERY_INVALID|RESOURCE_ALREADY_EXISTS|DELETE_NOT_ALLOWED → input_invalid`；`RESOURCE_NOT_FOUND → not_found`；`RESOURCE_TOMBSTONED → tombstoned`；`REVISION_CONFLICT|REF_STALE|FINGERPRINT_MISMATCH → revision_conflict`；`IDEMPOTENCY_CONFLICT → idempotency_conflict`；`RESOURCE_DISABLED|RESOURCE_IN_USE → unavailable`；其余accepted Admin codes、Store/Host/Clock errors、unknown/malformed/accessor/Proxy → `reconciliation_required`。Port error由adapter唯一构造为frozen safe error；core只把七个local code映射回现有Credential稳定码，raw Admin error不得越界。

Adapter必须先closed-validate accepted raw Admin snapshot/mutation/delete完整形状，包括local最终不保留的`owner/state/fingerprint/receiptRef/commandFingerprint/changedFieldsDigest`；ref、digest、timestamp、definition/value与receipt关系任一malformed、accessor、Proxy或非法字段都投影`reconciliation_required`，不能因为local DTO会丢字段就跳过验证。随后只投影上述local字段；snapshot/receipt及嵌套ref/value必须detached、递归frozen，禁止structural cast或直接泄漏raw object。focused测试必须包含被丢弃raw字段的malformed负例，以及返回后尝试修改local receipt/snapshot/value/ref不生效且不改变底层raw对象的负例。

`model/core/index.ts`只named export真实core production surface，不导出adapter/testing。

顶层 `admin-registration.ts` 拆为：

- `model/adapters/credential-admin-registration.ts`：production codecs、单一ledger、query/delete/freeze所需raw registration与上述local projection；export的`createCredentialAdminRegistration`返回local四方法Port。
- `model/testing/credential-admin-conformance.ts`：fixture/factory/调用计数及testing-only conformance依赖。它只调用adapter source-internal `createCredentialAdminCompositionForTesting({owner,store,clock})`，该seam exact返回`{rawRegistration,storedRecordCodec}`并与production `createCredentialAdminRegistration`共用同一次底层composition；不得复制codec/ledger/Store/owner或让production import testing。

生产 adapter 不得 runtime import `model/testing` 或全局 `src/testing`；测试 factory 可以依赖 production adapter，但不得成为生产入口。

## 5. Contract

`CTR-ITEM-03-002` 的 public Credential surface、Credential状态机、stable error、secret one-way ingress、receipt/digest 与 idempotency 继续逐字段有效。本 WO 新冻结的 internal seam 仅是 Model-owned Admin/Host DTO 与 Port；其字段必须与 Application 实际消费事实一一对应，adapter closed-decode raw Admin/Host output后再投影。版本、package export与 runtime capability truth 均不变。

### CTR-ITEM-03-002

- **Surface：** public `CredentialP0ApiV1` 及 internal `CredentialAdminService` 方法集合不变；新增的物理 core index 只投影同一真实实现，adapter/testing 不进入 package public。
- **输入 / 输出：** create/replace/inspect/delete/authorizeUse 的既有 closed input、Credential snapshot/mutation/use receipt 不变；Model-local Admin/Host Port 只搬运这些用例已消费的稳定事实。
- **稳定错误：** `CREDENTIAL_INVALID|CREDENTIAL_NOT_FOUND|CREDENTIAL_UNAVAILABLE|CREDENTIAL_REVISION_CONFLICT|REAUTH_REQUIRED|IDEMPOTENCY_CONFLICT|RECONCILIATION_REQUIRED` 及 retry/recovery 映射不变。
- **Mock / 消费方：** production credential Admin registration、Tauri SecureContent adapter、Model Resolution credential adapter、Credential public facade；conformance factory 只在 `model/testing` 消费 production adapter。
- **版本：** Credential schema、registration、digest、receipt、Host command 与 package API 版本全部不变；本 WO 只改变 source topology 与 internal dependency direction。

## 6. 行为与边界

create/replace/delete 的 durable phase、revision CAS、response-loss显式重进、concurrent winner、tombstone与Host effect调用数必须与迁移前基线一致。任何 secret working copy继续在 `finally` 归零，caller buffer不变；日志、错误、fixture expected不得出现secret正文。未装配、Host unavailable、malformed raw output与unknown outcome仍按既有稳定码 fail closed。

## 7. 验收

Allowlist：

```text
packages/sdk/src/model/domain/credential.ts
packages/sdk/src/model/application/credential-admin.ts
packages/sdk/src/model/ports/credential-admin.ts
packages/sdk/src/model/ports/credential-host.ts
packages/sdk/src/model/admin-registration.ts
packages/sdk/src/model/core/domain/credential.ts
packages/sdk/src/model/core/application/credential-admin.ts
packages/sdk/src/model/core/ports/credential-admin.ts
packages/sdk/src/model/core/ports/credential-host.ts
packages/sdk/src/model/core/index.ts
packages/sdk/src/model/adapters/credential-admin-registration.ts
packages/sdk/src/model/adapters/credential-host-tauri.ts
packages/sdk/src/model/adapters/model-resolution-credential.ts
packages/sdk/src/model/testing/credential-admin-conformance.ts
packages/sdk/src/model/public/credential-p0-api.ts
packages/sdk/test/item-03/credential-admin.test.ts
packages/sdk/test/item-03/credential-admin-conformance.test.ts
packages/sdk/test/item-03/credential-host.test.ts
packages/sdk/test/item-03/credential-p0-api.test.ts
packages/sdk/test/item-03/model-resolution-adapters.test.ts
packages/sdk/test/item-03/model-resolution.test.ts
packages/sdk/test/item-03/model-core-boundary.test.ts
packages/sdk/test/fixtures/item-06/write-owner-violations-v1.json
docs/items/ITEM-03-model-credential-usage/{README.md,plan.md,contract.md,behavior.md}
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-032.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

只允许为真实旧路径 consumer 更新 import/source-oracle；若发现 allowlist 外 production consumer，先把精确路径补入本 WO 再修改，不用 shim 绕过。

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-03/credential-admin.test.ts \
  packages/sdk/test/item-03/credential-admin-conformance.test.ts \
  packages/sdk/test/item-03/credential-host.test.ts \
  packages/sdk/test/item-03/credential-p0-api.test.ts \
  packages/sdk/test/item-03/model-resolution-adapters.test.ts \
  packages/sdk/test/item-03/model-resolution.test.ts \
  packages/sdk/test/item-03/model-core-boundary.test.ts \
  --maxWorkers=1 --fileParallelism=false
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03 --maxWorkers=1 --fileParallelism=false
node node_modules/typescript/bin/tsc --noEmit --noEmitOnError --pretty false \
  --target ES2024 --lib ES2024,DOM,DOM.Iterable \
  --module NodeNext --moduleResolution NodeNext --strict \
  --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables \
  --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames \
  --resolveJsonModule --skipLibCheck false --types node \
  packages/sdk/src/model/core/domain/credential.ts \
  packages/sdk/src/model/core/application/credential-admin.ts \
  packages/sdk/src/model/core/ports/credential-admin.ts \
  packages/sdk/src/model/core/ports/credential-host.ts \
  packages/sdk/src/model/core/index.ts \
  packages/sdk/src/model/adapters/credential-admin-registration.ts \
  packages/sdk/src/model/adapters/credential-host-tauri.ts \
  packages/sdk/src/model/adapters/model-resolution-credential.ts \
  packages/sdk/src/model/testing/credential-admin-conformance.ts \
  packages/sdk/src/model/public/credential-p0-api.ts
node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false
node scripts/check-write-owners.mjs
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-06/write-owner.test.ts --maxWorkers=1 --fileParallelism=false
node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
node scripts/build-sdk-rc.mjs --scratch '<fresh canonical repository-external root>' --build-id item-03-032-credential-core
node scripts/test-clean-consumer.mjs --candidate-root '<same external root>' --candidate-build-id item-03-032-credential-core --candidate-locator-ref '<builder stdout rcCandidateLocatorRef literal>'
```

`model-core-boundary.test.ts`必须以TypeScript AST+module resolution证明：旧五path/specifier/unresolved import为零；core resolved target exact whitelist为`model/core/**`、`kernel/core/**`、`kernel/identity.ts`、`kernel/sha256.ts`，并显式拒绝`kernel/admin/**`、Host、Storage、adapter/testing/composition；production→testing为零；Admin/Host translator各唯一；raw Admin DTO/error declaration不在core；SecretIngress declaration全仓唯一且core使用Kernel owner；mutation/delete/snapshot projector和registration/testing composition factory各唯一，并用foreign static/dynamic/import-equals/require/alias/unresolved与duplicate declaration/factory mutants证明gate会失败。

DoD：旧五路径及其 import/shim 为零；Model core 对 `kernel/admin`、Host、Storage、adapter、testing、composition 的边为零；production testing runtime edge 为零；Admin/Host 各只有一个 translator；public/API、phase/state、receipt/digest、Store/Clock 调用数、secret scan、并发/restart 全部保持；RC build 与 clean-installed 21-specifier consumer 通过；fresh A 级 scoped review 的 Blocker/P1 为零。完成只关闭 Credential topology，不解冻 029。

## 8. 失败与恢复

任何需要修改公共 Contract、Host command、Admin generic state、wire/digest、secret plaintext 处理或 recovery 决策的情况立即停止，回到设计。不能用 structural cast 隐藏未验证的 raw Admin graph；adapter 必须显式投影所需字段并保持 closed error mapping。

回滚只恢复本 WO 的路径迁移与 translator，不触碰已 accepted 的 Admin、Host、Catalog、Resolution 或 Usage 实现；不能保留旧路径 shim 作为回滚手段。

## 9. 开工顺序

1. 冻结旧 public/API、Credential focused 行为与 import graph；2. 定义 Model-local Port DTO/error；3. 搬入 Domain/Application/Ports并改 core index；4. 拆 production Admin adapter与testing conformance；5. 更新全部真实consumer并删除旧路径；6. 跑 focused/full/static/RC/clean-consumer 门；7. fresh A级review；8. 主Session同步状态并创建精确checkpoint。

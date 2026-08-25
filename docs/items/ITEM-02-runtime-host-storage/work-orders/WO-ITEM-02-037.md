# WO-ITEM-02-037 Schema direct-IPC namespace fence

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-02` / `ACT-ITEM-02-037` / `CTR-ITEM-02-025` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：focused与all-targets、architecture/API/docs/diff通过；fresh A级review Blocker/P1/P2=`0/0/0` |
| 直接前置 | `WO-ITEM-02-006-C/008` 均 `done/accepted` |
| 风险 / review | `A`；default ACL 下的 schema authority / direct Tauri IPC |
| 迁移分类 | `全新修复`：补齐现有 TS validator 与 recovery handler 已有、普通 Rust handler 缺失的同一 namespace fence |

## 1. 功能与目标

关闭普通 `schema_inspect_v1` / `schema_apply_v1` 直接 Tauri IPC 可以绕过 TS validator、对同一 attested owner 的任意 safe namespace读写 `schema_state` 的缺口。两条普通 Rust handler必须在任何 schema read、Clock授权、lease检查或mutation之前验证：

```text
namespace == owner_digest(attested appId + ownerSubjectId)
```

本WO不扩展module schema migration；`item04-storage`等module namespace不得通过public Schema Port安装。它只恢复accepted tenant runtime-schema边界，并作为修订后`WO-ITEM-04-024`的安全前置。

## 2. 必要背景与系统边界

当前`packages/sdk/src/storage/schema-migration.ts#snapshotSchemaApplyInput`与Rust recovery inspect branch已做上述相等检查，但普通Rust inspect/apply没有；两command又属于default ACL。标准TS调用不会命中，直接IPC却可以在attestation后写入任意namespace marker。这不会取得foreign owner数据，但会伪造module/内部schema readiness，破坏一个namespace一个权威的边界。

唯一修复位置是`crates/prologue-host-tauri/src/lib.rs`普通schema handlers。禁止修改storage `schema::apply/inspect`的crate-internal通用能力，因为Rust内部测试和未来物理owner仍需显式namespace；authority必须在Host边界收口。

## 3. 架构位置与调用链

```text
direct Tauri IPC
→ closed schema command decoder
→ attested owner digest
→ namespace equality fence
→ existing schema identity / Clock / lease / storage owner
```

标准TS adapter与Runtime migration coordinator保持不变；本修复只确保绕过TS直接调用Rust handler时也经过同一authority verdict。Storage继续只接收Host已授权的显式namespace，不获得Tauri或owner attestation职责。

## 4. 技术逻辑

普通inspect在解析owner并完成attestation后、调用`schema::inspect`前比较namespace；普通apply在server fingerprint、identity preflight、Clock与`schema::apply`前做同一比较。两处复用既有owner digest值，不新增validator、namespace registry或错误owner。测试以direct handler/Tauri边界构造合法attested owner，分别观察mismatch与canonical path；不得通过TS调用自证。

### 文件范围

允许修改：

```text
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/tests/item_02_schema_namespace.rs
crates/prologue-host-tauri/tests/plugin_contract.rs
docs/items/ITEM-02-runtime-host-storage/README.md
docs/items/ITEM-02-runtime-host-storage/plan.md
docs/items/ITEM-02-runtime-host-storage/contract.md
docs/items/ITEM-02-runtime-host-storage/behavior.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-037.md
```

禁止修改Storage schema实现、TS Host/Schema Port、bridge/protocol/ACL/build/Cargo/lock、Runtime lifecycle/catalog、public/API或任意ITEM-04产品行为。`lib.rs`只允许两个普通schema handler的同一窄fence；`plugin_contract.rs`只允许把既有schema apply回归的literal namespace机械替换为同一attested owner digest。不得夹带当前04-024 command实现。

## 5. Contract

### CTR-ITEM-02-025

- **Surface：** existing `schema_inspect_v1` / `schema_apply_v1` wire与`SchemaMigrationHostPort`不变；只补Host-private authorization fence。
- **输入 / 输出：** attested owner的canonical namespace继续原样inspect/apply；任何其他namespace统一`RUNTIME_OPTIONS_INVALID`，无safeRef/currentRevision或raw namespace回显。
- **控制顺序：** closed payload与owner shape → attested owner digest → namespace equality → 既有identity preflight/Clock/lease/schema逻辑。namespace mismatch时Clock、lease、schema read/write与idempotency row effect均为0。
- **兼容：** 标准Runtime catalog、`runtime-schema` lease/fingerprint、same-key replay、recovery inspect、Memory parity、wire/API均不变。
- **版本：** authorization correction，不改变protocol/schema版本。
- **稳定错误：** namespace不等于attested owner digest时统一返回`RUNTIME_OPTIONS_INVALID`；错误只携带安全、稳定上下文，不回显raw namespace、owner subject、SQL、Clock或lease事实。
- **Mock / 消费方：** Memory/Mock继续消费既有`SchemaMigrationHostPort`且不新增能力；真实消费者是Runtime schema migration coordinator，direct IPC测试仅作为Host authority oracle。

## 6. 行为与边界

canonical owner namespace保持既有inspect/apply/replay结果。arbitrary safe namespace、known module namespace、changed app/owner digest都在Clock/schema effect前同形拒绝；不存在“读允许、写拒绝”或普通/recovery分支不一致。错误不得含raw namespace、owner subject、SQL、Clock或lease事实。

## 7. 验收

新增direct handler/IPC oracle至少覆盖：canonical owner namespace inspect/apply继续成功；arbitrary safe namespace与`item04-storage`在inspect/apply均`RUNTIME_OPTIONS_INVALID`；拒绝发生在Clock与schema effect前；mismatch后canonical调用仍成功；reopen无foreign marker。既有schema apply identity/fence/receipt回归必须通过。

```bash
cargo test --locked --manifest-path crates/Cargo.toml \
  -p tauri-plugin-prologue-host --test item_02_schema_namespace \
  -- --test-threads=1

cargo test --locked --manifest-path crates/Cargo.toml \
  -p tauri-plugin-prologue-host --test plugin_contract \
  schema_apply_uses_runtime_schema_lease_and_current_fence \
  -- --exact --test-threads=1

cargo test --locked --manifest-path crates/Cargo.toml \
  -p prologue-storage --test storage_conformance \
  schema_apply_identity_fence_and_receipt_are_aligned \
  -- --exact --test-threads=1

cargo check --locked --manifest-path crates/Cargo.toml \
  -p tauri-plugin-prologue-host --all-targets

node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

fresh A级review只消费本WO、两个scoped source diff与测试结果；Blocker/P1清零后accepted。不得用TS validator测试替代direct Rust边界证据。

## 8. 失败与恢复

namespace mismatch没有durable effect，caller不能通过换Clock/fence/key重试绕过，只能修正namespace。Host transport或storage failure继续沿既有safe error；本WO不自动恢复或修复schema。进程在比较前后退出都不会留下新状态；canonical runtime migration仍由既有retained receipt恢复。

## 9. 开工顺序

先冻结direct mismatch effect=0 oracle，再在普通inspect/apply插入同一fence，随后跑direct测试、既有schema Host/Storage回归、all-targets与architecture/API/docs/diff，最后做fresh A级review。accepted后单独checkpoint并把04-024恢复为ready。

### 停止线

若修复需要新增command/ACL、改变namespace grammar、开放module namespace、修改schema storage/lease/fingerprint、改变public错误或碰04-024产品代码，立即停止并回Contract review。完成后单独checkpoint，再恢复04-024；不得把两个WO混成一个提交。

# WO-ITEM-13-001 — Authorized-root lifecycle

> 本 Work Order 只实现authorized-root lifecycle语义与native authority。ITEM-02拥有shared Tauri transport/registration/ACL；后续root guard、file/command/script、public facade与产品UI不在本任务。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-13` / `ACT-ITEM-13-001` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | `accepted`；五条direct gate、真实macOS selected/cancel smoke与fresh scoped review全部通过 |
| 优先级 / Milestone | `P0` / `M3` |
| 已完成前置 | `WO-ITEM-02-008-A` docs-only topology delegation `done/accepted`；授权本WO exact 22-file union owner |
| 迁移分类 | `适配复用`：保留Adeptify native chooser、opaque ref、inspect/reauthorize方向；重做ExactRef、grant authority、revoke、restart、closed codec与安全错误；不复制源码 |

## 1. 功能与目标

交付一个internal `AuthorizedRootPort`：只有显式获得`prologue-host:authorized-root` ACL的trusted Runtime才能打开原生目录选择器；Rust Host持有canonical absolute path/native handle与grant authority，JS只获得`ExactRef<"authorized-root">`（含唯一revision）、安全显示名、purpose和capabilities。支持request、inspect、reauthorize、revoke、same-key replay与process restart后显式reauth，不把path当JS authority。

用户结果：用户可选择/取消目录；成功grant在当前Host process内可检查、换目录或撤销；Host restart后旧grant永不自动恢复，必须再次打开native chooser。取消不是异常，不产生grant或revision变化。

## 2. 必要背景与系统边界

Accepted ITEM-02 current source是exact 16 commands / 6 capabilities / default16，`PrologueHost`、TS bridge、Rust constants/plugin handler、`build.rs`与ACL都没有root入口，Cargo也没有native chooser dependency。旧三文件Plan因此不可执行；`WO-ITEM-02-008-A` docs-only correction已`done/accepted`：新capability=`authorized-root@1`、四个typed commands、explicit-only permission=`prologue-host:authorized-root`，existing default16不变，并把shared16（含已被`plugin_contract.rs` include的`permissions/default.toml`）+semantic6 exact union22统一委托给本WO一次串行实现。本WO只获该delegated union owner，不另建default-ACL或picker-runner事实源。

本WO唯一source owner是root type/codec/state machine。它不实现或冻结ACT002+的path dereference、canonical touch guard、sensitive-root policy、file/process/script、Policy/Approval ledger、Host public API、App profile/Admin/UI、persistence或second Store。真实消费者是后续ITEM-13 root guard及ITEM-12 WO-005的authorized-root ref binding；两者不得反向扩张本slice。

Native chooser固定为Rust direct `rfd = "=0.17.2"` macOS folder picker；dependency/lock与plugin registration由ITEM-02 correction写入shared files。本WO不使用Tauri dialog JS plugin、不接受JS absolute path/preconfiguration，不vendor/copy Adeptify代码。

## 3. 架构位置与调用链

```text
trusted Runtime composition（捕获accepted Host identity/session）
→ internal AuthorizedRootPort
→ ITEM-13 TS closed input + wire decoder
→ ITEM-02 typed bridge / explicit root ACL / registration skeleton
→ ITEM-13 Rust typed handler
→ native folder chooser
→ canonicalize + process-private grant/idempotency state
→ bounded safe outcome / stable error
```

Shared registration skeleton只做Host-owned transport并委托本WO四个handler，不实现grant语义。本WO虽获授权修改manifest/bridge/plugin/ACL/Cargo shared topology，但只能在exact union22内串行接线；不得沿用授权修改ITEM-02其他source。JS adapter不接收owner/path/native handle，也不导出public package subpath；attested owner/session由已建立的Host transport闭包捕获，caller payload不能自报身份。

## 4. 技术逻辑

### 4.1 Closed validation与authority

- 输入必须是detached plain object、schemaVersion=`1`、无unknown key；idempotency key沿accepted Host safe ASCII `1..256` bytes。
- `read-context` capabilities exact=`["read"]`；`agent-workspace`只允许canonical tuple `["read"]`、`["read","write"]`或`["read","write","execute"]`，不得duplicate/reorder/补默认值。
- chooser只返回Host-private path。Host在publish前解析真实canonical existing directory并拒绝filesystem root；display name只取最后component，NUL/control/separator或UTF-8超过255 bytes时返回常量`Selected folder`，从不返回父路径。
- authority是Rust process-private row `(attested owner/session, exact root id, revision, canonical path, purpose, capabilities, state)`，不是ref bytes。ID由Host CSPRNG生成；所有输出由TS decoder重新closed校验、detached copy并deep-freeze。

### 4.2 控制顺序与状态

1. closed validate/copy输入；invalid时chooser/state call=0。
2. 在`(owner/session, method, idempotencyKey)`查process-private retained result：same fingerprint返回byte-equivalent outcome且chooser=0；changed fingerprint=`ROOT_IDEMPOTENCY_CONFLICT`且state=0。
3. 获取single native-chooser gate，打开folder picker；user cancel返回frozen `{kind:"cancelled"}`并retained，grant row=0。
4. request成功创建random id、revision=`1`、state=`active`；inspect只读current row。
5. current-process reauthorize要求active exact ref+expectedRevision；selected后same id revision+1且old revision stale，cancel保持old row完全不变。
6. restart不恢复path、grant row或idempotency result。unknown canonical old ref的inspect返回`reauthorization-required/host-restarted-or-unknown`；reauthorize必须重开chooser，成功生成new random id revision=`1`，不能声称延续old authority。
7. revoke要求current active revision；一次linearization写tombstone并返回receipt，future inspect为`reauthorization-required/revoked`，future root use=`ROOT_GRANT_REVOKED`；same-key replay不增加revision。

同一root与chooser gate串行；不同inspect可并行只读snapshot。Proxy/getter/thenable/raw Rust/transport异常只投影bounded safe error，不枚举、不拼接、不附带path/cause/stack。Native picker unavailable在state变更前失败；response loss只能用same key在同process replay，restart后禁止自动重开picker或猜成功。

### 4.3 Real picker proof / main-thread runner

rfd `=0.17.2` macOS `FileDialog::pick_folder()`是sync AppKit调用。Cargo libtest `#[test]` worker是NonWindowed且不是process main thread；`--test-threads=1`不能改变这一点，worker会panic。禁止新增测试文件、用scripted/mock picker替代真实UI、跳过真实selected/cancel，或改Gate4 argv。

复用既有`crates/prologue-host-tauri/tests/item_13_authorized_root_lifecycle.rs`。同一串行diff必须在已列入shared16的`crates/prologue-host-tauri/Cargo.toml`登记：

```toml
[[test]]
name = "item_13_authorized_root_lifecycle"
path = "tests/item_13_authorized_root_lifecycle.rs"
harness = false
```

该文件改为`fn main()` custom runner，在process main thread派发既有suite，不再使用libtest `#[test]`/`#[ignore]` worker：

- 普通Gate2 / VAL-ITEM-13-007（workspace `--all-targets`；Cargo 1.96只转发`--test-threads=1`）：执行既有14 fixture literal + 6 named mutant，只用scripted picker；rfd/native dialog call=0。
- 真实selected/cancel只在以下三项同时成立时执行：argv含exact `real_macos_root_picker_smoke`、argv含`--ignored`、`PROLOGUE_RUN_REAL_ROOT_PICKER_SMOKE=1`。此时在main thread调用既有`AuthorizedRootState::production()`，提示操作者先选一个non-root folder、再cancel第二次dialog，并断言selected/cancel与JS/path canary=0。Gate4 argv保持不变，可人工操作。任一conjunct缺失则fail closed且不打开dialog。

`--ignored`是该custom runner的smoke-conjunction token，不是libtest ignore。scripted picker只证明状态机，不能替代该smoke。

## 5. Contract

### CTR-ITEM-13-001

**Surface：** internal `AuthorizedRootPort` schema 1，提供`requestGrant`、`inspect`、`reauthorize`、`revoke`；不新增public export、generic invoke、path dereference或approval接口。

**输入 / 输出：** exact types如下；所有返回值detached/deep-frozen，`safeDisplayName`有界且绝不含absolute path。

```ts
type RootPurpose = "agent-workspace" | "read-context";
type RootCapability = "read" | "write" | "execute";
interface RootGrantV1 { readonly schemaVersion: 1; readonly rootRef: ExactRef<"authorized-root">; readonly purpose: RootPurpose; readonly capabilities: readonly RootCapability[]; readonly safeDisplayName: string; }
type RootSelectionOutcomeV1 = Readonly<{kind:"selected"; grant:RootGrantV1}> | Readonly<{kind:"cancelled"}>;
interface RequestRootGrantInputV1 { readonly schemaVersion: 1; readonly purpose: RootPurpose; readonly capabilities: readonly RootCapability[]; readonly idempotencyKey: string; }
interface ReauthorizeRootInputV1 extends RequestRootGrantInputV1 { readonly rootRef: ExactRef<"authorized-root">; readonly expectedRevision: number; }
interface InspectRootInputV1 { readonly schemaVersion: 1; readonly rootRef: ExactRef<"authorized-root">; }
type RootSnapshotV1 = Readonly<{kind:"active"; grant:RootGrantV1}> | Readonly<{kind:"reauthorization-required"; rootRef:ExactRef<"authorized-root">; reason:"revoked"|"host-restarted-or-unknown"}>;
interface RevokeRootInputV1 { readonly schemaVersion: 1; readonly rootRef: ExactRef<"authorized-root">; readonly expectedRevision: number; readonly idempotencyKey: string; }
interface RootRevocationReceiptV1 { readonly schemaVersion: 1; readonly rootRef: ExactRef<"authorized-root">; readonly revokedRevision: number; readonly state:"revoked"; }
interface AuthorizedRootPort { requestGrant(input:RequestRootGrantInputV1):Promise<RootSelectionOutcomeV1>; reauthorize(input:ReauthorizeRootInputV1):Promise<RootSelectionOutcomeV1>; inspect(input:InspectRootInputV1):Promise<RootSnapshotV1>; revoke(input:RevokeRootInputV1):Promise<RootRevocationReceiptV1>; }
```

**稳定错误：** `ROOT_INPUT_INVALID`、`ROOT_NATIVE_PICKER_UNAVAILABLE`、`ROOT_SELECTION_DENIED`、`ROOT_GRANT_REQUIRED`、`ROOT_GRANT_REVOKED`、`ROOT_REVISION_CONFLICT`、`ROOT_IDEMPOTENCY_CONFLICT`、`ROOT_PROTOCOL_INVALID`。Context只允许safe operation、bounded ref摘要、expected/actual revision；无path/native handle/raw cause/stack。Cancel不是error。

**Mock / 消费方：** TS fixture scripted chooser/clockless process epoch与Rust injected chooser验证同一状态机；Mock不得声称真实native dialog/path isolation，也不得替代第4.3节真实selected/cancel smoke。直接consumer为ITEM-13 ACT002 root guard与ITEM-12 WO-005 authorized-root binding；App只经受ACL保护的native flow获得safe summary。

**版本：** schema=`1`、capability=`authorized-root@1`、ExactRef validator复用accepted Kernel source且不复制grammar。新增purpose/capability、跨restart恢复、persist path、改变cancel/revision/ACL/public surface均须ITEM-02+13 Contract/security review。

## 6. 行为与边界

Execution exact allowlist是WO-ITEM-02-008-A明确委托的union 22 files，无glob/duplicate：

1. `packages/sdk/src/host/contract.ts`
2. `packages/sdk/src/host/manifest.ts`
3. `packages/sdk/src/host/tauri/bridge.ts`
4. `packages/sdk/src/host/tauri/adapter.ts`
5. `packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts`
6. `crates/Cargo.toml`
7. `crates/Cargo.lock`
8. `crates/prologue-host-contract/src/lib.rs`
9. `crates/prologue-host-contract/tests/fixtures/protocol-v1.bundle.json`
10. `crates/prologue-host-contract/tests/protocol_v1.rs`
11. `crates/prologue-host-tauri/Cargo.toml`
12. `crates/prologue-host-tauri/build.rs`
13. `crates/prologue-host-tauri/permissions/authorized-root.toml`
14. `crates/prologue-host-tauri/permissions/default.toml`
15. `crates/prologue-host-tauri/src/lib.rs`
16. `crates/prologue-host-tauri/tests/plugin_contract.rs`
17. `packages/sdk/src/agent/ports/authorized-root-port.ts`
18. `packages/sdk/src/host/tauri/authorized-root.ts`
19. `crates/prologue-host-tauri/src/authorized_root.rs`
20. `packages/sdk/test/fixtures/item-13/authorized-root-lifecycle.v1.json`
21. `packages/sdk/test/item-13/p0/authorized-root-lifecycle.test.ts`
22. `crates/prologue-host-tauri/tests/item_13_authorized_root_lifecycle.rs`

`permissions/default.toml`随shared16进入本union：保持accepted exact16，与root4 disjoint；`plugin_contract.rs`已include该路径，不得在union外另写default-ACL。第11项必须登记第22项的`[[test]] harness=false`；第22项只复用既有文件做main-thread custom runner。

Implementation顺序固定semantic6→shared16→full gates，但全部属于本WO同一串行diff；不得把中间未注册/未编译状态交给第二owner。本WO hard deny：`packages/sdk/src/host/tauri.ts`、barrel/public facade/package exports/API report、profile/Admin、App/Tauri capability consumer、approval/policy ledger、root_guard/file/process/persistence、ITEM-12、ITEM-33/34、vendor登记以外的copy、新增测试文件。

## 7. 验收

Fixture schema=`item-13-authorized-root-lifecycle/1`，closed exact 14 cases：`request-read-context`、`request-workspace-write`、`invalid-capability-tuple`、`cancel-zero-row`、`request-replay`、`request-idempotency-conflict`、`inspect-active`、`reauthorize-same-process`、`reauthorize-cancel-preserves-old`、`revoke-invalidates-old`、`revoke-replay`、`restart-inspect-requires-reauth`、`restart-reauth-new-id-rev1`、`protocol-proxy-redaction`。每行必须消费expected outcome/code、chooserCalls/stateRows/revision/idRelation；不得只计数。

Named mutants exact 6并逐一被行为断言kill：`MUT-ROOT-DEFAULT-WRITE`、`MUT-CANCEL-CREATES-ROW`、`MUT-REPLAY-OPENS-PICKER`、`MUT-REAUTH-REUSES-OLD-REVISION`、`MUT-RESTART-RESTORES-PATH`、`MUT-ERROR-LEAKS-PATH`。

`cwd=/Users/yijunwang/code/prologue`，expected exit 0：

1. `["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts","packages/sdk/test/item-13/p0/authorized-root-lifecycle.test.ts"]`
2. `["cargo","test","--locked","--manifest-path","crates/Cargo.toml","--workspace","--all-targets","--","--test-threads=1"]`
3. `["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--noEmitOnError","--forceConsistentCasingInFileNames","--skipLibCheck","false","--target","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--lib","ES2024,DOM,DOM.Iterable","--types","node,vitest","packages/sdk/src/host/contract.ts","packages/sdk/src/host/manifest.ts","packages/sdk/src/host/tauri/bridge.ts","packages/sdk/src/host/tauri/adapter.ts","packages/sdk/src/agent/ports/authorized-root-port.ts","packages/sdk/src/host/tauri/authorized-root.ts","packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts","packages/sdk/test/item-13/p0/authorized-root-lifecycle.test.ts"]`
4. `["env","PROLOGUE_RUN_REAL_ROOT_PICKER_SMOKE=1","cargo","test","--locked","--manifest-path","crates/Cargo.toml","-p","tauri-plugin-prologue-host","--test","item_13_authorized_root_lifecycle","real_macos_root_picker_smoke","--","--ignored","--nocapture","--test-threads=1"]`
5. `["git","diff","--check","--","packages/sdk/src/host/contract.ts","packages/sdk/src/host/manifest.ts","packages/sdk/src/host/tauri/bridge.ts","packages/sdk/src/host/tauri/adapter.ts","packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts","crates/Cargo.toml","crates/Cargo.lock","crates/prologue-host-contract/src/lib.rs","crates/prologue-host-contract/tests/fixtures/protocol-v1.bundle.json","crates/prologue-host-contract/tests/protocol_v1.rs","crates/prologue-host-tauri/Cargo.toml","crates/prologue-host-tauri/build.rs","crates/prologue-host-tauri/permissions/authorized-root.toml","crates/prologue-host-tauri/permissions/default.toml","crates/prologue-host-tauri/src/lib.rs","crates/prologue-host-tauri/tests/plugin_contract.rs","packages/sdk/src/agent/ports/authorized-root-port.ts","packages/sdk/src/host/tauri/authorized-root.ts","crates/prologue-host-tauri/src/authorized_root.rs","packages/sdk/test/fixtures/item-13/authorized-root-lifecycle.v1.json","packages/sdk/test/item-13/p0/authorized-root-lifecycle.test.ts","crates/prologue-host-tauri/tests/item_13_authorized_root_lifecycle.rs"]`

Gate2执行第4.3节ordinary path：14 literal+6 mutation、不弹UI。Gate4 argv不变；Cargo 1.96把`real_macos_root_picker_smoke --ignored --nocapture --test-threads=1`转发给`harness=false` binary，只有该过滤对与既有opt-in同时满足才在main thread跑真实selected/cancel。

DoD已关闭：14/14 fixture及6/6 mutants真实通过；TS focused 15/15、Rust protocol 3/3、storage 5/5、plugin 6/6及lifecycle ordinary suite通过；strict TypeScript、workspace all-targets、fmt与union22 diff全绿；20 commands / 7 capabilities且existing16/6逐项不变，`default` exact16、root permission explicit-only exact4。Gate4由既有`harness=false` main-thread runner真实完成selected后cancel并`exit 0`，JS/path canary泄漏0；fresh scoped review Blocker/P1/P2=`0/0/0`。本页现为`ready/done/accepted`。

## 8. 失败与恢复

- Native picker unavailable/denied/canonicalization失败均在row publish前终止；cancel保留为known no-op outcome。
- publish后response loss在同process用same key返回original outcome；changed input fail closed。process crash使所有grant/path/idempotency state失效，不恢复、不自动重放chooser。
- Revoke后不补偿已发生的I/O；它只禁止future root use。ACT002+负责每次touch reassert，本WO不宣称撤销OS权限。
- 回滚只回退本WO union22；shared topology失败仍在同一WO修正，禁止扩大default ACL、拆第二implementation owner、把absolute path放进JS、改走libtest worker或新增测试文件作为补丁。

## 9. 开工顺序

1. 已完成：`WO-ITEM-02-008-A` docs-only delegation、union22 implementation、五条direct gate与fresh scoped review均accepted。
2. 本WO writer已退出shared Host files；后继WO-ITEM-13-002现获得exact3串行write owner。
3. 后续不得反向改写本WO topology/lifecycle语义；回归由WO-002的workspace与20/7 plugin gates覆盖。

# WO-ITEM-02-008-A — Authorized-root Host Topology Delegation

> 本页是一次docs-only owner delegation：它冻结authorized-root additive topology并把完整产品实现委托给WO-ITEM-13-001；本correction不写产品，也不改变已验收的16-command default Host语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-008-A` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | `accepted`；docs-only correction，产品allowlist为空 |
| 优先级 / Milestone | `P0` / `M3` |
| 唯一目的 | 登记四个root transport command、optional capability、explicit opt-in ACL，并把shared16（含`permissions/default.toml`）+semantic6统一委托给ITEM-13 WO-001；WO-001 accepted后把exact 3-file root_guard注册串行委托给WO-002 |
| 迁移分类 | `N/A / docs-only owner correction`；不复制vendor代码 |

## 1. 功能与目标

当前accepted Tauri Host冻结exact 16 commands、6 capabilities、`prologue-host:default`与closed 16-method bridge。ITEM-13 WO-001需要四个新的native authorized-root lifecycle command，但它的三文件Plan没有权力修改ITEM-02 Host protocol/manifest/bridge/plugin registration/ACL/Cargo dependency/lock；直接实现会形成shared-file双owner且无法通过真实Tauri调用。

本任务只登记一个additive delegation：保留原16-command/6-capability/default set逐项不变，接受ITEM-13 WO-001作为一次串行产品implementation的唯一write owner，同时实现四个domain handlers与shared Host topology、wire transport、ACL registration。这个owner例外只对本页exact 22-file union生效，不转移ITEM-02其他Host文件或通用API owner。Docs correction验收即完成，不产生source前置或反向等待。`plugin_contract.rs`已`include_str!` `permissions/default.toml`并要求default exact16；该路径必须进入shared16，不能留在delegated union外成为第二default-ACL事实源。

## 2. 必要背景与系统边界

Current source truth：`packages/sdk/src/host/manifest.ts`只认识6 capability，`host/contract.ts`的`PrologueHost`没有root port，`host/tauri/bridge.ts`与adapter是16-method闭集；Rust `COMMAND_NAMES/FULL_COMMAND_IDS`、plugin handler、`build.rs`及`permissions/default.toml`也都是16项。仓库没有native chooser dependency或accepted root module。

本WO不决定root grant的id/revision、purpose、capabilities、cancel、reauthorize、revoke、restart、sensitive path或safe display语义；这些仍由ITEM-13 `CTR-ITEM-13-001`唯一拥有。本WO也不实现file/path/process/sandbox、public facade、generic invoke、App UI、ITEM-12/13后续Action、ITEM-33/34。

## 3. 架构位置与调用链

```text
App capability file explicitly grants `prologue-host:authorized-root`
→ ITEM-13 internal AuthorizedRootPort
→ ITEM-13 `packages/sdk/src/host/tauri/authorized-root.ts` semantic codec
→ ITEM-02 typed bridge method / exact command constant
→ Tauri generated per-command ACL
→ ITEM-02 plugin registration skeleton
→ ITEM-13 `authorized_root.rs` handler function
→ native chooser + Host-private grant state
```

Registration skeleton只接收/返回closed wire envelope并调用同一WO-ITEM-13-001内的typed root module function；不得复制root semantic validation/state machine。虽然shared files的长期架构owner仍是ITEM-02，本docs correction明确授权WO-ITEM-13-001在一个串行diff内写exact union完成接线；其他ITEM-13 WO不得沿用该union22授权。WO-002只走第4.3节后继3-file，且必须等WO-001 `done/accepted`。

## 4. 技术逻辑

### 4.1 Exact additive topology

Capability ID固定为`authorized-root@1`，exact command IDs按code-unit为：

1. `plugin:prologue-host|root_inspect_v1`
2. `plugin:prologue-host|root_reauthorize_v1`
3. `plugin:prologue-host|root_request_v1`
4. `plugin:prologue-host|root_revoke_v1`

Exact TS bridge methods按code-unit为`rootInspect/rootReauthorize/rootRequest/rootRevoke`。命令与method一一对应，无alias/fallback/generic payload switch。Accepted bootstrap+15 business commands、6 existing capability rows与method semantics逐项不变；新总集为20 commands / 7 capabilities，但existing `prologue-host:default`仍exact只含原16个allow项。

新增permission set identifier固定为`authorized-root`，consumer显式授权字符串为`prologue-host:authorized-root`，其set只含四个`allow-root-*-v1`，不含`default`、storage/secure/sandbox/file/process/network/core/fs/shell/window/global permission。未授权时Tauri ACL在handler/native chooser前拒绝。

`PrologueHost`只做internal additive readonly `authorizedRoot: AuthorizedRootPort` composition，不增加新的package subpath/root export；`@prologue/sdk/host/tauri`仍唯一named export `createTauriHost`。Root types由ITEM-13 source声明，ITEM-02只type-import/compose，不shadow。

### 4.2 Docs-only correction与exact union delegation

本correction的产品execution allowlist为empty：不创建或修改任何`packages/**`、`crates/**`、config、lock或test source。Docs correction只触及ITEM-02/13 owner与readiness投影以及roadmap必要行。

WO-ITEM-13-001是唯一产品implementation owner，并必须在一个串行diff内写以下shared Host/plugin contract 16 paths：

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

`permissions/default.toml`是accepted `prologue-host:default` exact16 allow set，且已被`plugin_contract.rs` `include_str!`。它必须进入本shared16；WO-001保持其exact16并与root4 disjoint，不得把root permission写入default，也不得在union外另建default-ACL事实源。

同一WO再写semantic/fixture/focused test 6 paths：

17. `packages/sdk/src/agent/ports/authorized-root-port.ts`
18. `packages/sdk/src/host/tauri/authorized-root.ts`
19. `crates/prologue-host-tauri/src/authorized_root.rs`
20. `packages/sdk/test/fixtures/item-13/authorized-root-lifecycle.v1.json`
21. `packages/sdk/test/item-13/p0/authorized-root-lifecycle.test.ts`
22. `crates/prologue-host-tauri/tests/item_13_authorized_root_lifecycle.rs`

Union cardinality必须exact 22、无duplicate/glob。第22项复用既有lifecycle文件：`crates/prologue-host-tauri/Cargo.toml`必须登记`[[test]] name="item_13_authorized_root_lifecycle" harness=false`，由该文件`fn main()`在process main thread派发。ITEM13 executor先在同一branch实现semantic module/types，再接16个shared Host/plugin contract paths，最后运行完整union gates；在accepted前不得把中间未注册/未编译状态交给其他WO。此union22 delegation不允许修改public `packages/sdk/src/host/tauri.ts`、package exports/API report、App capability consumer或generic Host API；registration skeleton只委托四个typed functions；不得新增测试文件。

### 4.3 Successor serial delegation for WO-ITEM-13-002

本页不新建第三 topology WO。WO-001仍是union22唯一产品writer。WO-001 `done/accepted`退出后，本页追加把exact 3-file产品write串行委托给WO-ITEM-13-002：

1. `crates/prologue-host-tauri/src/lib.rs`（只允许一行private `mod root_guard;` 注册/必要格式）
2. `crates/prologue-host-tauri/src/root_guard.rs`
3. `crates/prologue-host-tauri/tests/item_13_root_guard.rs`

shared `lib.rs`长期owner仍是ITEM-02。该例外只覆盖上述一行module registration，不得改commands/capabilities/ACL/HostState/handlers、Cargo/lock、`authorized_root.rs`或`plugin_contract.rs` source。WO-001未退出前WO-002不得写这三文件，因此没有同时双writer。本docs correction本身仍不写产品；Gate4与WO-002产品完成事实分别来自accepted WO-ITEM-13-001/002。

WO-002产品回归已按本delegation跑过focused `item_13_root_guard`、workspace `--all-targets`、`cargo fmt --check`、既有`plugin_contract` 20/7/default16、exact 3-file diff-check并通过。测试`#[path]`没有替代产品`lib.rs` compilation。

## 5. Contract

### CTR-ITEM-02-002

**Surface：** accepted `PrologueHost`/Tauri bridge/plugin的additive optional `authorized-root@1` transport delegation；四个exact methods/commands与explicit opt-in `prologue-host:authorized-root` permission。

**输入 / 输出：** bridge继续使用accepted wire schema-1 envelope，payload/value由accepted `CTR-ITEM-13-001` closed codec决定；ITEM-02只验证command-specific envelope、stable Host error和capability/command truth，不解释root grant语义。

**稳定错误：** existing Host lifecycle/transport/protocol codes保持owner；malformed envelope=`HOST_RESPONSE_INVALID`，missing capability/command=`HOST_CAPABILITY_MISSING/HOST_COMMAND_MISSING`，transport reject=`HOST_TRANSPORT_UNAVAILABLE`。ITEM-13 root errors保持ITEM-13 owner，bridge只允许登记后的closed code透传，不从raw exception猜测。

**Mock / 消费方：** ITEM-02 focused fake bridge与Rust plugin/ACL contract证明20/7 topology、default16不变、opt-in4 exact；ITEM-13 native tests证明root semantics。App/Tauri thin consumer若不显式加入new permission，root不可用且原Host行为不变。

**版本：** Host protocol仍`1.0` / wire schema`1`，`authorized-root@1`为additive optional capability。改变四命令、permission separation、public export或semantic owner均须ITEM-02+13共同Contract review。

## 6. 行为与边界

- Existing consumer只授予`prologue-host:default`：四root commands ACL deny，native chooser/root state call count 0；16-command behavior逐项不变。
- Consumer同时显式授予`default + authorized-root`且manifest advertised：四root commands可达ITEM-13 handlers；不自动获得file/process/sandbox权限。
- Manifest/bridge/handler/generated permission/opt-in set任一missing/extra/swap/duplicate时focused contract fail；不能降级generic invoke或App handler。
- ITEM-13 handler reject只能返回bounded safe envelope；path/native handle/dialog internals/raw Rust cause不跨IPC。
- Native chooser dependency必须固定version、lock入single `crates/Cargo.lock`且只由ITEM-13 handler调用；本correction不选具体crate/API，最终选择由WO-13-001冻结。

## 7. 验收

### 7.1 Closed cases

Future WO-ITEM-13-001 focused assertions固定8项：`TOPO-01-existing-16-unchanged`、`TOPO-02-capability-7`、`TOPO-03-root-method-command-map`、`TOPO-04-default-denies-root`、`TOPO-05-opt-in-allows-exact4`、`TOPO-06-registration-delegates-item13`、`TOPO-07-drift-rejected`、`TOPO-08-host-error-redacted`。每项必须验证manifest/bridge/Rust constants/handler/build permission集合，不得只扫文字。

### 7.2 Direct validation argv

`cwd=/Users/yijunwang/code/prologue`，expected exit 0：

1. `["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts","packages/sdk/test/item-13/p0/authorized-root-lifecycle.test.ts"]`
2. `["cargo","test","--locked","--manifest-path","crates/Cargo.toml","--workspace","--all-targets","--","--test-threads=1"]`
3. `["env","PROLOGUE_RUN_REAL_ROOT_PICKER_SMOKE=1","cargo","test","--locked","--manifest-path","crates/Cargo.toml","-p","tauri-plugin-prologue-host","--test","item_13_authorized_root_lifecycle","real_macos_root_picker_smoke","--","--ignored","--nocapture","--test-threads=1"]`
4. `["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--noEmitOnError","--forceConsistentCasingInFileNames","--skipLibCheck","false","--target","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--lib","ES2024,DOM,DOM.Iterable","--types","node,vitest","packages/sdk/src/host/contract.ts","packages/sdk/src/host/manifest.ts","packages/sdk/src/host/tauri/bridge.ts","packages/sdk/src/host/tauri/adapter.ts","packages/sdk/src/agent/ports/authorized-root-port.ts","packages/sdk/src/host/tauri/authorized-root.ts","packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts","packages/sdk/test/item-13/p0/authorized-root-lifecycle.test.ts"]`
5. `["git","diff","--check","--","packages/sdk/src/host/contract.ts","packages/sdk/src/host/manifest.ts","packages/sdk/src/host/tauri/bridge.ts","packages/sdk/src/host/tauri/adapter.ts","packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts","crates/Cargo.toml","crates/Cargo.lock","crates/prologue-host-contract/src/lib.rs","crates/prologue-host-contract/tests/fixtures/protocol-v1.bundle.json","crates/prologue-host-contract/tests/protocol_v1.rs","crates/prologue-host-tauri/Cargo.toml","crates/prologue-host-tauri/build.rs","crates/prologue-host-tauri/permissions/authorized-root.toml","crates/prologue-host-tauri/permissions/default.toml","crates/prologue-host-tauri/src/lib.rs","crates/prologue-host-tauri/tests/plugin_contract.rs","packages/sdk/src/agent/ports/authorized-root-port.ts","packages/sdk/src/host/tauri/authorized-root.ts","crates/prologue-host-tauri/src/authorized_root.rs","packages/sdk/test/fixtures/item-13/authorized-root-lifecycle.v1.json","packages/sdk/test/item-13/p0/authorized-root-lifecycle.test.ts","crates/prologue-host-tauri/tests/item_13_authorized_root_lifecycle.rs"]`

第2条是workspace `--all-targets`：lifecycle `harness=false` runner只跑14 literal+6 mutation，rfd/native dialog=0。第3条是WO-001 Gate4同一smoke argv，保持不变；Cargo 1.96把`real_macos_root_picker_smoke --ignored --nocapture --test-threads=1`转发给同一binary。只有该精确过滤对与`PROLOGUE_RUN_REAL_ROOT_PICKER_SMOKE=1`同时满足才在process main thread打开真实selected/cancel picker，可人工操作。`--ignored`是该custom runner的smoke-conjunction token，不是libtest worker。不得以mock/scripted picker替代，不得新增测试文件，不得改该smoke argv。

### 7.3 Definition of Done

- [x] 本correction产品allowlist为空；没有修改`packages/**`、`crates/**`、config/lock/test source。
- [x] 20-command/7-capability、existing default16、explicit-only root4与typed delegation语义已冻结。
- [x] WO-ITEM-13-001获得一次性exact 22-file union owner（shared16+semantic6），产品DAG无反向前置；本页与ITEM-02/13 plan/contract/behavior/WO投影一致。
- [x] 后继exact3串行委托已冻结并在WO-001 accepted后生效；WO-002现已`done/accepted`，private root guard与20/7回归均已验收。
- [x] 本docs correction的check-docs、argv syntax、owner/cardinality与scoped diff gates通过。
- [x] 第7.2节五条产品direct gates已由WO-ITEM-13-001关闭；真实selected/cancel Gate4 exit 0，WO-001现`done/accepted`。

## 8. 失败与恢复

本docs correction没有产品副作用。Accepted WO-ITEM-13-001/002后续若出现topology/lifecycle/root-guard回归，仍不得扩大default ACL、删除accepted16 assertions、拆成第二implementation WO或把absolute path放进JS；修正范围分别保持第4.2节exact 22-file union与第4.3节exact 3-file，WO-002不得改union22其余文件或`plugin_contract.rs` source。Root command transport outcome由同一WO的ITEM-13 lifecycle Contract解释。真实picker不得改走libtest `#[test]` worker、新文件或mock。

## 9. 开工顺序

1. 已完成：本docs correction通过设计复审并标`done/accepted`；产品allowlist empty。
2. WO-ITEM-13-001 union22与第7.2节五门现已`done/accepted`，前序writer已退出。
3. 已完成：WO-ITEM-13-002按第4.3节exact3单一writer边界实现并`done/accepted`；产品实现归WO-002，本页只提供delegation。

# WO-ITEM-02-008-B — PolicyReceipt Host Topology Delegation

> 本页是docs-only owner delegation：它只登记PolicyReceipt additive Host topology，并把一次串行产品实现委托给WO-ITEM-12-008；本correction不写产品、不签发PolicyReceipt，也不改变accepted default16或authorized-root语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-008-B` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | `accepted`；docs-only correction，产品allowlist为空 |
| 优先级 / Milestone | `P0` / `M3` |
| 唯一目的 | 登记optional `policy-receipt@1`、三个typed commands、explicit opt-in ACL，并把shared12+semantic8 exact union20委托给WO-ITEM-12-008 |
| 迁移分类 | `N/A / docs-only owner correction`；不复制vendor代码 |

## 1. 功能与目标

ITEM-12 WO-005要求future native executor在touch前authoritatively验证current PolicyReceipt；本delegation设计时的accepted Host没有PolicyReceipt capability、command、ACL、bridge或Host-private lookup。`ExactRef<"policy-receipt">`的closed shape与AtomicStore row都不能让Host证明该receipt由当前owner/runtime/Host签发且仍active。

本任务只解决shared-file owner冲突：保留accepted Host与WO-ITEM-02-008-A的全部既有语义，接受WO-ITEM-12-008作为一次串行implementation owner，在同一diff内实现PolicyReceipt语义与shared Host接线。长期shared owner仍是ITEM-02；本委托不转移其他Host API，不允许ITEM-12顺手登记sandbox、Effect/fence、file/process或public surface。

## 2. 必要背景与系统边界

本delegation设计时的accepted Host没有PolicyReceipt capability、command、ACL、bridge或Host-private lookup；ITEM-12的logical decision与shape-only ref都不能补足这个Host authority。长期shared owner仍是ITEM-02，本页只登记一次串行委托，产品allowlist为空；该委托后来已由accepted WO-ITEM-12-008消费。

明确非目标：Policy evaluator、approval grant、dispatch fence、sandbox lease、authorized-root picker/guard、external touch、Mock/public/API Report、audit retention与任何产品实现。

## 3. 架构位置与调用链

```text
accepted ITEM-12 evaluatePolicy
→ internal PolicyReceiptService
→ ITEM-12 typed Tauri adapter
→ ITEM-02 bridge / optional command / explicit ACL
→ ITEM-12 Rust process-private authority table
→ bounded issue / inspect / revoke projection

future ITEM-10 authorize/beginDispatch consumes PolicyReceipt ref
→ future native executor performs same-command receipt+fence+lease+physical checks
```

本页不拥有PolicyReceipt schema、decision/rules fingerprint、TTL、restart、idempotency或error语义；这些只由CTR-ITEM-12-003/WO-ITEM-12-008冻结。

## 4. 技术逻辑

### 4.1 Exact additive topology

Capability ID固定为`policy-receipt@1`，exact command IDs按code-unit为：

1. `plugin:prologue-host|policy_receipt_inspect_v1`
2. `plugin:prologue-host|policy_receipt_issue_v1`
3. `plugin:prologue-host|policy_receipt_revoke_v1`

Exact TS bridge methods按code-unit为`policyReceiptInspect/policyReceiptIssue/policyReceiptRevoke`。命令与method一一对应，无alias、generic invoke或payload discriminant switch。

新增permission set identifier固定为`policy-receipt`，consumer显式授权字符串为`prologue-host:policy-receipt`，其set只含三个`allow-policy-receipt-*-v1`。Accepted `prologue-host:default`继续exact原16项；`prologue-host:authorized-root`继续exact root4。三组必须pairwise disjoint，PolicyReceipt permission不得自动获得storage/root/sandbox/file/process/network/core/fs/shell/window/global权限。

Base topology从16 commands / 6 capabilities经accepted WO-ITEM-13-001/002串行推进到20/7并完成private root-guard registration与`plugin_contract`回归；随后accepted WO-ITEM-12-008消费本delegation，把总集推进到23 commands / 8 capabilities，default仍exact16。该历史顺序保证两个Host writer没有同时ready，23/8 source也没有反向破坏WO-002冻结的20/7门。

### 4.2 Exact union20 delegation

本correction产品execution allowlist为空。WO-ITEM-12-008已按以下一次性exact union完成实现并`done/accepted`；无glob、duplicate或隐含Cargo/lock写入。

Shared Host/plugin contract 12 paths：

1. `packages/sdk/src/host/contract.ts`
2. `packages/sdk/src/host/manifest.ts`
3. `packages/sdk/src/host/tauri/bridge.ts`
4. `packages/sdk/src/host/tauri/adapter.ts`
5. `packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts`
6. `crates/prologue-host-contract/src/lib.rs`
7. `crates/prologue-host-contract/tests/fixtures/protocol-v1.bundle.json`
8. `crates/prologue-host-contract/tests/protocol_v1.rs`
9. `crates/prologue-host-tauri/build.rs`
10. `crates/prologue-host-tauri/permissions/policy-receipt.toml`
11. `crates/prologue-host-tauri/src/lib.rs`
12. `crates/prologue-host-tauri/tests/plugin_contract.rs`

ITEM-12 semantic/fixture/focused 8 paths：

13. `packages/sdk/src/policy/domain/policy-receipt.ts`
14. `packages/sdk/src/policy/application/policy-receipt-service.ts`
15. `packages/sdk/src/policy/ports/policy-receipt-port.ts`
16. `packages/sdk/src/host/tauri/policy-receipt.ts`
17. `packages/sdk/test/fixtures/item-12/policy-receipt.v1.json`
18. `packages/sdk/test/item-12/p0/policy-receipt.test.ts`
19. `crates/prologue-host-tauri/src/policy_receipt.rs`
20. `crates/prologue-host-tauri/tests/item_12_policy_receipt.rs`

`permissions/default.toml`与`authorized-root.toml`是只读回归事实，不在allowlist；Cargo/workspace/lock不需新dependency或test registration，也不得修改。`lib.rs`只允许additive private module、HostState field、three handlers与registration；不能改existing20 handler语义。`PrologueHost`只additive internal readonly PolicyReceipt Port；package root/subpath export不变。

## 5. Contract

### CTR-ITEM-02-002

ITEM-02只证明capability/command/bridge/ACL/handler truth和closed wire envelope，不解释Policy decision。Malformed envelope=`HOST_RESPONSE_INVALID`，missing negotiated capability/command=`HOST_CAPABILITY_MISSING/HOST_COMMAND_MISSING`，transport reject=`HOST_TRANSPORT_UNAVAILABLE`；ITEM-12 closed receipt errors原样安全透传，不从raw Rust/JS exception猜code。

**Surface：** additive optional `policy-receipt@1`、exact three typed commands/bridge methods、explicit `prologue-host:policy-receipt` ACL与ITEM-12 handler registration；不新增public export。

**输入 / 输出：** 输入只接受WO-ITEM-12-008冻结的closed wire envelopes，输出只返回其closed PolicyReceipt snapshot或稳定安全错误；ITEM-02不新增Policy字段或投影。

**稳定错误：** shared transport只产生`HOST_RESPONSE_INVALID`、`HOST_CAPABILITY_MISSING`、`HOST_COMMAND_MISSING`、`HOST_TRANSPORT_UNAVAILABLE`；ITEM-12 domain errors原样安全透传，无raw cause。Malformed typed envelope current call=`HOST_RESPONSE_INVALID`并进入existing whole-adapter terminal quarantine；不是per-Port quarantine。

**Mock / 消费方：** Mock不能证明Host authority；直接消费者是ITEM-12 typed adapter，future ITEM-10/12/13只通过该adapter和Rust private lookup间接消费。

**版本：** capability=`policy-receipt@1`，commands=`*_v1`，permission set=`policy-receipt`；任一ID、closed envelope、ACL或default/root membership变化均需Contract review。

- Consumer只有`prologue-host:default`：三个PolicyReceipt commands在handler/state前deny，existing16行为不变。
- Consumer显式再授予`policy-receipt`且manifest advertised：三个commands可达typed ITEM-12 handlers；不自动获得root/sandbox/touch authority。
- Manifest/bridge/handler/generated permission/opt-in set任一missing/extra/swap/duplicate，TS/Rust contract gate失败；无fallback。
- Host issue事实只对current attested owner/runtime/Host epoch有效；shape-only ref、caller object或Store row不能替代Rust lookup。
- Inspect成功只证明本次Host内lookup，不授权后续独立execute；future production touch仍必须在同一native command继续检查ITEM-10 fence与物理事实。
- Well-formed `POLICY_RECEIPT_PROTOCOL_INVALID`与malformed typed envelope都使whole adapter terminal quarantine；前者保留domain code作为current call，后者映射`HOST_RESPONSE_INVALID`，两者之后所有Port调用=`HOST_RESPONSE_INVALID`且IPC=0。

## 6. 行为与边界

PolicyReceipt commands始终是optional explicit opt-in；只有default ACL的consumer在进入handler/state前deny。Host只接受当前attested owner/runtime/Host epoch，shared topology不解释Policy decision，也不把inspect projection升级为未来touch authority。任何fallback、generic invoke、default/root权限扩张或AtomicStore authority都属于Contract violation。

## 7. 验收

Docs-only direct gates，`cwd=/Users/yijunwang/code/prologue`，expected exit 0：

1. `node scripts/check-docs.mjs`
2. `git diff --check -- docs/items/ITEM-02-runtime-host-storage/README.md docs/items/ITEM-02-runtime-host-storage/plan.md docs/items/ITEM-02-runtime-host-storage/contract.md docs/items/ITEM-02-runtime-host-storage/behavior.md docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-008-B.md docs/items/ITEM-12-policy-sandbox/README.md docs/items/ITEM-12-policy-sandbox/plan.md docs/items/ITEM-12-policy-sandbox/contract.md docs/items/ITEM-12-policy-sandbox/behavior.md docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-008.md docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005.md docs/items/ITEM-10-hitl-effect-reconcile/plan.md docs/items/ITEM-01-repository-governance/roadmap.md`

- [x] 本correction产品allowlist为空；没有修改`packages/**`、`crates/**`、config或lock。
- [x] Optional capability、exact3 commands/methods、explicit ACL、default16/root4 disjoint语义已冻结。
- [x] WO-ITEM-12-008获得一次性exact union20，且执行前置链包含WO-ITEM-13-001→WO-ITEM-13-002均`done/accepted`。
- [x] PolicyReceipt/approval/fence/sandbox/touch owners保持分离，无依赖环。
- [x] Union20产品门已由WO-ITEM-12-008独立关闭并`done/accepted`；本docs acceptance仍不冒充产品通过。

## 8. 失败与恢复

本correction没有产品副作用。Accepted union20后续任一gate若回归，只在该exact union修正；不得扩大default/root ACL、引入generic invoke、把receipt写进AtomicStore、把Mock或shape validation称Host authority，或拆出第二implementation owner。历史执行前置WO-ITEM-13-001/002与WO-ITEM-12-008现均已`done/accepted`。

## 9. 开工顺序

1. 本docs-only correction已经`done/accepted`，不再产生产品写入。
2. 已完成：WO-ITEM-13-001真实picker Gate4与WO-ITEM-13-002 exact3 root guard/20/7回归均`done/accepted`，shared Host writer已退出。
3. 已完成：WO-ITEM-12-008随后按exact union20单一writer边界实现、验收并`done/accepted`。
4. 任一shared owner、exact command/ACL或source前置漂移时回到本页与WO-ITEM-12-008做最小Contract纠偏，不创建第二topology或implementation owner。

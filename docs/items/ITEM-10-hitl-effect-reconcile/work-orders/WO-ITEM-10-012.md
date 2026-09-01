# WO-ITEM-10-012 M2 dispatch-fence leftover-pin

> 让 shipped `createRuntime` 把已验收 `compileIssueDispatchFenceIntentV1` 接到 Model authority 的 `fences.issue`，替换 Memory / 无 live Port 时的 `closedUnavailablePort`。016 persist 的 `NETWORK_ENFORCEMENT_UNAVAILABLE` 是 fence 缺席。不是解冻 10-003-A 整页，不是解冻 12-005 OS，不是解冻 03-012 execute。不得把 execute 成功当 M2 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-10` / `ACT-ITEM-10-012` / `CTR-ITEM-10-073` / `BEH-ITEM-10-013` / FX-075 compose |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。focused compose `8/8` start `20/20`。persist `item-10-012-observe-1` start=`kind=reconciliation_required` `stage=network_prepare`；run=`kind=reconciliation_required` `stage=model_resume`。不解冻 10-003-A / 12-005 / 007-B / 03-012 |
| 设计复核 | revision 1 fresh scoped A 级 `ACCEPT 0/0/1`（P2：FX-075 未断言的 016 旧键 later） |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/1`；compose `8/8` + start `20/20`；persist 不再是 016 `NETWORK_ENFORCEMENT_UNAVAILABLE` |
| 风险 / 完成等级 | `A` / `功能可用：fences.issue 七键 active；不再因 fence 缺席得 FENCE_UNAVAILABLE；execute=0；smoke 仍 not_run` |
| 直接前置 | `WO-ITEM-10-003-A-A`、`WO-ITEM-10-003-A-C`、`WO-ITEM-10-003-A-F`、`WO-ITEM-12-016` 均 `done/accepted`（016 persist 已观察） |
| 后继 | ITEM-03 dispatchFingerprint leftover-pin。不解冻 10-003-A / 03-012 / 12-005；不把 M2 标 complete |
| 迁移分类 | `适配复用`：003-A-A issue 信封 + 003-A-F 七键 snapshot；vendor copy=`0` |

本页 `ready/done/accepted` 不计 executable buffer。command/ACL/public specifier 增量=0。不新增 public 码。不解冻 003-A 整页 / 12-005 / 012。

## 1. 功能与目标

016 persist：logical lease apply/assert 后 `start`=`NETWORK_ENFORCEMENT_UNAVAILABLE`；`functions.run` 同 Model 码。Memory compose 把 `fences` 收成 `closedUnavailablePort`，`issue` throw → `FENCE_UNAVAILABLE`。003-A-F 已验收 `createTauriDispatchFencePort`，但 composition 无 live bridge 时仍缺席。10-003-A 整页 KEEP_BLOCKED（Grant / `executorRef`）。

完成后：composition 一律 `createM2MemoryDispatchFencePortV1`。`issue` 调 `compileIssueDispatchFenceIntentV1`，合法回七键 `{schemaVersion,fenceVersion:"dispatch-fence-v1",ref,effectRef,effectRevision,inputHash,status:"active"}`。`inspect`/`revoke` 调 003-A-C compile。禁止 wrap Tauri Host fence（016 persist 已证明 live Tauri 仍可 `FENCE_UNAVAILABLE`）。禁止改 `memory-host.ts`。禁止新 src 文件。

compose 不得仍因 `fences.issue` throw 得 `FENCE_UNAVAILABLE`。下一码：`bindPrepared` 失败仍 051 `kind=error` → recon；不是本页去解冻 03-012。persist 观察下一诚实码。execute 成功不得当本页证据。

非目标：解冻 10-003-A / 003-A-B / 12-005 / 007-B / 03-012；第四 fence command；`assert_active` 经 JS；Grant；`executorRef`；发网；05-007；M2 complete。

## 2. 必要背景与系统边界

```text
今日（016）
fences = Tauri factory ?? closedUnavailablePort
→ issue throw → FENCE_UNAVAILABLE → NETWORK_ENFORCEMENT_UNAVAILABLE

正确
fences = createM2MemoryDispatchFencePortV1
→ compileIssueDispatchFenceIntentV1
→ 七键 status=active
→ bindPrepared（ITEM-03 Tauri / 缺席仍 051 error recon）
```

owner=ITEM-10 dispatch-fence leftover-pin into M2 composition。不是 OS sandbox，不是 Host execute。

## 3. 架构位置与调用链

```text
createRuntime
→ fences = createM2MemoryDispatchFencePortV1
→ authority.prepare
   → sandbox apply/assert
   → fences.issue 七键 active
   → dispatchAuthority.bindPrepared
→ 下一诚实码
```

所属层：composition leftover-pin。不是 10-003-A 整页。

## 4. 技术逻辑

1. `m2-runtime.ts`：`createM2MemoryDispatchFencePortV1()`。`issue` 调 `compileIssueDispatchFenceIntentV1`；非法 throw（authority 收成 `FENCE_UNAVAILABLE`）。合法 in-memory 七键 `status=active`，`ref.kind="dispatch-fence"`。`inspect` 调 `compileInspectDispatchFenceInputV1`。`revoke` 调 `compileRevokeDispatchFenceInputV1`。
2. 删除 `ownHostPort(host,"dispatchFences")` / `createTauriDispatchFencePort` 作为本 leftover-pin 的签发路径。禁止 wrap Host fence。
3. 不改 051 error→recon。bindPrepared 失败不是本页。
4. compose：source 钉 `createM2MemoryDispatchFencePortV1` + `compileIssueDispatchFenceIntentV1`。`functions.run`=`kind=reconciliation_required` `stage=model_resume`（bindPrepared 051 error recon）。不得因 fence 缺席得 `/model`=`NETWORK_ENFORCEMENT_UNAVAILABLE`。
5. persist 观察下一诚实码。execute 成功不得当本页或 M2 证据。

禁止：解冻 10-003-A；12-005；03-012；push；发网；新 src 文件。

## 5. Contract

### CTR-ITEM-10-073

- **Surface：** 无新 public/command/ACL。composition 装配 in-memory dispatch-fence Port。无第四 Host command。
- **输入 / 输出：** sandbox lease active 后 `fences.issue` 五键 → 七键 `status=active`。不再 `FENCE_UNAVAILABLE`。bindPrepared 失败仍既有 051 error recon。
- **稳定错误：** 不新增码。issue 非法仍 `FENCE_UNAVAILABLE`。禁止把 in-memory fence 写成 Host same-command `assert_active`。禁止发网。
- **Mock / 消费方：** `FX-ITEM-03-075` shipped `createRuntime` compose。01-109 WebView 观察。Memory Host `start` `dispatch_prepare` ≠ 本条。
- **版本：** `1`。把 fences 收回收 `closedUnavailablePort`、或解冻 10-003-A / 03-012 / 12-005 均为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 compose run | createCredential+attach+allow+lease | 不再因 fence 缺席 `NETWORK_ENFORCEMENT_UNAVAILABLE`；下一码实测 |
| 正向 start classification | 051 harness | 仍绿 |
| 负向 issue 非法 | extra-key | `FENCE_UNAVAILABLE` |
| 边界 003-A 整页 | Grant / executorRef | 仍 blocked |
| 边界 OS sandbox | osAdapter none | 仍 none；不解冻 12-005 |
| 恢复 persist | 同款 seed+attach | 下一诚实码；execute 成功不得当本页证据 |

设计允许：

```text
docs/items/ITEM-10-hitl-effect-reconcile/README.md
docs/items/ITEM-10-hitl-effect-reconcile/plan.md
docs/items/ITEM-10-hitl-effect-reconcile/contract.md
docs/items/ITEM-10-hitl-effect-reconcile/behavior.md
docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-012.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现额外允许：

```text
packages/sdk/src/composition/m2-runtime.ts
packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
packages/sdk/test/fixtures/item-03/m2-model-catalog-resolution-compose-v1.json
```

禁止：`crates/**`、`memory-host.ts`、10-003-A 整页、12-005、007-B、03-012、05-007、push、发网、新 src 文件。

## 7. 验收

设计-ready：九章；`### CTR-ITEM-10-073` 五字段；`check-docs` 0。

实现：

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
```

DoD：

- [x] source：`createM2MemoryDispatchFencePortV1`；`compileIssueDispatchFenceIntentV1`；无 wrap Tauri fence 作为签发终值
- [x] compose：不再因 fence 缺席 `/model`=`NETWORK_ENFORCEMENT_UNAVAILABLE`；下一码写入 fixture（`kind=reconciliation_required` `stage=model_resume`）
- [x] `check-docs` 0
- [x] persist 观察下一诚实码。不把 M2 标 complete；smoke 仍 `not_run`；execute 成功不得当本页证据

CLI identity（persist 只读）：

```text
scratchRoot=/Users/yijunwang/code/prologue-rc-m2-012fence
buildId=item-10-012-observe-1
tarballDigest=sha256:db272116a4e4b0fa5ee595b4deb5988a8d034bc142f42aa86cd41090c0bf8af9
sourceRevision=0fb880714a1181a90db019ef49e61c38f54ca1da
tarPaths=623
locator.schemaVersion=1
```

persist：start=`kind=reconciliation_required` `stage=network_prepare` attempt `m2.observe` rev 1 op rev 2 receipt `sha256:358098757b7add920723244b0b11b9a91adbfc620a7159240531a62a3d39e4e6`；`functions.run`=`kind=reconciliation_required` `stage=model_resume` receipt `sha256:8726860c3632eb2b3c8297a245ae49744d1ab80c0532fde819fa29c094e2caa5`。不再是 016 `NETWORK_ENFORCEMENT_UNAVAILABLE`。

## 8. 失败与恢复

issue throw 仍 `FENCE_UNAVAILABLE`。失败只回滚本页 allowlist。不解冻 10-003-A / 12-005 / 03-012。

## 9. 开工顺序

1. in-memory fence Port 替换 closedUnavailable / wrap Host。
2. focused compose 记下下一诚实码。
3. `check-docs`。
4. persist 观察。不把 M2 标 complete。

现在的问题：016 后 authority 因 fence 缺席永远 unavailable。完成后 issue 给出诚实七键 active。不发网、不解冻 03-012。

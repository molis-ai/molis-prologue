# WO-ITEM-03-052 M2 authority dispatchFingerprint leftover-pin

> 让 shipped `createRuntime` 的 `authority.prepare` 在 fence 已 active 之后，用与 `model.start` 相同的 `computeModelNetworkDispatchFingerprintV1` 签发 `dispatchFingerprint`，替换现在的 execute-tag `executeFenceInputHash`。10-012 persist 的 `stage=network_prepare` 只在 `authority.kind=authorized` 之后可达；随后 start 把 authority fingerprint 与 dispatch-v1 指纹比较，二者算法不同则永远进 `network_prepare`。不是解冻 03-012 execute，不是 in-memory bindPrepared，不是 Host prepare。不得把 execute 成功当 M2 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-03` / `ACT-ITEM-03-052` / `CTR-ITEM-03-108` / `BEH-ITEM-03-072` / FX-075 compose |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。focused compose `8/8`。persist `item-03-052-observe-1` start 仍 `network_prepare`（与 host.prepare 同 stage，persist 不能单独证明比较门已过）。不解冻 03-012 / 05-007 / 10-003-A / 12-005 |
| 设计复核 | revision 1 fresh scoped A 级 `ACCEPT 0/0/1`（P2：下一针要 host.prepare 可区分信号） |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/1`；compose `8/8`；persist 仍 `network_prepare` |
| 风险 / 完成等级 | `A` / `功能可用：authorized 后 fingerprint 与 start 同式；persist 离开 network_prepare 比较门；execute=0；smoke 仍 not_run` |
| 直接前置 | `WO-ITEM-10-012`、`WO-ITEM-03-051` 均 `done/accepted`（012 persist 已观察） |
| 后继 | ITEM-03 model-network prepare leftover-pin。不解冻 03-012 / 05-007；不把 M2 标 complete |
| 迁移分类 | `适配复用`：已验收 `computeModelNetworkGuardDigestV1` + `computeModelNetworkDispatchFingerprintV1`；vendor copy=`0` |

本页 `ready/done/accepted` 不计 executable buffer。command/ACL/public specifier 增量=0。不新增 public 码。不解冻 012 execute。

## 1. 功能与目标

012 persist：fence 七键 active 后 `model.start`=`kind=reconciliation_required` `stage=network_prepare`。该 stage 只在 `authority.kind==="authorized"` 之后可达（`kind=error` 是 `dispatch_prepare`；`unavailable` 是 failed `NETWORK_*`）。故 persist 上 Tauri `bindPrepared` 已成功。

根因：`authority.prepare` 在 caller 未给 digest 时把 `dispatchFingerprint` 写成 `executeFenceInputHash`（tag `prologue-model-network-execute-v1\0`）。`start` 随后用 `computeModelNetworkDispatchFingerprintV1`（tag `prologue-model-network-dispatch-v1\0`，键 `attemptRef+dispatchFenceRef+networkRequestDigest+guardDigest`）比较。两式不同，比较失败固定 `network_prepare`，`host.prepare` 不可达。

完成后：fence active 后先 `computeModelNetworkGuardDigestV1`（与 start 同十键），再 `computeModelNetworkDispatchFingerprintV1`，把该 digest 交给 `bindPrepared` 并写回 authorized 结果。fence `inputHash` 仍用既有 execute-tag hash（Domain fence 不是 dispatch fingerprint）。compose Memory `bindPrepared` throw 仍 051 error recon；`functions.run` 仍可 `model_resume`（Memory Host bindPrepared ≠ 本条）。persist 观察下一诚实码。execute 成功不得当本页证据。

非目标：解冻 03-012 / 05-007 / 10-003-A / 12-005；in-memory bindPrepared；wrap Host prepare；改 fence Domain；发网；M2 complete。

## 2. 必要背景与系统边界

```text
今日（012 persist）
authority.dispatchFingerprint = executeFenceInputHash
→ start computeModelNetworkDispatchFingerprintV1
→ 永远不等
→ recon network_prepare
→ host.prepare 不可达

正确
authority 用同一 computeModelNetworkDispatchFingerprintV1
→ start 比较通过
→ host.prepare（下一诚实码）
```

owner=ITEM-03 authority leftover-pin into M2 composition。不是 Host execute，不是 bindPrepared Port。

## 3. 架构位置与调用链

```text
createRuntime
→ authority.prepare
   → sandbox apply/assert
   → fences.issue 七键 active
   → computeModelNetworkGuardDigestV1
   → computeModelNetworkDispatchFingerprintV1
   → dispatchAuthority.bindPrepared(dispatchFingerprint=该 digest)
→ model.start 比较同一 digest
→ host.prepare
```

所属层：composition leftover-pin。不是 03-012 整页。

## 4. 技术逻辑

1. `m2-runtime.ts`：fence 七键 active 之后、`bindPrepared` 之前，用 `request` 已有 `networkRequestDigest` / `credentialUseTokenRef` / `credentialAuthorizationReceiptDigest` / `hostCapabilityDigest` / `expiresAtMs`，加上本页已签发的 `sandboxLeaseRef` / `policyReceiptRef` / `preparedRef` / `targetFingerprint`，调 `computeModelNetworkGuardDigestV1`。失败 → 既有 `AUTHORITY_RELATION_INVALID`。
2. 用 `attemptRef` + `dispatchFenceRef` + `networkRequestDigest` + `guardDigest` 调 `computeModelNetworkDispatchFingerprintV1`。失败 → 既有 `AUTHORITY_RELATION_INVALID`。
3. `bindPrepared` 的 `dispatchFingerprint` 以及 authorized 返回值改用该 digest。caller 若已给合法 digest，仍以 compute 结果为准（与 start 比较式对齐）。
4. fence `issue.inputHash` 保持 `executeFenceInputHash`。禁止把 dispatch-v1 fingerprint 冒充 fence Domain inputHash。
5. 禁止新 src 文件。禁止改 `memory-host.ts`。禁止 wrap Tauri Host prepare/execute。禁止解冻 03-012。
6. compose：source 钉 `computeModelNetworkDispatchFingerprintV1` + `computeModelNetworkGuardDigestV1`。`functions.run` 仍可 `kind=reconciliation_required` `stage=model_resume`（Memory bindPrepared 051 error）。不得因 fingerprint 比较把门钉回 `NETWORK_ENFORCEMENT_UNAVAILABLE`。
7. persist 观察下一诚实码。execute 成功不得当本页或 M2 证据。

禁止：解冻 03-012；05-007；10-003-A；12-005；push；发网；新 src 文件。

## 5. Contract

### CTR-ITEM-03-108

- **Surface：** 无新 public/command/ACL。composition `authority.prepare` 签发与 start 同式的 dispatch fingerprint。
- **输入 / 输出：** fence active 后 `dispatchFingerprint` = `computeModelNetworkDispatchFingerprintV1` ok digest。start 不得因该比较失败停在 `network_prepare`。Memory compose `bindPrepared` throw 仍 051 error recon。
- **稳定错误：** 不新增码。guard/fingerprint compute 失败仍 `AUTHORITY_RELATION_INVALID`。禁止把 execute-tag hash 当 dispatch fingerprint。禁止发网。
- **Mock / 消费方：** `FX-ITEM-03-075` shipped `createRuntime` compose。01-109 WebView 观察。Memory Host `start` `dispatch_prepare` 与 Memory `bindPrepared` throw ≠ 本条。
- **版本：** `1`。把 fingerprint 收回 execute-tag hash、或解冻 03-012 均为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 persist start | 同款 seed+attach+012 fence | 不再因 fingerprint 比较停在 `network_prepare`；下一码实测 |
| 正向 compose run | createCredential+attach | 仍可 `model_resume`（Memory bindPrepared）；不得回 `NETWORK_ENFORCEMENT_UNAVAILABLE` |
| 负向 compute 失败 | guard/fingerprint invalid | `AUTHORITY_RELATION_INVALID` |
| 边界 fence inputHash | execute-tag hash | 仍作 fence issue inputHash；不是 dispatch fingerprint |
| 边界 Memory bindPrepared | Tauri inspect 缺席 | 仍 051 error recon；不是本页 |
| 恢复 persist | 同款 seed+attach | 下一诚实码；execute 成功不得当本页证据 |

设计允许：

```text
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-052.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现额外允许：

```text
packages/sdk/src/composition/m2-runtime.ts
packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
packages/sdk/test/fixtures/item-03/m2-model-catalog-resolution-compose-v1.json
```

禁止：`crates/**`、`memory-host.ts`、03-012、05-007、10-003-A、12-005、push、发网、新 src 文件。

## 7. 验收

设计-ready：九章；`### CTR-ITEM-03-108` 五字段；`check-docs` 0。

实现：

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
```

DoD：

- [x] source：`computeModelNetworkDispatchFingerprintV1`；`computeModelNetworkGuardDigestV1`；`bindPrepared` 使用该 digest；fence `inputHash` 仍 execute-tag
- [x] compose：source 钉上述两 compute；不得因本页回 `NETWORK_ENFORCEMENT_UNAVAILABLE`。Memory `model_resume` 允许
- [x] `check-docs` 0
- [x] persist 观察下一诚实码。不把 M2 标 complete；smoke 仍 `not_run`；execute 成功不得当本页证据

CLI identity（persist 只读）：

```text
scratchRoot=/Users/yijunwang/code/prologue-rc-m2-052obs
buildId=item-03-052-observe-1
tarballDigest=sha256:2007a966d1b34ae7e05451eb13fd25595e1f067dfd58af47ec8a086f3f840afd
sourceRevision=541c91255028c86a59813e118dc2269db062d7e4
tarPaths=623
locator.schemaVersion=1
```

persist：start=`kind=reconciliation_required` `stage=network_prepare` attempt `m2.observe` rev 1 op rev 2 receipt `sha256:358098757b7add920723244b0b11b9a91adbfc620a7159240531a62a3d39e4e6`（与 012 同 stage / 同 start receipt）。`functions.run`=`kind=reconciliation_required` `stage=model_resume` receipt `sha256:8726860c3632eb2b3c8297a245ae49744d1ab80c0532fde819fa29c094e2caa5`。frontend=`main-CZuR-Dab.js`（012 为 `main-Bo4GefFw.js`）。`network_prepare` 同时覆盖 fingerprint 比较失败与 `host.prepare` throw/缺行；persist 不能单独证明比较门已过。下一诚实码仍是该 stage 上的 `host.prepare`。

## 8. 失败与恢复

compute 失败仍 `AUTHORITY_RELATION_INVALID`。失败只回滚本页 allowlist。不解冻 03-012 / 05-007。

## 9. 开工顺序

1. fence 后改签发 dispatch-v1 fingerprint。
2. focused compose source oracle。
3. `check-docs`。
4. persist 观察。不把 M2 标 complete。

现在的问题：012 后 persist 因 fingerprint 两式不同永远 `network_prepare`。完成后 start 比较通过。不发网、不解冻 03-012。

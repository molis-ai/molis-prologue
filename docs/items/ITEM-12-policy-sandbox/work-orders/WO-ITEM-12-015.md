# WO-ITEM-12-015 M2 sandbox honest-none leftover-pin

> 让 shipped `createRuntime` 把 Host sandbox `capabilities()` 的诚实 `osAdapter="none"` + `provenBoundaries=[]` 收成 authority `kind=deny`，不再标 `SANDBOX_UNAVAILABLE`。policy 用一条已验收 network allow 走到 sandbox。不是解冻 12-005 OS isolation，不是解冻 007-B，不是解冻 03-012 execute。不得把 execute 成功当证据，不得把 M2 标 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-12` / `ACT-ITEM-12-015` / `CTR-ITEM-12-037` / `BEH-ITEM-12-097` / FX-075 compose |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。focused compose `8/8` start `20/20`。persist `item-12-015-observe-1` start=`NETWORK_DENIED`；run=`FUNCTION_NOT_EXECUTABLE` `/model`=`NETWORK_DENIED`。不解冻 03-012 / 12-005 / 007-B |
| 设计复核 | revision 1 coordinator scoped（沿 014 r1：不 wrap Host、不 import policy/testing、不改 osAdapter） |
| 实现复核 | compose `8/8` + start `20/20`；persist `NETWORK_DENIED` 不是 UNAVAILABLE |
| 风险 / 完成等级 | `A` / `功能可用：policy allow 后 honest-none sandbox = deny NETWORK_DENIED；apply=0；execute=0；smoke 仍 not_run` |
| 直接前置 | `WO-ITEM-12-014`、`WO-ITEM-12-007-C`、`WO-ITEM-12-005-D`、`WO-ITEM-03-051` 均 `done/accepted` |
| 后继 | persist 观察仍 `NETWORK_DENIED`（sandbox deny，不是 empty-rules）；不解冻 03-012/12-005/007-B；不把 M2 标 complete |
| 迁移分类 | `适配复用`：复用 005-D 诚实 none 快照 + 051 deny 出口 + 12-002 network allow fixture；vendor copy=`0` |

本页 `ready/done` 不计 executable buffer。command/ACL/public specifier 增量=0。不新增 authority/public 码。不解冻 005 / 007-B / 012。

## 1. 功能与目标

014 persist：empty rules → policy deny → `NETWORK_DENIED`，sandbox 未跑。若加 allow，composition 把诚实 `osAdapter="none"` 当成 `SANDBOX_UNAVAILABLE` → 051 出口 `NETWORK_ENFORCEMENT_UNAVAILABLE`。根因：Port 已回答“不能证明 isolation”，却被标成“没问到 sandbox”。UNAVAILABLE 只留给 throw / 畸形快照。

完成后：一条已验收 `network connect` allow（`origin any`，fingerprint 与 12-002 matrix 相同）。`evaluatePolicy` allow。`capabilities()` 返回 005-D 四键诚实 none。composition `kind=deny` `POLICY_DEFAULT_DENY`（既有 deny 闭集，不改 ITEM-03 Port）。051 出口仍 `NETWORK_DENIED`。`apply=0`，`execute=0`。Memory / Tauri 一律 composition honest-none Port，不 wrap Host sandbox，不 import `policy/testing`。

非目标：解冻 12-005 / 007-B / 03-012；改 `osAdapter` 字面；填 `provenBoundaries`；apply lease；发网；05-007；M2 complete；新增 public 码。

## 2. 必要背景与系统边界

```text
今日（policy allow 之后）
capabilities() 诚实 none 快照
→ composition 当 SANDBOX_UNAVAILABLE
→ NETWORK_ENFORCEMENT_UNAVAILABLE

正确
policy allow（闭集 network rule）
→ capabilities() 诚实 osAdapter=none + provenBoundaries=[]
→ kind=deny POLICY_DEFAULT_DENY
→ start failed NETWORK_DENIED
→ apply=0 execute=0
```

owner=ITEM-12 sandbox leftover-pin into M2 composition。051 已把 deny 收成 failed。本页只让诚实 none 不再冒充 unavailable。

## 3. 架构位置与调用链

```text
createRuntime
→ sandbox = createM2HonestNoneSandboxPortV1
→ rules = [network connect allow origin any]
→ authority.prepare
   → evaluatePolicy allow
   → sandbox.capabilities → 005-D none 快照
   → kind=deny POLICY_DEFAULT_DENY
→ model.start failPreparedStart(NETWORK_DENIED)
```

所属层：composition leftover-pin。不是 OS sandbox，不是 Host execute，不是改 Memory Host stub。

## 4. 技术逻辑

1. `m2-runtime.ts`：`createM2HonestNoneSandboxPortV1()`。`capabilities({schemaVersion:1})` 返回冻结 `{schemaVersion:1, hostSandboxVersion:"host-sandbox-v1", osAdapter:"none", provenBoundaries:[]}`。`apply`/`assert`/`revoke` throw `HOST_CAPABILITY_MISSING`。禁止 wrap Tauri Host sandbox。禁止 `bindMockSandboxHostV1`。禁止改 `memory-host.ts`。
2. context `rules`：一条 12-002 matrix 已验收 network allow（`rule.network.allow`，fingerprint `sha256:1acda05d…`）。`approvalPolicy` 仍 `"untrusted"`。禁止第二条 allow、禁止 tool/process allow。
3. `capabilities()` throw / 非四键 / 非 `host-sandbox-v1` → 仍 `SANDBOX_UNAVAILABLE`。
4. 合法 none 快照：走与 policy deny 相同的 `persistPreparedEffectTerminalV1` deny 出口，返回 `kind=deny` `POLICY_DEFAULT_DENY`。禁止继续 `apply`。
5. 不改 ITEM-03 Port deny 闭集。不新增码。`osAdapter` 字面仍 `"none"`。
6. compose/persist 钉 `NETWORK_DENIED` / Function `FUNCTION_NOT_EXECUTABLE` + `/model` `NETWORK_DENIED`。不是 UNAVAILABLE / recon。source 钉 allow 规则 + honest-none Port + none→deny。

禁止：解冻 12-005；改 `osAdapter`；填 provenBoundaries；03-012；push；发网。

## 5. Contract

### CTR-ITEM-12-037

- **Surface：** 无新 public/command/ACL。composition 装配 honest-none sandbox Port + 一条 network allow。无 `host-sandbox@1` 产品接线。
- **输入 / 输出：** allow network connect + `capabilities()` 诚实 none → authority `kind=deny` `POLICY_DEFAULT_DENY` → `model.start` `kind=failed` `NETWORK_DENIED`。`functions.run` `FUNCTION_NOT_EXECUTABLE` issue `/model`=`NETWORK_DENIED`。`apply=0`。
- **稳定错误：** 不新增码。capabilities throw / 畸形仍 `SANDBOX_UNAVAILABLE` → `NETWORK_ENFORCEMENT_UNAVAILABLE`。禁止把 none 快照当 isolation。禁止 allow 把本页收成发网。
- **Mock / 消费方：** `FX-ITEM-03-075` shipped `createRuntime` compose。01-109 WebView 观察。Memory Host `start` `dispatch_prepare` ≠ 本条。
- **版本：** `1`。把诚实 none 标回 unavailable、或解冻 03-012 / 12-005 / 007-B 均为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 compose run | createCredential+attach+allow 规则 | `FUNCTION_NOT_EXECUTABLE` + `/model` `NETWORK_DENIED`；不是 UNAVAILABLE / recon |
| 正向 start classification 非本页 | 051 authority unavailable harness | 仍绿 |
| 负向 capabilities throw | Port 缺席 | 仍 `SANDBOX_UNAVAILABLE` |
| 边界 Memory Host start | inspectBinding 缺行 | 仍可 `dispatch_prepare` |
| 边界 sandbox apply | 本页 deny 先返回 | apply=0；osAdapter 仍 none |
| 恢复 persist | 同款 seed+attach | start=`NETWORK_DENIED`；execute=0 |

设计允许：

```text
docs/items/ITEM-12-policy-sandbox/README.md
docs/items/ITEM-12-policy-sandbox/plan.md
docs/items/ITEM-12-policy-sandbox/contract.md
docs/items/ITEM-12-policy-sandbox/behavior.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-015.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现额外允许：

```text
packages/sdk/src/composition/m2-runtime.ts
packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
packages/sdk/test/fixtures/item-03/m2-model-catalog-resolution-compose-v1.json
```

禁止：`crates/**`、`memory-host.ts`、`policy/testing`、12-005、007-B、03-012、05-007、push、发网、新 src 文件（避免 560/623 计数漂移）。

## 7. 验收

设计-ready：九章；`### CTR-ITEM-12-037` 五字段；`check-docs` 0；design `ACCEPT` Blocker/P1=`0/0`。

实现：

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
```

DoD：

- [x] source：`createM2HonestNoneSandboxPortV1`；`rule.network.allow`；无 `bindMockSandboxHostV1`；无改 `osAdapter` 字面；none 快照 → deny 不是 `unavailable("SANDBOX_UNAVAILABLE"`
- [x] compose：attach 后 `functions.run`=`FUNCTION_NOT_EXECUTABLE` issue `/model`=`NETWORK_DENIED`；不是 UNAVAILABLE / recon
- [x] `check-docs` 0
- [x] persist 观察仍 `NETWORK_DENIED`。不把 M2 标 complete；smoke 仍 `not_run`；execute 成功不得当本页证据

## 8. 失败与恢复

capabilities throw 仍 UNAVAILABLE。失败只回滚本页 allowlist。不解冻 12-005 / 007-B / 03-012。

## 9. 开工顺序

1. composition honest-none Port + none→deny。
2. context 一条 network allow。
3. focused compose。
4. `check-docs`。
5. persist 观察。不把 M2 标 complete。

现在的问题：policy allow 后 authority 因诚实 none 永远 unavailable。完成后空 catalog 仍 AMBIGUOUS，seed+attach 给出诚实 sandbox deny。不发网、不解冻 03-012。

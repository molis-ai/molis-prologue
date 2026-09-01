# WO-ITEM-12-014 M2 PolicyReceipt leftover-pin

> 让 shipped `createRuntime` 把已验收 `createPolicyReceiptService` 接到 Model authority，替换 `{kind:disabled}` / Host topology stub。空 rules 走 `evaluatePolicy` default deny，`start`/`functions.run` 不得再因该窗口得 `NETWORK_ENFORCEMENT_UNAVAILABLE`。不是解冻 12-005 OS isolation，不是解冻 03-012 execute。不得把 execute 成功当本页或 03-051 证据，不得把 M2 标 complete。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-12` / `ACT-ITEM-12-014` / `CTR-ITEM-12-036` / `BEH-ITEM-12-096` / FX-075 compose |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。focused compose `8/8`。persist 待观察。不解冻 03-012 / 12-005 |
| 设计复核 | revision 1 `REJECT 0/1/1`；revision 2 `ACCEPT 0/0/1` |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/1`；P2 README revision 已折入 |
| 风险 / 完成等级 | `A` / `功能可用：authority 空 rules = deny NETWORK_DENIED；execute=0；smoke 仍 not_run` |
| 直接前置 | `WO-ITEM-12-002`、`WO-ITEM-12-007-C`、`WO-ITEM-03-051` 均 `done/accepted` |
| 后继 | persist 观察下一诚实码；不解冻 03-012/12-005/05-007；不把 M2 标 complete |
| 迁移分类 | `适配复用`：复用 `createPolicyReceiptService` + `evaluatePolicy` + Memory/Tauri PolicyReceipt Port；vendor copy=`0` |

本页计入 executable buffer，直到 accepted。command/ACL/public specifier 增量=0。不解冻 005 / 007-B / 012。

## 1. 功能与目标

051 persist：`start`=`kind=failed` `NETWORK_ENFORCEMENT_UNAVAILABLE`；`functions.run`=`FUNCTION_NOT_EXECUTABLE` 同 Model 码。根因：composition `approvalPolicy={kind:disabled}` 不是 `ApprovalPolicy`；authority 把 evaluator **输入** 直接打进 Host `policyReceipt.issue`（Port 要的是 IssueFacts）；Memory Host `policyReceipt` 恒 topology reject。`evaluatePolicy` 从未运行。sandboxMode `{kind:none}` 不是 `SandboxModeV1`。

完成后：composition `createPolicyReceiptService({receiptPort})`。`approvalPolicy="untrusted"`，`sandboxMode="read_only"`，`rules=[]`。`evaluatePolicy` 空规则 → `deny` `POLICY_DEFAULT_DENY`。authority `kind=deny` → 051 出口 `NETWORK_DENIED`。`settleAttempt=0`，`host.execute=0`。Memory 路径用 ITEM-12 in-memory Port，不改 Memory Host stub。不解冻 OS sandbox。禁止加 allow 规则把本页做成发网。

非目标：解冻 12-005 / 007-B / 03-012；改 `evaluatePolicy` 默认 deny；加 openai allow 规则；发网；05-007；M2 complete。

## 2. 必要背景与系统边界

```text
今日
approvalPolicy={kind:disabled} + Host.issue(evaluator input)
→ POLICY_RECEIPT_UNAVAILABLE → NETWORK_ENFORCEMENT_UNAVAILABLE

正确
approvalPolicy="untrusted" + rules=[]
→ createPolicyReceiptService → evaluatePolicy default deny
→ receiptPort.issue(IssueFacts)
   Tauri live policy-receipt@1 → Host Port
   Memory / 无 capability → createM2MemoryPolicyReceiptPortV1
→ authority kind=deny POLICY_DEFAULT_DENY
→ start failed NETWORK_DENIED
```

owner=ITEM-12 PolicyReceipt leftover-pin into M2 composition。051 已把 deny 收成 failed。本页只让 evaluator 诚实跑起来。

## 3. 架构位置与调用链

```text
createRuntime
→ receiptPort = policy-receipt@1 Host Port
              | createM2MemoryPolicyReceiptPortV1（Memory / 无 capability）
→ policyReceipts = createPolicyReceiptService({receiptPort})
→ authority.prepare
   → evaluatePolicy → receiptPort.issue(facts)
   → decision deny → kind=deny
→ model.start failPreparedStart(NETWORK_DENIED)
```

所属层：composition leftover-pin + ITEM-12 in-memory PolicyReceipt Port。不是 OS sandbox，不是 Host execute，不是改 ITEM-02 Memory Host stub。

## 4. 技术逻辑

1. `m2-runtime.ts`：`createPolicyReceiptService({ receiptPort })`。禁止把 evaluator 输入直传 Host Port。禁止把 Memory Host enumerable stub 当 live Port。
2. context：`approvalPolicy="untrusted"`（12-009 v1 地板）；`sandboxMode="read_only"`；`rules=[]`。删除 `{kind:disabled}` / `{kind:none}`。
3. persist Port：Host 广告 `policy-receipt@1` 或 Tauri enumerable `policyReceipt` 时 `createPolicyReceiptService({receiptPort: host.policyReceipt})`。Memory Host **不得**改 topology stub（ITEM-02 ASSERT-05）。无 `policy-receipt@1` 时 composition 使用 ITEM-12 in-memory Port（`createM2MemoryPolicyReceiptPortV1`），只 persist IssueFacts 快照。
4. sandbox：保持现有 Tauri / `closedUnavailablePort`。本页 deny 先返回，不要求 apply，不 import `policy/testing`，不 `bindMockSandboxHostV1`。`osAdapter` 仍 `"none"`。
5. 禁止改 `evaluatePolicy` 空规则语义。禁止加 allow 规则。禁止用 Host execute / 发网证明本页。
6. compose/persist 钉 `NETWORK_DENIED` / Function `FUNCTION_NOT_EXECUTABLE` + `/model` `NETWORK_DENIED`。不是 UNAVAILABLE。

禁止：解冻 12-005；改 `osAdapter` 字面；改 03-012；push；发网。

## 5. Contract

### CTR-ITEM-12-036

- **Surface：** 无新 public/command/ACL。composition 装配 `createPolicyReceiptService`；无 `policy-receipt@1` 时用 ITEM-12 in-memory Port。
- **输入 / 输出：** `approvalPolicy="untrusted"` + `rules=[]` + network connect → `evaluatePolicy` `deny` `POLICY_DEFAULT_DENY` → `model.start` `kind=failed` `NETWORK_DENIED`。`functions.run` `FUNCTION_NOT_EXECUTABLE` issue `/model`=`NETWORK_DENIED`。
- **稳定错误：** 不新增码。未接线仍可 `NETWORK_ENFORCEMENT_UNAVAILABLE`。Host execute 失败仍既有 NETWORK_* / recon。禁止 allow 规则把本页收成发网。
- **Mock / 消费方：** `FX-ITEM-03-075` shipped `createRuntime` compose。01-109 WebView 观察。Memory Host `start` `dispatch_prepare` ≠ 本条。
- **版本：** `1`。生产留 `{kind:disabled}` 直传 Host issue、或解冻 03-012 / 12-005 均为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 compose run | createCredential+attach+builder | `FUNCTION_NOT_EXECUTABLE` + `/model` `NETWORK_DENIED`；不是 UNAVAILABLE / recon |
| 正向 start classification 非本页 | 051 authority unavailable harness | 仍绿 |
| 负向空 catalog | 不 create model | 仍 AMBIGUOUS/STALE |
| 边界 Memory Host start | inspectBinding 缺行 | 仍可 `dispatch_prepare` |
| 边界 sandbox | 本页 deny 先返回 | apply=0；osAdapter 仍 none |
| 恢复 persist | 同款 seed+attach | start=`NETWORK_DENIED`；execute=0 |

设计允许：

```text
docs/items/ITEM-12-policy-sandbox/README.md
docs/items/ITEM-12-policy-sandbox/plan.md
docs/items/ITEM-12-policy-sandbox/contract.md
docs/items/ITEM-12-policy-sandbox/behavior.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-014.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现额外允许：

```text
packages/sdk/src/composition/m2-runtime.ts
packages/sdk/src/policy/adapters/m2-memory-policy-receipt.ts
packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
packages/sdk/test/fixtures/item-03/m2-model-catalog-resolution-compose-v1.json
```

禁止：`crates/**`、12-005、007-B、03-012、05-007、push、发网。

## 7. 验收

设计-ready：九章；`### CTR-ITEM-12-036` 五字段；`check-docs` 0；design `ACCEPT` Blocker/P1=`0/0`。

实现：

```bash
node node_modules/vitest/vitest.mjs run packages/sdk/test/item-03/m2-model-catalog-resolution-compose.test.ts
```

DoD：

- [ ] source：`createPolicyReceiptService`；无 `{kind:"disabled"}` / `{kind:"none"}`；`approvalPolicy: "untrusted"`；`sandboxMode: "read_only"`；无 `bindMockSandboxHostV1`；无改 `memory-host.ts`
- [ ] Memory 路径用 `createM2MemoryPolicyReceiptPortV1`；Memory Host topology stub 字节不变
- [ ] compose：attach 后 `functions.run`=`FUNCTION_NOT_EXECUTABLE` issue `/model`=`NETWORK_DENIED`；不是 UNAVAILABLE / recon
- [ ] `check-docs` 0
- [ ] persist 观察下一诚实码。不把 M2 标 complete；smoke 仍 `not_run`；execute 成功不得当本页证据

## 8. 失败与恢复

Host receipt persist 失败仍 UNAVAILABLE。失败只回滚本页 allowlist。不解冻 12-005 / 03-012。

## 9. 开工顺序

1. ITEM-12 in-memory PolicyReceipt Port。
2. composition wrap `createPolicyReceiptService` + 合法 context；Memory 不走 Host stub。
3. focused compose。
4. `check-docs`。
5. persist 观察。不把 M2 标 complete。

现在的问题：authority 因 evaluator 未接线而永远 unavailable。完成后空 catalog 仍 AMBIGUOUS，seed+attach 给出诚实 default deny。不发网、不解冻 03-012。

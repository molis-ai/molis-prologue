# WO-ITEM-03-041 public Model start on real Host

> 01-109 在真实 WebView ready Runtime 上调用 public `model.start`，得到 `RECONCILIATION_REQUIRED`（`retry=never`）。本页只冻结该公开调用在无 Provider smoke 时的闭集分类。未冻结前不得实现。Memory Host 不能关闭本切片。不得把 Host/Provider `not_run` 写成 pass。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-03` / `ACT-ITEM-03-041` / `CTR-ITEM-03-004` production call / `BEH-ITEM-03-023` |
| 设计修订 | `1` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 当前 blocker | 01-109 观察 `model.start`=`RECONCILIATION_REQUIRED`。须先冻结：无 Provider 时公开码应是既有 Model 闭集（如 Provider/capability unavailable）还是必须走 reconcile；Host/Provider smoke 仍默认 `not_run`。不 Mock、不改 01-109 SDK |
| 优先级 / Milestone | `P0` / `M2` |
| 直接前置 | ITEM-03 已验收 P0 Model 调用链；`WO-ITEM-02-045` accepted Host handshake；`WO-ITEM-01-109` 观察 |
| 后继 | `WO-ITEM-01-109` 可重跑 typed Model；不把 M2 标 complete |

本页 `incomplete/blocked` 不计 executable buffer。不是 `WO-ITEM-03-018` failover，也不是 `WO-ITEM-03-019` type-only leftover-pin。

## 1. 功能与目标

M2 要求真实消费者至少一次 typed Model 或 Function 调用。01-109 已绑定 `projectModule({module:"model"})`=`ready+facadeBound:true`，随后 `model.start` 以 chat purpose / 无 Provider 配置 fail-closed `RECONCILIATION_REQUIRED`。完成后，同一公开调用在真实 Host 上必须给出闭集、可恢复的 Model 码；无 Provider 时允许诚实 `not_run` 或 closed unavailable，不得把 reconcile 当成“已调用成功”。

非目标：实现真实 Provider 发网；把 smoke `not_run` 标 pass；Memory Host；01-109 内改 SDK；解锁 `03-018`/`03-019` 整页；把 M2 标 complete。

## 2. 必要背景与系统边界

public `model.start` 形状已由 ITEM-01 composition 测试冻结。真实 Tauri Host 无 Provider adapter / 凭证时，01-109 不得读 `.env`/Keychain。`RECONCILIATION_REQUIRED` 在 Model 域通常表示 Host execute 结果未知，不是“没配置 Provider”。若生产路径把 missing Provider 映射成 reconcile，调用方无法区分重启对账与能力缺失。

owner=ITEM-03 Model call/error 分类。Host network command 已由 ITEM-02 登记，不在本页扩 topology。

## 3. 架构位置与调用链

```text
createRuntime({app, host: createTauriHost(), startup})
→ runtime.model.start(closed input)
→ Model prepare / authority / Host model-network
→ terminal 或闭集错误
```

所属层：Model application/error mapping。禁止 ITEM-01 改码。

## 4. 技术逻辑

设计未冻前禁止编码。必须先写清：

1. 无 Provider / 无 capability 的公开码（沿用既有闭集，不发明第二套）；
2. 何种 Host 未知才是 `RECONCILIATION_REQUIRED`；
3. Host/Provider smoke 仍默认 `not_run` 的条件与不得 Mock。

## 5. Contract

### CTR-ITEM-03-004

- **Surface：** 无新 public export。生产 `runtime.model.start` 在真实 Host 上的闭集错误。
- **输入 / 输出：** 输入是 01-109 已用的 closed `model.start` 对象。输出是 typed terminal 或既有 Model/Host 闭集码。
- **稳定错误：** 禁止把 missing Provider 静默改成成功。`RECONCILIATION_REQUIRED` 只用于真正需要 reopen/inspect 的未知执行。
- **Mock / 消费方：** 真实 WebView + shipped `createRuntime`。Memory Host 不是本条证据。
- **版本：** 沿用现有 Model call Contract。新 public 码为 breaking。

## 6. 行为与边界

设计阶段允许修改：

```text
docs/items/ITEM-03-model-credential-usage/README.md
docs/items/ITEM-03-model-credential-usage/plan.md
docs/items/ITEM-03-model-credential-usage/contract.md
docs/items/ITEM-03-model-credential-usage/behavior.md
docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-041.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

禁止 01-109 改 SDK、读 secret、Memory Host 升格、把 03-018/019 整页标 ready。

## 7. 验收

设计-ready（本页当前未达到）：

1. 九个必需章节存在；`### CTR-ITEM-03-004` 五字段闭合。
2. missing Provider 与真正 reconcile 的分界已写进 behavior。
3. Host/Provider smoke 默认 `not_run` 仍诚实。
4. `node scripts/check-docs.mjs` 退出 0。

## 8. 失败与恢复

当前生产路径保持 `RECONCILIATION_REQUIRED` fail-closed。设计失败则本页 blocked，不编码。实现失败回滚本刀。

## 9. 开工顺序

1. 对照 01-109 `observe-run-1.json` 冻结公开码。
2. 设计 `ready` 后再实现最小分类/路径。
3. 01-109 重跑 typed Model。
4. 不把 M2 标 complete。

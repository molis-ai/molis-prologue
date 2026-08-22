# WO-ITEM-08-011-CUR Root permission current contextRef kind Domain（无 relationRevision / 无 inspect）

> 本页是 ACT-ITEM-08-011 的 **011-CUR** 唯一开工入口。实现者只读本页、CTR-ITEM-08-023、已验收 [`008-002`](./WO-ITEM-08-002.md) `ExactRef<"agent-run">`、CTR-ITEM-08-009 owner 句、CTR-ITEM-12-011 inspect **输入**两键 `{schemaVersion,contextRef}`。这是一份可独立观察的 **组合 Domain** 切片：闭集 `{ schemaVersion, contextRef }` → leftover 钉数字 `1` + ExactRef `"agent-run"`。**不是** inspect 实现。**不是** current-binding view。**不是** leftover 钉 `relationRevision`。**不是** leftover 钉 `currentRef`。**不是** attach / replace。**不得把 08-011 / 07-010 / 12-009 / 10-002 整页标 ready。** 不得关 `BLOCK-10-002-02`。字母名是 **`CUR`**。不得用 `A`。不得用 `E`。不得用 JOIN。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-08` / `ACT-ITEM-08-011` 切片 `08-011-CUR` / `CTR-ITEM-08-023` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | final review：`ACCEPT`；Blocker/P1/P2=`0/0/0`；focused 12/12；主 Session 回归 24/24；`ARCHITECTURE_VALID` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Domain `validateRootPermissionContextRefV1`。**不覆盖** inspect Port / attach CAS / relationRevision / 08-011 整页 |
| 已完成前置 | `WO-ITEM-08-002` `done`。CTR-ITEM-08-009 已写死 root locator=`ExactRef<"agent-run">`。CTR-ITEM-12-011 inspect 输入两键已写死，`contextRef` kind 留 `ExactRef<string>` 给本 owner |
| 直接后继 | leftover relationRevision 上限 / write CAS / inspect Port / currentRef 信封仍开。08-011 / 12-009 / 10-002 整页仍 blocked |
| 迁移分类 | `适配复用` 08-009 root locator kind + 12 inspect 输入两键；vendor copy=`0` |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` `{schemaVersion,contextRef}` kind=`agent-run` | **closed**（本刀 leftover 钉） |
| `02` relationRevision 起始/上限/codec / currentRef 双必填 / inspect Port | **out of scope** |
| `03` attach/replace CAS / 08-011 / 12-009 整页 | **out of scope** |

本页关闭 08-011 leftover 的 **root current context locator kind Domain** 半边。不把 08-011 标 ready。12 仍不得另开 inspect 微 WO：CTR-011 inspect **view** 含未冻 `relationRevision` bound，write CAS / restart / stale code 仍开。禁止独立 `{ runRef }` wrap。禁止 leftover 钉 `relationRevision` 整数界（CTR-ITEM-08-009 明文未冻起始值、上限、codec）。禁止把 `currentRef` 与 `contextRef` 绑成双必填（inspect **输入**没有 `currentRef`；view 的 `relationRevision` 未冻，不能诚实省略后冒充 view）。禁止发明 `PERMISSION_CONTEXT_INVALID`。

**为什么能冻：** CTR-ITEM-08-009 已写死 root 执行 context 的 exact locator 是既有 `ExactRef<"agent-run">`。CTR-ITEM-12-011 inspect **输入**已写死 `{schemaVersion:1, contextRef: ExactRef<string>}`，并明确 kind 未冻、该 shape **不是** 08/12 实现授权。本刀只把 inspect 输入两键收成闭集编译器，leftover 钉 08 已写死的 kind。不读 current，不 persist，不实现 Port。

**为什么不是 inspect：** 无 `currentRef`，无 `relationRevision`，不 get store，不 before/after。extra `inspect` / `currentRef` / `relationRevision` 即非法。

**为什么不是 08-002 再包一层：** 08-002 start handle 是 `{runRef,sessionRef,operationRef,state,revision}`。本刀字段名是 `contextRef`，不是 `runRef`。08-002 合法 handle 对本刀非法。本刀合法两键对 08-002 非法。extra `runRef` 对本刀非法。

## 1. 功能与目标

`packages/sdk/src/agent/domain/permission-current-context.ts#validateRootPermissionContextRefV1`。无 public export。

```text
validateRootPermissionContextRefV1(input)
→ 根两键 { schemaVersion, contextRef }
→ leftover 钉 schemaVersion=1
→ leftover 钉 contextRef ExactRef "agent-run"
→ 冻结两键或 AGENT_INPUT_INVALID
```

### 1.1 leftover 钉

优先级：根信封 → leftover 钉 `schemaVersion` 数字 `1` → leftover 钉 ExactRef。

- 根闭集恰好 `{schemaVersion, contextRef}`。缺一键 / extra-key / 禁止键 → `AGENT_INPUT_INVALID`
- `schemaVersion` leftover 钉数字 `1`。用 `Object.is(..., 1)`（拒绝 `"1"` 与 `-0`）
- `contextRef` leftover 钉 `ExactRef<"agent-run">` 三键 `{ kind, id, revision }`：`kind==="agent-run"`；`id` UTF-8 `1..256` 且 `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`；`revision` 整数 `1..2147483647` 非 `-0`。字符串 `"1"` 非法。**不** leftover 钉 `revision===1`（Run revision 递增；Contract 未写死 context revision 恒 1）
- 禁止调用 `validateExactRef` / `copyExactRefForAgent` / 08-002 产品 / 12 任何产品 / 07-010-COMP 产品
- 禁止 import `policy/**` / `character/**` / `model/domain` / `host/` / `composition/`
- extra `permissionSnapshotRef` / `executionPermissionSnapshotRef` / `current` / `currentRef` / `compositionRef` / `runRef` / `relationRevision` / `parent` / `issue` / `revalidate` / `attach` / `owner` / `execute` / `path` / `value` / `candidateRef` / `inspect` → `AGENT_INPUT_INVALID`
- 12 inspect **view** 四键 `{schemaVersion,contextRef,currentRef,relationRevision}` 对本刀非法
- 07-010-COMP 两键对本刀非法
- HAND 四键 / VIEW 五键对本刀非法
- 不关 `BLOCK-12-009-06` 整行（write CAS / relationRevision 仍开）
- 不关 `BLOCK-10-002-02`

### 1.2 非目标

inspect Port；attach/replace CAS；relationRevision bound；currentRef 信封；08-011 整页 ready。

## 2. 必要背景与系统边界

ITEM-08 独占 `packages/sdk/src/agent/**` 与 `packages/sdk/test/item-08/**`（与 ITEM-07 分文件，不改 07 产品）。`agent/domain` 只许同域 domain 或 kernel。无 `Date`、无 Promise、无 Host。12 inspect 输入两键是 consume-side 形状，不是 12 实现授权，也不是本刀去实现 inspect。

## 3. 架构位置与调用链

```text
validateRootPermissionContextRefV1({ schemaVersion, contextRef })
→ 根两键
→ leftover 钉 schemaVersion=1
→ leftover 钉 ExactRef "agent-run"
→ { status:"ok", value } | { status:"error", code:"AGENT_INPUT_INVALID" }
```

后继 inspect / attach 仍 blocked。本刀输出不是 current ref，不是 relation revision。

## 4. 技术逻辑

允许修改：

```text
docs/items/ITEM-08-agent-loop-control/work-orders/WO-ITEM-08-011-CUR.md
packages/sdk/src/agent/domain/permission-current-context.ts
packages/sdk/test/item-08/p0/permission-current-context.test.ts
packages/sdk/test/fixtures/item-08/permission-current-context.v1.json
```

禁止改 08-001～010 产品、`run.ts`、`start-agent.ts`。禁止改 08-011 / 07-010 / 12-009 / 10-002 整页页首为 ready。禁止改 `policy/**` / `character/**` / `host/` / public / 42/13 / roadmap。禁止占用 `FX-ITEM-08-001`～`020`。fixture `FX-ITEM-08-021`。数字字面不得下划线。源码不得 `https://` / `fetch(` / `new Date` / `validateExactRef` / `issue(` / `attach` / `revalidate` / `relationRevision`。

与 07-010-COMP 正交：COMP 不改本 allowlist。

## 5. Contract

### CTR-ITEM-08-023

**Surface：** `packages/sdk/src/agent/domain/permission-current-context.ts#validateRootPermissionContextRefV1`。无 public export。

**输入 / 输出：** closed `{schemaVersion, contextRef}` → frozen `{schemaVersion:1, contextRef: ExactRef<"agent-run">}` 或 `{status:"error", code:"AGENT_INPUT_INVALID"}`。

**稳定错误：** `AGENT_INPUT_INVALID`。禁止发明 `PERMISSION_CONTEXT_INVALID`。禁止发 `AGENT_COMMAND_INVALID`（本刀不是 command decode）。

**Mock / 消费方：** focused `FX-ITEM-08-021`。不要冻 08-011 / 12-009 / 10-002。12 不得把本刀当 inspect 授权。ITEM-10 不得把本刀当 current identity。

**版本：** `1`。relationRevision leftover 钉 / currentRef 双必填 / inspect Port / attach / 08-011 整页进入本切片为 breaking。

## 6. 行为与边界

N/A：Host、Store、Clock、secret。无 `Date`。同输入两次输出逐字段相同。不声明 current。不推进 relation revision。error 无绝对路径、prompt、secret。

## 7. 验收

`permission-current-context.v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-08-021",contractVersion:1,cases:[...]}`。至少：

1. `legal-min` 两键 kind=`agent-run` → ok 且逐字段冻结
2. 缺 `contextRef` 非法
3. extra `currentRef` 非法
4. extra `relationRevision` 非法
5. extra `runRef` 非法
6. extra `permissionSnapshotRef` 非法
7. kind=`agent-resolution-receipt` 非法
8. kind=`permission-snapshot` 非法
9. `schemaVersion` 字符串 `"1"` 非法
10. inspect view 四键非法
11. 源码不得含 `validateExactRef` / `issue(` / `attach` / `revalidate` / `relationRevision` / `policy/` / `new Date`

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-08/p0/permission-current-context.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [x] 两键 context locator；kind leftover 钉 `agent-run`；零 I/O
- [x] 不是 inspect / attach / relationRevision leftover / `011-A`；不关 `BLOCK-10-002-02`
- [x] 08-011 / 12-009 / 10-002 整页仍 blocked
- [x] review Blocker/P1=0

## 执行结果

focused 12/12；主 Session COMP+CUR 回归 24/24；`ARCHITECTURE_VALID`。独立复核 ACCEPT，Blocker/P1/P2=`0/0/0`。08-011 / 12-009 / 10-002 整页仍 `incomplete/blocked`。未 leftover 钉 `relationRevision`。未实现 inspect / attach。未关 `BLOCK-10-002-02`。

## 8. 失败与恢复

需要 leftover 钉 relationRevision / currentRef 双必填 / inspect Port / attach / 把 08-011 标 ready 时停止 `contract_review`。

## 9. 开工顺序

页首已 `ready / done`。08-011 整页保持 `incomplete/blocked`。独立复核 `ACCEPT`。禁止 `011-A`。

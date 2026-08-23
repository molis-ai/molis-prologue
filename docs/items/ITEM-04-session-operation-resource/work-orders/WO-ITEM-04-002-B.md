# WO-ITEM-04-002-B — Session service type-only facade oracle correction

> 这是 accepted `WO-ITEM-04-002` 的最窄 test-owner correction。它只让 CASE-002 接受后续架构修复已经建立的合法 `SessionSnapshot` type-only re-export；不修改 production、public 类型形状、运行时行为或 Session Contract。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-002-B` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh scoped review Blocker/P1/P2=`0/0/0` |
| 优先级 / 完成等级 | `P0 test correction` / `功能可用` |
| Contract / Behavior | `CTR-ITEM-04-001`；`BEH-ITEM-04-002/022`（语义不变） |
| 已完成前置 | `WO-ITEM-04-002` `done/accepted`；架构修复 `00e63aff` 已进入 current source |
| 迁移分类 | `correction`；无 Adeptify 源码迁移或 vendor 登记 |

**完成说明（2026-08-24）：** CASE-002先同步合法type-only dependency edge，再用全source AST exact oracle限定唯一`SessionSnapshot` re-export；两轮review发现的same-module与local/export-assignment绕过均已关闭。完整suite 18/18、strict TypeScript与scoped diff通过，production零改动，fresh最终review Blocker/P1/P2=`0/0/0`。

## 1. 功能与目标

`packages/sdk/test/item-04/session-service.test.ts` 的 CASE-002 稳定失败：current `serviceDependencies` 比旧 expected 多一条：

```text
{ kind: "export", specifier: "../domain/session.js", typeOnly: true }
```

这不是 production 越层或意外 public owner。`SessionSnapshot` 的声明 owner 仍唯一位于 `session/domain/session.ts`；`session/application/session-service.ts` 只做 type-only re-export，`session/public/session.ts` 与 `session/public/session-p0-api.ts` 再从 Application accepted surface 转出该类型。后续 Agent Application 只依赖 `session/public/session.ts`，从而不直接 deep-import 另一领域的 Domain。提交 `00e63aff` 明确以 “restore layer facades” 引入这条链，且 current `applicationDependenciesAllowed` 已把 same-domain Domain type edge判为合法。

因此旧 CASE-002 的 exact dependency oracle 已过期。删除 production re-export 会破坏当前合法 Public→Application→Domain 类型面，并迫使消费者回到跨领域 Domain deep import。

初版 correction 只在 `dependencyEdges` expected 中加入 export edge，仍不完整：该 helper 只记录 module specifier 与 declaration-level `typeOnly`，会把 `export type { SessionSnapshot }`、其他 named binding、named alias、多个 binding和 `export type *` 折叠成同一条边；`exportedDeclarations` 又不读取 `ExportDeclaration`。第二版虽检查 matching specifier，却仍会漏掉额外的local `export type { OwnerScope }`、`export { createSessionCore }` 或 `ExportAssignment`。因此 CASE-002 必须同时检查 edge，以及整个source AST中的完整 `ExportDeclaration | ExportAssignment` 集合，不能按 accepted specifier 预过滤后签收public surface。

## 2. 必要背景与系统边界

允许修改：

```text
docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-002-B.md
packages/sdk/test/item-04/session-service.test.ts
```

禁止修改 `packages/sdk/src/**`、fixture、Item README、`roadmap.md`、Contract/Behavior、API report、package/lock、OX disposition/README 及其他 Item/WO。

本任务不增加或删除 export，不改变 `SessionSnapshot` 声明 owner、`SessionApplicationService` 方法、错误、状态机、存储、Host effect、fixture或18-case结构。若测试暴露第二条未解释的 source edge或需要 production 改动，停止并回到 Contract review。

## 3. 架构位置与调用链

```text
Session Domain declaration owner
→ Session Application type-only facade
→ Session Public facade
→ Agent Application cross-domain consumer
```

本 correction 只拥有 Session Application source oracle；Domain 声明、Public facade、Agent consumer与runtime调用链均保持 current accepted source不变。

## 4. 技术逻辑

CASE-002 先在 `serviceDependencies` exact expected 中保留 existing `../domain/session.js` type import之后的同 specifier type-only export edge，再递归收集完整source AST中的全部 `ExportDeclaration | ExportAssignment` 并检查：

1. 全文件该集合恰好一个节点，禁止额外local re-export或任意`ExportAssignment`；
2. 唯一节点必须是 `ExportDeclaration`，module specifier exact为 `../domain/session.js`；
3. declaration必须为 `export type`；
4. `exportClause` 必须是 `NamedExports`，禁止star或namespace export；
5. elements恰好一个，name必须是identifier `SessionSnapshot`；
6. `propertyName` 必须 absent，禁止任何alias；额外binding同样因cardinality失败。

同时保留：

- exact ordered dependency comparison；
- `applicationDependenciesAllowed` 全图检查；
- Host/Adapter/Storage forbidden edge负向证明；
- exact source declaration export、factory closed keys、ambient I/O/time/random deny；
- 其余17个业务、并发、恢复、安全和corruption cases。

此 correction 只读source text并解析AST，无产品I/O、Clock、CAS、Host、secret、持久化、并发、回滚或恢复状态。失败时只保持test red；不得用skip、放宽predicate或删除exact equality恢复绿色。

## 5. Contract

### CTR-ITEM-04-001

- **Surface：** 既有 internal `SessionApplicationService` 与其 `SessionSnapshot` type-only facade；public API 与 runtime surface 不变。
- **输入 / 输出：** production source AST → exact dependency/export verdict；Session runtime输入输出不变。
- **稳定错误：** test assertion failure；不新增或修改 Session runtime error。
- **Mock / 消费方：** CASE-002 source oracle；真实consumer为Session Public facade与Agent Application。
- **版本：** CTR-ITEM-04-001 current version不变；本 correction无wire/API变化。

## 6. 行为与边界

- Success：唯一合法type-only `SessionSnapshot` facade被接受，其余17个runtime/recovery/security cases不变。
- Failure：alias、star、extra binding、local re-export、nested export、export assignment或错误module任一出现即失败。
- 并发/恢复：test-only AST读取，无共享writer或durable state。
- 安全：不允许value export或扩大Application surface；production与fixture零改动。

## 7. 验收

在 `/Users/yijunwang/code/prologue` 运行，expected exit `0`：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-04/session-service.test.ts
node node_modules/typescript/bin/tsc --noEmit --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node packages/sdk/src/session/application/session-service.ts packages/sdk/src/session/ports/session-repository.ts packages/sdk/test/item-04/session-service.test.ts
git diff --check -- docs/items/ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-002-B.md packages/sdk/test/item-04/session-service.test.ts
```

Definition of Done：

- CASE-002 exact graph包含合法的 type-only export edge，并以全文件AST oracle证明零local re-export/ExportAssignment，以及唯一named、无alias、无star、无额外binding的 `SessionSnapshot` export；
- 完整 `session-service.test.ts` 18/18通过，TypeScript无错误；
- production、fixture与禁止范围无本 correction 改动；
- scoped diff只包含本 WO 与CASE-002 test oracle更新，且 whitespace gate通过。

## 8. 失败与恢复

若 source oracle 发现第二条必须公开的类型，先回到 ITEM-04 Contract/owner review，不得继续扩expected。测试失败不产生外部副作用；只保留scoped diff并恢复exact oracle。

## 9. 开工顺序

1. 复现旧 dependency edge失败并核对 current facade调用链。
2. 同步合法edge，补全文件ExportDeclaration/ExportAssignment exact AST oracle。
3. 运行18-case focused与strict TypeScript。
4. 用alias/star/local/default/nested等对抗路径做fresh review。
5. 主 Session同步README/roadmap并创建聚焦checkpoint。

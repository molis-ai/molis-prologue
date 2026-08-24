# WO-ITEM-01-020 Cross-Item status oracle decoupling correction

> 本 WO 修复五个产品行为测试对外国 Work Order 一次性生命周期状态的错误耦合。产品行为、source delegation、安全边界和 owner Contract 均不变；Work Order 状态继续由 ITEM-01 docs gate 与各 Item README/roadmap 唯一校验。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / repository test-governance correction |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh scoped review Blocker/P1/P2=`0/0/0` |
| 优先级 / 完成等级 | `P0 test correction` / `功能可用` |
| 直接前置 | `WO-ITEM-01-017` `done/accepted` |
| 迁移分类 | `全新实现`：Prologue 自有 test harness 修正；vendor-in=`0` |

**完成说明（2026-08-24）：** 五个目标 suite 47/47、直接 owner 回归 80/80、strict TypeScript、architecture 与 scoped diff通过；删除的223行经fresh review逐块确认仅为外国/父WO历史状态读取与断言，产品行为、source delegation、CAS、错误及安全负向oracle完整保留。Blocker/P1/P2=`0/0/0`。

## 1. 功能与目标

五个 ITEM-10/12/14 产品行为 suite 的真实行为断言均已通过，但各自在 case 末尾读取其他 Item 的父页或 Work Order，并要求其仍是历史 `incomplete / blocked`。相关切片后来已合法进入 `ready / done`，导致全量 Vitest 在产品行为正确时稳定失败。

本 correction 删除这些跨文档生命周期快照。测试继续验证各自拥有的输入闭集、错误、CAS/状态转换、source delegation、安全边界与明确非目标；文档状态及链接仍由 `check-docs` 唯一负责。

## 2. 必要背景与系统边界

Work Order 状态是推进信息，不是 SDK runtime Contract。同一产品行为测试可以验证“当前实现不得调用尚未接入的 owner”，但不能通过读取外国 Markdown 并固定其阶段来证明该行为；外国 owner 合法完成后，这种断言只制造假回归。

非目标：不修改 production、fixture、Contract/Behavior、错误码或状态机；不放宽 source token、delegation、effect/permission/grant/fence 边界；不改变 docs gate 对 Work Order 状态和 README 链接的检查。

## 3. 架构位置与调用链

```text
产品 source + fixture
→ ITEM-10/12/14 focused behavior oracle
→ runtime / source-boundary verdict

Work Order Markdown + Item README + roadmap
→ ITEM-01 check-docs
→ lifecycle/link verdict
```

两条链保持独立。产品 suite 不再消费外国 WO 状态；ITEM-01 继续拥有 repository documentation governance。

## 4. 技术逻辑

1. 从五个 suite 删除只为读取外国 WO/父页而存在的 `readFile`、路径常量和状态正则断言。
2. 保留同一 case 内所有 production source、方法调用、闭集、错误、CAS、零副作用和负向 token 断言。
3. 不用更宽 predicate、skip、todo 或 timeout 代替被删断言。
4. 运行五文件 focused gate，再运行其直接 owner 回归与 strict TypeScript。
5. 单独运行 docs/architecture gate，证明生命周期与架构治理没有被取消。

## 5. Contract

### CTR-ITEM-01-034

- **Surface：** 既有 `scripts/check-docs.mjs` 文档状态/link gate；本 WO 不改变其 production API。
- **输入 / 输出：** Work Order Markdown、Item README 与 current fact source → 既有 `DOCS_VALID` 或 `DOCS_INVALID`；产品行为测试只输出其 runtime/source-boundary verdict，不再输出外国生命周期 verdict。
- **稳定错误：** 沿用 `DOCS_INVALID` 与各产品 suite 的既有失败；不新增错误码，不吞掉产品断言失败。
- **Mock / 消费方：** `check-docs.test.ts` 与真实 repository docs 是生命周期消费者；五个 focused suite 只消费各自 source/fixture。
- **版本：** CTR-ITEM-01-034 internal semantic contract `1`，无 wire/public API 变化。

## 6. 行为与边界

- Success：外国 WO 合法推进时，只要产品 Contract 未变，产品 suite 仍绿色；docs gate独立验证状态/link。
- Failure：产品 source、错误、状态机、CAS、delegation 或禁止 token 漂移时，原有断言仍失败。
- 并发：N/A；测试只读固定 source/fixture，不创建共享 writer。
- 恢复：N/A；无持久化或外部副作用。
- 安全：不删权限、effect、grant、fence、零副作用与敏感数据负向断言。

唯一允许修改：

```text
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-020.md
packages/sdk/test/item-10/p0/mock-effect-ledger.test.ts
packages/sdk/test/item-10/p0/mock-hitl-controller.test.ts
packages/sdk/test/item-10/p0/mock-hitl-terminal.test.ts
packages/sdk/test/item-12/p0/permission-snapshot-candidate.test.ts
packages/sdk/test/item-14/p0/frozen-model-tool-bundle.test.ts
```

验收后仅由主 Session 串行更新 ITEM-01 README 与 roadmap。

## 7. 验收

1. 五个 suite 不再读取或断言外国 Work Order/父页状态。
2. scoped diff 中删除内容全部属于文档读取、状态/链接/文字 token 快照；不得删除产品行为或 source-boundary oracle。
3. 五文件 focused gate 47/47 通过，直接 owner 回归 80/80 通过，Type Errors 0。
4. strict TypeScript、architecture、docs 与 scoped diff/whitespace gate通过。
5. fresh scoped review Blocker/P1 为 0。

验证命令：

```text
node node_modules/vitest/vitest.mjs run --no-cache --maxWorkers=1 --fileParallelism=false packages/sdk/test/item-10/p0/mock-effect-ledger.test.ts packages/sdk/test/item-10/p0/mock-hitl-controller.test.ts packages/sdk/test/item-10/p0/mock-hitl-terminal.test.ts packages/sdk/test/item-12/p0/permission-snapshot-candidate.test.ts packages/sdk/test/item-14/p0/frozen-model-tool-bundle.test.ts
node node_modules/typescript/bin/tsc --noEmit --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024 --types node,vitest packages/sdk/test/item-10/p0/mock-effect-ledger.test.ts packages/sdk/test/item-10/p0/mock-hitl-controller.test.ts packages/sdk/test/item-10/p0/mock-hitl-terminal.test.ts packages/sdk/test/item-12/p0/permission-snapshot-candidate.test.ts packages/sdk/test/item-14/p0/frozen-model-tool-bundle.test.ts
node scripts/check-docs.mjs --verify-only
node scripts/check-architecture.mjs --verify-only
git diff --check
```

## 8. 失败与恢复

若 review 发现被删块包含稳定的产品或 source-boundary oracle，恢复该语义断言，但不得恢复对外国生命周期状态的读取。若必须改变 production/Contract，停止本 correction 并交回相应 owner。

测试无 durable state；失败后保留 scoped diff并定点修正，不生成 evidence/artifact，不修改外国 Item 状态。

## 9. 开工顺序

1. 复现五个稳定失败，确认真实产品断言先通过、仅外国状态快照失败。
2. 删除跨文档状态耦合，逐文件检查 diff 中保留的前后断言。
3. 运行五文件 focused、直接 owner 回归和 strict TypeScript。
4. 运行 architecture/docs gate与 fresh scoped review。
5. 主 Session 验收后同步 ITEM-01 README/roadmap并创建聚焦本地 checkpoint。

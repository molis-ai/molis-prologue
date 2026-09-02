# WO-ITEM-27-013-A accepted SecureContent capability test correction

> 把四份旧 ITEM-27 MemoryHost fixture 同步到已接受的独立 `secure-content-stage@1` capability。只改测试依赖声明，不改产品行为。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-27` / `ACT-ITEM-27-013-A` / `CTR-ITEM-02-030` test projection |
| 设计修订 | `2` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2-A2 full-suite prerequisite` |
| 直接前置 | `WO-ITEM-02-015-B` SecureContent stage Host 已 `done/accepted` |
| 直接后继 | `WO-ITEM-27-013` full ITEM-27 gate |
| 迁移分类 | `直接迁移`：旧 test authority 对齐 accepted Host capability；vendor copy=`0` |
| 风险等级 | `C`：test-only、无 public/Port/schema/runtime 行为变化 |
| 完成等级 | `功能可用`：旧 secure 回归继续验证原行为并显式声明真实依赖 |

## 1. 功能与目标

`WO-ITEM-02-015-B` 已把 stage/recovery 拆为独立 optional capability `secure-content-stage@1`。四份旧 ITEM-27 MemoryHost fixture 仍只 dispatch `secure-content@1`，导致 17 个原本验证 secure create/replace/purge/fence/replay 的测试在调用 `beginStage` 前得到 `SECURE_CONTENT_UNAVAILABLE`。

本修正只在四个 exact `CAPABILITY_IDS` 中增加 `secure-content-stage@1`。这不是产品 fallback，也不改变负向 unavailable 行为。

非目标：修改 MemoryHost、SecureContent service、M2 source、package exports、API Report、错误映射、module topology 或 public activation。

## 2. 必要背景与系统边界

capability 名、独立 dispatch 与 required/optional 语义唯一来自 accepted ITEM-02 Host Contract。ITEM-27 test 只能显式声明消费，不能修改 default capability、Host command、ACL或bridge。

## 3. 架构位置与调用链

```text
ITEM-02 accepted capability truth → ITEM-27 MemoryHost test fixture
```

本切片不进入 production 调用链，也不修改 AppData topology。

## 4. 技术逻辑

以下四个 fixture 的 `CAPABILITY_IDS` 在 `secure-content@1` 相邻位置增加 exact `secure-content-stage@1`：

```text
packages/sdk/test/item-27/secure-record-commit.test.ts
packages/sdk/test/item-27/secure-commit-get-live.test.ts
packages/sdk/test/item-27/secure-commit-fence.test.ts
packages/sdk/test/item-27/app-data-application-module-secure.test.ts
```

`NEG-03 missing SecureContent` 仍通过显式注入会抛 `HOST_COMMAND_MISSING` 的 Port 验证 unavailable，不得删除或改成成功。

## 5. Contract

### CTR-ITEM-02-030

**Surface：** 四份 ITEM-27 MemoryHost test capability list；production/package/public source surface 不变。

**输入 / 输出：** 输入为 accepted `secure-content@1` 与 `secure-content-stage@1`；输出为显式双 capability fixture。

**稳定错误：** 旧负向 case 继续断言 `APP_DATA_SECURE_CONTENT_UNAVAILABLE`；不新增或重映射产品错误。

**Mock / 消费方：** MemoryHost regression 只提供行为证据，不冒充 production Host。

**版本：** `CTR-ITEM-02-030` test projection revision 2；删除 stage capability 时 gate fail closed。

## 6. 行为与边界

所有原成功、拒绝、fence、response-loss 与 unavailable 断言不变；只修正测试依赖声明。并发、持久化、恢复算法与错误映射均由原测试和 product owner 保持。

仅允许上述四个 test 文件，以及本 WO、ITEM-27 README、roadmap、GOAL 状态投影。禁止修改任何 `packages/sdk/src/**`、fixture JSON、package exports、API baseline、Host/Rust、013 implementation allowlist 或历史 accepted product Contract。

## 7. 验收

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-27/secure-record-commit.test.ts \
  packages/sdk/test/item-27/secure-commit-get-live.test.ts \
  packages/sdk/test/item-27/secure-commit-fence.test.ts \
  packages/sdk/test/item-27/app-data-application-module-secure.test.ts \
  --maxWorkers=1 --fileParallelism=false
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check -- packages/sdk/test/item-27/secure-record-commit.test.ts packages/sdk/test/item-27/secure-commit-get-live.test.ts packages/sdk/test/item-27/secure-commit-fence.test.ts packages/sdk/test/item-27/app-data-application-module-secure.test.ts docs/items/ITEM-27-app-data-store/README.md docs/items/ITEM-27-app-data-store/work-orders/WO-ITEM-27-013-A.md docs/items/ITEM-01-repository-governance/roadmap.md GOAL.md
```

- 17 个旧 secure 失败全部转绿；
- `NEG-03` 仍返回 `APP_DATA_SECURE_CONTENT_UNAVAILABLE`；
- source diff 为 0，API baseline、docs、diff 通过；
- coordinator scoped diff/static review 通过后标 `done/accepted`。

## 8. 失败与恢复

任一旧行为断言失败时保持本 WO 未接受并恢复该测试文件；不得修改 production source、增加 capability default 或删除负向 case 来换取通过。

## 9. 开工顺序

四份 fixture capability已补齐。focused `4 files / 28 tests`、canonical typecheck、API baseline、docs与scoped diff均通过；隔离撤销四行时准确恢复`17 failed / 11 passed`，证明修正绑定真实capability依赖而非expected。fresh scoped review=`ACCEPT 0/0/0`，本WO现`ready/done/accepted`；checkpoint只精确暂存本页、ITEM README和四份测试。

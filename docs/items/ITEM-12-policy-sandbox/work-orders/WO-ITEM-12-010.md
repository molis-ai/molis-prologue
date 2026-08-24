# WO-ITEM-12-010 Policy Module-local Core 重组

> 本 WO 是 module-core consolidation 的第一个完整压力样板。它把已验收的 Policy 生产能力从 flat `domain/application/ports` 归入 module-local core，把 Admin/Host 适配和 Policy-owned Mock 归回各自边界，并在同一切片更新全部真实消费者；产品行为、public/Port Contract、状态机、安全语义和 package capability truth 均不得改变。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-010` / `CTR-ITEM-12-032` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh scoped review Blocker/P1/P2=`0/0/0` |
| 优先级 / Milestone | `P0` / `R-B module-core pressure sample` |
| 直接前置 | `WO-ITEM-01-024`、Policy 当前所有已装配切片均 `done/accepted`；architecture §3.1 |
| 后继 | R-C Kernel/Admin/Composition/Host/Storage 平台底座收窄 |
| 迁移分类 | `直接迁移 + 适配复用`；Adeptify/vendor copy=`0` |
| 风险等级 | `A`：安全边界与 Host/Mock consumer 较多；fresh scoped review 必须 Blocker/P1=`0/0` |
| 完成等级 | `功能可用`：Policy 内部可组装、现有行为等价；不激活 `@prologue/sdk/permissions`，不宣称完整 OS isolation |

## 1. 功能与目标

当前 Policy 已有真实 evaluator、profile、PolicyReceipt、permission snapshot、sandbox lease envelope、Admin registration、Tauri adapter 与 Mock，但 32 个生产文件平铺在 module root 的 `domain/application/ports`，三个 Policy-owned Mock 又散落在全局 `testing`。Host、Agent 和 testing consumer 直接 deep-import Policy 内部文件，`permission-snapshot` rule-set binding 还在 Domain 与 relation Port 各声明一次，使组装边界依赖目录知识。

冻结基线：Policy P0 suite `27 files / 346 tests` 全绿；production architecture finding=`0`；API baseline digest=`sha256:a2a97c663464f0343dad1e650ad870f7e4efc7e1103379bba618548383df6f54`；`@prologue/sdk/permissions` 与 `/testing` 继续 unavailable。本 WO 只改变内部物理 owner 与 import topology，不改变任何 fixture expected、错误码、canonical bytes/digest、Host command/ACL、DB/wire、public export或 runtime capability truth。

## 2. 必要背景与系统边界

只创建有真实代码的目录：

```text
packages/sdk/src/policy/
├── core/
│   ├── domain/        # 现有 Policy pure domain 与唯一 validator/canonicalizer
│   ├── application/   # evaluator、profile、receipt、snapshot use case
│   ├── ports/         # 被 core/use case 消费或定义的 Host/source boundary
│   └── index.ts       # 精选 internal module surface，供外国 production consumer 使用
├── adapters/
│   ├── admin-registration.ts
│   └── permission-snapshot-relation-port.ts
└── testing/
    ├── mock-policy.ts
    ├── mock-sandbox-host.ts
    └── mock-policy-kit.ts
```

不创建空 `extensions/` 或 `public/`。现有每个 Domain/Application 文件均有 accepted Contract/fixture owner，本刀不为追求文件数机械合并。`PermissionSnapshotRuleSetBindingV1` 只保留 core Domain 的声明，relation adapter import 该类型，删除重复声明。Host Tauri 实现仍归 `host/tauri`，只通过 Policy core index 或明确 adapter seam消费 Policy。

## 3. 架构位置与调用链

重组后的最小方向：

```text
Policy core domain ← Policy core application → Policy core ports
          ↑                    ↑
          └──── core/index.ts ─┘
                       ↑
        adapters / testing / foreign production consumers
```

- core 只依赖 Kernel 与同模块 core；不得依赖 `policy/adapters|testing`、Host、Composition、Public 或 foreign Application。
- core `permission-snapshot-relation` 当前只被 Host relation adapter消费且其类型依赖 Host storage DTO，因此归 `policy/adapters`，不能伪装成 core Port。
- `host/contract.ts`、Tauri PolicyReceipt/Sandbox adapters、`testing/memory-host.ts` 与 `agent/ports/file-port-input.ts` 改为从 `policy/core/index.js` 消费稳定 seam；不得继续 deep-import `core/domain|application|ports`。
- Host Tauri composition 可显式导入 `policy/adapters/admin-registration.js` 与 `permission-snapshot-relation-port.js`；adapter 不得经 core index 反向导出。
- Policy-owned Mock 移至 `policy/testing` 并从 core index 组装；不保留旧 `src/testing/mock-policy*.ts` 兼容壳。

## 4. 技术逻辑

允许：

```text
packages/sdk/src/policy/**
packages/sdk/src/testing/{mock-policy,mock-sandbox-host,mock-policy-kit}.ts
packages/sdk/src/{agent/ports/file-port-input,host/contract,host/tauri/adapter,
  host/tauri/host-sandbox,host/tauri/permission-snapshot-relation,
  host/tauri/policy-receipt,testing/memory-host}.ts
packages/sdk/test/item-{02,12,13,14}/**/*.ts
packages/sdk/test/fixtures/item-06/write-owner-violations-v1.json
docs/items/ITEM-12-policy-sandbox/{README,plan,contract,behavior}.md
docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-010.md
docs/items/ITEM-01-repository-governance/roadmap.md   # accepted 后由主 Session同步
```

禁止修改 fixture expected/value、package manifest、generated/public entrypoint、API Report baseline、Host Rust/command/ACL、DB/wire codec、requirements、其他 Item Contract/Behavior 与历史 accepted WO。测试只允许更新真实路径、owner/topology expectation并新增 module-core architecture case；不得删行为断言或降低 case 数。

## 5. Contract

### CTR-ITEM-12-032

Policy module-core topology：

- **Surface：** source-internal `policy/core/index.ts`。它是模块间稳定 internal surface，不是 package public export；`@prologue/sdk/permissions` 仍 unavailable。
- **输入 / 输出：** 所有既有函数、类型、error、ref/event/receipt shape与调用次数保持原值；只改变 import specifier。core index 精选导出当前生产消费者与 Policy use case需要的 seam，不使用 `export *`。
- **稳定错误：** 不新增、删除或映射错误；所有既有 Policy、Sandbox、Host、Admin 与 snapshot error code、retry/recovery保持原值。
- **Port / Adapter：** core Ports不import Host。Host DTO相关 relation seam归 adapters；Admin registration归 adapters；Tauri实现留在Host。Adapter只能依赖core，不得被core反向依赖。
- **Mock / 消费方：** Policy Mock 与 kit module-local，仍诚实声明 `osAdapter="none"`，不得替代真实 Host/OS isolation证据；Host、Agent与testing consumer统一消费core index或明确adapter seam。
- **兼容：** 内部 legacy deep-import路径直接删除并同步全部仓库消费者，不提供shim。public API、API report、package exports与clean install结果必须byte-equivalent。
- **安全：** hard deny、deny/ask/allow precedence、never→deny、receipt/lease authority、snapshot current/revalidate、single write owner、redaction与unknown/reconciliation语义不变。
- **版本：** topology revision `1`；未来新增public export、adapter反向进入core、恢复旧路径shim或改变任一既有产品Contract均须Contract review。

## 6. 行为与边界

正常、失败、恢复、并发与安全结果全部沿用 Item 当前 Behavior；目录移动不得成为跳过 validator、Port、Host assert、single-writer 或 current revalidation 的理由。正常路径只改变 module specifier；非法/过期/revoked/mismatch 仍在原触点以原错误失败。该切片不写新持久状态，crash/restart 行为来自既有 PolicyReceipt、snapshot、lease 与 Host 实现。并发行为、canonical order/digest和Mock capability truth逐字段不变。

## 7. 验收

必须通过：

```bash
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-12/p0 \
  --maxWorkers=1 --fileParallelism=false

node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-02/host-physical-capability.test.ts \
  packages/sdk/test/item-02/memory-host.honesty.test.ts \
  packages/sdk/test/item-02/shared-kernel-type-owner.test.ts \
  packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts \
  packages/sdk/test/item-13/p0/file-read.test.ts \
  packages/sdk/test/item-14/p0/builtin-read.test.ts \
  packages/sdk/test/item-14/p0/mock-tool-runtime.test.ts \
  packages/sdk/test/item-14/p0/tool-broker-prepare.test.ts \
  --maxWorkers=1 --fileParallelism=false

find packages/sdk/src/policy -type f -name '*.ts' -print0 | xargs -0 \
  node node_modules/typescript/bin/tsc --noEmit --pretty false --strict \
  --noUncheckedIndexedAccess --exactOptionalPropertyTypes \
  --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules \
  --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false \
  --target ES2024 --module NodeNext --moduleResolution NodeNext \
  --lib ES2024,DOM,DOM.Iterable --types node,vitest \
  packages/sdk/src/agent/ports/file-port-input.ts \
  packages/sdk/src/host/contract.ts packages/sdk/src/host/tauri/adapter.ts \
  packages/sdk/src/host/tauri/host-sandbox.ts \
  packages/sdk/src/host/tauri/permission-snapshot-relation.ts \
  packages/sdk/src/host/tauri/policy-receipt.ts \
  packages/sdk/src/testing/memory-host.ts \
  packages/sdk/test/item-12/p0/policy-module-core.test.ts

node scripts/check-architecture.mjs --verify-only
node scripts/generate-api-report.mjs --verify-baseline
node scripts/check-docs.mjs
git diff --check
```

module-core topology test必须证明：Policy flat `domain/application/ports` 与旧 testing 文件不存在；core反向依赖为0；外国 production deep-import `policy/core/{domain,application,ports}` 为0；adapter/testing不被core re-export；重复 rule-set binding声明为0。

Definition of Done：行为 suite 保持至少`346/346`；外国 consumer regression全绿；strict typecheck、production architecture、API baseline、docs/diff通过；Policy production core真实存在且无flat/other orphan；Blocker/P1=`0/0`。

## 8. 失败与恢复

失败时回滚整个路径切片，不保留一半新一半旧路径，不以shim、scanner豁免、public export或弱化测试恢复绿色。若发现必须改变 public/Port shape、canonical bytes、Host wire/ACL、状态机或安全语义，停止实现并进入 Contract review；若只是历史测试固定旧内部路径，则在同一切片更新到 canonical owner，不保留旧路径。

## 9. 开工顺序

先移动 pure core 并建立精选 `core/index.ts`，再移动 adapters/testing，随后一次性更新所有 production consumer，最后更新测试路径与 current Item docs。测试未全绿前不得更新 roadmap或创建 checkpoint；accepted 后由主 Session串行同步 README/roadmap并精确暂存本 WO 文件。

本 WO 已于 2026-08-24 完成并验收：Policy baseline + topology 为 `28 files / 351 tests`，加外国 production consumer 回归合计 `36 files / 427 tests`；affected production + topology strict TypeScript、production architecture、API baseline、docs与diff均通过。RC build `policy-core-smoke` 为 `verified`，tarball digest=`sha256:a82fbfc87586be524bbd1832ab057321d824eb9d04135fdf919fa9076051dbcd`；clean-installed consumer 21个specifier全部resolution/declaration通过，implemented行可执行，`permissions/testing`保持诚实unavailable。fresh review发现的唯一P2（topology test只做文本匹配）已改为resolved-target检查并定点复核清零；最终Blocker/P1/P2=`0/0/0`。

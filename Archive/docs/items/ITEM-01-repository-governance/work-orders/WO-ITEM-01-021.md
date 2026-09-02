# WO-ITEM-01-021 Package-integrity bounded oracle isolation correction

> 本 WO 修复 `PI2-BOUND-002` 对共享 checkout 根目录元数据的测试耦合。Package-integrity production bytes、read-window fail-close、finding 排序/截断语义、mutant 与 public Contract 均不改变。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-005` test correction |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`：fresh scoped review Blocker/P1/P2=`0/0/0` |
| 优先级 / 完成等级 | `P0 governance correction` / `功能可用` |
| 直接前置 | `WO-ITEM-01-005`、`WO-ITEM-01-019` `done/accepted` |
| 迁移分类 | `全新实现`：Prologue 自有 test harness 修正；Adeptify/第三方 vendor-in=`0` |

**完成说明（2026-08-24）：** PI2-BOUND-002改在test-owned repository root中运行exact production scanner/fixed inputs，八组边界向量、independent oracle、`slice-before-sort`及14-mutant LIFE总账均保留。focused连续两次22/22、strict/checkJs、architecture与fresh review通过，Blocker/P1/P2=`0/0/0`；production零改动。

## 1. 功能与目标

全量 Vitest 并行运行时，`PI2-BOUND-002` 的 350-finding 向量偶发抛出 `SCANNER_UNAVAILABLE/input-window`。该 case 当前通过真实 checkout root 调用 scanner；从 current package/policy/VENDOR 首读到最终 reread 期间，任一正交测试或 writer 改变 checkout 根目录元数据，都会按 accepted read-window 规则 fail-close。随后 `slice-before-sort` 尚未执行或登记，`PI2-LIFE-001` 的 mutation 总账再级联报告该 mutant 未被杀死。

本 correction 让 `PI2-BOUND-002` 在 test-owned canonical repository root 中加载未修改的 production scanner bytes和 fixed owner bytes，再扫描 root 外真实 `.tgz`。用户结果是并行治理测试仍真实证明“完整 dedupe/sort 后截取 first 200”，同时不把外国 writer 的正交改动误归因于 scanner 或 mutant。

## 2. 必要背景与系统边界

`CTR-ITEM-01-003` 与 `WO-ITEM-01-005` 要求 root-to-leaf component metadata、bytes 和 identity 在 read window 内稳定；变化必须继续返回 `SCANNER_UNAVAILABLE/input-window`。因此不能删除最终 reread、放宽 metadata check、改 expected，或把 unavailable 降级为 finding。

`WO-ITEM-01-019` 已接受同类治理原则：固定 owner bytes 可以从 checkout 读取，但 zero-write/read-window 行为 oracle 应在 test-owned root 内运行，避免共享 `.git`、`node_modules` 或正交 writer 成为受测输入。本 WO 只把该原则应用到最长的 bounded finding case。

非目标：不修改 production scanner、policy/VENDOR/package truth、fixture、Contract/Behavior、finding report、mutant 定义或 mutation 总账；不隔离或重构无失败证据的其他 case；不修改 README、roadmap、ox 文件或创建 commit。

## 3. 架构位置与调用链

```text
current scanner/package/policy/VENDOR bytes (checkout read-only)
→ test-owned canonical repository root
→ fresh child 中的 exact scanner module
→ caller-owned external real tarball
→ PI2-BOUND-002 independent report oracle
→ slice-before-sort mutant child oracle
→ PI2-LIFE-001 mutation completeness verdict
```

Production 调用链仍是 caller/CLI → `inspectPackage` → current fixed inputs + external tarball → full scan/sort/bound → final reread → report。测试 sandbox 不成为产品输入、cache、第二 truth 或 public seam。

## 4. 技术逻辑

1. 复用现有 `createScannerSandbox`：它从 current owner paths逐 byte复制 scanner、package truth、policy 与 VENDOR，且 root 位于 OS tmpdir、由现有 `afterEach` 严格回收。
2. 为 sandbox 增加 test-local `inspect` seam。它复用现有 runner在 fresh child中 static import sandbox scanner，解析既有 closed envelope；不会把 CLI fault/crash mutant导入 parent worker。
3. `PI2-BOUND-002` 每个 199/200/201/350 forward/reverse 向量均通过同一个 isolated production-byte module扫描；tarball继续由独立 external root持有。
4. 既有 independent `reportOracle`、forward/reverse equality、`truncated` 边界和 350 reverse `slice-before-sort` mutant断言原样保留。
5. Mutant仍由 fresh child process执行；只有 mutant report与 independent expected 不同后才登记 killed。不得在 case 开头预登记、删除 mutant或放宽 mutation总账。

并发：sandbox root只有当前 case写 owner，初始化完成后 scan window零写；外国 writer不能合法触碰。幂等：相同 tarball重复扫描返回 canonical equal但non-alias report。崩溃/恢复：test root无 durable state，失败后由现有 cleanup回收，fresh run重建。回滚：只撤销本 WO 两文件改动。

## 5. Contract

### CTR-ITEM-01-003

- **Surface：** production仍只导出 `IntegrityError` 与 `inspectPackage`；新增 seam只存在于 test-local `ScannerSandbox` 类型。
- **输入 / 输出：** exact current scanner/package/policy/VENDOR bytes + isolated canonical root + external real `.tgz` → unchanged `PackageIntegrityReport/1` 或 unchanged `SCANNER_UNAVAILABLE`。
- **稳定错误：** `FORBIDDEN_DEPENDENCY`、`UNREGISTERED_VENDOR`、`SECRET_DETECTED`、`PACKAGE_CONTENT_FORBIDDEN` findings与 `SCANNER_UNAVAILABLE` error closed set不变。
- **Mock / 消费方：** `PI2-BOUND-002` 独立 oracle与 `slice-before-sort` child mutant；CI、RC builder、ITEM-30 继续消费真实 production surface，不消费 test seam。
- **版本：** report/policy schema `1`、design anchor `package-integrity-v2-current` 不变；无 public/API/wire revision。

## 6. 行为与边界

- Success：199/200/201/350 forward/reverse结果与 independent oracle一致；>200才 truncated；350 reverse mutant产生不同 retained findings并被登记 killed。
- Failure：scanner bytes、fixed owner bytes、tar结构或 final reread不可信仍 fail-close；mutant未改变结果时 case必须失败。
- 并发：共享 checkout仅用于初始化时读取 fixed bytes，scan window位于 test-owned single-writer root。
- 恢复：sandbox import/scan/cleanup任一失败均使 case失败；不复用未知 root。
- 安全：report/error仍不泄漏绝对路径、正文、secret、raw cause或stack。

唯一允许修改：

```text
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-021.md
packages/sdk/test/governance/package-integrity.test.ts
```

禁止修改 `scripts/check-package-integrity.mjs`、fixture、policy、VENDOR、package truth、ITEM-01 Contract/Behavior、README、roadmap、ox与 package/lock 文件。

## 7. 验收

1. `PI2-BOUND-002` 不再调用共享 checkout root上的 scanner read window；仍加载 current production source exact bytes，fixed inputs只来自 current owners。
2. 八个 finding vectors、independent report oracle、permutation equality、199/200/201/350边界及 `slice-before-sort` mutant原语义完整保留。
3. `PI2-LIFE-001` 最终 mutation总账包含全部 14 个 mutant；不得预填总账或按 expected 自证。
4. focused package-integrity完整 22/22 至少连续通过两次；strict/checkJs、architecture、scoped diff通过。
5. Work Order 通过 `check-docs` 的九章、状态与精确 Contract文档检查；README/roadmap投影由主 Session验收后串行处理。

验证命令：

```text
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/package-integrity.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/package-integrity.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --allowJs --checkJs --skipLibCheck false scripts/check-package-integrity.mjs packages/sdk/test/governance/package-integrity.test.ts
node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs --verify-only
git diff --check -- docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-021.md packages/sdk/test/governance/package-integrity.test.ts
```

## 8. 失败与恢复

若 isolated scanner不能用 exact production bytes与 current fixed inputs复现 report，或修复要求改变 read-window/finding/public Contract，立即停止并交回 ITEM-01 design owner。若仍出现 `SCANNER_UNAVAILABLE`，先区分 sandbox初始化写入、tarball自身漂移与 scanner真实缺陷，不增加 sleep/timeout、不改 expected、不放宽 fail-close。

测试无 durable state；失败后保留两文件 scoped diff，existing cleanup继续 best-effort回收所有 owned roots且 cleanup failure覆盖原 verdict。不生成 evidence/artifact，不修改共享状态页。

## 9. 开工顺序

1. 定向复现 BOUND failure与 LIFE mutation级联，核对 accepted Contract/WO及 production read window。
2. 冻结本 WO；增加 fresh-child sandbox `inspect` seam并只迁移 `PI2-BOUND-002`。
3. 定点验证 bounded vectors与 mutant，再连续运行完整 focused suite两次。
4. 运行 strict/checkJs、architecture、Work Order文档检查和 scoped diff。
5. 回报根因、exact验证、未运行项与剩余风险；由主 Session决定状态投影与 checkpoint。

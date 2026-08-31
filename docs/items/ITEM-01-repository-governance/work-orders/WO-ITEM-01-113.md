# WO-ITEM-01-113 Durable Gate 0 609-path VERIFIED candidate

> 本 WO 只把 `WO-ITEM-01-111` 已验收的 Gate 0 builder 跑进 caller-owned 外部 scratch，留下 01-109 可只读消费的 609-path VERIFIED identity。不在 01-109 内重建，不改 builder 语义，不发明第二 locator。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-113` / `CTR-ITEM-01-128` / `BEH-ITEM-01-110` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无 |
| Design review | fresh scoped A 级 `ACCEPT 0/0/1`（P2：01-109 过时 identity 措辞；已对齐） |
| Implementation review | fresh scoped A 级 `ACCEPT 0/0/1`；Blocker/P1=`0/0`；focused 1/1；CLI VERIFIED 609-path |
| Milestone / 风险 / 完成等级 | `M2` / `A`（release artifact、durable staging、01-109 只读消费）/ `功能可用 identity` |
| 直接前置 | `WO-ITEM-01-111` `done/accepted`；`WO-ITEM-01-109` 授权闭合且 owner-gap 已记录 |
| 后继 | `WO-ITEM-01-109` 恢复 detached worktree 离线安装与 shipped `createRuntime` 观察 |
| 迁移分类 | `适配复用`；vendor copy=`0`；只跑 existing CLI |

## 1. 功能与目标

`WO-ITEM-01-111` 已证明 current builder 能产出 609-path tarball，且 installed `createRuntime({})` 拒绝 `RUNTIME_OPTIONS_INVALID`。该 identity 只存在于测试 `mkdtemp` 生命周期内；测试结束后本机 durable staging 只剩 51-path ITEM-05 包。`WO-ITEM-01-109` 因此对安装诚实 `not_run`，且禁止在 01-109 内重跑 builder。

完成后，仓库外存在一份 caller-owned VERIFIED staging：exact 609 tar paths、existing `rc-candidate-locator.json` / `VERIFIED` / SBOM / manifest，sourceRevision 等于当时 `git rev-parse HEAD`。01-109 只读消费该 identity，不得改 builder argv、不得用 51-path 包、不得 workspace link。

非目标：不改 `scripts/build-sdk-rc.mjs` 语义或 CLI；不新增 locator schema；不把 tarball 提交进 Prologue git；不改 public/API/10-binding/native/wire；不实现 Host value factory；不改 live Elsewhere；不宣布 M2 complete；不覆盖 `TMPDIR`。

## 2. 必要背景与系统边界

| 输入 / 输出 | owner | 本 WO 责任 |
|---|---|---|
| 609-path Gate 0 builder | `CTR-ITEM-01-125` | 只调用 existing `node scripts/build-sdk-rc.mjs --scratch <external> --build-id item-01-113-gate0` |
| locator / VERIFIED / SBOM | existing RC staging layout | 不改字段；01-109 继续认这份 identity |
| 01-109 安装 | `CTR-ITEM-01-127` | 本页交付 durable identity；01-109 只读、不重建 |
| Host / facade 产品缺口 | ITEM-02 / 01-103 leftover-pin | 不实现 |

根因不是 01-111 算错 609，而是 Gate 0 产物没有 caller-owned durable staging。51-path ITEM-05 包不能冒充。

## 3. 架构位置与调用链

```text
current Prologue HEAD
→ existing build-sdk-rc CLI
→ external scratch（realpath 不在 Prologue 内；只含 staging/leases）
→ staging/item-01-113-gate0/{prologue-sdk-1.0.0-rc.3.tgz, VERIFIED, rc-candidate-locator.json, sbom.json, ...}
→ 01-109 只读消费同一 locator identity
→ 授权 Elsewhere detached worktree 离线安装
```

所属层：ITEM-01 composition/release staging。禁止 core 反向依赖、禁止 01-109 writer 跑 builder。

## 4. 技术逻辑

1. 创建空的 caller-owned external scratch：`realpath` 存在、为目录、uid=当前用户、不含 symlink component、不在 Prologue 内、子项只能是 `staging` 和/或 `leases`。
2. 不覆盖 `TMPDIR`。运行：
   `node scripts/build-sdk-rc.mjs --scratch <scratchRoot> --build-id item-01-113-gate0`
3. 成功后 `staging/item-01-113-gate0/VERIFIED` 存在；tarball 路径集合 exact 609；locator `schemaVersion=1` 且 `artifacts.tarball.path` 为 `prologue-sdk-1.0.0-rc.3.tgz`。
4. 把 scratchRoot、buildId、tarballDigest、sourceRevision 写入 ITEM-01 状态文档，供 01-109 只读定位。不新增第二 locator 文件格式。
5. 同 buildId 不续写失败 staging；失败则 `FAILED`/`INCOMPLETE` 并停止。不把 tarball copy 进仓库。

## 5. Contract

### CTR-ITEM-01-128

- **Surface：** existing RC CLI、caller-owned external staging layout、ITEM-01 状态文档中的 identity 记录。无新 SDK export、argv、error code、API Report 成员。
- **输入 / 输出：** 输入是 current HEAD + existing builder。输出是 durable VERIFIED staging：609-path tarball + existing locator/SBOM/manifest/VERIFIED。01-109 只读该 identity。空 scratch 违规、51-path 包、仓库内 staging、覆盖 TMPDIR 或改 CLI 都使本条失败。
- **稳定错误：** 沿用 `BUILD_INPUT_INVALID` / `PROVENANCE_INCOMPLETE` / `STAGING_INCOMPLETE` / `BUILD_NON_DETERMINISTIC`。不新增 public error。
- **Mock / 消费方：** 01-109 授权 worktree 是唯一产品消费者。Memory Host、in-tree example、source import 不是本条证据。测试 mkdtemp staging 在进程退出后删除，不能单独关闭本条。
- **版本：** `1`。改变 609 计数、locator schema、允许 01-109 重建、或把 tarball 提交进 git 均为 breaking。

## 6. 行为与边界

允许修改：

```text
docs/items/ITEM-01-repository-governance/README.md
docs/items/ITEM-01-repository-governance/plan.md
docs/items/ITEM-01-repository-governance/contract.md
docs/items/ITEM-01-repository-governance/behavior.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-113.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-109.md
docs/items/ITEM-01-repository-governance/roadmap.md
packages/sdk/test/item-01/durable-gate0-candidate.test.ts
```

禁止修改 `scripts/**`、`packages/sdk/src/**`、GOAL.md、live consumer、`.pnpm-store/`、Git history。外部 scratch 与其中 gitignored 构建产物不是 Prologue 跟踪源。

安全：不读 secret。并发：同一 buildId 同时一个 writer。幂等：成功 VERIFIED 后同 buildId 不覆盖。失败：不交付 partial 给 01-109。

## 7. 验收

1. 九个必需章节与 `### CTR-ITEM-01-128` 五字段闭合。
2. CLI 在 external scratch 产出 VERIFIED；tarball exact 609 paths；locator `schemaVersion=1`。
3. ITEM-01 状态文档记录 scratchRoot/buildId/tarballDigest/sourceRevision。
4. 01-109 仍禁止重建；M2 仍 `planned`。
5. `node scripts/check-docs.mjs` 退出 0。
6. focused：`packages/sdk/test/item-01/durable-gate0-candidate.test.ts` 驱动 shipped `buildSdkRc`，断言返回后 staging 仍在、609 paths、VERIFIED 可读。

```bash
node scripts/check-docs.mjs
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-01/durable-gate0-candidate.test.ts \
  --maxWorkers=1 --fileParallelism=false
```

## 8. 失败与恢复

CLI 失败：保持 01-109 `not_run`，不把 51-path 包交给 01-109。Scratch 身份漂移：停止并删除不完整 staging。文档可独立回滚。无用户数据迁移。

## 9. 开工顺序

1. 冻结本页并更新 ITEM-01 入口/roadmap。
2. 单一 writer 跑 existing CLI 到 external scratch。
3. 写 focused 测试证明 shipped `buildSdkRc` 留下可读 VERIFIED 609-path staging。
4. 把 identity 记入 ITEM-01；01-109 只读消费。
5. 不并行改 SDK 或 live consumer。默认不 push。

### 2026-08-31 identity（CLI 成功后）

```text
scratchRoot: /Users/yijunwang/code/prologue-rc-m2-gate0
buildId: item-01-113-gate0
tarball: staging/item-01-113-gate0/prologue-sdk-1.0.0-rc.3.tgz
tarballDigest: sha256:37273b41a886b0996b0416213d6cf4bdba5b79c8038bed881031a0300db92ff2
sourceRevision: 8f4f2a2a9197ee55264c82cff68e08e5811c676b
status: verified
tar paths: 609
```

本 identity 不在 Prologue git 内。`WO-ITEM-01-109` 只读消费，不重建。

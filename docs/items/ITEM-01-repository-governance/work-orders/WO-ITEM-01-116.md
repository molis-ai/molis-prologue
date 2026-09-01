# WO-ITEM-01-116 Private runtime graph retarget after createOpenAIProvider

> `WO-ITEM-03-049` 让 shipped `m2-runtime.ts` import `openai.ts`，private compile 图从冻结 557 源变成实测 559。existing `build-sdk-rc` 因此 `PROVENANCE_INCOMPLETE`，没有含 OpenAI adapter 的 VERIFIED tarball 可只读安装。本页改 ITEM-01 RC 闭集计数与 focused Gate 0 测试。不改 public specifier、不改 scanner、不改 03-049 接线、不在 01-109 内重建、不宣布 M2 complete、不解冻 05-007。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-116` / `CTR-ITEM-01-131` / `BEH-ITEM-01-113` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。focused 24/24。CLI `item-01-116` VERIFIED 622-path。persist 已观察 attach 后码。不把 M2 标 complete |
| 设计复核 | revision 1 fresh scoped A 级 `ACCEPT 0/0/0` |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/1`；P2 为 CLI identity 当时未写入，现已记入 |
| 风险 / 完成等级 | `A` / `功能可用：existing CLI 对 current HEAD 写出含 openai 的 VERIFIED tarball；private 557→559、tar 620→622；Gate 0 仍是 installed createRuntime({})→RUNTIME_OPTIONS_INVALID` |
| 直接前置 | `WO-ITEM-01-115`、`WO-ITEM-03-049` 均 `done/accepted` |
| 后继 | persist 只读安装新 identity 并观察 attachProvider 后 run/start；不把 M2 标 complete |
| 迁移分类 | `适配复用`：复用 existing `compilePrivateRuntime` 两 root 与 01-115 计数门；vendor copy=`0` |

本页计入 executable buffer，直到 accepted。01-109 仍禁止重建。Host/Provider smoke 仍 `not_run`。

## 1. 功能与目标

03-049 在 composition leftover-pin `createOpenAIProvider`，static import `openai.ts`。Node focused 已证明 public factory 返回 `{descriptor,adapter}` 且 `attachProvider(pair)` 得 receipt。current HEAD 打不出包，因为 `PRIVATE_RUNTIME_SOURCE_COUNT=557`。

完成后：existing CLI 对 current HEAD 写出 VERIFIED staging；private JS exact 559；tarball exact 622 paths，仍含 `package/dist/composition/m2-runtime.js`，并含：

```text
package/dist/model/adapters/openai.js
package/dist/model/adapters/openai-chat-completions-core.js
```

无 `package/native/`。Gate 0 仍 `createRuntime({})`→`RUNTIME_OPTIONS_INVALID`。

非目标：不改 03-049 接线；不改 Host adapter/ACL/crates；不 wrapping Memory Host；不宣布 M2 complete；不解冻 05-007；不把 tarball 提交进 git；不 entrypoint re-export openai。

## 2. 必要背景与系统边界

01-115 把 private compile 冻成两 root：`composition/m2-runtime.ts` + `host/tauri/adapter.ts`，源 557、tar 620。049 新增 2 个从 m2-runtime 可达的已有 adapter 源（文件本就在 tree，只是此前不可达）：

```text
packages/sdk/src/model/adapters/openai.ts
packages/sdk/src/model/adapters/openai-chat-completions-core.ts
```

两文件只依赖已在图内的 `model/core` 与 `kernel/sha256`。实测预期 private 图 559。`PRIVATE_RUNTIME_SOURCE_COUNT=557` 使 `compilePrivateRuntime` fail closed。

| 输入 / 输出 | owner | 本 WO 责任 |
|---|---|---|
| 049 composition 接线 | ITEM-03 / 03-049 | 不改 |
| private compile 闭集计数 | ITEM-01 builder | 557→559、620→622 |
| Gate 0 拒绝 | CTR-ITEM-01-125 | 保持 `createRuntime({})`=`RUNTIME_OPTIONS_INVALID` |
| persist 安装 | 后继观察 | 本页只交付 identity；不重建、不改 live Elsewhere |

## 3. 架构位置与调用链

```text
current HEAD (含 03-049)
→ compilePrivateRuntime roots = m2-runtime.ts + host/tauri/adapter.ts
→ sdkSources.length = 559
→ private JS outputs 559
→ public/private path-disjoint union tar paths = 622
→ external scratch VERIFIED
→ persist 只读安装
```

所属层：ITEM-01 RC builder / Gate 0 identity。禁止 core 反向依赖、禁止改 03-049 接线。

## 4. 技术逻辑

1. `scripts/build-sdk-rc.mjs`：`PRIVATE_RUNTIME_SOURCE_COUNT` 557→559；`PACKAGE_FILE_COUNT` 620→622。不改两 root、不改 public compile map、不改 overlay/sourceBinding。算术：`1`（`package.json`）+ `62`（public dist，仍冻）+ `559`（private JS-only）=`622`。
2. `packages/sdk/test/item-01/durable-gate0-candidate.test.ts`：tar paths 620→622；继续要求 `package/dist/composition/m2-runtime.js` 与 044 六个 adapter `.js`；新增必须包含：
   - `package/dist/model/adapters/openai.js`
   - `package/dist/model/adapters/openai-chat-completions-core.js`
3. 同步仍钉 557/620 的 ITEM-01 governance oracle：
   - `actual-tarball-runtime.test.ts`：`sdkSources` / `privateOutputs` 557→559；package union / SBOM files 620→622。
   - `reproducible-build.test.ts`：`expectedTarPaths` 内 `privateOutputs` 557→559；`tarPaths` 620→622。
   派生字面量按第一次 emit 实测改同一对测试：`sourceInputDigests`、`privateCanonicalization`。`ls-tree` `packages/sdk/src` 仍 1057（049 未新增 tree 文件）。不改 01-103 p0。
4. existing CLI 打到 caller-owned 空 scratch（realpath 不在 Prologue 内；子项只 `staging`/`leases`）。成功后把 scratchRoot/buildId/tarballDigest/sourceRevision/tarPaths 记入 ITEM-01 状态文档。persist 只读。
5. Gate 0 仍只证明 installed `createRuntime({})`→`RUNTIME_OPTIONS_INVALID`。不声称 persist 已跑、不声称 attach 后 start 成功。

禁止：改 `m2-runtime.ts`；改 openai parser；entrypoint re-export；自动 attach；03-012/05-007；push；发网。

## 5. Contract

### CTR-ITEM-01-131

- **Surface：** existing `scripts/build-sdk-rc.mjs` 闭集计数与 focused Gate 0 测试。无新 SDK export、specifier、Host command、API Report 成员。
- **输入 / 输出：** 输入 current HEAD（含 03-049）+ 合法 external scratch。输出 VERIFIED staging：private 源/JS exact 559；tarball exact 622 paths；含 openai 与 openai-chat-completions-core `.js`；integrity `passed=true` findings=`[]`；locator `schemaVersion=1`。01-109 只读。557/620 旧 identity 不得冒充含 049。
- **稳定错误：** 沿用 `PROVENANCE_INCOMPLETE` / `STAGING_INCOMPLETE` / `BUILD_INPUT_INVALID` / `BUILD_NON_DETERMINISTIC`。不新增 public error。Gate 0 空对象仍 `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** persist 授权 Elsewhere worktree 是产品消费者。Memory Host / in-tree example 不是本条证据。测试 mkdtemp 可证明 shipped `buildSdkRc` 返回后文件仍在。
- **版本：** `1`。把计数改回 557/620、允许 01-109 重建、把 tarball 提交进 git、或宣布 M2 complete 均为 breaking。本条 additive supersede CTR-ITEM-01-130 的 exact-557/620 闭集，不改两 root，不改 Gate 0 拒绝。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 CLI | current HEAD + 空 external scratch | VERIFIED；private 559；tar 622；含 openai 两文件 |
| 负向旧计数 | 557/620 对 current HEAD | `PROVENANCE_INCOMPLETE` |
| 边界 Gate 0 | installed `createRuntime({})` | 仍 `RUNTIME_OPTIONS_INVALID` |
| 并发 / 幂等 | 同 scratch 重跑 | existing builder conflict/no_op；不 last-writer-wins |
| 恢复 persist | 只读新 identity | 本页不跑；后继观察 attach 后码 |

设计阶段允许修改：

```text
docs/items/ITEM-01-repository-governance/README.md
docs/items/ITEM-01-repository-governance/plan.md
docs/items/ITEM-01-repository-governance/contract.md
docs/items/ITEM-01-repository-governance/behavior.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-116.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现阶段额外允许：

```text
scripts/build-sdk-rc.mjs
packages/sdk/test/item-01/durable-gate0-candidate.test.ts
packages/sdk/test/governance/actual-tarball-runtime.test.ts
packages/sdk/test/governance/reproducible-build.test.ts
```

禁止：`packages/sdk/src/composition/m2-runtime.ts`、`packages/sdk/src/model/**`、`packages/sdk/src/host/**`、`crates/**`、`permissions/default.toml`、03-012/05-007 整页 ready、push、发网、live Elsewhere。

## 7. 验收

设计-ready：九章；`### CTR-ITEM-01-131` 五字段；`check-docs` 0；design `ACCEPT` Blocker/P1=`0/0`。

实现：

```bash
node scripts/check-docs.mjs
node node_modules/vitest/vitest.mjs run --no-cache \
  packages/sdk/test/item-01/durable-gate0-candidate.test.ts \
  packages/sdk/test/governance/actual-tarball-runtime.test.ts \
  packages/sdk/test/governance/reproducible-build.test.ts \
  --maxWorkers=1 --fileParallelism=false
```

DoD：

- [x] `PRIVATE_RUNTIME_SOURCE_COUNT=559` 且 `PACKAGE_FILE_COUNT=622`
- [x] shipped `buildSdkRc` 对 current HEAD 返回 `verified`；tar paths exact 622
- [x] tarball 含 `m2-runtime.js`、openai.js、openai-chat-completions-core.js；无 `package/native/`
- [x] allowlist 内 557/620 oracle 全部改为 559/622；派生字面量第一次 emit 不变：1139 / 36/71 / 1057
- [x] Gate 0 语义不变：installed `createRuntime({})` 仍 `RUNTIME_OPTIONS_INVALID`
- [x] 01-109 仍禁止重建；smoke 仍 `not_run`；M2 仍 `planned`
- [x] `node scripts/check-docs.mjs` 退出 0

CLI identity（persist 只读）：

```text
scratchRoot=/Users/yijunwang/code/prologue-rc-m2-116
buildId=item-01-116
tarballDigest=sha256:29db9b5cc8109f23e03d9f54d16c04fadef9214c186f3aaa8e32afafa003cf82
sourceRevision=8e6f71df4d4765e0e6ef402ce21713eaee4d6810
tarPaths=622
locator.schemaVersion=1
```

persist 观察（host-ipc `observe-run-116-persist.json`，不含 git）：

- Gate 0 仍 `RUNTIME_OPTIONS_INVALID`
- `createOpenAIProvider` ok：frozen keys `{descriptor,adapter}`，fingerprint exact 002
- `attachProvider` ok receiptDigest `sha256:ec59ed6f2b819b82f3665b1d7d0532f1472b8fbe1d1c845aeaea4902e74984b8`
- `prepare.seeded`=`ready`
- `model.start`=`kind=failed` `ATTACHMENT_MISSING`（`authorizeUse` stub；不得当 attach 失败）
- `functions.run`=`reconciliation_required` `stage=model_resume`
- 不解冻 05-007；不把 M2 标 complete；Host/Provider smoke 仍 `not_run`

## 8. 失败与恢复

计数与实测图不一致保持 `PROVENANCE_INCOMPLETE`，不得放宽。失败 staging 不续写同一 buildId。persist 在新 identity 出现前保持当前 027 观察。无用户数据迁移。

## 9. 开工顺序

1. 冻本页 revision 1（计数 559/622；派生字面量第一次 emit）。
2. A 级 design review。
3. 改 builder 计数与 oracle。
4. CLI 打到空 external scratch；记录 identity。
5. persist 后继。不宣布 M2 complete。

现在的问题：049 已把 openai 拉进 private 图，557/620 计数让 current HEAD 打不出包。完成后有含 OpenAI adapter 的 VERIFIED tarball，clean consumer 可 public attach。

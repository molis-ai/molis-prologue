# WO-ITEM-01-115 Private runtime graph retarget after Model catalog composition

> `WO-ITEM-03-044` 让 shipped `m2-runtime.ts` 组装 catalog/Resolution/Provider/Credential factory，private compile 图从冻结 551 源变成实测 557。existing `build-sdk-rc` 因此 `PROVENANCE_INCOMPLETE`，01-109 没有含 044 的 VERIFIED tarball 可只读安装。本页改 ITEM-01 RC 闭集计数与 focused Gate 0 测试，并做两处机械 unblock：credential-host-tauri local `secret`→`secretIngress`，clean-consumer `typeof TauriHost.createTauriHost`。不改 public specifier、不改 scanner、不改 Credential Port、不在 01-109 内重建、不宣布 M2 complete、不解冻 05-007。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior | `ITEM-01` / `ACT-ITEM-01-115` / `CTR-ITEM-01-130` / `BEH-ITEM-01-112` |
| 设计修订 | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。implementation review=`ACCEPT 0/0/1`。P2：01-109 正文曾写 HEAD 打不出包（页首 identity 已对齐）。 |
| Design review | revision 2 `ACCEPT 0/0/2`；revision 3 fresh scoped A 级 `ACCEPT 0/0/2` |
| Implementation review | revision 3 fresh scoped A 级 `ACCEPT 0/0/1`；Blocker/P1=`0/0`；focused 24/24；CLI `item-01-115` VERIFIED 620-path |
| 风险 / 完成等级 | `A` / `功能可用：existing CLI 对 current HEAD 写出 VERIFIED tarball；private 551→557、tar 614→620；Gate 0 仍是 installed createRuntime({})→RUNTIME_OPTIONS_INVALID` |
| 直接前置 | `WO-ITEM-01-114` `done/accepted`；`WO-ITEM-03-044` `done/accepted`；`WO-ITEM-01-109` persist 观察需要含 044 的 identity |
| 后继 | `WO-ITEM-01-109` 只读安装新 identity 并重跑 persist；不把 M2 标 complete |
| 迁移分类 | `适配复用`：复用 existing `compilePrivateRuntime` 两 root 与 01-114 计数门；vendor copy=`0` |

本页计入 executable buffer，直到 accepted。01-109 仍禁止重建。Host/Provider smoke 仍 `not_run`。

## 1. 功能与目标

03-044 在 composition 组装已验收 Model catalog/Resolution leftover-pin。Node focused 已证明空 catalog `functions.run` 为 `MODEL_RESOLUTION_FAILED`/`MODEL_REF_STALE`。01-109 persist 仍停在 043 tarball 的 stub `ATTACHMENT_MISSING`，因为 current HEAD 打不出包。

完成后：existing CLI 对 current HEAD 写出 VERIFIED staging；private JS exact 557；tarball exact 620 paths，仍含 `package/dist/composition/m2-runtime.js`，无 `package/native/`。01-109 只读该 identity。

非目标：不改 03-044 生产接线；不改 Host adapter/ACL/crates；不 wrapping Memory Host；不宣布 M2 complete；不解冻 05-007；不把 tarball 提交进 git。

## 2. 必要背景与系统边界

01-114 把 private compile 冻成两 root：`composition/m2-runtime.ts` + `host/tauri/adapter.ts`，源 551、tar 614。044 新增 6 个从 m2-runtime 可达的 Model adapter 源：

```text
packages/sdk/src/model/adapters/model-catalog-admin-registration.ts
packages/sdk/src/model/adapters/model-resolution-freeze.ts
packages/sdk/src/model/adapters/model-resolution-credential.ts
packages/sdk/src/model/adapters/provider-adapter-registry.ts
packages/sdk/src/model/adapters/credential-admin-registration.ts
packages/sdk/src/model/adapters/credential-host-tauri.ts
```

实测 private 图 557、TypeScript diagnostics=0。`PRIVATE_RUNTIME_SOURCE_COUNT=551` 使 `compilePrivateRuntime` fail closed。durable 609-path `item-01-113-gate0` 仍在，sourceRevision=`8f4f2a2a…`，不含 044。

| 输入 / 输出 | owner | 本 WO 责任 |
|---|---|---|
| 044 composition 接线 | ITEM-03 / 03-044 | 不改 |
| private compile 闭集计数 | ITEM-01 builder | 551→557、614→620 |
| Gate 0 拒绝 | CTR-ITEM-01-125 | 保持 `createRuntime({})`=`RUNTIME_OPTIONS_INVALID` |
| 01-109 安装 | CTR-ITEM-01-127 | 本页只交付 identity；01-109 只读、不重建 |

## 3. 架构位置与调用链

```text
current HEAD (含 03-044)
→ compilePrivateRuntime roots = m2-runtime.ts + host/tauri/adapter.ts
→ sdkSources.length = 557
→ private JS outputs 557
→ public/private path-disjoint union tar paths = 620
→ external scratch VERIFIED
→ 01-109 只读安装
```

所属层：ITEM-01 RC builder / Gate 0 identity。禁止 core 反向依赖、禁止 01-109 writer 跑 builder。

## 4. 技术逻辑

1. `scripts/build-sdk-rc.mjs`：`PRIVATE_RUNTIME_SOURCE_COUNT` 551→557；`PACKAGE_FILE_COUNT` 614→620。不改两 root、不改 public compile map、不改 overlay/sourceBinding。算术：`1`（`package.json`）+ `62`（public dist，仍冻）+ `557`（private JS-only）=`620`。
2. `packages/sdk/test/item-01/durable-gate0-candidate.test.ts`：tar paths 614→620；继续要求 `package/dist/composition/m2-runtime.js`；新增必须包含这 6 个 private adapter `.js`：
   - `package/dist/model/adapters/model-catalog-admin-registration.js`
   - `package/dist/model/adapters/model-resolution-freeze.js`
   - `package/dist/model/adapters/model-resolution-credential.js`
   - `package/dist/model/adapters/provider-adapter-registry.js`
   - `package/dist/model/adapters/credential-admin-registration.js`
   - `package/dist/model/adapters/credential-host-tauri.js`
3. 同步仍钉 551/614 的 ITEM-01 governance oracle（01-114 已把它们纳入计数闭集）：
   - `packages/sdk/test/governance/actual-tarball-runtime.test.ts`：`sdkSources` / `privateOutputs` 551→557；package union / SBOM files 614→620。
   - `packages/sdk/test/governance/reproducible-build.test.ts`：`expectedTarPaths` 内 `privateOutputs` 551→557；`tarPaths` 614→620。
   派生字面量按第一次 emit 实测改同一对测试：`sourceInputDigests` 1138→1139；`privateCanonicalization` `{fileCount:35,markerCount:69}`→`{fileCount:36,markerCount:71}`；ls-tree `.ts` 1056→1057。不改 01-103 p0。
4. existing CLI 打到 caller-owned 空 scratch（realpath 不在 Prologue 内；子项只 `staging`/`leases`）。成功后把 scratchRoot/buildId/tarballDigest/sourceRevision/tarPaths 记入 ITEM-01 状态文档。01-109 只读。
5. Gate 0 仍只证明 installed `createRuntime({})`→`RUNTIME_OPTIONS_INVALID`。该断言的 owner 是 existing `consumeCandidate`（`scripts/test-clean-consumer.mjs`），由 `actual-tarball-runtime.test.ts` 调用；本页不新写第二套 installed runner。不声称 persist 已跑。
6. **integrity false-positive（第一次 emit）：** `inspectPackage` 对 shipped `package/dist/model/adapters/credential-host-tauri.js` 报 `SECRET_DETECTED`。命中点是 local `const secret = assertSecretIngressIdentity(...)`：scanner 的 `secret`+`=`+≥20 safe-token 把长函数名当密钥。不改 scanner（PI2-RULE-001 仍要 `token = abcdefghijklmnopqrstuv`）。本页只允许机械重命名该 local 为 `secretIngress`，`Object.freeze` 写 `{ secret: secretIngress }`，Port 字段名 `secret` 与 Host `write(command)` 形状不变。禁止改 Credential Contract、禁止改 scanner、禁止改其它 adapter。
7. **clean-consumer 01-114 leftover（第一次 emit）：** public `@prologue/sdk/host/tauri` 已是 value `createTauriHost`，不再 export `HostTauriP0PartialV1`。`examples/clean-consumer/src/index.ts` 与 `clean-consumer-v1.bundle.json` 的 `TauriHost.HostTauriP0PartialV1` 使 `consumeCandidate` `CLEAN_CONSUMER_TYPECHECK_FAILED`。本页把该 type-only keyof 换成 `typeof TauriHost.createTauriHost`，example 与 fixture `src/index.ts` 必须逐字相同。不改 p0 文件、不改 `host-tauri-p0-surface` 测试、不改 createTauriHost 业务。

## 5. Contract

### CTR-ITEM-01-130

- **Surface：** existing `scripts/build-sdk-rc.mjs` 闭集计数与 focused Gate 0 测试。无新 SDK export、specifier、Host command、API Report 成员。
- **输入 / 输出：** 输入 current HEAD（含 03-044）+ 合法 external scratch。输出 VERIFIED staging：private 源/JS exact 557；tarball exact 620 paths；integrity `passed=true` findings=`[]`；locator `schemaVersion=1`。clean-consumer typecheck 使用 `typeof TauriHost.createTauriHost`，不得引用 `HostTauriP0PartialV1`。01-109 只读。551/614 旧 identity 不得冒充含 044。
- **稳定错误：** 沿用 `PROVENANCE_INCOMPLETE` / `STAGING_INCOMPLETE` / `BUILD_INPUT_INVALID` / `BUILD_NON_DETERMINISTIC`。不新增 public error。Gate 0 空对象仍 `RUNTIME_OPTIONS_INVALID`。
- **Mock / 消费方：** 01-109 授权 Elsewhere worktree 是产品消费者。Memory Host / in-tree example 不是本条证据。测试 mkdtemp 可证明 shipped `buildSdkRc` 返回后文件仍在。
- **版本：** `1`。把计数改回 551/614、允许 01-109 重建、把 tarball 提交进 git、或宣布 M2 complete 均为 breaking。本条 additive supersede CTR-ITEM-01-129 的 exact-551/614 闭集，不改两 root，不改 Gate 0 拒绝。

## 6. 行为与边界

设计阶段允许修改：

```text
docs/items/ITEM-01-repository-governance/README.md
docs/items/ITEM-01-repository-governance/plan.md
docs/items/ITEM-01-repository-governance/contract.md
docs/items/ITEM-01-repository-governance/behavior.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-115.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-109.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现阶段额外允许：

```text
scripts/build-sdk-rc.mjs
packages/sdk/test/item-01/durable-gate0-candidate.test.ts
packages/sdk/test/governance/actual-tarball-runtime.test.ts
packages/sdk/test/governance/reproducible-build.test.ts
packages/sdk/src/model/adapters/credential-host-tauri.ts
examples/clean-consumer/src/index.ts
packages/sdk/test/fixtures/item-01/clean-consumer-v1.bundle.json
```

禁止：`packages/sdk/src/composition/m2-runtime.ts`、其它 `packages/sdk/src/model/**`、`packages/sdk/src/host/**`、`scripts/check-package-integrity.mjs`、`crates/**`、`permissions/default.toml`、03-012/05-007 整页 ready、push、发网、live Elsewhere。`credential-host-tauri.ts` 只允许 local `secret`→`secretIngress` 与 freeze 显式 `secret: secretIngress`；不得改 Port/错误/Host 调用。

## 7. 验收

设计-ready：

1. 九个必需章节存在；`### CTR-ITEM-01-130` 五字段闭合。
2. 页首冻死：551→557、614→620；01-109 不重建；不宣布 M2 complete。
3. `node scripts/check-docs.mjs` 退出 0。
4. fresh scoped A 级 design review=`ACCEPT` 且 Blocker/P1=`0/0`。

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

- [x] `PRIVATE_RUNTIME_SOURCE_COUNT=557` 且 `PACKAGE_FILE_COUNT=620`
- [x] shipped `buildSdkRc` 对 current HEAD 返回 `verified`；tar paths exact 620
- [x] tarball 含 `package/dist/composition/m2-runtime.js` 与 6 个 044 adapter `.js`；无 `package/native/`
- [x] allowlist 内 551/614 oracle 全部改为 557/620；派生字面量 1139 / 36/71 / 1057
- [x] integrity 对含 044 的 tarball `passed=true` findings=`[]`；`credential-host-tauri.js` 不再 `SECRET_DETECTED`
- [x] installed clean-consumer typecheck 通过；不再引用 `HostTauriP0PartialV1`
- [x] Gate 0 语义不变：installed `createRuntime({})` 仍 `RUNTIME_OPTIONS_INVALID`
- [x] 01-109 仍禁止重建；smoke 仍 `not_run`；M2 仍 `planned`
- [x] `node scripts/check-docs.mjs` 退出 0

CLI identity（01-109 只读）：

```text
scratchRoot=/Users/yijunwang/code/prologue-rc-m2-115
buildId=item-01-115
tarballDigest=sha256:d4b46428558f2b66dc2c8151af786eb2a048fdd53952465a1eeb11e079f89627
sourceRevision=34def8c2398a5ba2dbaa69571eba883f5710e510
tarPaths=620
locator.schemaVersion=1
```

## 8. 失败与恢复

计数与实测图不一致保持 `PROVENANCE_INCOMPLETE`，不得放宽。失败 staging 不续写同一 buildId。01-109 在新 identity 出现前保持 persist `not_run`。无用户数据迁移。

## 9. 开工顺序

1. 冻本页 revision 3（计数 + 第一次 emit 的 integrity local-rename + clean-consumer typeof createTauriHost）。
2. A 级 design review。
3. 改 builder 计数、oracle、credential-host-tauri local、clean-consumer example/fixture。
4. CLI 打到空 external scratch；记录 identity。
5. 01-109 只读 persist。不宣布 M2 complete。

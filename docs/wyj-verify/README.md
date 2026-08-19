# Prologue WO 人工对齐记录

状态：进行中

这是一份给一骏逐份沟通、确认业务含义和实现质量的人工记录。WO 的正式状态仍以 `docs/items/` 下的 Item、Contract、Behavior、WO 和 roadmap 为准；本文件不替代它们，也不新增第二套机器状态或验收证据。

## 对齐规则

1. 按 `docs/items/ITEM-01-repository-governance/roadmap.md` 的 Work Order 前置 DAG 排序；同一 Item 内按 Item README 中的顺序处理。
2. 每次只对齐一份 WO：先用非技术语言说明它解决什么问题，再核对实际调用链、代码实现、测试和剩余风险。
3. 记录状态使用：`待沟通`、`初审完成，待一骏确认`、`已对齐`、`发现阻塞`。
4. 当前 WO 未经一骏确认前，不进入下一份 WO。

## 当前顺序

第一份是 `ITEM-01 → WO-ITEM-01-001`。ITEM-01 没有更早的硬前置；该 Item 的 README 也将 `WO-ITEM-01-001` 列为第一份 Work Order。

---

## WO-ITEM-01-001：构建输入校验与仓库锚定

### 人工对齐状态

`初审完成，发现阻塞，待一骏确认`

仓库原状态：`设计状态 = ready`，`执行状态 = done`。本次复核发现代码、WO Contract 和当前仓库的 lockfile truth 不一致，因此暂不把它记为人工已对齐。

### 一句话业务说明

在真正构建或发布 SDK 之前，先给当前仓库做一次“封条检查”：确认我们检查的就是正确仓库，关键配置没有被替换，版本和提交没有漂移；只有通过后，后续流程才拿到一张可重复核对的构建输入收据。

### 它解决什么问题

它防止后续构建在错误的目录、被软链接替换的目录、被篡改的配置、错误的依赖锁定版本或变化中的 Git 提交上继续进行。这样 WO-002、WO-006、WO-009 后续使用的“这次构建到底基于什么输入”有一个共同起点。

### 白话业务逻辑

1. 确认当前工作目录就是项目根目录，不允许从项目外部或通过软链接绕进来。
2. 检查七份被批准的基础文件：依赖锁、workspace、根 package、TypeScript/Rust 配置、npm 配置和 SDK 导出清单。
3. 先检查文件的原始字节，再检查文件内容是否符合批准的结构和版本；不是只把内容读出来“看起来像对的”。
4. 检查当前 Node 版本和当前 Git 提交；pnpm、TypeScript、Rust、Tauri 等其余版本是由受保护配置声明的构建身份，不是这里逐个启动工具进行实机探测。
5. 在返回结果前重新检查根目录、自身代码、七份文件和 Git 提交。如果检查窗口中发生变化，就拒绝继续，不自动重试。
6. 成功时返回固定结构、可重复计算的 receipt；失败时只给出统一的 `BUILD_INPUT_INVALID`，不把路径、密钥样内容或底层错误泄露出去。

### 它明确不负责什么

- 不负责安装依赖、执行编译、执行 Rust/Tauri/pnpm 版本命令或访问网络。
- 不写入仓库、缓存、receipt 文件或额外 evidence 文件。
- 不替代后续真正的构建、发布和 Host 安全验证。

### 实际调用链（翻译成人话）

`CLI / 后续调用方`
→ 调用 `verifyBuildInput()`
→ 锁定仓库根和每层路径
→ 读取并核对自身代码和七份基础文件
→ 校验文件内容和版本语义
→ 读取当前 Node 与 Git HEAD
→ 再次复核所有输入没有变化
→ 返回构建输入收据，或统一失败。

对应实现入口：[`scripts/verify-toolchain-bootstrap.mjs`](../../scripts/verify-toolchain-bootstrap.mjs)。

### 代码实现是否合理

#### 合理的部分

- **边界收得比较严。** 文件路径采用固定 allowlist；逐层 `lstat`、拒绝软链接、检查 canonical path 和文件 identity，能覆盖“父目录被换掉”“中间目录绕到仓库外”等风险。
- **检查顺序符合目标。** 先保留原始字节并验证 raw digest，再做 UTF-8/LF 和语义校验，避免 parser 规范化后掩盖原始输入变化。
- **对竞态有明确处理。** 读取前后重新检查路径、根目录和 identity；最终又重读自身、七份输入和 Git HEAD，发现变化就 fail closed，不通过重试掩盖问题。
- **输出边界清楚。** receipt 使用固定字段、canonical JSON、fresh object 和 deep freeze；错误统一为 `BUILD_INPUT_INVALID`，没有把底层 cause、stack、绝对路径或 stderr 带到公共结果里。
- **测试不是只测“成功返回”。** 测试包含独立 literal oracle、字节变更、路径/软链接、self 变更、Git 失败和超时、导入安全、禁止调用其他工具、窗口竞态以及 zero-drift 检查，覆盖面与 WO 的安全目标基本一致。

#### 当前发现的真实阻塞

**P1：第一份 WO 的冻结 lockfile 与当前仓库自身不一致。**

- `scripts/verify-toolchain-bootstrap.mjs` 和独立测试都冻结 `pnpm-lock.yaml` 为：`sha256:a2922f...`。
- 当前工作树实际摘要是：`sha256:96d437...`；`git show HEAD:pnpm-lock.yaml` 也是这个摘要，说明这不是本轮未提交的工作树改动。
- 当前 lockfile 的语义内容是 `autoInstallPeers: true`，并且 `packages/sdk` importer 含有依赖；WO Contract 期望的是 `autoInstallPeers: false` 和合法的空 `packages/sdk: {}` importer。
- 因此 verifier 在当前干净 checkout 上会拒绝自身，CLI 实际输出 `BUILD_INPUT_INVALID`。这不是测试环境 Node 版本造成的：当前 Node 是 `v24.14.0`，与 WO 要求一致。

这个问题说明“严格拒绝漂移”的实现机制本身是合理的，但它锚定的输入版本和仓库实际 truth 没有闭合，所以这一份目前不能算完成质量收口。不能只机械替换一个 SHA：需要先确认究竟以 WO 中的 lockfile truth 为准，还是以当前仓库 lockfile 为准，再同步 semantic validator、anchor、独立测试和相关 Contract；否则会把治理问题藏到新的摘要里。

### 验证证据

| 检查 | 结果 |
|---|---|
| `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/bootstrap.test.ts` | 失败：13 个测试中 6 通过、7 失败；首个根因是 lockfile raw digest 不匹配，其余多数是基线失败后的连锁失败 |
| WO 指定的严格 TypeScript 检查 | 通过 |
| `node scripts/verify-toolchain-bootstrap.mjs --verify-only` | 按当前仓库输入失败，输出 `BUILD_INPUT_INVALID` |
| `node scripts/verify-toolchain-bootstrap.mjs --verify-only --json` | 按当前仓库输入失败，输出 `BUILD_INPUT_INVALID` |
| 当前 Node | `v24.14.0` |
| 当前 Git HEAD | `8a60ed8595715e4e47de9dfb20988cf969ad5f21` |

### 本轮结论

业务目标清楚，代码的安全边界、失败策略和测试设计总体合理；但第一份 WO 当前存在一个真实的“Contract/anchor 与仓库输入不一致”阻塞，不能直接标记为已对齐。当前没有修改生产代码、测试或 lockfile；本轮只新增了人工对齐记录，并将 `docs/wyj-verify` 明确加入 `check-docs` 的顶层目录白名单。

### 待一骏确认

1. 上面的白话业务解释是否符合你对 `WO-ITEM-01-001` 的理解？
2. `pnpm-lock.yaml` 这处不一致是否应作为第一份 WO 的修正前置？确认后我再按你的结论记录为“已对齐”或进入修正流程；在此之前不进入 `WO-ITEM-01-002`。

---

## WO-ITEM-01-002：SDK 对外入口基线与生成计划

### 人工对齐状态

`初审完成，发现验证阻塞，待一骏确认`

仓库原状态：`设计状态 = ready`，`执行状态 = done`。第一份 WO 的 lockfile 阻塞仍然保留；本节只记录第二份自身的业务作用、代码实现和当前验证结果，不把前置未闭合误记为整体通过。

### 一句话业务说明

把 SDK 对外能看到的 21 个入口先做成一张明确的“门牌表”：根入口现在真的可用，其余入口虽然预留了位置，但明确标记为暂不可用，后续构建、API 检查和发布流程都只能使用这张表，不能自己猜。

### 它解决什么问题

它解决两个容易混淆的问题：

1. **用户能不能安装 SDK。** 普通 Node/browser 用户不应该因为 SDK 预留了 Tauri 入口，就被迫安装 Tauri 依赖；需要 Tauri 的用户则明确安装指定版本。
2. **入口是不是已经实现。** “文件存在”“可以 import”“返回空模块”都不能代表功能已经实现。当前只有根入口绑定真实的 `package-info.ts`，其余 20 个入口统一标记为 `unavailable`，避免后续流程把空壳当成能力。

### 白话业务逻辑

1. 读取一份批准过的 21-entry 清单和 package 配置。
2. 确认 package 对外只暴露这 21 个入口，路径、类型文件和环境都不能随意增加或改变。
3. 把真实存在的根入口标记为“已实现”，把其余预留入口标记为“暂不可用”，而不是偷偷把它们算成已完成。
4. 根据这份状态生成一张可重复计算的入口计划；每个生成文件都带有同一个计划身份，防止不同计划生成相同的空壳后无法区分。
5. 如果确实需要落地生成文件，只写到仓库外的临时目录：先写完整，再一次性切换目录；写到一半崩溃或取消时，正式入口目录不会出现半成品。
6. 同一份计划重复执行时返回 `no_op`；不同计划竞争时返回冲突，不覆盖已经生成的内容。

### 后续具体怎么用

```text
21-entry 清单 + package 配置 + 当前真实入口
→ 生成 EntrypointPlan
→ 给 resolver / API 检查 / 完整性检查 / RC staging 共用
→ 必要时生成仓库外的 21-file 临时入口层
→ 后续构建、打包和 clean consumer 只消费这份计划
```

后续 WO-003、WO-004、WO-005、WO-006 不再各自重新判断“有哪些入口、哪些入口已实现”，而是消费同一份计划。这样可以避免一个流程认为 21 个入口都可用，另一个流程认为只有根入口可用。

### 它明确不负责什么

- 不实现 Agent、Session、Model、Host 等真正的产品功能。
- 不编译 JS 或声明文件，不打包、不发布 registry。
- 不扫描目录来猜哪些能力已经存在。
- 不把入口注释或生成摘要当成签名，也不提供 Host 安全能力。

### 实际调用链（翻译成人话）

`21-entry 清单 + package.json + package-info.ts`
→ `createEntrypointPlan()` 生成唯一入口计划
→ 分成两条路：

- `--verify-only`：只读检查当前入口规则是否正确；
- `emitEntrypoints()`：在仓库外临时目录生成完整入口层，再通过一次目录切换提交。

之后由架构检查、API 检查、包完整性检查和 RC 构建继续消费，不由它们自己重建入口真相。

### 代码实现是否合理

#### 合理的部分

- **package 边界清楚。** 当前 package 确实是 21 个入口，根入口有真实 source；Tauri peer 是 exact 且 optional，不会强迫 Node/browser 用户安装。
- **能力状态没有造假。** 当前计划是 `1 个 implemented + 20 个 unavailable`，空模块不会被当成已经实现的产品能力。
- **planner 与 I/O 分开。** `createEntrypointPlan()` 只计算、校验和生成 digest；真正写临时目录的动作集中在 `emitEntrypoints()`，边界清楚。
- **生成结果可识别。** 21 个文件有统一的计划身份 header；即使 payload 都是空模块，不同计划也能区分，支持跨进程 `no_op` 和 foreign-plan conflict。
- **写入方式考虑了失败。** 先在外部 sibling stage 完整写入并 fsync，再一次性 rename；取消、写失败、崩溃和竞争都有专门处理，避免正式目录暴露半成品。
- **测试覆盖面较强。** 18 个 CASE 覆盖 manifest/package/source binding、Proxy 和错误脱敏、路径与特殊文件、取消、I/O fault、进程崩溃恢复、CLI、环境判定和真实 TypeScript 声明检查。

#### 当前发现的真实验证阻塞

**P1：验收测试 CASE-003 在 15 秒内超时，但不是生产 emitter 本身超时。**

- 测试明确给 CASE-003 设置了 `15_000 ms` 超时。
- 它在生成前后调用 `treeSnapshot(ROOT)`，递归读取整个仓库，而不是只检查本任务允许影响的输入和临时目录。
- 当前工作区约有 `85,018` 个文件，测试在 15 秒时被终止。
- 单独直接调用生产 `emitEntrypoints()`，实际约 `97 ms` 生成完整 21 文件结果；因此目前证据更支持“测试快照范围/时间预算不适合这个巨大仓库”，而不是“生产生成器性能失控”。

这仍然是验收阻塞：WO 要求 exact focused test `18/18`，当前实际是 `17 passed / 1 timeout`，所以不能直接把第二份标记为已闭合。后续应收窄测试快照到本 WO 的真实影响面，或重新设计可解释的时间预算；不应简单把超时改成更大的数字来掩盖无界全仓库扫描。

### 验证证据

| 检查 | 结果 |
|---|---|
| `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/entrypoint-generation.test.ts` | 失败：18 个测试中 17 通过，CASE-003 在 15 秒超时 |
| WO 指定的严格 TypeScript 检查 | 通过 |
| `node scripts/generate-entrypoints.mjs --verify-only` | 通过，输出 `ENTRYPOINT_PLAN_VALID` |
| `node scripts/generate-entrypoints.mjs --verify-only --json` | 通过，返回 21-entry plan；状态为 1 个 `implemented`、20 个 `unavailable` |
| 直接调用 `emitEntrypoints()` | 通过，约 97ms，生成 21 个文件，结果为 `emitted` |
| package / package-info / generator 生产文件 | 与 WO-002 accepted handoff 的 SHA-256 一致；测试文件为 002-A 的 test-only amendment 版本 |

### 本轮结论

这份比第一份更接近 SDK 的实际产品边界，但仍然不是 Agent 或 Runtime 业务功能；它定义的是“用户和后续构建流程可以看到什么、哪些入口算真正可用”。业务设计清楚，生产实现整体合理；当前唯一明确的新阻塞是测试对巨大仓库做无界全量快照导致的固定 15 秒超时。第一份 WO 的 lockfile 阻塞也仍未解除，因此第二份暂不记为人工已对齐。

### 待一骏确认

1. 上面的“21 个入口门牌表、根入口可用、其余入口明确不可用”的业务解释是否符合你的理解？
2. CASE-003 的全仓库快照超时是否按测试质量问题处理，先修正验证边界后再接受第二份？确认后再进入 `WO-ITEM-01-002-A`。

---

## WO-ITEM-01-002-A：治理测试的静态加载方式修正

### 人工对齐状态

`初审完成，继承验证阻塞，待一骏确认`

仓库原状态：`设计状态 = ready`，`执行状态 = done`。这份 WO 的测试代码修正已经存在，且静态约束检查通过；但 WO 要求的两组完整回归目前不能在当前仓库复现为全绿，因此暂不把它记为人工已对齐。

### 一句话业务说明

把“检查 SDK 规则的测试”本身也改成遵守同一套规则，避免测试用特殊的动态加载方式绕过架构检查，确保后续看到测试通过时确实可信。

### 它解决什么问题

上一份 WO 的测试为了反复加载模块，使用了带变量或 URL 参数的动态导入；但 Prologue 的架构规则要求依赖路径必须写死、可被静态检查。若测试自己违反这条规则，就会出现两种坏结果：要么架构扫描器被迫给测试开例外，要么测试通过却没有证明真实代码符合规则。

这份 WO 选择只改测试的加载方式，不放宽扫描器，也不改生产代码。这样，测试、扫描器和后续 WO-003 都遵守同一个“依赖必须明确”的判断标准。

### 白话业务逻辑

1. Bootstrap 测试不再临时拼出一个模块路径，也不再靠随机参数强制刷新模块；它启动一个独立的子进程，子进程使用固定写死的 verifier 导入语句。
2. 子进程仍然在真实对象所在的进程里检查 receipt、冻结状态、错误字段和脱敏结果，再把有限的检查结果传回父测试；不是父测试自己伪造一个结果。
3. Entrypoint 测试改为一次性静态导入 generator 的完整模块，再从这个模块对象读取三个既有导出；原来的 18 个 CASE 和精确导出集合检查不变。
4. 最后用独立的 TypeScript AST 检查两份测试：不能有非字面量依赖，也不能出现动态 `import()`；后续架构扫描器可以直接扫描它们，不需要特殊豁免。

### 后续具体怎么用

```text
两份治理测试
→ 静态依赖检查
→ bootstrap / entrypoint 原有回归测试
→ WO-003 的架构扫描
```

它不提供新的 SDK 能力，也不改变 21 个公开入口；作用是把治理测试变成可信的“质检工具”，让后续架构扫描和入口收口可以建立在同一套规则上。

### 它明确不负责什么

- 不改变 verifier、entrypoint generator 或 scanner 的生产实现。
- 不新增运行时 API、入口、错误码或用户可见功能。
- 不通过增加 scanner 白名单、忽略注释或换成动态 `require` 来规避检查。
- 不修复前两份 WO 已经存在的 lockfile 基线问题和 CASE-003 快照超时；本 WO 只能保持这些回归事实可见。

### 实际代码做了什么

- `packages/sdk/test/governance/bootstrap.test.ts`：使用固定的子进程模块源码，其中唯一的 verifier 依赖是字面量导入；保留原 receipt、深冻结、错误描述符、脱敏和 Git/进程边界断言。
- `packages/sdk/test/governance/entrypoint-generation.test.ts`：使用静态 namespace import，并让 `CASE-017` 从这个 namespace 做精确导出集合断言；删除带 query 的动态导入。
- 生产文件、package 配置、扫描器和 fixture 没有变更。

### 代码实现是否合理

#### 合理的部分

- **修正方向正确。** 它解决的是测试与架构规则的冲突，而不是降低架构规则；这符合“测试也属于被扫描的代码”的边界。
- **业务行为没有被替换。** Bootstrap 仍由真实子进程调用 verifier，Entrypoint 仍检查原来的三个运行时导出，原 CASE 数量和主要 oracle 都保留。
- **依赖边界现在可被静态证明。** 当前两份测试通过独立 AST 检查，未发现非字面量依赖或实际动态 `import()`；生产实现也没有被本 WO 改动。
- **变更范围收得住。** 当前两份 amended source 的 SHA 正好是 WO 记录的 accepted output：`5b43b4...` 与 `a4c037...`；Node、Vitest、TypeScript 版本也符合 WO 冻结值。

#### 当前发现的真实验证阻塞

**P1：WO 文档写的是完整回归已通过，但当前工作树无法复现。**

- Bootstrap focused test 当前为 **6/13 通过、7/13 失败**。首个根因仍是 `pnpm-lock.yaml` 实际摘要 `96d437...` 与测试/生产校验冻结的 `a2922f...` 不一致；这继承自 WO-001。另有 Git 窗口和 SIGTERM 相关 CASE 因当前基线失败或时序不满足而失败。
- Entrypoint focused test 当前为 **17/18 通过**；`CASE-003` 仍在 15 秒超时。它继承 WO-002 对整个巨大仓库做无界快照的问题，不是这次静态 import 改动引入的生产 emitter 性能问题。
- 因此，当前能证明的是“测试加载方式修正本身符合静态规则”，不能证明“这份 WO 的全部验收已完成”。文档中标为 `done`、并写有 `13/13` 与 `18/18` 的 accepted handoff，需要和当前可复现验证结果重新对齐。

### 验证证据

| 检查 | 结果 |
|---|---|
| WO 7.2 独立 TypeScript AST source-conformance | 通过：`GOVERNANCE_TEST_SOURCE_CONFORMANT`；两份测试均无 parse diagnostic、无实际动态 `import()` |
| Bootstrap 严格 TypeScript 检查 | 通过 |
| Entrypoint 严格 TypeScript 检查 | 通过 |
| Bootstrap focused regression | 失败：6/13 通过、7/13 失败；首个根因是 lockfile anchor drift |
| Entrypoint focused regression | 失败：17/18 通过；`CASE-003` 在 15 秒超时 |
| 两份 amended source SHA | 通过：分别为 `5b43b4...`、`a4c037...`，与 WO accepted output 一致 |
| 五份 production/source pin、Node/Vitest/TypeScript 版本 | 通过：与 WO 冻结值一致 |

### 本轮结论

这份 WO 的**代码改法是合理的，且本身已经满足静态 source-conformance**；它确实把测试从“可能绕过规则”改成了“可被规则直接检查”。但完整验收仍被前置 WO 的两处真实问题卡住：WO-001 的 lockfile truth 不一致，以及 WO-002 的 CASE-003 无界快照超时。当前不应因为文档已有 `done` 和 accepted handoff，就把它当成当前环境下已经重新验证通过。

### 待一骏确认

1. 这份 WO 可以理解为“治理测试的合规修正”，而不是新的业务功能，对吗？
2. 是否按“静态修正本身通过，但继承的两项回归阻塞仍保留”的结论记录，并在处理完前置问题后再重新收口？确认后再进入 `WO-ITEM-01-003`。

---

## WO-ITEM-01-003：架构扫描器

### 人工对齐状态

`初审完成，代码验证通过，发现历史验收记录漂移，待一骏确认`

仓库原状态：`设计状态 = ready`，`执行状态 = done`。这次实际验证表明扫描器本身可以正常工作；但前置 `WO-ITEM-01-002-A` 的完整回归问题仍未闭合，且本 WO 文档里的历史扫描规模已不再匹配当前仓库，因此暂不把整份 WO 记为人工已对齐。

### 一句话业务说明

它像一个只读的“代码交通警察”：检查哪些模块可以调用哪些模块，发现越层调用、绕过公开入口或偷偷依赖旧 Adeptify 时，提前拦住提交或发布。

### 它解决什么问题

随着项目变大，最容易出现的不是某个函数写错，而是模块之间互相穿透：Domain 直接碰 Host，业务代码绕过 Application，外部示例直接 deep import 内部文件，或者新代码把 Adeptify 又带回运行时。

这份 WO 把这些边界变成一套可以重复执行的检查，让开发者不需要靠记忆判断“这层能不能调用那层”。它只报告问题，不自动改代码，也不把“扫描通过”误认为某项产品能力已经实现。

### 白话业务逻辑

1. 先确认扫描规则、21 个公开入口和当前 package 计划都是合法的。
2. 扫描 `packages`、`scripts`、`examples`、`templates` 里的代码和 package 映射。
3. 用 TypeScript 自己的语法树理解真实的 import、export、require 和 type import；注释、字符串里的假 import 不算调用。
4. 检查五类问题：
   - Domain 是否越层调用；
   - Application 是否调用了不允许的模块；
   - Public facade 是否绕过规定边界；
   - 示例和模板是否只使用 21 个正式入口；
   - 是否仍然依赖 `@adeptify` 运行时。
5. 发现问题时返回稳定、脱敏的报告；不输出源码正文、绝对路径或敏感内容。
6. 扫描前后重新检查文件身份和内容，扫描期间代码被替换就直接失败，不使用半截结果。

### 后续具体怎么用

```text
开发者提交代码
→ 架构扫描器检查依赖方向和公开边界
→ CI / 发布流程消费通过或失败结果
→ 通过后才继续 API、包完整性和 RC 检查
```

它是后续开发的“护栏”，不是业务 Runtime。比如将来实现 Agent 时，它不会实现 Agent，但会阻止 Agent 代码直接绕过应用层去碰 Host。

### 它明确不负责什么

- 不实现 Agent、Session、Model、Tool 等产品能力。
- 不自动修复错误，不移动文件，不生成入口。
- 不判断某个能力是 `implemented` 还是 `ready`；它只判断依赖和结构是否合规。
- 不做 API 兼容性、tarball 安全、SBOM 或发布签名检查；这些由后续 WO 负责。

### 代码实现是否合理

#### 合理的部分

- **解析方式可靠。** 使用固定版本的 TypeScript AST，而不是正则或自制 tokenizer，能区分真正的 import 和注释/字符串中的假文本。
- **规则边界清楚。** 五条规则各自有明确输入、稳定错误码和 finding，不把扫描器变成一个“什么都管”的大工具。
- **对 type import 也不放水。** 类型依赖同样会影响模块边界，和运行时 import 一样检查，这一点符合当前架构目标。
- **失败策略安全。** 非字面量依赖、路径变化、文件被替换、解析失败和中止都会 fail closed，不返回半截报告。
- **输出适合 CI。** 报告排序、去重、截断、摘要和脱敏规则固定，JSON finding 会以失败状态退出，不会出现“报告说有问题但命令返回成功”。
- **没有复制第二份入口真相。** 入口解析直接消费 WO-002 的 planner，避免 scanner 自己重新维护 21 个入口清单。

### 当前发现的真实问题

**P1：历史验收记录与当前仓库规模不一致。**

- WO-ITEM-01-003 的 accepted handoff 写的是 `48 sources / 2 manifests / 0 findings`。
- 当前实际扫描结果是 `1105 sources / 3 manifests / 0 findings`。
- `HEAD` 本身已经包含约 1104 个源码文件，所以这不是本轮未提交改动造成的，也不是扫描器漏扫；更像是项目后续扩大后，历史 handoff 和 README 没有更新。
- 当前结果仍然是 0 个违规，说明扫描器在更大代码规模上正常工作；但发布记录不能继续把 48/2 当成当前固定事实。需要后续把“扫描数量是动态结果”或更新当前验收投影，避免状态页误导。

另外，前置 `WO-ITEM-01-002-A` 的文档状态虽然是 `done`，但我们已经实际发现其 Bootstrap 和 Entrypoint 回归仍未全绿。因此本 WO 的代码可以通过自己的验证，治理链条是否正式闭合还要等前置问题重新收口。

### 验证证据

| 检查 | 结果 |
|---|---|
| Architecture focused test | 通过：`21/21` |
| 严格 TypeScript 检查 | 通过 |
| CLI 文本模式 | 通过：`ARCHITECTURE_VALID` |
| CLI JSON 模式 | 通过：`verdict=passed`、`totalFindingCount=0` |
| 当前生产扫描 | 通过：`1105 sources / 3 manifests / 0 findings` |
| 零写入验证 | 通过：lockfile 与 `node_modules` 前后快照一致，`1436` 个条目 |
| 固定输入与候选文件 SHA | 通过：与 WO-003 accepted handoff 一致 |

### 本轮结论

这份 WO 的**代码实现质量较高，且在当前更大的仓库上实际验证通过**。它属于开发基础设施：不提供业务能力，但会直接约束后续业务代码的依赖方向和公开边界。

当前不能直接把整条治理链标成完全收口，原因是前置 WO-002-A 尚有回归阻塞，以及 WO-003 文档中的历史扫描数量已经过时；这两个问题不等同于扫描器实现失败。

### 待一骏确认

1. 是否按“扫描器代码本身通过，但历史数量记录需要更新、前置回归仍需收口”的结论记录？
2. 确认后下一份进入 `WO-ITEM-01-004`：API 兼容性检查。

---

## WO-ITEM-01-004：API 兼容性检查

### 人工对齐状态

`初审完成，代码与验收通过，待一骏确认`

仓库原状态：`设计状态 = ready`，`执行状态 = done`。当前生产脚本、API mutation fixture 和 tracked baseline 均与 WO-004 accepted handoff 一致；测试文件已经是后续 `WO-ITEM-01-004-A` 的修订版本，不应被误判为 WO-004 生产代码漂移。

### 一句话业务说明

它像 SDK 对外接口的“版本对照表”：每次改代码后，告诉我们这是正常新增、需要人工确认的改动，还是会让已有用户代码失效的破坏性改动。

### 它解决什么问题

只看源码 diff 很难判断 API 是否真的兼容。比如：

- 新增一个公开函数，通常是 additive；
- 删除或改名一个公开类型，通常是 breaking；
- 改变一个已有函数的参数或返回类型，也可能破坏用户代码；
- 只是内部声明路径或 digest 变化，但公开接口没变，不应该被误报成 breaking。

这份 WO 把当前 21 个入口、声明文件和公开 symbol 的完整形状记录下来，再与上一次 baseline 对比，给 CI 和发布流程一个统一答案。

### 白话业务逻辑

1. 读取 WO-002 产生的 21-entry plan，但不自己再维护一份入口清单。
2. 在仓库外的临时目录生成一份当前候选的声明文件，包含 21 个入口；根入口当前有真实声明，其余 20 个明确为空且标记 unavailable。
3. 用 TypeScript 检查这些声明里真正对外暴露的 symbol，包括它们引用到的公开类型和递归签名。
4. 生成一份结构化 API 报告，并保存一份人可以阅读的 Markdown baseline。
5. 下一次改动时，把新报告和旧 baseline 对比，区分 compatible、review_required 和 breaking。
6. 整个过程只在临时目录工作，不修改仓库里的 API baseline；只有明确接受一次新 API 时，才允许人工更新 baseline。

### 后续具体怎么用

```text
代码改动
→ 生成当前 API 报告
→ 与上次 baseline 对比
→ 判断 patch / minor / major 是否合理
→ CI 或发布流程决定放行、要求 review 或阻断
```

它不会实现 Agent、Session 或 Model，只负责防止这些功能未来暴露 API 时无意中破坏已有消费者。

### 它明确不负责什么

- 不设计新的 Runtime API，也不把 unavailable 入口激活成 implemented。
- 不编译发布包、不生成 tarball、SBOM 或 RC。
- 不自动接受 API 变化，不自动修改 baseline。
- 不把 declaration report 当成能力实现状态或产品 Contract。

### 代码实现是否合理

#### 合理的部分

- **报告来源明确。** 只有 `generate-api-report.mjs` 负责生成 API 报告，只有 `check-api-compat.mjs` 负责兼容性分类，没有多套 API 真相。
- **不是只看文件大小或字符串。** 它经过 TypeScript 两阶段声明生成，再读取真实 emitted declaration graph，能识别 alias、re-export、default、overload、泛型和递归公开类型。
- **能追踪传递性影响。** 一个公开函数引用的类型发生变化，即使改动不在函数那一行，也会反映到签名对比里。
- **对 unavailable 很诚实。** 20 个暂未实现入口虽然可以解析，但报告仍记为 unavailable、0 个公开成员，不会因为“能 import”就冒充能力已实现。
- **边界和失败处理严谨。** 输入对象、Proxy、声明内容、baseline、临时目录、取消、崩溃和恢复都有 fail-closed 规则；错误不会带出源码、绝对路径或临时目录。
- **兼容性分类独立验证。** additive 和 breaking fixture 都由测试自己变换 baseline，再独立计算预期，不是拿生产结果反向证明自己正确。

### 当前验证结果

| 检查 | 结果 |
|---|---|
| API focused test | 通过：`18/18` |
| 严格 TypeScript 检查 | 通过 |
| source-conformance | 通过：`18 cases / 6 runner imports` |
| 当前 API 报告 | 通过：21 个入口，1 个 implemented、20 个 unavailable；根入口 2 个公开成员 |
| `--verify-baseline` | 通过：candidate 与 baseline digest 完全一致 |
| compatibility JSON/text CLI | 通过：`compatible`，`changes=0` |
| API 零写入验证 | 通过：lockfile 与 `node_modules` 前后快照一致，`1436` 个条目 |

### 需要留意的记录差异

- WO-004 原始 handoff 中的 `api-report.test.ts` SHA 是旧版本；当前文件由 WO-004-A 做过测试专用修订，这是预期的测试变更，不是生产脚本漂移。
- WO-004 历史零写入记录是 `1433` 个环境条目，当前是 `1436` 个；这个数字只是当时运行环境的快照规模，当前前后仍完全一致，不影响本次 API 结果，但历史记录不应被当成固定产品事实。
- 前置 WO-001/002/002-A 的人工复核问题仍然存在，所以“API 检查本身通过”不等于整个治理链已经全部收口。

### 本轮结论

这份 WO 的实现质量较高，而且是目前几份治理 WO 中最直接服务于“后续开发不会误伤已有用户”的一份。它不实现业务功能，但会直接约束未来公共 API 的演进方式。

当前没有发现 API 报告生产逻辑或兼容性分类的真实失败；主要需要维护的是测试修订和历史环境快照记录的边界。

### 待一骏确认

1. 是否按“API 兼容性检查本身通过，测试修订和历史快照差异属于记录问题”确认？
2. 确认后下一份进入 `WO-ITEM-01-004-A`，它专门处理这份 API 测试自身的临时目录、子进程和恢复边界。

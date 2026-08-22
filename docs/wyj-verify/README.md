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

---

## WO-ITEM-01-004-A：API 报告测试的清理与恢复修正

### 人工对齐状态

`初审完成，004-A 本身通过；保留回归阻塞，待一骏确认`

仓库原状态：`设计状态 = ready`，`执行状态 = done`。这份 WO 只允许修改 `packages/sdk/test/governance/api-report.test.ts`；当前 API 测试文件、API 报告生产脚本、兼容性脚本和 baseline 的工作树范围没有发现混入改动。

### 一句话业务说明

它不是给用户增加功能，而是把“测试结束后的保洁和救援”补完整：即使测试子进程超时、崩溃或输出损坏，也要能找到并清掉自己创建的临时目录，并且不能把清理失败伪装成测试通过。

### 它解决什么问题

API 报告测试会启动子进程，并在临时目录里生成 runner、probe、声明文件和若干 API 临时目录。原来的测试在正常返回时比较容易清理，但如果子进程被 SIGKILL、超时、返回非零、输出格式损坏，父进程可能还不知道子进程创建了哪些目录；另外，清理失败可能被吞掉，导致测试表面成功、机器上却留下垃圾。

这份 WO 还修正了一个测试可信度问题：`transitive-signature` 的 string 和 number 变体不能在同一个子进程里一起跑，否则参数看似生效，实际没有证明两次独立执行真的走了不同的模块图。

### 白话业务逻辑

1. 测试先给每个临时沙箱发一个唯一标记，并建立一个有大小上限的记录本。
2. 子进程每创建一个测试目录或别名，就先把它记下来，再把结果交给 API 测试逻辑。
3. 不管子进程是正常结束、报业务错误、超时、被杀掉，还是输出损坏，父进程都走同一套回收流程。
4. 回收时逐个删除，并用 `lstat=ENOENT` 再确认“确实不存在”；删除失败或无法确认时，清理失败要覆盖原来的成功结果。
5. string 和 number 两种传递性签名分别创建新的沙箱、子进程和模块图，分别核对结果。

所以它保护的是“测试是否可信、失败后环境是否干净”，不是 API 报告的产品业务逻辑本身。

### 代码实现是否合理

#### 合理的部分

- **修改范围很窄。** 只改 API 测试文件，没有改 API 报告生成器、兼容性分类器、baseline、fixture 或公开 Contract。
- **子进程边界更清楚。** runner 使用固定的静态字面量 import，输入输出都有大小限制和固定格式；异常只暴露稳定的测试错误码，不把原始 stack、绝对路径或子进程输出带出来。
- **回收不依赖“成功结果”。** 记录本和唯一 token 让父进程即使拿不到正常 envelope，也能定位自己拥有的目录；正常结果、业务失败、超时、signal、非零退出和格式错误都走统一清理。
- **清理结果有证据。** 每次删除后都再次检查，只有 `ENOENT` 才算真正消失；清理未知会覆盖之前的成功，避免“测试通过但临时目录残留”。
- **变体测试没有偷懒。** `transitive-signature` 的 string/number 两种情况分别在 fresh child 中执行，保留原有 18 个 API 业务 CASE 和 oracle。

#### 需要保留的风险

这份 WO 自身的 API 测试已经通过，但它要求一并保留的包完整性回归没有全绿，因此暂时不能把整个 WO 链条标成无阻塞。这个失败不在本 WO 的修改文件中，且相关生产脚本和包完整性测试相对当前工作树没有 diff；它仍然需要单独修正或确认后，才能解除后继 `WO-ITEM-01-005` 的执行门。

### 当前验证结果

| 检查 | 结果 |
|---|---|
| API focused test | 通过：`18/18` |
| API 测试内 source-conformance | 通过：静态依赖、无动态 import/require 的 AST 断言随测试通过；runner 为 6 个固定 imports |
| API 严格 TypeScript / CLI / baseline / compatibility | 通过；前置验证结果未因本轮文档记录发生变化 |
| API 生产范围洁净度 | 通过：生产脚本、兼容性脚本、baseline 无工作树 diff |
| Architecture preserved gate | 通过：`21/21` |
| Package-integrity preserved gate | 未通过：`21/22`；仅 `PI2-LIFE-001` 失败 |
| Package-integrity 严格 TypeScript | 通过 |

失败的具体表现是：`PI2-LIFE-001` 期待注入的扫描器崩溃被父进程识别为 `SCANNER_CHILD_TRANSPORT_FAILURE`，实际收到的是 `{ ok: false, error: { code: "SCANNER_UNAVAILABLE", causeRef: "input-window", retryable: false } }`。这说明包完整性测试与崩溃/输入窗口边界当前存在真实不一致，但证据不能把它归因给 004-A 的 API 测试修改。

### 本轮结论

004-A 的核心实现是合理的，且它实际要修的测试问题已经被 18/18 API 用例覆盖通过。它没有改变产品 API Report 行为；但是，按 WO 自己的验收要求，保留的包完整性回归仍是 `21/22`，所以当前应记为“本 WO 代码通过、整条验收暂被前置/保留回归阻塞”，不能直接宣告完全 accepted。

### 待一骏确认

1. 是否按“004-A 测试修正本身通过，但 `PI2-LIFE-001` 作为独立回归阻塞保留”记录？
2. 确认后再处理/复核该回归，再进入 `WO-ITEM-01-005`。

---

## WO-ITEM-01-005：发布包完整性检查

### 人工对齐状态

`初审完成，生产实现基本合理；并发/恢复验收存在真实测试阻塞，文档状态与实测不一致，待一骏确认`

仓库文档当前标记为 `设计状态 = ready`、`执行状态 = done`，并声称 `22/22`；但本次实际运行是 `21/22`。另外，前置 `WO-ITEM-01-004-A` 自身的保留回归也尚未完全收口，因此当前不能把 005 视为无条件 accepted。

### 一句话业务说明

它像发布前的“拆包验货”：不相信源码目录或一份描述文件，而是拿用户真正会安装的 `.tgz` 包，确认里面没有错误依赖、未登记代码、密钥或不该发布的文件。

### 它解决什么问题

如果只检查源码，可能漏掉打包阶段混入的文件；如果只相信一个 JSON 配方，配方本身也可能和实际包不一致。005 直接读取真实 npm gzip tarball，在内存中拆解并检查：

- 包内 `package.json` 是否和当前包真相一致；
- 依赖是否是允许的精确版本；
- 是否混入 Adeptify 依赖、未登记 vendor 内容或 secret；
- 是否混入测试、源码、锁文件、UI 内容等不应进入发布包的内容；
- gzip、tar、PAX、路径、重复文件和大小边界是否可信。

检查结果会被后续 RC builder、CI 和发布门禁消费。它不实现 Agent 或 Runtime 能力，但会决定“这个 SDK 包能不能进入后续发布流程”。

### 白话业务逻辑

1. 只接受仓库外真实存在的、不可疑的 `.tgz` 文件，不接受目录、虚拟 bundle 或 fixture 配方代替它。
2. 读取当前 `package.json`、固定依赖策略和 VENDOR 登记表，并确认这些输入在检查期间没有被替换。
3. 严格验证 gzip 只有一个成员，再验证 USTAR/local PAX tar 结构、路径、类型、重复项和终止块。
4. 把包内文件逐个检查，收集四类问题：错误依赖、未登记 vendor、secret、不应发布的内容。
5. 先收集全部问题，再去重、排序、最多保留 200 条，生成稳定且不泄露正文/路径细节的报告。
6. 最后重新读取输入，确认检查过程中输入没有变化；确认通过后才返回报告或写 CLI 输出。

### 代码实现是否合理

#### 生产实现中合理的部分

- **边界单一。** `scripts/check-package-integrity.mjs` 对外只提供 `IntegrityError` 和 `inspectPackage`，不引入 package manager、网络、系统 tar 或解包落盘。
- **信任链清楚。** 真实 tarball、当前 package truth、精确 policy 和 VENDOR ledger 各自有明确 owner，不靠第二份 package/export 真相。
- **失败默认关闭。** 输入、路径、gzip、tar、PAX、JSON、策略、VENDOR 和最终重读失败都归一成固定的 `SCANNER_UNAVAILABLE`，不会把不确定状态当成通过。
- **报告适合下游消费。** 结果是 deterministic、bounded、deep-frozen 的报告；finding 只带 rule、包内相对引用和内容 digest，不携带 secret、正文、绝对路径或原生异常。
- **扫描顺序正确。** 先完整收集，再排序和截断；没有“发现第一条就返回”或“先截断再排序”的明显绕过。
- **测试覆盖面很强。** 22 个场景、真实 gzip/tar/PAX writer、四类 finding、边界矩阵和 13 个 semantic mutant 加 shallow-tar mutant 都已经写入测试；本次失败发生在最后的生命周期场景，而不是普通规则场景。

#### 已真实发生的问题

`PI2-LIFE-001` 的并发验收脚手架有边界冲突：

```text
同一个 scanner sandbox 根目录
├── scanner 记录 root 的 mtime/ctime 作为 input window
└── 并发 runAsync 把 input-1.json、input-2.json…写进这个根目录
```

测试在 `Promise.all` 中同时启动 16 次 `runAsync`，而 `prepareInput` 把输入文件写到同一个 `root` 下。这样并发准备输入本身就会改变 scanner 正在保护的根目录状态，子进程返回 `SCANNER_UNAVAILABLE/input-window` 是符合生产实现保护逻辑的；测试却要求所有 envelope 都是 `ok=true`，因此在 `PI2-LIFE-001` 失败。

这不是“测试太严格”这么简单：它导致并发一致性、四个崩溃锚点、重启和最终清理在当前运行中没有被完整证明。需要把测试输入放到不会改变 scanner root 元数据的位置，或在并发执行前完成所有输入文件准备，再重新跑完整生命周期场景。

### 当前验证结果

| 检查 | 结果 |
|---|---|
| Package-integrity focused test | 未完全通过：`21/22`；`PI2-LIFE-001` 稳定失败 |
| `PI2-LIFE-001` 单独重跑 | 仍失败；并发批次收到 `input-window` unavailable |
| 严格 TypeScript | 通过 |
| 直接 import surface | 通过：只有 `IntegrityError,inspectPackage` |
| 无参数 CLI | 通过：exit `2`，stderr 为 `SCANNER_UNAVAILABLE` |
| Architecture text/JSON | 通过：`ARCHITECTURE_VALID`、`totalFindingCount=0` |
| scoped `git diff --check` | 通过；005 四文件没有工作树 diff |
| `check-docs` | 失败，但输出是全仓既有文档问题，未发现它由 005 四文件引起 |

其余 21 个测试场景均通过，包含真实包解析、四类 finding、策略/VENDOR/package binding、边界、CLI 和 semantic mutant gates；但不能用这些通过项替代生命周期场景的失败。

### 本轮结论

005 的生产 scanner 设计和实现质量整体较高，已经具备作为发布包完整性门禁的主体能力；但当前“已 done/accepted、22/22”的文档结论被真实测试结果推翻。问题集中在测试脚手架把并发输入写进被 scanner 保护的 root，属于必须修正的验收阻塞，不应直接进入后续依赖它的 WO-ITEM-01-006。

### 待一骏确认

1. 是否按“生产 scanner 基本通过，但 `PI2-LIFE-001` 并发测试脚手架存在真实边界错误，005 暂不 accepted”记录？
2. 确认后先修正/复核该测试边界，再继续下一份 WO。

---

## WO-ITEM-01-006：RC 构建与发布暂存

### 人工对齐状态

`初审完成；当前 006 与后续 006-A 的合并实现自身通过，但主链仍受 005 前置回归和全局文档门阻塞`

仓库文档把 006 标为 `done/accepted`。当前工作树中的实现已经包含后续 006-A 对 durable handoff 的扩展，所以本轮测试结果代表的是“006 + 006-A 当前合并态”，不能反过来当成只验证了 006 原始五文件版本。

### 一句话业务说明

它把已经通过编译、API 检查和包完整性检查的代码，做成一个可以交给后续验收流程的真实发布候选包；它负责“准备并验货”，不负责真正发布上线。

### 它解决什么问题

如果后续发布流程重新编译、重新列入口、重新生成 API 报告，前后可能不是同一个候选包；如果只留下一个“看起来成功”的标记，崩溃、篡改或并发竞争后也可能误把半成品当成可发布版本。

006 固定了一条完整链路：

```text
当前仓库和唯一配置
→ 当前入口计划/API 报告
→ 在仓库外临时目录实际编译
→ 生成真实 npm .tgz
→ 对真实 tarball 做包完整性扫描
→ 生成 SBOM、BuildManifest、CleanConsumerRecipe
→ 写入外部 staging
→ 最后才写 VERIFIED
→ 后续 inspector / lease / CAS 再次确认是否允许授权
```

白话说，后续流程拿到的不是“某个 Agent 说做完了”，而是一套能重新打开、重新核对、发现不一致就拒绝的候选包材料。lease/CAS 只表示“谁可以推进授权、旧状态不能被覆盖”，仍然没有执行 npm publish、安装或联网。

### 它和业务开发的关系

它不实现 Agent、Session、Model 或 Host 能力，也不直接改变用户调用 SDK 的业务逻辑。它属于业务开发的发布底座：未来每个真正的功能 WO 交付后，都要靠这条链路确认“交出去的包就是刚刚验收过的那一份”。

因此，如果 006 出问题，影响不是某个业务接口立刻不可用，而是后续功能即使写完，也不能可信地打成 RC、交给 clean consumer 验收或进入发布授权。

### 代码实现是否合理

#### 合理的部分

- **确实处理真实产物。** builder 使用当前安装的 TypeScript 生成声明和 JavaScript，再实际打出 gzip tarball；不是拿 fixture 或源码目录冒充发布包。
- **没有重新维护第二套入口真相。** 它消费现有的 21-entry plan、API report 和 005 的完整性扫描结果，并把它们交叉绑定到同一个候选包。
- **发布前置顺序正确。** 先写 `INCOMPLETE`，逐个写入并复核产物，所有边界检查通过后才出现 `VERIFIED`；失败、取消、超时、崩溃、篡改、租约竞争和 CAS 冲突都默认不可授权。
- **隔离边界清楚。** 产物写在仓库外的 scratch/staging，builder 不修改仓库源码、API baseline、lockfile 或 `node_modules`，也不联网、不安装、不发布。
- **结果可重复。** 同样的入口、编译器和输入锚点会生成 byte-identical tarball 与相关报告；后续 inspector 不是只信 builder 返回的内存对象，而是重新读取外部文件确认。
- **错误信息有收敛。** 对外返回稳定错误码，不把绝对路径、源码正文或原始异常直接泄漏出去。

#### 当前需要明确的边界

- **当前测试已经包含 006-A。** 原始 006 设计使用 `release-crash-v1.json` 和五个成功文件；当前实现和测试使用已存在且已跟踪的 `release-crash-v2.json`，并验证八文件 durable handoff。这是后续 correction 的合并结果，不是“v2 fixture 缺失”；本轮已核实该文件存在。
- **代码量偏大但暂未构成缺陷。** builder、release staging 和行为测试分别约千行，主要原因是把输入窗口、文件身份、崩溃恢复、篡改和 lease/CAS 都写成了可验证边界。主链稳定后可以做职责内的简化和拆分，但不能在当前收口阶段为了变短而削弱这些边界。
- **006 依赖 005 的真实通过。** 006 的 RC2-06 已经能把当前 scanner 接到真实 tarball 上，但 005 当前仍是 `21/22`，`PI2-LIFE-001` 没有收口。因此“006 自己的 focused test 通过”不等于“从 005 到 006 的发布链已经整体 accepted”。

### 当前验证结果

| 检查 | 结果 |
|---|---|
| RC focused test | 通过：`14/14`；当前覆盖的是 `006 + 006-A` 合并态 |
| 严格 TypeScript | 通过：builder、release staging、reproducible-build test |
| API baseline | 通过：candidate 与 baseline digest 完全一致 |
| scoped `git diff --check` | 通过：006 相关实现范围无 whitespace error |
| `check-docs` | 失败：全仓仍有大量既有缺失章节、非法文件名、无效链接等问题，未定位为 006 五个原始实现文件引起 |
| 前置 package-integrity gate | 未收口：`21/22`，`PI2-LIFE-001` 仍失败 |

当前 `14/14` 的关键场景包括真实 tarball、确定性重建、scanner 绑定、半成品不可发布、所有 crash window、artifact tamper、并发 lease、CAS fence、clean-consumer handoff 和错误脱敏。没有发现 006 当前构建/暂存主链的实际功能失败；阻塞来自前置验收和全局文档状态，而不是本轮新增的构建错误。

### 本轮结论

006 的生产实现方向和代码质量整体较高，已经形成了一个真实、可重复、失败默认关闭的 RC 构建与暂存闭环。它对后续业务开发的价值是保证“开发完成的代码能被可信地交付”，不是增加业务能力。

但当前不能把它标成“整条链无阻塞完成”：一方面 005 的生命周期测试仍有真实失败，另一方面 `check-docs` 还没有全仓通过。更准确的记录是：**006 当前实现验证通过，006+006-A 合并态验证通过；等待前置 005 和全局文档门收口后，才能对发布主链做最终 accepted 判断。**

### 下一步

按依赖顺序，下一份人工对齐是 `WO-ITEM-01-006-A`。它不再重新讨论编译器、scanner 或 lease，而是单独确认：RC 成功后，入口计划和 API 报告是否真的被持久化，后面的 clean consumer 能否只拿一个 locator 找到同一份候选包，而不用重新跑上游生产者。

---

## WO-ITEM-01-006-A：RC 的持久化交接与候选包定位

### 人工对齐状态

`初审完成；durable handoff 实现和当前 focused 验证通过，但任务书声称的 docs 全绿不成立，后续 clean consumer 的端到端消费仍属于 WO-ITEM-01-007`

这是一份位于 006 和 007 之间的 correction。它不重新设计编译、包完整性扫描、租约或 CAS，只补齐“RC 做好以后，后续流程如何准确找到它”的交接材料。

### 一句话业务说明

它给 RC 包附上一份不可随意改写的“目录和身份证”：后续验收者拿着外部目录、buildId 和 locator digest，就能找到同一份候选包及其 plan/API 报告，不需要重新跑一遍上游生产流程。

### 它解决什么问题

006 原本已经能生成 tarball、SBOM、BuildManifest、Recipe 和 VERIFIED，但入口计划、API 报告仍主要存在于当次构建的内存结果里。若 007 为了继续验收而重新调用 planner、API producer 或 builder，就可能出现下面的问题：

```text
第一次生成的 RC       → 计划/API 报告 A
后续 clean consumer    → 重新生成计划/API 报告 B
```

即使两份内容看起来一样，也不能证明消费者验收的是刚刚生成的那一份；如果仓库中间发生变化，甚至可能验收了不同候选。006-A 把这条交接关系固定下来：

```text
同一次 RC 构建
→ 持久化 entrypoint-plan.json
→ 持久化 api-surface-report.json
→ 生成 rc-candidate-locator.json
→ VERIFIED/2 绑定这些文件的字节 digest
→ 007 只用 caller 持有的 external root + buildId + locatorRef 读取
```

### 它和业务开发的关系

它仍然不实现 Agent、Session、Model 或 Host 能力，也不新增 `@prologue/sdk` 的公开 API。它解决的是“开发结果如何被后续验收准确接住”的工程问题。

对后续业务开发的影响是：如果这份交接做错，业务代码可能已经编译成功，但 clean consumer 验收的不是同一个候选包；如果交接正确，后续每个业务 WO 都能沿用同一套可追溯的 RC 输入。

### 代码具体做了什么

1. 在外部 staging 中新增两个真实文件：`entrypoint-plan.json` 和 `api-surface-report.json`。
2. 新增 `rc-candidate-locator.json`，只记录固定文件名和 byte digest，不记录仓库绝对路径、scratch root、PID、时间、源码正文或 secret。
3. 将成功 staging 从 5 个文件升级为 8 个文件，并把三个新文件的引用写进 `VERIFIED/2`。
4. 同时保存两类身份：文件本身的 byte digest，以及 plan/API 报告内部的 semantic digest；两者不能混用。
5. builder 在写出 VERIFIED 前复核一次，release inspector 读取后再复核一次，并重新确认当前仓库重建出的候选与外部文件一致。
6. 如果是旧的 schema 1、旧的 5 文件布局、缺文件、混合候选、非规范 JSON、路径被替换或同字节 inode 被替换，都只能判定为不可授权，不能自动升级或继续发布。

### 代码实现是否合理

#### 合理的部分

- **交接对象足够窄。** locator 只是资源索引，不把发布系统、仓库路径或运行环境塞进 artifact，后续消费者只依赖固定相对文件名。
- **身份绑定完整。** plan、API report、manifest、recipe、SBOM、tarball 和 locator 之间既有 semantic digest 关系，也有实际文件 byte digest 关系；只改其中一份，整条链就会失效。
- **持久化时机正确。** 先写 `INCOMPLETE`，逐项写入并做文件句柄、文件身份、父目录组件和字节复核，最后才提交 `VERIFIED/2`；失败不会留下可授权成功态。
- **旧格式处理安全。** 旧 marker 和旧布局不会被原地迁移或覆盖，而是稳定判定为不可授权，避免把两个版本的 staging 混在一起。
- **没有扩大公共 API。** API baseline 保持一致，新增内容只属于 ITEM-01 内部 staging wire。
- **测试不是只检查 JSON 形状。** 当前 14 个 RC 场景实际覆盖了两棵 external root 的字节一致性、10 个 crash point、8 类 tamper、unexpected leaf、同字节 inode 替换、lease/CAS 以及错误脱敏。

#### 需要明确的边界和小问题

- **006-A 自己没有完成 clean consumer 端到端验收。** 它证明了“交接材料真实存在且可重验”；真正让 007 只通过 locator 读取、离线安装、做 21 项 resolution/typecheck 的行为，仍应由 WO-ITEM-01-007 单独证明。这是职责边界，不应把 006-A 的 14/14 误报成 007 已完成。
- **任务书中的 docs 结果与当前事实不一致。** 当前 `node scripts/check-docs.mjs` 仍因全仓大量缺失章节、非法文件名和无效链接退出 1；所以 006-A 的实现测试通过，但不能说它的全部 DoD（尤其 docs gate）都通过。
- **当前历史提交是 006～007 的合并提交。** 006-A 任务书要求 exact 四文件，但现有 `5c8abc8a` 同时包含 006、006-A、007 及其文档/测试，单看该提交无法形成严格的单 WO diff 审计。这是 checkpoint 归属问题，不是 locator 运行逻辑错误；后续 accepted WO 应恢复按 WO 独立 checkpoint 的证据边界。
- **有一个非阻塞的简化候选。** `deriveRcArtifacts` 对 plan/report 连续做两次相同对象的 canonical serialize 再比较，能表达“构造两次”的意图，但两次输入没有经过独立变化，证明力有限；主链稳定后可以在不削弱跨 root byte-identical 测试的前提下简化，当前不应为此改动范围。

### 当前验证结果

| 检查 | 结果 |
|---|---|
| RC focused test | 通过：`14/14`；包含 006-A 的 10 个 crash point、8 个 tamper target 和 8-file layout |
| 严格 TypeScript | 通过：builder、release staging、reproducible-build test |
| API baseline | 通过：candidate 与 baseline digest 完全一致，未新增 public API |
| 006-A fixture | 通过：current `release-crash-v2.json` 存在且被当前测试使用；旧 v1 保留未改 |
| locator / marker wire | 通过：canonical bytes、fixed paths、byte refs 和 cross-binding 均由 focused test 覆盖 |
| `check-docs` | 未通过：全仓既有文档结构问题；任务书写的“docs exit 0”不能按现状确认 |
| 前置 package-integrity gate | 未收口：`21/22`，`PI2-LIFE-001` 仍失败 |

### 本轮结论

006-A 的核心实现是合理的，真实文件交接、digest 绑定、崩溃/篡改拒绝和旧格式隔离都已经通过当前 focused 验证。它把“RC 在哪里、它是不是那一份 RC”从内存约定变成了后续流程可以读取和复核的事实。

更准确的状态是：**006-A 代码级实现通过，006-A focused/strict/API 通过；docs gate 和前置 005 尚未收口，007 的 clean consumer 端到端消费尚未由本 WO证明。**

### 下一步

下一份按依赖顺序是 `WO-ITEM-01-007`：它会实际使用这份 locator，验证 clean consumer 不调用上游 builder/planner/API producer，也不依赖仓库源码或临时目录猜测，而是从这套 8-file handoff 完成离线验收。

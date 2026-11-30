# Slice：原子存储的条件提交与加密体

> **2026-11-29（113-7）：** 本页描述的目录 + 原子改名存储、加密游标与 `verifyNodeStorageContents` 离线取证已被替换为单一 SQLite（WAL）存储引擎、明文 `~id` 游标，离线取证已删除（见 [`slimming-batch-113.md`](./slimming-batch-113.md) `HP-19` / `HP-29` / `PS-09`）。下文保留原文作历史记录。

> 状态：done
> 完成等级：按完成门验收（追加与租约延后；桌面 smoke 未跑）
> 队列位置：第 1 段 ·「[原子存储](../product/requirements/modules/host/storage.md)」
> 落点：`host/`（原生侧 `crates/`）

## Node 离线全库密封认证（C2-SDK-INSPECT）

**2026-10-25 合入主线 #105。** 本轮合并准确主线 `e3712b2351a72824212cb5b84206710063d318fb`，保留以下恢复维护与全库认证合同。增量仅将认证清单中的非法归档名称归为不可认证数据；固定 App kind、metadata 持久化快照、existing-only CAS 和 Memory 授权不变。验收使用 NSV-11、原全库认证/竞态及恢复 inspection/maintenance 公开路径，再跑原完整 `pnpm quality` 与准确 e371 基底棘轮；不改质量门或消费 App/vendor。下文各轮已有证据保持其原提交范围。

**2026-10-25 与 Memory 恢复维护的合并边界。** `f1753ec8` 的单次全库认证与 Memory 恢复读取/维护同时保留。普通 NodeStorageReader 仍没有关闭或枚举生命周期；离线恢复在 Host 内注入 existing-only 读取边界，独占既有 key、严格封套、目录及自有 claim 判断，关闭只作用于这个离线对象。普通/离线共用分页、投影、解密缓冲清零及同一个 NodeStorage CAS 写入算法，不复制存储实现。全库认证继续独立持有冻结清单、原 keyRoot 和最终 inode/current 检查，不能拿它替代 Memory 的管理授权。

两类用途的封套形状共用 Host 校验，但恢复读取额外拒绝带密文的墓碑；全库认证仍认证合法 retained-cipher tombstone。恢复 reader 仅按主人读取请求检查既有文件；maintenance 可放行本实例取得的 claim，其余 claim 仍拒绝，不采用全库只读清单阻止它自己的明确写入。打开/关闭都不 mkdir、不 mint/chmod key、不清旧 claim；新增读取边界复用现严格描述符工具。无新公开协议、配置、锁、状态库或后台恢复。合并验收保留两组公开消费者、普通存储/分页/跨进程 CAS，以及全部 recovery inspection/maintenance 直接影响面；最终质量与 App repin 由统筹完成。

维护每次 I/O 仍固定并复核当次目录身份；跨维护命令只固定 root 的 inode/设备/模式，不把明确创建 records 目录导致的 nlink 变化当成换根。全库零写认证的原完整目录检查不放宽。真实既有 key/空 records 的首次显式 App commit 验证此差异，不能用只读认证的冻结目录状态阻断自己的合法写入。

f175 合并的局部验证：Node 24.14.0 / pnpm 11.9.0，两个主线公开消费者 NSV-01–10、原恢复入口、普通存储/分页/跨进程 CAS/metadata 与结构/公开面共 14 文件 159 项通过。随后补充首次显式建 records 的红例，修正维护跨命令 root nlink 判断后，4 个直接恢复文件 83 项通过（含 App storage 26 项、同内容换根拒绝）；其余文件代码路径未改，最终各文件有效结果合计 161 项，不称同一批首次全绿。类型、FIFO build、生成双方并集 API、父 `3c08f9d2` 棘轮与 370 活文档链接通过。曾尝试磁盘满 suite，但 hdiutil attach 在沙箱报设备未配置，2 项未执行，原失败日志保留，不放宽断言。未运行本合并产物的全量 quality、干净安装、真实 Home、付费模型、浏览器或消费 App 全旅程；最终独审、质量及 repin 由统筹接续。

2026-10-25 #104 事后 FIRST 建议 1：从实际 main `f1753ec8fa2cbca45667e60e101b93702acc6640` 单独修复归档名称的错误归属。构造 inspection 清单时，不安全 kind/id 来自已存磁盘内容，属于不可认证数据，应返回 `STORAGE_RECONCILE_REQUIRED`；普通调用方传非法参数仍沿 `STORAGE_KEY_INVALID`。仅在该构造路径的片段校验处归一化 `STORAGE_KEY_INVALID`，其余错误继续原路径，不宽泛吞掉 PrologueError，检查期间变化仍是 `STORAGE_CONFLICT`，key/root 分类不变。沿用本 Host 合同、公开 Node 入口和零写/脱敏/恢复约束；没有新增配置或平台，双读优化与 Windows 支持不在此题，bridge/过渡包和 Molis vendor 完全不动。

NSV-11 验收：在临时真实归档中分别把合法 kind 目录、合法 id 文件改成不安全名称，公开认证明确拒绝 RECONCILE，两根含原 key 的内容/模式/身份均零额外写，错误不泄露路径或正文；名称修复后可正常认证。普通 get/list 的非法参数仍拒绝 KEY_INVALID，缺原根/坏 key 仍保持原分类。新负例先在与 main 完整树相同的已建 #104 公共 Node 入口证明旧错误码，再在新头通过；原竞态消费者证明 CONFLICT 未被改写。仅为这项差异做共享槽 build、类型/API/ratchet及定向公开 Node 验证，保留现有 #104 有效范围，不重 full、打包或改旧限时。

2026-10-25 首评后续：#103 已以实际合并提交 `dcaa982ad1d6cb1210e603205be3430dd8c615ec` 进入 main，完整树与已审 `513237d2` 一致。以下五组维护另起窄分支，目标是上游功能可用及可审源码；不替代 Molis 的兼容、vendor 和恢复验收。沿用本合同，不改公开 API、Memory 或普通 Host 的加密游标/cost。

认证专用 reader 独立持有 keyRoot、关闭状态与枚举清单，普通 NodeStorage 不再继承这些字段或方法。开始时固定全部 kind 和每种记录的名称；私有分页只消费该清单，不存在的续页位置、枚举后消失的记录及最终目录清单变化均返回 `STORAGE_CONFLICT`。记录及 key 用 `O_NOFOLLOW` 打开、fstat 比对原 inode，并由描述符读取；读后复核文件身份及父目录，替换不被当成认证成功。不加锁、后台协议或读取兼容。现有非法格式/链接拒绝及错误脱敏保留，当前性仍是 `EFFECT_NOT_AUTHORIZED`。清理 inspection-only 死分支、空行和未合入候选的注释引用。

增量验收：NSV-07 固定跨页清单并拒绝插入、删除和 kind 变化；NSV-08 普通 JS 存储对象没有检查生命周期/枚举入口，检查后正常读写不受影响；NSV-09 list 到 readSecure 间记录消失返回冲突；NSV-10 在 lstat/open/read 间真实替换记录或 key 的 inode/链接均拒绝，描述符关闭，两根除测试显式外部变更外零写。用公开 Node 入口和真实磁盘确定性交错先证明旧实现失败，再验证修复；仅跑新增及必要原存储定向回归、类型/build/API/ratchet，不重复整个 SDK 或模型消费者。包准备与 Molis 采用由原 C2 writer 串行负责。

本次增量验证：旧 #103 受控包上的校正路径负控为 16 个结果（含父项）失败，无 skip/cancel；四种清单变化误成功、普通对象暴露关闭方法、消失记录错误分类和同字节 inode/key 替换误成功均被实际捕获。一条旧 record-after-open 没经过显式 open hook，单列为未触发，不能算完成该交错。更早一轮因 macOS `/tmp` 与 `/private/tmp` 匹配未命中，只保留为测试修正记录。新版公开 Node 消费者经包装测试通过；新增交错逐项断言目标被实际修改、拒绝码、无泄密、描述符关闭、持有读取缓冲区清零及除注入之外两根零写。最终定向 8 文件 58 项全部通过（两个消费者包装、普通存储、分页、并发、存储合同、活树和公开面），无测试被放宽。最终类型、公共 FIFO build、API 零差异、ratchet（dcaa 基底）、370 活文档链接与 4 质量门自测通过；第一次 build 的 unused import 失败保留，删除该 import 后重建通过。没有新包、全量、模型或 Molis 消费验证；前轮 95/23 的证据仍保持原范围。

前序来源：原 `42ccc75ae85b138f73e65f81b789ffecdbb05ce3`（父 `2c7feba5a6ea85e81e4a263671fb5e68f536d86a`）的本地候选，文档头 `a0e8a76e70bfc49103b3a0abdb1400181f504725`，随后经 #103 在准确主线合入。旧候选及重基验证保持下文原范围；Molis #1267 的早期本地包消费不能算实际 main 包已采用。当前 main 包的兼容与 Molis vendor、完整快照/恢复和用户验收仍由各自原 owner 接续。五组维护只完成上游窄修复、定向验证与独立审验，不引入 SDK #102 的 Memory inspection/maintenance。[accepted WO](https://github.com/molis-ai/molis-work/blob/coordination/handoff-2026-10-14/coordination/2026-10-14/CODEX-TASKS.md#c2-sdk-inspect)。

消费 App 已持离线独占 owner 窗口，从可信 Home/registry 映射提供两个绝对位置：归档的 `storageRoot` 必须是现存安全目录；原 Home 的 `keyRoot` 可在归档没有任何密封记录时缺失，已有的错误类型和链接仍拒绝，快照时两根可以相同。公开 `@prologue/sdk/node` 提供 `verifyNodeStorageContents({ storageRoot, keyRoot, assertCurrent, signal? }): Promise<void>`，单次认证归档内所有现行 kind/页的密封正文，完成后不交付正文、key、路径或存储句柄。首次遇到实际密封记录时必须有原 keyRoot 与原 key；合法没有密封记录时不要求两者存在，也不证明 key 或缺失目录的身份。检查点归原主人，不在本操作解析或恢复。

调用链是公开 Node 入口 → Host 的单次只读操作 → 独立 NodeStorageInspection → 严格描述符读取/格式校验与共享 AES-GCM。普通 NodeStorage 继承仅供普通读写的 NodeStorageReader，保留现行读写、CAS、初始化、ENOENT 区分，以及 `399c5728` 已采用的加密游标、root/kind 绑定与实际 cost。认证仍按实际密封记录懒读原 key；其私有分页位置只在单次认证内使用，不对外成为 Host 游标，也不为 metadata 分页创建 key。参考旧候选的 existing-only 路径/封套检查，不引入 SDK #102 的 Memory inspection/maintenance 或领域权限。合法空正文、保留密文的墓碑均认证，非空字段不会被假当成空态。

硬边界是零写、原 AEAD、全枚举、错误脱敏、取消/当前性失效拒绝交付；不能配掉。不 mkdir、mint/chmod key、清 claims、创建 leases 或启动 Host/Runtime/队列/模型/恢复。不返回泛权限端口，不替换 Memory 的领域许可。Node 是已有 Host 实现；本次不增加槽或平台。App 配两个可信根与同步 `assertCurrent`，可传取消信号；人选择归档和处理错误的 UI 属 App。未接线的平台不可借用本入口宣称已认证。

`assertCurrent` 必须同步、失效时抛出；异步回调明确拒绝。每个异步间隔后及最后成功交付前重新检查它与 signal，分页之间让出事件循环。取消是 `CANCELLED`，当前性拒绝是 `EFFECT_NOT_AUTHORIZED`，缺根是 `STORAGE_UNAVAILABLE`，坏封套/目录/残留 claim 或归档里的非法 kind/id 名称是 `STORAGE_RECONCILE_REQUIRED`；普通调用方非法键仍沿原 Host 返回 `STORAGE_KEY_INVALID`，密钥/认证失败是 `STORAGE_ENCRYPTION_UNAVAILABLE`。不带原异常、正文或绝对路径；finally 清理本操作持有的 key 和短暂明文，不保留活句柄。

允许修改 Host Node reader/单次操作、`src/node.ts`、公开 API 快照、原 Host README/本 slice、公开 Node 定向测试和干净包消费者。本轮已授权普通提交、推送独立 feature 分支和创建上游 PR；不修改原 SDK #102，不合入或发布，不修改 Memory、App lifecycle/journal/publisher 或 Molis vendor，不接触真实 Home/凭据或调用模型。

验收：

- NSV-01：公开入口真实磁盘正确 key，多个 owner kind、1002 条跨页、合法空正文与保留密文的墓碑；缺 leases 仍成功，返回 undefined。
- NSV-02：缺/短/另一合法 32-byte key、坏 tag 和坏封套/路径/claim 拒绝；原目录、内容、模式、key、claims 均不变。
- NSV-03：没有 records、仅 checkpoint、1002 条 metadata/普通墓碑而无 key 成功，不创建任何目录或 key；无密封时不读取无关 key。
- NSV-03 的 R-DEC-1 补充：metadata-only 归档完整、原 keyRoot 整个目录已丢失时仍成功，保持缺失且不补目录；绝对位置、已有错误类型/链接、取消和当前性约束仍生效。只有后页密文、空密封正文、保留密文墓碑或另一 kind 密文的归档，在同样缺原 keyRoot 时均拒绝，两根零写。该例来自 C2 的真实公开 restore 预检；Root 已裁定纳入同一窄操作，普通 Host 不变。
- NSV-04：live 坏而归档好通过，live 好而归档坏拒绝；使用原 Home key、归档不含 key，禁止悄悄扫 live 或复制 key。
- NSV-05：开始前/处理中取消、当前性失效及误传异步 callback 拒绝，错误不泄密；成功和失败后普通公开 Node 读写仍按原语义工作。
- NSV-06：类型、build、API、结构/ratchet、原存储和相关公开 Node 定向回归、干净包真实消费者通过。重基额外核普通存储现行游标/cost 与 ENOENT 行为；固定上游分支/PR/commit 和受控包的构建步骤，列明相对旧 `2c7feba` 的主线消费变化。旧证据保持原范围，新基底的新增量另核；上游严格首评、合入和 Molis 消费验证另行接续。

验证命令：`pnpm exec tsc -p tsconfig.typecheck.json --noEmit`；在机器 build 槽内 `pnpm build`；`node scripts/public-api.mjs`、`node scripts/quality-ratchet.mjs`、`node scripts/check-doc-links.mjs`；`pnpm exec vitest run packages/sdk/test/node-storage-verification.live.test.ts packages/sdk/test/host-storage.live.test.ts packages/sdk/test/host-storage.test.ts packages/sdk/test/host-storage-concurrency.live.test.ts packages/sdk/test/live-tree.test.ts packages/sdk/test/public-surface.test.ts packages/sdk/test/host-contract-shared.test.ts packages/sdk/test/host-call-sites.test.ts`；候选包在独立临时消费者安装后复跑同一真实公开 Node 合同。无浏览器或付费模型。

2026-10-24 本地记录：NSV-01–05 的公开 Node 真实磁盘消费者 17 个结果（含父项）通过，受控 tgz 在空目录实际安装后同一消费者 17 个结果（含父项）通过，无 skip；Vitest 的单文件包装通过。NSV-06 的类型、build、API、ratchet、368 份活文档链接与 4 项质量门自测通过；原存储、并发、AppData、Host 合同/调用点、结构及包消费者 8 文件 87 项首过，公开面首次仅因预期新增导出而快照不符（其余 3 项通过），有意更新两个公开快照后该文件 4 项通过。这不是一次全量批次，未运行整个 Memory/SDK quality 或标准 loopback 模型消费者，也没有任何模型调用。原 C2 的 21 含父项 4 PASS/17 FAIL 日志保留；它的 App 接线和重跑由 C2 owner 在独立审验后进行。

独立 REVIEW 对固定代码提交 `42ccc75ae85b138f73e65f81b789ffecdbb05ce3` 的合同、全部生产差异及实际源码/包证据复查通过，未发现必须返修项；独立 TEST 将准确 tgz 装入其新临时消费者，公开磁盘合同 17 个结果（含父项）全部通过，另补硬链接 key、fulfilled async fence 的拒绝、后续正常认证和两根零写探针通过，fetch 计数为 0。双方没有重跑 build/full/模型。此后只更正本节错误码与审验文字，代码、包和既有证据不变；没有代替消费 App 的采用与原回归验收。

### 上游重基验证

本轮固定基底 `6523abb47d25bd45d22dc47db1d3a679bf9327d5`，仅移植旧窄能力并保留主线普通存储的加密游标、root/kind 绑定、cost 与 ENOENT 区分。针对 Root 确认的 R-DEC-1，新增 metadata-only 丢失原 keyRoot 的公开磁盘用例先在未修的已构建实现稳定失败（STORAGE_UNAVAILABLE），再将目录可用性延至实际密封正文认证；既有错误类型/链接拒绝保留。第一次增量回归还抓住缺根错误被解密 catch 改写的问题，已把只读认证的目录前置检查放到该 catch 之前，原错误码与普通 Host 行为保持，未放宽断言。

类型、公共 build 槽内的最终构建、公开 API、ratchet（准确 merge-base 6523abb）、370 份活文档链接和四项门禁自测通过。API 差异仅 `./node` 新增原已约定的函数与 options 类型。定向首批十文件中九文件 94 项通过、认证包装因上述错误分类失败；修后重跑认证包装、普通存储与主线分页三文件 16 项均过。其余七文件有效结果保留，最终十个不同文件 95 项有有效通过记录，不称同一批首次全绿。认证包装实际运行公开 Node 消费者；最终受控 tgz 在空目录离线安装后的同一真实磁盘合同另得 23 个结果（含父项）全部通过，零 skip/cancel/fail，网络调用计数为零。没有重新执行整个 Memory/SDK quality、标准模型消费者、Cargo/native、浏览器或 Molis 全量。

相对原消费基线 2c7feba，当前主线已包含 #61–#101 的多项变更：普通 Host 分页，Memory 的分类/召回/提炼/采用/授权与清除，以及 Session 输入回执、归档读取和恢复边界等。根入口另有 107 个新增与四个移除名字（ExtractionInbox、MemoryCandidate、createCandidateBox、createExtractionInbox），Node/Tauri/testing 旧入口名字未变；Runtime、Session、InputReceipt、ModelEvent、StorageListPage 等可达声明也有变化。文件限定的声明图变化包含内部移动，不能直接当成公共接口删除清单。`package.json` 未变不代表新包等同旧包。Molis 只能在上游实际合入、按准确主线提交重建并由指定消费 writer 验证兼容性后串行替换；本 PR 不修改 vendor，也不把上游新 Memory 能力算成 Molis #1101 已采用。

## 用户结果

领域可以按条件提交本机记录：带对版本才写得进去，冲突就失败，不做谁后写谁赢。敏感正文加密存放，加密做不到就失败而不是退成明文。App 拿不到数据库路径，只拿 `kind` + `id`。磁盘满有稳定错误，且已提交的记录不被写坏。

## 当前问题与证据

现役**完全没有落盘**。握手报的能力表里 `storage: "absent"`（这一点是诚实的），但后面所有需要跨重启的功能都压在这一项上：幂等键（第 2 段）、检查点（第 10 段）、AppData（第 12 段）、任务图与长会话（第 13、15 段）。

## 调用链与 owner

```text
领域 → Host.storage.commit({ kind, id, expectedVersion, metadata, secureBody? })
→ 校验 kind/id（拒空字节、分隔符、`..`）
→ 读当前版本
→ 版本不符 → STORAGE_CONFLICT（不覆盖）
→ 有 secureBody 就先加密；加密不可用 → 失败，不落明文
→ 写临时文件 → fsync → 原子改名
→ 回执带新版本
```

- **Host 写**落盘真值、加密和版本。领域只拿 `kind` + `id` + 版本号。
- 记录里**什么算一条业务数据**归各自模块（AppData、检查点、任务图），本块只提供原语。
- 事件账的序号、游标、订阅归 `session/`，不在这里。

## 包含

- `kind` + `id` 寻址；**App 永远拿不到路径**。`kind`/`id` 只允许安全字符集，拒空字节、路径分隔符和 `..`。
- `get` / `list`（稳定分页）/ `commit`（CAS，`expectedVersion: 0` 表示「必须还不存在」）/ `remove`（先墓碑）/ `purge`（物理清除，显式调用）。
- 加密体：`secureBody` 用 AES-256-GCM 加密落盘。密钥由 Host 保管（桌面走钥匙串，Node 走仅本人可读的密钥文件）。**加密不可用就失败，不降级明文。**
- 原子性：临时文件 + `fsync` + 原子改名。写一半不会让已提交记录变坏。
- 磁盘满 / 配额：`STORAGE_QUOTA_EXCEEDED` 稳定错误。
- 批量：要么全成要么全不成。
- 握手能力表里 `storage` 从 `absent` 改成 `present`。

## 不包含

- **追加与租约**（分册状态机第 5 步）→ 见下方前提。
- 数据库引擎。用「目录 + 原子改名」就满足全部完成门；`App 拿不到 SQL` 是「不暴露」，不是「必须用 SQL」。真需要查询能力时再选引擎，不为流程先上 SQLite。
- Windows 路径规则（分册第 7 步明写「以后再加」）。
- AppData 的集合语义、检查点的快照语义 → 各自队列项。

## 前提

1. **追加与租约没有必须档消费者。** 分册第 5 步说它「给 Session 事件账用」，而 Session 持久化在第 13 段；租约的另一个用处是握手的多窗口锁，那是 `应有` 档。现在做就是造无人调用的原语。**第 13 段「导出与导入 / 分支」真的需要事件账落盘时补上，届时这一项退回 `[~]`。**
2. **桌面证据另记（见 `requirement-order` 文末「桌面证据」）。** 凭证的钥匙串往返已补；剩下的是「在真的桌面 App 里跑一遍」。原文： 桌面 Host 的密钥来自钥匙串，与 Node 的密钥文件是两条路径。Rust 侧实现同一合同，但钥匙串那一支要桌面环境才能真验。

## 行为

- **正常**：带对版本提交成功，版本递增；加密体能按 Host 密钥读回；重启后仍读得到。
- **失败**：版本不符 → `STORAGE_CONFLICT`，磁盘上还是旧内容；`kind`/`id` 不合法 → `STORAGE_KEY_INVALID`；加密不可用 → `STORAGE_ENCRYPTION_UNAVAILABLE`（**不写明文**）；磁盘满 → `STORAGE_QUOTA_EXCEEDED`。
- **取消**：批量中途失败则整批不生效。
- **恢复**：写入结果不确定时报 `STORAGE_RECONCILE_REQUIRED`，不自动重写。

## 允许修改路径

`packages/sdk/src/{kernel,host,composition,testing}/`、`packages/sdk/test/`、`crates/prologue-host-contract/`、`crates/prologue-host-tauri/`、`docs/slices/`。

## 事后：桌面上寻址片段的字符集曾经和 JS 不一致

`kind` 与 `id` 的安全片段规则**两边各写了一份**：JS 在 `host/core/storage-contract.ts`
（`SAFE_SEGMENT`），Rust 在 `storage.rs`（`safe_segment`）。两份的标点集合曾经不一样——
**JS 收 `~`，Rust 不收**。

`~` 不是可选的：它是保留的应用身份分隔符，`runtime/core/scope.ts` 会把每一个 kind 拼成
`<appId>~<kind>` 再交给 Host。所以在桌面上**每一次存储调用都被判成非法片段**，Runtime
起不来，窗口只剩一屏「RUNTIME DID NOT START」。

**当时所有信号都是绿的**：`cargo build` 通过（两份代码分开编译）、`tsc` 通过、613 条 JS 测试
通过（JS 那侧跑的是 Node Host，用的是 JS 那份规则）、Rust 的 storage 测试通过（它们用的
kind 里没有 `~`）。这类分岔只有在**真实 webview 进程**里点开应用才会暴露。

修法和防线：
- Rust 的字符集补上 `~`，并在注释里写明它必须和 JS 那份一模一样、以及为什么。
- Rust 加一条 `accepts_the_owner_scoped_kind_that_the_runtime_composes`：真实形状
  `notes.desktop~session` 存得进、读得回；`~leading` 仍然拒（首字符必须是字母或数字）。
- `tauri-contract.test.ts` 加一条**机械对账**：把两边的标点集合解析出来直接比。
  这条自己也验过——把 Rust 那边的 `~` 去掉，它就报不一致。

这是第三次 JS↔Rust 分岔（前两次：12 条命令没在 `build.rs` 里登记、回应字段解码器硬要而
Rust 没有）。三次都是「两边分开编译，谁也看不见谁」，所以防线一律做成机械对账，不靠人记得。

## 验证

```bash
pnpm exec tsc -p tsconfig.typecheck.json --noEmit && pnpm exec vitest run packages/sdk/test && cd crates && cargo check
```

真实证据（Node Host，真实磁盘）：真的写到临时目录并读回；**换一个 Host 实例指向同一目录仍能读到**（跨重启）；加密体在磁盘上是密文而非明文；带错版本提交失败且磁盘内容没变；`kind`/`id` 带空字节或 `..` 被拒；App 拿到的回执里没有任何路径。

## 完成情况

已跑：`tsc`（0 error）、`vitest run packages/sdk/test`（92 passed）、`cargo check`（通过，无警告）。

真实证据（`host-storage.live.test.ts`，真实磁盘 + 真实 AES-256-GCM + 真实跨实例）：

- **加密体在磁盘上是密文。** 把整棵存储目录的字节拼起来搜那串明文——搜不到；用 Host 密钥读回来一模一样。
- **跨重启成立。** 换一个 `createNodeHost` 实例指向同一目录（等价于新进程，不共享任何内存状态），记录、版本和**加密体**都还能读回。
- **冲突不覆盖。** 带错版本提交失败，磁盘上仍是旧内容，且不留临时文件。
- **被改过的密文不认证。** 直接在磁盘上翻转密文一个字节，读回来报 `STORAGE_ENCRYPTION_UNAVAILABLE`，不返回半截数据。
- **回执里没有任何路径。** 序列化后既不含存储根，也不含任何 `/`。
- **寻址片段不是路径。** `..`、`a/b`、带空字节的 id 全被拒，且磁盘上连 `records` 目录都没建出来。

状态机单测 18 项（`host-storage.test.ts`）：片段校验 8 种拒绝、`expectedVersion: 0` 表示必须不存在、两个写者只有带对版本的成功、批量要么全成要么全不成、先墓碑后清除且没墓碑不许清除、分页按 id 稳定且游标能续读。

Rust 侧实现同一套语义（`crates/prologue-host-tauri/src/storage.rs`，钥匙串密钥 + AES-256-GCM + 临时文件原子改名），**桌面 smoke 未跑**——钥匙串那一支要桌面环境才能真验。

### 顺带

握手能力表里 `storage` 从 `absent` 改成 `present`（两侧都改）。既有那条断言 `storage: "absent"` 的 live 测试因此变红——正说明能力表是跟着实现走的，不是写死的；已改成断言「有的报 present、没有的报 absent」。

`TauriStorage.commitBatch` 在原生侧还没有批量命令时**明确不支持多条**，而不是逐条提交假装原子。

# runtime

范围查询后继：普通观察list可请求Host候选地址前缀分页；ScopedStorage仍绑定App kind并校验输入，Registry仍逐条核exact scope/header/地址与正文。不支持时沿原全量筛选；scan/scanValidated、管理分页与恢复不变。前缀不是权限，也不出具范围外健康证明；无新App/用户选项，见[范围与解码合同](../../../../docs/slices/memory-strategy.md#范围查询与观察内解码复用2026-11-06用户批准本地后继)。

> 层：内核层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/kernel/runtime/`](../../../../docs/product/requirements/kernel/runtime.md)
> 进入队列：第 2 段

## 唯一职责

Runtime 自己的事实：状态、能力表、应用身份与幂等键。回答「这个 Runtime 能干什么」。

幂等键先由 Host CAS 占用，再执行回调，最后保存完成结果；值已经现成、中间没有事要做的（`agent-start` 的开跑解析）用 `recordIdempotent` 一笔写成「完成」，不先占位：同键并发只进一笔（条件写），输的一方重读后回放或报冲突，写坏了什么都不留、不会卡在 `pending`（任务板重构 T6）。回调抛错时键自动放开（抛的是 `outcomeUnknown(...)` 或 SDK 自己的 `*_RECONCILE_REQUIRED` 时不放）；占用但没有完成结果（结果没存上、进程崩在中途、回调报了需对账）时明确需对账，不自动重放，App 确认后用 `releaseIdempotent` 放开——每个能锁住的状态都有出口。本 Runtime 里还在跑的键放不开；别的进程里还在不在跑由 App 判断。`agent-start` 是 SDK 自己的命令账，App 经公开入口不能写，也不能抹掉已完成的解析；卡在 `pending` 或读不出时可以放开（那是它唯一的出口）。命令/键用无歧义地址保存身份，对不上就需对账。见 [身份合同](../../../../docs/product/requirements/kernel/runtime/identity.md)。

Registry 的 `put` 遇到清除留下的墓碑时默认拒写（迟到的写不能把删掉的东西写回来）；点名墓碑那一版（`expectedAt` = `identity()` 读到的 `at`）就按原身份重建。只许新建的写（`expectedAt: 0`）照旧被墓碑挡住。

## 不拥有

不做装配接线（那是 `composition/`），不 import 任何 adapter 或 plugin。

Registry 的有界 `scan` 按已知 scope 返回行，无法归属的索引不对普通读者披露；它不是删除完整性证明。`scanValidated` 是另一个可明确识别的窄能力：沿相同页上限和 opaque cursor，在过滤 scope 前用现有身份解码校验每条索引及存储键对应关系，并要求 scope 属于现有 RegistryScope（global 或 session/project/owner 的非空 id）；读取目标当前版本时也复核索引。无法归属、损坏或不能证明正文已清的墓碑报 `STORAGE_RECONCILE_REQUIRED`，不返回原始身份或正文。合法 foreign 只检查索引、不解密；正常目标仍走原 canonical 读取与领域 decoder。它不提供跨页快照或删除授权。普通 scan/list、离线 scanIdentities 和采用合同保持不变；需要完整性判断的主人必须显式要求这个能力，不能把旧 scan 当成等价替代。

点号连接的既存键可被合法名称重新分割。若 header 声称 foreign，但物理键也以请求 scope 加分隔符开头，scanValidated 报归属歧义需对账；即便 header 来自合法前缀重叠 owner，也不能在不读 foreign 正文的条件下证明归属。它不猜 owner、不限制原合法名称；不歧义的 foreign 才能直接跳过。

## 可配与可换

原命令查询只读同一幂等账，明确区分未提交、结果未知与完成；未知结果不重放不可配置。无新槽或阈值；App 定请求身份和结果格式。见[可信子输入合同](../../../../docs/slices/subagent-user-input.md)。

- **槽（可换执行逻辑）：** 槽的**闭集与状态**归本模块；实现归各自模块。
- **可配（`config.<模块>`）：** `defaults`、`slots` 声明。
- **不可配（硬边界）：** `HARD_BOUNDARIES`（副作用链、等人、Host 强制、单一写主人）不是槽，拿它当槽名装配当场失败。Host 由 `createRuntime({ host })` 注入，不在 `SLOT_NAMES` 里。

判据见 [AGENTS.md §3.7](../../../../AGENTS.md)。**换一个场景这个数会不会变？会变就该配。**

## 落点

`core/` 内部实现与状态，`api/` 本模块对外入口与类型，`plugin/` 真实适配器。**只建真的有内容的那几个**，不为对称留空目录。

**已开工。** 现役文件按真实职责落在下面的落点里。

## 旧实现做过什么（行为参考）

下面是 旧 `composition` 的能力侧 旧实现提炼出来的机制。**这是行为参考，不是本模块的规格，也不是待办清单。** 现役该有什么只看需求分册的完成门；这一节用来开工时知道该去 `Archive/` 看什么、当年踩过哪些坑。

- **这台引擎开了哪些模块。** capability presets（`model_only` / `finite_ai_workflow` / `local_agent`）加 enable/disable。每个模块相对 Host 能力是 ready、disabled 还是 unavailable（缺实现或缺 Host 能力）。
- **capability-truth 是一张对账收据。** 计划、模块登记、Host manifest 各自的摘要，以及真正生效的模块。
- **生命周期。** runtime-lifecycle：starting → ready → stopping → stopped / failed。失败就 starting → failed，不假装 ready。

功能定义只在需求分册里。本文件不复述功能清单，也不记进度。

关闭先执行既有 Run/Pending 结算，再封闭作用域存储的新写派出。旧句柄不能在关闭后新增提交；已交给 Host 的 I/O 不能撤回，也不因一个挂起的 Host 调用无限拖住 shutdown。

Memory 的 exact-Session 发现复用既有 scanIdentities；它不是公开全局记录导出。实际删除的 cleared 证明复用 RegistryReader 的严格 inspectIdentity，并由原 RegistryStore 暴露同一内部窄能力。Host 协议和旧 scoped scan/get/identity 行为不变。

scanIdentities 的内部返回值携带本次有界页的 verify：在最终授权等待后按同一输入范围重读 metadata，比较全部记录身份、版本、header 及续页有无，覆盖 cleared/损坏/空页。opaque cursor 密文不参与等值比较；不读 secure body，不返原始页，不承诺跨记录或跨页原子性，也不自动循环重试。变化报 STORAGE_CONFLICT；新 Memory 两个扫描入口使用此能力后再同步检查当前授权与取消。

每次列表在 ScopedStorage 核对 App，再由 Registry 核对归属与版本。每次独立查询都要取已认证的正文，完成后清零。仅在同一次观察内刷新未变化的行时可复用该次解码的值。

Registry 先校验本页 header/地址与 scope，仅将未复用的合法目标身份交给观察的可选同步 `readSecureMany`；foreign 不解密。ScopedStorage 保留 App 地址校验并仅透传 Host 实际具备的批读能力；缺能力仍逐项走原 readSecure。批读成功后所有正文在同一 finally 清零，包括后项 JSON 解码失败的未消费字节。无等待、外部回调或跨观察复用，不缓存授权；原完整字节 refresh 和正文成本保持。硬边界不可配、Host 可换、无新增 App/用户选项，见[同步批次合同](../../../../docs/slices/memory-strategy.md#同步读取批次安全合同2026-11-06用户批准本地实现)。

### 写入前最后一次检查

Registry 的领域检查和取消信号跨过 App 的异步 `storageGuard.beforeWrite`。ScopedStorage 先执行 App 返回的同步检查，再复核领域授权和取消。单条仍通知 `commit`，批量仍是 `commitBatch`。有 `commitGuarded` 的 Host 在其接收点复核；其余在向 Host 派发前复核。墓碑和物理清除在各自派发前分别复核。已派给 Host 的操作以回执或对账为准。Session 显式要求 Host 接收时检查的调用仍要求 `commitGuarded`，不允许静默降级。没有新增配置或授权来源。

### 会话交接

批写前由已有 registry 编码口核对当前行、形状与版本，再将各主人准备的写入交给同一 ScopedStorage 批次。无另一个持久化或回放机制。 归属与原子性不可配置，Host 仍可替换，App 选择是否移交任务格，用户交接和删除的决定归 App。

Runtime 的底层作用域存储只交给内核模块。消费方用 `collections` 处理应用记录，按应用身份和集合类别双重隔离。Host 作者仍按 HostStorage 协议实现存储。`storageGuard` 能继续收紧写入，无法授权跨应用或写内部类别。

storageGuard.onWriteStart 返回的清理函数只观察结束，不能改变授权和 Host 写入结果。失败在运行时审计中记 storage-guard-cleanup-failed，不传播回调内容。

关闭时同步中止有限推理，等待其收尾与队列启动结算。模型已回复但尚未发布到资源的结果不能越过关闭。已交 Host 的副作用仍按原回执或对账结算。

清除预览调用 scanIdentities 的 inspect 时，由 Registry 在检查返回后复读同一页元数据。调用方不能跳过最后一次冲突检查，也无需保管跨调用校验函数。仅观察身份且逐行按修订号提交的调用方继续单次读取。

RegistryStore 以作用域和原 id 为唯一行地址。非全局地址以作用域的 36 进制长度区分含点的边界。Host 的 at 和 expectedAt 管并发，领域版本留在各自正文。见[登记表合同](../../../../docs/product/requirements/kernel/runtime/registry-store.md)。

内部结果幂等口与 recordIdempotent 共享成功结果的条件写与冲突处理。需要私密结果时使用领域自己的加密存储类别，只按地址点读，解码后清零。公开命令无法读写领域账。

命令、键和输入指纹在入口按值接收，回调运行中改动外部对象不会改写结果归属。账本按完整地址判断是否需要定长寻址，地址不代表授权。放开同一键时会在异步读取后复核仍在运行的回调并以读到的版本清除。

# runtime

## Registry 观察复用草案

已审进入实现的 RegistryStore.readObservations 沿 ScopedStorage 绑定 App 身份，将 Host 观察包装成 current/unchanged 窄结果；仍核原地址、scope、rowId、shape、state、Registry version/at。不拥有 Memory 分类、授权或第二份 canonical 缓存。多 scope 共用一次逻辑页遍历，foreign 不解密；每页目录枚举如实计量，不承诺跨页原子快照。缺 Host 能力沿原读取回退，不伪造证明。

本合同已审并实现，已述 SDK 工程组件通过，App 性能尚未验收，见[草案](../../../../docs/slices/memory-strategy.md#整集合读取与当前字节证明复用草案)。不增加 slot、持久索引或 Runtime 全局 cache；App 传可信范围，不能关闭身份隔离。Memory cache 通过原 Runtime shutdown 调用 releaseReadCache，随后沿原顺序关闭 ScopedStorage；共享 Host 保持原生命周期。

`registry-record.ts` 汇集原地址与 header 校验，供普通读取和观察读取共用；`registry-observations.ts` 只负责观察的 Registry 身份、解码、页遍历和释放。原 createRegistryStore 同时承载装配与完整 put 流程，本次将原 put 校验/CAS/提交原样移为同文件具名函数，既保持写主人，也避免读能力继续挤入大装配函数。Session 配置解析同样移为原装配文件内的完整 resolver：策略按原层级合并，单一 Runtime 的缓存预算不能被 Session pack 重设。

## 离线恢复 inspection

恢复 inspection 复用 ScopedStorage 的 App 身份绑定和 Registry 只读 Port，不实例化 Runtime。精确 registry inspection 核 header/地址/墓碑无正文与正整数版本；普通get的undefined仍不改成删除证明。Session/Memory业务终止状态归各自主人。 具体边界、四层与验收见[本片合同](../../../../docs/slices/memory-strategy.md#mem-40-离线恢复的只读-inspection)。

> 层：内核层 · 终态分包的一员，不可增删改名
> 需求主人：[`docs/product/requirements/kernel/runtime/`](../../../../docs/product/requirements/kernel/runtime.md)
> 进入队列：第 2 段

## 唯一职责

Runtime 自己的事实：状态、能力表、应用身份与幂等键。回答「这个 Runtime 能干什么」。

幂等键先由 Host CAS 占用，再执行回调，最后保存完成结果。占用但没有完成结果时明确需对账，不自动重放；命令/键用无歧义地址保存身份；无歧义的旧格式完成结果仍可回放，缺身份且地址有歧义的旧记录需对账。见 [身份合同](../../../../docs/product/requirements/kernel/runtime/identity.md)。

## 不拥有

不做装配接线（那是 `composition/`），不 import 任何 adapter 或 plugin。

Registry 的有界 `scan` 按已知 scope 返回行，无法归属的索引不对普通读者披露；它不是删除完整性证明。`scanValidated` 是另一个可明确识别的窄能力：沿相同页上限和 opaque cursor，在过滤 scope 前用现有身份解码校验每条索引及存储键对应关系，并要求 scope 属于现有 RegistryScope（global 或 session/project/owner 的非空 id）；读取目标当前版本时也复核索引。无法归属、损坏或不能证明正文已清的墓碑报 `STORAGE_RECONCILE_REQUIRED`，不返回原始身份或正文。合法 foreign 只检查索引、不解密；正常目标仍走原 canonical 读取与领域 decoder。它不提供跨页快照或删除授权。普通 scan/list、离线 scanIdentities 和采用合同保持不变；需要完整性判断的主人必须显式要求这个能力，不能把旧 scan 当成等价替代。

点号连接的既存键可被合法名称重新分割。若 header 声称 foreign，但物理键也以请求 scope 加分隔符开头，scanValidated 报归属歧义需对账；即便 header 来自合法前缀重叠 owner，也不能在不读 foreign 正文的条件下证明归属。它不猜 owner、不限制原合法名称；不歧义的 foreign 才能直接跳过。

## 可配与可换

- **槽（可换执行逻辑）：** 槽的**闭集与状态**归本模块；实现归各自模块。
- **可配（`config.<模块>`）：** `defaults`、`slots` 声明。
- **不可配（硬边界）：** `HARD_BOUNDARIES` 不是槽，关不掉。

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

Memory 的 exact-Session 发现与 status-only owner coverage 复用既有 scanIdentities；它不是公开全局记录导出。实际删除的 cleared 证明复用 RegistryReader 的严格 inspectIdentity，并由原 RegistryStore 暴露同一内部窄能力。Host 协议和旧 scoped scan/get/identity 行为不变。

Node 冷 inspection 的 RegistryReader 同样暴露原 scanIdentities，依赖仅为 ScopedStorageReader；不构造 writer、不复制 scanner。领域选择、固定范围和专用当前授权仍由 Memory 与 Node 装配负责，见[冷恢复接线合同](../../../../docs/slices/memory-strategy.md#mem-40-冷恢复的归属覆盖与固定-session-选择)。

scanIdentities 的内部返回值携带本次有界页的 verify：在最终授权等待后按同一输入范围重读 metadata，比较全部记录身份、版本、header 及续页有无，覆盖 cleared/损坏/空页。opaque cursor 密文不参与等值比较；不读 secure body，不返原始页，不承诺跨记录或跨页原子性，也不自动循环重试。变化报 STORAGE_CONFLICT；新 Memory 两个扫描入口使用此能力后再同步检查当前授权与取消。

# 113-7 未做清单（换包前对照）

已合入的各刀里，明确「另行处理」、没做的项。统筹在换包前对着本表判断哪些是 Work 需要的：需要的排进后续刀，不需要的留给下一批。新的未做项随各刀合入追加在对应分组下，不改别人的行。

## 编排与子代理（#184 及其后）

- **XC-P09 / XC-P10 无板派活**
  - 现状：`dispatch-subagent`、`session-send`、`session-inject` 仍要求这一跑绑了任务板，否则报 `TASKBOARD_NOT_BOUND`；App 钩子 `admitDispatch` 照问。
  - 要做的：把派活改成不依赖任务板（板只作可选标签），并去掉 `admitDispatch`。需要单开一刀重构派活路径。
- **分叉免任务板快路径**（`D-52` / `OM-O01` 余项）：只读分叉仍走普通派活。
- **只活一轮的记住规则传给孩子**：`RememberedRules.boundToRun`（`remember(rule, { run })`）不随派出传给子代理。长期授权在 App 那一侧，不受影响。
- **无角色的孩子读记忆**（`A-04` 记忆部分）：没有角色的子代理从不读记忆。

## 写后检查

- **XC-P19 写后检查命令免二次批准**
  - 现状：写后检查的命令仍单独过一次审批。在那之前，App 可以给检查命令加一条 allow 规则。
  - 要做的：在 effect-policy / workspace 里定一个「App 声明的命令预先授权」的合同。

## Host 合同（排进 Rust / Host 合同 1:1 那一刀）

- 命令型钩子的负载经 stdin 传（`HP`/#182 已知项）：现在仍走最后一个 argv。
- MCP `refresh_token` 持久化进 Host 凭证库（`HP-13`）：现在只在进程内存里，重启要重新授权。
- MCP 无 `rootRef` 的独立启动口、事件驱动替换 10ms 轮询、HTTP connect+idle 超时、自定义鉴权头（`HP-15` / `HP-16`）。
- 读不到进程环境的 Host（如 Tauri WebView）上，MCP 代理变量的值检查（#177）：现在缺省名单里的代理变量在那种 Host 上一律不传。
- Tauri 去 `.no_proxy()` 与 Tauri 的 `allowedPrivateHosts`（`D-19`）：需要先做钉地址的 CONNECT。
- HP-24 写队列按根分片、二进制安全检查点、惰性加载。

## 模型与 agent 循环

- `HP-03` 模型点了不存在的工具名不杀整轮（排进 R4-01）。
- `D-50` 余项：`cacheRead` 计价、`priceEstimator`、默认值夹紧（agent / tool 那几刀）。
- 中途换到不支持 `reasoningEffort` 的协议仍会失败（agent 循环按目标套默认值）。

## Context

- `C-03` 按窗口算的不可信数据上限、`C-05` 记忆超预算时省略而不报错（都要 agent 拼请求时配合）。
- `C-04` 嵌套规则从根到叶叠加（统筹已定要做）；压缩出处 80 字符上限改为可配（统筹已定）。
- 开跑入口与协议线路上认不得的 `zone` 仍拒（`C-03` 余项）。

## Workspace（R4-08 之后）

- **`W-04` 只在要问人时才生成完整审查快照**：现在每笔补丁 / 命令在过门前都发一份审查资源（`reviewRef` 是提案的一部分，进账、进恢复核对，App 也可能拿它给已放行的写入看差异）。改成按需生成要动副作用链的准备顺序，并和 App 对齐「放行的写入没有 `reviewRef`」。
- **摄入跳过的文件不留痕**：`runtime.ingestSourceFrom` 跳过的文件（超过整份读上限、二进制、读不了的）不出现在 `IndexBuild.quarantined` 里。放进去要经 `sources.build`，而那里「有隔离项就不切就绪」，这一版就整个不可用了；只在交回的对象上补又和这条语义相抵。走开发期诊断（`runtime.ledgerFailures`）需要一个 Work 可见的诊断种类（`AuditKind` 新值），#199 之后不再改 Work 接口，统筹定为留待下一批接口窗口；本批保持现状。
- **`W-04` 大文件 / 二进制检查点按摘要回退**：回退审查要两端完整正文（`RewindReview.files[].current/restored.text`），Host 给不出时整次拒。按摘要回退要改这个公开形状。

## 记忆

- 候选决定流程（accept / promote / settleInto / close）每一步仍各问 App 一次（#183 之外）。
- 投递终态信封的有界保留（#176 去掉了淘汰）：要另行设计，同时保住幂等键和回复目标。

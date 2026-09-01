# skill

可安装、可调用的技能包。不是工具（tool 是一次副作用），也不是 Agent 本人。一份技能有清单、从哪来、怎么跑。

旧代码实际在做这些事：

- **清单。** 身份、状态（active / disabled / tombstoned）、来源（app / directory / git-pack）、触发（人能不能点、能不能自动调）、幂等（none / caller_key / pure）、要不要密钥。
- **三种跑法。** finite：有限步 DAG，有步数上限，成环就拒绝，一步失败按 on-error 处理，可以 resume。INLINE：内嵌一小段。FORK：分叉出去另跑。invocation-handle 记下这次调用、子调用和 yield，给 Host 的 m3-invoke-skill 对账。
- **发现和安装。** discovery 带预算和截止时间，避免扫技能树扫到天荒地老。register / update / unregister pack，可以钉某个 git commit。绑定把技能步骤接到具体能力上。

真正执行步骤时，该调工具还是走 tool/effect，技能包不自己发网写盘。

## 现役怎么拆

- `core/`：清单、有限 DAG、调用句柄和发现边界。
- `api/`：安装、发现、调用技能的入口。
- `plugin/`：从目录/git 读包；执行仍走统一 effect，不另开通道。

现役尚未实现。不从 Archive 迁回源码。

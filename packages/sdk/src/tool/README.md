# tool

工具目录和一次调用。工具是「能做的一种副作用」，调用会变成 effect，真正读写仍由 Host 做。

旧代码实际在做这些事：

- **工具长什么样。** manifest：id、版本、输入输出 schema、副作用级别（safe_read / mutating_local / mutating_external / user_visible_effect）、超时、并行还是串行、需要哪些能力。attachment 把进程里的实现挂到这条登记上。
- **一次调用。** tool-call 状态：prepared → 可能 awaiting-approval → authorized → dispatching → observing → 终态。和 effect 成对，输入有哈希。broker 按策略评 allow / ask / deny，再往下派。
- **一波工具怎么排。** tool-wave / schedule：并行或串行，带锁键。completion-order 记下谁先完成。sibling-cancel：一个失败要不要取消兄弟。web-search 有 freshness 档，避免把过期网页当新的。
- **内置那几把。** ask-user、read-file、search-files、write-file、run-command、web-fetch。都是登记+实现挂接，写文件和跑命令仍然走 Host 的补丁/进程口，不在 JS 里直接 syscall。

## 现役怎么拆

- `core/`：清单、调用状态、调度和完成顺序规则。
- `api/`：登记工具、发起调用、看调用状态的入口。
- `plugin/`：内置工具和 App 自定义工具的实现；调用仍走 effect。

现役尚未实现。不从 Archive 迁回源码。

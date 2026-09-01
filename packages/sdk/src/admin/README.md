# admin

Admin 不是后台管理页，也不认识角色、工具、技能各自长什么样。它是一套**通用登记册**：一份定义被谁登记、现在是哪一版、能不能改、能不能删、某次运行该钉死哪一版。

旧代码实际在做这些事：

- **登记和改版。** 新建或更新会把定义收成一份不可变 snapshot，带 owner、kind、id、revision 和 fingerprint。改必须对上期望版本；同一请求用幂等键，对不上就冲突。mutation ledger 把「准备」和「提交」拆开，提交走原子 store，admin 自己不落盘。
- **删除不是抹掉。** live 记录会换成 tombstone（墓碑），记下上一版指纹和删除策略。三种策略：已经冻进某次运行的继续可用（`preserve_frozen_snapshot`）；下次再用时作废（`revoke_on_next_use`）；还有人引用就拒绝删（`deny_while_referenced`）。业务包也可以声明「我这类东西不会被别人活引用」（no-active-reference），删除时就不必再去查引用集。
- **把一次运行用的版本钉死。** freeze service 按 session（可带 operation）把一组登记项打成 frozen-resource-bundle。目录里之后再改，不影响这次已经钉死的版本。
- **定义和可执行代码分开。** attachment registry 把进程里的回调挂到某条登记上，只对当前 Runtime 实例有效。磁盘上的定义不等于内存里的函数；没挂上、指纹对不上，就不能当可执行用。
- **按引用查、按条件列。** 精确引用（exact-ref）取一条；列表用各业务自己的 filter 做成稳定分页摘要。stored-record 只有两种：还活着的 snapshot，或墓碑。
- **核对契约，不拥有业务数据。** admin-conformance 用固定场景检查这条登记规则是否被遵守。Host 声明、真实资源内容都不归 admin 管。

## 现役怎么拆

- `core/`：快照、墓碑、删除策略、冻结合约、幂等改版这些规则。
- `api/`：登记、改、删、查、冻结这些给 Runtime / App 的入口。
- `plugin/`：各业务包登记自己的资源种类，并挂上可执行 attachment。

现役尚未实现。不从 Archive 迁回源码。

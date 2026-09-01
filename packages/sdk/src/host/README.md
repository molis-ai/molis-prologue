# host

JS 跟电脑上那个原生 Host 进程说话的合同和窄桥。Host 像程序容器：包着 JS，真正碰钥匙串、磁盘、发网、跑命令。不是 Docker。密钥写进去之后，JS 读不回来。

旧代码实际在做这些事：

- **握手。** JS 交出 App 身份和需要的能力；Host 回一份 handshake receipt：ownerSubjectId、runtimeInstanceId、能力清单、时钟基线。owner 只能来自这份收据，JS 不能自己编一个用户。
- **能力清单。** manifest 列出这台 Host 会哪些命令：原子存储、日志、租约、schema 迁移、secure-content、读文件、准备/提交补丁、授权根、dispatch-fence、跑程序、沙箱、模型发网、权限快照、policy-receipt 等。缺的能力在装配时就是 unavailable，不是运行到一半才发现。
- **密钥只进不出。** secure-content：写入 SecretIngress，授权使用只拿 use token 和过期时间，可以销毁。没有「读回明文」的口。stage / publish 用来把敏感正文分两步落稳。
- **Tauri 窄桥。** createTauriHost 把上面这些 Port 编成 `plugin:prologue-host|…` 命令。bridge 负责编解码，不在 JS 里做文件或 HTTP。physical-capability 记下当前授权根上，哪些物理能力是 proven、哪些仍 closed。
- **崩了能对账。** recovery-inspection 给原子提交、secure stage/publish、schema 这些操作留下可检查的指纹，重启后问 Host「做到哪了」，不靠 JS 内存猜。

测试可以换内存假 Host，但必须认同一份合同。

## 现役怎么拆

- `core/`：握手、能力清单、时钟和安全边界规则。
- `api/`：JS 侧 Host 入口和各 Port。
- `plugin/`：Tauri 实现、测试假 Host 或其它原生实现，必须认同一份合同。

现役尚未实现。不从 Archive 迁回源码。

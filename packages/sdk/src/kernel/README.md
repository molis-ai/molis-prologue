# kernel

所有模块共用的底座：身份、时间、摘要、存储口、错误。没有业务含义，也不碰磁盘——磁盘口由 Host 实现。

旧代码实际在做这些事：

- **谁、哪一版。** ExactRef 是 kind + id + revision。OwnerScope 是 appId + ownerSubjectId。Runtime 身份由 App 身份和 Host 握手证明拼出来，JS 不能自己签发 owner。
- **怎么把值钉成同一串字节。** canonical-json / canonical-integer、sha256、atomic-commit-fingerprint。同一份对象在哪台机器上都得哈希成一样，对账才有意义。compiled-schema 是 JSON Schema 的编译结果，给 function / app-data 用。
- **时间不能倒着走。** ClockReading 带墙钟、单调钟和 fingerprint。对不上就 CLOCK_UNSAFE。lifecycle-scheduler 给启动/关机加期限和取消。
- **存储只是口。** AtomicStorePort / Journal / Lease：get、list、按期望版本 commit。真正的 SQLite 在 Host 里。secret-ingress 是「明文只在进 Host 的那一瞬间」，类型上就没有读回。
- **共用错误和共用消息形。** runtime-error 给 Host/Runtime 故障统一 code / retry / recovery。model-input 是各包共用的模型消息零件（文本、资源、工具调用）。effect-identity 把副作用输入收成规范哈希，避免同一意图算成两个。

## 现役怎么拆

- `core/`：引用、错误、时间、摘要、密钥入口这些规则。
- `api/`：其它包消费的稳定类型和 Port。
- `plugin/`：一般不对外开放插件；测试时钟等从 testing 包挂，不在 kernel 里长业务。

现役尚未实现。不从 Archive 迁回源码。

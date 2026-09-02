# observability

让安全相关的事能被看见，同时别把密钥打进日志。遥测和审计是两条槽，载荷必须先投影成「可公开的形状」。

旧代码实际在做这些事：

- **关键审计种类。** handshake、凭证生命周期、策略允许/拒绝、审批、effect 准备/派发/终态、密钥扫描、安全删除、迁移切流等。audit-gate 决定是提交前必须记上，还是提交后可补记。
- **隐私档。** privacy-profile：standard 或 private。redaction 按 schema 把不该出门的字段抹掉。
- **出门前扫密钥。** secret-scan 找 credential / private_key / token，决定 allow / block / unavailable。扫不到不能假装没问题。
- **错误目录和安全事件。** 把内部错误编成可对外的目录条目；telemetry 有 in-flight 上限，避免把半截事件堆爆。sink 可以是内存实现，合同不变。

## 现役怎么拆

- `core/`：审计种类、隐私档、密钥扫描和安全投影规则。
- `api/`：记审计、发遥测、查错误目录的入口。
- `plugin/`：审计/遥测 sink 可换；不能把未投影的明文送出去。

现役尚未实现。不从 Archive 迁回源码。

# 原生模型请求正确消费版本化钥匙串凭据

## 目标与证据

Flyleaf 只读 Coding Agent 在真实 Tauri 首次执行失败：`x-api-key header was invalid.`。Host 的 credential_write / replace 写 `<version>\n<secret>`，model_network_execute → read_secret 原样读取该存储值 → apply_auth_header 把换行也送进 HeaderValue，导致本地失败，尚未联网。钥匙串写 / 换 / 删测试未覆盖网络消费者。

本项是第 1 段 Host 网络已完成项的回归修复，阻塞已授权 Flyleaf 当前工作项，不启动其余待验场景。主人为 Native Host；依据 host/network.md 与 host README 合同。完成等级：真实钥匙串读取与请求头构造通过，随后 Flyleaf 真实 Provider 验收。

## 边界与方案

保留现有版本化存储、CAS、credential ref、认证方案与公开 IPC；仅让 Host 网络读取经 credential 主人同一解码函数得到纯密钥。只在原生内存使用，JS / 日志 / 回执不得出现密钥或原始存储值。不得给消费 App 增加读密钥接口。既有无版本条目按原有 decode_secret 语义处理，不另造兼容层。临时存储缓冲区用后清除，遵循既有 zeroize 用法。

硬边界：只写凭据公开口与 Host 最终注入不变。可替换：仍用 Host 接缝。App 配置：现有 protocol / endpoint / credential ref 不变。用户设置：不需重新录入或改变配置。

允许生产改动：crates/prologue-host-tauri/src/credential.rs 与 src/lib.rs。验证可在这两文件的 cfg(test) 中或现有 tests/credential.rs；不为了测试新增秘密导出接口。其余 SDK / Flyleaf / 依赖 / 网络策略不变。主 Session 管需求、队列、独立复现、审查与集成，Grok CLI 为唯一生产 writer。

## 正常 / 失败 / 恢复

新写入及轮换后的版本化凭据：网络请求头只使用该条目的实际密钥。缺失条目明确失败；无法编码为合法头的真实密钥仍失败，不改密钥内容来掩盖错误。既有保存配置和已终态会话跨重启保留；本次失败不自动重放，由用户/验收明确再次提交。

## 验收与验证

1. 用合成临时密钥走真实 credential_write → 生产网络 read_secret → 生产 apply_auth_header，独立断言 x-api-key 及 Bearer 头等于输入密钥对应值，不含版本前缀。
2. credential_replace 后再读取，头使用轮换后的密钥；删除后读取失败。只创建/删除测试自身条目，不碰用户条目，不输出密钥。
3. 回归测试在旧实现必失败，修正后通过；保留真实钥匙串不可用的明确结果，不用跳过冒充通过。
4. `cargo test --manifest-path crates/Cargo.toml -p prologue-host-tauri --offline`、`cargo check --manifest-path crates/Cargo.toml -p prologue-host-tauri --offline`。随后重建 Flyleaf，使用已有用户配置完成真实模型请求。

不读取用户密钥、环境配置、钥匙串既有条目。Grok 接收本项所需源码与短合同，不接收任何实际凭据。

2026-09-10：用户已明确授权本次 Rust 源码与合同交由 Grok CLI 修改隔离副本。真实合成钥匙串独立测试已在旧实现失败，失败点为认证头构造；测试自身条目已清理。

## 验收结果

已完成：独立真实钥匙串用例在旧实现失败、修正后通过；完整 Native Host 34 项测试通过（含一项独立复测）；原仓三项新增回归通过。Flyleaf 已重建并使用原先保存的凭据完成真实 MiniMax-M3 请求、文件读取及多轮问答，无需重填密钥。仅集成两份 Rust 文件，未提交 Git。

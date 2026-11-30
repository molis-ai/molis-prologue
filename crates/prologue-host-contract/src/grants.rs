//! 这次构建**真的授予了**桌面 Host 的哪几档。**构建期**从 App 的 Tauri 配置推出来。
//!
//! 握手要照实报 `workspace.write` / `workspace.command`；而授予与否只写在 App 的
//! capability 里（Tauri 的 `RuntimeAuthority` 是 crate 私有的，插件运行时问不到）。
//! 从前靠 App 在 `main.rs` 里再手写一遍同样的开关——两份真相，改一处忘一处。
//!
//! 现在只有一份：App 的 `build.rs` 调 [`emit_host_grants`]，它照 Tauri 自己的规则读
//! capability（`capabilities/` 目录里的文件、`tauri.conf.json` 里内联的，以及
//! `app.security.capabilities` 那张启用名单），把授予的档写进 `OUT_DIR`；
//! `prologue_host_tauri::init!()` 在 App 那边把它读进来。读不了的装配（capability 在
//! 别处拼出来的）用 `prologue_host_tauri::init_granted(...)` 显式给。插件自己的
//! `build.rs` 调 [`check_permission_tiers`]，核 `permissions/default.toml` 里真有这几档、
//! 且默认档不夹带它们。
//!
//! 这里只是「报得准」。真正挡人的是 Tauri ACL 和 Host 自己的复核——多报一档不会多放行
//! 一条命令，少报一档只会让 `require` 提前失败。
//!
//! 档名常量运行期也要（插件按它们认档）；扫描、写 `OUT_DIR` 与核 `default.toml` 只在构建期用，
//! 在 `build` 特性后面（`toml` 不进运行期依赖图）。App 与插件都以 build-dependency 开这个特性。

/// 插件在 capability 里的前缀。
pub const PLUGIN_IDENTIFIER: &str = "prologue-host-tauri";
/// 改授权根里的文件。
pub const WORKSPACE_WRITE: &str = "workspace-write";
/// 跑命令。
pub const WORKSPACE_COMMAND: &str = "workspace-command";
/// 默认档之外、握手要照实报的那几档。
pub const GRANT_TIERS: [&str; 2] = [WORKSPACE_WRITE, WORKSPACE_COMMAND];
/// 写进 App `OUT_DIR` 的那份文件名。`init!()` 按同一个名字读。
pub const GENERATED_FILE: &str = "prologue-host-grants.rs";

#[cfg(feature = "build")]
mod scan;
#[cfg(feature = "build")]
pub use scan::{GrantScan, check_permission_tiers, emit_host_grants, scan_grants, write_grants};

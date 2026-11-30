//! 这次构建**真的授予了**桌面 Host 的哪几档。**构建期**从 App 的 `capabilities/` 推出来。
//!
//! 握手要照实报 `workspace.write` / `workspace.command`；而授予与否只写在 App 的
//! capability 文件里（Tauri 的 `RuntimeAuthority` 是 crate 私有的，插件运行时问不到）。
//! 从前靠 App 在 `main.rs` 里再手写一遍同样的开关——两份真相，改一处忘一处。
//!
//! 现在只有一份：App 的 `build.rs` 调 [`emit_host_grants`]，它读 `capabilities/`、
//! 把授予的档写进 `OUT_DIR`；`prologue_host_tauri::init!()` 在 App 那边把它读进来。
//! 插件自己的 `build.rs` 调 [`check_permission_tiers`]，核 `permissions/default.toml`
//! 里真有这几档、且默认档不夹带它们。
//!
//! 这里只是「报得准」。真正挡人的是 Tauri ACL 和 Host 自己的复核——多报一档不会多放行
//! 一条命令，少报一档只会让 `require` 提前失败。

use std::io;
use std::path::Path;

/// 插件在 capability 文件里的前缀。
pub const PLUGIN_IDENTIFIER: &str = "prologue-host-tauri";
/// 改授权根里的文件。
pub const WORKSPACE_WRITE: &str = "workspace-write";
/// 跑命令。
pub const WORKSPACE_COMMAND: &str = "workspace-command";
/// 默认档之外、握手要照实报的那几档。
pub const GRANT_TIERS: [&str; 2] = [WORKSPACE_WRITE, WORKSPACE_COMMAND];
/// 写进 App `OUT_DIR` 的那份文件名。`init!()` 按同一个名字读。
pub const GENERATED_FILE: &str = "prologue-host-grants.rs";

/// 一份 capability 文件里点了名的档。认带引号的 `prologue-host-tauri:<档>`（JSON、JSON5、TOML 都这么写）。
pub fn tiers_in_capability(text: &str) -> Vec<&'static str> {
    GRANT_TIERS
        .into_iter()
        .filter(|tier| {
            let name = format!("{PLUGIN_IDENTIFIER}:{tier}");
            text.contains(&format!("\"{name}\"")) || text.contains(&format!("'{name}'"))
        })
        .collect()
}

fn collect_tiers(dir: &Path, found: &mut Vec<&'static str>) -> io::Result<()> {
    for entry in std::fs::read_dir(dir)? {
        let path = entry?.path();
        if path.is_dir() {
            collect_tiers(&path, found)?;
            continue;
        }
        let Ok(text) = std::fs::read_to_string(&path) else {
            continue;
        };
        for tier in tiers_in_capability(&text) {
            if !found.contains(&tier) {
                found.push(tier);
            }
        }
    }
    Ok(())
}

/// `capabilities/` 底下（含子目录）授予了哪几档。没有这个目录就是只有默认档。
pub fn granted_tiers(capabilities_dir: &Path) -> io::Result<Vec<&'static str>> {
    let mut found = Vec::new();
    if capabilities_dir.is_dir() {
        collect_tiers(capabilities_dir, &mut found)?;
    }
    found.sort_by_key(|tier| GRANT_TIERS.iter().position(|one| one == tier));
    Ok(found)
}

/// 把授予的档写成一段 Rust 表达式（`&[&str]`），放进 `out_dir/GENERATED_FILE`。
pub fn write_grants(capabilities_dir: &Path, out_dir: &Path) -> io::Result<()> {
    let tiers = granted_tiers(capabilities_dir)?;
    let listed: Vec<String> = tiers.iter().map(|tier| format!("{tier:?}")).collect();
    std::fs::write(
        out_dir.join(GENERATED_FILE),
        format!("&[{}]\n", listed.join(", ")),
    )
}

/// App 的 `build.rs` 里调这一句。读 `<crate>/capabilities/`，写 `OUT_DIR`，capability 改了就重跑。
pub fn emit_host_grants() {
    let manifest = std::env::var_os("CARGO_MANIFEST_DIR")
        .expect("emit_host_grants runs from a build script (CARGO_MANIFEST_DIR is unset)");
    let out = std::env::var_os("OUT_DIR")
        .expect("emit_host_grants runs from a build script (OUT_DIR is unset)");
    let capabilities = Path::new(&manifest).join("capabilities");
    println!("cargo:rerun-if-changed={}", capabilities.display());
    if let Err(error) = write_grants(&capabilities, Path::new(&out)) {
        panic!("could not derive the desktop Host grants from capabilities/: {error}");
    }
}

/// 一段 TOML 里带引号的 `allow-*` 名字。整行注释不算。
fn permissions_in(block: &str) -> Vec<String> {
    let mut found = Vec::new();
    for line in block
        .lines()
        .filter(|line| !line.trim_start().starts_with('#'))
    {
        for (at, _) in line.match_indices("\"allow-") {
            let rest = &line[at + 1..];
            if let Some(end) = rest.find('"') {
                found.push(rest[..end].to_string());
            }
        }
    }
    found
}

/// 核插件的 `permissions/default.toml`：每一档都在，且默认档不含任何一档里的权限。
pub fn check_permission_tiers(default_toml: &str) -> Result<(), String> {
    let mut blocks = default_toml.split("[[set]]");
    let default_block = blocks.next().unwrap_or_default();
    let default_permissions = permissions_in(default_block);
    for tier in GRANT_TIERS {
        let marker = format!("identifier = \"{tier}\"");
        let Some(set) = default_toml
            .split("[[set]]")
            .find(|block| block.contains(&marker))
        else {
            return Err(format!("permissions/default.toml has no \"{tier}\" set"));
        };
        let granted = permissions_in(set);
        if granted.is_empty() {
            return Err(format!("the \"{tier}\" set grants no command"));
        }
        if let Some(leaked) = granted.iter().find(|one| default_permissions.contains(one)) {
            return Err(format!(
                "the default set includes \"{leaked}\", which belongs to the \"{tier}\" tier"
            ));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_quoted_tier_names_in_any_capability_format() {
        assert_eq!(
            tiers_in_capability(
                r#"{ "permissions": ["prologue-host-tauri:default", "prologue-host-tauri:workspace-write"] }"#
            ),
            vec![WORKSPACE_WRITE]
        );
        assert_eq!(
            tiers_in_capability("permissions = ['prologue-host-tauri:workspace-command']"),
            vec![WORKSPACE_COMMAND]
        );
        // 只开了某一条命令的单项权限不算整档。
        assert!(
            tiers_in_capability(r#""prologue-host-tauri:allow-workspace-apply-patch""#).is_empty()
        );
        assert!(tiers_in_capability(r#""prologue-host-tauri:workspace-writer""#).is_empty());
    }

    #[test]
    fn default_set_may_not_carry_a_tier_permission() {
        let good = r#"
[default]
permissions = ["allow-handshake"]
[[set]]
identifier = "workspace-write"
permissions = ["allow-workspace-apply-patch"]
[[set]]
identifier = "workspace-command"
permissions = ["allow-workspace-run-command"]
"#;
        assert_eq!(check_permission_tiers(good), Ok(()));
        let leaked = good.replace(
            "[\"allow-handshake\"]",
            "[\"allow-handshake\", \"allow-workspace-run-command\"]",
        );
        assert!(check_permission_tiers(&leaked).is_err());
        let missing = good.replace(
            "identifier = \"workspace-command\"",
            "identifier = \"other\"",
        );
        assert!(check_permission_tiers(&missing).is_err());
    }
}

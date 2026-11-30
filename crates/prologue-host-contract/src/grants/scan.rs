//! 构建期：照 Tauri 的规则读 App 的 capability，核插件的 `default.toml`。

use std::io;
use std::path::{Path, PathBuf};

use serde_json::Value;

use super::{GENERATED_FILE, GRANT_TIERS, PLUGIN_IDENTIFIER};

/// App 配置文件按扩展名认的三种写法。
fn parse_config(path: &Path, text: &str) -> Option<Value> {
    match path.extension()?.to_str()? {
        "json" | "json5" => serde_json::from_str(&strip_json5(text)).ok(),
        "toml" => toml::from_str(text).ok(),
        _ => None,
    }
}

/// JSON5 里 capability 文件常用的那两样：注释和结尾逗号。去掉之后按 JSON 读。
/// 别的 JSON5 写法（不带引号的键、单引号串）读不动，就按「读不了」处理。
fn strip_json5(text: &str) -> String {
    drop_trailing_commas(&drop_comments(text))
}

/// 一个字符一个字符走，跳过串里的内容；`visit` 只看串外的字符，交回要不要留下它。
fn outside_strings(text: &str, mut visit: impl FnMut(&[char], usize) -> (bool, usize)) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len());
    let mut at = 0;
    let mut in_string = false;
    while at < chars.len() {
        let ch = chars[at];
        if in_string {
            out.push(ch);
            if ch == '\\' && at + 1 < chars.len() {
                out.push(chars[at + 1]);
                at += 1;
            } else if ch == '"' {
                in_string = false;
            }
            at += 1;
            continue;
        }
        if ch == '"' {
            in_string = true;
            out.push(ch);
            at += 1;
            continue;
        }
        let (keep, next) = visit(&chars, at);
        if keep {
            out.push(ch);
        }
        at = next;
    }
    out
}

fn drop_comments(text: &str) -> String {
    outside_strings(text, |chars, at| match (chars[at], chars.get(at + 1)) {
        ('/', Some('/')) => {
            let mut end = at;
            while end < chars.len() && chars[end] != '\n' {
                end += 1;
            }
            (false, end)
        }
        ('/', Some('*')) => {
            let mut end = at + 2;
            while end + 1 < chars.len() && !(chars[end] == '*' && chars[end + 1] == '/') {
                end += 1;
            }
            (false, (end + 2).min(chars.len()))
        }
        _ => (true, at + 1),
    })
}

fn drop_trailing_commas(text: &str) -> String {
    outside_strings(text, |chars, at| {
        let trailing = chars[at] == ','
            && matches!(
                chars[at + 1..].iter().find(|one| !one.is_whitespace()),
                Some('}' | ']')
            );
        (!trailing, at + 1)
    })
}

/// 读成文本。不是 UTF-8 就是「读不了」（交给构建警告），不让整个构建炸掉。
fn read_text(path: &Path) -> io::Result<Option<String>> {
    Ok(String::from_utf8(std::fs::read(path)?).ok())
}

/// 一份 capability：标识和它点了名的那些权限（字符串或 `{ "identifier": … }`）。
struct Capability {
    identifier: Option<String>,
    permissions: Vec<String>,
}

fn capability(value: &Value) -> Option<Capability> {
    let permissions = value.get("permissions")?.as_array()?;
    Some(Capability {
        identifier: value
            .get("identifier")
            .and_then(Value::as_str)
            .map(str::to_string),
        permissions: permissions
            .iter()
            .filter_map(|one| {
                one.as_str()
                    .or_else(|| one.get("identifier").and_then(Value::as_str))
            })
            .map(str::to_string)
            .collect(),
    })
}

/// 一个 capability 文件里的全部 capability：单个、数组、或 `{ "capabilities": [...] }`。
/// 没有 `permissions` 列表的不是 capability，一条也不算。
fn capabilities_in(value: &Value) -> Vec<Capability> {
    let list = match value {
        Value::Array(list) => list.iter().collect(),
        Value::Object(_) => match value.get("capabilities").and_then(Value::as_array) {
            Some(list) if value.get("permissions").is_none() => list.iter().collect(),
            _ => vec![value],
        },
        _ => Vec::new(),
    };
    list.into_iter().filter_map(capability).collect()
}

/// 扫一遍的结果：授予的档，以及看起来该是配置、却读不动的文件（交给构建警告）。
#[derive(Debug, Default)]
pub struct GrantScan {
    pub tiers: Vec<&'static str>,
    pub unreadable: Vec<PathBuf>,
}

fn collect_files(dir: &Path, found: &mut Vec<PathBuf>) -> io::Result<()> {
    for entry in std::fs::read_dir(dir)? {
        let path = entry?.path();
        if path.is_dir() {
            collect_files(&path, found)?;
        } else {
            found.push(path);
        }
    }
    Ok(())
}

/// App 的 Tauri 主配置（`tauri.conf.json` / `tauri.conf.json5` / `Tauri.toml`，按这个顺序找第一个）。
enum AppConfig {
    Missing,
    Read(Value),
    /// 在，却读不动：启用名单说不清，就不报默认档之外的任何一档。
    Unreadable(PathBuf),
}

fn app_config(app_dir: &Path) -> io::Result<AppConfig> {
    for name in ["tauri.conf.json", "tauri.conf.json5", "Tauri.toml"] {
        let path = app_dir.join(name);
        if !path.is_file() {
            continue;
        }
        let parsed = read_text(&path)?.and_then(|text| parse_config(&path, &text));
        return Ok(match parsed {
            Some(value) => AppConfig::Read(value),
            None => AppConfig::Unreadable(path),
        });
    }
    Ok(AppConfig::Missing)
}

/// 照 Tauri 的规则数授予了哪几档。`app_dir` 是 App 的 crate 目录（放 `tauri.conf.json`
/// 和 `capabilities/` 的那一层）。
///
/// - `capabilities/`（含子目录）里每个能读的 `.json` / `.json5` / `.toml` 里的 capability；
///   别的文件、没有 `permissions` 列表的文件不算。
/// - `tauri.conf.json` 的 `app.security.capabilities`：**非空时只有它点了名的才启用**
///   （字符串是 `capabilities/` 里那份的标识），里面内联的 capability 也算。
/// - 窗口、平台、远程来源上的限定不影响：那一档在这次构建里授予了。只在某个平台、只给远程来源、
///   或档之外又 `deny` 了其中几条命令的，**也按授予算**——这里只答「档有没有给」，哪条命令最终
///   放不放仍由 Tauri ACL 管。
/// - 主配置在、却读不动：说不清哪几份启用，**只报默认档**（给构建警告）。
pub fn scan_grants(app_dir: &Path) -> io::Result<GrantScan> {
    let mut scan = GrantScan::default();
    let mut found: Vec<Capability> = Vec::new();
    let capabilities_dir = app_dir.join("capabilities");
    if capabilities_dir.is_dir() {
        let mut files = Vec::new();
        collect_files(&capabilities_dir, &mut files)?;
        files.sort();
        for path in files {
            let readable_kind = matches!(
                path.extension().and_then(|one| one.to_str()),
                Some("json" | "json5" | "toml")
            );
            if !readable_kind {
                continue;
            }
            match read_text(&path)?.and_then(|text| parse_config(&path, &text)) {
                Some(value) => found.extend(capabilities_in(&value)),
                None => scan.unreadable.push(path),
            }
        }
    }
    let enabled = match app_config(app_dir)? {
        AppConfig::Missing => None,
        AppConfig::Read(config) => config
            .pointer("/app/security/capabilities")
            .and_then(Value::as_array)
            .filter(|list| !list.is_empty())
            .cloned(),
        AppConfig::Unreadable(path) => {
            scan.unreadable.push(path);
            return Ok(scan);
        }
    };
    if let Some(enabled) = enabled {
        let named: Vec<&str> = enabled.iter().filter_map(Value::as_str).collect();
        found.retain(|one| {
            one.identifier
                .as_deref()
                .is_some_and(|id| named.contains(&id))
        });
        found.extend(enabled.iter().filter_map(capability));
    }
    for tier in GRANT_TIERS {
        let name = format!("{PLUGIN_IDENTIFIER}:{tier}");
        if found.iter().any(|one| one.permissions.contains(&name)) {
            scan.tiers.push(tier);
        }
    }
    Ok(scan)
}

/// 把授予的档写成一段 Rust 表达式（`&[&str]`），放进 `out_dir/GENERATED_FILE`。交回这次扫的结果。
pub fn write_grants(app_dir: &Path, out_dir: &Path) -> io::Result<GrantScan> {
    let scan = scan_grants(app_dir)?;
    let listed: Vec<String> = scan.tiers.iter().map(|tier| format!("{tier:?}")).collect();
    std::fs::write(
        out_dir.join(GENERATED_FILE),
        format!("&[{}]\n", listed.join(", ")),
    )?;
    Ok(scan)
}

/// App 的 `build.rs` 里调这一句。读 App crate 目录下的 Tauri 配置与 `capabilities/`，写 `OUT_DIR`，
/// 配置改了就重跑。读不动的配置文件给一条构建警告、按没授予算（那几档握手报 `absent`）。
pub fn emit_host_grants() {
    let manifest = std::env::var_os("CARGO_MANIFEST_DIR")
        .expect("emit_host_grants runs from a build script (CARGO_MANIFEST_DIR is unset)");
    let out = std::env::var_os("OUT_DIR")
        .expect("emit_host_grants runs from a build script (OUT_DIR is unset)");
    let app_dir = Path::new(&manifest);
    for watched in [
        "capabilities",
        "tauri.conf.json",
        "tauri.conf.json5",
        "Tauri.toml",
    ] {
        if app_dir.join(watched).exists() {
            println!("cargo:rerun-if-changed={}", app_dir.join(watched).display());
        }
    }
    match write_grants(app_dir, Path::new(&out)) {
        Ok(scan) => {
            for path in scan.unreadable {
                println!(
                    "cargo:warning=prologue-host-tauri: could not read {} as a Tauri capability; its tiers are not reported (use init_granted to declare them)",
                    path.display()
                );
            }
        }
        Err(error) => {
            panic!("could not derive the desktop Host grants from the Tauri capabilities: {error}")
        }
    }
}

fn permission_list(value: Option<&Value>) -> Vec<String> {
    value
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

/// 核插件的 `permissions/default.toml`：每一档都在，且默认档不含任何一档里的权限。
/// 只核 `allow-*` 命令权限；默认档里若直接写了某一档的标识（套档），这里不核。
pub fn check_permission_tiers(default_toml: &str) -> Result<(), String> {
    let parsed: Value =
        toml::from_str(default_toml).map_err(|_| "it is not valid TOML".to_string())?;
    let default_permissions = permission_list(parsed.pointer("/default/permissions"));
    let sets = parsed
        .get("set")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    for tier in GRANT_TIERS {
        let Some(set) = sets
            .iter()
            .find(|one| one.get("identifier").and_then(Value::as_str) == Some(tier))
        else {
            return Err(format!("permissions/default.toml has no \"{tier}\" set"));
        };
        let granted = permission_list(set.get("permissions"));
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
    fn json5_comments_and_trailing_commas_are_read() {
        let text = r#"{
  // main window
  "identifier": "main", /* block */
  "permissions": ["prologue-host-tauri:workspace-write", "x // not a comment", /* trailing */
  ],
}"#;
        let value: Value = serde_json::from_str(&strip_json5(text)).unwrap();
        assert_eq!(value["permissions"][1], "x // not a comment");
        let found = capabilities_in(&value);
        assert_eq!(found[0].identifier.as_deref(), Some("main"));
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

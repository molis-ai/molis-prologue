use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use prologue_host_contract::{ExactRef, HostError};
use serde::Serialize;
use sha2::{Digest, Sha256};
use uuid::Uuid;

/// 受保护的元数据目录闭集。必须和 JS 侧 `workspace-path.ts` 一致。
const PROTECTED_SEGMENTS: [&str; 3] = [".git", "node_modules", ".prologue"];

const MAX_LIST: usize = 256;
const MAX_SEARCH: usize = 50;
// A search walks at most this many files. 1024 stopped halfway through a mid-sized repository and still said "no matches".
const MAX_WALK: usize = 20_000;
const MAX_READ: usize = 64 * 1024;
// Files a search reads, separately from a whole read: over 64 KiB used to be skipped silently.
const MAX_SEARCH_FILE: usize = 2 * 1024 * 1024;
const EXCERPT: usize = 200;

/// 只信句柄，不信路径。`O_NOFOLLOW` 让最后一段是符号链接时直接失败，
/// 元数据在同一个句柄上读——不再有第二次按路径解析。
/// 原来是「校验一条路径，再按路径重新读」，两次解析之间最后一段
/// 可以被换成指向根外的链接。
fn read_whole_file(target: &Path, max: usize) -> Result<Vec<u8>, HostError> {
    use std::io::Read;
    use std::os::unix::fs::OpenOptionsExt;

    let mut handle = fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW)
        .open(target)
        .map_err(|error| {
            // ELOOP 专指「最后一段是符号链接」，那是逃逸尝试而不是找不到。
            if error.raw_os_error() == Some(libc::ELOOP) {
                HostError::new("ROOT_PATH_DENIED", "Path is outside the authorized root.")
            } else {
                HostError::new("ROOT_NOT_FOUND", "File was not found.")
            }
        })?;

    let meta = handle
        .metadata()
        .map_err(|_| HostError::new("WORKSPACE_READ_FAILED", "Could not inspect the file."))?;
    if meta.is_dir() {
        // **换 list，不是这条路径坏了。**
        return Err(HostError::new(
            "WORKSPACE_IS_DIRECTORY",
            "That path is a directory; list it instead of reading it.",
        ));
    }
    if !meta.is_file() {
        return Err(HostError::new(
            "WORKSPACE_READ_FAILED",
            "Only regular files can be read.",
        ));
    }
    if meta.len() as usize > max {
        // **换行窗或按字节读，不是这份文件坏了。** 上限写进消息里：
        // 不说的话调用方不知道该切多大，只能一次次试。
        return Err(HostError::new(
            "WORKSPACE_TOO_LARGE",
            format!(
                "That file is {} bytes, over the {max}-byte limit for one whole read; \
                 read a line window or a byte range instead.",
                meta.len()
            ),
        ));
    }

    let mut bytes = Vec::with_capacity(meta.len() as usize);
    handle
        .read_to_end(&mut bytes)
        .map_err(|_| HostError::new("WORKSPACE_READ_FAILED", "Could not read the file."))?;
    Ok(bytes)
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceGrant {
    #[serde(rename = "ref")]
    pub root_ref: ExactRef,
    pub display_name: String,
}

#[derive(Serialize)]
pub struct WorkspaceEntry {
    pub path: String,
    pub kind: String,
}

#[derive(Serialize)]
pub struct WorkspaceList {
    pub entries: Vec<WorkspaceEntry>,
}

#[derive(Serialize)]
pub struct WorkspaceMatch {
    pub path: String,
    pub line: u32,
    pub text: String,
}

#[derive(Serialize)]
pub struct WorkspaceSearch {
    pub matches: Vec<WorkspaceMatch>,
    /// The search stopped before covering everything (file or match limit): "no matches" then does not mean absent.
    pub truncated: bool,
}

#[derive(Serialize)]
pub struct WorkspaceFile {
    pub path: String,
    pub text: String,
    /// 这一次读到的**那些字节**的 SHA-256（小写十六进制）。
    ///
    /// 它是一条 Host 事实：算在 UTF-8 解码**之前**，所以它认的是盘上的
    /// 字节，不是 JavaScript 手里那个字符串。上层要「这份内容还是不是
    /// 刚才那一份」，只能靠这个；在 JS 里重算一遍会经过一次编解码往返，
    /// 那就不是同一个断言了。
    pub digest: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceBytes {
    pub bytes: Vec<u8>,
    pub total_bytes: u64,
    pub digest: String,
    pub media_type: Option<String>,
}

/// 签发一份授权根。IPC `workspace_authorize` 和公开 `authorize_workspace`
/// 都走这里，共用调用方给的那张根表。
pub fn authorize(
    path: String,
    roots: &Mutex<HashMap<String, PathBuf>>,
) -> Result<WorkspaceGrant, HostError> {
    if path.trim().is_empty() {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "path is required.",
        ));
    }
    let canonical = fs::canonicalize(path.trim())
        .map_err(|_| HostError::new("ROOT_NOT_FOUND", "The folder does not exist."))?;
    if !canonical.is_dir() {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "path must be a directory.",
        ));
    }
    let id = format!("root-{}", Uuid::new_v4());
    let mut map = roots
        .lock()
        .map_err(|_| HostError::new("WORKSPACE_READ_FAILED", "Host state is poisoned."))?;
    map.insert(id.clone(), canonical.clone());
    Ok(WorkspaceGrant {
        root_ref: ExactRef {
            kind: "authorized-root".to_string(),
            id,
            revision: 1,
        },
        display_name: safe_name(&canonical),
    })
}

pub fn list(
    root_ref: ExactRef,
    path: String,
    roots: &Mutex<HashMap<String, PathBuf>>,
) -> Result<WorkspaceList, HostError> {
    let root = root_path(&root_ref, roots)?;
    let target = resolve_path(&root, &path)?;
    let read = fs::read_dir(&target)
        .map_err(|_| HostError::new("ROOT_NOT_FOUND", "Directory was not found."))?;
    let mut entries = Vec::new();
    for item in read {
        if entries.len() >= MAX_LIST {
            break;
        }
        let item = match item {
            Ok(value) => value,
            Err(_) => continue,
        };
        let name = item.file_name();
        let name = name.to_string_lossy();
        if skipped(&name) {
            continue;
        }
        let kind = match item.file_type() {
            Ok(kind) if kind.is_dir() => "dir",
            Ok(_) => "file",
            Err(_) => continue,
        };
        let rel = posix_rel(&root, &item.path());
        entries.push(WorkspaceEntry {
            path: rel,
            kind: kind.to_string(),
        });
    }
    Ok(WorkspaceList { entries })
}

pub fn search(
    root_ref: ExactRef,
    query: String,
    path: String,
    roots: &Mutex<HashMap<String, PathBuf>>,
) -> Result<WorkspaceSearch, HostError> {
    if query.is_empty() {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "query is required.",
        ));
    }
    let root = root_path(&root_ref, roots)?;
    let start = resolve_path(&root, &path)?;
    // A path may name one file as well as a directory: listing a file as a directory fails, and that used to read as
    // "no matches". A path that does not exist is reported as such, never as an empty search.
    let is_file = match fs::metadata(&start) {
        Ok(meta) => meta.is_file(),
        Err(_) => return Err(HostError::new("ROOT_NOT_FOUND", "Path was not found.")),
    };
    let mut matches = Vec::new();
    let mut skipped_large = 0usize;
    let mut visit = |file: &Path| {
        if matches.len() >= MAX_SEARCH {
            return false;
        }
        if fs::metadata(file)
            .map(|meta| meta.len() as usize > MAX_SEARCH_FILE)
            .unwrap_or(false)
        {
            skipped_large += 1;
            return true;
        }
        let bytes = match read_whole_file(file, MAX_SEARCH_FILE) {
            Ok(value) => value,
            Err(_) => return true,
        };
        if bytes.contains(&0) {
            return true;
        }
        let text = String::from_utf8_lossy(&bytes);
        let rel = posix_rel(&root, file);
        for (index, line) in text.lines().enumerate() {
            if !line.contains(&query) {
                continue;
            }
            let excerpt = if line.chars().count() > EXCERPT {
                format!("{}…", line.chars().take(EXCERPT).collect::<String>())
            } else {
                line.to_string()
            };
            matches.push(WorkspaceMatch {
                path: rel.clone(),
                line: (index + 1) as u32,
                text: excerpt,
            });
            if matches.len() >= MAX_SEARCH {
                return false;
            }
        }
        true
    };
    let mut walked = 0;
    if is_file {
        visit(&start);
    } else {
        walked = walk(&root, &start, 0, &mut visit);
    }
    let truncated = matches.len() >= MAX_SEARCH || walked >= MAX_WALK || skipped_large > 0;
    Ok(WorkspaceSearch { matches, truncated })
}

/// 一份内容的 SHA-256 十六进制。**读取和写入回执共用这一个**——
/// 两边算法不一样的话，「还是不是刚才那一份」就没法比。
pub(crate) fn hex_digest(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// 按**字节**读一块。
///
/// 和 `read_text` 分开，是因为图片和二进制没有「文本」这回事：硬解成
/// UTF-8 会把字节改坏，而改坏的字节没法被发现。
///
/// **正文不进事件也不进回执**——它经资源引用走，磁盘路径和整份 base64
/// 都不该出现在模型看得到的地方。
pub fn read_bytes(
    root_ref: ExactRef,
    path: String,
    offset: u64,
    length: u64,
    roots: &Mutex<HashMap<String, PathBuf>>,
) -> Result<WorkspaceBytes, HostError> {
    if length < 1 {
        return Err(HostError::new(
            "WORKSPACE_READ_FAILED",
            "A byte read needs a positive length.",
        ));
    }
    let root = root_path(&root_ref, roots)?;
    let target = resolve_path(&root, &path)?;
    // 和文本那条同一个理由：从同一个句柄取，不按路径重新解析。
    let bytes = read_whole_file(&target, MAX_READ)?;
    // **摘要按整份算**，不是这一块——它是整份内容的身份。
    let digest = hex_digest(&bytes);
    let total = bytes.len() as u64;
    let start = offset.min(total) as usize;
    let end = offset.saturating_add(length).min(total) as usize;
    Ok(WorkspaceBytes {
        bytes: bytes[start..end].to_vec(),
        total_bytes: total,
        digest,
        media_type: media_type_of(&target),
    })
}

/// 按后缀认媒体类型。**认不出就是 `None`，不猜。**
///
/// 猜错了下游会按错的类型编码，而一张认不出的图片比一张被当成 PNG 的
/// JPEG 好处理——前者能被发现，后者只会在很远的地方炸。
fn media_type_of(path: &std::path::Path) -> Option<String> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    let known = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "pdf" => "application/pdf",
        _ => return None,
    };
    Some(known.to_string())
}

pub fn read_text(
    root_ref: ExactRef,
    path: String,
    roots: &Mutex<HashMap<String, PathBuf>>,
) -> Result<WorkspaceFile, HostError> {
    read_text_up_to(root_ref, path, None, roots)
}

/// A line window or an edit may read past the 64 KiB whole-read cap, up to 2 MiB; nothing lowers it below 64 KiB.
pub fn read_text_up_to(
    root_ref: ExactRef,
    path: String,
    max_bytes: Option<u64>,
    roots: &Mutex<HashMap<String, PathBuf>>,
) -> Result<WorkspaceFile, HostError> {
    let root = root_path(&root_ref, roots)?;
    let target = resolve_path(&root, &path)?;
    let max = max_bytes.map_or(MAX_READ, |asked| {
        (asked.min(MAX_SEARCH_FILE as u64) as usize).max(MAX_READ)
    });
    // 类型、大小和正文都从同一个句柄取，不再按路径重新解析。
    let bytes = read_whole_file(&target, max)?;
    // **先按字节算摘要**，再解码。顺序反了就变成对解码结果的断言。
    let digest = hex_digest(&bytes);
    // **「这不是文本」和「读不了」分开报**：前者调用方该换一条路走
    // （按资源吸入、或走 read-image），后者是真出了事。
    //
    // **两道判据缺一不可**：空字节挡二进制，而它是合法的 UTF-8；解码
    // 失败挡的是另一头（别的编码、截断的多字节序列），那些里面没有
    // 空字节。两道都报同一个码——同一种处境不该让调用方做两件事。
    let not_text = || {
        HostError::new(
            "WORKSPACE_NOT_TEXT",
            "That file is not text; read it as a resource instead.",
        )
    };
    if bytes.contains(&0) {
        return Err(not_text());
    }
    let text = String::from_utf8(bytes).map_err(|_| not_text())?;
    Ok(WorkspaceFile {
        path: posix_rel(&root, &target),
        text,
        digest,
    })
}

fn root_path(
    root_ref: &ExactRef,
    roots: &Mutex<HashMap<String, PathBuf>>,
) -> Result<PathBuf, HostError> {
    if root_ref.kind != "authorized-root" {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "rootRef is invalid.",
        ));
    }
    let map = roots
        .lock()
        .map_err(|_| HostError::new("WORKSPACE_READ_FAILED", "Host state is poisoned."))?;
    map.get(&root_ref.id)
        .cloned()
        .ok_or_else(|| HostError::new("ROOT_NOT_FOUND", "Authorized root is not available."))
}

/// 给写入侧用的解析入口。**走同一套根内校验**——写入不能有自己
/// 一套宽一点的路径规则，否则读挡住的地方写就漏了。
/// 目标和它的父目录都可能还不存在（新建深路径），所以向上找到
/// 最近的已存在祖先再核。
pub fn resolve_for_write(
    root_ref: &ExactRef,
    path: &str,
    roots: &Mutex<HashMap<String, PathBuf>>,
) -> Result<PathBuf, HostError> {
    let root = root_path(root_ref, roots)?;
    let normalized = normalize_relative(path)?;
    if normalized == "." {
        return Ok(root);
    }
    let joined = root.join(&normalized);

    // `joined` 本身已存在时直接核它本身——只核最近已存在祖先的话，
    // 最后一段是链向根外的符号链接目录会被放过（与 Node 侧同一处，
    // 见 `NodeWorkspace.resolveForWrite`）。
    match joined.canonicalize() {
        Ok(canonical) => {
            if canonical != root && !canonical.starts_with(&root) {
                return Err(HostError::new(
                    "ROOT_PATH_DENIED",
                    "Path is outside the authorized root.",
                ));
            }
            assert_canonical_unprotected(&root, &canonical)?;
            return Ok(joined);
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            // Dangling symlink: `symlink_metadata` succeeds even when target doesn't exist.
            if fs::symlink_metadata(&joined)
                .map(|meta| meta.file_type().is_symlink())
                .unwrap_or(false)
            {
                return Err(HostError::new(
                    "ROOT_PATH_DENIED",
                    "Path is outside the authorized root.",
                ));
            }
            // 不存在：下面走祖先核（新建深路径仍可用）。
        }
        Err(_) => {
            // 不是“不存在”，而是解不开：朝关着的方向错。
            return Err(HostError::new(
                "ROOT_PATH_DENIED",
                "Path is outside the authorized root.",
            ));
        }
    }

    let mut probe = joined.clone();
    loop {
        let Some(up) = probe.parent().map(|p| p.to_path_buf()) else {
            return Err(HostError::new(
                "ROOT_PATH_DENIED",
                "Path is outside the authorized root.",
            ));
        };
        if up == probe {
            return Err(HostError::new(
                "ROOT_PATH_DENIED",
                "Path is outside the authorized root.",
            ));
        }
        probe = up;
        if probe.exists() {
            break;
        }
    }
    let anchor = probe
        .canonicalize()
        .map_err(|_| HostError::new("ROOT_PATH_DENIED", "Path is outside the authorized root."))?;
    if anchor != root && !anchor.starts_with(&root) {
        return Err(HostError::new(
            "ROOT_PATH_DENIED",
            "Path is outside the authorized root.",
        ));
    }
    assert_canonical_unprotected(&root, &anchor)?;
    Ok(joined)
}

fn is_protected_segment(segment: &str) -> bool {
    PROTECTED_SEGMENTS
        .iter()
        .any(|protected| segment.eq_ignore_ascii_case(protected))
}

fn assert_canonical_unprotected(root: &Path, canonical: &Path) -> Result<(), HostError> {
    let Ok(rel) = canonical.strip_prefix(root) else {
        return Err(HostError::new(
            "ROOT_PATH_DENIED",
            "Path is outside the authorized root.",
        ));
    };
    for component in rel.components() {
        if let std::path::Component::Normal(part) = component {
            let text = part.to_string_lossy();
            if is_protected_segment(&text) {
                return Err(HostError::new(
                    "ROOT_PATH_PROTECTED",
                    format!(
                        "\"{text}\" holds engine or VCS metadata and is not readable or writable through the workspace."
                    ),
                ));
            }
        }
    }
    Ok(())
}

fn resolve_path(root: &Path, relative: &str) -> Result<PathBuf, HostError> {
    let normalized = normalize_relative(relative)?;
    let joined = if normalized == "." {
        root.to_path_buf()
    } else {
        root.join(normalized)
    };
    match fs::canonicalize(&joined) {
        Ok(canonical) => {
            if !inside(root, &canonical) {
                return Err(HostError::new(
                    "ROOT_PATH_DENIED",
                    "Path is outside the authorized root.",
                ));
            }
            assert_canonical_unprotected(root, &canonical)?;
            Ok(canonical)
        }
        Err(_) => {
            if let Some(parent) = joined.parent()
                && let Ok(parent_canon) = fs::canonicalize(parent)
                && !inside(root, &parent_canon)
            {
                return Err(HostError::new(
                    "ROOT_PATH_DENIED",
                    "Path is outside the authorized root.",
                ));
            }
            Err(HostError::new("ROOT_NOT_FOUND", "Path was not found."))
        }
    }
}

fn normalize_relative(relative: &str) -> Result<String, HostError> {
    let raw = relative.trim();
    let raw = if raw.is_empty() { "." } else { raw };
    if raw.starts_with('/')
        || raw.starts_with('\\')
        || (raw.len() >= 2 && raw.as_bytes()[1] == b':')
    {
        return Err(HostError::new(
            "ROOT_PATH_DENIED",
            "Path is outside the authorized root.",
        ));
    }
    let mut parts = Vec::new();
    let normalized = raw.replace('\\', "/");
    for segment in normalized.split('/') {
        if segment.is_empty() || segment == "." {
            continue;
        }
        if segment == ".." {
            return Err(HostError::new(
                "ROOT_PATH_DENIED",
                "Path is outside the authorized root.",
            ));
        }
        // 受保护的元数据：能改它们就等于能改执行本身，`.git/config`
        // 这类文件还可能带凭证。所以连读也不放行——但**理由要诚实**：
        // 这条路径在根里，它是被保护的，不是「越根」。
        if is_protected_segment(segment) {
            return Err(HostError::new(
                "ROOT_PATH_PROTECTED",
                format!(
                    "\"{segment}\" holds engine or VCS metadata and is not readable or writable through the workspace."
                ),
            ));
        }
        parts.push(segment);
    }
    if parts.is_empty() {
        Ok(".".to_string())
    } else {
        Ok(parts.join("/"))
    }
}

fn inside(root: &Path, target: &Path) -> bool {
    target == root || target.starts_with(root)
}

fn posix_rel(root: &Path, full: &Path) -> String {
    full.strip_prefix(root)
        .map(|value| value.to_string_lossy().replace('\\', "/"))
        .unwrap_or_default()
}

fn skipped(name: &str) -> bool {
    name.eq_ignore_ascii_case(".git")
        || name.eq_ignore_ascii_case(".prologue")
        || name.eq_ignore_ascii_case("node_modules")
        || name.eq_ignore_ascii_case("dist")
        || name.eq_ignore_ascii_case("target")
}

fn safe_name(path: &Path) -> String {
    path.file_name()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty() && !value.contains('/') && !value.contains('\\'))
        .unwrap_or("project")
        .to_string()
}

fn walk(root: &Path, dir: &Path, mut seen: usize, visit: &mut dyn FnMut(&Path) -> bool) -> usize {
    if seen >= MAX_WALK {
        return seen;
    }
    let read = match fs::read_dir(dir) {
        Ok(value) => value,
        Err(_) => return seen,
    };
    for item in read {
        if seen >= MAX_WALK {
            return seen;
        }
        let item = match item {
            Ok(value) => value,
            Err(_) => continue,
        };
        let name = item.file_name();
        let name = name.to_string_lossy();
        if skipped(&name) {
            continue;
        }
        let path = item.path();
        let meta = match item.file_type() {
            Ok(value) => value,
            Err(_) => continue,
        };
        if meta.is_dir() {
            if let Ok(canonical) = fs::canonicalize(&path)
                && inside(root, &canonical)
            {
                seen = walk(root, &canonical, seen, visit);
            }
            continue;
        }
        if !meta.is_file() {
            continue;
        }
        seen += 1;
        if !visit(&path) {
            return seen;
        }
    }
    seen
}

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use prologue_host_contract::{ExactRef, HostError};
use serde::Serialize;
use sha2::{Digest, Sha256};
use uuid::Uuid;

/// 受保护的元数据目录闭集。必须和 JS 侧 `workspace-path.ts` 一致。
const PROTECTED_SEGMENTS: [&str; 2] = [".git", "node_modules"];

/// 硬敏感名单。必须和 JS 侧 `kernel/core/hard-sensitive.ts` 的 `HARD_SENSITIVE` 一致（`C-03`）。
const HARD_SENSITIVE: [&str; 15] = [
    ".env",
    ".npmrc",
    ".netrc",
    ".git-credentials",
    ".pypirc",
    ".pgpass",
    "id_rsa",
    "id_ed25519",
    "id_ecdsa",
    "id_dsa",
    ".pem",
    ".p12",
    ".pfx",
    ".aws",
    ".ssh",
];

/// 这条路径有没有一段撞在硬敏感名单上。和 JS 侧 `hitsHardSensitive` 同一条判据：`.env.<环境>` 算、模板
/// （`.example` / `.sample` / `.template`）不算；`.pem` 算，公认的公开证书名和名字带 `pub` 的不算。
pub(crate) fn hits_hard_sensitive(parts: &[&str]) -> bool {
    parts.iter().any(|raw| {
        let part = raw.to_lowercase();
        if part.starts_with(".env.") {
            return ![".example", ".sample", ".template"]
                .iter()
                .any(|suffix| part.ends_with(suffix));
        }
        if part.ends_with(".pem") {
            return !["cert.pem", "ca.pem", "chain.pem", "fullchain.pem"].contains(&part.as_str())
                && !part.contains("pub");
        }
        HARD_SENSITIVE.iter().any(|pattern| {
            if matches!(*pattern, ".env" | ".p12" | ".pfx") {
                part.ends_with(pattern)
            } else {
                part == *pattern
            }
        })
    })
}

/// Host 自己的目录（存储根：会话、检查点、租约）。**单一写主人**：不管它落在哪一份授权根里，工作区的读、写、
/// 命令工作目录、检索都进不去，按真实路径判；授权它或它里面的目录也拒。装配时登记（[`guard_host_dir`]）。
/// 和 Node 侧 `NodeWorkspace` 的 `hostDirs` 同一条规则。
static HOST_DIRS: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

/// 登记一个 Host 自己的目录：先建出来再取真实路径存下（建不出来就按字面存，用的时候再按真实路径比）。
pub(crate) fn guard_host_dir(dir: PathBuf) {
    let _ = fs::create_dir_all(&dir);
    let dir = fs::canonicalize(&dir).unwrap_or(dir);
    if let Ok(mut dirs) = HOST_DIRS.lock()
        && !dirs.contains(&dir)
    {
        dirs.push(dir);
    }
}

/// 比较用的路径键：最近一个存在的上级取真实路径，没建出来的那几段原样接上；在大小写不敏感的平台上整串按
/// 小写比（macOS、Windows 上 `.Prologue/Store` 就是 `.prologue/store`；Linux 上按原样比）。
/// 和 Node 侧 `comparableKey` 同一条规则。
fn comparable_key(path: &Path) -> String {
    let mut probe = path.to_path_buf();
    let mut rest: Vec<std::ffi::OsString> = Vec::new();
    loop {
        if let Ok(real) = fs::canonicalize(&probe) {
            let mut joined = real;
            for part in rest.iter().rev() {
                joined.push(part);
            }
            return fold_case(joined.to_string_lossy().into_owned());
        }
        let (Some(parent), Some(name)) = (probe.parent(), probe.file_name()) else {
            let mut joined = probe.clone();
            for part in rest.iter().rev() {
                joined.push(part);
            }
            return fold_case(joined.to_string_lossy().into_owned());
        };
        rest.push(name.to_os_string());
        probe = parent.to_path_buf();
    }
}

/// 默认文件系统不区分大小写的平台（macOS、Windows）上按小写比；Linux 上按原样比。和 Node 侧同一条。
fn fold_case(key: String) -> String {
    if cfg!(any(target_os = "macos", target_os = "windows")) {
        key.to_lowercase()
    } else {
        key
    }
}

fn key_inside(outer: &str, inner: &str) -> bool {
    inner == outer || inner.starts_with(&format!("{}/", outer.trim_end_matches('/')))
}

/// 这条路径落在 Host 自己的目录里吗。锁坏了说不清：朝关着的方向错。
fn inside_host_dir(path: &Path) -> bool {
    let Ok(dirs) = HOST_DIRS.lock() else {
        return true;
    };
    let key = comparable_key(path);
    dirs.iter()
        .any(|dir| key_inside(&comparable_key(dir), &key))
}

/// Host 自己的目录落在这条路径里面吗（这条路径是它的上级）。只给会删、会挪、会改权限的入口用。
fn holds_host_dir(path: &Path) -> bool {
    let Ok(dirs) = HOST_DIRS.lock() else {
        return true;
    };
    let key = comparable_key(path);
    dirs.iter()
        .any(|dir| key_inside(&key, &comparable_key(dir)))
}

fn assert_not_host_dir(canonical: &Path) -> Result<(), HostError> {
    if inside_host_dir(canonical) {
        return Err(HostError::new(
            "ROOT_PATH_PROTECTED",
            "That path is inside this Host's own store and is not reachable through the workspace.",
        ));
    }
    Ok(())
}

const MAX_SEARCH: usize = 50;
// A search walks at most this many files. 1024 stopped halfway through a mid-sized repository and still said "no matches".
const MAX_WALK: usize = 20_000;
const MAX_READ: usize = 64 * 1024;
/// 流式算摘要时一次从句柄读多少。只是读的步子，不是上限。
const STREAM_CHUNK: usize = 1024 * 1024;
// Files a search reads, separately from a whole read: over 64 KiB used to be skipped silently.
const MAX_SEARCH_FILE: usize = 2 * 1024 * 1024;
const EXCERPT: usize = 200;

fn path_hits_hard_sensitive(root: &Path, full: &Path) -> bool {
    let rel = posix_rel(root, full);
    if rel.is_empty() || rel == "." {
        return false;
    }
    let parts: Vec<&str> = rel.split('/').filter(|part| !part.is_empty()).collect();
    hits_hard_sensitive(&parts)
}

/// 只信句柄，不信路径。`O_NOFOLLOW` 让最后一段是符号链接时直接失败，
/// 元数据在同一个句柄上读——不再有第二次按路径解析。
/// 原来是「校验一条路径，再按路径重新读」，两次解析之间最后一段
/// 可以被换成指向根外的链接。
fn open_regular_file(target: &Path) -> Result<(fs::File, u64), HostError> {
    #[cfg(unix)]
    use std::os::unix::fs::OpenOptionsExt;
    #[cfg(windows)]
    use std::os::windows::fs::{MetadataExt, OpenOptionsExt};

    #[cfg(windows)]
    const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;
    #[cfg(windows)]
    const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000;
    #[cfg(windows)]
    const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0000_0400;

    let mut options = fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    options.custom_flags(libc::O_NOFOLLOW);
    #[cfg(windows)]
    options.custom_flags(FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS);

    let handle = options.open(target).map_err(|error| {
        // ELOOP 专指「最后一段是符号链接」，那是逃逸尝试而不是找不到。
        #[cfg(unix)]
        if error.raw_os_error() == Some(libc::ELOOP) {
            return HostError::new("ROOT_PATH_DENIED", "Path is outside the authorized root.");
        }
        let _ = error;
        HostError::new("ROOT_NOT_FOUND", "File was not found.")
    })?;

    let meta = handle
        .metadata()
        .map_err(|_| HostError::new("WORKSPACE_READ_FAILED", "Could not inspect the file."))?;
    #[cfg(windows)]
    if (meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT) != 0 {
        return Err(HostError::new(
            "ROOT_PATH_DENIED",
            "Path is outside the authorized root.",
        ));
    }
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
    Ok((handle, meta.len()))
}

/// 整份读（文本与搜索）。上限由调用方给；超了说清上限，好让调用方改按行窗读。
fn read_whole_file(target: &Path, max: usize) -> Result<Vec<u8>, HostError> {
    use std::io::Read;

    let (mut handle, size) = open_regular_file(target)?;
    if size as usize > max {
        // **换行窗或按字节读，不是这份文件坏了。** 上限写进消息里：
        // 不说的话调用方不知道该切多大，只能一次次试。
        return Err(HostError::new(
            "WORKSPACE_TOO_LARGE",
            format!(
                "That file is {size} bytes, over the {max}-byte limit for one whole read; \
                 read a line window or a byte range instead."
            ),
        ));
    }

    let mut bytes = Vec::with_capacity(size as usize);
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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub durable_key: Option<String>,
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

fn is_safe_root_id(id: &str) -> bool {
    let bytes = id.as_bytes();
    if bytes.is_empty() || bytes.len() > 128 {
        return false;
    }
    if !bytes[0].is_ascii_alphanumeric() {
        return false;
    }
    bytes[1..]
        .iter()
        .all(|b| b.is_ascii_alphanumeric() || matches!(*b, b'.' | b'_' | b'~' | b'-'))
}

fn stable_root_id(canonical: &Path, explicit_id: Option<&str>) -> Result<String, HostError> {
    if let Some(id) = explicit_id {
        if !is_safe_root_id(id) {
            return Err(HostError::new(
                "RUNTIME_OPTIONS_INVALID",
                "Root id must be a non-empty safe identifier.",
            ));
        }
        return Ok(id.to_owned());
    }
    let mut hasher = Sha256::new();
    hasher.update(canonical.to_string_lossy().as_bytes());
    let digest = format!("{:x}", hasher.finalize());
    Ok(format!("root-{}", &digest[..32]))
}

/// 签发一份授权根。IPC `workspace_authorize` 和公开 `authorize_workspace`
/// 都走这里，共用调用方给的那张根表。不传 `id` 时按规范路径派生跨重启/跨进程一致的稳定 id。
pub fn authorize(
    path: String,
    roots: &Mutex<HashMap<String, PathBuf>>,
) -> Result<WorkspaceGrant, HostError> {
    authorize_with_id(path, None, roots)
}

/// 同 [`authorize`]，允许调用方显式指定稳定 `id`（`RT-NEW-01` / `V-P0-05`）。
pub fn authorize_with_id(
    path: String,
    explicit_id: Option<&str>,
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
    assert_not_host_dir(&canonical)?;
    let handle_id = format!("root-{}", Uuid::new_v4());
    let durable_key = stable_root_id(&canonical, explicit_id)?;
    let mut map = roots
        .lock()
        .map_err(|_| HostError::new("WORKSPACE_READ_FAILED", "Host state is poisoned."))?;
    map.insert(handle_id.clone(), canonical.clone());
    Ok(WorkspaceGrant {
        root_ref: ExactRef {
            kind: "authorized-root".to_string(),
            id: handle_id,
            revision: 1,
        },
        display_name: safe_name(&canonical),
        durable_key: Some(durable_key),
    })
}

pub fn list(
    root_ref: ExactRef,
    path: String,
    roots: &Mutex<HashMap<String, PathBuf>>,
) -> Result<WorkspaceList, HostError> {
    let root = root_path(&root_ref, roots)?;
    let target = resolve_path(&root, &path, Access::Read)?;
    let read = fs::read_dir(&target)
        .map_err(|_| HostError::new("ROOT_NOT_FOUND", "Directory was not found."))?;
    // **列举不封顶也不替域层跳过目录**（`HP-24` / `HP-17`，和 Node 侧同一条）：原来只给前 256 条、
    // 还悄悄藏掉 `node_modules`，模型据此断定文件不存在。条数交给工具观察那一层按配置收口；
    // 搜索为了不炸仍跳过那几个目录。按名字排序，同一目录每次列出来一样。
    let mut entries = Vec::new();
    for item in read {
        let item = match item {
            Ok(value) => value,
            Err(_) => continue,
        };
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
    entries.sort_by(|a, b| a.path.cmp(&b.path));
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
    let start = resolve_path(&root, &path, Access::Read)?;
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
        if path_hits_hard_sensitive(&root, file) {
            return true;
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
    use std::io::Read;

    if length < 1 {
        return Err(HostError::new(
            "WORKSPACE_READ_FAILED",
            "A byte read needs a positive length.",
        ));
    }
    let root = root_path(&root_ref, roots)?;
    let target = resolve_path(&root, &path, Access::Read)?;
    // 和文本那条同一个理由：从同一个句柄取，不按路径重新解析。
    // **不再整份读进内存**（`HP-18`）：摘要流式算完整份，只留要的那一块。
    // 这一块多大由调用方的 `length` 说；Host 只把它夹到文件剩下的字节之内。
    let (mut handle, size) = open_regular_file(&target)?;
    let start = offset.min(size);
    let want = length.min(size - start) as usize;
    let mut window = Vec::with_capacity(want);
    let mut hasher = Sha256::new();
    let mut scratch = vec![0u8; STREAM_CHUNK];
    let mut at = 0u64;
    // **只读到打开那一刻量出来的大小**：一份一直有人往后追加的文件，读到 EOF 就永远读不完。
    // 要的那一块上面已经夹到剩下的字节之内，分配不会跟着一个夸大的 `length` 走。
    while at < size {
        let step = scratch.len().min((size - at) as usize);
        let got = match handle.read(&mut scratch[..step]) {
            Ok(0) => break,
            Ok(n) => n,
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => {
                return Err(HostError::new(
                    "WORKSPACE_READ_FAILED",
                    "Could not read the file.",
                ));
            }
        };
        let chunk = &scratch[..got];
        // **摘要按整份算**，不是这一块——它是整份内容的身份。
        hasher.update(chunk);
        let from = start.max(at);
        let to = (start + want as u64).min(at + got as u64);
        if from < to {
            window.extend_from_slice(&chunk[(from - at) as usize..(to - at) as usize]);
        }
        at += got as u64;
    }
    let digest = hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    Ok(WorkspaceBytes {
        bytes: window,
        total_bytes: at,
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

/// 只给集成测试的便捷入口（`testing` 特性）。
#[cfg(feature = "testing")]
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
    let target = resolve_path(&root, &path, Access::Read)?;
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
    resolve_inside_for_write(&root_path(root_ref, roots)?, path)
}

/// 会删、会挪、会改权限的写（`change_path` 的两头，`rm` / `rmdir` / `chmod` 的操作数）：除了
/// [`resolve_for_write`] 那一套，目标是 Host 自己目录的**上级**时也拒——删掉 `.prologue` 就删掉了里面整个
/// Host 存储。和 Node 侧 `resolveForWrite(…, { removal: true })` 同一条规则。
pub fn resolve_for_removal(
    root_ref: &ExactRef,
    path: &str,
    roots: &Mutex<HashMap<String, PathBuf>>,
) -> Result<PathBuf, HostError> {
    resolve_inside_for_removal(&root_path(root_ref, roots)?, path)
}

/// 同 [`resolve_for_removal`]，根已经在手里（命令的路径操作数按它核）。
pub(crate) fn resolve_inside_for_removal(root: &Path, path: &str) -> Result<PathBuf, HostError> {
    let target = resolve_inside_for_write(root, path)?;
    if holds_host_dir(&target) {
        return Err(HostError::new(
            "ROOT_PATH_PROTECTED",
            "That path holds this Host's own store; removing or moving it through the workspace is refused.",
        ));
    }
    Ok(target)
}

/// 逐段向前用 `symlink_metadata` 走过路径每一段，而不是先 `exists()` 再向上回溯：
/// 任何中间或尾部的悬空符号链接、循环链接或指向根外的符号链接都在这里立刻被拦住（`V-P0-03`）。
fn walk_components(root: &Path, normalized: &str, access: Access) -> Result<PathBuf, HostError> {
    if normalized == "." {
        let canonical = fs::canonicalize(root).map_err(|_| {
            HostError::new(
                "ROOT_PATH_DENIED",
                "Authorized root is no longer accessible.",
            )
        })?;
        if !inside(root, &canonical) {
            return Err(HostError::new(
                "ROOT_PATH_DENIED",
                "Path is outside the authorized root.",
            ));
        }
        assert_canonical_unprotected(root, &canonical, access)?;
        return Ok(canonical);
    }
    let segments: Vec<&str> = normalized.split('/').collect();
    let joined = root.join(normalized);
    let mut cur = root.to_path_buf();
    for (index, segment) in segments.iter().enumerate() {
        let next = cur.join(segment);
        match fs::symlink_metadata(&next) {
            Ok(meta) => {
                if meta.file_type().is_symlink() {
                    let target = fs::canonicalize(&next).map_err(|_| {
                        HostError::new("ROOT_PATH_DENIED", "Path is outside the authorized root.")
                    })?;
                    if !inside(root, &target) {
                        return Err(HostError::new(
                            "ROOT_PATH_DENIED",
                            "Path is outside the authorized root.",
                        ));
                    }
                    assert_not_host_dir(&target)?;
                    let mut projected = target.clone();
                    for rest in &segments[index + 1..] {
                        projected.push(rest);
                    }
                    assert_canonical_unprotected(root, &projected, access)?;
                    // 写路径保留末段符号链接路径本身，让 `mutation.rs` 的 `O_NOFOLLOW` 能按 `ROOT_PATH_DENIED` 拒掉。
                    cur = if access == Access::Write && index + 1 == segments.len() {
                        next
                    } else {
                        target
                    };
                } else {
                    assert_not_host_dir(&next)?;
                    cur = next;
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                let mut final_path = cur.clone();
                for rest in &segments[index..] {
                    final_path.push(rest);
                }
                assert_canonical_unprotected(root, &final_path, access)?;
                assert_not_host_dir(&joined)?;
                return if access == Access::Read {
                    Err(HostError::new("ROOT_NOT_FOUND", "Path was not found."))
                } else {
                    Ok(final_path)
                };
            }
            Err(error) if is_not_a_directory(&error) => {
                return if access == Access::Read {
                    Err(HostError::new("ROOT_NOT_FOUND", "Path was not found."))
                } else {
                    Err(HostError::new(
                        "ROOT_PATH_DENIED",
                        "Path is outside the authorized root.",
                    ))
                };
            }
            Err(_) => {
                return Err(HostError::new(
                    "ROOT_PATH_DENIED",
                    "Path is outside the authorized root.",
                ));
            }
        }
    }
    if access == Access::Read
        || !fs::symlink_metadata(&cur)
            .map(|meta| meta.file_type().is_symlink())
            .unwrap_or(false)
    {
        assert_canonical_unprotected(root, &cur, access)?;
    }
    Ok(cur)
}

fn is_not_a_directory(error: &std::io::Error) -> bool {
    if error.kind() == std::io::ErrorKind::NotADirectory {
        return true;
    }
    #[cfg(unix)]
    if error.raw_os_error() == Some(libc::ENOTDIR) {
        return true;
    }
    false
}

/// 同 [`resolve_for_write`]，根已经在手里（命令的路径操作数按它核）。
pub(crate) fn resolve_inside_for_write(root: &Path, path: &str) -> Result<PathBuf, HostError> {
    let normalized = normalize_relative(path, Access::Write)?;
    if normalized == "." {
        return Ok(root.to_path_buf());
    }
    walk_components(root, &normalized, Access::Write)
}

/// 命令的本地脚本（`./scripts/test.sh`、`node_modules/.bin/tsc`）：**按读的规则**在根里找、必须已存在、
/// 必须是普通文件，交出真实路径——指到根外的符号链接在这里就拒（`D-20`）。
pub(crate) fn resolve_script(root: &Path, path: &str) -> Result<PathBuf, HostError> {
    let target = resolve_path(root, path, Access::Read)?;
    open_regular_file(&target)?;
    Ok(target)
}

/// 这一次是读还是写。写的规则最严；读另放开两处只读的位置。
#[derive(Clone, Copy, PartialEq, Eq)]
enum Access {
    Read,
    Write,
}

/// 路径里第一段被保护的元数据；没有就是 `None`。和 JS 侧 `protectedSegmentOf` 同一条规则。
///
/// **写**：两样一律不碰。**读**另放开 `node_modules/` 里的东西和 `.git/HEAD`；
/// `.git` 里别的（`config`、对象库）照旧连读也不行（`HP-17`）。`.prologue` 是项目自己的配置（`W-02`）。
fn protected_segment_of(parts: &[&str], access: Access) -> Option<String> {
    for (index, segment) in parts.iter().enumerate() {
        if !PROTECTED_SEGMENTS
            .iter()
            .any(|protected| segment.eq_ignore_ascii_case(protected))
        {
            continue;
        }
        if access == Access::Read {
            if segment.eq_ignore_ascii_case("node_modules") {
                continue;
            }
            if segment.eq_ignore_ascii_case(".git")
                && index + 2 == parts.len()
                && parts[index + 1] == "HEAD"
            {
                continue;
            }
        }
        return Some((*segment).to_string());
    }
    None
}

fn protected_error(segment: &str, access: Access) -> HostError {
    let verb = if access == Access::Read {
        "readable"
    } else {
        "writable"
    };
    HostError::new(
        "ROOT_PATH_PROTECTED",
        format!(
            "\"{segment}\" holds engine or VCS metadata and is not {verb} through the workspace."
        ),
    )
}

fn assert_canonical_unprotected(
    root: &Path,
    canonical: &Path,
    access: Access,
) -> Result<(), HostError> {
    let Ok(rel) = canonical.strip_prefix(root) else {
        return Err(HostError::new(
            "ROOT_PATH_DENIED",
            "Path is outside the authorized root.",
        ));
    };
    // 按**真实路径**再判一次：`.git/HEAD` 是链到 `.git/config` 的符号链接时，这里拦得住。
    let parts: Vec<String> = rel
        .components()
        .filter_map(|component| match component {
            std::path::Component::Normal(part) => Some(part.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect();
    let parts: Vec<&str> = parts.iter().map(String::as_str).collect();
    if let Some(segment) = protected_segment_of(&parts, access) {
        return Err(protected_error(&segment, access));
    }
    // 硬敏感也按真实路径再判（`C-03`）：域那一侧只看得见点名的路径，`dist/cfg` 链到 `../.env` 时它看不出来。
    if hits_hard_sensitive(&parts) {
        return Err(HostError::new(
            "ROOT_PATH_PROTECTED",
            "That path resolves to a credential file and is not reachable through the workspace.",
        ));
    }
    assert_not_host_dir(canonical)
}

fn resolve_path(root: &Path, relative: &str, access: Access) -> Result<PathBuf, HostError> {
    let normalized = normalize_relative(relative, access)?;
    walk_components(root, &normalized, access)
}

fn normalize_relative(relative: &str, access: Access) -> Result<String, HostError> {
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
        parts.push(segment);
    }
    // 受保护的元数据。**理由要诚实**：这条路径在根里，它是被保护的，不是「越根」。
    if let Some(segment) = protected_segment_of(&parts, access) {
        return Err(protected_error(&segment, access));
    }
    // 硬敏感路径在规范化阶段即拦截（`C-03`），避免新建尚不存在的 `.env` / `.ssh/id_rsa` 绕过 `canonicalize` 检查。
    if !parts.is_empty() && hits_hard_sensitive(&parts) {
        return Err(HostError::new(
            "ROOT_PATH_PROTECTED",
            "That path resolves to a credential file and is not reachable through the workspace.",
        ));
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
        if path_hits_hard_sensitive(root, &path) {
            continue;
        }
        let meta = match item.file_type() {
            Ok(value) => value,
            Err(_) => continue,
        };
        if meta.is_dir() {
            if let Ok(canonical) = fs::canonicalize(&path)
                && inside(root, &canonical)
                && !inside_host_dir(&canonical)
                && !path_hits_hard_sensitive(root, &canonical)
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

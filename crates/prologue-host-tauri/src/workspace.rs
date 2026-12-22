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
pub(crate) const HARD_SENSITIVE: [&str; 23] = [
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
    ".config/gcloud",
    ".azure",
    ".gnupg",
    ".vault-token",
    ".terraform.d",
    ".config/git/credentials",
    ".cargo/credentials",
    ".cargo/credentials.toml",
];

/// 这条路径有没有一段撞在硬敏感名单上。和 JS 侧 `hitsHardSensitive` 同一条判据：`.env.<环境>` 算、模板
/// （`.example` / `.sample` / `.template`）不算；`.pem` 算，公认的公开证书名和名字带 `pub` 的不算。
pub(crate) fn hits_hard_sensitive(parts: &[&str]) -> bool {
    if parts.len() > 1 {
        for name in HARD_SENSITIVE.iter().filter(|name| name.contains('/')) {
            let matches = |window: &[&str]| {
                window
                    .iter()
                    .zip(name.split('/'))
                    .all(|(part, expected)| part.eq_ignore_ascii_case(expected))
            };
            if parts.windows(name.split('/').count()).any(matches) {
                return true;
            }
        }
    }
    parts.iter().any(|raw| {
        let part = raw.to_lowercase();
        if part.starts_with(".env.") {
            return ![".example", ".sample", ".template"]
                .iter()
                .any(|suffix| part.ends_with(suffix));
        }
        if part.ends_with(".pem") {
            // `cacert.pem` is the public CA bundle of certifi and curl; unpacked to a temporary file it has a random prefix.
            return !["cert.pem", "ca.pem", "chain.pem", "fullchain.pem"].contains(&part.as_str())
                && !part.contains("pub")
                && !part.ends_with("cacert.pem");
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

/// 流式算摘要时一次从句柄读多少。只是读的步子，不是上限。
const STREAM_CHUNK: usize = 1024 * 1024;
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

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceGrant {
    #[serde(rename = "ref")]
    pub root_ref: ExactRef,
    pub display_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub durable_key: Option<String>,
    pub lease_key: String,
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
pub struct WorkspaceFile {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub range: Option<TextRange>,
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

fn canonical_root_key(canonical: &Path) -> String {
    let mut hasher = Sha256::new();
    hasher.update(canonical.to_string_lossy().as_bytes());
    let digest = format!("{:x}", hasher.finalize());
    format!("root-{}", &digest[..32])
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
    if explicit_id.is_some_and(|id| !is_safe_root_id(id)) {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "Root id must be a non-empty safe identifier.",
        ));
    }
    let handle_id = format!("root-{}", Uuid::new_v4());
    let lease_key = canonical_root_key(&canonical);
    let durable_key = explicit_id.unwrap_or(&lease_key).to_owned();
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
        lease_key,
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
    // 按名字排序，同一目录每次列出来一样。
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
pub(crate) fn open_intake(root: &Path, path: &str) -> Result<(fs::File, u64), HostError> {
    open_regular_file(&resolve_path(root, path, Access::Read)?)
}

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
        "txt" => "text/plain",
        "md" | "markdown" => "text/markdown",
        "json" => "application/json",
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

#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LineOrigin {
    Head,
    Tail,
}

#[derive(Clone, Copy, serde::Deserialize)]
pub struct TextWindow {
    pub from: LineOrigin,
    #[serde(default)]
    pub skip: usize,
    pub take: usize,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TextRange {
    pub first_line: usize,
    pub last_line: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub partial_first_line: Option<bool>,
    pub total_lines: usize,
    pub truncated: bool,
}

/// The output range and the hash are derived from the same stream. Keeping an
/// unrequested line is only necessary in a tail window, until a newer line arrives.
struct LineSelection {
    window: TextWindow,
    lines: std::collections::VecDeque<String>,
    current: String,
    total: usize,
}

impl LineSelection {
    fn new(window: TextWindow) -> Result<Self, HostError> {
        if window.take == 0 || window.skip == usize::MAX {
            return Err(HostError::new(
                "RUNTIME_OPTIONS_INVALID",
                "Invalid line window.",
            ));
        }
        Ok(Self {
            window,
            lines: Default::default(),
            current: String::new(),
            total: 0,
        })
    }

    fn push(&mut self, chunk: &str) {
        let keep = self.window.skip.saturating_add(self.window.take);
        let tail = matches!(self.window.from, LineOrigin::Tail);
        for part in chunk.split_inclusive('\n') {
            let retain = tail || (self.window.skip..keep).contains(&self.total);
            if retain {
                self.current
                    .push_str(part.strip_suffix('\n').unwrap_or(part));
            }
            if part.ends_with('\n') {
                if retain {
                    if self.lines.len() == keep {
                        self.lines.pop_front();
                    }
                    self.lines.push_back(std::mem::take(&mut self.current));
                }
                self.total += 1;
            }
        }
    }

    fn finish(mut self, unterminated: bool) -> (String, Option<TextRange>) {
        if unterminated {
            self.push("\n");
        }
        let start = match self.window.from {
            LineOrigin::Head => self.window.skip,
            LineOrigin::Tail => {
                let start = self.total - self.lines.len();
                self.lines
                    .truncate(self.lines.len().saturating_sub(self.window.skip));
                start
            }
        };
        let range = TextRange {
            total_lines: self.total,
            first_line: start + 1,
            last_line: start + self.lines.len(),
            partial_first_line: None,
            truncated: self.lines.len() < self.total,
        };
        (self.lines.make_contiguous().join("\n"), Some(range))
    }
}

#[cfg(feature = "testing")]
pub fn read_text_up_to(
    root_ref: ExactRef,
    path: String,
    max_bytes: Option<u64>,
    roots: &Mutex<HashMap<String, PathBuf>>,
) -> Result<WorkspaceFile, HostError> {
    read_text_selection(root_ref, path, max_bytes, None, None, roots)
}

pub fn read_text_selection(
    root_ref: ExactRef,
    path: String,
    max_bytes: Option<u64>,
    lines: Option<TextWindow>,
    preview_bytes: Option<u64>,
    roots: &Mutex<HashMap<String, PathBuf>>,
) -> Result<WorkspaceFile, HostError> {
    use std::io::Read;

    let root = root_path(&root_ref, roots)?;
    let target = resolve_path(&root, &path, Access::Read)?;
    let (mut handle, size) = open_regular_file(&target)?;
    if let Some(max) = max_bytes.filter(|max| size > *max) {
        return Err(HostError::new(
            "WORKSPACE_TOO_LARGE",
            format!(
                "That file is {size} bytes, over the {max}-byte limit for one whole read. Try a line window or byte range."
            ),
        ));
    }
    let not_text = || {
        HostError::new(
            "WORKSPACE_NOT_TEXT",
            "That file is not text. Read it as a resource instead.",
        )
    };
    let read_error = || HostError::new("WORKSPACE_READ_FAILED", "Could not read the entire file.");
    let mut selection = lines.map(LineSelection::new).transpose()?;
    let preview = preview_bytes.filter(|max| *max < size);
    let mut hasher = Sha256::new();
    let mut text = String::new();
    let mut newlines = 0;
    let mut unterminated = false;
    let mut scratch = vec![0u8; size.min(STREAM_CHUNK as u64) as usize];
    let mut offset = 0;
    let mut carry = 0;
    while offset < size {
        let step = (size - offset).min((scratch.len() - carry) as u64) as usize;
        let got = match handle.read(&mut scratch[carry..carry + step]) {
            Ok(0) => return Err(read_error()),
            Ok(n) => n,
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => return Err(read_error()),
        };
        hasher.update(&scratch[carry..carry + got]);
        let bytes = &scratch[..carry + got];
        if bytes.contains(&0) {
            return Err(not_text());
        }
        // Hold only an unfinished UTF-8 sequence across reads. It was already hashed.
        let valid = match std::str::from_utf8(bytes) {
            Ok(chunk) => chunk,
            Err(e) if e.error_len().is_none() => {
                std::str::from_utf8(&bytes[..e.valid_up_to()]).map_err(|_| not_text())?
            }
            Err(_) => return Err(not_text()),
        };
        if !valid.is_empty() {
            unterminated = !valid.ends_with('\n');
        }
        if let Some(ref mut window) = selection {
            window.push(valid);
        } else {
            let shown = if let Some(max) = preview {
                newlines += valid.bytes().filter(|b| *b == b'\n').count();
                let remaining = max.saturating_sub(offset - carry as u64);
                &valid[..valid.floor_char_boundary(remaining.min(valid.len() as u64) as usize)]
            } else {
                valid
            };
            text.try_reserve(shown.len()).map_err(|_| {
                HostError::new(
                    "WORKSPACE_TOO_LARGE",
                    "The selection does not fit in memory. Try a line window.",
                )
            })?;
            text.push_str(shown);
        }
        let valid_len = valid.len();
        carry = bytes.len() - valid_len;
        if carry > 0 {
            scratch.copy_within(valid_len..valid_len + carry, 0);
        }
        offset += got as u64;
    }
    if carry != 0 {
        return Err(not_text());
    }
    if handle.metadata().map_err(|_| read_error())?.len() != size {
        return Err(read_error());
    }
    let (text, range) = if let Some(window) = selection {
        window.finish(unterminated)
    } else if preview.is_some() {
        let complete_lines = text.bytes().filter(|b| *b == b'\n').count();
        let last_line = complete_lines.max(usize::from(!text.is_empty()));
        if let Some(end) = text.rfind('\n') {
            text.truncate(end);
        }
        (
            text,
            Some(TextRange {
                first_line: 1,
                last_line,
                partial_first_line: (complete_lines == 0).then_some(true),
                total_lines: newlines + usize::from(unterminated),
                truncated: true,
            }),
        )
    } else {
        (text, None)
    };
    Ok(WorkspaceFile {
        path: posix_rel(&root, &target),
        text,
        range,
        digest: format!("{:x}", hasher.finalize()),
    })
}

pub(crate) fn root_path(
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
    removable(resolve_inside_for_write(
        &root_path(root_ref, roots)?,
        path,
    )?)
}

/// 命令的路径操作数：同 [`resolve_for_removal`]，根已经在手里，另可动工作区自己的 `node_modules`。
pub(crate) fn resolve_command_operand(root: &Path, path: &str) -> Result<PathBuf, HostError> {
    let normalized = normalize_relative(path, Access::Command)?;
    removable(walk_components(root, &normalized, Access::Command)?)
}

fn removable(target: PathBuf) -> Result<PathBuf, HostError> {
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
    let canonical = fs::canonicalize(root).map_err(|_| {
        HostError::new(
            "ROOT_PATH_DENIED",
            "Authorized root is no longer accessible.",
        )
    })?;
    if canonical != root || !canonical.is_dir() {
        return Err(HostError::new(
            "ROOT_PATH_DENIED",
            "The folder no longer resolves to its authorized path.",
        ));
    }
    assert_not_host_dir(&canonical)?;
    if normalized == "." {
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
                    cur = if access != Access::Read && index + 1 == segments.len() {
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
    /// 隔离命令点名要删改的路径（`rm` / `rmdir` / `chmod` 的操作数）：能动工作区自己的 `node_modules`。
    Command,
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
        if access != Access::Write && segment.eq_ignore_ascii_case("node_modules") {
            continue;
        }
        if access == Access::Read {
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

pub(crate) fn change_path(root: &Path, path: &Path) -> Option<String> {
    let relative = path
        .strip_prefix(root)
        .ok()?
        .to_str()?
        .replace(std::path::MAIN_SEPARATOR, "/");
    if relative.is_empty()
        || relative.contains('\\')
        || normalize_relative(&relative, Access::Read).ok()? != relative
    {
        return None;
    }
    let mut current = root.to_path_buf();
    for part in relative.split('/') {
        current.push(part);
        if current.is_symlink() {
            return None;
        }
    }
    assert_canonical_unprotected(root, path, Access::Read).ok()?;
    Some(relative)
}

fn resolve_path(root: &Path, relative: &str, access: Access) -> Result<PathBuf, HostError> {
    let normalized = normalize_relative(relative, access)?;
    walk_components(root, &normalized, access)
}

pub(crate) fn windows_file_segment(segment: &str) -> bool {
    if segment.ends_with(['.', ' ']) || segment.chars().any(|c| c < ' ' || r#"<>:"|?*"#.contains(c))
    {
        return false;
    }
    let stem = segment
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    !matches!(
        stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) && !stem
        .strip_prefix("COM")
        .or_else(|| stem.strip_prefix("LPT"))
        .is_some_and(|n| n.chars().count() == 1 && "123456789¹²³".contains(n))
}

#[test]
fn windows_workspace_names_distinguish_devices_and_real_files() {
    for name in [
        "a:alternate",
        "a.",
        "folder ",
        "con.txt",
        "PRN",
        "COM3",
        "lpt²",
        "file?.ts",
    ] {
        assert!(!windows_file_segment(name), "{name}");
    }
    for name in [
        "商品.txt",
        "context",
        "auxiliary",
        "COM10",
        "lpt-sample",
        "real file",
    ] {
        assert!(windows_file_segment(name), "{name}");
    }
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
        if segment == ".." || (cfg!(windows) && !windows_file_segment(segment)) {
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

fn safe_name(path: &Path) -> String {
    path.file_name()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty() && !value.contains('/') && !value.contains('\\'))
        .unwrap_or("project")
        .to_string()
}

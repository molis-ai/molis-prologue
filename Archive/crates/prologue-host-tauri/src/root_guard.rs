//! Host-internal execution-time path guard. No public export, no IPC, no I/O
//! beyond metadata and canonicalization.

#![allow(dead_code)]

use std::{
    fmt, fs,
    path::{Component, Path, PathBuf},
};

use prologue_host_contract::sha256_digest;

const MAX_SEGMENTS: usize = 256;
const MAX_SEGMENT_BYTES: usize = 255;
const MAX_SEGMENT_TOTAL_BYTES: usize = 4096;
const BOUNDED_SIZE_MAX: u64 = 1_048_576;
const POLICY_TARGET_PREFIX: &str = "prologue-policy-target-v1\0";
const OPAQUE_PATH_IDENTITY_PREFIX: &str = "prologue-opaque-path-identity-v1\0";

const SYSTEM_SENSITIVE: &[&str] = &[
    "/bin",
    "/sbin",
    "/usr",
    "/etc",
    "/dev",
    "/private/etc",
    "/private/var/root",
    "/System",
    "/Library",
    "/proc",
    "/sys",
];

const HOME_CREDENTIAL_RELATIVE: &[&[&str]] = &[
    &[".ssh"],
    &[".aws"],
    &[".gnupg"],
    &[".kube"],
    &[".config", "gcloud"],
    &["Library", "Keychains"],
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum RootPurpose {
    AgentWorkspace,
    ReadContext,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum RootCapability {
    Read,
    Write,
    Execute,
}

impl RootCapability {
    fn as_str(self) -> &'static str {
        match self {
            Self::Read => "read",
            Self::Write => "write",
            Self::Execute => "execute",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum PathAssertMode {
    Existing,
    CreateLeaf,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum OpaquePathKind {
    File,
    Directory,
    AbsentLeaf,
}

impl OpaquePathKind {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::File => "file",
            Self::Directory => "directory",
            Self::AbsentLeaf => "absent-leaf",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum OpaquePathSizeClass {
    Empty,
    Bounded,
    Large,
}

impl OpaquePathSizeClass {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Empty => "empty",
            Self::Bounded => "bounded",
            Self::Large => "large",
        }
    }
}

#[derive(Clone)]
pub(crate) struct HostPrivateGrant {
    pub id: String,
    pub revision: u32,
    pub purpose: RootPurpose,
    pub capabilities: Vec<RootCapability>,
    pub canonical_root: PathBuf,
    pub revoked: bool,
}

/// Crate-private re-read seam. Future same-command executor binds this to the
/// process-private grant row; this module does not own a second grant store.
pub(crate) trait GrantSnapshotProvider {
    fn current(&self) -> Option<HostPrivateGrant>;
}

pub(crate) struct FrozenGrantSnapshot {
    pub grant: Option<HostPrivateGrant>,
}

impl GrantSnapshotProvider for FrozenGrantSnapshot {
    fn current(&self) -> Option<HostPrivateGrant> {
        self.grant.clone()
    }
}

pub(crate) struct CallbackGrantSnapshot<F> {
    callback: F,
}

impl<F> CallbackGrantSnapshot<F>
where
    F: Fn() -> Option<HostPrivateGrant>,
{
    pub(crate) fn new(callback: F) -> Self {
        Self { callback }
    }
}

impl<F> GrantSnapshotProvider for CallbackGrantSnapshot<F>
where
    F: Fn() -> Option<HostPrivateGrant>,
{
    fn current(&self) -> Option<HostPrivateGrant> {
        (self.callback)()
    }
}

impl<F> GrantSnapshotProvider for F
where
    F: Fn() -> Option<HostPrivateGrant>,
{
    fn current(&self) -> Option<HostPrivateGrant> {
        self()
    }
}

pub(crate) struct GuardedPath {
    host_path: PathBuf,
    pub root_id: String,
    pub grant_revision: u32,
    pub kind: OpaquePathKind,
    pub size_class: OpaquePathSizeClass,
    pub mtime_ms: Option<u64>,
    pub identity_fingerprint: String,
    pub safe_relative_display: String,
}

impl GuardedPath {
    pub(crate) fn host_path(&self) -> &Path {
        &self.host_path
    }
}

impl fmt::Debug for GuardedPath {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("GuardedPath")
            .field("root_id", &self.root_id)
            .field("grant_revision", &self.grant_revision)
            .field("kind", &self.kind)
            .field("size_class", &self.size_class)
            .field("mtime_ms", &self.mtime_ms)
            .field("identity_fingerprint", &self.identity_fingerprint)
            .field("safe_relative_display", &self.safe_relative_display)
            .finish_non_exhaustive()
    }
}

#[derive(Clone, PartialEq, Eq)]
pub(crate) struct PathGuardError {
    pub code: &'static str,
    pub category: &'static str,
    pub retryable: bool,
    pub recovery: &'static str,
    pub root_id: Option<String>,
    pub expected_revision: Option<u32>,
    pub actual_revision: Option<u32>,
}

impl PathGuardError {
    fn new(code: &'static str) -> Self {
        let (category, retryable, recovery) = match code {
            "ROOT_INPUT_INVALID" => ("validation", false, "none"),
            "ROOT_GRANT_REQUIRED" => ("policy", true, "reauth"),
            "ROOT_GRANT_REVOKED" => ("policy", true, "reauth"),
            "ROOT_REVISION_CONFLICT" => ("conflict", true, "inspect/reauth"),
            "PATH_OUTSIDE_ROOT" => ("policy", false, "none"),
            "PATH_STALE" => ("conflict", true, "resume"),
            "PATH_UNSUPPORTED_TYPE" => ("validation", false, "none"),
            _ => ("validation", false, "none"),
        };
        Self {
            code,
            category,
            retryable,
            recovery,
            root_id: None,
            expected_revision: None,
            actual_revision: None,
        }
    }

    fn with_grant(mut self, grant: &HostPrivateGrant) -> Self {
        self.root_id = Some(grant.id.clone());
        self
    }

    fn with_revisions(mut self, expected: u32, actual: u32) -> Self {
        self.expected_revision = Some(expected);
        self.actual_revision = Some(actual);
        self
    }
}

impl fmt::Debug for PathGuardError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("PathGuardError")
            .field("code", &self.code)
            .field("category", &self.category)
            .field("retryable", &self.retryable)
            .field("recovery", &self.recovery)
            .field("root_id", &self.root_id)
            .field("expected_revision", &self.expected_revision)
            .field("actual_revision", &self.actual_revision)
            .finish()
    }
}

impl fmt::Display for PathGuardError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.code)
    }
}

pub(crate) fn assert_path(
    grant: Option<&HostPrivateGrant>,
    expected_revision: u32,
    required: RootCapability,
    relative_segments: &[String],
    target_fingerprint: &str,
    mode: PathAssertMode,
    live: &dyn GrantSnapshotProvider,
) -> Result<GuardedPath, PathGuardError> {
    validate_segments(relative_segments)?;
    let grant = match grant {
        Some(grant) => grant,
        None => return Err(PathGuardError::new("ROOT_GRANT_REQUIRED")),
    };
    check_grant(grant, expected_revision, required)?;

    #[cfg(not(target_os = "macos"))]
    {
        let _ = (mode, target_fingerprint, live);
        return Err(PathGuardError::new("PATH_UNSUPPORTED_TYPE").with_grant(grant));
    }

    #[cfg(target_os = "macos")]
    {
        assert_path_macos(
            grant,
            expected_revision,
            required,
            relative_segments,
            target_fingerprint,
            mode,
            live,
        )
    }
}

#[cfg(target_os = "macos")]
fn assert_path_macos(
    grant: &HostPrivateGrant,
    expected_revision: u32,
    required: RootCapability,
    relative_segments: &[String],
    target_fingerprint: &str,
    mode: PathAssertMode,
    live: &dyn GrantSnapshotProvider,
) -> Result<GuardedPath, PathGuardError> {
    assert_root_identity(&grant.canonical_root).map_err(|error| error.with_grant(grant))?;
    let first = walk_no_follow(&grant.canonical_root, relative_segments, mode)
        .map_err(|error| error.with_grant(grant))?;
    if !is_strict_descendant(&first.composed, &grant.canonical_root) {
        return Err(PathGuardError::new("PATH_OUTSIDE_ROOT").with_grant(grant));
    }
    if is_sensitive_path(&grant.canonical_root) || is_sensitive_path(&first.composed) {
        return Err(PathGuardError::new("PATH_OUTSIDE_ROOT").with_grant(grant));
    }
    let computed = policy_target_fingerprint(&grant.id, grant.revision, relative_segments)
        .map_err(|error| error.with_grant(grant))?;
    if computed != target_fingerprint {
        return Err(PathGuardError::new("PATH_STALE").with_grant(grant));
    }

    let live_grant = live
        .current()
        .ok_or_else(|| PathGuardError::new("PATH_STALE").with_grant(grant))?;
    if live_grant.revoked
        || live_grant.revision != grant.revision
        || live_grant.revision != expected_revision
        || live_grant.id != grant.id
        || live_grant.purpose != grant.purpose
        || live_grant.capabilities != grant.capabilities
        || path_bytes(&live_grant.canonical_root) != path_bytes(&grant.canonical_root)
        || !capability_allowed(&live_grant, required)
    {
        return Err(PathGuardError::new("PATH_STALE").with_grant(grant));
    }
    assert_root_identity(&live_grant.canonical_root).map_err(|error| error.with_grant(grant))?;
    if is_sensitive_path(&live_grant.canonical_root) {
        return Err(PathGuardError::new("PATH_OUTSIDE_ROOT").with_grant(grant));
    }

    // Second walk errors and physical-fact drift are uniformly PATH_STALE so
    // Policy-then-swap cannot return the first walk's facts.
    let second = match walk_no_follow(&live_grant.canonical_root, relative_segments, mode) {
        Ok(walked) => walked,
        Err(_) => return Err(PathGuardError::new("PATH_STALE").with_grant(grant)),
    };
    if !is_strict_descendant(&second.composed, &live_grant.canonical_root) {
        return Err(PathGuardError::new("PATH_OUTSIDE_ROOT").with_grant(grant));
    }
    if is_sensitive_path(&second.composed) {
        return Err(PathGuardError::new("PATH_OUTSIDE_ROOT").with_grant(grant));
    }
    if second.facts != first.facts {
        return Err(PathGuardError::new("PATH_STALE").with_grant(grant));
    }
    let identity = identity_fingerprint(
        &live_grant.id,
        live_grant.revision,
        relative_segments,
        &second.facts,
    );
    Ok(GuardedPath {
        host_path: second.composed,
        root_id: live_grant.id,
        grant_revision: live_grant.revision,
        kind: second.facts.kind,
        size_class: size_class(second.facts.size),
        mtime_ms: second.facts.mtime_ms,
        identity_fingerprint: identity,
        safe_relative_display: safe_relative_display(relative_segments),
    })
}

fn validate_segments(segments: &[String]) -> Result<(), PathGuardError> {
    if !(1..=MAX_SEGMENTS).contains(&segments.len()) {
        return Err(PathGuardError::new("ROOT_INPUT_INVALID"));
    }
    let mut total_bytes = 0usize;
    for segment in segments {
        if !valid_segment_shape(segment) {
            return Err(PathGuardError::new("ROOT_INPUT_INVALID"));
        }
        if is_reserved_device_name(segment) {
            return Err(PathGuardError::new("PATH_UNSUPPORTED_TYPE"));
        }
        total_bytes = total_bytes.saturating_add(segment.len());
        if total_bytes > MAX_SEGMENT_TOTAL_BYTES {
            return Err(PathGuardError::new("ROOT_INPUT_INVALID"));
        }
    }
    Ok(())
}

fn valid_segment_shape(segment: &str) -> bool {
    let bytes = segment.len();
    if !(1..=MAX_SEGMENT_BYTES).contains(&bytes) {
        return false;
    }
    if segment == "." || segment == ".." {
        return false;
    }
    if segment.contains('/') || segment.contains('\\') || segment.contains('\0') {
        return false;
    }
    if segment.chars().any(char::is_control) {
        return false;
    }
    is_nfc(segment)
}

fn is_reserved_device_name(segment: &str) -> bool {
    let upper = segment.to_ascii_uppercase();
    matches!(
        upper.as_str(),
        "NUL"
            | "CON"
            | "PRN"
            | "AUX"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    )
}

fn check_grant(
    grant: &HostPrivateGrant,
    expected_revision: u32,
    required: RootCapability,
) -> Result<(), PathGuardError> {
    if grant.revoked {
        return Err(PathGuardError::new("ROOT_GRANT_REVOKED").with_grant(grant));
    }
    if grant.revision != expected_revision {
        return Err(PathGuardError::new("ROOT_REVISION_CONFLICT")
            .with_grant(grant)
            .with_revisions(expected_revision, grant.revision));
    }
    if !capability_allowed(grant, required) {
        return Err(PathGuardError::new("ROOT_GRANT_REQUIRED").with_grant(grant));
    }
    Ok(())
}

fn capability_allowed(grant: &HostPrivateGrant, required: RootCapability) -> bool {
    match grant.purpose {
        RootPurpose::ReadContext => {
            required == RootCapability::Read
                && grant.capabilities.as_slice() == [RootCapability::Read]
        }
        RootPurpose::AgentWorkspace => {
            let tuple_ok = matches!(
                grant.capabilities.as_slice(),
                [RootCapability::Read]
                    | [RootCapability::Read, RootCapability::Write]
                    | [
                        RootCapability::Read,
                        RootCapability::Write,
                        RootCapability::Execute
                    ]
            );
            tuple_ok && grant.capabilities.contains(&required)
        }
    }
}

fn assert_root_identity(root: &Path) -> Result<(), PathGuardError> {
    let metadata = fs::symlink_metadata(root).map_err(|_| PathGuardError::new("PATH_STALE"))?;
    if metadata.file_type().is_symlink() || !metadata.is_dir() {
        return Err(PathGuardError::new("PATH_STALE"));
    }
    let canonical = fs::canonicalize(root).map_err(|_| PathGuardError::new("PATH_STALE"))?;
    if path_bytes(&canonical) != path_bytes(root) {
        return Err(PathGuardError::new("PATH_STALE"));
    }
    if is_filesystem_root(root) || is_sensitive_path(root) {
        return Err(PathGuardError::new("PATH_OUTSIDE_ROOT"));
    }
    Ok(())
}

struct Walked {
    composed: PathBuf,
    facts: LeafFacts,
}

#[derive(Clone, Copy, PartialEq, Eq)]
struct LeafFacts {
    kind: OpaquePathKind,
    dev: u64,
    ino: u64,
    size: u64,
    mtime_ms: Option<u64>,
}

fn walk_no_follow(
    root: &Path,
    segments: &[String],
    mode: PathAssertMode,
) -> Result<Walked, PathGuardError> {
    let mut current = root.to_path_buf();
    let last = segments.len() - 1;
    let mut parent_facts: Option<(u64, u64)> =
        unix_dev_ino(&fs::symlink_metadata(root).map_err(|_| PathGuardError::new("PATH_STALE"))?);
    for (index, segment) in segments.iter().enumerate() {
        current.push(segment);
        let is_leaf = index == last;
        match fs::symlink_metadata(&current) {
            Ok(metadata) => {
                if metadata.file_type().is_symlink() {
                    return Err(PathGuardError::new("PATH_OUTSIDE_ROOT"));
                }
                if is_special_file(&metadata) || is_dev_subtree(&current) {
                    return Err(PathGuardError::new("PATH_UNSUPPORTED_TYPE"));
                }
                if is_leaf {
                    match mode {
                        PathAssertMode::Existing => {
                            let kind = if metadata.is_file() {
                                OpaquePathKind::File
                            } else if metadata.is_dir() {
                                OpaquePathKind::Directory
                            } else {
                                return Err(PathGuardError::new("PATH_UNSUPPORTED_TYPE"));
                            };
                            confirm_canonical(&current)?;
                            let (dev, ino) = unix_dev_ino(&metadata)
                                .ok_or_else(|| PathGuardError::new("PATH_STALE"))?;
                            return Ok(Walked {
                                composed: current,
                                facts: LeafFacts {
                                    kind,
                                    dev,
                                    ino,
                                    size: metadata.len(),
                                    mtime_ms: mtime_millis(&metadata),
                                },
                            });
                        }
                        PathAssertMode::CreateLeaf => {
                            return Err(PathGuardError::new("PATH_STALE"));
                        }
                    }
                }
                if !metadata.is_dir() {
                    return Err(PathGuardError::new("PATH_STALE"));
                }
                parent_facts = unix_dev_ino(&metadata);
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                if is_leaf && mode == PathAssertMode::CreateLeaf {
                    let parent = current
                        .parent()
                        .ok_or_else(|| PathGuardError::new("PATH_STALE"))?;
                    confirm_canonical(parent)?;
                    let (dev, ino) =
                        parent_facts.ok_or_else(|| PathGuardError::new("PATH_STALE"))?;
                    return Ok(Walked {
                        composed: current,
                        facts: LeafFacts {
                            kind: OpaquePathKind::AbsentLeaf,
                            dev,
                            ino,
                            size: 0,
                            mtime_ms: None,
                        },
                    });
                }
                return Err(PathGuardError::new("PATH_STALE"));
            }
            Err(_) => return Err(PathGuardError::new("PATH_STALE")),
        }
    }
    Err(PathGuardError::new("PATH_STALE"))
}

fn confirm_canonical(path: &Path) -> Result<(), PathGuardError> {
    let canonical = fs::canonicalize(path).map_err(|_| PathGuardError::new("PATH_STALE"))?;
    if path_bytes(&canonical) != path_bytes(path) {
        return Err(PathGuardError::new("PATH_STALE"));
    }
    Ok(())
}

fn is_special_file(metadata: &fs::Metadata) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::FileTypeExt;
        let file_type = metadata.file_type();
        file_type.is_char_device()
            || file_type.is_block_device()
            || file_type.is_fifo()
            || file_type.is_socket()
    }
    #[cfg(not(unix))]
    {
        let _ = metadata;
        true
    }
}

fn unix_dev_ino(metadata: &fs::Metadata) -> Option<(u64, u64)> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        Some((metadata.dev(), metadata.ino()))
    }
    #[cfg(not(unix))]
    {
        let _ = metadata;
        None
    }
}

fn mtime_millis(metadata: &fs::Metadata) -> Option<u64> {
    metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
        .and_then(|duration| u64::try_from(duration.as_millis()).ok())
}

fn is_strict_descendant(target: &Path, root: &Path) -> bool {
    let root_components: Vec<Component<'_>> = root.components().collect();
    let target_components: Vec<Component<'_>> = target.components().collect();
    target_components.len() > root_components.len()
        && target_components.starts_with(&root_components)
}

fn is_filesystem_root(path: &Path) -> bool {
    let components: Vec<Component<'_>> = path.components().collect();
    components.len() == 1 && matches!(components[0], Component::RootDir)
}

fn is_component_prefix(path: &Path, prefix: &Path) -> bool {
    let path_components: Vec<Component<'_>> = path.components().collect();
    let prefix_components: Vec<Component<'_>> = prefix.components().collect();
    !prefix_components.is_empty() && path_components.starts_with(&prefix_components)
}

fn is_dev_subtree(path: &Path) -> bool {
    is_component_prefix(path, Path::new("/dev"))
}

fn is_sensitive_path(path: &Path) -> bool {
    if is_filesystem_root(path) {
        return true;
    }
    if SYSTEM_SENSITIVE
        .iter()
        .any(|prefix| is_component_prefix(path, Path::new(prefix)))
    {
        return true;
    }
    match std::env::var_os("HOME") {
        Some(home) if !home.is_empty() => HOME_CREDENTIAL_RELATIVE.iter().any(|relative| {
            let mut prefix = PathBuf::from(&home);
            for part in *relative {
                prefix.push(part);
            }
            is_component_prefix(path, &prefix)
        }),
        _ => false,
    }
}

fn policy_target_fingerprint(
    root_id: &str,
    revision: u32,
    segments: &[String],
) -> Result<String, PathGuardError> {
    let id_json =
        serde_json::to_string(root_id).map_err(|_| PathGuardError::new("ROOT_INPUT_INVALID"))?;
    let segments_json =
        serde_json::to_string(segments).map_err(|_| PathGuardError::new("ROOT_INPUT_INVALID"))?;
    let json = format!(
        "{{\"kind\":\"path\",\"rootRef\":{{\"kind\":\"authorized-root\",\"id\":{id_json},\"revision\":{revision}}},\"relativeSegments\":{segments_json}}}"
    );
    let mut preimage = Vec::with_capacity(POLICY_TARGET_PREFIX.len() + json.len());
    preimage.extend_from_slice(POLICY_TARGET_PREFIX.as_bytes());
    preimage.extend_from_slice(json.as_bytes());
    Ok(sha256_digest(&preimage))
}

fn identity_fingerprint(
    root_id: &str,
    revision: u32,
    segments: &[String],
    facts: &LeafFacts,
) -> String {
    let mtime = facts.mtime_ms.unwrap_or(0);
    let preimage = format!(
        "{OPAQUE_PATH_IDENTITY_PREFIX}{root_id}\0{revision}\0{}\0{}\0{}\0{}\0{}\0{mtime}",
        safe_relative_display(segments),
        facts.kind.as_str(),
        facts.dev,
        facts.ino,
        facts.size,
    );
    sha256_digest(preimage.as_bytes())
}

fn safe_relative_display(segments: &[String]) -> String {
    segments.join("/")
}

fn size_class(size: u64) -> OpaquePathSizeClass {
    if size == 0 {
        OpaquePathSizeClass::Empty
    } else if size <= BOUNDED_SIZE_MAX {
        OpaquePathSizeClass::Bounded
    } else {
        OpaquePathSizeClass::Large
    }
}

fn path_bytes(path: &Path) -> Option<&[u8]> {
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStrExt;
        Some(path.as_os_str().as_bytes())
    }
    #[cfg(not(unix))]
    {
        let _ = path;
        None
    }
}

fn is_nfc(value: &str) -> bool {
    #[cfg(target_os = "macos")]
    {
        macos_is_nfc(value)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = value;
        true
    }
}

#[cfg(target_os = "macos")]
fn macos_is_nfc(value: &str) -> bool {
    use std::ffi::c_void;

    #[repr(C)]
    struct CfString(c_void);
    type CfStringRef = *const CfString;
    type CfMutableStringRef = *mut CfString;
    type CfIndex = isize;

    const UTF8: u32 = 0x0800_0100;
    const FORM_C: isize = 2;

    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        fn CFStringCreateWithBytes(
            alloc: *const c_void,
            bytes: *const u8,
            num_bytes: CfIndex,
            encoding: u32,
            is_external: u8,
        ) -> CfStringRef;
        fn CFStringCreateMutableCopy(
            alloc: *const c_void,
            max_length: CfIndex,
            the_string: CfStringRef,
        ) -> CfMutableStringRef;
        fn CFStringNormalize(the_string: CfMutableStringRef, the_form: isize);
        fn CFStringCompare(left: CfStringRef, right: CfStringRef, flags: usize) -> i32;
        fn CFRelease(cf: *const c_void);
    }

    unsafe {
        let source = CFStringCreateWithBytes(
            std::ptr::null(),
            value.as_ptr(),
            value.len() as CfIndex,
            UTF8,
            0,
        );
        if source.is_null() {
            return false;
        }
        let mutable = CFStringCreateMutableCopy(std::ptr::null(), 0, source);
        if mutable.is_null() {
            CFRelease(source.cast());
            return false;
        }
        CFStringNormalize(mutable, FORM_C);
        let equal = CFStringCompare(source, mutable as CfStringRef, 0) == 0;
        CFRelease(mutable.cast());
        CFRelease(source.cast());
        equal
    }
}

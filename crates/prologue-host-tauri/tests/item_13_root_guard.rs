use std::{
    fs,
    os::unix::{fs::FileTypeExt, net::UnixListener},
    path::{Path, PathBuf},
    sync::atomic::{AtomicU32, Ordering},
    time::{SystemTime, UNIX_EPOCH},
};

use prologue_host_contract::sha256_digest;

#[path = "../src/root_guard.rs"]
mod root_guard;

use root_guard::{
    CallbackGrantSnapshot, FrozenGrantSnapshot, GrantSnapshotProvider, GuardedPath,
    HostPrivateGrant, OpaquePathKind, OpaquePathSizeClass, PathAssertMode, PathGuardError,
    RootCapability, RootPurpose, assert_path,
};

const GOLDEN_PATH_FINGERPRINT: &str =
    "sha256:86f0c73ddf85c9824d9a0cf659ebcd399ffe618a69177c940a769986f2352e82";

struct TempWorkspace {
    root: PathBuf,
    canary: String,
}

impl TempWorkspace {
    fn new() -> Self {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|value| value.as_nanos())
            .unwrap_or(0);
        let base = std::env::temp_dir().join(format!(
            "prologue-item13-002-{}-{}-CANARY_ABS_PATH_LEAK",
            std::process::id(),
            stamp
        ));
        fs::create_dir_all(&base).expect("workspace");
        let root = fs::canonicalize(&base).expect("canonical workspace");
        let canary = root.to_string_lossy().into_owned();
        Self { root, canary }
    }

    fn path(&self, relative: &str) -> PathBuf {
        self.root.join(relative)
    }

    fn write_file(&self, relative: &str, bytes: &[u8]) -> PathBuf {
        let path = self.path(relative);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).expect("parents");
        }
        fs::write(&path, bytes).expect("write file");
        path
    }

    fn mkdir(&self, relative: &str) -> PathBuf {
        let path = self.path(relative);
        fs::create_dir_all(&path).expect("directory");
        path
    }

    fn grant(&self) -> HostPrivateGrant {
        HostPrivateGrant {
            id: "root.workspace".to_owned(),
            revision: 1,
            purpose: RootPurpose::AgentWorkspace,
            capabilities: vec![
                RootCapability::Read,
                RootCapability::Write,
                RootCapability::Execute,
            ],
            canonical_root: self.root.clone(),
            revoked: false,
        }
    }
}

impl Drop for TempWorkspace {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

struct HomeGuard(Option<std::ffi::OsString>);

impl HomeGuard {
    fn set(path: &Path) -> Self {
        let previous = std::env::var_os("HOME");
        unsafe { std::env::set_var("HOME", path) };
        Self(previous)
    }

    fn unset() -> Self {
        let previous = std::env::var_os("HOME");
        unsafe { std::env::remove_var("HOME") };
        Self(previous)
    }
}

impl Drop for HomeGuard {
    fn drop(&mut self) {
        unsafe {
            match &self.0 {
                Some(value) => std::env::set_var("HOME", value),
                None => std::env::remove_var("HOME"),
            }
        }
    }
}

fn independent_target_fingerprint(id: &str, revision: u32, segments: &[String]) -> String {
    let id_json = serde_json::to_string(id).expect("id json");
    let segments_json = serde_json::to_string(segments).expect("segments json");
    let json = format!(
        "{{\"kind\":\"path\",\"rootRef\":{{\"kind\":\"authorized-root\",\"id\":{id_json},\"revision\":{revision}}},\"relativeSegments\":{segments_json}}}"
    );
    let mut preimage = b"prologue-policy-target-v1\0".to_vec();
    preimage.extend_from_slice(json.as_bytes());
    sha256_digest(&preimage)
}

fn independent_identity_fingerprint(
    id: &str,
    revision: u32,
    segments: &[String],
    kind: &str,
    dev: u64,
    ino: u64,
    size: u64,
    mtime_ms: u64,
) -> String {
    let display = segments.join("/");
    let preimage = format!(
        "prologue-opaque-path-identity-v1\0{id}\0{revision}\0{display}\0{kind}\0{dev}\0{ino}\0{size}\0{mtime_ms}"
    );
    sha256_digest(preimage.as_bytes())
}

fn call(
    grant: Option<&HostPrivateGrant>,
    expected: u32,
    required: RootCapability,
    segments: &[String],
    fingerprint: &str,
    mode: PathAssertMode,
    live: &dyn GrantSnapshotProvider,
) -> Result<GuardedPath, PathGuardError> {
    assert_path(grant, expected, required, segments, fingerprint, mode, live)
}

fn succeed(grant: &HostPrivateGrant, segments: &[&str], mode: PathAssertMode) -> GuardedPath {
    let owned: Vec<String> = segments.iter().map(|value| (*value).to_owned()).collect();
    let fingerprint = independent_target_fingerprint(&grant.id, grant.revision, &owned);
    let live = FrozenGrantSnapshot {
        grant: Some(grant.clone()),
    };
    call(
        Some(grant),
        grant.revision,
        RootCapability::Read,
        &owned,
        &fingerprint,
        mode,
        &live,
    )
    .expect("assert_path should succeed")
}

fn fail(
    grant: Option<&HostPrivateGrant>,
    expected: u32,
    required: RootCapability,
    segments: &[&str],
    fingerprint: Option<&str>,
    mode: PathAssertMode,
    live: &dyn GrantSnapshotProvider,
) -> PathGuardError {
    let owned: Vec<String> = segments.iter().map(|value| (*value).to_owned()).collect();
    let computed = grant.map_or_else(
        || independent_target_fingerprint("root.missing", expected, &owned),
        |grant| independent_target_fingerprint(&grant.id, grant.revision, &owned),
    );
    let digest = fingerprint.unwrap_or(&computed);
    call(grant, expected, required, &owned, digest, mode, live)
        .expect_err("assert_path should fail")
}

fn assert_stable_error(error: &PathGuardError, code: &str, canary: &str) {
    assert_eq!(error.code, code);
    match code {
        "ROOT_INPUT_INVALID" => {
            assert_eq!(error.category, "validation");
            assert!(!error.retryable);
            assert_eq!(error.recovery, "none");
        }
        "ROOT_GRANT_REQUIRED" => {
            assert_eq!(error.category, "policy");
            assert!(error.retryable);
            assert_eq!(error.recovery, "reauth");
        }
        "ROOT_GRANT_REVOKED" => {
            assert_eq!(error.category, "policy");
            assert!(error.retryable);
            assert_eq!(error.recovery, "reauth");
        }
        "ROOT_REVISION_CONFLICT" => {
            assert_eq!(error.category, "conflict");
            assert!(error.retryable);
            assert_eq!(error.recovery, "inspect/reauth");
        }
        "PATH_OUTSIDE_ROOT" => {
            assert_eq!(error.category, "policy");
            assert!(!error.retryable);
            assert_eq!(error.recovery, "none");
        }
        "PATH_STALE" => {
            assert_eq!(error.category, "conflict");
            assert!(error.retryable);
            assert_eq!(error.recovery, "resume");
        }
        "PATH_UNSUPPORTED_TYPE" => {
            assert_eq!(error.category, "validation");
            assert!(!error.retryable);
            assert_eq!(error.recovery, "none");
        }
        other => panic!("unexpected code {other}"),
    }
    let rendered = format!("{error}");
    let debug = format!("{error:?}");
    assert_eq!(rendered, code);
    assert!(!rendered.contains(canary), "display leaked path canary");
    assert!(!debug.contains(canary), "debug leaked path canary");
    assert!(!rendered.contains("/Users/"), "display leaked /Users");
    assert!(!debug.contains("/private/"), "debug leaked absolute path");
    assert!(!debug.contains("/var/"), "debug leaked /var path");
}

fn snapshot_file(path: &Path) -> (Vec<u8>, u64) {
    let metadata = fs::symlink_metadata(path).expect("snapshot metadata");
    let bytes = if metadata.is_file() {
        fs::read(path).expect("snapshot bytes")
    } else {
        Vec::new()
    };
    (bytes, metadata.len())
}

fn lstat_mtime_ms(metadata: &fs::Metadata) -> u64 {
    metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .and_then(|duration| u64::try_from(duration.as_millis()).ok())
        .unwrap_or(0)
}

fn independent_existing_identity(
    id: &str,
    revision: u32,
    segments: &[String],
    path: &Path,
) -> String {
    use std::os::unix::fs::MetadataExt;
    let metadata = fs::symlink_metadata(path).expect("oracle metadata");
    let kind = if metadata.is_file() {
        "file"
    } else if metadata.is_dir() {
        "directory"
    } else {
        panic!("oracle only covers file/directory leaves")
    };
    independent_identity_fingerprint(
        id,
        revision,
        segments,
        kind,
        metadata.dev(),
        metadata.ino(),
        metadata.len(),
        lstat_mtime_ms(&metadata),
    )
}

#[test]
fn existing_file_under_temp_root_succeeds_and_matches_item12_fingerprint() {
    let workspace = TempWorkspace::new();
    let file = workspace.write_file("src/policy/rule.ts", b"fn rule() {}\n");
    let grant = workspace.grant();
    let guarded = succeed(
        &grant,
        &["src", "policy", "rule.ts"],
        PathAssertMode::Existing,
    );
    assert_eq!(guarded.kind, OpaquePathKind::File);
    assert_eq!(guarded.size_class, OpaquePathSizeClass::Bounded);
    assert_eq!(guarded.safe_relative_display, "src/policy/rule.ts");
    assert_eq!(guarded.grant_revision, 1);
    assert_eq!(guarded.root_id, "root.workspace");
    assert_eq!(
        independent_target_fingerprint(
            "root.workspace",
            1,
            &["src".to_owned(), "policy".to_owned(), "rule.ts".to_owned()]
        ),
        GOLDEN_PATH_FINGERPRINT
    );
    let metadata = fs::symlink_metadata(&file).expect("leaf metadata");
    use std::os::unix::fs::MetadataExt;
    let mtime = metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .and_then(|duration| u64::try_from(duration.as_millis()).ok())
        .unwrap_or(0);
    assert_eq!(guarded.mtime_ms, Some(mtime));
    assert_eq!(
        guarded.identity_fingerprint,
        independent_identity_fingerprint(
            "root.workspace",
            1,
            &["src".to_owned(), "policy".to_owned(), "rule.ts".to_owned()],
            "file",
            metadata.dev(),
            metadata.ino(),
            metadata.len(),
            mtime,
        )
    );
    let debug = format!("{guarded:?}");
    assert!(!debug.contains(&workspace.canary));
    assert!(!debug.contains(workspace.root.to_string_lossy().as_ref()));
}

#[test]
fn create_leaf_succeeds_when_ancestors_exist_and_leaf_is_absent() {
    let workspace = TempWorkspace::new();
    workspace.mkdir("notes");
    let grant = workspace.grant();
    let guarded = succeed(&grant, &["notes", "fresh.md"], PathAssertMode::CreateLeaf);
    assert_eq!(guarded.kind, OpaquePathKind::AbsentLeaf);
    assert_eq!(guarded.size_class, OpaquePathSizeClass::Empty);
    assert_eq!(guarded.mtime_ms, None);
    assert!(!workspace.path("notes/fresh.md").exists());
    let parent = fs::symlink_metadata(workspace.path("notes")).expect("parent");
    use std::os::unix::fs::MetadataExt;
    assert_eq!(
        guarded.identity_fingerprint,
        independent_identity_fingerprint(
            "root.workspace",
            1,
            &["notes".to_owned(), "fresh.md".to_owned()],
            "absent-leaf",
            parent.dev(),
            parent.ino(),
            0,
            0,
        )
    );
}

#[test]
fn existing_directory_is_accepted() {
    let workspace = TempWorkspace::new();
    workspace.mkdir("docs");
    let grant = workspace.grant();
    let guarded = succeed(&grant, &["docs"], PathAssertMode::Existing);
    assert_eq!(guarded.kind, OpaquePathKind::Directory);
}

#[test]
fn empty_file_is_empty_size_class() {
    let workspace = TempWorkspace::new();
    workspace.write_file("empty.txt", b"");
    let grant = workspace.grant();
    let guarded = succeed(&grant, &["empty.txt"], PathAssertMode::Existing);
    assert_eq!(guarded.size_class, OpaquePathSizeClass::Empty);
    assert_eq!(guarded.kind, OpaquePathKind::File);
}

#[test]
fn precomposed_nfc_segment_is_accepted() {
    let workspace = TempWorkspace::new();
    workspace.write_file("caf\u{00e9}.txt", b"ok");
    let grant = workspace.grant();
    let guarded = succeed(&grant, &["caf\u{00e9}.txt"], PathAssertMode::Existing);
    assert_eq!(guarded.safe_relative_display, "caf\u{00e9}.txt");
}

#[test]
fn lexical_negatives_do_not_touch_the_filesystem() {
    let workspace = TempWorkspace::new();
    let file = workspace.write_file("keep.txt", b"original");
    let before = snapshot_file(&file);
    let grant = workspace.grant();
    let live = FrozenGrantSnapshot {
        grant: Some(grant.clone()),
    };
    let canary = &workspace.canary;

    let absolute = fail(
        Some(&grant),
        1,
        RootCapability::Read,
        &["/etc/passwd"],
        None,
        PathAssertMode::Existing,
        &live,
    );
    assert_stable_error(&absolute, "ROOT_INPUT_INVALID", canary);

    let dotdot = fail(
        Some(&grant),
        1,
        RootCapability::Read,
        &[".."],
        None,
        PathAssertMode::Existing,
        &live,
    );
    assert_stable_error(&dotdot, "ROOT_INPUT_INVALID", canary);

    let nested_dotdot = fail(
        Some(&grant),
        1,
        RootCapability::Read,
        &["notes", "..", "keep.txt"],
        None,
        PathAssertMode::Existing,
        &live,
    );
    assert_stable_error(&nested_dotdot, "ROOT_INPUT_INVALID", canary);

    let nul = fail(
        Some(&grant),
        1,
        RootCapability::Read,
        &["bad\0name"],
        None,
        PathAssertMode::Existing,
        &live,
    );
    assert_stable_error(&nul, "ROOT_INPUT_INVALID", canary);

    let control = fail(
        Some(&grant),
        1,
        RootCapability::Read,
        &["bad\u{0007}name"],
        None,
        PathAssertMode::Existing,
        &live,
    );
    assert_stable_error(&control, "ROOT_INPUT_INVALID", canary);

    let nfd = fail(
        Some(&grant),
        1,
        RootCapability::Read,
        &["cafe\u{0301}.txt"],
        None,
        PathAssertMode::Existing,
        &live,
    );
    assert_stable_error(&nfd, "ROOT_INPUT_INVALID", canary);

    let empty = fail(
        Some(&grant),
        1,
        RootCapability::Read,
        &[],
        None,
        PathAssertMode::Existing,
        &live,
    );
    assert_stable_error(&empty, "ROOT_INPUT_INVALID", canary);

    let too_many: Vec<String> = (0..257).map(|_| "a".to_owned()).collect();
    let fingerprint = independent_target_fingerprint(&grant.id, 1, &too_many);
    let overflow = call(
        Some(&grant),
        1,
        RootCapability::Read,
        &too_many,
        &fingerprint,
        PathAssertMode::Existing,
        &live,
    )
    .expect_err("257 segments");
    assert_stable_error(&overflow, "ROOT_INPUT_INVALID", canary);

    let reserved = fail(
        Some(&grant),
        1,
        RootCapability::Read,
        &["NuL"],
        None,
        PathAssertMode::Existing,
        &live,
    );
    assert_stable_error(&reserved, "PATH_UNSUPPORTED_TYPE", canary);

    let com1 = fail(
        Some(&grant),
        1,
        RootCapability::Read,
        &["COM1"],
        None,
        PathAssertMode::Existing,
        &live,
    );
    assert_stable_error(&com1, "PATH_UNSUPPORTED_TYPE", canary);

    let lpt9 = fail(
        Some(&grant),
        1,
        RootCapability::Read,
        &["lpt9"],
        None,
        PathAssertMode::Existing,
        &live,
    );
    assert_stable_error(&lpt9, "PATH_UNSUPPORTED_TYPE", canary);

    assert_eq!(snapshot_file(&file), before);
    assert_eq!(fs::read_to_string(&file).expect("unchanged"), "original");
}

#[test]
fn missing_revoked_revision_and_capability_fail_closed() {
    let workspace = TempWorkspace::new();
    workspace.write_file("keep.txt", b"stay");
    let grant = workspace.grant();
    let live = FrozenGrantSnapshot {
        grant: Some(grant.clone()),
    };
    let canary = &workspace.canary;

    let missing = fail(
        None,
        1,
        RootCapability::Read,
        &["keep.txt"],
        None,
        PathAssertMode::Existing,
        &FrozenGrantSnapshot { grant: None },
    );
    assert_stable_error(&missing, "ROOT_GRANT_REQUIRED", canary);

    let mut revoked = grant.clone();
    revoked.revoked = true;
    let revoked_error = fail(
        Some(&revoked),
        1,
        RootCapability::Read,
        &["keep.txt"],
        None,
        PathAssertMode::Existing,
        &FrozenGrantSnapshot {
            grant: Some(revoked.clone()),
        },
    );
    assert_stable_error(&revoked_error, "ROOT_GRANT_REVOKED", canary);

    let revision = fail(
        Some(&grant),
        2,
        RootCapability::Read,
        &["keep.txt"],
        None,
        PathAssertMode::Existing,
        &live,
    );
    assert_stable_error(&revision, "ROOT_REVISION_CONFLICT", canary);
    assert_eq!(revision.expected_revision, Some(2));
    assert_eq!(revision.actual_revision, Some(1));

    let mut read_context = grant.clone();
    read_context.purpose = RootPurpose::ReadContext;
    read_context.capabilities = vec![RootCapability::Read];
    let write = fail(
        Some(&read_context),
        1,
        RootCapability::Write,
        &["keep.txt"],
        None,
        PathAssertMode::Existing,
        &FrozenGrantSnapshot {
            grant: Some(read_context.clone()),
        },
    );
    assert_stable_error(&write, "ROOT_GRANT_REQUIRED", canary);

    let mut read_only = grant.clone();
    read_only.capabilities = vec![RootCapability::Read];
    let execute = fail(
        Some(&read_only),
        1,
        RootCapability::Execute,
        &["keep.txt"],
        None,
        PathAssertMode::Existing,
        &FrozenGrantSnapshot {
            grant: Some(read_only.clone()),
        },
    );
    assert_stable_error(&execute, "ROOT_GRANT_REQUIRED", canary);

    assert_eq!(
        fs::read_to_string(workspace.path("keep.txt")).unwrap(),
        "stay"
    );
}

#[test]
fn fingerprint_drift_is_path_stale() {
    let workspace = TempWorkspace::new();
    workspace.write_file("keep.txt", b"stay");
    let grant = workspace.grant();
    let live = FrozenGrantSnapshot {
        grant: Some(grant.clone()),
    };
    let error = fail(
        Some(&grant),
        1,
        RootCapability::Read,
        &["keep.txt"],
        Some("sha256:0000000000000000000000000000000000000000000000000000000000000000"),
        PathAssertMode::Existing,
        &live,
    );
    assert_stable_error(&error, "PATH_STALE", &workspace.canary);
}

#[test]
fn fifo_and_socket_are_unsupported_and_device_type_is_detected() {
    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let live = FrozenGrantSnapshot {
        grant: Some(grant.clone()),
    };

    let fifo = workspace.path("pipe.fifo");
    let status = std::process::Command::new("mkfifo")
        .arg(&fifo)
        .status()
        .expect("mkfifo");
    assert!(status.success(), "mkfifo must succeed on macOS");
    let fifo_error = fail(
        Some(&grant),
        1,
        RootCapability::Read,
        &["pipe.fifo"],
        None,
        PathAssertMode::Existing,
        &live,
    );
    assert_stable_error(&fifo_error, "PATH_UNSUPPORTED_TYPE", &workspace.canary);
    assert!(
        fs::symlink_metadata(&fifo)
            .expect("fifo metadata")
            .file_type()
            .is_fifo()
    );

    let short_root = PathBuf::from("/tmp").join(format!("p13r-{}", std::process::id()));
    fs::create_dir_all(&short_root).expect("short socket root");
    let short_root = fs::canonicalize(&short_root).expect("canonical short root");
    let socket_path = short_root.join("s.sock");
    let _listener = UnixListener::bind(&socket_path).expect("unix socket");
    let mut socket_grant = grant.clone();
    socket_grant.canonical_root = short_root.clone();
    let socket_error = fail(
        Some(&socket_grant),
        1,
        RootCapability::Read,
        &["s.sock"],
        None,
        PathAssertMode::Existing,
        &FrozenGrantSnapshot {
            grant: Some(socket_grant.clone()),
        },
    );
    assert!(
        fs::symlink_metadata(&socket_path)
            .expect("socket metadata")
            .file_type()
            .is_socket()
    );
    let _ = fs::remove_dir_all(&short_root);
    assert_stable_error(&socket_error, "PATH_UNSUPPORTED_TYPE", &workspace.canary);

    let null = fs::symlink_metadata("/dev/null").expect("/dev/null");
    assert!(null.file_type().is_char_device());
    let mut device_root = grant.clone();
    device_root.canonical_root = PathBuf::from("/dev");
    let device = fail(
        Some(&device_root),
        1,
        RootCapability::Read,
        &["null"],
        None,
        PathAssertMode::Existing,
        &FrozenGrantSnapshot {
            grant: Some(device_root.clone()),
        },
    );
    assert_stable_error(&device, "PATH_OUTSIDE_ROOT", &workspace.canary);
}

#[test]
fn contained_and_escaping_symlinks_are_outside_root() {
    let workspace = TempWorkspace::new();
    let outside = TempWorkspace::new();
    outside.write_file("secret.txt", b"private");
    workspace.write_file("inside.txt", b"ok");
    std::os::unix::fs::symlink(outside.path("secret.txt"), workspace.path("escape.txt"))
        .expect("escape symlink");
    std::os::unix::fs::symlink(workspace.path("inside.txt"), workspace.path("local.txt"))
        .expect("contained symlink");
    let grant = workspace.grant();
    let live = FrozenGrantSnapshot {
        grant: Some(grant.clone()),
    };

    let escape = fail(
        Some(&grant),
        1,
        RootCapability::Read,
        &["escape.txt"],
        None,
        PathAssertMode::Existing,
        &live,
    );
    assert_stable_error(&escape, "PATH_OUTSIDE_ROOT", &workspace.canary);
    assert_eq!(fs::read(outside.path("secret.txt")).unwrap(), b"private");

    let contained = fail(
        Some(&grant),
        1,
        RootCapability::Read,
        &["local.txt"],
        None,
        PathAssertMode::Existing,
        &live,
    );
    assert_stable_error(&contained, "PATH_OUTSIDE_ROOT", &workspace.canary);
}

#[test]
fn policy_then_rename_symlink_swap_is_rejected_with_zero_io() {
    let workspace = TempWorkspace::new();
    let outside = TempWorkspace::new();
    let outside_file = outside.write_file("secret.txt", b"private");
    let leaf = workspace.write_file("notes/leaf.txt", b"workspace");
    let grant = workspace.grant();
    let first = succeed(&grant, &["notes", "leaf.txt"], PathAssertMode::Existing);
    assert_eq!(first.kind, OpaquePathKind::File);

    fs::rename(&leaf, workspace.path("notes/moved.txt")).expect("rename leaf");
    std::os::unix::fs::symlink(&outside_file, &leaf).expect("swap symlink");
    let live = FrozenGrantSnapshot {
        grant: Some(grant.clone()),
    };
    let error = fail(
        Some(&grant),
        1,
        RootCapability::Read,
        &["notes", "leaf.txt"],
        None,
        PathAssertMode::Existing,
        &live,
    );
    assert_stable_error(&error, "PATH_OUTSIDE_ROOT", &workspace.canary);
    assert_eq!(fs::read(&outside_file).unwrap(), b"private");
    assert_eq!(
        fs::read(workspace.path("notes/moved.txt")).unwrap(),
        b"workspace"
    );
}

#[test]
fn existing_missing_and_create_leaf_present_are_stale() {
    let workspace = TempWorkspace::new();
    workspace.write_file("present.txt", b"here");
    let grant = workspace.grant();
    let live = FrozenGrantSnapshot {
        grant: Some(grant.clone()),
    };
    let missing = fail(
        Some(&grant),
        1,
        RootCapability::Read,
        &["absent.txt"],
        None,
        PathAssertMode::Existing,
        &live,
    );
    assert_stable_error(&missing, "PATH_STALE", &workspace.canary);

    let exists = fail(
        Some(&grant),
        1,
        RootCapability::Write,
        &["present.txt"],
        None,
        PathAssertMode::CreateLeaf,
        &live,
    );
    assert_stable_error(&exists, "PATH_STALE", &workspace.canary);
    assert_eq!(fs::read(workspace.path("present.txt")).unwrap(), b"here");
}

#[test]
fn root_as_target_and_root_identity_faults() {
    let workspace = TempWorkspace::new();
    let grant = workspace.grant();
    let live = FrozenGrantSnapshot {
        grant: Some(grant.clone()),
    };
    let root_target = fail(
        Some(&grant),
        1,
        RootCapability::Read,
        &[],
        None,
        PathAssertMode::Existing,
        &live,
    );
    assert_stable_error(&root_target, "ROOT_INPUT_INVALID", &workspace.canary);

    let mut file_root = grant.clone();
    let file = workspace.write_file("not-a-dir.txt", b"x");
    file_root.canonical_root = file;
    let not_dir = fail(
        Some(&file_root),
        1,
        RootCapability::Read,
        &["child"],
        None,
        PathAssertMode::Existing,
        &FrozenGrantSnapshot {
            grant: Some(file_root.clone()),
        },
    );
    assert_stable_error(&not_dir, "PATH_STALE", &workspace.canary);

    let mut drifted = grant.clone();
    drifted.canonical_root = std::env::temp_dir();
    if fs::canonicalize(&drifted.canonical_root).expect("canonical temp") != drifted.canonical_root
    {
        let error = fail(
            Some(&drifted),
            1,
            RootCapability::Read,
            &["keep"],
            None,
            PathAssertMode::Existing,
            &FrozenGrantSnapshot {
                grant: Some(drifted.clone()),
            },
        );
        assert_stable_error(&error, "PATH_STALE", &workspace.canary);
    }

    let replacement = TempWorkspace::new();
    let selected = workspace.path("selected-root");
    fs::create_dir(&selected).expect("selected");
    let canonical_selected = fs::canonicalize(&selected).expect("canonical selected");
    let mut selected_grant = grant.clone();
    selected_grant.canonical_root = canonical_selected;
    fs::remove_dir(&selected).expect("remove selected");
    std::os::unix::fs::symlink(&replacement.root, &selected).expect("root symlink");
    let symlink_root = fail(
        Some(&selected_grant),
        1,
        RootCapability::Read,
        &["child"],
        None,
        PathAssertMode::Existing,
        &FrozenGrantSnapshot {
            grant: Some(selected_grant.clone()),
        },
    );
    assert_stable_error(&symlink_root, "PATH_STALE", &workspace.canary);
}

#[test]
fn filesystem_root_and_sensitive_prefixes_are_outside_root() {
    let workspace = TempWorkspace::new();
    let canary = &workspace.canary;

    let mut slash = workspace.grant();
    slash.canonical_root = PathBuf::from("/");
    let slash_error = fail(
        Some(&slash),
        1,
        RootCapability::Read,
        &["etc"],
        None,
        PathAssertMode::Existing,
        &FrozenGrantSnapshot {
            grant: Some(slash.clone()),
        },
    );
    assert_stable_error(&slash_error, "PATH_OUTSIDE_ROOT", canary);

    let mut etc = workspace.grant();
    etc.canonical_root = fs::canonicalize("/etc").expect("/etc");
    let etc_error = fail(
        Some(&etc),
        1,
        RootCapability::Read,
        &["hosts"],
        None,
        PathAssertMode::Existing,
        &FrozenGrantSnapshot {
            grant: Some(etc.clone()),
        },
    );
    assert_stable_error(&etc_error, "PATH_OUTSIDE_ROOT", canary);

    if fs::symlink_metadata("/private/var/root")
        .ok()
        .is_some_and(|metadata| metadata.is_dir())
    {
        let mut var_root = workspace.grant();
        var_root.canonical_root = PathBuf::from("/private/var/root");
        let error = fail(
            Some(&var_root),
            1,
            RootCapability::Read,
            &["child"],
            None,
            PathAssertMode::Existing,
            &FrozenGrantSnapshot {
                grant: Some(var_root.clone()),
            },
        );
        assert_stable_error(&error, "PATH_OUTSIDE_ROOT", canary);
    }

    let isolated_home = workspace.mkdir("isolated-home");
    let ssh = isolated_home.join(".ssh");
    fs::create_dir(&ssh).expect("ssh");
    fs::write(ssh.join("config"), b"Host *\n").expect("ssh config");
    let _home = HomeGuard::set(&isolated_home);
    let mut ssh_grant = workspace.grant();
    ssh_grant.canonical_root = fs::canonicalize(&ssh).expect("canonical ssh");
    let ssh_error = fail(
        Some(&ssh_grant),
        1,
        RootCapability::Read,
        &["config"],
        None,
        PathAssertMode::Existing,
        &FrozenGrantSnapshot {
            grant: Some(ssh_grant.clone()),
        },
    );
    assert_stable_error(&ssh_error, "PATH_OUTSIDE_ROOT", canary);
}

#[test]
fn missing_home_does_not_weaken_system_sensitive_checks() {
    let workspace = TempWorkspace::new();
    let _home = HomeGuard::unset();
    let mut etc = workspace.grant();
    etc.canonical_root = fs::canonicalize("/etc").expect("/etc");
    let error = fail(
        Some(&etc),
        1,
        RootCapability::Read,
        &["hosts"],
        None,
        PathAssertMode::Existing,
        &FrozenGrantSnapshot {
            grant: Some(etc.clone()),
        },
    );
    assert_stable_error(&error, "PATH_OUTSIDE_ROOT", &workspace.canary);
}

#[test]
fn post_policy_revision_revoke_and_root_swap_are_stale() {
    let workspace = TempWorkspace::new();
    workspace.write_file("keep.txt", b"stay");
    let grant = workspace.grant();
    let segments = vec!["keep.txt".to_owned()];
    let fingerprint = independent_target_fingerprint(&grant.id, grant.revision, &segments);

    let mut revised = grant.clone();
    revised.revision = 2;
    let revision = call(
        Some(&grant),
        1,
        RootCapability::Read,
        &segments,
        &fingerprint,
        PathAssertMode::Existing,
        &FrozenGrantSnapshot {
            grant: Some(revised),
        },
    )
    .expect_err("revision swap");
    assert_stable_error(&revision, "PATH_STALE", &workspace.canary);

    let mut revoked = grant.clone();
    revoked.revoked = true;
    let revoked_error = call(
        Some(&grant),
        1,
        RootCapability::Read,
        &segments,
        &fingerprint,
        PathAssertMode::Existing,
        &FrozenGrantSnapshot {
            grant: Some(revoked),
        },
    )
    .expect_err("revoke swap");
    assert_stable_error(&revoked_error, "PATH_STALE", &workspace.canary);

    let other = TempWorkspace::new();
    let mut swapped = grant.clone();
    swapped.canonical_root = other.root.clone();
    let root_swap = call(
        Some(&grant),
        1,
        RootCapability::Read,
        &segments,
        &fingerprint,
        PathAssertMode::Existing,
        &FrozenGrantSnapshot {
            grant: Some(swapped),
        },
    )
    .expect_err("root swap");
    assert_stable_error(&root_swap, "PATH_STALE", &workspace.canary);
}

#[test]
fn callback_seam_rejects_root_replaced_with_symlink_after_policy() {
    let workspace = TempWorkspace::new();
    workspace.write_file("keep.txt", b"stay");
    let replacement = TempWorkspace::new();
    let grant = workspace.grant();
    let segments = vec!["keep.txt".to_owned()];
    let fingerprint = independent_target_fingerprint(&grant.id, grant.revision, &segments);
    let root = grant.canonical_root.clone();
    let backup = root.parent().expect("parent").join(format!(
        "replaced-{}",
        root.file_name().unwrap().to_string_lossy()
    ));
    let live = CallbackGrantSnapshot::new(|| {
        if root.exists()
            && !root
                .symlink_metadata()
                .expect("meta")
                .file_type()
                .is_symlink()
        {
            fs::rename(&root, &backup).expect("move root");
            std::os::unix::fs::symlink(&replacement.root, &root).expect("symlink root");
        }
        Some(HostPrivateGrant {
            id: "root.workspace".to_owned(),
            revision: 1,
            purpose: RootPurpose::AgentWorkspace,
            capabilities: vec![
                RootCapability::Read,
                RootCapability::Write,
                RootCapability::Execute,
            ],
            canonical_root: root.clone(),
            revoked: false,
        })
    });
    let error = call(
        Some(&grant),
        1,
        RootCapability::Read,
        &segments,
        &fingerprint,
        PathAssertMode::Existing,
        &live,
    )
    .expect_err("root symlink after policy");
    let _ = fs::remove_file(&root);
    if backup.exists() {
        let _ = fs::rename(&backup, &root);
    }
    assert_stable_error(&error, "PATH_STALE", &workspace.canary);
}

#[test]
fn callback_seam_is_invoked_after_fingerprint() {
    let workspace = TempWorkspace::new();
    workspace.write_file("keep.txt", b"stay");
    let grant = workspace.grant();
    let segments = vec!["keep.txt".to_owned()];
    let fingerprint = independent_target_fingerprint(&grant.id, grant.revision, &segments);
    let calls = AtomicU32::new(0);
    let live_grant = grant.clone();
    let live = CallbackGrantSnapshot::new(|| {
        calls.fetch_add(1, Ordering::SeqCst);
        Some(live_grant.clone())
    });
    call(
        Some(&grant),
        1,
        RootCapability::Read,
        &segments,
        &fingerprint,
        PathAssertMode::Existing,
        &live,
    )
    .expect("live grant still valid");
    assert_eq!(calls.load(Ordering::SeqCst), 1);
}

#[test]
fn agent_workspace_prefix_capability_allows_write_on_authorized_tuple() {
    let workspace = TempWorkspace::new();
    workspace.write_file("keep.txt", b"stay");
    let mut grant = workspace.grant();
    grant.capabilities = vec![RootCapability::Read, RootCapability::Write];
    let segments = vec!["keep.txt".to_owned()];
    let fingerprint = independent_target_fingerprint(&grant.id, grant.revision, &segments);
    let live = FrozenGrantSnapshot {
        grant: Some(grant.clone()),
    };
    let guarded = call(
        Some(&grant),
        1,
        RootCapability::Write,
        &segments,
        &fingerprint,
        PathAssertMode::Existing,
        &live,
    )
    .expect("write is a prefix capability");
    assert_eq!(guarded.kind, OpaquePathKind::File);
}

#[test]
fn path_and_raw_canary_are_absent_from_errors_and_success_debug() {
    let workspace = TempWorkspace::new();
    workspace.write_file("keep.txt", b"stay");
    let grant = workspace.grant();
    let live = FrozenGrantSnapshot {
        grant: Some(grant.clone()),
    };
    let error = fail(
        Some(&grant),
        1,
        RootCapability::Read,
        &[".."],
        None,
        PathAssertMode::Existing,
        &live,
    );
    assert_stable_error(&error, "ROOT_INPUT_INVALID", &workspace.canary);
    let guarded = succeed(&grant, &["keep.txt"], PathAssertMode::Existing);
    let debug = format!("{guarded:?}");
    assert!(!debug.contains(&workspace.canary));
    assert!(!debug.contains("CANARY_ABS_PATH_LEAK"));
    assert!(!format!("{error:?}").contains("CANARY_ABS_PATH_LEAK"));
}

#[test]
fn create_leaf_does_not_create_the_file() {
    let workspace = TempWorkspace::new();
    workspace.mkdir("notes");
    let grant = workspace.grant();
    let _ = succeed(&grant, &["notes", "created.md"], PathAssertMode::CreateLeaf);
    assert!(!workspace.path("notes/created.md").exists());
    let entries: Vec<_> = fs::read_dir(workspace.path("notes")).unwrap().collect();
    assert!(entries.is_empty());
}

#[test]
fn segment_total_utf8_4096_passes_lexical_and_4097_fails_before_live() {
    let workspace = TempWorkspace::new();
    let file = workspace.write_file("keep.txt", b"original");
    let before = snapshot_file(&file);
    let grant = workspace.grant();
    let live_calls = AtomicU32::new(0);
    let live_grant = grant.clone();
    let live = CallbackGrantSnapshot::new(|| {
        live_calls.fetch_add(1, Ordering::SeqCst);
        Some(live_grant.clone())
    });

    let mut at_limit: Vec<String> = (0..16).map(|_| "a".repeat(255)).collect();
    at_limit.push("b".repeat(16));
    assert_eq!(
        at_limit.iter().map(String::len).sum::<usize>(),
        4096,
        "oracle total must be exactly 4096 UTF-8 bytes"
    );
    let fingerprint = independent_target_fingerprint(&grant.id, grant.revision, &at_limit);
    let at_limit_error = call(
        Some(&grant),
        1,
        RootCapability::Read,
        &at_limit,
        &fingerprint,
        PathAssertMode::Existing,
        &live,
    )
    .expect_err("4096-byte lexical target is not a walkable macOS path");
    assert_ne!(
        at_limit_error.code, "ROOT_INPUT_INVALID",
        "ITEM-12 total 4096 must pass closed lexical"
    );
    assert_stable_error(&at_limit_error, "PATH_STALE", &workspace.canary);
    let live_after_limit = live_calls.load(Ordering::SeqCst);

    let mut overflow: Vec<String> = (0..16).map(|_| "a".repeat(255)).collect();
    overflow.push("b".repeat(17));
    assert_eq!(
        overflow.iter().map(String::len).sum::<usize>(),
        4097,
        "oracle total must be exactly 4097 UTF-8 bytes"
    );
    let overflow_fingerprint = independent_target_fingerprint(&grant.id, grant.revision, &overflow);
    let overflow_error = call(
        Some(&grant),
        1,
        RootCapability::Read,
        &overflow,
        &overflow_fingerprint,
        PathAssertMode::Existing,
        &live,
    )
    .expect_err("4097-byte lexical target");
    assert_stable_error(&overflow_error, "ROOT_INPUT_INVALID", &workspace.canary);
    assert_eq!(
        live_calls.load(Ordering::SeqCst),
        live_after_limit,
        "4097 must fail before filesystem/live seam"
    );
    assert_eq!(snapshot_file(&file), before);
    assert_eq!(fs::read_to_string(&file).expect("unchanged"), "original");
}

#[test]
fn size_class_one_mib_and_one_mib_plus_one() {
    let workspace = TempWorkspace::new();
    workspace.write_file("bounded.bin", &vec![7_u8; 1_048_576]);
    workspace.write_file("large.bin", &vec![9_u8; 1_048_577]);
    let grant = workspace.grant();

    let bounded = succeed(&grant, &["bounded.bin"], PathAssertMode::Existing);
    assert_eq!(bounded.size_class, OpaquePathSizeClass::Bounded);
    assert_eq!(bounded.kind, OpaquePathKind::File);
    assert_eq!(
        bounded.identity_fingerprint,
        independent_existing_identity(
            "root.workspace",
            1,
            &["bounded.bin".to_owned()],
            &workspace.path("bounded.bin"),
        )
    );

    let large = succeed(&grant, &["large.bin"], PathAssertMode::Existing);
    assert_eq!(large.size_class, OpaquePathSizeClass::Large);
    assert_eq!(large.kind, OpaquePathKind::File);
    assert_eq!(
        large.identity_fingerprint,
        independent_existing_identity(
            "root.workspace",
            1,
            &["large.bin".to_owned()],
            &workspace.path("large.bin"),
        )
    );
    assert_ne!(bounded.identity_fingerprint, large.identity_fingerprint);
}

#[test]
fn workspace_dot_ssh_is_not_treated_as_home_prefix() {
    let workspace = TempWorkspace::new();
    workspace.write_file(".ssh/config", b"Host *\n");
    let grant = workspace.grant();

    {
        let _home = HomeGuard::unset();
        let guarded = succeed(&grant, &[".ssh", "config"], PathAssertMode::Existing);
        assert_eq!(guarded.kind, OpaquePathKind::File);
        assert_eq!(guarded.safe_relative_display, ".ssh/config");
        assert_eq!(
            guarded.identity_fingerprint,
            independent_existing_identity(
                "root.workspace",
                1,
                &[".ssh".to_owned(), "config".to_owned()],
                &workspace.path(".ssh/config"),
            )
        );
    }

    let isolated_home = workspace.mkdir("isolated-home");
    let _home = HomeGuard::set(&isolated_home);
    let still_workspace = succeed(&grant, &[".ssh", "config"], PathAssertMode::Existing);
    assert_eq!(still_workspace.kind, OpaquePathKind::File);
    assert_eq!(
        fs::read(workspace.path(".ssh/config")).unwrap(),
        b"Host *\n"
    );
}

#[test]
fn callback_window_leaf_symlink_swap_is_path_stale() {
    let workspace = TempWorkspace::new();
    let outside = TempWorkspace::new();
    let outside_file = outside.write_file("secret.txt", b"private");
    let leaf = workspace.write_file("notes/leaf.txt", b"workspace");
    let moved = workspace.path("notes/moved.txt");
    let grant = workspace.grant();
    let segments = vec!["notes".to_owned(), "leaf.txt".to_owned()];
    let fingerprint = independent_target_fingerprint(&grant.id, grant.revision, &segments);
    let first_identity = independent_existing_identity("root.workspace", 1, &segments, &leaf);
    let live_grant = grant.clone();
    let live = CallbackGrantSnapshot::new(|| {
        if leaf
            .symlink_metadata()
            .map(|metadata| metadata.is_file())
            .unwrap_or(false)
        {
            fs::rename(&leaf, &moved).expect("rename leaf");
            std::os::unix::fs::symlink(&outside_file, &leaf).expect("leaf symlink-swap");
        }
        Some(live_grant.clone())
    });
    let error = call(
        Some(&grant),
        1,
        RootCapability::Read,
        &segments,
        &fingerprint,
        PathAssertMode::Existing,
        &live,
    )
    .expect_err("in-window leaf symlink-swap");
    assert_stable_error(&error, "PATH_STALE", &workspace.canary);
    assert!(
        fs::symlink_metadata(&leaf)
            .expect("swapped leaf")
            .file_type()
            .is_symlink()
    );
    assert_eq!(
        first_identity,
        independent_existing_identity("root.workspace", 1, &segments, &moved),
        "original file identity stays on the renamed regular inode"
    );
    assert_eq!(fs::read(&outside_file).unwrap(), b"private");
    assert_eq!(fs::read(&moved).unwrap(), b"workspace");
}

#[test]
fn callback_window_regular_replacement_is_path_stale() {
    let workspace = TempWorkspace::new();
    let leaf = workspace.write_file("notes/leaf.txt", b"original-bytes");
    let grant = workspace.grant();
    let segments = vec!["notes".to_owned(), "leaf.txt".to_owned()];
    let fingerprint = independent_target_fingerprint(&grant.id, grant.revision, &segments);
    use std::os::unix::fs::MetadataExt;
    let first_meta = fs::symlink_metadata(&leaf).expect("first leaf");
    let first_identity = independent_identity_fingerprint(
        "root.workspace",
        1,
        &segments,
        "file",
        first_meta.dev(),
        first_meta.ino(),
        first_meta.len(),
        lstat_mtime_ms(&first_meta),
    );
    let original_len = first_meta.len();
    let live_grant = grant.clone();
    let live = CallbackGrantSnapshot::new(|| {
        if leaf
            .symlink_metadata()
            .map(|metadata| metadata.is_file() && metadata.len() == original_len)
            .unwrap_or(false)
        {
            fs::remove_file(&leaf).expect("remove original");
            fs::write(&leaf, b"replacement-bytes-longer").expect("regular replacement");
        }
        Some(live_grant.clone())
    });
    let error = call(
        Some(&grant),
        1,
        RootCapability::Read,
        &segments,
        &fingerprint,
        PathAssertMode::Existing,
        &live,
    )
    .expect_err("in-window regular replacement");
    assert_stable_error(&error, "PATH_STALE", &workspace.canary);
    let second_meta = fs::symlink_metadata(&leaf).expect("replaced leaf");
    let second_identity = independent_identity_fingerprint(
        "root.workspace",
        1,
        &segments,
        "file",
        second_meta.dev(),
        second_meta.ino(),
        second_meta.len(),
        lstat_mtime_ms(&second_meta),
    );
    assert_ne!(first_identity, second_identity);
    assert_ne!(
        (first_meta.dev(), first_meta.ino(), first_meta.len()),
        (second_meta.dev(), second_meta.ino(), second_meta.len())
    );
    assert_eq!(fs::read(&leaf).unwrap(), b"replacement-bytes-longer");
}

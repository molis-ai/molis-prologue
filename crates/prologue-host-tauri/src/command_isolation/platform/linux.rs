//! Linux Bubblewrap launcher. Stdin is reserved for the user's command, so
//! the filter is sent over a separate close-on-exec descriptor.
use super::*;
use base64::Engine;
use std::collections::{BTreeMap, HashSet};
use std::io::{self, ErrorKind, Write};
use std::os::fd::AsRawFd;
use std::os::unix::fs::FileTypeExt;
use std::os::unix::net::UnixStream;
use std::os::unix::process::CommandExt;

#[derive(serde::Deserialize)]
struct Linux {
    base: Vec<String>,
    #[serde(rename = "privateMounts")]
    private_mounts: Vec<PathBuf>,
    #[serde(rename = "nameOnly")]
    name_only: HashSet<String>,
    seal: Vec<String>,
    seccomp: String,
}

static POLICY: LazyLock<Linux> = LazyLock::new(|| {
    serde_json::from_str(include_str!(
        "../../../../../packages/sdk/src/host/plugin/linux-isolation.json"
    ))
    .expect("Built-in Linux sandbox policy")
});

fn command() -> Result<Command, HostError> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(&POLICY.seccomp)
        .map_err(|_| denied())?;
    let (mut tx, rx) = UnixStream::pair().map_err(|_| denied())?;
    tx.write_all(&bytes).map_err(|_| denied())?;
    drop(tx);
    let mut launcher = Command::new("/usr/bin/bwrap");
    launcher
        .env_clear()
        .args(&POLICY.base)
        .arg("--seccomp")
        .arg(rx.as_raw_fd().to_string());
    // SAFETY: only fcntl on our own filter descriptor after fork. Never change
    // descriptor inheritance on the parent process or expose application pipes.
    unsafe {
        launcher.pre_exec(move || {
            if libc::fcntl(rx.as_raw_fd(), libc::F_SETFD, 0) == -1 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(())
        });
    }
    Ok(launcher)
}

#[cfg(target_os = "linux")]
pub(in crate::command_isolation) fn available() -> bool {
    cfg!(any(target_arch = "aarch64", target_arch = "x86_64"))
        && command().is_ok_and(|mut cmd| {
            cmd.args(&POLICY.seal)
                .args(["--", "/usr/bin/true"])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .current_dir("/")
                .status()
                .is_ok_and(|s| s.success())
        })
}

// Denied ancestors are never traversed. Only multi-part rules need the parent names.
fn sensitive_entry(path: &Path, name: &str) -> bool {
    static NESTED: LazyLock<Vec<&str>> = LazyLock::new(|| {
        workspace::HARD_SENSITIVE
            .iter()
            .filter_map(|rule| rule.rsplit_once('/').map(|(_, end)| end))
            .collect()
    });
    if NESTED.iter().any(|end| name.eq_ignore_ascii_case(end)) {
        workspace::hits_hard_sensitive(&path.to_string_lossy().split('/').collect::<Vec<_>>())
    } else {
        workspace::hits_hard_sensitive(&[name])
    }
}

enum Mask {
    File,
    Directory,
    Git,
}

impl Mask {
    fn for_entry(ty: std::fs::FileType, git: bool) -> Self {
        if !ty.is_dir() {
            Self::File
        } else if git {
            Self::Git
        } else {
            Self::Directory
        }
    }

    fn apply(self, launcher: &mut Command, path: &Path) {
        if matches!(self, Self::File) {
            launcher.args(["--ro-bind", "/dev/null"]).arg(path);
            return;
        }
        launcher.arg("--tmpfs").arg(path);
        if matches!(self, Self::Git) {
            let head = path.join("HEAD");
            if head.symlink_metadata().is_ok_and(|meta| meta.is_file()) {
                launcher.arg("--ro-bind").arg(&head).arg(&head);
            }
        }
        launcher.arg("--remount-ro").arg(path);
    }
}

fn existing<T>(result: io::Result<T>) -> Result<Option<T>, HostError> {
    match result {
        Ok(value) => Ok(Some(value)),
        Err(e) if matches!(e.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) => Ok(None),
        Err(_) => Err(denied()),
    }
}

fn fixed_masks(home: &Path, store: &Path) -> Result<BTreeMap<PathBuf, Mask>, HostError> {
    let mut masks = BTreeMap::new();
    let locations = workspace::HARD_SENSITIVE
        .into_iter()
        .filter(|name| !POLICY.name_only.contains(*name))
        .map(|name| home.join(name))
        .chain([store.to_path_buf()])
        .collect::<HashSet<_>>();
    for path in locations {
        let Some(meta) = existing(path.symlink_metadata())? else {
            continue;
        };
        // A fixed location may be a link into a dotfiles directory. Never walk its target.
        if meta.is_symlink() {
            if let Some(real) = existing(path.canonicalize())?
                && let Some(target) = existing(real.metadata())?
            {
                masks.insert(real, Mask::for_entry(target.file_type(), false));
            }
        } else {
            masks.insert(path, Mask::for_entry(meta.file_type(), false));
        }
    }
    Ok(masks)
}

// Include other commands' CONNECT listeners even though their directories are outside our mounts.
fn host_sockets(masks: &mut BTreeMap<PathBuf, Mask>, table: &[u8]) {
    use std::os::unix::ffi::OsStrExt;
    let mut seen = HashSet::new();
    for row in table.split(|&byte| byte == b'\n') {
        let Some(index) = row.iter().position(|&byte| byte == b'/') else {
            continue;
        };
        let (fields, address) = row.split_at(index);
        if !fields.ends_with(b" ")
            || !seen.insert(address)
            || fields
                .split(|&b| b == b' ')
                .filter(|s| !s.is_empty())
                .count()
                != 7
        {
            continue;
        }
        // The listener can have closed or belong to another user.
        if let Ok(path) = Path::new(OsStr::from_bytes(address)).canonicalize()
            && path
                .symlink_metadata()
                .is_ok_and(|m| m.file_type().is_socket())
        {
            masks.insert(path, Mask::File);
        }
    }
}

/// The workspace (even during a read-only diagnostic) and writable directories are the only walk roots.
fn protect(
    launcher: &mut Command,
    mounts: &[(PathBuf, bool)],
    scope: &Scope<'_>,
    home: &Path,
    sockets: &[u8],
) -> Result<(), HostError> {
    let mut masks = fixed_masks(home, scope.store)?;
    host_sockets(&mut masks, sockets);
    let repository = |path: &Path| {
        scope.metadata == Some(path)
            || scope
                .source
                .is_some_and(|source| source.join(".git") == path)
    };
    // Git probes each ancestor. Never enumerate the ancestor's other children.
    for parent in scope.root.ancestors().skip(1) {
        let path = parent.join(".git");
        if !masks.contains_key(&path)
            && !repository(&path)
            && let Some(meta) = existing(path.symlink_metadata())?
            && !meta.is_symlink()
        {
            masks.insert(path, Mask::for_entry(meta.file_type(), true));
        }
    }
    let mut pending = Vec::<PathBuf>::new();
    // The caller ordered the mounts with parents first.
    for (path, write) in mounts {
        if (*write || path == scope.root)
            && !masks.contains_key(path)
            && !has_segment(path, "node_modules")
            && !pending.iter().any(|parent| path.starts_with(parent))
            && path.symlink_metadata().map_err(|_| denied())?.is_dir()
        {
            pending.push(path.clone());
        }
    }
    while let Some(dir) = pending.pop() {
        let entries = match std::fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(error) if error.kind() == ErrorKind::NotFound => continue,
            Err(error) if error.kind() == ErrorKind::PermissionDenied => {
                masks.insert(dir, Mask::Directory);
                continue;
            }
            Err(_) => return Err(denied()),
        };
        for item in entries {
            let item = item.map_err(|_| denied())?;
            let ty = item.file_type().map_err(|_| denied())?;
            let path = item.path();
            if ty.is_symlink() || masks.contains_key(&path) {
                continue;
            }
            let name = item.file_name();
            let name = name.to_string_lossy();
            let git = name.eq_ignore_ascii_case(".git");
            if git && repository(&path) {
                continue;
            }
            if git || ty.is_socket() || sensitive_entry(&path, &name) {
                masks.insert(path, Mask::for_entry(ty, git));
            } else if ty.is_dir() {
                if name.eq_ignore_ascii_case("node_modules") {
                    // A command may change the dependencies of its workspace, its temporary directory and the App's caches;
                    // those of any other writable tree stay read-only.
                    let own = scope
                        .caches
                        .iter()
                        .map(PathBuf::as_path)
                        .chain(scope.temp)
                        .any(|base| path.starts_with(base))
                        || path.starts_with(scope.root)
                            && mounts
                                .iter()
                                .any(|(base, write)| *write && base == scope.root);
                    if !own
                        && mounts
                            .iter()
                            .any(|(base, write)| *write && path.starts_with(base))
                    {
                        launcher.arg("--ro-bind").arg(&path).arg(&path);
                    }
                    continue;
                }
                pending.push(path);
            }
        }
    }
    // Reverse path order masks children before their parent, after all read-only binds.
    for (path, mask) in masks.into_iter().rev() {
        if POLICY
            .private_mounts
            .iter()
            .any(|dir| path.starts_with(dir))
            && !mounts.iter().any(|(root, _)| path.starts_with(root))
        {
            continue;
        }
        mask.apply(launcher, &path);
    }
    Ok(())
}

#[cfg(target_os = "linux")]
pub(super) fn launch(scope: &Scope<'_>, endpoint: Option<&Endpoint>) -> Result<Command, HostError> {
    let mut launcher = command()?;
    let mut mounts = vec![(
        scope.root.to_path_buf(),
        !scope.diagnostic && !has_segment(scope.root, "node_modules"),
    )];
    mounts.extend(scope.caches.iter().map(|path| (path.clone(), true)));
    if let Some(temp) = scope.temp {
        mounts.push((temp.to_path_buf(), true));
    }
    if let Some(named) = scope.grants {
        if named.network != endpoint.is_some() {
            return Err(denied());
        }
        for grant in &named.paths {
            let write = grant.access == GrantAccess::Write;
            mounts.push((
                permitted_grant_path(Path::new(&grant.path), scope.store, write)?,
                write,
            ));
        }
    }
    if let Some(source) = scope.source
        && scope.metadata != Some(source)
    {
        let stage = scope.metadata.and_then(Path::parent).ok_or_else(denied)?;
        if permitted_path(stage, scope.store)? != stage
            || !stage.starts_with(scope.root)
            || stage == scope.root
            || source.starts_with(stage)
        {
            return Err(denied());
        }
        mounts[0].1 = false;
        if source != scope.root {
            mounts.push((source.to_path_buf(), false));
        }
        mounts.push((stage.to_path_buf(), true));
    }
    mounts.sort_by_key(|(path, _)| path.as_os_str().len());
    for (path, write) in &mounts {
        // Starting the walk here must not bypass a protected ancestor.
        if path.parent().is_none()
            || path.starts_with(scope.store)
            || has_segment(path, ".git")
            || workspace::hits_hard_sensitive(
                &path.to_string_lossy().split('/').collect::<Vec<_>>(),
            )
        {
            return Err(denied());
        }
        launcher
            .arg(if *write { "--bind" } else { "--ro-bind" })
            .arg(path)
            .arg(path);
    }
    let home = std::env::home_dir().ok_or_else(denied)?;
    let sockets = std::fs::read("/proc/net/unix").map_err(|_| denied())?;
    protect(&mut launcher, &mounts, scope, &home, &sockets)?;
    if let Some(endpoint) = endpoint {
        let exe = std::env::current_exe().map_err(|_| denied())?;
        let helper = exe.with_file_name("prologue-connect-relay");
        #[cfg(feature = "testing")]
        let helper = if !helper.is_file()
            && exe.parent().and_then(Path::file_name) == Some(OsStr::new("deps"))
        {
            exe.parent()
                .ok_or_else(denied)?
                .with_file_name("prologue-connect-relay")
        } else {
            helper
        };
        if !helper.is_file() {
            return Err(HostError::new(
                "HOST_CAPABILITY_MISSING",
                "The Linux command relay is not installed.",
            ));
        }
        launcher
            .arg("--ro-bind")
            .arg(helper)
            .arg("/run/prologue/relay")
            .arg("--ro-bind")
            .arg(&endpoint.socket.path)
            .arg("/run/prologue/host.sock");
    }
    launcher.args(&POLICY.seal);
    if let Some(cwd) = scope.cwd {
        launcher.arg("--chdir").arg(cwd);
    }
    launcher.arg("--");
    if endpoint.is_some() {
        launcher.arg("/run/prologue/relay");
    }
    launcher.arg(scope.entry);
    Ok(launcher)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::os::unix::fs::symlink;
    use std::os::unix::net::UnixListener;

    #[test]
    fn masks_fixed_locations_and_limits_name_matching_to_command_trees() {
        let scratch = tempfile::tempdir().unwrap();
        let base = scratch.path().canonicalize().unwrap();
        let home = base.join("home");
        let root = base.join("repo/project");
        let store = base.join("store");
        let cache = home.join(".cargo");
        let temp = base.join("tmp");
        let outside = base.join("read-only");
        let modules = root.join("node_modules");
        let git = base.join("repo/.git");
        let credentials = home.join(".config/gcloud");
        for path in [
            &root,
            &store,
            &cache,
            &temp,
            &outside,
            &modules,
            &git,
            &credentials,
        ] {
            fs::create_dir_all(path).unwrap();
        }
        let hidden = [
            home.join(".vault-token"),
            cache.join("credentials.toml"),
            root.join(".env"),
            cache.join("id_rsa"),
            temp.join("test.pem"),
        ];
        let unmasked = [
            outside.join(".env"),
            home.join("id_rsa"),
            modules.join(".env"),
            root.join(".env.example"),
        ];
        for path in hidden.iter().chain(&unmasked) {
            fs::write(path, "fixture").unwrap();
        }
        fs::write(git.join("HEAD"), "ref: refs/heads/main").unwrap();
        symlink(&outside, root.join("link")).unwrap();
        let socket = home.join("server socket");
        let _listener = UnixListener::bind(&socket).unwrap();
        let table = format!(
            "0000: 00000002 00000000 00010000 0001 01  1948 {}",
            socket.display()
        );
        let scope = Scope {
            root: &root,
            store: &store,
            entry: Path::new("/usr/bin/true"),
            caches: std::slice::from_ref(&cache),
            temp: Some(&temp),
            grants: None,
            metadata: Some(&root.join(".git")),
            source: None,
            #[cfg(target_os = "linux")]
            diagnostic: true,
            #[cfg(target_os = "linux")]
            cwd: Some(&root),
        };
        let mounts = [
            (root.clone(), false),
            (outside, false),
            (cache.clone(), true),
            (temp.clone(), true),
        ];
        let mut launcher = command().unwrap();
        protect(&mut launcher, &mounts, &scope, &home, table.as_bytes()).unwrap();
        launcher.args(&POLICY.seal);
        let args: Vec<_> = launcher.get_args().collect();
        for file in hidden.iter().chain([&socket]) {
            assert!(
                args.windows(3).any(|w| w
                    == [
                        OsStr::new("--ro-bind"),
                        OsStr::new("/dev/null"),
                        file.as_os_str()
                    ]),
                "{file:?}"
            );
        }
        for dir in [&credentials, &store, &git] {
            assert!(
                args.windows(2)
                    .any(|w| w == [OsStr::new("--tmpfs"), dir.as_os_str()]),
                "{dir:?}"
            );
        }
        assert!(args.contains(&git.join("HEAD").as_os_str()));
        for path in unmasked {
            assert!(!args.contains(&path.as_os_str()), "{path:?}");
        }
    }
}

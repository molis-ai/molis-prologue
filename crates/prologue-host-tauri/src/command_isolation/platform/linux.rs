//! Linux Bubblewrap launcher. Stdin is reserved for the user's command, so
//! the filter is sent over a separate close-on-exec descriptor.
use super::*;
use base64::Engine;
use std::io::Write;
use std::os::fd::AsRawFd;
use std::os::unix::net::UnixStream;
use std::os::unix::process::CommandExt;

#[derive(serde::Deserialize)]
struct Linux {
    base: Vec<String>,
    seal: Vec<String>,
    seccomp: String,
    system: Vec<PathBuf>,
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

/// Cargo's registry token file, wherever a mounted tree holds it.
fn cargo_credentials(path: &Path) -> bool {
    let mut parts = path
        .iter()
        .rev()
        .map(|part| part.to_string_lossy().to_lowercase());
    matches!(
        parts.next().as_deref(),
        Some("credentials" | "credentials.toml")
    ) && parts.next().as_deref() == Some(".cargo")
}

/// `depth`: how many levels below the mount are looked at. An App-declared toolchain or cache holds whole package trees, so
/// only its top levels are walked, where a token or a repository sits; the workspace and named grants are walked whole.
fn protect(
    launcher: &mut Command,
    mount: &Path,
    scope: &Scope<'_>,
    depth: usize,
) -> Result<(), HostError> {
    if !mount.is_dir() {
        return Ok(());
    }
    let mut pending = vec![(mount.to_path_buf(), 0usize)];
    while let Some((dir, level)) = pending.pop() {
        for item in std::fs::read_dir(&dir).map_err(|_| denied())? {
            let item = item.map_err(|_| denied())?;
            let ty = item.file_type().map_err(|_| denied())?;
            if ty.is_symlink() {
                continue;
            }
            let path = item.path();
            let name = item.file_name();
            let name = name.to_string_lossy();
            let git = name.eq_ignore_ascii_case(".git");
            if git
                && (scope.metadata == Some(&path)
                    || scope
                        .source
                        .is_some_and(|source| source.join(".git") == path))
            {
                continue;
            }
            if git
                || path == scope.store
                || workspace::hits_hard_sensitive(&[&name])
                || cargo_credentials(&path)
            {
                if ty.is_dir() {
                    launcher.arg("--tmpfs").arg(&path);
                    if git {
                        let head = path.join("HEAD");
                        if head.symlink_metadata().is_ok_and(|meta| meta.is_file()) {
                            launcher.arg("--ro-bind").arg(&head).arg(&head);
                        }
                    }
                    launcher.arg("--remount-ro").arg(&path);
                } else {
                    launcher.args(["--ro-bind", "/dev/null"]).arg(&path);
                }
            } else if ty.is_dir() {
                if name.eq_ignore_ascii_case("node_modules") {
                    launcher.arg("--ro-bind").arg(&path).arg(&path);
                }
                if level + 1 < depth {
                    pending.push((path, level + 1));
                }
            }
        }
    }
    Ok(())
}

pub(super) fn launch(scope: &Scope<'_>, endpoint: Option<&Endpoint>) -> Result<Command, HostError> {
    let mut launcher = command()?;
    // The person's Git configuration, read-only, as on macOS. Credentials and keys are never in these paths.
    if let Some(home) =
        std::env::var_os("HOME").and_then(|home| Path::new(&home).canonicalize().ok())
        && home.parent().is_some()
    {
        let git = home.join(".config").join("git");
        for path in [
            home.join(".gitconfig"),
            git.join("config"),
            git.join("ignore"),
            git.join("attributes"),
        ] {
            launcher.arg("--ro-bind-try").arg(&path).arg(&path);
        }
    }
    let mut mounts = vec![(scope.root.to_path_buf(), !scope.diagnostic)];
    // The App's toolchains (read and run) and caches (read and write), and this command's own temporary directory;
    // protected entries inside them are masked like the workspace's.
    mounts.extend(scope.toolchains.iter().map(|path| (path.clone(), false)));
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
        if path.parent().is_none() || path.starts_with(scope.store) {
            return Err(denied());
        }
        launcher
            .arg(if *write { "--bind" } else { "--ro-bind" })
            .arg(path)
            .arg(path);
    }
    if !POLICY
        .system
        .iter()
        .chain(mounts.iter().map(|(path, _)| path))
        .any(|p| scope.entry.starts_with(p))
    {
        launcher.arg("--ro-bind").arg(scope.file).arg(scope.entry);
    }
    for (i, (path, _)) in mounts.iter().enumerate() {
        if !mounts[..i].iter().any(|(p, _)| path.starts_with(p)) {
            let declared = scope.toolchains.contains(path) || scope.caches.contains(path);
            protect(
                &mut launcher,
                path,
                scope,
                if declared { 2 } else { usize::MAX },
            )?;
        }
    }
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

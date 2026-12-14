use crate::command_network::Endpoint;
use crate::processes::{CommandGrants, SpawnOptions};
use prologue_host_contract::{HostCapabilityState, HostError};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};

/// Created by native code. The IPC side may request a narrower scope but cannot
/// set this decision or invent the trusted root.
pub(crate) struct CommandIsolation {
    store: PathBuf,
    allow_command_escalation: bool,
    directories: CommandDirectories,
    ready: bool,
    approved_if_missing: AtomicBool,
}

/// What the App lets every isolated command use beyond its workspace: toolchains to read and run, caches to read and
/// write (`commandToolchains` / `commandCaches`). The same rules as the Node Host's options, checked when the plugin starts.
#[derive(Default)]
pub(crate) struct CommandDirectories {
    pub(crate) toolchains: Vec<PathBuf>,
    pub(crate) caches: Vec<PathBuf>,
}

impl CommandDirectories {
    pub(crate) fn validated(
        toolchains: &[PathBuf],
        caches: &[PathBuf],
        store: &Path,
    ) -> Result<Self, HostError> {
        let home = std::env::var_os("HOME").and_then(|home| Path::new(&home).canonicalize().ok());
        let store = store.canonicalize().unwrap_or_else(|_| store.to_path_buf());
        let check = |paths: &[PathBuf], write: bool| -> Result<Vec<PathBuf>, HostError> {
            let mut out: Vec<PathBuf> = Vec::new();
            for raw in paths {
                let invalid = || {
                    HostError::new(
                        "RUNTIME_OPTIONS_INVALID",
                        "commandToolchains and commandCaches take existing absolute directories, never /, the home directory or above it, the Host's store, a .git or node_modules tree, the person's Git configuration or a protected path, and never overlapping each other.",
                    )
                };
                if !raw.is_absolute() {
                    return Err(invalid());
                }
                let real = raw.canonicalize().map_err(|_| invalid())?;
                let parts: Vec<&str> = real.to_str().ok_or_else(invalid)?.split('/').collect();
                let segment = |name: &str| parts.iter().any(|part| part.eq_ignore_ascii_case(name));
                if real.parent().is_none()
                    || home.as_deref().is_some_and(|home| home.starts_with(&real))
                    || (write
                        && home.as_deref().is_some_and(|home| {
                            home.join(".gitconfig").starts_with(&real)
                                || home.join(".config").join("git").starts_with(&real)
                        }))
                    || real.starts_with(&store)
                    || store.starts_with(&real)
                    || crate::workspace::hits_hard_sensitive(&parts)
                    || segment(".git")
                    || (write && segment("node_modules"))
                    || !real.is_dir()
                {
                    return Err(invalid());
                }
                if !out.contains(&real) {
                    out.push(real);
                }
            }
            Ok(out)
        };
        let toolchains = check(toolchains, false)?;
        let caches = check(caches, true)?;
        if toolchains.iter().any(|tool| {
            caches
                .iter()
                .any(|cache| tool.starts_with(cache) || cache.starts_with(tool))
        }) {
            return Err(HostError::new(
                "RUNTIME_OPTIONS_INVALID",
                "A command toolchain and a command cache must not overlap.",
            ));
        }
        Ok(Self { toolchains, caches })
    }
}

impl CommandIsolation {
    pub(crate) fn new(
        store: PathBuf,
        allow_command_escalation: bool,
        directories: CommandDirectories,
    ) -> Self {
        Self {
            store,
            allow_command_escalation,
            directories,
            ready: platform::available(),
            approved_if_missing: AtomicBool::new(false),
        }
    }
    pub(crate) fn capability(&self) -> HostCapabilityState {
        if self.ready {
            HostCapabilityState::Present
        } else {
            HostCapabilityState::Absent
        }
    }
    pub(crate) fn command_escalation(&self) -> bool {
        cfg!(target_os = "macos") && self.ready && self.allow_command_escalation
    }
    pub(crate) fn set_consent(&self, approved: bool) {
        self.approved_if_missing.store(approved, Ordering::Release);
    }
    pub(crate) fn prepare(
        &self,
        command: Command,
        options: &SpawnOptions,
        grants: Option<&CommandGrants>,
        endpoint: Option<&Endpoint>,
        temp: Option<&Path>,
    ) -> Result<Command, HostError> {
        if options.escalate && !self.command_escalation() {
            return Err(HostError::new(
                "HOST_CAPABILITY_MISSING",
                "The Host has not enabled commands outside this workspace.",
            ));
        }
        if !self.ready {
            if self.approved_if_missing.load(Ordering::Acquire) {
                #[cfg(windows)]
                return windows_job(command);
                #[cfg(not(windows))]
                return Ok(command);
            }
            return Err(missing());
        }
        let root = options.root.as_deref().ok_or_else(|| {
            HostError::new(
                "ROOT_NOT_FOUND",
                "The command needs an authorized workspace.",
            )
        })?;
        platform::prepare(
            command,
            root,
            &self.store,
            options,
            grants,
            endpoint,
            &self.directories,
            temp,
        )
    }
}

#[cfg(windows)]
fn windows_job(command: Command) -> Result<Command, HostError> {
    let executable = std::env::current_exe()
        .map_err(|_| missing())?
        .with_file_name("prologue-command-job.exe");
    if !executable.is_file() {
        return Err(HostError::new(
            "HOST_CAPABILITY_MISSING",
            "The Windows command companion is not installed.",
        ));
    }
    let mut job = Command::new(executable);
    job.env_clear()
        .arg(std::process::id().to_string())
        .arg(command.get_program())
        .args(command.get_args());
    for (key, value) in command.get_envs() {
        if let Some(value) = value {
            job.env(key, value);
        }
    }
    Ok(job)
}

fn missing() -> HostError {
    HostError::new(
        "HOST_CAPABILITY_MISSING",
        "OS command isolation is unavailable. Obtain informed consent before running without it.",
    )
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
mod platform {
    use super::*;

    pub(super) fn available() -> bool {
        false
    }
    #[expect(
        clippy::too_many_arguments,
        reason = "The same signature as the isolated platforms"
    )]
    pub(super) fn prepare(
        _: Command,
        _: &Path,
        _: &Path,
        _: &SpawnOptions,
        _: Option<&CommandGrants>,
        _: Option<&Endpoint>,
        _: &CommandDirectories,
        _: Option<&Path>,
    ) -> Result<Command, HostError> {
        Err(missing())
    }
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
mod platform {
    use super::*;
    use crate::processes::{GrantAccess, never_run};
    use crate::workspace;
    use std::ffi::OsStr;
    use std::os::unix::fs::PermissionsExt;
    use std::process::Stdio;
    use std::sync::LazyLock;

    #[cfg(target_os = "linux")]
    mod linux;
    #[cfg(target_os = "macos")]
    mod macos;

    #[cfg(target_os = "linux")]
    pub(super) use linux::available;
    #[cfg(target_os = "macos")]
    pub(super) use macos::available;

    struct Scope<'a> {
        root: &'a Path,
        store: &'a Path,
        /// The App's toolchains (read and run), caches (read and write), and this command's own temporary directory.
        toolchains: &'a [PathBuf],
        caches: &'a [PathBuf],
        temp: Option<&'a Path>,
        entry: &'a Path,
        file: &'a Path,
        grants: Option<&'a CommandGrants>,
        metadata: Option<&'a Path>,
        source: Option<&'a Path>,
        #[cfg(target_os = "linux")]
        diagnostic: bool,
        #[cfg(target_os = "linux")]
        cwd: Option<&'a Path>,
    }
    #[derive(serde::Deserialize)]
    struct GitDiagnostic {
        prefix: Vec<String>,
        #[serde(rename = "checkoutPrefix")]
        checkout_prefix: Vec<String>,
        commands: Vec<String>,
    }
    static GIT: LazyLock<GitDiagnostic> = LazyLock::new(|| {
        serde_json::from_str(include_str!(
            "../../../packages/sdk/src/host/core/git-diagnostic.json"
        ))
        .expect("Built-in Git diagnostic parameters")
    });

    fn denied() -> HostError {
        HostError::new(
            "COMMAND_DENIED",
            "The requested command scope is unavailable.",
        )
    }

    fn has_segment(path: &Path, needle: &str) -> bool {
        path.components().any(|component| {
            matches!(
                component,
                std::path::Component::Normal(name)
                    if name.to_string_lossy().eq_ignore_ascii_case(needle)
            )
        })
    }

    fn permitted_path(path: &Path, store: &Path) -> Result<PathBuf, HostError> {
        let real = path.canonicalize().map_err(|_| denied())?;
        if real.starts_with(store)
            || workspace::hits_hard_sensitive(
                &real
                    .to_str()
                    .ok_or_else(denied)?
                    .split('/')
                    .collect::<Vec<_>>(),
            )
        {
            return Err(denied());
        }
        Ok(real)
    }

    fn permitted_grant_path(path: &Path, store: &Path, write: bool) -> Result<PathBuf, HostError> {
        let real = permitted_path(path, store)?;
        if has_segment(&real, ".git") || (write && has_segment(&real, "node_modules")) {
            return Err(denied());
        }
        Ok(real)
    }

    fn executable(command: &Command, store: &Path) -> Result<(PathBuf, PathBuf), HostError> {
        let input = Path::new(command.get_program());
        let path = if input.is_absolute() {
            input.to_owned()
        } else {
            let search = command
                .get_envs()
                .find(|(key, _)| *key == "PATH")
                .and_then(|(_, value)| value)
                .unwrap_or_else(|| OsStr::new("/usr/bin:/bin"));
            std::env::split_paths(search)
                .filter(|dir| dir.is_absolute())
                .map(|dir| dir.join(input))
                .find(|file| {
                    file.metadata()
                        .is_ok_and(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
                })
                .ok_or_else(|| {
                    HostError::new("COMMAND_FAILED", "That executable could not be started.")
                })?
        };
        let file = match path.canonicalize() {
            Ok(real) => {
                if real.starts_with(store)
                    || workspace::hits_hard_sensitive(
                        &real
                            .to_str()
                            .ok_or_else(denied)?
                            .split('/')
                            .collect::<Vec<_>>(),
                    )
                {
                    return Err(denied());
                }
                real
            }
            Err(_) => {
                return Err(HostError::new(
                    "COMMAND_FAILED",
                    "That executable could not be started.",
                ));
            }
        };
        if never_run(
            file.file_name()
                .and_then(OsStr::to_str)
                .ok_or_else(denied)?,
        ) {
            return Err(denied());
        }
        let entry = path
            .parent()
            .ok_or_else(denied)?
            .canonicalize()
            .map_err(|_| denied())?
            .join(path.file_name().ok_or_else(denied)?);
        Ok((entry, file))
    }

    #[expect(
        clippy::too_many_arguments,
        reason = "Scope, grants, network, directories and the temporary directory are one launch"
    )]
    pub(super) fn prepare(
        command: Command,
        root: &Path,
        store: &Path,
        options: &SpawnOptions,
        grants: Option<&CommandGrants>,
        endpoint: Option<&Endpoint>,
        directories: &CommandDirectories,
        temp: Option<&Path>,
    ) -> Result<Command, HostError> {
        let store = store.canonicalize().map_err(|_| denied())?;
        let (entry, file) = executable(&command, &store)?;
        let git = command.get_program() == "git";
        let mut args: Vec<_> = command.get_args().collect();
        let offset = if git
            && args
                .iter()
                .take(GIT.prefix.len())
                .copied()
                .eq(GIT.prefix.iter().map(OsStr::new))
        {
            GIT.prefix.len()
        } else {
            0
        };
        let diagnostic = git
            && options.checkout.is_none()
            && args
                .get(offset)
                .and_then(|s| s.to_str())
                .is_some_and(|verb| GIT.commands.iter().any(|entry| verb == entry));
        let source;
        let metadata;
        let (meta, origin) = if git && let Some(checkout) = &options.checkout {
            if file.starts_with(root)
                || !args
                    .iter()
                    .take(GIT.checkout_prefix.len())
                    .copied()
                    .eq(GIT.checkout_prefix.iter().map(OsStr::new))
            {
                return Err(denied());
            }
            let dir = workspace::resolve_inside_for_write(root, &checkout.directory)?;
            if dir == root {
                return Err(denied());
            }
            metadata = dir.join(".git");
            source = match &checkout.local_source {
                None => metadata.clone(),
                Some(name) => {
                    let path = if name.starts_with("file:") {
                        url::Url::parse(name)
                            .map_err(|_| denied())?
                            .to_file_path()
                            .map_err(|_| denied())?
                    } else {
                        dir.join(name)
                    };
                    let source = permitted_path(&path, &store)?;
                    if !source.is_dir() || source.parent().is_none() || has_segment(&source, ".git")
                    {
                        return Err(denied());
                    }
                    source
                }
            };
            if let Some(raw) = &checkout.local_source
                && let Some(separator) = args.iter().position(|s| *s == "--")
                && let Some(operand) = args.get_mut(separator + 1)
                && *operand == OsStr::new(raw)
            {
                *operand = source.as_os_str();
            }

            (Some(metadata.as_path()), Some(source.as_path()))
        } else if diagnostic {
            if file.starts_with(root) {
                return Err(denied());
            }

            metadata = root.join(".git");
            (Some(metadata.as_path()), None)
        } else {
            (None, None)
        };
        let scope = Scope {
            root,
            store: &store,
            toolchains: &directories.toolchains,
            caches: &directories.caches,
            temp,
            entry: &entry,
            file: &file,
            grants,
            metadata: meta,
            source: origin,
            #[cfg(target_os = "linux")]
            diagnostic,
            #[cfg(target_os = "linux")]
            cwd: command.get_current_dir(),
        };
        #[cfg(target_os = "macos")]
        let mut launcher = macos::launch(&scope, options.escalate, endpoint)?;
        #[cfg(target_os = "linux")]
        let mut launcher = linux::launch(&scope, endpoint)?;
        if diagnostic {
            launcher
                .args(["--no-optional-locks", "--no-pager"])
                .args(&GIT.prefix)
                .args(&args[offset..]);
        } else {
            launcher.args(args);
        }
        for (key, value) in command.get_envs() {
            if endpoint.is_some()
                && key.to_str().is_some_and(|key| {
                    ["http_proxy", "https_proxy", "all_proxy", "no_proxy"]
                        .iter()
                        .any(|name| key.eq_ignore_ascii_case(name))
                })
            {
                continue;
            }
            if diagnostic && (key == "HOME" || key == "XDG_CONFIG_HOME") {
                continue;
            }
            if let Some(value) = value {
                launcher.env(key, value);
            }
        }
        Ok(launcher)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "macos")]
    #[test]
    fn multiple_path_names_reach_their_shared_program() {
        use std::os::unix::fs::{PermissionsExt, symlink};
        let root = std::env::temp_dir().join(format!("prologue-alias-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir(&root).unwrap();
        let script = root.join("multi");
        std::fs::write(&script, "#!/bin/sh\necho \"${0##*/}\"\n").unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        let host = CommandIsolation::new(
            PathBuf::from("/var/empty"),
            false,
            CommandDirectories::default(),
        );
        let options = SpawnOptions {
            root: Some(root.canonicalize().unwrap()),
            ..Default::default()
        };
        for alias in ["format-one", "format-two"] {
            symlink("multi", root.join(alias)).unwrap();
            let mut command = Command::new(alias);
            command.env_clear().env("PATH", &root);
            let result = host
                .prepare(command, &options, None, None, None)
                .unwrap()
                .current_dir(&root)
                .output()
                .unwrap();
            assert_eq!(String::from_utf8(result.stdout).unwrap().trim(), alias);
        }
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn command_directories_take_only_existing_absolute_directories_inside_the_boundaries() {
        let scratch = tempfile::tempdir().expect("scratch");
        let store = scratch.path().join("store");
        let tools = scratch.path().join("tools");
        let nested = tools.join("cache");
        let modules = scratch.path().join("node_modules");
        for dir in [&store, &nested, &modules] {
            std::fs::create_dir_all(dir).expect("dir");
        }
        let check = |toolchains: &[PathBuf], caches: &[PathBuf]| {
            CommandDirectories::validated(toolchains, caches, &store)
        };
        let one = std::slice::from_ref;
        assert!(check(one(&tools), &[]).is_ok());
        assert!(
            check(one(&modules), &[]).is_ok(),
            "a toolchain may live in node_modules"
        );
        let refused = [
            PathBuf::from("/"),
            PathBuf::from("relative"),
            scratch.path().join("missing"),
            store.clone(),
        ];
        for path in &refused {
            assert!(check(one(path), &[]).is_err(), "{path:?}");
        }
        assert!(
            check(&[], one(&modules)).is_err(),
            "a cache is never written in node_modules"
        );
        assert!(
            check(one(&tools), one(&nested)).is_err(),
            "a toolchain and a cache never overlap"
        );
        assert!(
            check(&[tools.clone(), tools.clone()], &[])
                .is_ok_and(|dirs| dirs.toolchains.len() == 1),
            "duplicates are one directory"
        );
        if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
            assert!(
                check(one(&home), &[]).is_err(),
                "never the home directory itself"
            );
            if let Some(parent) = home.parent() {
                assert!(
                    check(&[parent.to_path_buf()], &[]).is_err(),
                    "never anything holding the home directory"
                );
            }
        }
    }

    #[test]
    fn an_unavailable_host_needs_consent_for_each_dispatch_until_revoked() {
        let store = std::env::temp_dir();
        let init = || CommandIsolation {
            store: store.clone(),
            allow_command_escalation: true,
            directories: CommandDirectories::default(),
            ready: false,
            approved_if_missing: AtomicBool::new(false),
        };
        let attempt = |host: &CommandIsolation| {
            host.prepare(
                Command::new("echo"),
                &SpawnOptions::default(),
                None,
                None,
                None,
            )
        };
        let host = init();
        assert_eq!(
            attempt(&host).unwrap_err().code(),
            "HOST_CAPABILITY_MISSING"
        );
        host.set_consent(true);
        assert!(attempt(&host).is_ok());
        assert_eq!(
            attempt(&init()).unwrap_err().code(),
            "HOST_CAPABILITY_MISSING"
        );
        host.set_consent(false);
        assert_eq!(
            attempt(&host).unwrap_err().code(),
            "HOST_CAPABILITY_MISSING"
        );
    }

    #[cfg(any(target_os = "macos", target_os = "linux"))]
    #[test]
    fn grants_reject_git_and_writable_node_modules_and_missing_absolute_exe_fails_as_command_failed()
     {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("work");
        let outside_git = temp.path().join("other/.git");
        let outside_nm = temp.path().join("other/node_modules");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::create_dir_all(&outside_git).unwrap();
        std::fs::create_dir_all(&outside_nm).unwrap();
        let store = temp.path().join("store");
        std::fs::create_dir_all(&store).unwrap();
        let host = CommandIsolation::new(store, false, CommandDirectories::default());
        if !host.ready {
            return;
        }
        let options = SpawnOptions {
            root: Some(root.canonicalize().unwrap()),
            ..Default::default()
        };

        let missing_abs = Command::new(temp.path().join("does-not-exist-bin"));
        assert_eq!(
            host.prepare(missing_abs, &options, None, None, None)
                .unwrap_err()
                .code(),
            "COMMAND_FAILED"
        );

        let git_grant = CommandGrants {
            paths: vec![crate::processes::PathGrant {
                path: outside_git.to_string_lossy().into_owned(),
                access: crate::processes::GrantAccess::Read,
            }],
            network: false,
        };
        let mut cmd = Command::new("/usr/bin/true");
        cmd.env_clear();
        assert_eq!(
            host.prepare(cmd, &options, Some(&git_grant), None, None)
                .unwrap_err()
                .code(),
            "COMMAND_DENIED"
        );

        let nm_write_grant = CommandGrants {
            paths: vec![crate::processes::PathGrant {
                path: outside_nm.to_string_lossy().into_owned(),
                access: crate::processes::GrantAccess::Write,
            }],
            network: false,
        };
        let mut cmd = Command::new("/usr/bin/true");
        cmd.env_clear();
        assert_eq!(
            host.prepare(cmd, &options, Some(&nm_write_grant), None, None)
                .unwrap_err()
                .code(),
            "COMMAND_DENIED"
        );

        let unsafe_checkout = SpawnOptions {
            root: Some(root.canonicalize().unwrap()),
            checkout: Some(crate::processes::Checkout {
                directory: ".stage".into(),
                local_source: None,
            }),
            ..Default::default()
        };
        let mut git_cmd = Command::new("git");
        git_cmd
            .env_clear()
            .env("PATH", "/usr/bin:/bin")
            .args(["status"]);
        assert_eq!(
            host.prepare(git_cmd, &unsafe_checkout, None, None, None)
                .unwrap_err()
                .code(),
            "COMMAND_DENIED"
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn seatbelt_blocks_non_dotted_env_suffix_and_allows_stock_git_diagnostics() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("repo");
        let store = temp.path().join("store");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::create_dir_all(&store).unwrap();
        std::fs::write(root.join(".env.prod_sample"), "SECRET=1\n").unwrap();
        std::fs::write(root.join(".env.example"), "PUBLIC=1\n").unwrap();
        assert!(
            Command::new("/usr/bin/git")
                .args(["init", "--quiet", "."])
                .current_dir(&root)
                .status()
                .unwrap()
                .success()
        );
        let host = CommandIsolation::new(store, false, CommandDirectories::default());
        let canonical_root = root.canonicalize().unwrap();
        let options = SpawnOptions {
            root: Some(canonical_root.clone()),
            ..Default::default()
        };

        let mut cat_secret = Command::new("/bin/cat");
        cat_secret
            .env_clear()
            .arg(canonical_root.join(".env.prod_sample"));
        let denied = host
            .prepare(cat_secret, &options, None, None, None)
            .unwrap()
            .current_dir(&canonical_root)
            .output()
            .unwrap();
        assert!(!denied.status.success());

        let mut cat_example = Command::new("/bin/cat");
        cat_example
            .env_clear()
            .arg(canonical_root.join(".env.example"));
        let allowed = host
            .prepare(cat_example, &options, None, None, None)
            .unwrap()
            .current_dir(&canonical_root)
            .output()
            .unwrap();
        assert!(allowed.status.success());
        assert_eq!(String::from_utf8(allowed.stdout).unwrap(), "PUBLIC=1\n");

        let mut git = Command::new("git");
        git.env_clear()
            .env("PATH", "/usr/bin:/bin")
            .args(["status", "--short"]);
        let diag = host
            .prepare(git, &options, None, None, None)
            .unwrap()
            .current_dir(&canonical_root)
            .output()
            .unwrap();
        assert!(
            diag.status.success(),
            "stock git failed: {}",
            String::from_utf8_lossy(&diag.stderr)
        );
    }
}

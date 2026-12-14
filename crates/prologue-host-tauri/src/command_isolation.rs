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
    ready: bool,
    approved_if_missing: AtomicBool,
}

impl CommandIsolation {
    pub(crate) fn new(store: PathBuf, allow_command_escalation: bool) -> Self {
        Self {
            store,
            allow_command_escalation,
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
        platform::prepare(command, root, &self.store, options, grants, endpoint)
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
    pub(super) fn prepare(
        _: Command,
        _: &Path,
        _: &Path,
        _: &SpawnOptions,
        _: Option<&CommandGrants>,
        _: Option<&Endpoint>,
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
        let file = permitted_path(&path, store)?;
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

    pub(super) fn prepare(
        command: Command,
        root: &Path,
        store: &Path,
        options: &SpawnOptions,
        grants: Option<&CommandGrants>,
        endpoint: Option<&Endpoint>,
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
            if file.starts_with(root) {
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
                    if !source.is_dir() || source.parent().is_none() {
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
        let host = CommandIsolation::new(PathBuf::from("/var/empty"), false);
        let options = SpawnOptions {
            root: Some(root.canonicalize().unwrap()),
            ..Default::default()
        };
        for alias in ["format-one", "format-two"] {
            symlink("multi", root.join(alias)).unwrap();
            let mut command = Command::new(alias);
            command.env_clear().env("PATH", &root);
            let result = host
                .prepare(command, &options, None, None)
                .unwrap()
                .current_dir(&root)
                .output()
                .unwrap();
            assert_eq!(String::from_utf8(result.stdout).unwrap().trim(), alias);
        }
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn an_unavailable_host_needs_consent_for_each_dispatch_until_revoked() {
        let store = std::env::temp_dir();
        let init = || CommandIsolation {
            store: store.clone(),
            allow_command_escalation: true,
            ready: false,
            approved_if_missing: AtomicBool::new(false),
        };
        let attempt = |host: &CommandIsolation| {
            host.prepare(Command::new("echo"), &SpawnOptions::default(), None, None)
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
}

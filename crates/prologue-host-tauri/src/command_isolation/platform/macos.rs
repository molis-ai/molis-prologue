use super::*;
#[derive(serde::Deserialize)]
struct Profile {
    connect: String,
    base: Vec<String>,
    repository: Vec<String>,
    checkout: Vec<String>,
    diagnostic: Vec<String>,
    #[serde(rename = "outsideWorkspace")]
    outside_workspace: Vec<String>,
    boundary: Vec<String>,
    dependencies: Vec<String>,
}

// One profile, even when the Node and Tauri packages ship independently.
static PROFILE: LazyLock<Profile> = LazyLock::new(|| {
    serde_json::from_str(include_str!(
        "../../../../../packages/sdk/src/host/plugin/seatbelt.json"
    ))
    .expect("Built-in Seatbelt policy")
});

fn parameter(launcher: &mut Command, key: &str, path: &Path) -> Result<(), HostError> {
    launcher
        .arg("-D")
        .arg(format!("{key}={}", path.to_str().ok_or_else(denied)?));
    Ok(())
}

pub(in crate::command_isolation) fn available() -> bool {
    let empty = Path::new("/var/empty");
    prepare(
        Command::new("/usr/bin/true"),
        empty,
        empty,
        &SpawnOptions::default(),
        None,
        None,
        &[],
        None,
    )
    .is_ok_and(|mut cmd| {
        cmd.current_dir("/")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .is_ok_and(|result| result.success())
    })
}

fn writable(
    launcher: &mut Command,
    rules: &mut Vec<String>,
    key: &str,
    path: &Path,
) -> Result<(), HostError> {
    parameter(launcher, key, path)?;
    rules.push(format!(
        "(allow file-write* file-clone (subpath (param \"{key}\")))"
    ));
    Ok(())
}

pub(super) fn launch(
    scope: &Scope<'_>,
    escalate: bool,
    endpoint: Option<&Endpoint>,
) -> Result<Command, HostError> {
    let Scope {
        root,
        store,
        caches,
        temp,
        entry,
        grants,
        metadata,
        source,
    } = *scope;
    let mut launcher = Command::new("/usr/bin/sandbox-exec");
    launcher.env_clear();
    parameter(&mut launcher, "ROOT", root)?;
    parameter(&mut launcher, "STORE", store)?;
    // The command changes the dependency folders of its workspace, its temporary directory and the App's caches; everywhere else they
    // stay read-only, here too when the workspace is a dependency folder and for a read-only Git diagnostic. Protected names stay closed inside them (see the Node Host).
    let diagnostic = metadata.is_some() && source.is_none();
    let modules = if diagnostic || has_segment(root, "node_modules") {
        store
    } else {
        root
    };
    parameter(&mut launcher, "MODULES", modules)?;
    let mut rules = PROFILE.base.clone();
    // Ordinary reads and execution are already in the base profile.
    if let Some(named) = grants {
        if named.network != endpoint.is_some() {
            return Err(denied());
        }
        for (i, grant) in named.paths.iter().enumerate() {
            let path = permitted_grant_path(
                Path::new(&grant.path),
                store,
                grant.access == GrantAccess::Write,
            )?;
            if grant.access == GrantAccess::Write {
                writable(&mut launcher, &mut rules, &format!("EXTRA_{i}"), &path)?;
            }
        }
    }
    if escalate {
        rules.extend_from_slice(&PROFILE.outside_workspace);
    }
    rules.extend_from_slice(&PROFILE.dependencies);
    for (i, path) in caches.iter().enumerate() {
        writable(&mut launcher, &mut rules, &format!("CACHE_{i}"), path)?;
    }
    if let Some(path) = temp {
        writable(&mut launcher, &mut rules, "TEMP", path)?;
    }

    if let Some(metadata) = metadata {
        parameter(&mut launcher, "METADATA", metadata)?;
        if let Some(source) = source {
            parameter(&mut launcher, "SOURCE", source)?;
            rules.extend_from_slice(&PROFILE.checkout);
        } else {
            rules.extend_from_slice(&PROFILE.diagnostic);
        }
    } else {
        rules.extend_from_slice(&PROFILE.repository);
    }
    rules.extend_from_slice(&PROFILE.boundary);
    if let Some(endpoint) = endpoint {
        rules.push(
            PROFILE
                .connect
                .replace("{PORT}", &endpoint.port.to_string()),
        );
        let addr = format!("http://127.0.0.1:{}", endpoint.port);
        for key in [
            "http_proxy",
            "https_proxy",
            "HTTP_PROXY",
            "HTTPS_PROXY",
            "ALL_PROXY",
            "all_proxy",
        ] {
            launcher.env(key, &addr);
        }
    }
    // Corepack (pnpm, Yarn) reads `.corepack.env` first and stops unless it is absent; Seatbelt refuses every `.env` name, absent or not.
    launcher.env("COREPACK_ENV_FILE", "0");
    launcher.arg("-p").arg(rules.join("\n")).arg(entry);
    Ok(launcher)
}

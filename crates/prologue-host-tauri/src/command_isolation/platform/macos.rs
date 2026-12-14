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

fn allow_alias(
    launcher: &mut Command,
    rules: &mut Vec<String>,
    key: &str,
    canonical: &Path,
    original: Option<&Path>,
) -> Result<(), HostError> {
    let system_alias = canonical
        .strip_prefix("/private")
        .ok()
        .map(|relative| Path::new("/").join(relative));
    if let Some(alias) = original.or(system_alias.as_deref())
        && alias != canonical
        && alias
            .canonicalize()
            .is_ok_and(|resolved| resolved == canonical)
    {
        parameter(launcher, key, alias)?;
        rules.push(format!(
            "(allow file-test-existence (subpath (param \"{key}\")))"
        ));
    }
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
        &CommandDirectories::default(),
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

pub(super) fn launch(
    scope: &Scope<'_>,
    escalate: bool,
    endpoint: Option<&Endpoint>,
) -> Result<Command, HostError> {
    let Scope {
        root,
        store,
        toolchains,
        caches,
        temp,
        file,
        entry,
        grants,
        metadata,
        source,
    } = *scope;
    let mut launcher = Command::new("/usr/bin/sandbox-exec");
    launcher.env_clear();
    parameter(&mut launcher, "ROOT", root)?;
    parameter(&mut launcher, "STORE", store)?;
    parameter(&mut launcher, "EXECUTABLE", file)?;
    // The person's read-only configuration (Git) is named relative to the real home directory.
    let home = std::env::var_os("HOME")
        .and_then(|home| Path::new(&home).canonicalize().ok())
        .filter(|home| home.parent().is_some())
        .unwrap_or_else(|| Path::new("/var/empty").to_path_buf());
    parameter(&mut launcher, "HOME", &home)?;
    let mut rules = PROFILE.base.clone();
    allow_alias(&mut launcher, &mut rules, "ROOT_ALIAS", root, None)?;
    // Git looks for a repository in each directory above the workspace: it may see whether a .git is there, never inside it.
    for (i, dir) in root.ancestors().skip(1).enumerate() {
        let key = format!("ABOVE_GIT_{i}");
        parameter(&mut launcher, &key, &dir.join(".git"))?;
        rules.push(format!(
            "(allow file-read-metadata file-test-existence (literal (param \"{key}\")))"
        ));
    }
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
            let key = format!("EXTRA_{i}");
            allow_alias(
                &mut launcher,
                &mut rules,
                &format!("{key}_ALIAS"),
                &path,
                Some(Path::new(&grant.path)),
            )?;
            parameter(&mut launcher, &key, &path)?;
            let rights = if grant.access == GrantAccess::Write {
                "file-read* file-test-existence file-write*"
            } else {
                "file-read* file-test-existence"
            };
            rules.push(format!("(allow {rights} (subpath (param \"{key}\")))"));
        }
    }
    // The App's toolchains (read and run) and caches (read and write), and this command's own temporary directory.
    // Protected names inside them stay denied by the boundary below.
    let mut directory = |key: String, path: &Path, rights: &str| -> Result<(), HostError> {
        allow_alias(
            &mut launcher,
            &mut rules,
            &format!("{key}_ALIAS"),
            path,
            None,
        )?;
        parameter(&mut launcher, &key, path)?;
        rules.push(format!(
            "(allow file-read-metadata file-test-existence (path-ancestors (param \"{key}\")))"
        ));
        rules.push(format!("(allow {rights} (subpath (param \"{key}\")))"));
        Ok(())
    };
    for (i, path) in toolchains.iter().enumerate() {
        directory(
            format!("TOOLCHAIN_{i}"),
            path,
            "file-read* file-test-existence file-map-executable",
        )?;
    }
    for (i, path) in caches.iter().enumerate() {
        directory(
            format!("CACHE_{i}"),
            path,
            "file-read* file-test-existence file-write*",
        )?;
    }
    if let Some(path) = temp {
        directory(
            "TEMP".to_owned(),
            path,
            "file-read* file-test-existence file-write* file-map-executable",
        )?;
    }
    if escalate {
        rules.extend_from_slice(&PROFILE.outside_workspace);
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
    launcher.arg("-p").arg(rules.join("\n")).arg(entry);
    Ok(launcher)
}

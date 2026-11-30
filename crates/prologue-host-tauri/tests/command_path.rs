//! 起命令时 `PATH` 只丢 `.`、空项和相对项（`HP-23`）；根里的本地脚本与 `rm` 只在根里放行（`D-20`）。
//!
//! 授权根里放一个可执行的 `fakecheck`，根外的绝对目录里放另一个，看 Host 跑的是哪一个；拼出来的 `PATH` 本身
//! 用 `env` 看。这些用例改本进程的 `PATH`，所以单独一个测试二进制，并且彼此用一把锁串起来。
#![cfg(unix)]
use prologue_host_tauri::testing::{
    CommandReceipt, Processes, SpawnOptions, authorize, guard_host_dir, read_text,
};
use std::collections::HashMap;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

static PATH_LOCK: Mutex<()> = Mutex::new(());

/// `temp_dir()` 在 macOS 上是 `/var/…`，真实路径是 `/private/var/…`：下面每条用例都按写法给，不按真实路径给。
struct Dirs {
    root: PathBuf,
    other: PathBuf,
    outside: PathBuf,
}

impl Drop for Dirs {
    fn drop(&mut self) {
        for dir in [&self.root, &self.other, &self.outside] {
            fs::remove_dir_all(dir).ok();
        }
    }
}

fn executable(dir: &Path, says: &str) {
    fs::create_dir_all(dir).expect("dir");
    let file = dir.join("fakecheck");
    fs::write(&file, format!("#!/bin/sh\necho {says}\n")).expect("write");
    fs::set_permissions(&file, fs::Permissions::from_mode(0o755)).expect("chmod");
}

fn dirs(name: &str) -> Dirs {
    let id = uuid::Uuid::new_v4().simple().to_string();
    let base = std::env::temp_dir();
    let dirs = Dirs {
        root: base.join(format!("prologue-rs-{name}-root-{id}")),
        other: base.join(format!("prologue-rs-{name}-other-{id}")),
        outside: base.join(format!("prologue-rs-{name}-outside-{id}")),
    };
    executable(&dirs.root, "IN-ROOT");
    executable(&dirs.root.join("bin"), "IN-ROOT-BIN");
    fs::create_dir_all(dirs.root.join("sub")).expect("sub");
    executable(&dirs.other, "IN-OTHER-ROOT");
    executable(&dirs.outside, "OUTSIDE");
    std::os::unix::fs::symlink(dirs.root.join("bin"), dirs.outside.join("linked-bin"))
        .expect("link");
    std::os::unix::fs::symlink(dirs.root.join("sub"), dirs.outside.join("linked-sub"))
        .expect("link");
    dirs
}

/// 授权 `root_as`，再授权 `others`；命令跑在 `dirs.root` 里。
fn processes(root_as: &Path, others: &[&Path]) -> Processes {
    let roots = Arc::new(Mutex::new(HashMap::new()));
    authorize(root_as.display().to_string(), &roots).expect("authorize");
    for one in others {
        authorize(one.display().to_string(), &roots).expect("authorize");
    }
    Processes::with_roots(roots)
}

/// 在这把锁里把 `PATH` 换成 `path`，跑完换回来。
fn with_path<T>(path: &str, run: impl FnOnce() -> T) -> T {
    let _held = PATH_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let saved = std::env::var_os("PATH");
    // SAFETY: 这个二进制里读写环境的只有这几条用例，都在这把锁里。
    unsafe { std::env::set_var("PATH", path) };
    let result = run();
    unsafe {
        match saved {
            Some(value) => std::env::set_var("PATH", value),
            None => std::env::remove_var("PATH"),
        }
    }
    result
}

fn run(
    processes: &Processes,
    dirs: &Dirs,
    path: &str,
    executable: &str,
) -> Result<CommandReceipt, String> {
    with_path(path, || {
        processes
            .run_command(
                executable,
                &[],
                &dirs.root,
                &["PATH".into()],
                5_000,
                None,
                None,
                &SpawnOptions::default(),
            )
            .map_err(|error| error.code().to_owned())
    })
}

fn assert_not_run(result: &Result<CommandReceipt, String>, path: &str) {
    assert_eq!(
        result.as_ref().err().map(String::as_str),
        Some("COMMAND_FAILED"),
        "{path}: {result:?}"
    );
}

fn not_found(name: &str, path: impl Fn(&Dirs) -> String) {
    let dirs = dirs(name);
    let path = path(&dirs);
    assert_not_run(
        &run(&processes(&dirs.root, &[]), &dirs, &path, "fakecheck"),
        &path,
    );
}

#[test]
fn a_dot_entry_does_not_find_the_root_executable() {
    not_found("dot", |_| ".".into());
}

#[test]
fn an_empty_entry_does_not_find_the_root_executable() {
    not_found("empty", |_| "/nonexistent-a::/nonexistent-b".into());
}

#[test]
fn a_trailing_colon_does_not_find_the_root_executable() {
    not_found("trailing", |_| "/nonexistent-a:".into());
}

#[test]
fn a_relative_entry_does_not_find_the_root_executable() {
    not_found("relative", |_| "bin:/nonexistent-a".into());
}

#[test]
fn absolute_entries_stay_wherever_they_point_and_relative_ones_are_dropped() {
    let dirs = dirs("compose");
    let path = [
        "/usr/bin".to_owned(),
        ".".to_owned(),
        dirs.root.join("bin").display().to_string(),
        "rel/bin".to_owned(),
        dirs.outside.join("linked-sub").display().to_string(),
    ]
    .join(":");
    let receipt = run(&processes(&dirs.root, &[]), &dirs, &path, "env").expect("run");
    let line = receipt
        .stdout
        .lines()
        .find(|line| line.starts_with("PATH="))
        .map(str::to_owned);
    assert_eq!(
        line,
        Some(format!(
            "PATH=/usr/bin:{}:{}",
            dirs.root.join("bin").display(),
            dirs.outside.join("linked-sub").display()
        ))
    );
}

#[test]
fn an_absolute_entry_inside_the_root_is_kept_like_a_venv_bin() {
    let dirs = dirs("inside");
    let path = format!(".:{}", dirs.root.join("bin").display());
    let receipt = run(&processes(&dirs.root, &[]), &dirs, &path, "fakecheck").expect("run");
    assert_eq!(receipt.stdout, "IN-ROOT-BIN\n");
}

#[test]
fn local_scripts_run_inside_the_root_and_nothing_outside_or_protected() {
    let dirs = dirs("scripts");
    let processes = processes(&dirs.root, &[]);
    executable(&dirs.root.join("node_modules/.bin"), "TOOLED");
    std::os::unix::fs::symlink(dirs.outside.join("fakecheck"), dirs.root.join("sub/escape"))
        .expect("link");
    executable(&dirs.root.join(".git/hooks"), "HOOK");
    let ran = run(&processes, &dirs, "/usr/bin:/bin", "./bin/fakecheck").expect("run");
    assert_eq!(ran.stdout, "IN-ROOT-BIN\n");
    let tooled = run(
        &processes,
        &dirs,
        "/usr/bin:/bin",
        "node_modules/.bin/fakecheck",
    )
    .expect("run");
    assert_eq!(tooled.stdout, "TOOLED\n");
    for (script, code) in [
        ("./sub/escape", "ROOT_PATH_DENIED"),
        ("../outside/fakecheck", "ROOT_PATH_DENIED"),
        (".git/hooks/fakecheck", "ROOT_PATH_PROTECTED"),
        ("/bin/echo", "COMMAND_DENIED"),
    ] {
        let result = run(&processes, &dirs, "/usr/bin:/bin", script);
        assert_eq!(result.err().as_deref(), Some(code), "{script}");
    }
}

#[test]
fn rm_only_touches_paths_inside_the_root() {
    let dirs = dirs("rm");
    let processes = processes(&dirs.root, &[]);
    let victim = dirs.outside.join("victim.txt");
    fs::write(&victim, "must survive").expect("victim");
    fs::create_dir_all(dirs.root.join("build")).expect("build");
    fs::write(dirs.root.join("build/out.js"), "x").expect("out");
    let rm = |argv: &[&str]| {
        with_path("/usr/bin:/bin", || {
            processes
                .run_command(
                    "rm",
                    &argv.iter().map(|one| one.to_string()).collect::<Vec<_>>(),
                    &dirs.root,
                    &["PATH".into()],
                    5_000,
                    None,
                    None,
                    &SpawnOptions::default(),
                )
                .map_err(|error| error.code().to_owned())
        })
    };
    let victim_text = victim.display().to_string();
    for argv in [
        vec![victim_text.as_str()],
        vec!["-rf", "--", victim_text.as_str()],
        vec!["-rf", "../"],
        vec!["-rf", "."],
    ] {
        assert_eq!(
            rm(&argv).err().as_deref(),
            Some("COMMAND_DENIED"),
            "{argv:?}"
        );
    }
    assert!(victim.exists());
    assert_eq!(rm(&["-rf", "build"]).expect("rm").exit_code, Some(0));
    assert!(!dirs.root.join("build").exists());
}

/// 单一写主人：Host 自己的存储落在根里时，`rm -r -f` 它的上级被拒、存储完好；大小写变体也进不去。
/// 和 Node Host 同一条规则。
#[test]
fn removing_an_ancestor_of_the_host_store_is_refused() {
    let dirs = dirs("store");
    let store = dirs.root.join(".prologue").join("store");
    fs::create_dir_all(&store).expect("store");
    fs::write(store.join("probe.txt"), "STORE_ONLY_TOKEN\n").expect("probe");
    fs::create_dir_all(dirs.root.join(".prologue/skills")).expect("skills");
    guard_host_dir(store.clone());
    let roots = Arc::new(Mutex::new(HashMap::new()));
    let grant = authorize(dirs.root.display().to_string(), &roots).expect("authorize");
    let processes = Processes::with_roots(Arc::clone(&roots));
    let rm = |argv: &[&str]| {
        with_path("/usr/bin:/bin", || {
            processes
                .run_command(
                    "rm",
                    &argv.iter().map(|one| one.to_string()).collect::<Vec<_>>(),
                    &dirs.root,
                    &["PATH".into()],
                    5_000,
                    None,
                    None,
                    &SpawnOptions::default(),
                )
                .map_err(|error| error.code().to_owned())
        })
    };
    // 大小写不敏感的盘（macOS 默认）上 `.Prologue` 就是 `.prologue`；敏感的盘上它是另一条路径，不在这里试。
    let case_insensitive = dirs.root.join(".PROLOGUE").exists();
    let mut refused = vec![
        vec!["-r", "-f", ".prologue"],
        vec!["-r", "-f", ".prologue/store"],
    ];
    if case_insensitive {
        refused.push(vec!["-r", "-f", ".Prologue"]);
    }
    for argv in refused {
        assert_eq!(
            rm(&argv).err().as_deref(),
            Some("COMMAND_DENIED"),
            "{argv:?}"
        );
    }
    assert_eq!(
        fs::read_to_string(store.join("probe.txt")).expect("store intact"),
        "STORE_ONLY_TOKEN\n"
    );
    // 存储旁边的照常删得掉。
    assert_eq!(
        rm(&["-r", "-f", ".prologue/skills"]).expect("rm").exit_code,
        Some(0)
    );
    // 大小写不敏感的盘上，`.Prologue/Store` 就是存储。
    let variant = if case_insensitive {
        ".Prologue/Store/probe.txt"
    } else {
        ".prologue/store/probe.txt"
    };
    let Err(error) = read_text(grant.root_ref.clone(), variant.into(), &roots) else {
        panic!("{variant} must be refused");
    };
    assert_eq!(error.code(), "ROOT_PATH_PROTECTED", "{variant}");
}

#[test]
fn absolute_entries_outside_still_resolve_and_a_dot_before_them_is_dropped() {
    let dirs = dirs("absolute");
    let path = format!(".:{}", dirs.outside.display());
    let receipt = run(&processes(&dirs.root, &[]), &dirs, &path, "fakecheck").expect("run");
    assert_eq!(receipt.exit_code, Some(0));
    assert_eq!(receipt.stdout, "OUTSIDE\n");
}

#[test]
fn background_and_interactive_share_the_same_rule() {
    let dirs = dirs("background");
    let processes = Arc::new(processes(&dirs.root, &[]));
    let dropped = with_path(".", || {
        processes.start_background(
            "fakecheck",
            &[],
            &dirs.root,
            &["PATH".into()],
            "dropped",
            &SpawnOptions::default(),
        )
    });
    assert_eq!(
        dropped
            .err()
            .map(|error| error.code().to_owned())
            .as_deref(),
        Some("COMMAND_FAILED")
    );
    let kept = with_path(&format!(".:{}", dirs.outside.display()), || {
        processes.start_background(
            "fakecheck",
            &[],
            &dirs.root,
            &["PATH".into()],
            "kept",
            &SpawnOptions::default(),
        )
    });
    assert!(kept.is_ok(), "{kept:?}");
    // 等它真的结束（Host 那侧的条件变量），不按固定的几秒轮询：机器忙时一条小脚本也可能起得慢。
    // 外面再包一层很宽的上限，只为 Host 出毛病时用例报错而不是永远挂住——不是为了让它过。
    let (sender, receiver) = std::sync::mpsc::channel();
    let waiting = Arc::clone(&processes);
    std::thread::spawn(move || {
        let _ = sender.send(waiting.wait_background("kept"));
    });
    let receipt = receiver
        .recv_timeout(std::time::Duration::from_secs(60))
        .expect("the background command never finished")
        .expect("wait");
    assert_eq!(receipt.exit_code, Some(0));
    assert_eq!(receipt.stdout, "OUTSIDE\n");
}

#[test]
fn rm_refuses_dot_dot_through_a_symlink_and_chmod_reads_modes_like_gnu() {
    let dirs = dirs("escape");
    let processes = processes(&dirs.root, &[]);
    fs::create_dir_all(dirs.outside.join("src")).expect("src");
    fs::write(dirs.outside.join("important"), "must survive").expect("important");
    std::os::unix::fs::symlink(dirs.outside.join("src"), dirs.root.join("shared")).expect("link");
    fs::write(dirs.outside.join("target"), "x").expect("target");
    fs::set_permissions(
        dirs.outside.join("target"),
        fs::Permissions::from_mode(0o644),
    )
    .expect("mode");
    std::os::unix::fs::symlink(dirs.outside.join("target"), dirs.root.join("u+x")).expect("link");
    let run = |executable: &str, argv: &[&str]| {
        with_path("/usr/bin:/bin", || {
            processes
                .run_command(
                    executable,
                    &argv.iter().map(|one| one.to_string()).collect::<Vec<_>>(),
                    &dirs.root,
                    &["PATH".into()],
                    5_000,
                    None,
                    None,
                    &SpawnOptions::default(),
                )
                .map_err(|error| error.code().to_owned())
        })
    };
    assert_eq!(
        run("rm", &["-rf", "shared/../important"]).err().as_deref(),
        Some("COMMAND_DENIED")
    );
    assert!(dirs.outside.join("important").exists());
    assert_eq!(
        run("chmod", &["-w", "u+x"]).err().as_deref(),
        Some("COMMAND_DENIED")
    );
    let mode = fs::metadata(dirs.outside.join("target"))
        .expect("meta")
        .permissions()
        .mode();
    assert_eq!(mode & 0o777, 0o644);
    fs::create_dir_all(dirs.root.join("tools")).expect("tools");
    fs::copy(dirs.root.join("fakecheck"), dirs.root.join("tools/sudo")).expect("sudo");
    std::os::unix::fs::symlink(
        dirs.root.join("tools/sudo"),
        dirs.root.join("tools/innocent"),
    )
    .expect("link");
    for script in ["./tools/sudo", "./tools/innocent"] {
        assert_eq!(
            run(script, &[]).err().as_deref(),
            Some("COMMAND_DENIED"),
            "{script}"
        );
    }
}

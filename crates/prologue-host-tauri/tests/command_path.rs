//! 起命令时 `PATH` 只留绝对项。
//!
//! 授权根里放一个可执行的 `fakecheck`（模型写得到的地方），根外的绝对目录里放另一个，看 Host 跑的是哪一个。
//! 这些用例改本进程的 `PATH`，所以单独一个测试二进制，并且彼此用一把锁串起来。
#![cfg(unix)]
use prologue_host_tauri::testing::{CommandReceipt, Processes};
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

static PATH_LOCK: Mutex<()> = Mutex::new(());

struct Dirs {
    root: PathBuf,
    outside: PathBuf,
}

impl Drop for Dirs {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.root).ok();
        fs::remove_dir_all(&self.outside).ok();
    }
}

fn executable(dir: &Path, says: &str) {
    fs::create_dir_all(dir).expect("dir");
    let file = dir.join("fakecheck");
    fs::write(&file, format!("#!/bin/sh\necho {says}\n")).expect("write");
    fs::set_permissions(&file, fs::Permissions::from_mode(0o755)).expect("chmod");
}

fn dirs(name: &str) -> Dirs {
    let id = uuid::Uuid::new_v4();
    let dirs = Dirs {
        root: std::env::temp_dir().join(format!("prologue-rs-{name}-root-{id}")),
        outside: std::env::temp_dir().join(format!("prologue-rs-{name}-outside-{id}")),
    };
    executable(&dirs.root, "IN-ROOT");
    executable(&dirs.root.join("bin"), "IN-ROOT-BIN");
    executable(&dirs.outside, "OUTSIDE");
    dirs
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

fn run_with(path: &str, dirs: &Dirs) -> Result<CommandReceipt, String> {
    with_path(path, || {
        Processes::new()
            .run_command(
                "fakecheck",
                &[],
                &dirs.root,
                &["PATH".into()],
                5_000,
                None,
                None,
            )
            .map_err(|error| error.code().to_owned())
    })
}

fn not_found(path: &str, name: &str) {
    let dirs = dirs(name);
    let result = run_with(path, &dirs);
    assert_eq!(
        result.as_ref().err().map(String::as_str),
        Some("COMMAND_FAILED"),
        "{path}: {result:?}"
    );
}

#[test]
fn a_dot_entry_does_not_find_the_root_executable() {
    not_found(".", "dot");
}

#[test]
fn an_empty_entry_does_not_find_the_root_executable() {
    not_found("/nonexistent-a::/nonexistent-b", "empty");
}

#[test]
fn a_trailing_colon_does_not_find_the_root_executable() {
    not_found("/nonexistent-a:", "trailing");
}

#[test]
fn a_relative_entry_does_not_find_the_root_executable() {
    not_found("bin:/nonexistent-a", "relative");
}

#[test]
fn absolute_entries_still_resolve_and_a_dot_before_them_is_dropped() {
    let dirs = dirs("absolute");
    let receipt = run_with(&format!(".:{}", dirs.outside.display()), &dirs).expect("run");
    assert_eq!(receipt.exit_code, Some(0));
    assert_eq!(receipt.stdout, "OUTSIDE\n");
}

#[test]
fn background_and_interactive_share_the_same_rule() {
    let dirs = dirs("background");
    let processes = Processes::new();
    let dropped = with_path(".", || {
        processes.start_background("fakecheck", &[], &dirs.root, &["PATH".into()], "dropped")
    });
    assert_eq!(
        dropped
            .err()
            .map(|error| error.code().to_owned())
            .as_deref(),
        Some("COMMAND_FAILED")
    );
    let kept = with_path(&format!(".:{}", dirs.outside.display()), || {
        processes.start_background("fakecheck", &[], &dirs.root, &["PATH".into()], "kept")
    });
    assert!(kept.is_ok(), "{kept:?}");
    let until = std::time::Instant::now() + std::time::Duration::from_secs(3);
    let output = loop {
        let output = processes.read_background("kept", 0).expect("read");
        if output.done || std::time::Instant::now() >= until {
            break output;
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    };
    assert_eq!(output.exit_code, Some(0));
    assert_eq!(output.stdout, "OUTSIDE\n");
}

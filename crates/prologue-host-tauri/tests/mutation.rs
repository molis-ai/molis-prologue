//! 原生写入与命令的行为证据。
//!
//! 这些跑的是**真实磁盘和真实进程**——不是 mock。它们补上的正是
//! 「Rust 侧只有 cargo check，没有行为证据」那个缺口。

use std::fs;
use std::path::PathBuf;

use prologue_host_tauri::testing::{CommandGrants, GrantAccess, Mutation, PathGrant};

fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("prologue-rs-{name}-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).expect("temp dir");
    dir
}

#[test]
fn applies_a_patch_and_rewinds_it() {
    let dir = temp_dir("patch");
    let file = dir.join("a.ts");
    fs::write(&file, "export const a = 1;\n").unwrap();

    let mutation = Mutation::new();
    let receipt = mutation
        .apply_patch(
            &dir,
            &file,
            "a.ts",
            true,
            "export const a = 1;\n",
            "export const a = 2;\n",
            None,
            None,
        )
        .expect("apply");

    // 真的改到磁盘了。
    assert_eq!(fs::read_to_string(&file).unwrap(), "export const a = 2;\n");
    assert!(!receipt.checkpoint_id.is_empty());

    // 按检查点回退能还原。
    let target = file.clone();
    let restored = mutation
        .rewind(&dir, &receipt.checkpoint_id, None, |_| Ok(target.clone()))
        .expect("rewind");
    assert_eq!(restored.restored, vec!["a.ts".to_string()]);
    assert_eq!(fs::read_to_string(&file).unwrap(), "export const a = 1;\n");

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn refuses_when_the_base_changed_and_does_not_overwrite() {
    let dir = temp_dir("conflict");
    let file = dir.join("a.ts");
    fs::write(&file, "original\n").unwrap();

    let mutation = Mutation::new();
    // 准备时读到的是 "original"，但现在盘上已经是别的了。
    fs::write(&file, "edited by hand\n").unwrap();

    let error = mutation
        .apply_patch(&dir, &file, "a.ts", true, "original\n", "from agent\n", None, None)
        .expect_err("should conflict");
    assert_eq!(error.code(), "PATCH_BASE_CHANGED");
    // **没覆盖**：盘上留的是人手改的那份。
    assert_eq!(fs::read_to_string(&file).unwrap(), "edited by hand\n");

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn creates_a_new_file_when_the_base_is_empty() {
    let dir = temp_dir("create");
    let file = dir.join("nested").join("new.ts");

    let mutation = Mutation::new();
    mutation
        .apply_patch(&dir, &file, "nested/new.ts", false, "", "export const n = 1;\n", None, None)
        .expect("create");
    assert_eq!(fs::read_to_string(&file).unwrap(), "export const n = 1;\n");

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn runs_a_real_process_and_reports_the_exit_code() {
    let dir = temp_dir("cmd");
    let mutation = Mutation::new();

    let receipt = mutation
        .run_command("echo", &["hello".into(), "prologue".into()], &dir, &["PATH".into()], 5_000, None, None)
        .expect("run");
    assert_eq!(receipt.exit_code, Some(0));
    assert_eq!(receipt.stdout.trim(), "hello prologue");
    assert!(!receipt.timed_out);

    // 失败也是执行事实，不是异常。
    let failed = mutation
        .run_command("false", &[], &dir, &["PATH".into()], 5_000, None, None)
        .expect("run");
    assert_ne!(failed.exit_code, Some(0));

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn denies_dangerous_executables_and_paths() {
    let dir = temp_dir("deny");
    let mutation = Mutation::new();

    for bad in ["rm", "sudo", "mkfs"] {
        let error = mutation
            .run_command(bad, &[], &dir, &[], 1_000, None, None)
            .expect_err("should deny");
        assert_eq!(error.code(), "COMMAND_DENIED", "{bad}");
    }
    // 带路径的也拒——只接受裸可执行名。
    let error = mutation
        .run_command("/bin/echo", &[], &dir, &[], 1_000, None, None)
        .expect_err("should deny");
    assert_eq!(error.code(), "COMMAND_DENIED");

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn does_not_pass_environment_outside_the_allowlist() {
    let dir = temp_dir("env");
    // SAFETY: 单线程测试内设置探针变量。
    unsafe { std::env::set_var("PROLOGUE_RS_PROBE", "must-not-leak") };

    let mutation = Mutation::new();
    let receipt = mutation
        .run_command("env", &[], &dir, &["PATH".into()], 5_000, None, None)
        .expect("run");
    // 白名单里只有 PATH——探针变量不该出现。
    assert!(!receipt.stdout.contains("must-not-leak"), "{}", receipt.stdout);

    unsafe { std::env::remove_var("PROLOGUE_RS_PROBE") };
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn times_out_without_pretending_to_succeed_or_fail() {
    let dir = temp_dir("timeout");
    let mutation = Mutation::new();

    let receipt = mutation
        .run_command("sleep", &["5".into()], &dir, &["PATH".into()], 150, None, None)
        .expect("run");
    assert!(receipt.timed_out);
    // 超时**不是退出码 0，也不是某个失败码**——它没有退出码。
    assert_eq!(receipt.exit_code, None);
    assert!(!receipt.cancelled);

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn drains_stdout_and_stderr_together_and_flags_truncation() {
    let dir = temp_dir("dual");
    let mutation = Mutation::new();
    let script = "process.stdout.write('O'.repeat(512 * 1024)); process.stderr.write('E'.repeat(128 * 1024));";
    let started = std::time::Instant::now();
    let receipt = mutation
        .run_command(
            "node",
            &["-e".into(), script.into()],
            &dir,
            &["PATH".into()],
            5_000,
            None,
            None,
        )
        .expect("run");
    // 双管道同时排空：不能被满管道堵住再等到超时。
    assert!(!receipt.timed_out, "dual-stream drain timed out");
    assert!(!receipt.cancelled);
    assert_eq!(receipt.exit_code, Some(0));
    assert!(receipt.truncated);
    assert_eq!(receipt.stdout.len(), 64 * 1024);
    assert_eq!(receipt.stderr.len(), 64 * 1024);
    assert!(started.elapsed() < std::time::Duration::from_secs(4));

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn cancel_kills_the_process_tree_and_does_not_claim_success() {
    let dir = temp_dir("cancel");
    let after = dir.join("after-cancel.txt");
    let started = dir.join("started.txt");
    let mutation = std::sync::Arc::new(Mutation::new());
    let worker = std::sync::Arc::clone(&mutation);
    let handle = std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(250));
        worker.cancel_command("c1").expect("cancel")
    });
    let script = format!(
        "const fs = require('fs'); fs.writeFileSync({:?}, '1'); setTimeout(() => fs.writeFileSync({:?}, '1'), 4000);",
        started, after
    );
    let receipt = mutation
        .run_command(
            "node",
            &["-e".into(), script],
            &dir,
            &["PATH".into()],
            20_000,
            Some("c1"),
            None,
        )
        .expect("run");
    let did = handle.join().expect("join");
    assert!(did);
    assert!(receipt.cancelled);
    assert!(!receipt.timed_out);
    assert_eq!(receipt.exit_code, None);
    std::thread::sleep(std::time::Duration::from_millis(500));
    assert!(!after.exists(), "grandchild/late write must not land after cancel");

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn timeout_covers_descendants_after_the_parent_exits() {
    let dir = temp_dir("orphan");
    let late = dir.join("late.txt");
    let mutation = Mutation::new();
    let inner = "setTimeout(()=>require('fs').writeFileSync('late.txt','1'),800); setTimeout(()=>process.exit(0),1200);";
    let script = format!(
        "const {{spawn}}=require('child_process'); const child=spawn(process.execPath,['-e',{}],{{stdio:'inherit'}}); child.unref();",
        serde_json::to_string(inner).unwrap()
    );
    let started = std::time::Instant::now();
    let receipt = mutation
        .run_command(
            "node",
            &["-e".into(), script],
            &dir,
            &["PATH".into()],
            150,
            None,
            None,
        )
        .expect("run");
    assert!(receipt.timed_out);
    assert!(!receipt.cancelled);
    assert_eq!(receipt.exit_code, None);
    assert!(started.elapsed() < std::time::Duration::from_millis(800));
    std::thread::sleep(std::time::Duration::from_millis(1200));
    assert!(!late.exists(), "descendant write must not land after timeout");

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn caps_output_in_bytes_and_keeps_valid_utf8() {
    let dir = temp_dir("utf8");
    let mutation = Mutation::new();
    let script = "process.stdout.write('汉'.repeat(40000)); process.stderr.write('界'.repeat(40000));";
    let receipt = mutation
        .run_command(
            "node",
            &["-e".into(), script.into()],
            &dir,
            &["PATH".into()],
            5_000,
            None,
            None,
        )
        .expect("run");
    assert!(!receipt.timed_out);
    assert!(receipt.truncated);
    assert!(receipt.stdout.is_char_boundary(receipt.stdout.len()));
    assert!(receipt.stderr.is_char_boundary(receipt.stderr.len()));
    assert!(receipt.stdout.len() <= 64 * 1024);
    assert!(receipt.stderr.len() <= 64 * 1024);
    assert!(!receipt.stdout.contains('\u{FFFD}'));
    assert!(!receipt.stderr.contains('\u{FFFD}'));
    assert!(receipt.stdout.chars().all(|one| one == '汉'));
    assert!(receipt.stderr.chars().all(|one| one == '界'));

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn caps_decoded_replacement_text_not_just_raw_bytes() {
    let dir = temp_dir("invalid-utf8");
    let mutation = Mutation::new();
    let script =
        "process.stdout.write(Buffer.alloc(30000, 255)); process.stderr.write(Buffer.alloc(30000, 254));";
    let receipt = mutation
        .run_command(
            "node",
            &["-e".into(), script.into()],
            &dir,
            &["PATH".into()],
            5_000,
            None,
            None,
        )
        .expect("run");
    assert!(!receipt.timed_out);
    assert!(receipt.truncated);
    assert!(receipt.stdout.len() <= 64 * 1024);
    assert!(receipt.stderr.len() <= 64 * 1024);
    assert!(receipt.stdout.contains('\u{FFFD}'));
    assert!(receipt.stderr.contains('\u{FFFD}'));
    assert!(receipt.stdout.is_char_boundary(receipt.stdout.len()));
    assert!(receipt.stderr.is_char_boundary(receipt.stderr.len()));

    fs::remove_dir_all(&dir).ok();
}

/// 修订身份：**读取和写入两头都要说得出「是哪一版」，而且对得上**。
///
/// 这一条守的是三件事：摘要真的是那些字节的 SHA-256（用一份写死的已知
/// 值比，不用被测代码验自己）；写入回执给的是**写完之后**那一版；写完
/// 再读一次两边对得上。
#[test]
fn read_and_write_both_report_the_revision() {
    use std::collections::HashMap;
    use std::sync::Mutex;

    let dir = temp_dir("digest");
    let file = dir.join("a.txt");
    // "hello\n" 的 SHA-256 是一个公开的已知值。
    fs::write(&file, "hello\n").unwrap();
    const HELLO: &str = "5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03";

    let roots: Mutex<HashMap<String, std::path::PathBuf>> = Mutex::new(HashMap::new());
    let grant = prologue_host_tauri::testing::authorize(
        dir.to_string_lossy().to_string(),
        &roots,
    )
    .expect("authorize");

    let before =
        prologue_host_tauri::testing::read_text(grant.root_ref.clone(), "a.txt".into(), &roots)
            .expect("read");
    assert_eq!(before.digest, HELLO);

    let mutation = Mutation::new();
    let receipt = mutation
        .apply_patch(&dir, &file, "a.txt", true, "hello\n", "goodbye\n", None, None)
        .expect("apply");
    // **不是写之前那一版。**
    assert_ne!(receipt.digest, HELLO);

    let after = prologue_host_tauri::testing::read_text(grant.root_ref.clone(), "a.txt".into(), &roots)
        .expect("read again");
    // 两头同一个算法，所以对得上。
    assert_eq!(after.digest, receipt.digest);

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn empty_file_patch_is_not_a_missing_target() {
    let dir = temp_dir("empty-patch");
    let file = dir.join("empty.txt");
    fs::write(&file, "").unwrap();

    let mutation = Mutation::new();
    mutation
        .apply_patch(&dir, &file, "empty.txt", true, "", "filled\n", None, None)
        .expect("empty exists");
    assert_eq!(fs::read_to_string(&file).unwrap(), "filled\n");

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn missing_patch_target_appearing_empty_conflicts() {
    let dir = temp_dir("appeared-patch");
    let file = dir.join("new.txt");
    fs::write(&file, "").unwrap();

    let mutation = Mutation::new();
    let error = mutation
        .apply_patch(&dir, &file, "new.txt", false, "", "filled\n", None, None)
        .expect_err("appeared empty");
    assert_eq!(error.code(), "PATCH_BASE_CHANGED");
    assert_eq!(fs::read_to_string(&file).unwrap(), "");

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn unreadable_patch_target_is_not_a_missing_baseline() {
    let dir = temp_dir("unread-patch");
    let file = dir.join("dir-not-file");
    fs::create_dir(&file).unwrap();

    let mutation = Mutation::new();
    let error = mutation
        .apply_patch(&dir, &file, "dir-not-file", false, "", "x\n", None, None)
        .expect_err("unreadable");
    assert_eq!(error.code(), "WORKSPACE_READ_FAILED");
    assert!(file.is_dir());

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn grants_are_rechecked_at_the_host_and_a_bad_one_spawns_nothing() {
    let dir = temp_dir("grants");
    let marker = dir.join("ran.txt");
    let mutation = Mutation::new();

    // 相对路径不是一份点名：这台 Host 自己拒，进程一个都不起。
    let relative = CommandGrants {
        paths: vec![PathGrant { path: "../.npmrc".into(), access: GrantAccess::Read }],
        network: false,
    };
    let error = mutation
        .run_command(
            "touch",
            &[marker.to_string_lossy().into_owned()],
            &dir,
            &["PATH".into()],
            5_000,
            None,
            Some(&relative),
        )
        .expect_err("relative grant must be denied");
    assert_eq!(error.code(), "COMMAND_DENIED");
    assert!(!marker.exists(), "a denied grant must not start the process");

    // 什么都没点名也不是一份点名。
    let empty = CommandGrants { paths: vec![], network: false };
    let error = mutation
        .run_command("touch", &[marker.to_string_lossy().into_owned()], &dir, &["PATH".into()], 5_000, None, Some(&empty))
        .expect_err("empty grant must be denied");
    assert_eq!(error.code(), "COMMAND_DENIED");
    assert!(!marker.exists());

    // 点得清楚的照跑——这台报 `absent`，核过形状之后没有可放开的东西。
    let named = CommandGrants {
        paths: vec![PathGrant { path: dir.to_string_lossy().into_owned(), access: GrantAccess::Write }],
        network: true,
    };
    let receipt = mutation
        .run_command("touch", &[marker.to_string_lossy().into_owned()], &dir, &["PATH".into()], 5_000, None, Some(&named))
        .expect("run");
    assert_eq!(receipt.exit_code, Some(0));
    assert!(marker.exists());
}

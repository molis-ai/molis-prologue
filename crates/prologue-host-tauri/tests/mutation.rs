//! 原生写入与命令的行为证据。
//!
//! 这些跑的是**真实磁盘和真实进程**——不是 mock。它们补上的正是
//! 「Rust 侧只有 cargo check，没有行为证据」那个缺口。

use std::fs;
use std::path::PathBuf;

use prologue_host_tauri::testing::Mutation;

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
        .apply_patch("root-1", &file, "a.ts", "export const a = 1;\n", "export const a = 2;\n")
        .expect("apply");

    // 真的改到磁盘了。
    assert_eq!(fs::read_to_string(&file).unwrap(), "export const a = 2;\n");
    assert!(!receipt.checkpoint_id.is_empty());

    // 按检查点回退能还原。
    let target = file.clone();
    let restored = mutation
        .rewind("root-1", &receipt.checkpoint_id, |_| Ok(target.clone()))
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
        .apply_patch("root-1", &file, "a.ts", "original\n", "from agent\n")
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
        .apply_patch("root-1", &file, "nested/new.ts", "", "export const n = 1;\n")
        .expect("create");
    assert_eq!(fs::read_to_string(&file).unwrap(), "export const n = 1;\n");

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn runs_a_real_process_and_reports_the_exit_code() {
    let dir = temp_dir("cmd");
    let mutation = Mutation::new();

    let receipt = mutation
        .run_command("echo", &["hello".into(), "prologue".into()], &dir, &["PATH".into()], 5_000)
        .expect("run");
    assert_eq!(receipt.exit_code, Some(0));
    assert_eq!(receipt.stdout.trim(), "hello prologue");
    assert!(!receipt.timed_out);

    // 失败也是执行事实，不是异常。
    let failed = mutation
        .run_command("false", &[], &dir, &["PATH".into()], 5_000)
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
            .run_command(bad, &[], &dir, &[], 1_000)
            .expect_err("should deny");
        assert_eq!(error.code(), "COMMAND_DENIED", "{bad}");
    }
    // 带路径的也拒——只接受裸可执行名。
    let error = mutation
        .run_command("/bin/echo", &[], &dir, &[], 1_000)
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
        .run_command("env", &[], &dir, &["PATH".into()], 5_000)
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
        .run_command("sleep", &["5".into()], &dir, &["PATH".into()], 150)
        .expect("run");
    assert!(receipt.timed_out);
    // 超时**不是退出码 0，也不是某个失败码**——它没有退出码。
    assert_eq!(receipt.exit_code, None);

    fs::remove_dir_all(&dir).ok();
}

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
        .apply_patch(
            &dir,
            &file,
            "a.ts",
            true,
            "original\n",
            "from agent\n",
            None,
            None,
        )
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
        .apply_patch(
            &dir,
            &file,
            "nested/new.ts",
            false,
            "",
            "export const n = 1;\n",
            None,
            None,
        )
        .expect("create");
    assert_eq!(fs::read_to_string(&file).unwrap(), "export const n = 1;\n");

    fs::remove_dir_all(&dir).ok();
}

/// 和 `workspace-mutate.live.test.ts` 那条同一合同：改文件不改它的权限。
#[cfg(unix)]
#[test]
fn patching_keeps_the_executable_bit_and_new_files_get_the_default_mode() {
    use std::os::unix::fs::PermissionsExt;

    let dir = temp_dir("mode");
    let script = dir.join("run.sh");
    fs::write(&script, "#!/bin/sh\necho 1\n").unwrap();
    fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
    let mode = |path: &PathBuf| fs::metadata(path).unwrap().permissions().mode() & 0o777;

    let mutation = Mutation::new();
    let receipt = mutation
        .apply_patch(
            &dir,
            &script,
            "run.sh",
            true,
            "#!/bin/sh\necho 1\n",
            "#!/bin/sh\necho 2\n",
            None,
            None,
        )
        .expect("apply");
    assert_eq!(fs::read_to_string(&script).unwrap(), "#!/bin/sh\necho 2\n");
    assert_eq!(mode(&script), 0o755, "改完的脚本不再可执行");

    // 回退写回原文，同样不改权限。
    let target = script.clone();
    mutation
        .rewind(&dir, &receipt.checkpoint_id, None, |_| Ok(target.clone()))
        .expect("rewind");
    assert_eq!(fs::read_to_string(&script).unwrap(), "#!/bin/sh\necho 1\n");
    assert_eq!(mode(&script), 0o755, "回退后的脚本不再可执行");

    // 新文件是普通权限：和这台机器上普通写出来的文件一样（0666 减去 umask）。
    let fresh = dir.join("fresh.ts");
    mutation
        .apply_patch(
            &dir,
            &fresh,
            "fresh.ts",
            false,
            "",
            "export {};\n",
            None,
            None,
        )
        .expect("create");
    let plain = dir.join("plain.ts");
    fs::write(&plain, "").unwrap();
    assert_eq!(mode(&fresh), mode(&plain));
    assert_eq!(mode(&fresh) & 0o111, 0, "新文件不该带可执行位");

    fs::remove_dir_all(&dir).ok();
}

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
    let grant = prologue_host_tauri::testing::authorize(dir.to_string_lossy().to_string(), &roots)
        .expect("authorize");

    let before =
        prologue_host_tauri::testing::read_text(grant.root_ref.clone(), "a.txt".into(), &roots)
            .expect("read");
    assert_eq!(before.digest, HELLO);

    let mutation = Mutation::new();
    let receipt = mutation
        .apply_patch(
            &dir,
            &file,
            "a.txt",
            true,
            "hello\n",
            "goodbye\n",
            None,
            None,
        )
        .expect("apply");
    // **不是写之前那一版。**
    assert_ne!(receipt.digest, HELLO);

    let after =
        prologue_host_tauri::testing::read_text(grant.root_ref.clone(), "a.txt".into(), &roots)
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

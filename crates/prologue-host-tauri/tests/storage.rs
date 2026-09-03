//! 原生存储的行为证据：真实磁盘 + 真实钥匙串。
//!
//! 钥匙串在无人值守的环境里可能开不出来。**那也是要验的性质之一**——
//! 完成门要求「Host 不能加密时不得降级明文」，所以这些测试的写法是
//! 「要么真的加密了，要么明确失败」，两边都不接受明文落盘。

use std::fs;
use std::path::PathBuf;

use prologue_host_tauri::testing::Storage;

const SECRET: &str = "TOP-SECRET-BODY-MUST-NOT-BE-ON-DISK";

fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("prologue-rs-{name}-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).expect("temp dir");
    dir
}

/// 把整棵目录的字节拼起来，用来验「磁盘上到底有没有明文」。
fn all_bytes(dir: &PathBuf) -> String {
    let mut text = String::new();
    let Ok(entries) = fs::read_dir(dir) else {
        return text;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            text.push_str(&all_bytes(&path));
        } else if let Ok(bytes) = fs::read(&path) {
            text.push_str(&String::from_utf8_lossy(&bytes));
        }
    }
    text
}

#[test]
fn commits_with_cas_and_refuses_to_overwrite_on_conflict() {
    let dir = temp_dir("cas");
    let store = Storage::new(dir.clone());

    let first = store
        .commit("notes", "a", 0, serde_json::json!({ "who": "first" }), None)
        .expect("commit");
    assert_eq!(first.version, 1);

    // 版本不符：冲突，且不覆盖。
    let error = store
        .commit("notes", "a", 9, serde_json::json!({ "who": "second" }), None)
        .expect_err("should conflict");
    assert_eq!(error.code(), "STORAGE_CONFLICT");

    let held = store.get("notes", "a").expect("get").expect("present");
    assert_eq!(held.metadata["who"], "first");
    assert!(!all_bytes(&dir).contains("second"));

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn rejects_addressing_segments_that_are_really_paths() {
    let dir = temp_dir("segments");
    let store = Storage::new(dir.clone());

    for bad in ["..", "a/b", "a\\b", ".hidden", ""] {
        let error = store
            .commit("notes", bad, 0, serde_json::json!({}), None)
            .expect_err("should reject");
        assert_eq!(error.code(), "STORAGE_KEY_INVALID", "{bad}");
    }
    // 连 records 目录都不该建出来。
    assert!(!dir.join("records").exists());

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn tombstones_before_purging() {
    let dir = temp_dir("tombstone");
    let store = Storage::new(dir.clone());

    let made = store
        .commit("notes", "a", 0, serde_json::json!({}), None)
        .expect("commit");
    // 没墓碑不许物理清除。
    assert_eq!(
        store.purge("notes", "a").expect_err("should refuse").code(),
        "STORAGE_CONFLICT"
    );

    let gone = store.remove("notes", "a", made.version).expect("remove");
    assert!(gone.tombstoned);
    store.purge("notes", "a").expect("purge");
    assert!(store.get("notes", "a").expect("get").is_none());

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn never_writes_a_secure_body_in_the_clear() {
    let dir = temp_dir("secure");
    let store = Storage::new(dir.clone());

    let outcome = store.commit(
        "secrets",
        "a",
        0,
        serde_json::json!({ "label": "safe" }),
        Some(SECRET.as_bytes().to_vec()),
    );

    match outcome {
        Ok(record) => {
            // 加密成功：磁盘上必须搜不到那串明文，而且读回来一模一样。
            assert!(record.has_secure_body);
            assert!(
                !all_bytes(&dir).contains(SECRET),
                "the secure body was written in the clear"
            );
            let back = store.read_secure("secrets", "a").expect("read back");
            assert_eq!(String::from_utf8(back).unwrap(), SECRET);
        }
        Err(error) => {
            // 钥匙串开不出来：**必须失败**，而且磁盘上不能有明文。
            assert_eq!(error.code(), "STORAGE_ENCRYPTION_UNAVAILABLE");
            assert!(
                !all_bytes(&dir).contains(SECRET),
                "encryption was unavailable but the body still hit the disk"
            );
        }
    }

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_receipt_never_carries_a_path() {
    let dir = temp_dir("nopath");
    let store = Storage::new(dir.clone());

    let record = store
        .commit("notes", "a", 0, serde_json::json!({ "n": 1 }), None)
        .expect("commit");
    let json = serde_json::to_string(&record).expect("encode");
    assert!(!json.contains(dir.to_string_lossy().as_ref()));
    assert!(!json.contains('/'));

    fs::remove_dir_all(&dir).ok();
}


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

/// 每次跑用一个新的钥匙串条目名。**条目由本进程亲手建、亲手读**，
/// macOS 就不弹访问授权框——否则每个重新编译出来的测试二进制都会卡在
/// 一个没人点的对话框上。
fn test_storage(dir: &std::path::Path) -> Storage {
    let unique = format!(
        "test-{}-{:?}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    );
    Storage::with_key_id(dir.to_path_buf(), unique)
}

#[test]
fn commits_with_cas_and_refuses_to_overwrite_on_conflict() {
    let dir = temp_dir("cas");
    let store = test_storage(&dir);

    let first = store
        .commit("notes", "a", 0, serde_json::json!({ "who": "first" }), None)
        .expect("commit");
    assert_eq!(first.version, 1);

    // 版本不符：冲突，且不覆盖。
    let error = store
        .commit(
            "notes",
            "a",
            9,
            serde_json::json!({ "who": "second" }),
            None,
        )
        .expect_err("should conflict");
    assert_eq!(error.code(), "STORAGE_CONFLICT");

    let held = store.get("notes", "a").expect("get").expect("present");
    assert_eq!(held.metadata["who"], "first");
    assert!(!all_bytes(&dir).contains("second"));

    // 不留钥匙串垃圾：这次用的一次性条目跑完就删。
    store.forget_key();
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn rejects_addressing_segments_that_are_really_paths() {
    let dir = temp_dir("segments");
    let store = test_storage(&dir);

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

/// **按身份隔离过的 kind 必须收得下。**
///
/// Runtime 的隔离视图把 `<appId>~<kind>` 拼出来交给 Host（JS 侧
/// `runtime/scope.ts`），所以桌面上每一个 kind 都带一个 `~`。这里原来少收
/// 这一个字符，结果是**桌面应用每一次存储调用都失败、Runtime 根本起不来**，
/// 而 `cargo build` 和 JS 的测试都看不见——JS 那侧跑的是 Node Host。
#[test]
fn accepts_the_owner_scoped_kind_that_the_runtime_composes() {
    let dir = temp_dir("owner-scope");
    let store = test_storage(&dir);

    // 真实形状：appId 里有点，分隔符是 `~`。
    let record = store
        .commit(
            "notes.desktop~session",
            "s-1",
            0,
            serde_json::json!({"a": 1}),
            None,
        )
        .expect("owner-scoped kind must be accepted");
    assert_eq!(record.kind, "notes.desktop~session");

    // 读得回来，说明它真的落盘了而不是被当成非法片段。
    let back = store.get("notes.desktop~session", "s-1").expect("get");
    assert!(back.is_some());

    // `~` 开头仍然拒：第一个字符必须是字母或数字，和 JS 侧一致。
    let error = store
        .commit("~leading", "s-2", 0, serde_json::json!({}), None)
        .expect_err("a leading separator is still invalid");
    assert_eq!(error.code(), "STORAGE_KEY_INVALID");

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn tombstones_before_purging() {
    let dir = temp_dir("tombstone");
    let store = test_storage(&dir);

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
    let store = test_storage(&dir);

    let outcome = store.commit(
        "secrets",
        "a",
        0,
        serde_json::json!({ "label": "safe" }),
        Some(SECRET.as_bytes().to_vec()),
    );

    // 这条测试的价值全在于**真的走了加密那条路**。跑成「钥匙串不可用」
    // 也算通过的话，它就只证明了「失败时不写明文」，证明不了加密本身。
    // 所以在本机上把分支钉死：拿不到钥匙串就是环境坏了，要看得见。
    if cfg!(target_os = "macos") {
        assert!(
            outcome.is_ok(),
            "the keychain path must actually run on macOS; it returned {:?}",
            outcome.as_ref().err().map(|e| e.code().to_string())
        );
    }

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
    let store = test_storage(&dir);

    let record = store
        .commit("notes", "a", 0, serde_json::json!({ "n": 1 }), None)
        .expect("commit");
    let json = serde_json::to_string(&record).expect("encode");
    assert!(!json.contains(dir.to_string_lossy().as_ref()));
    assert!(!json.contains('/'));

    fs::remove_dir_all(&dir).ok();
}

/// 批量提交：**要么全成要么全不成**。
///
/// 逐条提交会留下半张表。这里让第二条撞 CAS 冲突（版本对不上），
/// 第一条必须被放回原样——不是留在盘上。
#[test]
fn a_failed_batch_leaves_nothing_behind() {
    let dir = temp_dir("batch");
    let store = test_storage(&dir);

    store
        .commit(
            "notes",
            "existing",
            0,
            serde_json::json!({"text": "original"}),
            None,
        )
        .expect("seed");

    let error = store
        .commit_batch(vec![
            // 这一条合法，会先落盘。
            (
                "notes".into(),
                "existing".into(),
                1,
                serde_json::json!({"text": "CHANGED"}),
                None,
            ),
            // 这一条版本对不上，批次在这里断。
            (
                "notes".into(),
                "other".into(),
                7,
                serde_json::json!({"text": "never"}),
                None,
            ),
        ])
        .expect_err("the batch must fail");
    assert_eq!(error.code(), "STORAGE_CONFLICT");

    // **第一条回到原样**——没有回滚的话这里会是 CHANGED。
    let back = store
        .get("notes", "existing")
        .expect("get")
        .expect("still there");
    assert_eq!(back.version, 1);
    // 第二条从来没落盘。
    assert!(store.get("notes", "other").expect("get").is_none());

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_whole_batch_commits_together() {
    let dir = temp_dir("batch-ok");
    let store = test_storage(&dir);
    let written = store
        .commit_batch(vec![
            (
                "notes".into(),
                "a".into(),
                0,
                serde_json::json!({"n": 1}),
                None,
            ),
            (
                "notes".into(),
                "b".into(),
                0,
                serde_json::json!({"n": 2}),
                None,
            ),
        ])
        .expect("batch");
    assert_eq!(written.len(), 2);
    assert!(store.get("notes", "a").expect("get").is_some());
    assert!(store.get("notes", "b").expect("get").is_some());
    fs::remove_dir_all(&dir).ok();
}

/// 索引已经作废的记录：unlink，不写墓碑，缺了也成功。
///
/// 不走 `remove`。另一条记录的 remove 仍然留下墓碑文件；活记录的 purge 仍然冲突。
#[test]
fn discard_unlinks_without_a_tombstone_and_is_idempotent() {
    let dir = temp_dir("discard");
    let store = test_storage(&dir);

    store
        .commit("notes", "a", 0, serde_json::json!({ "n": 1 }), None)
        .expect("commit");
    let path = dir.join("records").join("notes").join("a.json");
    assert!(path.is_file());

    store.discard("notes", "a", false).expect("discard");
    assert!(!path.exists());
    assert!(store.get("notes", "a").expect("get").is_none());
    store.discard("notes", "a", false).expect("again");
    store
        .discard("notes", "missing", true)
        .expect("missing file still succeeds and can fsync the directory");

    let removed = store
        .remove(
            "notes",
            "b",
            store
                .commit("notes", "b", 0, serde_json::json!({ "n": 2 }), None)
                .expect("commit b")
                .version,
        )
        .expect("remove");
    assert!(removed.tombstoned);
    assert!(dir.join("records").join("notes").join("b.json").is_file());

    store
        .commit("notes", "c", 0, serde_json::json!({}), None)
        .expect("commit c");
    let live = store
        .purge("notes", "c")
        .expect_err("a live record is not purged");
    assert_eq!(live.code(), "STORAGE_CONFLICT");

    let invalid = store.discard("..", "a", false).expect_err("path segment");
    assert_eq!(invalid.code(), "STORAGE_KEY_INVALID");

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn list_cursor_is_keyset_encrypted_and_bound_to_kind_root_and_purpose() {
    use base64::Engine;
    use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
    let dir = temp_dir("page");
    let other_dir = temp_dir("other-page");
    let key_id = format!("page-{}", uuid::Uuid::new_v4());
    let store = Storage::with_key_id(dir.clone(), &key_id);
    for id in ["private-c", "private-a", "private-b"] {
        store
            .commit("notes", id, 0, serde_json::json!({}), None)
            .expect("seed");
    }
    fs::write(dir.join("records/notes/in-flight.tmp"), "").unwrap();
    fs::create_dir(dir.join("records/notes/extra-directory")).unwrap();
    let first = store
        .list("notes", 1, None)
        .expect("real keyring cursor encryption");
    assert_eq!(first.records[0].id, "private-a");
    assert_eq!(first.cost.scanned, 1);
    assert_eq!(first.cost.metadata_reads, 1);
    assert_eq!(first.cost.directory_entries, 5);
    assert_eq!(first.cost.directory_enumerations, 1);
    assert_eq!(first.cost.directory_traversal, "full");
    let token = first.cursor.expect("next page");
    assert!(!token.contains("private-a"));
    assert!(!token.contains(dir.to_str().unwrap()));
    let bytes = URL_SAFE_NO_PAD.decode(&token).expect("opaque bytes");
    assert!(!String::from_utf8_lossy(&bytes).contains("private-a"));
    store
        .remove("notes", "private-a", 1)
        .expect("remove last consumed");
    store
        .purge("notes", "private-a")
        .expect("purge last consumed");
    // A new storage instance has no page-local state; continuation is entirely in the token.
    let reopened = Storage::with_key_id(dir.clone(), &key_id);
    let transported: String =
        serde_json::from_str(&serde_json::to_string(&token).unwrap()).unwrap();
    let second = reopened
        .list("notes", 1, Some(&transported))
        .expect("continue after deletion/restart");
    assert_eq!(second.records[0].id, "private-b");
    let final_page = reopened
        .list("notes", 1, second.cursor.as_deref())
        .expect("last page");
    assert_eq!(final_page.records[0].id, "private-c");
    assert!(final_page.cursor.is_none());
    assert_eq!(
        reopened
            .list("other-kind", 1, Some(&token))
            .expect_err("cross kind")
            .code(),
        "STORAGE_KEY_INVALID"
    );
    let other = Storage::with_key_id(other_dir.clone(), &key_id);
    assert_eq!(
        other
            .list("notes", 1, Some(&token))
            .expect_err("same key, other root")
            .code(),
        "STORAGE_KEY_INVALID"
    );
    let mut tampered = bytes.clone();
    tampered[0] ^= 1;
    assert_eq!(
        reopened
            .list("notes", 1, Some(&URL_SAFE_NO_PAD.encode(tampered)))
            .expect_err("tampered")
            .code(),
        "STORAGE_KEY_INVALID"
    );
    // Same AES key cannot turn a list cursor into a record body: the purpose AAD differs.
    let path = dir.join("records/notes/private-b.json");
    let mut envelope: serde_json::Value =
        serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
    envelope["secure"] = serde_json::json!({"iv": STANDARD.encode(&bytes[..12]), "body": STANDARD.encode(&bytes[12..])});
    fs::write(path, serde_json::to_vec(&envelope).unwrap()).unwrap();
    assert_eq!(
        reopened
            .read_secure("notes", "private-b")
            .expect_err("cursor is not a body")
            .code(),
        "STORAGE_ENCRYPTION_UNAVAILABLE"
    );
    let missing = reopened
        .list("missing", 1, None)
        .expect("missing directory");
    assert_eq!(missing.cost.directory_entries, 0);
    assert_eq!(missing.cost.directory_enumerations, 0);
    assert_eq!(missing.cost.metadata_reads, 0);
    store.forget_key();
    fs::remove_dir_all(dir).unwrap();
    fs::remove_dir_all(other_dir).unwrap();
}

#[cfg(unix)]
#[test]
fn list_consumes_a_vanished_record_and_returns_an_empty_page_with_continuation() {
    let dir = temp_dir("missing-page-record");
    let store = test_storage(&dir);
    store
        .commit("notes", "b", 0, serde_json::json!({}), None)
        .expect("seed");
    std::os::unix::fs::symlink(dir.join("gone"), dir.join("records/notes/a.json")).unwrap();
    let first = store.list("notes", 1, None).expect("read missing target");
    assert!(first.records.is_empty());
    assert_eq!(first.cost.scanned, 1);
    assert_eq!(first.cost.metadata_reads, 1);
    assert_eq!(first.cost.directory_entries, 2);
    let second = store
        .list("notes", 1, first.cursor.as_deref())
        .expect("advance");
    assert_eq!(second.records[0].id, "b");
    assert!(second.cursor.is_none());
    store.forget_key();
    fs::remove_dir_all(dir).unwrap();
}

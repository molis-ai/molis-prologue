//! 原生存储的行为证据：真实磁盘 + 真实钥匙串。
//!
//! 钥匙串在无人值守的环境里可能开不出来。**那也是要验的性质之一**——
//! 完成门要求「Host 不能加密时不得降级明文」，所以这些测试的写法是
//! 「要么真的加密了，要么明确失败」，两边都不接受明文落盘。

use std::fs;
use std::path::PathBuf;

use prologue_host_tauri::testing::{STORAGE_TEST_SERVICE, Storage};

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
///
/// 条目落在测试服务名下（`with_key_id` 只能建那种），由 [`Key`] 在测试结束时
/// 删掉，断言失败也删。
fn test_storage(dir: &std::path::Path) -> TestStore {
    let key = Key::new("test");
    TestStore {
        store: Storage::with_key_id(dir.to_path_buf(), key.0.clone()),
        _key: key,
    }
}

/// 一次性钥匙串条目名。drop 时删掉它（没建出来也无妨）。
struct Key(String);

impl Key {
    fn new(prefix: &str) -> Self {
        Self(format!("{prefix}-{}", uuid::Uuid::new_v4()))
    }
}

impl Drop for Key {
    fn drop(&mut self) {
        Storage::with_key_id(PathBuf::new(), self.0.clone()).forget_key();
    }
}

/// 存储连同它的条目名。字段按声明顺序 drop：先关存储，再删条目。
struct TestStore {
    store: Storage,
    _key: Key,
}

impl std::ops::Deref for TestStore {
    type Target = Storage;

    fn deref(&self) -> &Storage {
        &self.store
    }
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
    // 连库文件都不该建出来。
    assert!(!dir.join("records.sqlite").exists());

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
            prologue_host_contract::StorageBatchItem {
                kind: "notes".into(),
                id: "existing".into(),
                expected_version: 1,
                metadata: serde_json::json!({"text": "CHANGED"}),
                secure_body: None,
                batch_action: None,
            },
            // 这一条版本对不上，批次在这里断。
            prologue_host_contract::StorageBatchItem {
                kind: "notes".into(),
                id: "other".into(),
                expected_version: 7,
                metadata: serde_json::json!({"text": "never"}),
                secure_body: None,
                batch_action: None,
            },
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
            prologue_host_contract::StorageBatchItem {
                kind: "notes".into(),
                id: "a".into(),
                expected_version: 0,
                metadata: serde_json::json!({"n": 1}),
                secure_body: None,
                batch_action: None,
            },
            prologue_host_contract::StorageBatchItem {
                kind: "notes".into(),
                id: "b".into(),
                expected_version: 0,
                metadata: serde_json::json!({"n": 2}),
                secure_body: None,
                batch_action: None,
            },
        ])
        .expect("batch");
    assert_eq!(written.len(), 2);
    assert!(store.get("notes", "a").expect("get").is_some());
    assert!(store.get("notes", "b").expect("get").is_some());
    fs::remove_dir_all(&dir).ok();
}

/// 索引已经作废的记录：删掉那一行，不写墓碑，缺了也成功。
///
/// 不走 `remove`。另一条记录的 remove 仍然留下墓碑；活记录的 purge 仍然冲突。
#[test]
fn discard_deletes_without_a_tombstone_and_is_idempotent() {
    let dir = temp_dir("discard");
    let store = test_storage(&dir);

    store
        .commit("notes", "a", 0, serde_json::json!({ "n": 1 }), None)
        .expect("commit");
    store.discard("notes", "a").expect("discard");
    assert!(store.get("notes", "a").expect("get").is_none());
    store.discard("notes", "a").expect("again");
    store
        .discard("notes", "missing")
        .expect("a missing record still succeeds");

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
    assert!(store.get("notes", "b").expect("get").unwrap().tombstoned);

    store
        .commit("notes", "c", 0, serde_json::json!({}), None)
        .expect("commit c");
    let live = store
        .purge("notes", "c")
        .expect_err("a live record is not purged");
    assert_eq!(live.code(), "STORAGE_CONFLICT");

    let invalid = store.discard("..", "a").expect_err("path segment");
    assert_eq!(invalid.code(), "STORAGE_KEY_INVALID");

    fs::remove_dir_all(&dir).ok();
}

/// 游标就是上一页最后一个 id：同进程信任，不加密封。删掉已消费的最后一条、换一个实例都接得上。
#[test]
fn list_cursor_is_a_plain_keyset_continuation() {
    let dir = temp_dir("page");
    let store = test_storage(&dir);
    for id in ["record-c", "record-a", "record-b"] {
        store
            .commit("notes", id, 0, serde_json::json!({}), None)
            .expect("seed");
    }
    let first = store.list("notes", 1, None).expect("first page");
    assert_eq!(first.records[0].id, "record-a");
    assert_eq!(first.cost.scanned, 1);
    assert_eq!(first.cost.metadata_reads, 1);
    assert_eq!(first.cost.directory_entries, 0);
    assert_eq!(first.cost.directory_traversal, "bounded");
    let token = first.cursor.expect("next page");
    assert!(!token.contains(dir.to_str().unwrap()));
    store
        .remove("notes", "record-a", 1)
        .expect("remove last consumed");
    store
        .purge("notes", "record-a")
        .expect("purge last consumed");
    let reopened = test_storage(&dir);
    let second = reopened
        .list("notes", 1, Some(&token))
        .expect("continue after deletion/restart");
    assert_eq!(second.records[0].id, "record-b");
    let final_page = reopened
        .list("notes", 1, second.cursor.as_deref())
        .expect("last page");
    assert_eq!(final_page.records[0].id, "record-c");
    assert!(final_page.cursor.is_none());
    assert_eq!(
        reopened
            .list("notes", 1, Some("../escape"))
            .expect_err("malformed cursor")
            .code(),
        "STORAGE_KEY_INVALID"
    );
    assert!(
        reopened
            .list("missing", 1, None)
            .unwrap()
            .records
            .is_empty()
    );
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_damaged_store_file_fails_with_an_actionable_error_and_is_left_alone() {
    let dir = temp_dir("damaged");
    let junk = "this is not a database, it is a damaged file of some length".repeat(20);
    fs::write(dir.join("records.sqlite"), &junk).unwrap();
    let error = test_storage(&dir)
        .get("notes", "a")
        .expect_err("damaged store");
    assert_eq!(error.code(), "STORAGE_RECONCILE_REQUIRED");
    assert!(error.to_string().contains("records.sqlite"));
    assert_eq!(
        fs::read_to_string(dir.join("records.sqlite")).unwrap(),
        junk
    );
    fs::remove_dir_all(dir).unwrap();
}

/// Overwrite one row with bytes that are not an envelope (a host-envelope fault fixture).
fn damage(dir: &std::path::Path, id: &str) {
    let conn = rusqlite::Connection::open(dir.join("records.sqlite")).unwrap();
    conn.execute(
        "UPDATE records SET envelope=?1 WHERE kind='notes' AND id=?2",
        rusqlite::params![b"{torn".to_vec(), id],
    )
    .unwrap();
}

/// 坏掉的一行不拖垮整个 kind：列表跳过并点名它、游标照常往下；精确读照样报对账；
/// 版本 0 的写覆盖它，清除也删得掉；升级前留下的游标被干净地拒绝。
#[test]
fn a_damaged_row_is_skipped_by_listing_and_can_be_replaced_or_purged() {
    let dir = temp_dir("damaged-row");
    let store = test_storage(&dir);
    for id in ["a", "b", "c"] {
        store
            .commit("notes", id, 0, serde_json::json!({ "id": id }), None)
            .unwrap();
    }
    damage(&dir, "b");
    let first = store.list("notes", 2, None).unwrap();
    assert_eq!(
        first
            .records
            .iter()
            .map(|one| one.id.as_str())
            .collect::<Vec<_>>(),
        vec!["a"]
    );
    assert_eq!(first.damaged, vec!["b".to_string()]);
    let second = store.list("notes", 2, first.cursor.as_deref()).unwrap();
    assert_eq!(second.records[0].id, "c");
    assert_eq!(
        store.get("notes", "b").unwrap_err().code(),
        "STORAGE_RECONCILE_REQUIRED"
    );
    assert_eq!(
        store
            .commit("notes", "b", 0, serde_json::json!({ "fixed": true }), None)
            .unwrap()
            .version,
        1
    );
    damage(&dir, "c");
    store
        .purge("notes", "c")
        .expect("a damaged row can be purged");
    assert_eq!(store.list("notes", 10, None).unwrap().records.len(), 2);
    assert_eq!(
        store
            .list("notes", 1, Some("c2VhbGVkLWN1cnNvci1mcm9tLWJlZm9yZQ"))
            .unwrap_err()
            .code(),
        "STORAGE_KEY_INVALID"
    );
    fs::remove_dir_all(dir).unwrap();
}

/// A store the process may not read is not "damaged": no advice to move a healthy store aside.
#[cfg(unix)]
#[test]
fn an_unreadable_store_is_unavailable_not_damaged() {
    use std::os::unix::fs::PermissionsExt;
    let dir = temp_dir("unreadable");
    let store = test_storage(&dir);
    store
        .commit("notes", "a", 0, serde_json::json!({}), None)
        .unwrap();
    drop(store);
    let path = dir.join("records.sqlite");
    fs::set_permissions(&path, fs::Permissions::from_mode(0o000)).unwrap();
    let error = test_storage(&dir).get("notes", "a").unwrap_err();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).unwrap();
    // SAFETY: geteuid has no preconditions.
    if unsafe { libc::geteuid() } != 0 {
        assert_eq!(error.code(), "STORAGE_UNAVAILABLE");
        assert!(!error.to_string().contains("damaged"));
    }
    fs::remove_dir_all(dir).unwrap();
}

/// 0.1.0-rc 之前的本机存储不迁移：一个旧的 `records/` JSON 树既不读也不动，新库照常建在旁边。
#[test]
fn an_old_json_tree_is_ignored_and_left_byte_identical() {
    let dir = temp_dir("old-tree");
    let legacy = dir.join("records").join("notes");
    fs::create_dir_all(&legacy).unwrap();
    let envelope = r#"{"version":3,"updatedAtMs":1,"metadata":{"n":1},"tombstoned":false}"#;
    fs::write(legacy.join("kept.json"), envelope).unwrap();
    fs::write(legacy.join("kept.json.cas"), "").unwrap();
    let store = test_storage(&dir);
    assert!(store.get("notes", "kept").unwrap().is_none());
    store
        .commit("notes", "fresh", 0, serde_json::json!({}), None)
        .unwrap();
    assert_eq!(
        fs::read_to_string(legacy.join("kept.json")).unwrap(),
        envelope
    );
    assert_eq!(
        fs::read_to_string(legacy.join("kept.json.cas")).unwrap(),
        ""
    );
    assert_eq!(fs::read_dir(&legacy).unwrap().count(), 2);
    assert!(dir.join("records.sqlite").is_file());
    fs::remove_dir_all(dir).unwrap();
}

/// The keychain entry is one per user and key id, shared by every store root. While another process holds the
/// mint lock for that entry, a store in a *different* root must wait, then use the key that process wrote
/// instead of minting its own over it (which would leave the other process's sealed bodies unreadable).
#[test]
fn minting_waits_on_the_user_wide_lock_and_never_overwrites_another_roots_key() {
    use std::sync::mpsc;
    let key = Key::new("mint-race");
    let key_id = key.0.clone();
    let base = temp_dir("mint-lock-base");
    let lock = hold_key_lock(&base, &key_id);
    // "The other process" (another store root) is in the middle of minting.
    lock.lock().unwrap();
    let other_root = temp_dir("mint-other");
    let root = temp_dir("mint-mine");
    let (done_tx, done_rx) = mpsc::channel();
    let mine_root = root.clone();
    let mine_key = key_id.clone();
    let mine_base = base.clone();
    let mut writer = Writer {
        lock: Some(lock),
        thread: None,
    };
    writer.thread = Some(std::thread::spawn(move || {
        let store = Storage::with_key_id(mine_root, mine_key).with_key_lock_base(mine_base);
        let result = store.commit(
            "notes",
            "mine",
            0,
            serde_json::json!({}),
            Some(b"my body".to_vec()),
        );
        done_tx.send(()).unwrap();
        result.map(|_| ())
    }));
    // While the lock is held, this root cannot mint.
    assert!(
        done_rx
            .recv_timeout(std::time::Duration::from_millis(500))
            .is_err(),
        "a second root minted while the user-wide mint lock was held"
    );
    // The other process finishes: it writes its key and seals a body with it, then lets go.
    let other = Storage::with_key_id(other_root.clone(), key_id.clone());
    let entry = keyring::Entry::new(STORAGE_TEST_SERVICE, &key_id).unwrap();
    use base64::Engine;
    entry
        .set_password(&base64::engine::general_purpose::STANDARD.encode([7u8; 32]))
        .unwrap();
    other
        .commit(
            "notes",
            "theirs",
            0,
            serde_json::json!({}),
            Some(b"their body".to_vec()),
        )
        .unwrap();
    writer.release_and_join().unwrap();
    // Both bodies decrypt with the one key in the keychain.
    let fresh_mine = Storage::with_key_id(root.clone(), key_id.clone());
    let fresh_other = Storage::with_key_id(other_root.clone(), key_id.clone());
    assert_eq!(fresh_mine.read_secure("notes", "mine").unwrap(), b"my body");
    assert_eq!(
        fresh_other.read_secure("notes", "theirs").unwrap(),
        b"their body"
    );
    fs::remove_dir_all(root).unwrap();
    fs::remove_dir_all(other_root).unwrap();
    fs::remove_dir_all(base).unwrap();
}

/// The minting thread of the race test, holding the lock "the other process" took. However the test ends (a failed
/// assertion included) it lets the lock go and then waits for the thread, so the thread cannot mint after `Key` has
/// deleted the entry. Declared after `Key`, so it is dropped first.
struct Writer {
    lock: Option<fs::File>,
    thread: Option<std::thread::JoinHandle<Result<(), prologue_host_contract::HostError>>>,
}

impl Writer {
    fn release(&mut self) {
        if let Some(lock) = self.lock.take() {
            let _ = lock.unlock();
        }
    }

    fn release_and_join(&mut self) -> Result<(), prologue_host_contract::HostError> {
        self.release();
        self.thread
            .take()
            .expect("the writer thread was started")
            .join()
            .expect("the writer thread did not panic")
    }
}

impl Drop for Writer {
    fn drop(&mut self) {
        self.release();
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

/// The per-user key lock directory, as the Host computes it under `base`.
fn key_lock_dir(base: &std::path::Path) -> std::path::PathBuf {
    #[cfg(unix)]
    {
        // SAFETY: geteuid has no preconditions.
        base.join(format!("prologue-{}", unsafe { libc::geteuid() }))
    }
    #[cfg(not(unix))]
    {
        base.join("prologue")
    }
}

/// Take the key-mint lock another process would hold, at the same path the Host uses.
fn hold_key_lock(base: &std::path::Path, key_id: &str) -> fs::File {
    let dir = key_lock_dir(base);
    fs::create_dir_all(&dir).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o700)).unwrap();
    }
    let lock = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(dir.join(format!("keychain-{key_id}.lock")))
        .unwrap();
    lock.lock().unwrap();
    lock
}

/// A lock held longer than the lock wait fails the mint with an actionable error instead of hanging.
#[test]
fn a_key_lock_held_past_the_lock_wait_fails_instead_of_hanging() {
    let key = Key::new("mint-held");
    let key_id = key.0.clone();
    let base = temp_dir("mint-held-base");
    let root = temp_dir("mint-held");
    let _held = hold_key_lock(&base, &key_id);
    let started = std::time::Instant::now();
    let error = Storage::with_key_id(root.clone(), key_id)
        .with_key_lock_base(base.clone())
        .commit("notes", "a", 0, serde_json::json!({}), Some(b"x".to_vec()))
        .unwrap_err();
    assert_eq!(error.code(), "STORAGE_ENCRYPTION_UNAVAILABLE");
    assert!(error.to_string().contains("retry") || error.to_string().contains("Retry"));
    assert!(started.elapsed() < std::time::Duration::from_secs(30));
    assert!(test_storage(&root).get("notes", "a").unwrap().is_none());
    drop(_held);
    fs::remove_dir_all(root).unwrap();
    fs::remove_dir_all(base).unwrap();
}

/// On Unix the lock directory must be this user's own and private: a pre-made directory anyone else could write
/// into (or that is not 0700) is refused with an actionable error that names no absolute path.
#[cfg(unix)]
#[test]
fn a_shared_or_loose_key_lock_directory_is_refused() {
    use std::os::unix::fs::PermissionsExt;
    let base = temp_dir("mint-loose-base");
    let dir = key_lock_dir(&base);
    fs::create_dir_all(&dir).unwrap();
    fs::set_permissions(&dir, fs::Permissions::from_mode(0o755)).unwrap();
    let root = temp_dir("mint-loose");
    let loose = Key::new("mint-loose");
    let error = Storage::with_key_id(root.clone(), loose.0.clone())
        .with_key_lock_base(base.clone())
        .commit("notes", "a", 0, serde_json::json!({}), Some(b"x".to_vec()))
        .unwrap_err();
    assert_eq!(error.code(), "STORAGE_ENCRYPTION_UNAVAILABLE");
    assert!(!error.to_string().contains(base.to_string_lossy().as_ref()));
    // A symlink in its place is refused too.
    fs::remove_dir_all(&dir).unwrap();
    let elsewhere = temp_dir("mint-loose-target");
    std::os::unix::fs::symlink(&elsewhere, &dir).unwrap();
    let link = Key::new("mint-link");
    let error = Storage::with_key_id(root.clone(), link.0.clone())
        .with_key_lock_base(base.clone())
        .commit("notes", "b", 0, serde_json::json!({}), Some(b"x".to_vec()))
        .unwrap_err();
    assert_eq!(error.code(), "STORAGE_ENCRYPTION_UNAVAILABLE");
    fs::remove_dir_all(root).unwrap();
    fs::remove_dir_all(base).unwrap();
    fs::remove_dir_all(elsewhere).unwrap();
}

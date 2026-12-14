//! 独立 OS 进程直接调用生产 Storage，版本检查不能靠单进程 Mutex。
//!
//! 存储实例只从 `Storage::with_key_id` 建：密钥条目落在测试服务名下，
//! 每个测试一个一次性条目名，由 [`Key`] 在测试结束时删掉（断言失败也删）。
use prologue_host_tauri::testing::Storage;
use std::fs;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

struct Workers(Vec<Child>);
impl Drop for Workers {
    fn drop(&mut self) {
        for child in &mut self.0 {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}
struct Temp(PathBuf);
impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
/// 这个测试的一次性钥匙串条目名。drop 时删掉它（没建出来也无妨）。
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

#[test]
fn storage_worker() {
    let Ok(root) = std::env::var("PROLOGUE_STORAGE_CAS_ROOT") else {
        return;
    };
    let root = PathBuf::from(root);
    let id = std::env::var("PROLOGUE_STORAGE_CAS_WORKER").unwrap();
    // 条目名由父进程给、父进程删：几个 worker 共用一把。
    let key = std::env::var("PROLOGUE_STORAGE_CAS_KEY").unwrap();
    let store = Storage::with_key_id(root.join("store"), key);
    fs::write(root.join(format!("ready-{id}")), "ready").unwrap();
    let until = Instant::now() + Duration::from_secs(5);
    while !root.join("go").exists() {
        assert!(Instant::now() < until);
        std::thread::sleep(Duration::from_millis(2));
    }
    let result = store.commit(
        "race",
        "one",
        0,
        serde_json::json!({"body":"x".repeat(4_000_000)}),
        None,
    );
    // Publish the result atomically: the parent waits for the file to exist, so it must never see it half written.
    let staged = root.join(format!("result-{id}.tmp"));
    fs::write(
        &staged,
        match result {
            Ok(_) => "committed",
            Err(ref error) => error.code(),
        },
    )
    .unwrap();
    fs::rename(staged, root.join(format!("result-{id}"))).unwrap();
}

#[test]
fn only_one_process_can_commit_the_same_storage_version() {
    let root =
        Temp(std::env::temp_dir().join(format!("prologue-native-cas-{}", uuid::Uuid::new_v4())));
    fs::create_dir_all(&root.0).unwrap();
    let key = Key::new("cas");
    let mut workers = Workers(Vec::new());
    for id in 0..4 {
        workers.0.push(
            Command::new(std::env::current_exe().unwrap())
                .args(["--exact", "storage_worker"])
                .env("PROLOGUE_STORAGE_CAS_ROOT", &root.0)
                .env("PROLOGUE_STORAGE_CAS_WORKER", id.to_string())
                .env("PROLOGUE_STORAGE_CAS_KEY", &key.0)
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .unwrap(),
        );
    }
    let until = Instant::now() + Duration::from_secs(10);
    while !(0..4).all(|id| root.0.join(format!("ready-{id}")).exists()) {
        assert!(Instant::now() < until);
        std::thread::sleep(Duration::from_millis(5));
    }
    fs::write(root.0.join("go"), "go").unwrap();
    while !(0..4).all(|id| root.0.join(format!("result-{id}")).exists()) {
        assert!(Instant::now() < until);
        std::thread::sleep(Duration::from_millis(5));
    }
    let results = (0..4)
        .map(|id| fs::read_to_string(root.0.join(format!("result-{id}"))).unwrap())
        .collect::<Vec<_>>();
    assert_eq!(
        results
            .iter()
            .filter(|one| one.as_str() == "committed")
            .count(),
        1,
        "{results:?}"
    );
    assert!(
        results
            .iter()
            .all(|one| one == "committed" || one == "STORAGE_CONFLICT"),
        "{results:?}"
    );
    assert_eq!(
        Storage::with_key_id(root.0.join("store"), key.0.clone())
            .get("race", "one")
            .unwrap()
            .unwrap()
            .version,
        1
    );
}

#[test]
fn a_conflicting_batch_writes_nothing_and_leaves_no_lock_behind() {
    let root =
        Temp(std::env::temp_dir().join(format!("prologue-native-held-{}", uuid::Uuid::new_v4())));
    let key = Key::new("held");
    let store = Storage::with_key_id(root.0.clone(), key.0.clone());
    store
        .commit("race", "one", 0, serde_json::json!({"original":true}), None)
        .unwrap();
    let observed = store
        .commit_batch(vec![prologue_host_contract::StorageBatchItem {
            kind: "race".into(),
            id: "one".into(),
            expected_version: 1,
            batch_action: Some(prologue_host_contract::StorageBatchAction::Compare),
            metadata: serde_json::json!({}),
            secure_body: None,
        }])
        .unwrap();
    assert_eq!(observed[0].version, 1);
    assert_eq!(observed[0].metadata["original"], true);
    let discard = prologue_host_contract::StorageBatchItem {
        kind: "race".into(),
        id: "old".into(),
        expected_version: 1,
        batch_action: Some(prologue_host_contract::StorageBatchAction::Discard),
        metadata: serde_json::json!({}),
        secure_body: None,
    };
    store
        .commit("race", "old", 0, serde_json::json!({}), None)
        .unwrap();
    let result = store.commit_batch(vec![
        discard.clone(),
        prologue_host_contract::StorageBatchItem {
            kind: "race".into(),
            id: "new".into(),
            expected_version: 0,
            metadata: serde_json::json!({}),
            secure_body: None,
            batch_action: None,
        },
        prologue_host_contract::StorageBatchItem {
            kind: "race".into(),
            id: "one".into(),
            expected_version: 7,
            metadata: serde_json::json!({}),
            secure_body: None,
            batch_action: Some(prologue_host_contract::StorageBatchAction::Compare),
        },
    ]);
    assert_eq!(result.unwrap_err().code(), "STORAGE_CONFLICT");
    assert!(store.get("race", "old").unwrap().is_some());
    store.commit_batch(vec![discard]).unwrap();
    assert!(store.get("race", "old").unwrap().is_none());
    assert!(store.get("race", "new").unwrap().is_none());
    assert_eq!(store.get("race", "one").unwrap().unwrap().version, 1);
    assert_eq!(
        store
            .commit("race", "new", 0, serde_json::json!({}), None)
            .unwrap()
            .version,
        1
    );
}

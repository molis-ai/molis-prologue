//! 检查点按目录身份归属：真实授权、丢弃授权表、再授权。
//!
//! 走 `testing::authorize` 和同一份 roots 表解析当前根，不编造授权 id。

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use prologue_host_tauri::testing::{Mutation, WorkspaceGrant, authorize};

fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("prologue-own-{name}-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).expect("temp dir");
    dir
}

fn grant_root(roots: &Mutex<HashMap<String, PathBuf>>, dir: &Path) -> (WorkspaceGrant, PathBuf) {
    let grant = authorize(dir.to_string_lossy().to_string(), roots).expect("authorize");
    let root = roots
        .lock()
        .expect("roots")
        .get(&grant.root_ref.id)
        .cloned()
        .expect("authorized root is in the map");
    (grant, root)
}

#[test]
fn reauthorize_in_the_other_order_keeps_the_original_checkpoint() {
    let store = temp_dir("store");
    let checkpoints = store.join("checkpoints");
    let project_a = temp_dir("a");
    let project_b = temp_dir("b");
    fs::write(project_a.join("a.ts"), "one\n").unwrap();
    fs::write(project_b.join("b.ts"), "bee\n").unwrap();

    let first_roots: Mutex<HashMap<String, PathBuf>> = Mutex::new(HashMap::new());
    let first = Mutation::with_checkpoint_dir(Some(checkpoints.clone()));
    let (grant_a, root_a) = grant_root(&first_roots, &project_a);
    let receipt = first
        .apply_patch(
            &root_a,
            &project_a.join("a.ts"),
            "a.ts",
            true,
            "one\n",
            "two\n",
            Some("ses-a"),
            Some("run-a"),
        )
        .expect("apply");
    let listed = first
        .list_checkpoints(&root_a, Some("ses-a"))
        .expect("list");
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].checkpoint_id, receipt.checkpoint_id);
    assert_eq!(listed[0].session_id.as_deref(), Some("ses-a"));
    assert_eq!(listed[0].run_id.as_deref(), Some("run-a"));
    assert_eq!(listed[0].paths, vec!["a.ts".to_string()]);

    drop(first);
    drop(first_roots);

    let second_roots: Mutex<HashMap<String, PathBuf>> = Mutex::new(HashMap::new());
    let second = Mutation::with_checkpoint_dir(Some(checkpoints.clone()));
    let (_grant_b, root_b) = grant_root(&second_roots, &project_b);
    assert!(
        second
            .list_checkpoints(&root_b, None)
            .expect("list b")
            .is_empty()
    );
    let preview_b =
        second.preview_rewind(
            &root_b,
            &receipt.checkpoint_id,
            |path| Ok(root_b.join(path)),
        );
    assert_eq!(preview_b.unwrap_err().code(), "CHECKPOINT_NOT_FOUND");
    let rewind_b = second.rewind(&root_b, &receipt.checkpoint_id, None, |path| {
        Ok(root_b.join(path))
    });
    assert_eq!(rewind_b.unwrap_err().code(), "CHECKPOINT_NOT_FOUND");
    assert_eq!(fs::read_to_string(project_a.join("a.ts")).unwrap(), "two\n");
    assert_eq!(fs::read_to_string(project_b.join("b.ts")).unwrap(), "bee\n");

    assert!(
        second_roots
            .lock()
            .expect("roots")
            .get(&grant_a.root_ref.id)
            .is_none()
    );

    let (_grant_a2, root_a2) = grant_root(&second_roots, &project_a);
    let restored_list = second
        .list_checkpoints(&root_a2, Some("ses-a"))
        .expect("list a");
    assert_eq!(
        restored_list
            .iter()
            .map(|one| one.checkpoint_id.as_str())
            .collect::<Vec<_>>(),
        vec![receipt.checkpoint_id.as_str()]
    );
    assert_eq!(restored_list[0].session_id.as_deref(), Some("ses-a"));
    assert_eq!(restored_list[0].run_id.as_deref(), Some("run-a"));
    let preview = second
        .preview_rewind(&root_a2, &receipt.checkpoint_id, |path| {
            Ok(root_a2.join(path))
        })
        .expect("preview");
    assert_eq!(preview.files[0].path, "a.ts");
    second
        .rewind(&root_a2, &receipt.checkpoint_id, None, |path| {
            Ok(root_a2.join(path))
        })
        .expect("rewind");
    assert_eq!(fs::read_to_string(project_a.join("a.ts")).unwrap(), "one\n");
    assert_eq!(fs::read_to_string(project_b.join("b.ts")).unwrap(), "bee\n");

    fs::remove_dir_all(&store).ok();
    fs::remove_dir_all(&project_a).ok();
    fs::remove_dir_all(&project_b).ok();
}

#[test]
fn replaced_directory_at_the_same_path_does_not_inherit_checkpoints() {
    let store = temp_dir("store-replace");
    let checkpoints = store.join("checkpoints");
    let location = temp_dir("same-path");
    fs::write(location.join("a.ts"), "one\n").unwrap();

    let roots: Mutex<HashMap<String, PathBuf>> = Mutex::new(HashMap::new());
    let first = Mutation::with_checkpoint_dir(Some(checkpoints.clone()));
    let (_grant, root) = grant_root(&roots, &location);
    let receipt = first
        .apply_patch(
            &root,
            &location.join("a.ts"),
            "a.ts",
            true,
            "one\n",
            "two\n",
            None,
            None,
        )
        .expect("apply");
    drop(first);
    drop(roots);

    let aside = PathBuf::from(format!("{}-kept", location.display()));
    fs::rename(&location, &aside).unwrap();
    fs::create_dir_all(&location).unwrap();
    fs::write(location.join("a.ts"), "replacement\n").unwrap();

    let roots2: Mutex<HashMap<String, PathBuf>> = Mutex::new(HashMap::new());
    let second = Mutation::with_checkpoint_dir(Some(checkpoints.clone()));
    let (_grant2, root2) = grant_root(&roots2, &location);
    assert!(
        second
            .list_checkpoints(&root2, None)
            .expect("list")
            .is_empty()
    );
    assert_eq!(
        second
            .preview_rewind(&root2, &receipt.checkpoint_id, |path| Ok(root2.join(path)))
            .unwrap_err()
            .code(),
        "CHECKPOINT_NOT_FOUND"
    );
    assert_eq!(
        second
            .rewind(&root2, &receipt.checkpoint_id, None, |path| Ok(
                root2.join(path)
            ))
            .unwrap_err()
            .code(),
        "CHECKPOINT_NOT_FOUND"
    );
    assert_eq!(
        fs::read_to_string(location.join("a.ts")).unwrap(),
        "replacement\n"
    );
    assert_eq!(fs::read_to_string(aside.join("a.ts")).unwrap(), "two\n");

    fs::remove_dir_all(&store).ok();
    fs::remove_dir_all(&location).ok();
    fs::remove_dir_all(&aside).ok();
}

#[test]
fn legacy_records_without_identity_stay_on_disk_but_are_unavailable() {
    let store = temp_dir("store-legacy");
    let checkpoints = store.join("checkpoints");
    fs::create_dir_all(&checkpoints).unwrap();
    let project = temp_dir("legacy-project");
    fs::write(project.join("a.ts"), "one\n").unwrap();
    fs::write(
        checkpoints.join("cp-legacy.json"),
        r#"{"id":"cp-legacy","rootId":"root-1","sessionId":"ses-old","runId":"run-old","takenAtMs":1,"before":[["a.ts","legacy-before\n"]]}"#,
    )
    .unwrap();
    fs::write(checkpoints.join("cp-broken.json"), "{not json").unwrap();
    fs::write(
        checkpoints.join("cp-suffix.json"),
        format!(
            r#"{{"id":"cp-suffix","directoryIdentity":"{}","takenAtMs":2,"before":[["a.ts","from-suffix\n"]]}}"#,
            project.file_name().unwrap().to_string_lossy()
        ),
    )
    .unwrap();

    let roots: Mutex<HashMap<String, PathBuf>> = Mutex::new(HashMap::new());
    let mutation = Mutation::with_checkpoint_dir(Some(checkpoints.clone()));
    let (_grant, root) = grant_root(&roots, &project);
    assert!(
        mutation
            .list_checkpoints(&root, None)
            .expect("list")
            .is_empty()
    );
    assert_eq!(
        mutation
            .preview_rewind(&root, "cp-legacy", |path| Ok(root.join(path)))
            .unwrap_err()
            .code(),
        "CHECKPOINT_NOT_FOUND"
    );
    assert_eq!(
        mutation
            .rewind(&root, "cp-legacy", None, |path| Ok(root.join(path)))
            .unwrap_err()
            .code(),
        "CHECKPOINT_NOT_FOUND"
    );
    assert_eq!(fs::read_to_string(project.join("a.ts")).unwrap(), "one\n");
    assert!(checkpoints.join("cp-legacy.json").exists());
    assert!(checkpoints.join("cp-broken.json").exists());
    assert!(checkpoints.join("cp-suffix.json").exists());

    let receipt = mutation
        .apply_patch(
            &root,
            &project.join("a.ts"),
            "a.ts",
            true,
            "one\n",
            "two\n",
            Some("ses-new"),
            None,
        )
        .expect("apply");
    let listed = mutation.list_checkpoints(&root, None).expect("list after");
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].checkpoint_id, receipt.checkpoint_id);
    assert_eq!(listed[0].session_id.as_deref(), Some("ses-new"));
    assert_ne!(listed[0].checkpoint_id, "cp-legacy");
    assert!(checkpoints.join("cp-legacy.json").exists());

    fs::remove_dir_all(&store).ok();
    fs::remove_dir_all(&project).ok();
}

#[test]
fn order_and_empty_file_semantics_survive_reauthorization() {
    let store = temp_dir("store-order");
    let checkpoints = store.join("checkpoints");
    let project = temp_dir("order");
    fs::write(project.join("empty.txt"), "").unwrap();
    fs::write(project.join("a.ts"), "one\n").unwrap();

    let roots: Mutex<HashMap<String, PathBuf>> = Mutex::new(HashMap::new());
    let first = Mutation::with_checkpoint_dir(Some(checkpoints.clone()));
    let (_grant, root) = grant_root(&roots, &project);
    first
        .apply_patch(
            &root,
            &project.join("empty.txt"),
            "empty.txt",
            true,
            "",
            "filled\n",
            None,
            None,
        )
        .expect("empty exists");
    first
        .apply_patch(
            &root,
            &project.join("a.ts"),
            "a.ts",
            true,
            "one\n",
            "two\n",
            None,
            None,
        )
        .expect("second");
    let listed = first.list_checkpoints(&root, None).expect("list");
    assert_eq!(listed.len(), 2);
    assert!(listed[0].taken_at_ms <= listed[1].taken_at_ms);
    assert_eq!(listed[0].paths, ["empty.txt"]);
    assert_eq!(listed[1].paths, ["a.ts"]);
    // Preserve the actual update order even when the wall clock moves backwards.
    for (index, cp) in listed.iter().enumerate() {
        let path = checkpoints.join(format!("{}.json", cp.checkpoint_id));
        let mut record: serde_json::Value =
            serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        record["takenAtMs"] = serde_json::json!(10 - index);
        fs::write(path, serde_json::to_vec(&record).unwrap()).unwrap();
    }
    let ids: Vec<String> = listed.iter().map(|one| one.checkpoint_id.clone()).collect();
    drop(first);
    drop(roots);

    let roots2: Mutex<HashMap<String, PathBuf>> = Mutex::new(HashMap::new());
    let second = Mutation::with_checkpoint_dir(Some(checkpoints.clone()));
    let (_grant2, root2) = grant_root(&roots2, &project);
    let after = second.list_checkpoints(&root2, None).expect("list again");
    assert_eq!(
        after
            .iter()
            .map(|one| one.checkpoint_id.clone())
            .collect::<Vec<_>>(),
        ids
    );
    second
        .rewind(&root2, &ids[1], None, |path| Ok(root2.join(path)))
        .expect("rewind later");
    assert_eq!(fs::read_to_string(project.join("a.ts")).unwrap(), "one\n");
    assert_eq!(
        fs::read_to_string(project.join("empty.txt")).unwrap(),
        "filled\n"
    );

    fs::remove_dir_all(&store).ok();
    fs::remove_dir_all(&project).ok();
}

#[test]
fn malformed_baseline_row_rejects_the_whole_record_and_does_not_partial_restore() {
    let store = temp_dir("store-malformed");
    let checkpoints = store.join("checkpoints");
    let project = temp_dir("malformed");
    fs::write(project.join("draft.txt"), "draft-before\n").unwrap();
    fs::write(project.join("a.ts"), "one\n").unwrap();

    let roots: Mutex<HashMap<String, PathBuf>> = Mutex::new(HashMap::new());
    let first = Mutation::with_checkpoint_dir(Some(checkpoints.clone()));
    let (_grant, root) = grant_root(&roots, &project);
    let draft = first
        .apply_patch(
            &root,
            &project.join("draft.txt"),
            "draft.txt",
            true,
            "draft-before\n",
            "draft-after\n",
            None,
            None,
        )
        .expect("draft");
    let other = first
        .apply_patch(
            &root,
            &project.join("a.ts"),
            "a.ts",
            true,
            "one\n",
            "two\n",
            None,
            None,
        )
        .expect("other");
    let corrupt_path = checkpoints.join(format!("{}.json", draft.checkpoint_id));
    let mut held: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(&corrupt_path).unwrap()).unwrap();
    held["before"] = serde_json::json!([
        ["draft.txt", {"invalid": "not text or null"}],
        ["kept.ts", "should-not-restore\n"]
    ]);
    fs::write(&corrupt_path, serde_json::to_string(&held).unwrap()).unwrap();
    drop(first);
    drop(roots);

    let roots2: Mutex<HashMap<String, PathBuf>> = Mutex::new(HashMap::new());
    let second = Mutation::with_checkpoint_dir(Some(checkpoints.clone()));
    let (_grant2, root2) = grant_root(&roots2, &project);
    let listed = second.list_checkpoints(&root2, None).expect("list");
    assert_eq!(
        listed
            .iter()
            .map(|one| one.checkpoint_id.as_str())
            .collect::<Vec<_>>(),
        vec![other.checkpoint_id.as_str()]
    );
    assert_eq!(
        second
            .preview_rewind(&root2, &draft.checkpoint_id, |path| Ok(root2.join(path)))
            .unwrap_err()
            .code(),
        "CHECKPOINT_NOT_FOUND"
    );
    assert_eq!(
        second
            .rewind(&root2, &draft.checkpoint_id, None, |path| Ok(
                root2.join(path)
            ))
            .unwrap_err()
            .code(),
        "CHECKPOINT_NOT_FOUND"
    );
    assert_eq!(
        fs::read_to_string(project.join("draft.txt")).unwrap(),
        "draft-after\n"
    );
    assert!(!project.join("kept.ts").exists());
    assert!(corrupt_path.exists());
    second
        .rewind(&root2, &other.checkpoint_id, None, |path| {
            Ok(root2.join(path))
        })
        .expect("valid still restores");
    assert_eq!(fs::read_to_string(project.join("a.ts")).unwrap(), "one\n");
    assert_eq!(
        fs::read_to_string(project.join("draft.txt")).unwrap(),
        "draft-after\n"
    );

    fs::remove_dir_all(&store).ok();
    fs::remove_dir_all(&project).ok();
}

#[test]
fn durable_binary_move_reloads_both_originals_and_requires_the_record_after_indexing() {
    let store = temp_dir("binary-store");
    let project = temp_dir("binary-project");
    let roots = Mutex::new(HashMap::new());
    let (_, root) = grant_root(&roots, &project);
    let src = project.join("from.bin");
    let dst = project.join("to.bin");
    let first = Mutation::with_checkpoint_dir(Some(store.clone()));
    fs::write(&src, [255, 0, 42]).unwrap();
    fs::write(&dst, [0, 128]).unwrap();
    let moved = first
        .change_path(&root, &src, "from.bin", Some((&dst, "to.bin")), None, None)
        .unwrap();
    drop(first);
    let second = Mutation::with_checkpoint_dir(Some(store.clone()));
    let id = &moved.checkpoint_id;
    let preview = second
        .preview_rewind(&root, id, |path| Ok(root.join(path)))
        .unwrap();
    second
        .rewind(&root, id, Some(&preview.fingerprint), |path| {
            Ok(root.join(path))
        })
        .unwrap();
    assert_eq!(fs::read(&src).unwrap(), [255, 0, 42]);
    assert_eq!(fs::read(&dst).unwrap(), [0, 128]);
    assert_eq!(second.list_checkpoints(&root, None).unwrap().len(), 1);
    let path = store.join(format!("{id}.json"));
    fs::rename(path, store.join("moved")).unwrap();
    assert_eq!(
        second
            .preview_rewind(&root, id, |path| Ok(root.join(path)))
            .unwrap_err()
            .code(),
        "CHECKPOINT_NOT_FOUND"
    );
    assert_eq!(
        second
            .rewind(&root, id, None, |path| Ok(root.join(path)))
            .unwrap_err()
            .code(),
        "CHECKPOINT_NOT_FOUND"
    );
    fs::remove_dir_all(store).unwrap();
    fs::remove_dir_all(project).unwrap();
}

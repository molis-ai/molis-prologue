//! Native rewind review: honest preview, session scope, full precheck, no partial writes.

use std::fs;
#[cfg(unix)]
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;

use prologue_host_tauri::testing::{Mutation, PreviewRewindOptions};

fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("prologue-review-{name}-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).expect("temp dir");
    dir
}

#[test]
fn full_contents_preview_distinguishes_empty_and_missing() {
    let dir = temp_dir("contents");
    fs::write(dir.join("empty.txt"), "").unwrap();
    fs::write(dir.join("a.ts"), "one\n").unwrap();
    let mutation = Mutation::new();
    mutation
        .apply_patch(
            &dir,
            &dir.join("empty.txt"),
            "empty.txt",
            true,
            "",
            "filled\n",
            Some("ses-a"),
            Some("run-a"),
        )
        .expect("fill empty");
    let listed = mutation.list_checkpoints(&dir, None).expect("list");
    let id = listed
        .iter()
        .find(|one| one.paths.iter().any(|path| path == "empty.txt"))
        .unwrap()
        .checkpoint_id
        .clone();
    let preview = mutation
        .preview_rewind_with(
            &dir,
            &id,
            PreviewRewindOptions {
                session_id: Some("ses-a".into()),
                include_contents: true,
                max_bytes: Some(8 * 1024 * 1024),
            },
            |path| Ok(dir.join(path)),
        )
        .expect("preview");
    assert_eq!(preview.session_id.as_deref(), Some("ses-a"));
    assert_eq!(preview.run_id.as_deref(), Some("run-a"));
    let file = &preview.files[0];
    let contents = file.contents.as_ref().expect("contents");
    assert!(contents.current.exists);
    assert_eq!(contents.current.text, "filled\n");
    assert!(contents.restored.exists);
    assert_eq!(contents.restored.text, "");

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn other_session_cannot_preview_or_rewind() {
    let dir = temp_dir("session");
    fs::write(dir.join("a.ts"), "one\n").unwrap();
    let mutation = Mutation::new();
    let receipt = mutation
        .apply_patch(
            &dir,
            &dir.join("a.ts"),
            "a.ts",
            true,
            "one\n",
            "two\n",
            Some("ses-a"),
            None,
        )
        .expect("apply");
    let preview_b = mutation.preview_rewind_with(
        &dir,
        &receipt.checkpoint_id,
        PreviewRewindOptions {
            session_id: Some("ses-b".into()),
            include_contents: false,
            max_bytes: None,
        },
        |path| Ok(dir.join(path)),
    );
    assert_eq!(preview_b.unwrap_err().code(), "CHECKPOINT_NOT_FOUND");
    let rewind_b =
        mutation.rewind_with(&dir, &receipt.checkpoint_id, None, Some("ses-b"), |path| {
            Ok(dir.join(path))
        });
    assert_eq!(rewind_b.unwrap_err().code(), "CHECKPOINT_NOT_FOUND");
    assert_eq!(fs::read_to_string(dir.join("a.ts")).unwrap(), "two\n");

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn directory_current_is_not_missing() {
    let dir = temp_dir("dir-current");
    fs::write(dir.join("a.ts"), "one\n").unwrap();
    let mutation = Mutation::new();
    let receipt = mutation
        .apply_patch(
            &dir,
            &dir.join("a.ts"),
            "a.ts",
            true,
            "one\n",
            "two\n",
            None,
            None,
        )
        .expect("apply");
    fs::remove_file(dir.join("a.ts")).unwrap();
    fs::create_dir(dir.join("a.ts")).unwrap();
    let preview = mutation.preview_rewind(&dir, &receipt.checkpoint_id, |path| Ok(dir.join(path)));
    assert_eq!(preview.unwrap_err().code(), "WORKSPACE_IS_DIRECTORY");

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn move_precheck_failure_does_not_restore_the_first_target() {
    let dir = temp_dir("move-precheck");
    fs::write(dir.join("a.ts"), "one\n").unwrap();
    let mutation = Mutation::new();
    let moved = dir.join("b.ts");
    mutation
        .change_path(
            &dir,
            &dir.join("a.ts"),
            "a.ts",
            Some((moved.as_path(), "b.ts")),
            None,
            None,
        )
        .expect("move");
    fs::remove_file(dir.join("b.ts")).unwrap();
    fs::create_dir(dir.join("b.ts")).unwrap();
    let id = mutation.list_checkpoints(&dir, None).expect("list")[0]
        .checkpoint_id
        .clone();
    let error = mutation
        .rewind(&dir, &id, None, |path| Ok(dir.join(path)))
        .unwrap_err();
    assert_eq!(error.code(), "WORKSPACE_IS_DIRECTORY");
    assert!(!dir.join("a.ts").exists());
    assert!(dir.join("b.ts").is_dir());

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn partial_write_failure_is_reconcile_required() {
    let dir = temp_dir("partial");
    fs::write(dir.join("a.ts"), "one\n").unwrap();
    fs::create_dir(dir.join("locked")).unwrap();
    let mutation = Mutation::new();
    let locked_file = dir.join("locked/x.ts");
    mutation
        .change_path(
            &dir,
            &dir.join("a.ts"),
            "a.ts",
            Some((locked_file.as_path(), "locked/x.ts")),
            None,
            None,
        )
        .expect("move");
    #[cfg(unix)]
    {
        let mut perms = fs::metadata(dir.join("locked")).unwrap().permissions();
        perms.set_mode(0o555);
        fs::set_permissions(dir.join("locked"), perms).unwrap();
    }
    #[cfg(windows)]
    let _write_lock =
        std::os::windows::fs::OpenOptionsExt::share_mode(std::fs::OpenOptions::new().read(true), 1)
            .open(&locked_file)
            .unwrap();
    let id = mutation.list_checkpoints(&dir, None).expect("list")[0]
        .checkpoint_id
        .clone();
    let error = mutation
        .rewind(&dir, &id, None, |path| Ok(dir.join(path)))
        .unwrap_err();
    assert_eq!(error.code(), "EFFECT_RECONCILE_REQUIRED");
    assert_eq!(fs::read_to_string(dir.join("a.ts")).unwrap(), "one\n");
    assert!(dir.join("locked/x.ts").exists());
    #[cfg(unix)]
    {
        let mut restore = fs::metadata(dir.join("locked")).unwrap().permissions();
        restore.set_mode(0o755);
        fs::set_permissions(dir.join("locked"), restore).unwrap();
    }
    #[cfg(windows)]
    drop(_write_lock);
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn include_contents_without_max_bytes_is_not_reviewable() {
    let dir = temp_dir("limit");
    fs::write(dir.join("a.ts"), "one\n").unwrap();
    let mutation = Mutation::new();
    let receipt = mutation
        .apply_patch(
            &dir,
            &dir.join("a.ts"),
            "a.ts",
            true,
            "one\n",
            "two\n",
            None,
            None,
        )
        .expect("apply");
    let error = mutation
        .preview_rewind_with(
            &dir,
            &receipt.checkpoint_id,
            PreviewRewindOptions {
                session_id: None,
                include_contents: true,
                max_bytes: None,
            },
            |path| Ok(dir.join(path)),
        )
        .unwrap_err();
    assert_eq!(error.code(), "WORKSPACE_READ_FAILED");
    assert_eq!(fs::read_to_string(dir.join("a.ts")).unwrap(), "two\n");

    fs::remove_dir_all(&dir).ok();
}

#[test]
fn binary_review_verifies_both_files_and_restores_exact_bytes() {
    let dir = temp_dir("bytes");
    let initial = [0, 255, 17];
    let path = dir.join("item.bin");
    fs::write(&path, initial).unwrap();
    let mutation = Mutation::new();
    let receipt = mutation
        .change_path(&dir, &path, "item.bin", None, None, None)
        .unwrap();
    let id = &receipt.checkpoint_id;
    let preview = mutation
        .preview_rewind(&dir, id, |path| Ok(dir.join(path)))
        .unwrap();
    let sides = preview.files[0].byte_lengths.as_ref().unwrap();
    assert_eq!(sides.current, None);
    assert_eq!(sides.restored, Some(3));
    assert!(preview.files[0].contents.is_none());
    fs::write(&path, []).unwrap();
    let err = mutation
        .rewind(&dir, id, Some(&preview.fingerprint), |path| {
            Ok(dir.join(path))
        })
        .unwrap_err();
    assert_eq!(err.code(), "CHECKPOINT_STALE");
    assert!(fs::read(&path).unwrap().is_empty());
    let fresh = mutation
        .preview_rewind(&dir, id, |path| Ok(dir.join(path)))
        .unwrap();
    assert_eq!(
        fresh.files[0].byte_lengths.as_ref().unwrap().current,
        Some(0)
    );
    mutation
        .rewind(
            &dir,
            id,
            Some(&fresh.fingerprint),
            |path| Ok(dir.join(path)),
        )
        .unwrap();
    assert_eq!(fs::read(&path).unwrap(), initial);
    fs::remove_dir_all(dir).unwrap();
}

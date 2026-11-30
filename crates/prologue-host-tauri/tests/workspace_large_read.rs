//! 整读仍然有 64 KiB 的上限；行窗和编辑可以明说要读到 2 MiB。按字节读不封顶（`HP-18`），
//! `node_modules/` 与 `.git/HEAD` 只读放开（`HP-17`）。

use std::collections::HashMap;
use std::fs;
use std::sync::Mutex;

use prologue_host_tauri::testing::{authorize, list, read_bytes, read_text, read_text_up_to};

#[test]
fn a_large_file_reads_only_when_a_larger_limit_is_asked_for() {
    let dir = std::env::temp_dir().join(format!("prologue-rs-large-read-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).expect("temp dir");
    fs::write(
        dir.join("big.css"),
        format!("{}\n.tail {{ color: red; }}\n", "x".repeat(80 * 1024)),
    )
    .expect("big file");
    let roots = Mutex::new(HashMap::new());
    let grant = authorize(dir.to_string_lossy().into_owned(), &roots).expect("authorize");

    assert!(
        read_text(grant.root_ref.clone(), "big.css".into(), &roots).is_err(),
        "a plain read keeps the cap"
    );
    let held = read_text_up_to(
        grant.root_ref.clone(),
        "big.css".into(),
        Some(2 * 1024 * 1024),
        &roots,
    )
    .expect("larger read");
    assert!(held.text.ends_with(".tail { color: red; }\n"));
    // Asking for less than the whole-read cap never lowers it; asking for more than 2 MiB is clamped.
    assert!(read_text_up_to(grant.root_ref.clone(), "big.css".into(), Some(1), &roots).is_err());
    fs::write(dir.join("huge.txt"), "y".repeat(3 * 1024 * 1024)).expect("huge file");
    assert!(read_text_up_to(grant.root_ref, "huge.txt".into(), Some(u64::MAX), &roots).is_err());
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn byte_reads_are_chunked_without_a_64_kib_cap_and_digest_the_whole_file() {
    use sha2::{Digest, Sha256};

    let dir = std::env::temp_dir().join(format!("prologue-rs-bytes-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).expect("temp dir");
    let big: Vec<u8> = (0..3 * 1024 * 1024 + 17)
        .map(|index| (index * 31) as u8)
        .collect();
    fs::write(dir.join("photo.png"), &big).expect("big file");
    let whole: String = Sha256::digest(&big)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    let roots = Mutex::new(HashMap::new());
    let grant = authorize(dir.to_string_lossy().into_owned(), &roots).expect("authorize");
    let mut joined = Vec::new();
    loop {
        let chunk = read_bytes(
            grant.root_ref.clone(),
            "photo.png".into(),
            joined.len() as u64,
            1024 * 1024,
            &roots,
        )
        .expect("chunk");
        assert_eq!(chunk.total_bytes, big.len() as u64);
        assert_eq!(chunk.digest, whole);
        joined.extend_from_slice(&chunk.bytes);
        if joined.len() as u64 >= chunk.total_bytes {
            break;
        }
    }
    assert_eq!(joined, big);
    let past = read_bytes(
        grant.root_ref,
        "photo.png".into(),
        big.len() as u64 + 5,
        10,
        &roots,
    )
    .expect("past the end");
    assert!(past.bytes.is_empty());
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn node_modules_and_git_head_are_readable_but_the_rest_of_git_is_not() {
    let dir = std::env::temp_dir().join(format!("prologue-rs-hp17-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(dir.join("node_modules/pkg")).expect("node_modules");
    fs::create_dir_all(dir.join(".git/objects/ab")).expect("git");
    fs::create_dir_all(dir.join("sub/.git")).expect("nested git");
    fs::write(dir.join("node_modules/pkg/index.d.ts"), "export {};\n").expect("d.ts");
    fs::write(dir.join(".git/HEAD"), "ref: refs/heads/main\n").expect("head");
    fs::write(dir.join(".git/config"), "[core]\n").expect("config");
    fs::write(dir.join(".git/objects/ab/cdef"), "blob").expect("object");
    std::os::unix::fs::symlink(dir.join(".git/config"), dir.join("sub/.git/HEAD")).expect("link");
    let roots = Mutex::new(HashMap::new());
    let grant = authorize(dir.to_string_lossy().into_owned(), &roots).expect("authorize");
    for path in ["node_modules/pkg/index.d.ts", ".git/HEAD"] {
        assert!(
            read_text(grant.root_ref.clone(), path.into(), &roots).is_ok(),
            "{path}"
        );
    }
    for path in [".git/config", ".git/objects/ab/cdef", "sub/.git/HEAD"] {
        let Err(error) = read_text(grant.root_ref.clone(), path.into(), &roots) else {
            panic!("{path} must be refused");
        };
        assert_eq!(error.code(), "ROOT_PATH_PROTECTED", "{path}");
    }
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn listing_is_not_capped_hides_nothing_and_is_sorted() {
    // `HP-24` / `HP-17`：原来只给前 256 条、还悄悄藏掉 `node_modules`。
    let dir = std::env::temp_dir().join(format!("prologue-rs-list-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(dir.join("node_modules")).expect("node_modules");
    for index in (0..300).rev() {
        fs::write(dir.join(format!("f-{index:03}.txt")), "").expect("file");
    }
    let roots = Mutex::new(HashMap::new());
    let grant = authorize(dir.to_string_lossy().into_owned(), &roots).expect("authorize");
    let listed: Vec<String> = list(grant.root_ref, ".".into(), &roots)
        .expect("list")
        .entries
        .into_iter()
        .map(|one| one.path)
        .collect();
    assert_eq!(listed.len(), 301);
    assert_eq!(listed[0], "f-000.txt");
    assert!(listed.contains(&"node_modules".to_string()));
    fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_file_appended_to_while_it_is_read_ends_at_the_size_measured_on_open() {
    use sha2::{Digest, Sha256};
    use std::io::Write;

    let dir = std::env::temp_dir().join(format!("prologue-rs-growing-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).expect("temp dir");
    let path = dir.join("growing.bin");
    fs::write(&path, vec![7u8; 16 * 1024 * 1024]).expect("file");
    let roots = std::sync::Arc::new(Mutex::new(HashMap::new()));
    let grant = authorize(dir.to_string_lossy().into_owned(), &roots).expect("authorize");
    let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let appender = {
        let (path, stop) = (path.clone(), std::sync::Arc::clone(&stop));
        std::thread::spawn(move || {
            let mut file = fs::OpenOptions::new()
                .append(true)
                .open(&path)
                .expect("append");
            let mut written = 0usize;
            // 有上限：测试不把盘写满。
            while !stop.load(std::sync::atomic::Ordering::SeqCst) && written < 256 * 1024 * 1024 {
                file.write_all(&[9u8; 256 * 1024]).expect("write");
                written += 256 * 1024;
            }
        })
    };
    let (sender, receiver) = std::sync::mpsc::channel();
    {
        let roots = std::sync::Arc::clone(&roots);
        std::thread::spawn(move || {
            let _ = sender.send(read_bytes(
                grant.root_ref,
                "growing.bin".into(),
                0,
                16,
                &roots,
            ));
        });
    }
    let read = receiver
        .recv_timeout(std::time::Duration::from_secs(30))
        .expect("the read must end")
        .expect("read");
    stop.store(true, std::sync::atomic::Ordering::SeqCst);
    appender.join().expect("appender");
    let on_disk = fs::read(&path).expect("read back");
    assert!(read.total_bytes >= 16 * 1024 * 1024);
    let prefix = &on_disk[..read.total_bytes as usize];
    let digest: String = Sha256::digest(prefix)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    assert_eq!(read.digest, digest);
    fs::remove_dir_all(&dir).ok();
}

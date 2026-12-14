//! File length and display limits are independent from chunked I/O.

use std::collections::HashMap;
use std::fs;
use std::sync::Mutex;

use prologue_host_tauri::testing::{
    LineOrigin, TextRange, TextWindow, authorize, list, read_bytes, read_text, read_text_selection,
    read_text_up_to,
};

#[test]
fn only_an_explicit_maximum_rejects_a_large_file() {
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
        read_text(grant.root_ref.clone(), "big.css".into(), &roots)
            .expect("whole")
            .text
            .ends_with(".tail { color: red; }\n"),
        "a plain read includes the end"
    );
    let held = read_text_up_to(
        grant.root_ref.clone(),
        "big.css".into(),
        Some(2 * 1024 * 1024),
        &roots,
    )
    .expect("larger read");
    assert!(held.text.ends_with(".tail { color: red; }\n"));
    assert!(read_text_up_to(grant.root_ref.clone(), "big.css".into(), Some(1), &roots).is_err());
    fs::write(dir.join("huge.txt"), "y".repeat(3 * 1024 * 1024)).expect("huge file");
    let full = read_text_up_to(grant.root_ref, "huge.txt".into(), Some(u64::MAX), &roots)
        .expect("no hard cap");
    assert_eq!(full.text.len(), 3 * 1024 * 1024);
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
    #[cfg(unix)]
    use std::os::unix::fs::symlink as symlink_file;
    #[cfg(windows)]
    use std::os::windows::fs::symlink_file;
    symlink_file(dir.join(".git/config"), dir.join("sub/.git/HEAD")).expect("link");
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

#[test]
fn text_media_types_reach_workspace_byte_reads() {
    let dir = std::env::temp_dir().join(format!("prologue-media-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).unwrap();
    let roots = Mutex::new(HashMap::new());
    let grant = authorize(dir.to_string_lossy().into_owned(), &roots).unwrap();
    for (path, expected) in [
        ("a.MD", Some("text/markdown")),
        ("a.markdown", Some("text/markdown")),
        ("a.JsOn", Some("application/json")),
        ("file.TXT", Some("text/plain")),
        ("README", None),
        ("file.constructor", None),
    ] {
        fs::write(dir.join(path), "{}").unwrap();
        let actual = read_bytes(grant.root_ref.clone(), path.into(), 0, 1024, &roots).unwrap();
        assert_eq!(actual.media_type.as_deref(), expected, "{path}");
    }
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn line_selection_validates_and_hashes_the_same_large_file() {
    use sha2::{Digest, Sha256};
    let dir = std::env::temp_dir().join(format!("prologue-rs-windows-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&dir).unwrap();
    let roots = Mutex::new(HashMap::new());
    let root = authorize(dir.to_string_lossy().into_owned(), &roots)
        .unwrap()
        .root_ref;
    let filename = dir.join("large.md");
    let first = format!("{}📎", "x".repeat(1024 * 1024 - 1));
    let middle: Vec<_> = (0..3100)
        .map(|n| format!("{n}.{}\r", "文".repeat(160)))
        .collect();
    let file = format!("{first}\n{}\nlast 🎵\n", middle.join("\n"));
    fs::write(&filename, &file).unwrap();
    let digest = format!("{:x}", Sha256::digest(file.as_bytes()));
    let window = |from, skip, take| {
        read_text_selection(
            root.clone(),
            "large.md".into(),
            None,
            Some(TextWindow { from, skip, take }),
            None,
            &roots,
        )
    };
    let preview = |limit| {
        read_text_selection(
            root.clone(),
            "large.md".into(),
            None,
            None,
            Some(limit),
            &roots,
        )
    };
    let last = window(LineOrigin::Tail, 0, 1).unwrap();
    assert_eq!(last.text, "last 🎵");
    assert_eq!(
        last.range,
        Some(TextRange {
            first_line: 3102,
            last_line: 3102,
            partial_first_line: None,
            total_lines: 3102,
            truncated: true
        })
    );
    assert_eq!(last.digest, digest);
    let top = window(LineOrigin::Head, 1, 3000).unwrap();
    assert_eq!(top.text, middle[..3000].join("\n"));
    assert_eq!(top.digest, digest);
    let tail = window(LineOrigin::Tail, 1, 3000).unwrap();
    assert_eq!(tail.text, middle[100..].join("\n"));
    assert_eq!(tail.digest, digest);
    assert_eq!(window(LineOrigin::Head, 0, 1).unwrap().text, first);
    let cut = preview(1024 * 1024).unwrap();
    assert_eq!(cut.text, "x".repeat(1024 * 1024 - 1));
    assert_eq!(cut.range.unwrap().partial_first_line, Some(true));
    assert_eq!(cut.digest, digest);
    let head = preview(first.len() as u64 + 8).unwrap();
    assert_eq!(head.text, first);
    assert_eq!(head.range.unwrap().total_lines, 3102);
    assert_eq!(
        read_text(root.clone(), "large.md".into(), &roots)
            .unwrap()
            .text,
        file
    );
    fs::write(&filename, b"ok\nmore\n\xed\xa0").unwrap();
    let Err(error) = window(LineOrigin::Head, 0, 1) else {
        panic!("accepted invalid trailing bytes");
    };
    assert_eq!(error.code(), "WORKSPACE_NOT_TEXT");
    fs::write(&filename, b"\nnext\n\n").unwrap();
    assert_eq!(window(LineOrigin::Tail, 0, 2).unwrap().text, "next\n");
    assert_eq!(window(LineOrigin::Tail, 4, 2).unwrap().text, "");
    fs::write(&filename, b"").unwrap();
    assert_eq!(
        window(LineOrigin::Head, 0, 2)
            .unwrap()
            .range
            .unwrap()
            .total_lines,
        0
    );
    fs::remove_dir_all(&dir).ok();
}

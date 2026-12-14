//! 检索通过同一份目录和单文件口，包括深处、长文件以及同名普通文件。

use std::collections::HashMap;
use std::fs;
use std::sync::Mutex;

use prologue_host_tauri::testing::{authorize, list, read_text};

#[test]
fn listing_and_text_support_the_same_search_paths_as_the_sdk() {
    let dir = std::env::temp_dir().join(format!("prologue-rs-search-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(dir.join("src")).expect("temp dir");
    fs::write(
        dir.join("src/streaks.ts"),
        "export function currentStreak() {\n  return 0;\n}\n",
    )
    .expect("file");
    fs::write(dir.join("src/other.ts"), "return 0;\n").expect("file");
    let roots = Mutex::new(HashMap::new());
    let grant = authorize(dir.to_string_lossy().into_owned(), &roots).expect("authorize");

    let read = |name: &str| read_text(grant.root_ref.clone(), name.into(), &roots);
    let one = read("src/streaks.ts").expect("explicit file");
    assert_eq!(one.path, "src/streaks.ts");
    assert_eq!(one.text.lines().nth(1), Some("  return 0;"));
    assert!(read("src/gone.ts").is_err());
    let src = list(grant.root_ref.clone(), "src".into(), &roots).expect("list");
    let files = src.entries.iter().map(|entry| read(&entry.path).unwrap());
    assert_eq!(
        files.filter(|file| file.text.contains("return 0")).count(),
        2
    );
    fs::create_dir(dir.join("dist")).unwrap();
    let css = format!(
        "{}\n.coding-tool-state {{ color: red; }}\n",
        "x".repeat(3 * 1024 * 1024)
    );
    fs::write(dir.join("dist/large.css"), &css).unwrap();
    fs::write(dir.join("target"), "a source file").unwrap();
    let tree = list(grant.root_ref.clone(), ".".into(), &roots).expect("root");
    assert!(
        tree.entries
            .iter()
            .any(|e| e.path == "dist" && e.kind == "dir")
    );
    assert!(
        tree.entries
            .iter()
            .any(|e| e.path == "target" && e.kind == "file")
    );
    assert_eq!(read("dist/large.css").unwrap().text, css);
    assert_eq!(read("target").unwrap().text, "a source file");
    fs::remove_dir_all(&dir).ok();
}

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use prologue_host_contract::{ExactRef, HostError};
use serde::Serialize;
use uuid::Uuid;

const MAX_LIST: usize = 256;
const MAX_SEARCH: usize = 50;
const MAX_WALK: usize = 1024;
const MAX_READ: usize = 64 * 1024;
const EXCERPT: usize = 200;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceGrant {
    #[serde(rename = "ref")]
    pub root_ref: ExactRef,
    pub display_name: String,
}

#[derive(Serialize)]
pub struct WorkspaceEntry {
    pub path: String,
    pub kind: String,
}

#[derive(Serialize)]
pub struct WorkspaceList {
    pub entries: Vec<WorkspaceEntry>,
}

#[derive(Serialize)]
pub struct WorkspaceMatch {
    pub path: String,
    pub line: u32,
    pub text: String,
}

#[derive(Serialize)]
pub struct WorkspaceSearch {
    pub matches: Vec<WorkspaceMatch>,
}

#[derive(Serialize)]
pub struct WorkspaceFile {
    pub path: String,
    pub text: String,
}

pub fn authorize(path: String, roots: &Mutex<HashMap<String, PathBuf>>) -> Result<WorkspaceGrant, HostError> {
    if path.trim().is_empty() {
        return Err(HostError::new("RUNTIME_OPTIONS_INVALID", "path is required."));
    }
    let canonical = fs::canonicalize(path.trim()).map_err(|_| {
        HostError::new("ROOT_NOT_FOUND", "The folder does not exist.")
    })?;
    if !canonical.is_dir() {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "path must be a directory.",
        ));
    }
    let id = format!("root-{}", Uuid::new_v4());
    let mut map = roots
        .lock()
        .map_err(|_| HostError::new("WORKSPACE_READ_FAILED", "Host state is poisoned."))?;
    map.insert(id.clone(), canonical.clone());
    Ok(WorkspaceGrant {
        root_ref: ExactRef {
            kind: "authorized-root".to_string(),
            id,
            revision: 1,
        },
        display_name: safe_name(&canonical),
    })
}

pub fn list(
    root_ref: ExactRef,
    path: String,
    roots: &Mutex<HashMap<String, PathBuf>>,
) -> Result<WorkspaceList, HostError> {
    let root = root_path(&root_ref, roots)?;
    let target = resolve_path(&root, &path)?;
    let read = fs::read_dir(&target)
        .map_err(|_| HostError::new("ROOT_NOT_FOUND", "Directory was not found."))?;
    let mut entries = Vec::new();
    for item in read {
        if entries.len() >= MAX_LIST {
            break;
        }
        let item = match item {
            Ok(value) => value,
            Err(_) => continue,
        };
        let name = item.file_name();
        let name = name.to_string_lossy();
        if skipped(&name) {
            continue;
        }
        let kind = match item.file_type() {
            Ok(kind) if kind.is_dir() => "dir",
            Ok(_) => "file",
            Err(_) => continue,
        };
        let rel = posix_rel(&root, &item.path());
        entries.push(WorkspaceEntry {
            path: rel,
            kind: kind.to_string(),
        });
    }
    Ok(WorkspaceList { entries })
}

pub fn search(
    root_ref: ExactRef,
    query: String,
    path: String,
    roots: &Mutex<HashMap<String, PathBuf>>,
) -> Result<WorkspaceSearch, HostError> {
    if query.is_empty() {
        return Err(HostError::new("RUNTIME_OPTIONS_INVALID", "query is required."));
    }
    let root = root_path(&root_ref, roots)?;
    let start = resolve_path(&root, &path)?;
    let mut matches = Vec::new();
    walk(&root, &start, 0, &mut |file| {
        if matches.len() >= MAX_SEARCH {
            return false;
        }
        let bytes = match fs::read(file) {
            Ok(value) => value,
            Err(_) => return true,
        };
        if bytes.contains(&0) || bytes.len() > MAX_READ {
            return true;
        }
        let text = String::from_utf8_lossy(&bytes);
        let rel = posix_rel(&root, file);
        for (index, line) in text.lines().enumerate() {
            if !line.contains(&query) {
                continue;
            }
            let excerpt = if line.chars().count() > EXCERPT {
                format!("{}…", line.chars().take(EXCERPT).collect::<String>())
            } else {
                line.to_string()
            };
            matches.push(WorkspaceMatch {
                path: rel.clone(),
                line: (index + 1) as u32,
                text: excerpt,
            });
            if matches.len() >= MAX_SEARCH {
                return false;
            }
        }
        true
    });
    Ok(WorkspaceSearch { matches })
}

pub fn read_text(
    root_ref: ExactRef,
    path: String,
    roots: &Mutex<HashMap<String, PathBuf>>,
) -> Result<WorkspaceFile, HostError> {
    let root = root_path(&root_ref, roots)?;
    let target = resolve_path(&root, &path)?;
    if target.is_dir() {
        return Err(HostError::new("WORKSPACE_READ_FAILED", "Path is a directory."));
    }
    let bytes = fs::read(&target)
        .map_err(|_| HostError::new("ROOT_NOT_FOUND", "File was not found."))?;
    if bytes.contains(&0) {
        return Err(HostError::new(
            "WORKSPACE_READ_FAILED",
            "Binary files are not supported.",
        ));
    }
    if bytes.len() > MAX_READ {
        return Err(HostError::new(
            "WORKSPACE_READ_FAILED",
            "File is larger than 64KB.",
        ));
    }
    let text = String::from_utf8(bytes)
        .map_err(|_| HostError::new("WORKSPACE_READ_FAILED", "File is not UTF-8."))?;
    Ok(WorkspaceFile {
        path: posix_rel(&root, &target),
        text,
    })
}

fn root_path(
    root_ref: &ExactRef,
    roots: &Mutex<HashMap<String, PathBuf>>,
) -> Result<PathBuf, HostError> {
    if root_ref.kind != "authorized-root" {
        return Err(HostError::new("RUNTIME_OPTIONS_INVALID", "rootRef is invalid."));
    }
    let map = roots
        .lock()
        .map_err(|_| HostError::new("WORKSPACE_READ_FAILED", "Host state is poisoned."))?;
    map.get(&root_ref.id)
        .cloned()
        .ok_or_else(|| HostError::new("ROOT_NOT_FOUND", "Authorized root is not available."))
}

fn resolve_path(root: &Path, relative: &str) -> Result<PathBuf, HostError> {
    let normalized = normalize_relative(relative)?;
    let joined = if normalized == "." {
        root.to_path_buf()
    } else {
        root.join(normalized)
    };
    match fs::canonicalize(&joined) {
        Ok(canonical) => {
            if !inside(root, &canonical) {
                return Err(HostError::new(
                    "ROOT_PATH_DENIED",
                    "Path is outside the authorized root.",
                ));
            }
            Ok(canonical)
        }
        Err(_) => {
            if let Some(parent) = joined.parent() {
                if let Ok(parent_canon) = fs::canonicalize(parent) {
                    if !inside(root, &parent_canon) {
                        return Err(HostError::new(
                            "ROOT_PATH_DENIED",
                            "Path is outside the authorized root.",
                        ));
                    }
                }
            }
            Err(HostError::new("ROOT_NOT_FOUND", "Path was not found."))
        }
    }
}

fn normalize_relative(relative: &str) -> Result<String, HostError> {
    let raw = relative.trim();
    let raw = if raw.is_empty() { "." } else { raw };
    if raw.starts_with('/') || raw.starts_with('\\') || (raw.len() >= 2 && raw.as_bytes()[1] == b':')
    {
        return Err(HostError::new(
            "ROOT_PATH_DENIED",
            "Path is outside the authorized root.",
        ));
    }
    let mut parts = Vec::new();
    let normalized = raw.replace('\\', "/");
    for segment in normalized.split('/') {
        if segment.is_empty() || segment == "." {
            continue;
        }
        if segment == ".." || segment == ".git" || segment == "node_modules" {
            return Err(HostError::new(
                "ROOT_PATH_DENIED",
                "Path is outside the authorized root.",
            ));
        }
        parts.push(segment);
    }
    if parts.is_empty() {
        Ok(".".to_string())
    } else {
        Ok(parts.join("/"))
    }
}

fn inside(root: &Path, target: &Path) -> bool {
    target == root || target.starts_with(root)
}

fn posix_rel(root: &Path, full: &Path) -> String {
    full.strip_prefix(root)
        .map(|value| value.to_string_lossy().replace('\\', "/"))
        .unwrap_or_else(|_| full.to_string_lossy().into_owned())
}

fn skipped(name: &str) -> bool {
    matches!(name, ".git" | "node_modules" | "dist" | "target")
}

fn safe_name(path: &Path) -> String {
    path.file_name()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty() && !value.contains('/') && !value.contains('\\'))
        .unwrap_or("project")
        .to_string()
}

fn walk(root: &Path, dir: &Path, mut seen: usize, visit: &mut dyn FnMut(&Path) -> bool) -> usize {
    if seen >= MAX_WALK {
        return seen;
    }
    let read = match fs::read_dir(dir) {
        Ok(value) => value,
        Err(_) => return seen,
    };
    for item in read {
        if seen >= MAX_WALK {
            return seen;
        }
        let item = match item {
            Ok(value) => value,
            Err(_) => continue,
        };
        let name = item.file_name();
        let name = name.to_string_lossy();
        if skipped(&name) {
            continue;
        }
        let path = item.path();
        let meta = match item.file_type() {
            Ok(value) => value,
            Err(_) => continue,
        };
        if meta.is_dir() {
            if let Ok(canonical) = fs::canonicalize(&path) {
                if inside(root, &canonical) {
                    seen = walk(root, &canonical, seen, visit);
                }
            }
            continue;
        }
        if !meta.is_file() {
            continue;
        }
        seen += 1;
        if !visit(&path) {
            return seen;
        }
    }
    seen
}

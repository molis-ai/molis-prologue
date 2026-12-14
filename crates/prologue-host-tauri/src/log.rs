//! Physical lines. File locks also order writers in different app processes.
use crate::{HostError, storage::io_error};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Seek, SeekFrom, Write},
    path::Path,
};

fn invalid() -> HostError {
    HostError::new("STORAGE_KEY_INVALID", "Invalid log name or position.")
}
fn open(root: &Path, name: &str, write: bool) -> Result<File, HostError> {
    if !name
        .as_bytes()
        .first()
        .is_some_and(u8::is_ascii_alphanumeric)
        || !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._~-".contains(&b))
        || !crate::workspace::windows_file_segment(&format!("{name}.log"))
    {
        return Err(invalid());
    }
    fs::create_dir_all(root).map_err(io_error)?;
    let path = root.join(format!("{name}.log"));
    if path.is_symlink() || root.is_symlink() {
        return Err(invalid());
    }
    let file = OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(path)
        .map_err(io_error)?;
    if write {
        file.lock()
    } else {
        file.lock_shared()
    }
    .map_err(io_error)?;
    Ok(file)
}
pub fn end(root: &Path, name: &str) -> Result<u64, HostError> {
    last_record(&mut open(root, name, false)?).map_err(io_error)
}
fn last_record(file: &mut File) -> std::io::Result<u64> {
    let mut end = file.metadata()?.len();
    let mut block = [0; 8192];
    while end > 0 {
        let start = end.saturating_sub(block.len() as u64);
        let bytes = &mut block[..(end - start) as usize];
        file.seek(SeekFrom::Start(start))?;
        file.read_exact(bytes)?;
        if let Some(n) = bytes.iter().rposition(|&b| b == b'\n') {
            return Ok(start + n as u64 + 1);
        }
        end = start;
    }
    Ok(0)
}
pub fn append(
    root: &Path,
    name: &str,
    body: String,
    limit: Option<u64>,
) -> Result<Value, HostError> {
    let bytes = STANDARD.decode(body).map_err(|_| invalid())?;
    if limit.is_some_and(|n| bytes.len() as u64 > n) {
        return Err(HostError::new(
            "STORAGE_QUOTA_EXCEEDED",
            "The log record exceeds the requested quota.",
        ));
    }
    let mut file = open(root, name, true)?;
    let at = last_record(&mut file).map_err(io_error)?;
    file.set_len(at).map_err(io_error)?;
    file.seek(SeekFrom::Start(at)).map_err(io_error)?;
    if let Err(e) = file
        .write_all(&bytes)
        .and_then(|_| file.write_all(b"\n"))
        .and_then(|_| file.sync_all())
    {
        file.set_len(at)
            .and_then(|_| file.sync_all())
            .map_err(|_| {
                HostError::new("STORAGE_RECONCILE_REQUIRED", "Log append outcome unknown.")
            })?;
        return Err(io_error(e));
    }
    Ok(json!({"at":at,"end":at+bytes.len() as u64+1}))
}
pub fn read(root: &Path, name: &str, at: u64, max_bytes: u64) -> Result<Value, HostError> {
    let mut file = open(root, name, false)?;
    let len = file.metadata().map_err(io_error)?.len();
    let remaining = len.checked_sub(at).ok_or_else(invalid)?;
    let take = remaining.min(max_bytes);
    file.seek(SeekFrom::Start(at)).map_err(io_error)?;
    let mut bytes = Vec::new();
    file.take(take).read_to_end(&mut bytes).map_err(io_error)?;
    let complete = bytes.iter().rposition(|&b| b == b'\n').map_or(0, |n| n + 1);
    Ok(
        json!({"bytes":STANDARD.encode(&bytes[..complete]),"next":at+complete as u64,"partialTail":complete<bytes.len(),"more":take<remaining}),
    )
}

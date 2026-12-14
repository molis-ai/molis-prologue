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
fn validate_name(name: &str) -> Result<(), HostError> {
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
    Ok(())
}

fn open(root: &Path, name: &str, write: bool) -> Result<Option<File>, HostError> {
    validate_name(name)?;
    if root.is_symlink() {
        return Err(invalid());
    }
    if write {
        fs::create_dir_all(root).map_err(io_error)?;
    } else if !root.exists() {
        return Ok(None);
    }
    let path = root.join(format!("{name}.log"));
    if path.is_symlink() {
        return Err(invalid());
    }
    let mut opts = OpenOptions::new();
    opts.read(true);
    if write {
        opts.write(true).create(true).truncate(false);
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.custom_flags(libc::O_NOFOLLOW);
    }
    let file = match opts.open(&path) {
        Ok(file) => file,
        Err(err) if !write && err.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        #[cfg(unix)]
        Err(err) if err.raw_os_error() == Some(libc::ELOOP) => return Err(invalid()),
        Err(err) => return Err(io_error(err)),
    };
    if write {
        file.lock()
    } else {
        file.lock_shared()
    }
    .map_err(io_error)?;
    Ok(Some(file))
}
pub fn end(root: &Path, name: &str) -> Result<u64, HostError> {
    let Some(mut file) = open(root, name, false)? else {
        return Ok(0);
    };
    last_record(&mut file).map_err(io_error)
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
    let mut file = open(root, name, true)?.ok_or_else(invalid)?;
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
    let Some(mut file) = open(root, name, false)? else {
        if at != 0 {
            return Err(invalid());
        }
        return Ok(json!({"bytes":"","next":0,"partialTail":false,"more":false}));
    };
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn read_only_open_and_read_do_not_create_missing_log_files() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path().join("logs");
        assert_eq!(end(&dir, "audit").unwrap(), 0);
        let slice = read(&dir, "audit", 0, 1024).unwrap();
        assert_eq!(slice["bytes"], "");
        assert_eq!(slice["next"], 0);
        assert!(!dir.exists());
        assert_eq!(
            read(&dir, "audit", 1, 1024).unwrap_err().code(),
            "STORAGE_KEY_INVALID"
        );
    }

    #[cfg(unix)]
    #[test]
    fn symlinked_log_file_is_rejected() {
        let temp = tempfile::tempdir().unwrap();
        let target = temp.path().join("outside.txt");
        fs::write(&target, "hello\n").unwrap();
        let dir = temp.path().join("logs");
        fs::create_dir_all(&dir).unwrap();
        std::os::unix::fs::symlink(&target, dir.join("audit.log")).unwrap();
        assert_eq!(
            append(&dir, "audit", STANDARD.encode(b"line"), None)
                .unwrap_err()
                .code(),
            "STORAGE_KEY_INVALID"
        );
        assert_eq!(
            end(&dir, "audit").unwrap_err().code(),
            "STORAGE_KEY_INVALID"
        );
    }
}

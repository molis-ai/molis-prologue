//! 跨进程租约。语义对齐 JS 侧 Node Host：独占、到期由墙钟说了算、
//! 被占是 `LEASE_HELD`、自己的租约没了是 `LEASE_LOST`。
//!
//! **只有 Host 记租约。** 资源名是不透明标识，不当路径解析。锁在稳定
//! 的 guard inode 上（`flock`），从不删掉再建——删锁文件会让两个进程
//! 各锁各的 inode，独占就假了。

use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use prologue_host_contract::HostError;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

const MAX_RESOURCE_BYTES: usize = 1024;
const MAX_STEM_BYTES: usize = 240;
const MAX_LEASE_ID_BYTES: usize = 128;
const MIN_TTL_MS: f64 = 1.0;
const MAX_TTL_MS: f64 = 86_400_000.0;

/// 交给 JS 的租约回执。**没有磁盘路径。**
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Lease {
    pub id: String,
    pub resource: String,
    pub holder: String,
    pub expires_at_ms: u64,
}

/// 列表里的一条。崩溃留下的也在，带没过期。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LeaseRecord {
    pub id: String,
    pub resource: String,
    pub holder: String,
    pub expires_at_ms: u64,
    pub expired: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OnDisk {
    resource: String,
    holder: String,
    lease_id: String,
    expires_at_ms: u64,
}

/// App 私有数据目录里的租约仓库。持有者、id、到期时刻都由这一侧生成。
pub struct LeaseStore {
    root: PathBuf,
    holder: String,
}

impl LeaseStore {
    pub fn open(root: PathBuf) -> Result<Self, HostError> {
        fs::create_dir_all(&root).map_err(|_| unavailable())?;
        Ok(Self {
            root,
            holder: format!("pid-{}-{}", std::process::id(), Uuid::new_v4()),
        })
    }

    pub fn acquire(&self, resource: &str, ttl_ms: f64) -> Result<Lease, HostError> {
        #[cfg(not(unix))]
        {
            let _ = (resource, ttl_ms);
            return Err(platform());
        }
        let stem = encode_stem(resource)?;
        let ttl = parse_ttl(ttl_ms)?;
        let record_path = self.record_path(&stem)?;
        let _guard = FileLock::exclusive(&self.guard_path(&stem)?)?;
        let now = wall_ms()?;
        let existing = read_record(&record_path)?;
        match existing {
            Some(held) if held.resource != resource => {
                // 文件名对上了但正文对不上：不当空闲，也不当被占。
                Err(unavailable())
            }
            Some(held) if held.expires_at_ms > now => Err(held_error(resource, &held.holder)),
            existing => {
                let lease = OnDisk {
                    resource: resource.to_string(),
                    holder: self.holder.clone(),
                    lease_id: format!("lease-{}", Uuid::new_v4()),
                    expires_at_ms: now.saturating_add(ttl),
                };
                write_record(&record_path, &lease, existing.is_none())?;
                Ok(to_lease(&lease))
            }
        }
    }

    pub fn renew(&self, lease_id: &str, ttl_ms: f64) -> Result<Lease, HostError> {
        #[cfg(not(unix))]
        {
            let _ = (lease_id, ttl_ms);
            return Err(platform());
        }
        parse_lease_id(lease_id)?;
        let ttl = parse_ttl(ttl_ms)?;
        let resource = self
            .find_resource(lease_id)?
            .ok_or_else(lost)?;
        let stem = encode_stem(&resource)?;
        let record_path = self.record_path(&stem)?;
        let _guard = FileLock::exclusive(&self.guard_path(&stem)?)?;
        let now = wall_ms()?;
        let held = match read_record(&record_path)? {
            Some(held) => held,
            None => return Err(lost()),
        };
        if held.lease_id != lease_id || held.holder != self.holder {
            return Err(lost());
        }
        if held.expires_at_ms <= now {
            return Err(lost());
        }
        let next = OnDisk {
            expires_at_ms: now.saturating_add(ttl),
            ..held
        };
        write_record(&record_path, &next, false)?;
        Ok(to_lease(&next))
    }

    pub fn release(&self, lease_id: &str) -> Result<(), HostError> {
        #[cfg(not(unix))]
        {
            let _ = lease_id;
            return Err(platform());
        }
        parse_lease_id(lease_id)?;
        let Some(resource) = self.find_resource(lease_id)? else {
            // 已经放开的再放一次不是错误。
            return Ok(());
        };
        let stem = encode_stem(&resource)?;
        let record_path = self.record_path(&stem)?;
        let _guard = FileLock::exclusive(&self.guard_path(&stem)?)?;
        match read_record(&record_path)? {
            Some(held) if held.lease_id == lease_id && held.holder == self.holder => {
                fs::remove_file(&record_path).map_err(|_| unavailable())?;
            }
            _ => {}
        }
        Ok(())
    }

    pub fn list(&self) -> Result<Vec<LeaseRecord>, HostError> {
        #[cfg(not(unix))]
        {
            return Err(platform());
        }
        let now = wall_ms()?;
        let entries = fs::read_dir(&self.root).map_err(|_| unavailable())?;
        let mut out = Vec::new();
        for entry in entries {
            let entry = entry.map_err(|_| unavailable())?;
            let path = entry.path();
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if !name.ends_with(".lease") {
                continue;
            }
            let file_type = entry.file_type().map_err(|_| unavailable())?;
            if !file_type.is_file() {
                return Err(unavailable());
            }
            let Some(held) = read_record(&path)? else {
                return Err(unavailable());
            };
            out.push(LeaseRecord {
                id: held.lease_id,
                resource: held.resource,
                holder: held.holder,
                expires_at_ms: held.expires_at_ms,
                expired: held.expires_at_ms <= now,
            });
        }
        Ok(out)
    }

    fn record_path(&self, stem: &str) -> Result<PathBuf, HostError> {
        inside(&self.root, self.root.join(format!("{stem}.lease")))
    }

    fn guard_path(&self, stem: &str) -> Result<PathBuf, HostError> {
        inside(&self.root, self.root.join(format!("{stem}.guard")))
    }

    fn find_resource(&self, lease_id: &str) -> Result<Option<String>, HostError> {
        let entries = fs::read_dir(&self.root).map_err(|_| unavailable())?;
        for entry in entries {
            let entry = entry.map_err(|_| unavailable())?;
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if !name.ends_with(".lease") {
                continue;
            }
            let Some(held) = read_record(&entry.path())? else {
                return Err(unavailable());
            };
            if held.lease_id == lease_id {
                return Ok(Some(held.resource));
            }
        }
        Ok(None)
    }
}

fn to_lease(held: &OnDisk) -> Lease {
    Lease {
        id: held.lease_id.clone(),
        resource: held.resource.clone(),
        holder: held.holder.clone(),
        expires_at_ms: held.expires_at_ms,
    }
}

fn encode_stem(resource: &str) -> Result<String, HostError> {
    if resource.is_empty() || resource.len() > MAX_RESOURCE_BYTES || resource.contains('\0') {
        return Err(invalid_resource());
    }
    // 小写 ASCII 原样留下，其余每个 UTF-8 字节都是 `~` + 两位小写十六进制。
    // 输出只有一种大小写，macOS 大小写不敏感的卷上也分得开；定长转义
    // 不会让 `:a` 和 U+03AA 撞成同一个文件名。
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::new();
    for byte in resource.as_bytes() {
        if (b'a'..=b'z').contains(byte) {
            out.push(char::from(*byte));
        } else {
            out.push('~');
            out.push(char::from(HEX[(*byte >> 4) as usize]));
            out.push(char::from(HEX[(*byte & 0x0f) as usize]));
        }
        if out.len() > MAX_STEM_BYTES {
            return Err(invalid_resource());
        }
    }
    if out.is_empty() {
        return Err(invalid_resource());
    }
    Ok(out)
}

fn parse_ttl(ttl_ms: f64) -> Result<u64, HostError> {
    if !ttl_ms.is_finite() || ttl_ms < MIN_TTL_MS || ttl_ms > MAX_TTL_MS {
        return Err(HostError::new("RUNTIME_OPTIONS_INVALID", "Lease ttlMs is invalid."));
    }
    Ok(ttl_ms.floor() as u64)
}

fn parse_lease_id(lease_id: &str) -> Result<(), HostError> {
    if lease_id.is_empty() || lease_id.len() > MAX_LEASE_ID_BYTES || lease_id.contains('\0') {
        return Err(HostError::new("RUNTIME_OPTIONS_INVALID", "Lease id is invalid."));
    }
    Ok(())
}

fn wall_ms() -> Result<u64, HostError> {
    let ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| HostError::new("STORAGE_UNAVAILABLE", "Host clock is unavailable."))?
        .as_millis();
    if ms > u64::MAX as u128 {
        return Err(HostError::new("STORAGE_UNAVAILABLE", "Host clock is unavailable."));
    }
    Ok(ms as u64)
}

fn inside(root: &Path, path: PathBuf) -> Result<PathBuf, HostError> {
    if path.parent() != Some(root) {
        return Err(unavailable());
    }
    Ok(path)
}

fn read_record(path: &Path) -> Result<Option<OnDisk>, HostError> {
    match open_lease_file(path) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err(unavailable()),
        Ok(mut file) => {
            let mut bytes = Vec::new();
            file.read_to_end(&mut bytes).map_err(|_| unavailable())?;
            if bytes.is_empty() {
                return Err(unavailable());
            }
            let held: OnDisk = serde_json::from_slice(&bytes).map_err(|_| unavailable())?;
            if held.resource.is_empty() || held.holder.is_empty() || held.lease_id.is_empty() {
                return Err(unavailable());
            }
            Ok(Some(held))
        }
    }
}

fn write_record(path: &Path, held: &OnDisk, create_new: bool) -> Result<(), HostError> {
    let bytes = serde_json::to_vec(held).map_err(|_| unavailable())?;
    if create_new {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(path)
            .map_err(|_| unavailable())?;
        file.write_all(&bytes).map_err(|_| unavailable())?;
        return Ok(());
    }
    let tmp = path.with_extension("lease.tmp");
    let write_tmp = (|| {
        let mut file = OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .open(&tmp)
            .map_err(|_| unavailable())?;
        file.write_all(&bytes).map_err(|_| unavailable())?;
        Ok(())
    })();
    if write_tmp.is_err() {
        let _ = fs::remove_file(&tmp);
        return write_tmp;
    }
    fs::rename(&tmp, path).map_err(|_| {
        let _ = fs::remove_file(&tmp);
        unavailable()
    })
}

fn open_lease_file(path: &Path) -> std::io::Result<File> {
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW);
    }
    options.open(path)
}

struct FileLock {
    file: File,
}

impl FileLock {
    fn exclusive(path: &Path) -> Result<Self, HostError> {
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            use std::os::unix::io::AsRawFd;
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent).map_err(|_| unavailable())?;
            }
            let file = OpenOptions::new()
                .read(true)
                .write(true)
                .create(true)
                .custom_flags(libc::O_NOFOLLOW)
                .open(path)
                .map_err(|_| unavailable())?;
            loop {
                let rc = unsafe { libc::flock(file.as_raw_fd(), libc::LOCK_EX) };
                if rc == 0 {
                    return Ok(Self { file });
                }
                let err = std::io::Error::last_os_error();
                if err.kind() == std::io::ErrorKind::Interrupted {
                    continue;
                }
                return Err(unavailable());
            }
        }
        #[cfg(not(unix))]
        {
            let _ = path;
            Err(platform())
        }
    }
}

impl Drop for FileLock {
    fn drop(&mut self) {
        #[cfg(unix)]
        {
            use std::os::unix::io::AsRawFd;
            unsafe {
                libc::flock(self.file.as_raw_fd(), libc::LOCK_UN);
            }
        }
    }
}

fn unavailable() -> HostError {
    HostError::new("STORAGE_UNAVAILABLE", "The lease store could not be used.")
}

#[cfg_attr(unix, allow(dead_code))]
fn platform() -> HostError {
    HostError::new(
        "HOST_CAPABILITY_MISSING",
        "Cross-process leases are not available on this platform.",
    )
}

fn invalid_resource() -> HostError {
    HostError::new("RUNTIME_OPTIONS_INVALID", "Lease resource name is invalid.")
}

fn held_error(resource: &str, holder: &str) -> HostError {
    HostError::new(
        "LEASE_HELD",
        format!("\"{resource}\" is held by {holder}."),
    )
}

fn lost() -> HostError {
    HostError::new(
        "LEASE_LOST",
        "That lease is gone; whatever it was protecting is no longer safe.",
    )
}

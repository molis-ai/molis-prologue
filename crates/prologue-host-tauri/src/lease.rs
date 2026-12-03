//! 跨进程租约。语义对齐 JS 侧 Node Host：独占、到期由墙钟说了算、
//! 被占是 `LEASE_HELD`、自己的租约没了是 `LEASE_LOST`。
//!
//! **只有 Host 记租约。** 资源名是不透明标识，不当路径解析。锁在稳定
//! 的 guard inode 上（`flock`），从不删掉再建——删锁文件会让两个进程
//! 各锁各的 inode，独占就假了。

use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use prologue_host_contract::HostError;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

const MAX_LEASE_ID_BYTES: usize = 128;
const MIN_TTL_MS: f64 = 1.0;
const MAX_TTL_MS: f64 = 86_400_000.0;
/// 排队时多久复核一次别的进程放开了没有。
const WAIT_POLL: Duration = Duration::from_millis(50);
/// 票号的进程内序号：同一进程（几个窗口）同一毫秒登记，靠它分先后。
static TICKET_SEQUENCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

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

/// 排队的一张票。到期时刻就是它自己的超时：崩溃的等待者到点出队。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Ticket {
    resource: String,
    holder: String,
    ticket_id: String,
    enqueued_at_ms: u64,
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
        let existing = inspect_record(&record_path)?;
        match existing {
            RecordRead::Found(held) if held.resource != resource => {
                // 文件名对上了但正文对不上：不当空闲，也不当被占。
                Err(unavailable())
            }
            RecordRead::Found(held) if held.expires_at_ms > now => {
                Err(held_error(resource, &held.holder))
            }
            RecordRead::Missing | RecordRead::Corrupt | RecordRead::Found(_) => {
                // **不插队。** 有人登记在前，空着也不是你的——不然排队就只是
                // 「谁复核得勤谁拿到」。
                let ahead = live_tickets(&self.waiters_dir(&stem)?, resource, now)?.len();
                if ahead > 0 {
                    return Err(queued_error(resource, ahead));
                }
                let lease = OnDisk {
                    resource: resource.to_string(),
                    holder: self.holder.clone(),
                    lease_id: format!("lease-{}", Uuid::new_v4()),
                    expires_at_ms: now.saturating_add(ttl),
                };
                // 持 FileLock 时允许覆写过期或损坏的 `.lease` 文件以打破死锁。
                write_record(
                    &record_path,
                    &lease,
                    matches!(existing, RecordRead::Missing),
                )?;
                Ok(to_lease(&lease))
            }
        }
    }

    /// 拿不到就登记排队，**轮到我叫我**。
    ///
    /// 先来先得：票落在 `<stem>.waiters/`，轮到队首而且资源空着才建租约，
    /// 仍在同一把 guard 锁下、仍走 `create_new`。`timeout_ms` 内没轮到报
    /// `LEASE_WAIT_TIMEOUT`，`cancelled` 变真报 `CANCELLED`；两种都撤票。
    /// 别的进程放开这件事从这里看不见，所以按固定间隔复核。
    pub fn wait(
        &self,
        resource: &str,
        ttl_ms: f64,
        timeout_ms: f64,
        cancelled: &dyn Fn() -> bool,
    ) -> Result<Lease, HostError> {
        #[cfg(not(unix))]
        {
            let _ = (resource, ttl_ms, timeout_ms, cancelled);
            return Err(platform());
        }
        let stem = encode_stem(resource)?;
        let ttl = parse_ttl(ttl_ms)?;
        let timeout = parse_timeout(timeout_ms)?;
        let record_path = self.record_path(&stem)?;
        let guard_path = self.guard_path(&stem)?;
        let waiters = self.waiters_dir(&stem)?;
        let (ticket, ticket_path) = {
            let _guard = FileLock::exclusive(&guard_path)?;
            fs::create_dir_all(&waiters).map_err(|_| unavailable())?;
            let now = wall_ms()?;
            let ticket = Ticket {
                resource: resource.to_string(),
                holder: self.holder.clone(),
                ticket_id: format!(
                    "w-{now:016x}-{:016x}-{}",
                    TICKET_SEQUENCE.fetch_add(1, std::sync::atomic::Ordering::SeqCst),
                    Uuid::new_v4()
                ),
                enqueued_at_ms: now,
                expires_at_ms: now.saturating_add(timeout),
            };
            let path = waiters.join(format!("{}.wait", ticket.ticket_id));
            write_ticket(&path, &ticket)?;
            (ticket, path)
        };
        loop {
            if cancelled() {
                let _ = fs::remove_file(&ticket_path);
                return Err(cancelled_error(resource));
            }
            {
                let _guard = FileLock::exclusive(&guard_path)?;
                let now = wall_ms()?;
                if now >= ticket.expires_at_ms {
                    let _ = fs::remove_file(&ticket_path);
                    return Err(timeout_error(resource));
                }
                let existing = match inspect_record(&record_path) {
                    Ok(read) => read,
                    Err(error) => {
                        let _ = fs::remove_file(&ticket_path);
                        return Err(error);
                    }
                };
                let free = match &existing {
                    RecordRead::Found(held) if held.resource != resource => {
                        let _ = fs::remove_file(&ticket_path);
                        return Err(unavailable());
                    }
                    RecordRead::Found(held) => held.expires_at_ms <= now,
                    RecordRead::Missing | RecordRead::Corrupt => true,
                };
                if free {
                    // 轮到我了吗？队首不是我就继续等——空着也不抢。
                    let head = match live_tickets(&waiters, resource, now) {
                        Ok(tickets) => tickets.into_iter().next(),
                        Err(error) => {
                            let _ = fs::remove_file(&ticket_path);
                            return Err(error);
                        }
                    };
                    if head
                        .map(|one| one.ticket_id == ticket.ticket_id)
                        .unwrap_or(false)
                    {
                        let lease = OnDisk {
                            resource: resource.to_string(),
                            holder: self.holder.clone(),
                            lease_id: format!("lease-{}", Uuid::new_v4()),
                            expires_at_ms: now.saturating_add(ttl),
                        };
                        if let Err(error) = write_record(
                            &record_path,
                            &lease,
                            matches!(existing, RecordRead::Missing),
                        ) {
                            let _ = fs::remove_file(&ticket_path);
                            return Err(error);
                        }
                        let _ = fs::remove_file(&ticket_path);
                        return Ok(to_lease(&lease));
                    }
                }
            }
            std::thread::sleep(WAIT_POLL);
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
        let resource = self.find_resource(lease_id)?.ok_or_else(lost)?;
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
            let entry = match entry {
                Ok(entry) => entry,
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
                Err(_) => return Err(unavailable()),
            };
            let path = entry.path();
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if !name.ends_with(".lease") {
                continue;
            }
            let file_type = match entry.file_type() {
                Ok(file_type) => file_type,
                // 列表无锁扫描：另一进程刚释放删除了该租约，跳过即可，不炸掉整个 list。
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
                Err(_) => return Err(unavailable()),
            };
            if !file_type.is_file() {
                continue;
            }
            // 无锁遍历时容忍并发删除（None）或撕裂/损坏条目（Corrupt），跳过继续扫其余租约。
            let RecordRead::Found(held) = inspect_record(&path)? else {
                continue;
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

    fn waiters_dir(&self, stem: &str) -> Result<PathBuf, HostError> {
        inside(&self.root, self.root.join(format!("{stem}.waiters")))
    }

    fn find_resource(&self, lease_id: &str) -> Result<Option<String>, HostError> {
        let entries = fs::read_dir(&self.root).map_err(|_| unavailable())?;
        for entry in entries {
            let entry = match entry {
                Ok(entry) => entry,
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
                Err(_) => return Err(unavailable()),
            };
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if !name.ends_with(".lease") {
                continue;
            }
            let file_type = match entry.file_type() {
                Ok(file_type) => file_type,
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => continue,
                Err(_) => return Err(unavailable()),
            };
            if !file_type.is_file() {
                continue;
            }
            let RecordRead::Found(held) = inspect_record(&entry.path())? else {
                continue;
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

/// 资源名当文件名用：**取 SHA-256 的十六进制**，恒定 64 字节（`HP-25`）。原来逐字节转义，一条八十来个
/// 字符的路径就撑过了文件名上限，租约当场拿不到。摘要不会让两个不同的资源撞成同一个文件；资源名本身
/// 写在文件里，列出来时照原样读回。
fn encode_stem(resource: &str) -> Result<String, HostError> {
    if resource.is_empty() || resource.contains('\0') {
        return Err(invalid_resource());
    }
    Ok(crate::workspace::hex_digest(resource.as_bytes()))
}

fn parse_ttl(ttl_ms: f64) -> Result<u64, HostError> {
    if !ttl_ms.is_finite() || !(MIN_TTL_MS..=MAX_TTL_MS).contains(&ttl_ms) {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "Lease ttlMs is invalid.",
        ));
    }
    Ok(ttl_ms.floor() as u64)
}

fn parse_timeout(timeout_ms: f64) -> Result<u64, HostError> {
    if !timeout_ms.is_finite() || !(MIN_TTL_MS..=MAX_TTL_MS).contains(&timeout_ms) {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "Lease timeoutMs is invalid.",
        ));
    }
    Ok(timeout_ms.floor() as u64)
}

/// 这个资源现在还算数的票，按登记顺序。**过期的顺手清掉**——崩溃的
/// 等待者不该堵住后面的人。调用方持有 guard 锁。
fn live_tickets(dir: &Path, resource: &str, now: u64) -> Result<Vec<Ticket>, HostError> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(_) => return Err(unavailable()),
    };
    let mut out = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|_| unavailable())?;
        let path = entry.path();
        if !entry.file_name().to_string_lossy().ends_with(".wait") {
            continue;
        }
        let Ok(mut file) = open_lease_file(&path) else {
            continue;
        };
        let mut bytes = Vec::new();
        if file.read_to_end(&mut bytes).is_err() {
            continue;
        }
        let Ok(ticket) = serde_json::from_slice::<Ticket>(&bytes) else {
            // 读不懂的票**当成没有**：一张坏票把队伍永远堵死，比一次多余的
            // 争抢坏得多。
            let _ = fs::remove_file(&path);
            continue;
        };
        if ticket.resource != resource {
            continue;
        }
        if ticket.expires_at_ms <= now {
            let _ = fs::remove_file(&path);
            continue;
        }
        out.push(ticket);
    }
    out.sort_by(|a, b| {
        a.enqueued_at_ms
            .cmp(&b.enqueued_at_ms)
            .then_with(|| a.ticket_id.cmp(&b.ticket_id))
    });
    Ok(out)
}

fn write_ticket(path: &Path, ticket: &Ticket) -> Result<(), HostError> {
    let bytes = serde_json::to_vec(ticket).map_err(|_| unavailable())?;
    write_atomic(path, &bytes, true)
}

fn parse_lease_id(lease_id: &str) -> Result<(), HostError> {
    if lease_id.is_empty() || lease_id.len() > MAX_LEASE_ID_BYTES || lease_id.contains('\0') {
        return Err(HostError::new(
            "RUNTIME_OPTIONS_INVALID",
            "Lease id is invalid.",
        ));
    }
    Ok(())
}

fn wall_ms() -> Result<u64, HostError> {
    let ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| HostError::new("STORAGE_UNAVAILABLE", "Host clock is unavailable."))?
        .as_millis();
    if ms > u64::MAX as u128 {
        return Err(HostError::new(
            "STORAGE_UNAVAILABLE",
            "Host clock is unavailable.",
        ));
    }
    Ok(ms as u64)
}

fn inside(root: &Path, path: PathBuf) -> Result<PathBuf, HostError> {
    if path.parent() != Some(root) {
        return Err(unavailable());
    }
    Ok(path)
}

enum RecordRead {
    Found(OnDisk),
    Missing,
    Corrupt,
}

fn inspect_record(path: &Path) -> Result<RecordRead, HostError> {
    match open_lease_file(path) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(RecordRead::Missing),
        Err(_) => Err(unavailable()),
        Ok(mut file) => {
            let mut bytes = Vec::new();
            if let Err(error) = file.read_to_end(&mut bytes) {
                return if error.kind() == std::io::ErrorKind::NotFound {
                    Ok(RecordRead::Missing)
                } else {
                    Err(unavailable())
                };
            }
            if bytes.is_empty() {
                return Ok(RecordRead::Corrupt);
            }
            let Ok(held) = serde_json::from_slice::<OnDisk>(&bytes) else {
                return Ok(RecordRead::Corrupt);
            };
            if held.resource.is_empty() || held.holder.is_empty() || held.lease_id.is_empty() {
                return Ok(RecordRead::Corrupt);
            }
            Ok(RecordRead::Found(held))
        }
    }
}

fn read_record(path: &Path) -> Result<Option<OnDisk>, HostError> {
    match inspect_record(path)? {
        RecordRead::Found(held) => Ok(Some(held)),
        RecordRead::Missing => Ok(None),
        RecordRead::Corrupt => Err(unavailable()),
    }
}

fn write_atomic(path: &Path, bytes: &[u8], create_new: bool) -> Result<(), HostError> {
    let tmp = path.with_extension(format!("{}.tmp", Uuid::new_v4().simple()));
    let write_tmp = (|| {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp)
            .map_err(|_| unavailable())?;
        file.write_all(bytes).map_err(|_| unavailable())?;
        file.sync_all().map_err(|_| unavailable())?;
        Ok(())
    })();
    if write_tmp.is_err() {
        let _ = fs::remove_file(&tmp);
        return write_tmp;
    }
    if create_new {
        // 先写满唯一临时文件再 hard_link 到目标：既保持 create_new 独占语义，又杜绝无锁读者看见 0 字节或半截文件。
        let linked = fs::hard_link(&tmp, path);
        let _ = fs::remove_file(&tmp);
        match linked {
            Ok(()) => Ok(()),
            Err(error)
                if matches!(
                    error.kind(),
                    std::io::ErrorKind::Unsupported | std::io::ErrorKind::PermissionDenied
                ) =>
            {
                let mut file = OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(path)
                    .map_err(|_| unavailable())?;
                let written = file.write_all(bytes).and_then(|()| file.sync_all());
                drop(file);
                if written.is_err() {
                    let _ = fs::remove_file(path);
                    return Err(unavailable());
                }
                Ok(())
            }
            Err(_) => Err(unavailable()),
        }
    } else {
        fs::rename(&tmp, path).map_err(|_| {
            let _ = fs::remove_file(&tmp);
            unavailable()
        })
    }
}

fn write_record(path: &Path, held: &OnDisk, create_new: bool) -> Result<(), HostError> {
    let bytes = serde_json::to_vec(held).map_err(|_| unavailable())?;
    write_atomic(path, &bytes, create_new)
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
    HostError::new("LEASE_HELD", format!("\"{resource}\" is held by {holder}."))
}

fn queued_error(resource: &str, ahead: usize) -> HostError {
    HostError::new(
        "LEASE_HELD",
        format!(
            "\"{resource}\" is free but {ahead} {} queued ahead; wait your turn.",
            if ahead == 1 {
                "waiter is"
            } else {
                "waiters are"
            }
        ),
    )
}

fn timeout_error(resource: &str) -> HostError {
    HostError::new(
        "LEASE_WAIT_TIMEOUT",
        format!("\"{resource}\" did not become available in time; the wait was withdrawn."),
    )
}

fn cancelled_error(resource: &str) -> HostError {
    HostError::new(
        "CANCELLED",
        format!("Waiting for \"{resource}\" was cancelled."),
    )
}

fn lost() -> HostError {
    HostError::new(
        "LEASE_LOST",
        "That lease is gone; whatever it was protecting is no longer safe.",
    )
}

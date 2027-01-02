//! Host-owned authenticated storage for builds without a system credential store.
//! The native consumer supplies only hardware key creation and derivation. It
//! never receives credential ids, API keys, record bodies or command inputs.
use aes_gcm::{
    AeadCore, Aes256Gcm, KeyInit,
    aead::{Aead, OsRng, Payload},
};
use std::{
    collections::HashMap,
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};
use uuid::Uuid;
use zeroize::Zeroizing;

#[derive(Debug)]
pub struct DeviceUnavailable;

/// The envelope must be bound to this device. A missing or damaged envelope
/// must never cause derive() to generate another key.
pub trait DeviceKey: Send + Sync + 'static {
    fn create(&self) -> Result<Vec<u8>, DeviceUnavailable>;
    fn derive(
        &self,
        envelope: &[u8],
        purpose: &[u8],
    ) -> Result<Zeroizing<[u8; 32]>, DeviceUnavailable>;
}

#[derive(Debug)]
pub(crate) enum Error {
    NoEntry,
    Unavailable,
}
impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("The private device store is unavailable.")
    }
}
impl std::error::Error for Error {}
impl From<io::Error> for Error {
    fn from(_: io::Error) -> Self {
        Self::Unavailable
    }
}
impl From<DeviceUnavailable> for Error {
    fn from(_: DeviceUnavailable) -> Self {
        Self::Unavailable
    }
}

type ResultOf<T> = Result<T, Error>;

pub(crate) struct Vault {
    root: PathBuf,
    app: String,
    device: Arc<dyn DeviceKey>,
    temporary: Mutex<HashMap<String, Zeroizing<String>>>,
}

// A path under the native application support directory only. Never follow an
// entry supplied by another user, even for a read. Generated files are private.
fn validate(meta: &fs::Metadata, dir: bool) -> ResultOf<()> {
    // SAFETY: geteuid takes no arguments and has no preconditions.
    if meta.uid() != unsafe { libc::geteuid() }
        || meta.mode() & 0o077 != 0
        || !(if dir {
            meta.is_dir()
        } else {
            meta.is_file() && meta.nlink() == 1
        })
    {
        return Err(Error::Unavailable);
    }
    Ok(())
}

fn load(path: &Path, limit: u64) -> ResultOf<Vec<u8>> {
    let file = OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)?;
    validate(&file.metadata()?, false)?;
    let mut bytes = Vec::new();
    file.take(limit + 1).read_to_end(&mut bytes)?;
    if bytes.is_empty() || bytes.len() as u64 > limit {
        return Err(Error::Unavailable);
    }
    Ok(bytes)
}

fn publish(dir: &Path, name: &str, bytes: &[u8]) -> ResultOf<()> {
    let mut file = tempfile::NamedTempFile::new_in(dir)?;
    file.write_all(bytes)?;
    file.as_file().sync_all()?;
    file.persist(dir.join(name)).map_err(|e| e.error)?;
    Ok(())
}

impl Vault {
    pub(crate) fn new(root: PathBuf, app: &str, device: Arc<dyn DeviceKey>) -> Self {
        Self {
            root,
            app: app.to_owned(),
            device,
            temporary: Mutex::default(),
        }
    }

    /// Cooperating processes use the same advisory lock for initial provision
    /// and credential read/modify/write. No network or IPC work under this lock.
    pub(crate) fn prepare(&self) -> ResultOf<()> {
        let parent = self.root.parent().ok_or(Error::Unavailable)?;
        fs::create_dir_all(parent)?;
        if !fs::symlink_metadata(parent)?.is_dir() {
            return Err(Error::Unavailable);
        }
        match fs::DirBuilder::new().mode(0o700).create(&self.root) {
            Ok(()) => {}
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {}
            Err(e) => return Err(e.into()),
        }
        validate(&fs::symlink_metadata(&self.root)?, true)?;
        Ok(())
    }
    pub(crate) fn lock(&self) -> ResultOf<File> {
        validate(&fs::symlink_metadata(&self.root)?, true)?;
        let lock = OpenOptions::new()
            .read(true)
            .custom_flags(libc::O_DIRECTORY | libc::O_NOFOLLOW)
            .open(&self.root)?;
        validate(&lock.metadata()?, true)?;
        let deadline = std::time::Instant::now() + crate::storage::BUSY_TIMEOUT;
        loop {
            match lock.try_lock() {
                Ok(()) => return Ok(lock),
                Err(fs::TryLockError::WouldBlock) if std::time::Instant::now() < deadline => {
                    std::thread::sleep(std::time::Duration::from_millis(10));
                }
                Err(_) => return Err(Error::Unavailable),
            }
        }
    }

    fn path(&self) -> PathBuf {
        self.root.join("secrets")
    }

    fn initialized(&self) -> ResultOf<bool> {
        validate(&fs::symlink_metadata(&self.root)?, true)?;
        match fs::symlink_metadata(self.path()) {
            Ok(meta) => {
                validate(&meta, true)?;
                Ok(true)
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => {
                match fs::symlink_metadata(self.root.join("provisioned")) {
                    Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(false),
                    _ => Err(Error::Unavailable),
                }
            }
            Err(e) => Err(e.into()),
        }
    }

    fn cipher(&self, domain: &str, create: bool) -> ResultOf<Aes256Gcm> {
        let dir = self.path();
        let purpose = format!("prologue/device/v1/{domain}/{}", self.app);
        let envelope = if !self.initialized()? {
            if !create {
                return Err(Error::Unavailable);
            }
            let envelope = self.device.create()?;
            let aead = self.derive(&envelope, purpose.as_bytes())?;
            // Publish envelope and verification tag together. An existing but
            // unreadable directory is never treated as a fresh device.
            let tmp = tempfile::Builder::new()
                .permissions(std::os::unix::fs::PermissionsExt::from_mode(0o700))
                .tempdir_in(&self.root)?;
            publish(tmp.path(), "device", &envelope)?;
            let check = self.derive(&envelope, b"prologue/device/v1/check")?;
            publish(
                tmp.path(),
                "check",
                &seal(&check, self.app.as_bytes(), &[])?,
            )?;
            fs::rename(tmp.path(), &dir)?;
            publish(&self.root, "provisioned", b"1")?;
            return Ok(aead);
        } else {
            load(&dir.join("device"), 16384)?
        };
        let check = self.derive(&envelope, b"prologue/device/v1/check")?;
        open(&check, self.app.as_bytes(), &load(&dir.join("check"), 128)?)?;
        self.derive(&envelope, purpose.as_bytes())
    }

    fn derive(&self, envelope: &[u8], purpose: &[u8]) -> ResultOf<Aes256Gcm> {
        let key = self.device.derive(envelope, purpose)?;
        Ok(Aes256Gcm::new((&*key).into()))
    }

    pub(crate) fn records(&self) -> ResultOf<Aes256Gcm> {
        let _lock = self.lock()?;
        self.cipher("records", true)
    }

    pub(crate) fn ids(&self) -> ResultOf<Vec<String>> {
        let dir = self.path();
        if !self.initialized()? {
            return Ok(Vec::new());
        }
        let mut ids = Vec::new();
        for entry in fs::read_dir(dir)? {
            let name = entry?.file_name();
            let id = name.to_str().ok_or(Error::Unavailable)?;
            if id.starts_with("cred-") {
                Entry::new(self, id)?;
                ids.push(id.to_owned());
            }
        }
        ids.sort();
        Ok(ids)
    }
}

fn seal(key: &Aes256Gcm, aad: &[u8], msg: &[u8]) -> ResultOf<Vec<u8>> {
    let nonce = Aes256Gcm::generate_nonce(OsRng);
    let ciphertext = key
        .encrypt(&nonce, Payload { msg, aad })
        .map_err(|_| Error::Unavailable)?;
    Ok([nonce.as_slice(), ciphertext.as_slice()].concat())
}

fn open(key: &Aes256Gcm, aad: &[u8], bytes: &[u8]) -> ResultOf<Vec<u8>> {
    let (nonce, msg) = bytes.split_at_checked(12).ok_or(Error::Unavailable)?;
    key.decrypt(nonce.into(), Payload { msg, aad })
        .map_err(|_| Error::Unavailable)
}

pub(crate) struct Entry<'a> {
    vault: &'a Vault,
    id: &'a str,
    temporary: bool,
}

impl<'a> Entry<'a> {
    pub(crate) fn new(vault: &'a Vault, id: &'a str) -> ResultOf<Self> {
        let (kind, uuid) = id.split_once('-').ok_or(Error::Unavailable)?;
        if !matches!(kind, "cred" | "probe")
            || Uuid::parse_str(uuid)
                .map_err(|_| Error::Unavailable)?
                .to_string()
                != uuid
        {
            return Err(Error::Unavailable);
        }
        Ok(Self {
            vault,
            id,
            temporary: kind == "probe",
        })
    }

    pub(crate) fn get_password(&self) -> ResultOf<String> {
        if self.temporary {
            return self
                .vault
                .temporary
                .lock()
                .map_err(|_| Error::Unavailable)?
                .get(self.id)
                .map(|v| v.to_string())
                .ok_or(Error::NoEntry);
        }
        let dir = self.vault.path();
        validate(&fs::symlink_metadata(&dir)?, true)?;
        let file = dir.join(self.id);
        match fs::symlink_metadata(&file) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Err(Error::NoEntry),
            Err(e) => return Err(e.into()),
            Ok(meta) => validate(&meta, false)?,
        }
        let encrypted = load(&file, 1 << 20)?;
        let bytes = open(
            &self.vault.cipher("credentials", false)?,
            self.id.as_bytes(),
            &encrypted,
        )?;
        String::from_utf8(bytes).map_err(|e| {
            drop(Zeroizing::new(e.into_bytes()));
            Error::Unavailable
        })
    }

    pub(crate) fn set_password(&self, value: &str) -> ResultOf<()> {
        if value.len() > (1 << 20) - 28 {
            return Err(Error::Unavailable);
        }
        if self.temporary {
            self.vault
                .temporary
                .lock()
                .map_err(|_| Error::Unavailable)?
                .insert(self.id.to_owned(), Zeroizing::new(value.to_owned()));
            return Ok(());
        }
        let encrypted = seal(
            &self.vault.cipher("credentials", true)?,
            self.id.as_bytes(),
            value.as_bytes(),
        )?;
        publish(&self.vault.path(), self.id, &encrypted)
    }

    pub(crate) fn delete_credential(&self) -> ResultOf<()> {
        if self.temporary {
            self.vault
                .temporary
                .lock()
                .map_err(|_| Error::Unavailable)?
                .remove(self.id);
            return Ok(());
        }
        let dir = self.vault.path();
        validate(&fs::symlink_metadata(&dir)?, true)?;
        let file = dir.join(self.id);
        if !file.try_exists()? {
            return Err(Error::NoEntry);
        }
        validate(&fs::symlink_metadata(&file)?, false)?;
        fs::remove_file(file)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha2::{Digest, Sha256};
    use std::os::unix::fs::{PermissionsExt, symlink};

    // Deterministic test provider. Read tests its hardware provider separately.
    struct Fixture;
    impl DeviceKey for Fixture {
        fn create(&self) -> Result<Vec<u8>, DeviceUnavailable> {
            Ok(Uuid::new_v4().as_bytes().to_vec())
        }
        fn derive(
            &self,
            envelope: &[u8],
            purpose: &[u8],
        ) -> Result<Zeroizing<[u8; 32]>, DeviceUnavailable> {
            Ok(Zeroizing::new(
                Sha256::new()
                    .chain_update(envelope)
                    .chain_update(purpose)
                    .finalize()
                    .into(),
            ))
        }
    }
    fn vault(dir: &Path) -> Vault {
        let store = Vault::new(dir.join("state"), "fixture", Arc::new(Fixture));
        store.prepare().unwrap();
        store
    }
    fn id() -> String {
        format!("cred-{}", Uuid::new_v4())
    }

    #[test]
    fn probe_does_not_provision_or_survive_restart() {
        let dir = tempfile::tempdir().unwrap();
        let store = vault(dir.path());
        let probe = format!("probe-{}", Uuid::new_v4());
        let entry = Entry::new(&store, &probe).unwrap();
        entry.set_password("transient").unwrap();
        assert_eq!(entry.get_password().unwrap(), "transient");
        assert!(store.ids().unwrap().is_empty());
        assert!(!store.path().exists());
        assert!(matches!(
            Entry::new(&vault(dir.path()), &probe)
                .unwrap()
                .get_password(),
            Err(Error::NoEntry)
        ));
        entry.delete_credential().unwrap();
        assert!(matches!(entry.get_password(), Err(Error::NoEntry)));
    }

    #[test]
    fn restart_isolation_and_deletion() {
        let dir = tempfile::tempdir().unwrap();
        let first = id();
        let second = id();
        let body = {
            let store = vault(dir.path());
            let body = seal(&store.records().unwrap(), b"body", b"fixture").unwrap();
            let _lock = store.lock().unwrap();
            Entry::new(&store, &first)
                .unwrap()
                .set_password("private-material")
                .unwrap();
            Entry::new(&store, &second)
                .unwrap()
                .set_password("other")
                .unwrap();
            body
        };
        let store = vault(dir.path());
        assert_eq!(
            open(&store.records().unwrap(), b"body", &body).unwrap(),
            b"fixture"
        );
        let path = store.path().join(&first);
        assert_eq!(fs::metadata(&path).unwrap().mode() & 0o777, 0o600);
        let bytes = fs::read(&path).unwrap();
        assert!(!bytes.windows(16).any(|x| x == b"private-material"));
        assert!(open(&store.records().unwrap(), first.as_bytes(), &bytes).is_err());
        let foreign = Vault::new(store.root.clone(), "other", Arc::new(Fixture));
        assert!(foreign.records().is_err());
        let entry = Entry::new(&store, &first).unwrap();
        let _lock = store.lock().unwrap();
        assert_eq!(entry.get_password().unwrap(), "private-material");
        fs::copy(store.path().join(&second), &path).unwrap();
        assert!(entry.get_password().is_err());
        entry.delete_credential().unwrap();
        assert_eq!(store.ids().unwrap(), vec![second.clone()]);
        assert_eq!(
            Entry::new(&store, &second).unwrap().get_password().unwrap(),
            "other"
        );
    }

    #[test]
    fn damaged_missing_or_insecure_store_is_never_replaced() {
        let dir = tempfile::tempdir().unwrap();
        let store = vault(dir.path());
        store.records().unwrap();
        let path = store.path().join("device");
        let original = fs::read(&path).unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).unwrap();
        assert!(store.records().is_err());
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600)).unwrap();
        fs::write(&path, b"damaged").unwrap();
        assert!(store.records().is_err());
        assert_eq!(fs::read(&path).unwrap(), b"damaged");
        fs::remove_file(&path).unwrap();
        assert!(store.records().is_err());
        let outside = dir.path().join("outside");
        publish(dir.path(), "outside", &original).unwrap();
        symlink(&outside, &path).unwrap();
        assert!(store.records().is_err());
        fs::remove_dir_all(store.path()).unwrap();
        assert!(store.records().is_err());
        assert!(store.ids().is_err());
        assert!(!store.path().exists());
    }

    #[test]
    fn simultaneous_first_open_uses_one_envelope() {
        let dir = tempfile::tempdir().unwrap();
        let start = std::sync::Barrier::new(2);
        let (one, two) = std::thread::scope(|scope| {
            let run = || {
                let store = vault(dir.path());
                start.wait();
                store.records().unwrap()
            };
            let handle = scope.spawn(run);
            (run(), handle.join().unwrap())
        });
        let bytes = seal(&one, b"row", b"test").unwrap();
        assert_eq!(open(&two, b"row", &bytes).unwrap(), b"test");
    }
}

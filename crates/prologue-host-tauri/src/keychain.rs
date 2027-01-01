//! User interaction is process-wide on the macOS file keychain. All normal
//! Host calls share a read guard. An explicit storage authorization owns the
//! write guard for just one lookup, never for a retry, network call or write.

#[cfg(not(target_os = "macos"))]
pub(crate) use keyring::Entry;

#[cfg(target_os = "macos")]
pub(crate) use mac::{Entry, access_denied, read_with_consent};

#[cfg(target_os = "macos")]
mod mac {
    use security_framework::base::Error;
    use security_framework::os::macos::keychain::SecKeychain;
    use security_framework_sys::keychain::SecKeychainSetUserInteractionAllowed;
    use std::sync::{RwLock, RwLockReadGuard};

    // False means a failed restore. No further Host access until restart.
    static QUIET_RESTORED: RwLock<bool> = RwLock::new(true);

    pub(crate) struct Entry {
        inner: keyring::Entry,
        _quiet: RwLockReadGuard<'static, bool>,
    }

    impl Entry {
        pub(crate) fn new(service: &str, id: &str) -> Result<Self, keyring::Error> {
            // No waiting on a system dialog from a synchronous WebView command.
            let guard = QUIET_RESTORED.try_read().map_err(|_| busy())?;
            if !*guard {
                return Err(busy());
            }
            Ok(Self {
                inner: keyring::Entry::new(service, id)?,
                _quiet: guard,
            })
        }
    }

    impl std::ops::Deref for Entry {
        type Target = keyring::Entry;
        fn deref(&self) -> &Self::Target {
            &self.inner
        }
    }

    fn busy() -> keyring::Error {
        keyring::Error::PlatformFailure(std::io::Error::from(std::io::ErrorKind::WouldBlock).into())
    }

    pub(crate) fn access_denied(error: &keyring::Error) -> bool {
        let (keyring::Error::PlatformFailure(cause) | keyring::Error::NoStorageAccess(cause)) =
            error
        else {
            return false;
        };
        // errSecInteractionNotAllowed, errSecInteractionRequired, errSecAuthFailed,
        // CSSMERR_CSP_OPERATION_AUTH_DENIED, errSecUserCanceled.
        cause
            .downcast_ref::<Error>()
            .is_some_and(|e| matches!(e.code(), -25308 | -25315 | -25293 | -2147416032 | -128))
    }

    struct RestoreQuiet<'a>(&'a mut bool);
    impl Drop for RestoreQuiet<'_> {
        fn drop(&mut self) {
            // SAFETY: still holding the exclusive guard, including on unwind.
            *self.0 = unsafe { SecKeychainSetUserInteractionAllowed(0) } == 0;
        }
    }

    fn with_interaction<T>(
        read: impl FnOnce() -> Result<T, keyring::Error>,
    ) -> Result<T, keyring::Error> {
        let mut restored = QUIET_RESTORED.try_write().map_err(|_| busy())?;
        if !*restored {
            return Err(busy());
        }
        let allowed = SecKeychain::user_interaction_allowed()
            .map_err(|e| keyring::Error::PlatformFailure(e.into()))?;
        if allowed {
            return read();
        }
        // SAFETY: no other Host keychain operation is in flight.
        if unsafe { SecKeychainSetUserInteractionAllowed(1) } != 0 {
            return Err(busy());
        }
        let restore = RestoreQuiet(&mut restored);
        let result = read();
        drop(restore);
        if !*restored {
            return Err(busy());
        }
        result
    }

    pub(crate) fn read_with_consent(service: &str, id: &str) -> Result<String, keyring::Error> {
        with_interaction(|| keyring::Entry::new(service, id)?.get_password())
    }

    #[test]
    fn storage_interaction_isolated() {
        // SecKeychainSetUserInteractionAllowed affects every thread. Keep other
        // tests out of this process and never ask the OS for actual consent.
        const CHILD: &str = "PROLOGUE_TEST_STORAGE_INTERACTION";
        if std::env::var_os(CHILD).is_none() {
            let run = std::process::Command::new(std::env::current_exe().unwrap())
                .arg("storage_interaction_isolated")
                .env(CHILD, "1")
                .output()
                .unwrap();
            assert!(
                run.status.success(),
                "isolated interaction test failed: {run:?}"
            );
            assert!(String::from_utf8_lossy(&run.stdout).contains("1 passed"));
            return;
        }
        let _quiet = SecKeychain::disable_user_interaction().unwrap();
        for cancel in [true, false] {
            let result = with_interaction(|| {
                assert!(SecKeychain::user_interaction_allowed().unwrap());
                std::thread::spawn(|| {
                    assert!(Entry::new(crate::credential::TEST_SERVICE, "blocked").is_err());
                    assert!(with_interaction(|| Ok(())).is_err());
                })
                .join()
                .unwrap();
                if cancel { Err(busy()) } else { Ok(()) }
            });
            assert_eq!(result.is_err(), cancel);
            assert!(!SecKeychain::user_interaction_allowed().unwrap());
        }
        let _active = Entry::new(crate::credential::TEST_SERVICE, "in-flight").unwrap();
        assert!(with_interaction(|| Ok(())).is_err());
        assert!(!SecKeychain::user_interaction_allowed().unwrap());
    }
}

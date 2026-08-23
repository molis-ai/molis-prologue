//! Opaque owner-bound SQLite transaction handle.
//!
//! `write` is `BEGIN IMMEDIATE`. `read` is a read snapshot. External crates
//! never see `rusqlite::Transaction`, SQL, or a database path.

use std::{
    fmt,
    sync::atomic::{AtomicBool, Ordering},
};

use prologue_host_contract::sha256_digest;
use rusqlite::Transaction;

use crate::{
    SqliteStore, StorageError,
    atomic::{RESERVED_TXN_HANDLE_KIND, get_record_in_transaction, upsert_record_in_transaction},
};

pub const TXN_HANDLE_KIND: &str = RESERVED_TXN_HANDLE_KIND;
const PROBE_CODEC: &str = "prologue.storage-txn-handle.v1";
const MAX_PROBE_BYTES: usize = 1048576;

static FAILPOINT_AFTER_FIRST: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StorageTxnHandleFailpoint {
    AfterFirstUpsert,
}

pub fn set_test_failpoint(point: Option<StorageTxnHandleFailpoint>) {
    FAILPOINT_AFTER_FIRST.store(
        matches!(point, Some(StorageTxnHandleFailpoint::AfterFirstUpsert)),
        Ordering::SeqCst,
    );
}

pub struct StorageTransactionHandle<'store> {
    store: &'store SqliteStore,
    owner_digest: String,
}

impl fmt::Debug for StorageTransactionHandle<'_> {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("StorageTransactionHandle")
            .finish_non_exhaustive()
    }
}

pub struct StorageWriteSession<'txn> {
    transaction: &'txn Transaction<'txn>,
    owner_digest: &'txn str,
}

pub struct StorageReadSession<'txn> {
    transaction: &'txn Transaction<'txn>,
    owner_digest: &'txn str,
}

pub fn attach<'store>(
    store: &'store SqliteStore,
    owner_digest: &str,
) -> Result<StorageTransactionHandle<'store>, StorageError> {
    if !owner_namespace_digest(owner_digest) {
        return Err(StorageError::OptionsInvalid);
    }
    Ok(StorageTransactionHandle {
        store,
        owner_digest: owner_digest.to_owned(),
    })
}

impl StorageTransactionHandle<'_> {
    pub fn owner_digest(&self) -> &str {
        &self.owner_digest
    }

    pub fn write<T>(
        &self,
        action: impl FnOnce(&StorageWriteSession<'_>) -> Result<T, StorageError>,
    ) -> Result<T, StorageError> {
        self.store.immediate(|transaction| {
            action(&StorageWriteSession {
                transaction,
                owner_digest: &self.owner_digest,
            })
        })
    }

    pub fn read<T>(
        &self,
        action: impl FnOnce(&StorageReadSession<'_>) -> Result<T, StorageError>,
    ) -> Result<T, StorageError> {
        self.store.deferred(|transaction| {
            action(&StorageReadSession {
                transaction,
                owner_digest: &self.owner_digest,
            })
        })
    }
}

impl StorageWriteSession<'_> {
    pub fn owner_digest(&self) -> &str {
        self.owner_digest
    }

    #[allow(dead_code)]
    pub(crate) fn transaction(&self) -> &Transaction<'_> {
        self.transaction
    }

    pub fn upsert_probe(&self, id: &str, value: &[u8]) -> Result<(), StorageError> {
        validate_probe(id, value)?;
        let digest = sha256_digest(value);
        upsert_record_in_transaction(
            self.transaction,
            self.owner_digest,
            RESERVED_TXN_HANDLE_KIND,
            id,
            1,
            PROBE_CODEC,
            1,
            Some(value),
            Some(&digest),
            false,
        )
    }

    pub fn get_probe(&self, id: &str) -> Result<Option<Vec<u8>>, StorageError> {
        read_probe(self.transaction, self.owner_digest, id)
    }
}

impl StorageReadSession<'_> {
    pub fn owner_digest(&self) -> &str {
        self.owner_digest
    }

    #[allow(dead_code)]
    pub(crate) fn transaction(&self) -> &Transaction<'_> {
        self.transaction
    }

    pub fn get_probe(&self, id: &str) -> Result<Option<Vec<u8>>, StorageError> {
        read_probe(self.transaction, self.owner_digest, id)
    }
}

pub fn commit_two_probes(
    handle: &StorageTransactionHandle<'_>,
    first_id: &str,
    first_value: &[u8],
    second_id: &str,
    second_value: &[u8],
) -> Result<(), StorageError> {
    handle.write(|session| {
        session.upsert_probe(first_id, first_value)?;
        if FAILPOINT_AFTER_FIRST.load(Ordering::SeqCst) {
            return Err(StorageError::Unavailable);
        }
        session.upsert_probe(second_id, second_value)?;
        Ok(())
    })
}

fn read_probe(
    transaction: &Transaction<'_>,
    owner_digest: &str,
    id: &str,
) -> Result<Option<Vec<u8>>, StorageError> {
    if !safe_identifier(id) {
        return Err(StorageError::OptionsInvalid);
    }
    let row = get_record_in_transaction(transaction, owner_digest, RESERVED_TXN_HANDLE_KIND, id)?;
    Ok(row.and_then(|record| if record.deleted { None } else { record.value }))
}

fn validate_probe(id: &str, value: &[u8]) -> Result<(), StorageError> {
    if !safe_identifier(id) || value.is_empty() || value.len() > MAX_PROBE_BYTES {
        return Err(StorageError::OptionsInvalid);
    }
    Ok(())
}

fn owner_namespace_digest(value: &str) -> bool {
    value.len() == 71
        && value.starts_with("sha256:")
        && value.as_bytes()[7..]
            .iter()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(byte))
}

fn safe_identifier(value: &str) -> bool {
    let bytes = value.as_bytes();
    (1..=256).contains(&bytes.len())
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..].iter().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b':' | b'@' | b'-')
        })
}

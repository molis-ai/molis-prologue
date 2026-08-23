//! ITEM-04 crate-internal attach.
//!
//! Schema-gated. Not a Session/Operation ledger. Not a Host command.

use std::fmt;

use prologue_host_contract::sha256_digest;

use crate::transaction::StorageTransactionHandle;
use crate::{schema, SqliteStore, StorageError};

pub const ITEM04_STORAGE_NAMESPACE: &str = "item04-storage";
pub const ITEM04_STORAGE_STEP_ID: &str = "item04-storage-v1";

fn expected_integrity_digest() -> String {
    sha256_digest(ITEM04_STORAGE_STEP_ID.as_bytes())
}

pub struct Item04Storage<'store> {
    store: &'store SqliteStore,
    owner_digest: String,
}

impl fmt::Debug for Item04Storage<'_> {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("Item04Storage")
            .finish_non_exhaustive()
    }
}

pub fn attach<'store>(
    store: &'store SqliteStore,
    handle: &StorageTransactionHandle<'store>,
) -> Result<Item04Storage<'store>, StorageError> {
    let owner_digest = handle.owner_digest();
    if owner_digest.is_empty() {
        return Err(StorageError::OptionsInvalid);
    }
    let inspection = schema::inspect(store, owner_digest, ITEM04_STORAGE_NAMESPACE)?;
    if inspection.current_version != 1 || inspection.integrity_digest != expected_integrity_digest()
    {
        return Err(StorageError::OptionsInvalid);
    }
    Ok(Item04Storage {
        store,
        owner_digest: owner_digest.to_owned(),
    })
}

impl Item04Storage<'_> {
    pub fn owner_digest(&self) -> &str {
        &self.owner_digest
    }

    pub fn namespace(&self) -> &'static str {
        ITEM04_STORAGE_NAMESPACE
    }

    pub fn step_id(&self) -> &'static str {
        ITEM04_STORAGE_STEP_ID
    }

    pub fn schema_version(&self) -> Result<u32, StorageError> {
        Ok(
            schema::inspect(self.store, &self.owner_digest, ITEM04_STORAGE_NAMESPACE)?
                .current_version,
        )
    }
}

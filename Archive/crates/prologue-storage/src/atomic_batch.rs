use std::cell::RefCell;

use prologue_host_contract::sha256_digest;
use serde::{Deserialize, Serialize};

use crate::{
    SqliteStore, StorageError,
    atomic::{
        AtomicTargetFact, atomic_kind, canonical_digest, get_record_in_transaction,
        insert_idempotency, lookup_idempotency, reject_reserved_kind, safe_identifier,
        upsert_record_in_transaction, validate_raw_record,
    },
    sqlite::{MutationClock, assert_mutation_clock},
};

const OPERATION: &str = "atomic-batch-commit-v1";
const MAX_REVISION: u32 = 2_147_483_647;
const MAX_VALUE_BYTES: usize = 1_048_576;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AtomicBatchCommitItem<'a> {
    pub id: &'a str,
    pub expected_revision: u32,
    pub value: &'a [u8],
    pub input_fingerprint: &'a str,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AtomicBatchCommit<'a> {
    pub owner_digest: &'a str,
    pub kind: &'a str,
    pub codec_id: &'a str,
    pub codec_version: u32,
    pub items: &'a [AtomicBatchCommitItem<'a>],
    pub idempotency_key: &'a str,
    pub fingerprint: &'a str,
    pub clock: MutationClock<'a>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AtomicBatchReceiptRef {
    pub kind: String,
    pub id: String,
    pub revision: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AtomicBatchReceiptItem {
    pub r#ref: AtomicBatchReceiptRef,
    pub previous_revision: u32,
    pub revision: u32,
    pub input_fingerprint: String,
    pub value_digest: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AtomicBatchReceipt {
    pub schema_version: u8,
    pub input_fingerprint: String,
    pub items: Vec<AtomicBatchReceiptItem>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AtomicBatchCommitResult {
    Committed(AtomicBatchReceipt),
    RevisionConflict { id: String, current_revision: u32 },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AtomicBatchInspectionItem<'a> {
    pub id: &'a str,
    pub expected_revision: u32,
    pub value_digest: &'a str,
    pub input_fingerprint: &'a str,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AtomicBatchInspect<'a> {
    pub owner_digest: &'a str,
    pub kind: &'a str,
    pub codec_id: &'a str,
    pub codec_version: u32,
    pub items: &'a [AtomicBatchInspectionItem<'a>],
    pub idempotency_key: &'a str,
    pub fingerprint: &'a str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AtomicBatchCurrentItem {
    pub id: String,
    pub fact: AtomicTargetFact,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AtomicBatchInspection {
    Absent {
        current: Vec<AtomicBatchCurrentItem>,
    },
    Committed(AtomicBatchReceipt),
    Conflict,
}

fn validate_common(
    owner_digest: &str,
    kind: &str,
    codec_id: &str,
    codec_version: u32,
    item_count: usize,
    idempotency_key: &str,
    fingerprint: &str,
) -> Result<(), StorageError> {
    reject_reserved_kind(kind)?;
    if owner_digest.is_empty()
        || !atomic_kind(kind)
        || !atomic_kind(codec_id)
        || codec_version == 0
        || codec_version > MAX_REVISION
        || !(1..=100).contains(&item_count)
        || !safe_identifier(idempotency_key)
        || !canonical_digest(fingerprint)
    {
        return Err(StorageError::OptionsInvalid);
    }
    Ok(())
}

fn validate_commit(input: &AtomicBatchCommit<'_>) -> Result<(), StorageError> {
    validate_common(
        input.owner_digest,
        input.kind,
        input.codec_id,
        input.codec_version,
        input.items.len(),
        input.idempotency_key,
        input.fingerprint,
    )?;
    let mut seen = std::collections::BTreeSet::new();
    for item in input.items {
        if !safe_identifier(item.id)
            || item.expected_revision > MAX_REVISION
            || item.value.len() > MAX_VALUE_BYTES
            || !canonical_digest(item.input_fingerprint)
            || !seen.insert(item.id)
        {
            return Err(StorageError::OptionsInvalid);
        }
    }
    Ok(())
}

fn validate_inspect(input: &AtomicBatchInspect<'_>) -> Result<(), StorageError> {
    validate_common(
        input.owner_digest,
        input.kind,
        input.codec_id,
        input.codec_version,
        input.items.len(),
        input.idempotency_key,
        input.fingerprint,
    )?;
    let mut seen = std::collections::BTreeSet::new();
    for item in input.items {
        if !safe_identifier(item.id)
            || item.expected_revision > MAX_REVISION
            || !canonical_digest(item.value_digest)
            || !canonical_digest(item.input_fingerprint)
            || !seen.insert(item.id)
        {
            return Err(StorageError::OptionsInvalid);
        }
    }
    Ok(())
}

fn validate_receipt(receipt: &AtomicBatchReceipt) -> Result<(), StorageError> {
    if receipt.schema_version != 1
        || !canonical_digest(&receipt.input_fingerprint)
        || !(1..=100).contains(&receipt.items.len())
    {
        return Err(StorageError::Corrupt);
    }
    let mut seen = std::collections::BTreeSet::new();
    for item in &receipt.items {
        if !atomic_kind(&item.r#ref.kind)
            || !safe_identifier(&item.r#ref.id)
            || !seen.insert(item.r#ref.id.as_str())
            || item.previous_revision >= MAX_REVISION
            || item.revision != item.previous_revision + 1
            || item.r#ref.revision != item.revision
            || !canonical_digest(&item.input_fingerprint)
            || !canonical_digest(&item.value_digest)
        {
            return Err(StorageError::Corrupt);
        }
    }
    Ok(())
}

fn receipt_matches_commit(
    receipt: &AtomicBatchReceipt,
    input: &AtomicBatchCommit<'_>,
) -> Result<(), StorageError> {
    validate_receipt(receipt)?;
    if receipt.input_fingerprint != input.fingerprint || receipt.items.len() != input.items.len() {
        return Err(StorageError::Corrupt);
    }
    for (actual, expected) in receipt.items.iter().zip(input.items) {
        if actual.r#ref.kind != input.kind
            || actual.r#ref.id != expected.id
            || actual.previous_revision != expected.expected_revision
            || actual.revision
                != expected
                    .expected_revision
                    .checked_add(1)
                    .ok_or(StorageError::Corrupt)?
            || actual.input_fingerprint != expected.input_fingerprint
            || actual.value_digest != sha256_digest(expected.value)
        {
            return Err(StorageError::Corrupt);
        }
    }
    Ok(())
}

fn receipt_matches_inspect(
    receipt: &AtomicBatchReceipt,
    input: &AtomicBatchInspect<'_>,
) -> Result<(), StorageError> {
    validate_receipt(receipt)?;
    if receipt.input_fingerprint != input.fingerprint || receipt.items.len() != input.items.len() {
        return Err(StorageError::Corrupt);
    }
    for (actual, expected) in receipt.items.iter().zip(input.items) {
        if actual.r#ref.kind != input.kind
            || actual.r#ref.id != expected.id
            || actual.previous_revision != expected.expected_revision
            || actual.revision
                != expected
                    .expected_revision
                    .checked_add(1)
                    .ok_or(StorageError::Corrupt)?
            || actual.input_fingerprint != expected.input_fingerprint
            || actual.value_digest != expected.value_digest
        {
            return Err(StorageError::Corrupt);
        }
    }
    Ok(())
}

fn assert_current_relation(
    transaction: &rusqlite::Transaction<'_>,
    owner_digest: &str,
    kind: &str,
    codec_id: &str,
    codec_version: u32,
    receipt: &AtomicBatchReceipt,
) -> Result<(), StorageError> {
    for item in &receipt.items {
        let row = get_record_in_transaction(transaction, owner_digest, kind, &item.r#ref.id)?
            .ok_or(StorageError::Corrupt)?;
        validate_raw_record(&row)?;
        if row.revision < item.revision {
            return Err(StorageError::Corrupt);
        }
        if row.revision == item.revision
            && (row.deleted
                || row.codec_id != codec_id
                || row.codec_version != codec_version
                || row.value_digest.as_deref() != Some(item.value_digest.as_str()))
        {
            return Err(StorageError::Corrupt);
        }
    }
    Ok(())
}

pub fn commit_batch(
    store: &SqliteStore,
    input: AtomicBatchCommit<'_>,
) -> Result<AtomicBatchCommitResult, StorageError> {
    validate_commit(&input)?;
    let conflict = RefCell::new(None::<(String, u32)>);
    let result = store.immediate(|transaction| {
        if let Some((fingerprint, receipt_json)) = lookup_idempotency(
            transaction,
            input.owner_digest,
            OPERATION,
            input.idempotency_key,
        )? {
            if !canonical_digest(&fingerprint) {
                return Err(StorageError::Corrupt);
            }
            if fingerprint != input.fingerprint {
                return Err(StorageError::IdempotencyConflict);
            }
            let receipt: AtomicBatchReceipt =
                serde_json::from_str(&receipt_json).map_err(|_| StorageError::Corrupt)?;
            receipt_matches_commit(&receipt, &input)?;
            assert_current_relation(
                transaction,
                input.owner_digest,
                input.kind,
                input.codec_id,
                input.codec_version,
                &receipt,
            )?;
            return Ok(AtomicBatchCommitResult::Committed(receipt));
        }

        assert_mutation_clock(transaction, input.owner_digest, input.clock)?;
        for item in input.items {
            let current =
                get_record_in_transaction(transaction, input.owner_digest, input.kind, item.id)?;
            if let Some(row) = &current {
                validate_raw_record(row)?;
            }
            let current_revision = current.as_ref().map_or(0, |row| row.revision);
            if current_revision != item.expected_revision {
                conflict.replace(Some((item.id.to_owned(), current_revision)));
                return Err(StorageError::RevisionConflict { current_revision });
            }
            if item.expected_revision >= MAX_REVISION {
                return Err(StorageError::OptionsInvalid);
            }
        }

        let mut receipt_items = Vec::with_capacity(input.items.len());
        for item in input.items {
            let revision = item.expected_revision + 1;
            let value_digest = sha256_digest(item.value);
            receipt_items.push(AtomicBatchReceiptItem {
                r#ref: AtomicBatchReceiptRef {
                    kind: input.kind.to_owned(),
                    id: item.id.to_owned(),
                    revision,
                },
                previous_revision: item.expected_revision,
                revision,
                input_fingerprint: item.input_fingerprint.to_owned(),
                value_digest,
            });
        }
        let receipt = AtomicBatchReceipt {
            schema_version: 1,
            input_fingerprint: input.fingerprint.to_owned(),
            items: receipt_items,
        };
        receipt_matches_commit(&receipt, &input)?;

        for (item, item_receipt) in input.items.iter().zip(&receipt.items) {
            upsert_record_in_transaction(
                transaction,
                input.owner_digest,
                input.kind,
                item.id,
                item_receipt.revision,
                input.codec_id,
                input.codec_version,
                Some(item.value),
                Some(&item_receipt.value_digest),
                false,
            )?;
        }
        let receipt_json = serde_json::to_string(&receipt).map_err(|_| StorageError::Corrupt)?;
        insert_idempotency(
            transaction,
            input.owner_digest,
            OPERATION,
            input.idempotency_key,
            input.fingerprint,
            &receipt_json,
        )?;
        Ok(AtomicBatchCommitResult::Committed(receipt))
    });
    match result {
        Err(StorageError::RevisionConflict { .. }) => {
            let (id, current_revision) = conflict.into_inner().ok_or(StorageError::Corrupt)?;
            Ok(AtomicBatchCommitResult::RevisionConflict {
                id,
                current_revision,
            })
        }
        other => other,
    }
}

pub fn inspect_batch(
    store: &SqliteStore,
    input: AtomicBatchInspect<'_>,
) -> Result<AtomicBatchInspection, StorageError> {
    validate_inspect(&input)?;
    store.deferred(|transaction| {
        let retained = lookup_idempotency(
            transaction,
            input.owner_digest,
            OPERATION,
            input.idempotency_key,
        )?;
        let Some((fingerprint, receipt_json)) = retained else {
            let mut current = Vec::with_capacity(input.items.len());
            for item in input.items {
                let row = get_record_in_transaction(
                    transaction,
                    input.owner_digest,
                    input.kind,
                    item.id,
                )?;
                let fact = match (item.expected_revision, row) {
                    (0, None) => AtomicTargetFact::Absent,
                    (0, Some(row)) => {
                        validate_raw_record(&row)?;
                        return Err(StorageError::Corrupt);
                    }
                    (_, None) => return Err(StorageError::Corrupt),
                    (expected, Some(row)) => {
                        validate_raw_record(&row)?;
                        if row.revision != expected {
                            return Err(StorageError::Corrupt);
                        }
                        if row.deleted {
                            AtomicTargetFact::Tombstone {
                                revision: row.revision,
                                codec_id: row.codec_id,
                                codec_version: row.codec_version,
                            }
                        } else {
                            AtomicTargetFact::Live {
                                revision: row.revision,
                                codec_id: row.codec_id,
                                codec_version: row.codec_version,
                                value_digest: row.value_digest.ok_or(StorageError::Corrupt)?,
                            }
                        }
                    }
                };
                current.push(AtomicBatchCurrentItem {
                    id: item.id.to_owned(),
                    fact,
                });
            }
            return Ok(AtomicBatchInspection::Absent { current });
        };
        if !canonical_digest(&fingerprint) {
            return Err(StorageError::Corrupt);
        }
        if fingerprint != input.fingerprint {
            return Ok(AtomicBatchInspection::Conflict);
        }
        let receipt: AtomicBatchReceipt =
            serde_json::from_str(&receipt_json).map_err(|_| StorageError::Corrupt)?;
        receipt_matches_inspect(&receipt, &input)?;
        assert_current_relation(
            transaction,
            input.owner_digest,
            input.kind,
            input.codec_id,
            input.codec_version,
            &receipt,
        )?;
        Ok(AtomicBatchInspection::Committed(receipt))
    })
}

//! Permission snapshot publication relation. One `BEGIN IMMEDIATE` publishes
//! the atomic row, mandatory marker, every edge, each changed guard head, and
//! both retained receipts. Generic Atomic commit/list stay reserved.

#[cfg(test)]
use std::cell::Cell;

use prologue_host_contract::sha256_digest;
use rusqlite::{OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};

use crate::{
    SqliteStore, StorageError,
    atomic::{
        AtomicReceipt, get_record_in_transaction, insert_idempotency,
        list_commit_receipts_in_transaction, lookup_idempotency, upsert_record_in_transaction,
    },
    sqlite::{MutationClock, assert_mutation_clock, to_i64, to_u64},
};

pub const SNAPSHOT_KIND: &str = "permission-snapshot";
pub const RULE_SET_KIND: &str = "permission-rule-set";
pub const SNAPSHOT_CODEC_ID: &str = "permission-snapshot-value-v1";
pub const RULE_SET_STORED_CODEC_ID: &str = "admin-stored-record-permission-rule-set";
pub const SNAPSHOT_NESTED_CODEC_ID: &str = "admin-snapshot-permission-rule-set";
pub const SNAPSHOT_CODEC_VERSION: u32 = 1;
pub const RULE_SET_CODEC_VERSION: u32 = 1;
pub const MAX_BINDINGS: usize = 1_024;
pub const MAX_VALUE_BYTES: usize = 1_048_576;

const PUBLISH_OPERATION: &str = "permission-snapshot-publish-v1";
const TOMBSTONE_OPERATION: &str = "permission-rule-set-tombstone-v1";
const ATOMIC_OPERATION: &str = "commit";
const STORED_RECORD_PREFIX: &[u8] = b"prologue-admin-stored-record-v1\0";
const DEFINITION_PREFIX: &[u8] = b"prologue-permission-rule-set-definition-v1\0";
const EDGE_SET_PREFIX: &[u8] = b"prologue-permission-snapshot-rule-set-edge-set-v1\0";
const REFERENCE_SET_PREFIX: &[u8] = b"prologue-permission-rule-set-reference-set-v1\0";
const PUBLISH_OP_PREFIX: &[u8] = b"prologue-permission-snapshot-publish-operation-v1\0";
const TOMBSTONE_OP_PREFIX: &[u8] = b"prologue-permission-rule-set-tombstone-operation-v1\0";
const LEGACY_DECLARATION_PREFIX: &[u8] = b"prologue-admin-no-active-reference-declaration-v1\0";
const LEGACY_SET_PREFIX: &[u8] = b"prologue-admin-no-active-reference-set-v1\0";
const DIGEST_PREFIX: &str = "sha256:";
const DIGEST_HEX_LEN: usize = 64;

#[cfg(test)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RelationFailpoint {
    AfterSnapshotRow,
    AfterMarker,
    AfterEdges,
    AfterGuards,
    AfterReceipts,
    SqlFaultAfterRow,
    AbortAfterRow,
}

#[cfg(test)]
thread_local! {
    static FAILPOINT: Cell<Option<RelationFailpoint>> = const { Cell::new(None) };
}

#[cfg(test)]
pub fn set_test_failpoint(point: Option<RelationFailpoint>) {
    FAILPOINT.with(|cell| cell.set(point));
}

#[cfg(test)]
fn trip(point: RelationFailpoint) -> Result<(), StorageError> {
    let hit = FAILPOINT.with(|cell| cell.get() == Some(point));
    if !hit {
        return Ok(());
    }
    match point {
        RelationFailpoint::AbortAfterRow => std::process::abort(),
        RelationFailpoint::SqlFaultAfterRow
        | RelationFailpoint::AfterSnapshotRow
        | RelationFailpoint::AfterMarker
        | RelationFailpoint::AfterEdges
        | RelationFailpoint::AfterGuards
        | RelationFailpoint::AfterReceipts => Err(StorageError::Unavailable),
    }
}

#[cfg(not(test))]
fn trip(_: RelationFailpoint) -> Result<(), StorageError> {
    Ok(())
}

#[cfg(not(test))]
#[derive(Clone, Copy)]
enum RelationFailpoint {
    AfterSnapshotRow,
    AfterMarker,
    AfterEdges,
    AfterGuards,
    AfterReceipts,
    SqlFaultAfterRow,
    AbortAfterRow,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SnapshotCommit<'a> {
    pub kind: &'a str,
    pub id: &'a str,
    pub expected_revision: u32,
    pub value: &'a [u8],
    pub codec_id: &'a str,
    pub codec_version: u32,
    pub idempotency_key: &'a str,
    pub input_fingerprint: &'a str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RuleSetBinding {
    pub rule_set_id: String,
    pub rule_set_revision: u32,
    pub content_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PublishRequest<'a> {
    pub owner_digest: &'a str,
    pub commit: SnapshotCommit<'a>,
    pub bindings: &'a [RuleSetBinding],
    pub clock: MutationClock<'a>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoreReceipt {
    pub r#ref: ExactRefWire,
    pub previous_revision: u32,
    pub revision: u32,
    pub input_fingerprint: String,
    pub value_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ExactRefWire {
    pub kind: String,
    pub id: String,
    pub revision: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PublishResponse {
    pub store_receipt: StoreReceipt,
    pub edge_count: u32,
    pub edge_set_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetResponse {
    pub snapshot: SnapshotWire,
    pub rule_set_bindings: Vec<BindingWire>,
    pub edge_count: u32,
    pub edge_set_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotWire {
    pub r#ref: ExactRefWire,
    pub codec_id: String,
    pub codec_version: u32,
    pub value: Vec<u8>,
    pub value_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BindingWire {
    pub rule_set_ref: ExactRefWire,
    pub content_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GuardSnapshot {
    pub target_ref: ExactRefWire,
    pub guard_revision: u32,
    pub reference_count: u32,
    pub reference_set_digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TombstoneCommit<'a> {
    pub kind: &'a str,
    pub id: &'a str,
    pub expected_revision: u32,
    pub value: &'a [u8],
    pub codec_id: &'a str,
    pub codec_version: u32,
    pub idempotency_key: &'a str,
    pub input_fingerprint: &'a str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TombstoneRequest<'a> {
    pub owner_digest: &'a str,
    pub policy: &'a str,
    pub prepared: GuardSnapshot,
    pub commit: TombstoneCommit<'a>,
    pub clock: MutationClock<'a>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "outcome", rename_all = "snake_case")]
pub enum TombstoneResponse {
    #[serde(rename_all = "camelCase")]
    Committed {
        store_receipt: StoreReceipt,
        committed_guard: GuardSnapshot,
    },
    #[serde(rename_all = "camelCase")]
    ReferencesPresent {
        reference_count: u32,
    },
    GuardChanged,
    #[serde(rename_all = "camelCase")]
    ResourceConflict {
        current_revision: u32,
    },
    TargetTombstoned,
}

fn frame(bytes: &[u8]) -> Vec<u8> {
    let mut output = Vec::with_capacity(4 + bytes.len());
    output.extend_from_slice(&(u32::try_from(bytes.len()).unwrap_or(u32::MAX)).to_be_bytes());
    output.extend_from_slice(bytes);
    output
}

fn concat(parts: &[&[u8]]) -> Vec<u8> {
    let mut output = Vec::new();
    for part in parts {
        output.extend_from_slice(part);
    }
    output
}

fn is_digest(value: &str) -> bool {
    value.starts_with(DIGEST_PREFIX)
        && value.len() == DIGEST_PREFIX.len() + DIGEST_HEX_LEN
        && value[DIGEST_PREFIX.len()..]
            .bytes()
            .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
}

fn exact_ref_bytes(kind: &str, id: &str, revision: u32) -> Vec<u8> {
    format!(
        "prologue-exact-ref-v1\0{{\"kind\":{},\"id\":{},\"revision\":{}}}",
        serde_json::to_string(kind).unwrap_or_default(),
        serde_json::to_string(id).unwrap_or_default(),
        revision
    )
    .into_bytes()
}

fn compare_ref(left: (&str, &str, u32), right: (&str, &str, u32)) -> std::cmp::Ordering {
    left.0
        .cmp(right.0)
        .then_with(|| left.1.cmp(right.1))
        .then_with(|| left.2.cmp(&right.2))
}

fn edge_set_digest(
    snapshot_id: &str,
    bindings: &[(String, u32, String)],
) -> Result<String, StorageError> {
    let snapshot_bytes = exact_ref_bytes(SNAPSHOT_KIND, snapshot_id, 1);
    let count = u32::try_from(bindings.len()).map_err(|_| StorageError::OptionsInvalid)?;
    let mut preimage = EDGE_SET_PREFIX.to_vec();
    preimage.extend_from_slice(&frame(&snapshot_bytes));
    preimage.extend_from_slice(&count.to_be_bytes());
    for (id, revision, digest) in bindings {
        preimage.extend_from_slice(&frame(&exact_ref_bytes(RULE_SET_KIND, id, *revision)));
        preimage.extend_from_slice(&frame(digest.as_bytes()));
    }
    Ok(sha256_digest(&preimage))
}

fn reference_set_digest(
    target_id: &str,
    target_revision: u32,
    snapshot_ids: &[String],
) -> Result<String, StorageError> {
    let target_bytes = exact_ref_bytes(RULE_SET_KIND, target_id, target_revision);
    let count = u32::try_from(snapshot_ids.len()).map_err(|_| StorageError::Corrupt)?;
    let mut preimage = REFERENCE_SET_PREFIX.to_vec();
    preimage.extend_from_slice(&frame(&target_bytes));
    preimage.extend_from_slice(&count.to_be_bytes());
    for snapshot_id in snapshot_ids {
        preimage.extend_from_slice(&frame(&exact_ref_bytes(SNAPSHOT_KIND, snapshot_id, 1)));
    }
    Ok(sha256_digest(&preimage))
}

fn publish_operation_fingerprint(input_fingerprint: &str, edge_set_digest: &str) -> String {
    sha256_digest(&concat(&[
        PUBLISH_OP_PREFIX,
        &frame(input_fingerprint.as_bytes()),
        &frame(edge_set_digest.as_bytes()),
    ]))
}

fn tombstone_operation_fingerprint(
    policy: &str,
    target: &ExactRefWire,
    guard_revision: u32,
    reference_count: u32,
    reference_set_digest: &str,
    commit_input_fingerprint: &str,
) -> String {
    let mut preimage = TOMBSTONE_OP_PREFIX.to_vec();
    preimage.extend_from_slice(&frame(policy.as_bytes()));
    preimage.extend_from_slice(&frame(&exact_ref_bytes(
        &target.kind,
        &target.id,
        target.revision,
    )));
    preimage.extend_from_slice(&guard_revision.to_be_bytes());
    preimage.extend_from_slice(&reference_count.to_be_bytes());
    preimage.extend_from_slice(&frame(reference_set_digest.as_bytes()));
    preimage.extend_from_slice(&frame(commit_input_fingerprint.as_bytes()));
    sha256_digest(&preimage)
}

pub fn legacy_declaration_fingerprint() -> String {
    sha256_digest(&concat(&[
        LEGACY_DECLARATION_PREFIX,
        &frame(b"permission-rule-set"),
        &frame(b"1"),
        &frame(b"CTR-ITEM-12-006"),
        &frame(b"none"),
    ]))
}

pub fn legacy_reference_set_digest(target_id: &str, target_revision: u32) -> String {
    sha256_digest(&concat(&[
        LEGACY_SET_PREFIX,
        &frame(legacy_declaration_fingerprint().as_bytes()),
        &frame(&exact_ref_bytes(RULE_SET_KIND, target_id, target_revision)),
    ]))
}

fn publish_key(snapshot_id: &str) -> String {
    format!("permission-snapshot-publish:{snapshot_id}")
}

fn validate_bindings(
    bindings: &[RuleSetBinding],
) -> Result<Vec<(String, u32, String)>, StorageError> {
    if bindings.len() > MAX_BINDINGS {
        return Err(StorageError::OptionsInvalid);
    }
    let mut sorted = Vec::with_capacity(bindings.len());
    for binding in bindings {
        if binding.rule_set_id.is_empty()
            || binding.rule_set_revision == 0
            || !is_digest(&binding.content_digest)
        {
            return Err(StorageError::OptionsInvalid);
        }
        sorted.push((
            binding.rule_set_id.clone(),
            binding.rule_set_revision,
            binding.content_digest.clone(),
        ));
    }
    for window in sorted.windows(2) {
        let order = compare_ref(
            (RULE_SET_KIND, &window[0].0, window[0].1),
            (RULE_SET_KIND, &window[1].0, window[1].1),
        );
        if order != std::cmp::Ordering::Less {
            return Err(StorageError::OptionsInvalid);
        }
    }
    Ok(sorted)
}

fn read_frame(source: &[u8], offset: usize) -> Result<(&[u8], usize), StorageError> {
    if offset.saturating_add(4) > source.len() {
        return Err(StorageError::Corrupt);
    }
    let length = u32::from_be_bytes([
        source[offset],
        source[offset + 1],
        source[offset + 2],
        source[offset + 3],
    ]) as usize;
    let start = offset + 4;
    let end = start.checked_add(length).ok_or(StorageError::Corrupt)?;
    if end > source.len() {
        return Err(StorageError::Corrupt);
    }
    Ok((&source[start..end], end))
}

struct JsonCursor<'a> {
    bytes: &'a [u8],
    offset: usize,
}

impl<'a> JsonCursor<'a> {
    fn new(bytes: &'a [u8]) -> Self {
        Self { bytes, offset: 0 }
    }

    fn remaining(&self) -> &'a [u8] {
        &self.bytes[self.offset..]
    }

    fn bump(&mut self) -> Result<u8, StorageError> {
        let byte = *self.bytes.get(self.offset).ok_or(StorageError::Corrupt)?;
        self.offset += 1;
        Ok(byte)
    }

    fn peek(&self) -> Result<u8, StorageError> {
        self.bytes
            .get(self.offset)
            .copied()
            .ok_or(StorageError::Corrupt)
    }

    fn expect(&mut self, expected: u8) -> Result<(), StorageError> {
        if self.bump()? != expected {
            return Err(StorageError::Corrupt);
        }
        Ok(())
    }

    fn finished(&self) -> bool {
        self.offset == self.bytes.len()
    }
}

fn hex_nibble(byte: u8) -> Result<u32, StorageError> {
    match byte {
        b'0'..=b'9' => Ok(u32::from(byte - b'0')),
        b'a'..=b'f' => Ok(u32::from(byte - b'a' + 10)),
        b'A'..=b'F' => Ok(u32::from(byte - b'A' + 10)),
        _ => Err(StorageError::Corrupt),
    }
}

fn parse_json_string(cursor: &mut JsonCursor<'_>) -> Result<String, StorageError> {
    cursor.expect(b'"')?;
    let mut output = String::new();
    loop {
        let byte = cursor.bump()?;
        match byte {
            b'"' => return Ok(output),
            0x00..=0x1f => return Err(StorageError::Corrupt),
            b'\\' => match cursor.bump()? {
                b'"' => output.push('"'),
                b'\\' => output.push('\\'),
                b'/' => output.push('/'),
                b'b' => output.push('\u{0008}'),
                b'f' => output.push('\u{000c}'),
                b'n' => output.push('\n'),
                b'r' => output.push('\r'),
                b't' => output.push('\t'),
                b'u' => {
                    let mut code = 0_u32;
                    for _ in 0..4 {
                        code = (code << 4) | hex_nibble(cursor.bump()?)?;
                    }
                    output.push(char::from_u32(code).ok_or(StorageError::Corrupt)?);
                }
                _ => return Err(StorageError::Corrupt),
            },
            _ => {
                if byte < 0x80 {
                    output.push(char::from(byte));
                    continue;
                }
                let width = if byte & 0xe0 == 0xc0 {
                    1
                } else if byte & 0xf0 == 0xe0 {
                    2
                } else if byte & 0xf8 == 0xf0 {
                    3
                } else {
                    return Err(StorageError::Corrupt);
                };
                let mut rest = vec![byte];
                for _ in 0..width {
                    let next = cursor.bump()?;
                    if next & 0xc0 != 0x80 {
                        return Err(StorageError::Corrupt);
                    }
                    rest.push(next);
                }
                output.push_str(std::str::from_utf8(&rest).map_err(|_| StorageError::Corrupt)?);
            }
        }
    }
}

fn parse_json_u64(cursor: &mut JsonCursor<'_>) -> Result<u64, StorageError> {
    let first = cursor.bump()?;
    if first == b'0' {
        if cursor
            .remaining()
            .first()
            .is_some_and(|byte| byte.is_ascii_digit())
        {
            return Err(StorageError::Corrupt);
        }
        return Ok(0);
    }
    if !first.is_ascii_digit() || first == b'+' || first == b'-' {
        return Err(StorageError::Corrupt);
    }
    let mut value = u64::from(first - b'0');
    while cursor
        .remaining()
        .first()
        .is_some_and(|byte| byte.is_ascii_digit())
    {
        let digit = cursor.bump()? - b'0';
        value = value
            .checked_mul(10)
            .and_then(|value| value.checked_add(u64::from(digit)))
            .ok_or(StorageError::Corrupt)?;
    }
    Ok(value)
}

fn parse_json_u32(cursor: &mut JsonCursor<'_>) -> Result<u32, StorageError> {
    u32::try_from(parse_json_u64(cursor)?).map_err(|_| StorageError::Corrupt)
}

fn expect_json_key(cursor: &mut JsonCursor<'_>, key: &str) -> Result<(), StorageError> {
    if parse_json_string(cursor)? != key {
        return Err(StorageError::Corrupt);
    }
    cursor.expect(b':')?;
    Ok(())
}

fn expect_object_open(cursor: &mut JsonCursor<'_>) -> Result<(), StorageError> {
    cursor.expect(b'{')
}

fn expect_object_close(cursor: &mut JsonCursor<'_>) -> Result<(), StorageError> {
    cursor.expect(b'}')
}

fn expect_comma(cursor: &mut JsonCursor<'_>) -> Result<(), StorageError> {
    cursor.expect(b',')
}

fn parse_exact_ref_object(
    cursor: &mut JsonCursor<'_>,
    expected_kind: Option<&str>,
) -> Result<ExactRefWire, StorageError> {
    expect_object_open(cursor)?;
    expect_json_key(cursor, "kind")?;
    let kind = parse_json_string(cursor)?;
    expect_comma(cursor)?;
    expect_json_key(cursor, "id")?;
    let id = parse_json_string(cursor)?;
    expect_comma(cursor)?;
    expect_json_key(cursor, "revision")?;
    let revision = parse_json_u32(cursor)?;
    expect_object_close(cursor)?;
    if id.is_empty() || revision == 0 {
        return Err(StorageError::Corrupt);
    }
    if let Some(expected) = expected_kind {
        if kind != expected {
            return Err(StorageError::Corrupt);
        }
    }
    Ok(ExactRefWire { kind, id, revision })
}

fn parse_owner_object(cursor: &mut JsonCursor<'_>) -> Result<(String, String), StorageError> {
    expect_object_open(cursor)?;
    expect_json_key(cursor, "appId")?;
    let app_id = parse_json_string(cursor)?;
    expect_comma(cursor)?;
    expect_json_key(cursor, "ownerSubjectId")?;
    let owner_subject_id = parse_json_string(cursor)?;
    expect_object_close(cursor)?;
    if app_id.is_empty() || owner_subject_id.is_empty() {
        return Err(StorageError::Corrupt);
    }
    Ok((app_id, owner_subject_id))
}

const MAX_JSON_DEPTH: usize = 64;
const MAX_JSON_OBJECT_KEYS: usize = 1_024;

fn skip_json_number(cursor: &mut JsonCursor<'_>) -> Result<(), StorageError> {
    if cursor.peek()? == b'-' {
        cursor.bump()?;
    }
    let first = cursor.bump()?;
    if first == b'0' {
        // a single zero may be followed by fraction/exponent only
    } else if first.is_ascii_digit() {
        while cursor
            .remaining()
            .first()
            .is_some_and(|byte| byte.is_ascii_digit())
        {
            cursor.bump()?;
        }
    } else {
        return Err(StorageError::Corrupt);
    }
    if cursor.peek() == Ok(b'.') {
        cursor.bump()?;
        let fraction = cursor.bump()?;
        if !fraction.is_ascii_digit() {
            return Err(StorageError::Corrupt);
        }
        while cursor
            .remaining()
            .first()
            .is_some_and(|byte| byte.is_ascii_digit())
        {
            cursor.bump()?;
        }
    }
    if matches!(cursor.peek(), Ok(b'e' | b'E')) {
        cursor.bump()?;
        if matches!(cursor.peek(), Ok(b'+' | b'-')) {
            cursor.bump()?;
        }
        let exponent = cursor.bump()?;
        if !exponent.is_ascii_digit() {
            return Err(StorageError::Corrupt);
        }
        while cursor
            .remaining()
            .first()
            .is_some_and(|byte| byte.is_ascii_digit())
        {
            cursor.bump()?;
        }
    }
    Ok(())
}

fn skip_json_literal(cursor: &mut JsonCursor<'_>, literal: &[u8]) -> Result<(), StorageError> {
    for expected in literal {
        cursor.expect(*expected)?;
    }
    Ok(())
}

fn skip_json_object(cursor: &mut JsonCursor<'_>, depth: usize) -> Result<(), StorageError> {
    expect_object_open(cursor)?;
    if cursor.peek()? == b'}' {
        cursor.bump()?;
        return Ok(());
    }
    let mut seen = std::collections::HashSet::<String>::new();
    loop {
        if seen.len() >= MAX_JSON_OBJECT_KEYS {
            return Err(StorageError::Corrupt);
        }
        let key = parse_json_string(cursor)?;
        if !seen.insert(key) {
            return Err(StorageError::Corrupt);
        }
        cursor.expect(b':')?;
        skip_value(cursor, depth.saturating_add(1))?;
        match cursor.bump()? {
            b',' => {}
            b'}' => return Ok(()),
            _ => return Err(StorageError::Corrupt),
        }
    }
}

fn skip_json_array(cursor: &mut JsonCursor<'_>, depth: usize) -> Result<(), StorageError> {
    cursor.expect(b'[')?;
    if cursor.peek()? == b']' {
        cursor.bump()?;
        return Ok(());
    }
    loop {
        skip_value(cursor, depth.saturating_add(1))?;
        match cursor.bump()? {
            b',' => {}
            b']' => return Ok(()),
            _ => return Err(StorageError::Corrupt),
        }
    }
}

fn skip_value(cursor: &mut JsonCursor<'_>, depth: usize) -> Result<(), StorageError> {
    if depth > MAX_JSON_DEPTH {
        return Err(StorageError::Corrupt);
    }
    match cursor.peek()? {
        b'{' => skip_json_object(cursor, depth),
        b'[' => skip_json_array(cursor, depth),
        b'"' => {
            let _ = parse_json_string(cursor)?;
            Ok(())
        }
        b't' => skip_json_literal(cursor, b"true"),
        b'f' => skip_json_literal(cursor, b"false"),
        b'n' => skip_json_literal(cursor, b"null"),
        b'-' | b'0'..=b'9' => skip_json_number(cursor),
        _ => Err(StorageError::Corrupt),
    }
}

fn parse_rules_array(cursor: &mut JsonCursor<'_>) -> Result<(), StorageError> {
    cursor.expect(b'[')?;
    if cursor.peek()? == b']' {
        cursor.bump()?;
        return Ok(());
    }
    let mut count = 0_usize;
    loop {
        skip_value(cursor, 0)?;
        count += 1;
        if count > MAX_BINDINGS {
            return Err(StorageError::Corrupt);
        }
        match cursor.bump()? {
            b',' => {}
            b']' => return Ok(()),
            _ => return Err(StorageError::Corrupt),
        }
    }
}

fn parse_definition_object(cursor: &mut JsonCursor<'_>) -> Result<ExactRefWire, StorageError> {
    expect_object_open(cursor)?;
    expect_json_key(cursor, "schemaVersion")?;
    if parse_json_u32(cursor)? != 1 {
        return Err(StorageError::Corrupt);
    }
    expect_comma(cursor)?;
    expect_json_key(cursor, "ref")?;
    let nested_ref = parse_exact_ref_object(cursor, Some(RULE_SET_KIND))?;
    expect_comma(cursor)?;
    expect_json_key(cursor, "rules")?;
    parse_rules_array(cursor)?;
    expect_object_close(cursor)?;
    Ok(nested_ref)
}

fn extract_definition_slice_from_snapshot(
    snapshot: &[u8],
) -> Result<(ExactRefWire, &[u8]), StorageError> {
    let mut cursor = JsonCursor::new(snapshot);
    expect_object_open(&mut cursor)?;
    expect_json_key(&mut cursor, "ref")?;
    let snapshot_ref = parse_exact_ref_object(&mut cursor, Some(RULE_SET_KIND))?;
    expect_comma(&mut cursor)?;
    expect_json_key(&mut cursor, "owner")?;
    let _ = parse_owner_object(&mut cursor)?;
    expect_comma(&mut cursor)?;
    expect_json_key(&mut cursor, "state")?;
    if parse_json_string(&mut cursor)? != "active" {
        return Err(StorageError::Corrupt);
    }
    expect_comma(&mut cursor)?;
    expect_json_key(&mut cursor, "fingerprint")?;
    if !is_digest(&parse_json_string(&mut cursor)?) {
        return Err(StorageError::Corrupt);
    }
    expect_comma(&mut cursor)?;
    expect_json_key(&mut cursor, "value")?;
    let definition_start = cursor.offset;
    let nested_ref = parse_definition_object(&mut cursor)?;
    let definition_end = cursor.offset;
    if snapshot_ref != nested_ref {
        return Err(StorageError::Corrupt);
    }
    expect_comma(&mut cursor)?;
    expect_json_key(&mut cursor, "createdAtMs")?;
    let _ = parse_json_u64(&mut cursor)?;
    expect_comma(&mut cursor)?;
    expect_json_key(&mut cursor, "updatedAtMs")?;
    let _ = parse_json_u64(&mut cursor)?;
    expect_object_close(&mut cursor)?;
    if !cursor.finished() {
        return Err(StorageError::Corrupt);
    }
    Ok((nested_ref, &snapshot[definition_start..definition_end]))
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StoredTarget {
    Live {
        revision: u32,
        definition_digest: String,
        nested_ref: ExactRefWire,
    },
    Tombstone {
        revision: u32,
    },
}

fn decode_utf8(bytes: &[u8]) -> Result<&str, StorageError> {
    std::str::from_utf8(bytes).map_err(|_| StorageError::Corrupt)
}

pub fn decode_rule_set_stored_record(bytes: &[u8]) -> Result<StoredTarget, StorageError> {
    if !bytes.starts_with(STORED_RECORD_PREFIX) {
        return Err(StorageError::Corrupt);
    }
    let mut offset = STORED_RECORD_PREFIX.len();
    let (tag, next) = read_frame(bytes, offset)?;
    offset = next;
    let (kind, next) = read_frame(bytes, offset)?;
    offset = next;
    let (version, next) = read_frame(bytes, offset)?;
    offset = next;
    let (nested_codec_id, next) = read_frame(bytes, offset)?;
    offset = next;
    let (nested_codec_version, next) = read_frame(bytes, offset)?;
    offset = next;
    let (nested, next) = read_frame(bytes, offset)?;
    offset = next;
    if offset != bytes.len() {
        return Err(StorageError::Corrupt);
    }
    if decode_utf8(kind)? != RULE_SET_KIND || decode_utf8(version)? != "1" {
        return Err(StorageError::Corrupt);
    }
    match decode_utf8(tag)? {
        "tombstone" => {
            if decode_utf8(nested_codec_version)? != "1" {
                return Err(StorageError::Corrupt);
            }
            Ok(StoredTarget::Tombstone { revision: 0 })
        }
        "live" => {
            if decode_utf8(nested_codec_id)? != SNAPSHOT_NESTED_CODEC_ID
                || decode_utf8(nested_codec_version)? != "1"
            {
                return Err(StorageError::Corrupt);
            }
            let (nested_ref, definition_slice) = extract_definition_slice_from_snapshot(nested)?;
            let mut preimage = DEFINITION_PREFIX.to_vec();
            preimage.extend_from_slice(definition_slice);
            Ok(StoredTarget::Live {
                revision: nested_ref.revision,
                definition_digest: sha256_digest(&preimage),
                nested_ref,
            })
        }
        _ => Err(StorageError::Corrupt),
    }
}

pub fn definition_content_digest_from_stored_record(bytes: &[u8]) -> Result<String, StorageError> {
    match decode_rule_set_stored_record(bytes)? {
        StoredTarget::Live {
            definition_digest, ..
        } => Ok(definition_digest),
        StoredTarget::Tombstone { .. } => Err(StorageError::NotFound),
    }
}

fn prove_live_target(
    transaction: &Transaction<'_>,
    owner_digest: &str,
    binding: &(String, u32, String),
) -> Result<(u32, String), StorageError> {
    let record = get_record_in_transaction(transaction, owner_digest, RULE_SET_KIND, &binding.0)?;
    let Some(record) = record else {
        return Err(StorageError::NotFound);
    };
    if record.deleted {
        return Err(StorageError::NotFound);
    }
    if record.codec_id != RULE_SET_STORED_CODEC_ID || record.codec_version != RULE_SET_CODEC_VERSION
    {
        return Err(StorageError::Corrupt);
    }
    let value = record.value.as_deref().ok_or(StorageError::Corrupt)?;
    let value_digest = record.value_digest.clone().ok_or(StorageError::Corrupt)?;
    if sha256_digest(value) != value_digest {
        return Err(StorageError::Corrupt);
    }
    match decode_rule_set_stored_record(value)? {
        StoredTarget::Tombstone { .. } => Err(StorageError::NotFound),
        StoredTarget::Live {
            nested_ref,
            definition_digest,
            ..
        } => {
            if nested_ref.id != binding.0 {
                return Err(StorageError::Corrupt);
            }
            if record.revision != binding.1 || nested_ref.revision != binding.1 {
                return Err(StorageError::RevisionConflict {
                    current_revision: record.revision,
                });
            }
            if definition_digest != binding.2 {
                return Err(StorageError::OptionsInvalid);
            }
            Ok((record.revision, value_digest))
        }
    }
}

fn load_marker(
    transaction: &Transaction<'_>,
    owner_digest: &str,
    snapshot_id: &str,
) -> Result<Option<(String, u32, String, String)>, StorageError> {
    transaction
        .query_row(
            "SELECT snapshot_value_digest, edge_count, edge_set_digest, publication_input_fingerprint
             FROM permission_snapshot_publications
             WHERE owner_digest = ?1 AND snapshot_id = ?2 AND snapshot_revision = 1",
            params![owner_digest, snapshot_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    u32::try_from(row.get::<_, i64>(1)?).map_err(|_| rusqlite::Error::InvalidQuery)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                ))
            },
        )
        .optional()
        .map_err(|_| StorageError::Unavailable)
}

fn load_edges(
    transaction: &Transaction<'_>,
    owner_digest: &str,
    snapshot_id: &str,
) -> Result<Vec<(String, u32, String)>, StorageError> {
    let mut statement = transaction
        .prepare(
            "SELECT rule_set_id, rule_set_revision, rule_set_content_digest
             FROM permission_snapshot_rule_set_edges
             WHERE owner_digest = ?1 AND snapshot_id = ?2 AND snapshot_revision = 1",
        )
        .map_err(|_| StorageError::Unavailable)?;
    let mut rows = statement
        .query_map(params![owner_digest, snapshot_id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                u32::try_from(row.get::<_, i64>(1)?).map_err(|_| rusqlite::Error::InvalidQuery)?,
                row.get::<_, String>(2)?,
            ))
        })
        .map_err(|_| StorageError::Unavailable)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| StorageError::Unavailable)?;
    rows.sort_by(|left, right| {
        compare_ref(
            (RULE_SET_KIND, &left.0, left.1),
            (RULE_SET_KIND, &right.0, right.1),
        )
    });
    Ok(rows)
}

fn snapshots_for_target(
    transaction: &Transaction<'_>,
    owner_digest: &str,
    rule_set_id: &str,
    rule_set_revision: u32,
) -> Result<Vec<String>, StorageError> {
    let mut statement = transaction
        .prepare(
            "SELECT snapshot_id FROM permission_snapshot_rule_set_edges
             WHERE owner_digest = ?1 AND rule_set_id = ?2 AND rule_set_revision = ?3",
        )
        .map_err(|_| StorageError::Unavailable)?;
    let mut rows = statement
        .query_map(
            params![
                owner_digest,
                rule_set_id,
                to_i64(u64::from(rule_set_revision))?
            ],
            |row| row.get::<_, String>(0),
        )
        .map_err(|_| StorageError::Unavailable)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| StorageError::Unavailable)?;
    rows.sort();
    Ok(rows)
}

fn load_guard_revision(
    transaction: &Transaction<'_>,
    owner_digest: &str,
    rule_set_id: &str,
    rule_set_revision: u32,
) -> Result<u32, StorageError> {
    let current: Option<i64> = transaction
        .query_row(
            "SELECT guard_revision FROM permission_rule_set_reference_guards
             WHERE owner_digest = ?1 AND rule_set_id = ?2 AND rule_set_revision = ?3",
            params![
                owner_digest,
                rule_set_id,
                to_i64(u64::from(rule_set_revision))?
            ],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| StorageError::Unavailable)?;
    match current {
        None => Ok(0),
        Some(value) => u32::try_from(value).map_err(|_| StorageError::Corrupt),
    }
}

fn increment_guard(
    transaction: &Transaction<'_>,
    owner_digest: &str,
    rule_set_id: &str,
    rule_set_revision: u32,
) -> Result<u32, StorageError> {
    let current = load_guard_revision(transaction, owner_digest, rule_set_id, rule_set_revision)?;
    let next = current.checked_add(1).ok_or(StorageError::OptionsInvalid)?;
    if next == 0 {
        return Err(StorageError::OptionsInvalid);
    }
    transaction
        .execute(
            "INSERT INTO permission_rule_set_reference_guards
             (owner_digest, rule_set_id, rule_set_revision, guard_revision)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(owner_digest, rule_set_id, rule_set_revision) DO UPDATE SET
               guard_revision = excluded.guard_revision",
            params![
                owner_digest,
                rule_set_id,
                to_i64(u64::from(rule_set_revision))?,
                to_i64(u64::from(next))?
            ],
        )
        .map_err(|_| StorageError::Unavailable)?;
    Ok(next)
}

fn current_guard(
    transaction: &Transaction<'_>,
    owner_digest: &str,
    target_id: &str,
    target_revision: u32,
) -> Result<GuardSnapshot, StorageError> {
    let mut snapshots =
        snapshots_for_target(transaction, owner_digest, target_id, target_revision)?;
    snapshots.sort();
    let count = u32::try_from(snapshots.len()).map_err(|_| StorageError::Corrupt)?;
    Ok(GuardSnapshot {
        target_ref: ExactRefWire {
            kind: RULE_SET_KIND.to_owned(),
            id: target_id.to_owned(),
            revision: target_revision,
        },
        guard_revision: load_guard_revision(transaction, owner_digest, target_id, target_revision)?,
        reference_count: count,
        reference_set_digest: reference_set_digest(target_id, target_revision, &snapshots)?,
    })
}

fn lookup_matching_atomic_receipt(
    transaction: &Transaction<'_>,
    owner_digest: &str,
    snapshot_id: &str,
    expected: Option<(&str, &str)>,
    marker_input_fingerprint: &str,
) -> Result<AtomicReceipt, StorageError> {
    if let Some((key, fingerprint)) = expected {
        let Some((retained_fingerprint, receipt_json)) =
            lookup_idempotency(transaction, owner_digest, ATOMIC_OPERATION, key)?
        else {
            return Err(StorageError::Corrupt);
        };
        if retained_fingerprint != fingerprint {
            return Err(StorageError::IdempotencyConflict);
        }
        let receipt: AtomicReceipt =
            serde_json::from_str(&receipt_json).map_err(|_| StorageError::Corrupt)?;
        return Ok(receipt);
    }
    let mut found = None;
    for (key, fingerprint, receipt_json) in
        list_commit_receipts_in_transaction(transaction, owner_digest)?
    {
        let receipt: AtomicReceipt =
            serde_json::from_str(&receipt_json).map_err(|_| StorageError::Corrupt)?;
        if receipt.kind == SNAPSHOT_KIND && receipt.id == snapshot_id {
            if fingerprint != marker_input_fingerprint || found.is_some() {
                return Err(StorageError::Corrupt);
            }
            let _ = key;
            found = Some(receipt);
        }
    }
    found.ok_or(StorageError::Corrupt)
}

fn verify_published_truth(
    transaction: &Transaction<'_>,
    owner_digest: &str,
    snapshot_id: &str,
    expected_specialized_fingerprint: Option<&str>,
    expected_atomic: Option<(&str, &str)>,
) -> Result<PublishResponse, StorageError> {
    let marker =
        load_marker(transaction, owner_digest, snapshot_id)?.ok_or(StorageError::Corrupt)?;
    let record = get_record_in_transaction(transaction, owner_digest, SNAPSHOT_KIND, snapshot_id)?
        .ok_or(StorageError::Corrupt)?;
    if record.deleted || record.revision != 1 {
        return Err(StorageError::Corrupt);
    }
    if record.codec_id != SNAPSHOT_CODEC_ID || record.codec_version != SNAPSHOT_CODEC_VERSION {
        return Err(StorageError::Corrupt);
    }
    let value = record.value.ok_or(StorageError::Corrupt)?;
    let value_digest = record.value_digest.ok_or(StorageError::Corrupt)?;
    let actual_hash = sha256_digest(&value);
    if value_digest != marker.0 || actual_hash != value_digest {
        return Err(StorageError::Corrupt);
    }
    let edges = load_edges(transaction, owner_digest, snapshot_id)?;
    if u32::try_from(edges.len()).map_err(|_| StorageError::Corrupt)? != marker.1 {
        return Err(StorageError::Corrupt);
    }
    let computed = edge_set_digest(snapshot_id, &edges)?;
    if computed != marker.2 {
        return Err(StorageError::Corrupt);
    }
    let specialized = lookup_idempotency(
        transaction,
        owner_digest,
        PUBLISH_OPERATION,
        &publish_key(snapshot_id),
    )?
    .ok_or(StorageError::Corrupt)?;
    if let Some(expected) = expected_specialized_fingerprint {
        if specialized.0 != expected {
            return Err(StorageError::IdempotencyConflict);
        }
    }
    let response: PublishResponse =
        serde_json::from_str(&specialized.1).map_err(|_| StorageError::Corrupt)?;
    if response.edge_count != marker.1
        || response.edge_set_digest != marker.2
        || response.edge_count != u32::try_from(edges.len()).map_err(|_| StorageError::Corrupt)?
        || response.edge_set_digest != computed
    {
        return Err(StorageError::Corrupt);
    }
    if response.store_receipt.r#ref.kind != SNAPSHOT_KIND
        || response.store_receipt.r#ref.id != snapshot_id
        || response.store_receipt.r#ref.revision != 1
        || response.store_receipt.previous_revision != 0
        || response.store_receipt.revision != 1
        || response.store_receipt.input_fingerprint != marker.3
        || response.store_receipt.value_digest != value_digest
    {
        return Err(StorageError::Corrupt);
    }
    let atomic = lookup_matching_atomic_receipt(
        transaction,
        owner_digest,
        snapshot_id,
        expected_atomic,
        &marker.3,
    )?;
    if atomic.kind != SNAPSHOT_KIND
        || atomic.id != snapshot_id
        || atomic.previous_revision != 0
        || atomic.revision != 1
        || atomic.revision != response.store_receipt.revision
        || atomic.previous_revision != response.store_receipt.previous_revision
        || atomic.value_digest.as_deref() != Some(value_digest.as_str())
        || atomic.value_digest.as_deref() != Some(response.store_receipt.value_digest.as_str())
    {
        return Err(StorageError::Corrupt);
    }
    let _ = value;
    Ok(response)
}

pub fn publish(
    store: &SqliteStore,
    request: PublishRequest<'_>,
) -> Result<PublishResponse, StorageError> {
    publish_with_host_clock(store, request, true)
}

pub fn publish_with_host_clock(
    store: &SqliteStore,
    request: PublishRequest<'_>,
    host_clock_matches: bool,
) -> Result<PublishResponse, StorageError> {
    if request.owner_digest.is_empty()
        || request.commit.kind != SNAPSHOT_KIND
        || request.commit.id.is_empty()
        || request.commit.expected_revision != 0
        || request.commit.value.is_empty()
        || request.commit.value.len() > MAX_VALUE_BYTES
        || request.commit.codec_id != SNAPSHOT_CODEC_ID
        || request.commit.codec_version != SNAPSHOT_CODEC_VERSION
        || request.commit.idempotency_key.is_empty()
        || !is_digest(request.commit.input_fingerprint)
    {
        return Err(StorageError::OptionsInvalid);
    }
    let bindings = validate_bindings(request.bindings)?;
    let value_digest = sha256_digest(request.commit.value);
    let edge_digest = edge_set_digest(request.commit.id, &bindings)?;
    let operation_fingerprint =
        publish_operation_fingerprint(request.commit.input_fingerprint, &edge_digest);
    let specialized_key = publish_key(request.commit.id);

    store.immediate(|transaction| {
        if let Some((fingerprint, receipt_json)) = lookup_idempotency(
            transaction,
            request.owner_digest,
            PUBLISH_OPERATION,
            &specialized_key,
        )? {
            if fingerprint != operation_fingerprint {
                return Err(StorageError::IdempotencyConflict);
            }
            let replayed = verify_published_truth(
                transaction,
                request.owner_digest,
                request.commit.id,
                Some(&operation_fingerprint),
                Some((request.commit.idempotency_key, request.commit.input_fingerprint)),
            )?;
            let parsed: PublishResponse =
                serde_json::from_str(&receipt_json).map_err(|_| StorageError::Corrupt)?;
            if parsed != replayed {
                return Err(StorageError::Corrupt);
            }
            return Ok(replayed);
        }
        if lookup_idempotency(
            transaction,
            request.owner_digest,
            ATOMIC_OPERATION,
            request.commit.idempotency_key,
        )?
        .is_some()
        {
            return Err(StorageError::Corrupt);
        }
        if !host_clock_matches {
            return Err(StorageError::ClockUnsafe);
        }

        assert_mutation_clock(transaction, request.owner_digest, request.clock)?;

        for binding in &bindings {
            prove_live_target(transaction, request.owner_digest, binding)?;
        }

        let existing =
            get_record_in_transaction(transaction, request.owner_digest, SNAPSHOT_KIND, request.commit.id)?;
        let marker = load_marker(transaction, request.owner_digest, request.commit.id)?;
        if existing.is_some() || marker.is_some() {
            return Err(StorageError::Corrupt);
        }

        upsert_record_in_transaction(
            transaction,
            request.owner_digest,
            SNAPSHOT_KIND,
            request.commit.id,
            1,
            SNAPSHOT_CODEC_ID,
            SNAPSHOT_CODEC_VERSION,
            Some(request.commit.value),
            Some(&value_digest),
            false,
        )?;
        trip(RelationFailpoint::AfterSnapshotRow)?;
        trip(RelationFailpoint::SqlFaultAfterRow)?;
        trip(RelationFailpoint::AbortAfterRow)?;

        transaction
            .execute(
                "INSERT INTO permission_snapshot_publications
                 (owner_digest, snapshot_id, snapshot_revision, snapshot_value_digest, edge_count, edge_set_digest, publication_input_fingerprint)
                 VALUES (?1, ?2, 1, ?3, ?4, ?5, ?6)
                 ON CONFLICT(owner_digest, snapshot_id, snapshot_revision) DO UPDATE SET
                   snapshot_value_digest = excluded.snapshot_value_digest,
                   edge_count = excluded.edge_count,
                   edge_set_digest = excluded.edge_set_digest,
                   publication_input_fingerprint = excluded.publication_input_fingerprint",
                params![
                    request.owner_digest,
                    request.commit.id,
                    value_digest,
                    to_i64(u64::from(u32::try_from(bindings.len()).map_err(|_| StorageError::OptionsInvalid)?))?,
                    edge_digest,
                    request.commit.input_fingerprint
                ],
            )
            .map_err(|_| StorageError::Unavailable)?;
        trip(RelationFailpoint::AfterMarker)?;

        let mut changed_targets = Vec::new();
        for binding in &bindings {
            let existed: Option<String> = transaction
                .query_row(
                    "SELECT rule_set_content_digest FROM permission_snapshot_rule_set_edges
                     WHERE owner_digest = ?1 AND snapshot_id = ?2 AND snapshot_revision = 1
                       AND rule_set_id = ?3 AND rule_set_revision = ?4",
                    params![
                        request.owner_digest,
                        request.commit.id,
                        binding.0,
                        to_i64(u64::from(binding.1))?
                    ],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|_| StorageError::Unavailable)?;
            match existed {
                Some(digest) if digest == binding.2 => {}
                Some(_) => return Err(StorageError::Corrupt),
                None => {
                    transaction
                        .execute(
                            "INSERT INTO permission_snapshot_rule_set_edges
                             (owner_digest, snapshot_id, snapshot_revision, rule_set_id, rule_set_revision, rule_set_content_digest)
                             VALUES (?1, ?2, 1, ?3, ?4, ?5)",
                            params![
                                request.owner_digest,
                                request.commit.id,
                                binding.0,
                                to_i64(u64::from(binding.1))?,
                                binding.2
                            ],
                        )
                        .map_err(|_| StorageError::Unavailable)?;
                    if !changed_targets.iter().any(|(id, revision)| id == &binding.0 && *revision == binding.1)
                    {
                        changed_targets.push((binding.0.clone(), binding.1));
                    }
                }
            }
        }
        trip(RelationFailpoint::AfterEdges)?;

        for (id, revision) in &changed_targets {
            increment_guard(transaction, request.owner_digest, id, *revision)?;
        }
        trip(RelationFailpoint::AfterGuards)?;

        let store_receipt = StoreReceipt {
            r#ref: ExactRefWire {
                kind: SNAPSHOT_KIND.to_owned(),
                id: request.commit.id.to_owned(),
                revision: 1,
            },
            previous_revision: 0,
            revision: 1,
            input_fingerprint: request.commit.input_fingerprint.to_owned(),
            value_digest: value_digest.clone(),
        };
        let response = PublishResponse {
            store_receipt,
            edge_count: u32::try_from(bindings.len()).map_err(|_| StorageError::OptionsInvalid)?,
            edge_set_digest: edge_digest,
        };
        let specialized_json =
            serde_json::to_string(&response).map_err(|_| StorageError::Corrupt)?;
        insert_idempotency(
            transaction,
            request.owner_digest,
            PUBLISH_OPERATION,
            &specialized_key,
            &operation_fingerprint,
            &specialized_json,
        )?;
        let atomic_receipt = AtomicReceipt {
            kind: SNAPSHOT_KIND.to_owned(),
            id: request.commit.id.to_owned(),
            previous_revision: 0,
            revision: 1,
            value_digest: Some(value_digest),
        };
        let atomic_json =
            serde_json::to_string(&atomic_receipt).map_err(|_| StorageError::Corrupt)?;
        insert_idempotency(
            transaction,
            request.owner_digest,
            ATOMIC_OPERATION,
            request.commit.idempotency_key,
            request.commit.input_fingerprint,
            &atomic_json,
        )?;
        trip(RelationFailpoint::AfterReceipts)?;
        Ok(response)
    })
}

pub fn get(
    store: &SqliteStore,
    owner_digest: &str,
    snapshot_id: &str,
) -> Result<GetResponse, StorageError> {
    if owner_digest.is_empty() || snapshot_id.is_empty() {
        return Err(StorageError::OptionsInvalid);
    }
    store.immediate(|transaction| {
        let Some(marker) = load_marker(transaction, owner_digest, snapshot_id)? else {
            return Err(StorageError::NotFound);
        };
        let record =
            get_record_in_transaction(transaction, owner_digest, SNAPSHOT_KIND, snapshot_id)?
                .ok_or(StorageError::Corrupt)?;
        if record.deleted || record.revision != 1 {
            return Err(StorageError::Corrupt);
        }
        if record.codec_id != SNAPSHOT_CODEC_ID || record.codec_version != SNAPSHOT_CODEC_VERSION {
            return Err(StorageError::Corrupt);
        }
        let value = record.value.ok_or(StorageError::Corrupt)?;
        let value_digest = record.value_digest.ok_or(StorageError::Corrupt)?;
        if value_digest != marker.0 || sha256_digest(&value) != value_digest {
            return Err(StorageError::Corrupt);
        }
        let edges = load_edges(transaction, owner_digest, snapshot_id)?;
        if u32::try_from(edges.len()).map_err(|_| StorageError::Corrupt)? != marker.1 {
            return Err(StorageError::Corrupt);
        }
        let computed = edge_set_digest(snapshot_id, &edges)?;
        if computed != marker.2 {
            return Err(StorageError::Corrupt);
        }
        verify_published_truth(transaction, owner_digest, snapshot_id, None, None)?;
        Ok(GetResponse {
            snapshot: SnapshotWire {
                r#ref: ExactRefWire {
                    kind: SNAPSHOT_KIND.to_owned(),
                    id: snapshot_id.to_owned(),
                    revision: 1,
                },
                codec_id: record.codec_id,
                codec_version: record.codec_version,
                value,
                value_digest,
            },
            rule_set_bindings: edges
                .into_iter()
                .map(|(id, revision, digest)| BindingWire {
                    rule_set_ref: ExactRefWire {
                        kind: RULE_SET_KIND.to_owned(),
                        id,
                        revision,
                    },
                    content_digest: digest,
                })
                .collect(),
            edge_count: marker.1,
            edge_set_digest: marker.2,
        })
    })
}

pub fn inspect(
    store: &SqliteStore,
    owner_digest: &str,
    target_id: &str,
    target_revision: u32,
) -> Result<GuardSnapshot, StorageError> {
    if owner_digest.is_empty() || target_id.is_empty() || target_revision == 0 {
        return Err(StorageError::OptionsInvalid);
    }
    store.immediate(|transaction| {
        current_guard(transaction, owner_digest, target_id, target_revision)
    })
}

fn write_specialized_tombstone(
    transaction: &Transaction<'_>,
    owner_digest: &str,
    key: &str,
    fingerprint: &str,
    response: &TombstoneResponse,
) -> Result<(), StorageError> {
    let json = serde_json::to_string(response).map_err(|_| StorageError::Corrupt)?;
    insert_idempotency(
        transaction,
        owner_digest,
        TOMBSTONE_OPERATION,
        key,
        fingerprint,
        &json,
    )
}

fn prove_current_rule_set_row(
    record: &crate::atomic::AtomicRecordRow,
    expected_revision: Option<u32>,
    expected_digest: Option<&str>,
) -> Result<(), StorageError> {
    if record.codec_id != RULE_SET_STORED_CODEC_ID || record.codec_version != RULE_SET_CODEC_VERSION
    {
        return Err(StorageError::Corrupt);
    }
    let value = record.value.as_deref().ok_or(StorageError::Corrupt)?;
    let value_digest = record
        .value_digest
        .as_deref()
        .ok_or(StorageError::Corrupt)?;
    if sha256_digest(value) != value_digest {
        return Err(StorageError::Corrupt);
    }
    let _ = decode_rule_set_stored_record(value)?;
    if let Some(revision) = expected_revision {
        if record.revision != revision {
            return Err(StorageError::Corrupt);
        }
    }
    if let Some(digest) = expected_digest {
        if value_digest != digest {
            return Err(StorageError::Corrupt);
        }
    }
    Ok(())
}

fn replay_tombstone(
    transaction: &Transaction<'_>,
    owner_digest: &str,
    request: &TombstoneRequest<'_>,
    fingerprint: &str,
    retained_fingerprint: &str,
    receipt_json: &str,
) -> Result<TombstoneResponse, StorageError> {
    if retained_fingerprint != fingerprint {
        return Err(StorageError::IdempotencyConflict);
    }
    let response: TombstoneResponse =
        serde_json::from_str(receipt_json).map_err(|_| StorageError::Corrupt)?;
    let atomic = lookup_idempotency(
        transaction,
        owner_digest,
        ATOMIC_OPERATION,
        request.commit.idempotency_key,
    )?;
    match &response {
        TombstoneResponse::Committed {
            store_receipt,
            committed_guard,
        } => {
            let Some((atomic_fingerprint, atomic_json)) = atomic else {
                return Err(StorageError::Corrupt);
            };
            if atomic_fingerprint != request.commit.input_fingerprint {
                return Err(StorageError::IdempotencyConflict);
            }
            let receipt: AtomicReceipt =
                serde_json::from_str(&atomic_json).map_err(|_| StorageError::Corrupt)?;
            let Some(atomic_digest) = receipt.value_digest.as_deref() else {
                return Err(StorageError::Corrupt);
            };
            let expected_previous = request.commit.expected_revision;
            let expected_revision = expected_previous
                .checked_add(1)
                .ok_or(StorageError::Corrupt)?;
            let request_value_digest = sha256_digest(request.commit.value);
            if committed_guard != &request.prepared
                || request.prepared.target_ref.kind != RULE_SET_KIND
                || request.prepared.target_ref.id != request.commit.id
                || request.prepared.target_ref.revision != expected_previous
                || receipt.kind != RULE_SET_KIND
                || receipt.id != request.commit.id
                || receipt.previous_revision != expected_previous
                || receipt.revision != expected_revision
                || store_receipt.r#ref.kind != RULE_SET_KIND
                || store_receipt.r#ref.id != request.commit.id
                || store_receipt.r#ref.revision != expected_revision
                || store_receipt.revision != expected_revision
                || store_receipt.previous_revision != expected_previous
                || store_receipt.input_fingerprint != request.commit.input_fingerprint
                || store_receipt.value_digest != atomic_digest
                || store_receipt.value_digest != request_value_digest
                || atomic_digest != request_value_digest
                || atomic_fingerprint != request.commit.input_fingerprint
            {
                return Err(StorageError::Corrupt);
            }
            let current = get_record_in_transaction(
                transaction,
                owner_digest,
                RULE_SET_KIND,
                request.commit.id,
            )?;
            match current {
                None => return Err(StorageError::Corrupt),
                Some(record) if record.revision < store_receipt.revision => {
                    return Err(StorageError::Corrupt);
                }
                Some(record) if record.revision == store_receipt.revision => {
                    if record.deleted {
                        return Err(StorageError::Corrupt);
                    }
                    prove_current_rule_set_row(
                        &record,
                        Some(store_receipt.revision),
                        Some(store_receipt.value_digest.as_str()),
                    )?;
                }
                Some(record) => {
                    prove_current_rule_set_row(&record, None, None)?;
                }
            }
        }
        _ => {
            if atomic.is_some() {
                return Err(StorageError::Corrupt);
            }
        }
    }
    Ok(response)
}

pub fn tombstone(
    store: &SqliteStore,
    request: TombstoneRequest<'_>,
) -> Result<TombstoneResponse, StorageError> {
    tombstone_with_host_clock(store, request, true)
}

pub fn tombstone_with_host_clock(
    store: &SqliteStore,
    request: TombstoneRequest<'_>,
    host_clock_matches: bool,
) -> Result<TombstoneResponse, StorageError> {
    if request.owner_digest.is_empty()
        || request.policy.is_empty()
        || request.prepared.target_ref.kind != RULE_SET_KIND
        || request.prepared.target_ref.id.is_empty()
        || request.prepared.target_ref.revision == 0
        || !is_digest(&request.prepared.reference_set_digest)
        || request.commit.kind != RULE_SET_KIND
        || request.commit.id != request.prepared.target_ref.id
        || request.commit.expected_revision != request.prepared.target_ref.revision
        || request.commit.value.is_empty()
        || request.commit.codec_id != RULE_SET_STORED_CODEC_ID
        || request.commit.codec_version != RULE_SET_CODEC_VERSION
        || request.commit.idempotency_key.is_empty()
        || !is_digest(request.commit.input_fingerprint)
    {
        return Err(StorageError::OptionsInvalid);
    }
    let fingerprint = tombstone_operation_fingerprint(
        request.policy,
        &request.prepared.target_ref,
        request.prepared.guard_revision,
        request.prepared.reference_count,
        &request.prepared.reference_set_digest,
        request.commit.input_fingerprint,
    );

    store.immediate(|transaction| {
        if let Some((retained_fingerprint, receipt_json)) = lookup_idempotency(
            transaction,
            request.owner_digest,
            TOMBSTONE_OPERATION,
            request.commit.idempotency_key,
        )? {
            if retained_fingerprint != fingerprint {
                return Err(StorageError::IdempotencyConflict);
            }
            return replay_tombstone(
                transaction,
                request.owner_digest,
                &request,
                &fingerprint,
                &retained_fingerprint,
                &receipt_json,
            );
        }

        let existing_atomic = lookup_idempotency(
            transaction,
            request.owner_digest,
            ATOMIC_OPERATION,
            request.commit.idempotency_key,
        )?;

        let is_legacy = request.prepared.guard_revision == 0
            && request.prepared.reference_count == 0
            && request.prepared.reference_set_digest
                == legacy_reference_set_digest(
                    &request.prepared.target_ref.id,
                    request.prepared.target_ref.revision,
                );
        let current_edges = snapshots_for_target(
            transaction,
            request.owner_digest,
            &request.prepared.target_ref.id,
            request.prepared.target_ref.revision,
        )?;
        let current_head = load_guard_revision(
            transaction,
            request.owner_digest,
            &request.prepared.target_ref.id,
            request.prepared.target_ref.revision,
        )?;

        if is_legacy {
            if !current_edges.is_empty() || current_head != 0 {
                let response = TombstoneResponse::GuardChanged;
                write_specialized_tombstone(
                    transaction,
                    request.owner_digest,
                    request.commit.idempotency_key,
                    &fingerprint,
                    &response,
                )?;
                return Ok(response);
            }
            if let Some((atomic_fingerprint, atomic_json)) = existing_atomic {
                if atomic_fingerprint != request.commit.input_fingerprint {
                    return Err(StorageError::IdempotencyConflict);
                }
                let receipt: AtomicReceipt =
                    serde_json::from_str(&atomic_json).map_err(|_| StorageError::Corrupt)?;
                let Some(value_digest) = receipt.value_digest.clone() else {
                    return Err(StorageError::Corrupt);
                };
                if receipt.kind != RULE_SET_KIND || receipt.id != request.commit.id {
                    return Err(StorageError::Corrupt);
                }
                let current = get_record_in_transaction(
                    transaction,
                    request.owner_digest,
                    RULE_SET_KIND,
                    request.commit.id,
                )?;
                match current {
                    None => return Err(StorageError::Corrupt),
                    Some(record) if record.revision < receipt.revision => {
                        return Err(StorageError::Corrupt);
                    }
                    Some(record) if record.revision == receipt.revision => {
                        if record.deleted {
                            return Err(StorageError::Corrupt);
                        }
                        prove_current_rule_set_row(
                            &record,
                            Some(receipt.revision),
                            Some(value_digest.as_str()),
                        )?;
                    }
                    Some(record) => {
                        prove_current_rule_set_row(&record, None, None)?;
                    }
                }
                let response = TombstoneResponse::Committed {
                    store_receipt: StoreReceipt {
                        r#ref: ExactRefWire {
                            kind: RULE_SET_KIND.to_owned(),
                            id: request.commit.id.to_owned(),
                            revision: receipt.revision,
                        },
                        previous_revision: receipt.previous_revision,
                        revision: receipt.revision,
                        input_fingerprint: request.commit.input_fingerprint.to_owned(),
                        value_digest,
                    },
                    committed_guard: request.prepared.clone(),
                };
                write_specialized_tombstone(
                    transaction,
                    request.owner_digest,
                    request.commit.idempotency_key,
                    &fingerprint,
                    &response,
                )?;
                return Ok(response);
            }
            if !host_clock_matches {
                return Err(StorageError::ClockUnsafe);
            }
            assert_mutation_clock(transaction, request.owner_digest, request.clock)?;
            return commit_tombstone_row(
                transaction,
                &request,
                &fingerprint,
                request.prepared.clone(),
            );
        }

        if existing_atomic.is_some() {
            return Err(StorageError::Corrupt);
        }
        if !host_clock_matches {
            return Err(StorageError::ClockUnsafe);
        }
        assert_mutation_clock(transaction, request.owner_digest, request.clock)?;

        let current = get_record_in_transaction(
            transaction,
            request.owner_digest,
            RULE_SET_KIND,
            request.commit.id,
        )?;
        match &current {
            None => {
                let response = TombstoneResponse::ResourceConflict {
                    current_revision: 0,
                };
                write_specialized_tombstone(
                    transaction,
                    request.owner_digest,
                    request.commit.idempotency_key,
                    &fingerprint,
                    &response,
                )?;
                return Ok(response);
            }
            Some(record) if record.deleted => {
                let response = TombstoneResponse::TargetTombstoned;
                write_specialized_tombstone(
                    transaction,
                    request.owner_digest,
                    request.commit.idempotency_key,
                    &fingerprint,
                    &response,
                )?;
                return Ok(response);
            }
            Some(record) => {
                if record.codec_id != RULE_SET_STORED_CODEC_ID
                    || record.codec_version != RULE_SET_CODEC_VERSION
                {
                    return Err(StorageError::Corrupt);
                }
                let bytes = record.value.as_deref().ok_or(StorageError::Corrupt)?;
                let value_digest = record
                    .value_digest
                    .as_deref()
                    .ok_or(StorageError::Corrupt)?;
                if sha256_digest(bytes) != value_digest {
                    return Err(StorageError::Corrupt);
                }
                match decode_rule_set_stored_record(bytes)? {
                    StoredTarget::Tombstone { .. } => {
                        let response = TombstoneResponse::TargetTombstoned;
                        write_specialized_tombstone(
                            transaction,
                            request.owner_digest,
                            request.commit.idempotency_key,
                            &fingerprint,
                            &response,
                        )?;
                        return Ok(response);
                    }
                    StoredTarget::Live { .. } => {
                        if record.revision != request.prepared.target_ref.revision {
                            let response = TombstoneResponse::ResourceConflict {
                                current_revision: record.revision,
                            };
                            write_specialized_tombstone(
                                transaction,
                                request.owner_digest,
                                request.commit.idempotency_key,
                                &fingerprint,
                                &response,
                            )?;
                            return Ok(response);
                        }
                    }
                }
            }
        }

        let live_guard = current_guard(
            transaction,
            request.owner_digest,
            &request.prepared.target_ref.id,
            request.prepared.target_ref.revision,
        )?;
        if live_guard.guard_revision != request.prepared.guard_revision
            || live_guard.reference_count != request.prepared.reference_count
            || live_guard.reference_set_digest != request.prepared.reference_set_digest
        {
            let response = TombstoneResponse::GuardChanged;
            write_specialized_tombstone(
                transaction,
                request.owner_digest,
                request.commit.idempotency_key,
                &fingerprint,
                &response,
            )?;
            return Ok(response);
        }
        if request.policy == "deny_while_referenced" && live_guard.reference_count > 0 {
            let response = TombstoneResponse::ReferencesPresent {
                reference_count: live_guard.reference_count,
            };
            write_specialized_tombstone(
                transaction,
                request.owner_digest,
                request.commit.idempotency_key,
                &fingerprint,
                &response,
            )?;
            return Ok(response);
        }
        commit_tombstone_row(transaction, &request, &fingerprint, live_guard)
    })
}

fn commit_tombstone_row(
    transaction: &Transaction<'_>,
    request: &TombstoneRequest<'_>,
    fingerprint: &str,
    committed_guard: GuardSnapshot,
) -> Result<TombstoneResponse, StorageError> {
    let revision = request
        .commit
        .expected_revision
        .checked_add(1)
        .ok_or(StorageError::OptionsInvalid)?;
    let value_digest = sha256_digest(request.commit.value);
    upsert_record_in_transaction(
        transaction,
        request.owner_digest,
        RULE_SET_KIND,
        request.commit.id,
        revision,
        request.commit.codec_id,
        request.commit.codec_version,
        Some(request.commit.value),
        Some(&value_digest),
        false,
    )?;
    let store_receipt = StoreReceipt {
        r#ref: ExactRefWire {
            kind: RULE_SET_KIND.to_owned(),
            id: request.commit.id.to_owned(),
            revision,
        },
        previous_revision: request.commit.expected_revision,
        revision,
        input_fingerprint: request.commit.input_fingerprint.to_owned(),
        value_digest: value_digest.clone(),
    };
    let atomic_receipt = AtomicReceipt {
        kind: RULE_SET_KIND.to_owned(),
        id: request.commit.id.to_owned(),
        previous_revision: request.commit.expected_revision,
        revision,
        value_digest: Some(value_digest),
    };
    insert_idempotency(
        transaction,
        request.owner_digest,
        ATOMIC_OPERATION,
        request.commit.idempotency_key,
        request.commit.input_fingerprint,
        &serde_json::to_string(&atomic_receipt).map_err(|_| StorageError::Corrupt)?,
    )?;
    let response = TombstoneResponse::Committed {
        store_receipt,
        committed_guard,
    };
    write_specialized_tombstone(
        transaction,
        request.owner_digest,
        request.commit.idempotency_key,
        fingerprint,
        &response,
    )?;
    Ok(response)
}

pub fn count_relation_rows(
    store: &SqliteStore,
    owner_digest: &str,
) -> Result<(u64, u64, u64, u64, u64), StorageError> {
    store.immediate(|transaction| {
        let snapshots: i64 = transaction
            .query_row(
                "SELECT COUNT(*) FROM atomic_records WHERE owner_digest = ?1 AND kind = ?2",
                params![owner_digest, SNAPSHOT_KIND],
                |row| row.get(0),
            )
            .map_err(|_| StorageError::Unavailable)?;
        let markers: i64 = transaction
            .query_row(
                "SELECT COUNT(*) FROM permission_snapshot_publications WHERE owner_digest = ?1",
                params![owner_digest],
                |row| row.get(0),
            )
            .map_err(|_| StorageError::Unavailable)?;
        let edges: i64 = transaction
            .query_row(
                "SELECT COUNT(*) FROM permission_snapshot_rule_set_edges WHERE owner_digest = ?1",
                params![owner_digest],
                |row| row.get(0),
            )
            .map_err(|_| StorageError::Unavailable)?;
        let heads: i64 = transaction
            .query_row(
                "SELECT COUNT(*) FROM permission_rule_set_reference_guards WHERE owner_digest = ?1",
                params![owner_digest],
                |row| row.get(0),
            )
            .map_err(|_| StorageError::Unavailable)?;
        let receipts: i64 = transaction
            .query_row(
                "SELECT COUNT(*) FROM atomic_idempotency WHERE owner_digest = ?1",
                params![owner_digest],
                |row| row.get(0),
            )
            .map_err(|_| StorageError::Unavailable)?;
        Ok((
            to_u64(snapshots)?,
            to_u64(markers)?,
            to_u64(edges)?,
            to_u64(heads)?,
            to_u64(receipts)?,
        ))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::atomic::{
        AtomicCommit, AtomicReceipt, commit, get_record_in_transaction, insert_idempotency, list,
    };
    use crate::sqlite::MutationClock;
    use rusqlite::params;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};

    const OWNER: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const ZERO_EDGE_DIGEST: &str =
        "sha256:c99a25f4032b5f3a48814b74c5e6b1e73e11e746269a7908ae955c7691136f1c";
    const DEF_DIGEST: &str =
        "sha256:c3cc317fed02db7ee83c393af59655c1daf5d470bc2b80a6e33a5e985c3d0223";
    const LEGACY_SET: &str =
        "sha256:4d5a4e35de66ddccafe7b199a9b1fa9370fe9df207eaff09448d043dab6cf881";
    const INPUT_FP: &str =
        "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

    static TEMP_SEQUENCE: AtomicU64 = AtomicU64::new(0);

    fn clock(ms: u64) -> MutationClock<'static> {
        MutationClock {
            wall_time_ms: ms + 1_000,
            monotonic_ms: ms,
            fingerprint: "clock:relation",
        }
    }

    fn temp_path(label: &str) -> PathBuf {
        let sequence = TEMP_SEQUENCE.fetch_add(1, Ordering::Relaxed);
        std::env::temp_dir().join(format!(
            "prologue-relation-{label}-{}-{sequence}.sqlite3",
            std::process::id()
        ))
    }

    fn live_record(id: &str, revision: u32) -> Vec<u8> {
        let definition = format!(
            "{{\"schemaVersion\":1,\"ref\":{{\"kind\":\"permission-rule-set\",\"id\":{},\"revision\":{}}},\"rules\":[]}}",
            serde_json::to_string(id).unwrap(),
            revision
        );
        let snapshot = format!(
            "{{\"ref\":{{\"kind\":\"permission-rule-set\",\"id\":{},\"revision\":{}}},\"owner\":{{\"appId\":\"app\",\"ownerSubjectId\":\"owner\"}},\"state\":\"active\",\"fingerprint\":\"sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc\",\"value\":{definition},\"createdAtMs\":1,\"updatedAtMs\":1}}",
            serde_json::to_string(id).unwrap(),
            revision
        );
        let mut bytes = STORED_RECORD_PREFIX.to_vec();
        bytes.extend_from_slice(&frame(b"live"));
        bytes.extend_from_slice(&frame(b"permission-rule-set"));
        bytes.extend_from_slice(&frame(b"1"));
        bytes.extend_from_slice(&frame(SNAPSHOT_NESTED_CODEC_ID.as_bytes()));
        bytes.extend_from_slice(&frame(b"1"));
        bytes.extend_from_slice(&frame(snapshot.as_bytes()));
        bytes
    }

    fn tombstone_record() -> Vec<u8> {
        let mut bytes = STORED_RECORD_PREFIX.to_vec();
        bytes.extend_from_slice(&frame(b"tombstone"));
        bytes.extend_from_slice(&frame(b"permission-rule-set"));
        bytes.extend_from_slice(&frame(b"1"));
        bytes.extend_from_slice(&frame(b"admin-tombstone-permission-rule-set"));
        bytes.extend_from_slice(&frame(b"1"));
        bytes.extend_from_slice(&frame(b"{}"));
        bytes
    }

    fn seed_rule_set(store: &SqliteStore, id: &str, revision: u32) {
        let value = live_record(id, revision);
        let digest = sha256_digest(&value);
        store
            .immediate(|transaction| {
                upsert_record_in_transaction(
                    transaction,
                    OWNER,
                    RULE_SET_KIND,
                    id,
                    revision,
                    RULE_SET_STORED_CODEC_ID,
                    RULE_SET_CODEC_VERSION,
                    Some(&value),
                    Some(&digest),
                    false,
                )
            })
            .expect("seed");
    }

    fn publish_zero(store: &SqliteStore) -> PublishResponse {
        publish(
            store,
            PublishRequest {
                owner_digest: OWNER,
                commit: SnapshotCommit {
                    kind: SNAPSHOT_KIND,
                    id: "snap.zero",
                    expected_revision: 0,
                    value: b"snapshot-zero",
                    codec_id: SNAPSHOT_CODEC_ID,
                    codec_version: 1,
                    idempotency_key: "publish-zero",
                    input_fingerprint: INPUT_FP,
                },
                bindings: &[],
                clock: clock(10),
            },
        )
        .expect("publish")
    }

    #[test]
    fn reserved_kind_fails_closed_before_clock_and_sql() {
        let store = SqliteStore::open_in_memory().expect("store");
        let unsafe_clock = MutationClock {
            wall_time_ms: 1,
            monotonic_ms: 1,
            fingerprint: "clock:other",
        };
        assert_eq!(
            commit(
                &store,
                AtomicCommit {
                    owner_digest: OWNER,
                    kind: SNAPSHOT_KIND,
                    id: "snap.reserved",
                    expected_revision: 0,
                    value: Some(b"x".as_slice()),
                    codec_id: SNAPSHOT_CODEC_ID,
                    codec_version: 1,
                    idempotency_key: "reserved",
                    fingerprint: INPUT_FP,
                    lease: None,
                    clock: unsafe_clock,
                },
            ),
            Err(StorageError::OptionsInvalid)
        );
        assert_eq!(
            list(&store, OWNER, SNAPSHOT_KIND, SNAPSHOT_CODEC_ID, 1),
            Err(StorageError::OptionsInvalid)
        );
        let counts = count_relation_rows(&store, OWNER).expect("counts");
        assert_eq!(counts, (0, 0, 0, 0, 0));
    }

    #[test]
    fn publish_zero_edge_and_typed_get_are_all_or_none() {
        let store = SqliteStore::open_in_memory().expect("store");
        let published = publish_zero(&store);
        assert_eq!(published.edge_count, 0);
        assert_eq!(published.edge_set_digest, ZERO_EDGE_DIGEST);
        let got = get(&store, OWNER, "snap.zero").expect("get");
        assert_eq!(got.edge_count, 0);
        assert_eq!(got.edge_set_digest, ZERO_EDGE_DIGEST);
        assert_eq!(got.snapshot.value, b"snapshot-zero");
        assert_eq!(got.rule_set_bindings.len(), 0);
        let replay = publish(
            &store,
            PublishRequest {
                owner_digest: OWNER,
                commit: SnapshotCommit {
                    kind: SNAPSHOT_KIND,
                    id: "snap.zero",
                    expected_revision: 0,
                    value: b"snapshot-zero",
                    codec_id: SNAPSHOT_CODEC_ID,
                    codec_version: 1,
                    idempotency_key: "publish-zero",
                    input_fingerprint: INPUT_FP,
                },
                bindings: &[],
                clock: clock(99),
            },
        )
        .expect("replay");
        assert_eq!(replay, published);
        let counts = count_relation_rows(&store, OWNER).expect("counts");
        assert_eq!(counts.0, 1);
        assert_eq!(counts.1, 1);
        assert_eq!(counts.2, 0);
    }

    #[test]
    fn publish_same_key_changed_fingerprint_is_conflict() {
        let store = SqliteStore::open_in_memory().expect("store");
        let _ = publish_zero(&store);
        seed_rule_set(&store, "set.base", 1);
        let err = publish(
            &store,
            PublishRequest {
                owner_digest: OWNER,
                commit: SnapshotCommit {
                    kind: SNAPSHOT_KIND,
                    id: "snap.zero",
                    expected_revision: 0,
                    value: b"snapshot-zero",
                    codec_id: SNAPSHOT_CODEC_ID,
                    codec_version: 1,
                    idempotency_key: "publish-zero-changed",
                    input_fingerprint: INPUT_FP,
                },
                bindings: &[RuleSetBinding {
                    rule_set_id: "set.base".to_owned(),
                    rule_set_revision: 1,
                    content_digest: DEF_DIGEST.to_owned(),
                }],
                clock: clock(11),
            },
        );
        assert_eq!(err, Err(StorageError::IdempotencyConflict));
    }

    #[test]
    fn unmarked_row_is_not_found_and_publish_collision_is_corrupt() {
        let store = SqliteStore::open_in_memory().expect("store");
        store
            .immediate(|transaction| {
                upsert_record_in_transaction(
                    transaction,
                    OWNER,
                    SNAPSHOT_KIND,
                    "snap.unmarked",
                    1,
                    SNAPSHOT_CODEC_ID,
                    1,
                    Some(b"raw".as_slice()),
                    Some("sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd"),
                    false,
                )
            })
            .expect("inject");
        assert_eq!(
            get(&store, OWNER, "snap.unmarked"),
            Err(StorageError::NotFound)
        );
        assert_eq!(
            publish(
                &store,
                PublishRequest {
                    owner_digest: OWNER,
                    commit: SnapshotCommit {
                        kind: SNAPSHOT_KIND,
                        id: "snap.unmarked",
                        expected_revision: 0,
                        value: b"raw",
                        codec_id: SNAPSHOT_CODEC_ID,
                        codec_version: 1,
                        idempotency_key: "unmarked",
                        input_fingerprint: INPUT_FP,
                    },
                    bindings: &[],
                    clock: clock(12),
                },
            ),
            Err(StorageError::Corrupt)
        );
    }

    #[test]
    fn sql_fault_after_row_rolls_back_to_all_none() {
        let store = SqliteStore::open_in_memory().expect("store");
        set_test_failpoint(Some(RelationFailpoint::SqlFaultAfterRow));
        let err = publish(
            &store,
            PublishRequest {
                owner_digest: OWNER,
                commit: SnapshotCommit {
                    kind: SNAPSHOT_KIND,
                    id: "snap.zero",
                    expected_revision: 0,
                    value: b"snapshot-zero",
                    codec_id: SNAPSHOT_CODEC_ID,
                    codec_version: 1,
                    idempotency_key: "fault",
                    input_fingerprint: INPUT_FP,
                },
                bindings: &[],
                clock: clock(13),
            },
        );
        set_test_failpoint(None);
        assert_eq!(err, Err(StorageError::Unavailable));
        assert_eq!(
            count_relation_rows(&store, OWNER).expect("counts"),
            (0, 0, 0, 0, 0)
        );
    }

    #[test]
    fn child_abort_helper() {
        let Some(path) = std::env::var_os("PROLOGUE_RELATION_CHILD_ABORT") else {
            return;
        };
        set_test_failpoint(Some(RelationFailpoint::AbortAfterRow));
        let store = SqliteStore::open(std::path::Path::new(&path)).expect("child store");
        let _ = publish(
            &store,
            PublishRequest {
                owner_digest: OWNER,
                commit: SnapshotCommit {
                    kind: SNAPSHOT_KIND,
                    id: "snap.zero",
                    expected_revision: 0,
                    value: b"snapshot-zero",
                    codec_id: SNAPSHOT_CODEC_ID,
                    codec_version: 1,
                    idempotency_key: "abort",
                    input_fingerprint: INPUT_FP,
                },
                bindings: &[],
                clock: clock(14),
            },
        );
    }

    #[test]
    fn child_abort_after_row_reopens_all_none() {
        if std::env::var_os("PROLOGUE_RELATION_CHILD_ABORT").is_some() {
            return;
        }
        let path = temp_path("abort");
        let exe = std::env::current_exe().expect("exe");
        let status = std::process::Command::new(exe)
            .env("PROLOGUE_RELATION_CHILD_ABORT", &path)
            .args(["--exact", "permission_relation::tests::child_abort_helper"])
            .status()
            .expect("spawn");
        assert!(!status.success());
        let store = SqliteStore::open(&path).expect("reopen");
        assert_eq!(
            count_relation_rows(&store, OWNER).expect("counts"),
            (0, 0, 0, 0, 0)
        );
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn rust_decoder_matches_independent_004_a_digest() {
        let bytes = live_record("set.base", 1);
        assert_eq!(
            definition_content_digest_from_stored_record(&bytes).expect("digest"),
            DEF_DIGEST
        );
        let mut broken = bytes.clone();
        broken[bytes.len() - 1] ^= 0x01;
        assert_eq!(
            definition_content_digest_from_stored_record(&broken),
            Err(StorageError::Corrupt)
        );
    }

    #[test]
    fn publish_one_edge_inspect_and_legacy_tombstone() {
        let store = SqliteStore::open_in_memory().expect("store");
        seed_rule_set(&store, "set.base", 1);
        let published = publish(
            &store,
            PublishRequest {
                owner_digest: OWNER,
                commit: SnapshotCommit {
                    kind: SNAPSHOT_KIND,
                    id: "snap.one",
                    expected_revision: 0,
                    value: b"snapshot-one",
                    codec_id: SNAPSHOT_CODEC_ID,
                    codec_version: 1,
                    idempotency_key: "publish-one",
                    input_fingerprint: INPUT_FP,
                },
                bindings: &[RuleSetBinding {
                    rule_set_id: "set.base".to_owned(),
                    rule_set_revision: 1,
                    content_digest: DEF_DIGEST.to_owned(),
                }],
                clock: clock(20),
            },
        )
        .expect("publish one");
        assert_eq!(published.edge_count, 1);
        let guard = inspect(&store, OWNER, "set.base", 1).expect("inspect");
        assert_eq!(guard.reference_count, 1);
        assert_eq!(guard.guard_revision, 1);
        let legacy = tombstone(
            &store,
            TombstoneRequest {
                owner_digest: OWNER,
                policy: "revoke_on_next_use",
                prepared: GuardSnapshot {
                    target_ref: ExactRefWire {
                        kind: RULE_SET_KIND.to_owned(),
                        id: "set.base".to_owned(),
                        revision: 1,
                    },
                    guard_revision: 0,
                    reference_count: 0,
                    reference_set_digest: LEGACY_SET.to_owned(),
                },
                commit: TombstoneCommit {
                    kind: RULE_SET_KIND,
                    id: "set.base",
                    expected_revision: 1,
                    value: &tombstone_record(),
                    codec_id: RULE_SET_STORED_CODEC_ID,
                    codec_version: 1,
                    idempotency_key: "legacy-delete",
                    input_fingerprint: INPUT_FP,
                },
                clock: clock(21),
            },
        )
        .expect("legacy");
        assert!(matches!(legacy, TombstoneResponse::GuardChanged));
        let live = tombstone(
            &store,
            TombstoneRequest {
                owner_digest: OWNER,
                policy: "revoke_on_next_use",
                prepared: guard.clone(),
                commit: TombstoneCommit {
                    kind: RULE_SET_KIND,
                    id: "set.base",
                    expected_revision: 1,
                    value: &tombstone_record(),
                    codec_id: RULE_SET_STORED_CODEC_ID,
                    codec_version: 1,
                    idempotency_key: "live-delete",
                    input_fingerprint: INPUT_FP,
                },
                clock: clock(22),
            },
        )
        .expect("live tombstone");
        match live {
            TombstoneResponse::Committed {
                committed_guard, ..
            } => {
                assert_eq!(committed_guard.reference_count, 1);
            }
            other => panic!("unexpected {other:?}"),
        }
    }

    #[test]
    fn legacy_empty_success_returns_prepared_guard() {
        let store = SqliteStore::open_in_memory().expect("store");
        seed_rule_set(&store, "set.base", 1);
        let prepared = GuardSnapshot {
            target_ref: ExactRefWire {
                kind: RULE_SET_KIND.to_owned(),
                id: "set.base".to_owned(),
                revision: 1,
            },
            guard_revision: 0,
            reference_count: 0,
            reference_set_digest: LEGACY_SET.to_owned(),
        };
        let result = tombstone(
            &store,
            TombstoneRequest {
                owner_digest: OWNER,
                policy: "revoke_on_next_use",
                prepared: prepared.clone(),
                commit: TombstoneCommit {
                    kind: RULE_SET_KIND,
                    id: "set.base",
                    expected_revision: 1,
                    value: &tombstone_record(),
                    codec_id: RULE_SET_STORED_CODEC_ID,
                    codec_version: 1,
                    idempotency_key: "legacy-ok",
                    input_fingerprint: INPUT_FP,
                },
                clock: clock(30),
            },
        )
        .expect("legacy ok");
        match result {
            TombstoneResponse::Committed {
                committed_guard, ..
            } => {
                assert_eq!(committed_guard, prepared);
            }
            other => panic!("unexpected {other:?}"),
        }
    }

    #[test]
    fn publish_then_delete_and_delete_then_publish_linearize() {
        let publish_first = SqliteStore::open_in_memory().expect("store");
        seed_rule_set(&publish_first, "set.base", 1);
        let _ = publish(
            &publish_first,
            PublishRequest {
                owner_digest: OWNER,
                commit: SnapshotCommit {
                    kind: SNAPSHOT_KIND,
                    id: "snap.one",
                    expected_revision: 0,
                    value: b"snapshot-one",
                    codec_id: SNAPSHOT_CODEC_ID,
                    codec_version: 1,
                    idempotency_key: "p1",
                    input_fingerprint: INPUT_FP,
                },
                bindings: &[RuleSetBinding {
                    rule_set_id: "set.base".to_owned(),
                    rule_set_revision: 1,
                    content_digest: DEF_DIGEST.to_owned(),
                }],
                clock: clock(40),
            },
        )
        .expect("publish first");
        let after_publish = inspect(&publish_first, OWNER, "set.base", 1).expect("inspect");
        assert_eq!(after_publish.reference_count, 1);
        assert_eq!(after_publish.guard_revision, 1);

        let delete_first = SqliteStore::open_in_memory().expect("store");
        seed_rule_set(&delete_first, "set.base", 1);
        let prepared = inspect(&delete_first, OWNER, "set.base", 1).expect("empty inspect");
        assert_eq!(prepared.reference_count, 0);
        let _ = tombstone(
            &delete_first,
            TombstoneRequest {
                owner_digest: OWNER,
                policy: "revoke_on_next_use",
                prepared,
                commit: TombstoneCommit {
                    kind: RULE_SET_KIND,
                    id: "set.base",
                    expected_revision: 1,
                    value: &tombstone_record(),
                    codec_id: RULE_SET_STORED_CODEC_ID,
                    codec_version: 1,
                    idempotency_key: "d1",
                    input_fingerprint: INPUT_FP,
                },
                clock: clock(41),
            },
        )
        .expect("delete first");
        let failed = publish(
            &delete_first,
            PublishRequest {
                owner_digest: OWNER,
                commit: SnapshotCommit {
                    kind: SNAPSHOT_KIND,
                    id: "snap.one",
                    expected_revision: 0,
                    value: b"snapshot-one",
                    codec_id: SNAPSHOT_CODEC_ID,
                    codec_version: 1,
                    idempotency_key: "p2",
                    input_fingerprint: INPUT_FP,
                },
                bindings: &[RuleSetBinding {
                    rule_set_id: "set.base".to_owned(),
                    rule_set_revision: 1,
                    content_digest: DEF_DIGEST.to_owned(),
                }],
                clock: clock(42),
            },
        );
        assert_eq!(failed, Err(StorageError::NotFound));
        assert_eq!(
            count_relation_rows(&delete_first, OWNER).expect("counts").1,
            0
        );
        assert_eq!(
            count_relation_rows(&delete_first, OWNER).expect("counts").2,
            0
        );
    }

    #[test]
    fn half_state_marker_without_row_is_corrupt() {
        let store = SqliteStore::open_in_memory().expect("store");
        store
            .immediate(|transaction| {
                transaction
                    .execute(
                        "INSERT INTO permission_snapshot_publications
                         (owner_digest, snapshot_id, snapshot_revision, snapshot_value_digest, edge_count, edge_set_digest, publication_input_fingerprint)
                         VALUES (?1, 'snap.half', 1, ?2, 0, ?3, ?2)",
                        params![OWNER, INPUT_FP, ZERO_EDGE_DIGEST],
                    )
                    .map_err(|_| StorageError::Unavailable)?;
                Ok(())
            })
            .expect("inject marker");
        assert_eq!(get(&store, OWNER, "snap.half"), Err(StorageError::Corrupt));
    }

    fn stored_record_with_definition(id: &str, revision: u32, definition: &str) -> Vec<u8> {
        let snapshot = format!(
            "{{\"ref\":{{\"kind\":\"permission-rule-set\",\"id\":{},\"revision\":{}}},\"owner\":{{\"appId\":\"app\",\"ownerSubjectId\":\"owner\"}},\"state\":\"active\",\"fingerprint\":\"sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc\",\"value\":{definition},\"createdAtMs\":1,\"updatedAtMs\":1}}",
            serde_json::to_string(id).unwrap(),
            revision
        );
        let mut bytes = STORED_RECORD_PREFIX.to_vec();
        bytes.extend_from_slice(&frame(b"live"));
        bytes.extend_from_slice(&frame(b"permission-rule-set"));
        bytes.extend_from_slice(&frame(b"1"));
        bytes.extend_from_slice(&frame(SNAPSHOT_NESTED_CODEC_ID.as_bytes()));
        bytes.extend_from_slice(&frame(b"1"));
        bytes.extend_from_slice(&frame(snapshot.as_bytes()));
        bytes
    }

    fn independent_definition_digest(definition_json: &str) -> String {
        let mut preimage = DEFINITION_PREFIX.to_vec();
        preimage.extend_from_slice(definition_json.as_bytes());
        sha256_digest(&preimage)
    }

    #[test]
    fn decoder_uses_raw_definition_slice_and_rejects_reordered_or_hash_drift() {
        let empty = "{\"schemaVersion\":1,\"ref\":{\"kind\":\"permission-rule-set\",\"id\":\"set.base\",\"revision\":1},\"rules\":[]}";
        let escaped = "{\"schemaVersion\":1,\"ref\":{\"kind\":\"permission-rule-set\",\"id\":\"set.\\\"x\",\"revision\":1},\"rules\":[]}";
        let nonempty = "{\"schemaVersion\":1,\"ref\":{\"kind\":\"permission-rule-set\",\"id\":\"set.base\",\"revision\":1},\"rules\":[{\"note\":\"not-a-semantic-rule\",\"list\":[1,true,null],\"text\":\"a\\\"b\"}]}";
        for (id, definition) in [
            ("set.base", empty),
            ("set.\"x", escaped),
            ("set.base", nonempty),
        ] {
            let bytes = stored_record_with_definition(id, 1, definition);
            assert_eq!(
                definition_content_digest_from_stored_record(&bytes).expect("digest"),
                independent_definition_digest(definition)
            );
        }
        let reordered = stored_record_with_definition(
            "set.base",
            1,
            "{\"ref\":{\"kind\":\"permission-rule-set\",\"id\":\"set.base\",\"revision\":1},\"schemaVersion\":1,\"rules\":[]}",
        );
        assert_eq!(
            definition_content_digest_from_stored_record(&reordered),
            Err(StorageError::Corrupt)
        );
        let malformed = stored_record_with_definition("set.base", 1, "{");
        assert_eq!(
            definition_content_digest_from_stored_record(&malformed),
            Err(StorageError::Corrupt)
        );
        let duplicate_rule_key = stored_record_with_definition(
            "set.base",
            1,
            "{\"schemaVersion\":1,\"ref\":{\"kind\":\"permission-rule-set\",\"id\":\"set.base\",\"revision\":1},\"rules\":[{\"a\":1,\"a\":2}]}",
        );
        assert_eq!(
            definition_content_digest_from_stored_record(&duplicate_rule_key),
            Err(StorageError::Corrupt)
        );
        let too_many_rules = format!(
            "{{\"schemaVersion\":1,\"ref\":{{\"kind\":\"permission-rule-set\",\"id\":\"set.base\",\"revision\":1}},\"rules\":[{}]}}",
            std::iter::repeat_n("{}", MAX_BINDINGS + 1)
                .collect::<Vec<_>>()
                .join(",")
        );
        let overflow = stored_record_with_definition("set.base", 1, &too_many_rules);
        assert_eq!(
            definition_content_digest_from_stored_record(&overflow),
            Err(StorageError::Corrupt)
        );
        let store = SqliteStore::open_in_memory().expect("store");
        let value = live_record("set.base", 1);
        let digest = sha256_digest(&value);
        store
            .immediate(|transaction| {
                upsert_record_in_transaction(
                    transaction,
                    OWNER,
                    RULE_SET_KIND,
                    "set.base",
                    1,
                    RULE_SET_STORED_CODEC_ID,
                    RULE_SET_CODEC_VERSION,
                    Some(&value),
                    Some("sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd"),
                    false,
                )
            })
            .expect("seed drifted hash");
        let _ = digest;
        assert_eq!(
            publish(
                &store,
                PublishRequest {
                    owner_digest: OWNER,
                    commit: SnapshotCommit {
                        kind: SNAPSHOT_KIND,
                        id: "snap.one",
                        expected_revision: 0,
                        value: b"snapshot-one",
                        codec_id: SNAPSHOT_CODEC_ID,
                        codec_version: 1,
                        idempotency_key: "hash-drift",
                        input_fingerprint: INPUT_FP,
                    },
                    bindings: &[RuleSetBinding {
                        rule_set_id: "set.base".to_owned(),
                        rule_set_revision: 1,
                        content_digest: DEF_DIGEST.to_owned(),
                    }],
                    clock: clock(80),
                },
            ),
            Err(StorageError::Corrupt)
        );
    }

    #[test]
    fn publish_replay_cross_proves_atomic_key_and_every_durable_mutation() {
        let store = SqliteStore::open_in_memory().expect("store");
        let first = publish_zero(&store);
        let replay = publish(
            &store,
            PublishRequest {
                owner_digest: OWNER,
                commit: SnapshotCommit {
                    kind: SNAPSHOT_KIND,
                    id: "snap.zero",
                    expected_revision: 0,
                    value: b"snapshot-zero",
                    codec_id: SNAPSHOT_CODEC_ID,
                    codec_version: 1,
                    idempotency_key: "publish-zero",
                    input_fingerprint: INPUT_FP,
                },
                bindings: &[],
                clock: clock(1),
            },
        )
        .expect("replay");
        assert_eq!(replay, first);
        store
            .immediate(|transaction| {
                transaction
                    .execute(
                        "UPDATE atomic_idempotency SET receipt_json = replace(receipt_json, 'snap.zero', 'snap.other')
                         WHERE operation = 'commit' AND idempotency_key = 'publish-zero'",
                        [],
                    )
                    .map_err(|_| StorageError::Unavailable)?;
                Ok(())
            })
            .expect("mutate atomic");
        assert_eq!(
            publish(
                &store,
                PublishRequest {
                    owner_digest: OWNER,
                    commit: SnapshotCommit {
                        kind: SNAPSHOT_KIND,
                        id: "snap.zero",
                        expected_revision: 0,
                        value: b"snapshot-zero",
                        codec_id: SNAPSHOT_CODEC_ID,
                        codec_version: 1,
                        idempotency_key: "publish-zero",
                        input_fingerprint: INPUT_FP,
                    },
                    bindings: &[],
                    clock: clock(2),
                },
            ),
            Err(StorageError::Corrupt)
        );
        let drifted = SqliteStore::open_in_memory().expect("store");
        let _ = publish_zero(&drifted);
        drifted
            .immediate(|transaction| {
                transaction
                    .execute(
                        "UPDATE atomic_idempotency SET fingerprint = ?1
                         WHERE operation = 'commit' AND idempotency_key = 'publish-zero'",
                        params!["sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"],
                    )
                    .map_err(|_| StorageError::Unavailable)?;
                Ok(())
            })
            .expect("mutate fingerprint");
        assert_eq!(
            publish(
                &drifted,
                PublishRequest {
                    owner_digest: OWNER,
                    commit: SnapshotCommit {
                        kind: SNAPSHOT_KIND,
                        id: "snap.zero",
                        expected_revision: 0,
                        value: b"snapshot-zero",
                        codec_id: SNAPSHOT_CODEC_ID,
                        codec_version: 1,
                        idempotency_key: "publish-zero",
                        input_fingerprint: INPUT_FP,
                    },
                    bindings: &[],
                    clock: clock(3),
                },
            ),
            Err(StorageError::IdempotencyConflict)
        );
        let marker = SqliteStore::open_in_memory().expect("store");
        let _ = publish_zero(&marker);
        marker
            .immediate(|transaction| {
                transaction
                    .execute(
                        "UPDATE permission_snapshot_publications SET snapshot_value_digest = ?1",
                        params!["sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"],
                    )
                    .map_err(|_| StorageError::Unavailable)?;
                Ok(())
            })
            .expect("mutate marker");
        assert_eq!(
            publish(
                &marker,
                PublishRequest {
                    owner_digest: OWNER,
                    commit: SnapshotCommit {
                        kind: SNAPSHOT_KIND,
                        id: "snap.zero",
                        expected_revision: 0,
                        value: b"snapshot-zero",
                        codec_id: SNAPSHOT_CODEC_ID,
                        codec_version: 1,
                        idempotency_key: "publish-zero",
                        input_fingerprint: INPUT_FP,
                    },
                    bindings: &[],
                    clock: clock(4),
                },
            ),
            Err(StorageError::Corrupt)
        );
    }

    #[test]
    fn tombstone_replay_keeps_later_invalid_clock_and_rejects_malformed_durable() {
        let store = SqliteStore::open_in_memory().expect("store");
        seed_rule_set(&store, "set.base", 1);
        let prepared = GuardSnapshot {
            target_ref: ExactRefWire {
                kind: RULE_SET_KIND.to_owned(),
                id: "set.base".to_owned(),
                revision: 1,
            },
            guard_revision: 0,
            reference_count: 0,
            reference_set_digest: LEGACY_SET.to_owned(),
        };
        let tombstone_bytes = tombstone_record();
        let first = tombstone(
            &store,
            TombstoneRequest {
                owner_digest: OWNER,
                policy: "revoke_on_next_use",
                prepared: prepared.clone(),
                commit: TombstoneCommit {
                    kind: RULE_SET_KIND,
                    id: "set.base",
                    expected_revision: 1,
                    value: &tombstone_bytes,
                    codec_id: RULE_SET_STORED_CODEC_ID,
                    codec_version: 1,
                    idempotency_key: "legacy-ok-clock",
                    input_fingerprint: INPUT_FP,
                },
                clock: clock(90),
            },
        )
        .expect("first tombstone");
        let later_invalid = MutationClock {
            wall_time_ms: 1,
            monotonic_ms: 1,
            fingerprint: "clock:other",
        };
        let replayed = tombstone(
            &store,
            TombstoneRequest {
                owner_digest: OWNER,
                policy: "revoke_on_next_use",
                prepared: prepared.clone(),
                commit: TombstoneCommit {
                    kind: RULE_SET_KIND,
                    id: "set.base",
                    expected_revision: 1,
                    value: &tombstone_bytes,
                    codec_id: RULE_SET_STORED_CODEC_ID,
                    codec_version: 1,
                    idempotency_key: "legacy-ok-clock",
                    input_fingerprint: INPUT_FP,
                },
                clock: later_invalid,
            },
        )
        .expect("later invalid clock replay");
        assert_eq!(replayed, first);
        store
            .immediate(|transaction| {
                transaction
                    .execute(
                        "UPDATE atomic_idempotency SET receipt_json = '{}'
                         WHERE operation = 'commit' AND idempotency_key = 'legacy-ok-clock'",
                        [],
                    )
                    .map_err(|_| StorageError::Unavailable)?;
                Ok(())
            })
            .expect("malformed atomic");
        assert_eq!(
            tombstone(
                &store,
                TombstoneRequest {
                    owner_digest: OWNER,
                    policy: "revoke_on_next_use",
                    prepared,
                    commit: TombstoneCommit {
                        kind: RULE_SET_KIND,
                        id: "set.base",
                        expected_revision: 1,
                        value: &tombstone_bytes,
                        codec_id: RULE_SET_STORED_CODEC_ID,
                        codec_version: 1,
                        idempotency_key: "legacy-ok-clock",
                        input_fingerprint: INPUT_FP,
                    },
                    clock: clock(91),
                },
            ),
            Err(StorageError::Corrupt)
        );
    }

    fn prepared_empty(id: &str, revision: u32) -> GuardSnapshot {
        GuardSnapshot {
            target_ref: ExactRefWire {
                kind: RULE_SET_KIND.to_owned(),
                id: id.to_owned(),
                revision,
            },
            guard_revision: 0,
            reference_count: 0,
            reference_set_digest: LEGACY_SET.to_owned(),
        }
    }

    fn tombstone_request<'a>(
        prepared: GuardSnapshot,
        bytes: &'a [u8],
        key: &'a str,
        ms: u64,
    ) -> TombstoneRequest<'a> {
        TombstoneRequest {
            owner_digest: OWNER,
            policy: "revoke_on_next_use",
            prepared,
            commit: TombstoneCommit {
                kind: RULE_SET_KIND,
                id: "set.base",
                expected_revision: 1,
                value: bytes,
                codec_id: RULE_SET_STORED_CODEC_ID,
                codec_version: 1,
                idempotency_key: key,
                input_fingerprint: INPUT_FP,
            },
            clock: clock(ms),
        }
    }

    fn rewrite_receipt_json(
        store: &SqliteStore,
        operation: &str,
        key: &str,
        rewrite: impl FnOnce(&mut serde_json::Value),
    ) {
        store
            .immediate(|transaction| {
                let json: String = transaction
                    .query_row(
                        "SELECT receipt_json FROM atomic_idempotency
                         WHERE owner_digest = ?1 AND operation = ?2 AND idempotency_key = ?3",
                        params![OWNER, operation, key],
                        |row| row.get(0),
                    )
                    .map_err(|_| StorageError::Unavailable)?;
                let mut value: serde_json::Value =
                    serde_json::from_str(&json).map_err(|_| StorageError::Corrupt)?;
                rewrite(&mut value);
                transaction
                    .execute(
                        "UPDATE atomic_idempotency SET receipt_json = ?1
                         WHERE owner_digest = ?2 AND operation = ?3 AND idempotency_key = ?4",
                        params![
                            serde_json::to_string(&value).map_err(|_| StorageError::Corrupt)?,
                            OWNER,
                            operation,
                            key
                        ],
                    )
                    .map_err(|_| StorageError::Unavailable)?;
                Ok(())
            })
            .expect("rewrite receipt");
    }

    #[test]
    fn committed_tombstone_replay_binds_guard_revision_and_row_fingerprint() {
        let store = SqliteStore::open_in_memory().expect("store");
        seed_rule_set(&store, "set.base", 1);
        let tombstone_bytes = tombstone_record();
        let prepared = prepared_empty("set.base", 1);
        let first = tombstone(
            &store,
            tombstone_request(prepared.clone(), &tombstone_bytes, "tombstone-bind", 40),
        )
        .expect("commit tombstone");
        let replayed = tombstone(
            &store,
            tombstone_request(prepared.clone(), &tombstone_bytes, "tombstone-bind", 41),
        )
        .expect("clean replay");
        assert_eq!(replayed, first);

        rewrite_receipt_json(&store, TOMBSTONE_OPERATION, "tombstone-bind", |value| {
            value["committedGuard"]["guardRevision"] = serde_json::json!(9);
        });
        assert_eq!(
            tombstone(
                &store,
                tombstone_request(prepared.clone(), &tombstone_bytes, "tombstone-bind", 42),
            ),
            Err(StorageError::Corrupt)
        );

        let previous = SqliteStore::open_in_memory().expect("store");
        seed_rule_set(&previous, "set.base", 1);
        let _ = tombstone(
            &previous,
            tombstone_request(prepared.clone(), &tombstone_bytes, "tombstone-prev", 50),
        )
        .expect("commit");
        rewrite_receipt_json(&previous, TOMBSTONE_OPERATION, "tombstone-prev", |value| {
            value["storeReceipt"]["previousRevision"] = serde_json::json!(0);
        });
        rewrite_receipt_json(&previous, ATOMIC_OPERATION, "tombstone-prev", |value| {
            value["previous_revision"] = serde_json::json!(0);
        });
        assert_eq!(
            tombstone(
                &previous,
                tombstone_request(prepared.clone(), &tombstone_bytes, "tombstone-prev", 51),
            ),
            Err(StorageError::Corrupt)
        );

        let later = SqliteStore::open_in_memory().expect("store");
        seed_rule_set(&later, "set.base", 1);
        let committed = tombstone(
            &later,
            tombstone_request(prepared.clone(), &tombstone_bytes, "tombstone-later", 60),
        )
        .expect("commit");
        let later_bytes = live_record("set.base", 3);
        let later_digest = sha256_digest(&later_bytes);
        later
            .immediate(|transaction| {
                upsert_record_in_transaction(
                    transaction,
                    OWNER,
                    RULE_SET_KIND,
                    "set.base",
                    3,
                    RULE_SET_STORED_CODEC_ID,
                    RULE_SET_CODEC_VERSION,
                    Some(&later_bytes),
                    Some(&later_digest),
                    false,
                )
            })
            .expect("later revision");
        let later_replay = tombstone(
            &later,
            tombstone_request(prepared.clone(), &tombstone_bytes, "tombstone-later", 61),
        )
        .expect("later revision still replays");
        assert_eq!(later_replay, committed);
        rewrite_receipt_json(&later, TOMBSTONE_OPERATION, "tombstone-later", |value| {
            value["committedGuard"]["referenceCount"] = serde_json::json!(7);
        });
        assert_eq!(
            tombstone(
                &later,
                tombstone_request(prepared.clone(), &tombstone_bytes, "tombstone-later", 62),
            ),
            Err(StorageError::Corrupt)
        );

        let completion = SqliteStore::open_in_memory().expect("store");
        seed_rule_set(&completion, "set.base", 1);
        let value_digest = sha256_digest(&tombstone_bytes);
        completion
            .immediate(|transaction| {
                upsert_record_in_transaction(
                    transaction,
                    OWNER,
                    RULE_SET_KIND,
                    "set.base",
                    2,
                    RULE_SET_STORED_CODEC_ID,
                    RULE_SET_CODEC_VERSION,
                    Some(&tombstone_bytes),
                    Some(&value_digest),
                    false,
                )?;
                let receipt = AtomicReceipt {
                    kind: RULE_SET_KIND.to_owned(),
                    id: "set.base".to_owned(),
                    previous_revision: 1,
                    revision: 2,
                    value_digest: Some(value_digest.clone()),
                };
                insert_idempotency(
                    transaction,
                    OWNER,
                    ATOMIC_OPERATION,
                    "legacy-complete",
                    INPUT_FP,
                    &serde_json::to_string(&receipt).map_err(|_| StorageError::Corrupt)?,
                )
            })
            .expect("seed legacy atomic");
        let completed = tombstone(
            &completion,
            tombstone_request(prepared.clone(), &tombstone_bytes, "legacy-complete", 70),
        )
        .expect("legacy completion");
        let retained = tombstone(
            &completion,
            tombstone_request(prepared.clone(), &tombstone_bytes, "legacy-complete", 71),
        )
        .expect("retained after completion");
        assert_eq!(retained, completed);
        rewrite_receipt_json(
            &completion,
            TOMBSTONE_OPERATION,
            "legacy-complete",
            |value| {
                value["committedGuard"]["targetRef"]["revision"] = serde_json::json!(9);
            },
        );
        assert_eq!(
            tombstone(
                &completion,
                tombstone_request(prepared, &tombstone_bytes, "legacy-complete", 72),
            ),
            Err(StorageError::Corrupt)
        );
    }

    #[test]
    fn committed_tombstone_same_revision_deleted_flag_is_corrupt() {
        let store = SqliteStore::open_in_memory().expect("store");
        seed_rule_set(&store, "set.base", 1);
        let tombstone_bytes = tombstone_record();
        let prepared = prepared_empty("set.base", 1);
        let first = tombstone(
            &store,
            tombstone_request(prepared.clone(), &tombstone_bytes, "tombstone-deleted", 80),
        )
        .expect("commit tombstone");
        let committed_revision = match &first {
            TombstoneResponse::Committed { store_receipt, .. } => store_receipt.revision,
            other => panic!("expected committed tombstone, got {other:?}"),
        };
        store
            .immediate(|transaction| {
                let before =
                    get_record_in_transaction(transaction, OWNER, RULE_SET_KIND, "set.base")?
                        .ok_or(StorageError::Corrupt)?;
                assert_eq!(before.revision, committed_revision);
                assert!(!before.deleted);
                let value = before.value.clone();
                let digest = before.value_digest.clone();
                transaction
                    .execute(
                        "UPDATE atomic_records SET deleted = 1
                         WHERE owner_digest = ?1 AND kind = ?2 AND id = ?3",
                        params![OWNER, RULE_SET_KIND, "set.base"],
                    )
                    .map_err(|_| StorageError::Unavailable)?;
                let after =
                    get_record_in_transaction(transaction, OWNER, RULE_SET_KIND, "set.base")?
                        .ok_or(StorageError::Corrupt)?;
                assert_eq!(after.revision, before.revision);
                assert_eq!(after.value, value);
                assert_eq!(after.value_digest, digest);
                assert!(after.deleted);
                Ok(())
            })
            .expect("flip deleted only");
        assert_eq!(
            tombstone(
                &store,
                tombstone_request(prepared.clone(), &tombstone_bytes, "tombstone-deleted", 81),
            ),
            Err(StorageError::Corrupt)
        );

        let later = SqliteStore::open_in_memory().expect("store");
        seed_rule_set(&later, "set.base", 1);
        let committed = tombstone(
            &later,
            tombstone_request(
                prepared.clone(),
                &tombstone_bytes,
                "tombstone-later-deleted",
                90,
            ),
        )
        .expect("commit");
        let later_bytes = tombstone_record();
        let later_digest = sha256_digest(&later_bytes);
        later
            .immediate(|transaction| {
                upsert_record_in_transaction(
                    transaction,
                    OWNER,
                    RULE_SET_KIND,
                    "set.base",
                    3,
                    RULE_SET_STORED_CODEC_ID,
                    RULE_SET_CODEC_VERSION,
                    Some(&later_bytes),
                    Some(&later_digest),
                    true,
                )
            })
            .expect("later tombstone");
        let later_replay = tombstone(
            &later,
            tombstone_request(prepared, &tombstone_bytes, "tombstone-later-deleted", 91),
        )
        .expect("later tombstone still replays");
        assert_eq!(later_replay, committed);
    }

    #[test]
    fn generic_get_can_observe_unmarked_row_without_authority() {
        let store = SqliteStore::open_in_memory().expect("store");
        store
            .immediate(|transaction| {
                upsert_record_in_transaction(
                    transaction,
                    OWNER,
                    SNAPSHOT_KIND,
                    "snap.raw",
                    1,
                    SNAPSHOT_CODEC_ID,
                    1,
                    Some(b"raw".as_slice()),
                    Some(INPUT_FP),
                    false,
                )
            })
            .expect("inject");
        let observed = crate::atomic::get(&store, OWNER, SNAPSHOT_KIND, "snap.raw")
            .expect("generic get")
            .expect("row");
        assert_eq!(observed.value, b"raw");
        assert_eq!(get(&store, OWNER, "snap.raw"), Err(StorageError::NotFound));
    }
}

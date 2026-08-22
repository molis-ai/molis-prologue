//! Durable authorization-grant table. Generic Atomic commit/list reject
//! `authorization-grant`. Nonce raw material is never stored.

use prologue_host_contract::sha256_digest;
use rusqlite::{params, OptionalExtension};

use crate::{SqliteStore, StorageError};

pub const GRANT_KIND: &str = "authorization-grant";
pub const MAX_ROWS_PER_OWNER: usize = 16384;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct GrantFault {
    pub code: &'static str,
}

impl GrantFault {
    pub const fn new(code: &'static str) -> Self {
        Self { code }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct GrantIssueRow<'a> {
    pub owner_digest: &'a str,
    pub runtime_instance: &'a str,
    pub host_instance_epoch: &'a str,
    pub grant_id: &'a str,
    pub session_id: &'a str,
    pub session_revision: u32,
    pub operation_id: &'a str,
    pub operation_revision: u32,
    pub effect_id: &'a str,
    pub effect_revision: u32,
    pub effect_class: &'a str,
    pub capability_kind: &'a str,
    pub capability_operation: &'a str,
    pub implementation_kind: &'a str,
    pub implementation_id: &'a str,
    pub implementation_revision: u32,
    pub input_hash: &'a str,
    pub permission_snapshot_hash: &'a str,
    pub pending_id: &'a str,
    pub responded_pending_revision: u32,
    pub expires_at: &'a str,
    pub channel_proof_digest: &'a str,
    pub nonce_digest: &'a str,
    pub idempotency_key: &'a str,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct GrantRecord {
    pub grant_id: String,
    pub owner_digest: String,
    pub runtime_instance: String,
    pub host_instance_epoch: String,
    pub session_id: String,
    pub session_revision: u32,
    pub operation_id: String,
    pub operation_revision: u32,
    pub effect_id: String,
    pub effect_revision: u32,
    pub effect_class: String,
    pub capability_kind: String,
    pub capability_operation: String,
    pub implementation_kind: String,
    pub implementation_id: String,
    pub implementation_revision: u32,
    pub input_hash: String,
    pub permission_snapshot_hash: String,
    pub pending_id: String,
    pub responded_pending_revision: u32,
    pub expires_at: String,
    pub channel_proof_digest: String,
    pub nonce_consumed: bool,
    pub status: String,
}

fn map_storage(error: StorageError) -> GrantFault {
    match error {
        StorageError::IdempotencyConflict => GrantFault::new("GRANT_IDEMPOTENCY_CONFLICT"),
        StorageError::Corrupt => GrantFault::new("GRANT_PROTOCOL_INVALID"),
        StorageError::OptionsInvalid => GrantFault::new("GRANT_INPUT_INVALID"),
        _ => GrantFault::new("GRANT_UNAVAILABLE"),
    }
}

fn canonical_digest(value: &str) -> bool {
    value.len() == 71
        && value.starts_with("sha256:")
        && value.as_bytes()[7..]
            .iter()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(byte))
}

pub fn compute_channel_proof_digest(
    owner_digest: &str,
    session_id: &str,
    session_revision: u32,
    operation_id: &str,
    operation_revision: u32,
    pending_id: &str,
    pending_revision: u32,
    responded_pending_revision: u32,
) -> Result<String, GrantFault> {
    if pending_revision != 1 {
        return Err(GrantFault::new("GRANT_INPUT_INVALID"));
    }
    let mut preimage = Vec::new();
    preimage.extend_from_slice(b"prologue-grant-response-channel-v1\0");
    append_frame(&mut preimage, owner_digest.as_bytes());
    append_frame(
        &mut preimage,
        &canonical_exact_ref("session", session_id, session_revision),
    );
    append_frame(
        &mut preimage,
        &canonical_exact_ref("operation", operation_id, operation_revision),
    );
    append_frame(
        &mut preimage,
        &canonical_exact_ref("pending", pending_id, pending_revision),
    );
    append_frame(
        &mut preimage,
        responded_pending_revision.to_string().as_bytes(),
    );
    append_frame(&mut preimage, b"allow");
    Ok(sha256_digest(&preimage))
}

fn canonical_exact_ref(kind: &str, id: &str, revision: u32) -> Vec<u8> {
    let kind_json = serde_json::to_string(kind).unwrap_or_else(|_| "\"\"".to_owned());
    let id_json = serde_json::to_string(id).unwrap_or_else(|_| "\"\"".to_owned());
    format!(
        "prologue-exact-ref-v1\0{{\"kind\":{kind_json},\"id\":{id_json},\"revision\":{revision}}}"
    )
    .into_bytes()
}

fn append_frame(out: &mut Vec<u8>, bytes: &[u8]) {
    let len = u32::try_from(bytes.len()).unwrap_or(u32::MAX);
    out.extend_from_slice(&len.to_be_bytes());
    out.extend_from_slice(bytes);
}

fn binding_matches(row: &GrantRecord, input: &GrantIssueRow<'_>) -> bool {
    row.owner_digest == input.owner_digest
        && row.session_id == input.session_id
        && row.session_revision == input.session_revision
        && row.operation_id == input.operation_id
        && row.operation_revision == input.operation_revision
        && row.effect_id == input.effect_id
        && row.effect_revision == input.effect_revision
        && row.effect_class == input.effect_class
        && row.capability_kind == input.capability_kind
        && row.capability_operation == input.capability_operation
        && row.implementation_kind == input.implementation_kind
        && row.implementation_id == input.implementation_id
        && row.implementation_revision == input.implementation_revision
        && row.input_hash == input.input_hash
        && row.permission_snapshot_hash == input.permission_snapshot_hash
        && row.pending_id == input.pending_id
        && row.responded_pending_revision == input.responded_pending_revision
        && row.expires_at == input.expires_at
}

fn load_by_id(
    transaction: &rusqlite::Transaction<'_>,
    owner_digest: &str,
    grant_id: &str,
) -> Result<Option<GrantRecord>, GrantFault> {
    transaction
        .query_row(
            "SELECT grant_id, owner_digest, runtime_instance, host_instance_epoch,
                    session_id, session_revision, operation_id, operation_revision,
                    effect_id, effect_revision, effect_class, capability_kind, capability_operation,
                    implementation_kind, implementation_id, implementation_revision,
                    input_hash, permission_snapshot_hash, pending_id, responded_pending_revision,
                    expires_at, channel_proof_digest, nonce_consumed, status
             FROM authorization_grants
             WHERE owner_digest = ?1 AND grant_id = ?2",
            params![owner_digest, grant_id],
            read_row,
        )
        .optional()
        .map_err(|_| GrantFault::new("GRANT_UNAVAILABLE"))
}

fn load_by_issue_key(
    transaction: &rusqlite::Transaction<'_>,
    owner_digest: &str,
    idempotency_key: &str,
) -> Result<Option<GrantRecord>, GrantFault> {
    transaction
        .query_row(
            "SELECT grant_id, owner_digest, runtime_instance, host_instance_epoch,
                    session_id, session_revision, operation_id, operation_revision,
                    effect_id, effect_revision, effect_class, capability_kind, capability_operation,
                    implementation_kind, implementation_id, implementation_revision,
                    input_hash, permission_snapshot_hash, pending_id, responded_pending_revision,
                    expires_at, channel_proof_digest, nonce_consumed, status
             FROM authorization_grants
             WHERE owner_digest = ?1 AND issue_idempotency_key = ?2",
            params![owner_digest, idempotency_key],
            read_row,
        )
        .optional()
        .map_err(|_| GrantFault::new("GRANT_UNAVAILABLE"))
}

fn read_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<GrantRecord> {
    Ok(GrantRecord {
        grant_id: row.get(0)?,
        owner_digest: row.get(1)?,
        runtime_instance: row.get(2)?,
        host_instance_epoch: row.get(3)?,
        session_id: row.get(4)?,
        session_revision: row.get::<_, i64>(5)? as u32,
        operation_id: row.get(6)?,
        operation_revision: row.get::<_, i64>(7)? as u32,
        effect_id: row.get(8)?,
        effect_revision: row.get::<_, i64>(9)? as u32,
        effect_class: row.get(10)?,
        capability_kind: row.get(11)?,
        capability_operation: row.get(12)?,
        implementation_kind: row.get(13)?,
        implementation_id: row.get(14)?,
        implementation_revision: row.get::<_, i64>(15)? as u32,
        input_hash: row.get(16)?,
        permission_snapshot_hash: row.get(17)?,
        pending_id: row.get(18)?,
        responded_pending_revision: row.get::<_, i64>(19)? as u32,
        expires_at: row.get(20)?,
        channel_proof_digest: row.get(21)?,
        nonce_consumed: row.get::<_, i64>(22)? != 0,
        status: row.get(23)?,
    })
}

fn verify_channel(row: &GrantRecord) -> Result<(), GrantFault> {
    let recomputed = compute_channel_proof_digest(
        &row.owner_digest,
        &row.session_id,
        row.session_revision,
        &row.operation_id,
        row.operation_revision,
        &row.pending_id,
        1,
        row.responded_pending_revision,
    )?;
    if recomputed != row.channel_proof_digest {
        return Err(GrantFault::new("GRANT_PROTOCOL_INVALID"));
    }
    Ok(())
}

pub fn issue_grant(
    store: &SqliteStore,
    input: GrantIssueRow<'_>,
) -> Result<GrantRecord, GrantFault> {
    if !canonical_digest(input.owner_digest)
        || !canonical_digest(input.input_hash)
        || !canonical_digest(input.permission_snapshot_hash)
        || !canonical_digest(input.channel_proof_digest)
        || !canonical_digest(input.nonce_digest)
    {
        return Err(GrantFault::new("GRANT_INPUT_INVALID"));
    }
    let expected = compute_channel_proof_digest(
        input.owner_digest,
        input.session_id,
        input.session_revision,
        input.operation_id,
        input.operation_revision,
        input.pending_id,
        1,
        input.responded_pending_revision,
    )?;
    if expected != input.channel_proof_digest {
        return Err(GrantFault::new("GRANT_PROTOCOL_INVALID"));
    }
    store
        .immediate(|transaction| {
            if let Some(existing) = load_by_issue_key(transaction, input.owner_digest, input.idempotency_key)
                .map_err(|_fault| StorageError::Unavailable)?
            {
                if !binding_matches(&existing, &input) {
                    return Err(StorageError::IdempotencyConflict);
                }
                return Ok(existing);
            }
            let occupied: i64 = transaction
                .query_row(
                    "SELECT COUNT(*) FROM authorization_grants WHERE owner_digest = ?1",
                    params![input.owner_digest],
                    |row| row.get(0),
                )
                .map_err(|_| StorageError::Unavailable)?;
            if occupied as usize >= MAX_ROWS_PER_OWNER {
                return Err(StorageError::Unavailable);
            }
            if load_by_id(transaction, input.owner_digest, input.grant_id)
                .map_err(|_| StorageError::Unavailable)?
                .is_some()
            {
                return Err(StorageError::Unavailable);
            }
            transaction
                .execute(
                    "INSERT INTO authorization_grants (
                        owner_digest, grant_id, runtime_instance, host_instance_epoch,
                        session_id, session_revision, operation_id, operation_revision,
                        effect_id, effect_revision, effect_class, capability_kind, capability_operation,
                        implementation_kind, implementation_id, implementation_revision,
                        input_hash, permission_snapshot_hash, pending_id, pending_revision,
                        responded_pending_revision, expires_at, channel_proof_digest,
                        nonce_digest, nonce_consumed, status, issue_idempotency_key
                     ) VALUES (
                        ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16,
                        ?17, ?18, ?19, 1, ?20, ?21, ?22, ?23, 0, 'active', ?24
                     )",
                    params![
                        input.owner_digest,
                        input.grant_id,
                        input.runtime_instance,
                        input.host_instance_epoch,
                        input.session_id,
                        i64::from(input.session_revision),
                        input.operation_id,
                        i64::from(input.operation_revision),
                        input.effect_id,
                        i64::from(input.effect_revision),
                        input.effect_class,
                        input.capability_kind,
                        input.capability_operation,
                        input.implementation_kind,
                        input.implementation_id,
                        i64::from(input.implementation_revision),
                        input.input_hash,
                        input.permission_snapshot_hash,
                        input.pending_id,
                        i64::from(input.responded_pending_revision),
                        input.expires_at,
                        input.channel_proof_digest,
                        input.nonce_digest,
                        input.idempotency_key,
                    ],
                )
                .map_err(|_| StorageError::Unavailable)?;
            load_by_id(transaction, input.owner_digest, input.grant_id)
                .map_err(|_| StorageError::Unavailable)?
                .ok_or(StorageError::Corrupt)
        })
        .map_err(map_storage)
}

pub fn inspect_grant(
    store: &SqliteStore,
    owner_digest: &str,
    grant_id: &str,
) -> Result<GrantRecord, GrantFault> {
    store
        .immediate(|transaction| {
            load_by_id(transaction, owner_digest, grant_id)
                .map_err(|_| StorageError::Unavailable)?
                .ok_or(StorageError::NotFound)
        })
        .map_err(|error| match error {
            StorageError::NotFound => GrantFault::new("GRANT_NOT_FOUND"),
            other => map_storage(other),
        })
        .and_then(|row| {
            if row.owner_digest != owner_digest {
                return Err(GrantFault::new("GRANT_AUTHORITY_INVALID"));
            }
            verify_channel(&row)?;
            Ok(row)
        })
}

pub fn revoke_grant(
    store: &SqliteStore,
    owner_digest: &str,
    grant_id: &str,
    idempotency_key: &str,
) -> Result<GrantRecord, GrantFault> {
    store
        .immediate(|transaction| {
            let existing: Option<String> = transaction
                .query_row(
                    "SELECT grant_id FROM authorization_grant_revoke_keys
                     WHERE owner_digest = ?1 AND idempotency_key = ?2",
                    params![owner_digest, idempotency_key],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|_| StorageError::Unavailable)?;
            if let Some(bound) = existing {
                if bound != grant_id {
                    return Err(StorageError::IdempotencyConflict);
                }
            }
            let mut row = load_by_id(transaction, owner_digest, grant_id)
                .map_err(|_| StorageError::Unavailable)?
                .ok_or(StorageError::NotFound)?;
            if row.owner_digest != owner_digest {
                return Err(StorageError::OptionsInvalid);
            }
            if row.status == "active" {
                transaction
                    .execute(
                        "UPDATE authorization_grants SET status = 'revoked'
                         WHERE owner_digest = ?1 AND grant_id = ?2",
                        params![owner_digest, grant_id],
                    )
                    .map_err(|_| StorageError::Unavailable)?;
                row.status = "revoked".to_owned();
            }
            transaction
                .execute(
                    "INSERT OR IGNORE INTO authorization_grant_revoke_keys
                     (owner_digest, idempotency_key, grant_id) VALUES (?1, ?2, ?3)",
                    params![owner_digest, idempotency_key, grant_id],
                )
                .map_err(|_| StorageError::Unavailable)?;
            Ok(row)
        })
        .map_err(|error| match error {
            StorageError::NotFound => GrantFault::new("GRANT_NOT_FOUND"),
            StorageError::OptionsInvalid => GrantFault::new("GRANT_AUTHORITY_INVALID"),
            other => map_storage(other),
        })
        .and_then(|row| {
            verify_channel(&row)?;
            Ok(row)
        })
}

fn expired(row: &GrantRecord, now_wall_ms: u64) -> Result<bool, GrantFault> {
    let expires =
        parse_canonical_utc_ms(&row.expires_at).ok_or(GrantFault::new("GRANT_PROTOCOL_INVALID"))?;
    Ok(now_wall_ms >= expires)
}

pub fn consume_authorization_grant_nonce(
    store: &SqliteStore,
    owner_digest: &str,
    host_instance_epoch: &str,
    grant_id: &str,
    revision: u32,
    expected_effect_id: &str,
    expected_effect_revision: u32,
    expected_input_hash: &str,
    now_wall_ms: u64,
) -> Result<GrantRecord, GrantFault> {
    if revision != 1 {
        return Err(GrantFault::new("GRANT_INPUT_INVALID"));
    }
    store
        .immediate(|transaction| {
            let row = load_by_id(transaction, owner_digest, grant_id)
                .map_err(|_| StorageError::Unavailable)?
                .ok_or(StorageError::NotFound)?;
            Ok(row)
        })
        .map_err(|error| match error {
            StorageError::NotFound => GrantFault::new("GRANT_NOT_FOUND"),
            other => map_storage(other),
        })
        .and_then(|row| {
            consume_loaded(
                store,
                owner_digest,
                host_instance_epoch,
                row,
                expected_effect_id,
                expected_effect_revision,
                expected_input_hash,
                now_wall_ms,
            )
        })
}

fn consume_loaded(
    store: &SqliteStore,
    owner_digest: &str,
    host_instance_epoch: &str,
    row: GrantRecord,
    expected_effect_id: &str,
    expected_effect_revision: u32,
    expected_input_hash: &str,
    now_wall_ms: u64,
) -> Result<GrantRecord, GrantFault> {
    if row.owner_digest != owner_digest {
        return Err(GrantFault::new("GRANT_AUTHORITY_INVALID"));
    }
    verify_channel(&row)?;
    if row.host_instance_epoch != host_instance_epoch {
        return Err(GrantFault::new("GRANT_STALE"));
    }
    if row.status == "revoked" {
        return Err(GrantFault::new("GRANT_REVOKED"));
    }
    if row.status != "active" {
        return Err(GrantFault::new("GRANT_PROTOCOL_INVALID"));
    }
    if expired(&row, now_wall_ms)? {
        return Err(GrantFault::new("GRANT_EXPIRED"));
    }
    if row.effect_id != expected_effect_id
        || row.effect_revision != expected_effect_revision
        || row.input_hash != expected_input_hash
    {
        return Err(GrantFault::new("GRANT_MISMATCH"));
    }
    if row.nonce_consumed {
        return Err(GrantFault::new("GRANT_NONCE_CONSUMED"));
    }
    store
        .immediate(|transaction| {
            let changed = transaction
                .execute(
                    "UPDATE authorization_grants SET nonce_consumed = 1
                     WHERE owner_digest = ?1 AND grant_id = ?2 AND nonce_consumed = 0 AND status = 'active'",
                    params![owner_digest, row.grant_id],
                )
                .map_err(|_| StorageError::Unavailable)?;
            if changed != 1 {
                return Err(StorageError::IdempotencyConflict);
            }
            Ok(())
        })
        .map_err(|error| match error {
            StorageError::IdempotencyConflict => GrantFault::new("GRANT_NONCE_CONSUMED"),
            other => map_storage(other),
        })?;
    let mut next = row;
    next.nonce_consumed = true;
    Ok(next)
}

pub fn lookup_authorization_grant(
    store: &SqliteStore,
    owner_digest: &str,
    host_instance_epoch: &str,
    grant_id: &str,
    revision: u32,
    now_wall_ms: u64,
) -> Result<GrantRecord, GrantFault> {
    if revision != 1 {
        return Err(GrantFault::new("GRANT_INPUT_INVALID"));
    }
    let row = inspect_grant(store, owner_digest, grant_id)?;
    if row.host_instance_epoch != host_instance_epoch {
        return Err(GrantFault::new("GRANT_STALE"));
    }
    if row.status != "active" {
        return Err(GrantFault::new("GRANT_REVOKED"));
    }
    if !row.nonce_consumed {
        return Err(GrantFault::new("GRANT_STALE"));
    }
    if expired(&row, now_wall_ms)? {
        return Err(GrantFault::new("GRANT_EXPIRED"));
    }
    Ok(row)
}

pub fn parse_canonical_utc_ms(value: &str) -> Option<u64> {
    let bytes = value.as_bytes();
    if bytes.len() != 24
        || bytes[4] != b'-'
        || bytes[7] != b'-'
        || bytes[10] != b'T'
        || bytes[13] != b':'
        || bytes[16] != b':'
        || bytes[19] != b'.'
        || bytes[23] != b'Z'
    {
        return None;
    }
    let year: i32 = std::str::from_utf8(&bytes[0..4]).ok()?.parse().ok()?;
    let month: u32 = std::str::from_utf8(&bytes[5..7]).ok()?.parse().ok()?;
    let day: u32 = std::str::from_utf8(&bytes[8..10]).ok()?.parse().ok()?;
    let hour: u32 = std::str::from_utf8(&bytes[11..13]).ok()?.parse().ok()?;
    let minute: u32 = std::str::from_utf8(&bytes[14..16]).ok()?.parse().ok()?;
    let second: u32 = std::str::from_utf8(&bytes[17..19]).ok()?.parse().ok()?;
    let millis: u32 = std::str::from_utf8(&bytes[20..23]).ok()?.parse().ok()?;
    if !(1..=12).contains(&month) || hour > 23 || minute > 59 || second > 59 || millis > 999 {
        return None;
    }
    if day == 0 || day > days_in_month(year, month) {
        return None;
    }
    let days = days_from_civil(year, month, day);
    let total = days
        .checked_mul(86_400_000)?
        .checked_add(i64::from(hour) * 3_600_000)?
        .checked_add(i64::from(minute) * 60_000)?
        .checked_add(i64::from(second) * 1_000)?
        .checked_add(i64::from(millis))?;
    u64::try_from(total).ok()
}

fn days_in_month(year: i32, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if is_leap(year) => 29,
        2 => 28,
        _ => 0,
    }
}

fn is_leap(year: i32) -> bool {
    year % 4 == 0 && (year % 100 != 0 || year % 400 == 0)
}

fn days_from_civil(year: i32, month: u32, day: u32) -> i64 {
    let mut y = i64::from(year);
    let m = i64::from(month);
    let d = i64::from(day);
    if m <= 2 {
        y -= 1;
    }
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

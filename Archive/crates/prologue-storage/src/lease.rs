use rusqlite::{params, OptionalExtension};

use crate::{
    sqlite::{assert_mutation_clock, to_i64, to_u64, MutationClock},
    SqliteStore, StorageError,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LeaseClock<'a> {
    pub wall_time_ms: u64,
    pub monotonic_ms: u64,
    pub fingerprint: &'a str,
}

impl<'a> From<LeaseClock<'a>> for MutationClock<'a> {
    fn from(value: LeaseClock<'a>) -> Self {
        Self {
            wall_time_ms: value.wall_time_ms,
            monotonic_ms: value.monotonic_ms,
            fingerprint: value.fingerprint,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LeaseSnapshot {
    pub key: String,
    pub holder: String,
    pub fence: u64,
    pub expires_at_ms: u64,
    pub expires_at_monotonic_ms: u64,
    pub clock_fingerprint: String,
}

#[derive(Debug, Clone)]
struct CurrentLease {
    holder: String,
    fence: u64,
    expires_at_ms: u64,
    expires_at_monotonic_ms: u64,
    clock_fingerprint: String,
    last_monotonic_ms: u64,
}

fn checked_expiry(now: u64, ttl_ms: u64) -> Result<u64, StorageError> {
    if ttl_ms == 0 {
        return Err(StorageError::OptionsInvalid);
    }
    now.checked_add(ttl_ms).ok_or(StorageError::ClockUnsafe)
}

fn load_current(
    transaction: &rusqlite::Transaction<'_>,
    owner_digest: &str,
    key: &str,
) -> Result<Option<CurrentLease>, StorageError> {
    transaction
        .query_row(
            "SELECT holder, fence, expires_at_ms, expires_at_monotonic_ms, clock_fingerprint, last_monotonic_ms
             FROM leases WHERE owner_digest = ?1 AND lease_key = ?2",
            params![owner_digest, key],
            |row| {
                Ok(CurrentLease {
                    holder: row.get(0)?,
                    fence: to_u64(row.get(1)?).map_err(|_| rusqlite::Error::InvalidQuery)?,
                    expires_at_ms: to_u64(row.get(2)?).map_err(|_| rusqlite::Error::InvalidQuery)?,
                    expires_at_monotonic_ms: to_u64(row.get(3)?).map_err(|_| rusqlite::Error::InvalidQuery)?,
                    clock_fingerprint: row.get(4)?,
                    last_monotonic_ms: to_u64(row.get(5)?).map_err(|_| rusqlite::Error::InvalidQuery)?,
                })
            },
        )
        .optional()
        .map_err(|_| StorageError::Unavailable)
}

/// Fence validation that deliberately runs inside the caller's existing
/// `BEGIN IMMEDIATE` transaction. Atomic, journal and schema mutation owners
/// use this rather than a read-then-write side path.
pub(crate) fn assert_current_fence_in_transaction(
    transaction: &rusqlite::Transaction<'_>,
    owner_digest: &str,
    key: &str,
    fence: u64,
    clock: LeaseClock<'_>,
) -> Result<(), StorageError> {
    assert_mutation_clock(transaction, owner_digest, clock.into())?;
    let current = load_current(transaction, owner_digest, key)?.ok_or(StorageError::LeaseLost)?;
    if current.clock_fingerprint != clock.fingerprint
        || clock.monotonic_ms < current.last_monotonic_ms
    {
        return Err(StorageError::ClockUnsafe);
    }
    if current.fence != fence || clock.monotonic_ms >= current.expires_at_monotonic_ms {
        return Err(StorageError::LeaseLost);
    }
    Ok(())
}

fn load_mutation_fingerprint(
    transaction: &rusqlite::Transaction<'_>,
    owner_digest: &str,
) -> Result<Option<String>, StorageError> {
    transaction
        .query_row(
            "SELECT clock_fingerprint FROM mutation_clocks WHERE owner_digest = ?1",
            [owner_digest],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| StorageError::Unavailable)
}

fn upsert_mutation_clock(
    transaction: &rusqlite::Transaction<'_>,
    owner_digest: &str,
    clock: LeaseClock<'_>,
) -> Result<(), StorageError> {
    let wall_time_ms = i64::try_from(clock.wall_time_ms).map_err(|_| StorageError::ClockUnsafe)?;
    let monotonic_ms = i64::try_from(clock.monotonic_ms).map_err(|_| StorageError::ClockUnsafe)?;
    transaction
        .execute(
            "INSERT INTO mutation_clocks (owner_digest, wall_time_ms, monotonic_ms, clock_fingerprint)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(owner_digest) DO UPDATE SET
               wall_time_ms = excluded.wall_time_ms,
               monotonic_ms = excluded.monotonic_ms,
               clock_fingerprint = excluded.clock_fingerprint",
            params![owner_digest, wall_time_ms, monotonic_ms, clock.fingerprint],
        )
        .map_err(|_| StorageError::Unavailable)?;
    Ok(())
}

fn insert_acquired_lease(
    transaction: &rusqlite::Transaction<'_>,
    owner_digest: &str,
    key: &str,
    holder: &str,
    ttl_ms: u64,
    clock: LeaseClock<'_>,
    current: Option<&CurrentLease>,
) -> Result<LeaseSnapshot, StorageError> {
    let (fence, is_same_holder) = if let Some(current) = current {
        if current.clock_fingerprint != clock.fingerprint
            || clock.monotonic_ms < current.last_monotonic_ms
        {
            return Err(StorageError::ClockUnsafe);
        }
        if clock.monotonic_ms < current.expires_at_monotonic_ms && current.holder != holder {
            return Err(StorageError::LeaseHeld);
        }
        (
            if current.holder == holder && clock.monotonic_ms < current.expires_at_monotonic_ms {
                current.fence
            } else {
                current
                    .fence
                    .checked_add(1)
                    .ok_or(StorageError::ClockUnsafe)?
            },
            current.holder == holder,
        )
    } else {
        (1, false)
    };
    let expires_at_ms = checked_expiry(clock.wall_time_ms, ttl_ms)?;
    let expires_at_monotonic_ms = checked_expiry(clock.monotonic_ms, ttl_ms)?;
    let maximum = transaction
        .query_row(
            "SELECT max_fence FROM lease_fences WHERE owner_digest = ?1 AND lease_key = ?2",
            params![owner_digest, key],
            |row| row.get::<_, i64>(0),
        )
        .optional()
        .map_err(|_| StorageError::Unavailable)?
        .map(to_u64)
        .transpose()?
        .unwrap_or(0);
    let fence = if is_same_holder {
        fence
    } else {
        fence.max(maximum.checked_add(1).ok_or(StorageError::ClockUnsafe)?)
    };
    transaction
        .execute(
            "INSERT INTO leases (owner_digest, lease_key, holder, fence, expires_at_ms, expires_at_monotonic_ms, clock_fingerprint, last_monotonic_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(owner_digest, lease_key) DO UPDATE SET
               holder = excluded.holder, fence = excluded.fence, expires_at_ms = excluded.expires_at_ms,
               expires_at_monotonic_ms = excluded.expires_at_monotonic_ms, clock_fingerprint = excluded.clock_fingerprint,
               last_monotonic_ms = excluded.last_monotonic_ms",
            params![
                owner_digest,
                key,
                holder,
                to_i64(fence)?,
                to_i64(expires_at_ms)?,
                to_i64(expires_at_monotonic_ms)?,
                clock.fingerprint,
                to_i64(clock.monotonic_ms)?
            ],
        )
        .map_err(|_| StorageError::Unavailable)?;
    transaction
        .execute(
            "INSERT INTO lease_fences (owner_digest, lease_key, max_fence) VALUES (?1, ?2, ?3)
             ON CONFLICT(owner_digest, lease_key) DO UPDATE SET max_fence = MAX(max_fence, excluded.max_fence)",
            params![owner_digest, key, to_i64(fence)?],
        )
        .map_err(|_| StorageError::Unavailable)?;
    Ok(LeaseSnapshot {
        key: key.to_owned(),
        holder: holder.to_owned(),
        fence,
        expires_at_ms,
        expires_at_monotonic_ms,
        clock_fingerprint: clock.fingerprint.to_owned(),
    })
}

pub fn acquire(
    store: &SqliteStore,
    owner_digest: &str,
    key: &str,
    holder: &str,
    ttl_ms: u64,
    clock: LeaseClock<'_>,
) -> Result<LeaseSnapshot, StorageError> {
    if owner_digest.is_empty()
        || key.is_empty()
        || holder.is_empty()
        || clock.fingerprint.is_empty()
        || ttl_ms == 0
    {
        return Err(StorageError::OptionsInvalid);
    }
    store.immediate(|transaction| {
        let current = load_current(transaction, owner_digest, key)?;
        let stored_fingerprint = load_mutation_fingerprint(transaction, owner_digest)?;
        match stored_fingerprint.as_deref() {
            Some(stored) if stored != clock.fingerprint => {
                let epoch_live = current
                    .as_ref()
                    .is_some_and(|row| clock.wall_time_ms < row.expires_at_ms);
                if epoch_live {
                    return Err(StorageError::ClockUnsafe);
                }
                upsert_mutation_clock(transaction, owner_digest, clock)?;
                insert_acquired_lease(transaction, owner_digest, key, holder, ttl_ms, clock, None)
            }
            _ => {
                assert_mutation_clock(transaction, owner_digest, clock.into())?;
                insert_acquired_lease(
                    transaction,
                    owner_digest,
                    key,
                    holder,
                    ttl_ms,
                    clock,
                    current.as_ref(),
                )
            }
        }
    })
}

pub fn renew(
    store: &SqliteStore,
    owner_digest: &str,
    key: &str,
    holder: &str,
    fence: u64,
    ttl_ms: u64,
    clock: LeaseClock<'_>,
) -> Result<LeaseSnapshot, StorageError> {
    store.immediate(|transaction| {
        assert_mutation_clock(transaction, owner_digest, clock.into())?;
        let current = load_current(transaction, owner_digest, key)?.ok_or(StorageError::LeaseLost)?;
        if current.clock_fingerprint != clock.fingerprint || clock.monotonic_ms < current.last_monotonic_ms {
            return Err(StorageError::ClockUnsafe);
        }
        if current.holder != holder || current.fence != fence || clock.monotonic_ms >= current.expires_at_monotonic_ms {
            return Err(StorageError::LeaseLost);
        }
        let expires_at_ms = checked_expiry(clock.wall_time_ms, ttl_ms)?;
        let expires_at_monotonic_ms = checked_expiry(clock.monotonic_ms, ttl_ms)?;
        transaction
            .execute(
                "UPDATE leases SET expires_at_ms = ?1, expires_at_monotonic_ms = ?2, last_monotonic_ms = ?3
                 WHERE owner_digest = ?4 AND lease_key = ?5 AND holder = ?6 AND fence = ?7",
                params![to_i64(expires_at_ms)?, to_i64(expires_at_monotonic_ms)?, to_i64(clock.monotonic_ms)?, owner_digest, key, holder, to_i64(fence)?],
            )
            .map_err(|_| StorageError::Unavailable)?;
        Ok(LeaseSnapshot {
            key: key.to_owned(),
            holder: holder.to_owned(),
            fence,
            expires_at_ms,
            expires_at_monotonic_ms,
            clock_fingerprint: clock.fingerprint.to_owned(),
        })
    })
}

pub fn release(
    store: &SqliteStore,
    owner_digest: &str,
    key: &str,
    holder: &str,
    fence: u64,
) -> Result<(), StorageError> {
    store.immediate(|transaction| {
        let changed = transaction
            .execute(
                "DELETE FROM leases WHERE owner_digest = ?1 AND lease_key = ?2 AND holder = ?3 AND fence = ?4",
                params![owner_digest, key, holder, to_i64(fence)?],
            )
            .map_err(|_| StorageError::Unavailable)?;
        if changed != 1 {
            return Err(StorageError::LeaseLost);
        }
        Ok(())
    })
}

pub fn assert_current_fence(
    store: &SqliteStore,
    owner_digest: &str,
    key: &str,
    fence: u64,
    clock: LeaseClock<'_>,
) -> Result<(), StorageError> {
    store.immediate(|transaction| {
        assert_current_fence_in_transaction(transaction, owner_digest, key, fence, clock)
    })
}

//! The declared posture only tightens the native Host's existing authority.
//! Keep the guard through the effect's start, never for a process's whole lifetime.
use prologue_host_contract::HostError;
use std::sync::{Mutex, MutexGuard};

pub(crate) fn write_access(posture: &Mutex<String>) -> Result<MutexGuard<'_, String>, HostError> {
    let held = posture.lock().map_err(|_| {
        HostError::new(
            "COMMAND_DENIED",
            "The sandbox posture could not be checked.",
        )
    })?;
    if !matches!(held.as_str(), "workspace-write" | "danger-full-access") {
        return Err(HostError::new(
            "COMMAND_DENIED",
            "The read-only sandbox posture does not allow writes or commands.",
        ));
    }
    Ok(held)
}

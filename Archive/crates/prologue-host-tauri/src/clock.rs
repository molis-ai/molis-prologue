use std::time::{Instant, SystemTime, UNIX_EPOCH};

use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use getrandom::fill;
use serde::Serialize;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct HostClockReading {
    pub wall_time_ms: u64,
    pub monotonic_ms: u64,
    pub clock_fingerprint: String,
}

pub(crate) struct HostClock {
    started: Instant,
    fingerprint: String,
}

impl HostClock {
    pub(crate) fn new() -> Result<Self, ()> {
        let mut bytes = [0_u8; 24];
        fill(&mut bytes).map_err(|_| ())?;
        Ok(Self {
            started: Instant::now(),
            fingerprint: format!("clock:{}", URL_SAFE_NO_PAD.encode(bytes)),
        })
    }

    pub(crate) fn sample(&self) -> Result<HostClockReading, ()> {
        let wall_time_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(|_| ())?
            .as_millis()
            .try_into()
            .map_err(|_| ())?;
        let monotonic_ms = self
            .started
            .elapsed()
            .as_millis()
            .try_into()
            .map_err(|_| ())?;
        Ok(HostClockReading {
            wall_time_ms,
            monotonic_ms,
            clock_fingerprint: self.fingerprint.clone(),
        })
    }

    pub(crate) fn matches_fingerprint(&self, fingerprint: &str) -> bool {
        self.fingerprint == fingerprint
    }
}

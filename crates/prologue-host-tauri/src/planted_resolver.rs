//! Host-private planted resolver. No live DNS, no socket, no send.

#![allow(dead_code)]

#[path = "network_address.rs"]
mod network_address;
#[path = "route_profile.rs"]
mod route_profile;

use std::collections::HashMap;
use std::sync::Mutex;

use network_address::{AddressVerdict, classify_network_address};
use route_profile::lookup_route_profile;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ResolveFault {
    pub code: &'static str,
}

pub struct PlantedResolver {
    plants: Mutex<HashMap<String, Vec<Vec<u8>>>>,
}

impl PlantedResolver {
    pub fn new() -> Self {
        Self {
            plants: Mutex::new(HashMap::new()),
        }
    }

    pub fn clear(&self) {
        self.lock().clear();
    }

    pub fn plant(&self, host: &str, addresses: Vec<Vec<u8>>) {
        self.lock().insert(host.to_owned(), addresses);
    }

    pub fn resolve_route(&self, route_key: &str) -> Result<Vec<Vec<u8>>, ResolveFault> {
        let host = origin_host(route_key)?;
        let addresses = {
            let plants = self.lock();
            match plants.get(host) {
                Some(items) if !items.is_empty() => items.clone(),
                _ => {
                    return Err(ResolveFault {
                        code: "MODEL_NETWORK_TARGET_DENIED",
                    });
                }
            }
        };
        let mut any_denied = false;
        for address in &addresses {
            match classify_network_address(address) {
                Ok(AddressVerdict::Public) => {}
                Ok(AddressVerdict::Denied(_)) => any_denied = true,
                Err(fault) => {
                    return Err(ResolveFault { code: fault.code });
                }
            }
        }
        if any_denied {
            return Err(ResolveFault {
                code: "MODEL_NETWORK_TARGET_DENIED",
            });
        }
        Ok(addresses)
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, Vec<Vec<u8>>>> {
        self.plants.lock().expect("planted resolver")
    }
}

pub fn origin_host(route_key: &str) -> Result<&'static str, ResolveFault> {
    let profile =
        lookup_route_profile(route_key).map_err(|fault| ResolveFault { code: fault.code })?;
    host_from_origin(profile.origin)
}

fn host_from_origin(origin: &'static str) -> Result<&'static str, ResolveFault> {
    let Some(host) = origin.strip_prefix("https://") else {
        return Err(ResolveFault {
            code: "MODEL_INPUT_INVALID",
        });
    };
    if host.is_empty()
        || host.contains('@')
        || host.contains(':')
        || host.contains('/')
        || host.contains('?')
        || host.contains('#')
    {
        return Err(ResolveFault {
            code: "MODEL_INPUT_INVALID",
        });
    }
    Ok(host)
}

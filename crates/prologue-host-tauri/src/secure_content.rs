#[cfg(test)]
use std::{collections::HashMap, sync::Mutex};

use aes_gcm::{
    aead::{Aead, KeyInit, Payload},
    Aes256Gcm, Nonce,
};
use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
    Engine as _,
};
use getrandom::fill;
use hmac::{Hmac, Mac};
use keyring::Entry;
use prologue_host_contract::sha256_digest;
use prologue_storage::{secure_content::SecureMaterial, StorageError};
use sha2::Sha256;
use zeroize::Zeroize;

type HmacSha256 = Hmac<Sha256>;

pub(crate) struct KeychainVault {
    service: String,
    #[cfg(test)]
    synthetic_records: Option<Mutex<HashMap<String, String>>>,
}

impl KeychainVault {
    pub(crate) fn production() -> Self {
        Self {
            service: "com.prologue.host.v1".to_owned(),
            #[cfg(test)]
            synthetic_records: None,
        }
    }

    #[cfg(test)]
    #[allow(dead_code)]
    pub(crate) fn isolated(service: String) -> Self {
        Self {
            service,
            synthetic_records: Some(Mutex::new(HashMap::new())),
        }
    }

    /// Uses the production Keychain implementation with an explicitly isolated
    /// test service. It exists only while compiling the real macOS smoke test;
    /// ordinary MockRuntime tests use `isolated` above and never touch macOS.
    #[cfg(test)]
    #[allow(dead_code)]
    pub(crate) fn production_isolated(service: String) -> Self {
        Self {
            service,
            synthetic_records: None,
        }
    }

    #[cfg(test)]
    #[allow(dead_code)]
    pub(crate) fn synthetic_key_effect_count(&self) -> usize {
        self.synthetic_records
            .as_ref()
            .and_then(|records| records.lock().ok().map(|records| records.len()))
            .unwrap_or(0)
    }

    #[cfg(test)]
    #[allow(dead_code)]
    pub(crate) fn delete_test_record(&self, account: &str) -> Result<(), ()> {
        if let Some(records) = &self.synthetic_records {
            records.lock().map_err(|_| ())?.remove(account);
            return Ok(());
        }
        let entry = Entry::new(&self.service, account).map_err(|_| ())?;
        match entry.delete_credential() {
            Ok(()) => Ok(()),
            Err(_) if entry.get_password().is_err() => Ok(()),
            Err(_) => Err(()),
        }
    }

    #[cfg(test)]
    #[allow(dead_code)]
    pub(crate) fn test_record_absent(&self, account: &str) -> bool {
        if let Some(records) = &self.synthetic_records {
            return records
                .lock()
                .map(|records| !records.contains_key(account))
                .unwrap_or(false);
        }
        Entry::new(&self.service, account)
            .and_then(|entry| entry.get_password())
            .is_err()
    }

    pub(crate) fn owner_subject(&self) -> Result<String, ()> {
        self.load_or_create("owner-subject", "owner:")
    }

    fn kek(&self, owner_digest: &str) -> Result<[u8; 32], ()> {
        let account = format!("secure-kek:{owner_digest}");
        let value = self.load_or_create(&account, "")?;
        let bytes = STANDARD.decode(value).map_err(|_| ())?;
        bytes.try_into().map_err(|_| ())
    }

    fn attestation_key(&self) -> Result<[u8; 32], ()> {
        let value = self.load_or_create("attestation-key", "")?;
        let bytes = STANDARD.decode(value).map_err(|_| ())?;
        bytes.try_into().map_err(|_| ())
    }

    fn hmac_tag(&self, preimage: &[u8]) -> Result<[u8; 32], ()> {
        let mut key = self.attestation_key()?;
        let result = (|| {
            let mut mac = <HmacSha256 as Mac>::new_from_slice(&key).map_err(|_| ())?;
            mac.update(preimage);
            let mut tag = [0_u8; 32];
            tag.copy_from_slice(&mac.finalize().into_bytes());
            Ok(tag)
        })();
        key.zeroize();
        result
    }

    pub(crate) fn attestation_proof(&self, negotiation_preimage: &str) -> Result<String, ()> {
        let mut tag = self.hmac_tag(negotiation_preimage.as_bytes())?;
        let proof = format!("proof:{}", URL_SAFE_NO_PAD.encode(&tag));
        tag.zeroize();
        Ok(proof)
    }

    pub(crate) fn write_fingerprint(
        &self,
        owner_digest: &str,
        aad: &str,
        plaintext: &[u8],
    ) -> Result<String, StorageError> {
        let owner = owner_digest.as_bytes();
        let aad = aad.as_bytes();
        let mut preimage = b"prologue-secure-content-write-input-v1\0".to_vec();
        let result = (|| {
            for part in [owner, aad, plaintext] {
                let length = u32::try_from(part.len()).map_err(|_| StorageError::OptionsInvalid)?;
                preimage.extend_from_slice(&length.to_be_bytes());
                preimage.extend_from_slice(part);
            }
            let mut tag = self
                .hmac_tag(&preimage)
                .map_err(|_| StorageError::SecureContentUnavailable)?;
            let mut fingerprint = String::with_capacity(tag.len() * 2);
            const HEX: &[u8; 16] = b"0123456789abcdef";
            for byte in &tag {
                fingerprint.push(char::from(HEX[usize::from(byte >> 4)]));
                fingerprint.push(char::from(HEX[usize::from(byte & 0x0f)]));
            }
            tag.zeroize();
            Ok(fingerprint)
        })();
        preimage.zeroize();
        result
    }

    fn load_or_create(&self, account: &str, prefix: &str) -> Result<String, ()> {
        #[cfg(test)]
        if let Some(records) = &self.synthetic_records {
            let mut records = records.lock().map_err(|_| ())?;
            if let Some(existing) = records.get(account) {
                return Ok(existing.clone());
            }
            let mut bytes = [0_u8; 32];
            fill(&mut bytes).map_err(|_| ())?;
            let generated = if prefix.is_empty() {
                STANDARD.encode(bytes)
            } else {
                format!("{prefix}{}", URL_SAFE_NO_PAD.encode(bytes))
            };
            bytes.zeroize();
            records.insert(account.to_owned(), generated.clone());
            return Ok(generated);
        }
        let entry = Entry::new(&self.service, account).map_err(|_| ())?;
        if let Ok(existing) = entry.get_password() {
            return Ok(existing);
        }
        let mut bytes = [0_u8; 32];
        fill(&mut bytes).map_err(|_| ())?;
        let generated = if prefix.is_empty() {
            STANDARD.encode(bytes)
        } else {
            format!("{prefix}{}", URL_SAFE_NO_PAD.encode(bytes))
        };
        bytes.zeroize();
        entry.set_password(&generated).map_err(|_| ())?;
        entry.get_password().map_err(|_| ())
    }
}

pub(crate) fn owner_digest(app_id: &str, owner_subject_id: &str) -> String {
    sha256_digest(
        format!(
            "prologue-owner-namespace-v1\0{{\"appId\":{},\"ownerSubjectId\":{}}}",
            serde_json::to_string(app_id).unwrap_or_default(),
            serde_json::to_string(owner_subject_id).unwrap_or_default(),
        )
        .as_bytes(),
    )
}

pub(crate) fn provision_fingerprint(owner_digest: &str, aad: &str) -> String {
    sha256_digest(
        format!(
            "prologue-secure-content-provision-key-scope-v1\0{{\"aad\":{},\"ownerDigest\":{},\"purpose\":\"session\"}}",
            serde_json::to_string(aad).unwrap_or_default(),
            serde_json::to_string(owner_digest).unwrap_or_default(),
        )
        .as_bytes(),
    )
}

pub(crate) fn secure_reference() -> Result<String, StorageError> {
    let mut bytes = [0_u8; 18];
    fill(&mut bytes).map_err(|_| StorageError::SecureContentUnavailable)?;
    let reference = format!("secure:{}", URL_SAFE_NO_PAD.encode(bytes));
    bytes.zeroize();
    Ok(reference)
}

fn random_nonce() -> Result<[u8; 12], StorageError> {
    let mut bytes = [0_u8; 12];
    fill(&mut bytes).map_err(|_| StorageError::SecureContentUnavailable)?;
    Ok(bytes)
}

pub(crate) fn content_aad_bytes(
    owner_digest: &str,
    reference: &str,
    revision: u32,
    caller_aad: &str,
) -> Vec<u8> {
    format!(
        "prologue-secure-content-aad-v1\0{{\"ownerDigest\":{},\"refKind\":\"secure-content\",\"refId\":{},\"refRevision\":{},\"aad\":{}}}",
        serde_json::to_string(owner_digest).unwrap_or_default(),
        serde_json::to_string(reference).unwrap_or_default(),
        revision,
        serde_json::to_string(caller_aad).unwrap_or_default(),
    ).into_bytes()
}

pub(crate) fn wrapped_key_aad_bytes(
    owner_digest: &str,
    reference: &str,
    revision: u32,
    caller_aad: &str,
) -> Vec<u8> {
    format!(
        "prologue-secure-content-wrapped-key-aad-v1\0{{\"ownerDigest\":{},\"refKind\":\"secure-content\",\"refId\":{},\"refRevision\":{},\"cipherFormat\":\"aes-256-gcm@1\",\"aad\":{}}}",
        serde_json::to_string(owner_digest).unwrap_or_default(),
        serde_json::to_string(reference).unwrap_or_default(),
        revision,
        serde_json::to_string(caller_aad).unwrap_or_default(),
    )
    .into_bytes()
}

fn material(
    vault: &KeychainVault,
    owner_digest: &str,
    reference: &str,
    caller_aad: &str,
    plaintext: Option<&[u8]>,
) -> Result<SecureMaterial, StorageError> {
    let mut content_key = [0_u8; 32];
    fill(&mut content_key).map_err(|_| StorageError::SecureContentUnavailable)?;
    let content_aad = content_aad_bytes(owner_digest, reference, 1, caller_aad);
    let wrapping_aad = wrapped_key_aad_bytes(owner_digest, reference, 1, caller_aad);
    let result = (|| {
        let (ciphertext, ciphertext_nonce) = if let Some(plaintext) = plaintext {
            let nonce = random_nonce()?;
            let cipher = Aes256Gcm::new_from_slice(&content_key)
                .map_err(|_| StorageError::SecureContentUnavailable)?;
            let ciphertext = cipher
                .encrypt(
                    Nonce::from_slice(&nonce),
                    Payload {
                        msg: plaintext,
                        aad: &content_aad,
                    },
                )
                .map_err(|_| StorageError::SecureContentUnavailable)?;
            (Some(ciphertext), Some(nonce.to_vec()))
        } else {
            (None, None)
        };
        let mut kek = vault
            .kek(owner_digest)
            .map_err(|_| StorageError::SecureContentUnavailable)?;
        let wrap_nonce = random_nonce()?;
        let wrapped_key = Aes256Gcm::new_from_slice(&kek)
            .map_err(|_| StorageError::SecureContentUnavailable)?
            .encrypt(
                Nonce::from_slice(&wrap_nonce),
                Payload {
                    msg: &content_key,
                    aad: &wrapping_aad,
                },
            )
            .map_err(|_| StorageError::SecureContentUnavailable)?;
        kek.zeroize();
        Ok(SecureMaterial {
            ciphertext,
            ciphertext_nonce,
            wrapped_key,
            wrapped_key_nonce: wrap_nonce.to_vec(),
        })
    })();
    content_key.zeroize();
    result
}

pub(crate) fn provision_material(
    vault: &KeychainVault,
    owner_digest: &str,
    reference: &str,
    aad: &str,
) -> Result<SecureMaterial, StorageError> {
    material(vault, owner_digest, reference, aad, None)
}

pub(crate) fn write_material(
    vault: &KeychainVault,
    owner_digest: &str,
    reference: &str,
    aad: &str,
    plaintext: &[u8],
) -> Result<SecureMaterial, StorageError> {
    material(vault, owner_digest, reference, aad, Some(plaintext))
}

pub(crate) fn aad_digest(aad: &str) -> String {
    sha256_digest(aad.as_bytes())
}

pub(crate) fn open_consumed_provider_auth(
    vault: &KeychainVault,
    credential_id: &str,
    credential_revision: u32,
) -> Result<zeroize::Zeroizing<Vec<u8>>, StorageError> {
    let _ = vault.owner_subject();
    let _aad = format!(
        "prologue-credential-aad-v1:{{\"kind\":\"credential\",\"id\":{},\"revision\":{}}}",
        serde_json::to_string(credential_id).unwrap_or_default(),
        credential_revision
    );
    Err(StorageError::SecureContentUnavailable)
}

//! Host-private ResultResource DEK authority.

use std::fmt;

use aes_gcm::{
    Aes256Gcm, Nonce,
    aead::{Aead, KeyInit, Payload},
};
use hmac::{Hmac, Mac};
use prologue_storage::resource_crypto::{
    RESOURCE_CRYPTO_CODEC_VERSION_V1, RESOURCE_WRAPPED_DEK_BYTES_V1, ResourceAuthorityBinding,
    ResourceAuthorityEnvelopeV1, ResourceChunkBinding, ResourceCryptoAuthority,
    ResourceCryptoError, ResourceCursorMacInput, ResourceCursorMacV1, ResourceOpenedChunkV1,
    ResourceSealedChunkV1, canonical_authority_aad_v1, canonical_chunk_aad_v1,
    canonical_cursor_mac_v1,
};
use sha2::Sha256;
use zeroize::Zeroizing;

use super::secure_content::{KeychainVault, resource_random_dek, resource_random_nonce};

type HmacSha256 = Hmac<Sha256>;

const CURSOR_KEY_TAG: &[u8] = b"prologue.resource.cursor-mac-key.v1\0";

pub(crate) struct ResourceKeyAuthorityHandle<'host> {
    vault: &'host KeychainVault,
    owner_digest: String,
    host_instance_id: String,
}

impl fmt::Debug for ResourceKeyAuthorityHandle<'_> {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("ResourceKeyAuthorityHandle")
            .finish_non_exhaustive()
    }
}

pub(crate) fn attach_resource_key_authority<'host>(
    vault: &'host KeychainVault,
    owner_digest: &str,
    host_instance_id: &str,
) -> Result<ResourceKeyAuthorityHandle<'host>, ResourceCryptoError> {
    if !digest(owner_digest) || !safe_id(host_instance_id) {
        return Err(ResourceCryptoError::OptionsInvalid);
    }
    Ok(ResourceKeyAuthorityHandle {
        vault,
        owner_digest: owner_digest.to_owned(),
        host_instance_id: host_instance_id.to_owned(),
    })
}

impl ResourceCryptoAuthority for ResourceKeyAuthorityHandle<'_> {
    fn create_authority(
        &self,
        binding: &ResourceAuthorityBinding<'_>,
    ) -> Result<ResourceAuthorityEnvelopeV1, ResourceCryptoError> {
        self.assert_owner(binding.owner_digest)?;
        let aad = canonical_authority_aad_v1(binding)?;
        let dek = resource_random_dek().map_err(|_| ResourceCryptoError::Unavailable)?;
        let kek = self.resource_kek()?;
        let wrap_nonce = resource_random_nonce().map_err(|_| ResourceCryptoError::Unavailable)?;
        let wrapped = Aes256Gcm::new_from_slice(kek.as_ref())
            .map_err(|_| ResourceCryptoError::Unavailable)?
            .encrypt(
                Nonce::from_slice(&wrap_nonce),
                Payload {
                    msg: dek.as_ref(),
                    aad: &aad,
                },
            )
            .map_err(|_| ResourceCryptoError::Unavailable)?;
        let wrapped_dek: [u8; RESOURCE_WRAPPED_DEK_BYTES_V1] = wrapped
            .try_into()
            .map_err(|_| ResourceCryptoError::Unavailable)?;
        Ok(ResourceAuthorityEnvelopeV1::from_exact_parts(
            wrap_nonce,
            wrapped_dek,
        ))
    }

    fn seal_chunk(
        &self,
        authority: &ResourceAuthorityBinding<'_>,
        envelope: &ResourceAuthorityEnvelopeV1,
        chunk: ResourceChunkBinding,
        plaintext: &[u8],
    ) -> Result<ResourceSealedChunkV1, ResourceCryptoError> {
        self.assert_owner(authority.owner_digest)?;
        let plaintext_length =
            u32::try_from(plaintext.len()).map_err(|_| ResourceCryptoError::OptionsInvalid)?;
        if plaintext_length != chunk.plaintext_length {
            return Err(ResourceCryptoError::OptionsInvalid);
        }
        let aad = canonical_chunk_aad_v1(authority, chunk)?;
        let dek = self.open_dek(authority, envelope)?;
        let nonce = resource_random_nonce().map_err(|_| ResourceCryptoError::Unavailable)?;
        let sealed = Aes256Gcm::new_from_slice(dek.as_ref())
            .map_err(|_| ResourceCryptoError::Unavailable)?
            .encrypt(
                Nonce::from_slice(&nonce),
                Payload {
                    msg: plaintext,
                    aad: &aad,
                },
            )
            .map_err(|_| ResourceCryptoError::Unavailable)?;
        ResourceSealedChunkV1::from_exact_parts(nonce, sealed)
            .map_err(|_| ResourceCryptoError::Unavailable)
    }

    fn open_chunk(
        &self,
        authority: &ResourceAuthorityBinding<'_>,
        envelope: &ResourceAuthorityEnvelopeV1,
        chunk: ResourceChunkBinding,
        sealed: &ResourceSealedChunkV1,
    ) -> Result<ResourceOpenedChunkV1, ResourceCryptoError> {
        self.assert_owner(authority.owner_digest)?;
        let plaintext_length = chunk.plaintext_length;
        let aad = canonical_chunk_aad_v1(authority, chunk)?;
        let expected_sealed = usize::try_from(plaintext_length)
            .ok()
            .and_then(|length| length.checked_add(16))
            .ok_or(ResourceCryptoError::OptionsInvalid)?;
        if sealed.ciphertext_and_tag().len() != expected_sealed {
            return Err(ResourceCryptoError::IntegrityFailed);
        }
        let dek = self.open_dek(authority, envelope)?;
        let plaintext = Aes256Gcm::new_from_slice(dek.as_ref())
            .map_err(|_| ResourceCryptoError::Unavailable)?
            .decrypt(
                Nonce::from_slice(sealed.nonce()),
                Payload {
                    msg: sealed.ciphertext_and_tag(),
                    aad: &aad,
                },
            )
            .map_err(|_| ResourceCryptoError::IntegrityFailed)?;
        Ok(ResourceOpenedChunkV1::from_zeroizing(Zeroizing::new(
            plaintext,
        )))
    }

    fn sign_cursor(
        &self,
        input: &ResourceCursorMacInput<'_>,
    ) -> Result<ResourceCursorMacV1, ResourceCryptoError> {
        self.assert_owner(input.owner_digest)?;
        let preimage = canonical_cursor_mac_v1(input)?;
        let key = self.cursor_key()?;
        let mut mac = <HmacSha256 as Mac>::new_from_slice(key.as_ref())
            .map_err(|_| ResourceCryptoError::Unavailable)?;
        mac.update(&preimage);
        let mut tag = [0_u8; 32];
        tag.copy_from_slice(&mac.finalize().into_bytes());
        Ok(ResourceCursorMacV1::from_exact_bytes(tag))
    }

    fn verify_cursor(
        &self,
        input: &ResourceCursorMacInput<'_>,
        tag: &ResourceCursorMacV1,
    ) -> Result<(), ResourceCryptoError> {
        self.assert_owner(input.owner_digest)?;
        let preimage = canonical_cursor_mac_v1(input)?;
        let key = self.cursor_key()?;
        let mut mac = <HmacSha256 as Mac>::new_from_slice(key.as_ref())
            .map_err(|_| ResourceCryptoError::Unavailable)?;
        mac.update(&preimage);
        mac.verify_slice(tag.as_bytes())
            .map_err(|_| ResourceCryptoError::IntegrityFailed)
    }
}

impl ResourceKeyAuthorityHandle<'_> {
    fn assert_owner(&self, owner_digest: &str) -> Result<(), ResourceCryptoError> {
        let _active_instance = &self.host_instance_id;
        if owner_digest != self.owner_digest {
            return Err(ResourceCryptoError::OptionsInvalid);
        }
        Ok(())
    }

    fn resource_kek(&self) -> Result<Zeroizing<[u8; 32]>, ResourceCryptoError> {
        self.vault
            .resource_kek(&self.owner_digest)
            .map_err(|_| ResourceCryptoError::Unavailable)
    }

    fn open_dek(
        &self,
        binding: &ResourceAuthorityBinding<'_>,
        envelope: &ResourceAuthorityEnvelopeV1,
    ) -> Result<Zeroizing<[u8; 32]>, ResourceCryptoError> {
        let aad = canonical_authority_aad_v1(binding)?;
        let kek = self.resource_kek()?;
        let opened = Zeroizing::new(
            Aes256Gcm::new_from_slice(kek.as_ref())
                .map_err(|_| ResourceCryptoError::Unavailable)?
                .decrypt(
                    Nonce::from_slice(envelope.wrap_nonce()),
                    Payload {
                        msg: envelope.wrapped_dek(),
                        aad: &aad,
                    },
                )
                .map_err(|_| ResourceCryptoError::IntegrityFailed)?,
        );
        if opened.len() != 32 {
            return Err(ResourceCryptoError::IntegrityFailed);
        }
        let mut dek = Zeroizing::new([0_u8; 32]);
        dek.copy_from_slice(&opened);
        Ok(dek)
    }

    fn cursor_key(&self) -> Result<Zeroizing<[u8; 32]>, ResourceCryptoError> {
        let kek = self.resource_kek()?;
        let mut mac = <HmacSha256 as Mac>::new_from_slice(kek.as_ref())
            .map_err(|_| ResourceCryptoError::Unavailable)?;
        mac.update(CURSOR_KEY_TAG);
        let owner_length = u32::try_from(self.owner_digest.len())
            .map_err(|_| ResourceCryptoError::OptionsInvalid)?;
        mac.update(&owner_length.to_be_bytes());
        mac.update(self.owner_digest.as_bytes());
        let mut key = [0_u8; 32];
        key.copy_from_slice(&mac.finalize().into_bytes());
        Ok(Zeroizing::new(key))
    }
}

fn digest(value: &str) -> bool {
    value.len() == 71
        && value.starts_with("sha256:")
        && value.as_bytes()[7..]
            .iter()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(byte))
}

fn safe_id(value: &str) -> bool {
    let bytes = value.as_bytes();
    (1..=256).contains(&bytes.len())
        && bytes[0].is_ascii_alphanumeric()
        && bytes[1..].iter().all(|byte| {
            byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b':' | b'@' | b'-')
        })
}

#[cfg(test)]
pub(crate) fn synthetic_vault(service: String) -> KeychainVault {
    KeychainVault::isolated(service)
}

#[cfg(test)]
pub(crate) fn shared_synthetic_vault(service: String) -> KeychainVault {
    KeychainVault::resource_shared_isolated(service)
}

#[cfg(test)]
pub(crate) fn production_isolated_vault(service: String) -> KeychainVault {
    KeychainVault::production_isolated(service)
}

#[cfg(test)]
pub(crate) fn delete_test_owner_kek(vault: &KeychainVault, owner_digest: &str) -> Result<(), ()> {
    vault.delete_test_record(&format!("secure-kek:{owner_digest}"))
}

#[cfg(test)]
pub(crate) fn owner_kek_absent(vault: &KeychainVault, owner_digest: &str) -> bool {
    vault.test_record_absent(&format!("secure-kek:{owner_digest}"))
}

#[cfg(test)]
pub(crate) fn synthetic_key_effect_count(vault: &KeychainVault) -> usize {
    vault.resource_key_effect_count()
}

#[cfg(test)]
pub(crate) fn set_synthetic_resource_read_failure(vault: &KeychainVault, fail: bool) {
    vault.set_resource_read_failure(fail);
}

const _: u16 = RESOURCE_CRYPTO_CODEC_VERSION_V1;

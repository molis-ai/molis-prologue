//! ResultResource cryptographic authority contract and canonical encodings.
//!
//! Storage owns every durable/canonical byte relation. Implementations live at
//! the Host boundary so no key material or crypto substrate crosses into TS.

use std::fmt;

use thiserror::Error;
use zeroize::Zeroizing;

pub const RESOURCE_CRYPTO_CODEC_VERSION_V1: u16 = 1;
pub const RESOURCE_CHUNK_NONCE_BYTES_V1: usize = 12;
pub const RESOURCE_WRAPPED_DEK_BYTES_V1: usize = 48;
pub const RESOURCE_CURSOR_MAC_BYTES_V1: usize = 32;
pub const RESOURCE_CHUNK_MAX_PLAINTEXT_BYTES_V1: u32 = 262_144;

const AUTHORITY_AAD_TAG: &[u8] = b"prologue.resource.authority-wrap.v1\0";
const CHUNK_AAD_TAG: &[u8] = b"prologue.resource.chunk-aead.v1\0";
const CURSOR_MAC_TAG: &[u8] = b"prologue.resource.list-cursor-mac.v1\0";
const AUTHORITY_ENVELOPE_TAG: &[u8] = b"prologue.resource.authority-envelope.v1\0";
const AUTHORITY_ENVELOPE_BYTES_V1: usize =
    AUTHORITY_ENVELOPE_TAG.len() + RESOURCE_CHUNK_NONCE_BYTES_V1 + RESOURCE_WRAPPED_DEK_BYTES_V1;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum ResourceCryptoError {
    #[error("RUNTIME_OPTIONS_INVALID")]
    OptionsInvalid,
    #[error("RESOURCE_UNAVAILABLE")]
    Unavailable,
    #[error("RESOURCE_INTEGRITY_FAILED")]
    IntegrityFailed,
}

pub struct ResourceAuthorityBinding<'a> {
    pub owner_digest: &'a str,
    pub authority_digest: &'a str,
    pub stage_id: &'a str,
    pub target_resource_id: &'a str,
    pub target_revision: u32,
    pub command_fingerprint: &'a str,
    pub codec_version: u16,
}

pub struct ResourceChunkBinding {
    pub chunk_index: u32,
    pub plaintext_length: u32,
    pub codec_version: u16,
}

pub struct ResourceCursorLast<'a> {
    pub created_at_ms: u64,
    pub resource_id: &'a str,
    pub resource_revision: u32,
}

pub struct ResourceCursorMacInput<'a> {
    pub owner_digest: &'a str,
    pub session_id: &'a str,
    pub session_revision: u32,
    pub query_digest: &'a str,
    pub snapshot_wall_time_ms: u64,
    pub publish_watermark: u64,
    pub last: ResourceCursorLast<'a>,
}

pub struct ResourceAuthorityEnvelopeV1 {
    wrap_nonce: Zeroizing<[u8; RESOURCE_CHUNK_NONCE_BYTES_V1]>,
    wrapped_dek: Zeroizing<[u8; RESOURCE_WRAPPED_DEK_BYTES_V1]>,
}

impl ResourceAuthorityEnvelopeV1 {
    pub fn from_exact_parts(
        wrap_nonce: [u8; RESOURCE_CHUNK_NONCE_BYTES_V1],
        wrapped_dek: [u8; RESOURCE_WRAPPED_DEK_BYTES_V1],
    ) -> Self {
        Self {
            wrap_nonce: Zeroizing::new(wrap_nonce),
            wrapped_dek: Zeroizing::new(wrapped_dek),
        }
    }

    pub fn wrap_nonce(&self) -> &[u8; RESOURCE_CHUNK_NONCE_BYTES_V1] {
        &self.wrap_nonce
    }

    pub fn wrapped_dek(&self) -> &[u8; RESOURCE_WRAPPED_DEK_BYTES_V1] {
        &self.wrapped_dek
    }
}

impl fmt::Debug for ResourceAuthorityEnvelopeV1 {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("ResourceAuthorityEnvelopeV1")
            .finish_non_exhaustive()
    }
}

pub struct ResourceSealedChunkV1 {
    nonce: Zeroizing<[u8; RESOURCE_CHUNK_NONCE_BYTES_V1]>,
    ciphertext_and_tag: Zeroizing<Vec<u8>>,
}

impl ResourceSealedChunkV1 {
    pub fn from_exact_parts(
        nonce: [u8; RESOURCE_CHUNK_NONCE_BYTES_V1],
        ciphertext_and_tag: Vec<u8>,
    ) -> Result<Self, ResourceCryptoError> {
        if !(17..=(RESOURCE_CHUNK_MAX_PLAINTEXT_BYTES_V1 as usize + 16))
            .contains(&ciphertext_and_tag.len())
        {
            return Err(ResourceCryptoError::OptionsInvalid);
        }
        Ok(Self {
            nonce: Zeroizing::new(nonce),
            ciphertext_and_tag: Zeroizing::new(ciphertext_and_tag),
        })
    }

    pub fn nonce(&self) -> &[u8; RESOURCE_CHUNK_NONCE_BYTES_V1] {
        &self.nonce
    }

    pub fn ciphertext_and_tag(&self) -> &[u8] {
        &self.ciphertext_and_tag
    }

    pub fn into_zeroizing_parts(
        self,
    ) -> (
        Zeroizing<[u8; RESOURCE_CHUNK_NONCE_BYTES_V1]>,
        Zeroizing<Vec<u8>>,
    ) {
        (self.nonce, self.ciphertext_and_tag)
    }
}

impl fmt::Debug for ResourceSealedChunkV1 {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("ResourceSealedChunkV1")
            .finish_non_exhaustive()
    }
}

pub struct ResourceOpenedChunkV1(Zeroizing<Vec<u8>>);

impl ResourceOpenedChunkV1 {
    pub fn from_zeroizing(plaintext: Zeroizing<Vec<u8>>) -> Self {
        Self(plaintext)
    }

    pub fn as_bytes(&self) -> &[u8] {
        &self.0
    }

    pub fn into_zeroizing(self) -> Zeroizing<Vec<u8>> {
        self.0
    }
}

impl fmt::Debug for ResourceOpenedChunkV1 {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("ResourceOpenedChunkV1")
            .finish_non_exhaustive()
    }
}

pub struct ResourceCursorMacV1(Zeroizing<[u8; RESOURCE_CURSOR_MAC_BYTES_V1]>);

impl ResourceCursorMacV1 {
    pub fn from_exact_bytes(tag: [u8; RESOURCE_CURSOR_MAC_BYTES_V1]) -> Self {
        Self(Zeroizing::new(tag))
    }

    pub fn as_bytes(&self) -> &[u8; RESOURCE_CURSOR_MAC_BYTES_V1] {
        &self.0
    }
}

impl fmt::Debug for ResourceCursorMacV1 {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("ResourceCursorMacV1")
            .finish_non_exhaustive()
    }
}

pub trait ResourceCryptoAuthority: Send + Sync {
    fn create_authority(
        &self,
        binding: &ResourceAuthorityBinding<'_>,
    ) -> Result<ResourceAuthorityEnvelopeV1, ResourceCryptoError>;

    fn seal_chunk(
        &self,
        authority: &ResourceAuthorityBinding<'_>,
        envelope: &ResourceAuthorityEnvelopeV1,
        chunk: ResourceChunkBinding,
        plaintext: &[u8],
    ) -> Result<ResourceSealedChunkV1, ResourceCryptoError>;

    fn open_chunk(
        &self,
        authority: &ResourceAuthorityBinding<'_>,
        envelope: &ResourceAuthorityEnvelopeV1,
        chunk: ResourceChunkBinding,
        sealed: &ResourceSealedChunkV1,
    ) -> Result<ResourceOpenedChunkV1, ResourceCryptoError>;

    fn sign_cursor(
        &self,
        input: &ResourceCursorMacInput<'_>,
    ) -> Result<ResourceCursorMacV1, ResourceCryptoError>;

    fn verify_cursor(
        &self,
        input: &ResourceCursorMacInput<'_>,
        tag: &ResourceCursorMacV1,
    ) -> Result<(), ResourceCryptoError>;
}

pub fn canonical_authority_aad_v1(
    binding: &ResourceAuthorityBinding<'_>,
) -> Result<Zeroizing<Vec<u8>>, ResourceCryptoError> {
    validate_authority(binding)?;
    let mut encoded = Zeroizing::new(Vec::with_capacity(384));
    encoded.extend_from_slice(AUTHORITY_AAD_TAG);
    push_string(&mut encoded, binding.owner_digest)?;
    push_string(&mut encoded, binding.authority_digest)?;
    push_string(&mut encoded, binding.stage_id)?;
    push_string(&mut encoded, binding.target_resource_id)?;
    encoded.extend_from_slice(&binding.target_revision.to_be_bytes());
    push_string(&mut encoded, binding.command_fingerprint)?;
    encoded.extend_from_slice(&binding.codec_version.to_be_bytes());
    Ok(encoded)
}

pub fn canonical_chunk_aad_v1(
    authority: &ResourceAuthorityBinding<'_>,
    chunk: ResourceChunkBinding,
) -> Result<Zeroizing<Vec<u8>>, ResourceCryptoError> {
    validate_authority(authority)?;
    validate_chunk(&chunk)?;
    let mut encoded = Zeroizing::new(Vec::with_capacity(400));
    encoded.extend_from_slice(CHUNK_AAD_TAG);
    push_string(&mut encoded, authority.owner_digest)?;
    push_string(&mut encoded, authority.authority_digest)?;
    push_string(&mut encoded, authority.stage_id)?;
    push_string(&mut encoded, authority.target_resource_id)?;
    encoded.extend_from_slice(&authority.target_revision.to_be_bytes());
    push_string(&mut encoded, authority.command_fingerprint)?;
    encoded.extend_from_slice(&authority.codec_version.to_be_bytes());
    encoded.extend_from_slice(&chunk.chunk_index.to_be_bytes());
    encoded.extend_from_slice(&chunk.plaintext_length.to_be_bytes());
    encoded.extend_from_slice(&chunk.codec_version.to_be_bytes());
    Ok(encoded)
}

pub fn canonical_cursor_mac_v1(
    input: &ResourceCursorMacInput<'_>,
) -> Result<Zeroizing<Vec<u8>>, ResourceCryptoError> {
    validate_cursor(input)?;
    let mut encoded = Zeroizing::new(Vec::with_capacity(320));
    encoded.extend_from_slice(CURSOR_MAC_TAG);
    push_string(&mut encoded, input.owner_digest)?;
    push_string(&mut encoded, input.session_id)?;
    encoded.extend_from_slice(&input.session_revision.to_be_bytes());
    push_string(&mut encoded, input.query_digest)?;
    encoded.extend_from_slice(&input.snapshot_wall_time_ms.to_be_bytes());
    encoded.extend_from_slice(&input.publish_watermark.to_be_bytes());
    encoded.extend_from_slice(&input.last.created_at_ms.to_be_bytes());
    push_string(&mut encoded, input.last.resource_id)?;
    encoded.extend_from_slice(&input.last.resource_revision.to_be_bytes());
    Ok(encoded)
}

pub(crate) fn encode_authority_envelope_v1(
    envelope: &ResourceAuthorityEnvelopeV1,
) -> Zeroizing<Vec<u8>> {
    let mut encoded = Zeroizing::new(Vec::with_capacity(AUTHORITY_ENVELOPE_BYTES_V1));
    encoded.extend_from_slice(AUTHORITY_ENVELOPE_TAG);
    encoded.extend_from_slice(envelope.wrap_nonce());
    encoded.extend_from_slice(envelope.wrapped_dek());
    encoded
}

pub(crate) fn decode_authority_envelope_v1(
    bytes: &[u8],
) -> Result<ResourceAuthorityEnvelopeV1, ResourceCryptoError> {
    if bytes.len() != AUTHORITY_ENVELOPE_BYTES_V1 || !bytes.starts_with(AUTHORITY_ENVELOPE_TAG) {
        return Err(ResourceCryptoError::IntegrityFailed);
    }
    let nonce_start = AUTHORITY_ENVELOPE_TAG.len();
    let wrapped_start = nonce_start + RESOURCE_CHUNK_NONCE_BYTES_V1;
    let wrap_nonce = bytes[nonce_start..wrapped_start]
        .try_into()
        .map_err(|_| ResourceCryptoError::IntegrityFailed)?;
    let wrapped_dek = bytes[wrapped_start..]
        .try_into()
        .map_err(|_| ResourceCryptoError::IntegrityFailed)?;
    Ok(ResourceAuthorityEnvelopeV1::from_exact_parts(
        wrap_nonce,
        wrapped_dek,
    ))
}

fn validate_authority(binding: &ResourceAuthorityBinding<'_>) -> Result<(), ResourceCryptoError> {
    if !digest(binding.owner_digest)
        || !digest(binding.authority_digest)
        || !safe_id(binding.stage_id)
        || !safe_id(binding.target_resource_id)
        || !revision(binding.target_revision)
        || !digest(binding.command_fingerprint)
        || binding.codec_version != RESOURCE_CRYPTO_CODEC_VERSION_V1
    {
        return Err(ResourceCryptoError::OptionsInvalid);
    }
    Ok(())
}

fn validate_chunk(chunk: &ResourceChunkBinding) -> Result<(), ResourceCryptoError> {
    if chunk.codec_version != RESOURCE_CRYPTO_CODEC_VERSION_V1
        || !(1..=RESOURCE_CHUNK_MAX_PLAINTEXT_BYTES_V1).contains(&chunk.plaintext_length)
    {
        return Err(ResourceCryptoError::OptionsInvalid);
    }
    Ok(())
}

fn validate_cursor(input: &ResourceCursorMacInput<'_>) -> Result<(), ResourceCryptoError> {
    if !digest(input.owner_digest)
        || !safe_id(input.session_id)
        || !revision(input.session_revision)
        || !digest(input.query_digest)
        || !safe_id(input.last.resource_id)
        || !revision(input.last.resource_revision)
    {
        return Err(ResourceCryptoError::OptionsInvalid);
    }
    Ok(())
}

fn push_string(output: &mut Vec<u8>, value: &str) -> Result<(), ResourceCryptoError> {
    let length = u32::try_from(value.len()).map_err(|_| ResourceCryptoError::OptionsInvalid)?;
    output.extend_from_slice(&length.to_be_bytes());
    output.extend_from_slice(value.as_bytes());
    Ok(())
}

fn digest(value: &str) -> bool {
    value.len() == 71
        && value.starts_with("sha256:")
        && value.as_bytes()[7..]
            .iter()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(byte))
}

fn revision(value: u32) -> bool {
    (1..=2_147_483_647).contains(&value)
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
mod tests {
    use super::*;

    const OWNER: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const AUTHORITY: &str =
        "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const COMMAND: &str = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";

    fn authority() -> ResourceAuthorityBinding<'static> {
        ResourceAuthorityBinding {
            owner_digest: OWNER,
            authority_digest: AUTHORITY,
            stage_id: "stage-one",
            target_resource_id: "resource-one",
            target_revision: 1,
            command_fingerprint: COMMAND,
            codec_version: RESOURCE_CRYPTO_CODEC_VERSION_V1,
        }
    }

    #[test]
    fn trait_is_object_safe() {
        fn assert_object_safe(_: Option<&dyn ResourceCryptoAuthority>) {}
        assert_object_safe(None);
    }

    #[test]
    fn canonical_encodings_are_length_framed_and_closed() {
        let aad = canonical_authority_aad_v1(&authority()).expect("authority aad");
        assert!(aad.starts_with(AUTHORITY_AAD_TAG));
        assert_eq!(
            &aad[AUTHORITY_AAD_TAG.len()..AUTHORITY_AAD_TAG.len() + 4],
            &(OWNER.len() as u32).to_be_bytes()
        );

        let mut invalid = authority();
        invalid.codec_version = 2;
        assert_eq!(
            canonical_authority_aad_v1(&invalid).expect_err("closed version"),
            ResourceCryptoError::OptionsInvalid
        );
    }

    #[test]
    fn envelope_codec_is_exact_and_rejects_legacy_occupancy() {
        let envelope = ResourceAuthorityEnvelopeV1::from_exact_parts([7; 12], [9; 48]);
        let encoded = encode_authority_envelope_v1(&envelope);
        assert_eq!(encoded.len(), AUTHORITY_ENVELOPE_BYTES_V1);
        let decoded = decode_authority_envelope_v1(&encoded).expect("decode");
        assert_eq!(decoded.wrap_nonce(), &[7; 12]);
        assert_eq!(decoded.wrapped_dek(), &[9; 48]);
        assert_eq!(
            decode_authority_envelope_v1(&[0; 32]).expect_err("legacy occupancy"),
            ResourceCryptoError::IntegrityFailed
        );
    }
}

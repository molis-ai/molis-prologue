use prologue_storage::resource_crypto::{
    RESOURCE_CHUNK_MAX_PLAINTEXT_BYTES_V1, RESOURCE_CRYPTO_CODEC_VERSION_V1,
    ResourceAuthorityBinding, ResourceChunkBinding, ResourceCryptoAuthority, ResourceCryptoError,
    ResourceCursorLast, ResourceCursorMacInput, ResourceSealedChunkV1, canonical_authority_aad_v1,
    canonical_chunk_aad_v1, canonical_cursor_mac_v1,
};

const OWNER: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const AUTHORITY: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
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
fn public_trait_remains_object_safe() {
    fn accepts(_: Option<&dyn ResourceCryptoAuthority>) {}
    accepts(None);
}

#[test]
fn canonical_relations_are_typed_and_field_sensitive() {
    let authority_aad = canonical_authority_aad_v1(&authority()).expect("authority");
    let chunk_aad = canonical_chunk_aad_v1(
        &authority(),
        ResourceChunkBinding {
            chunk_index: 7,
            plaintext_length: 11,
            codec_version: 1,
        },
    )
    .expect("chunk");
    assert_ne!(authority_aad.as_slice(), chunk_aad.as_slice());

    let cursor = canonical_cursor_mac_v1(&ResourceCursorMacInput {
        owner_digest: OWNER,
        session_id: "session-one",
        session_revision: 1,
        query_digest: AUTHORITY,
        snapshot_wall_time_ms: 100,
        publish_watermark: 9,
        last: ResourceCursorLast {
            created_at_ms: 90,
            resource_id: "resource-one",
            resource_revision: 1,
        },
    })
    .expect("cursor");
    assert!(cursor.starts_with(b"prologue.resource.list-cursor-mac.v1\0"));
}

#[test]
fn invalid_binding_is_rejected_before_an_authority_can_run() {
    let mut invalid = authority();
    invalid.owner_digest = "foreign";
    assert_eq!(
        canonical_authority_aad_v1(&invalid).expect_err("invalid"),
        ResourceCryptoError::OptionsInvalid
    );
}

#[test]
fn chunk_length_is_closed_to_one_through_256_kib() {
    for length in [0, RESOURCE_CHUNK_MAX_PLAINTEXT_BYTES_V1 + 1] {
        assert_eq!(
            canonical_chunk_aad_v1(
                &authority(),
                ResourceChunkBinding {
                    chunk_index: 0,
                    plaintext_length: length,
                    codec_version: 1,
                },
            )
            .expect_err("invalid chunk length"),
            ResourceCryptoError::OptionsInvalid
        );
    }
    assert_eq!(
        ResourceSealedChunkV1::from_exact_parts([0; 12], vec![0; 16])
            .expect_err("zero plaintext ciphertext"),
        ResourceCryptoError::OptionsInvalid
    );
    assert_eq!(
        ResourceSealedChunkV1::from_exact_parts(
            [0; 12],
            vec![0; RESOURCE_CHUNK_MAX_PLAINTEXT_BYTES_V1 as usize + 17],
        )
        .expect_err("oversized ciphertext"),
        ResourceCryptoError::OptionsInvalid
    );
    canonical_chunk_aad_v1(
        &authority(),
        ResourceChunkBinding {
            chunk_index: u32::MAX,
            plaintext_length: RESOURCE_CHUNK_MAX_PLAINTEXT_BYTES_V1,
            codec_version: 1,
        },
    )
    .expect("maximum chunk accepted");
    ResourceSealedChunkV1::from_exact_parts(
        [0; 12],
        vec![0; RESOURCE_CHUNK_MAX_PLAINTEXT_BYTES_V1 as usize + 16],
    )
    .expect("maximum sealed chunk accepted");
}

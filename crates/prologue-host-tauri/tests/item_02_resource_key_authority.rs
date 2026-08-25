use prologue_storage::resource_crypto::{
    RESOURCE_CHUNK_MAX_PLAINTEXT_BYTES_V1, RESOURCE_CRYPTO_CODEC_VERSION_V1,
    ResourceAuthorityBinding, ResourceAuthorityEnvelopeV1, ResourceChunkBinding,
    ResourceCryptoAuthority, ResourceCryptoError, ResourceCursorLast, ResourceCursorMacInput,
    ResourceSealedChunkV1,
};

#[allow(dead_code)]
#[path = "../src/lib.rs"]
mod plugin_under_test;

use plugin_under_test::resource_key_authority::{
    attach_resource_key_authority, set_synthetic_resource_read_failure, shared_synthetic_vault,
    synthetic_key_effect_count, synthetic_vault,
};

const OWNER: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const FOREIGN_OWNER: &str =
    "sha256:ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff";
const AUTHORITY: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const COMMAND: &str = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const QUERY: &str = "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";

fn authority(owner: &'static str) -> ResourceAuthorityBinding<'static> {
    ResourceAuthorityBinding {
        owner_digest: owner,
        authority_digest: AUTHORITY,
        stage_id: "stage-one",
        target_resource_id: "resource-one",
        target_revision: 1,
        command_fingerprint: COMMAND,
        codec_version: RESOURCE_CRYPTO_CODEC_VERSION_V1,
    }
}

fn chunk(length: u32) -> ResourceChunkBinding {
    ResourceChunkBinding {
        chunk_index: 3,
        plaintext_length: length,
        codec_version: RESOURCE_CRYPTO_CODEC_VERSION_V1,
    }
}

fn cursor(query: &'static str, watermark: u64) -> ResourceCursorMacInput<'static> {
    ResourceCursorMacInput {
        owner_digest: OWNER,
        session_id: "session-one",
        session_revision: 1,
        query_digest: query,
        snapshot_wall_time_ms: 1000,
        publish_watermark: watermark,
        last: ResourceCursorLast {
            created_at_ms: 900,
            resource_id: "resource-one",
            resource_revision: 1,
        },
    }
}

#[test]
fn same_owner_restart_round_trip_and_cursor_mac() {
    let vault = synthetic_vault("com.prologue.test.resource-authority.round-trip".to_owned());
    let first = attach_resource_key_authority(&vault, OWNER, "host-instance-one").expect("attach");
    assert_eq!(format!("{first:?}"), "ResourceKeyAuthorityHandle { .. }");
    let envelope = first
        .create_authority(&authority(OWNER))
        .expect("authority");
    let sealed = first
        .seal_chunk(&authority(OWNER), &envelope, chunk(14), b"hello resource")
        .expect("seal");
    let second_sealed = first
        .seal_chunk(&authority(OWNER), &envelope, chunk(14), b"hello resource")
        .expect("seal again");
    assert_ne!(sealed.nonce(), second_sealed.nonce());
    let tag = first.sign_cursor(&cursor(QUERY, 7)).expect("cursor");

    let restarted =
        attach_resource_key_authority(&vault, OWNER, "host-instance-two").expect("restart attach");
    let opened = restarted
        .open_chunk(&authority(OWNER), &envelope, chunk(14), &sealed)
        .expect("restart open");
    assert_eq!(opened.as_bytes(), b"hello resource");
    restarted
        .verify_cursor(&cursor(QUERY, 7), &tag)
        .expect("restart verify");
    assert_eq!(
        restarted
            .verify_cursor(&cursor(QUERY, 8), &tag)
            .expect_err("watermark drift"),
        ResourceCryptoError::IntegrityFailed
    );
    let mut query_drift = cursor(COMMAND, 7);
    assert_eq!(
        restarted
            .verify_cursor(&query_drift, &tag)
            .expect_err("query drift"),
        ResourceCryptoError::IntegrityFailed
    );
    query_drift = cursor(QUERY, 7);
    query_drift.snapshot_wall_time_ms += 1;
    assert_eq!(
        restarted
            .verify_cursor(&query_drift, &tag)
            .expect_err("snapshot drift"),
        ResourceCryptoError::IntegrityFailed
    );
    query_drift = cursor(QUERY, 7);
    query_drift.last.created_at_ms += 1;
    assert_eq!(
        restarted
            .verify_cursor(&query_drift, &tag)
            .expect_err("last time drift"),
        ResourceCryptoError::IntegrityFailed
    );
    query_drift = cursor(QUERY, 7);
    query_drift.last.resource_id = "resource-two";
    assert_eq!(
        restarted
            .verify_cursor(&query_drift, &tag)
            .expect_err("last id drift"),
        ResourceCryptoError::IntegrityFailed
    );
    query_drift = cursor(QUERY, 7);
    query_drift.last.resource_revision = 2;
    assert_eq!(
        restarted
            .verify_cursor(&query_drift, &tag)
            .expect_err("last revision drift"),
        ResourceCryptoError::IntegrityFailed
    );
    query_drift = cursor(QUERY, 7);
    query_drift.session_id = "session-two";
    assert_eq!(
        restarted
            .verify_cursor(&query_drift, &tag)
            .expect_err("session id drift"),
        ResourceCryptoError::IntegrityFailed
    );
    query_drift = cursor(QUERY, 7);
    query_drift.session_revision = 2;
    assert_eq!(
        restarted
            .verify_cursor(&query_drift, &tag)
            .expect_err("session revision drift"),
        ResourceCryptoError::IntegrityFailed
    );
}

#[test]
fn foreign_owner_and_invalid_inputs_have_no_foreign_key_effect() {
    let vault = synthetic_vault("com.prologue.test.resource-authority.foreign".to_owned());
    let owner = attach_resource_key_authority(&vault, OWNER, "host-instance-one").expect("owner");
    let envelope = owner
        .create_authority(&authority(OWNER))
        .expect("authority");
    let sealed = owner
        .seal_chunk(&authority(OWNER), &envelope, chunk(4), b"body")
        .expect("seal");
    assert_eq!(synthetic_key_effect_count(&vault), 1);
    let foreign =
        attach_resource_key_authority(&vault, FOREIGN_OWNER, "host-instance-two").expect("foreign");
    assert_eq!(
        foreign
            .open_chunk(&authority(OWNER), &envelope, chunk(4), &sealed)
            .expect_err("foreign owner"),
        ResourceCryptoError::OptionsInvalid
    );
    assert_eq!(synthetic_key_effect_count(&vault), 1);
    assert_eq!(
        owner
            .seal_chunk(&authority(OWNER), &envelope, chunk(5), b"body")
            .expect_err("length mismatch"),
        ResourceCryptoError::OptionsInvalid
    );
    assert_eq!(synthetic_key_effect_count(&vault), 1);
    assert_eq!(
        owner
            .seal_chunk(&authority(OWNER), &envelope, chunk(0), b"")
            .expect_err("zero chunk"),
        ResourceCryptoError::OptionsInvalid
    );
    let oversized = vec![0_u8; RESOURCE_CHUNK_MAX_PLAINTEXT_BYTES_V1 as usize + 1];
    assert_eq!(
        owner
            .seal_chunk(
                &authority(OWNER),
                &envelope,
                chunk(RESOURCE_CHUNK_MAX_PLAINTEXT_BYTES_V1 + 1),
                &oversized,
            )
            .expect_err("oversized chunk"),
        ResourceCryptoError::OptionsInvalid
    );
    assert_eq!(
        owner
            .open_chunk(&authority(OWNER), &envelope, chunk(0), &sealed)
            .expect_err("zero open"),
        ResourceCryptoError::OptionsInvalid
    );
    assert_eq!(
        owner
            .open_chunk(
                &authority(OWNER),
                &envelope,
                chunk(RESOURCE_CHUNK_MAX_PLAINTEXT_BYTES_V1 + 1),
                &sealed,
            )
            .expect_err("oversized open"),
        ResourceCryptoError::OptionsInvalid
    );
}

#[test]
fn envelope_nonce_ciphertext_and_aad_tamper_return_no_plaintext() {
    let vault = synthetic_vault("com.prologue.test.resource-authority.tamper".to_owned());
    let handle = attach_resource_key_authority(&vault, OWNER, "host-instance-one").expect("attach");
    let envelope = handle
        .create_authority(&authority(OWNER))
        .expect("authority");
    let sealed = handle
        .seal_chunk(&authority(OWNER), &envelope, chunk(6), b"secret")
        .expect("seal");

    let mut wrap_nonce = *envelope.wrap_nonce();
    wrap_nonce[0] ^= 1;
    let bad_envelope =
        ResourceAuthorityEnvelopeV1::from_exact_parts(wrap_nonce, *envelope.wrapped_dek());
    assert_eq!(
        handle
            .open_chunk(&authority(OWNER), &bad_envelope, chunk(6), &sealed)
            .expect_err("envelope nonce"),
        ResourceCryptoError::IntegrityFailed
    );

    let mut wrapped_dek = *envelope.wrapped_dek();
    wrapped_dek[0] ^= 1;
    let bad_wrapped_dek =
        ResourceAuthorityEnvelopeV1::from_exact_parts(*envelope.wrap_nonce(), wrapped_dek);
    assert_eq!(
        handle
            .open_chunk(&authority(OWNER), &bad_wrapped_dek, chunk(6), &sealed)
            .expect_err("wrapped dek"),
        ResourceCryptoError::IntegrityFailed
    );

    let mut ciphertext = sealed.ciphertext_and_tag().to_vec();
    ciphertext[0] ^= 1;
    let bad_ciphertext =
        ResourceSealedChunkV1::from_exact_parts(*sealed.nonce(), ciphertext).expect("sealed parts");
    assert_eq!(
        handle
            .open_chunk(&authority(OWNER), &envelope, chunk(6), &bad_ciphertext)
            .expect_err("ciphertext"),
        ResourceCryptoError::IntegrityFailed
    );

    let mut nonce = *sealed.nonce();
    nonce[0] ^= 1;
    let bad_nonce =
        ResourceSealedChunkV1::from_exact_parts(nonce, sealed.ciphertext_and_tag().to_vec())
            .expect("sealed nonce");
    assert_eq!(
        handle
            .open_chunk(&authority(OWNER), &envelope, chunk(6), &bad_nonce)
            .expect_err("chunk nonce"),
        ResourceCryptoError::IntegrityFailed
    );

    let mut drifted = authority(OWNER);
    drifted.target_resource_id = "resource-two";
    assert_eq!(
        handle
            .open_chunk(&drifted, &envelope, chunk(6), &sealed)
            .expect_err("aad"),
        ResourceCryptoError::IntegrityFailed
    );
}

#[test]
fn non_missing_key_read_failure_has_zero_write_effect_and_never_overwrites() {
    let vault =
        shared_synthetic_vault("com.prologue.test.resource-authority.read-failure".to_owned());
    let handle = attach_resource_key_authority(&vault, OWNER, "host-failure-one").expect("attach");
    set_synthetic_resource_read_failure(&vault, true);
    assert_eq!(
        handle
            .create_authority(&authority(OWNER))
            .expect_err("read failure"),
        ResourceCryptoError::Unavailable
    );
    assert_eq!(synthetic_key_effect_count(&vault), 0);

    set_synthetic_resource_read_failure(&vault, false);
    let envelope = handle
        .create_authority(&authority(OWNER))
        .expect("first key");
    let sealed = handle
        .seal_chunk(&authority(OWNER), &envelope, chunk(4), b"body")
        .expect("seal");
    assert_eq!(synthetic_key_effect_count(&vault), 1);

    set_synthetic_resource_read_failure(&vault, true);
    assert_eq!(
        handle
            .create_authority(&authority(OWNER))
            .expect_err("existing read failure"),
        ResourceCryptoError::Unavailable
    );
    assert_eq!(synthetic_key_effect_count(&vault), 1);
    set_synthetic_resource_read_failure(&vault, false);
    assert_eq!(
        handle
            .open_chunk(&authority(OWNER), &envelope, chunk(4), &sealed)
            .expect("old envelope retained")
            .as_bytes(),
        b"body"
    );
}

#[test]
fn two_vaults_same_service_concurrent_first_acquire_share_one_kek() {
    let service = "com.prologue.test.resource-authority.concurrent-acquire".to_owned();
    let barrier = std::sync::Arc::new(std::sync::Barrier::new(3));
    let mut workers = Vec::new();
    for instance in ["host-concurrent-one", "host-concurrent-two"] {
        let vault = shared_synthetic_vault(service.clone());
        let barrier = std::sync::Arc::clone(&barrier);
        workers.push(std::thread::spawn(move || {
            let handle =
                attach_resource_key_authority(&vault, OWNER, instance).expect("worker attach");
            barrier.wait();
            handle
                .create_authority(&authority(OWNER))
                .expect("concurrent acquire")
        }));
    }
    barrier.wait();
    let envelopes = workers
        .into_iter()
        .map(|worker| worker.join().expect("worker"))
        .collect::<Vec<_>>();

    let verifier_vault = shared_synthetic_vault(service);
    assert_eq!(synthetic_key_effect_count(&verifier_vault), 1);
    let verifier =
        attach_resource_key_authority(&verifier_vault, OWNER, "host-concurrent-verifier")
            .expect("verifier");
    for envelope in envelopes {
        let sealed = verifier
            .seal_chunk(&authority(OWNER), &envelope, chunk(4), b"body")
            .expect("shared kek opens envelope");
        assert_eq!(
            verifier
                .open_chunk(&authority(OWNER), &envelope, chunk(4), &sealed)
                .expect("round trip")
                .as_bytes(),
            b"body"
        );
    }
}

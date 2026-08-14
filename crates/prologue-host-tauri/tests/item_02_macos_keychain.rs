use std::sync::atomic::{AtomicU64, Ordering};

#[allow(dead_code)]
#[path = "../src/secure_content.rs"]
mod production_vault;

static NEXT_TEST_ID: AtomicU64 = AtomicU64::new(1);

#[test]
#[ignore]
fn item_02_macos_keychain_roundtrip() {
    if std::env::var("PROLOGUE_RUN_REAL_HOST_SMOKE").as_deref() != Ok("1") {
        return;
    }
    let test_id = NEXT_TEST_ID.fetch_add(1, Ordering::Relaxed);
    let service = format!("com.prologue.test.item02.{test_id}");
    let vault = production_vault::KeychainVault::production_isolated(service);
    let app_id = "com.prologue.item02.keychain-smoke";
    let mut owner_digest_for_cleanup = None;
    let result = (|| -> Result<(), ()> {
        let owner_subject_id = vault.owner_subject()?;
        let owner_digest = production_vault::owner_digest(app_id, &owner_subject_id);
        owner_digest_for_cleanup = Some(owner_digest.clone());
        let proof = vault.attestation_proof("prologue-host-negotiation-v1\0keychain-smoke")?;
        if !proof.starts_with("proof:") || proof.len() != "proof:".len() + 43 {
            return Err(());
        }
        let write_fingerprint = vault
            .write_fingerprint(
                &owner_digest,
                "session:keychain-smoke",
                b"test-only-content",
            )
            .map_err(|_| ())?;
        if write_fingerprint.len() != 64
            || !write_fingerprint
                .bytes()
                .all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
        {
            return Err(());
        }
        let provisioned = production_vault::provision_material(
            &vault,
            &owner_digest,
            "secure:keychain-smoke",
            "session:keychain-smoke",
        )
        .map_err(|_| ())?;
        if provisioned.wrapped_key.len() < 16 || provisioned.wrapped_key_nonce.len() != 12 {
            return Err(());
        }
        let written = production_vault::write_material(
            &vault,
            &owner_digest,
            "secure:keychain-smoke-content",
            "session:keychain-smoke",
            b"test-only-content",
        )
        .map_err(|_| ())?;
        if written
            .ciphertext
            .as_ref()
            .is_none_or(|ciphertext| ciphertext.is_empty())
            || written
                .ciphertext_nonce
                .as_ref()
                .is_none_or(|nonce| nonce.len() != 12)
            || written.wrapped_key_nonce.len() != 12
        {
            return Err(());
        }
        Ok(())
    })();

    let owner_cleanup = vault.delete_test_record("owner-subject");
    let attestation_cleanup = vault.delete_test_record("attestation-key");
    let kek_cleanup = owner_digest_for_cleanup
        .as_ref()
        .map_or(Ok(()), |owner_digest| {
            vault.delete_test_record(&format!("secure-kek:{owner_digest}"))
        });
    assert!(
        owner_cleanup.is_ok() && attestation_cleanup.is_ok() && kek_cleanup.is_ok(),
        "isolated production-vault records must be deleted"
    );
    assert!(
        vault.test_record_absent("owner-subject"),
        "isolated owner record must be absent after cleanup"
    );
    assert!(
        vault.test_record_absent("attestation-key"),
        "isolated attestation record must be absent after cleanup"
    );
    if let Some(owner_digest) = owner_digest_for_cleanup {
        assert!(
            vault.test_record_absent(&format!("secure-kek:{owner_digest}")),
            "isolated Keychain KEK record must be absent after cleanup",
        );
    }
    assert!(
        result.is_ok(),
        "production Keychain vault roundtrip must succeed"
    );
}

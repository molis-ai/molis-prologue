#![cfg(target_os = "macos")]

use prologue_storage::resource_crypto::{
    RESOURCE_CRYPTO_CODEC_VERSION_V1, ResourceAuthorityBinding, ResourceChunkBinding,
    ResourceCryptoAuthority, ResourceCryptoError, ResourceCursorLast, ResourceCursorMacInput,
};

#[allow(dead_code)]
#[path = "../src/lib.rs"]
mod plugin_under_test;

use plugin_under_test::resource_key_authority::{
    attach_resource_key_authority, delete_test_owner_kek, owner_kek_absent,
    production_isolated_vault,
};

const OWNER: &str = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const AUTHORITY: &str = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const COMMAND: &str = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";

fn authority() -> ResourceAuthorityBinding<'static> {
    ResourceAuthorityBinding {
        owner_digest: OWNER,
        authority_digest: AUTHORITY,
        stage_id: "stage-macos",
        target_resource_id: "resource-macos",
        target_revision: 1,
        command_fingerprint: COMMAND,
        codec_version: RESOURCE_CRYPTO_CODEC_VERSION_V1,
    }
}

fn cursor() -> ResourceCursorMacInput<'static> {
    ResourceCursorMacInput {
        owner_digest: OWNER,
        session_id: "session-macos",
        session_revision: 1,
        query_digest: AUTHORITY,
        snapshot_wall_time_ms: 10,
        publish_watermark: 3,
        last: ResourceCursorLast {
            created_at_ms: 9,
            resource_id: "resource-macos",
            resource_revision: 1,
        },
    }
}

#[test]
#[ignore = "requires PROLOGUE_RUN_REAL_HOST_SMOKE=1 and an interactive macOS Keychain"]
fn real_keychain_restart_round_trip() {
    assert_eq!(
        std::env::var("PROLOGUE_RUN_REAL_HOST_SMOKE").as_deref(),
        Ok("1"),
        "explicit real Host smoke opt-in required"
    );
    let service = format!(
        "com.prologue.test.resource-authority.{}.{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .expect("clock")
            .as_nanos()
    );
    let first_vault = production_isolated_vault(service.clone());
    let first =
        attach_resource_key_authority(&first_vault, OWNER, "host-macos-one").expect("attach");
    let envelope = first.create_authority(&authority()).expect("authority");
    let sealed = first
        .seal_chunk(
            &authority(),
            &envelope,
            ResourceChunkBinding {
                chunk_index: 0,
                plaintext_length: 10,
                codec_version: 1,
            },
            b"real macos",
        )
        .expect("seal");
    let tag = first.sign_cursor(&cursor()).expect("sign");
    drop(first);
    drop(first_vault);

    let restarted_vault = production_isolated_vault(service);
    let restarted = attach_resource_key_authority(&restarted_vault, OWNER, "host-macos-two")
        .expect("restart attach");
    let opened = restarted
        .open_chunk(
            &authority(),
            &envelope,
            ResourceChunkBinding {
                chunk_index: 0,
                plaintext_length: 10,
                codec_version: 1,
            },
            &sealed,
        )
        .expect("restart open");
    assert_eq!(opened.as_bytes(), b"real macos");
    restarted
        .verify_cursor(&cursor(), &tag)
        .expect("restart mac");
    delete_test_owner_kek(&restarted_vault, OWNER).expect("cleanup keychain record");
    assert!(owner_kek_absent(&restarted_vault, OWNER));
    assert_eq!(
        restarted
            .open_chunk(
                &authority(),
                &envelope,
                ResourceChunkBinding {
                    chunk_index: 0,
                    plaintext_length: 10,
                    codec_version: 1,
                },
                &sealed,
            )
            .expect_err("destroyed kek cannot open old envelope"),
        ResourceCryptoError::IntegrityFailed
    );
    drop(restarted);
    delete_test_owner_kek(&restarted_vault, OWNER).expect("cleanup replacement keychain record");
    assert!(owner_kek_absent(&restarted_vault, OWNER));
}

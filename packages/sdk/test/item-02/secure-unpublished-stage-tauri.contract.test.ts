import { describe, expect, it } from "vitest";

import type { OwnerScope } from "../../src/host/contract.js";
import {
  RECOVERY_INSPECTION,
  computeSecureContentPublishRecoveryInputFingerprintV1,
  computeSecureContentStageRecoveryInputFingerprintV1,
} from "../../src/host/recovery-inspection.js";
import {
  createRuntimeHostHandshakeRequest,
  deriveHostManifestDigest,
  deriveHostNegotiatedDigest,
  validateHostHandshakeReceipt,
} from "../../src/host/manifest.js";
import { createTauriHostFactory } from "../../src/host/tauri/adapter.js";
import type { TauriBridge } from "../../src/host/tauri/bridge.js";
import { sha256Digest } from "../../src/kernel/sha256.js";

const OWNER: OwnerScope = Object.freeze({
  appId: "com.prologue.stage-tauri",
  ownerSubjectId: "owner:stage-tauri",
});
const REF = Object.freeze({ kind: "secure-content" as const, id: "secure:stage-tauri", revision: 1 });
const DIGEST = `sha256:${"a".repeat(64)}` as const;
const AAD_DIGEST = sha256Digest(new TextEncoder().encode("app-data:body"));
const CONTENT_DIGEST = sha256Digest(new TextEncoder().encode("stage-body"));

function manifest() {
  const preimage = Object.freeze({
    schemaVersion: 1 as const,
    protocol: Object.freeze({ major: 1 as const, minor: 0 }),
    hostInstanceId: "host:stage-tauri",
    platform: "macos" as const,
    capabilities: Object.freeze([
      Object.freeze({
        id: "secure-content-stage@1", major: 1 as const, minor: 0,
        commandIds: Object.freeze([
          "plugin:prologue-host|secure_begin_stage_v1",
          "plugin:prologue-host|secure_inspect_stage_v1",
          "plugin:prologue-host|secure_list_unpublished_v1",
          "plugin:prologue-host|secure_publish_v1",
        ]),
      }),
      Object.freeze({
        id: "secure-content@1", major: 1 as const, minor: 0,
        commandIds: Object.freeze([
          "plugin:prologue-host|secure_authorize_use_v1",
          "plugin:prologue-host|secure_destroy_v1",
          "plugin:prologue-host|secure_provision_key_scope_v1",
          "plugin:prologue-host|secure_write_v1",
        ]),
      }),
    ]),
    attestationRef: "attestation:stage-tauri",
  });
  return Object.freeze({ ...preimage, manifestDigest: deriveHostManifestDigest(preimage) });
}

function request() {
  return createRuntimeHostHandshakeRequest(Object.freeze({
    app: Object.freeze({ appId: OWNER.appId, appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
    requiredCapabilities: Object.freeze([
      Object.freeze({ id: "secure-content-stage@1", minMajor: 1, minMinor: 0, required: true }),
      Object.freeze({ id: "secure-content@1", minMajor: 1, minMinor: 0, required: true }),
    ]),
    optionalCapabilities: Object.freeze([]),
  }));
}

function bridge(calls: Array<Readonly<{ method: string; input: unknown }>>): TauriBridge {
  return Object.freeze({
    async handshake(input: unknown) {
      const frame = input as { clientHandshakeNonce: string; request: ReturnType<typeof request> };
      const resultManifest = manifest();
      const identityProof = Object.freeze({
        clientHandshakeNonce: frame.clientHandshakeNonce,
        ownerSubjectId: OWNER.ownerSubjectId,
        runtimeInstanceId: "runtime:stage-tauri",
        proofRef: "proof:stage-tauri",
      });
      return Object.freeze({
        identityProof,
        manifest: resultManifest,
        negotiatedDigest: deriveHostNegotiatedDigest(Object.freeze({
          request: frame.request, identityProof, hostInstanceId: resultManifest.hostInstanceId,
          attestationRef: resultManifest.attestationRef, manifestDigest: resultManifest.manifestDigest,
        })),
      });
    },
    async clockSample() {
      return Object.freeze({ wallTimeMs: 10_000, monotonicMs: 5_000, clockFingerprint: "clock:stage-tauri" });
    },
    async secureBeginStage(input: unknown) {
      calls.push(Object.freeze({ method: "begin", input }));
      if ((input as { mode?: unknown }).mode === "inspect") {
        return Object.freeze({ kind: "committed", receipt: Object.freeze({ ref: REF, digest: DIGEST }), state: "unpublished" });
      }
      return Object.freeze({ ref: REF, digest: DIGEST });
    },
    async secureInspectStage(input: unknown) {
      calls.push(Object.freeze({ method: "inspect", input }));
      return Object.freeze({ schemaVersion: 1, state: "unpublished", ref: REF });
    },
    async secureListUnpublished(input: unknown) {
      calls.push(Object.freeze({ method: "list", input }));
      return Object.freeze({ schemaVersion: 1, refs: Object.freeze([REF]) });
    },
    async securePublish(input: unknown) {
      calls.push(Object.freeze({ method: "publish", input }));
      if ((input as { mode?: unknown }).mode === "inspect") {
        return Object.freeze({ kind: "committed", receipt: Object.freeze({ ref: REF, digest: DIGEST }) });
      }
      return Object.freeze({ ref: REF, digest: DIGEST });
    },
  }) as unknown as TauriBridge;
}

describe("WO-ITEM-02-015 Tauri secure stage", () => {
  it("routes business and recovery calls through the four optional commands", async () => {
    const calls: Array<Readonly<{ method: string; input: unknown }>> = [];
    const host = createTauriHostFactory(Object.freeze({
      createBridge: () => bridge(calls),
      createHandshakeNonce: () => "A".repeat(43),
      monotonicNow: () => 1,
      validateHostHandshakeReceipt,
    }))();
    await host.handshake(request());
    const staged = await host.secureContent.beginStage(Object.freeze({
      owner: OWNER, aad: "app-data:body",
      secret: Object.freeze({ plaintext: new TextEncoder().encode("stage-body") }),
      idempotencyKey: "stage-tauri",
    }));
    expect(staged.ref).toEqual(REF);
    await expect(host.secureContent.inspectStage(Object.freeze({ owner: OWNER, ref: REF })))
      .resolves.toMatchObject({ state: "unpublished" });
    await expect(host.secureContent.listUnpublished(Object.freeze({ owner: OWNER, limit: 10 })))
      .resolves.toEqual({ schemaVersion: 1, refs: [REF] });
    await expect(host.secureContent.publish(Object.freeze({ owner: OWNER, ref: REF, expectedRevision: 1, idempotencyKey: "publish-tauri" })))
      .resolves.toMatchObject({ ref: REF });

    const recovery = host[RECOVERY_INSPECTION];
    const stageInput = Object.freeze({
      schemaVersion: 1 as const, owner: OWNER, aadDigest: AAD_DIGEST,
      contentDigest: CONTENT_DIGEST, idempotencyKey: "stage-tauri",
      inputFingerprint: computeSecureContentStageRecoveryInputFingerprintV1(Object.freeze({
        schemaVersion: 1 as const, owner: OWNER, aadDigest: AAD_DIGEST,
        contentDigest: CONTENT_DIGEST, idempotencyKey: "stage-tauri",
      })),
    });
    await expect(recovery.inspectSecureStage(stageInput)).resolves.toMatchObject({ kind: "committed" });
    const publishInput = Object.freeze({
      schemaVersion: 1 as const, owner: OWNER, ref: REF, expectedRevision: 1,
      idempotencyKey: "publish-tauri",
      inputFingerprint: computeSecureContentPublishRecoveryInputFingerprintV1(Object.freeze({
        schemaVersion: 1 as const, owner: OWNER, ref: REF, expectedRevision: 1,
        idempotencyKey: "publish-tauri",
      })),
    });
    await expect(recovery.inspectSecurePublish(publishInput)).resolves.toMatchObject({ kind: "committed" });
    expect(calls.map((call) => call.method)).toEqual(["begin", "inspect", "list", "publish", "begin", "publish"]);
  });
});

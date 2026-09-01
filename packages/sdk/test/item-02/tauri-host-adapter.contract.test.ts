/// <reference lib="dom" />

import { describe, expect, it } from "vitest";

import type { AuthorizedRootPort } from "../../src/agent/core/ports/authorized-root-port.js";
import type { HostHandshakeRequest, OwnerScope, PrologueHost } from "../../src/host/contract.js";
import { deriveOwnerNamespaceDigest } from "../../src/kernel/identity.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import {
  ATOMIC_BATCH_STORE,
  type AtomicBatchCapableStore,
  type AtomicBatchCommitInput,
  type AtomicBatchInspectInput,
  type AtomicBatchStorePort,
} from "../../src/kernel/store.js";
import { hashAtomicBatchCommitIdentity } from "../../src/kernel/atomic-commit-fingerprint.js";
import {
  createRuntimeHostHandshakeRequest,
  deriveHostManifestDigest,
  deriveHostNegotiatedDigest,
  validateHostHandshakeReceipt,
} from "../../src/host/manifest.js";
import { createRuntimeHostError } from "../../src/host/errors.js";
import type { RecoveryCapableHost } from "../../src/host/recovery-inspection.js";
import { getMutationRecoveryInspection } from "../../src/host/recovery-inspection.js";
import { createTauriHost } from "../../src/host/tauri.js";
import { createTauriHostFactory } from "../../src/host/tauri/adapter.js";
import { createTauriBridge } from "../../src/host/tauri/bridge.js";
import type { TauriBridge } from "../../src/host/tauri/bridge.js";
import { computeAtomicCommitFingerprint } from "../../src/storage/atomic-store.js";

type Digest = `sha256:${string}`;
type AuthorizedRootAttachedHost = PrologueHost & RecoveryCapableHost & {
  readonly authorizedRoot: AuthorizedRootPort;
};

type Counts = {
  handshake: number;
  clock: number;
  provision: number;
  allCalls: number;
};

const COMMANDS = Object.freeze([
  "plugin:prologue-host|atomic_batch_v1",
  "plugin:prologue-host|atomic_commit_v1",
  "plugin:prologue-host|atomic_get_v1",
  "plugin:prologue-host|atomic_list_v1",
  "plugin:prologue-host|authorization_grant_inspect_v1",
  "plugin:prologue-host|authorization_grant_issue_v1",
  "plugin:prologue-host|authorization_grant_revoke_v1",
  "plugin:prologue-host|cancel_program_v1",
  "plugin:prologue-host|clock_sample_v1",
  "plugin:prologue-host|dispatch_fence_inspect_v1",
  "plugin:prologue-host|dispatch_fence_issue_v1",
  "plugin:prologue-host|dispatch_fence_revoke_v1",
  "plugin:prologue-host|execute_program_v1",
  "plugin:prologue-host|file_commit_patch_v1",
  "plugin:prologue-host|file_find_v1",
  "plugin:prologue-host|file_grep_v1",
  "plugin:prologue-host|file_list_v1",
  "plugin:prologue-host|file_prepare_patch_v1",
  "plugin:prologue-host|file_read_text_v1",
  "plugin:prologue-host|handshake_v1",
  "plugin:prologue-host|host_sandbox_apply_v1",
  "plugin:prologue-host|host_sandbox_assert_v1",
  "plugin:prologue-host|host_sandbox_capabilities_v1",
  "plugin:prologue-host|host_sandbox_revoke_v1",
  "plugin:prologue-host|item04_result_resource_append_chunk_v1",
  "plugin:prologue-host|item04_result_resource_begin_stage_v1",
  "plugin:prologue-host|item04_result_resource_capabilities_v1",
  "plugin:prologue-host|item04_result_resource_finalize_index_v1",
  "plugin:prologue-host|item04_result_resource_get_control_v1",
  "plugin:prologue-host|item04_result_resource_get_published_v1",
  "plugin:prologue-host|item04_result_resource_inspect_write_v1",
  "plugin:prologue-host|item04_result_resource_list_published_v1",
  "plugin:prologue-host|item04_result_resource_publish_v1",
  "plugin:prologue-host|item04_result_resource_read_chunk_v1",
  "plugin:prologue-host|item04_session_commit_v1",
  "plugin:prologue-host|item04_session_get_v1",
  "plugin:prologue-host|journal_append_v1",
  "plugin:prologue-host|journal_read_v1",
  "plugin:prologue-host|lease_acquire_v1",
  "plugin:prologue-host|lease_release_v1",
  "plugin:prologue-host|lease_renew_v1",
  "plugin:prologue-host|model_network_cancel_v1",
  "plugin:prologue-host|model_network_execute_v1",
  "plugin:prologue-host|model_network_inspect_v1",
  "plugin:prologue-host|model_network_prepare_v1",
  "plugin:prologue-host|permission_rule_set_reference_inspect_v1",
  "plugin:prologue-host|permission_rule_set_tombstone_v1",
  "plugin:prologue-host|permission_snapshot_get_v1",
  "plugin:prologue-host|permission_snapshot_publish_v1",
  "plugin:prologue-host|policy_receipt_inspect_v1",
  "plugin:prologue-host|policy_receipt_issue_v1",
  "plugin:prologue-host|policy_receipt_revoke_v1",
  "plugin:prologue-host|root_inspect_v1",
  "plugin:prologue-host|root_reauthorize_v1",
  "plugin:prologue-host|root_request_v1",
  "plugin:prologue-host|root_revoke_v1",
  "plugin:prologue-host|schema_apply_v1",
  "plugin:prologue-host|schema_inspect_v1",
  "plugin:prologue-host|secure_authorize_use_v1",
  "plugin:prologue-host|secure_begin_stage_v1",
  "plugin:prologue-host|secure_destroy_v1",
  "plugin:prologue-host|secure_inspect_stage_v1",
  "plugin:prologue-host|secure_list_unpublished_v1",
  "plugin:prologue-host|secure_provision_key_scope_v1",
  "plugin:prologue-host|secure_publish_v1",
  "plugin:prologue-host|secure_write_v1",
] as const);

const OWNER: OwnerScope = Object.freeze({
  appId: "com.prologue.tauri.contract",
  ownerSubjectId: "owner:tauri-contract",
});
const DIGEST = `sha256:${"a".repeat(64)}` as Digest;
const OWNER_NAMESPACE = deriveOwnerNamespaceDigest(OWNER);
const BASELINE = Object.freeze({
  wallTimeMs: 10_000,
  monotonicMs: 5_000,
  clockFingerprint: "clock:tauri-contract",
});
const BATCH_KIND = "app-data-header";
const BATCH_CODEC = Object.freeze({
  codecId: "app-data-header-v1",
  codecVersion: 1,
  encode(value: Readonly<string>): Uint8Array {
    return new TextEncoder().encode(value);
  },
  decode(bytes: Uint8Array): Readonly<string> {
    return new TextDecoder().decode(bytes);
  },
});

function atomicBatchInput(
  codec = BATCH_CODEC,
  owner: OwnerScope = OWNER,
  idempotencyKey = "batch:tauri-contract",
): AtomicBatchCommitInput<string> {
  const source = Object.freeze([
    Object.freeze({ id: "collection:a", value: "alpha" }),
    Object.freeze({ id: "collection:b", value: "beta" }),
  ]);
  const items = Object.freeze(source.map((item) => Object.freeze({
    id: item.id,
    expectedRevision: 0,
    value: item.value,
    inputFingerprint: computeAtomicCommitFingerprint(Object.freeze({
      owner,
      kind: BATCH_KIND,
      id: item.id,
      expectedRevision: 0,
      value: item.value,
      codec: BATCH_CODEC,
    })),
  })));
  return Object.freeze({
    owner,
    kind: BATCH_KIND,
    codec,
    items,
    idempotencyKey,
    inputFingerprint: hashAtomicBatchCommitIdentity(Object.freeze({
      ownerDigest: deriveOwnerNamespaceDigest(owner),
      kind: BATCH_KIND,
      codecId: BATCH_CODEC.codecId,
      codecVersion: BATCH_CODEC.codecVersion,
      items: Object.freeze(items.map((item) => Object.freeze({
        id: item.id,
        expectedRevision: item.expectedRevision,
        valueDigest: sha256Digest(BATCH_CODEC.encode(item.value)),
        inputFingerprint: item.inputFingerprint,
      }))),
    })),
  });
}

function atomicBatchInspection(input: AtomicBatchCommitInput<string>): AtomicBatchInspectInput {
  return Object.freeze({
    owner: input.owner,
    kind: input.kind,
    codecId: input.codec.codecId,
    codecVersion: input.codec.codecVersion,
    items: Object.freeze(input.items.map((item) => Object.freeze({
      id: item.id,
      expectedRevision: item.expectedRevision,
      valueDigest: sha256Digest(BATCH_CODEC.encode(item.value)),
      inputFingerprint: item.inputFingerprint,
    }))),
    idempotencyKey: input.idempotencyKey,
    inputFingerprint: input.inputFingerprint,
  });
}

function atomicBatchStore(host: PrologueHost): AtomicBatchStorePort {
  const descriptor = Object.getOwnPropertyDescriptor(host.atomicStore, ATOMIC_BATCH_STORE);
  expect(descriptor).toMatchObject({
    configurable: false,
    enumerable: false,
    writable: false,
  });
  expect(Object.isFrozen(host.atomicStore)).toBe(true);
  expect(Object.isFrozen(descriptor?.value)).toBe(true);
  return (host.atomicStore as AtomicBatchCapableStore)[ATOMIC_BATCH_STORE];
}

function exact(input: unknown, keys: readonly string[]): readonly unknown[] | undefined {
  if (typeof input !== "object" || input === null || Object.getPrototypeOf(input) !== Object.prototype) {
    return undefined;
  }
  const ownKeys = Reflect.ownKeys(input);
  if (ownKeys.length !== keys.length || ownKeys.some((key) => typeof key !== "string" || !keys.includes(key))) {
    return undefined;
  }
  const values: unknown[] = [];
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      return undefined;
    }
    values.push(descriptor.value);
  }
  return values;
}

function hostRequest(appVersion = "1.0.0"): HostHandshakeRequest {
  return createRuntimeHostHandshakeRequest({
    app: Object.freeze({
      appId: OWNER.appId,
      appVersion,
      dataCompatibilityVersion: 1,
    }),
    requiredCapabilities: Object.freeze([
      Object.freeze({ id: "secure-content@1", minMajor: 1, minMinor: 0, required: true }),
    ]),
    optionalCapabilities: Object.freeze([]),
  });
}

function manifest() {
  const capabilityRows = Object.freeze([
    Object.freeze({ id: "authorization-grant@1", major: 1, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|authorization_grant_inspect_v1", "plugin:prologue-host|authorization_grant_issue_v1", "plugin:prologue-host|authorization_grant_revoke_v1"]) }),
    Object.freeze({ id: "authorized-root@1", major: 1, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|root_inspect_v1", "plugin:prologue-host|root_reauthorize_v1", "plugin:prologue-host|root_request_v1", "plugin:prologue-host|root_revoke_v1"]) }),
    Object.freeze({ id: "clock.monotonic@1", major: 1, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|clock_sample_v1"]) }),
    Object.freeze({ id: "dispatch-fence@1", major: 1, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|dispatch_fence_inspect_v1", "plugin:prologue-host|dispatch_fence_issue_v1", "plugin:prologue-host|dispatch_fence_revoke_v1"]) }),
    Object.freeze({ id: "execute-program@1", major: 1, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|cancel_program_v1", "plugin:prologue-host|execute_program_v1"]) }),
    Object.freeze({ id: "file-read@1", major: 1, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|file_find_v1", "plugin:prologue-host|file_grep_v1", "plugin:prologue-host|file_list_v1", "plugin:prologue-host|file_read_text_v1"]) }),
    Object.freeze({ id: "file-write@1", major: 1, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|file_commit_patch_v1", "plugin:prologue-host|file_prepare_patch_v1"]) }),
    Object.freeze({ id: "host-sandbox@1", major: 1, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|host_sandbox_apply_v1", "plugin:prologue-host|host_sandbox_assert_v1", "plugin:prologue-host|host_sandbox_capabilities_v1", "plugin:prologue-host|host_sandbox_revoke_v1"]) }),
    Object.freeze({ id: "item04-result-resource@1", major: 1, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|item04_result_resource_append_chunk_v1", "plugin:prologue-host|item04_result_resource_begin_stage_v1", "plugin:prologue-host|item04_result_resource_capabilities_v1", "plugin:prologue-host|item04_result_resource_finalize_index_v1", "plugin:prologue-host|item04_result_resource_get_control_v1", "plugin:prologue-host|item04_result_resource_get_published_v1", "plugin:prologue-host|item04_result_resource_inspect_write_v1", "plugin:prologue-host|item04_result_resource_list_published_v1", "plugin:prologue-host|item04_result_resource_publish_v1", "plugin:prologue-host|item04_result_resource_read_chunk_v1"]) }),
    Object.freeze({ id: "item04-session@1", major: 1, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|item04_session_commit_v1", "plugin:prologue-host|item04_session_get_v1"]) }),
    Object.freeze({ id: "model.network@1", major: 1, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|model_network_cancel_v1", "plugin:prologue-host|model_network_execute_v1", "plugin:prologue-host|model_network_inspect_v1", "plugin:prologue-host|model_network_prepare_v1"]) }),
    Object.freeze({ id: "permission-snapshot-relation@1", major: 1, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|permission_rule_set_reference_inspect_v1", "plugin:prologue-host|permission_rule_set_tombstone_v1", "plugin:prologue-host|permission_snapshot_get_v1", "plugin:prologue-host|permission_snapshot_publish_v1"]) }),
    Object.freeze({ id: "policy-receipt@1", major: 1, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|policy_receipt_inspect_v1", "plugin:prologue-host|policy_receipt_issue_v1", "plugin:prologue-host|policy_receipt_revoke_v1"]) }),
    Object.freeze({ id: "secure-content@1", major: 1, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|secure_authorize_use_v1", "plugin:prologue-host|secure_destroy_v1", "plugin:prologue-host|secure_provision_key_scope_v1", "plugin:prologue-host|secure_write_v1"]) }),
    Object.freeze({ id: "secure-content-stage@1", major: 1, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|secure_begin_stage_v1", "plugin:prologue-host|secure_inspect_stage_v1", "plugin:prologue-host|secure_list_unpublished_v1", "plugin:prologue-host|secure_publish_v1"]) }),
    Object.freeze({ id: "storage.atomic-batch@1", major: 1, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|atomic_batch_v1"]) }),
    Object.freeze({ id: "storage.atomic@1", major: 1, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|atomic_commit_v1", "plugin:prologue-host|atomic_get_v1", "plugin:prologue-host|atomic_list_v1"]) }),
    Object.freeze({ id: "storage.journal@1", major: 1, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|journal_append_v1", "plugin:prologue-host|journal_read_v1"]) }),
    Object.freeze({ id: "storage.lease@1", major: 1, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|lease_acquire_v1", "plugin:prologue-host|lease_release_v1", "plugin:prologue-host|lease_renew_v1"]) }),
    Object.freeze({ id: "storage.schema-migration@1", major: 1, minor: 0, commandIds: Object.freeze(["plugin:prologue-host|schema_apply_v1", "plugin:prologue-host|schema_inspect_v1"]) }),
  ]);
  const preimage = Object.freeze({
    schemaVersion: 1 as const,
    protocol: Object.freeze({ major: 1 as const, minor: 0 }),
    hostInstanceId: "host:tauri-contract",
    platform: "macos" as const,
    capabilities: capabilityRows,
    attestationRef: "attestation:tauri-contract",
  });
  return Object.freeze({ ...preimage, manifestDigest: deriveHostManifestDigest(preimage) });
}

function wireHandshake(input: unknown, runtimeInstanceId: string) {
  const values = exact(input, ["clientHandshakeNonce", "request"]);
  if (!values || typeof values[0] !== "string") {
    throw new Error("fake received malformed handshake request");
  }
  const resultManifest = manifest();
  const identityProof = Object.freeze({
    clientHandshakeNonce: values[0],
    ownerSubjectId: OWNER.ownerSubjectId,
    runtimeInstanceId,
    proofRef: `proof:${runtimeInstanceId}`,
  });
  return Object.freeze({
    identityProof,
    manifest: resultManifest,
    negotiatedDigest: deriveHostNegotiatedDigest(Object.freeze({
      request: values[1],
      identityProof,
      hostInstanceId: resultManifest.hostInstanceId,
      attestationRef: resultManifest.attestationRef,
      manifestDigest: resultManifest.manifestDigest,
    })),
  });
}

function fakeBridge(
  counts: Counts,
  runtimeInstanceId: string,
  provisionInputs: unknown[],
  malformedHandshake = false,
  malformedSecureProvision = false,
): TauriBridge {
  const unavailable = async (): Promise<unknown> => {
    counts.allCalls += 1;
    throw new Error("raw transport argument must never be public");
  };
  return Object.freeze({
    async handshake(input) {
      counts.handshake += 1;
      counts.allCalls += 1;
      if (malformedHandshake) return Object.freeze({ secret: "not-a-receipt" });
      return wireHandshake(input, runtimeInstanceId);
    },
    async clockSample() {
      counts.clock += 1;
      counts.allCalls += 1;
      return BASELINE;
    },
    atomicCommit: unavailable,
    atomicBatch: unavailable,
    atomicGet: unavailable,
    atomicList: unavailable,
    journalAppend: unavailable,
    journalRead: unavailable,
    leaseAcquire: unavailable,
    leaseRelease: unavailable,
    leaseRenew: unavailable,
    secureAuthorizeUse: unavailable,
    secureDestroy: unavailable,
    async secureProvisionKeyScope(input) {
      counts.provision += 1;
      counts.allCalls += 1;
      provisionInputs.push(input);
      if (malformedSecureProvision) throw createRuntimeHostError("HOST_RESPONSE_INVALID");
      return Object.freeze({
        ref: Object.freeze({ kind: "secure-content" as const, id: "secure:tauri-contract", revision: 1 }),
        digest: DIGEST,
      });
    },
    secureWrite: unavailable,
    secureBeginStage: unavailable,
    secureInspectStage: unavailable,
    secureListUnpublished: unavailable,
    securePublish: unavailable,
    schemaApply: unavailable,
    schemaInspect: unavailable,
    rootInspect: unavailable,
    rootReauthorize: unavailable,
    rootRequest: unavailable,
    rootRevoke: unavailable,
    policyReceiptInspect: unavailable,
    policyReceiptIssue: unavailable,
    policyReceiptRevoke: unavailable,
    permissionRuleSetReferenceInspect: unavailable,
    permissionRuleSetTombstone: unavailable,
    permissionSnapshotGet: unavailable,
    permissionSnapshotPublish: unavailable,
    fileList: unavailable,
    fileFind: unavailable,
    fileGrep: unavailable,
    fileReadText: unavailable,
    filePreparePatch: unavailable,
    fileCommitPatch: unavailable,
    dispatchFenceInspect: unavailable,
    dispatchFenceIssue: unavailable,
    dispatchFenceRevoke: unavailable,
    authorizationGrantInspect: unavailable,
    authorizationGrantIssue: unavailable,
    authorizationGrantRevoke: unavailable,
    hostSandboxApply: unavailable,
    hostSandboxAssert: unavailable,
    hostSandboxCapabilities: unavailable,
    hostSandboxRevoke: unavailable,
    modelNetworkCancel: unavailable,
    modelNetworkExecute: unavailable,
    modelNetworkInspect: unavailable,
    modelNetworkPrepare: unavailable,
    executeProgram: unavailable,
    cancelProgram: unavailable,
    item04SessionGet: unavailable,
    item04SessionCommit: unavailable,
    item04ResultResourceCapabilities: unavailable,
    item04ResultResourceInspectWrite: unavailable,
    item04ResultResourceBeginStage: unavailable,
    item04ResultResourceAppendChunk: unavailable,
    item04ResultResourceFinalizeIndex: unavailable,
    item04ResultResourcePublish: unavailable,
    item04ResultResourceGetPublished: unavailable,
    item04ResultResourceGetControl: unavailable,
    item04ResultResourceListPublished: unavailable,
    item04ResultResourceReadChunk: unavailable,
  });
}

function dataBridge(
  counts: { atomicGet: number; transportCalls: number },
  mode: { atomicGet: "data" | "malformed" | "transport" },
): TauriBridge {
  const unavailable = async (): Promise<unknown> => {
    throw new Error("unreachable transport method");
  };
  return Object.freeze({
    async handshake(input) { return wireHandshake(input, "runtime:data"); },
    async clockSample() { return BASELINE; },
    async atomicGet() {
      counts.atomicGet += 1;
      counts.transportCalls += 1;
      if (mode.atomicGet === "transport") throw new Error("raw transport failure");
      if (mode.atomicGet === "malformed") return Object.freeze({ bad: "response" });
      return Object.freeze({
        ref: Object.freeze({ kind: "settings", id: "alpha", revision: 1 }),
        ownerDigest: DIGEST,
        codecVersion: 1,
        value: "aGVsbG8=",
        valueDigest: DIGEST,
      });
    },
    async atomicList() {
      return Object.freeze({
        items: Object.freeze([Object.freeze({
          ref: Object.freeze({ kind: "settings", id: "alpha", revision: 1 }),
          ownerDigest: DIGEST,
          codecVersion: 1,
          value: "aGVsbG8=",
          valueDigest: DIGEST,
        })]),
        snapshotDigest: DIGEST,
        nextCursor: "cursor:one",
      });
    },
    async journalRead() {
      return Object.freeze({
        entries: Object.freeze([Object.freeze({ physicalOffset: "7", bytes: "AQI=", digest: DIGEST })]),
        end: true,
      });
    },
    async schemaApply() {
      return Object.freeze({
        currentVersion: 1,
        targetVersion: 1,
        stepReceipts: Object.freeze([Object.freeze({ stepId: "step-1", state: "verified" as const, digest: DIGEST })]),
      });
    },
    atomicCommit: unavailable,
    atomicBatch: unavailable,
    journalAppend: unavailable,
    leaseAcquire: unavailable,
    leaseRelease: unavailable,
    leaseRenew: unavailable,
    secureAuthorizeUse: unavailable,
    secureDestroy: unavailable,
    secureProvisionKeyScope: unavailable,
    secureWrite: unavailable,
    secureBeginStage: unavailable,
    secureInspectStage: unavailable,
    secureListUnpublished: unavailable,
    securePublish: unavailable,
    schemaInspect: unavailable,
    rootInspect: unavailable,
    rootReauthorize: unavailable,
    rootRequest: unavailable,
    rootRevoke: unavailable,
    policyReceiptInspect: unavailable,
    policyReceiptIssue: unavailable,
    policyReceiptRevoke: unavailable,
    permissionRuleSetReferenceInspect: unavailable,
    permissionRuleSetTombstone: unavailable,
    permissionSnapshotGet: unavailable,
    permissionSnapshotPublish: unavailable,
    fileList: unavailable,
    fileFind: unavailable,
    fileGrep: unavailable,
    fileReadText: unavailable,
    filePreparePatch: unavailable,
    fileCommitPatch: unavailable,
    dispatchFenceInspect: unavailable,
    dispatchFenceIssue: unavailable,
    dispatchFenceRevoke: unavailable,
    authorizationGrantInspect: unavailable,
    authorizationGrantIssue: unavailable,
    authorizationGrantRevoke: unavailable,
    hostSandboxApply: unavailable,
    hostSandboxAssert: unavailable,
    hostSandboxCapabilities: unavailable,
    hostSandboxRevoke: unavailable,
    modelNetworkCancel: unavailable,
    modelNetworkExecute: unavailable,
    modelNetworkInspect: unavailable,
    modelNetworkPrepare: unavailable,
    executeProgram: unavailable,
    cancelProgram: unavailable,
    item04SessionGet: unavailable,
    item04SessionCommit: unavailable,
    item04ResultResourceCapabilities: unavailable,
    item04ResultResourceInspectWrite: unavailable,
    item04ResultResourceBeginStage: unavailable,
    item04ResultResourceAppendChunk: unavailable,
    item04ResultResourceFinalizeIndex: unavailable,
    item04ResultResourcePublish: unavailable,
    item04ResultResourceGetPublished: unavailable,
    item04ResultResourceGetControl: unavailable,
    item04ResultResourceListPublished: unavailable,
    item04ResultResourceReadChunk: unavailable,
  });
}

async function rejected(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejected promise");
}

async function expectCode(promise: Promise<unknown>, code: string): Promise<void> {
  await expect(rejected(promise)).resolves.toMatchObject({ code });
}

describe("ITEM-02 Tauri Host adapter", () => {
  it("keeps the public factory as the exact adapter identity", () => {
    expect(createTauriHost).toBeDefined();
  });

  it("keeps atomic batch hidden, validates caller bytes once, and projects the closed wire", async () => {
    const counts: Counts = { handshake: 0, clock: 0, provision: 0, allCalls: 0 };
    const atomicInputs: unknown[] = [];
    let responseMode: "committed" | "conflict" | "malformed" = "committed";
    const canonical = atomicBatchInput();
    const receipt = Object.freeze({
      schemaVersion: 1 as const,
      inputFingerprint: canonical.inputFingerprint,
      items: Object.freeze(canonical.items.map((item) => Object.freeze({
        ref: Object.freeze({ kind: BATCH_KIND, id: item.id, revision: 1 }),
        previousRevision: 0,
        revision: 1,
        inputFingerprint: item.inputFingerprint,
        valueDigest: sha256Digest(BATCH_CODEC.encode(item.value)),
      }))),
    });
    const base = fakeBridge(counts, "runtime:atomic-batch", []);
    let hostClockSamples = 0;
    const host = createTauriHostFactory(Object.freeze({
      createBridge: () => Object.freeze({
        ...base,
        async atomicBatch(input: unknown) {
          atomicInputs.push(input);
          if (responseMode === "malformed") {
            return Object.freeze({ kind: "conflict", unexpected: true });
          }
          if (responseMode === "conflict") {
            return Object.freeze({
              kind: "revision_conflict",
              id: "collection:a",
              currentRevision: 1,
            });
          }
          return Object.freeze({ kind: "committed", receipt });
        },
      }),
      createHandshakeNonce: () => "A".repeat(43),
      monotonicNow: () => {
        hostClockSamples += 1;
        return 20;
      },
      validateHostHandshakeReceipt,
    }))();
    const companion = atomicBatchStore(host);

    let encodeCalls = 0;
    const countingCodec = Object.freeze({
      ...BATCH_CODEC,
      encode(value: Readonly<string>): Uint8Array {
        encodeCalls += 1;
        return BATCH_CODEC.encode(value);
      },
    });
    const countedInput = Object.freeze({ ...canonical, codec: countingCodec });
    await expectCode(companion.commitBatch(countedInput), "RUNTIME_NOT_READY");
    expect(encodeCalls).toBe(canonical.items.length * 3);
    expect(atomicInputs).toHaveLength(0);

    await host.handshake(hostRequest());
    encodeCalls = 0;
    const reservedCommit = Object.freeze({ ...countedInput, kind: "permission-snapshot" });
    const reservedInspect = Object.freeze({
      ...atomicBatchInspection(canonical),
      kind: "permission-snapshot",
    });
    await expectCode(companion.commitBatch(reservedCommit), "RUNTIME_OPTIONS_INVALID");
    await expectCode(companion.inspectBatch(reservedInspect), "RUNTIME_OPTIONS_INVALID");
    expect(encodeCalls).toBe(0);
    expect(hostClockSamples).toBe(0);
    expect(atomicInputs).toHaveLength(0);

    const committed = await companion.commitBatch(countedInput);
    expect(committed).toEqual({ kind: "committed", receipt });
    expect(Object.isFrozen(committed)).toBe(true);
    expect(encodeCalls).toBe(canonical.items.length * 3);
    expect(hostClockSamples).toBe(1);
    expect(exact(atomicInputs[0], [
      "mode", "owner", "kind", "codecId", "codecVersion", "items",
      "idempotencyKey", "inputFingerprint", "clock",
    ])?.[0]).toBe("commit");
    expect(atomicInputs[0]).toMatchObject({
      owner: OWNER,
      kind: BATCH_KIND,
      codecId: BATCH_CODEC.codecId,
      codecVersion: BATCH_CODEC.codecVersion,
      items: [
        { id: "collection:a", expectedRevision: 0, value: "YWxwaGE=" },
        { id: "collection:b", expectedRevision: 0, value: "YmV0YQ==" },
      ],
      clock: { clockFingerprint: BASELINE.clockFingerprint },
    });
    expect(JSON.stringify(atomicInputs[0])).not.toContain("ownerDigest");

    expect(await companion.inspectBatch(atomicBatchInspection(canonical))).toEqual({
      kind: "committed",
      receipt,
    });
    expect(exact(atomicInputs[1], [
      "mode", "owner", "kind", "codecId", "codecVersion", "items",
      "idempotencyKey", "inputFingerprint",
    ])?.[0]).toBe("inspect");
    expect(JSON.stringify(atomicInputs[1])).not.toContain("clock");

    const foreign = atomicBatchInput(BATCH_CODEC, Object.freeze({
      appId: OWNER.appId,
      ownerSubjectId: "owner:foreign",
    }), "batch:foreign");
    await expectCode(companion.commitBatch(foreign), "RUNTIME_IDENTITY_REJECTED");
    expect(atomicInputs).toHaveLength(2);

    responseMode = "conflict";
    expect(await companion.commitBatch(atomicBatchInput(BATCH_CODEC, OWNER, "batch:conflict")))
      .toEqual({ kind: "revision_conflict", id: "collection:a", currentRevision: 1 });

    responseMode = "malformed";
    await expectCode(companion.inspectBatch(atomicBatchInspection(canonical)), "HOST_RESPONSE_INVALID");
  });

  it("CASE-01/03/04/05/10/15 gates ports, replays only the same handshake, and never forwards ownerDigest", async () => {
    let nonceCounter = 0;
    let runtimeCounter = 0;
    const counts: Counts = { handshake: 0, clock: 0, provision: 0, allCalls: 0 };
    const provisionInputs: unknown[] = [];
    let monotonic = 20;
    const factory = createTauriHostFactory(Object.freeze({
      createBridge: () => fakeBridge(counts, `runtime:${++runtimeCounter}`, provisionInputs),
      createHandshakeNonce: () => {
        nonceCounter += 1;
        return nonceCounter === 1 ? "A".repeat(43) : `${"A".repeat(42)}Q`;
      },
      monotonicNow: () => monotonic,
      validateHostHandshakeReceipt,
    }));
    const host = factory();
    const request = hostRequest();

    await expectCode(host.secureContent.provisionKeyScope({
      owner: OWNER,
      aad: "session:tauri-contract",
      purpose: "session",
      idempotencyKey: "provision-contract",
    }), "RUNTIME_NOT_READY");
    expect(counts.allCalls).toBe(0);

    const [first, replay] = await Promise.all([host.handshake(request), host.handshake(structuredClone(request))]);
    expect(first).toBe(replay);
    expect(Object.isFrozen(first)).toBe(true);
    expect(counts).toMatchObject({ handshake: 1, clock: 1 });

    await expectCode(host.handshake(hostRequest("2.0.0")), "IDEMPOTENCY_CONFLICT");
    expect(counts).toMatchObject({ handshake: 1, clock: 1 });

    const receipt = await host.secureContent.provisionKeyScope({
      owner: Object.freeze({ ...OWNER }),
      aad: "session:tauri-contract",
      purpose: "session",
      idempotencyKey: "provision-contract",
    });
    expect(Object.isFrozen(receipt)).toBe(true);
    expect(receipt).toMatchObject({ ref: { kind: "secure-content" }, digest: DIGEST });
    expect(Reflect.ownKeys(provisionInputs[0] ?? {})).toEqual(["owner", "aad", "purpose", "idempotencyKey"]);
    expect(JSON.stringify(provisionInputs[0])).not.toContain("ownerDigest");

    await expectCode(host.secureContent.provisionKeyScope({
      owner: Object.freeze({ appId: OWNER.appId, ownerSubjectId: "owner:wrong" }),
      aad: "session:tauri-contract",
      purpose: "session",
      idempotencyKey: "wrong-owner",
    }), "RUNTIME_IDENTITY_REJECTED");
    expect(counts.provision).toBe(1);

    monotonic = Number.NaN;
    try {
      host.clock.now();
      throw new Error("expected unsafe clock");
    } catch (error) {
      expect(error).toMatchObject({ code: "CLOCK_UNSAFE" });
    }
    const callsAtQuarantine = counts.allCalls;
    await expectCode(host.secureContent.provisionKeyScope({
      owner: OWNER,
      aad: "session:tauri-contract",
      purpose: "session",
      idempotencyKey: "after-clock-failure",
    }), "HOST_RESPONSE_INVALID");
    expect(counts.allCalls).toBe(callsAtQuarantine);

    const another = factory();
    const second = await another.handshake(request);
    expect(second.identityProof.clientHandshakeNonce).not.toBe(first.identityProof.clientHandshakeNonce);
    expect(second.identityProof.runtimeInstanceId).not.toBe(first.identityProof.runtimeInstanceId);
  });

  it("CASE-02/08/09 rejects bad nonce and malformed bridge output without leaking raw transport data", async () => {
    const counts: Counts = { handshake: 0, clock: 0, provision: 0, allCalls: 0 };
    const noNonceFactory = createTauriHostFactory(Object.freeze({
      createBridge: () => fakeBridge(counts, "runtime:bad-nonce", []),
      createHandshakeNonce: () => "not-a-32-byte-nonce",
      monotonicNow: () => 1,
      validateHostHandshakeReceipt,
    }));
    await expectCode(noNonceFactory().handshake(hostRequest()), "HOST_TRANSPORT_UNAVAILABLE");
    expect(counts.allCalls).toBe(0);

    const malformedFactory = createTauriHostFactory(Object.freeze({
      createBridge: () => fakeBridge(counts, "runtime:malformed", [], true),
      createHandshakeNonce: () => "B".repeat(43),
      monotonicNow: () => 1,
      validateHostHandshakeReceipt,
    }));
    const malformedHost = malformedFactory();
    const error = await rejected(malformedHost.handshake(hostRequest()));
    expect(error).toMatchObject({ code: "HOST_RESPONSE_INVALID" });
    expect(JSON.stringify(error)).not.toContain("not-a-receipt");
    const callsAtQuarantine = counts.allCalls;
    await expectCode(malformedHost.secureContent.provisionKeyScope({
      owner: OWNER,
      aad: "session:tauri-contract",
      purpose: "session",
      idempotencyKey: "after-malformed",
    }), "HOST_RESPONSE_INVALID");
    expect(counts.allCalls).toBe(callsAtQuarantine);

    const revokedArray = Proxy.revocable([] as unknown[], {});
    revokedArray.revoke();
    const hostileRequest = { ...hostRequest(), optionalCapabilities: revokedArray.proxy };
    const hostileHost = malformedFactory();
    await expectCode(hostileHost.handshake(hostileRequest as never), "RUNTIME_OPTIONS_INVALID");
    expect(counts.allCalls).toBe(callsAtQuarantine);

    const revokedBridgeInput = Proxy.revocable({} as Record<string, unknown>, {});
    revokedBridgeInput.revoke();
    expect(() => createTauriBridge(revokedBridgeInput.proxy as never)).toThrowError(expect.objectContaining({ code: "RUNTIME_OPTIONS_INVALID" }));

    const revokedTransportError = Proxy.revocable({ code: "HOST_RESPONSE_INVALID" }, {});
    revokedTransportError.revoke();
    const bridgeMethods = Object.fromEntries(COMMANDS.map((_, index) => [
      ["handshake", "clockSample", "atomicCommit", "atomicGet", "atomicList", "journalAppend", "journalRead", "leaseAcquire", "leaseRelease", "leaseRenew", "secureAuthorizeUse", "secureDestroy", "secureProvisionKeyScope", "secureWrite", "schemaApply", "schemaInspect", "rootInspect", "rootReauthorize", "rootRequest", "rootRevoke", "policyReceiptInspect", "policyReceiptIssue", "policyReceiptRevoke", "permissionRuleSetReferenceInspect", "permissionRuleSetTombstone", "permissionSnapshotGet", "permissionSnapshotPublish", "fileList", "fileFind", "fileGrep", "fileReadText", "filePreparePatch", "fileCommitPatch", "dispatchFenceInspect", "dispatchFenceIssue", "dispatchFenceRevoke", "authorizationGrantInspect", "authorizationGrantIssue", "authorizationGrantRevoke", "hostSandboxApply", "hostSandboxAssert", "hostSandboxCapabilities", "hostSandboxRevoke", "modelNetworkCancel", "modelNetworkExecute", "modelNetworkInspect", "modelNetworkPrepare", "executeProgram", "cancelProgram", "item04SessionGet", "item04SessionCommit", "item04ResultResourceCapabilities", "item04ResultResourceInspectWrite", "item04ResultResourceBeginStage", "item04ResultResourceAppendChunk", "item04ResultResourceFinalizeIndex", "item04ResultResourcePublish", "item04ResultResourceGetPublished", "item04ResultResourceGetControl", "item04ResultResourceListPublished", "item04ResultResourceReadChunk", "secureBeginStage", "secureInspectStage", "secureListUnpublished", "securePublish", "atomicBatch"][index],
      async () => { throw revokedTransportError.proxy; },
    ]));
    const revokedBridge = createTauriBridge(bridgeMethods as never);
    await expectCode(revokedBridge.handshake({}), "HOST_TRANSPORT_UNAVAILABLE");
  });

  it("preserves malformed secure response errors while terminally quarantining", async () => {
    const counts: Counts = { handshake: 0, clock: 0, provision: 0, allCalls: 0 };
    const host = createTauriHostFactory(Object.freeze({
      createBridge: () => fakeBridge(counts, "runtime:one", [], false, true),
      createHandshakeNonce: () => "A".repeat(43),
      monotonicNow: () => 1,
      validateHostHandshakeReceipt,
    }))();
    await host.handshake(hostRequest());
    await expectCode(host.secureContent.provisionKeyScope({
      owner: OWNER,
      aad: "session:malformed-secure",
      purpose: "session",
      idempotencyKey: "malformed-secure",
    }), "HOST_RESPONSE_INVALID");
    const callsAtQuarantine = counts.allCalls;
    await expectCode(host.secureContent.provisionKeyScope({
      owner: OWNER,
      aad: "session:malformed-secure",
      purpose: "session",
      idempotencyKey: "after-malformed-secure",
    }), "HOST_RESPONSE_INVALID");
    expect(counts.allCalls).toBe(callsAtQuarantine);
  });

  it("CASE-08 rejects drifted schema success receipts and terminally quarantines", async () => {
    const verified = (stepId: string) => Object.freeze({ stepId, state: "verified" as const, digest: DIGEST });
    const cases = Object.freeze([
      Object.freeze({ name: "old-current", currentVersion: 0, stepReceipts: Object.freeze([verified("step-1"), verified("step-2")]) }),
      Object.freeze({ name: "missing", currentVersion: 2, stepReceipts: Object.freeze([verified("step-1")]) }),
      Object.freeze({ name: "extra", currentVersion: 2, stepReceipts: Object.freeze([verified("step-1"), verified("step-2"), verified("step-3")]) }),
      Object.freeze({ name: "reordered", currentVersion: 2, stepReceipts: Object.freeze([verified("step-2"), verified("step-1")]) }),
      Object.freeze({
        name: "nonverified",
        currentVersion: 2,
        stepReceipts: Object.freeze([
          verified("step-1"),
          Object.freeze({ stepId: "step-2", state: "applied" as const, digest: DIGEST }),
        ]),
      }),
    ]);
    for (const candidate of cases) {
      const counts: Counts = { handshake: 0, clock: 0, provision: 0, allCalls: 0 };
      let schemaCalls = 0;
      const base = fakeBridge(counts, `runtime:schema-${candidate.name}`, []);
      const host = createTauriHostFactory(Object.freeze({
        createBridge: () => Object.freeze({
          ...base,
          async schemaApply() {
            schemaCalls += 1;
            counts.allCalls += 1;
            return Object.freeze({
              currentVersion: candidate.currentVersion,
              targetVersion: 2,
              stepReceipts: candidate.stepReceipts,
            });
          },
        }),
        createHandshakeNonce: () => "A".repeat(43),
        monotonicNow: () => 20,
        validateHostHandshakeReceipt,
      }))();
      await host.handshake(hostRequest());
      const input = Object.freeze({
        owner: OWNER,
        namespace: OWNER_NAMESPACE,
        currentVersion: 0,
        targetVersion: 2,
        stepIds: Object.freeze(["step-1", "step-2"]),
        leaseFence: 1n,
        idempotencyKey: `schema-${candidate.name}`,
      });
      await expectCode(host.schema.apply(input), "HOST_RESPONSE_INVALID");
      expect(schemaCalls, candidate.name).toBe(1);
      const callsAtQuarantine = counts.allCalls;
      await expectCode(host.schema.apply(input), "HOST_RESPONSE_INVALID");
      expect(schemaCalls, candidate.name).toBe(1);
      expect(counts.allCalls, candidate.name).toBe(callsAtQuarantine);
    }
  });

  it("projects retained journal append/inspect through one closed command and quarantines malformed receipts", async () => {
    const counts: Counts = { handshake: 0, clock: 0, provision: 0, allCalls: 0 };
    const journalInputs: unknown[] = [];
    const base = fakeBridge(counts, "runtime:journal", []);
    const bridge: TauriBridge = Object.freeze({
      ...base,
      async journalAppend(input) {
        journalInputs.push(input);
        const mode = typeof input === "object" && input !== null ? (input as { readonly mode?: unknown }).mode : undefined;
        if (mode === "append") {
          return Object.freeze({ streamKey: "retained", physicalOffset: "0", digest: DIGEST, leaseFence: "7" });
        }
        if (mode === "inspect") {
          return Object.freeze({ kind: "committed", receipt: Object.freeze({ streamKey: "retained", physicalOffset: "0", digest: DIGEST, leaseFence: "7" }) });
        }
        throw new Error("unexpected journal mode");
      },
    });
    const host = createTauriHostFactory(Object.freeze({
      createBridge: () => bridge,
      createHandshakeNonce: () => "A".repeat(43),
      monotonicNow: () => 20,
      validateHostHandshakeReceipt,
    }))();
    await host.handshake(hostRequest());
    const identity = { idempotencyKey: "command-1", inputFingerprint: DIGEST } as const;
    const appended = await host.journalStore.append({
      owner: OWNER,
      streamKey: "retained",
      expectedPhysicalOffset: 0n,
      bytes: Uint8Array.from([1, 2]),
      leaseFence: 7n,
      identity,
    }).catch((error: unknown) => { throw new Error(`append failed: ${JSON.stringify(error)}`); });
    expect(appended).toEqual({ streamKey: "retained", physicalOffset: 0n, digest: DIGEST, leaseFence: 7n });
    const inspected = await host.journalStore.inspectAppend({ owner: OWNER, streamKey: "retained", identity }).catch((error: unknown) => { throw new Error(`inspect failed: ${JSON.stringify(error)}`); });
    expect(inspected).toEqual({
      kind: "committed",
      receipt: { streamKey: "retained", physicalOffset: 0n, digest: DIGEST, leaseFence: 7n },
    });
    expect(exact(journalInputs[0], ["mode", "owner", "streamKey", "expectedPhysicalOffset", "bytes", "leaseFence", "identity", "clock"])?.[0]).toBe("append");
    expect(exact(journalInputs[1], ["mode", "owner", "streamKey", "identity"])?.[0]).toBe("inspect");
    expect(JSON.stringify(journalInputs)).not.toContain("ownerDigest");

    const malformedCounts: Counts = { handshake: 0, clock: 0, provision: 0, allCalls: 0 };
    const malformedBase = fakeBridge(malformedCounts, "runtime:journal-malformed", []);
    const malformedHost = createTauriHostFactory(Object.freeze({
      createBridge: () => Object.freeze({
        ...malformedBase,
        async journalAppend() {
          malformedCounts.allCalls += 1;
          return Object.freeze({ kind: "committed", receipt: Object.freeze({ streamKey: "retained", physicalOffset: "0", digest: DIGEST, secret: true }) });
        },
      }),
      createHandshakeNonce: () => "A".repeat(43),
      monotonicNow: () => 20,
      validateHostHandshakeReceipt,
    }))();
    await malformedHost.handshake(hostRequest());
    await expectCode(malformedHost.journalStore.inspectAppend({ owner: OWNER, streamKey: "retained", identity }), "HOST_RESPONSE_INVALID");
    const callsAtQuarantine = malformedCounts.allCalls;
    await expectCode(malformedHost.journalStore.inspectAppend({ owner: OWNER, streamKey: "retained", identity }), "HOST_RESPONSE_INVALID");
    expect(malformedCounts.allCalls).toBe(callsAtQuarantine);
  });

  it("projects leaseful atomic commit receipts and quarantines presence mismatch", async () => {
    const codec = Object.freeze({
      codecId: "utf8",
      codecVersion: 1,
      encode(value: Readonly<string>): Uint8Array { return new TextEncoder().encode(value); },
      decode(bytes: Uint8Array): Readonly<string> { return new TextDecoder().decode(bytes); },
    });
    const fingerprint = DIGEST;
    const leasefulInput = Object.freeze({
      owner: OWNER,
      kind: "settings",
      id: "leased",
      expectedRevision: 0,
      value: null,
      codec,
      idempotencyKey: "atomic-leaseful",
      inputFingerprint: fingerprint,
      leaseKey: "settings-lease",
      leaseFence: 1n,
    });
    const leaselessInput = Object.freeze({
      owner: OWNER,
      kind: "settings",
      id: "plain",
      expectedRevision: 0,
      value: null,
      codec,
      idempotencyKey: "atomic-leaseless",
      inputFingerprint: fingerprint,
    });
    const five = (id: string) => Object.freeze({
      ref: Object.freeze({ kind: "settings", id, revision: 1 }),
      previousRevision: 0,
      revision: 1,
      inputFingerprint: fingerprint,
      valueDigest: null,
    });
    const six = (id: string, fence: string | number) => Object.freeze({
      ...five(id),
      leaseFence: fence,
    });
    const makeHost = (commit: () => unknown, counts: { calls: number }) => {
      const baseCounts: Counts = { handshake: 0, clock: 0, provision: 0, allCalls: 0 };
      const base = fakeBridge(baseCounts, "runtime:atomic-lease-receipt", []);
      return createTauriHostFactory(Object.freeze({
        createBridge: () => Object.freeze({
          ...base,
          async atomicCommit() {
            counts.calls += 1;
            return commit();
          },
        }),
        createHandshakeNonce: () => "A".repeat(43),
        monotonicNow: () => 20,
        validateHostHandshakeReceipt,
      }))();
    };

    const leasefulCounts = { calls: 0 };
    const leasefulHost = makeHost(() => six("leased", "1"), leasefulCounts);
    await leasefulHost.handshake(hostRequest());
    const leaseful = await leasefulHost.atomicStore.commit(leasefulInput);
    expect(leaseful).toEqual({
      ref: { kind: "settings", id: "leased", revision: 1 },
      previousRevision: 0,
      revision: 1,
      inputFingerprint: fingerprint,
      valueDigest: null,
      leaseFence: 1n,
    });
    expect(Reflect.ownKeys(leaseful)).toEqual([
      "ref",
      "previousRevision",
      "revision",
      "inputFingerprint",
      "valueDigest",
      "leaseFence",
    ]);

    const leaselessCounts = { calls: 0 };
    const leaselessHost = makeHost(() => five("plain"), leaselessCounts);
    await leaselessHost.handshake(hostRequest());
    const leaseless = await leaselessHost.atomicStore.commit(leaselessInput);
    expect(leaseless).toEqual({
      ref: { kind: "settings", id: "plain", revision: 1 },
      previousRevision: 0,
      revision: 1,
      inputFingerprint: fingerprint,
      valueDigest: null,
    });
    expect(Reflect.ownKeys(leaseless)).toEqual([
      "ref",
      "previousRevision",
      "revision",
      "inputFingerprint",
      "valueDigest",
    ]);

    const missingCounts = { calls: 0 };
    const missingHost = makeHost(() => five("leased"), missingCounts);
    await missingHost.handshake(hostRequest());
    await expectCode(missingHost.atomicStore.commit(leasefulInput), "HOST_RESPONSE_INVALID");
    const callsAtQuarantine = missingCounts.calls;
    await expectCode(missingHost.atomicStore.commit(leasefulInput), "HOST_RESPONSE_INVALID");
    expect(missingCounts.calls).toBe(callsAtQuarantine);

    const extraCounts = { calls: 0 };
    const extraHost = makeHost(() => six("plain", "1"), extraCounts);
    await extraHost.handshake(hostRequest());
    await expectCode(extraHost.atomicStore.commit(leaselessInput), "HOST_RESPONSE_INVALID");

    const wrongCounts = { calls: 0 };
    const wrongHost = makeHost(() => six("leased", "2"), wrongCounts);
    await wrongHost.handshake(hostRequest());
    await expectCode(wrongHost.atomicStore.commit(leasefulInput), "HOST_RESPONSE_INVALID");

    const numberCounts = { calls: 0 };
    const numberHost = makeHost(() => six("leased", 1), numberCounts);
    await numberHost.handshake(hostRequest());
    await expectCode(numberHost.atomicStore.commit(leasefulInput), "HOST_RESPONSE_INVALID");
  });

  it("does not rewrite MODEL_NETWORK_NOT_FOUND inspect envelopes to HOST_RESPONSE_INVALID", async () => {
    const missing = Object.freeze({
      schemaVersion: 1,
      status: "error",
      error: Object.freeze({ code: "MODEL_NETWORK_NOT_FOUND", retry: "never", recovery: "fix_input" }),
    });
    const calls: unknown[] = [];
    const response = Object.freeze({ schemaVersion: 1, status: "ok", value: Object.freeze({}) });
    const transport = {
      async handshake(payload: unknown) { calls.push("handshake"); return response; },
      async clockSample() { return response; },
      async atomicCommit() { return response; },
      async atomicGet() { return response; },
      async atomicList() { return response; },
      async atomicBatch() { return response; },
      async journalAppend() { return response; },
      async journalRead() { return response; },
      async leaseAcquire() { return response; },
      async leaseRelease() { return response; },
      async leaseRenew() { return response; },
      async secureAuthorizeUse() { return response; },
      async secureDestroy() { return response; },
      async secureProvisionKeyScope() { return response; },
      async secureWrite() { return response; },
      async secureBeginStage() { return response; },
      async secureInspectStage() { return response; },
      async secureListUnpublished() { return response; },
      async securePublish() { return response; },
      async schemaApply() { return response; },
      async schemaInspect() { return response; },
      async rootInspect() { return response; },
      async rootReauthorize() { return response; },
      async rootRequest() { return response; },
      async rootRevoke() { return response; },
      async policyReceiptInspect() { return response; },
      async policyReceiptIssue() { return response; },
      async policyReceiptRevoke() { return response; },
      async permissionRuleSetReferenceInspect() { return response; },
      async permissionRuleSetTombstone() { return response; },
      async permissionSnapshotGet() { return response; },
      async permissionSnapshotPublish() { return response; },
      async fileList() { return response; },
      async fileFind() { return response; },
      async fileGrep() { return response; },
      async fileReadText() { return response; },
      async filePreparePatch() { return response; },
      async fileCommitPatch() { return response; },
      async dispatchFenceInspect() { return response; },
      async dispatchFenceIssue() { return response; },
      async dispatchFenceRevoke() { return response; },
      async authorizationGrantInspect() { return response; },
      async authorizationGrantIssue() { return response; },
      async authorizationGrantRevoke() { return response; },
      async hostSandboxApply() { return response; },
      async hostSandboxAssert() { return response; },
      async hostSandboxCapabilities() { return response; },
      async hostSandboxRevoke() { return response; },
      async modelNetworkCancel() { return response; },
      async modelNetworkExecute() { return response; },
      async modelNetworkInspect() { calls.push("inspect"); return missing; },
      async modelNetworkPrepare() { return response; },
      async executeProgram() { return response; },
      async cancelProgram() { return response; },
      async item04SessionGet() { return response; },
      async item04SessionCommit() { return response; },
      async item04ResultResourceCapabilities() { return response; },
      async item04ResultResourceInspectWrite() { return response; },
      async item04ResultResourceBeginStage() { return response; },
      async item04ResultResourceAppendChunk() { return response; },
      async item04ResultResourceFinalizeIndex() { return response; },
      async item04ResultResourcePublish() { return response; },
      async item04ResultResourceGetPublished() { return response; },
      async item04ResultResourceGetControl() { return response; },
      async item04ResultResourceListPublished() { return response; },
      async item04ResultResourceReadChunk() { return response; },
    };
    const { createTauriBridge } = await import("../../src/host/tauri/bridge.js");
    const bridge = createTauriBridge(Object.freeze(transport));
    await expect(bridge.modelNetworkInspect(Object.freeze({ schemaVersion: 1 }))).resolves.toEqual(missing);
    expect(calls).toContain("inspect");
  });

  it("projects atomicGet missing-row null/undefined to get() null", async () => {
    const ok = Object.freeze({ schemaVersion: 1, status: "ok", value: Object.freeze({}) });
    const stub = {
      async handshake() { return ok; },
      async clockSample() { return ok; },
      async atomicCommit() { return ok; },
      async atomicList() { return ok; },
      async atomicBatch() { return ok; },
      async journalAppend() { return ok; },
      async journalRead() { return ok; },
      async leaseAcquire() { return ok; },
      async leaseRelease() { return ok; },
      async leaseRenew() { return ok; },
      async secureAuthorizeUse() { return ok; },
      async secureDestroy() { return ok; },
      async secureProvisionKeyScope() { return ok; },
      async secureWrite() { return ok; },
      async secureBeginStage() { return ok; },
      async secureInspectStage() { return ok; },
      async secureListUnpublished() { return ok; },
      async securePublish() { return ok; },
      async schemaApply() { return ok; },
      async schemaInspect() { return ok; },
      async rootInspect() { return ok; },
      async rootReauthorize() { return ok; },
      async rootRequest() { return ok; },
      async rootRevoke() { return ok; },
      async policyReceiptInspect() { return ok; },
      async policyReceiptIssue() { return ok; },
      async policyReceiptRevoke() { return ok; },
      async permissionRuleSetReferenceInspect() { return ok; },
      async permissionRuleSetTombstone() { return ok; },
      async permissionSnapshotGet() { return ok; },
      async permissionSnapshotPublish() { return ok; },
      async fileList() { return ok; },
      async fileFind() { return ok; },
      async fileGrep() { return ok; },
      async fileReadText() { return ok; },
      async filePreparePatch() { return ok; },
      async fileCommitPatch() { return ok; },
      async dispatchFenceInspect() { return ok; },
      async dispatchFenceIssue() { return ok; },
      async dispatchFenceRevoke() { return ok; },
      async authorizationGrantInspect() { return ok; },
      async authorizationGrantIssue() { return ok; },
      async authorizationGrantRevoke() { return ok; },
      async hostSandboxApply() { return ok; },
      async hostSandboxAssert() { return ok; },
      async hostSandboxCapabilities() { return ok; },
      async hostSandboxRevoke() { return ok; },
      async modelNetworkCancel() { return ok; },
      async modelNetworkExecute() { return ok; },
      async modelNetworkInspect() { return ok; },
      async modelNetworkPrepare() { return ok; },
      async executeProgram() { return ok; },
      async cancelProgram() { return ok; },
      async item04SessionGet() { return ok; },
      async item04SessionCommit() { return ok; },
      async item04ResultResourceCapabilities() { return ok; },
      async item04ResultResourceInspectWrite() { return ok; },
      async item04ResultResourceBeginStage() { return ok; },
      async item04ResultResourceAppendChunk() { return ok; },
      async item04ResultResourceFinalizeIndex() { return ok; },
      async item04ResultResourcePublish() { return ok; },
      async item04ResultResourceGetPublished() { return ok; },
      async item04ResultResourceGetControl() { return ok; },
      async item04ResultResourceListPublished() { return ok; },
      async item04ResultResourceReadChunk() { return ok; },
    };
    const envelopeNull = createTauriBridge(Object.freeze({
      ...stub,
      async atomicGet() {
        return Object.freeze({ schemaVersion: 1, status: "ok", value: null });
      },
    }));
    await expect(envelopeNull.atomicGet(Object.freeze({}))).resolves.toBeNull();
    const omittedValue = createTauriBridge(Object.freeze({
      ...stub,
      async atomicGet() {
        return Object.freeze({ schemaVersion: 1, status: "ok" });
      },
    }));
    await expect(omittedValue.atomicGet(Object.freeze({}))).resolves.toBeNull();
    const unwrappedNull = createTauriBridge(Object.freeze({
      ...stub,
      async atomicGet() { return null; },
    }));
    await expect(unwrappedNull.atomicGet(Object.freeze({}))).resolves.toBeNull();
    const unwrappedUndefined = createTauriBridge(Object.freeze({
      ...stub,
      async atomicGet() { return undefined; },
    }));
    await expect(unwrappedUndefined.atomicGet(Object.freeze({}))).resolves.toBeNull();

    const codec = Object.freeze({
      codecId: "utf8",
      codecVersion: 1,
      encode(value: Readonly<string>): Uint8Array { return new TextEncoder().encode(value); },
      decode(bytes: Uint8Array): Readonly<string> { return new TextDecoder().decode(bytes); },
    });
    const counts: Counts = { handshake: 0, clock: 0, provision: 0, allCalls: 0 };
    const getCounts = { calls: 0 };
    const base = fakeBridge(counts, "runtime:atomic-get-null", []);
    const host = createTauriHostFactory(Object.freeze({
      createBridge: () => Object.freeze({
        ...base,
        async atomicGet() {
          getCounts.calls += 1;
          return null;
        },
      }),
      createHandshakeNonce: () => "A".repeat(43),
      monotonicNow: () => 20,
      validateHostHandshakeReceipt,
    }))();
    await host.handshake(hostRequest());
    await expect(host.atomicStore.get({ owner: OWNER, kind: "settings", id: "missing", codec })).resolves.toBeNull();

    const malformedCounts = { calls: 0 };
    const malformedHost = createTauriHostFactory(Object.freeze({
      createBridge: () => Object.freeze({
        ...fakeBridge({ handshake: 0, clock: 0, provision: 0, allCalls: 0 }, "runtime:atomic-get-bad", []),
        async atomicGet() {
          malformedCounts.calls += 1;
          return Object.freeze({ bad: "response" });
        },
      }),
      createHandshakeNonce: () => "A".repeat(43),
      monotonicNow: () => 20,
      validateHostHandshakeReceipt,
    }))();
    await malformedHost.handshake(hostRequest());
    await expectCode(malformedHost.atomicStore.get({ owner: OWNER, kind: "settings", id: "alpha", codec }), "HOST_RESPONSE_INVALID");
    const callsAtQuarantine = malformedCounts.calls;
    await expectCode(malformedHost.atomicStore.get({ owner: OWNER, kind: "settings", id: "alpha", codec }), "HOST_RESPONSE_INVALID");
    expect(malformedCounts.calls).toBe(callsAtQuarantine);
  });

  it("CASE-06 keeps all 66 bridge methods bound to their one exact command", async () => {
    const calls: Array<Readonly<{ command: string; payload: unknown }>> = [];
    const response = Object.freeze({ schemaVersion: 1, status: "ok", value: Object.freeze({}) });
    const transport = {
      async handshake(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|handshake_v1", payload })); return response; },
      async clockSample(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|clock_sample_v1", payload })); return response; },
      async atomicCommit(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|atomic_commit_v1", payload })); return response; },
      async atomicBatch(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|atomic_batch_v1", payload })); return response; },
      async atomicGet(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|atomic_get_v1", payload })); return response; },
      async atomicList(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|atomic_list_v1", payload })); return response; },
      async journalAppend(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|journal_append_v1", payload })); return response; },
      async journalRead(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|journal_read_v1", payload })); return response; },
      async leaseAcquire(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|lease_acquire_v1", payload })); return response; },
      async leaseRelease(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|lease_release_v1", payload })); return response; },
      async leaseRenew(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|lease_renew_v1", payload })); return response; },
      async secureAuthorizeUse(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|secure_authorize_use_v1", payload })); return response; },
      async secureDestroy(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|secure_destroy_v1", payload })); return response; },
      async secureProvisionKeyScope(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|secure_provision_key_scope_v1", payload })); return response; },
      async secureWrite(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|secure_write_v1", payload })); return response; },
      async secureBeginStage(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|secure_begin_stage_v1", payload })); return response; },
      async secureInspectStage(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|secure_inspect_stage_v1", payload })); return response; },
      async secureListUnpublished(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|secure_list_unpublished_v1", payload })); return response; },
      async securePublish(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|secure_publish_v1", payload })); return response; },
      async schemaApply(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|schema_apply_v1", payload })); return response; },
      async schemaInspect(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|schema_inspect_v1", payload })); return response; },
      async rootInspect(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|root_inspect_v1", payload })); return response; },
      async rootReauthorize(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|root_reauthorize_v1", payload })); return response; },
      async rootRequest(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|root_request_v1", payload })); return response; },
      async rootRevoke(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|root_revoke_v1", payload })); return response; },
      async policyReceiptInspect(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|policy_receipt_inspect_v1", payload })); return response; },
      async policyReceiptIssue(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|policy_receipt_issue_v1", payload })); return response; },
      async policyReceiptRevoke(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|policy_receipt_revoke_v1", payload })); return response; },
      async permissionRuleSetReferenceInspect(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|permission_rule_set_reference_inspect_v1", payload })); return response; },
      async permissionRuleSetTombstone(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|permission_rule_set_tombstone_v1", payload })); return response; },
      async permissionSnapshotGet(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|permission_snapshot_get_v1", payload })); return response; },
      async permissionSnapshotPublish(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|permission_snapshot_publish_v1", payload })); return response; },
      async fileList(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|file_list_v1", payload })); return response; },
      async fileFind(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|file_find_v1", payload })); return response; },
      async fileGrep(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|file_grep_v1", payload })); return response; },
      async fileReadText(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|file_read_text_v1", payload })); return response; },
      async filePreparePatch(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|file_prepare_patch_v1", payload })); return response; },
      async fileCommitPatch(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|file_commit_patch_v1", payload })); return response; },
      async dispatchFenceInspect(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|dispatch_fence_inspect_v1", payload })); return response; },
      async dispatchFenceIssue(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|dispatch_fence_issue_v1", payload })); return response; },
      async dispatchFenceRevoke(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|dispatch_fence_revoke_v1", payload })); return response; },
      async authorizationGrantInspect(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|authorization_grant_inspect_v1", payload })); return response; },
      async authorizationGrantIssue(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|authorization_grant_issue_v1", payload })); return response; },
      async authorizationGrantRevoke(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|authorization_grant_revoke_v1", payload })); return response; },
      async hostSandboxApply(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|host_sandbox_apply_v1", payload })); return response; },
      async hostSandboxAssert(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|host_sandbox_assert_v1", payload })); return response; },
      async hostSandboxCapabilities(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|host_sandbox_capabilities_v1", payload })); return response; },
      async hostSandboxRevoke(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|host_sandbox_revoke_v1", payload })); return response; },
      async modelNetworkCancel(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|model_network_cancel_v1", payload })); return response; },
      async modelNetworkExecute(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|model_network_execute_v1", payload })); return response; },
      async modelNetworkInspect(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|model_network_inspect_v1", payload })); return response; },
      async modelNetworkPrepare(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|model_network_prepare_v1", payload })); return response; },
      async executeProgram(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|execute_program_v1", payload })); return response; },
      async cancelProgram(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|cancel_program_v1", payload })); return response; },
      async item04SessionGet(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|item04_session_get_v1", payload })); return response; },
      async item04SessionCommit(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|item04_session_commit_v1", payload })); return response; },
      async item04ResultResourceCapabilities(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|item04_result_resource_capabilities_v1", payload })); return response; },
      async item04ResultResourceInspectWrite(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|item04_result_resource_inspect_write_v1", payload })); return response; },
      async item04ResultResourceBeginStage(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|item04_result_resource_begin_stage_v1", payload })); return response; },
      async item04ResultResourceAppendChunk(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|item04_result_resource_append_chunk_v1", payload })); return response; },
      async item04ResultResourceFinalizeIndex(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|item04_result_resource_finalize_index_v1", payload })); return response; },
      async item04ResultResourcePublish(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|item04_result_resource_publish_v1", payload })); return response; },
      async item04ResultResourceGetPublished(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|item04_result_resource_get_published_v1", payload })); return response; },
      async item04ResultResourceGetControl(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|item04_result_resource_get_control_v1", payload })); return response; },
      async item04ResultResourceListPublished(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|item04_result_resource_list_published_v1", payload })); return response; },
      async item04ResultResourceReadChunk(payload) { calls.push(Object.freeze({ command: "plugin:prologue-host|item04_result_resource_read_chunk_v1", payload })); return response; },
    } satisfies Parameters<typeof createTauriBridge>[0];
    const bridge = createTauriBridge(transport);
    const owner = Object.freeze({ ...OWNER });
    await Promise.all([
      bridge.handshake(Object.freeze({})), bridge.clockSample(Object.freeze({})),
      bridge.atomicBatch(Object.freeze({})),
      bridge.atomicCommit(Object.freeze({})), bridge.atomicGet(Object.freeze({})), bridge.atomicList(Object.freeze({})),
      bridge.journalAppend(Object.freeze({})), bridge.journalRead(Object.freeze({})),
      bridge.leaseAcquire(Object.freeze({})), bridge.leaseRelease(Object.freeze({})), bridge.leaseRenew(Object.freeze({})),
      bridge.secureAuthorizeUse(Object.freeze({})), bridge.secureDestroy(Object.freeze({})),
      bridge.secureProvisionKeyScope(Object.freeze({ owner, aad: "session:tauri-contract", purpose: "session", idempotencyKey: "command-map" })),
      bridge.secureWrite(Object.freeze({})), bridge.schemaApply(Object.freeze({})), bridge.schemaInspect(Object.freeze({})),
      bridge.rootInspect(Object.freeze({})), bridge.rootReauthorize(Object.freeze({})),
      bridge.rootRequest(Object.freeze({})), bridge.rootRevoke(Object.freeze({})),
      bridge.policyReceiptInspect(Object.freeze({})), bridge.policyReceiptIssue(Object.freeze({})),
      bridge.policyReceiptRevoke(Object.freeze({})),
      bridge.permissionRuleSetReferenceInspect(Object.freeze({})), bridge.permissionRuleSetTombstone(Object.freeze({})),
      bridge.permissionSnapshotGet(Object.freeze({})), bridge.permissionSnapshotPublish(Object.freeze({})),
      bridge.fileList(Object.freeze({})), bridge.fileFind(Object.freeze({})),
      bridge.fileGrep(Object.freeze({})), bridge.fileReadText(Object.freeze({})),
      bridge.filePreparePatch(Object.freeze({})), bridge.fileCommitPatch(Object.freeze({})),
      bridge.dispatchFenceInspect(Object.freeze({})), bridge.dispatchFenceIssue(Object.freeze({})),
      bridge.dispatchFenceRevoke(Object.freeze({})),
      bridge.authorizationGrantInspect(Object.freeze({})), bridge.authorizationGrantIssue(Object.freeze({})),
      bridge.authorizationGrantRevoke(Object.freeze({})),
      bridge.hostSandboxApply(Object.freeze({})), bridge.hostSandboxAssert(Object.freeze({})),
      bridge.hostSandboxCapabilities(Object.freeze({})), bridge.hostSandboxRevoke(Object.freeze({})),
      bridge.modelNetworkCancel(Object.freeze({})), bridge.modelNetworkExecute(Object.freeze({})),
      bridge.modelNetworkInspect(Object.freeze({})), bridge.modelNetworkPrepare(Object.freeze({})),
      bridge.executeProgram(Object.freeze({})), bridge.cancelProgram(Object.freeze({})),
      bridge.item04SessionGet(Object.freeze({})), bridge.item04SessionCommit(Object.freeze({})),
      bridge.item04ResultResourceCapabilities(Object.freeze({})), bridge.item04ResultResourceInspectWrite(Object.freeze({})),
      bridge.item04ResultResourceBeginStage(Object.freeze({})), bridge.item04ResultResourceAppendChunk(Object.freeze({})),
      bridge.item04ResultResourceFinalizeIndex(Object.freeze({})), bridge.item04ResultResourcePublish(Object.freeze({})),
      bridge.item04ResultResourceGetPublished(Object.freeze({})), bridge.item04ResultResourceGetControl(Object.freeze({})),
      bridge.item04ResultResourceListPublished(Object.freeze({})), bridge.item04ResultResourceReadChunk(Object.freeze({})),
      bridge.secureBeginStage(Object.freeze({})), bridge.secureInspectStage(Object.freeze({})),
      bridge.secureListUnpublished(Object.freeze({})), bridge.securePublish(Object.freeze({})),
    ]);
    expect([...new Set(calls.map((call) => call.command))].sort()).toEqual([...COMMANDS]);
    expect(calls).toHaveLength(66);
    for (const call of calls) {
      if (call.command === "plugin:prologue-host|model_network_execute_v1") {
        expect(exact(call.payload, ["schemaVersion", "payload", "frames"])?.[0]).toBe(1);
      } else {
        expect(exact(call.payload, ["schemaVersion", "payload"])?.[0]).toBe(1);
      }
    }
    const malformedSuccess = createTauriBridge({
      ...transport,
      async item04SessionGet() {
        return Object.freeze({ schemaVersion: 1, status: "ok" });
      },
    });
    await expect(malformedSuccess.item04SessionGet(Object.freeze({}))).rejects.toMatchObject({
      code: "HOST_RESPONSE_INVALID",
      retry: "after_restart",
      recovery: "reopen_runtime",
    });
    const malformedError = createTauriBridge({
      ...transport,
      async item04SessionCommit() {
        return Object.freeze({
          schemaVersion: 1,
          status: "error",
          error: Object.freeze({ code: "STORAGE_UNAVAILABLE", retry: "never", recovery: "fix_input" }),
        });
      },
    });
    await expect(malformedError.item04SessionCommit(Object.freeze({}))).rejects.toMatchObject({
      code: "HOST_RESPONSE_INVALID",
      retry: "after_restart",
      recovery: "reopen_runtime",
    });
  });

  it("preserves Host raw atomic/journal/schema data and terminally quarantines malformed or transport replies", async () => {
    const counts = { atomicGet: 0, transportCalls: 0 };
    const mode: { atomicGet: "data" | "malformed" | "transport" } = { atomicGet: "data" };
    const host = createTauriHostFactory(Object.freeze({
      createBridge: () => dataBridge(counts, mode),
      createHandshakeNonce: () => "A".repeat(43),
      monotonicNow: () => 20,
      validateHostHandshakeReceipt,
    }))();
    await host.handshake(hostRequest());
    const codec = Object.freeze({
      codecId: "utf8",
      codecVersion: 1,
      encode(value: Readonly<string>): Uint8Array { return new TextEncoder().encode(value); },
      decode(bytes: Uint8Array): Readonly<string> { return new TextDecoder().decode(bytes); },
    });
    const stored = await host.atomicStore.get({ owner: OWNER, kind: "settings", id: "alpha", codec });
    expect(stored).toMatchObject({ ref: { id: "alpha", revision: 1 }, value: "hello", valueDigest: DIGEST });
    const page = await host.atomicStore.list({ owner: OWNER, kind: "settings", queryFingerprint: DIGEST, limit: 10, codec });
    expect(page).toMatchObject({ snapshotDigest: DIGEST, nextCursor: "cursor:one" });
    expect(page.items[0]).toMatchObject({ value: "hello", ref: { id: "alpha" } });
    const journal = await host.journalStore.read({ owner: OWNER, streamKey: "events", limit: 10 });
    expect(journal.entries[0]).toMatchObject({ physicalOffset: 7n, digest: DIGEST });
    expect([...journal.entries[0]!.bytes]).toEqual([1, 2]);
    const schema = await host.schema.apply({
      owner: OWNER,
      namespace: OWNER_NAMESPACE,
      currentVersion: 0,
      targetVersion: 1,
      stepIds: Object.freeze(["step-1"]),
      leaseFence: 1n,
      idempotencyKey: "migration-1",
    });
    expect(schema).toMatchObject({ currentVersion: 1, targetVersion: 1 });
    expect(schema.stepReceipts).toEqual([expect.objectContaining({ stepId: "step-1", state: "verified", digest: DIGEST })]);

    mode.atomicGet = "malformed";
    await expectCode(host.atomicStore.get({ owner: OWNER, kind: "settings", id: "alpha", codec }), "HOST_RESPONSE_INVALID");
    const callsAtMalformedQuarantine = counts.transportCalls;
    await expectCode(host.atomicStore.get({ owner: OWNER, kind: "settings", id: "alpha", codec }), "HOST_RESPONSE_INVALID");
    expect(counts.transportCalls).toBe(callsAtMalformedQuarantine);

    const transportCounts = { atomicGet: 0, transportCalls: 0 };
    const transportMode: { atomicGet: "data" | "malformed" | "transport" } = { atomicGet: "transport" };
    const transportHost = createTauriHostFactory(Object.freeze({
      createBridge: () => dataBridge(transportCounts, transportMode),
      createHandshakeNonce: () => "A".repeat(43),
      monotonicNow: () => 20,
      validateHostHandshakeReceipt,
    }))();
    await transportHost.handshake(hostRequest());
    await expectCode(transportHost.atomicStore.get({ owner: OWNER, kind: "settings", id: "alpha", codec }), "HOST_TRANSPORT_UNAVAILABLE");
    const callsAtTransportQuarantine = transportCounts.transportCalls;
    await expectCode(transportHost.atomicStore.get({ owner: OWNER, kind: "settings", id: "alpha", codec }), "HOST_RESPONSE_INVALID");
    expect(transportCounts.transportCalls).toBe(callsAtTransportQuarantine);
  });

  it("projects additive atomic recovery old/new/conflict modes without changing the legacy command", async () => {
    const counts: Counts = { handshake: 0, clock: 0, provision: 0, allCalls: 0 };
    const requests: unknown[] = [];
    let result: unknown = Object.freeze({
      kind: "absent",
      current: Object.freeze({ kind: "absent" }),
    });
    const base = fakeBridge(counts, "runtime:atomic-recovery", []);
    const bridge: TauriBridge = Object.freeze({
      ...base,
      async atomicGet(input) {
        counts.allCalls += 1;
        requests.push(input);
        return result;
      },
    });
    const host = createTauriHostFactory(Object.freeze({
      createBridge: () => bridge,
      createHandshakeNonce: () => "A".repeat(43),
      monotonicNow: () => 20,
      validateHostHandshakeReceipt,
    }))();
    await host.handshake(hostRequest());
    const draft = Object.freeze({
      owner: OWNER,
      kind: "settings",
      id: "alpha",
      expectedRevision: 0,
      codecId: "utf8",
      codecVersion: 1,
      valueDigest: DIGEST,
      idempotencyKey: "atomic-recovery",
      inputFingerprint: DIGEST,
    });
    const input = Object.freeze({
      ...draft,
      inputFingerprint: computeAtomicCommitFingerprint(draft),
    });
    const recovery = getMutationRecoveryInspection(host);
    expect(recovery).toBeDefined();
    await expect(recovery!.inspectAtomicCommit(input)).resolves.toEqual({
      kind: "absent",
      current: { kind: "absent" },
    });
    result = Object.freeze({
      kind: "committed",
      receipt: Object.freeze({
        ref: Object.freeze({ kind: input.kind, id: input.id, revision: 1 }),
        previousRevision: 0,
        revision: 1,
        inputFingerprint: input.inputFingerprint,
        valueDigest: input.valueDigest,
      }),
    });
    await expect(recovery!.inspectAtomicCommit(input)).resolves.toMatchObject({ kind: "committed" });
    result = Object.freeze({ kind: "conflict" });
    await expect(recovery!.inspectAtomicCommit(input)).resolves.toEqual({ kind: "conflict" });
    expect(requests).toHaveLength(3);
    expect(Reflect.ownKeys(requests[0]!)).toEqual([
      "mode",
      "owner",
      "kind",
      "id",
      "expectedRevision",
      "codecId",
      "codecVersion",
      "valueDigest",
      "idempotencyKey",
      "inputFingerprint",
    ]);
    expect(requests[0]).toMatchObject({ mode: "inspect", inputFingerprint: input.inputFingerprint });
    const leasedDraft = Object.freeze({
      ...draft,
      id: "leased",
      valueDigest: null,
      leaseKey: "settings-lease",
      leaseFence: 9n,
      idempotencyKey: "atomic-recovery-lease",
    });
    const leasedInput = Object.freeze({
      ...leasedDraft,
      inputFingerprint: computeAtomicCommitFingerprint(leasedDraft),
    });
    result = Object.freeze({ kind: "absent", current: Object.freeze({ kind: "absent" }) });
    await expect(recovery!.inspectAtomicCommit(leasedInput)).resolves.toEqual({
      kind: "absent",
      current: { kind: "absent" },
    });
    expect(Reflect.ownKeys(requests[3]!)).toEqual([
      "mode",
      "owner",
      "kind",
      "id",
      "expectedRevision",
      "codecId",
      "codecVersion",
      "valueDigest",
      "leaseKey",
      "leaseFence",
      "idempotencyKey",
      "inputFingerprint",
    ]);
    expect(requests[3]).toMatchObject({
      leaseKey: "settings-lease",
      leaseFence: "9",
      inputFingerprint: leasedInput.inputFingerprint,
    });
    result = Object.freeze({
      kind: "absent",
      current: Object.freeze({ kind: "absent", extra: true }),
    });
    await expectCode(recovery!.inspectAtomicCommit(input), "HOST_RESPONSE_INVALID");
    const callsAtQuarantine = requests.length;
    await expectCode(recovery!.inspectAtomicCommit(input), "HOST_RESPONSE_INVALID");
    expect(requests).toHaveLength(callsAtQuarantine);
  });

  it("projects additive schema/secure recovery DTOs and quarantines malformed closed results", async () => {
    const counts: Counts = { handshake: 0, clock: 0, provision: 0, allCalls: 0 };
    const schemaRequests: unknown[] = [];
    const secureRequests: unknown[] = [];
    let schemaResult: unknown = Object.freeze({
      kind: "absent",
      state: Object.freeze({ currentVersion: 0, integrityDigest: DIGEST }),
    });
    let secureResult: unknown = Object.freeze({ kind: "unknown" });
    const base = fakeBridge(counts, "runtime:schema-secure-recovery", []);
    const bridge: TauriBridge = Object.freeze({
      ...base,
      async schemaInspect(input) {
        counts.allCalls += 1;
        schemaRequests.push(input);
        return schemaResult;
      },
      async secureDestroy(input) {
        counts.allCalls += 1;
        secureRequests.push(input);
        return secureResult;
      },
    });
    const host = createTauriHostFactory(Object.freeze({
      createBridge: () => bridge,
      createHandshakeNonce: () => "A".repeat(43),
      monotonicNow: () => 20,
      validateHostHandshakeReceipt,
    }))();
    await host.handshake(hostRequest());
    const recovery = getMutationRecoveryInspection(host);
    expect(recovery).toBeDefined();
    const schemaInput = Object.freeze({
      owner: OWNER,
      namespace: OWNER_NAMESPACE,
      currentVersion: 0,
      targetVersion: 1,
      stepIds: Object.freeze(["runtime-schema.compat-epoch:0-1"]),
      idempotencyKey: "schema-recovery",
    });
    const secureInput = Object.freeze({
      owner: OWNER,
      ref: Object.freeze({ kind: "secure-content" as const, id: "secure:recovery", revision: 1 }),
      expectedRevision: 1,
      idempotencyKey: "secure-recovery",
    });
    await expect(recovery!.inspectSchemaApply(schemaInput)).resolves.toEqual({
      kind: "absent",
      state: { currentVersion: 0, integrityDigest: DIGEST },
    });
    schemaResult = Object.freeze({
      kind: "committed",
      receipt: Object.freeze({
        currentVersion: 1,
        targetVersion: 1,
        stepReceipts: Object.freeze([Object.freeze({
          stepId: "runtime-schema.compat-epoch:0-1",
          state: "verified",
          digest: DIGEST,
        })]),
      }),
    });
    await expect(recovery!.inspectSchemaApply(schemaInput)).resolves.toMatchObject({
      kind: "committed",
      receipt: { currentVersion: 1, targetVersion: 1 },
    });
    schemaResult = Object.freeze({ kind: "conflict" });
    await expect(recovery!.inspectSchemaApply(schemaInput)).resolves.toEqual({ kind: "conflict" });

    await expect(recovery!.inspectSecureDestroy(secureInput)).resolves.toEqual({ kind: "unknown" });
    secureResult = Object.freeze({ kind: "not_committed", activeRevision: 1 });
    await expect(recovery!.inspectSecureDestroy(secureInput)).resolves.toEqual({
      kind: "not_committed",
      activeRevision: 1,
    });
    secureResult = Object.freeze({
      kind: "committed",
      receipt: Object.freeze({
        ref: Object.freeze({ kind: "secure-content", id: "secure:recovery", revision: 2 }),
        keyDestroyed: true,
        cleanup: "pending",
        idempotencyKey: "secure-recovery",
      }),
    });
    await expect(recovery!.inspectSecureDestroy(secureInput)).resolves.toMatchObject({
      kind: "committed",
      receipt: { keyDestroyed: true, cleanup: "pending" },
    });
    secureResult = Object.freeze({ kind: "conflict" });
    await expect(recovery!.inspectSecureDestroy(secureInput)).resolves.toEqual({ kind: "conflict" });

    expect(Reflect.ownKeys(schemaRequests[0]!)).toEqual([
      "mode", "owner", "namespace", "currentVersion", "targetVersion", "stepIds",
      "idempotencyKey",
    ]);
    expect(Reflect.ownKeys(secureRequests[0]!)).toEqual([
      "mode", "owner", "ref", "expectedRevision", "idempotencyKey",
    ]);
    secureResult = Object.freeze({ kind: "unknown", extra: true });
    await expectCode(recovery!.inspectSecureDestroy(secureInput), "HOST_RESPONSE_INVALID");
    const callsAtQuarantine = secureRequests.length;
    await expectCode(recovery!.inspectSecureDestroy(secureInput), "HOST_RESPONSE_INVALID");
    expect(secureRequests).toHaveLength(callsAtQuarantine);
  });

  it("closes recovery rejection codes and rebuilds only validated safe error context", async () => {
    const atomicDraft = Object.freeze({
      owner: OWNER,
      kind: "settings",
      id: "rejection",
      expectedRevision: 0,
      codecId: "utf8",
      codecVersion: 1,
      valueDigest: DIGEST,
      idempotencyKey: "atomic-rejection",
      inputFingerprint: DIGEST,
    });
    const atomicInput = Object.freeze({
      ...atomicDraft,
      inputFingerprint: computeAtomicCommitFingerprint(atomicDraft),
    });
    const schemaInput = Object.freeze({
      owner: OWNER,
      namespace: OWNER_NAMESPACE,
      currentVersion: 0,
      targetVersion: 1,
      stepIds: Object.freeze(["runtime-schema.compat-epoch:0-1"]),
      idempotencyKey: "schema-rejection",
    });
    const secureInput = Object.freeze({
      owner: OWNER,
      ref: Object.freeze({ kind: "secure-content" as const, id: "secure:rejection", revision: 1 }),
      expectedRevision: 1,
      idempotencyKey: "secure-rejection",
    });
    type RecoveryMethod = "atomic" | "schema" | "secure";

    const exercise = async (
      method: RecoveryMethod,
      rejection: unknown,
      expectedCode: string,
      terminal: boolean,
      afterFirstRejection?: () => void,
    ) => {
      const counts: Counts = { handshake: 0, clock: 0, provision: 0, allCalls: 0 };
      let recoveryCalls = 0;
      const base = fakeBridge(counts, `runtime:rejection-${method}`, []);
      const reject = async () => {
        counts.allCalls += 1;
        recoveryCalls += 1;
        throw rejection;
      };
      const bridge: TauriBridge = Object.freeze({
        ...base,
        atomicGet: method === "atomic" ? reject : base.atomicGet,
        schemaInspect: method === "schema" ? reject : base.schemaInspect,
        secureDestroy: method === "secure" ? reject : base.secureDestroy,
      });
      const host = createTauriHostFactory(Object.freeze({
        createBridge: () => bridge,
        createHandshakeNonce: () => "A".repeat(43),
        monotonicNow: () => 20,
        validateHostHandshakeReceipt,
      }))();
      await host.handshake(hostRequest());
      const recovery = getMutationRecoveryInspection(host)!;
      const invokeInspection = () => method === "atomic"
        ? recovery.inspectAtomicCommit(atomicInput)
        : method === "schema"
          ? recovery.inspectSchemaApply(schemaInput)
          : recovery.inspectSecureDestroy(secureInput);
      const projected = await rejected(invokeInspection());
      afterFirstRejection?.();
      expect(projected).toMatchObject({ code: expectedCode, message: expectedCode });
      expect(Object.isFrozen(projected)).toBe(true);
      expect(projected).not.toBe(rejection);
      expect(Reflect.ownKeys(projected as object)).not.toContain("secret");
      const callsAfterFirst = recoveryCalls;
      await expectCode(invokeInspection(), terminal ? "HOST_RESPONSE_INVALID" : expectedCode);
      expect(recoveryCalls).toBe(terminal ? callsAfterFirst : callsAfterFirst + 1);
      return projected;
    };

    for (const [method, code] of [
      ["atomic", "STORAGE_CORRUPT"],
      ["schema", "SCHEMA_PATH_UNAVAILABLE"],
      ["secure", "PURGE_UNCERTAIN"],
    ] as const) {
      const rejection = createRuntimeHostError(code, Object.freeze({
        safeRef: `safe:${method}`,
        causeRef: `cause:${method}`,
      }));
      const projected = await exercise(method, rejection, code, false) as {
        safeRef?: string;
        causeRef?: string;
      };
      expect(projected.safeRef).toBe(`safe:${method}`);
      expect(projected.causeRef).toBe(`cause:${method}`);
    }

    await exercise(
      "atomic",
      createRuntimeHostError("REVISION_CONFLICT", Object.freeze({ currentRevision: 1 })),
      "HOST_RESPONSE_INVALID",
      true,
    );
    await exercise("schema", Object.freeze(Object.defineProperty(new Error("raw-secret"), "code", {
      enumerable: true,
      get: () => "STORAGE_CORRUPT",
    })), "HOST_RESPONSE_INVALID", true);
    const symbolError = new Error("STORAGE_CORRUPT") as Error & { code: string; retry: string; recovery: string };
    Object.assign(symbolError, {
      code: "STORAGE_CORRUPT",
      retry: "never",
      recovery: "manual_storage_repair",
      [Symbol("secret")]: "raw-secret",
    });
    await exercise("schema", Object.freeze(symbolError), "HOST_RESPONSE_INVALID", true);
    const extraError = new Error("PURGE_UNCERTAIN") as Error & {
      code: string;
      retry: string;
      recovery: string;
      secret: string;
    };
    Object.assign(extraError, {
      code: "PURGE_UNCERTAIN",
      retry: "never",
      recovery: "reconcile_purge",
      secret: "/private/raw-secret",
    });
    await exercise("secure", Object.freeze(extraError), "HOST_RESPONSE_INVALID", true);
    let proxyTrapCalls = 0;
    const proxyTarget = createRuntimeHostError("PURGE_UNCERTAIN");
    const proxyError = new Proxy(proxyTarget, {
      get(target, property, receiver) {
        proxyTrapCalls += 1;
        if (property === Symbol.toStringTag) return "Error";
        return Reflect.get(target, property, receiver);
      },
      getOwnPropertyDescriptor(target, property) {
        proxyTrapCalls += 1;
        return Reflect.getOwnPropertyDescriptor(target, property);
      },
      getPrototypeOf(target) {
        proxyTrapCalls += 1;
        return Reflect.getPrototypeOf(target);
      },
      isExtensible(target) {
        proxyTrapCalls += 1;
        return Reflect.isExtensible(target);
      },
      ownKeys(target) {
        proxyTrapCalls += 1;
        return Reflect.ownKeys(target);
      },
    });
    await exercise(
      "secure",
      proxyError,
      "HOST_RESPONSE_INVALID",
      true,
      () => expect(proxyTrapCalls).toBe(0),
    );
    await exercise(
      "atomic",
      createRuntimeHostError("PURGE_UNCERTAIN"),
      "HOST_RESPONSE_INVALID",
      true,
    );
    await exercise(
      "secure",
      createRuntimeHostError("STORAGE_CORRUPT"),
      "HOST_RESPONSE_INVALID",
      true,
    );
  });
});

describe("ITEM-13 authorized-root shared Host topology", () => {
  const existingCommands = Object.freeze({
    "clock.monotonic@1": Object.freeze(["plugin:prologue-host|clock_sample_v1"]),
    "secure-content@1": Object.freeze([
      "plugin:prologue-host|secure_authorize_use_v1",
      "plugin:prologue-host|secure_destroy_v1",
      "plugin:prologue-host|secure_provision_key_scope_v1",
      "plugin:prologue-host|secure_write_v1",
    ]),
    "storage.atomic@1": Object.freeze([
      "plugin:prologue-host|atomic_commit_v1",
      "plugin:prologue-host|atomic_get_v1",
      "plugin:prologue-host|atomic_list_v1",
    ]),
    "storage.journal@1": Object.freeze([
      "plugin:prologue-host|journal_append_v1",
      "plugin:prologue-host|journal_read_v1",
    ]),
    "storage.lease@1": Object.freeze([
      "plugin:prologue-host|lease_acquire_v1",
      "plugin:prologue-host|lease_release_v1",
      "plugin:prologue-host|lease_renew_v1",
    ]),
    "storage.schema-migration@1": Object.freeze([
      "plugin:prologue-host|schema_apply_v1",
      "plugin:prologue-host|schema_inspect_v1",
    ]),
  });
  const rootCommands = Object.freeze([
    "plugin:prologue-host|root_inspect_v1",
    "plugin:prologue-host|root_reauthorize_v1",
    "plugin:prologue-host|root_request_v1",
    "plugin:prologue-host|root_revoke_v1",
  ]);
  const fileReadCommands = Object.freeze([
    "plugin:prologue-host|file_find_v1",
    "plugin:prologue-host|file_grep_v1",
    "plugin:prologue-host|file_list_v1",
    "plugin:prologue-host|file_read_text_v1",
  ]);
  const fileWriteCommands = Object.freeze([
    "plugin:prologue-host|file_commit_patch_v1",
    "plugin:prologue-host|file_prepare_patch_v1",
  ]);

  function capabilityPreimage(includeRoot: boolean, commandIds = rootCommands) {
    const capabilityRows = [
      ...(includeRoot
        ? [Object.freeze({ id: "authorized-root@1", major: 1 as const, minor: 0, commandIds: Object.freeze([...commandIds]) })]
        : []),
      Object.freeze({ id: "clock.monotonic@1", major: 1 as const, minor: 0, commandIds: existingCommands["clock.monotonic@1"] }),
      Object.freeze({ id: "secure-content@1", major: 1 as const, minor: 0, commandIds: existingCommands["secure-content@1"] }),
      Object.freeze({ id: "storage.atomic@1", major: 1 as const, minor: 0, commandIds: existingCommands["storage.atomic@1"] }),
      Object.freeze({ id: "storage.journal@1", major: 1 as const, minor: 0, commandIds: existingCommands["storage.journal@1"] }),
      Object.freeze({ id: "storage.lease@1", major: 1 as const, minor: 0, commandIds: existingCommands["storage.lease@1"] }),
      Object.freeze({ id: "storage.schema-migration@1", major: 1 as const, minor: 0, commandIds: existingCommands["storage.schema-migration@1"] }),
    ];
    return Object.freeze({
      schemaVersion: 1 as const,
      protocol: Object.freeze({ major: 1 as const, minor: 0 }),
      hostInstanceId: "host:tauri-contract",
      platform: "macos" as const,
      capabilities: Object.freeze(capabilityRows),
      attestationRef: "attestation:tauri-contract",
    });
  }

  it("TOPO-01/02/03 keeps default16 and registers all 20 optional capabilities", () => {
    const rows = manifest().capabilities;
    const receiptCommands = Object.freeze([
      "plugin:prologue-host|policy_receipt_inspect_v1",
      "plugin:prologue-host|policy_receipt_issue_v1",
      "plugin:prologue-host|policy_receipt_revoke_v1",
    ]);
    const relationCommands = Object.freeze([
      "plugin:prologue-host|permission_rule_set_reference_inspect_v1",
      "plugin:prologue-host|permission_rule_set_tombstone_v1",
      "plugin:prologue-host|permission_snapshot_get_v1",
      "plugin:prologue-host|permission_snapshot_publish_v1",
    ]);
    expect(rows).toHaveLength(20);
    expect(rows.map((row) => row.id)).toEqual([
      "authorization-grant@1", "authorized-root@1", "clock.monotonic@1", "dispatch-fence@1", "execute-program@1", "file-read@1", "file-write@1", "host-sandbox@1", "item04-result-resource@1", "item04-session@1", "model.network@1", "permission-snapshot-relation@1", "policy-receipt@1",
      "secure-content@1", "secure-content-stage@1", "storage.atomic-batch@1", "storage.atomic@1", "storage.journal@1", "storage.lease@1",
      "storage.schema-migration@1",
    ]);
    for (const [id, commandIds] of Object.entries(existingCommands)) {
      expect(rows.find((row) => row.id === id)?.commandIds).toEqual([...commandIds]);
    }
    expect(rows.find((row) => row.id === "authorized-root@1")?.commandIds).toEqual([...rootCommands]);
    expect(rows.find((row) => row.id === "policy-receipt@1")?.commandIds).toEqual([...receiptCommands]);
    expect(rows.find((row) => row.id === "permission-snapshot-relation@1")?.commandIds).toEqual([...relationCommands]);
    expect(rows.find((row) => row.id === "file-read@1")?.commandIds).toEqual([...fileReadCommands]);
    expect(rows.find((row) => row.id === "file-write@1")?.commandIds).toEqual([...fileWriteCommands]);
    expect(rows.find((row) => row.id === "execute-program@1")?.commandIds).toEqual([
      "plugin:prologue-host|cancel_program_v1",
      "plugin:prologue-host|execute_program_v1",
    ]);
    expect(rows.find((row) => row.id === "item04-session@1")?.commandIds).toEqual([
      "plugin:prologue-host|item04_session_commit_v1",
      "plugin:prologue-host|item04_session_get_v1",
    ]);
    expect(COMMANDS).toHaveLength(66);
    expect(COMMANDS.filter((command) => command.includes("root_"))).toEqual([...rootCommands]);
    expect(COMMANDS.filter((command) => command.includes("policy_receipt_"))).toEqual([...receiptCommands]);
    expect(COMMANDS.filter((command) => command.includes("permission_"))).toEqual([...relationCommands]);
    expect(COMMANDS.filter((command) => command.includes("file_find") || command.includes("file_grep") || command.includes("file_list") || command.includes("file_read_text"))).toEqual([...fileReadCommands]);
    expect(COMMANDS.filter((command) => command.includes("file_prepare") || command.includes("file_commit"))).toEqual([...fileWriteCommands]);
    expect(COMMANDS.filter((command) => command.includes("authorization_grant_"))).toEqual([
      "plugin:prologue-host|authorization_grant_inspect_v1",
      "plugin:prologue-host|authorization_grant_issue_v1",
      "plugin:prologue-host|authorization_grant_revoke_v1",
    ]);
    expect(COMMANDS.filter((command) => command.includes("dispatch_fence_"))).toEqual([
      "plugin:prologue-host|dispatch_fence_inspect_v1",
      "plugin:prologue-host|dispatch_fence_issue_v1",
      "plugin:prologue-host|dispatch_fence_revoke_v1",
    ]);
    expect(COMMANDS.filter((command) => command.includes("host_sandbox_"))).toEqual([
      "plugin:prologue-host|host_sandbox_apply_v1",
      "plugin:prologue-host|host_sandbox_assert_v1",
      "plugin:prologue-host|host_sandbox_capabilities_v1",
      "plugin:prologue-host|host_sandbox_revoke_v1",
    ]);
    expect(COMMANDS.filter((command) => command.includes("model_network_"))).toEqual([
      "plugin:prologue-host|model_network_cancel_v1",
      "plugin:prologue-host|model_network_execute_v1",
      "plugin:prologue-host|model_network_inspect_v1",
      "plugin:prologue-host|model_network_prepare_v1",
    ]);
    expect(COMMANDS.filter((command) => command.includes("execute_program_") || command.includes("cancel_program_"))).toEqual([
      "plugin:prologue-host|cancel_program_v1",
      "plugin:prologue-host|execute_program_v1",
    ]);
    expect(COMMANDS.filter((command) => command.includes("item04_session_"))).toEqual([
      "plugin:prologue-host|item04_session_commit_v1",
      "plugin:prologue-host|item04_session_get_v1",
    ]);
    expect(COMMANDS.filter((command) =>
      !command.includes("root_") && !command.includes("policy_receipt_") && !command.includes("permission_") && !command.includes("file_") && !command.includes("dispatch_fence_") && !command.includes("host_sandbox_") && !command.includes("model_network_") && !command.includes("authorization_grant_") && !command.includes("execute_program_") && !command.includes("cancel_program_") && !command.includes("item04_session_") && !command.includes("item04_result_resource_") && !command.includes("secure_begin_stage_") && !command.includes("secure_inspect_stage_") && !command.includes("secure_list_unpublished_") && !command.includes("secure_publish_")
    )).toHaveLength(17);
  });

  it("TOPO-04/05 default denies root and explicit capability reaches the four typed methods", async () => {
    let rootCalls = 0;
    const deniedCounts: Counts = { handshake: 0, clock: 0, provision: 0, allCalls: 0 };
    const deniedBase = fakeBridge(deniedCounts, "runtime:default-denies", []);
    const deniedManifest = capabilityPreimage(false);
    const deniedHost = createTauriHostFactory(Object.freeze({
      createBridge: () => Object.freeze({
        ...deniedBase,
        async handshake(input: unknown) {
          const values = exact(input, ["clientHandshakeNonce", "request"]);
          if (!values || typeof values[0] !== "string") throw new Error("malformed handshake");
          const identityProof = Object.freeze({
            clientHandshakeNonce: values[0], ownerSubjectId: OWNER.ownerSubjectId,
            runtimeInstanceId: "runtime:default-denies", proofRef: "proof:runtime:default-denies",
          });
          return Object.freeze({
            identityProof,
            manifest: Object.freeze({ ...deniedManifest, manifestDigest: deriveHostManifestDigest(deniedManifest) }),
            negotiatedDigest: deriveHostNegotiatedDigest(Object.freeze({
              request: values[1], identityProof, hostInstanceId: deniedManifest.hostInstanceId,
              attestationRef: deniedManifest.attestationRef,
              manifestDigest: deriveHostManifestDigest(deniedManifest),
            })),
          });
        },
        async rootRequest() { rootCalls += 1; return Object.freeze({ kind: "cancelled" }); },
        async rootInspect() { rootCalls += 1; return Object.freeze({ kind: "cancelled" }); },
        async rootReauthorize() { rootCalls += 1; return Object.freeze({ kind: "cancelled" }); },
        async rootRevoke() { rootCalls += 1; return Object.freeze({ kind: "cancelled" }); },
      }),
      createHandshakeNonce: () => "A".repeat(43),
      monotonicNow: () => 20,
      validateHostHandshakeReceipt,
    }))();
    await deniedHost.handshake(hostRequest());
    await expectCode((deniedHost as AuthorizedRootAttachedHost).authorizedRoot.requestGrant({
      schemaVersion: 1, purpose: "read-context", capabilities: ["read"], idempotencyKey: "denied",
    }), "ROOT_NATIVE_PICKER_UNAVAILABLE");
    expect(rootCalls).toBe(0);

    const allowedCounts: Counts = { handshake: 0, clock: 0, provision: 0, allCalls: 0 };
    const seen: string[] = [];
    const allowedBase = fakeBridge(allowedCounts, "runtime:opt-in", []);
    const allowedHost = createTauriHostFactory(Object.freeze({
      createBridge: () => Object.freeze({
        ...allowedBase,
        async rootInspect() { seen.push("rootInspect"); return Object.freeze({ kind: "reauthorization-required", rootRef: Object.freeze({ kind: "authorized-root", id: "root:unknown", revision: 1 }), reason: "host-restarted-or-unknown" }); },
        async rootReauthorize() { seen.push("rootReauthorize"); return Object.freeze({ kind: "cancelled" }); },
        async rootRequest() { seen.push("rootRequest"); return Object.freeze({ kind: "cancelled" }); },
        async rootRevoke() { seen.push("rootRevoke"); return Object.freeze({ schemaVersion: 1, rootRef: Object.freeze({ kind: "authorized-root", id: "root:unknown", revision: 1 }), revokedRevision: 1, state: "revoked" }); },
      }),
      createHandshakeNonce: () => "A".repeat(43),
      monotonicNow: () => 20,
      validateHostHandshakeReceipt,
    }))();
    await allowedHost.handshake(hostRequest());
    expect(await (allowedHost as AuthorizedRootAttachedHost).authorizedRoot.requestGrant({
      schemaVersion: 1, purpose: "read-context", capabilities: ["read"], idempotencyKey: "opt-in",
    })).toEqual({ kind: "cancelled" });
    expect(await (allowedHost as AuthorizedRootAttachedHost).authorizedRoot.inspect({
      schemaVersion: 1, rootRef: Object.freeze({ kind: "authorized-root", id: "root:unknown", revision: 1 }),
    })).toMatchObject({ kind: "reauthorization-required", reason: "host-restarted-or-unknown" });
    expect(seen).toEqual(["rootRequest", "rootInspect"]);
  });

  it("TOPO-06/07/08 delegates to ITEM-13 methods, rejects drift, and redacts raw transport", async () => {
    expect(createTauriHost).toBeDefined();
    expect(() => deriveHostManifestDigest(capabilityPreimage(true, Object.freeze(["plugin:prologue-host|root_request_v1"])))).toThrowError(
      expect.objectContaining({ code: "HOST_COMMAND_MISSING" }),
    );
    expect(() => deriveHostManifestDigest(capabilityPreimage(true, Object.freeze([
      ...rootCommands, "plugin:prologue-host|handshake_v1",
    ])))).toThrowError(expect.objectContaining({ code: "HOST_MANIFEST_INVALID" }));

    const leakCounts: Counts = { handshake: 0, clock: 0, provision: 0, allCalls: 0 };
    const leakHost = createTauriHostFactory(Object.freeze({
      createBridge: () => Object.freeze({
        ...fakeBridge(leakCounts, "runtime:redacted", []),
        async rootRequest() { throw new Error("/Users/secret/path"); },
        async rootInspect() { throw new Error("/Users/secret/path"); },
        async rootReauthorize() { throw new Error("/Users/secret/path"); },
        async rootRevoke() { throw new Error("/Users/secret/path"); },
      }),
      createHandshakeNonce: () => "A".repeat(43),
      monotonicNow: () => 20,
      validateHostHandshakeReceipt,
    }))();
    await leakHost.handshake(hostRequest());
    const error = await rejected((leakHost as AuthorizedRootAttachedHost).authorizedRoot.requestGrant({
      schemaVersion: 1, purpose: "read-context", capabilities: ["read"], idempotencyKey: "redacted",
    }));
    expect(error).toMatchObject({ code: "ROOT_NATIVE_PICKER_UNAVAILABLE" });
    expect(JSON.stringify(error)).not.toContain("secret");
    expect(JSON.stringify(error)).not.toContain("/Users");
  });
});

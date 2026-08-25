/// <reference lib="dom" />

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { composeTauriItem04ResultResourceStore } from "../../src/composition/item04-result-resource-store.js";
import type { OwnerScope } from "../../src/host/contract.js";
import {
  createRuntimeHostHandshakeRequest,
  deriveHostManifestDigest,
  deriveHostNegotiatedDigest,
  validateHostHandshakeReceipt,
} from "../../src/host/manifest.js";
import { createTauriHostFactory } from "../../src/host/tauri/adapter.js";
import type { TauriBridge } from "../../src/host/tauri/bridge.js";
import {
  createTauriItem04ResultResourceStorePort,
  type Item04ResultResourceStoreSource,
} from "../../src/host/tauri/item04-result-resource.js";
import type { RuntimeHostError } from "../../src/host/errors.js";
import {
  computeResultResourceManifestDigest,
  type ResultResourceRetentionControlV1,
  type ResultResourcePublishedManifestV1,
} from "../../src/session/core/domain/result-resource.js";
import { createResultResourceApplicationService } from "../../src/session/core/application/result-resource-service.js";

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: string;
  owner: OwnerScope;
  capability: Readonly<{ id: string; major: 1; minor: number; commandIds: readonly string[] }>;
  capabilitiesReceipt: Readonly<{ schemaVersion: 1; maxResourceBytes: number; maxOpenStages: number }>;
  readReceipt: Readonly<{ chunkIndex: number; absoluteOffset: number; bytesBase64: string; chunkDigest: `sha256:${string}`; chunkIndexRootDigest: `sha256:${string}` }>;
}>;

const FIXTURE = JSON.parse(readFileSync(new URL("../fixtures/item-04/item04-result-resource-store-v1.json", import.meta.url), "utf8")) as Fixture;
const DIGEST_A = `sha256:${"a".repeat(64)}` as const;
const DIGEST_B = `sha256:${"b".repeat(64)}` as const;

function productionManifest() {
  const preimage = Object.freeze({
    schemaVersion: 1 as const,
    protocol: Object.freeze({ major: 1 as const, minor: 0 }),
    hostInstanceId: "host:item04-production",
    platform: "macos" as const,
    capabilities: Object.freeze([Object.freeze({ ...FIXTURE.capability, commandIds: Object.freeze([...FIXTURE.capability.commandIds]) })]),
    attestationRef: "attestation:item04-production",
  });
  return Object.freeze({ ...preimage, manifestDigest: deriveHostManifestDigest(preimage) });
}

function hostBridge(capabilityCalls: unknown[]): TauriBridge {
  const manifest = productionManifest();
  return Object.freeze({
    async handshake(input: unknown) {
      const request = Object.getOwnPropertyDescriptor(input, "request")?.value;
      const nonce = Object.getOwnPropertyDescriptor(input, "clientHandshakeNonce")?.value;
      const identityProof = Object.freeze({
        clientHandshakeNonce: nonce,
        ownerSubjectId: FIXTURE.owner.ownerSubjectId,
        runtimeInstanceId: "runtime:item04-production",
        proofRef: "proof:item04-production",
      });
      return Object.freeze({
        identityProof,
        manifest,
        negotiatedDigest: deriveHostNegotiatedDigest(Object.freeze({
          request,
          identityProof,
          hostInstanceId: manifest.hostInstanceId,
          attestationRef: manifest.attestationRef,
          manifestDigest: manifest.manifestDigest,
        })),
      });
    },
    async clockSample() {
      return Object.freeze({ wallTimeMs: 10, monotonicMs: 10, clockFingerprint: "clock:item04-production" });
    },
    async item04ResultResourceCapabilities(input: unknown) {
      capabilityCalls.push(input);
      return FIXTURE.capabilitiesReceipt;
    },
  }) as unknown as TauriBridge;
}

function publishedManifest(): ResultResourcePublishedManifestV1 {
  return publishedManifestFor("resource-one", 10);
}

function publishedManifestFor(resourceId: string, createdAtMs: number): ResultResourcePublishedManifestV1 {
  const body: Omit<ResultResourcePublishedManifestV1, "manifestDigest"> = Object.freeze({
    schemaVersion: 1,
    ref: Object.freeze({ kind: "result-resource", id: resourceId, revision: 1 }),
    sessionRef: Object.freeze({ kind: "session", id: "session-one", revision: 1 }),
    kind: "binary",
    mediaType: "application/octet-stream",
    byteLength: 3,
    contentDigest: DIGEST_A,
    chunkSize: 262_144,
    chunkCount: 1,
    chunkIndexRootDigest: DIGEST_B,
    lineage: Object.freeze([]),
    retention: Object.freeze({ kind: "session" }),
    createdAtMs,
    updatedAtMs: createdAtMs,
    sessionFenceDigest: DIGEST_A,
  });
  return Object.freeze({ ...body, manifestDigest: computeResultResourceManifestDigest(body) });
}

function availableControl(manifest: ResultResourcePublishedManifestV1): ResultResourceRetentionControlV1 {
  return Object.freeze({
    schemaVersion: 1,
    ref: manifest.ref,
    sessionRef: manifest.sessionRef,
    manifestDigest: manifest.manifestDigest,
    retentionRevision: 1,
    retention: Object.freeze({ kind: "session" }),
    updatedAtMs: manifest.updatedAtMs,
    state: "available",
  });
}

function hostCursor(snapshotWallTimeMs: number, watermark: number, anchor: number): string {
  const bytes = new Uint8Array(57);
  const view = new DataView(bytes.buffer);
  bytes[0] = 1;
  view.setBigUint64(1, BigInt(snapshotWallTimeMs), false);
  view.setBigUint64(9, BigInt(watermark), false);
  view.setBigUint64(17, BigInt(anchor), false);
  for (let index = 25; index < bytes.byteLength; index += 1) bytes[index] = (index * 17) & 0xff;
  return Buffer.from(bytes).toString("base64url");
}

describe("ITEM-04 production ResultResource Store composition", () => {
  it("composes only the private source attached by a ready Tauri host", async () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-024");
    const capabilityCalls: unknown[] = [];
    const host = createTauriHostFactory(Object.freeze({
      createBridge: () => hostBridge(capabilityCalls),
      createHandshakeNonce: () => "A".repeat(43),
      monotonicNow: () => 10,
      validateHostHandshakeReceipt,
    }))();
    const request = createRuntimeHostHandshakeRequest(Object.freeze({
      app: Object.freeze({ appId: FIXTURE.owner.appId, appVersion: "1.0.0", dataCompatibilityVersion: 1 }),
      requiredCapabilities: Object.freeze([Object.freeze({ id: FIXTURE.capability.id, minMajor: 1, minMinor: 0, required: true })]),
      optionalCapabilities: Object.freeze([]),
    }));
    await host.handshake(request);
    expect(Object.keys(host)).not.toContain("resultResourceStore");
    const store = composeTauriItem04ResultResourceStore(host);
    await expect(store.capabilities()).resolves.toEqual(FIXTURE.capabilitiesReceipt);
    expect(capabilityCalls).toEqual([Object.freeze({ owner: FIXTURE.owner })]);

    expect(() => composeTauriItem04ResultResourceStore(Object.freeze({}) as never)).toThrow("RUNTIME_OPTIONS_INVALID");
    const revoked = Proxy.revocable(host, {});
    revoked.revoke();
    expect(() => composeTauriItem04ResultResourceStore(revoked.proxy)).toThrow("RUNTIME_OPTIONS_INVALID");
  });

  it("keeps verified reads lazy and closes abort, return and malformed responses", async () => {
    const readInputs: unknown[] = [];
    let quarantines = 0;
    let malformed = false;
    const unavailable = async (): Promise<unknown> => Object.freeze({});
    const bridge = Object.freeze({
      item04ResultResourceCapabilities: unavailable,
      item04ResultResourceInspectWrite: unavailable,
      item04ResultResourceBeginStage: unavailable,
      item04ResultResourceAppendChunk: unavailable,
      item04ResultResourceFinalizeIndex: unavailable,
      item04ResultResourcePublish: unavailable,
      item04ResultResourceGetPublished: unavailable,
      item04ResultResourceGetControl: unavailable,
      item04ResultResourceListPublished: unavailable,
      async item04ResultResourceReadChunk(input: unknown) {
        readInputs.push(input);
        return malformed ? Object.freeze({ secret: true }) : FIXTURE.readReceipt;
      },
    });
    const source: Item04ResultResourceStoreSource = Object.freeze({
      getOwner: () => FIXTURE.owner,
      getBridge: () => bridge,
      requireCommand: () => undefined,
      quarantine(error: RuntimeHostError): never {
        quarantines += 1;
        throw error;
      },
    });
    const store = createTauriItem04ResultResourceStorePort(source);
    const manifest = publishedManifest();
    const iterator = store.openVerifiedRead(Object.freeze({ manifest, offset: 0, length: 3 }));
    expect(readInputs).toHaveLength(0);
    await expect(iterator.next()).resolves.toMatchObject({ done: false, value: { absoluteOffset: 0, bytes: Uint8Array.from([1, 2, 3]) } });
    expect(readInputs).toHaveLength(1);
    await iterator.return?.();
    await expect(iterator.next()).resolves.toEqual({ done: true, value: undefined });
    expect(readInputs).toHaveLength(1);

    const controller = new AbortController();
    const aborted = store.openVerifiedRead(Object.freeze({ manifest, offset: 0, length: 3, signal: controller.signal }));
    controller.abort();
    await expect(aborted.next()).resolves.toEqual({ done: true, value: undefined });
    expect(readInputs).toHaveLength(1);

    malformed = true;
    const invalid = store.openVerifiedRead(Object.freeze({ manifest, offset: 0, length: 3 }));
    await expect(invalid.next()).rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });
    expect(quarantines).toBe(1);
  });

  it("rejects every malformed Store input before invoking the Tauri bridge", async () => {
    const invokes: string[] = [];
    const rejected = async (name: string): Promise<unknown> => {
      invokes.push(name);
      return Object.freeze({});
    };
    const bridge = Object.freeze({
      item04ResultResourceCapabilities: () => rejected("capabilities"),
      item04ResultResourceInspectWrite: () => rejected("inspect"),
      item04ResultResourceBeginStage: () => rejected("begin"),
      item04ResultResourceAppendChunk: () => rejected("append"),
      item04ResultResourceFinalizeIndex: () => rejected("finalize"),
      item04ResultResourcePublish: () => rejected("publish"),
      item04ResultResourceGetPublished: () => rejected("get"),
      item04ResultResourceGetControl: () => rejected("control"),
      item04ResultResourceListPublished: () => rejected("list"),
      item04ResultResourceReadChunk: () => rejected("read"),
    });
    const source: Item04ResultResourceStoreSource = Object.freeze({
      getOwner: () => FIXTURE.owner,
      getBridge: () => bridge,
      requireCommand: () => undefined,
      quarantine(error: RuntimeHostError): never { throw error; },
    });
    const store = createTauriItem04ResultResourceStorePort(source);
    const manifest = publishedManifest();
    const {manifestDigest: _manifestDigest, ...unpublished} = manifest;
    await expect(store.inspectWrite(Object.freeze({idempotencyKey: 1, commandFingerprint: DIGEST_A}) as never)).rejects.toThrow("RESOURCE_INVALID");
    await expect(store.beginStage(Object.freeze({idempotencyKey: "command-one", commandFingerprint: DIGEST_A, resourceId: "resource-one", sessionRef: manifest.sessionRef, expectedHeadRevision: 0, maxBytes: 3, clockReading: Object.freeze({wallTimeMs: 1, monotonicMs: 1, clockFingerprint: "clock:test"}), sessionFenceDigest: DIGEST_A, attemptFenceDigest: 1}) as never)).rejects.toThrow("RESOURCE_INVALID");
    await expect(store.appendChunk(Object.freeze({stageRef: "stage-one", commandFingerprint: DIGEST_A, chunkIndex: 0, expectedDurableBytes: "0", bytes: Uint8Array.of(1)}) as never)).rejects.toThrow("RESOURCE_INVALID");
    await expect(store.finalizeIndex(Object.freeze({stageRef: "stage-one", commandFingerprint: DIGEST_A, chunkCount: "1", byteLength: 1}) as never)).rejects.toThrow("RESOURCE_INVALID");
    await expect(store.publish(Object.freeze({stageRef: "stage-one", idempotencyKey: "command-one", commandFingerprint: DIGEST_A, expectedHeadRevision: 0, expectedByteLength: "3", expectedContentDigest: DIGEST_A, manifest: unpublished}) as never)).rejects.toThrow("RESOURCE_INVALID");
    await expect(store.getPublished(Object.freeze({...manifest.ref, revision: "1"}) as never)).rejects.toThrow("RESOURCE_INVALID");
    await expect(store.getControl(Object.freeze({...manifest.ref, id: "unsafe/id"}) as never)).rejects.toThrow("RESOURCE_INVALID");
    await expect(store.listPublished(Object.freeze({sessionRef: manifest.sessionRef, kinds: ["binary", "binary"], limit: 1, snapshotWallTimeMs: 1}) as never)).rejects.toThrow("RESOURCE_INVALID");
    await expect(store.listPublished(Object.freeze({sessionRef: manifest.sessionRef, limit: 1, cursor: "not-canonical", snapshotWallTimeMs: 1}) as never)).rejects.toThrow("RESOURCE_INVALID");
    expect(() => store.openVerifiedRead(Object.freeze({manifest, offset: 0, length: "1"}) as never)).toThrow("RESOURCE_INVALID");
    for (const signal of [1, null]) {
      expect(() => store.openVerifiedRead(Object.freeze({manifest, offset: 0, length: 1, signal}) as never)).toThrow("RESOURCE_INVALID");
    }
    let throwingAccessorReads = 0;
    const throwingAccessor = Object.defineProperty({}, "aborted", {
      get() { throwingAccessorReads += 1; throw new Error("unsafe accessor"); },
    });
    expect(() => store.openVerifiedRead(Object.freeze({manifest, offset: 0, length: 1, signal: throwingAccessor}) as never)).toThrow("RESOURCE_INVALID");
    expect(throwingAccessorReads).toBe(1);
    let proxyReads = 0;
    const throwingProxy = new Proxy({}, {
      get() { proxyReads += 1; throw new Error("unsafe proxy"); },
    });
    expect(() => store.openVerifiedRead(Object.freeze({manifest, offset: 0, length: 1, signal: throwingProxy}) as never)).toThrow("RESOURCE_INVALID");
    expect(proxyReads).toBe(1);
    let changingReads = 0;
    const changingSignal = Object.defineProperty({}, "aborted", {
      get() {
        changingReads += 1;
        if (changingReads === 1) return false;
        throw new Error("unsafe later read");
      },
    });
    const invalidOnNext = store.openVerifiedRead(Object.freeze({manifest, offset: 0, length: 1, signal: changingSignal}) as never);
    expect(changingReads).toBe(1);
    await expect(invalidOnNext.next()).rejects.toThrow("RESOURCE_INVALID");
    expect(changingReads).toBe(2);
    expect(invokes).toEqual([]);
  });

  it("passes a real Host-issued page cursor through Store and Application while Clock advances", async () => {
    const manifests = [
      publishedManifestFor("resource-a", 10),
      publishedManifestFor("resource-b", 11),
      publishedManifestFor("resource-c", 12),
    ];
    const listInputs: unknown[] = [];
    const issuedCursors: string[] = [];
    const unavailable = async (): Promise<unknown> => Object.freeze({});
    const bridge = Object.freeze({
      item04ResultResourceCapabilities: unavailable,
      item04ResultResourceInspectWrite: unavailable,
      item04ResultResourceBeginStage: unavailable,
      item04ResultResourceAppendChunk: unavailable,
      item04ResultResourceFinalizeIndex: unavailable,
      item04ResultResourcePublish: unavailable,
      item04ResultResourceGetPublished: unavailable,
      async item04ResultResourceGetControl(input: unknown) {
        const ref = Object.getOwnPropertyDescriptor(input, "ref")?.value as ResultResourcePublishedManifestV1["ref"];
        const manifest = manifests.find((item) => item.ref.id === ref.id);
        return manifest ? availableControl(manifest) : null;
      },
      async item04ResultResourceListPublished(input: unknown) {
        listInputs.push(input);
        const cursor = Object.getOwnPropertyDescriptor(input, "cursor")?.value;
        const snapshot = Object.getOwnPropertyDescriptor(input, "snapshotWallTimeMs")?.value;
        if (cursor === undefined) {
          const issued = hostCursor(snapshot as number, 3, 2);
          issuedCursors.push(issued);
          return Object.freeze({ manifests: Object.freeze(manifests.slice(0, 2)), nextCursor: issued });
        }
        expect(cursor).toBe(issuedCursors[0]);
        return Object.freeze({ manifests: Object.freeze([manifests[2]]) });
      },
      item04ResultResourceReadChunk: unavailable,
    });
    const source: Item04ResultResourceStoreSource = Object.freeze({
      getOwner: () => FIXTURE.owner,
      getBridge: () => bridge,
      requireCommand: () => undefined,
      quarantine(error: RuntimeHostError): never { throw error; },
    });
    const store = createTauriItem04ResultResourceStorePort(source);
    const clockTimes = [10, 20];
    const api = createResultResourceApplicationService(Object.freeze({
      store,
      sessionBindings: Object.freeze({
        async bindForResource(input: Readonly<{ sessionRef: ResultResourcePublishedManifestV1["sessionRef"] }>) {
          return Object.freeze({ sessionRef: input.sessionRef, stateAtFence: "active" as const, resourceFenceDigest: DIGEST_A });
        },
      }),
      attemptBindings: Object.freeze({ async bindDispatchedAttempt(): Promise<never> { throw new Error("unused"); } }),
      clock: Object.freeze({
        sampleClock() {
          const wallTimeMs = clockTimes.shift();
          if (wallTimeMs === undefined) throw new Error("unexpected clock read");
          return Object.freeze({ wallTimeMs, monotonicMs: wallTimeMs, clockFingerprint: `clock:${wallTimeMs}` });
        },
      }),
      ownerScope: FIXTURE.owner,
    }));
    const sessionRef = Object.freeze({ kind: "session" as const, id: "session-one", revision: 1 });
    const first = await api.list(Object.freeze({ sessionRef, limit: 2 }));
    expect(first.items.map((item) => item.ref.id)).toEqual(["resource-a", "resource-b"]);
    expect(first.nextCursor).toBe(issuedCursors[0]);
    const cursor = first.nextCursor;
    if (cursor === undefined) throw new Error("missing production cursor");
    const second = await api.list(Object.freeze({ sessionRef, limit: 2, cursor }));
    expect(second.items.map((item) => item.ref.id)).toEqual(["resource-c"]);
    expect(listInputs.map((input) => Object.getOwnPropertyDescriptor(input, "snapshotWallTimeMs")?.value)).toEqual([10, 10]);
    expect(Object.getOwnPropertyDescriptor(listInputs[1], "cursor")?.value).toBe(issuedCursors[0]);
    expect(clockTimes).toEqual([]);
  });
});

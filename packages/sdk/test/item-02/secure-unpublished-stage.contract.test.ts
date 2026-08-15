import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { createRuntimeHostError } from "../../src/kernel/runtime-error.js";
import {
  createMemoryHost,
  type CreateMemoryHostOptions,
  type MemoryHostCapabilityId,
} from "../../src/testing/memory-host.js";

const CAPABILITY_IDS = Object.freeze([
  "clock.monotonic@1",
  "secure-content@1",
  "storage.atomic@1",
  "storage.journal@1",
  "storage.lease@1",
  "storage.schema-migration@1",
] as const satisfies readonly MemoryHostCapabilityId[]);
const FIXTURE_URL = new URL("../fixtures/item-02/secure-unpublished-stage-v1.json", import.meta.url);
const REQUEST_DIGEST = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const;
const TEXT = new TextEncoder();

function hostOptions(): CreateMemoryHostOptions {
  return Object.freeze({
    schemaVersion: 1 as const,
    seed: "sha256:1111111111111111111111111111111111111111111111111111111111111111",
    ownerSubjectId: "owner:a",
    platform: "linux",
    capabilities: CAPABILITY_IDS,
    secureContentMode: "opaque_test_vault",
    clock: Object.freeze({
      now() {
        return Object.freeze({
          wallTimeMs: 10_000,
          monotonicMs: 5_000,
          clockFingerprint: "stage-clock",
        });
      },
    }),
  });
}

function request() {
  return Object.freeze({
    clientProtocol: Object.freeze({
      min: Object.freeze({ major: 1, minor: 0 }),
      max: Object.freeze({ major: 1, minor: 0 }),
    }),
    app: Object.freeze({
      appId: "com.prologue.stage",
      appVersion: "0.0.1",
      dataCompatibilityVersion: 1,
    }),
    requiredCapabilities: CAPABILITY_IDS.map((id) => Object.freeze({
      id,
      minMajor: 1,
      minMinor: 0,
      required: true as const,
    })),
    optionalCapabilities: Object.freeze([]),
  });
}

async function readyHost() {
  const host = createMemoryHost(hostOptions());
  await host.handshake(request());
  return host;
}

function ownerA() {
  return Object.freeze({ appId: "com.prologue.stage", ownerSubjectId: "owner:a" });
}

function ownerB() {
  return Object.freeze({ appId: "com.prologue.stage", ownerSubjectId: "owner:b" });
}

function secret(text: string) {
  return Object.freeze({ plaintext: TEXT.encode(text) });
}

async function expectCode(promise: Promise<unknown>, code: string): Promise<void> {
  await expect(promise).rejects.toMatchObject({ code, message: code });
}

describe("WO-ITEM-02-015 unpublished stage", () => {
  it("keeps write immediately active and stages unpublished until publish", async () => {
    const host = await readyHost();
    const owner = ownerA();
    const written = await host.secureContent.write({
      owner,
      aad: "provider:credential",
      secret: secret("write-body"),
      idempotencyKey: "write-1",
    });
    expect(written.ref.revision).toBe(1);
    await expect(host.secureContent.inspectStage({ owner, ref: written.ref })).resolves.toMatchObject({
      schemaVersion: 1,
      state: "active",
      ref: written.ref,
    });
    await expect(host.secureContent.authorizeUse({
      owner,
      ref: written.ref,
      purpose: "provider_auth",
      requestDigest: REQUEST_DIGEST,
    })).resolves.toMatchObject({ expiresAtMs: 70_000 });

    const staged = await host.secureContent.beginStage({
      owner,
      aad: "app-data:body",
      secret: secret("stage-body"),
      idempotencyKey: "stage-1",
    });
    expect(staged.ref.revision).toBe(1);
    expect(staged.ref.id).not.toBe(written.ref.id);
    await expect(host.secureContent.inspectStage({ owner, ref: staged.ref })).resolves.toMatchObject({
      state: "unpublished",
      ref: staged.ref,
    });
    await expectCode(host.secureContent.authorizeUse({
      owner,
      ref: staged.ref,
      purpose: "resource_decrypt",
      requestDigest: REQUEST_DIGEST,
    }), "KEY_NOT_FOUND");

    const published = await host.secureContent.publish({
      owner,
      ref: staged.ref,
      expectedRevision: 1,
      idempotencyKey: "publish-1",
    });
    expect(published.ref).toEqual(staged.ref);
    await expect(host.secureContent.inspectStage({ owner, ref: staged.ref })).resolves.toMatchObject({
      state: "active",
    });
    await expect(host.secureContent.authorizeUse({
      owner,
      ref: staged.ref,
      purpose: "resource_decrypt",
      requestDigest: REQUEST_DIGEST,
    })).resolves.toMatchObject({ expiresAtMs: 70_000 });
  });

  it("replays stage/publish, lists orphans, and destroys unpublished", async () => {
    const host = await readyHost();
    const owner = ownerA();
    const first = await host.secureContent.beginStage({
      owner,
      aad: "app-data:body",
      secret: secret("same"),
      idempotencyKey: "stage-replay",
    });
    const replay = await host.secureContent.beginStage({
      owner,
      aad: "app-data:body",
      secret: secret("same"),
      idempotencyKey: "stage-replay",
    });
    expect(replay).toEqual(first);
    await expectCode(host.secureContent.beginStage({
      owner,
      aad: "app-data:body",
      secret: secret("changed"),
      idempotencyKey: "stage-replay",
    }), "IDEMPOTENCY_CONFLICT");

    const listed = await host.secureContent.listUnpublished({ owner, limit: 10 });
    expect(listed.schemaVersion).toBe(1);
    expect(listed.refs.map((ref) => ref.id)).toEqual([first.ref.id]);

    const destroyed = await host.secureContent.destroy({
      owner,
      ref: first.ref,
      expectedRevision: 1,
      idempotencyKey: "destroy-stage",
    });
    expect(destroyed.keyDestroyed).toBe(true);
    await expect(host.secureContent.inspectStage({ owner, ref: first.ref })).resolves.toMatchObject({
      state: "destroyed",
    });
    await expect(host.secureContent.listUnpublished({ owner, limit: 10 })).resolves.toEqual({
      schemaVersion: 1,
      refs: [],
    });
  });

  it("hides cross-owner inspect and rejects publish of write refs", async () => {
    const host = await readyHost();
    const staged = await host.secureContent.beginStage({
      owner: ownerA(),
      aad: "app-data:body",
      secret: secret("private"),
      idempotencyKey: "stage-cross",
    });
    await expect(host.secureContent.inspectStage({
      owner: ownerB(),
      ref: staged.ref,
    })).resolves.toMatchObject({ state: "unknown" });

    const written = await host.secureContent.write({
      owner: ownerA(),
      aad: "provider:credential",
      secret: secret("live"),
      idempotencyKey: "write-live",
    });
    await expectCode(host.secureContent.publish({
      owner: ownerA(),
      ref: written.ref,
      expectedRevision: 1,
      idempotencyKey: "publish-write",
    }), "KEY_NOT_FOUND");
  });

  it("rejects illegal list limits before backend mutation", async () => {
    const host = await readyHost();
    await expectCode(host.secureContent.listUnpublished({ owner: ownerA(), limit: 0 }), "RUNTIME_OPTIONS_INVALID");
    await expectCode(host.secureContent.listUnpublished({ owner: ownerA(), limit: 201 }), "RUNTIME_OPTIONS_INVALID");
  });

  it("exposes appended methods only", async () => {
    const host = await readyHost();
    expect(Object.keys(host.secureContent)).toEqual([
      "provisionKeyScope",
      "write",
      "authorizeUse",
      "destroy",
      "beginStage",
      "inspectStage",
      "publish",
      "listUnpublished",
    ]);
  });

  it("fixture identity is closed", () => {
    const raw = JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as {
      schemaVersion: number;
      fixtureId: string;
    };
    expect(raw).toEqual({
      schemaVersion: 1,
      fixtureId: "FX-ITEM-02-016",
      owners: {
        ownerA: { appId: "com.prologue.stage", ownerSubjectId: "owner:a" },
        ownerB: { appId: "com.prologue.stage", ownerSubjectId: "owner:b" },
      },
    });
    expect(createRuntimeHostError("HOST_COMMAND_MISSING").code).toBe("HOST_COMMAND_MISSING");
  });
});

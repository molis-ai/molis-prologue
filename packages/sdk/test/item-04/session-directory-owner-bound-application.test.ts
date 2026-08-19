import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { bindSessionDirectoryArchiveV1 } from "../../src/session/application/session-directory-archive.js";
import { bindSessionDirectoryOwnerBoundApplicationV1 } from "../../src/session/application/session-directory-owner-bound-application.js";
import { bindSessionDirectoryOwnerBoundGetV1 } from "../../src/session/application/session-directory-owner-bound-get.js";
import { compileSessionDirectorySourceEntryV1 } from "../../src/session/application/session-directory-source-entry.js";
import { deriveOwnerNamespaceDigest } from "../../src/kernel/identity.js";
import { bindSessionDirectorySourcePortV1 } from "../../src/session/ports/session-directory-source.js";

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-105";
  contractVersion: 1;
  observation: {
    session: Record<string, unknown>;
    [key: string]: unknown;
  };
  archiveInput: {
    ref: { kind: "session"; id: string; revision: number };
    expectedRevision: number;
    targetState: "archived";
    idempotencyKey: string;
  };
  receipt: Record<string, unknown>;
  cases: readonly { id: string }[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL(
      "../fixtures/item-04/session-directory-owner-bound-application.v1.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL(
    "../../src/session/application/session-directory-owner-bound-application.ts",
    import.meta.url,
  ),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "bind-ok",
  "foreign-owner",
  "bad-identity",
  "bad-source",
  "bad-sessions",
  "extra-key",
  "archive-invalid-target",
]);

const APP_ID = "prologue.test";
const OWNER_SELF = "owner-ac-self";
const OWNER_FOREIGN = "owner-ac-foreign";
const DIGEST_SELF = deriveOwnerNamespaceDigest({
  appId: APP_ID,
  ownerSubjectId: OWNER_SELF,
});
const DIGEST_FOREIGN = deriveOwnerNamespaceDigest({
  appId: APP_ID,
  ownerSubjectId: OWNER_FOREIGN,
});
const LEGAL_REF = Object.freeze({
  kind: "session" as const,
  id: "sess1",
  revision: 2,
});
const MISSING_REF = Object.freeze({
  kind: "session" as const,
  id: "missing",
  revision: 1,
});

function identityFor(
  ownerSubjectId: string,
  namespaceDigest = deriveOwnerNamespaceDigest({
    appId: APP_ID,
    ownerSubjectId,
  }),
) {
  return {
    app: {
      appId: APP_ID,
      appVersion: "1.0.0",
      dataCompatibilityVersion: 1,
    },
    ownerSubjectId,
    runtimeInstanceId: "runtime-ac-012",
    namespaceDigest,
  };
}

function observationWithDigest(digest: string) {
  return {
    ...FIXTURE.observation,
    session: {
      ...FIXTURE.observation.session,
      ownerNamespaceDigest: digest,
    },
  };
}

function bindPort(observation: Record<string, unknown> | null) {
  const port = bindSessionDirectorySourcePortV1({
    schemaVersion: 1,
    get: async (request: { sessionRef: { id: string } }) => {
      if (request.sessionRef.id !== "sess1") return null;
      return observation;
    },
  });
  expect(port.status).toBe("ok");
  if (port.status !== "ok") throw new Error("port");
  return port.value;
}

function bindSessions(receipt: Record<string, unknown> = FIXTURE.receipt) {
  return {
    setArchiveState: async () => ({ ...receipt }),
  };
}

function bindOwnerApplication(
  identity: unknown,
  source: unknown,
  sessions: unknown,
  extra?: Record<string, unknown>,
) {
  return bindSessionDirectoryOwnerBoundApplicationV1({
    schemaVersion: 1,
    runtimeIdentity: identity,
    source,
    sessions,
    ...extra,
  });
}

describe("WO-ITEM-04-012-AC directory owner-bound get+archive factory", () => {
  it("fixture root, 012-AB/Z imports, and forbidden bytes", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "observation",
      "archiveInput",
      "receipt",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-105");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("bindSessionDirectoryOwnerBoundGetV1");
    expect(SOURCE).toContain("bindSessionDirectoryArchiveV1");
    expect(SOURCE).not.toContain("bindSessionDirectoryApplicationV1");
    expect(SOURCE).not.toContain("bindSessionDirectoryGetV1");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("createHash");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toContain("listDirectory");
    expect(SOURCE).not.toContain("compileSessionDirectorySourceEntryV1");
  });

  it("bind-ok exposes 012-AB get and 012-Z archive without rewriting them", async () => {
    const observation = observationWithDigest(DIGEST_SELF);
    const source = bindPort(observation);
    const sessions = bindSessions();
    const identity = identityFor(OWNER_SELF);
    const composed = bindOwnerApplication(identity, source, sessions);
    const getOnly = bindSessionDirectoryOwnerBoundGetV1({
      schemaVersion: 1,
      runtimeIdentity: identity,
      source,
    });
    const archiveOnly = bindSessionDirectoryArchiveV1({
      schemaVersion: 1,
      sessions,
    });
    expect(composed.status).toBe("ok");
    expect(getOnly.status).toBe("ok");
    expect(archiveOnly.status).toBe("ok");
    if (composed.status !== "ok" || getOnly.status !== "ok" || archiveOnly.status !== "ok") {
      return;
    }
    expect(Object.keys(composed.value)).toEqual(["getDirectoryEntry", "setArchiveState"]);
    const hit = await composed.value.getDirectoryEntry({ ref: LEGAL_REF });
    const expected = compileSessionDirectorySourceEntryV1({
      schemaVersion: 1,
      ref: LEGAL_REF,
      observation,
    });
    expect(hit).toEqual(expected);
    expect(hit).toEqual(await getOnly.value.getDirectoryEntry({ ref: LEGAL_REF }));
    expect(await composed.value.setArchiveState({ ...FIXTURE.archiveInput })).toEqual(
      await archiveOnly.value.setArchiveState({ ...FIXTURE.archiveInput }),
    );
  });

  it("foreign-owner is same-shape SESSION_NOT_FOUND after compose", async () => {
    const selfObservation = observationWithDigest(DIGEST_SELF);
    const foreignObservation = observationWithDigest(DIGEST_FOREIGN);
    const selfEntry = compileSessionDirectorySourceEntryV1({
      schemaVersion: 1,
      ref: LEGAL_REF,
      observation: selfObservation,
    });
    const foreignEntry = compileSessionDirectorySourceEntryV1({
      schemaVersion: 1,
      ref: LEGAL_REF,
      observation: foreignObservation,
    });
    expect(selfEntry.status).toBe("ok");
    expect(foreignEntry).toEqual(selfEntry);
    const composed = bindOwnerApplication(
      identityFor(OWNER_SELF),
      bindPort(foreignObservation),
      bindSessions(),
    );
    expect(composed.status).toBe("ok");
    if (composed.status !== "ok") return;
    const foreign = await composed.value.getDirectoryEntry({ ref: LEGAL_REF });
    const miss = await composed.value.getDirectoryEntry({ ref: MISSING_REF });
    expect(foreign).toEqual({ status: "error", code: "SESSION_NOT_FOUND" });
    expect(foreign).toEqual(miss);
    expect(Object.prototype.hasOwnProperty.call(foreign, "value")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(foreign, "observation")).toBe(false);
    expect(Object.isFrozen(foreign)).toBe(true);
  });

  it("bad-identity namespaceDigest mismatch is RUNTIME_OPTIONS_INVALID", () => {
    expect(
      bindOwnerApplication(
        identityFor(OWNER_SELF, DIGEST_FOREIGN),
        bindPort(observationWithDigest(DIGEST_SELF)),
        bindSessions(),
      ),
    ).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
  });

  it("bad-source list extra-key is RUNTIME_OPTIONS_INVALID", () => {
    expect(
      bindOwnerApplication(
        identityFor(OWNER_SELF),
        { get: async () => observationWithDigest(DIGEST_SELF), list: async () => [] },
        bindSessions(),
      ),
    ).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
  });

  it("bad-sessions get extra-key is RUNTIME_OPTIONS_INVALID", () => {
    expect(
      bindOwnerApplication(
        identityFor(OWNER_SELF),
        bindPort(observationWithDigest(DIGEST_SELF)),
        {
          setArchiveState: async () => FIXTURE.receipt,
          get: async () => observationWithDigest(DIGEST_SELF),
        },
      ),
    ).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
  });

  it("extra-key list on root is RUNTIME_OPTIONS_INVALID", () => {
    expect(
      bindOwnerApplication(
        identityFor(OWNER_SELF),
        bindPort(observationWithDigest(DIGEST_SELF)),
        bindSessions(),
        { list: async () => [] },
      ),
    ).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
  });

  it("archive-invalid-target stays SESSION_INVALID after compose", async () => {
    const composed = bindOwnerApplication(
      identityFor(OWNER_SELF),
      bindPort(observationWithDigest(DIGEST_SELF)),
      bindSessions(),
    );
    expect(composed.status).toBe("ok");
    if (composed.status !== "ok") return;
    expect(
      await composed.value.setArchiveState({
        ...FIXTURE.archiveInput,
        targetState: "purging",
      }),
    ).toEqual({ status: "error", code: "SESSION_INVALID" });
  });
});

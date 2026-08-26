import { readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { bindSessionDirectoryGetV1 } from "../../src/session/extensions/directory/application/get.js";
import { bindSessionDirectoryOwnerBoundGetV1 } from "../../src/session/extensions/directory/application/get.js";
import { compileSessionDirectorySourceEntryV1 } from "../../src/session/extensions/directory/application/get.js";
import { deriveOwnerNamespaceDigest } from "../../src/kernel/identity.js";
import { bindSessionDirectorySourcePortV1 } from "../../src/session/extensions/directory/ports/source.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type SessionRef = Readonly<{
  kind: "session";
  id: string;
  revision: number;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-104";
  contractVersion: 1;
  observation: {
    session: Record<string, unknown>;
    [key: string]: unknown;
  };
  ref: SessionRef;
  cases: readonly { id: string; ref?: SessionRef; expected: Expected }[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL(
      "../fixtures/item-04/session-directory-owner-bound-get.v1.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL(
    "../../src/session/extensions/directory/application/get.ts",
    import.meta.url,
  ),
  "utf8",
);
const DECLARATION = declarationSource(
  SOURCE,
  "bindSessionDirectoryOwnerBoundGetV1",
);

function declarationSource(source: string, name: string): string {
  const file = ts.createSourceFile("get.ts", source, ts.ScriptTarget.ESNext, true);
  const declaration = file.statements.find(
    (statement): statement is ts.FunctionDeclaration =>
      ts.isFunctionDeclaration(statement) && statement.name?.text === name,
  );
  if (declaration === undefined) throw new Error(`missing declaration: ${name}`);
  return source.slice(declaration.getStart(file), declaration.end);
}

const REQUIRED_IDS = Object.freeze([
  "owner-hit",
  "foreign-owner",
  "get-miss",
  "bad-identity",
  "extra-key",
  "bind-capture",
]);

const APP_ID = "prologue.test";
const OWNER_SELF = "owner-ab-self";
const OWNER_FOREIGN = "owner-ab-foreign";
const DIGEST_SELF = deriveOwnerNamespaceDigest({
  appId: APP_ID,
  ownerSubjectId: OWNER_SELF,
});
const DIGEST_FOREIGN = deriveOwnerNamespaceDigest({
  appId: APP_ID,
  ownerSubjectId: OWNER_FOREIGN,
});
const LEGAL_REF = Object.freeze({ ...FIXTURE.ref });
const MISSING_REF = Object.freeze({
  kind: "session" as const,
  id: "missing",
  revision: 1,
});

function identityFor(ownerSubjectId: string, namespaceDigest = deriveOwnerNamespaceDigest({
  appId: APP_ID,
  ownerSubjectId,
})) {
  return {
    app: {
      appId: APP_ID,
      appVersion: "1.0.0",
      dataCompatibilityVersion: 1,
    },
    ownerSubjectId,
    runtimeInstanceId: "runtime-ab-012",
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

function bindOwner(identity: unknown, source: unknown, extra?: Record<string, unknown>) {
  return bindSessionDirectoryOwnerBoundGetV1({
    schemaVersion: 1,
    runtimeIdentity: identity,
    source,
    ...extra,
  });
}

describe("WO-ITEM-04-012-AB directory owner-bound get", () => {
  it("fixture root, 012-Y import, and forbidden bytes", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "observation",
      "ref",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-104");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(DECLARATION).toContain("bindSessionDirectoryGetV1");
    expect(DECLARATION).toContain("sessionDirectoryOwnerBoundGetReadCapturedDigest");
    expect(DECLARATION).toContain("Function.prototype.bind");
    expect(DECLARATION).not.toContain("finalizeRuntimeIdentity");
    expect(DECLARATION).not.toContain("prologue-owner-namespace-v1");
    expect(DECLARATION).not.toContain("compileSessionDirectorySourceEntryV1");
    expect(DECLARATION).not.toContain("createHmac");
    expect(DECLARATION).not.toContain("createHash");
    expect(DECLARATION).not.toContain("Date.now");
    expect(DECLARATION).not.toContain("queryDigest");
    expect(DECLARATION).not.toContain("listDirectory");
  });

  it("owner-hit matches standalone 012-Y P0 entry", async () => {
    const observation = observationWithDigest(DIGEST_SELF);
    const source = bindPort(observation);
    const bound = bindOwner(identityFor(OWNER_SELF), source);
    const getOnly = bindSessionDirectoryGetV1({ schemaVersion: 1, source });
    expect(bound.status).toBe("ok");
    expect(getOnly.status).toBe("ok");
    if (bound.status !== "ok" || getOnly.status !== "ok") return;
    expect(Object.keys(bound.value)).toEqual(["getDirectoryEntry"]);
    const result = await bound.value.getDirectoryEntry({ ref: LEGAL_REF });
    const expected = compileSessionDirectorySourceEntryV1({
      schemaVersion: 1,
      ref: LEGAL_REF,
      observation,
    });
    expect(result).toEqual(expected);
    expect(result).toEqual(await getOnly.value.getDirectoryEntry({ ref: LEGAL_REF }));
    expect(Object.isFrozen(result)).toBe(true);
  });

  it("foreign-owner is same-shape SESSION_NOT_FOUND as miss", async () => {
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
    const bound = bindOwner(identityFor(OWNER_SELF), bindPort(foreignObservation));
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    const foreign = await bound.value.getDirectoryEntry({ ref: LEGAL_REF });
    const miss = await bound.value.getDirectoryEntry({ ref: MISSING_REF });
    expect(foreign).toEqual({ status: "error", code: "SESSION_NOT_FOUND" });
    expect(foreign).toEqual(miss);
    expect(Object.prototype.hasOwnProperty.call(foreign, "value")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(foreign, "observation")).toBe(false);
    expect(Object.isFrozen(foreign)).toBe(true);
  });

  it("get-miss is SESSION_NOT_FOUND", async () => {
    const bound = bindOwner(
      identityFor(OWNER_SELF),
      bindPort(observationWithDigest(DIGEST_SELF)),
    );
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    const result = await bound.value.getDirectoryEntry({ ref: MISSING_REF });
    expect(result).toEqual({ status: "error", code: "SESSION_NOT_FOUND" });
    expect(Object.prototype.hasOwnProperty.call(result, "value")).toBe(false);
  });

  it("bad-identity namespaceDigest mismatch is RUNTIME_OPTIONS_INVALID", () => {
    expect(
      bindOwner(
        identityFor(OWNER_SELF, DIGEST_FOREIGN),
        bindPort(observationWithDigest(DIGEST_SELF)),
      ),
    ).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
  });

  it("extra-key list on root is RUNTIME_OPTIONS_INVALID", () => {
    expect(
      bindOwner(
        identityFor(OWNER_SELF),
        bindPort(observationWithDigest(DIGEST_SELF)),
        { list: async () => [] },
      ),
    ).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
  });

  it("bind-capture keeps captured digest after identity mutation", async () => {
    const observation = observationWithDigest(DIGEST_SELF);
    const sourceHolder = { get: bindPort(observation).get };
    const runtimeIdentity = identityFor(OWNER_SELF);
    const bound = bindOwner(runtimeIdentity, sourceHolder);
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    runtimeIdentity.namespaceDigest = DIGEST_FOREIGN;
    sourceHolder.get = async () => {
      throw new Error("replaced");
    };
    const hit = await bound.value.getDirectoryEntry({ ref: LEGAL_REF });
    const expected = compileSessionDirectorySourceEntryV1({
      schemaVersion: 1,
      ref: LEGAL_REF,
      observation,
    });
    expect(hit).toEqual(expected);
    const foreignBound = bindOwner(
      identityFor(OWNER_SELF),
      bindPort(observationWithDigest(DIGEST_FOREIGN)),
    );
    expect(foreignBound.status).toBe("ok");
    if (foreignBound.status !== "ok") return;
    expect(await foreignBound.value.getDirectoryEntry({ ref: LEGAL_REF })).toEqual({
      status: "error",
      code: "SESSION_NOT_FOUND",
    });
  });

  it("accessor on runtimeIdentity is RUNTIME_OPTIONS_INVALID", () => {
    const runtimeIdentity = {
      app: {
        appId: APP_ID,
        appVersion: "1.0.0",
        dataCompatibilityVersion: 1,
      },
      ownerSubjectId: OWNER_SELF,
      runtimeInstanceId: "runtime-ab-012",
    };
    Object.defineProperty(runtimeIdentity, "namespaceDigest", {
      configurable: true,
      enumerable: true,
      get: () => DIGEST_SELF,
    });
    expect(
      bindOwner(runtimeIdentity, bindPort(observationWithDigest(DIGEST_SELF))),
    ).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { bindSessionDirectoryApplicationV1 } from "../../src/session/application/session-directory-application.js";
import { bindSessionDirectoryArchiveV1 } from "../../src/session/application/session-directory-archive.js";
import { bindSessionDirectoryGetV1 } from "../../src/session/application/session-directory-get.js";
import { compileSessionDirectorySourceEntryV1 } from "../../src/session/application/session-directory-source-entry.js";
import { bindSessionDirectorySourcePortV1 } from "../../src/session/ports/session-directory-source.js";

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-103";
  contractVersion: 1;
  observation: Record<string, unknown>;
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
    new URL("../fixtures/item-04/session-directory-application.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/application/session-directory-application.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "bind-ok",
  "bad-source",
  "bad-sessions",
  "extra-key",
  "get-miss",
  "archive-invalid-target",
]);

const LEGAL_REF = Object.freeze({
  kind: "session" as const,
  id: "sess1",
  revision: 2,
});

function bindPort() {
  const port = bindSessionDirectorySourcePortV1({
    schemaVersion: 1,
    get: async (request: { sessionRef: { id: string } }) => {
      if (request.sessionRef.id !== "sess1") return null;
      return FIXTURE.observation;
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

describe("WO-ITEM-04-012-AA directory get+archive factory", () => {
  it("fixture root, 012-Y/Z imports, and forbidden bytes", () => {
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
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-103");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("bindSessionDirectoryGetV1");
    expect(SOURCE).toContain("bindSessionDirectoryArchiveV1");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("createHash");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toContain("listDirectory");
    expect(SOURCE).not.toContain("compileSessionDirectorySourceEntryV1");
  });

  it("bind-ok exposes 012-Y get and 012-Z archive without rewriting them", async () => {
    const source = bindPort();
    const sessions = bindSessions();
    const composed = bindSessionDirectoryApplicationV1({
      schemaVersion: 1,
      source,
      sessions,
    });
    const getOnly = bindSessionDirectoryGetV1({ schemaVersion: 1, source });
    const archiveOnly = bindSessionDirectoryArchiveV1({ schemaVersion: 1, sessions });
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
      observation: FIXTURE.observation,
    });
    expect(hit).toEqual(expected);
    expect(hit).toEqual(await getOnly.value.getDirectoryEntry({ ref: LEGAL_REF }));
    expect(await composed.value.setArchiveState({ ...FIXTURE.archiveInput })).toEqual(
      await archiveOnly.value.setArchiveState({ ...FIXTURE.archiveInput }),
    );
  });

  it("bad-source list extra-key is RUNTIME_OPTIONS_INVALID", () => {
    expect(
      bindSessionDirectoryApplicationV1({
        schemaVersion: 1,
        source: { get: async () => FIXTURE.observation, list: async () => [] },
        sessions: bindSessions(),
      }),
    ).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
  });

  it("bad-sessions get extra-key is RUNTIME_OPTIONS_INVALID", () => {
    expect(
      bindSessionDirectoryApplicationV1({
        schemaVersion: 1,
        source: bindPort(),
        sessions: {
          setArchiveState: async () => FIXTURE.receipt,
          get: async () => FIXTURE.observation,
        },
      }),
    ).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
  });

  it("extra-key list on root is RUNTIME_OPTIONS_INVALID", () => {
    expect(
      bindSessionDirectoryApplicationV1({
        schemaVersion: 1,
        source: bindPort(),
        sessions: bindSessions(),
        list: async () => [],
      }),
    ).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
  });

  it("get-miss stays SESSION_NOT_FOUND after compose", async () => {
    const composed = bindSessionDirectoryApplicationV1({
      schemaVersion: 1,
      source: bindPort(),
      sessions: bindSessions(),
    });
    expect(composed.status).toBe("ok");
    if (composed.status !== "ok") return;
    expect(
      await composed.value.getDirectoryEntry({
        ref: { kind: "session", id: "missing", revision: 1 },
      }),
    ).toEqual({ status: "error", code: "SESSION_NOT_FOUND" });
  });

  it("archive-invalid-target stays SESSION_INVALID after compose", async () => {
    const composed = bindSessionDirectoryApplicationV1({
      schemaVersion: 1,
      source: bindPort(),
      sessions: bindSessions(),
    });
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

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  bindSessionDirectorySourcePortV1,
  compileSessionDirectorySourceGetRequestV1,
  compileSessionDirectorySourceObservationV1,
} from "../../src/session/extensions/directory/ports/source.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  kind: "observation" | "request";
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-099";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-source.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/extensions/directory/ports/source.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "get-hit",
  "get-miss",
  "bad-observation",
  "bad-request",
]);

const LEGAL_OBSERVATION = FIXTURE.cases.find((row) => row.id === "get-hit")?.input;
const LEGAL_REF = Object.freeze({
  kind: "session" as const,
  id: "sess1",
  revision: 2,
});

describe("WO-ITEM-04-012-W directory source get-one", () => {
  it("fixture root, classify imports, and forbidden bytes", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-099");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("classifySessionStateV1");
    expect(SOURCE).toContain("classifySessionPersistenceV1");
    expect(SOURCE).toContain("Function.prototype.bind");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("createHash");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toMatch(/\blist\s*\(/);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.kind === "request") {
      const result = compileSessionDirectorySourceGetRequestV1(row.input);
      expect(Object.isFrozen(result)).toBe(true);
      if (row.expected.status === "error") {
        expect(result).toEqual({ status: "error", code: "SESSION_INVALID" });
        return;
      }
      expect(result.status).toBe("ok");
      return;
    }
    const result = compileSessionDirectorySourceObservationV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: "SESSION_INVALID" });
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(result.value.session.ref).toEqual(LEGAL_REF);
  });

  it("get-hit / get-miss / bad-observation through bound port", async () => {
    expect(LEGAL_OBSERVATION).toBeDefined();
    const factory = {
      schemaVersion: 1,
      get: async (request: { sessionRef: { id: string } }) => {
        if (request.sessionRef.id === "sess1") return LEGAL_OBSERVATION;
        if (request.sessionRef.id === "bad") {
          return { ...LEGAL_OBSERVATION, title: "no" };
        }
        return null;
      },
    };
    const bound = bindSessionDirectorySourcePortV1(factory);
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    const hit = await bound.value.get({ sessionRef: LEGAL_REF });
    expect(hit.status).toBe("ok");
    if (hit.status === "ok") {
      expect(hit.value).not.toBeNull();
      expect(hit.value?.session.ref).toEqual(LEGAL_REF);
    }
    const miss = await bound.value.get({
      sessionRef: { kind: "session", id: "missing", revision: 1 },
    });
    expect(miss).toEqual({ status: "ok", value: null });
    const corrupt = await bound.value.get({
      sessionRef: { kind: "session", id: "bad", revision: 1 },
    });
    expect(corrupt).toEqual({ status: "error", code: "STORAGE_CORRUPT" });
    const badRequest = await bound.value.get({
      sessionRef: LEGAL_REF,
      token: "no",
    });
    expect(badRequest).toEqual({ status: "error", code: "SESSION_INVALID" });

    let invalidRequestGets = 0;
    const invalidRequestPort = bindSessionDirectorySourcePortV1({
      schemaVersion: 1,
      get: async () => {
        invalidRequestGets += 1;
        return LEGAL_OBSERVATION;
      },
    });
    expect(invalidRequestPort.status).toBe("ok");
    if (invalidRequestPort.status !== "ok") return;
    expect(
      await invalidRequestPort.value.get({
        sessionRef: { kind: "session", id: "bad id", revision: 1 },
      }),
    ).toEqual({ status: "error", code: "SESSION_INVALID" });
    expect(invalidRequestGets).toBe(0);

    let corruptObservationGets = 0;
    const corruptObservationPort = bindSessionDirectorySourcePortV1({
      schemaVersion: 1,
      get: async () => {
        corruptObservationGets += 1;
        if (LEGAL_OBSERVATION === undefined) return undefined;
        return {
          ...LEGAL_OBSERVATION,
          session: {
            ...(LEGAL_OBSERVATION.session as Record<string, unknown>),
            ref: { kind: "session", id: "bad id", revision: 1 },
          },
        };
      },
    });
    expect(corruptObservationPort.status).toBe("ok");
    if (corruptObservationPort.status !== "ok") return;
    expect(await corruptObservationPort.value.get({ sessionRef: LEGAL_REF })).toEqual({
      status: "error",
      code: "STORAGE_CORRUPT",
    });
    expect(corruptObservationGets).toBe(1);
  });

  it("bad-factory list extra-key is RUNTIME_OPTIONS_INVALID", () => {
    expect(
      bindSessionDirectorySourcePortV1({
        schemaVersion: 1,
        get: async () => null,
        list: async () => [],
      }),
    ).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
  });

  it("bind-capture keeps the first get after mutation", async () => {
    const factory = {
      schemaVersion: 1,
      get: async () => LEGAL_OBSERVATION,
    };
    const bound = bindSessionDirectorySourcePortV1(factory);
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    factory.get = async () => {
      throw new Error("replaced");
    };
    const result = await bound.value.get({ sessionRef: LEGAL_REF });
    expect(result.status).toBe("ok");
    if (result.status === "ok") expect(result.value?.session.ref.id).toBe("sess1");
  });
});

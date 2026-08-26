import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { bindSessionDirectoryGetV1 } from "../../src/session/extensions/directory/application/get.js";
import { compileSessionDirectorySourceEntryV1 } from "../../src/session/extensions/directory/application/get.js";
import { bindSessionDirectorySourcePortV1 } from "../../src/session/extensions/directory/ports/source.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  observationKey?: "legal" | "purged" | "corrupt";
  ref?: { kind: "session"; id: string; revision: number };
  extra?: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-101";
  contractVersion: 1;
  observations: Readonly<{
    legal: Record<string, unknown>;
    purged: Record<string, unknown>;
    corrupt: Record<string, unknown>;
  }>;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-get.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/extensions/directory/application/get.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "get-hit",
  "get-miss",
  "purged",
  "corrupt",
  "bad-factory",
  "extra-key",
]);

function bindGet(observation: Record<string, unknown> | null) {
  const port = bindSessionDirectorySourcePortV1({
    schemaVersion: 1,
    get: async (request: { sessionRef: { id: string } }) => {
      if (request.sessionRef.id !== "sess1") return null;
      return observation;
    },
  });
  expect(port.status).toBe("ok");
  if (port.status !== "ok") throw new Error("port");
  return bindSessionDirectoryGetV1({
    schemaVersion: 1,
    source: port.value,
  });
}

describe("WO-ITEM-04-012-Y directory getDirectoryEntry", () => {
  it("fixture root, 012-W/X imports, and forbidden bytes", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "observations",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-101");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("compileSessionDirectorySourceEntryV1");
    expect(SOURCE).toContain("Function.prototype.bind");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("createHash");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toContain("listDirectory");
    expect(SOURCE).not.toContain("setArchiveState");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    if (row.id === "bad-factory") {
      const port = bindSessionDirectorySourcePortV1({
        schemaVersion: 1,
        get: async () => FIXTURE.observations.legal,
      });
      expect(port.status).toBe("ok");
      if (port.status !== "ok") return;
      expect(
        bindSessionDirectoryGetV1({
          schemaVersion: 1,
          source: {
            get: port.value.get,
            list: async () => [],
          },
        }),
      ).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
      return;
    }
    const observation =
      row.observationKey === undefined
        ? FIXTURE.observations.legal
        : FIXTURE.observations[row.observationKey];
    const bound = bindGet(observation);
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    const input =
      row.extra === undefined
        ? { ref: row.ref }
        : { ref: row.ref, ...row.extra };
    const result = await bound.value.getDirectoryEntry(input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.prototype.hasOwnProperty.call(result, "value")).toBe(false);
      return;
    }
    const projected = compileSessionDirectorySourceEntryV1({
      schemaVersion: 1,
      ref: row.ref,
      observation,
    });
    expect(projected.status).toBe("ok");
    expect(result).toEqual(projected);
    if (row.id === "get-hit") {
      let gets = 0;
      const arbitrary = bindSessionDirectoryGetV1({
        schemaVersion: 1,
        source: {
          get: async () => {
            gets += 1;
            return Object.freeze({
              status: "ok" as const,
              value: FIXTURE.observations.legal,
            });
          },
        },
      });
      expect(arbitrary.status).toBe("ok");
      if (arbitrary.status !== "ok") return;
      expect(
        await arbitrary.value.getDirectoryEntry({
          ref: { kind: "session", id: "bad id", revision: 1 },
        }),
      ).toEqual({ status: "error", code: "SESSION_INVALID" });
      expect(gets).toBe(1);
    }
  });
});

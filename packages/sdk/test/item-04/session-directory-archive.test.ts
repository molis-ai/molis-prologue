import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { bindSessionDirectoryArchiveV1 } from "../../src/session/application/session-directory-archive.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-102";
  contractVersion: 1;
  legalInput: {
    ref: { kind: "session"; id: string; revision: number };
    expectedRevision: number;
    targetState: "active" | "archived";
    idempotencyKey: string;
  };
  receipt: Record<string, unknown>;
  cases: readonly { id: string; expected: Expected }[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-archive.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/application/session-directory-archive.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "forward-hit",
  "bad-factory",
  "extra-key",
  "bad-target",
  "service-invalid-transition",
  "bind-capture",
]);

describe("WO-ITEM-04-012-Z directory setArchiveState delegate", () => {
  it("fixture root, bind capture, and forbidden bytes", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "legalInput",
      "receipt",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-102");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("Function.prototype.bind");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("createHash");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toContain("listDirectory");
    expect(SOURCE).not.toContain("beginPurge");
    expect(SOURCE).not.toContain("active→archived");
    expect(SOURCE).not.toContain("INVALID_TRANSITION ===");
  });

  it("forward-hit sends a frozen copy and returns a frozen receipt", async () => {
    const seen: unknown[] = [];
    const sessions = {
      setArchiveState: async (input: unknown) => {
        seen.push(input);
        return { ...FIXTURE.receipt };
      },
    };
    const bound = bindSessionDirectoryArchiveV1({
      schemaVersion: 1,
      sessions,
    });
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    const result = await bound.value.setArchiveState({ ...FIXTURE.legalInput });
    expect(result.status).toBe("ok");
    expect(seen).toHaveLength(1);
    const forwarded = seen[0];
    expect(Object.isFrozen(forwarded)).toBe(true);
    expect(forwarded).not.toBe(FIXTURE.legalInput);
    expect(forwarded).toEqual({
      ref: FIXTURE.legalInput.ref,
      expectedRevision: FIXTURE.legalInput.expectedRevision,
      targetState: FIXTURE.legalInput.targetState,
      idempotencyKey: FIXTURE.legalInput.idempotencyKey,
    });
    if (result.status !== "ok") return;
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(result.value).not.toBe(FIXTURE.receipt);
    expect(result.value).toEqual(FIXTURE.receipt);
  });

  it("bad-factory list extra-key is RUNTIME_OPTIONS_INVALID", () => {
    expect(
      bindSessionDirectoryArchiveV1({
        schemaVersion: 1,
        sessions: {
          setArchiveState: async () => FIXTURE.receipt,
          list: async () => [],
        },
      }),
    ).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
  });

  it("extra-key title is SESSION_INVALID and does not call the service", async () => {
    let called = 0;
    const bound = bindSessionDirectoryArchiveV1({
      schemaVersion: 1,
      sessions: {
        setArchiveState: async () => {
          called += 1;
          return FIXTURE.receipt;
        },
      },
    });
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    expect(
      await bound.value.setArchiveState({
        ...FIXTURE.legalInput,
        title: "no",
      }),
    ).toEqual({ status: "error", code: "SESSION_INVALID" });
    expect(called).toBe(0);
  });

  it("bad-target purging is SESSION_INVALID and does not call the service", async () => {
    let called = 0;
    const bound = bindSessionDirectoryArchiveV1({
      schemaVersion: 1,
      sessions: {
        setArchiveState: async () => {
          called += 1;
          return FIXTURE.receipt;
        },
      },
    });
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    expect(
      await bound.value.setArchiveState({
        ...FIXTURE.legalInput,
        targetState: "purging",
      }),
    ).toEqual({ status: "error", code: "SESSION_INVALID" });
    expect(called).toBe(0);
  });

  it("service-invalid-transition forwards the captured code", async () => {
    const bound = bindSessionDirectoryArchiveV1({
      schemaVersion: 1,
      sessions: {
        setArchiveState: async () =>
          Object.freeze({
            status: "error",
            code: "INVALID_TRANSITION",
          }),
      },
    });
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    expect(await bound.value.setArchiveState({ ...FIXTURE.legalInput })).toEqual({
      status: "error",
      code: "INVALID_TRANSITION",
    });
  });

  it("bind-capture keeps the first setArchiveState after mutation", async () => {
    const sessions = {
      setArchiveState: async () => ({ ...FIXTURE.receipt }),
    };
    const bound = bindSessionDirectoryArchiveV1({
      schemaVersion: 1,
      sessions,
    });
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    sessions.setArchiveState = async () => {
      throw new Error("replaced");
    };
    const result = await bound.value.setArchiveState({ ...FIXTURE.legalInput });
    expect(result.status).toBe("ok");
    if (result.status === "ok") expect(result.value).toEqual(FIXTURE.receipt);
  });
});

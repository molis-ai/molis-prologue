import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifySessionDirectoryAfterCursorV1 } from "../../src/session/domain/session-directory-after-cursor.js";
import { compileSessionDirectoryCursorAnchorV1 } from "../../src/session/domain/session-directory-cursor-anchor.js";
import { compileSessionDirectoryCursorWindowV1 } from "../../src/session/domain/session-directory-cursor-window.js";
import { compileSessionDirectoryEntryV1 } from "../../src/session/domain/session-directory-entry.js";

type Expected = Readonly<{
  status: "ok" | "error";
  id?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: {
    schemaVersion: 1;
    cursor: Record<string, unknown>;
    entries: readonly Record<string, unknown>[];
    token?: unknown;
  };
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-096";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-cursor-anchor.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/domain/session-directory-cursor-anchor.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "anchor-present",
  "anchor-missing",
  "anchor-duplicate",
  "over-bound",
  "bad-observation",
  "extra-key",
]);

const LEGAL_CURSOR = Object.freeze({
  schemaVersion: 1 as const,
  ownerNamespaceDigest:
    "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  queryDigest: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  sort: "updated_desc",
  snapshotGeneration: 1,
  snapshotUpperBoundAtMs: 1000,
  lastPrimaryAtMs: 500,
  lastSessionId: "sess1",
  lastRevision: 2,
});

const EQUAL_ENTRY = Object.freeze({
  schemaVersion: 1 as const,
  ref: Object.freeze({ kind: "session" as const, id: "sess1", revision: 2 }),
  state: "active",
  persistence: "encrypted",
  createdAtMs: 100,
  updatedAtMs: 400,
  lastActivity: Object.freeze({
    schemaVersion: 1 as const,
    sessionUpdatedAtMs: 400,
    operationUpdatedAtMs: Object.freeze([500]),
    eventOccurredAtMs: Object.freeze([300]),
  }),
  operations: Object.freeze({
    schemaVersion: 1 as const,
    states: Object.freeze(["prepared", "completed", "reconciliation_required"]),
  }),
});

const AFTER_ENTRY = Object.freeze({
  ...EQUAL_ENTRY,
  ref: Object.freeze({ kind: "session" as const, id: "sess2", revision: 2 }),
  lastActivity: Object.freeze({
    schemaVersion: 1 as const,
    sessionUpdatedAtMs: 400,
    operationUpdatedAtMs: Object.freeze([400]),
    eventOccurredAtMs: Object.freeze([300]),
  }),
});

const BEFORE_ENTRY = Object.freeze({
  ...EQUAL_ENTRY,
  ref: Object.freeze({ kind: "session" as const, id: "sess0", revision: 2 }),
  lastActivity: Object.freeze({
    schemaVersion: 1 as const,
    sessionUpdatedAtMs: 400,
    operationUpdatedAtMs: Object.freeze([600]),
    eventOccurredAtMs: Object.freeze([300]),
  }),
});

describe("WO-ITEM-04-012-T directory cursor last-tuple anchor", () => {
  it("fixture root, 012-P/Q/L imports, and forbidden bytes", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-096");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("compileSessionDirectoryCursorWindowV1");
    expect(SOURCE).toContain("classifySessionDirectoryAfterCursorV1");
    expect(SOURCE).toContain("compileSessionDirectoryEntryV1");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("createHash");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("nextCursor");
    expect(SOURCE).not.toContain("base64");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const windowGate = compileSessionDirectoryCursorWindowV1(row.input.cursor);
    if (row.expected.status === "ok") {
      expect(windowGate.status).toBe("ok");
    }
    if (row.id === "over-bound") {
      expect(windowGate).toEqual({ status: "error", code: "CURSOR_INVALID" });
    }
    if (row.id === "anchor-present") {
      expect(windowGate.status).toBe("ok");
      const equalRaw = row.input.entries[0];
      const afterRaw = row.input.entries[1];
      expect(
        classifySessionDirectoryAfterCursorV1({
          schemaVersion: 1,
          cursor: row.input.cursor,
          observation: equalRaw,
        }),
      ).toEqual({
        status: "ok",
        value: { schemaVersion: 1, relation: "equal" },
      });
      expect(
        classifySessionDirectoryAfterCursorV1({
          schemaVersion: 1,
          cursor: row.input.cursor,
          observation: afterRaw,
        }),
      ).toEqual({
        status: "ok",
        value: { schemaVersion: 1, relation: "after" },
      });
      expect(compileSessionDirectoryEntryV1(equalRaw).status).toBe("ok");
    }
    if (row.id === "anchor-missing") {
      expect(windowGate.status).toBe("ok");
      expect(
        classifySessionDirectoryAfterCursorV1({
          schemaVersion: 1,
          cursor: row.input.cursor,
          observation: row.input.entries[0],
        }),
      ).toEqual({
        status: "ok",
        value: { schemaVersion: 1, relation: "after" },
      });
    }
    if (row.id === "bad-observation") {
      expect(windowGate.status).toBe("ok");
      expect(compileSessionDirectoryEntryV1(row.input.entries[0]).status).toBe("error");
    }
    const result = compileSessionDirectoryCursorAnchorV1(row.input);
    expect(Object.isFrozen(result)).toBe(true);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      expect(Object.prototype.hasOwnProperty.call(result, "value")).toBe(false);
      if (row.expected.code === "CURSOR_INVALID") {
        expect(result).not.toEqual({ status: "error", code: "SESSION_INVALID" });
      }
      if (row.id === "extra-key") {
        expect(windowGate.status).toBe("ok");
        expect(result).not.toEqual({ status: "error", code: "CURSOR_INVALID" });
      }
      return;
    }
    const compiled = compileSessionDirectoryEntryV1(row.input.entries[0]);
    expect(compiled.status).toBe("ok");
    if (compiled.status !== "ok") return;
    expect(result).toEqual({
      status: "ok",
      value: compiled.value,
    });
    if (result.status !== "ok") return;
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(result.value.ref.id).toBe(row.expected.id);
    expect(result.value.ref.revision).toBe(2);
    expect(Object.prototype.hasOwnProperty.call(result.value, "token")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "nextCursor")).toBe(false);
  });

  it("keeps a single equal when before and after coexist", () => {
    expect(compileSessionDirectoryCursorWindowV1(LEGAL_CURSOR).status).toBe("ok");
    expect(
      classifySessionDirectoryAfterCursorV1({
        schemaVersion: 1,
        cursor: LEGAL_CURSOR,
        observation: BEFORE_ENTRY,
      }),
    ).toEqual({
      status: "ok",
      value: { schemaVersion: 1, relation: "before" },
    });
    expect(
      classifySessionDirectoryAfterCursorV1({
        schemaVersion: 1,
        cursor: LEGAL_CURSOR,
        observation: EQUAL_ENTRY,
      }),
    ).toEqual({
      status: "ok",
      value: { schemaVersion: 1, relation: "equal" },
    });
    expect(
      classifySessionDirectoryAfterCursorV1({
        schemaVersion: 1,
        cursor: LEGAL_CURSOR,
        observation: AFTER_ENTRY,
      }),
    ).toEqual({
      status: "ok",
      value: { schemaVersion: 1, relation: "after" },
    });
    const compiled = compileSessionDirectoryEntryV1(EQUAL_ENTRY);
    expect(compiled.status).toBe("ok");
    if (compiled.status !== "ok") return;
    const result = compileSessionDirectoryCursorAnchorV1({
      schemaVersion: 1,
      cursor: LEGAL_CURSOR,
      entries: [BEFORE_ENTRY, EQUAL_ENTRY, AFTER_ENTRY],
    });
    expect(result).toEqual({
      status: "ok",
      value: compiled.value,
    });
  });

  it("maps title, Date, non-object, and non-array entries to SESSION_INVALID", () => {
    expect(
      compileSessionDirectoryCursorAnchorV1({
        schemaVersion: 1,
        cursor: LEGAL_CURSOR,
        entries: [EQUAL_ENTRY],
        title: "no",
      }),
    ).toEqual({ status: "error", code: "SESSION_INVALID" });
    expect(compileSessionDirectoryCursorAnchorV1(new Date(0))).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    expect(compileSessionDirectoryCursorAnchorV1(Object.create(null))).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    const withGetter = {};
    Object.defineProperty(withGetter, "schemaVersion", {
      get: () => 1,
      enumerable: true,
    });
    Object.defineProperty(withGetter, "cursor", {
      value: LEGAL_CURSOR,
      enumerable: true,
    });
    Object.defineProperty(withGetter, "entries", {
      value: [EQUAL_ENTRY],
      enumerable: true,
    });
    expect(compileSessionDirectoryCursorAnchorV1(withGetter)).toEqual({
      status: "error",
      code: "SESSION_INVALID",
    });
    const subclassed = [EQUAL_ENTRY];
    Object.setPrototypeOf(subclassed, Object.create(Array.prototype));
    expect(
      compileSessionDirectoryCursorAnchorV1({
        schemaVersion: 1,
        cursor: LEGAL_CURSOR,
        entries: subclassed,
      }),
    ).toEqual({ status: "error", code: "SESSION_INVALID" });
  });
});

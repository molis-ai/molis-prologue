import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validatePermissionCompositionLocatorV1 } from "../../../src/agent/core/domain/permission-composition-locator.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: string;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-07-014";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-07/permission-composition-locator.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/permission-composition-locator.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "missing-composition-ref",
  "extra-permission-snapshot-ref",
  "extra-execution-permission-snapshot-ref",
  "extra-current",
  "extra-ref",
  "kind-agent-run",
  "kind-permission-snapshot",
  "schema-version-string",
  "receipt-shaped",
]);
const INVALID = Object.freeze({ status: "error", code: "RESOLUTION_RECEIPT_INVALID" });

function legalRef(revision = 1) {
  return Object.freeze({
    kind: "agent-resolution-receipt" as const,
    id: "arr_1",
    revision,
  });
}

function legalMin(revision = 1) {
  return Object.freeze({
    schemaVersion: 1 as const,
    compositionRef: legalRef(revision),
  });
}

describe("WO-ITEM-07-010-COMP validatePermissionCompositionLocatorV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-07-014");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("validatePermissionCompositionLocatorV1");
    expect(SOURCE).toContain("agent-resolution-receipt");
    expect(SOURCE).toContain("compositionRef");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("copyExactRefForAgent");
    expect(SOURCE).not.toContain("issue(");
    expect(SOURCE).not.toContain("attach");
    expect(SOURCE).not.toContain("revalidate");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("2_147_483_647");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.operation === "locator-legal") {
      const result = validatePermissionCompositionLocatorV1(legalMin());
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(Object.keys(result)).toEqual(["status", "value"]);
      expect(Object.keys(result.value)).toEqual(["schemaVersion", "compositionRef"]);
      expect(result.value.schemaVersion).toBe(1);
      expect(result.value.compositionRef).toEqual({
        kind: "agent-resolution-receipt",
        id: "arr_1",
        revision: 1,
      });
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.isFrozen(result.value)).toBe(true);
      expect(Object.isFrozen(result.value.compositionRef)).toBe(true);
      expect(row.expected.status).toBe("ok");
      return;
    }
    if (row.operation === "locator-missing-composition-ref") {
      const result = validatePermissionCompositionLocatorV1(Object.freeze({
        schemaVersion: 1,
      }));
      expect(result).toEqual(INVALID);
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    if (row.operation === "locator-extra-permission-snapshot-ref") {
      const result = validatePermissionCompositionLocatorV1(Object.freeze({
        ...legalMin(),
        permissionSnapshotRef: legalRef(),
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "locator-extra-execution-permission-snapshot-ref") {
      const result = validatePermissionCompositionLocatorV1(Object.freeze({
        ...legalMin(),
        executionPermissionSnapshotRef: legalRef(),
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "locator-extra-current") {
      const result = validatePermissionCompositionLocatorV1(Object.freeze({
        ...legalMin(),
        current: true,
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "locator-extra-ref") {
      const result = validatePermissionCompositionLocatorV1(Object.freeze({
        ...legalMin(),
        ref: legalRef(),
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "locator-kind-agent-run") {
      const result = validatePermissionCompositionLocatorV1(Object.freeze({
        schemaVersion: 1,
        compositionRef: Object.freeze({
          kind: "agent-run",
          id: "arr_1",
          revision: 1,
        }),
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "locator-kind-permission-snapshot") {
      const result = validatePermissionCompositionLocatorV1(Object.freeze({
        schemaVersion: 1,
        compositionRef: Object.freeze({
          kind: "permission-snapshot",
          id: "arr_1",
          revision: 1,
        }),
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "locator-schema-version-string") {
      const result = validatePermissionCompositionLocatorV1(Object.freeze({
        schemaVersion: "1",
        compositionRef: legalRef(),
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "locator-receipt-shaped") {
      const result = validatePermissionCompositionLocatorV1(Object.freeze({
        schemaVersion: 1,
        ref: legalRef(),
        sessionRef: Object.freeze({ kind: "session", id: "sess_1", revision: 1 }),
        state: "committed",
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    throw new Error(`unhandled operation ${row.operation}`);
  });

  it("rejects leftover schemaVersion pins and repeats the same input", () => {
    expect(validatePermissionCompositionLocatorV1(Object.freeze({
      ...legalMin(),
      schemaVersion: "1",
    }))).toEqual(INVALID);
    expect(validatePermissionCompositionLocatorV1(Object.freeze({
      ...legalMin(),
      schemaVersion: -0,
    }))).toEqual(INVALID);
    expect(validatePermissionCompositionLocatorV1(Object.freeze({
      schemaVersion: 1,
      compositionRef: Object.freeze({
        kind: "agent-resolution-receipt",
        id: "arr/1",
        revision: 1,
      }),
    }))).toEqual(INVALID);
    expect(validatePermissionCompositionLocatorV1(Object.freeze({
      schemaVersion: 1,
      compositionRef: Object.freeze({
        kind: "agent-resolution-receipt",
        id: "arr_1",
        revision: 0,
      }),
    }))).toEqual(INVALID);
    const bumped = validatePermissionCompositionLocatorV1(legalMin(2));
    expect(bumped.status).toBe("ok");
    if (bumped.status === "ok") {
      expect(bumped.value.compositionRef.revision).toBe(2);
    }
    const first = validatePermissionCompositionLocatorV1(legalMin());
    const second = validatePermissionCompositionLocatorV1(legalMin());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
    if (first.status === "ok" && second.status === "ok") {
      expect(first.value.schemaVersion).toBe(second.value.schemaVersion);
      expect(first.value.compositionRef.kind).toBe(second.value.compositionRef.kind);
      expect(first.value.compositionRef.id).toBe(second.value.compositionRef.id);
      expect(first.value.compositionRef.revision).toBe(second.value.compositionRef.revision);
    }
  });
});

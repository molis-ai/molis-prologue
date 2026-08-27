import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateRootPermissionContextRefV1 } from "../../../src/agent/core/domain/permission-current-context.js";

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
  fixtureId: "FX-ITEM-08-021";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-08/permission-current-context.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/agent/core/domain/permission-current-context.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "missing-context-ref",
  "extra-current-ref",
  "extra-relation-revision",
  "extra-run-ref",
  "extra-permission-snapshot-ref",
  "kind-agent-resolution-receipt",
  "kind-permission-snapshot",
  "schema-version-string",
  "inspect-view-shaped",
]);
const INVALID = Object.freeze({ status: "error", code: "AGENT_INPUT_INVALID" });

function legalRef(revision = 1) {
  return Object.freeze({
    kind: "agent-run" as const,
    id: "run_1",
    revision,
  });
}

function legalMin(revision = 1) {
  return Object.freeze({
    schemaVersion: 1 as const,
    contextRef: legalRef(revision),
  });
}

describe("WO-ITEM-08-011-CUR validateRootPermissionContextRefV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-08-021");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("validateRootPermissionContextRefV1");
    expect(SOURCE).toContain("AGENT_INPUT_INVALID");
    expect(SOURCE).toContain("agent-run");
    expect(SOURCE).toContain("2147483647");
    expect(SOURCE).not.toContain("2_147_483_647");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("copyExactRefForAgent");
    expect(SOURCE).not.toContain("issue(");
    expect(SOURCE).not.toContain("attach");
    expect(SOURCE).not.toContain("revalidate");
    expect(SOURCE).not.toContain("relationRevision");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("character/");
    expect(SOURCE).not.toContain("composition/");
    expect(SOURCE).not.toContain("model/domain");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("run.js");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("PERMISSION_CONTEXT_INVALID");
    expect(SOURCE).not.toContain("AGENT_COMMAND_INVALID");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.operation === "context-legal") {
      const result = validateRootPermissionContextRefV1(legalMin());
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(Object.keys(result)).toEqual(["status", "value"]);
      expect(Object.keys(result.value)).toEqual(["schemaVersion", "contextRef"]);
      expect(result.value.schemaVersion).toBe(1);
      expect(Object.is(result.value.schemaVersion, 1)).toBe(true);
      expect(result.value.contextRef).toEqual({
        kind: "agent-run",
        id: "run_1",
        revision: 1,
      });
      expect(Object.keys(result.value.contextRef)).toEqual(["kind", "id", "revision"]);
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.isFrozen(result.value)).toBe(true);
      expect(Object.isFrozen(result.value.contextRef)).toBe(true);
      return;
    }
    if (row.operation === "context-missing-context-ref") {
      const result = validateRootPermissionContextRefV1(Object.freeze({
        schemaVersion: 1,
      }));
      expect(result).toEqual(INVALID);
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }
    if (row.operation === "context-extra-current-ref") {
      const result = validateRootPermissionContextRefV1(Object.freeze({
        ...legalMin(),
        currentRef: Object.freeze({
          kind: "permission-snapshot",
          id: "snap_1",
          revision: 1,
        }),
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "context-extra-relation-revision") {
      const result = validateRootPermissionContextRefV1(Object.freeze({
        ...legalMin(),
        relationRevision: 1,
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "context-extra-run-ref") {
      const result = validateRootPermissionContextRefV1(Object.freeze({
        ...legalMin(),
        runRef: legalRef(),
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "context-extra-permission-snapshot-ref") {
      const result = validateRootPermissionContextRefV1(Object.freeze({
        ...legalMin(),
        permissionSnapshotRef: Object.freeze({
          kind: "permission-snapshot",
          id: "snap_1",
          revision: 1,
        }),
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "context-kind-agent-resolution-receipt") {
      const result = validateRootPermissionContextRefV1(Object.freeze({
        schemaVersion: 1,
        contextRef: Object.freeze({
          kind: "agent-resolution-receipt",
          id: "run_1",
          revision: 1,
        }),
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "context-kind-permission-snapshot") {
      const result = validateRootPermissionContextRefV1(Object.freeze({
        schemaVersion: 1,
        contextRef: Object.freeze({
          kind: "permission-snapshot",
          id: "run_1",
          revision: 1,
        }),
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "context-schema-version-string") {
      const result = validateRootPermissionContextRefV1(Object.freeze({
        ...legalMin(),
        schemaVersion: "1",
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "context-inspect-view-shaped") {
      const result = validateRootPermissionContextRefV1(Object.freeze({
        schemaVersion: 1,
        contextRef: legalRef(),
        currentRef: Object.freeze({
          kind: "permission-snapshot",
          id: "snap_1",
          revision: 1,
        }),
        relationRevision: 1,
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    throw new Error(`unhandled operation ${row.operation}`);
  });

  it("rejects leftover schemaVersion pins and repeats the same input", () => {
    expect(validateRootPermissionContextRefV1(Object.freeze({
      ...legalMin(),
      schemaVersion: -0,
    }))).toEqual(INVALID);
    expect(validateRootPermissionContextRefV1(Object.freeze({
      schemaVersion: 1,
      contextRef: Object.freeze({
        kind: "agent-run",
        id: "run_1",
        revision: 0,
      }),
    }))).toEqual(INVALID);
    expect(validateRootPermissionContextRefV1(Object.freeze({
      schemaVersion: 1,
      contextRef: Object.freeze({
        kind: "agent-run",
        id: "run_1",
        revision: "1",
      }),
    }))).toEqual(INVALID);
    expect(validateRootPermissionContextRefV1(Object.freeze({
      schemaVersion: 1,
      contextRef: Object.freeze({
        kind: "agent-run",
        id: "run_1",
        revision: -0,
      }),
    }))).toEqual(INVALID);
    expect(validateRootPermissionContextRefV1(Object.freeze({
      ...legalMin(),
      inspect: true,
    }))).toEqual(INVALID);
    const revisionTwo = validateRootPermissionContextRefV1(legalMin(2));
    expect(revisionTwo.status).toBe("ok");
    if (revisionTwo.status === "ok") {
      expect(revisionTwo.value.contextRef.revision).toBe(2);
      expect(Object.is(revisionTwo.value.contextRef.revision, 1)).toBe(false);
      expect(Object.keys(revisionTwo.value)).toEqual(["schemaVersion", "contextRef"]);
      expect(Object.isFrozen(revisionTwo.value.contextRef)).toBe(true);
    }
    const first = validateRootPermissionContextRefV1(legalMin());
    const second = validateRootPermissionContextRefV1(legalMin());
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
    if (first.status === "ok" && second.status === "ok") {
      expect(first.value.schemaVersion).toBe(second.value.schemaVersion);
      expect(first.value.contextRef.kind).toBe(second.value.contextRef.kind);
      expect(first.value.contextRef.id).toBe(second.value.contextRef.id);
      expect(first.value.contextRef.revision).toBe(second.value.contextRef.revision);
    }
  });
});

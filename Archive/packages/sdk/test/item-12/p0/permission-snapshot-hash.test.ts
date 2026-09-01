import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getCurrentHardDenyCorpus } from "../../../src/policy/core/domain/hard-deny.js";
import { computePermissionSnapshotContentHashV1 } from "../../../src/policy/core/domain/permission-snapshot-hash.js";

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
  fixtureId: "FX-ITEM-12-016";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-12/permission-snapshot-hash.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/policy/core/domain/permission-snapshot-hash.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze(["legal-hash", "extra-key", "hard-deny-mismatch"]);
const DIGEST = `sha256:${"ab".repeat(32)}` as const;

function digestBinding(
  sourceVersion: string,
  sourceRef: Readonly<{ kind: string; id: string; revision: number }> | null,
) {
  return Object.freeze({
    schemaVersion: 1 as const,
    sourceVersion,
    sourceRef,
    contentDigest: DIGEST,
  });
}

function legalValue(sandboxMode: "read_only" | "workspace_write" | "danger_full_access" = "read_only") {
  const hardDeny = getCurrentHardDenyCorpus();
  return Object.freeze({
    schemaVersion: 1 as const,
    snapshotVersion: "permission-snapshot-v1" as const,
    composition: digestBinding("composition-v1", {
      kind: "composition",
      id: "comp-1",
      revision: 1,
    }),
    parent: null,
    hostPhysicalCapability: digestBinding("host-ceiling-v1", null),
    sandboxMode,
    approvalPolicy: "on_request" as const,
    ruleSets: Object.freeze([
      digestBinding("permission-rule-set-definition-v1", {
        kind: "permission-rule-set",
        id: "rules-1",
        revision: 1,
      }),
    ]),
    ruleLayers: Object.freeze({
      managed: DIGEST,
      user: DIGEST,
      project: DIGEST,
      runtime: DIGEST,
    }),
    islands: Object.freeze({
      character: Object.freeze([]),
      skill: Object.freeze([]),
      subagent: Object.freeze([]),
    }),
    startInputOverride: null,
    hardDeny: Object.freeze({
      schemaVersion: 1 as const,
      sourceVersion: hardDeny.sourceVersion,
      sourceRef: null,
      contentDigest: hardDeny.contentDigest,
    }),
  });
}

describe("WO-ITEM-12-009-B computePermissionSnapshotContentHashV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-12-016");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("prologue-permission-snapshot-v1");
    expect(SOURCE).toContain("sha256Digest");
    expect(SOURCE).toContain("encodeCanonicalExactRefV1");
    expect(SOURCE).toContain("decodeExactRefV1");
    expect(SOURCE).toContain("getCurrentHardDenyCorpus");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.operation === "hash-legal") {
      const result = computePermissionSnapshotContentHashV1(Object.freeze({
        schemaVersion: 1,
        value: legalValue(),
      }));
      expect(result.status).toBe("ok");
      if (result.status !== "ok") return;
      expect(result.value.hash.startsWith("sha256:")).toBe(true);
      expect(result.value.hash.length).toBe(71);
      expect(result.value.ref).toEqual({
        kind: "permission-snapshot",
        id: result.value.hash,
        revision: 1,
      });
      return;
    }
    if (row.operation === "hash-extra") {
      const result = computePermissionSnapshotContentHashV1(Object.freeze({
        schemaVersion: 1,
        value: legalValue(),
        issue: true,
      }));
      expect(result).toEqual({ status: "error", code: "SNAPSHOT_INVALID" });
      return;
    }
    const result = computePermissionSnapshotContentHashV1(Object.freeze({
      schemaVersion: 1,
      value: {
        ...legalValue(),
        hardDeny: digestBinding("hard-deny-corpus-v1", null),
      },
    }));
    expect(result).toEqual({ status: "error", code: "SNAPSHOT_INVALID" });
  });

  it("changes hash when sandboxMode changes and repeats the same input", () => {
    const first = computePermissionSnapshotContentHashV1(Object.freeze({
      schemaVersion: 1,
      value: legalValue("read_only"),
    }));
    const second = computePermissionSnapshotContentHashV1(Object.freeze({
      schemaVersion: 1,
      value: legalValue("workspace_write"),
    }));
    const replay = computePermissionSnapshotContentHashV1(Object.freeze({
      schemaVersion: 1,
      value: legalValue("read_only"),
    }));
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    expect(replay.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok" || replay.status !== "ok") return;
    expect(first.value.hash).not.toBe(second.value.hash);
    expect(first.value.hash).toBe(replay.value.hash);
  });
});

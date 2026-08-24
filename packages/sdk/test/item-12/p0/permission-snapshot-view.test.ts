import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getCurrentHardDenyCorpus } from "../../../src/policy/core/domain/hard-deny.js";
import { computePermissionSnapshotContentHashV1 } from "../../../src/policy/core/domain/permission-snapshot-hash.js";
import { validatePermissionSnapshotV1 } from "../../../src/policy/core/domain/permission-snapshot-view.js";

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
  fixtureId: "FX-ITEM-12-025";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-12/permission-snapshot-view.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/policy/core/domain/permission-snapshot-view.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-min",
  "hand-four",
  "hash-two-key",
  "flipped-hash",
  "extra-current",
]);
const DIGEST = `sha256:${"ab".repeat(32)}` as const;
const INVALID = Object.freeze({ status: "error", code: "SNAPSHOT_INVALID" });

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

function hashValue(value: ReturnType<typeof legalValue>) {
  return computePermissionSnapshotContentHashV1(Object.freeze({
    schemaVersion: 1,
    value,
  }));
}

function fiveKeyBody(
  hashed: Extract<ReturnType<typeof computePermissionSnapshotContentHashV1>, { status: "ok" }>,
  value: ReturnType<typeof legalValue>,
) {
  return Object.freeze({
    schemaVersion: 1 as const,
    snapshotVersion: "permission-snapshot-v1" as const,
    ref: hashed.value.ref,
    hash: hashed.value.hash,
    value,
  });
}

function flipHashDigit(hash: string): string {
  const prefix = "sha256:";
  const body = hash.slice(prefix.length);
  const next = body[0] === "0" ? "1" : "0";
  return `${prefix}${next}${body.slice(1)}`;
}

describe("WO-ITEM-12-009-VIEW validatePermissionSnapshotV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-12-025");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE.split("computePermissionSnapshotContentHashV1(").length - 1).toBe(1);
    expect(SOURCE).not.toContain("validateVerifiedPermissionSnapshotV1");
    expect(SOURCE).not.toContain("revalidate");
    expect(SOURCE).not.toContain("issue(");
    expect(SOURCE).not.toContain("attach");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const value = legalValue();
    const hashed = hashValue(value);
    expect(hashed.status).toBe("ok");
    if (hashed.status !== "ok") return;

    if (row.operation === "view-legal") {
      const input = fiveKeyBody(hashed, value);
      const first = validatePermissionSnapshotV1(input);
      const replay = validatePermissionSnapshotV1(input);
      expect(first.status).toBe("ok");
      expect(replay.status).toBe("ok");
      if (first.status !== "ok" || replay.status !== "ok") return;
      expect(Object.keys(first.value)).toEqual([
        "schemaVersion",
        "snapshotVersion",
        "ref",
        "hash",
        "value",
      ]);
      expect(first.value.schemaVersion).toBe(1);
      expect(first.value.snapshotVersion).toBe("permission-snapshot-v1");
      expect(first.value.ref).toEqual(hashed.value.ref);
      expect(first.value.hash).toBe(hashed.value.hash);
      expect(first.value.value).toEqual(value);
      expect(Object.isFrozen(first)).toBe(true);
      expect(Object.isFrozen(first.value)).toBe(true);
      expect(replay).toEqual(first);
      return;
    }

    if (row.operation === "view-hand") {
      const result = validatePermissionSnapshotV1(Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "permission-snapshot-v1",
        ref: hashed.value.ref,
        hash: hashed.value.hash,
      }));
      expect(result).toEqual(INVALID);
      expect(JSON.stringify(result)).toBe(JSON.stringify(INVALID));
      return;
    }

    if (row.operation === "view-two-key") {
      const result = validatePermissionSnapshotV1(Object.freeze({
        schemaVersion: 1,
        value,
      }));
      expect(result).toEqual(INVALID);
      expect(JSON.stringify(result)).toBe(JSON.stringify(INVALID));
      return;
    }

    if (row.operation === "view-flipped") {
      const result = validatePermissionSnapshotV1(Object.freeze({
        schemaVersion: 1,
        snapshotVersion: "permission-snapshot-v1",
        ref: hashed.value.ref,
        hash: flipHashDigit(hashed.value.hash),
        value,
      }));
      expect(result).toEqual(INVALID);
      expect(JSON.stringify(result)).toBe(JSON.stringify(INVALID));
      expect(JSON.stringify(result)).not.toContain("comp-1");
      expect(JSON.stringify(result)).not.toContain("/");
      return;
    }

    const withCurrent = validatePermissionSnapshotV1(Object.freeze({
      schemaVersion: 1,
      snapshotVersion: "permission-snapshot-v1",
      ref: hashed.value.ref,
      hash: hashed.value.hash,
      value,
      current: true,
    }));
    const withContextRef = validatePermissionSnapshotV1(Object.freeze({
      schemaVersion: 1,
      snapshotVersion: "permission-snapshot-v1",
      ref: hashed.value.ref,
      hash: hashed.value.hash,
      value,
      contextRef: true,
    }));
    expect(withCurrent).toEqual(INVALID);
    expect(withContextRef).toEqual(INVALID);
    expect(JSON.stringify(withCurrent)).toBe(JSON.stringify(INVALID));
    expect(JSON.stringify(withContextRef)).toBe(JSON.stringify(INVALID));
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { getCurrentHardDenyCorpus } from "../../../src/policy/core/domain/hard-deny.js";
import {
  compilePermissionSnapshotPersistIntentV1,
  readPermissionSnapshotExactRefV1,
} from "../../../src/policy/core/domain/permission-snapshot-content.js";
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
  fixtureId: "FX-ITEM-12-018";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-12/permission-snapshot-content.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/policy/core/domain/permission-snapshot-content.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-persist",
  "extra-key",
  "hard-deny-mismatch",
  "persist-then-get",
  "ref-mismatch",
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

function persistLegal() {
  return compilePermissionSnapshotPersistIntentV1(Object.freeze({
    schemaVersion: 1,
    value: legalValue(),
  }));
}

function snapshotFromPersist(
  persist: Extract<ReturnType<typeof compilePermissionSnapshotPersistIntentV1>, { status: "ok" }>,
) {
  return Object.freeze({
    ref: persist.value.publication.candidateRef,
    codecId: persist.value.snapshotCommit.codecId,
    codecVersion: persist.value.snapshotCommit.codecVersion,
    value: persist.value.snapshotCommit.value,
    valueDigest: persist.value.publication.contentHash,
  });
}

describe("WO-ITEM-12-009-C permission-snapshot persist-intent + exact-ref get", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-12-018");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("compilePermissionSnapshotPersistIntentV1");
    expect(SOURCE).toContain("readPermissionSnapshotExactRefV1");
    expect(SOURCE).toContain("computePermissionSnapshotContentHashV1");
    expect(SOURCE).not.toContain("VerifiedPermissionSnapshotV1");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("agent/");
    expect(SOURCE).not.toContain("composition/");
    expect(SOURCE).not.toContain("model/domain");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.operation === "persist-legal") {
      const hashed = computePermissionSnapshotContentHashV1(Object.freeze({
        schemaVersion: 1,
        value: legalValue(),
      }));
      const result = persistLegal();
      expect(result.status).toBe("ok");
      expect(hashed.status).toBe("ok");
      if (result.status !== "ok" || hashed.status !== "ok") return;
      expect(Object.keys(result.value)).toEqual([
        "schemaVersion",
        "snapshotCommit",
        "ruleSetBindings",
        "publication",
      ]);
      expect(result.value.schemaVersion).toBe(1);
      expect(Object.keys(result.value.snapshotCommit)).toEqual([
        "kind",
        "id",
        "expectedRevision",
        "value",
        "codecId",
        "codecVersion",
        "idempotencyKey",
        "inputFingerprint",
      ]);
      expect(result.value.snapshotCommit.kind).toBe("permission-snapshot");
      expect(result.value.snapshotCommit.expectedRevision).toBe(0);
      expect(result.value.snapshotCommit.codecId).toBe("permission-snapshot-value-v1");
      expect(result.value.snapshotCommit.codecVersion).toBe(1);
      expect(result.value.snapshotCommit.id).toBe(hashed.value.hash);
      expect(result.value.snapshotCommit.idempotencyKey).toBe(hashed.value.hash);
      expect(result.value.snapshotCommit.inputFingerprint).toBe(hashed.value.hash);
      expect(result.value.publication).toEqual({
        schemaVersion: 1,
        publicationVersion: "permission-snapshot-publication-v1",
        candidateRef: {
          kind: "permission-snapshot",
          id: hashed.value.hash,
          revision: 1,
        },
        contentHash: hashed.value.hash,
      });
      expect(result.value.publication.candidateRef.id).toBe(result.value.publication.contentHash);
      expect(result.value.publication.candidateRef.revision).toBe(1);
      expect(result.value.ruleSetBindings).toEqual([
        {
          ruleSetRef: { kind: "permission-rule-set", id: "rules-1", revision: 1 },
          contentDigest: DIGEST,
        },
      ]);
      expect("owner" in result.value.snapshotCommit).toBe(false);
      expect("current" in result.value.snapshotCommit).toBe(false);
      expect("ref" in result.value.publication).toBe(false);
      expect("hash" in result.value.publication).toBe(false);
      return;
    }
    if (row.operation === "persist-extra") {
      const result = compilePermissionSnapshotPersistIntentV1(Object.freeze({
        schemaVersion: 1,
        value: legalValue(),
        issue: true,
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "persist-hard-deny") {
      const result = compilePermissionSnapshotPersistIntentV1(Object.freeze({
        schemaVersion: 1,
        value: {
          ...legalValue(),
          hardDeny: digestBinding("hard-deny-corpus-v1", null),
        },
      }));
      expect(result).toEqual(INVALID);
      return;
    }
    if (row.operation === "roundtrip") {
      const persist = persistLegal();
      expect(persist.status).toBe("ok");
      if (persist.status !== "ok") return;
      const got = readPermissionSnapshotExactRefV1(Object.freeze({
        schemaVersion: 1,
        ref: persist.value.publication.candidateRef,
        snapshot: snapshotFromPersist(persist),
      }));
      expect(got.status).toBe("ok");
      if (got.status !== "ok") return;
      expect(got.value).toEqual({
        schemaVersion: 1,
        snapshotVersion: "permission-snapshot-v1",
        ref: persist.value.publication.candidateRef,
        hash: persist.value.publication.contentHash,
        value: persist.value.snapshotCommit.value,
      });
      return;
    }
    const persist = persistLegal();
    expect(persist.status).toBe("ok");
    if (persist.status !== "ok") return;
    const snapshot = snapshotFromPersist(persist);
    const result = readPermissionSnapshotExactRefV1(Object.freeze({
      schemaVersion: 1,
      ref: Object.freeze({
        kind: "permission-snapshot",
        id: `sha256:${"cd".repeat(32)}`,
        revision: 1,
      }),
      snapshot,
    }));
    expect(result).toEqual(INVALID);
  });

  it("repeats persist-intent, keeps empty bindings, and rejects over-bound ruleSets", () => {
    const first = persistLegal();
    const second = persistLegal();
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") return;
    expect(first.value).toEqual(second.value);
    const empty = compilePermissionSnapshotPersistIntentV1(Object.freeze({
      schemaVersion: 1,
      value: Object.freeze({
        ...legalValue(),
        ruleSets: Object.freeze([]),
      }),
    }));
    expect(empty.status).toBe("ok");
    if (empty.status !== "ok") return;
    expect(empty.value.ruleSetBindings).toEqual([]);
    const over = compilePermissionSnapshotPersistIntentV1(Object.freeze({
      schemaVersion: 1,
      value: Object.freeze({
        ...legalValue(),
        ruleSets: Object.freeze(Array.from({ length: 1025 }, (_, index) => digestBinding(
          "permission-rule-set-definition-v1",
          {
            kind: "permission-rule-set",
            id: `rules-${index + 1}`,
            revision: 1,
          },
        ))),
      }),
    }));
    expect(over).toEqual(INVALID);
    const persist = persistLegal();
    expect(persist.status).toBe("ok");
    if (persist.status !== "ok") return;
    expect(readPermissionSnapshotExactRefV1(Object.freeze({
      schemaVersion: 1,
      ref: persist.value.publication.candidateRef,
      snapshot: snapshotFromPersist(persist),
      current: true,
    }))).toEqual(INVALID);
  });
});

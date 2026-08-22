import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { bindPermissionSnapshotCandidateStoreV1 } from "../../../src/policy/application/permission-snapshot-candidate.js";
import { bindPermissionSnapshotServiceV1 } from "../../../src/policy/application/permission-snapshot-service.js";
import { getCurrentHardDenyCorpus } from "../../../src/policy/domain/hard-deny.js";
import { computePermissionSnapshotContentHashV1 } from "../../../src/policy/domain/permission-snapshot-hash.js";
import {
  digestPermissionRuleLayerV1,
  projectRootPermissionSnapshotValueV1,
} from "../../../src/policy/domain/permission-snapshot-project.js";
import { createHostPhysicalCapabilitySourceV1 } from "../../../src/host/physical-capability.js";
import { sha256Digest } from "../../../src/kernel/sha256.js";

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
  fixtureId: "FX-ITEM-12-027";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-12/permission-snapshot-service.v1.json", import.meta.url), "utf8"),
) as Fixture;
const PROJECT_SOURCE = readFileSync(
  new URL("../../../src/policy/domain/permission-snapshot-project.ts", import.meta.url),
  "utf8",
);
const SERVICE_SOURCE = readFileSync(
  new URL("../../../src/policy/application/permission-snapshot-service.ts", import.meta.url),
  "utf8",
);
const PORTS_SOURCE = readFileSync(
  new URL("../../../src/policy/ports/permission-snapshot-sources.ts", import.meta.url),
  "utf8",
);
const TEN_TWO = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-10-hitl-effect-reconcile/work-orders/WO-ITEM-10-002.md",
    import.meta.url,
  ),
  "utf8",
);
const TWELVE_FIVE = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-005.md",
    import.meta.url,
  ),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "issue-legal-null-islands",
  "issue-repeat-same-facts",
  "issue-host-root-changes-hash",
  "issue-present-character",
  "issue-skill-empty-array",
  "issue-source-drift",
  "issue-extra-attach-key",
  "revalidate-after-scripted-inspect",
  "revalidate-unattached",
  "revalidate-replaced",
  "revalidate-revision-change",
  "revalidate-wrong-context-kind",
  "get-unattached-ok",
]);
const COMPOSITION_DIGEST = `sha256:${"ab".repeat(32)}` as const;
const DRIFT_DIGEST = `sha256:${"cd".repeat(32)}` as const;
const OTHER_SNAPSHOT_ID = `sha256:${"ef".repeat(32)}` as const;
const ZERO_EDGE = `sha256:${"00".repeat(32)}` as const;
const TEXT_ENCODER = new TextEncoder();
const LAYER_TAG = "prologue-permission-rule-layer-v1\0";
const COMPOSITION_REF = Object.freeze({
  kind: "agent-resolution-receipt" as const,
  id: "arr_1",
  revision: 1,
});
const CONTEXT_REF = Object.freeze({
  kind: "agent-run" as const,
  id: "run.example",
  revision: 1,
});
const ROOT_A = Object.freeze({
  kind: "authorized-root" as const,
  id: "root:ceiling-a",
  revision: 1,
});
const ROOT_B = Object.freeze({
  kind: "authorized-root" as const,
  id: "root:ceiling-b",
  revision: 1,
});
const CHARACTER_REF = Object.freeze({
  kind: "character" as const,
  id: "character.example",
  revision: 1,
});
const OTHER_SNAPSHOT = Object.freeze({
  kind: "permission-snapshot" as const,
  id: OTHER_SNAPSHOT_ID,
  revision: 1,
});

function concat(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

function u32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, false);
  return out;
}

function frame(bytes: Uint8Array): Uint8Array {
  return concat([u32(bytes.byteLength), bytes]);
}

function independentLayerDigest(source: string): `sha256:${string}` {
  return sha256Digest(concat([
    TEXT_ENCODER.encode(LAYER_TAG),
    frame(TEXT_ENCODER.encode(source)),
    u32(0),
  ]));
}

function makeCodec() {
  return Object.freeze({
    codecId: "permission-snapshot-value-v1",
    codecVersion: 1,
    encode(value: unknown): Uint8Array {
      return new TextEncoder().encode(JSON.stringify(value));
    },
    decode(bytes: Uint8Array): unknown {
      return JSON.parse(new TextDecoder().decode(bytes));
    },
  });
}

function makeCandidatePort() {
  const rows = new Map<string, object>();
  let persistCalls = 0;
  const port = {
    async publish(input: Readonly<{
      snapshotCommit: Readonly<{
        id: string;
        codecId: string;
        codecVersion: number;
        value: unknown;
        inputFingerprint: string;
      }>;
      ruleSetBindings: unknown;
    }>) {
      persistCalls += 1;
      const snapshot = Object.freeze({
        ref: Object.freeze({
          kind: "permission-snapshot" as const,
          id: input.snapshotCommit.id,
          revision: 1 as const,
        }),
        codecId: input.snapshotCommit.codecId,
        codecVersion: input.snapshotCommit.codecVersion,
        value: input.snapshotCommit.value,
        valueDigest: input.snapshotCommit.id,
      });
      const record = Object.freeze({
        snapshot,
        ruleSetBindings: input.ruleSetBindings,
        edgeCount: 0,
        edgeSetDigest: ZERO_EDGE,
      });
      const storeReceipt = Object.freeze({
        ref: snapshot.ref,
        previousRevision: 0,
        revision: 1,
        inputFingerprint: input.snapshotCommit.inputFingerprint,
        valueDigest: input.snapshotCommit.id,
      });
      rows.set(input.snapshotCommit.id, record);
      return Object.freeze({
        storeReceipt,
        edgeCount: 0,
        edgeSetDigest: ZERO_EDGE,
      });
    },
    async get(input: Readonly<{ snapshotRef: Readonly<{ id: string }> }>) {
      const record = rows.get(input.snapshotRef.id);
      if (record === undefined) {
        throw new Error("missing");
      }
      return record;
    },
  };
  return Object.freeze({
    port,
    persistCalls: () => persistCalls,
  });
}

function issueView(overrides: Record<string, unknown> = {}) {
  const contentDigest = overrides.contentDigest === undefined
    ? COMPOSITION_DIGEST
    : overrides.contentDigest;
  return Object.freeze({
    schemaVersion: 1 as const,
    compositionRef: COMPOSITION_REF,
    binding: Object.freeze({
      schemaVersion: 1 as const,
      sourceVersion: "permission-composition-slots-v1",
      sourceRef: COMPOSITION_REF,
      contentDigest,
    }),
    character: Object.prototype.hasOwnProperty.call(overrides, "character")
      ? overrides.character
      : null,
    skill: Object.prototype.hasOwnProperty.call(overrides, "skill") ? overrides.skill : null,
    start: Object.prototype.hasOwnProperty.call(overrides, "start") ? overrides.start : null,
    parent: Object.prototype.hasOwnProperty.call(overrides, "parent") ? overrides.parent : null,
  });
}

function missingCurrentError() {
  return Object.freeze({
    name: "PermissionCurrentError",
    code: "PERMISSION_CURRENT_NOT_FOUND",
    category: "validation",
    retryable: false,
    recovery: "none",
    safeContext: Object.freeze({
      field: "/input/contextRef",
      reasonCode: "not_found",
    }),
  });
}

type InspectMode = "match" | "missing" | "replaced" | "revision-change";

function createHarness(input: Readonly<{
  character?: unknown;
  skill?: unknown;
  start?: unknown;
  parent?: unknown;
  drift?: boolean;
  inspectMode?: InspectMode;
  hostRoot?: typeof ROOT_A | typeof ROOT_B;
}> = {}) {
  const candidate = makeCandidatePort();
  const boundStore = bindPermissionSnapshotCandidateStoreV1(Object.freeze({
    schemaVersion: 1,
    port: candidate.port,
  }));
  if (boundStore.status !== "ok") {
    throw new Error("candidate-bind");
  }
  let compositionCalls = 0;
  let inspectCalls = 0;
  let hostCalls = 0;
  let extraCalls = 0;
  const inspectState: {
    mode: InspectMode;
    currentRef: Readonly<{ kind: "permission-snapshot"; id: string; revision: number }>;
  } = {
    mode: input.inspectMode ?? "match",
    currentRef: OTHER_SNAPSHOT,
  };
  const hostRoot = input.hostRoot ?? ROOT_A;
  const hostSource = createHostPhysicalCapabilitySourceV1(Object.freeze({
    schemaVersion: 1,
    selectedAuthorizedRoot: hostRoot,
  }));
  const composition = {
    async get() {
      compositionCalls += 1;
      if (input.drift && compositionCalls === 2) {
        return Object.freeze({
          status: "ok" as const,
          value: issueView({ contentDigest: DRIFT_DIGEST }),
        });
      }
      const slots: Record<string, unknown> = {};
      if (Object.prototype.hasOwnProperty.call(input, "character")) slots.character = input.character;
      if (Object.prototype.hasOwnProperty.call(input, "skill")) slots.skill = input.skill;
      if (Object.prototype.hasOwnProperty.call(input, "start")) slots.start = input.start;
      if (Object.prototype.hasOwnProperty.call(input, "parent")) slots.parent = input.parent;
      return Object.freeze({
        status: "ok" as const,
        value: issueView(slots),
      });
    },
  };
  const hostPhysical = {
    current() {
      hostCalls += 1;
      return hostSource.current();
    },
  };
  const currentBinding = {
    async inspect() {
      inspectCalls += 1;
      if (inspectState.mode === "missing") {
        throw missingCurrentError();
      }
      return Object.freeze({
        schemaVersion: 1 as const,
        contextRef: CONTEXT_REF,
        currentRef: inspectState.mode === "replaced" ? OTHER_SNAPSHOT : inspectState.currentRef,
        relationRevision: inspectState.mode === "revision-change" ? (inspectCalls === 1 ? 1 : 2) : 1,
      });
    },
    attach() {
      extraCalls += 1;
    },
  };
  const bound = bindPermissionSnapshotServiceV1(Object.freeze({
    schemaVersion: 1,
    composition,
    hostPhysical,
    candidates: boundStore.value,
    currentBinding,
    codec: makeCodec(),
  }));
  return {
    bound,
    persistCalls: candidate.persistCalls,
    compositionCalls: () => compositionCalls,
    inspectCalls: () => inspectCalls,
    hostCalls: () => hostCalls,
    extraCalls: () => extraCalls,
    setInspectCurrent(ref: Readonly<{ kind: "permission-snapshot"; id: string; revision: number }>) {
      inspectState.currentRef = ref;
    },
  };
}

async function caught(run: () => Promise<unknown>): Promise<{
  status: "ok" | "error";
  value?: unknown;
  code?: string;
  name?: string;
}> {
  try {
    const value = await run();
    return { status: "ok", value };
  } catch (error) {
    const record = error as { code?: string; name?: string };
    return { status: "error", code: record.code, name: record.name };
  }
}

describe("WO-ITEM-12-009 permission-snapshot issue/get/revalidate", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-12-027");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const source of [PROJECT_SOURCE, SERVICE_SOURCE, PORTS_SOURCE]) {
      expect(source).not.toContain("agent/");
      expect(source).not.toContain("attach(");
      expect(source).not.toContain("startAgentRunWithPermissionCurrentV1");
      expect(source).not.toContain("new Date");
      expect(source).not.toContain("validateExactRef");
      expect(source).not.toContain("manifestDigest");
      expect(source).not.toContain("https://");
      expect(source).not.toContain("fetch(");
    }
    expect(SERVICE_SOURCE).toContain("Function.prototype.bind");
    expect(SERVICE_SOURCE).toContain("getCurrentHardDenyCorpus");
    expect(PROJECT_SOURCE).toContain("digestPermissionRuleLayerV1");
    expect(PROJECT_SOURCE).toContain("prologue-permission-rule-layer-v1");
    expect(PROJECT_SOURCE).not.toContain("computePermissionSnapshotContentHashV1");
  });

  it("empty-layer digest matches an independent encoder", () => {
    for (const source of ["managed", "user", "project", "runtime"] as const) {
      const independent = independentLayerDigest(source);
      const produced = digestPermissionRuleLayerV1(Object.freeze({
        source,
        rules: Object.freeze([]),
      }));
      expect(produced.status).toBe("ok");
      if (produced.status !== "ok") return;
      expect(produced.value).toBe(independent);
      expect(independent.startsWith("sha256:")).toBe(true);
      expect(independent.length).toBe(71);
    }
    expect(independentLayerDigest("managed")).not.toBe(independentLayerDigest("user"));
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    if (row.operation === "issue-present-character") {
      const harness = createHarness({ character: CHARACTER_REF });
      expect(harness.bound.status).toBe("ok");
      if (harness.bound.status !== "ok") return;
      const result = await caught(() => harness.bound.value.issue(Object.freeze({
        schemaVersion: 1,
        compositionRef: COMPOSITION_REF,
      })));
      expect(result.status).toBe(row.expected.status);
      expect(result.code).toBe(row.expected.code);
      expect(result.name).toBe("PermissionSnapshotError");
      expect(harness.persistCalls()).toBe(0);
      expect(harness.inspectCalls()).toBe(0);
      return;
    }

    if (row.operation === "issue-skill-empty-array") {
      const harness = createHarness({ skill: Object.freeze([]) });
      expect(harness.bound.status).toBe("ok");
      if (harness.bound.status !== "ok") return;
      const result = await caught(() => harness.bound.value.issue(Object.freeze({
        schemaVersion: 1,
        compositionRef: COMPOSITION_REF,
      })));
      expect(result.status).toBe(row.expected.status);
      expect(result.code).toBe(row.expected.code);
      expect(result.code).not.toBe("PERMISSION_SNAPSHOT_SOURCE_UNAVAILABLE");
      expect(harness.persistCalls()).toBe(0);
      return;
    }

    if (row.operation === "issue-source-drift") {
      const harness = createHarness({ drift: true });
      expect(harness.bound.status).toBe("ok");
      if (harness.bound.status !== "ok") return;
      const result = await caught(() => harness.bound.value.issue(Object.freeze({
        schemaVersion: 1,
        compositionRef: COMPOSITION_REF,
      })));
      expect(result.status).toBe(row.expected.status);
      expect(result.code).toBe(row.expected.code);
      expect(harness.persistCalls()).toBe(0);
      return;
    }

    if (row.operation === "issue-extra-attach-key") {
      const harness = createHarness();
      expect(harness.bound.status).toBe("ok");
      if (harness.bound.status !== "ok") return;
      const result = await caught(() => harness.bound.value.issue(Object.freeze({
        schemaVersion: 1,
        compositionRef: COMPOSITION_REF,
        attach: true,
      })));
      expect(result.status).toBe(row.expected.status);
      expect(result.code).toBe(row.expected.code);
      expect(harness.persistCalls()).toBe(0);
      expect(harness.inspectCalls()).toBe(0);
      expect(harness.extraCalls()).toBe(0);
      return;
    }

    if (row.operation === "revalidate-wrong-context-kind") {
      const harness = createHarness();
      expect(harness.bound.status).toBe("ok");
      if (harness.bound.status !== "ok") return;
      const issued = await harness.bound.value.issue(Object.freeze({
        schemaVersion: 1,
        compositionRef: COMPOSITION_REF,
      }));
      const beforeInspect = harness.inspectCalls();
      const result = await caught(() => harness.bound.value.revalidate(Object.freeze({
        schemaVersion: 1,
        contextRef: Object.freeze({
          kind: "session",
          id: "session.example",
          revision: 1,
        }),
        ref: issued.candidateRef,
      })));
      expect(result.status).toBe(row.expected.status);
      expect(result.code).toBe(row.expected.code);
      expect(harness.inspectCalls()).toBe(beforeInspect);
      return;
    }

    const harness = createHarness(
      row.operation === "issue-host-root-changes-hash"
        ? { hostRoot: ROOT_A }
        : row.operation === "revalidate-unattached"
          ? { inspectMode: "missing" }
          : row.operation === "revalidate-replaced"
            ? { inspectMode: "replaced" }
            : row.operation === "revalidate-revision-change"
              ? { inspectMode: "revision-change" }
              : {},
    );
    expect(harness.bound.status).toBe("ok");
    if (harness.bound.status !== "ok") return;
    expect(Object.keys(harness.bound.value)).toEqual(["issue", "get", "revalidate"]);

    const issued = await harness.bound.value.issue(Object.freeze({
      schemaVersion: 1,
      compositionRef: COMPOSITION_REF,
    }));
    expect(issued.schemaVersion).toBe(1);
    expect(issued.publicationVersion).toBe("permission-snapshot-publication-v1");
    expect(issued.candidateRef.kind).toBe("permission-snapshot");
    expect(issued.candidateRef.revision).toBe(1);
    expect(issued.candidateRef.id).toBe(issued.contentHash);
    expect(harness.inspectCalls()).toBe(0);
    expect(harness.extraCalls()).toBe(0);

    const got = await harness.bound.value.get(Object.freeze({
      schemaVersion: 1,
      ref: issued.candidateRef,
    }));
    expect(got.schemaVersion).toBe(1);
    expect(got.snapshotVersion).toBe("permission-snapshot-v1");
    expect(got.ref).toEqual(issued.candidateRef);
    expect(got.hash).toBe(issued.contentHash);
    expect(Object.prototype.hasOwnProperty.call(got, "current")).toBe(false);
    expect(got.value.islands.character.length).toBe(0);
    expect(got.value.islands.skill.length).toBe(0);
    expect(got.value.islands.subagent.length).toBe(0);
    expect(got.value.parent).toBeNull();
    expect(got.value.startInputOverride).toBeNull();
    expect(got.value.sandboxMode).toBe("read_only");
    expect(got.value.approvalPolicy).toBe("untrusted");
    expect(got.value.ruleSets).toEqual([]);
    expect(got.value.ruleLayers.managed).toBe(independentLayerDigest("managed"));
    expect(got.value.ruleLayers.user).toBe(independentLayerDigest("user"));
    expect(got.value.ruleLayers.project).toBe(independentLayerDigest("project"));
    expect(got.value.ruleLayers.runtime).toBe(independentLayerDigest("runtime"));
    const hashed = computePermissionSnapshotContentHashV1(Object.freeze({
      schemaVersion: 1,
      value: got.value,
    }));
    expect(hashed.status).toBe("ok");
    if (hashed.status !== "ok") return;
    expect(hashed.value.hash).toBe(issued.candidateRef.id);
    expect(hashed.value.hash).toBe(got.hash);
    expect(harness.inspectCalls()).toBe(0);

    if (row.operation === "issue-legal-null-islands") {
      expect(row.expected.status).toBe("ok");
      const projected = projectRootPermissionSnapshotValueV1(Object.freeze({
        schemaVersion: 1,
        compositionBinding: got.value.composition,
        character: null,
        skill: null,
        start: null,
        parent: null,
        hostPhysicalCapability: got.value.hostPhysicalCapability,
        hardDeny: Object.freeze({
          schemaVersion: 1,
          sourceVersion: getCurrentHardDenyCorpus().sourceVersion,
          sourceRef: null,
          contentDigest: getCurrentHardDenyCorpus().contentDigest,
        }),
      }));
      expect(projected.status).toBe("ok");
      return;
    }

    if (row.operation === "issue-repeat-same-facts") {
      const second = await harness.bound.value.issue(Object.freeze({
        schemaVersion: 1,
        compositionRef: COMPOSITION_REF,
      }));
      expect(second.candidateRef).toEqual(issued.candidateRef);
      expect(second.contentHash).toBe(issued.contentHash);
      return;
    }

    if (row.operation === "issue-host-root-changes-hash") {
      const other = createHarness({ hostRoot: ROOT_B });
      expect(other.bound.status).toBe("ok");
      if (other.bound.status !== "ok") return;
      const changed = await other.bound.value.issue(Object.freeze({
        schemaVersion: 1,
        compositionRef: COMPOSITION_REF,
      }));
      expect(changed.contentHash).not.toBe(issued.contentHash);
      return;
    }

    if (row.operation === "get-unattached-ok") {
      expect(row.expected.status).toBe("ok");
      expect(harness.inspectCalls()).toBe(0);
      return;
    }

    harness.setInspectCurrent(issued.candidateRef);
    const result = await caught(() => harness.bound.value.revalidate(Object.freeze({
      schemaVersion: 1,
      contextRef: CONTEXT_REF,
      ref: issued.candidateRef,
    })));
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.code).toBe(row.expected.code);
      expect(result.code).not.toBe("PERMISSION_SNAPSHOT_INTEGRITY_INVALID");
      expect(result.name).toBe("PermissionSnapshotError");
      return;
    }
    const verified = result.value as {
      schemaVersion: 1;
      snapshotVersion: string;
      ref: { kind: string; id: string; revision: number };
      hash: string;
    };
    expect(Object.keys(verified)).toEqual(["schemaVersion", "snapshotVersion", "ref", "hash"]);
    expect(verified.schemaVersion).toBe(1);
    expect(verified.snapshotVersion).toBe("permission-snapshot-v1");
    expect(verified.hash).toBe(verified.ref.id);
    expect(verified.ref).toEqual(issued.candidateRef);
    expect(verified.hash).toBe(issued.contentHash);
  });

  it("rejects factory extra keys, accessors, and non-Object.prototype", () => {
    const harness = createHarness();
    expect(harness.bound.status).toBe("ok");
    if (harness.bound.status !== "ok") return;
    const extra = bindPermissionSnapshotServiceV1(Object.freeze({
      schemaVersion: 1,
      composition: { get: async () => undefined },
      hostPhysical: { current: () => undefined },
      candidates: harness.bound.value,
      currentBinding: { inspect: async () => undefined },
      codec: makeCodec(),
      list: true,
    }));
    expect(extra).toEqual({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });
    class InputClass {
      schemaVersion = 1;
      composition = { get: async () => undefined };
      hostPhysical = { current: () => undefined };
      candidates = harness.bound.value;
      currentBinding = { inspect: async () => undefined };
      codec = makeCodec();
    }
    expect(bindPermissionSnapshotServiceV1(new InputClass())).toEqual({
      status: "error",
      code: "RUNTIME_OPTIONS_INVALID",
    });
  });

  it("keeps 10-002 / 12-005 pages blocked and BLOCK-10-002-02 open", () => {
    expect(TEN_TWO).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(TEN_TWO).toMatch(/\| 执行状态 \| `blocked` \|/);
    expect(TEN_TWO).toContain("BLOCK-10-002-02");
    expect(TWELVE_FIVE).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(TWELVE_FIVE).toMatch(/\| 执行状态 \| `blocked` \|/);
  });
});

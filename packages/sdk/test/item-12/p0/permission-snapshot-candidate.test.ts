import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { bindPermissionSnapshotCandidateStoreV1 } from "../../../src/policy/application/permission-snapshot-candidate.js";
import { getCurrentHardDenyCorpus } from "../../../src/policy/domain/hard-deny.js";
import {
  compilePermissionSnapshotPersistIntentV1,
  readPermissionSnapshotExactRefV1,
} from "../../../src/policy/domain/permission-snapshot-content.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "bind-ok" | "compile-fail" | "get-miss" | "extra-key" | "bind-capture";
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-12-023";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-12/permission-snapshot-candidate.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/policy/application/permission-snapshot-candidate.ts", import.meta.url),
  "utf8",
);
const TWELVE_NINE = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-009.md",
    import.meta.url,
  ),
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
const THREE_TWELVE = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md",
    import.meta.url,
  ),
  "utf8",
);
const FIVE_EIGHT = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md",
    import.meta.url,
  ),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "bind-ok",
  "compile-fail",
  "get-miss",
  "extra-key",
  "bind-capture",
]);
const DIGEST = `sha256:${"ab".repeat(32)}` as const;
const MISSING = `sha256:${"cd".repeat(32)}` as const;
const ZERO_EDGE = `sha256:${"00".repeat(32)}` as const;
const INVALID = Object.freeze({ status: "error", code: "SNAPSHOT_INVALID" });
const BIND_INVALID = Object.freeze({ status: "error", code: "RUNTIME_OPTIONS_INVALID" });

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

function legalValue() {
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
    sandboxMode: "read_only" as const,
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

function persistRaw() {
  return Object.freeze({
    schemaVersion: 1,
    value: legalValue(),
  });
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

function makePort() {
  const rows = new Map<string, object>();
  const receipts = new Map<string, object>();
  let publishCalls = 0;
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
      publishCalls += 1;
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
      receipts.set(input.snapshotCommit.id, storeReceipt);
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
    publishCalls: () => publishCalls,
    receiptFor: (id: string) => receipts.get(id),
  });
}

function bindStore(port: object) {
  return bindPermissionSnapshotCandidateStoreV1({
    schemaVersion: 1,
    port,
  });
}

describe("WO-ITEM-12-009-D permission-snapshot candidate persist/get", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-12-023");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    expect(SOURCE).toContain("compilePermissionSnapshotPersistIntentV1");
    expect(SOURCE).toContain("readPermissionSnapshotExactRefV1");
    expect(SOURCE).toContain("publish");
    expect(SOURCE).toContain("get");
    expect(SOURCE).toContain("Function.prototype.bind");
    expect(SOURCE).not.toContain("issue(");
    expect(SOURCE).not.toContain("attach");
    expect(SOURCE).not.toContain("revalidate");
    expect(SOURCE).not.toContain("proposePendingTransitionV1");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("queryDigest");
    expect(SOURCE).not.toContain("createHmac");
    expect(SOURCE).not.toContain("HMAC");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("tauri");
    expect(SOURCE).not.toContain("sqlite");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    if (row.operation === "extra-key") {
      const result = bindPermissionSnapshotCandidateStoreV1(Object.freeze({
        schemaVersion: 1,
        list: true,
      }));
      expect(Object.isFrozen(result)).toBe(true);
      expect(result).toEqual(BIND_INVALID);
      expect(Object.keys(result)).toEqual(["status", "code"]);
      return;
    }

    const harness = makePort();
    const bound = bindStore(harness.port);
    expect(bound.status).toBe("ok");
    if (bound.status !== "ok") return;
    expect(Object.isFrozen(bound)).toBe(true);
    expect(Object.isFrozen(bound.value)).toBe(true);
    expect(Object.keys(bound.value)).toEqual(["persist", "get"]);
    expect(typeof bound.value.persist).toBe("function");
    expect(typeof bound.value.get).toBe("function");

    if (row.operation === "compile-fail") {
      const result = await bound.value.persist(Object.freeze({
        schemaVersion: 1,
        value: Object.freeze({}),
      }));
      expect(result).toEqual(INVALID);
      expect(harness.publishCalls()).toBe(0);
      return;
    }

    if (row.operation === "get-miss") {
      const missing = await bound.value.get(Object.freeze({
        schemaVersion: 1,
        ref: Object.freeze({
          kind: "permission-snapshot",
          id: MISSING,
          revision: 1,
        }),
        codec: makeCodec(),
      }));
      expect(missing).toEqual(INVALID);
      expect(harness.publishCalls()).toBe(0);
      return;
    }

    if (row.operation === "bind-capture") {
      harness.port.publish = async () => {
        throw new Error("mutated-publish");
      };
      harness.port.get = async () => {
        throw new Error("mutated-get");
      };
    }

    const raw = persistRaw();
    const compiled = compilePermissionSnapshotPersistIntentV1(raw);
    const persisted = await bound.value.persist(raw);
    expect(compiled.status).toBe("ok");
    expect(persisted.status).toBe("ok");
    if (compiled.status !== "ok" || persisted.status !== "ok") return;
    expect(Object.isFrozen(persisted)).toBe(true);
    expect(Object.isFrozen(persisted.value)).toBe(true);
    expect(Object.keys(persisted.value)).toEqual(["publication", "storeReceipt"]);
    expect(persisted.value.publication).toEqual(compiled.value.publication);
    expect(persisted.value.storeReceipt).toBe(harness.receiptFor(compiled.value.publication.contentHash));

    const got = await bound.value.get(Object.freeze({
      schemaVersion: 1,
      ref: compiled.value.publication.candidateRef,
      codec: makeCodec(),
    }));
    const standalone = readPermissionSnapshotExactRefV1(Object.freeze({
      schemaVersion: 1,
      ref: compiled.value.publication.candidateRef,
      snapshot: snapshotFromPersist(compiled),
    }));
    expect(got).toEqual(standalone);
    expect(got.status).toBe("ok");
    if (got.status !== "ok") return;
    expect(got.value).toEqual({
      schemaVersion: 1,
      snapshotVersion: "permission-snapshot-v1",
      ref: compiled.value.publication.candidateRef,
      hash: compiled.value.publication.contentHash,
      value: compiled.value.snapshotCommit.value,
    });
  });

  it("rejects accessor, Date, title, current, extra keys, and non-Object.prototype", () => {
    const harness = makePort();
    const accessor = {
      schemaVersion: 1,
      port: harness.port,
    };
    Object.defineProperty(accessor, "schemaVersion", {
      enumerable: true,
      get(): number {
        return 1;
      },
    });
    const portAccessor = {
      schemaVersion: 1,
      port: {},
    };
    Object.defineProperty(portAccessor.port, "publish", {
      enumerable: true,
      get() {
        return harness.port.publish;
      },
    });
    Object.defineProperty(portAccessor.port, "get", {
      enumerable: true,
      value: harness.port.get,
    });
    class InputClass {
      schemaVersion = 1;
      port = harness.port;
    }
    const nullPrototype = Object.assign(Object.create(null) as Record<string, unknown>, {
      schemaVersion: 1,
      port: harness.port,
    });
    const symbol = {
      schemaVersion: 1,
      port: harness.port,
    };
    Object.defineProperty(symbol, Symbol("extra"), { enumerable: true, value: true });
    const exploding = new Proxy(
      { schemaVersion: 1, port: harness.port },
      {
        ownKeys(): never {
          throw new Error("raw-proxy-canary");
        },
      },
    );
    for (const input of [
      accessor,
      portAccessor,
      new InputClass(),
      nullPrototype,
      symbol,
      exploding,
      { schemaVersion: 1, port: harness.port, title: "mock" },
      { schemaVersion: 1, port: harness.port, Date: 1 },
      { schemaVersion: 1, port: harness.port, current: true },
      { schemaVersion: 2, port: harness.port },
      { schemaVersion: 1 },
      { schemaVersion: 1, port: { publish: harness.port.publish } },
      { schemaVersion: 1, port: new Date() },
      null,
      [],
      1,
    ]) {
      expect(bindPermissionSnapshotCandidateStoreV1(input)).toEqual(BIND_INVALID);
    }
  });

  it("maps Port throw and non-object receipt to SNAPSHOT_INVALID", async () => {
    const throwing = {
      async publish() {
        throw new Error("port-throw");
      },
      async get() {
        throw new Error("port-throw");
      },
    };
    const boundThrow = bindStore(throwing);
    expect(boundThrow.status).toBe("ok");
    if (boundThrow.status !== "ok") return;
    expect(await boundThrow.value.persist(persistRaw())).toEqual(INVALID);

    const nonObject = {
      async publish() {
        return 1;
      },
      async get() {
        return "missing";
      },
    };
    const boundNonObject = bindStore(nonObject);
    expect(boundNonObject.status).toBe("ok");
    if (boundNonObject.status !== "ok") return;
    expect(await boundNonObject.value.persist(persistRaw())).toEqual(INVALID);
    expect(await boundNonObject.value.get(Object.freeze({
      schemaVersion: 1,
      ref: Object.freeze({
        kind: "permission-snapshot",
        id: MISSING,
        revision: 1,
      }),
      codec: makeCodec(),
    }))).toEqual(INVALID);
  });

  it("keeps 12-009 / 10-002 / 12-005 / 03-012 / 05-008 pages blocked", () => {
    expect(TWELVE_NINE).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(TWELVE_NINE).toMatch(/\| 执行状态 \| `blocked` \|/);
    expect(TEN_TWO).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(TEN_TWO).toMatch(/\| 执行状态 \| `blocked` \|/);
    expect(TEN_TWO).toContain("BLOCK-10-002-02");
    expect(TWELVE_FIVE).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(TWELVE_FIVE).toMatch(/\| 执行状态 \| `blocked` \|/);
    expect(THREE_TWELVE).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(THREE_TWELVE).toMatch(/\| 执行状态 \| `blocked` \|/);
    expect(FIVE_EIGHT).toMatch(/\| 设计状态 \| `incomplete` \|/);
    expect(FIVE_EIGHT).toMatch(/\| 执行状态 \| `blocked` \|/);
  });
});

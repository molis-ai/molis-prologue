import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { AtomicStorePort } from "../../../src/host/contract.js";
import type { ExactRef, OwnerScope } from "../../../src/kernel/identity.js";
import { sha256Digest } from "../../../src/kernel/sha256.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";
import { createVirtualClock } from "../../../src/testing/virtual-clock.js";
import {
  createToolAdminRegistration,
  createToolFreezeService,
} from "../../../src/tool/admin-registration.js";
import { freezeModelToolBundleV1 } from "../../../src/tool/application/freeze-model-tool-bundle.js";
import type { CanonicalToolManifestV1 } from "../../../src/tool/domain/tool-manifest.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation:
    | "freeze-ok"
    | "extra"
    | "stale-fingerprint"
    | "empty-tools"
    | "duplicate-ref"
    | "tombstone";
  extraKey?: string;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-14-021";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

type CompiledSchemaFixture = Readonly<{
  cases: readonly Readonly<{ caseId: string; input: unknown }>[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-14/frozen-model-tool-bundle.v1.json", import.meta.url), "utf8"),
) as Fixture;
const COMPILED_SCHEMA_FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-05/compiled-schema-v1.json", import.meta.url), "utf8"),
) as CompiledSchemaFixture;
const SOURCE = readFileSync(
  new URL("../../../src/tool/application/freeze-model-tool-bundle.ts", import.meta.url),
  "utf8",
);
const ADMIN_SOURCE = readFileSync(
  new URL("../../../src/tool/admin-registration.ts", import.meta.url),
  "utf8",
);
const TWO = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-002.md",
    import.meta.url,
  ),
  "utf8",
);
const THREE_TEN = readFileSync(
  new URL(
    "../../../../../docs/items/ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010.md",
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
  "freeze-ok",
  "extra-origin",
  "extra-callback",
  "extra-date",
  "extra-execute",
  "fingerprint-mismatch",
  "empty-tools",
  "duplicate-ref",
  "tombstone-stale",
]);

const TEXT_ENCODER = new TextEncoder();
const OWNER: OwnerScope = Object.freeze({
  appId: "prologue.test",
  ownerSubjectId: "owner.item14.freeze",
});
const STORE_EPOCH = sha256Digest(TEXT_ENCODER.encode("item-14-frozen-tool-bundle-store"));
const CLOCK_SEED = sha256Digest(TEXT_ENCODER.encode("item-14-frozen-tool-bundle-clock"));
const CONTEXT = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc" as const;
const WRONG_FP = "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd" as const;
const SESSION_REF = Object.freeze({
  kind: "session" as const,
  id: "session:item14-freeze",
  revision: 1,
});
const OPERATION_REF = Object.freeze({
  kind: "operation" as const,
  id: "operation:item14-freeze",
  revision: 1,
});
const FP_A = "sha256:0000000000000000000000000000000000000000000000000000000000000001" as const;

function compiledSchemaInput(caseId: string): unknown {
  const row = COMPILED_SCHEMA_FIXTURE.cases.find((entry) => entry.caseId === caseId);
  if (row === undefined) throw new Error(`missing compiled schema case ${caseId}`);
  return row.input;
}

const SCHEMA_NULL = compiledSchemaInput("valid-scalar-null") as CanonicalToolManifestV1["inputSchema"];
const MANIFEST_MIN = Object.freeze({
  schemaVersion: 1 as const,
  id: "tool.example",
  semanticVersion: "1.0.0",
  title: "Example",
  inputSchema: SCHEMA_NULL,
  outputSchema: SCHEMA_NULL,
  effectClass: "safe_read" as const,
  timeoutMs: 1000,
  concurrency: Object.freeze({ kind: "parallel" as const }),
  requiredCapabilities: Object.freeze([] as const),
  implementationKey: "tool-example",
  implementationFingerprint: FP_A,
});

type Counts = { freeze: number; resolveForUse: number };

function wrapFreeze(
  inner: ReturnType<typeof createToolFreezeService>,
  counts: Counts,
): object {
  return Object.freeze({
    freeze: async (payload: unknown) => {
      counts.freeze += 1;
      return inner.freeze(payload as never);
    },
    resolveForUse: async (payload: unknown) => {
      counts.resolveForUse += 1;
      return inner.resolveForUse(payload as never);
    },
  });
}

function createEnv() {
  const inner = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  const virtual = createVirtualClock({
    schemaVersion: 1,
    seed: CLOCK_SEED,
    wallTimeMs: 1_700_000_000_000,
    monotonicMs: 1_000,
  });
  const clock = Object.freeze({
    now() {
      virtual.advanceBy(1);
      return virtual.now();
    },
  });
  const store: AtomicStorePort = inner;
  const admin = createToolAdminRegistration({ owner: OWNER, store, clock });
  const freezeService = createToolFreezeService({ owner: OWNER, store, clock });
  const counts: Counts = { freeze: 0, resolveForUse: 0 };
  return Object.freeze({
    admin,
    freezeService,
    freeze: wrapFreeze(freezeService, counts),
    counts,
    store,
    clock,
  });
}

async function plantTool(admin: ReturnType<typeof createToolAdminRegistration>) {
  const snapshot = await admin.create({
    definition: MANIFEST_MIN,
    idempotencyKey: "tool:create:example",
  });
  return Object.freeze({
    ref: snapshot.ref,
    fingerprint: snapshot.fingerprint,
  });
}

function legalInput(
  freeze: object,
  tool: Readonly<{ ref: ExactRef<"tool">; fingerprint: `sha256:${string}` }>,
  extra?: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const root: Record<string, unknown> = {
    freeze,
    sessionRef: SESSION_REF,
    operationRef: OPERATION_REF,
    tools: Object.freeze([
      Object.freeze({
        ref: tool.ref,
        expectedFingerprint: tool.fingerprint,
      }),
    ]),
    capabilityContextDigest: CONTEXT,
    idempotencyKey: "tool:freeze:example",
  };
  if (extra) {
    for (const [key, value] of Object.entries(extra)) {
      root[key] = value;
    }
  }
  return root;
}

describe("WO-ITEM-14-002 leftover FrozenModelToolBundleV1", () => {
  it("covers required fixture ids", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-14-021");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("SOURCE calls shipped freeze/resolveForUse and does not wrap createAdminFreezeService", () => {
    expect(SOURCE).toContain("freezeModelToolBundleV1");
    expect(SOURCE).toContain("host.freeze(");
    expect(SOURCE).toContain("host.resolveForUse(");
    expect(SOURCE).toContain("MODEL_TOOL_DEFINITION_STALE");
    expect(SOURCE).not.toContain("createAdminFreezeService");
    expect(SOURCE).not.toContain("Date.now");
    expect(ADMIN_SOURCE).toContain("createToolFreezeService");
    expect(ADMIN_SOURCE).toContain("createAdminFreezeService");
    expect(TWO).toContain("FrozenModelToolBundleV1");
    expect(TWO).toContain("不得新建 `002-A`");
    expect(THREE_TEN).toMatch(/设计状态 \| `incomplete`/);
    expect(THREE_TEN).toMatch(/执行状态 \| `blocked`/);
    expect(TWELVE_FIVE).toMatch(/设计状态 \| `incomplete`/);
    expect(TWELVE_FIVE).toMatch(/执行状态 \| `blocked`/);
  });

  it("does not invent letter WO-ITEM-14-002-A", () => {
    expect(() =>
      readFileSync(
        new URL(
          "../../../../../docs/items/ITEM-14-tool-runtime/work-orders/WO-ITEM-14-002-A.md",
          import.meta.url,
        ),
        "utf8",
      ),
    ).toThrow();
  });

  for (const row of FIXTURE.cases) {
    it(row.id, async () => {
      const env = createEnv();
      const planted = await plantTool(env.admin);
      if (row.operation === "freeze-ok") {
        const result = await freezeModelToolBundleV1(legalInput(env.freeze, planted));
        expect(result.status).toBe("ok");
        if (result.status !== "ok") return;
        expect(env.counts.freeze).toBe(1);
        expect(env.counts.resolveForUse).toBe(1);
        expect(result.value.schemaVersion).toBe(1);
        expect(result.value.entries).toHaveLength(1);
        const entry = result.value.entries[0];
        expect(entry?.name).toBe("tool.example");
        expect(entry?.description).toBe("Example");
        expect(entry?.snapshotDigest).toBe(planted.fingerprint);
        expect(entry && "attachment" in entry).toBe(false);
        expect(Object.keys(result.value)).toEqual([
          "schemaVersion",
          "bundleRef",
          "receiptDigest",
          "capabilityContextDigest",
          "entries",
        ]);
        return;
      }
      if (row.operation === "extra") {
        const result = await freezeModelToolBundleV1(
          legalInput(env.freeze, planted, { [row.extraKey ?? "origin"]: "x" }),
        );
        expect(result).toEqual({ status: "error", code: "TOOL_INPUT_INVALID" });
        expect(env.counts.freeze).toBe(0);
        expect(env.counts.resolveForUse).toBe(0);
        return;
      }
      if (row.operation === "stale-fingerprint") {
        const result = await freezeModelToolBundleV1(
          legalInput(env.freeze, { ref: planted.ref, fingerprint: WRONG_FP }),
        );
        expect(result).toEqual({ status: "error", code: "MODEL_TOOL_DEFINITION_STALE" });
        expect(env.counts.freeze).toBe(1);
        expect(env.counts.resolveForUse).toBe(0);
        return;
      }
      if (row.operation === "empty-tools") {
        const input = legalInput(env.freeze, planted);
        input.tools = Object.freeze([]);
        const result = await freezeModelToolBundleV1(input);
        expect(result).toEqual({ status: "error", code: "TOOL_INPUT_INVALID" });
        expect(env.counts.freeze).toBe(0);
        return;
      }
      if (row.operation === "duplicate-ref") {
        const input = legalInput(env.freeze, planted);
        input.tools = Object.freeze([
          Object.freeze({ ref: planted.ref, expectedFingerprint: planted.fingerprint }),
          Object.freeze({ ref: planted.ref, expectedFingerprint: planted.fingerprint }),
        ]);
        const result = await freezeModelToolBundleV1(input);
        expect(result).toEqual({ status: "error", code: "TOOL_INPUT_INVALID" });
        expect(env.counts.freeze).toBe(0);
        return;
      }
      await env.admin.delete({
        ref: planted.ref,
        expectedRevision: planted.ref.revision,
        idempotencyKey: "tool:delete:example",
      });
      const result = await freezeModelToolBundleV1(legalInput(env.freeze, planted));
      expect(result).toEqual({ status: "error", code: "MODEL_TOOL_DEFINITION_STALE" });
      expect(env.counts.freeze).toBe(1);
      expect(env.counts.resolveForUse).toBe(0);
    });
  }
});

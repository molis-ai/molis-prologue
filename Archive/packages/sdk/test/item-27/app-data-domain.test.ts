import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  createRegisteredAppDataCollectionSnapshotV1,
  projectAppDataCollectionAdminStateV1,
  reduceAppDataCollectionStateV1,
  validateCanonicalAppDataCollectionDefinitionV1,
} from "../../src/app-data/core/domain/collection.js";
import { canonicalizeAppDataRecordCommandV1 } from "../../src/app-data/core/domain/commands.js";
import {
  inspectAppDataRecordVisibilityV1,
  reduceAppDataRecordV1,
  validateAppDataRecordEnvelopeV1,
} from "../../src/app-data/core/domain/record.js";

type FixtureExpected =
  | Readonly<{
    status: "ok";
    fingerprints: Readonly<Record<string, string>>;
    nextState?: string;
    nextRevision?: number;
  }>
  | Readonly<{
    status: "error";
    code: string;
    issuePath?: string;
  }>;

type FixtureRow = Readonly<{
  id: string;
  kind: "definition" | "collection-transition" | "record-command" | "record-reduce" | "visibility";
  input: unknown;
  expected: FixtureExpected;
}>;

type FixtureFile = Readonly<{
  schemaVersion: 1;
  fixtureId: string;
  rows: readonly FixtureRow[];
}>;

const collectionFixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/collection-v1.json", "utf8"),
) as FixtureFile;
const migrationFixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/schema-migration-chain.json", "utf8"),
) as FixtureFile;
const recordFixture = JSON.parse(
  readFileSync("packages/sdk/test/item-27/fixtures/corrupt-records.json", "utf8"),
) as FixtureFile;

const OWNER = Object.freeze({ appId: "app.item27.fx", ownerSubjectId: "owner.item27.fx.001" });
const CLOCK0 = 1700000000000;
const SCHEMA_OBJECT = (
  collectionFixture.rows.find((row) => row.id === "DEF-01-metadata-v1-empty-chain")?.input as
    | { metadataSchema: unknown }
    | undefined
)?.metadataSchema;

function runRow(row: FixtureRow) {
  if (row.kind === "definition") return validateCanonicalAppDataCollectionDefinitionV1(row.input);
  if (row.kind === "collection-transition") return reduceAppDataCollectionStateV1(row.input);
  if (row.kind === "record-command") return canonicalizeAppDataRecordCommandV1(row.input);
  if (row.kind === "record-reduce") return reduceAppDataRecordV1(row.input);
  return inspectAppDataRecordVisibilityV1(row.input);
}

function fingerprintOf(result: ReturnType<typeof runRow>, key: string): string | undefined {
  if (result.status !== "ok") return undefined;
  const value = result.value as Record<string, unknown>;
  if (key === "definitionFingerprint" && typeof value.definitionFingerprint === "string") {
    return value.definitionFingerprint;
  }
  if (key === "transitionFingerprint" && typeof value.transitionFingerprint === "string") {
    return value.transitionFingerprint;
  }
  if (key === "commandFingerprint" && typeof value.commandFingerprint === "string") {
    return value.commandFingerprint;
  }
  if (key === "recordFingerprint") {
    if (typeof value.recordFingerprint === "string") return value.recordFingerprint;
    const next = value.next as { recordFingerprint?: string } | undefined;
    const envelope = value.envelope as { recordFingerprint?: string } | undefined;
    return next?.recordFingerprint ?? envelope?.recordFingerprint;
  }
  return undefined;
}

function assertRow(row: FixtureRow): void {
  const result = runRow(row);
  if (row.expected.status === "ok") {
    expect(result.status, row.id).toBe("ok");
    if (result.status !== "ok") return;
    for (const [key, digest] of Object.entries(row.expected.fingerprints)) {
      expect(fingerprintOf(result, key), `${row.id}:${key}`).toBe(digest);
    }
    if (row.expected.nextState !== undefined) {
      const value = result.value as { next?: { state?: string } };
      expect(value.next?.state, `${row.id}:nextState`).toBe(row.expected.nextState);
    }
    if (row.expected.nextRevision !== undefined) {
      const value = result.value as { next?: { ref?: { revision?: number } } };
      expect(value.next?.ref?.revision, `${row.id}:nextRevision`).toBe(row.expected.nextRevision);
    }
    return;
  }
  expect(result.status, row.id).toBe("error");
  if (result.status !== "error") return;
  expect(result.error.code, row.id).toBe(row.expected.code);
  expect(result.error.message, row.id).toBe(row.expected.code);
  expect(result.error.stack, row.id).toBeUndefined();
  if (row.expected.issuePath !== undefined) {
    expect(result.error.issue?.path, `${row.id}:issuePath`).toBe(row.expected.issuePath);
  }
}

function definitionFromFixture(): unknown {
  return collectionFixture.rows.find((row) => row.id === "DEF-01-metadata-v1-empty-chain")?.input;
}

describe("FX-ITEM-27-001 collection-v1", () => {
  test("fixture header", () => {
    expect(collectionFixture.schemaVersion).toBe(1);
    expect(collectionFixture.fixtureId).toBe("FX-ITEM-27-001");
  });
  for (const row of collectionFixture.rows) {
    test(row.id, () => {
      assertRow(row);
    });
  }
});

describe("FX-ITEM-27-003 schema-migration-chain", () => {
  test("fixture header", () => {
    expect(migrationFixture.schemaVersion).toBe(1);
    expect(migrationFixture.fixtureId).toBe("FX-ITEM-27-003");
  });
  for (const row of migrationFixture.rows) {
    test(row.id, () => {
      assertRow(row);
    });
  }
});

describe("FX-ITEM-27-004 corrupt-records", () => {
  test("fixture header", () => {
    expect(recordFixture.schemaVersion).toBe(1);
    expect(recordFixture.fixtureId).toBe("FX-ITEM-27-004");
  });
  for (const row of recordFixture.rows) {
    test(row.id, () => {
      assertRow(row);
    });
  }
});

describe("WO-ITEM-27-001 extra cases", () => {
  test("createRegistered snapshot matches SNAP(DEF-01, registered, CLOCK0)", () => {
    const definition = definitionFromFixture();
    const created = createRegisteredAppDataCollectionSnapshotV1({
      definition,
      owner: OWNER,
      collectionRevision: 1,
      clockMs: CLOCK0,
    });
    const validated = validateCanonicalAppDataCollectionDefinitionV1(definition);
    expect(created.status).toBe("ok");
    expect(validated.status).toBe("ok");
    if (created.status !== "ok" || validated.status !== "ok") return;
    expect(created.value).toEqual({
      stateSchemaVersion: 1,
      collectionRef: { kind: "app-data-collection", id: "notes.v1", revision: 1 },
      owner: OWNER,
      definition: validated.value,
      state: "registered",
      terminal: { presence: "absent" },
      createdAtMs: CLOCK0,
      updatedAtMs: CLOCK0,
    });
    expect(Object.isFrozen(created.value)).toBe(true);
    const again = createRegisteredAppDataCollectionSnapshotV1({
      definition,
      owner: OWNER,
      collectionRevision: 1,
      clockMs: CLOCK0,
    });
    expect(again).toEqual(created);
    expect(projectAppDataCollectionAdminStateV1(created.value)).toEqual({
      kind: "live_state",
      collectionRef: created.value.collectionRef,
      ownerDigest: "sha256:c480f3ae532d5394594d4c39dbf7d7295fa6001ec0043dea08d6cebda7e9a4f7",
      definitionFingerprint: created.value.definition.definitionFingerprint,
      adminState: "disabled",
      updatedAtMs: CLOCK0,
    });
  });

  test("command key permutation is fingerprint-stable", () => {
    const create = recordFixture.rows.find((row) => row.id === "CMD-07-create-secure")
      ?? collectionFixture.rows.find((row) => row.id === "CMD-01-create-metadata");
    const source = collectionFixture.rows.find((row) => row.id === "CMD-01-create-metadata");
    expect(source).toBeDefined();
    if (source === undefined) return;
    const original = canonicalizeAppDataRecordCommandV1(source.input);
    const shuffled = {
      secureBody: (source.input as { secureBody: unknown }).secureBody,
      metadata: (source.input as { metadata: unknown }).metadata,
      expectedRevision: 0,
      recordId: (source.input as { recordId: unknown }).recordId,
      idempotencyKey: (source.input as { idempotencyKey: unknown }).idempotencyKey,
      recordSchemaVersion: 1,
      definitionFingerprint: (source.input as { definitionFingerprint: unknown }).definitionFingerprint,
      owner: (source.input as { owner: unknown }).owner,
      collectionRef: (source.input as { collectionRef: unknown }).collectionRef,
      kind: "create",
      commandSchemaVersion: 1,
    };
    const permuted = canonicalizeAppDataRecordCommandV1(shuffled);
    expect(original.status).toBe("ok");
    expect(permuted.status).toBe("ok");
    if (original.status !== "ok" || permuted.status !== "ok") return;
    expect(permuted.value.commandFingerprint).toBe(original.value.commandFingerprint);
    expect(permuted.value.commandFingerprint).toBe("sha256:d795cf19c71061428ed21e525f5f7f00f3d471840219d70f37fe279a6b507056");
    void create;
  });

  test("CMD-02 and CMD-03 fingerprints differ", () => {
    const a = collectionFixture.rows.find((row) => row.id === "CMD-02-update-a");
    const b = collectionFixture.rows.find((row) => row.id === "CMD-03-update-b");
    expect(a && b).toBeTruthy();
    if (!a || !b) return;
    const left = canonicalizeAppDataRecordCommandV1(a.input);
    const right = canonicalizeAppDataRecordCommandV1(b.input);
    expect(left.status).toBe("ok");
    expect(right.status).toBe("ok");
    if (left.status !== "ok" || right.status !== "ok") return;
    expect(left.value.commandFingerprint).not.toBe(right.value.commandFingerprint);
  });

  test("quarantine next has no raw metadata or body", () => {
    const row = recordFixture.rows.find((item) => item.id === "REC-04-quarantine-rev2");
    expect(row).toBeDefined();
    if (row === undefined) return;
    const result = reduceAppDataRecordV1(row.input);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.next.state).toBe("quarantined");
    expect(result.value.next).not.toHaveProperty("metadata");
    expect(result.value.next).not.toHaveProperty("secureBody");
  });

  test("purge_completed and reconciled_destroyed write terminal", () => {
    const completed = collectionFixture.rows.find((row) => row.id === "TR-14-purging-to-purged");
    const destroyed = collectionFixture.rows.find((row) => row.id === "TR-16-reconciliation-to-purged");
    const restored = collectionFixture.rows.find((row) => row.id === "TR-17-reconciliation-to-purging");
    expect(completed && destroyed && restored).toBeTruthy();
    if (!completed || !destroyed || !restored) return;
    const a = reduceAppDataCollectionStateV1(completed.input);
    const b = reduceAppDataCollectionStateV1(destroyed.input);
    const c = reduceAppDataCollectionStateV1(restored.input);
    expect(a.status).toBe("ok");
    expect(b.status).toBe("ok");
    expect(c.status).toBe("ok");
    if (a.status !== "ok" || b.status !== "ok" || c.status !== "ok") return;
    expect(a.value.next.terminal).toEqual({
      presence: "present",
      previousState: "purging",
      purgeOutcome: "completed",
    });
    expect(a.value.adminProjection.kind).toBe("tombstone_intent");
    expect(b.value.next.terminal).toEqual({
      presence: "present",
      previousState: "reconciliation_required",
      purgeOutcome: "reconciled_destroyed",
    });
    expect(c.value.next.terminal).toEqual({ presence: "absent" });
    expect(c.value.adminProjection).toMatchObject({ kind: "live_state", adminState: "disabled" });
  });

  test("TR-04 next definition is CANON(DEF-04)", () => {
    const row = migrationFixture.rows.find((item) => item.id === "TR-04-ready-to-migration-required");
    expect(row).toBeDefined();
    if (row === undefined) return;
    const result = reduceAppDataCollectionStateV1(row.input);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.next.definition.definitionFingerprint).toBe(
      "sha256:e03b67e508ae295df2053827c43ab95d9b183a20a8b3b1d56fe8f14f13ca4a93",
    );
    expect(result.value.next.definition.recordSchemaVersion).toBe(3);
  });

  test("illegal transition has no next", () => {
    const row = collectionFixture.rows.find((item) => item.id === "NEG-TR-purged-terminal");
    expect(row).toBeDefined();
    if (row === undefined) return;
    const result = reduceAppDataCollectionStateV1(row.input);
    expect(result.status).toBe("error");
    if (result.status !== "error") return;
    expect(result).not.toHaveProperty("value");
  });

  test("hostile getter / symbol / inherited / revoked Proxy", () => {
    const definition = definitionFromFixture() as Record<string, unknown>;
    const withGetter: Record<string, unknown> = { ...definition };
    Object.defineProperty(withGetter, "collectionId", {
      enumerable: true,
      get: () => "notes.v1",
    });
    const getterResult = validateCanonicalAppDataCollectionDefinitionV1(withGetter);
    expect(getterResult.status).toBe("error");
    if (getterResult.status === "error") {
      expect(getterResult.error.code).toBe("APP_DATA_COLLECTION_INVALID");
      expect(getterResult.error.issue?.path).toBe("");
    }

    const withSymbol = { ...definition, [Symbol("x")]: true };
    const symbolResult = validateCanonicalAppDataCollectionDefinitionV1(withSymbol);
    expect(symbolResult.status).toBe("error");
    if (symbolResult.status === "error") {
      expect(symbolResult.error.code).toBe("APP_DATA_COLLECTION_INVALID");
      expect(symbolResult.error.issue?.path).toBe("");
    }

    const inherited = Object.assign(Object.create({ note: true }), definition);
    const inheritedResult = validateCanonicalAppDataCollectionDefinitionV1(inherited);
    expect(inheritedResult.status).toBe("error");
    if (inheritedResult.status === "error") {
      expect(inheritedResult.error.code).toBe("APP_DATA_COLLECTION_INVALID");
      expect(inheritedResult.error.issue?.path).toBe("");
    }

    const revocable = Proxy.revocable({ ...definition }, {});
    revocable.revoke();
    const proxyResult = validateCanonicalAppDataCollectionDefinitionV1(revocable.proxy);
    expect(proxyResult.status).toBe("error");
    if (proxyResult.status === "error") {
      expect(proxyResult.error.code).toBe("APP_DATA_COLLECTION_INVALID");
      expect(proxyResult.error.issue?.path).toBe("");
    }

    const live = recordFixture.rows.find((row) => row.id === "VIS-01-live")?.input as Record<string, unknown>;
    const recordGetter: Record<string, unknown> = { ...live };
    Object.defineProperty(recordGetter, "state", {
      enumerable: true,
      get: () => "live",
    });
    const recordResult = validateAppDataRecordEnvelopeV1(recordGetter);
    expect(recordResult.status).toBe("error");
    if (recordResult.status === "error") {
      expect(recordResult.error.code).toBe("APP_DATA_RECORD_INVALID");
      expect(recordResult.error.issue?.path).toBe("");
    }
  });

  test("domain sources do not perform I/O or use Date/random", () => {
    const files = [
      "packages/sdk/src/app-data/core/domain/errors.ts",
      "packages/sdk/src/app-data/core/domain/collection.ts",
      "packages/sdk/src/app-data/core/domain/record.ts",
      "packages/sdk/src/app-data/core/domain/commands.ts",
    ];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      expect(source, file).not.toMatch(/\bDate\b|\bperformance\b|Math\.random|crypto\.getRandomValues/);
      expect(source, file).not.toMatch(/AtomicStorePort|compileJsonSchemaV1|structuredClone|JSON\.stringify/);
      expect(source, file).not.toMatch(/from ["'].*admin\/(mutation|delete|tombstone)/);
      expect(source, file).not.toMatch(/from ["'].*function\/domain\/contract/);
    }
    expect(SCHEMA_OBJECT).toBeDefined();
  });
});

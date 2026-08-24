import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { OperationP0ApiV1 as ProducerOperation } from "../../src/session/public/operation-p0-api.js";
import type { RecoveryStatusP0ApiV1 as ProducerRecovery } from "../../src/session/public/recovery-status-p0-api.js";
import type { SessionP0ApiV1 as ProducerSession } from "../../src/session/public/session-p0-api.js";
import type { SessionRecoverP0PartialV1 } from "../../src/session/public/session-recover-p0-partial.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "export-manifest" | "method-set" | "type-relation" | "exact-absent";
  expected: Readonly<Record<string, unknown>>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-120";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-recover-p0-partial-v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/public/session-recover-p0-partial.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze([
  "type-exports-exact",
  "partial-keys-exact",
  "assignable-from-producers",
  "absent-extra-partial-keys",
  "absent-runtime-factory",
  "absent-resume-command",
]);
const DENY = Object.freeze([
  "export *",
  "export default",
  "export as namespace",
  "WeakMap",
  "globalThis",
  "projectModule",
  "runtime.sessions",
  "createRuntime",
  "markDispatched",
  "process.env",
  "Date.now",
  "fetch(",
  "node:fs",
]);

function exportedTypeNames(source: string): string[] {
  const names = new Set<string>();
  for (const match of source.matchAll(/export\s+interface\s+([A-Za-z0-9_]+)/g)) {
    const name = match[1];
    if (name !== undefined) names.add(name);
  }
  return [...names].sort();
}

function valueExportNames(source: string): string[] {
  const names: string[] = [];
  for (const match of source.matchAll(
    /export\s+(?:const|function|class|enum)\s+([A-Za-z0-9_]+)/g,
  )) {
    const name = match[1];
    if (name !== undefined) names.push(name);
  }
  return names.sort();
}

function propertyNames(source: string): string[] {
  const block = source.match(/export\s+interface\s+SessionRecoverP0PartialV1\s*\{([^}]+)\}/);
  if (block === null || block[1] === undefined) return [];
  return [...block[1].matchAll(/^\s*readonly\s+([A-Za-z0-9_]+)\s*:/gm)]
    .map((match) => match[1])
    .filter((name): name is string => name !== undefined);
}

type ProducerPartial = {
  readonly sessions: ProducerSession;
  readonly operations: ProducerOperation;
  readonly recovery: ProducerRecovery;
};
type AssignableFromProducers = ProducerPartial extends SessionRecoverP0PartialV1 ? true : never;
const TYPE_01_ASSIGNABLE: AssignableFromProducers = true;
void TYPE_01_ASSIGNABLE;

type PublicKey = keyof SessionRecoverP0PartialV1;
const TYPE_02_KEYS: readonly PublicKey[] = ["sessions", "operations", "recovery"];
void TYPE_02_KEYS;
// @ts-expect-error leftover SessionRecoverP0PartialV1 exact-absent resume
const TYPE_03_RESUME: PublicKey = "resume";
void TYPE_03_RESUME;
// @ts-expect-error leftover SessionRecoverP0PartialV1 exact-absent resultResources
const TYPE_03_RESOURCES: PublicKey = "resultResources";
void TYPE_03_RESOURCES;

describe("WO-ITEM-04-014-A leftover SessionRecoverP0PartialV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-120");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "expected"]);
    }
  });

  it("source is type-only and denies wrapping seams", () => {
    expect(SOURCE).toContain("export interface SessionRecoverP0PartialV1");
    expect(SOURCE).not.toMatch(/^import /m);
    expect(SOURCE).not.toContain("from \"");
    expect(SOURCE).not.toContain("from \"./session-p0-api.js\"");
    expect(SOURCE).not.toContain("from \"./operation-p0-api.js\"");
    expect(SOURCE).not.toContain("from \"./recovery-status-p0-api.js\"");
    expect(SOURCE).not.toContain("composition/");
    expect(SOURCE).not.toContain("create-runtime");
    for (const token of DENY) {
      expect(SOURCE).not.toContain(token);
    }
    expect(valueExportNames(SOURCE)).toEqual([]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.operation === "export-manifest") {
      expect(exportedTypeNames(SOURCE)).toEqual(row.expected.typeNames);
      expect(valueExportNames(SOURCE)).toEqual(row.expected.valueNames);
      return;
    }
    if (row.operation === "method-set") {
      expect(propertyNames(SOURCE)).toEqual(row.expected.methods);
      return;
    }
    if (row.operation === "type-relation") {
      expect(row.expected.from).toBe("SessionP0ApiV1+OperationP0ApiV1+RecoveryStatusP0ApiV1");
      expect(row.expected.to).toBe("SessionRecoverP0PartialV1");
      expect(TYPE_01_ASSIGNABLE).toBe(true);
      return;
    }
    const names = row.expected.names;
    expect(Array.isArray(names)).toBe(true);
    if (!Array.isArray(names)) return;
    const exported = new Set(exportedTypeNames(SOURCE));
    const keys = new Set(propertyNames(SOURCE));
    for (const name of names) {
      expect(typeof name).toBe("string");
      expect(exported.has(String(name))).toBe(false);
      expect(keys.has(String(name))).toBe(false);
    }
  });
});

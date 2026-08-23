import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { OperationP0ApiV1 as ProducerOperation } from "../../src/session/public/operation-p0-api.js";
import type { ResultResourceP0ApiV1 as ProducerResource } from "../../src/session/public/result-resource-p0-api.js";
import type { SessionP0ApiV1 as ProducerSession } from "../../src/session/public/session-p0-api.js";
import type { SessionP0PartialV1 } from "../../src/session/public/session-p0-partial.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "export-manifest" | "method-set" | "type-relation" | "exact-absent";
  expected: Readonly<Record<string, unknown>>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-119";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-p0-partial-v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/public/session-p0-partial.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze([
  "type-exports-exact",
  "partial-keys-exact",
  "assignable-from-producers",
  "absent-extra-partial-keys",
  "absent-runtime-factory",
  "absent-foreign-and-command",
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
  "HMAC",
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
  for (const match of source.matchAll(/export\s+type\s+([A-Za-z0-9_]+)\b/g)) {
    const name = match[1];
    if (name !== undefined) names.add(name);
  }
  for (const match of source.matchAll(/export\s+type\s*\{([^}]+)\}/g)) {
    const block = match[1];
    if (block === undefined) continue;
    for (const part of block.split(",")) {
      const name = part.trim().split(/\s+as\s+/u)[0]?.trim();
      if (name) names.add(name);
    }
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
  const block = source.match(/export\s+interface\s+SessionP0PartialV1\s*\{([^}]+)\}/);
  if (block === null || block[1] === undefined) return [];
  return [...block[1].matchAll(/^\s*readonly\s+([A-Za-z0-9_]+)\s*:/gm)]
    .map((match) => match[1])
    .filter((name): name is string => name !== undefined);
}

type ProducerPartial = {
  readonly sessions: ProducerSession;
  readonly operations: ProducerOperation;
  readonly resultResources: ProducerResource;
};
type AssignableFromProducers = ProducerPartial extends SessionP0PartialV1 ? true : never;
const TYPE_01_ASSIGNABLE: AssignableFromProducers = true;
void TYPE_01_ASSIGNABLE;

type PublicKey = keyof SessionP0PartialV1;
const TYPE_02_KEYS: readonly PublicKey[] = ["sessions", "operations", "resultResources"];
void TYPE_02_KEYS;
// @ts-expect-error leftover SessionP0PartialV1 exact-absent events
const TYPE_03_EVENTS: PublicKey = "events";
void TYPE_03_EVENTS;
// @ts-expect-error leftover SessionP0PartialV1 exact-absent recovery
const TYPE_03_RECOVERY: PublicKey = "recovery";
void TYPE_03_RECOVERY;
// @ts-expect-error leftover SessionP0PartialV1 exact-absent directory
const TYPE_03_DIRECTORY: PublicKey = "directory";
void TYPE_03_DIRECTORY;

describe("WO-ITEM-04-014-A leftover SessionP0PartialV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-119");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "expected"]);
    }
  });

  it("source is type-only and denies wrapping seams", () => {
    expect(SOURCE).toContain("export interface SessionP0PartialV1");
    expect(SOURCE).not.toMatch(/^import /m);
    expect(SOURCE).not.toContain("from \"");
    expect(SOURCE).not.toContain("kernel/identity");
    expect(SOURCE).not.toContain("from \"./session.js\"");
    expect(SOURCE).not.toContain("from \"./session-p0-api.js\"");
    expect(SOURCE).not.toContain("from \"./operation-p0-api.js\"");
    expect(SOURCE).not.toContain("from \"./result-resource-p0-api.js\"");
    expect(SOURCE).not.toContain("from \"./recovery-status-p0-api.js\"");
    expect(SOURCE).not.toContain("from \"./event-p0-api.js\"");
    expect(SOURCE).not.toContain("composition/");
    expect(SOURCE).not.toContain("create-runtime");
    expect(SOURCE).not.toContain("lifecycle");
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
      expect(row.expected.from).toBe("SessionP0ApiV1+OperationP0ApiV1+ResultResourceP0ApiV1");
      expect(row.expected.to).toBe("SessionP0PartialV1");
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

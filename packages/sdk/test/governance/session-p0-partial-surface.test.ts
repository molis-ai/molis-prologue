import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { SessionP0PartialV1 as ProducerPartial } from "../../src/session/public/session-p0-partial.js";
import type { SessionP0PartialV1 as PublicPartial } from "../../src/session-p0.js";
import { inspectAssembledModuleV1 } from "../../src/package-info.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "export-manifest" | "method-set" | "type-relation" | "exact-absent";
  expected: Readonly<Record<string, unknown>>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-01-031";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-01/session-p0-partial-surface-v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session-p0.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze([
  "type-exports-contains-partial",
  "session-methods-unchanged",
  "assignable-from-producers",
  "absent-extra-keys-runtime",
]);
const DENY = Object.freeze([
  "export *",
  "export default",
  "projectModule",
  "createRuntime",
  "runtime.sessions",
  "inspectAssembledModuleV1",
  "markDispatched",
  "from \"./",
  "from \"../",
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

function sessionMethodNames(source: string): string[] {
  const block = source.match(/export\s+interface\s+SessionP0ApiV1\s*\{([^}]+)\}/);
  if (block === null || block[1] === undefined) return [];
  return [...block[1].matchAll(/^\s*([A-Za-z0-9_]+)\s*\(/gm)]
    .map((match) => match[1])
    .filter((name): name is string => name !== undefined);
}

function partialKeyNames(source: string): string[] {
  const block = source.match(/export\s+interface\s+SessionP0PartialV1\s*\{([^}]+)\}/);
  if (block === null || block[1] === undefined) return [];
  return [...block[1].matchAll(/^\s*readonly\s+([A-Za-z0-9_]+)\s*:/gm)]
    .map((match) => match[1])
    .filter((name): name is string => name !== undefined);
}

type AssignableFromProducers = ProducerPartial extends PublicPartial ? true : never;
const TYPE_01_ASSIGNABLE: AssignableFromProducers = true;
void TYPE_01_ASSIGNABLE;

type PublicKey = keyof PublicPartial;
const TYPE_02_KEYS: readonly PublicKey[] = ["sessions", "operations", "resultResources"];
void TYPE_02_KEYS;
// @ts-expect-error public SessionP0PartialV1 exact-absent events
const TYPE_03_EVENTS: PublicKey = "events";
void TYPE_03_EVENTS;

describe("WO-ITEM-01-002 leftover /session additive SessionP0PartialV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-031");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "expected"]);
    }
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.operation === "export-manifest") {
      expect(exportedTypeNames(SOURCE)).toEqual(row.expected.typeNames);
      expect(valueExportNames(SOURCE)).toEqual(row.expected.valueNames);
      return;
    }
    if (row.operation === "method-set") {
      expect(sessionMethodNames(SOURCE)).toEqual(row.expected.methods);
      return;
    }
    if (row.operation === "type-relation") {
      expect(row.expected.assignable).toBe(true);
      expect(TYPE_01_ASSIGNABLE).toBe(true);
      return;
    }
    expect(row.expected.names).toEqual([
      "events",
      "recovery",
      "directory",
      "runtime.sessions",
    ]);
  });

  it("source stays type-only with zero imports and unchanged SessionP0 methods", () => {
    expect(SOURCE).toContain("export interface SessionP0PartialV1");
    expect(SOURCE).not.toMatch(/^import /m);
    expect(valueExportNames(SOURCE)).toEqual([]);
    expect(sessionMethodNames(SOURCE)).toEqual(["create", "get", "setArchiveState"]);
    expect(partialKeyNames(SOURCE)).toEqual(["sessions", "operations", "resultResources"]);
    for (const token of DENY) {
      expect(SOURCE).not.toContain(token);
    }
  });

  it("registry inspect stays unavailable after additive type", () => {
    const result = inspectAssembledModuleV1({ schemaVersion: 1, module: "session" });
    expect(result).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        module: "session",
        status: "unavailable",
        code: "CAPABILITY_UNAVAILABLE",
      },
    });
  });
});

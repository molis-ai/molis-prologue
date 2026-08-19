import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { closeAdeptifyTargetContractSetV1 } from "../src/domain/target-contract-set.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  mutation: string;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-30-019";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("./fixtures/target-contract-set.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../src/domain/target-contract-set.ts", import.meta.url),
  "utf8",
);
const SURFACE = JSON.parse(
  readFileSync(
    new URL(
      "../../../docs/items/ITEM-30-adeptify-compat-migration/migration/adeptify-sdk-surface-disposition.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as Record<string, unknown>;
const LOCK = JSON.parse(
  readFileSync(
    new URL(
      "../../../docs/items/ITEM-30-adeptify-compat-migration/migration/consumer-source-lock.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as Record<string, unknown>;
const CASE_IDS = [
  "happy-live",
  "extra-key",
  "drop-one-contract",
  "catalog-wildcard",
  "catalog-unfrozen",
  "surface-short-circuit",
] as const;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function collectIds(surface: Record<string, unknown>): {
  contractIds: string[];
  behaviorIds: string[];
} {
  const contracts = new Set<string>();
  const behaviors = new Set<string>();
  const groups = surface.groups as Array<{
    targetContractIds: string[];
    targetBehaviorIds: string[];
  }>;
  for (const group of groups) {
    for (const id of group.targetContractIds) contracts.add(id);
    for (const id of group.targetBehaviorIds) behaviors.add(id);
  }
  return {
    contractIds: [...contracts].sort(),
    behaviorIds: [...behaviors].sort(),
  };
}

function applyMutation(mutation: string): Record<string, unknown> {
  const surface = clone(SURFACE);
  const lock = clone(LOCK);
  const ids = collectIds(surface);
  const catalog: {
    catalogRevision: string;
    contractIds: string[];
    behaviorIds: string[];
  } = {
    catalogRevision: "1",
    contractIds: ids.contractIds,
    behaviorIds: ids.behaviorIds,
  };
  if (mutation === "pop-entrypoint") {
    const entrypoints = surface.entrypoints as unknown[];
    entrypoints.pop();
  }
  if (mutation === "drop-one-contract") {
    const first = catalog.contractIds[0];
    if (first === undefined) throw new Error("catalog");
    catalog.contractIds = catalog.contractIds.filter((id) => id !== first);
  }
  if (mutation === "catalog-wildcard") {
    catalog.contractIds = [...catalog.contractIds, "CTR-ITEM-10-*"].sort();
  }
  if (mutation === "catalog-unfrozen") {
    catalog.catalogRevision = "";
  }
  const wrapper: Record<string, unknown> = {
    surfaceDisposition: surface,
    consumerSourceLock: lock,
    contractCatalog: catalog,
  };
  if (mutation === "wrapper-git") wrapper.git = true;
  return wrapper;
}

describe("FX-ITEM-30-019 injected target contract set", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-30-019");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = closeAdeptifyTargetContractSetV1(applyMutation(row.mutation));
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    const live = collectIds(SURFACE);
    expect(result.value).toEqual({
      schemaVersion: 1,
      catalogRevision: "1",
      targetContractCount: live.contractIds.length,
      targetBehaviorCount: live.behaviorIds.length,
      missingCount: 0,
      forbiddenPatternCount: 0,
      entrypointCount: 5,
      uniqueSymbolCount: 289,
    });
  });

  it("source calls 001-A and stays domain-only", () => {
    expect(SOURCE).toContain("closeAdeptifyTargetContractSetV1");
    expect(SOURCE).toContain("closeAdeptifySurfaceInventoryV1");
    expect(SOURCE).toContain('from "./surface-inventory.js"');
    expect(SOURCE).not.toContain("readFile");
    expect(SOURCE).not.toContain("rev-parse");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("node:fs");
    expect(SOURCE).not.toContain("node:child_process");
    expect(SOURCE).not.toMatch(/_\d/);
  });
});

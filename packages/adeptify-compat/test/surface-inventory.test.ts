import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { closeAdeptifySurfaceInventoryV1 } from "../src/domain/surface-inventory.js";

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
  fixtureId: "FX-ITEM-30-018";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("./fixtures/surface-inventory.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../src/domain/surface-inventory.ts", import.meta.url),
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
  "four-entrypoints",
  "duplicate-symbol",
  "consumer-unmapped",
  "role-mix",
  "revision-stale",
  "drop-compat",
] as const;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function applyMutation(
  mutation: string,
): { surfaceDisposition: unknown; consumerSourceLock: unknown; git?: boolean } {
  const surface = clone(SURFACE);
  const lock = clone(LOCK);
  if (mutation === "none") return { surfaceDisposition: surface, consumerSourceLock: lock };
  if (mutation === "wrapper-git") {
    return { surfaceDisposition: surface, consumerSourceLock: lock, git: true };
  }
  if (mutation === "pop-entrypoint") {
    const entrypoints = surface.entrypoints as unknown[];
    entrypoints.pop();
    return { surfaceDisposition: surface, consumerSourceLock: lock };
  }
  if (mutation === "duplicate-symbol") {
    const groups = surface.groups as Array<{ symbols: string[] }>;
    const first = groups[0]?.symbols[0];
    const second = groups[1];
    if (first === undefined || second === undefined) throw new Error("groups");
    second.symbols.push(first);
    second.symbols.sort();
    return { surfaceDisposition: surface, consumerSourceLock: lock };
  }
  if (mutation === "add-tauri-invoke") {
    const consumers = lock.consumers as Array<{
      productionImports: Array<{ symbols: string[] }>;
    }>;
    const first = consumers[0]?.productionImports[0];
    if (first === undefined) throw new Error("imports");
    first.symbols.push("TauriInvoke");
    return { surfaceDisposition: surface, consumerSourceLock: lock };
  }
  if (mutation === "roles-consumer") {
    const baselines = lock.sourceBaselines as Array<{ role: string }>;
    for (const row of baselines) row.role = "consumer";
    return { surfaceDisposition: surface, consumerSourceLock: lock };
  }
  if (mutation === "stale-current") {
    const source = surface.source as { currentRevision: string };
    source.currentRevision = `${source.currentRevision.slice(0, -1)}0`;
    return { surfaceDisposition: surface, consumerSourceLock: lock };
  }
  if (mutation !== "drop-eligible") throw new Error(mutation);
  const groups = surface.groups as Array<{
    disposition: string;
    consumerCompatEligible: boolean;
  }>;
  const drop = groups.find((row) => row.disposition === "drop");
  if (drop === undefined) throw new Error("drop");
  drop.consumerCompatEligible = true;
  return { surfaceDisposition: surface, consumerSourceLock: lock };
}

describe("FX-ITEM-30-018 captured surface/lock closure", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-30-018");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
    expect(JSON.stringify(FIXTURE)).not.toContain("CapabilityApprovalDecisionInput");
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const input = applyMutation(row.mutation);
    const result = closeAdeptifySurfaceInventoryV1(input);
    if (row.expected.status === "error") {
      expect(result).toEqual({ status: "error", code: row.expected.code });
      return;
    }
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.entrypointCount).toBe(5);
    expect(result.value.exportedRowCount).toBe(442);
    expect(result.value.uniqueSymbolCount).toBe(289);
    expect(result.value.groupCount).toBe(28);
    expect(result.value.sourceBaselineCount).toBe(2);
    expect(result.value.unclassifiedCount).toBe(0);
    expect(result.value.duplicateAssignmentCount).toBe(0);
    expect(result.value.unmigratableConsumerSymbolCount).toBe(0);
    expect(result.value.consumerIds).toEqual([
      "collision",
      "elsewhere",
      "flyleaf",
      "pocket-museum",
    ]);
    expect(result.value.consumerProductionImportCount).toBe(57);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
  });

  it("source stays a path-free domain closer", () => {
    expect(SOURCE).toContain("closeAdeptifySurfaceInventoryV1");
    expect(SOURCE).not.toContain("readFile");
    expect(SOURCE).not.toContain("rev-parse");
    expect(SOURCE).not.toContain("node:fs");
    expect(SOURCE).not.toContain("child_process");
    expect(SOURCE).not.toContain("@prologue/sdk");
    expect(SOURCE).not.toContain("@adeptify/");
    expect(SOURCE).not.toContain("new Date");
  });
});

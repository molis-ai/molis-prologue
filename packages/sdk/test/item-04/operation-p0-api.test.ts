import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type {
  CancelOperationInput as ProducerCancel,
  OperationApplicationService,
  OperationMutationReceipt as ProducerReceipt,
  PrepareOperationInput as ProducerPrepare,
} from "../../src/session/core/application/operation-service.js";
import type {
  CancelOperationInput,
  OperationMutationReceipt,
  OperationP0ApiV1,
  OperationSnapshot,
  PrepareOperationInput,
} from "../../src/session/public/operation-p0-api.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "export-manifest" | "method-set" | "type-relation" | "exact-absent";
  expected: Readonly<Record<string, unknown>>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-114";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/operation-p0-api-v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/public/operation-p0-api.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze([
  "type-exports-exact",
  "operation-methods-exact",
  "assignable-from-application",
  "absent-leftover-pin-dispatch",
  "absent-function-settle-prepare-attempt",
  "absent-foreign-and-service",
]);
const DENY = Object.freeze([
  "export *",
  "export default",
  "export as namespace",
  "WeakMap",
  "globalThis",
  "projectModule",
  "runtime.operations",
  "createOperationApplicationService",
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

function methodNames(source: string): string[] {
  const block = source.match(/export\s+interface\s+OperationP0ApiV1\s*\{([^}]+)\}/);
  if (block === null || block[1] === undefined) return [];
  return [...block[1].matchAll(/^\s*([A-Za-z0-9_]+)\s*\(/gm)]
    .map((match) => match[1])
    .filter((name): name is string => name !== undefined);
}

type AssignableFromApplication = OperationApplicationService extends OperationP0ApiV1
  ? true
  : never;
const TYPE_01_ASSIGNABLE: AssignableFromApplication = true;
void TYPE_01_ASSIGNABLE;

type MissingCancel = Omit<OperationP0ApiV1, "cancel"> extends OperationP0ApiV1
  ? true
  : false;
const TYPE_01_REQUIRES_CANCEL: MissingCancel = false;
void TYPE_01_REQUIRES_CANCEL;
type ExtraDispatch = OperationP0ApiV1 & { readonly markDispatched: OperationP0ApiV1["prepare"] };
type ExtraDispatchAssignable = ExtraDispatch extends OperationP0ApiV1 ? true : false;
const TYPE_01_ALLOWS_STRUCTURAL_EXTRA: ExtraDispatchAssignable = true;
void TYPE_01_ALLOWS_STRUCTURAL_EXTRA;

type PublicMethod = keyof OperationP0ApiV1;
const TYPE_02_METHODS: readonly PublicMethod[] = [
  "prepare",
  "get",
  "cancel",
];
void TYPE_02_METHODS;
// @ts-expect-error leftover OperationP0ApiV1 exact-absent markDispatched
const TYPE_03_DISPATCH: PublicMethod = "markDispatched";
void TYPE_03_DISPATCH;
// @ts-expect-error leftover OperationP0ApiV1 exact-absent list
const TYPE_03_LIST: PublicMethod = "list";
void TYPE_03_LIST;

type PrepareInput = Parameters<OperationP0ApiV1["prepare"]>[0];
type CancelInput = Parameters<OperationP0ApiV1["cancel"]>[0];
type PrepareOutput = Awaited<ReturnType<OperationP0ApiV1["prepare"]>>;
type GetOutput = Awaited<ReturnType<OperationP0ApiV1["get"]>>;
const TYPE_04_PREPARE_PRODUCER: ProducerPrepare = {
  kind: "product_function",
  sessionRef: { kind: "session", id: "session-1", revision: 1 },
  operationId: "operation-1",
  inputFingerprint: `sha256:${"a".repeat(64)}`,
  idempotencyKey: "prepare-1",
};
const TYPE_04_PREPARE_INPUT: PrepareInput = TYPE_04_PREPARE_PRODUCER;
const TYPE_04_CANCEL_PRODUCER: ProducerCancel = {
  operationRef: { kind: "operation", id: "operation-1", revision: 1 },
  terminalFingerprint: `sha256:${"b".repeat(64)}`,
  idempotencyKey: "cancel-1",
};
const TYPE_04_CANCEL_INPUT: CancelInput = TYPE_04_CANCEL_PRODUCER;
void TYPE_04_PREPARE_INPUT;
void TYPE_04_CANCEL_INPUT;
type ReceiptAssign = ProducerReceipt extends OperationMutationReceipt ? true : never;
type SnapshotAssign = GetOutput extends OperationSnapshot ? true : never;
const TYPE_04_RECEIPT: ReceiptAssign = true;
const TYPE_04_SNAPSHOT: SnapshotAssign = true;
void TYPE_04_RECEIPT;
void TYPE_04_SNAPSHOT;

describe("WO-ITEM-04-014-A leftover OperationP0ApiV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-114");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "expected"]);
    }
  });

  it("source is type-only and denies wrapping seams", () => {
    expect(SOURCE).toContain("export interface OperationP0ApiV1");
    expect(SOURCE).not.toMatch(/^import /m);
    expect(SOURCE).not.toContain("from \"");
    expect(SOURCE).not.toContain("kernel/identity");
    expect(SOURCE).not.toContain("from \"./session.js\"");
    expect(SOURCE).not.toContain("from \"./session-p0-api.js\"");
    expect(SOURCE).not.toContain("composition/");
    expect(SOURCE).not.toContain("create-runtime");
    expect(SOURCE).not.toContain("lifecycle");
    expect(SOURCE).not.toContain("operation-service");
    expect(SOURCE).not.toContain("export type { ExactRef");
    expect(SOURCE).not.toContain("export type ExactRef");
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
      expect(methodNames(SOURCE)).toEqual(row.expected.methods);
      return;
    }
    if (row.operation === "type-relation") {
      expect(row.expected.from).toBe("OperationApplicationService");
      expect(row.expected.to).toBe("OperationP0ApiV1");
      expect(SOURCE).toContain("export interface OperationP0ApiV1");
      expect(SOURCE).not.toContain("export type { OperationApplicationService");
      expect(SOURCE).not.toContain("export interface OperationApplicationService");
      return;
    }
    const names = row.expected.names;
    expect(Array.isArray(names)).toBe(true);
    if (!Array.isArray(names)) return;
    const exported = new Set(exportedTypeNames(SOURCE));
    const methods = new Set(methodNames(SOURCE));
    for (const name of names) {
      expect(typeof name).toBe("string");
      expect(exported.has(String(name))).toBe(false);
      expect(methods.has(String(name))).toBe(false);
    }
  });
});

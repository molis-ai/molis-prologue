import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { SessionDirectoryOwnerBoundGetApiV1 } from "../../src/session/application/session-directory-owner-bound-get.js";
import type {
  SessionDirectoryEntryValueV1,
  SessionDirectoryGetErrorV1,
  SessionDirectoryGetResultV1,
  SessionDirectoryP0ApiV1,
  SessionDirectoryP0Input,
} from "../../src/session/public/session-directory-p0-api.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "export-manifest" | "method-set" | "type-relation" | "exact-absent";
  expected: Readonly<Record<string, unknown>>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-04-118";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-04/session-directory-p0-api-v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/session/public/session-directory-p0-api.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze([
  "type-exports-exact",
  "directory-methods-exact",
  "assignable-from-application",
  "absent-list-purge",
  "absent-hmac-dispatch",
  "absent-foreign-and-service",
]);
const DENY = Object.freeze([
  "export *",
  "export default",
  "export as namespace",
  "WeakMap",
  "globalThis",
  "projectModule",
  "runtime.sessions",
  "markDispatched",
  "queryDigest",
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

function methodNames(source: string): string[] {
  const block = source.match(/export\s+interface\s+SessionDirectoryP0ApiV1\s*\{([^}]+)\}/);
  if (block === null || block[1] === undefined) return [];
  return [...block[1].matchAll(/^\s*([A-Za-z0-9_]+)\s*\(/gm)]
    .map((match) => match[1])
    .filter((name): name is string => name !== undefined);
}

type AssignableFromApplication = SessionDirectoryOwnerBoundGetApiV1 extends SessionDirectoryP0ApiV1
  ? true
  : never;
const TYPE_01_ASSIGNABLE: AssignableFromApplication = true;
void TYPE_01_ASSIGNABLE;

type MissingGet = Omit<SessionDirectoryP0ApiV1, "getDirectoryEntry"> extends SessionDirectoryP0ApiV1
  ? true
  : false;
const TYPE_01_REQUIRES_GET: MissingGet = false;
void TYPE_01_REQUIRES_GET;
type ExtraList = SessionDirectoryP0ApiV1 & { readonly list: SessionDirectoryP0ApiV1["getDirectoryEntry"] };
type ExtraListAssignable = ExtraList extends SessionDirectoryP0ApiV1 ? true : false;
const TYPE_01_ALLOWS_STRUCTURAL_EXTRA: ExtraListAssignable = true;
void TYPE_01_ALLOWS_STRUCTURAL_EXTRA;

type PublicMethod = keyof SessionDirectoryP0ApiV1;
const TYPE_02_METHODS: readonly PublicMethod[] = ["getDirectoryEntry"];
void TYPE_02_METHODS;
// @ts-expect-error leftover SessionDirectoryP0ApiV1 exact-absent list
const TYPE_03_LIST: PublicMethod = "list";
void TYPE_03_LIST;
// @ts-expect-error leftover SessionDirectoryP0ApiV1 exact-absent purge
const TYPE_03_PURGE: PublicMethod = "purge";
void TYPE_03_PURGE;

type GetInput = Parameters<SessionDirectoryP0ApiV1["getDirectoryEntry"]>[0];
type GetOutput = Awaited<ReturnType<SessionDirectoryP0ApiV1["getDirectoryEntry"]>>;
const TYPE_04_GET_INPUT: GetInput = {};
void TYPE_04_GET_INPUT;
type ResultAssign = GetOutput extends SessionDirectoryGetResultV1 ? true : never;
type EntryUnknown = SessionDirectoryEntryValueV1 extends unknown ? true : never;
type ErrorUnknown = SessionDirectoryGetErrorV1 extends unknown ? true : never;
type InputUnknown = SessionDirectoryP0Input extends unknown ? true : never;
const TYPE_04_RESULT: ResultAssign = true;
const TYPE_04_ENTRY: EntryUnknown = true;
const TYPE_04_ERROR: ErrorUnknown = true;
const TYPE_04_INPUT: InputUnknown = true;
void TYPE_04_RESULT;
void TYPE_04_ENTRY;
void TYPE_04_ERROR;
void TYPE_04_INPUT;

describe("WO-ITEM-04-014-A leftover SessionDirectoryP0ApiV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-04-118");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "expected"]);
    }
  });

  it("source is type-only and denies wrapping seams", () => {
    expect(SOURCE).toContain("export interface SessionDirectoryP0ApiV1");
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
    expect(SOURCE).not.toContain("session-directory");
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
      expect(row.expected.from).toBe("SessionDirectoryOwnerBoundGetApiV1");
      expect(row.expected.to).toBe("SessionDirectoryP0ApiV1");
      expect(SOURCE).toContain("export interface SessionDirectoryP0ApiV1");
      expect(SOURCE).not.toContain("export type { SessionDirectoryOwnerBoundGetApiV1");
      expect(SOURCE).not.toContain("export interface SessionDirectoryOwnerBoundGetApiV1");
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

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { CredentialAdminService } from "../../src/model/core/application/credential-admin.js";
import type {
  CredentialCreateInput,
  CredentialDeleteInput,
  CredentialMutationReceipt,
  CredentialP0ApiV1,
  CredentialReplaceInput,
  CredentialSnapshot,
} from "../../src/model/public/credential-p0-api.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "export-manifest" | "method-set" | "type-relation" | "exact-absent";
  expected: Readonly<Record<string, unknown>>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-065";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-03/credential-p0-api-v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/public/credential-p0-api.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze([
  "type-exports-exact",
  "credential-methods-exact",
  "assignable-from-application",
  "absent-authorize-use",
  "absent-foreign-and-service",
]);
const DENY = Object.freeze([
  "export *",
  "export default",
  "export as namespace",
  "WeakMap",
  "globalThis",
  "projectModule",
  "runtime.models",
  "authorizeUse",
  "createCredentialAdmin",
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
  const block = source.match(/export\s+interface\s+CredentialP0ApiV1\s*\{([^}]+)\}/);
  if (block === null || block[1] === undefined) return [];
  return [...block[1].matchAll(/^\s*([A-Za-z0-9_]+)\s*\(/gm)]
    .map((match) => match[1])
    .filter((name): name is string => name !== undefined);
}

type AssignableFromApplication = CredentialAdminService extends CredentialP0ApiV1
  ? true
  : never;
const TYPE_01_ASSIGNABLE: AssignableFromApplication = true;
void TYPE_01_ASSIGNABLE;

type PublicMethod = keyof CredentialP0ApiV1;
const TYPE_02_METHODS: readonly PublicMethod[] = [
  "create",
  "replace",
  "inspect",
  "delete",
];
void TYPE_02_METHODS;
// @ts-expect-error leftover CredentialP0ApiV1 exact-absent authorizeUse
const TYPE_03_AUTHORIZE: PublicMethod = "authorizeUse";
void TYPE_03_AUTHORIZE;

type CreateInput = Parameters<CredentialP0ApiV1["create"]>[0];
type ReplaceInput = Parameters<CredentialP0ApiV1["replace"]>[0];
type DeleteInput = Parameters<CredentialP0ApiV1["delete"]>[0];
type CreateOutput = Awaited<ReturnType<CredentialP0ApiV1["create"]>>;
type InspectOutput = Awaited<ReturnType<CredentialP0ApiV1["inspect"]>>;
const TYPE_04_CREATE: CreateInput = {
  providerId: "openai",
  credentialId: "cred-1",
  label: "lab",
  secret: { plaintext: new Uint8Array(1) },
  idempotencyKey: "create-1",
} satisfies CredentialCreateInput;
const TYPE_04_REPLACE: ReplaceInput = {
  ref: { kind: "credential", id: "cred-1", revision: 1 },
  expectedRevision: 1,
  secret: { plaintext: new Uint8Array(1) },
  idempotencyKey: "replace-1",
} satisfies CredentialReplaceInput;
const TYPE_04_DELETE: DeleteInput = {
  ref: { kind: "credential", id: "cred-1", revision: 1 },
  expectedRevision: 1,
  idempotencyKey: "delete-1",
} satisfies CredentialDeleteInput;
void TYPE_04_CREATE;
void TYPE_04_REPLACE;
void TYPE_04_DELETE;
type ReceiptAssign = CreateOutput extends CredentialMutationReceipt ? true : never;
type SnapshotAssign = InspectOutput extends CredentialSnapshot ? true : never;
const TYPE_04_RECEIPT: ReceiptAssign = true;
const TYPE_04_SNAPSHOT: SnapshotAssign = true;
void TYPE_04_RECEIPT;
void TYPE_04_SNAPSHOT;

describe("WO-ITEM-03-019 leftover CredentialP0ApiV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "contractVersion",
      "cases",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-065");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual(["id", "operation", "expected"]);
    }
  });

  it("source is type-only and denies wrapping seams", () => {
    expect(SOURCE).toContain("export interface CredentialP0ApiV1");
    expect(SOURCE).toContain("from \"../core/application/credential-admin.js\"");
    expect(SOURCE).toContain("CredentialAdminService[\"inspect\"]");
    expect(SOURCE).not.toMatch(/^import (?!type)/m);
    expect(SOURCE).not.toContain("kernel/identity");
    expect(SOURCE).not.toContain("from \"./resolution.js\"");
    expect(SOURCE).not.toContain("composition/");
    expect(SOURCE).not.toContain("create-runtime");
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
      expect(row.expected.from).toBe("CredentialAdminService");
      expect(row.expected.to).toBe("CredentialP0ApiV1");
      expect(SOURCE).toContain("export interface CredentialP0ApiV1");
      expect(SOURCE).not.toContain("export type { CredentialAdminService");
      expect(SOURCE).not.toContain("export interface CredentialAdminService");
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

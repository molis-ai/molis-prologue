import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createCleanConsumerReceipt,
  deriveCleanConsumerExecutionPlan,
  validateCleanConsumerRecipe,
} from "../../../../scripts/test-clean-consumer.mjs";

const ROOT = resolve(import.meta.dirname, "../../../../");
const SECRET = "sk-CleanConsumerSecretNeverPresent000000";
const SPECIFIERS = [
  "@prologue/sdk",
  "@prologue/sdk/agent",
  "@prologue/sdk/app-data",
  "@prologue/sdk/artifact",
  "@prologue/sdk/character",
  "@prologue/sdk/data-source",
  "@prologue/sdk/delivery",
  "@prologue/sdk/function",
  "@prologue/sdk/hooks",
  "@prologue/sdk/host/tauri",
  "@prologue/sdk/mcp",
  "@prologue/sdk/memory",
  "@prologue/sdk/model",
  "@prologue/sdk/permissions",
  "@prologue/sdk/plugin",
  "@prologue/sdk/session",
  "@prologue/sdk/skill",
  "@prologue/sdk/source",
  "@prologue/sdk/testing",
  "@prologue/sdk/tool",
  "@prologue/sdk/ui-control",
] as const;
const DIGEST_A = `sha256:${"a".repeat(64)}`;
const DIGEST_B = `sha256:${"b".repeat(64)}`;
const DIGEST_C = `sha256:${"c".repeat(64)}`;
const DIGEST_D = `sha256:${"d".repeat(64)}`;

type UnknownRecord = Record<string, unknown>;
type Synthetic = Awaited<ReturnType<typeof syntheticCandidate>>;

function compareText(left: string, right: string) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function isPlainObject(value: unknown): value is UnknownRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new TypeError("non-canonical-number");
    return String(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (!isPlainObject(value)) throw new TypeError("non-canonical-object");
  return `{${Object.keys(value).sort(compareText).map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
}

function sha256(value: string | Uint8Array) {
  return `sha256:${createHash("sha256").update(value).digest("hex")}`;
}

function taggedDigest(tag: string, value: unknown) {
  return sha256(`${tag}\0${canonicalJson(value)}`);
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function targets(specifier: string) {
  const suffix = specifier === "@prologue/sdk" ? "index" : specifier.slice("@prologue/sdk/".length);
  return { importPath: `./dist/${suffix}.js`, typesPath: `./dist/${suffix}.d.ts` };
}

function environments(specifier: string) {
  return specifier === "@prologue/sdk/host/tauri" ? ["tauri"] : ["node", "browser", "tauri"];
}

function generatedPayload(specifier: string) {
  if (specifier === "@prologue/sdk") return 'export * from "./package-info.js";\n';
  if (specifier === "@prologue/sdk/function") return 'export * from "./function-p0.js";\n';
  if (specifier === "@prologue/sdk/model") return 'export * from "./model-p0.js";\n';
  if (specifier === "@prologue/sdk/session") return 'export * from "./session-p0.js";\n';
  return "export {};\n";
}

async function exampleFiles() {
  const [packageJson, source, tsconfig] = await Promise.all([
    readFile(join(ROOT, "examples/clean-consumer/package.json"), "utf8"),
    readFile(join(ROOT, "examples/clean-consumer/src/index.ts"), "utf8"),
    readFile(join(ROOT, "examples/clean-consumer/tsconfig.json"), "utf8"),
  ]);
  return { "package.json": packageJson, "src/index.ts": source, "tsconfig.json": tsconfig };
}

async function syntheticCandidate() {
  const rootSourceRef = { ownerItem: "ITEM-01", path: "packages/sdk/src/package-info.ts", digest: DIGEST_A };
  const functionSourceRef = { ownerItem: "ITEM-05", path: "packages/sdk/src/function-p0.ts", digest: DIGEST_A };
  const modelSourceRef = { ownerItem: "ITEM-03", path: "packages/sdk/src/model-p0.ts", digest: DIGEST_A };
  const sessionSourceRef = { ownerItem: "ITEM-04", path: "packages/sdk/src/session-p0.ts", digest: DIGEST_A };
  const sourceBindingSetDigest = taggedDigest("prologue-entrypoint-source-bindings-v1", [
    { specifier: "@prologue/sdk", ...rootSourceRef },
    { specifier: "@prologue/sdk/function", ...functionSourceRef },
    { specifier: "@prologue/sdk/model", ...modelSourceRef },
    { specifier: "@prologue/sdk/session", ...sessionSourceRef },
  ]);
  const identityEntries = SPECIFIERS.map((specifier) => {
    const paths = targets(specifier);
    const implemented = specifier === "@prologue/sdk" || specifier === "@prologue/sdk/function" || specifier === "@prologue/sdk/model" || specifier === "@prologue/sdk/session";
    return {
      specifier,
      exportKey: specifier === "@prologue/sdk" ? "." : `.${specifier.slice("@prologue/sdk".length)}`,
      importPath: paths.importPath,
      typesPath: paths.typesPath,
      environments: environments(specifier),
      state: implemented ? "implemented" : "unavailable",
      reasonCode: implemented ? null : "ENTRYPOINT_SOURCE_UNAVAILABLE",
      sourceRefs: specifier === "@prologue/sdk"
        ? [rootSourceRef]
        : specifier === "@prologue/sdk/function"
          ? [functionSourceRef]
          : specifier === "@prologue/sdk/model"
            ? [modelSourceRef]
            : specifier === "@prologue/sdk/session"
              ? [sessionSourceRef]
              : [],
      generatedSourcePath: `packages/sdk/src/${paths.importPath.slice("./dist/".length, -".js".length)}.ts`,
      generatedBodyKind: specifier === "@prologue/sdk"
        ? "root-package-info-reexport-v1"
        : specifier === "@prologue/sdk/function"
          ? "function-p0-types-reexport-v1"
          : specifier === "@prologue/sdk/model"
            ? "model-p0-types-reexport-v1"
            : specifier === "@prologue/sdk/session"
              ? "session-p0-types-reexport-v1"
              : "unavailable-empty-module-v1",
    };
  });
  const generationIdentityDigest = taggedDigest("prologue-entrypoint-generation-identity-v1", {
    schemaVersion: 1,
    generatorContract: "entrypoint-generation-v3",
    planSchemaVersion: 1,
    generatedSourceSchemaVersion: 1,
    packageName: "@prologue/sdk",
    packageVersion: "1.0.0-rc.3",
    exportManifestDigest: DIGEST_B,
    packageManifestDigest: DIGEST_C,
    sourceBindingSetDigest,
    entries: identityEntries,
  });
  const header = `// @generated by prologue-entrypoint-v1; identity=${generationIdentityDigest}\n`;
  const planEntries = identityEntries.map(({ generatedBodyKind: _generatedBodyKind, ...entry }) => ({
    ...entry,
    generatedSourceDigest: sha256(`${header}${generatedPayload(entry.specifier)}`),
  }));
  const planWithoutDigest = {
    schemaVersion: 1,
    packageName: "@prologue/sdk",
    packageVersion: "1.0.0-rc.3",
    exportManifestDigest: DIGEST_B,
    packageManifestDigest: DIGEST_C,
    sourceBindingSetDigest,
    generationIdentityDigest,
    entries: planEntries,
  };
  const entrypointPlan = { ...planWithoutDigest, planDigest: taggedDigest("prologue-entrypoint-plan-v1", planWithoutDigest) };
  const declarationPaths = [
    ...SPECIFIERS.map((specifier) => targets(specifier).typesPath.slice(2)),
    "dist/package-info.d.ts",
    "dist/function-p0.d.ts",
    "dist/model-p0.d.ts",
    "dist/session-p0.d.ts",
  ].sort(compareText);
  const declarations = declarationPaths.map((path) => ({ path, byteLength: 32, digest: sha256(`declaration:${path}`) }));
  const declarationByPath = new Map(declarations.map((row) => [row.path, row]));
  const entrypoints = planEntries.map((entry) => ({
    specifier: entry.specifier,
    state: entry.state,
    importPath: entry.importPath,
    typesPath: entry.typesPath,
    declarationDigest: declarationByPath.get(entry.typesPath.slice(2))!.digest,
    memberCount: entry.specifier === "@prologue/sdk" ? 1 : entry.specifier === "@prologue/sdk/function" ? 3 : entry.specifier === "@prologue/sdk/model" ? 5 : entry.specifier === "@prologue/sdk/session" ? 8 : 0,
  }));
  const members = [
    {
      specifier: "@prologue/sdk",
      declarationPath: "dist/index.d.ts",
      symbol: "PACKAGE_NAME",
      kind: "value",
      signature: 'export declare const PACKAGE_NAME: "@prologue/sdk";',
    },
    {
      specifier: "@prologue/sdk/function",
      declarationPath: "dist/function.d.ts",
      symbol: "ProductFunctionP0PartialV1",
      kind: "type",
      signature: "export interface ProductFunctionP0PartialV1 { readonly prepare: ProductFunctionPrepareP0ApiV1; readonly run: ProductFunctionRunP0ApiV1; }",
    },
    {
      specifier: "@prologue/sdk/function",
      declarationPath: "dist/function.d.ts",
      symbol: "ProductFunctionPrepareP0ApiV1",
      kind: "type",
      signature: "export interface ProductFunctionPrepareP0ApiV1 { prepare(input: unknown): Promise<unknown>; }",
    },
    {
      specifier: "@prologue/sdk/function",
      declarationPath: "dist/function.d.ts",
      symbol: "ProductFunctionRunP0ApiV1",
      kind: "type",
      signature: "export interface ProductFunctionRunP0ApiV1 { run(input: unknown): Promise<unknown>; }",
    },
    {
      specifier: "@prologue/sdk/model",
      declarationPath: "dist/model.d.ts",
      symbol: "CredentialP0ApiV1",
      kind: "type",
      signature: "export interface CredentialP0ApiV1 { create(input: unknown): Promise<unknown>; }",
    },
    {
      specifier: "@prologue/sdk/model",
      declarationPath: "dist/model.d.ts",
      symbol: "ModelCallP0ApiV1",
      kind: "type",
      signature: "export interface ModelCallP0ApiV1 { start(input: unknown): Promise<unknown>; }",
    },
    {
      specifier: "@prologue/sdk/model",
      declarationPath: "dist/model.d.ts",
      symbol: "ModelCatalogP0ApiV1",
      kind: "type",
      signature: "export interface ModelCatalogP0ApiV1 { list(input: unknown): unknown; }",
    },
    {
      specifier: "@prologue/sdk/model",
      declarationPath: "dist/model.d.ts",
      symbol: "ModelResolutionP0ApiV1",
      kind: "type",
      signature: "export interface ModelResolutionP0ApiV1 { resolve(input: unknown): Promise<unknown>; }",
    },
    {
      specifier: "@prologue/sdk/model",
      declarationPath: "dist/model.d.ts",
      symbol: "ModelRuntimeP0PartialV1",
      kind: "type",
      signature: "export interface ModelRuntimeP0PartialV1 { readonly credentials: CredentialP0ApiV1; }",
    },
    {
      specifier: "@prologue/sdk/session",
      declarationPath: "dist/session.d.ts",
      symbol: "EventP0ApiV1",
      kind: "type",
      signature: "export interface EventP0ApiV1 { subscribe(input: unknown): unknown; }",
    },
    {
      specifier: "@prologue/sdk/session",
      declarationPath: "dist/session.d.ts",
      symbol: "OperationP0ApiV1",
      kind: "type",
      signature: "export interface OperationP0ApiV1 { prepare(input: unknown): Promise<unknown>; }",
    },
    {
      specifier: "@prologue/sdk/session",
      declarationPath: "dist/session.d.ts",
      symbol: "RecoveryStatusP0ApiV1",
      kind: "type",
      signature: "export interface RecoveryStatusP0ApiV1 { inspect(input: unknown): Promise<unknown>; }",
    },
    {
      specifier: "@prologue/sdk/session",
      declarationPath: "dist/session.d.ts",
      symbol: "ResultResourceP0ApiV1",
      kind: "type",
      signature: "export interface ResultResourceP0ApiV1 { create(input: unknown): Promise<unknown>; }",
    },
    {
      specifier: "@prologue/sdk/session",
      declarationPath: "dist/session.d.ts",
      symbol: "SessionDirectoryP0ApiV1",
      kind: "type",
      signature: "export interface SessionDirectoryP0ApiV1 { getDirectoryEntry(input: unknown): Promise<unknown>; }",
    },
    {
      specifier: "@prologue/sdk/session",
      declarationPath: "dist/session.d.ts",
      symbol: "SessionP0ApiV1",
      kind: "type",
      signature: "export interface SessionP0ApiV1 { create(input: unknown): Promise<unknown>; }",
    },
    {
      specifier: "@prologue/sdk/session",
      declarationPath: "dist/session.d.ts",
      symbol: "SessionP0PartialV1",
      kind: "type",
      signature: "export interface SessionP0PartialV1 { readonly sessions: SessionP0ApiV1; }",
    },
    {
      specifier: "@prologue/sdk/session",
      declarationPath: "dist/session.d.ts",
      symbol: "SessionRecoverP0PartialV1",
      kind: "type",
      signature: "export interface SessionRecoverP0PartialV1 { readonly sessions: SessionP0ApiV1; }",
    },
  ];
  const reportWithoutDigest = {
    schemaVersion: 2,
    packageName: "@prologue/sdk",
    packageVersion: "1.0.0-rc.3",
    typescriptVersion: "5.9.3",
    entrypointPlanDigest: entrypointPlan.planDigest,
    declarationGraphDigest: taggedDigest("prologue-api-declaration-graph-v2", declarations),
    declarations,
    entrypoints,
    members,
  };
  const apiSurfaceReport = { ...reportWithoutDigest, digest: taggedDigest("prologue-api-surface-report-v2", reportWithoutDigest) };
  const buildManifest = {
    schemaVersion: 2,
    packageName: "@prologue/sdk",
    packageVersion: "1.0.0-rc.3",
    sourceRevision: "1".repeat(40),
    toolchainDigest: DIGEST_A,
    entrypointPlanDigest: entrypointPlan.planDigest,
    declarationGraphDigest: apiSurfaceReport.declarationGraphDigest,
    apiReportDigest: apiSurfaceReport.digest,
    integrityReportDigest: DIGEST_B,
    tarballDigest: DIGEST_D,
    sbomRef: DIGEST_C,
  };
  const files = await exampleFiles();
  const recipeWithoutDigest = {
    schemaVersion: 2,
    fixtureId: "FX-ITEM-01-006",
    packageName: "@prologue/sdk",
    harnessEnvironment: "node",
    network: "disabled",
    candidate: {
      packageVersion: "1.0.0-rc.3",
      buildManifestDigest: sha256(Buffer.from(`${canonicalJson(buildManifest)}\n`, "utf8")),
      apiReportDigest: apiSurfaceReport.digest,
      entrypointPlanDigest: entrypointPlan.planDigest,
      tarballDigest: DIGEST_D,
    },
    dependencySubstitution: {
      packageManifestSpec: "file:./vendor/prologue-sdk.tgz",
      tarballRelativeRef: "vendor/prologue-sdk.tgz",
    },
    files,
    entries: entrypoints.map((entry, index) => {
      const planEntry = planEntries[index]!;
      const implemented = entry.specifier === "@prologue/sdk" || entry.specifier === "@prologue/sdk/function" || entry.specifier === "@prologue/sdk/model" || entry.specifier === "@prologue/sdk/session";
      return {
        specifier: entry.specifier,
        plannedState: entry.state,
        environments: planEntry.environments,
        importPath: entry.importPath,
        typesPath: entry.typesPath,
        declarationDigest: entry.declarationDigest,
        memberCount: entry.memberCount,
        expectedExecution: implemented ? "passed" : "not_applicable",
        expectedCapabilityEvidence: implemented ? "implemented" : "unavailable",
        reason: implemented ? null : "ENTRYPOINT_SOURCE_UNAVAILABLE",
      };
    }),
  };
  const recipe = { ...recipeWithoutDigest, recipeDigest: taggedDigest("prologue-clean-consumer-recipe-v2", recipeWithoutDigest) };
  return { recipe, entrypointPlan, apiSurfaceReport, buildManifest, tarballDigest: DIGEST_D };
}

function recomputeRecipe(recipe: Synthetic["recipe"]) {
  const { recipeDigest: _recipeDigest, ...withoutDigest } = recipe;
  recipe.recipeDigest = taggedDigest("prologue-clean-consumer-recipe-v2", withoutDigest);
}

function stableError(operation: () => unknown, code: string) {
  let thrown: unknown;
  try {
    operation();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toMatchObject({ message: code, code, retryable: false });
  const record = thrown as Error & { code?: string; cause?: unknown };
  expect(record.stack).toBe(`CleanConsumerError: ${code}`);
  expect(record.cause).toBeUndefined();
  expect(JSON.stringify(thrown)).not.toContain(ROOT);
  expect(JSON.stringify(thrown)).not.toContain(SECRET);
  return thrown;
}

function derive(input: Synthetic) {
  return deriveCleanConsumerExecutionPlan(input);
}

function observations(plan: ReturnType<typeof derive>) {
  return plan.rows.map((row) => ({
    specifier: row.specifier,
    resolution: "passed",
    declarationTypecheck: "passed",
    execution: row.expectedExecution,
    capabilityEvidence: row.expectedCapabilityEvidence,
    reason: row.reason,
  }));
}

describe("clean consumer pure durable-handoff seams", () => {
  it("CC3-01 imports exactly three synchronous pure seams without product output", async () => {
    expect([validateCleanConsumerRecipe, deriveCleanConsumerExecutionPlan, createCleanConsumerReceipt].every(
      (value) => typeof value === "function" && value.constructor.name === "Function",
    )).toBe(true);
    expect((await readdir(join(ROOT, "examples/clean-consumer"))).sort(compareText)).toEqual(["package.json", "src", "tsconfig.json"]);
  });

  it("CC3-02 validates the exact tracked example-backed schema-2 recipe and freezes a deep copy", async () => {
    const candidate = await syntheticCandidate();
    const input = clone(candidate.recipe);
    const validated = validateCleanConsumerRecipe(input);
    expect(validated.entries).toHaveLength(21);
    expect(validated.files).toEqual(await exampleFiles());
    expect(Object.isFrozen(validated)).toBe(true);
    expect(Object.isFrozen(validated.entries)).toBe(true);
    expect(Object.isFrozen(validated.entries[0])).toBe(true);
    (input.entries[0] as { specifier: string }).specifier = "changed-after-validation";
    expect(validated.entries[0]!.specifier).toBe("@prologue/sdk");
  });

  it("CC3-03 rejects missing, extra, noncanonical and bounded recipe inputs", async () => {
    const candidate = await syntheticCandidate();
    const { recipeDigest: _digest, ...missing } = clone(candidate.recipe);
    stableError(() => validateCleanConsumerRecipe(missing), "CLEAN_CONSUMER_RECIPE_INVALID");
    stableError(() => validateCleanConsumerRecipe({ ...clone(candidate.recipe), extra: true }), "CLEAN_CONSUMER_RECIPE_INVALID");
    const symbol = clone(candidate.recipe) as Synthetic["recipe"] & { [key: symbol]: boolean };
    Object.defineProperty(symbol, Symbol("hidden"), { enumerable: false, value: true });
    stableError(() => validateCleanConsumerRecipe(symbol), "CLEAN_CONSUMER_RECIPE_INVALID");
    const oversized = clone(candidate.recipe);
    oversized.files["src/index.ts"] = "x".repeat(1_048_577);
    recomputeRecipe(oversized);
    stableError(() => validateCleanConsumerRecipe(oversized), "CLEAN_CONSUMER_RECIPE_INVALID");
  });

  it("CC3-04 rejects workspace, range, deep, private, dynamic and Adeptify consumer sources", async () => {
    const candidate = await syntheticCandidate();
    for (const dependency of ["workspace:*", "^1.0.0", "link:../sdk", "../sdk", "git+https://example.invalid/sdk.git"] as const) {
      const mutant = clone(candidate.recipe);
      const parsed = JSON.parse(mutant.files["package.json"]) as { dependencies: Record<string, string> };
      parsed.dependencies["@prologue/sdk"] = dependency;
      mutant.files["package.json"] = `${JSON.stringify(parsed)}\n`;
      recomputeRecipe(mutant);
      stableError(() => validateCleanConsumerRecipe(mutant), "CLEAN_CONSUMER_DEPENDENCY_INVALID");
    }
    for (const source of [
      candidate.recipe.files["src/index.ts"].replace('"@prologue/sdk/agent"', '"@prologue/sdk/dist/agent.js"'),
      `${candidate.recipe.files["src/index.ts"]}\nimport "@adeptify/private";\n`,
      `${candidate.recipe.files["src/index.ts"]}\nvoid import("@prologue/sdk");\n`,
    ]) {
      const mutant = clone(candidate.recipe);
      mutant.files["src/index.ts"] = source;
      recomputeRecipe(mutant);
      stableError(() => validateCleanConsumerRecipe(mutant), "CLEAN_CONSUMER_IMPORT_SET_INVALID");
    }
  });

  it("CC3-05 derives exactly 21 resolution and declaration rows with root-only Node execution", async () => {
    const candidate = await syntheticCandidate();
    const plan = derive(candidate);
    expect(plan.rows).toHaveLength(21);
    expect(plan.rows.every((row) => row.expectedResolution === "passed" && row.expectedDeclarationTypecheck === "passed")).toBe(true);
    expect(plan.rows.filter((row) => row.expectedExecution === "passed").map((row) => row.specifier)).toEqual([
      "@prologue/sdk",
      "@prologue/sdk/function",
      "@prologue/sdk/model",
      "@prologue/sdk/session",
    ]);
    expect(plan.rows.filter((row) => row.state === "unavailable")).toHaveLength(17);
    expect(plan.rows.find((row) => row.specifier === "@prologue/sdk/host/tauri")).toMatchObject({
      environments: ["tauri"], expectedExecution: "not_applicable", expectedCapabilityEvidence: "unavailable",
    });
  });

  it("CC3-06 rejects each five-way candidate identity mismatch", async () => {
    const candidate = await syntheticCandidate();
    const mutations: Array<(value: Synthetic) => void> = [
      (value) => { value.tarballDigest = DIGEST_A; },
      (value) => { value.recipe.candidate.tarballDigest = DIGEST_A; recomputeRecipe(value.recipe); },
      (value) => { value.recipe.candidate.buildManifestDigest = DIGEST_A; recomputeRecipe(value.recipe); },
      (value) => { value.recipe.candidate.entrypointPlanDigest = DIGEST_A; recomputeRecipe(value.recipe); },
      (value) => { value.recipe.candidate.apiReportDigest = DIGEST_A; recomputeRecipe(value.recipe); },
      (value) => { value.buildManifest.apiReportDigest = DIGEST_A; },
    ];
    for (const mutate of mutations) {
      const mutant = clone(candidate);
      mutate(mutant);
      stableError(() => derive(mutant), "CLEAN_CONSUMER_IDENTITY_MISMATCH");
    }
  });

  it("CC3-07 rejects coherent recipe row drift and unavailable capability inflation", async () => {
    const candidate = await syntheticCandidate();
    const declaration = clone(candidate);
    declaration.recipe.entries[1]!.declarationDigest = DIGEST_A;
    recomputeRecipe(declaration.recipe);
    stableError(() => derive(declaration), "CLEAN_CONSUMER_IDENTITY_MISMATCH");
    for (const mutate of [
      (value: Synthetic) => { value.recipe.entries[1]!.expectedExecution = "passed"; },
      (value: Synthetic) => { value.recipe.entries[1]!.expectedCapabilityEvidence = "implemented"; },
      (value: Synthetic) => { value.recipe.entries[1]!.memberCount = 1; },
    ]) {
      const mutant = clone(candidate);
      mutate(mutant);
      recomputeRecipe(mutant.recipe);
      stableError(() => derive(mutant), "CLEAN_CONSUMER_RECIPE_INVALID");
    }
  });

  it("CC3-08 creates one canonical frozen passed receipt without path or capability inflation", async () => {
    const plan = derive(await syntheticCandidate());
    const receipt = createCleanConsumerReceipt({
      executionPlan: plan,
      observedRows: observations(plan),
      scratchRef: `clean-consumer:${"f".repeat(64)}`,
      cleanup: "completed",
    });
    expect(receipt).toMatchObject({ schemaVersion: 1, status: "passed", cleanup: "completed" });
    expect(receipt.rows).toHaveLength(21);
    expect(receipt.rows.filter((row) => row.execution === "passed").map((row) => row.specifier)).toEqual([
      "@prologue/sdk",
      "@prologue/sdk/function",
      "@prologue/sdk/model",
      "@prologue/sdk/session",
    ]);
    expect(receipt.receiptDigest).toBe(taggedDigest("prologue-clean-consumer-receipt-v1", (({ receiptDigest: _receiptDigest, ...rest }) => rest)(receipt)));
    expect(Object.isFrozen(receipt.rows[0])).toBe(true);
    expect(canonicalJson(receipt)).not.toContain(ROOT);
  });

  it("CC3-09 rejects missing, duplicate, unresolved, untyped and false execution observations", async () => {
    const plan = derive(await syntheticCandidate());
    const valid = observations(plan);
    const mutations = [
      valid.slice(1),
      valid.map((row, index) => index === 1 ? { ...row, specifier: valid[0]!.specifier } : row),
      valid.map((row, index) => index === 1 ? { ...row, resolution: "failed" } : row),
      valid.map((row, index) => index === 1 ? { ...row, declarationTypecheck: "failed" } : row),
      valid.map((row, index) => index === 1 ? { ...row, execution: "passed" } : row),
    ];
    for (const observedRows of mutations) {
      stableError(() => createCleanConsumerReceipt({
        executionPlan: plan,
        observedRows,
        scratchRef: `clean-consumer:${"e".repeat(64)}`,
        cleanup: "completed",
      }), "CLEAN_CONSUMER_EXECUTION_SET_MISMATCH");
    }
  });

  it("CC3-10 rejects unsafe receipt aliases and redacts hostile thrown values", async () => {
    const plan = derive(await syntheticCandidate());
    stableError(() => createCleanConsumerReceipt({
      executionPlan: plan,
      observedRows: observations(plan),
      scratchRef: ROOT,
      cleanup: "completed",
    }), "CLEAN_CONSUMER_RECEIPT_INVALID");
    stableError(() => createCleanConsumerReceipt({
      executionPlan: plan,
      observedRows: observations(plan),
      scratchRef: `clean-consumer:${"d".repeat(64)}`,
      cleanup: "unknown",
    }), "CLEAN_CONSUMER_RECEIPT_INVALID");
    const proxy = new Proxy({}, { ownKeys: () => { throw new Error(`${SECRET}${ROOT}`); } });
    const error = stableError(() => validateCleanConsumerRecipe(proxy), "CLEAN_CONSUMER_RECIPE_INVALID");
    expect(error).not.toBe(proxy);
  });
});

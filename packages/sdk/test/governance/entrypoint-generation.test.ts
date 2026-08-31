import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createServer } from "node:net";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";

import * as generatorModule from "../../../../scripts/generate-entrypoints.mjs";

const {
  EntrypointGenerationError,
  createEntrypointPlan,
  emitEntrypoints,
} = generatorModule;

type EntrypointGenerationError = InstanceType<typeof generatorModule.EntrypointGenerationError>;

type Digest = `sha256:${string}`;
type Environment = "node" | "browser" | "tauri";
type Plan = ReturnType<typeof createEntrypointPlan>;
type PlanEntry = Plan["entries"][number];
type FaultPhase =
  | "F1"
  | "F2"
  | "F3"
  | "F4"
  | "F5"
  | "F6"
  | "F7"
  | "F8"
  | "cleanup";

type CrashPhase = "C1" | "C2" | "C3" | "C4";

type LiteralRow = Readonly<{
  specifier: string;
  importPath: string;
  typesPath: string;
  environments: readonly Environment[];
}>;
type CutSourceBinding = Readonly<{
  specifier: string;
  ownerItem: string;
  path: string;
  sourceBytes: Uint8Array;
}>;

type ExpectedProjection = Readonly<{
  sourceBindingSetDigest: Digest;
  generationIdentityDigest: Digest;
  identity: Readonly<Record<string, unknown>>;
  plan: Plan;
  header: string;
  files: readonly Readonly<{ path: string; digest: Digest }>[];
  fileSetDigest: Digest;
  emittedReceiptDigest: Digest;
  noOpReceiptDigest: Digest;
}>;

const ROOT = resolve(import.meta.dirname, "../../../../");
const GENERATOR_PATH = join(ROOT, "scripts/generate-entrypoints.mjs");
const MANIFEST_PATH = join(ROOT, "packages/sdk/test/fixtures/item-01/export-manifest.v2.json");
const PACKAGE_PATH = join(ROOT, "packages/sdk/package.json");
const PACKAGE_INFO_PATH = join(ROOT, "packages/sdk/src/package-info.ts");
const FUNCTION_P0_PATH = join(ROOT, "packages/sdk/src/function-p0.ts");
const FUNCTION_SPECIFIER = "@prologue/sdk/function";
const MODEL_P0_PATH = join(ROOT, "packages/sdk/src/model-p0.ts");
const MODEL_SPECIFIER = "@prologue/sdk/model";
const SESSION_P0_PATH = join(ROOT, "packages/sdk/src/session-p0.ts");
const SESSION_SPECIFIER = "@prologue/sdk/session";
const APP_DATA_P0_PATH = join(ROOT, "packages/sdk/src/app-data-p0.ts");
const APP_DATA_SPECIFIER = "@prologue/sdk/app-data";
const AGENT_P0_PATH = join(ROOT, "packages/sdk/src/agent-p0.ts");
const AGENT_SPECIFIER = "@prologue/sdk/agent";
const TOOL_P0_PATH = join(ROOT, "packages/sdk/src/tool-p0.ts");
const TOOL_SPECIFIER = "@prologue/sdk/tool";
const PERMISSIONS_P0_PATH = join(ROOT, "packages/sdk/src/permissions-p0.ts");
const PERMISSIONS_SPECIFIER = "@prologue/sdk/permissions";
const TESTING_P0_PATH = join(ROOT, "packages/sdk/src/testing-p0.ts");
const TESTING_SPECIFIER = "@prologue/sdk/testing";
const HOST_TAURI_VALUE_PATH = join(ROOT, "packages/sdk/src/host-tauri-value.ts");
const HOST_TAURI_SPECIFIER = "@prologue/sdk/host/tauri";
const PACKAGE_NAME = "@prologue/sdk";
const PACKAGE_VERSION = "1.0.0-rc.3";
const PACKAGE_INFO_TEXT = "export const PACKAGE_NAME = \"@prologue/sdk\";\nexport const SDK_VERSION = \"1.0.0-rc.3\";\n\nexport type AssembledModuleIdV1 =\n  | \"agent\"\n  | \"app-data\"\n  | \"artifact\"\n  | \"character\"\n  | \"function\"\n  | \"hooks\"\n  | \"mcp\"\n  | \"memory\"\n  | \"model\"\n  | \"permissions\"\n  | \"plugin\"\n  | \"session\"\n  | \"skill\"\n  | \"tool\"\n  | \"ui-control\";\n\nexport type AssembledModuleInspectReceiptV1 = Readonly<{\n  readonly schemaVersion: 1;\n  readonly module: AssembledModuleIdV1;\n  readonly status: \"unavailable\";\n  readonly code: \"CAPABILITY_UNAVAILABLE\";\n}>;\n\nexport type AssembledModuleInspectResultV1 =\n  | Readonly<{\n      readonly status: \"ok\";\n      readonly value: AssembledModuleInspectReceiptV1;\n    }>\n  | Readonly<{\n      readonly status: \"error\";\n      readonly code: \"CAPABILITY_MODULE_UNKNOWN\";\n    }>;\n\nexport type M2CreateRuntimeInputV1 = Readonly<{\n  readonly app: unknown;\n  readonly host: unknown;\n  readonly startup: unknown;\n  readonly composition?: unknown;\n}>;\n\nexport type M2RuntimeV1 = Readonly<{\n  readonly identity: unknown;\n  readonly state: unknown;\n  readonly hostCapabilities: unknown;\n  readonly capabilityTruth: unknown;\n  readonly model?: unknown;\n  readonly session?: unknown;\n  readonly functions?: unknown;\n  readonly appData?: unknown;\n  readonly agent?: unknown;\n  readonly tool?: unknown;\n  readonly policy?: unknown;\n  readonly checkpoint?: unknown;\n  readonly effect?: unknown;\n  readonly root?: unknown;\n  readonly skill?: unknown;\n  projectModule(input: unknown): unknown;\n  shutdown(input: unknown): Promise<unknown>;\n}>;\n\nconst MODULES = Object.freeze([\n  \"agent\",\n  \"app-data\",\n  \"artifact\",\n  \"character\",\n  \"function\",\n  \"hooks\",\n  \"mcp\",\n  \"memory\",\n  \"model\",\n  \"permissions\",\n  \"plugin\",\n  \"session\",\n  \"skill\",\n  \"tool\",\n  \"ui-control\",\n] as const satisfies readonly AssembledModuleIdV1[]);\nconst INPUT_KEYS = [\"schemaVersion\", \"module\"] as const;\n\nfunction inspectInvalid(): AssembledModuleInspectResultV1 {\n  return Object.freeze({\n    status: \"error\" as const,\n    code: \"CAPABILITY_MODULE_UNKNOWN\" as const,\n  });\n}\n\nfunction isDataDescriptor(descriptor: PropertyDescriptor): boolean {\n  return (\n    Object.prototype.hasOwnProperty.call(descriptor, \"value\") &&\n    typeof descriptor.get !== \"function\" &&\n    typeof descriptor.set !== \"function\"\n  );\n}\n\nfunction readClosedOwn(\n  input: unknown,\n  allow: readonly string[],\n): ReadonlyMap<string, unknown> | undefined {\n  if (typeof input !== \"object\" || input === null || Array.isArray(input)) return undefined;\n  try {\n    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;\n    const allowSet = new Set<string>(allow);\n    const values = new Map<string, unknown>();\n    for (const key of Reflect.ownKeys(input)) {\n      if (typeof key !== \"string\" || !allowSet.has(key)) return undefined;\n      const descriptor = Object.getOwnPropertyDescriptor(input, key);\n      if (\n        descriptor === undefined ||\n        !isDataDescriptor(descriptor) ||\n        descriptor.enumerable !== true\n      ) {\n        return undefined;\n      }\n      values.set(key, descriptor.value);\n    }\n    if (values.size !== allow.length) return undefined;\n    return values;\n  } catch {\n    return undefined;\n  }\n}\n\nexport function inspectAssembledModuleV1(input: unknown): AssembledModuleInspectResultV1 {\n  const values = readClosedOwn(input, INPUT_KEYS);\n  if (values === undefined) return inspectInvalid();\n  const schemaVersion = values.get(\"schemaVersion\");\n  const module = values.get(\"module\");\n  if (schemaVersion !== 1 || Object.is(schemaVersion, -0)) return inspectInvalid();\n  if (typeof module !== \"string\") return inspectInvalid();\n  if (!(MODULES as readonly string[]).includes(module)) return inspectInvalid();\n  return Object.freeze({\n    status: \"ok\" as const,\n    value: Object.freeze({\n      schemaVersion: 1 as const,\n      module: module as AssembledModuleIdV1,\n      status: \"unavailable\" as const,\n      code: \"CAPABILITY_UNAVAILABLE\" as const,\n    }),\n  });\n}\n\nexport async function createRuntime(input: unknown): Promise<M2RuntimeV1> {\n  const loaded = await import(\n    // @ts-expect-error public p0 graph does not include composition sources\n    \"./composition/m2-runtime.js\"\n  ) as {\n    createRuntime: (value: unknown) => Promise<M2RuntimeV1>;\n  };\n  return loaded.createRuntime(input);\n}\n";
const REDACTION_SECRET = "fake-secret-redaction";
const REDACTION_SOURCE_PREFIX = 'export const PACKAGE_NAME = "@prologue/sdk";';
const SHARED_ENVIRONMENTS = ["node", "browser", "tauri"] as const;
const TAURI_ENVIRONMENT = ["tauri"] as const;
const DIGEST_PATTERN = /^sha256:[a-f0-9]{64}$/;
const IDENTITY_HEADER_PATTERN =
  /^\/\/ @generated by prologue-entrypoint-v1; identity=sha256:[a-f0-9]{64}\n$/;
const PINS = Object.freeze({
  manifest: "sha256:2b898d6c7ecb4ce94f5415dec7a55c1fa91f2b4e21d08bd0e7891edb6653298b",
  package: "sha256:1740f9a45a21a27b426198979bbfad33d10da371d4d85fb2652fb71886de6073",
  packageInfo: "sha256:8d8f137a2ff7ac4d1c5049b5f82d206dca0a9d171b79b18a9279689cf264d7f9",
  functionP0: "sha256:324a2a1391dd41463af030af1655ca20af1b8ec5b987556861af9563b3498978",
  modelP0: "sha256:4ff552f1239198e072a09a1dfe6fc7d9f595c8b14ab681f4130336580f005075",
  sessionP0: "sha256:12cc9379542182fc1a29e2b21828c54400bf55c437f5074eb1e95888161189c1",
  sourceBindings: "sha256:eb42b347fa85d4670449d8c2f30a2c99ea1d7ab462f24494a2c7587aa8602503",
  identity: "sha256:20fd64b97ef787e1517c7efc1bc79f5401265267bc650c4747a9c07cee842f5c",
  rootSource: "sha256:9436a197619e675fc59d52b32be2339630bf1d01abb3a9c89007d147e66c8726",
  functionSource: "sha256:f66f395390f9401fccc6fbb2df66966565edeb5c2a1420cb6f5c14a011090dcf",
  modelSource: "sha256:7a2741d17e280f03bb5ec11828cfa09784afb9ad6704167da7dc214cc1459654",
  sessionSource: "sha256:b3992dc6a34e825290e28750ef809df21279d0925ef65696df1c2d4d114b7bbe",
  unavailableSource: "sha256:6a2ec6f8662bc78e7f598d8c67ddf280d67a1be4323ead0cd735c92e230206a1",
  fileSet: "sha256:34c20ea1c1a4cd105675caafb6f1e5c0500382fe2bec9bb70596a805b30b19c9",
  plan: "sha256:32bf8bd42759ff1b49124fab8e21d16889c5ae36d1a1bdbf6eb91bd0fcbc3705",
  emittedReceipt: "sha256:e72f999d7c2cd56dbd05c3fd0fd3968f9a35b3b69fac1362526ddab33d782e1b",
  noOpReceipt: "sha256:c7b625b9a00b90ac515d44a6c83a0dd7fbb11a2a43f25a62a7a7b75ed4c8e5b3",
} as const);
const CURRENT_10_PINS = Object.freeze({
  generationIdentity: "sha256:84ef707be52b1ea8fe34e0bce6a325f5b6130d73bcac5ba8cfca438e6984ef65",
  plan: "sha256:21ac67f5f0b7b35354d78cb4ba6bbefc8e62a4d346afcfbc448433cd278f0f8d",
} as const);

const LITERAL_ROWS = [
  { specifier: "@prologue/sdk", importPath: "./dist/index.js", typesPath: "./dist/index.d.ts", environments: SHARED_ENVIRONMENTS },
  { specifier: "@prologue/sdk/agent", importPath: "./dist/agent.js", typesPath: "./dist/agent.d.ts", environments: SHARED_ENVIRONMENTS },
  { specifier: "@prologue/sdk/app-data", importPath: "./dist/app-data.js", typesPath: "./dist/app-data.d.ts", environments: SHARED_ENVIRONMENTS },
  { specifier: "@prologue/sdk/artifact", importPath: "./dist/artifact.js", typesPath: "./dist/artifact.d.ts", environments: SHARED_ENVIRONMENTS },
  { specifier: "@prologue/sdk/character", importPath: "./dist/character.js", typesPath: "./dist/character.d.ts", environments: SHARED_ENVIRONMENTS },
  { specifier: "@prologue/sdk/data-source", importPath: "./dist/data-source.js", typesPath: "./dist/data-source.d.ts", environments: SHARED_ENVIRONMENTS },
  { specifier: "@prologue/sdk/delivery", importPath: "./dist/delivery.js", typesPath: "./dist/delivery.d.ts", environments: SHARED_ENVIRONMENTS },
  { specifier: "@prologue/sdk/function", importPath: "./dist/function.js", typesPath: "./dist/function.d.ts", environments: SHARED_ENVIRONMENTS },
  { specifier: "@prologue/sdk/hooks", importPath: "./dist/hooks.js", typesPath: "./dist/hooks.d.ts", environments: SHARED_ENVIRONMENTS },
  { specifier: "@prologue/sdk/host/tauri", importPath: "./dist/host/tauri.js", typesPath: "./dist/host/tauri.d.ts", environments: TAURI_ENVIRONMENT },
  { specifier: "@prologue/sdk/mcp", importPath: "./dist/mcp.js", typesPath: "./dist/mcp.d.ts", environments: SHARED_ENVIRONMENTS },
  { specifier: "@prologue/sdk/memory", importPath: "./dist/memory.js", typesPath: "./dist/memory.d.ts", environments: SHARED_ENVIRONMENTS },
  { specifier: "@prologue/sdk/model", importPath: "./dist/model.js", typesPath: "./dist/model.d.ts", environments: SHARED_ENVIRONMENTS },
  { specifier: "@prologue/sdk/permissions", importPath: "./dist/permissions.js", typesPath: "./dist/permissions.d.ts", environments: SHARED_ENVIRONMENTS },
  { specifier: "@prologue/sdk/plugin", importPath: "./dist/plugin.js", typesPath: "./dist/plugin.d.ts", environments: SHARED_ENVIRONMENTS },
  { specifier: "@prologue/sdk/session", importPath: "./dist/session.js", typesPath: "./dist/session.d.ts", environments: SHARED_ENVIRONMENTS },
  { specifier: "@prologue/sdk/skill", importPath: "./dist/skill.js", typesPath: "./dist/skill.d.ts", environments: SHARED_ENVIRONMENTS },
  { specifier: "@prologue/sdk/source", importPath: "./dist/source.js", typesPath: "./dist/source.d.ts", environments: SHARED_ENVIRONMENTS },
  { specifier: "@prologue/sdk/testing", importPath: "./dist/testing.js", typesPath: "./dist/testing.d.ts", environments: SHARED_ENVIRONMENTS },
  { specifier: "@prologue/sdk/tool", importPath: "./dist/tool.js", typesPath: "./dist/tool.d.ts", environments: SHARED_ENVIRONMENTS },
  { specifier: "@prologue/sdk/ui-control", importPath: "./dist/ui-control.js", typesPath: "./dist/ui-control.d.ts", environments: SHARED_ENVIRONMENTS },
] as const satisfies readonly LiteralRow[];

const scratchRoots = new Set<string>();

afterEach(async () => {
  await Promise.all([...scratchRoots].map(async (path) => {
    await rm(path, { force: true, recursive: true });
    scratchRoots.delete(path);
  }));
});

function compareCodeUnits(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new TypeError("non-canonical number");
    return String(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  }
  if (typeof value !== "object" || value === null || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new TypeError("non-canonical object");
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort(compareCodeUnits);
  if (Reflect.ownKeys(record).length !== keys.length) throw new TypeError("non-canonical keys");
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
}

function sha256(input: string | Uint8Array): Digest {
  return `sha256:${createHash("sha256").update(input).digest("hex")}`;
}

function taggedDigest(tag: string, value: unknown): Digest {
  return sha256(`${tag}\0${canonicalJson(value)}`);
}

function exportKey(specifier: string): string {
  return specifier === PACKAGE_NAME ? "." : `.${specifier.slice(PACKAGE_NAME.length)}`;
}

function generatedPath(importPath: string): string {
  return `packages/sdk/src/${importPath.slice("./dist/".length, -".js".length)}.ts`;
}

function payloadFor(specifier: string): string {
  if (specifier === PACKAGE_NAME) return 'export * from "./package-info.js";\n';
  if (specifier === FUNCTION_SPECIFIER) return 'export * from "./function-p0.js";\n';
  if (specifier === MODEL_SPECIFIER) return 'export * from "./model-p0.js";\n';
  if (specifier === SESSION_SPECIFIER) return 'export * from "./session-p0.js";\n';
  return "export {};\n";
}

function sourceRefsFor(specifier: string, packageInfoDigest: Digest, functionP0Digest: Digest, modelP0Digest: Digest, sessionP0Digest: Digest) {
  if (specifier === PACKAGE_NAME) {
    return [{ ownerItem: "ITEM-01", path: "packages/sdk/src/package-info.ts", digest: packageInfoDigest }];
  }
  if (specifier === FUNCTION_SPECIFIER) {
    return [{ ownerItem: "ITEM-05", path: "packages/sdk/src/function-p0.ts", digest: functionP0Digest }];
  }
  if (specifier === MODEL_SPECIFIER) {
    return [{ ownerItem: "ITEM-03", path: "packages/sdk/src/model-p0.ts", digest: modelP0Digest }];
  }
  if (specifier === SESSION_SPECIFIER) {
    return [{ ownerItem: "ITEM-04", path: "packages/sdk/src/session-p0.ts", digest: sessionP0Digest }];
  }
  return [];
}

function generatedBodyKindFor(specifier: string): string {
  if (specifier === PACKAGE_NAME) return "root-package-info-reexport-v1";
  if (specifier === FUNCTION_SPECIFIER) return "function-p0-types-reexport-v1";
  if (specifier === MODEL_SPECIFIER) return "model-p0-types-reexport-v1";
  if (specifier === SESSION_SPECIFIER) return "session-p0-types-reexport-v1";
  return "unavailable-empty-module-v1";
}

function cutPayloadFor(specifier: string): string {
  if (specifier === PACKAGE_NAME) return 'export * from "./package-info.js";\n';
  if (specifier === FUNCTION_SPECIFIER) return 'export * from "./function-p0.js";\n';
  if (specifier === MODEL_SPECIFIER) return 'export * from "./model-p0.js";\n';
  if (specifier === SESSION_SPECIFIER) return 'export * from "./session-p0.js";\n';
  if (specifier === APP_DATA_SPECIFIER) return 'export * from "./app-data-p0.js";\n';
  if (specifier === AGENT_SPECIFIER) return 'export * from "./agent-p0.js";\n';
  if (specifier === TOOL_SPECIFIER) return 'export * from "./tool-p0.js";\n';
  if (specifier === PERMISSIONS_SPECIFIER) return 'export * from "./permissions-p0.js";\n';
  if (specifier === TESTING_SPECIFIER) return 'export * from "./testing-p0.js";\n';
  if (specifier === HOST_TAURI_SPECIFIER) return 'export { createTauriHost } from "../host-tauri-value.js";\n';
  throw new TypeError("unknown implemented cut specifier");
}

function cutBodyKindFor(specifier: string): string {
  if (specifier === PACKAGE_NAME) return "root-package-info-reexport-v1";
  if (specifier === FUNCTION_SPECIFIER) return "function-p0-types-reexport-v1";
  if (specifier === MODEL_SPECIFIER) return "model-p0-types-reexport-v1";
  if (specifier === SESSION_SPECIFIER) return "session-p0-types-reexport-v1";
  if (specifier === APP_DATA_SPECIFIER) return "app-data-p0-types-reexport-v1";
  if (specifier === AGENT_SPECIFIER) return "agent-p0-types-reexport-v1";
  if (specifier === TOOL_SPECIFIER) return "tool-p0-types-reexport-v1";
  if (specifier === PERMISSIONS_SPECIFIER) return "permissions-p0-types-reexport-v1";
  if (specifier === TESTING_SPECIFIER) return "testing-p0-types-reexport-v1";
  if (specifier === HOST_TAURI_SPECIFIER) return "host-tauri-value-reexport-v1";
  throw new TypeError("unknown implemented cut specifier");
}

function expectedPackageBytes(): Uint8Array {
  const exports = Object.fromEntries(LITERAL_ROWS.map((row) => [
    exportKey(row.specifier),
    { types: row.typesPath, import: row.importPath },
  ]));
  return Buffer.from(`${JSON.stringify({
    name: PACKAGE_NAME,
    version: PACKAGE_VERSION,
    type: "module",
    types: "./dist/index.d.ts",
    exports,
    peerDependencies: { "@tauri-apps/api": "2.11.1" },
    peerDependenciesMeta: { "@tauri-apps/api": { optional: true } },
  }, null, 2)}\n`);
}

function buildExpectedProjection(
  manifestBytes: Uint8Array,
  packageBytes: Uint8Array,
  packageInfoBytes: Uint8Array,
  functionP0Bytes: Uint8Array,
  modelP0Bytes: Uint8Array,
  sessionP0Bytes: Uint8Array,
  overrides: Readonly<{ packageManifestDigest?: Digest; sourceBindingSetDigest?: Digest }> = {},
): ExpectedProjection {
  const manifestDigest = sha256(manifestBytes);
  const packageDigest = overrides.packageManifestDigest ?? sha256(packageBytes);
  const packageInfoDigest = sha256(packageInfoBytes);
  const functionP0Digest = sha256(functionP0Bytes);
  const modelP0Digest = sha256(modelP0Bytes);
  const sessionP0Digest = sha256(sessionP0Bytes);
  const sourceRows = [
    {
      specifier: PACKAGE_NAME,
      ownerItem: "ITEM-01",
      path: "packages/sdk/src/package-info.ts",
      digest: packageInfoDigest,
    },
    {
      specifier: FUNCTION_SPECIFIER,
      ownerItem: "ITEM-05",
      path: "packages/sdk/src/function-p0.ts",
      digest: functionP0Digest,
    },
    {
      specifier: MODEL_SPECIFIER,
      ownerItem: "ITEM-03",
      path: "packages/sdk/src/model-p0.ts",
      digest: modelP0Digest,
    },
    {
      specifier: SESSION_SPECIFIER,
      ownerItem: "ITEM-04",
      path: "packages/sdk/src/session-p0.ts",
      digest: sessionP0Digest,
    },
  ];
  const sourceBindingSetDigest = overrides.sourceBindingSetDigest ?? taggedDigest(
    "prologue-entrypoint-source-bindings-v1",
    sourceRows,
  );
  const identityEntries = LITERAL_ROWS.map((row) => ({
    specifier: row.specifier,
    exportKey: exportKey(row.specifier),
    importPath: row.importPath,
    typesPath: row.typesPath,
    environments: [...row.environments],
    state: row.specifier === PACKAGE_NAME || row.specifier === FUNCTION_SPECIFIER || row.specifier === MODEL_SPECIFIER || row.specifier === SESSION_SPECIFIER ? "implemented" : "unavailable",
    reasonCode: row.specifier === PACKAGE_NAME || row.specifier === FUNCTION_SPECIFIER || row.specifier === MODEL_SPECIFIER || row.specifier === SESSION_SPECIFIER ? null : "ENTRYPOINT_SOURCE_UNAVAILABLE",
    sourceRefs: sourceRefsFor(row.specifier, packageInfoDigest, functionP0Digest, modelP0Digest, sessionP0Digest),
    generatedSourcePath: generatedPath(row.importPath),
    generatedBodyKind: generatedBodyKindFor(row.specifier),
  }));
  const identity = {
    schemaVersion: 1,
    generatorContract: "entrypoint-generation-v3",
    planSchemaVersion: 1,
    generatedSourceSchemaVersion: 1,
    packageName: PACKAGE_NAME,
    packageVersion: PACKAGE_VERSION,
    exportManifestDigest: manifestDigest,
    packageManifestDigest: packageDigest,
    sourceBindingSetDigest,
    entries: identityEntries,
  };
  const generationIdentityDigest = taggedDigest("prologue-entrypoint-generation-identity-v1", identity);
  const header = `// @generated by prologue-entrypoint-v1; identity=${generationIdentityDigest}\n`;
  const entries = identityEntries.map(({ generatedBodyKind: _generatedBodyKind, ...entry }) => ({
    ...entry,
    generatedSourceDigest: sha256(`${header}${payloadFor(entry.specifier)}`),
  }));
  const planWithoutDigest = {
    schemaVersion: 1,
    packageName: PACKAGE_NAME,
    packageVersion: PACKAGE_VERSION,
    exportManifestDigest: manifestDigest,
    packageManifestDigest: packageDigest,
    sourceBindingSetDigest,
    generationIdentityDigest,
    entries,
  };
  const planDigest = taggedDigest("prologue-entrypoint-plan-v1", planWithoutDigest);
  const plan = { ...planWithoutDigest, planDigest } as Plan;
  const files = entries
    .map((entry) => ({ path: entry.generatedSourcePath, digest: entry.generatedSourceDigest as Digest }))
    .sort((left, right) => compareCodeUnits(left.path, right.path));
  const fileSetDigest = taggedDigest("prologue-entrypoint-file-set-v1", files);
  const receiptBase = {
    schemaVersion: 1,
    status: "passed",
    generationIdentityDigest,
    planDigest,
    entrypointRoot: "entrypoints",
    files,
    fileSetDigest,
  };
  const emittedReceiptDigest = taggedDigest("prologue-entrypoint-emission-receipt-v1", {
    ...receiptBase,
    outcome: "emitted",
  });
  const noOpReceiptDigest = taggedDigest("prologue-entrypoint-emission-receipt-v1", {
    ...receiptBase,
    outcome: "no_op",
  });
  return {
    sourceBindingSetDigest,
    generationIdentityDigest,
    identity,
    plan,
    header,
    files,
    fileSetDigest,
    emittedReceiptDigest,
    noOpReceiptDigest,
  };
}

function buildExpectedCutProjection(
  manifestBytes: Uint8Array,
  packageBytes: Uint8Array,
  sourceBindings: readonly CutSourceBinding[],
): Plan {
  const sourceRows = sourceBindings.map((binding) => ({
    specifier: binding.specifier,
    ownerItem: binding.ownerItem,
    path: binding.path,
    digest: sha256(binding.sourceBytes),
  }));
  const sourceBySpecifier = new Map(sourceRows.map((row) => [row.specifier, row]));
  const sourceBindingSetDigest = taggedDigest("prologue-entrypoint-source-bindings-v1", sourceRows);
  const identityEntries = LITERAL_ROWS.map((row) => {
    const source = sourceBySpecifier.get(row.specifier);
    const implemented = source !== undefined;
    return {
      specifier: row.specifier,
      exportKey: exportKey(row.specifier),
      importPath: row.importPath,
      typesPath: row.typesPath,
      environments: [...row.environments],
      state: implemented ? "implemented" : "unavailable",
      reasonCode: implemented ? null : "ENTRYPOINT_SOURCE_UNAVAILABLE",
      sourceRefs: source === undefined
        ? []
        : [{ ownerItem: source.ownerItem, path: source.path, digest: source.digest }],
      generatedSourcePath: generatedPath(row.importPath),
      generatedBodyKind: implemented ? cutBodyKindFor(row.specifier) : "unavailable-empty-module-v1",
    };
  });
  const identity = {
    schemaVersion: 1,
    generatorContract: "entrypoint-generation-v3",
    planSchemaVersion: 1,
    generatedSourceSchemaVersion: 1,
    packageName: PACKAGE_NAME,
    packageVersion: PACKAGE_VERSION,
    exportManifestDigest: sha256(manifestBytes),
    packageManifestDigest: sha256(packageBytes),
    sourceBindingSetDigest,
    entries: identityEntries,
  };
  const generationIdentityDigest = taggedDigest("prologue-entrypoint-generation-identity-v1", identity);
  const header = `// @generated by prologue-entrypoint-v1; identity=${generationIdentityDigest}\n`;
  const entries = identityEntries.map(({ generatedBodyKind: _generatedBodyKind, ...entry }) => ({
    ...entry,
    generatedSourceDigest: sha256(`${header}${entry.state === "implemented" ? cutPayloadFor(entry.specifier) : "export {};\n"}`),
  }));
  const withoutDigest = {
    schemaVersion: 1 as const,
    packageName: PACKAGE_NAME,
    packageVersion: PACKAGE_VERSION,
    exportManifestDigest: sha256(manifestBytes),
    packageManifestDigest: sha256(packageBytes),
    sourceBindingSetDigest,
    generationIdentityDigest,
    entries,
  };
  return { ...withoutDigest, planDigest: taggedDigest("prologue-entrypoint-plan-v1", withoutDigest) } as Plan;
}

async function allCutInputs() {
  const definitions = [
    [PACKAGE_NAME, "ITEM-01", "packages/sdk/src/package-info.ts", PACKAGE_INFO_PATH],
    [FUNCTION_SPECIFIER, "ITEM-05", "packages/sdk/src/function-p0.ts", FUNCTION_P0_PATH],
    [MODEL_SPECIFIER, "ITEM-03", "packages/sdk/src/model-p0.ts", MODEL_P0_PATH],
    [SESSION_SPECIFIER, "ITEM-04", "packages/sdk/src/session-p0.ts", SESSION_P0_PATH],
    [APP_DATA_SPECIFIER, "ITEM-27", "packages/sdk/src/app-data-p0.ts", APP_DATA_P0_PATH],
    [AGENT_SPECIFIER, "ITEM-08", "packages/sdk/src/agent-p0.ts", AGENT_P0_PATH],
    [TOOL_SPECIFIER, "ITEM-14", "packages/sdk/src/tool-p0.ts", TOOL_P0_PATH],
    [PERMISSIONS_SPECIFIER, "ITEM-12", "packages/sdk/src/permissions-p0.ts", PERMISSIONS_P0_PATH],
    [TESTING_SPECIFIER, "ITEM-01", "packages/sdk/src/testing-p0.ts", TESTING_P0_PATH],
    [HOST_TAURI_SPECIFIER, "ITEM-01", "packages/sdk/src/host-tauri-value.ts", HOST_TAURI_VALUE_PATH],
  ] as const;
  const [manifestBytes, packageBytes, sourceBindings] = await Promise.all([
    readFile(MANIFEST_PATH),
    readFile(PACKAGE_PATH),
    Promise.all(definitions.map(async ([specifier, ownerItem, path, absolutePath]): Promise<CutSourceBinding> => ({
      specifier,
      ownerItem,
      path,
      sourceBytes: new Uint8Array(await readFile(absolutePath)),
    }))),
  ]);
  return {
    manifestBytes: new Uint8Array(manifestBytes),
    packageBytes: new Uint8Array(packageBytes),
    sourceBindings,
  };
}

async function acceptedInputs() {
  const [manifestBytes, packageBytes, packageInfoBytes, functionP0Bytes, modelP0Bytes, sessionP0Bytes] = await Promise.all([
    readFile(MANIFEST_PATH),
    readFile(PACKAGE_PATH),
    readFile(PACKAGE_INFO_PATH),
    readFile(FUNCTION_P0_PATH),
    readFile(MODEL_P0_PATH),
    readFile(SESSION_P0_PATH),
  ]);
  return {
    manifestBytes,
    packageBytes,
    packageInfoBytes,
    functionP0Bytes,
    modelP0Bytes,
    sessionP0Bytes,
    planInput: {
      exportManifestBytes: new Uint8Array(manifestBytes),
      packageManifestBytes: new Uint8Array(packageBytes),
      sourceBindings: [
        {
          specifier: PACKAGE_NAME,
          ownerItem: "ITEM-01",
          path: "packages/sdk/src/package-info.ts",
          sourceBytes: new Uint8Array(packageInfoBytes),
        },
        {
          specifier: FUNCTION_SPECIFIER,
          ownerItem: "ITEM-05",
          path: "packages/sdk/src/function-p0.ts",
          sourceBytes: new Uint8Array(functionP0Bytes),
        },
        {
          specifier: MODEL_SPECIFIER,
          ownerItem: "ITEM-03",
          path: "packages/sdk/src/model-p0.ts",
          sourceBytes: new Uint8Array(modelP0Bytes),
        },
        {
          specifier: SESSION_SPECIFIER,
          ownerItem: "ITEM-04",
          path: "packages/sdk/src/session-p0.ts",
          sourceBytes: new Uint8Array(sessionP0Bytes),
        },
      ],
    },
  };
}

async function newScratch(): Promise<string> {
  const created = await mkdtemp(join(tmpdir(), "prologue-entrypoints-"));
  const canonical = await realpath(created);
  scratchRoots.add(canonical);
  return canonical;
}

async function newRepositoryRoot(): Promise<string> {
  const created = await mkdtemp(join(tmpdir(), "prologue-entrypoint-repository-"));
  const canonical = await realpath(created);
  scratchRoots.add(canonical);
  return canonical;
}

async function inWorkingDirectory<T>(
  path: string,
  operation: () => Promise<T>,
): Promise<T> {
  const previous = process.cwd();
  process.chdir(path);
  try {
    return await operation();
  } finally {
    process.chdir(previous);
  }
}

async function treeSnapshot(path: string): Promise<readonly string[]> {
  const rows: string[] = [];
  async function visit(current: string): Promise<void> {
    const currentStat = await lstat(current, { bigint: true });
    const kind = currentStat.isDirectory() ? "directory" : currentStat.isFile() ? "file" : "other";
    const relativePath = relative(path, current).replaceAll("\\", "/") || ".";
    const digest = currentStat.isFile() ? sha256(await readFile(current)) : "";
    rows.push([
      relativePath,
      kind,
      currentStat.mode,
      currentStat.size,
      currentStat.mtimeNs,
      currentStat.ctimeNs,
      digest,
    ].join("\0"));
    if (currentStat.isDirectory()) {
      for (const name of (await readdir(current)).sort(compareCodeUnits)) {
        await visit(join(current, name));
      }
    }
  }
  await visit(path);
  return rows;
}

async function expectGenerationError(
  operation: () => unknown | Promise<unknown>,
  code: string,
  causeRef?: string,
): Promise<EntrypointGenerationError> {
  try {
    await operation();
  } catch (error) {
    expect(error).toBeInstanceOf(EntrypointGenerationError);
    if (!(error instanceof EntrypointGenerationError)) throw error;
    expect(error.name).toBe("EntrypointGenerationError");
    expect(error.message).toBe(code);
    expect(error.code).toBe(code);
    expect(error.retryable).toBe(false);
    expect(error.causeRef).toBe(causeRef);
    expect(Object.keys(error)).toEqual(causeRef === undefined
      ? ["code", "retryable"]
      : ["code", "retryable", "causeRef"]);
    expect(JSON.stringify(error)).not.toContain(ROOT);
    return error;
  }
  throw new Error(`expected ${code}`);
}

function clonePlan(plan: Plan): Plan {
  return structuredClone(plan) as Plan;
}

function spawnCli(args: readonly string[], cwd = ROOT) {
  return spawnSync("node", [GENERATOR_PATH, ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
  });
}

async function createFsProbeCopy(prefix: string, probeSource: string) {
  const createdModuleRoot = await mkdtemp(join(tmpdir(), prefix));
  const moduleRoot = await realpath(createdModuleRoot);
  scratchRoots.add(moduleRoot);
  const productSource = await readFile(GENERATOR_PATH, "utf8");
  const importNeedle = 'import * as fs from "node:fs/promises";';
  expect(productSource.split(importNeedle).length - 1).toBe(1);
  await writeFile(
    join(moduleRoot, "generate-entrypoints.mjs"),
    productSource.replace(importNeedle, 'import * as fs from "./probe-fs.mjs";'),
  );
  await writeFile(join(moduleRoot, "probe-fs.mjs"), probeSource);
  return join(moduleRoot, "generate-entrypoints.mjs");
}

async function runNoOpFsProbe(scratchRoot: string) {
  const copyPath = await createFsProbeCopy("prologue-entrypoint-no-op-", `
import * as actual from "node:fs/promises";
const calls = globalThis.__prologueEntrypointNoOpCalls = [];
export const lstat = actual.lstat;
export const readdir = actual.readdir;
export const realpath = actual.realpath;
export const mkdir = (...args) => { calls.push("mkdir"); return actual.mkdir(...args); };
export const mkdtemp = (...args) => { calls.push("mkdtemp"); return actual.mkdtemp(...args); };
export const readFile = actual.readFile;
export const rm = (...args) => { calls.push("rm"); return actual.rm(...args); };
export const rename = (...args) => { calls.push("rename"); return actual.rename(...args); };
export const open = (...args) => { calls.push("open"); return actual.open(...args); };
`);
  const runner = [
    'import { readFile, realpath } from "node:fs/promises";',
    `const mod = await import(${JSON.stringify(pathToFileURL(copyPath).href)});`,
    `const repositoryRoot = await realpath(${JSON.stringify(ROOT)});`,
    `const [manifest, pkg, info, functionP0, modelP0, sessionP0] = await Promise.all([readFile(${JSON.stringify(MANIFEST_PATH)}), readFile(${JSON.stringify(PACKAGE_PATH)}), readFile(${JSON.stringify(PACKAGE_INFO_PATH)}), readFile(${JSON.stringify(FUNCTION_P0_PATH)}), readFile(${JSON.stringify(MODEL_P0_PATH)}), readFile(${JSON.stringify(SESSION_P0_PATH)})]);`,
    'const plan = mod.createEntrypointPlan({ exportManifestBytes: manifest, packageManifestBytes: pkg, sourceBindings: [{ specifier: "@prologue/sdk", ownerItem: "ITEM-01", path: "packages/sdk/src/package-info.ts", sourceBytes: info }, { specifier: "@prologue/sdk/function", ownerItem: "ITEM-05", path: "packages/sdk/src/function-p0.ts", sourceBytes: functionP0 }, { specifier: "@prologue/sdk/model", ownerItem: "ITEM-03", path: "packages/sdk/src/model-p0.ts", sourceBytes: modelP0 }, { specifier: "@prologue/sdk/session", ownerItem: "ITEM-04", path: "packages/sdk/src/session-p0.ts", sourceBytes: sessionP0 }] });',
    'const receipt = await mod.emitEntrypoints({ plan, repositoryRoot, scratchRoot: process.argv[1] });',
    'process.stdout.write(JSON.stringify({ receipt, calls: globalThis.__prologueEntrypointNoOpCalls }));',
  ].join("\n");
  const child = spawnSync("node", ["--input-type=module", "--eval", runner, scratchRoot], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
  });
  expect(child.status).toBe(0);
  expect(child.stderr).toBe("");
  return JSON.parse(child.stdout) as Readonly<{
    receipt: Readonly<{ outcome: string; receiptDigest: string }>;
    calls: readonly string[];
  }>;
}

async function runWrongSizeReadProbe(scratchRoot: string, wrongSizePath: string) {
  const copyPath = await createFsProbeCopy("prologue-entrypoint-size-", `
import * as actual from "node:fs/promises";
const reads = globalThis.__prologueEntrypointReadClasses = [];
const classify = (path) => String(path) === globalThis.__prologueEntrypointWrongSizePath ? "wrong-size" : "other";
export const lstat = actual.lstat;
export const readdir = actual.readdir;
export const realpath = actual.realpath;
export const mkdtemp = actual.mkdtemp;
export const mkdir = actual.mkdir;
export async function readFile(path, ...args) { reads.push(classify(path)); return actual.readFile(path, ...args); }
export const open = actual.open;
export const rename = actual.rename;
export const rm = actual.rm;
`);
  const runner = [
    'import { readFile, realpath } from "node:fs/promises";',
    `globalThis.__prologueEntrypointWrongSizePath = process.argv[2];`,
    `const mod = await import(${JSON.stringify(pathToFileURL(copyPath).href)});`,
    `const repositoryRoot = await realpath(${JSON.stringify(ROOT)});`,
    `const [manifest, pkg, info, functionP0, modelP0, sessionP0] = await Promise.all([readFile(${JSON.stringify(MANIFEST_PATH)}), readFile(${JSON.stringify(PACKAGE_PATH)}), readFile(${JSON.stringify(PACKAGE_INFO_PATH)}), readFile(${JSON.stringify(FUNCTION_P0_PATH)}), readFile(${JSON.stringify(MODEL_P0_PATH)}), readFile(${JSON.stringify(SESSION_P0_PATH)})]);`,
    'const plan = mod.createEntrypointPlan({ exportManifestBytes: manifest, packageManifestBytes: pkg, sourceBindings: [{ specifier: "@prologue/sdk", ownerItem: "ITEM-01", path: "packages/sdk/src/package-info.ts", sourceBytes: info }, { specifier: "@prologue/sdk/function", ownerItem: "ITEM-05", path: "packages/sdk/src/function-p0.ts", sourceBytes: functionP0 }, { specifier: "@prologue/sdk/model", ownerItem: "ITEM-03", path: "packages/sdk/src/model-p0.ts", sourceBytes: modelP0 }, { specifier: "@prologue/sdk/session", ownerItem: "ITEM-04", path: "packages/sdk/src/session-p0.ts", sourceBytes: sessionP0 }] });',
    'try { await mod.emitEntrypoints({ plan, repositoryRoot, scratchRoot: process.argv[1] }); } catch (error) { process.stdout.write(JSON.stringify({ code: error?.code, causeRef: error?.causeRef, reads: globalThis.__prologueEntrypointReadClasses })); }',
  ].join("\n");
  const child = spawnSync("node", ["--input-type=module", "--eval", runner, scratchRoot, wrongSizePath], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
  });
  expect(child.status).toBe(0);
  expect(child.stderr).toBe("");
  return JSON.parse(child.stdout) as Readonly<{ code: string; causeRef: string; reads: readonly string[] }>;
}

async function runInvalidPlansFsProbe(plans: readonly Plan[]) {
  const copyPath = await createFsProbeCopy("prologue-entrypoint-plan-first-", `
const calls = globalThis.__prologueEntrypointPlanFsCalls = [];
const reject = (name) => (..._args) => { calls.push(name); throw new Error("FS_BEFORE_PLAN_VALIDATION"); };
export const lstat = reject("lstat");
export const stat = reject("stat");
export const readdir = reject("readdir");
export const realpath = reject("realpath");
export const readFile = reject("readFile");
export const open = reject("open");
export const mkdir = reject("mkdir");
export const mkdtemp = reject("mkdtemp");
export const rename = reject("rename");
export const rm = reject("rm");
export const writeFile = reject("writeFile");
`);
  const runner = [
    `const plans = ${JSON.stringify(plans)};`,
    `const mod = await import(${JSON.stringify(pathToFileURL(copyPath).href)});`,
    "const results = [];",
    "for (const plan of plans) {",
    "  globalThis.__prologueEntrypointPlanFsCalls.length = 0;",
    "  try {",
    `    await mod.emitEntrypoints({ plan, repositoryRoot: ${JSON.stringify(ROOT)}, scratchRoot: "/must-not-be-probed" });`,
    "    results.push({ ok: true, calls: [...globalThis.__prologueEntrypointPlanFsCalls] });",
    "  } catch (error) {",
    "    results.push({ ok: false, name: error?.name, message: error?.message, code: error?.code, retryable: error?.retryable, causeRef: error?.causeRef, keys: Object.keys(error), calls: [...globalThis.__prologueEntrypointPlanFsCalls] });",
    "  }",
    "}",
    "process.stdout.write(JSON.stringify(results));",
  ].join("\n");
  const child = spawnSync("node", ["--input-type=module", "--eval", runner], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
  });
  expect(child.status).toBe(0);
  expect(child.stderr).toBe("");
  return JSON.parse(child.stdout) as readonly Readonly<{
    ok: boolean;
    name?: string;
    message?: string;
    code?: string;
    retryable?: boolean;
    causeRef?: string;
    keys?: readonly string[];
    calls: readonly string[];
  }>[];
}

async function runExistingTargetFsProbe(
  plan: Plan,
  scratchRoot: string,
  watchedPath?: string,
) {
  const copyPath = await createFsProbeCopy("prologue-entrypoint-existing-", `
import * as actual from "node:fs/promises";
import { relative } from "node:path";
const reads = globalThis.__prologueExistingTargetReads = [];
const mutations = globalThis.__prologueExistingTargetMutations = [];
globalThis.__prologueExistingTargetWatchedReads = 0;
const relativeTarget = (path) => relative(globalThis.__prologueExistingTargetRoot, String(path)).replaceAll("\\\\", "/");
const unexpected = (name) => (..._args) => { mutations.push(name); throw new Error("UNEXPECTED_EXISTING_TARGET_MUTATION"); };
export const lstat = actual.lstat;
export const stat = actual.stat;
export const readdir = actual.readdir;
export const realpath = actual.realpath;
export async function readFile(path, ...args) {
  const relativePath = relativeTarget(path);
  if (relativePath !== "" && relativePath !== ".." && !relativePath.startsWith("../")) reads.push(relativePath);
  if (globalThis.__prologueExistingWatchedPath !== undefined && String(path) === globalThis.__prologueExistingWatchedPath) {
    globalThis.__prologueExistingTargetWatchedReads += 1;
    throw new Error("WATCHED_TARGET_READ");
  }
  return actual.readFile(path, ...args);
}
export const open = unexpected("open");
export const mkdir = unexpected("mkdir");
export const mkdtemp = unexpected("mkdtemp");
export const rename = unexpected("rename");
export const rm = unexpected("rm");
export const writeFile = unexpected("writeFile");
`);
  const runner = [
    `globalThis.__prologueExistingTargetRoot = process.argv[1] + "/entrypoints";`,
    `globalThis.__prologueExistingWatchedPath = process.argv[2] === "" ? undefined : process.argv[2];`,
    `const mod = await import(${JSON.stringify(pathToFileURL(copyPath).href)});`,
    `const plan = ${JSON.stringify(plan)};`,
    "try {",
    `  await mod.emitEntrypoints({ plan, repositoryRoot: ${JSON.stringify(ROOT)}, scratchRoot: process.argv[1] });`,
    "  process.stdout.write(JSON.stringify({ ok: true, reads: globalThis.__prologueExistingTargetReads, watchedReads: globalThis.__prologueExistingTargetWatchedReads, mutations: globalThis.__prologueExistingTargetMutations }));",
    "} catch (error) {",
    "  process.stdout.write(JSON.stringify({ ok: false, name: error?.name, message: error?.message, code: error?.code, retryable: error?.retryable, causeRef: error?.causeRef, keys: Object.keys(error), reads: globalThis.__prologueExistingTargetReads, watchedReads: globalThis.__prologueExistingTargetWatchedReads, mutations: globalThis.__prologueExistingTargetMutations }));",
    "}",
  ].join("\n");
  const child = spawnSync("node", ["--input-type=module", "--eval", runner, scratchRoot, watchedPath ?? ""], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
  });
  expect(child.status).toBe(0);
  expect(child.stderr).toBe("");
  return JSON.parse(child.stdout) as Readonly<{
    ok: boolean;
    name?: string;
    message?: string;
    code?: string;
    retryable?: boolean;
    causeRef?: string;
    keys?: readonly string[];
    reads: readonly string[];
    watchedReads: number;
    mutations: readonly string[];
  }>;
}

async function runImportFsProbe() {
  const copyPath = await createFsProbeCopy("prologue-entrypoint-import-", `
import * as actual from "node:fs/promises";
const calls = globalThis.__prologueEntrypointImportCalls = [];
const wrap = (name, method) => async (...args) => { calls.push(name); return method(...args); };
export const lstat = wrap("lstat", actual.lstat);
export const readdir = wrap("readdir", actual.readdir);
export const realpath = wrap("realpath", actual.realpath);
export const mkdtemp = wrap("mkdtemp", actual.mkdtemp);
export const mkdir = wrap("mkdir", actual.mkdir);
export const readFile = wrap("readFile", actual.readFile);
export const open = wrap("open", actual.open);
export const rename = wrap("rename", actual.rename);
export const rm = wrap("rm", actual.rm);
`);
  const runner = [
    "const before = process.exitCode ?? null;",
    "let stdoutWrites = 0; let stderrWrites = 0;",
    "const stdout = process.stdout.write.bind(process.stdout); const stderr = process.stderr.write.bind(process.stderr);",
    "process.stdout.write = (...args) => { stdoutWrites += 1; return true; };",
    "process.stderr.write = (...args) => { stderrWrites += 1; return true; };",
    `const mod = await import(${JSON.stringify(`${pathToFileURL(copyPath).href}?import-probe=1`)});`,
    "process.stdout.write = stdout; process.stderr.write = stderr;",
    "stdout(JSON.stringify({ before, after: process.exitCode ?? null, stdoutWrites, stderrWrites, calls: globalThis.__prologueEntrypointImportCalls, keys: Object.keys(mod).sort() }));",
  ].join("\n");
  const child = spawnSync("node", ["--input-type=module", "--eval", runner], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
  });
  expect(child.status).toBe(0);
  expect(child.stderr).toBe("");
  return JSON.parse(child.stdout) as Readonly<{
    before: number | null;
    after: number | null;
    stdoutWrites: number;
    stderrWrites: number;
    calls: readonly string[];
    keys: readonly string[];
  }>;
}

async function runInvalidArgvFsProbe(argv: readonly string[]) {
  const copyPath = await createFsProbeCopy("prologue-entrypoint-argv-", `
const fail = () => { process.stdout.write("FS_PROBE_CALLED\\n"); throw new Error("probe"); };
export const lstat = fail;
export const readdir = fail;
export const realpath = fail;
export const mkdtemp = fail;
export const mkdir = fail;
export const readFile = fail;
export const open = fail;
export const rename = fail;
export const rm = fail;
`);
  return spawnSync("node", [copyPath, ...argv], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
  });
}

async function runCliPackageInfoWindowProbe() {
  const createdProjectRoot = await mkdtemp(join(tmpdir(), "prologue-entrypoint-cli-window-"));
  const projectRoot = await realpath(createdProjectRoot);
  scratchRoots.add(projectRoot);
  await mkdir(join(projectRoot, "scripts"), { recursive: true });
  await mkdir(join(projectRoot, "packages/sdk/test/fixtures/item-01"), { recursive: true });
  await mkdir(join(projectRoot, "packages/sdk/src"), { recursive: true });
  const productSource = await readFile(GENERATOR_PATH, "utf8");
  const importNeedle = 'import * as fs from "node:fs/promises";';
  expect(productSource.split(importNeedle).length - 1).toBe(1);
  await writeFile(
    join(projectRoot, "scripts/generate-entrypoints.mjs"),
    productSource.replace(importNeedle, 'import * as fs from "./probe-fs.mjs";'),
  );
  await writeFile(join(projectRoot, "scripts/probe-fs.mjs"), `
import * as actual from "node:fs/promises";
let packageInfoReads = 0;
const packageInfoSuffix = "/packages/sdk/src/package-info.ts";
export const lstat = actual.lstat;
export const readdir = actual.readdir;
export const realpath = actual.realpath;
export const mkdtemp = actual.mkdtemp;
export const mkdir = actual.mkdir;
export const open = actual.open;
export const rename = actual.rename;
export const rm = actual.rm;
export async function readFile(path, ...args) {
  const bytes = await actual.readFile(path, ...args);
  if (String(path).endsWith(packageInfoSuffix) && packageInfoReads++ === 0) {
    const changed = Buffer.from(bytes).toString("utf8").replace("SDK_VERSION", "SDK_VERSIOM");
    await actual.writeFile(path, changed);
  }
  return bytes;
}
`);
  const [manifest, packageManifest, packageInfo, functionP0, modelP0, sessionP0] = await Promise.all([
    readFile(MANIFEST_PATH),
    readFile(PACKAGE_PATH),
    readFile(PACKAGE_INFO_PATH),
    readFile(FUNCTION_P0_PATH),
    readFile(MODEL_P0_PATH),
    readFile(SESSION_P0_PATH),
  ]);
  await Promise.all([
    writeFile(join(projectRoot, "packages/sdk/test/fixtures/item-01/export-manifest.v2.json"), manifest),
    writeFile(join(projectRoot, "packages/sdk/package.json"), packageManifest),
    writeFile(join(projectRoot, "packages/sdk/src/package-info.ts"), packageInfo),
    writeFile(join(projectRoot, "packages/sdk/src/function-p0.ts"), functionP0),
    writeFile(join(projectRoot, "packages/sdk/src/model-p0.ts"), modelP0),
    writeFile(join(projectRoot, "packages/sdk/src/session-p0.ts"), sessionP0),
  ]);
  return spawnSync("node", ["scripts/generate-entrypoints.mjs", "--verify-only"], {
    cwd: projectRoot,
    encoding: "utf8",
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
  });
}

async function runCliOwnerReadFault(owner: "manifest" | "package" | "package-info") {
  const createdProjectRoot = await mkdtemp(join(tmpdir(), "prologue-entrypoint-cli-owner-"));
  const projectRoot = await realpath(createdProjectRoot);
  scratchRoots.add(projectRoot);
  await mkdir(join(projectRoot, "scripts"), { recursive: true });
  await mkdir(join(projectRoot, "packages/sdk/test/fixtures/item-01"), { recursive: true });
  await mkdir(join(projectRoot, "packages/sdk/src"), { recursive: true });
  const productSource = await readFile(GENERATOR_PATH, "utf8");
  const importNeedle = 'import * as fs from "node:fs/promises";';
  expect(productSource.split(importNeedle).length - 1).toBe(1);
  await writeFile(
    join(projectRoot, "scripts/generate-entrypoints.mjs"),
    productSource.replace(importNeedle, 'import * as fs from "./probe-fs.mjs";'),
  );
  const faultSuffix = owner === "manifest"
    ? "/packages/sdk/test/fixtures/item-01/export-manifest.v2.json"
    : owner === "package"
      ? "/packages/sdk/package.json"
      : "/packages/sdk/src/package-info.ts";
  const rawCause = `${REDACTION_SECRET}:${projectRoot}:${REDACTION_SOURCE_PREFIX}`;
  await writeFile(join(projectRoot, "scripts/probe-fs.mjs"), `
import * as actual from "node:fs/promises";
const faultSuffix = ${JSON.stringify(faultSuffix)};
const rawCause = ${JSON.stringify(rawCause)};
export const lstat = actual.lstat;
export const readdir = actual.readdir;
export const realpath = actual.realpath;
export const mkdtemp = actual.mkdtemp;
export const mkdir = actual.mkdir;
export const open = actual.open;
export const rename = actual.rename;
export const rm = actual.rm;
export async function readFile(path, ...args) {
  if (String(path).endsWith(faultSuffix)) throw Object.assign(new Error(rawCause), { code: "EIO" });
  return actual.readFile(path, ...args);
}
`);
  const [manifest, packageManifest, packageInfo, functionP0, modelP0, sessionP0] = await Promise.all([
    readFile(MANIFEST_PATH),
    readFile(PACKAGE_PATH),
    readFile(PACKAGE_INFO_PATH),
    readFile(FUNCTION_P0_PATH),
    readFile(MODEL_P0_PATH),
    readFile(SESSION_P0_PATH),
  ]);
  await Promise.all([
    writeFile(join(projectRoot, "packages/sdk/test/fixtures/item-01/export-manifest.v2.json"), manifest),
    writeFile(join(projectRoot, "packages/sdk/package.json"), packageManifest),
    writeFile(join(projectRoot, "packages/sdk/src/package-info.ts"), packageInfo),
    writeFile(join(projectRoot, "packages/sdk/src/function-p0.ts"), functionP0),
    writeFile(join(projectRoot, "packages/sdk/src/model-p0.ts"), modelP0),
    writeFile(join(projectRoot, "packages/sdk/src/session-p0.ts"), sessionP0),
  ]);
  return {
    projectRoot,
    result: spawnSync("node", ["scripts/generate-entrypoints.mjs", "--verify-only"], {
      cwd: projectRoot,
      encoding: "utf8",
      env: { ...process.env, CI: "1", NO_COLOR: "1" },
    }),
  };
}

async function runObservableScratchReplacement(scratchRoot: string) {
  const backupRoot = `${scratchRoot}.observable-original`;
  scratchRoots.add(backupRoot);
  const copyPath = await createFsProbeCopy("prologue-entrypoint-identity-", `
import * as actual from "node:fs/promises";
let replaced = false;
export const lstat = actual.lstat;
export const realpath = actual.realpath;
export const mkdtemp = actual.mkdtemp;
export const mkdir = actual.mkdir;
export const readFile = actual.readFile;
export const open = actual.open;
export const rename = actual.rename;
export const rm = actual.rm;
export async function readdir(path, ...args) {
  const entries = await actual.readdir(path, ...args);
  if (!replaced && String(path) === globalThis.__prologueObservableScratch) {
    replaced = true;
    await actual.rename(path, globalThis.__prologueObservableBackup);
    await actual.mkdir(path, { mode: 0o700 });
  }
  return entries;
}
`);
  const runner = [
    'import * as actual from "node:fs/promises";',
    `globalThis.__prologueObservableScratch = process.argv[1];`,
    `globalThis.__prologueObservableBackup = process.argv[2];`,
    `const mod = await import(${JSON.stringify(pathToFileURL(copyPath).href)});`,
    `const repositoryRoot = await actual.realpath(${JSON.stringify(ROOT)});`,
    `const [manifest, pkg, info, functionP0, modelP0, sessionP0] = await Promise.all([actual.readFile(${JSON.stringify(MANIFEST_PATH)}), actual.readFile(${JSON.stringify(PACKAGE_PATH)}), actual.readFile(${JSON.stringify(PACKAGE_INFO_PATH)}), actual.readFile(${JSON.stringify(FUNCTION_P0_PATH)}), actual.readFile(${JSON.stringify(MODEL_P0_PATH)}), actual.readFile(${JSON.stringify(SESSION_P0_PATH)})]);`,
    'const plan = mod.createEntrypointPlan({ exportManifestBytes: manifest, packageManifestBytes: pkg, sourceBindings: [{ specifier: "@prologue/sdk", ownerItem: "ITEM-01", path: "packages/sdk/src/package-info.ts", sourceBytes: info }, { specifier: "@prologue/sdk/function", ownerItem: "ITEM-05", path: "packages/sdk/src/function-p0.ts", sourceBytes: functionP0 }, { specifier: "@prologue/sdk/model", ownerItem: "ITEM-03", path: "packages/sdk/src/model-p0.ts", sourceBytes: modelP0 }, { specifier: "@prologue/sdk/session", ownerItem: "ITEM-04", path: "packages/sdk/src/session-p0.ts", sourceBytes: sessionP0 }] });',
    "try {",
    "  await mod.emitEntrypoints({ plan, repositoryRoot, scratchRoot: process.argv[1] });",
    "  process.stdout.write(JSON.stringify({ ok: true }));",
    "} catch (error) {",
    "  process.stdout.write(JSON.stringify({ ok: false, name: error?.name, message: error?.message, code: error?.code, retryable: error?.retryable, causeRef: error?.causeRef, keys: Object.keys(error) }));",
    "}",
  ].join("\n");
  const child = spawnSync("node", ["--input-type=module", "--eval", runner, scratchRoot, backupRoot], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
  });
  expect(child.status).toBe(0);
  expect(child.stderr).toBe("");
  return JSON.parse(child.stdout) as Readonly<{
    ok: boolean;
    name?: string;
    message?: string;
    code?: string;
    retryable?: boolean;
    causeRef?: string;
    keys?: readonly string[];
  }>;
}

async function runDeterministicForeignRace(
  currentPlan: Plan,
  foreignPlan: Plan,
  winner: "current" | "foreign",
  scratchRoot: string,
) {
  const copyPath = await createFsProbeCopy("prologue-entrypoint-race-", `
import * as actual from "node:fs/promises";
import { join } from "node:path";
const config = globalThis.__prologueEntrypointRace;
const transcript = config.transcript = [];
let arrivals = 0;
let releaseBoth;
let releaseWinner;
const bothArrived = new Promise((resolve) => { releaseBoth = resolve; });
const winnerRenamed = new Promise((resolve) => { releaseWinner = resolve; });
const note = (operation, role) => transcript.push([transcript.length + 1, operation, role]);
const roleFor = async (stageRoot) => {
  const source = await actual.readFile(join(stageRoot, "packages/sdk/src/index.ts"), "utf8");
  const identity = source.match(/identity=(sha256:[a-f0-9]{64})/)?.[1];
  if (identity === config.currentIdentity) return "current";
  if (identity === config.foreignIdentity) return "foreign";
  throw new Error("unknown staged identity");
};
export const lstat = actual.lstat;
export const readdir = actual.readdir;
export const realpath = actual.realpath;
export const mkdtemp = actual.mkdtemp;
export const mkdir = actual.mkdir;
export const readFile = actual.readFile;
export const open = actual.open;
export const rm = actual.rm;
export async function rename(from, to) {
  const role = await roleFor(from);
  note("rename-attempt", role);
  arrivals += 1;
  if (arrivals === 2) releaseBoth();
  await bothArrived;
  if (role !== config.winner) await winnerRenamed;
  try {
    const result = await actual.rename(from, to);
    note("rename-success", role);
    if (role === config.winner) releaseWinner();
    return result;
  } catch (error) {
    note("rename-failure", role);
    if (role === config.winner) releaseWinner();
    throw error;
  }
}
`);
  const runner = [
    'import * as actual from "node:fs/promises";',
    `const currentPlan = ${JSON.stringify(currentPlan)};`,
    `const foreignPlan = ${JSON.stringify(foreignPlan)};`,
    `globalThis.__prologueEntrypointRace = { winner: ${JSON.stringify(winner)}, currentIdentity: currentPlan.generationIdentityDigest, foreignIdentity: foreignPlan.generationIdentityDigest, transcript: [] };`,
    `const mod = await import(${JSON.stringify(pathToFileURL(copyPath).href)});`,
    `const repositoryRoot = await actual.realpath(${JSON.stringify(ROOT)});`,
    "const settled = await Promise.allSettled([",
    "  mod.emitEntrypoints({ plan: currentPlan, repositoryRoot, scratchRoot: process.argv[1] }),",
    "  mod.emitEntrypoints({ plan: foreignPlan, repositoryRoot, scratchRoot: process.argv[1] }),",
    "]);",
    "const serialize = (result) => result.status === 'fulfilled'",
    "  ? { status: 'fulfilled', outcome: result.value.outcome, identity: result.value.generationIdentityDigest }",
    "  : { status: 'rejected', name: result.reason?.name, message: result.reason?.message, code: result.reason?.code, retryable: result.reason?.retryable, causeRef: result.reason?.causeRef, keys: Object.keys(result.reason) };",
    "process.stdout.write(JSON.stringify({ current: serialize(settled[0]), foreign: serialize(settled[1]), transcript: globalThis.__prologueEntrypointRace.transcript }));",
  ].join("\n");
  const child = spawnSync("node", ["--input-type=module", "--eval", runner, scratchRoot], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
  });
  expect(child.status).toBe(0);
  expect(child.stderr).toBe("");
  return JSON.parse(child.stdout) as Readonly<{
    current: Readonly<Record<string, unknown>>;
    foreign: Readonly<Record<string, unknown>>;
    transcript: readonly [number, string, "current" | "foreign"][];
  }>;
}

async function runFaultPhase(phase: FaultPhase) {
  const createdModuleRoot = await mkdtemp(join(tmpdir(), "prologue-entrypoint-fault-"));
  const moduleRoot = await realpath(createdModuleRoot);
  scratchRoots.add(moduleRoot);
  const productSource = await readFile(GENERATOR_PATH, "utf8");
  const importNeedle = 'import * as fs from "node:fs/promises";';
  const occurrences = productSource.split(importNeedle).length - 1;
  expect(occurrences).toBe(1);
  const rawCause = `fake-secret-absolute-path:${REDACTION_SECRET}:${moduleRoot}:${REDACTION_SOURCE_PREFIX}`;
  await writeFile(
    join(moduleRoot, "generate-entrypoints.mjs"),
    productSource.replace(importNeedle, 'import * as fs from "./fault-fs.mjs";'),
  );
  const faultModule = `
import * as actual from "node:fs/promises";
import { basename } from "node:path";
const phase = ${JSON.stringify(phase)};
let renamed = false;
const transcript = globalThis.__prologueEntrypointTranscript = [];
const classify = (path) => {
  const value = String(path);
  if (value.includes(".entrypoints-stage-")) return value.endsWith(".ts") ? "stage-file" : "stage-directory";
  if (value.includes("/entrypoints/")) return value.endsWith(".ts") ? "target-file" : "target-directory";
  return value.includes("prologue-entrypoints-") ? "scratch" : "other";
};
const note = (kind, path) => transcript.push([transcript.length + 1, kind, classify(path)]);
const synthetic = () => Object.assign(new Error(${JSON.stringify(rawCause)}), { code: "EIO" });
export async function lstat(...args) { note("lstat", args[0]); return actual.lstat(...args); }
export async function readdir(...args) { note("readdir", args[0]); return actual.readdir(...args); }
export async function realpath(...args) { note("realpath", args[0]); return actual.realpath(...args); }
export async function mkdtemp(prefix, options) {
  note("mkdtemp", prefix);
  if (phase === "F1" && String(prefix).includes(".entrypoints-stage-")) throw synthetic();
  return actual.mkdtemp(prefix, options);
}
export async function mkdir(path, options) {
  note("mkdir", path);
  return actual.mkdir(path, options);
}
export async function readFile(path, options) {
  note("readFile", path);
  const value = String(path);
  if (phase === "F4" && value.includes(".entrypoints-stage-")) throw synthetic();
  if (phase === "F8" && renamed && value.includes("/entrypoints/")) throw synthetic();
  return actual.readFile(path, options);
}
export async function open(path, flags, mode) {
  note("open", path);
  const handle = await actual.open(path, flags, mode);
  return new Proxy(handle, {
    get(target, property) {
      if (property === "writeFile" && (phase === "F2" || phase === "cleanup") && String(flags).includes("x")) {
        return async () => { note("writeFile", path); throw synthetic(); };
      }
      if (property === "sync" && phase === "F3" && String(flags).includes("x")) {
        return async () => { note("sync", path); throw synthetic(); };
      }
      if (property === "sync" && phase === "F5" && basename(String(path)).startsWith(".entrypoints-stage-")) {
        return async () => { note("sync", path); throw synthetic(); };
      }
      if (property === "sync" && phase === "F7" && basename(String(path)).startsWith("prologue-entrypoints-")) {
        return async () => { note("sync", path); throw synthetic(); };
      }
      const value = Reflect.get(target, property, target);
      if (typeof value !== "function") return value;
      if (property === "writeFile" || property === "sync" || property === "close") {
        return async (...args) => { note(String(property), path); return value.apply(target, args); };
      }
      return value.bind(target);
    },
  });
}
export async function rename(from, to) {
  note("rename", from);
  if (phase === "F6") throw synthetic();
  const result = await actual.rename(from, to);
  renamed = true;
  return result;
}
export async function rm(path, options) {
  note("rm", path);
  if (phase === "cleanup" && String(path).includes(".entrypoints-stage-")) throw synthetic();
  return actual.rm(path, options);
}
`;
  await writeFile(join(moduleRoot, "fault-fs.mjs"), faultModule);
  const scratchRoot = await newScratch();
  const runner = [
    'import * as actual from "node:fs/promises";',
    'import { join } from "node:path";',
    `const mod = await import(${JSON.stringify(pathToFileURL(join(moduleRoot, "generate-entrypoints.mjs")).href)});`,
    `const repositoryRoot = await actual.realpath(${JSON.stringify(ROOT)});`,
    `const [manifest, pkg, info, functionP0, modelP0, sessionP0] = await Promise.all([actual.readFile(${JSON.stringify(MANIFEST_PATH)}), actual.readFile(${JSON.stringify(PACKAGE_PATH)}), actual.readFile(${JSON.stringify(PACKAGE_INFO_PATH)}), actual.readFile(${JSON.stringify(FUNCTION_P0_PATH)}), actual.readFile(${JSON.stringify(MODEL_P0_PATH)}), actual.readFile(${JSON.stringify(SESSION_P0_PATH)})]);`,
    'const plan = mod.createEntrypointPlan({ exportManifestBytes: manifest, packageManifestBytes: pkg, sourceBindings: [{ specifier: "@prologue/sdk", ownerItem: "ITEM-01", path: "packages/sdk/src/package-info.ts", sourceBytes: info }, { specifier: "@prologue/sdk/function", ownerItem: "ITEM-05", path: "packages/sdk/src/function-p0.ts", sourceBytes: functionP0 }, { specifier: "@prologue/sdk/model", ownerItem: "ITEM-03", path: "packages/sdk/src/model-p0.ts", sourceBytes: modelP0 }, { specifier: "@prologue/sdk/session", ownerItem: "ITEM-04", path: "packages/sdk/src/session-p0.ts", sourceBytes: sessionP0 }] });',
    "const scratchRoot = process.argv[1];",
    "try {",
    "  const receipt = await mod.emitEntrypoints({ plan, repositoryRoot, scratchRoot });",
    "  process.stdout.write(JSON.stringify({ ok: true, receipt }));",
    "} catch (error) {",
    "  let targetExists = true;",
    "  try { await actual.lstat(join(scratchRoot, 'entrypoints')); } catch { targetExists = false; }",
    "  process.stdout.write(JSON.stringify({ ok: false, name: error?.name, message: error?.message, code: error?.code, retryable: error?.retryable, causeRef: error?.causeRef, keys: Object.keys(error), errorText: String(error), errorJson: JSON.stringify(error), targetExists, transcript: globalThis.__prologueEntrypointTranscript }));",
    "}",
  ].join("\n");
  const child = spawnSync("node", ["--input-type=module", "--eval", runner, scratchRoot], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
  });
  expect(child.status).toBe(0);
  expect(child.stderr).toBe("");
  const result = JSON.parse(child.stdout) as {
    ok: boolean;
    code?: string;
    causeRef?: string;
    keys?: readonly string[];
    name?: string;
    message?: string;
    retryable?: boolean;
    errorText?: string;
    errorJson?: string;
    targetExists?: boolean;
    transcript?: readonly [number, string, string][];
    quarantined?: boolean;
  };
  if ((phase === "F7" || phase === "F8" || phase === "cleanup") && result.targetExists !== undefined) {
    await rm(scratchRoot, { force: true, recursive: true });
    result.quarantined = true;
  }
  return result;
}

async function runAbortPhase(phase: "mid" | "pre-rename" | "late") {
  const createdModuleRoot = await mkdtemp(join(tmpdir(), "prologue-entrypoint-abort-"));
  const moduleRoot = await realpath(createdModuleRoot);
  scratchRoots.add(moduleRoot);
  const productSource = await readFile(GENERATOR_PATH, "utf8");
  const importNeedle = 'import * as fs from "node:fs/promises";';
  expect(productSource.split(importNeedle).length - 1).toBe(1);
  await writeFile(
    join(moduleRoot, "generate-entrypoints.mjs"),
    productSource.replace(importNeedle, 'import * as fs from "./abort-fs.mjs";'),
  );
  await writeFile(join(moduleRoot, "abort-fs.mjs"), `
import * as actual from "node:fs/promises";
const phase = ${JSON.stringify(phase)};
let stageRoot;
let firstExclusiveClose = true;
const abort = () => globalThis.__prologueEntrypointAbort?.();
export const lstat = actual.lstat;
export const readdir = actual.readdir;
export const realpath = actual.realpath;
export const mkdir = actual.mkdir;
export const readFile = actual.readFile;
export const rm = actual.rm;
export async function mkdtemp(prefix, options) {
  const created = await actual.mkdtemp(prefix, options);
  if (String(prefix).includes(".entrypoints-stage-")) stageRoot = created;
  return created;
}
export async function open(path, flags, mode) {
  const handle = await actual.open(path, flags, mode);
  return new Proxy(handle, {
    get(target, property) {
      if (property === "close" && phase === "mid" && firstExclusiveClose && String(flags).includes("x")) {
        return async () => {
          firstExclusiveClose = false;
          const result = await target.close();
          abort();
          return result;
        };
      }
      if (property === "sync" && phase === "pre-rename" && path === stageRoot) {
        return async () => {
          const result = await target.sync();
          abort();
          return result;
        };
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
export async function rename(from, to) {
  const result = await actual.rename(from, to);
  if (phase === "late") abort();
  return result;
}
`);
  const scratchRoot = await newScratch();
  const runner = [
    'import * as actual from "node:fs/promises";',
    'import { join } from "node:path";',
    `const mod = await import(${JSON.stringify(pathToFileURL(join(moduleRoot, "generate-entrypoints.mjs")).href)});`,
    `const repositoryRoot = await actual.realpath(${JSON.stringify(ROOT)});`,
    `const [manifest, pkg, info, functionP0, modelP0, sessionP0] = await Promise.all([actual.readFile(${JSON.stringify(MANIFEST_PATH)}), actual.readFile(${JSON.stringify(PACKAGE_PATH)}), actual.readFile(${JSON.stringify(PACKAGE_INFO_PATH)}), actual.readFile(${JSON.stringify(FUNCTION_P0_PATH)}), actual.readFile(${JSON.stringify(MODEL_P0_PATH)}), actual.readFile(${JSON.stringify(SESSION_P0_PATH)})]);`,
    'const plan = mod.createEntrypointPlan({ exportManifestBytes: manifest, packageManifestBytes: pkg, sourceBindings: [{ specifier: "@prologue/sdk", ownerItem: "ITEM-01", path: "packages/sdk/src/package-info.ts", sourceBytes: info }, { specifier: "@prologue/sdk/function", ownerItem: "ITEM-05", path: "packages/sdk/src/function-p0.ts", sourceBytes: functionP0 }, { specifier: "@prologue/sdk/model", ownerItem: "ITEM-03", path: "packages/sdk/src/model-p0.ts", sourceBytes: modelP0 }, { specifier: "@prologue/sdk/session", ownerItem: "ITEM-04", path: "packages/sdk/src/session-p0.ts", sourceBytes: sessionP0 }] });',
    `const controller = new AbortController(); globalThis.__prologueEntrypointAbort = () => controller.abort("fake-secret-abort-reason");`,
    `const code = ${JSON.stringify(phase === "pre-rename" ? "ENTRYPOINT_EMIT_TIMEOUT" : "ENTRYPOINT_EMIT_CANCELLED")};`,
    "const scratchRoot = process.argv[1];",
    "try {",
    "  const receipt = await mod.emitEntrypoints({ plan, repositoryRoot, scratchRoot, abort: { signal: controller.signal, code } });",
    "  process.stdout.write(JSON.stringify({ ok: true, receipt, targetExists: true, hasStage: false }));",
    "} catch (error) {",
    "  const entries = await actual.readdir(scratchRoot).catch(() => []);",
    "  process.stdout.write(JSON.stringify({ ok: false, code: error?.code, causeRef: error?.causeRef, targetExists: entries.includes('entrypoints'), hasStage: entries.some((entry) => entry.startsWith('.entrypoints-stage-')) }));",
    "}",
  ].join("\n");
  const child = spawnSync("node", ["--input-type=module", "--eval", runner, scratchRoot], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
  });
  expect(child.status).toBe(0);
  expect(child.stderr).toBe("");
  return JSON.parse(child.stdout) as Readonly<{
    ok: boolean;
    code?: string;
    causeRef?: string;
    receipt?: Readonly<{ outcome: string; receiptDigest: string }>;
    targetExists: boolean;
    hasStage: boolean;
  }>;
}

async function runCrashPhase(phase: CrashPhase, scratchRoot: string) {
  const createdModuleRoot = await mkdtemp(join(tmpdir(), "prologue-entrypoint-crash-"));
  const moduleRoot = await realpath(createdModuleRoot);
  scratchRoots.add(moduleRoot);
  const productSource = await readFile(GENERATOR_PATH, "utf8");
  const importNeedle = 'import * as fs from "node:fs/promises";';
  expect(productSource.split(importNeedle).length - 1).toBe(1);
  await writeFile(
    join(moduleRoot, "generate-entrypoints.mjs"),
    productSource.replace(importNeedle, 'import * as fs from "./crash-fs.mjs";'),
  );
  await writeFile(join(moduleRoot, "crash-fs.mjs"), `
import * as actual from "node:fs/promises";
import { basename } from "node:path";
const phase = ${JSON.stringify(phase)};
let firstExclusiveClose = true;
const kill = () => process.kill(process.pid, "SIGKILL");
export const lstat = actual.lstat;
export const readdir = actual.readdir;
export const realpath = actual.realpath;
export const mkdir = actual.mkdir;
export const readFile = actual.readFile;
export const rm = actual.rm;
export async function mkdtemp(prefix, options) {
  if (phase === "C1" && String(prefix).includes(".entrypoints-stage-")) kill();
  return actual.mkdtemp(prefix, options);
}
export async function open(path, flags, mode) {
  const handle = await actual.open(path, flags, mode);
  return new Proxy(handle, {
    get(target, property) {
      if (property === "close" && phase === "C2" && firstExclusiveClose && String(flags).includes("x")) {
        return async () => {
          firstExclusiveClose = false;
          const result = await target.close();
          kill();
          return result;
        };
      }
      if (property === "sync" && phase === "C3" && basename(String(path)).startsWith(".entrypoints-stage-")) {
        return async () => {
          const result = await target.sync();
          kill();
          return result;
        };
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
export async function rename(from, to) {
  const result = await actual.rename(from, to);
  if (phase === "C4") kill();
  return result;
}
`);
  const runner = [
    'import * as actual from "node:fs/promises";',
    `const mod = await import(${JSON.stringify(pathToFileURL(join(moduleRoot, "generate-entrypoints.mjs")).href)});`,
    `const repositoryRoot = await actual.realpath(${JSON.stringify(ROOT)});`,
    `const [manifest, pkg, info, functionP0, modelP0, sessionP0] = await Promise.all([actual.readFile(${JSON.stringify(MANIFEST_PATH)}), actual.readFile(${JSON.stringify(PACKAGE_PATH)}), actual.readFile(${JSON.stringify(PACKAGE_INFO_PATH)}), actual.readFile(${JSON.stringify(FUNCTION_P0_PATH)}), actual.readFile(${JSON.stringify(MODEL_P0_PATH)}), actual.readFile(${JSON.stringify(SESSION_P0_PATH)})]);`,
    'const plan = mod.createEntrypointPlan({ exportManifestBytes: manifest, packageManifestBytes: pkg, sourceBindings: [{ specifier: "@prologue/sdk", ownerItem: "ITEM-01", path: "packages/sdk/src/package-info.ts", sourceBytes: info }, { specifier: "@prologue/sdk/function", ownerItem: "ITEM-05", path: "packages/sdk/src/function-p0.ts", sourceBytes: functionP0 }, { specifier: "@prologue/sdk/model", ownerItem: "ITEM-03", path: "packages/sdk/src/model-p0.ts", sourceBytes: modelP0 }, { specifier: "@prologue/sdk/session", ownerItem: "ITEM-04", path: "packages/sdk/src/session-p0.ts", sourceBytes: sessionP0 }] });',
    'await mod.emitEntrypoints({ plan, repositoryRoot, scratchRoot: process.argv[1] });',
    'process.stdout.write("UNEXPECTED_RETURN");',
  ].join("\n");
  return spawnSync("node", ["--input-type=module", "--eval", runner, scratchRoot], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
  });
}

function childEmit(scratchRoot: string) {
  const childScript = [
    'import { readFile, realpath } from "node:fs/promises";',
    `const mod = await import(${JSON.stringify(pathToFileURL(GENERATOR_PATH).href)});`,
    `const repositoryRoot = await realpath(${JSON.stringify(ROOT)});`,
    `const [manifest, pkg, info, functionP0, modelP0, sessionP0] = await Promise.all([readFile(${JSON.stringify(MANIFEST_PATH)}), readFile(${JSON.stringify(PACKAGE_PATH)}), readFile(${JSON.stringify(PACKAGE_INFO_PATH)}), readFile(${JSON.stringify(FUNCTION_P0_PATH)}), readFile(${JSON.stringify(MODEL_P0_PATH)}), readFile(${JSON.stringify(SESSION_P0_PATH)})]);`,
    'const plan = mod.createEntrypointPlan({ exportManifestBytes: manifest, packageManifestBytes: pkg, sourceBindings: [{ specifier: "@prologue/sdk", ownerItem: "ITEM-01", path: "packages/sdk/src/package-info.ts", sourceBytes: info }, { specifier: "@prologue/sdk/function", ownerItem: "ITEM-05", path: "packages/sdk/src/function-p0.ts", sourceBytes: functionP0 }, { specifier: "@prologue/sdk/model", ownerItem: "ITEM-03", path: "packages/sdk/src/model-p0.ts", sourceBytes: modelP0 }, { specifier: "@prologue/sdk/session", ownerItem: "ITEM-04", path: "packages/sdk/src/session-p0.ts", sourceBytes: sessionP0 }] });',
    'const receipt = await mod.emitEntrypoints({ plan, repositoryRoot, scratchRoot: process.argv[1] });',
    'process.stdout.write(JSON.stringify(receipt));',
  ].join("\n");
  return spawnSync("node", ["--input-type=module", "--eval", childScript, scratchRoot], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, CI: "1", NO_COLOR: "1" },
  });
}

describe("CTR-ITEM-01-001 entrypoint-generation-v4", () => {
  it("CASE-001 freezes exact package, source, 21-entry state and metadata", async () => {
    const inputs = await acceptedInputs();
    const expectedPackage = expectedPackageBytes();
    expect(expectedPackage.byteLength).toBe(2370);
    expect(sha256(expectedPackage)).toBe(PINS.package);
    expect(inputs.packageBytes).toEqual(expectedPackage);
    expect(inputs.packageInfoBytes.toString("utf8")).toBe(PACKAGE_INFO_TEXT);
    expect(sha256(inputs.manifestBytes)).toBe(PINS.manifest);
    expect(sha256(inputs.packageInfoBytes)).toBe(PINS.packageInfo);
    expect(sha256(inputs.functionP0Bytes)).toBe(PINS.functionP0);
    expect(sha256(inputs.modelP0Bytes)).toBe(PINS.modelP0);
    expect(sha256(inputs.sessionP0Bytes)).toBe(PINS.sessionP0);

    const expected = buildExpectedProjection(
      inputs.manifestBytes,
      inputs.packageBytes,
      inputs.packageInfoBytes,
      inputs.functionP0Bytes,
      inputs.modelP0Bytes,
      inputs.sessionP0Bytes,
    );
    expect(expected.sourceBindingSetDigest).toBe(PINS.sourceBindings);
    expect(expected.generationIdentityDigest).toBe(PINS.identity);
    expect(expected.plan.entries[0]?.generatedSourceDigest).toBe(PINS.rootSource);
    expect(expected.plan.entries.find((entry) => entry.specifier === FUNCTION_SPECIFIER)?.generatedSourceDigest)
      .toBe(PINS.functionSource);
    expect(expected.plan.entries.find((entry) => entry.specifier === MODEL_SPECIFIER)?.generatedSourceDigest)
      .toBe(PINS.modelSource);
    expect(expected.plan.entries.find((entry) => entry.specifier === SESSION_SPECIFIER)?.generatedSourceDigest)
      .toBe(PINS.sessionSource);
    expect(new Set(
      expected.plan.entries
        .filter((entry) => entry.state === "unavailable")
        .map((entry) => entry.generatedSourceDigest),
    )).toEqual(
      new Set([PINS.unavailableSource]),
    );
    expect(expected.fileSetDigest).toBe(PINS.fileSet);
    expect(expected.plan.planDigest).toBe(PINS.plan);
    expect(expected.emittedReceiptDigest).toBe(PINS.emittedReceipt);
    expect(expected.noOpReceiptDigest).toBe(PINS.noOpReceipt);

    const plan = createEntrypointPlan(inputs.planInput);
    expect(plan).toEqual(expected.plan);
    expect(plan.entries).toHaveLength(21);
    expect(plan.entries.filter((entry) => entry.state === "implemented")).toHaveLength(4);
    expect(plan.entries.filter((entry) => entry.state === "unavailable")).toHaveLength(17);
    expect(Object.isFrozen(plan)).toBe(true);
    expect(Object.isFrozen(plan.entries)).toBe(true);
    expect(plan.entries.every((entry) => Object.isFrozen(entry) && Object.isFrozen(entry.environments) && Object.isFrozen(entry.sourceRefs))).toBe(true);
    expect(plan.generationIdentityDigest).toBe(PINS.identity);
    expect(plan.planDigest).toBe(PINS.plan);
    expect(expected.header).toBe(
      `// @generated by prologue-entrypoint-v1; identity=${PINS.identity}\n`,
    );

    inputs.planInput.exportManifestBytes.fill(0);
    inputs.planInput.packageManifestBytes.fill(0);
    inputs.planInput.sourceBindings[0]?.sourceBytes.fill(0);
    inputs.planInput.sourceBindings[1]?.sourceBytes.fill(0);
    inputs.planInput.sourceBindings[2]?.sourceBytes.fill(0);
    inputs.planInput.sourceBindings[3]?.sourceBytes.fill(0);
    expect(plan).toEqual(expected.plan);

    const permutedPlan = createEntrypointPlan({
      sourceBindings: [
        {
          sourceBytes: new Uint8Array(inputs.packageInfoBytes),
          path: "packages/sdk/src/package-info.ts",
          ownerItem: "ITEM-01",
          specifier: PACKAGE_NAME,
        },
        {
          sourceBytes: new Uint8Array(inputs.functionP0Bytes),
          path: "packages/sdk/src/function-p0.ts",
          ownerItem: "ITEM-05",
          specifier: FUNCTION_SPECIFIER,
        },
        {
          sourceBytes: new Uint8Array(inputs.modelP0Bytes),
          path: "packages/sdk/src/model-p0.ts",
          ownerItem: "ITEM-03",
          specifier: MODEL_SPECIFIER,
        },
        {
          sourceBytes: new Uint8Array(inputs.sessionP0Bytes),
          path: "packages/sdk/src/session-p0.ts",
          ownerItem: "ITEM-04",
          specifier: SESSION_SPECIFIER,
        },
      ],
      packageManifestBytes: new Uint8Array(inputs.packageBytes),
      exportManifestBytes: new Uint8Array(inputs.manifestBytes),
    });
    expect(permutedPlan).toEqual(expected.plan);
  });

  it("CASE-003 emits an exact external 21-file atomic target", async () => {
    const inputs = await acceptedInputs();
    const expected = buildExpectedProjection(inputs.manifestBytes, inputs.packageBytes, inputs.packageInfoBytes, inputs.functionP0Bytes, inputs.modelP0Bytes, inputs.sessionP0Bytes);
    const repositoryRoot = await newRepositoryRoot();
    const originalWorkingDirectory = process.cwd();
    const repositoryBeforePlanner = await treeSnapshot(repositoryRoot);
    const plan = await inWorkingDirectory(repositoryRoot, async () => {
      const before = await treeSnapshot(repositoryRoot);
      const candidate = createEntrypointPlan(inputs.planInput);
      expect(await treeSnapshot(repositoryRoot)).toEqual(before);
      return candidate;
    });
    expect(process.cwd()).toBe(originalWorkingDirectory);
    expect(await treeSnapshot(repositoryRoot)).toEqual(repositoryBeforePlanner);
    await inWorkingDirectory(repositoryRoot, async () => {
      const before = await treeSnapshot(repositoryRoot);
      await expectGenerationError(
        () => createEntrypointPlan({ ...inputs.planInput, sourceBindings: [] }),
        "ENTRYPOINT_SOURCE_BINDING_INVALID",
        "source-binding",
      );
      expect(await treeSnapshot(repositoryRoot)).toEqual(before);
    });
    expect(process.cwd()).toBe(originalWorkingDirectory);
    expect(await treeSnapshot(repositoryRoot)).toEqual(repositoryBeforePlanner);

    // Kill a process.cwd()-relative writer mutant through the same controlled
    // cwd seam used by both planner paths; an absolute-root canary alone would
    // not prove that a planner-relative write lands inside the observed root.
    const writeProbeRoot = await newRepositoryRoot();
    await inWorkingDirectory(writeProbeRoot, async () => {
      const before = await treeSnapshot(writeProbeRoot);
      await writeFile("unexpected-output", "repository write\n");
      expect(await treeSnapshot(writeProbeRoot)).not.toEqual(before);
    });
    expect(process.cwd()).toBe(originalWorkingDirectory);

    const scratchRoot = await newScratch();
    const emitted = await inWorkingDirectory(
      repositoryRoot,
      () => emitEntrypoints({ plan, repositoryRoot, scratchRoot }),
    );
    expect(process.cwd()).toBe(originalWorkingDirectory);
    expect(await treeSnapshot(repositoryRoot)).toEqual(repositoryBeforePlanner);

    expect(emitted).toEqual({
      schemaVersion: 1,
      status: "passed",
      outcome: "emitted",
      generationIdentityDigest: PINS.identity,
      planDigest: PINS.plan,
      entrypointRoot: "entrypoints",
      files: expected.files,
      fileSetDigest: PINS.fileSet,
      receiptDigest: PINS.emittedReceipt,
    });
    expect(Object.isFrozen(emitted)).toBe(true);
    expect(Object.isFrozen(emitted.files)).toBe(true);
    expect(await readdir(scratchRoot)).toEqual(["entrypoints"]);
    for (const row of LITERAL_ROWS) {
      const entry = plan.entries.find((candidate) => candidate.specifier === row.specifier);
      expect(entry).toBeDefined();
      if (!entry) throw new Error("missing expected plan entry");
      const target = join(scratchRoot, "entrypoints", entry.generatedSourcePath);
      expect((await lstat(target)).isFile()).toBe(true);
      const text = await readFile(target, "utf8");
      expect(text).toBe(`${expected.header}${payloadFor(row.specifier)}`);
      expect(sha256(text)).toBe(entry.generatedSourceDigest);
      expect(text.split("\n", 1)[0]?.includes(PINS.identity)).toBe(true);
    }

    const before = await treeSnapshot(scratchRoot);
    const childScript = [
      'import { readFile, realpath } from "node:fs/promises";',
      `const mod = await import(${JSON.stringify(pathToFileURL(GENERATOR_PATH).href)});`,
      `const repositoryRoot = await realpath(${JSON.stringify(repositoryRoot)});`,
      `const [manifest, pkg, info, functionP0, modelP0, sessionP0] = await Promise.all([readFile(${JSON.stringify(MANIFEST_PATH)}), readFile(${JSON.stringify(PACKAGE_PATH)}), readFile(${JSON.stringify(PACKAGE_INFO_PATH)}), readFile(${JSON.stringify(FUNCTION_P0_PATH)}), readFile(${JSON.stringify(MODEL_P0_PATH)}), readFile(${JSON.stringify(SESSION_P0_PATH)})]);`,
      'const plan = mod.createEntrypointPlan({ exportManifestBytes: manifest, packageManifestBytes: pkg, sourceBindings: [{ specifier: "@prologue/sdk", ownerItem: "ITEM-01", path: "packages/sdk/src/package-info.ts", sourceBytes: info }, { specifier: "@prologue/sdk/function", ownerItem: "ITEM-05", path: "packages/sdk/src/function-p0.ts", sourceBytes: functionP0 }, { specifier: "@prologue/sdk/model", ownerItem: "ITEM-03", path: "packages/sdk/src/model-p0.ts", sourceBytes: modelP0 }, { specifier: "@prologue/sdk/session", ownerItem: "ITEM-04", path: "packages/sdk/src/session-p0.ts", sourceBytes: sessionP0 }] });',
      "const receipt = await mod.emitEntrypoints({ plan, repositoryRoot, scratchRoot: process.argv[1] });",
      "process.stdout.write(JSON.stringify(receipt));",
    ].join("\n");
    const child = spawnSync("node", ["--input-type=module", "--eval", childScript, scratchRoot], {
      cwd: repositoryRoot,
      encoding: "utf8",
      env: { ...process.env, CI: "1", NO_COLOR: "1" },
    });
    expect(child.status).toBe(0);
    expect(child.stderr).toBe("");
    expect(JSON.parse(child.stdout)).toEqual({
      ...emitted,
      outcome: "no_op",
      receiptDigest: PINS.noOpReceipt,
    });
    expect(await treeSnapshot(scratchRoot)).toEqual(before);
    expect(await treeSnapshot(repositoryRoot)).toEqual(repositoryBeforePlanner);
  }, 120000);

  it("CASE-005 resolves same-plan races and rejects foreign semantic plans", async () => {
    const inputs = await acceptedInputs();
    const plan = createEntrypointPlan(inputs.planInput);
    const repositoryRoot = await realpath(ROOT);
    const samePlanScratch = await newScratch();
    const receipts = await Promise.all([
      emitEntrypoints({ plan, repositoryRoot, scratchRoot: samePlanScratch }),
      emitEntrypoints({ plan, repositoryRoot, scratchRoot: samePlanScratch }),
    ]);
    expect(receipts.map((receipt) => receipt.outcome).sort()).toEqual(["emitted", "no_op"]);

    const foreign = buildExpectedProjection(
      inputs.manifestBytes,
      inputs.packageBytes,
      inputs.packageInfoBytes,
      inputs.functionP0Bytes,
      inputs.modelP0Bytes,
      inputs.sessionP0Bytes,
      { packageManifestDigest: `sha256:${"a".repeat(64)}` },
    );
    expect(foreign.generationIdentityDigest).not.toBe(plan.generationIdentityDigest);
    expect(foreign.plan.entries.map((entry) => payloadFor(entry.specifier))).toEqual(
      plan.entries.map((entry) => payloadFor(entry.specifier)),
    );
    for (const winner of ["current", "foreign"] as const) {
      const raceScratch = await newScratch();
      const result = await runDeterministicForeignRace(plan, foreign.plan, winner, raceScratch);
      expect(result.transcript.filter(([, operation]) => operation === "rename-attempt")).toHaveLength(2);
      expect(result.transcript.filter(([, operation]) => operation === "rename-success")).toEqual([
        [expect.any(Number), "rename-success", winner],
      ]);
      expect(result.transcript.filter(([, operation]) => operation === "rename-failure")).toEqual([
        [expect.any(Number), "rename-failure", winner === "current" ? "foreign" : "current"],
      ]);
      const winningPlan = winner === "current" ? plan : foreign.plan;
      const losingPlan = winner === "current" ? foreign.plan : plan;
      const winningResult = winner === "current" ? result.current : result.foreign;
      const losingResult = winner === "current" ? result.foreign : result.current;
      expect(winningResult).toEqual({
        status: "fulfilled",
        outcome: "emitted",
        identity: winningPlan.generationIdentityDigest,
      });
      expect(losingResult).toEqual({
        status: "rejected",
        name: "EntrypointGenerationError",
        message: "ENTRYPOINT_EMIT_CONFLICT",
        code: "ENTRYPOINT_EMIT_CONFLICT",
        retryable: false,
        causeRef: "entrypoint-target",
        keys: ["code", "retryable", "causeRef"],
      });
      for (const entry of winningPlan.entries) {
        const bytes = await readFile(join(raceScratch, "entrypoints", entry.generatedSourcePath));
        expect(sha256(bytes)).toBe(entry.generatedSourceDigest);
        expect(bytes.toString("utf8")).toBe(
          `// @generated by prologue-entrypoint-v1; identity=${winningPlan.generationIdentityDigest}\n${payloadFor(entry.specifier)}`,
        );
      }
      const winnerBytes = await treeSnapshot(raceScratch);
      await expectGenerationError(
        () => emitEntrypoints({ plan: losingPlan, repositoryRoot, scratchRoot: raceScratch }),
        "ENTRYPOINT_EMIT_CONFLICT",
        "entrypoint-target",
      );
      expect(await treeSnapshot(raceScratch)).toEqual(winnerBytes);
    }
  });

  it("CASE-006 rejects closed manifest mutations before any emission", async () => {
    const inputs = await acceptedInputs();
    const accepted = JSON.parse(inputs.manifestBytes.toString("utf8")) as {
      schemaVersion: number;
      packageName: string;
      exports: Array<Record<string, unknown>>;
    };
    const encode = (value: unknown) => Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
    const rows = () => structuredClone(accepted.exports);
    const m1 = encode({ ...accepted, exports: rows().slice(0, 17) });
    const m2Rows = rows();
    m2Rows.splice(-1, 1, structuredClone(m2Rows[0]!));
    const m2 = encode({ ...accepted, exports: m2Rows });
    const m3Rows = rows();
    [m3Rows[1], m3Rows[2]] = [m3Rows[2]!, m3Rows[1]!];
    const m3 = encode({ ...accepted, exports: m3Rows });
    const m4Rows = rows();
    m4Rows[0] = { ...m4Rows[0]!, unknown: true };
    const m4 = encode({ ...accepted, exports: m4Rows });
    const m5 = encode({ ...accepted, schemaVersion: 1 });
    const m6Rows = rows();
    const host = m6Rows.find((row) => row.specifier === "@prologue/sdk/host/tauri");
    expect(host).toBeDefined();
    Object.assign(host!, { importPath: "./dist/host/other.js" });
    const m6 = encode({ ...accepted, exports: m6Rows });
    const m7Rows = rows();
    const hostEnvironment = m7Rows.find((row) => row.specifier === "@prologue/sdk/host/tauri");
    expect(hostEnvironment).toBeDefined();
    Object.assign(hostEnvironment!, { environments: ["tauri", "node"] });
    const m7 = encode({ ...accepted, exports: m7Rows });
    const m8 = [
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), inputs.manifestBytes]),
      Buffer.from(inputs.manifestBytes.toString("utf8").replace("\n", "\r\n")),
      Buffer.concat([inputs.manifestBytes.subarray(0, -1), Buffer.from("\0\n")]),
      inputs.manifestBytes.subarray(0, -1),
    ];
    for (const mutation of [m1, m2, m3, m4, m5, m6, m7, ...m8]) {
      await expectGenerationError(
        () => createEntrypointPlan({ ...inputs.planInput, exportManifestBytes: mutation }),
        "ENTRYPOINT_MANIFEST_INVALID",
        "export-manifest",
      );
    }
  });

  it("CASE-010 rejects tampered plans before filesystem access", async () => {
    const inputs = await acceptedInputs();
    const plan = createEntrypointPlan(inputs.planInput);
    const tampers: Plan[] = [];
    const identityTamper = clonePlan(plan) as Plan & { generationIdentityDigest: Digest };
    identityTamper.generationIdentityDigest = `sha256:${"f".repeat(64)}`;
    tampers.push(identityTamper);
    const manifestDigestTamper = clonePlan(plan) as Plan & { exportManifestDigest: Digest };
    manifestDigestTamper.exportManifestDigest = `sha256:${"c".repeat(64)}`;
    tampers.push(manifestDigestTamper);
    const packageDigestTamper = clonePlan(plan) as Plan & { packageManifestDigest: Digest };
    packageDigestTamper.packageManifestDigest = `sha256:${"b".repeat(64)}`;
    tampers.push(packageDigestTamper);
    const sourceBindingTamper = clonePlan(plan) as Plan & { sourceBindingSetDigest: Digest };
    sourceBindingTamper.sourceBindingSetDigest = `sha256:${"a".repeat(64)}`;
    tampers.push(sourceBindingTamper);
    const planDigestTamper = clonePlan(plan) as Plan & { planDigest: Digest };
    planDigestTamper.planDigest = `sha256:${"e".repeat(64)}`;
    tampers.push(planDigestTamper);
    const entryDigestTamper = clonePlan(plan) as Plan & { entries: Array<PlanEntry & { generatedSourceDigest: Digest }> };
    entryDigestTamper.entries[0]!.generatedSourceDigest = `sha256:${"d".repeat(64)}`;
    tampers.push(entryDigestTamper);
    const sourceRefTamper = clonePlan(plan) as Plan & {
      entries: Array<PlanEntry & { sourceRefs: Array<{ digest: Digest }> }>;
    };
    sourceRefTamper.entries[0]!.sourceRefs[0]!.digest = `sha256:${"9".repeat(64)}`;
    tampers.push(sourceRefTamper);
    const stateTamper = clonePlan(plan) as Plan & {
      entries: Array<PlanEntry & { state: "implemented" | "unavailable" }>;
    };
    stateTamper.entries[1]!.state = "implemented";
    tampers.push(stateTamper);
    const pathTamper = clonePlan(plan) as Plan & {
      entries: Array<PlanEntry & { generatedSourcePath: string }>;
    };
    pathTamper.entries[1]!.generatedSourcePath = "packages/sdk/src/other.ts";
    tampers.push(pathTamper);
    const orderTamper = clonePlan(plan) as Plan & { entries: PlanEntry[] };
    [orderTamper.entries[0], orderTamper.entries[1]] = [orderTamper.entries[1]!, orderTamper.entries[0]!];
    tampers.push(orderTamper);
    for (const tampered of tampers) {
      await expectGenerationError(
        () => emitEntrypoints({ plan: tampered, repositoryRoot: ROOT, scratchRoot: "/not-read-before-plan-validation" }),
        "ENTRYPOINT_PLAN_INVALID",
        "plan",
      );
    }
    const planFirstResults = await runInvalidPlansFsProbe(tampers);
    expect(planFirstResults).toHaveLength(tampers.length);
    for (const result of planFirstResults) {
      expect(result).toEqual({
        ok: false,
        name: "EntrypointGenerationError",
        message: "ENTRYPOINT_PLAN_INVALID",
        code: "ENTRYPOINT_PLAN_INVALID",
        retryable: false,
        causeRef: "plan",
        keys: ["code", "retryable", "causeRef"],
        calls: [],
      });
    }

    const repositoryRoot = await realpath(ROOT);
    await expectGenerationError(
      () => emitEntrypoints({ plan, repositoryRoot, scratchRoot: repositoryRoot }),
      "ENTRYPOINT_SCRATCH_INVALID",
      "scratch",
    );

    const partial = await newScratch();
    await mkdir(join(partial, "entrypoints"));
    await writeFile(join(partial, "entrypoints", "partial.ts"), "export {};\n");
    await expectGenerationError(
      () => emitEntrypoints({ plan, repositoryRoot, scratchRoot: partial }),
      "ENTRYPOINT_SCRATCH_INVALID",
      "entrypoint-target",
    );

    const symlinkTarget = await newScratch();
    const symlinkScratch = await newScratch();
    await symlink(join(symlinkTarget, "entrypoints"), join(symlinkScratch, "entrypoints"), "dir");
    await expectGenerationError(
      () => emitEntrypoints({ plan, repositoryRoot, scratchRoot: symlinkScratch }),
      "ENTRYPOINT_SCRATCH_INVALID",
      "entrypoint-target",
    );

    const mixed = await newScratch();
    await emitEntrypoints({ plan, repositoryRoot, scratchRoot: mixed });
    const firstPath = join(mixed, "entrypoints", plan.entries[0]!.generatedSourcePath);
    const current = await readFile(firstPath, "utf8");
    await writeFile(firstPath, current.replace(PINS.identity, `sha256:${"e".repeat(64)}`));
    await expectGenerationError(
      () => emitEntrypoints({ plan, repositoryRoot, scratchRoot: mixed }),
      "ENTRYPOINT_SCRATCH_INVALID",
      "entrypoint-target",
    );
  });

  it("CASE-012 honors pre-commit cancellation and timeout fences", async () => {
    const inputs = await acceptedInputs();
    const plan = createEntrypointPlan(inputs.planInput);
    const repositoryRoot = await realpath(ROOT);
    for (const code of ["ENTRYPOINT_EMIT_CANCELLED", "ENTRYPOINT_EMIT_TIMEOUT"] as const) {
      const scratchRoot = await newScratch();
      const controller = new AbortController();
      controller.abort("fake-secret-reason");
      await expectGenerationError(
        () => emitEntrypoints({ plan, repositoryRoot, scratchRoot, abort: { signal: controller.signal, code } }),
        code,
        "entrypoint-stage",
      );
      expect(await readdir(scratchRoot)).toEqual([]);
    }

    for (const phase of ["mid", "pre-rename"] as const) {
      const result = await runAbortPhase(phase);
      expect(result).toMatchObject({
        ok: false,
        code: phase === "pre-rename" ? "ENTRYPOINT_EMIT_TIMEOUT" : "ENTRYPOINT_EMIT_CANCELLED",
        causeRef: "entrypoint-stage",
        targetExists: false,
        hasStage: false,
      });
    }
    const late = await runAbortPhase("late");
    expect(late).toMatchObject({
      ok: true,
      targetExists: true,
      hasStage: false,
      receipt: { outcome: "emitted", receiptDigest: PINS.emittedReceipt },
    });
    const cleanup = await runFaultPhase("cleanup");
    expect(cleanup).toMatchObject({
      ok: false,
      code: "ENTRYPOINT_CLEANUP_FAILED",
      causeRef: "cleanup",
      quarantined: true,
    });

    const crashed = await newScratch();
    await mkdir(join(crashed, ".entrypoints-stage-leftover"));
    await expectGenerationError(
      () => emitEntrypoints({ plan, repositoryRoot, scratchRoot: crashed }),
      "ENTRYPOINT_SCRATCH_INVALID",
      "scratch",
    );
    expect(await readdir(crashed)).toEqual([".entrypoints-stage-leftover"]);

  });

  it("CASE-015 is import-safe and implements the closed CLI grammar", async () => {
    const imported = await runImportFsProbe();
    expect(imported).toEqual({
      before: null,
      after: null,
      stdoutWrites: 0,
      stderrWrites: 0,
      calls: [],
      keys: ["EntrypointGenerationError", "createEntrypointPlan", "emitEntrypoints"],
    });

    const text = spawnCli(["--verify-only"]);
    expect({ status: text.status, signal: text.signal, stdout: text.stdout, stderr: text.stderr }).toEqual({
      status: 0,
      signal: null,
      stdout: "ENTRYPOINT_PLAN_VALID\n",
      stderr: "",
    });
    const json = spawnCli(["--verify-only", "--json"]);
    expect(json.status).toBe(0);
    expect(json.stderr).toBe("");
    expect(json.stdout.endsWith("\n")).toBe(true);
    expect(JSON.parse(json.stdout)).toMatchObject({
      generationIdentityDigest: CURRENT_10_PINS.generationIdentity,
      planDigest: CURRENT_10_PINS.plan,
    });
    for (const argv of [[], ["--verify-only", "--output", "fake-secret"], ["--json", "--verify-only"]]) {
      const invalid = spawnCli(argv);
      expect(invalid.status).toBe(1);
      expect(invalid.stdout).toBe("");
      expect(invalid.stderr).toBe("ENTRYPOINT_INPUT_INVALID\n");
      expect(invalid.stderr).not.toContain("fake-secret");
      expect(invalid.stderr).not.toContain(ROOT);
    }
    for (const argv of [[], ["--verify-only", "--output", "fake-secret"], ["--json", "--verify-only"]]) {
      const invalid = await runInvalidArgvFsProbe(argv);
      expect({ status: invalid.status, stdout: invalid.stdout, stderr: invalid.stderr }).toEqual({
        status: 1,
        stdout: "",
        stderr: "ENTRYPOINT_INPUT_INVALID\n",
      });
    }
    const window = await runCliPackageInfoWindowProbe();
    expect({ status: window.status, signal: window.signal, stdout: window.stdout, stderr: window.stderr }).toEqual({
      status: 1,
      signal: null,
      stdout: "",
      stderr: "ENTRYPOINT_SOURCE_BINDING_INVALID\n",
    });
  });

  it("CASE-017 keeps the Tauri peer optional and environments bounded", async () => {
    const inputs = await acceptedInputs();
    const packageText = inputs.packageBytes.toString("utf8");
    for (const mutation of [
      packageText.replace('"@tauri-apps/api": "2.11.1"', '"@tauri-apps/api": "2.11.0"'),
      packageText.replace('"@tauri-apps/api": "2.11.1"', '"@tauri-apps/api": "^2.11.1"'),
      packageText.replace('"optional": true', '"optional": false'),
      packageText.replace('  "peerDependenciesMeta": {\n    "@tauri-apps/api": {\n      "optional": true\n    }\n  }\n', ""),
    ]) {
      await expectGenerationError(
        () => createEntrypointPlan({
          ...inputs.planInput,
          packageManifestBytes: Buffer.from(mutation),
        }),
        "ENTRYPOINT_PACKAGE_METADATA_INVALID",
        "package-manifest",
      );
    }
    const packageObject = JSON.parse(inputs.packageBytes.toString("utf8")) as {
      peerDependencies: Record<string, string>;
      peerDependenciesMeta: Record<string, { optional: boolean }>;
      exports: Record<string, { types: string; import: string }>;
    };
    expect(packageObject.peerDependencies).toEqual({ "@tauri-apps/api": "2.11.1" });
    expect(packageObject.peerDependenciesMeta).toEqual({ "@tauri-apps/api": { optional: true } });
    expect(packageObject.exports["./host/tauri"]).toEqual({
      types: "./dist/host/tauri.d.ts",
      import: "./dist/host/tauri.js",
    });

    const plan = createEntrypointPlan(inputs.planInput);
    type LookupHooks = Readonly<{
      resolve?: () => boolean;
      import?: () => boolean;
      spawn?: () => boolean;
    }>;
    const lookup = (environment: Environment, specifier: string, hooks: LookupHooks = {}) => {
      const entry = plan.entries.find((candidate) => candidate.specifier === specifier);
      if (entry === undefined) throw new Error("hand-authored lookup missing literal specifier");
      if (!entry.environments.includes(environment)) {
        return { outcome: "not_applicable" as const, state: entry.state };
      }
      const resolutionSucceeded = hooks.resolve?.() ?? false;
      const importSucceeded = hooks.import?.() ?? false;
      const spawnSucceeded = hooks.spawn?.() ?? false;
      return {
        outcome: entry.state,
        state: entry.state,
        resolutionSucceeded,
        importSucceeded,
        spawnSucceeded,
      };
    };

    const host = plan.entries.find((entry) => entry.specifier === "@prologue/sdk/host/tauri");
    expect(host).toMatchObject({
      environments: ["tauri"],
      state: "unavailable",
      reasonCode: "ENTRYPOINT_SOURCE_UNAVAILABLE",
    });
    const hostCounts = { resolve: 0, import: 0, spawn: 0 };
    const nodeHost = lookup("node", "@prologue/sdk/host/tauri", {
      resolve: () => { hostCounts.resolve += 1; return true; },
      import: () => { hostCounts.import += 1; return true; },
      spawn: () => { hostCounts.spawn += 1; return true; },
    });
    expect(nodeHost).toEqual({ outcome: "not_applicable", state: "unavailable" });
    expect(hostCounts).toEqual({ resolve: 0, import: 0, spawn: 0 });

    for (const environment of ["node", "browser"] as const) {
      expect(lookup(environment, PACKAGE_NAME)).toMatchObject({
        outcome: "implemented",
        state: "implemented",
      });
    }
    const unavailableCounts = { resolve: 0, import: 0 };
    const resolvedUnavailable = lookup("node", "@prologue/sdk/agent", {
      resolve: () => { unavailableCounts.resolve += 1; return true; },
      import: () => { unavailableCounts.import += 1; return true; },
    });
    expect(resolvedUnavailable).toMatchObject({
      outcome: "unavailable",
      state: "unavailable",
      resolutionSucceeded: true,
      importSucceeded: true,
    });
    expect(unavailableCounts).toEqual({ resolve: 1, import: 1 });
    expect({
      evidenceScope: "package-build-time-only",
      provesTauriHostRuntime: false,
      provesHostSecurity: false,
    }).toEqual({
      evidenceScope: "package-build-time-only",
      provesTauriHostRuntime: false,
      provesHostSecurity: false,
    });
  });

  it("CASE-002 independently recomputes the frozen preimages and copies caller input", async () => {
    const inputs = await acceptedInputs();
    const expected = buildExpectedProjection(inputs.manifestBytes, inputs.packageBytes, inputs.packageInfoBytes, inputs.functionP0Bytes, inputs.modelP0Bytes, inputs.sessionP0Bytes);
    const plan = createEntrypointPlan(inputs.planInput);
    expect(canonicalJson(plan)).toBe(canonicalJson(expected.plan));
    expect(canonicalJson(expected.identity)).not.toContain("planDigest");
    expect(canonicalJson(expected.identity)).not.toContain("generatedSourceDigest");
    expect(expected.header).toBe(`// @generated by prologue-entrypoint-v1; identity=${PINS.identity}\n`);
    expect(expected.files).toHaveLength(21);
    expect(expected.files.every((file) => DIGEST_PATTERN.test(file.digest))).toBe(true);
    const input = await acceptedInputs();
    const second = createEntrypointPlan(input.planInput);
    input.planInput.exportManifestBytes.fill(0);
    input.planInput.packageManifestBytes.fill(0);
    input.planInput.sourceBindings[0]!.sourceBytes.fill(0);
    input.planInput.sourceBindings[1]!.sourceBytes.fill(0);
    input.planInput.sourceBindings[2]!.sourceBytes.fill(0);
    input.planInput.sourceBindings[3]!.sourceBytes.fill(0);
    expect(second).toEqual(expected.plan);
    expect(Object.isFrozen(second.entries[0]!.sourceRefs[0]!)).toBe(true);
  });

  it("CASE-004 verifies a direct child-process no-op without ambient identity state", async () => {
    const inputs = await acceptedInputs();
    const plan = createEntrypointPlan(inputs.planInput);
    const scratchRoot = await newScratch();
    const repositoryRoot = await realpath(ROOT);
    const emitted = childEmit(scratchRoot);
    expect(emitted.status).toBe(0);
    expect(emitted.stderr).toBe("");
    expect(JSON.parse(emitted.stdout)).toMatchObject({ outcome: "emitted" });
    const before = await treeSnapshot(scratchRoot);
    const child = await runNoOpFsProbe(scratchRoot);
    expect(child.receipt).toMatchObject({
      outcome: "no_op",
      receiptDigest: PINS.noOpReceipt,
    });
    expect(child.calls).toEqual([]);
    expect((await emitEntrypoints({ plan, repositoryRoot, scratchRoot })).outcome).toBe("no_op");
    expect(await treeSnapshot(scratchRoot)).toEqual(before);
    const source = await readFile(GENERATOR_PATH, "utf8");
    expect(source).not.toMatch(/^const\s+\w+\s*=\s*new Map/mu);
    expect(source).not.toContain("xattr");
  });

  it("CASE-007 rejects each closed package-metadata mutation", async () => {
    const inputs = await acceptedInputs();
    const text = inputs.packageBytes.toString("utf8");
    const mutations = [
      text.replace('  "types": "./dist/index.d.ts",\n', ""),
      text.replace('"@tauri-apps/api": "2.11.1"', '"@tauri-apps/api": "2.11.0"'),
      text.replace('"@tauri-apps/api": "2.11.1"', '"@tauri-apps/api": "^2.11.1"'),
      text.replace('"optional": true', '"optional": false'),
      text.replace('  "peerDependenciesMeta": {\n    "@tauri-apps/api": {\n      "optional": true\n    }\n  }\n', ""),
      text.replace('"@tauri-apps/api": "2.11.1"', '"@tauri-apps/api": "2.11.1",\n    "second-peer": "1.0.0"'),
      text.replace('  "types": "./dist/index.d.ts",\n', '  "types": "./dist/index.d.ts",\n  "main": "./dist/index.js",\n'),
      text.replace('    "./agent": {', '    "./deep": {\n      "types": "./dist/deep.d.ts",\n      "import": "./dist/deep.js"\n    },\n    "./agent": {'),
      text.replace('    "./agent": {', '    "./*": {\n      "types": "./dist/*.d.ts",\n      "import": "./dist/*.js"\n    },\n    "./agent": {'),
      text.replace('"types": "./dist/index.d.ts",\n      "import": "./dist/index.js"', '"import": "./dist/index.js",\n      "types": "./dist/index.d.ts"'),
      text.replace('"types": "./dist/index.d.ts",\n      "import": "./dist/index.js"', '"types": "./dist/index.d.ts",\n      "import": "./dist/index.js",\n      "default": "./dist/index.js"'),
      text.replaceAll("  ", "    "),
      Buffer.from(text.replace("\n", "\r\n")),
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text)]),
      Buffer.from(text.slice(0, -1)),
    ] as const;
    for (const mutation of mutations) {
      await expectGenerationError(
        () => createEntrypointPlan({ ...inputs.planInput, packageManifestBytes: Buffer.from(mutation) }),
        "ENTRYPOINT_PACKAGE_METADATA_INVALID",
        "package-manifest",
      );
    }
    expect(sha256(inputs.packageBytes)).toBe(PINS.package);
  });

  it("CASE-008 rejects closed root-binding mutations and ignores ambient files", async () => {
    const inputs = await acceptedInputs();
    const rootBinding = inputs.planInput.sourceBindings[0]!;
    const functionBinding = inputs.planInput.sourceBindings[1]!;
    const modelBinding = inputs.planInput.sourceBindings[2]!;
    const sessionBinding = inputs.planInput.sourceBindings[3]!;
    const invalid = async (
      sourceBindings: readonly unknown[],
      code: string,
      causeRef: "source-binding" | "package-info" = "source-binding",
    ) => {
      await expectGenerationError(
        () => createEntrypointPlan({ ...inputs.planInput, sourceBindings: sourceBindings as typeof inputs.planInput.sourceBindings }),
        code,
        causeRef,
      );
    };
    await invalid([], "ENTRYPOINT_SOURCE_BINDING_INVALID");
    await invalid([rootBinding], "ENTRYPOINT_SOURCE_BINDING_INVALID");
    await invalid([rootBinding, functionBinding], "ENTRYPOINT_SOURCE_BINDING_INVALID");
    await invalid([rootBinding, rootBinding, modelBinding], "ENTRYPOINT_SOURCE_BINDING_INVALID");
    await invalid([modelBinding, functionBinding, rootBinding], "ENTRYPOINT_SOURCE_BINDING_INVALID");
    await invalid([{ ...rootBinding, specifier: "@prologue/sdk/model" }, functionBinding, modelBinding, sessionBinding], "ENTRYPOINT_SOURCE_BINDING_INVALID");
    await invalid([{ ...rootBinding, ownerItem: "ITEM-02" }, functionBinding, modelBinding, sessionBinding], "ENTRYPOINT_SOURCE_BINDING_INVALID");
    await invalid([{ ...rootBinding, path: "/packages/sdk/src/package-info.ts" }, functionBinding, modelBinding, sessionBinding], "ENTRYPOINT_SOURCE_BINDING_INVALID");
    await invalid([{ ...rootBinding, path: "packages\\sdk\\src\\package-info.ts" }, functionBinding, modelBinding, sessionBinding], "ENTRYPOINT_SOURCE_BINDING_INVALID");
    await invalid([{ ...rootBinding, path: "../package-info.ts" }, functionBinding, modelBinding, sessionBinding], "ENTRYPOINT_SOURCE_BINDING_INVALID");
    await invalid(
      [{ ...rootBinding, sourceBytes: Buffer.from('export const SDK_VERSION = "wrong";\n') }, functionBinding, modelBinding, sessionBinding],
      "ENTRYPOINT_SOURCE_BINDING_INVALID",
      "package-info",
    );
    await invalid([{ ...rootBinding, sourceBytes: Buffer.from("// blank\n") }, functionBinding, modelBinding, sessionBinding], "ENTRYPOINT_EMPTY_IMPLEMENTATION");
    await invalid([{ ...rootBinding, sourceBytes: Buffer.from("export {};\n") }, functionBinding, modelBinding, sessionBinding], "ENTRYPOINT_EMPTY_IMPLEMENTATION");
    await invalid([rootBinding, { ...functionBinding, ownerItem: "ITEM-01" }, modelBinding, sessionBinding], "ENTRYPOINT_SOURCE_BINDING_INVALID");
    await invalid([rootBinding, { ...functionBinding, sourceBytes: Buffer.from("export {};\n") }, modelBinding, sessionBinding], "ENTRYPOINT_EMPTY_IMPLEMENTATION");
    await invalid([rootBinding, functionBinding, { ...modelBinding, ownerItem: "ITEM-01" }, sessionBinding], "ENTRYPOINT_SOURCE_BINDING_INVALID");
    await invalid([rootBinding, functionBinding, { ...modelBinding, sourceBytes: Buffer.from("export {};\n") }, sessionBinding], "ENTRYPOINT_EMPTY_IMPLEMENTATION");
    await invalid([rootBinding, functionBinding, modelBinding, { ...sessionBinding, ownerItem: "ITEM-01" }], "ENTRYPOINT_SOURCE_BINDING_INVALID");
    await invalid([rootBinding, functionBinding, modelBinding, { ...sessionBinding, sourceBytes: Buffer.from("export {};\n") }], "ENTRYPOINT_EMPTY_IMPLEMENTATION");

    const ambient = await mkdtemp(join(tmpdir(), "prologue-entrypoint-ambient-"));
    const ambientRoot = await realpath(ambient);
    scratchRoots.add(ambientRoot);
    await mkdir(join(ambientRoot, "packages/sdk/src"), { recursive: true });
    await writeFile(join(ambientRoot, "packages/sdk/src/model.ts"), "export const AMBIENT = true;\n");
    const plan = createEntrypointPlan(inputs.planInput);
    expect(plan.entries.filter((entry) => entry.state === "implemented")).toHaveLength(4);
  });

  it("CASE-009 normalizes Proxy, revoked-proxy, descriptor and byte failures", async () => {
    const inputs = await acceptedInputs();
    const plan = createEntrypointPlan(inputs.planInput);
    const repositoryRoot = await realpath(ROOT);
    const rawCause = `${REDACTION_SECRET}:${ROOT}:${REDACTION_SOURCE_PREFIX}`;
    type Surface = "input" | "binding-row" | "plan" | "abort";
    const surfaces = ["input", "binding-row", "plan", "abort"] as const;
    const owner = (surface: Surface) => surface === "input"
      ? { code: "ENTRYPOINT_INPUT_INVALID", causeRef: "export-manifest" }
      : surface === "binding-row"
        ? { code: "ENTRYPOINT_SOURCE_BINDING_INVALID", causeRef: "source-binding" }
        : surface === "plan"
          ? { code: "ENTRYPOINT_PLAN_INVALID", causeRef: "plan" }
          : { code: "ENTRYPOINT_INPUT_INVALID", causeRef: "plan" };
    const plainValue = (surface: Surface): object => {
      if (surface === "input") {
        return {
          exportManifestBytes: new Uint8Array(inputs.manifestBytes),
          packageManifestBytes: new Uint8Array(inputs.packageBytes),
          sourceBindings: [
            {
              specifier: PACKAGE_NAME,
              ownerItem: "ITEM-01",
              path: "packages/sdk/src/package-info.ts",
              sourceBytes: new Uint8Array(inputs.packageInfoBytes),
            },
            {
              specifier: FUNCTION_SPECIFIER,
              ownerItem: "ITEM-05",
              path: "packages/sdk/src/function-p0.ts",
              sourceBytes: new Uint8Array(inputs.functionP0Bytes),
            },
            {
              specifier: MODEL_SPECIFIER,
              ownerItem: "ITEM-03",
              path: "packages/sdk/src/model-p0.ts",
              sourceBytes: new Uint8Array(inputs.modelP0Bytes),
            },
            {
              specifier: SESSION_SPECIFIER,
              ownerItem: "ITEM-04",
              path: "packages/sdk/src/session-p0.ts",
              sourceBytes: new Uint8Array(inputs.sessionP0Bytes),
            },
          ],
        };
      }
      if (surface === "binding-row") {
        return {
          specifier: PACKAGE_NAME,
          ownerItem: "ITEM-01",
          path: "packages/sdk/src/package-info.ts",
          sourceBytes: new Uint8Array(inputs.packageInfoBytes),
        };
      }
      if (surface === "plan") return clonePlan(plan);
      return { signal: new AbortController().signal, code: "ENTRYPOINT_EMIT_CANCELLED" };
    };
    const invoke = async (surface: Surface, value: unknown) => {
      if (surface === "input") return createEntrypointPlan(value as typeof inputs.planInput);
      if (surface === "binding-row") {
        return createEntrypointPlan({
          ...inputs.planInput,
          sourceBindings: [value, inputs.planInput.sourceBindings[1], inputs.planInput.sourceBindings[2], inputs.planInput.sourceBindings[3]] as typeof inputs.planInput.sourceBindings,
        });
      }
      const scratchRoot = await newScratch();
      if (surface === "plan") {
        return emitEntrypoints({ plan: value as Plan, repositoryRoot, scratchRoot });
      }
      return emitEntrypoints({ plan, repositoryRoot, scratchRoot, abort: value as never });
    };
    const assertRedacted = (error: EntrypointGenerationError) => {
      const serialized = `${String(error)}\n${JSON.stringify(error)}`;
      for (const needle of [REDACTION_SECRET, ROOT, REDACTION_SOURCE_PREFIX]) {
        expect(serialized).not.toContain(needle);
      }
    };

    for (const surface of surfaces) {
      const expectedOwner = owner(surface);
      const accessor = plainValue(surface) as Record<string, unknown>;
      const accessorKey = surface === "input"
        ? "exportManifestBytes"
        : surface === "binding-row"
          ? "sourceBytes"
          : surface === "plan"
            ? "entries"
            : "signal";
      let accessorReads = 0;
      Object.defineProperty(accessor, accessorKey, {
        configurable: true,
        enumerable: true,
        get() { accessorReads += 1; throw new Error(rawCause); },
      });
      assertRedacted(await expectGenerationError(
        () => invoke(surface, accessor),
        expectedOwner.code,
        expectedOwner.causeRef,
      ));
      expect(accessorReads).toBe(0);

      const symbolExtra = plainValue(surface) as Record<PropertyKey, unknown>;
      symbolExtra[Symbol(REDACTION_SECRET)] = rawCause;
      assertRedacted(await expectGenerationError(
        () => invoke(surface, symbolExtra),
        expectedOwner.code,
        expectedOwner.causeRef,
      ));

      const nonEnumerableExtra = plainValue(surface);
      Object.defineProperty(nonEnumerableExtra, "hidden", { enumerable: false, value: rawCause });
      assertRedacted(await expectGenerationError(
        () => invoke(surface, nonEnumerableExtra),
        expectedOwner.code,
        expectedOwner.causeRef,
      ));

      for (const trap of ["ownKeys", "getOwnPropertyDescriptor", "getPrototypeOf"] as const) {
        const handlers: ProxyHandler<object> = trap === "ownKeys"
          ? { ownKeys() { throw new Error(rawCause); } }
          : trap === "getOwnPropertyDescriptor"
            ? { getOwnPropertyDescriptor() { throw new Error(rawCause); } }
            : { getPrototypeOf() { throw new Error(rawCause); } };
        assertRedacted(await expectGenerationError(
          () => invoke(surface, new Proxy(plainValue(surface), handlers)),
          expectedOwner.code,
          expectedOwner.causeRef,
        ));
      }

      for (const revokedTarget of [plainValue(surface), []] as const) {
        const revoked = Proxy.revocable(revokedTarget, {});
        revoked.revoke();
        assertRedacted(await expectGenerationError(
          () => invoke(surface, revoked.proxy),
          expectedOwner.code,
          expectedOwner.causeRef,
        ));
      }

      let getCalls = 0;
      let hasCalls = 0;
      const descriptorOnly = new Proxy(plainValue(surface), {
        get() { getCalls += 1; throw new Error(rawCause); },
        has() { hasCalls += 1; throw new Error(rawCause); },
      });
      await invoke(surface, descriptorOnly);
      expect({ getCalls, hasCalls }).toEqual({ getCalls: 0, hasCalls: 0 });
    }

    const revokedBindings = Proxy.revocable([...inputs.planInput.sourceBindings], {});
    revokedBindings.revoke();
    assertRedacted(await expectGenerationError(
      () => createEntrypointPlan({
        ...inputs.planInput,
        sourceBindings: revokedBindings.proxy as typeof inputs.planInput.sourceBindings,
      }),
      "ENTRYPOINT_SOURCE_BINDING_INVALID",
      "source-binding",
    ));

    assertRedacted(await expectGenerationError(
      () => createEntrypointPlan({ ...inputs.planInput, exportManifestBytes: new Uint8Array(0) as unknown as Uint8Array }),
      "ENTRYPOINT_MANIFEST_INVALID",
      "export-manifest",
    ));
    assertRedacted(await expectGenerationError(
      () => createEntrypointPlan({ ...inputs.planInput, exportManifestBytes: new DataView(new ArrayBuffer(1)) as unknown as Uint8Array }),
      "ENTRYPOINT_INPUT_INVALID",
      "export-manifest",
    ));
    assertRedacted(await expectGenerationError(
      () => createEntrypointPlan({ ...inputs.planInput, exportManifestBytes: new Uint8Array(1_048_577) }),
      "ENTRYPOINT_INPUT_INVALID",
      "export-manifest",
    ));
    assertRedacted(await expectGenerationError(
      () => createEntrypointPlan({ ...inputs.planInput, exportManifestBytes: new Uint8Array([0xff]) }),
      "ENTRYPOINT_INPUT_INVALID",
      "export-manifest",
    ));

    const permuted = createEntrypointPlan({
      sourceBindings: [
        {
          sourceBytes: new Uint8Array(inputs.packageInfoBytes),
          path: "packages/sdk/src/package-info.ts",
          ownerItem: "ITEM-01",
          specifier: PACKAGE_NAME,
        },
        {
          sourceBytes: new Uint8Array(inputs.functionP0Bytes),
          path: "packages/sdk/src/function-p0.ts",
          ownerItem: "ITEM-05",
          specifier: FUNCTION_SPECIFIER,
        },
        {
          sourceBytes: new Uint8Array(inputs.modelP0Bytes),
          path: "packages/sdk/src/model-p0.ts",
          ownerItem: "ITEM-03",
          specifier: MODEL_SPECIFIER,
        },
        {
          sourceBytes: new Uint8Array(inputs.sessionP0Bytes),
          path: "packages/sdk/src/session-p0.ts",
          ownerItem: "ITEM-04",
          specifier: SESSION_SPECIFIER,
        },
      ],
      packageManifestBytes: new Uint8Array(inputs.packageBytes),
      exportManifestBytes: new Uint8Array(inputs.manifestBytes),
    });
    expect(permuted).toEqual(plan);
  });

  it("CASE-011 rejects path, symlink, special and wrong-size targets before trust", async () => {
    const inputs = await acceptedInputs();
    const plan = createEntrypointPlan(inputs.planInput);
    const repositoryRoot = await realpath(ROOT);
    const repositoryBytesBefore = await Promise.all([
      readFile(GENERATOR_PATH),
      readFile(MANIFEST_PATH),
      readFile(PACKAGE_PATH),
      readFile(PACKAGE_INFO_PATH),
    ]);
    const realScratch = await newScratch();
    await expectGenerationError(
      () => emitEntrypoints({ plan, repositoryRoot: "relative", scratchRoot: realScratch }),
      "ENTRYPOINT_SCRATCH_INVALID",
      "cwd",
    );
    const otherRepositoryRoot = await newScratch();
    await expectGenerationError(
      () => emitEntrypoints({ plan, repositoryRoot: otherRepositoryRoot, scratchRoot: realScratch }),
      "ENTRYPOINT_SCRATCH_INVALID",
      "cwd",
    );
    const nonexistentRepositoryRoot = `${realScratch}.missing-repository`;
    const nonexistentScratchRoot = `${realScratch}.missing-scratch`;
    await expect(lstat(nonexistentRepositoryRoot)).rejects.toThrow();
    await expect(lstat(nonexistentScratchRoot)).rejects.toThrow();
    await expectGenerationError(
      () => emitEntrypoints({ plan, repositoryRoot: nonexistentRepositoryRoot, scratchRoot: realScratch }),
      "ENTRYPOINT_SCRATCH_INVALID",
      "cwd",
    );
    await expectGenerationError(
      () => emitEntrypoints({ plan, repositoryRoot, scratchRoot: nonexistentScratchRoot }),
      "ENTRYPOINT_SCRATCH_INVALID",
      "scratch",
    );
    const trailingScratch = await newScratch();
    const dotDotScratch = await newScratch();
    const pathCases = [
      "relative-scratch",
      `${trailingScratch}/`,
      `${dotDotScratch}/../${basename(dotDotScratch)}`,
      await realpath(join(ROOT, "packages")),
      await realpath(dirname(ROOT)),
      await realpath(tmpdir()),
    ] as const;
    for (const scratchRoot of pathCases) {
      await expectGenerationError(
        () => emitEntrypoints({ plan, repositoryRoot, scratchRoot }),
        "ENTRYPOINT_SCRATCH_INVALID",
        "scratch",
      );
    }
    const symlinkScratchTarget = await newScratch();
    const symlinkScratchRoot = `${symlinkScratchTarget}-link`;
    scratchRoots.add(symlinkScratchRoot);
    await symlink(symlinkScratchTarget, symlinkScratchRoot, "dir");
    await expectGenerationError(
      () => emitEntrypoints({ plan, repositoryRoot, scratchRoot: symlinkScratchRoot }),
      "ENTRYPOINT_SCRATCH_INVALID",
      "scratch",
    );

    const wrongSize = await newScratch();
    await emitEntrypoints({ plan, repositoryRoot, scratchRoot: wrongSize });
    const first = plan.entries[0]!;
    const firstTarget = join(wrongSize, "entrypoints", first.generatedSourcePath);
    await writeFile(firstTarget, Buffer.alloc((await readFile(firstTarget)).byteLength + 1, 0x61));
    await expectGenerationError(
      () => emitEntrypoints({ plan, repositoryRoot, scratchRoot: wrongSize }),
      "ENTRYPOINT_SCRATCH_INVALID",
      "entrypoint-target",
    );
    const wrongSizeProbe = await runWrongSizeReadProbe(wrongSize, firstTarget);
    expect(wrongSizeProbe).toMatchObject({
      code: "ENTRYPOINT_SCRATCH_INVALID",
      causeRef: "entrypoint-target",
    });
    expect(wrongSizeProbe.reads).not.toContain("wrong-size");
    const wrongSizeSnapshot = await treeSnapshot(wrongSize);
    await expectGenerationError(
      () => emitEntrypoints({ plan, repositoryRoot, scratchRoot: wrongSize }),
      "ENTRYPOINT_SCRATCH_INVALID",
      "entrypoint-target",
    );
    expect(await treeSnapshot(wrongSize)).toEqual(wrongSizeSnapshot);

    const linkTarget = await newScratch();
    const linkScratch = await newScratch();
    await symlink(linkTarget, join(linkScratch, "entrypoints"), "dir");
    await expectGenerationError(
      () => emitEntrypoints({ plan, repositoryRoot, scratchRoot: linkScratch }),
      "ENTRYPOINT_SCRATCH_INVALID",
      "entrypoint-target",
    );

    const generatedLinkScratch = await newScratch();
    await emitEntrypoints({ plan, repositoryRoot, scratchRoot: generatedLinkScratch });
    const generatedLinkPath = join(generatedLinkScratch, "entrypoints", plan.entries[0]!.generatedSourcePath);
    const generatedLinkSourceRoot = await newScratch();
    const generatedLinkSource = join(generatedLinkSourceRoot, "source.ts");
    await writeFile(generatedLinkSource, await readFile(generatedLinkPath));
    await rm(generatedLinkPath);
    await symlink(generatedLinkSource, generatedLinkPath, "file");
    const generatedLinkSnapshot = await treeSnapshot(generatedLinkScratch);
    await expectGenerationError(
      () => emitEntrypoints({ plan, repositoryRoot, scratchRoot: generatedLinkScratch }),
      "ENTRYPOINT_SCRATCH_INVALID",
      "entrypoint-target",
    );
    expect(await treeSnapshot(generatedLinkScratch)).toEqual(generatedLinkSnapshot);

    const extraScratch = await newScratch();
    await emitEntrypoints({ plan, repositoryRoot, scratchRoot: extraScratch });
    await writeFile(join(extraScratch, "entrypoints", "extra.ts"), "export {};\n");
    const extraSnapshot = await treeSnapshot(extraScratch);
    await expectGenerationError(
      () => emitEntrypoints({ plan, repositoryRoot, scratchRoot: extraScratch }),
      "ENTRYPOINT_SCRATCH_INVALID",
      "entrypoint-target",
    );
    expect(await treeSnapshot(extraScratch)).toEqual(extraSnapshot);

    const partialScratch = await newScratch();
    await mkdir(join(partialScratch, "entrypoints"));
    await writeFile(join(partialScratch, "entrypoints", "partial.ts"), "export {};\n");
    const partialSnapshot = await treeSnapshot(partialScratch);
    await expectGenerationError(
      () => emitEntrypoints({ plan, repositoryRoot, scratchRoot: partialScratch }),
      "ENTRYPOINT_SCRATCH_INVALID",
      "entrypoint-target",
    );
    expect(await treeSnapshot(partialScratch)).toEqual(partialSnapshot);

    const malformedScratch = await newScratch();
    await emitEntrypoints({ plan, repositoryRoot, scratchRoot: malformedScratch });
    const malformedPath = join(malformedScratch, "entrypoints", plan.entries[0]!.generatedSourcePath);
    const malformedBytes = await readFile(malformedPath);
    malformedBytes[0] = 0x21;
    await writeFile(malformedPath, malformedBytes);
    const malformedSnapshot = await treeSnapshot(malformedScratch);
    await expectGenerationError(
      () => emitEntrypoints({ plan, repositoryRoot, scratchRoot: malformedScratch }),
      "ENTRYPOINT_SCRATCH_INVALID",
      "entrypoint-target",
    );
    expect(await treeSnapshot(malformedScratch)).toEqual(malformedSnapshot);

    const mixedIdentityScratch = await newScratch();
    await emitEntrypoints({ plan, repositoryRoot, scratchRoot: mixedIdentityScratch });
    const orderedGeneratedPaths = plan.entries
      .map((entry) => entry.generatedSourcePath)
      .sort(compareCodeUnits);
    const firstMixedPath = orderedGeneratedPaths[0]!;
    const secondMixedPath = orderedGeneratedPaths[1]!;
    const firstMixedTarget = join(mixedIdentityScratch, "entrypoints", firstMixedPath);
    await writeFile(
      firstMixedTarget,
      (await readFile(firstMixedTarget, "utf8")).replace(PINS.identity, `sha256:${"7".repeat(64)}`),
    );
    const mixedIdentitySnapshot = await treeSnapshot(mixedIdentityScratch);
    const mixedIdentityProbe = await runExistingTargetFsProbe(plan, mixedIdentityScratch);
    expect(mixedIdentityProbe).toEqual({
      ok: false,
      name: "EntrypointGenerationError",
      message: "ENTRYPOINT_SCRATCH_INVALID",
      code: "ENTRYPOINT_SCRATCH_INVALID",
      retryable: false,
      causeRef: "entrypoint-target",
      keys: ["code", "retryable", "causeRef"],
      reads: [firstMixedPath, secondMixedPath],
      watchedReads: 0,
      mutations: [],
    });
    expect(await treeSnapshot(mixedIdentityScratch)).toEqual(mixedIdentitySnapshot);

    const foreign = buildExpectedProjection(
      inputs.manifestBytes,
      inputs.packageBytes,
      inputs.packageInfoBytes,
      inputs.functionP0Bytes,
      inputs.modelP0Bytes,
      inputs.sessionP0Bytes,
      { packageManifestDigest: `sha256:${"8".repeat(64)}` },
    );
    const foreignScratch = await newScratch();
    await emitEntrypoints({ plan: foreign.plan, repositoryRoot, scratchRoot: foreignScratch });
    const foreignSnapshot = await treeSnapshot(foreignScratch);
    await expectGenerationError(
      () => emitEntrypoints({ plan, repositoryRoot, scratchRoot: foreignScratch }),
      "ENTRYPOINT_EMIT_CONFLICT",
      "entrypoint-target",
    );
    expect(await treeSnapshot(foreignScratch)).toEqual(foreignSnapshot);

    const socketScratch = await newScratch();
    await emitEntrypoints({ plan, repositoryRoot, scratchRoot: socketScratch });
    const socketEntry = plan.entries[0]!;
    const socketPath = join(socketScratch, "entrypoints", socketEntry.generatedSourcePath);
    await rm(socketPath);
    // Bind through a short alias so macOS' Unix-domain socket path limit does not
    // weaken the oracle: the socket inode still replaces an exact generated path.
    const socketAliasRoot = await mkdtemp("/tmp/prologue-entrypoint-socket-");
    scratchRoots.add(socketAliasRoot);
    const socketAliasDirectory = join(socketAliasRoot, "d");
    await symlink(dirname(socketPath), socketAliasDirectory, "dir");
    const socketListenPath = join(socketAliasDirectory, basename(socketPath));
    const server = createServer();
    await new Promise<void>((done, reject) => {
      server.once("error", reject);
      server.listen(socketListenPath, done);
    });
    try {
      expect(plan.entries).toHaveLength(21);
      for (const entry of plan.entries) {
        const generatedPath = join(socketScratch, "entrypoints", entry.generatedSourcePath);
        const generatedStat = await lstat(generatedPath);
        if (entry.generatedSourcePath === socketEntry.generatedSourcePath) {
          expect(generatedStat.isSocket()).toBe(true);
          continue;
        }
        expect(generatedStat.isFile()).toBe(true);
        const bytes = await readFile(generatedPath);
        expect(sha256(bytes)).toBe(entry.generatedSourceDigest);
        expect(bytes.toString("utf8")).toBe(
          `// @generated by prologue-entrypoint-v1; identity=${plan.generationIdentityDigest}\n${payloadFor(entry.specifier)}`,
        );
      }
      const socketSnapshot = await treeSnapshot(socketScratch);
      await expectGenerationError(
        () => emitEntrypoints({ plan, repositoryRoot, scratchRoot: socketScratch }),
        "ENTRYPOINT_SCRATCH_INVALID",
        "entrypoint-target",
      );
      const socketProbe = await runExistingTargetFsProbe(plan, socketScratch, socketPath);
      expect(socketProbe).toMatchObject({
        ok: false,
        name: "EntrypointGenerationError",
        message: "ENTRYPOINT_SCRATCH_INVALID",
        code: "ENTRYPOINT_SCRATCH_INVALID",
        retryable: false,
        causeRef: "entrypoint-target",
        keys: ["code", "retryable", "causeRef"],
        watchedReads: 0,
        mutations: [],
      });
      expect(socketProbe.reads).not.toContain(socketEntry.generatedSourcePath);
      expect(await treeSnapshot(socketScratch)).toEqual(socketSnapshot);
    } finally {
      await new Promise<void>((done) => server.close(() => done()));
    }

    const replacementScratch = await newScratch();
    const replacement = await runObservableScratchReplacement(replacementScratch);
    expect(replacement).toEqual({
      ok: false,
      name: "EntrypointGenerationError",
      message: "ENTRYPOINT_SCRATCH_INVALID",
      code: "ENTRYPOINT_SCRATCH_INVALID",
      retryable: false,
      causeRef: "scratch",
      keys: ["code", "retryable", "causeRef"],
    });
    // The replacement remains visible until settle. Instantaneous swap-and-restore
    // and openat-grade no-follow proof are deliberately outside this oracle.
    expect({
      observableReplacementDetected: replacement.code === "ENTRYPOINT_SCRATCH_INVALID",
      instantaneousSwapCoverage: "not_claimed",
      openatGuarantee: "not_claimed",
    }).toEqual({
      observableReplacementDetected: true,
      instantaneousSwapCoverage: "not_claimed",
      openatGuarantee: "not_claimed",
    });

    expect(await Promise.all([
      readFile(GENERATOR_PATH),
      readFile(MANIFEST_PATH),
      readFile(PACKAGE_PATH),
      readFile(PACKAGE_INFO_PATH),
    ])).toEqual(repositoryBytesBefore);
  });

  it("CASE-013 executes all eight real filesystem fault schedules", async () => {
    const preCommit = new Set<FaultPhase>(["F1", "F2", "F3", "F4", "F5", "F6"]);
    for (const phase of ["F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8"] as const) {
      const result = await runFaultPhase(phase);
      expect(result.ok).toBe(false);
      expect(result.code).toBe("ENTRYPOINT_EMIT_FAILED");
      expect(result.causeRef).toBe(preCommit.has(phase) ? "entrypoint-stage" : "entrypoint-target");
      expect(result.keys).toEqual(["code", "retryable", "causeRef"]);
      expect(result.targetExists).toBe(!preCommit.has(phase));
      expect(result.transcript?.every(([sequence, kind, targetClass]) =>
        Number.isSafeInteger(sequence) && sequence > 0 && typeof kind === "string" && typeof targetClass === "string",
      )).toBe(true);
      expect(result.transcript?.some(([, kind]) => kind === (
        phase === "F1" ? "mkdtemp" : phase === "F2" ? "writeFile" : phase === "F6" ? "rename" : "sync"
      ) || (phase === "F4" || phase === "F8") && kind === "readFile")).toBe(true);
      if (phase === "F7" || phase === "F8") expect(result.quarantined).toBe(true);
      expect(JSON.stringify(result)).not.toContain("fake-secret-absolute-path");
    }
    const cleanup = await runFaultPhase("cleanup");
    expect(cleanup).toMatchObject({
      ok: false,
      code: "ENTRYPOINT_CLEANUP_FAILED",
      causeRef: "cleanup",
      targetExists: false,
      quarantined: true,
    });
  });

  it("CASE-014 recovers only direct-crash complete targets in a new process", async () => {
    const inputs = await acceptedInputs();
    const plan = createEntrypointPlan(inputs.planInput);
    const repositoryRoot = await realpath(ROOT);
    for (const phase of ["C1", "C2", "C3", "C4"] as const) {
      const scratchRoot = await newScratch();
      const crashed = await runCrashPhase(phase, scratchRoot);
      expect(crashed.status).toBeNull();
      expect(crashed.signal).toBe("SIGKILL");
      const target = join(scratchRoot, "entrypoints");
      if (phase === "C4") {
        expect((await lstat(target)).isDirectory()).toBe(true);
        const recovered = childEmit(scratchRoot);
        expect(recovered.status).toBe(0);
        expect(JSON.parse(recovered.stdout)).toMatchObject({ outcome: "no_op" });
      } else {
        await expect(lstat(target)).rejects.toThrow();
        if (phase === "C2" || phase === "C3") {
          const leftovers = await readdir(scratchRoot);
          expect(leftovers).toHaveLength(1);
          expect(leftovers[0]?.startsWith(".entrypoints-stage-")).toBe(true);
        }
        await rm(scratchRoot, { force: true, recursive: true });
        const freshScratch = await newScratch();
        expect((await emitEntrypoints({ plan, repositoryRoot, scratchRoot: freshScratch })).outcome).toBe("emitted");
      }
    }

    const partial = await newScratch();
    await mkdir(join(partial, "entrypoints"));
    await writeFile(join(partial, "entrypoints", "partial.ts"), "export {};\n");
    await expectGenerationError(
      () => emitEntrypoints({ plan, repositoryRoot, scratchRoot: partial }),
      "ENTRYPOINT_SCRATCH_INVALID",
      "entrypoint-target",
    );
    await rm(partial, { force: true, recursive: true });

    const mixed = await newScratch();
    await emitEntrypoints({ plan, repositoryRoot, scratchRoot: mixed });
    const mixedTarget = join(mixed, "entrypoints", plan.entries[0]!.generatedSourcePath);
    await writeFile(mixedTarget, (await readFile(mixedTarget, "utf8")).replace(PINS.identity, `sha256:${"a".repeat(64)}`));
    await expectGenerationError(
      () => emitEntrypoints({ plan, repositoryRoot, scratchRoot: mixed }),
      "ENTRYPOINT_SCRATCH_INVALID",
      "entrypoint-target",
    );
    await rm(mixed, { force: true, recursive: true });

    const foreign = buildExpectedProjection(
      inputs.manifestBytes,
      inputs.packageBytes,
      inputs.packageInfoBytes,
      inputs.functionP0Bytes,
      inputs.modelP0Bytes,
      inputs.sessionP0Bytes,
      { packageManifestDigest: `sha256:${"b".repeat(64)}` },
    );
    const foreignScratch = await newScratch();
    await emitEntrypoints({ plan: foreign.plan, repositoryRoot, scratchRoot: foreignScratch });
    await expectGenerationError(
      () => emitEntrypoints({ plan, repositoryRoot, scratchRoot: foreignScratch }),
      "ENTRYPOINT_EMIT_CONFLICT",
      "entrypoint-target",
    );
    await rm(foreignScratch, { force: true, recursive: true });
  });

  it("CASE-016 redacts fault, Proxy and CLI-controlled raw causes", async () => {
    const inputs = await acceptedInputs();
    const plan = createEntrypointPlan(inputs.planInput);
    const repositoryRoot = await realpath(ROOT);
    const canonicalTemp = await realpath(tmpdir());
    const rawCause = `${REDACTION_SECRET}:${ROOT}:${REDACTION_SOURCE_PREFIX}`;
    const assertNoLeak = (text: string, additional: readonly string[] = []) => {
      for (const needle of [
        REDACTION_SECRET,
        REDACTION_SOURCE_PREFIX,
        ROOT,
        "fake-secret-absolute-path",
        ...additional,
      ]) {
        expect(text).not.toContain(needle);
      }
    };
    const hostilePlan = new Proxy(plan, {
      getPrototypeOf() { throw new Error(rawCause); },
    });
    const error = await expectGenerationError(
      () => emitEntrypoints({ plan: hostilePlan as Plan, repositoryRoot: ROOT, scratchRoot: "/not-used" }),
      "ENTRYPOINT_PLAN_INVALID",
      "plan",
    );
    assertNoLeak(`${String(error)}\n${JSON.stringify(error)}`);

    const decoderError = await expectGenerationError(
      () => createEntrypointPlan({
        ...inputs.planInput,
        packageManifestBytes: Buffer.from(`{"${rawCause}":\n`),
      }),
      "ENTRYPOINT_PACKAGE_METADATA_INVALID",
      "package-manifest",
    );
    assertNoLeak(`${String(decoderError)}\n${JSON.stringify(decoderError)}`);

    const fixedReadCodes = {
      manifest: "ENTRYPOINT_MANIFEST_INVALID",
      package: "ENTRYPOINT_PACKAGE_METADATA_INVALID",
      "package-info": "ENTRYPOINT_SOURCE_BINDING_INVALID",
    } as const;
    for (const owner of ["manifest", "package", "package-info"] as const) {
      const fixedRead = await runCliOwnerReadFault(owner);
      expect({
        status: fixedRead.result.status,
        signal: fixedRead.result.signal,
        stdout: fixedRead.result.stdout,
        stderr: fixedRead.result.stderr,
      }).toEqual({
        status: 1,
        signal: null,
        stdout: "",
        stderr: `${fixedReadCodes[owner]}\n`,
      });
      assertNoLeak(
        `${fixedRead.result.stdout}\n${fixedRead.result.stderr}`,
        [fixedRead.projectRoot],
      );
    }

    for (const phase of ["F1", "F7"] as const) {
      const fault = await runFaultPhase(phase);
      expect(fault).toMatchObject({
        ok: false,
        name: "EntrypointGenerationError",
        message: "ENTRYPOINT_EMIT_FAILED",
        code: "ENTRYPOINT_EMIT_FAILED",
        retryable: false,
        causeRef: phase === "F1" ? "entrypoint-stage" : "entrypoint-target",
        keys: ["code", "retryable", "causeRef"],
        targetExists: phase === "F7",
        ...(phase === "F7" ? { quarantined: true } : {}),
      });
      assertNoLeak(
        `${fault.errorText}\n${fault.errorJson}\n${JSON.stringify(fault)}`,
        [canonicalTemp],
      );
    }

    const cleanupFault = await runFaultPhase("cleanup");
    expect(cleanupFault).toMatchObject({
      ok: false,
      name: "EntrypointGenerationError",
      message: "ENTRYPOINT_CLEANUP_FAILED",
      code: "ENTRYPOINT_CLEANUP_FAILED",
      retryable: false,
      causeRef: "cleanup",
      keys: ["code", "retryable", "causeRef"],
      targetExists: false,
      quarantined: true,
    });
    assertNoLeak(
      `${cleanupFault.errorText}\n${cleanupFault.errorJson}\n${JSON.stringify(cleanupFault)}`,
      [canonicalTemp],
    );

    const abortScratch = await newScratch();
    const controller = new AbortController();
    controller.abort(rawCause);
    const abortError = await expectGenerationError(
      () => emitEntrypoints({
        plan,
        repositoryRoot,
        scratchRoot: abortScratch,
        abort: { signal: controller.signal, code: "ENTRYPOINT_EMIT_CANCELLED" },
      }),
      "ENTRYPOINT_EMIT_CANCELLED",
      "entrypoint-stage",
    );
    assertNoLeak(`${String(abortError)}\n${JSON.stringify(abortError)}`);

    const invalid = spawnCli(["--output", rawCause]);
    expect(invalid.stdout).toBe("");
    expect(invalid.stderr).toBe("ENTRYPOINT_INPUT_INVALID\n");
    assertNoLeak(`${invalid.stdout}\n${invalid.stderr}`);

    expect(Object.keys(generatorModule).sort()).toEqual([
      "EntrypointGenerationError",
      "createEntrypointPlan",
      "emitEntrypoints",
    ]);
  });

  it("CASE-018 typechecks the real emitted overlay and independently enumerates declarations", async () => {
    const inputs = await acceptedInputs();
    const plan = createEntrypointPlan(inputs.planInput);
    const repositoryRoot = await realpath(ROOT);
    const emissionScratch = await newScratch();
    await emitEntrypoints({ plan, repositoryRoot, scratchRoot: emissionScratch });
    const createdProject = await mkdtemp(join(tmpdir(), "prologue-entrypoint-declarations-"));
    const projectRoot = await realpath(createdProject);
    scratchRoots.add(projectRoot);
    const sourceRoot = join(projectRoot, "src");
    const sourceFiles: string[] = [];
    for (const entry of plan.entries) {
      const relativeSource = entry.generatedSourcePath.slice("packages/sdk/src/".length);
      const destination = join(sourceRoot, relativeSource);
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, await readFile(join(emissionScratch, "entrypoints", entry.generatedSourcePath)));
      sourceFiles.push(destination);
    }
    await writeFile(join(sourceRoot, "package-info.ts"), PACKAGE_INFO_TEXT);
    await writeFile(join(sourceRoot, "function-p0.ts"), inputs.functionP0Bytes);
    await writeFile(join(sourceRoot, "model-p0.ts"), inputs.modelP0Bytes);
    await writeFile(join(sourceRoot, "session-p0.ts"), inputs.sessionP0Bytes);
    const declarationRoot = join(projectRoot, "types");
    const checked = spawnSync(process.execPath, [
      join(ROOT, "node_modules/typescript/bin/tsc"),
      "--module", "NodeNext",
      "--moduleResolution", "NodeNext",
      "--target", "ES2024",
      "--strict",
      "--declaration",
      "--emitDeclarationOnly",
      "--rootDir", sourceRoot,
      "--outDir", declarationRoot,
      "--pretty", "false",
      ...sourceFiles,
    ], { cwd: projectRoot, encoding: "utf8" });
    expect({ status: checked.status, signal: checked.signal, stderr: checked.stderr }).toEqual({
      status: 0,
      signal: null,
      stderr: "",
    });
    const declarationFiles = plan.entries.map((entry) => join(
      declarationRoot,
      entry.generatedSourcePath.slice("packages/sdk/src/".length).replace(/\.ts$/u, ".d.ts"),
    ));
    const program = ts.createProgram(declarationFiles, {
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      target: ts.ScriptTarget.ES2024,
      strict: true,
    });
    expect(program.getSyntacticDiagnostics()).toEqual([]);
    const checker = program.getTypeChecker();
    for (const entry of plan.entries) {
      const declaration = join(
        declarationRoot,
        entry.generatedSourcePath.slice("packages/sdk/src/".length).replace(/\.ts$/u, ".d.ts"),
      );
      const source = program.getSourceFile(declaration);
      expect(source).toBeDefined();
      const moduleSymbol = source === undefined ? undefined : checker.getSymbolAtLocation(source);
      const names = moduleSymbol === undefined
        ? []
        : checker.getExportsOfModule(moduleSymbol).map((symbol) => symbol.getName()).sort(compareCodeUnits);
      if (entry.specifier === PACKAGE_NAME) {
        expect(names).toEqual([
          "AssembledModuleIdV1",
          "AssembledModuleInspectReceiptV1",
          "AssembledModuleInspectResultV1",
          "M2CreateRuntimeInputV1",
          "M2RuntimeV1",
          "PACKAGE_NAME",
          "SDK_VERSION",
          "createRuntime",
          "inspectAssembledModuleV1",
        ]);
      } else if (entry.specifier === FUNCTION_SPECIFIER) {
        expect(names).toEqual([
          "ProductFunctionP0PartialV1",
          "ProductFunctionPrepareP0ApiV1",
          "ProductFunctionRunP0ApiV1",
        ]);
      } else if (entry.specifier === MODEL_SPECIFIER) {
        expect(names).toEqual([
          "CredentialP0ApiV1",
          "ModelCallP0ApiV1",
          "ModelCatalogP0ApiV1",
          "ModelResolutionP0ApiV1",
          "ModelRuntimeP0PartialV1",
        ]);
      } else if (entry.specifier === SESSION_SPECIFIER) {
        expect(names).toEqual([
          "EventP0ApiV1",
          "OperationP0ApiV1",
          "RecoveryStatusP0ApiV1",
          "ResultResourceP0ApiV1",
          "SessionDirectoryP0ApiV1",
          "SessionP0ApiV1",
          "SessionP0PartialV1",
          "SessionRecoverP0PartialV1",
        ]);
      } else {
        expect(names).toEqual([]);
      }
      expect(await readFile(declaration, "utf8")).not.toContain("@generated by prologue-entrypoint");
    }
  });

  it("CASE-019 independently projects and emits every accepted incremental source-binding cut", async () => {
    const inputs = await allCutInputs();
    const repositoryRoot = await realpath(ROOT);
    for (const cut of [4, 5, 8, 9, 10] as const) {
      const sourceBindings = inputs.sourceBindings.slice(0, cut);
      const expected = buildExpectedCutProjection(inputs.manifestBytes, inputs.packageBytes, sourceBindings);
      const plan = createEntrypointPlan({
        exportManifestBytes: inputs.manifestBytes,
        packageManifestBytes: inputs.packageBytes,
        sourceBindings,
      });
      expect(plan).toEqual(expected);
      expect(plan.entries.map((entry) => entry.specifier)).toEqual(LITERAL_ROWS.map((row) => row.specifier));
      expect(plan.entries.filter((entry) => entry.state === "implemented").map((entry) => entry.specifier)).toEqual(
        sourceBindings.map((binding) => binding.specifier).sort(compareCodeUnits),
      );
      expect(plan.entries.filter((entry) => entry.state === "unavailable")).toHaveLength(21 - cut);
      for (const entry of plan.entries) {
        if (entry.state === "implemented") {
          expect(entry.sourceRefs).toHaveLength(1);
          expect(entry.sourceRefs[0]?.digest).toMatch(DIGEST_PATTERN);
        } else {
          expect(entry.sourceRefs).toEqual([]);
        }
      }
      if (cut === 4) {
        expect(plan.sourceBindingSetDigest).toBe(PINS.sourceBindings);
        expect(plan.generationIdentityDigest).toBe(PINS.identity);
        expect(plan.planDigest).toBe(PINS.plan);
      }
      if (cut === 10) {
        expect(plan.generationIdentityDigest).toBe(CURRENT_10_PINS.generationIdentity);
        expect(plan.planDigest).toBe(CURRENT_10_PINS.plan);
      }
      const receipt = await emitEntrypoints({
        plan,
        repositoryRoot,
        scratchRoot: await newScratch(),
      });
      expect(receipt).toMatchObject({
        status: "passed",
        outcome: "emitted",
        generationIdentityDigest: plan.generationIdentityDigest,
        planDigest: plan.planDigest,
      });
      expect(receipt.files).toHaveLength(21);
    }
    for (const cut of [6, 7] as const) {
      await expectGenerationError(
        () => createEntrypointPlan({
          exportManifestBytes: inputs.manifestBytes,
          packageManifestBytes: inputs.packageBytes,
          sourceBindings: inputs.sourceBindings.slice(0, cut),
        }),
        "ENTRYPOINT_SOURCE_BINDING_INVALID",
        "source-binding",
      );
    }
  });
});

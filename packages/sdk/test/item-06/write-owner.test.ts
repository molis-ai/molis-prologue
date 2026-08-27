import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import {
  evaluateWriteOwnerCases,
  parseRfProductionOwnership,
  parseWriteOwnerGraph,
  scanMutationAuthority,
  scanProductionWriters,
} from "../../../../scripts/check-write-owners.mjs";

type FixtureFile = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-06-006";
  readonly graph: unknown;
  readonly cases: readonly Readonly<{ id: string }>[];
}>;

const CASE_IDS = [
  "CAS-01-owner-ok",
  "CAS-02-type-only",
  "CAS-03-delegate-ok",
  "NEG-01-compat-bypass",
  "NEG-02-tool-execute-bypass",
  "NEG-03-migration-bypass",
] as const;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const SRC = resolve(ROOT, "packages/sdk/src");
const ARCHITECTURE_PATH = resolve(ROOT, "docs/product/architecture.md");
const GRAPH_PATH = "packages/sdk/test/fixtures/item-06/write-owner-violations-v1.json";

const fixture = JSON.parse(readFileSync(resolve(ROOT, GRAPH_PATH), "utf8")) as FixtureFile;

const projection = parseRfProductionOwnership(readFileSync(ARCHITECTURE_PATH, "utf8"));

function scanMutation(): ReturnType<typeof scanMutationAuthority> {
  return scanMutationAuthority({
    scanRoot: SRC,
    projection,
    tsconfigPath: resolve(ROOT, "tsconfig.typecheck.json"),
  });
}

function withMutationSource(
  parent: string,
  prefix: string,
  source: string,
  run: () => void,
): void {
  const directory = mkdtempSync(join(parent, prefix));
  try {
    writeFileSync(join(directory, "mutant.ts"), source.endsWith("\n") ? source : `${source}\n`, "utf8");
    run();
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function withExternalPortMutationSource(
  parent: string,
  prefix: string,
  source: (importPath: string) => string,
  run: () => void,
): void {
  const externalDirectory = mkdtempSync(join(resolve(ROOT, "packages/sdk/test/item-06"), ".rf-external-port-"));
  const productionDirectory = mkdtempSync(join(parent, prefix));
  try {
    const externalFile = join(externalDirectory, "external-port.ts");
    writeFileSync(externalFile, [
      "export interface ExternalPort { commit(input: unknown): Promise<unknown>; }",
      "export interface ExternalClockPort { now(): number; }",
    ].join("\n"), "utf8");
    let importPath = relative(productionDirectory, externalFile).replaceAll("\\", "/").replace(/\.ts$/u, ".js");
    if (!importPath.startsWith(".")) importPath = `./${importPath}`;
    const body = source(importPath);
    writeFileSync(join(productionDirectory, "mutant.ts"), body.endsWith("\n") ? body : `${body}\n`, "utf8");
    run();
  } finally {
    rmSync(productionDirectory, { recursive: true, force: true });
    rmSync(externalDirectory, { recursive: true, force: true });
  }
}

describe("FX-ITEM-06-006 write-owner graph", () => {
  test("fixture header and closed 6-row order", () => {
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "graph", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-06-006");
    expect(fixture.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  test("fixture cases match the declared graph", () => {
    const results = evaluateWriteOwnerCases(fixture);
    expect(results.map((row) => row.id)).toEqual([...CASE_IDS]);
    for (const row of results) {
      expect(row.ok, row.id).toBe(true);
    }
  });

  test("current tree has no undeclared write-factory value imports", () => {
    const parsed = parseWriteOwnerGraph(fixture);
    const bypasses = scanProductionWriters(resolve(ROOT, "packages/sdk/src"), parsed.allowlist);
    expect(bypasses).toEqual([]);
  });
});

describe("WO-ITEM-06-009 source", () => {
  test("script does not rewrite imports or require the 008 matrix", () => {
    const source = readFileSync(resolve(ROOT, "scripts/check-write-owners.mjs"), "utf8");
    expect(source).toContain("WRITE_OWNER_BYPASS");
    expect(source).not.toContain("writeFile");
    expect(source).not.toContain("admin-domain-matrix.v1.json");
    expect(source).not.toContain("app-data@1");
  });
});

describe("WO-ITEM-01-028 source-derived mutation authority", () => {
  test("current writer, adapter implementation, and delegation edges are exact and repeatable", () => {
    const first = scanMutation();
    const second = scanMutation();
    const snapshot = (result: typeof first) => Object.freeze({
      sourceCount: result.sourceCount,
      candidateCount: result.candidateCount,
      edgeCount: result.edgeCount,
      findings: result.findings,
      assignments: result.assignments.map((edge) => `${edge.family}:${edge.key}`),
    });
    expect(first.findings).toEqual([]);
    expect(snapshot(second)).toEqual(snapshot(first));
    expect(first.assignments).toEqual(expect.arrayContaining([
      expect.objectContaining({
        family: "schema-migration",
        sourceRef: "packages/sdk/src/composition/create-runtime.ts",
        mode: "delegate",
      }),
      expect.objectContaining({
        family: "atomic-store-primitive",
        sourceRef: "packages/sdk/src/storage/atomic-store.ts",
        mode: "implementation",
      }),
      expect.objectContaining({
        family: "journal-store-primitive",
        sourceRef: "packages/sdk/src/storage/journal-store.ts",
        mode: "implementation",
      }),
      expect.objectContaining({
        family: "resource-content-authority-primitive",
        sourceRef: "packages/sdk/src/storage/resource-content-authority.ts",
        mode: "implementation",
      }),
      expect.objectContaining({
        family: "resource-reference-txn-primitive",
        sourceRef: "packages/sdk/src/storage/resource-reference-txn.ts",
        mode: "implementation",
      }),
      expect.objectContaining({
        family: "session-state-event-resource",
        sourceRef: "packages/sdk/src/host/tauri/item04-result-resource.ts",
        mode: "implementation",
      }),
      expect.objectContaining({
        family: "session-state-event-resource",
        sourceRef: "packages/sdk/src/composition/item04-result-resource-application.ts",
        mode: "delegate",
      }),
      expect.objectContaining({
        family: "session-host-bridge",
        sourceRef: "packages/sdk/src/host/tauri/item04-session.ts",
        mode: "implementation",
      }),
      expect.objectContaining({
        family: "model-usage-secret",
        sinkSymbol: expect.stringContaining("RawModelCatalogAdminPort.create"),
        mode: "call",
      }),
      expect.objectContaining({
        family: "model-usage-secret",
        sinkSymbol: expect.stringContaining("RawModelCatalogAdminPort.create"),
        mode: "implementation",
      }),
      expect.objectContaining({
        family: "model-usage-secret",
        sinkSymbol: expect.stringContaining("RawModelCatalogAdminPort.delete"),
        mode: "implementation",
      }),
      expect.objectContaining({
        family: "model-usage-secret",
        sinkSymbol: expect.stringContaining("RawModelCatalogAdminPort.update"),
        mode: "implementation",
      }),
      expect.objectContaining({
        family: "model-usage-secret",
        sinkSymbol: expect.stringContaining("credential-admin.ts#AdminPort.create"),
        mode: "call",
      }),
    ]));
  }, 30_000);

  test("orphan direct calls, shadow writers, whole-port delegation, and authorized-path shadows fail", () => {
    withMutationSource(SRC, ".rf-mutant-direct-", [
      "import type { AtomicStorePort, StoreCommitReceipt } from '../kernel/store.js';",
      "export function callAtomic(port: AtomicStorePort): Promise<StoreCommitReceipt> {",
      "  return port.commit({} as never);",
      "}",
      "export function captureAtomic(port: AtomicStorePort): AtomicStorePort['commit'] {",
      "  let captured: AtomicStorePort['commit'];",
      "  captured = port.commit;",
      "  return captured;",
      "}",
    ].join("\n"), () => {
      const findings = scanMutation().findings;
      expect(findings.some((finding) => finding.includes("AtomicStorePort.commit#call"))).toBe(true);
      expect(findings.some((finding) => finding.includes("AtomicStorePort.commit#capture"))).toBe(true);
    });

    withMutationSource(SRC, ".rf-mutant-shadow-", [
      "export interface ForeignRepository { commit(input: unknown): Promise<unknown>; }",
      "export function createForeignRepository(): ForeignRepository {",
      "  return { async commit(input: unknown): Promise<unknown> { return input; } };",
      "}",
    ].join("\n"), () => {
      expect(() => scanMutation()).toThrow(/RF_GATE_MUTATION_OWNER_INVALID/u);
    });

    withMutationSource(SRC, ".rf-mutant-delegate-", [
      "import type { AtomicStorePort } from '../kernel/store.js';",
      "export function exposeAtomic(port: AtomicStorePort): AtomicStorePort { return port; }",
    ].join("\n"), () => {
      expect(scanMutation().findings.some((finding) =>
        finding.includes("AtomicStorePort.commit#delegate"))).toBe(true);
    });

    withMutationSource(resolve(SRC, "session/adapters"), "rf-shadow-atomic-", [
      "import type { AtomicStorePort } from '../../../kernel/store.js';",
      "export class ShadowAtomic implements AtomicStorePort {",
      "  async get(): Promise<null> { return null; }",
      "  async list(): Promise<never> { throw new Error('unused'); }",
      "  async commit(): Promise<never> { throw new Error('class-shadow'); }",
      "}",
      "export const shadowCommit: AtomicStorePort['commit'] = async (): Promise<never> => {",
      "  throw new Error('standalone-shadow');",
      "};",
      "export function createShadowAtomic(): AtomicStorePort {",
      "  return {",
      "    async get(): Promise<null> { return null; },",
      "    async list(): Promise<never> { throw new Error('unused'); },",
      "    async commit(): Promise<never> { throw new Error('shadow'); },",
      "  };",
      "}",
    ].join("\n"), () => {
      const findings = scanMutation().findings;
      expect(findings.some((finding) =>
        finding.includes("#ShadowAtomic#") && finding.includes("AtomicStorePort.commit#implementation"))).toBe(true);
      expect(findings.some((finding) =>
        finding.includes("#shadowCommit#") && finding.includes("AtomicStorePort.commit#implementation"))).toBe(true);
      expect(findings.some((finding) =>
        finding.includes("#createShadowAtomic#") && finding.includes("AtomicStorePort.commit#implementation"))).toBe(true);
    });

    withMutationSource(SRC, ".rf-mutant-computed-", [
      "import type { AtomicStorePort } from '../kernel/store.js';",
      "export function computedAtomic(port: AtomicStorePort, key: keyof AtomicStorePort): unknown {",
      "  return port[key];",
      "}",
    ].join("\n"), () => {
      expect(() => scanMutation()).toThrow(/candidate-computed-property/u);
    });

    withMutationSource(SRC, ".rf-mutant-unresolved-", [
      "import type { MissingPort } from './missing-port.js';",
      "export function unresolvedMutation(port: MissingPort): unknown { return port.commit({}); }",
    ].join("\n"), () => {
      expect(() => scanMutation()).toThrow(/candidate-call-unresolved/u);
    });

    withMutationSource(SRC, ".rf-mutant-ambiguous-", [
      "import type { AtomicStorePort } from '../kernel/store.js';",
      "import type { OperationMutationGuard } from '../session/core/ports/operation-repository.js';",
      "export function ambiguousMutation(port: AtomicStorePort & OperationMutationGuard): unknown {",
      "  return port.commit({} as never);",
      "}",
    ].join("\n"), () => {
      expect(() => scanMutation()).toThrow(/candidate-ambiguous/u);
    });

    withMutationSource(resolve(SRC, "storage"), "rf-escape-atomic-", [
      "import type { AtomicStorePort } from '../../kernel/store.js';",
      "function wrap<T>(value: T): T { return value; }",
      "export const escapeAtomic = (port: AtomicStorePort): AtomicStorePort => wrap(port);",
    ].join("\n"), () => {
      expect(scanMutation().findings.some((finding) =>
        finding.includes("AtomicStorePort.commit#delegate"))).toBe(true);
    });
  }, 75_000);

  test("production enumeration does not skip repository-tool directory names", () => {
    const directoryNames = [".generated", "coverage", "dist", "node_modules", "target"] as const;
    const ownerNames = [
      "GeneratedHiddenRepository",
      "CoverageHiddenRepository",
      "DistHiddenRepository",
      "NodeModulesHiddenRepository",
      "TargetHiddenRepository",
    ] as const;
    const createdDirectories: string[] = [];
    const files: string[] = [];
    try {
      for (const [index, directoryName] of directoryNames.entries()) {
        const directory = resolve(SRC, "model/core", directoryName);
        if (!existsSync(directory)) {
          mkdirSync(directory, { recursive: true });
          createdDirectories.push(directory);
        }
        const file = join(directory, `rf-shadow-${index}.ts`);
        files.push(file);
        writeFileSync(file, [
          `export interface ${ownerNames[index]} { commit(input: unknown): Promise<unknown>; }`,
          `export function createHiddenRepository${index}(): ${ownerNames[index]} {`,
          "  return { async commit(input: unknown): Promise<unknown> { return input; } };",
          "}",
        ].join("\n"), "utf8");
      }

      const findings = scanMutation().findings;
      for (const [index, directoryName] of directoryNames.entries()) {
        expect(findings.some((finding) =>
          finding.includes(`packages/sdk/src/model/core/${directoryName}/rf-shadow-${index}.ts`)
          && finding.includes(`${ownerNames[index]}.commit`))).toBe(true);
      }
    } finally {
      for (const file of files) rmSync(file, { force: true });
      for (const directory of createdDirectories.reverse()) rmdirSync(directory);
    }
  }, 30_000);

  test("unknown-root testing directories remain production mutation sources", () => {
    const unknownRoot = mkdtempSync(join(SRC, ".rf-unknown-root-"));
    const testingDirectory = join(unknownRoot, "testing");
    const file = join(testingDirectory, "shadow.ts");
    try {
      mkdirSync(testingDirectory, { recursive: true });
      writeFileSync(file, [
        "export interface RogueTestingRepository { commit(input: unknown): Promise<unknown>; }",
        "export function createRogueTestingRepository(): RogueTestingRepository {",
        "  return { async commit(input: unknown): Promise<unknown> { return input; } };",
        "}",
      ].join("\n"), "utf8");
      const sourceRef = `packages/sdk/src/${relative(SRC, file).replaceAll("\\", "/")}`;
      expect(() => scanMutation()).toThrow(new RegExp(
        `RF_GATE_MUTATION_OWNER_INVALID: sink-owner:${sourceRef}#RogueTestingRepository\\.commit`,
        "u",
      ));
    } finally {
      rmSync(unknownRoot, { recursive: true, force: true });
    }
  }, 30_000);

  test("wrapped declarations, structural classes, and every unresolved escape path fail closed", () => {
    withMutationSource(resolve(SRC, "session/adapters"), "rf-mutant-wrapped-", [
      "type ForeignRepository = Readonly<{ commit(input: unknown): Promise<unknown> }> ;",
      "type ForeignQueue = Readonly<{ append(input: unknown): Promise<unknown> }> & Readonly<{ tag: string }> ;",
      "export const repository: ForeignRepository = { async commit(input) { return input; } };",
      "export const queue: ForeignQueue = { tag: 'foreign', async append(input) { return input; } };",
    ].join("\n"), () => {
      const findings = scanMutation().findings;
      expect(findings.some((finding) => finding.includes("ForeignRepository.commit"))).toBe(true);
      expect(findings.some((finding) => finding.includes("ForeignQueue.append"))).toBe(true);
    });

    withMutationSource(resolve(SRC, "session/adapters"), "rf-structural-atomic-", [
      "import type { AtomicStorePort } from '../../../kernel/store.js';",
      "class StructuralAtomic {",
      "  async get(): Promise<null> { return null; }",
      "  async list(): Promise<never> { throw new Error('unused'); }",
      "  async commit(): Promise<never> { throw new Error('structural-shadow'); }",
      "}",
      "export function createStructuralAtomic(): AtomicStorePort { return new StructuralAtomic(); }",
    ].join("\n"), () => {
      expect(scanMutation().findings.some((finding) =>
        finding.includes("#StructuralAtomic#") && finding.includes("AtomicStorePort.commit#implementation"))).toBe(true);
    });

    withMutationSource(SRC, ".rf-mutant-unresolved-capture-", [
      "import type { MissingPort } from './missing-port.js';",
      "export function unresolvedCapture(port: MissingPort): unknown { const captured = port.commit; return captured; }",
    ].join("\n"), () => {
      expect(() => scanMutation()).toThrow(/candidate-capture-unresolved/u);
    });

    withMutationSource(SRC, ".rf-mutant-unresolved-export-", [
      "import type { MissingPort } from './missing-port.js';",
      "export function unresolvedExport(port: MissingPort): MissingPort { return port; }",
    ].join("\n"), () => {
      expect(() => scanMutation()).toThrow(/candidate-delegate-unresolved/u);
    });

    withMutationSource(resolve(SRC, "session/adapters"), "rf-nested-shadow-", [
      "export function nestedFactory(): unknown {",
      "  type NestedRepository = Readonly<{ commit(input: unknown): Promise<unknown> }> ;",
      "  class NestedImplementation { async commit(input: unknown): Promise<unknown> { return input; } }",
      "  const nested: NestedRepository = new NestedImplementation();",
      "  return nested;",
      "}",
    ].join("\n"), () => {
      expect(scanMutation().findings.some((finding) => finding.includes("NestedRepository.commit"))).toBe(true);
    });

    withMutationSource(resolve(SRC, "session/adapters"), "rf-unused-multi-anchor-", [
      "import type { AtomicStorePort } from '../../../kernel/store.js';",
      "import type { OperationMutationGuard } from '../../core/ports/operation-repository.js';",
      "type AmbiguousRepository = Readonly<{",
      "  commit: AtomicStorePort['commit'] & OperationMutationGuard['commit'];",
      "}>;",
      "export type UnusedAmbiguousRepository = AmbiguousRepository;",
    ].join("\n"), () => {
      expect(() => scanMutation()).toThrow(/candidate-anchor-ambiguous/u);
    });

    withMutationSource(SRC, ".rf-mutant-unresolved-implementation-", [
      "import type { MissingPort } from './missing-port.js';",
      "export const unresolvedImplementation: MissingPort['commit'] = async (input: unknown) => input;",
    ].join("\n"), () => {
      expect(() => scanMutation()).toThrow(/candidate-implementation-unresolved/u);
    });

    withMutationSource(SRC, ".rf-mutant-unresolved-class-", [
      "import type { MissingPort } from './missing-port.js';",
      "export class UnresolvedClass implements MissingPort { async commit(input: unknown): Promise<unknown> { return input; } }",
    ].join("\n"), () => {
      expect(() => scanMutation()).toThrow(/candidate-implementation-unresolved/u);
    });

    withMutationSource(resolve(SRC, "composition"), "rf-unresolved-binding-", [
      "import type { MissingPort } from './missing-port.js';",
      "declare function bind(input: unknown): unknown;",
      "export const unresolvedBinding: MissingPort = bind({});",
    ].join("\n"), () => {
      expect(() => scanMutation()).toThrow(/candidate-delegate-unresolved/u);
    });
  }, 90_000);

  test("resolved external mutation ports still fail zero-candidate resolution in every mode", () => {
    withExternalPortMutationSource(SRC, ".rf-external-call-", (importPath) => [
      `import type { ExternalPort } from '${importPath}';`,
      "export function externalCall(port: ExternalPort): Promise<unknown> { return port.commit({}); }",
    ].join("\n"), () => {
      expect(() => scanMutation()).toThrow(/candidate-call-unresolved/u);
    });

    withExternalPortMutationSource(SRC, ".rf-external-delegate-", (importPath) => [
      `import type { ExternalPort } from '${importPath}';`,
      "export function externalDelegate(port: ExternalPort): ExternalPort { return port; }",
    ].join("\n"), () => {
      expect(() => scanMutation()).toThrow(/candidate-delegate-unresolved/u);
    });

    withExternalPortMutationSource(SRC, ".rf-external-implementation-", (importPath) => [
      `import type { ExternalPort } from '${importPath}';`,
      "export class ExternalImplementation implements ExternalPort {",
      "  async commit(input: unknown): Promise<unknown> { return input; }",
      "}",
    ].join("\n"), () => {
      expect(() => scanMutation()).toThrow(/candidate-implementation-unresolved/u);
    });

    withExternalPortMutationSource(SRC, ".rf-external-clock-", (importPath) => [
      `import type { ExternalClockPort } from '${importPath}';`,
      "export function externalClock(port: ExternalClockPort): number { return port.now(); }",
    ].join("\n"), () => {
      expect(scanMutation().findings).toEqual([]);
    });
  }, 50_000);

  test("delegation follows identity lineage and catches authorized-writer exported assignment", () => {
    withMutationSource(resolve(SRC, "storage"), "rf-pure-inspector-", [
      "import type { AtomicStorePort } from '../../kernel/store.js';",
      "function inspectWithoutEscaping(port: AtomicStorePort): boolean { return typeof port.commit === 'function'; }",
      "export const healthy = (port: AtomicStorePort): boolean => inspectWithoutEscaping(port);",
    ].join("\n"), () => {
      expect(scanMutation().findings).toEqual([]);
    });

    withMutationSource(resolve(SRC, "session/adapters"), "rf-export-assignment-", [
      "import type { SessionRepository } from '../../core/ports/session-repository.js';",
      "export let leaked: SessionRepository['commitSession'] | undefined;",
      "export function leakFromWriter(port: SessionRepository): void { leaked = port.commitSession; }",
    ].join("\n"), () => {
      const findings = scanMutation().findings;
      expect(findings.some((finding) => finding.includes("SessionRepository.commitSession#delegate"))).toBe(true);
      expect(findings.some((finding) => finding.includes("SessionRepository.commitSession#capture"))).toBe(false);
    });

    withMutationSource(resolve(SRC, "session/adapters"), "rf-export-list-", [
      "import type { SessionRepository } from '../../core/ports/session-repository.js';",
      "let leaked: SessionRepository['commitSession'] | undefined;",
      "function leakFromExportList(port: SessionRepository): void { leaked = port.commitSession; }",
      "function exposeFromExportList(port: SessionRepository): SessionRepository { return port; }",
      "export { leaked, leakFromExportList, exposeFromExportList };",
    ].join("\n"), () => {
      const findings = scanMutation().findings;
      expect(findings.some((finding) =>
        finding.includes("#leakFromExportList#") && finding.includes("SessionRepository.commitSession#delegate"))).toBe(true);
      expect(findings.some((finding) =>
        finding.includes("#exposeFromExportList#") && finding.includes("SessionRepository.commitSession#delegate"))).toBe(true);
    });
  }, 45_000);

  test("pure digest helpers remain outside semantic mutation discovery", () => {
    const baseline = scanMutation();
    withMutationSource(SRC, ".rf-mutant-digest-", [
      "import type { AtomicStorePort } from '../kernel/store.js';",
      "export function purgeGuardDigest(input: string): string { return input; }",
      "export function observeCommit(port: AtomicStorePort): boolean { return typeof port.commit === 'function'; }",
      "export const digestOnly = true;",
    ].join("\n"), () => {
      const result = scanMutation();
      expect(result.findings).toEqual([]);
      expect(result.candidateCount).toBe(baseline.candidateCount);
    });
  }, 20_000);
});

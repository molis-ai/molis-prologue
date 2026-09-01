import { execFileSync } from "node:child_process";
import { realpathSync, readFileSync } from "node:fs";
import {
  copyFile,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  canonicalizePrivateJavaScriptForTest,
  canonicalJson,
  deriveRcArtifacts,
  packFiles,
  parseSdkSourceTree,
  prepareCurrentCandidate,
  sha256,
} from "../../../../scripts/build-sdk-rc.mjs";
import {
  consumeCandidate,
  deriveCleanConsumerExecutionPlan,
} from "../../../../scripts/test-clean-consumer.mjs";

const ROOT = resolve(import.meta.dirname, "../../../../");
const SOURCE_ROOT = join(ROOT, "packages/sdk/src");
const PRIVATE_ROOT = join(SOURCE_ROOT, "composition/m2-runtime.ts");
const HOST_TAURI_ADAPTER_ROOT = join(SOURCE_ROOT, "host/tauri/adapter.ts");
const BUILDER_PATH = join(ROOT, "scripts/build-sdk-rc.mjs");
const PRIVATE_ROOT_PACKAGE_PATH = "package/dist/composition/m2-runtime.js";
const PRIVATE_DEEP_PACKAGE_PATH = "package/dist/agent/core/application/start-agent.js";
const temporaryRoots: string[] = [];

type Candidate = Awaited<ReturnType<typeof prepareCurrentCandidate>>;
let candidate: Candidate;

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function contained(root: string, target: string): boolean {
  const path = relative(root, target);
  return path !== "" && !path.startsWith("..") && !path.startsWith("/");
}

function privateGraphOracle() {
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2024,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    strict: true,
    noUncheckedIndexedAccess: true,
    exactOptionalPropertyTypes: true,
    useUnknownInCatchVariables: true,
    verbatimModuleSyntax: true,
    isolatedModules: true,
    types: [],
    lib: ["lib.es2024.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    skipLibCheck: false,
    noEmit: true,
  };
  const program = ts.createProgram({ rootNames: [PRIVATE_ROOT, HOST_TAURI_ADAPTER_ROOT], options });
  const libraryRoot = resolve(dirname(ts.getDefaultLibFilePath(options)));
  const tauriRoot = realpathSync(join(ROOT, "node_modules/@tauri-apps/api"));
  const sdkSources: string[] = [];
  const libraries: string[] = [];
  const external: string[] = [];
  for (const source of program.getSourceFiles()) {
    const path = resolve(source.fileName);
    if (contained(SOURCE_ROOT, path)) {
      sdkSources.push(relative(SOURCE_ROOT, path).replaceAll("\\", "/"));
    } else if (contained(libraryRoot, path)) {
      libraries.push(path);
    } else {
      external.push(path);
    }
  }
  sdkSources.sort(compareText);
  libraries.sort(compareText);
  external.sort(compareText);
  return {
    diagnostics: ts.getPreEmitDiagnostics(program),
    sdkSources,
    libraries,
    external,
    tauriCore: join(tauriRoot, "core.d.ts"),
  };
}

async function externalRoot(prefix: string): Promise<string> {
  const canonicalTemporary = await realpath(tmpdir());
  const root = await mkdtemp(join(canonicalTemporary, prefix));
  temporaryRoots.push(root);
  return root;
}

async function isolatedRepositoryBuilder(): Promise<{
  root: string;
  prepareCurrentCandidate: () => Promise<unknown>;
}> {
  const parent = await externalRoot("prologue-authority-repository-");
  const root = join(parent, "repo");
  execFileSync("git", ["clone", "--no-hardlinks", "--quiet", ROOT, root], {
    cwd: parent,
    stdio: "ignore",
  });
  await symlink(join(ROOT, "node_modules"), join(root, "node_modules"), "dir");
  await copyFile(BUILDER_PATH, join(root, "scripts/build-sdk-rc.mjs"));
  const moduleUrl = `${pathToFileURL(join(root, "scripts/build-sdk-rc.mjs")).href}?authority=${process.pid}`;
  const builder = await import(moduleUrl) as { prepareCurrentCandidate?: () => Promise<unknown> };
  if (typeof builder.prepareCurrentCandidate !== "function") throw new Error("TEST_ISOLATED_BUILDER_UNAVAILABLE");
  return {
    root,
    prepareCurrentCandidate: async () => {
      const previous = process.cwd();
      process.chdir(root);
      try {
        return await builder.prepareCurrentCandidate!();
      } finally {
        process.chdir(previous);
      }
    },
  };
}

function coherentCandidate(files: Map<string, Buffer>) {
  const tarballBytes = packFiles(files);
  const variant = { ...candidate, packageFiles: files };
  const integrityReport = {
    schemaVersion: 1 as const,
    tarballDigest: sha256(tarballBytes),
    passed: true,
    truncated: false,
    findings: Object.freeze([]),
  };
  const artifacts = deriveRcArtifacts(variant, tarballBytes, integrityReport);
  const executionPlan = deriveCleanConsumerExecutionPlan({
    recipe: artifacts.recipe,
    entrypointPlan: variant.plan,
    apiSurfaceReport: variant.apiReport,
    buildManifest: artifacts.buildManifest,
    tarballDigest: artifacts.tarballDigest,
  });
  return { tarballBytes, executionPlan, artifacts };
}

async function consumeFiles(files: Map<string, Buffer>, prefix: string) {
  const coherent = coherentCandidate(files);
  const root = await externalRoot(prefix);
  return consumeCandidate(root, coherent.executionPlan, coherent.tarballBytes);
}

function authorityOracle(source: string): boolean {
  return source.includes('"ls-tree", "-r", "-z", "--full-tree", sourceRevision, "--", SDK_SOURCE_ROOT_PATH') &&
    !source.includes('"ls-tree", "-r", "-z", "--full-tree", "HEAD"') &&
    source.includes("sourceTree = readSdkSourceTree(window.root, window.sourceRevision)") &&
    source.includes("tauriLinkedTarget = await realpath(window.tauriLinkedRoot)") &&
    source.includes("sameStringSet(sourceTree.map((row) => row.path), filesystemPaths)");
}

describe("WO-ITEM-01-111 actual tarball private runtime Gate 0", () => {
  beforeAll(async () => {
    candidate = await prepareCurrentCandidate();
  }, 60_000);

  afterEach(async () => {
    await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  it("recomputes an independent exact private graph and a 622-path package union", () => {
    const graph = privateGraphOracle();
    expect(graph.diagnostics).toHaveLength(0);
    expect(graph.sdkSources).toHaveLength(559);
    expect(graph.libraries).toHaveLength(71);
    expect(graph.external).toEqual([graph.tauriCore]);
    expect(graph.sdkSources).toEqual(expect.arrayContaining([
      "composition/m2-runtime.ts",
      "agent/core/index.ts",
      "agent/core/application/start-agent.ts",
    ]));

    const paths = [...candidate.packageFiles.keys()].sort(compareText);
    expect(paths).toHaveLength(622);
    expect(paths).toContain(PRIVATE_ROOT_PACKAGE_PATH);
    expect(paths).toContain(PRIVATE_DEEP_PACKAGE_PATH);
    expect(paths.filter((path) => path.endsWith(".d.ts"))).toHaveLength(31);
    expect(paths.filter((path) => path.endsWith(".map") || path.startsWith("package/native/"))).toHaveLength(0);
    const privateOutputs = graph.sdkSources.map((path) => `package/dist/${path.slice(0, -3)}.js`).sort(compareText);
    expect(privateOutputs).toHaveLength(559);
    expect(privateOutputs.every((path) => candidate.packageFiles.has(path))).toBe(true);
    expect(candidate.privateCanonicalization).toEqual({ fileCount: 36, markerCount: 71 });
    expect(privateOutputs.some((path) => /source:/iu.test(candidate.packageFiles.get(path)?.toString("utf8") ?? ""))).toBe(false);

    expect(candidate.apiReport.declarations).toHaveLength(31);
    expect(candidate.buildInput.sourceInputDigests).toHaveLength(1_139);
    expect(candidate.buildInput.sourceInputDigests.map((row) => row.path)).toEqual(
      candidate.buildInput.sourceInputDigests.map((row) => row.path).sort(compareText),
    );
    expect(candidate.buildInput.sourceInputDigests.some((row) => row.path.startsWith("/") || row.path.includes(ROOT))).toBe(false);
    expect(candidate.buildInput.sourceInputDigests.map((row) => row.path)).toEqual(expect.arrayContaining([
      "build-input/sdk-src-head-tree.v1",
      "packages/sdk/package.json",
      "packages/sdk/src/composition/m2-runtime.ts",
      "toolchain/typescript/5.9.3/lib/lib.es2024.d.ts",
      "toolchain/typescript/5.9.3/lib/lib.dom.d.ts",
      "toolchain/typescript/5.9.3/lib/lib.dom.iterable.d.ts",
      "toolchain/tauri-api/2.11.1/core.d.ts",
      "toolchain/tauri-api/2.11.1/package.json",
    ]));

    const coherent = coherentCandidate(new Map(candidate.packageFiles));
    expect(coherent.artifacts.sbom.files).toHaveLength(622);
    expect(coherent.artifacts.sbom.sourceInputDigests).toEqual(candidate.buildInput.sourceInputDigests);
    expect(coherent.artifacts.sbom.buildInputDigest).toBe(sha256(canonicalJson(candidate.buildInput)));
  }, 30_000);

  it("canonicalizes only adjacent identifier/colon tokens and remains idempotent after a template tail", async () => {
    const input = [
      'const value = "kept";',
      "const template = `${value}`;",
      "const record = { source: 1, SOURCE: 2, inspectResultResource: 3, authorizationSource: 4, alreadySource : 5 };",
    ].join("\n");
    const first = await canonicalizePrivateJavaScriptForTest(input);
    expect(first.insertions).toBe(4);
    expect(first.text).toBe([
      'const value = "kept";',
      "const template = `${value}`;",
      "const record = { source : 1, SOURCE : 2, inspectResultResource : 3, authorizationSource : 4, alreadySource : 5 };",
    ].join("\n"));
    expect(first.text.match(/[\r\n]/gu)).toEqual(input.match(/[\r\n]/gu));
    await expect(canonicalizePrivateJavaScriptForTest(first.text)).resolves.toEqual({
      text: first.text,
      insertions: 0,
    });
  });

  it.each([
    ["comment", "/* source: */ const record = { source: 1 };"],
    ["string", 'const canary = "source:"; const record = { source: 1 };'],
    ["template", "const canary = `source:`; const record = { source: 1 };"],
    ["regular expression", "const canary = /source:/u; const record = { source: 1 };"],
  ])("fails closed without rewriting a %s canary", async (_kind, input) => {
    await expect(canonicalizePrivateJavaScriptForTest(input)).rejects.toMatchObject({
      code: "PROVENANCE_INCOMPLETE",
      message: "PROVENANCE_INCOMPLETE",
    });
  });

  it("loads the real installed graph and rejects coherent missing root and deep runtime files", async () => {
    const observations = await consumeFiles(new Map(candidate.packageFiles), "prologue-actual-tar-valid-");
    expect(observations.find((row) => row.specifier === "@prologue/sdk")).toMatchObject({
      resolution: "passed",
      declarationTypecheck: "passed",
      execution: "passed",
    });

    for (const [path, prefix] of [
      [PRIVATE_ROOT_PACKAGE_PATH, "prologue-actual-tar-root-missing-"],
      [PRIVATE_DEEP_PACKAGE_PATH, "prologue-actual-tar-deep-missing-"],
    ] as const) {
      const files = new Map(candidate.packageFiles);
      expect(files.delete(path)).toBe(true);
      await expect(consumeFiles(files, prefix)).rejects.toMatchObject({
        code: "CLEAN_CONSUMER_RUNTIME_FAILED",
        message: "CLEAN_CONSUMER_RUNTIME_FAILED",
      });
    }
  }, 180_000);

  it("closes the captured-revision tree parser and kills mutable-tree authority mutants", () => {
    const revision = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
    const tree = execFileSync("git", [
      "ls-tree", "-r", "-z", "--full-tree", revision, "--", "packages/sdk/src",
    ], { cwd: ROOT });
    const parsed = parseSdkSourceTree(tree);
    expect(parsed).toHaveLength(1_057);
    expect(parsed.map((row) => row.path)).toEqual(parsed.map((row) => row.path).sort(compareText));

    const records = tree.toString("utf8").split("\0").filter(Boolean);
    const malformed = [
      Buffer.from(tree.toString("utf8").replace(/^100644/u, "100755"), "utf8"),
      Buffer.from(tree.toString("utf8").replace(/^100644 blob/u, "100644 tree"), "utf8"),
      Buffer.from(`${records[1]}\0${records[0]}\0`, "utf8"),
      Buffer.from(`${records[0]}\0${records[0]}\0`, "utf8"),
      Buffer.from(`${records[0]?.replace(/packages\/sdk\/src\/[^\t]+\.ts$/u, "packages/sdk/src/../escape.ts")}\0`, "utf8"),
      Buffer.alloc(8 * 1024 * 1024 + 1),
    ];
    for (const bytes of malformed) {
      expect(() => parseSdkSourceTree(bytes)).toThrowError(expect.objectContaining({ code: "BUILD_INPUT_INVALID" }));
    }

    const builder = readFileSync(BUILDER_PATH, "utf8");
    expect(authorityOracle(builder)).toBe(true);
    expect(authorityOracle(builder.replace(
      '"ls-tree", "-r", "-z", "--full-tree", sourceRevision, "--", SDK_SOURCE_ROOT_PATH',
      '"ls-tree", "-r", "-z", "--full-tree", "HEAD", "--", SDK_SOURCE_ROOT_PATH',
    ))).toBe(false);
    expect(authorityOracle(builder.replace(
      "tauriLinkedTarget = await realpath(window.tauriLinkedRoot)",
      "tauriLinkedTarget = window.tauriPackageRoot",
    ))).toBe(false);
    expect(authorityOracle(builder.replaceAll(
      "sameStringSet(sourceTree.map((row) => row.path), filesystemPaths)",
      "true",
    ))).toBe(false);
  });

  it("rejects untracked and symlink SDK filesystem members in an isolated repository", async () => {
    const isolated = await isolatedRepositoryBuilder();
    const isolatedSourceRoot = join(isolated.root, "packages/sdk/src");
    const untracked = join(isolatedSourceRoot, `__wo_item_01_111_untracked_${process.pid}.ts`);
    let wroteUntracked = false;
    try {
      await writeFile(untracked, "export const unexpected = true;\n", { encoding: "utf8", flag: "wx" });
      wroteUntracked = true;
      await expect(isolated.prepareCurrentCandidate()).rejects.toMatchObject({ code: "PROVENANCE_INCOMPLETE" });
    } finally {
      if (wroteUntracked) await rm(untracked, { force: false });
    }

    const linked = join(isolatedSourceRoot, `__wo_item_01_111_link_${process.pid}.ts`);
    let wroteLink = false;
    try {
      await symlink(join(isolatedSourceRoot, "package-info.ts"), linked, "file");
      wroteLink = true;
      await expect(isolated.prepareCurrentCandidate()).rejects.toMatchObject({ code: "PROVENANCE_INCOMPLETE" });
    } finally {
      if (wroteLink) await rm(linked, { force: false });
    }
  }, 120_000);
});

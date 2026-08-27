import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { parseRfProductionOwnership } from "../../../../scripts/check-write-owners.mjs";

const SRC = fileURLToPath(new URL("../../src", import.meta.url));
const REPO = resolve(SRC, "../../..");
const ARCHITECTURE = join(REPO, "docs/product/architecture.md");
const REQUIREMENTS = join(REPO, "docs/product/requirements.md");
const ROADMAP = join(REPO, "docs/items/ITEM-01-repository-governance/roadmap.md");
const SOURCE_EXTENSIONS = Object.freeze([".cjs", ".cts", ".js", ".jsx", ".mjs", ".mts", ".ts", ".tsx"]);
const SOURCE_EXTENSION_SET = new Set(SOURCE_EXTENSIONS);
const DEPENDENCY_FORMS = Object.freeze([
  "import-declaration",
  "export-declaration",
  "import-equals",
  "import-type",
  "dynamic-import",
  "commonjs-require",
]);
const SELF_PACKAGE = "@prologue/sdk";
const ENTRYPOINT_PLAN_KEYS = Object.freeze([
  "entries",
  "exportManifestDigest",
  "generationIdentityDigest",
  "packageManifestDigest",
  "packageName",
  "packageVersion",
  "planDigest",
  "schemaVersion",
  "sourceBindingSetDigest",
]);
const ENTRYPOINT_KEYS = Object.freeze([
  "environments",
  "exportKey",
  "generatedSourceDigest",
  "generatedSourcePath",
  "importPath",
  "reasonCode",
  "sourceRefs",
  "specifier",
  "state",
  "typesPath",
]);
const SOURCE_REF_KEYS = Object.freeze(["digest", "ownerItem", "path"]);
const EXACT_REF_OWNER = "kernel/core/domain/exact-ref.ts";
const EXACT_REF_EXPORTS = Object.freeze([
  "decodeCanonicalExactRefBytesV1",
  "decodeExactRefV1",
  "encodeCanonicalExactRefV1",
]);
const parsedCache = new Map<string, readonly string[]>();

type EntrypointSourceRef = Readonly<{ digest: string; ownerItem: string; path: string }>;
type EntrypointEntry = Readonly<{
  specifier: string;
  state: "implemented" | "unavailable";
  reasonCode: "ENTRYPOINT_SOURCE_UNAVAILABLE" | null;
  sourceRefs: readonly EntrypointSourceRef[];
}>;
type EntrypointMap = ReadonlyMap<string, EntrypointEntry>;

function exactKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    && Object.keys(value).sort().join(",") === [...keys].sort().join(",");
}

function digest(value: unknown): value is string {
  return typeof value === "string" && /^sha256:[a-f0-9]{64}$/u.test(value);
}

function parseEntrypointPlan(rawText: string): EntrypointMap {
  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch {
    throw new Error("RF_GATE_DEPENDENCY_UNRESOLVED");
  }
  if (!exactKeys(raw, ENTRYPOINT_PLAN_KEYS) || raw.schemaVersion !== 1 || raw.packageName !== SELF_PACKAGE
    || typeof raw.packageVersion !== "string" || !digest(raw.exportManifestDigest)
    || !digest(raw.generationIdentityDigest) || !digest(raw.packageManifestDigest)
    || !digest(raw.planDigest) || !digest(raw.sourceBindingSetDigest) || !Array.isArray(raw.entries)) {
    throw new Error("RF_GATE_DEPENDENCY_UNRESOLVED");
  }
  const entries = new Map<string, EntrypointEntry>();
  for (const value of raw.entries) {
    if (!exactKeys(value, ENTRYPOINT_KEYS) || typeof value.specifier !== "string"
      || value.specifier !== SELF_PACKAGE && !value.specifier.startsWith(`${SELF_PACKAGE}/`)
      || value.state !== "implemented" && value.state !== "unavailable"
      || !Array.isArray(value.sourceRefs) || !Array.isArray(value.environments)
      || typeof value.exportKey !== "string" || typeof value.generatedSourcePath !== "string"
      || !digest(value.generatedSourceDigest) || typeof value.importPath !== "string"
      || typeof value.typesPath !== "string") {
      throw new Error("RF_GATE_DEPENDENCY_UNRESOLVED");
    }
    const sourceRefs: EntrypointSourceRef[] = [];
    for (const sourceRef of value.sourceRefs) {
      if (!exactKeys(sourceRef, SOURCE_REF_KEYS) || typeof sourceRef.ownerItem !== "string"
        || !/^ITEM-[0-9]{2}$/u.test(sourceRef.ownerItem) || typeof sourceRef.path !== "string"
        || !sourceRef.path.startsWith("packages/sdk/src/") || sourceRef.path.includes("\\")
        || sourceRef.path.includes("../") || !digest(sourceRef.digest)) {
        throw new Error("RF_GATE_DEPENDENCY_UNRESOLVED");
      }
      sourceRefs.push(Object.freeze({
        digest: sourceRef.digest,
        ownerItem: sourceRef.ownerItem,
        path: sourceRef.path,
      }));
    }
    if (value.state === "implemented") {
      if (value.reasonCode !== null || sourceRefs.length !== 1) throw new Error("RF_GATE_DEPENDENCY_UNRESOLVED");
    } else if (value.reasonCode !== "ENTRYPOINT_SOURCE_UNAVAILABLE" || sourceRefs.length !== 0) {
      throw new Error("RF_GATE_DEPENDENCY_UNRESOLVED");
    }
    if (entries.has(value.specifier)) throw new Error("RF_GATE_DEPENDENCY_UNRESOLVED");
    entries.set(value.specifier, Object.freeze({
      specifier: value.specifier,
      state: value.state,
      reasonCode: value.reasonCode,
      sourceRefs: Object.freeze(sourceRefs),
    }));
  }
  if (entries.size === 0) throw new Error("RF_GATE_DEPENDENCY_UNRESOLVED");
  return entries;
}

function runEntrypointCli(cwd = REPO, script = "scripts/generate-entrypoints.mjs"):
Readonly<{ status: number | null; stdout: string; stderr: string }> {
  const result = spawnSync(process.execPath, [script, "--verify-only", "--json"], {
    cwd,
    encoding: "utf8",
    maxBuffer: 1_048_576,
  });
  return Object.freeze({ status: result.status, stdout: result.stdout, stderr: result.stderr });
}

function currentEntrypointPlan(): EntrypointMap {
  const result = runEntrypointCli();
  if (result.status !== 0 || result.stderr !== "" || result.stdout.length > 1_048_576) {
    throw new Error("RF_GATE_DEPENDENCY_UNRESOLVED");
  }
  return parseEntrypointPlan(result.stdout);
}

function sourceFiles(root: string): readonly string[] {
  const files: string[] = [];
  const visit = (directory: string): void => {
    if (!existsSync(directory)) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) visit(path);
      if (entry.isFile() && SOURCE_EXTENSION_SET.has(extname(entry.name))) files.push(path);
    }
  };
  visit(root);
  return Object.freeze(files.sort());
}

function dependencyLiteral(node: ts.Expression): string {
  if (!ts.isStringLiteral(node) && !ts.isNoSubstitutionTemplateLiteral(node)) {
    throw new Error("RF_GATE_DEPENDENCY_UNRESOLVED");
  }
  if (node.text.length === 0 || node.text.includes("\0") || node.text.includes("\\")) {
    throw new Error("RF_GATE_DEPENDENCY_UNRESOLVED");
  }
  return node.text;
}

function parsedSpecifiers(file: string): readonly string[] {
  const cached = parsedCache.get(file);
  if (cached !== undefined) return cached;
  const parsed = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.ES2024,
    true,
    (ts as unknown as { getScriptKindFromFileName(path: string): ts.ScriptKind }).getScriptKindFromFileName(file),
  );
  const diagnostics = (parsed as unknown as { readonly parseDiagnostics: readonly ts.Diagnostic[] }).parseDiagnostics;
  if (diagnostics.length !== 0) throw new Error("RF_GATE_PARSE_FAILED");
  const output: string[] = [];
  const visitedJSDoc = new Set<ts.Node>();
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      output.push(dependencyLiteral(node.moduleSpecifier));
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined) {
      output.push(dependencyLiteral(node.moduleSpecifier));
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      if (node.moduleReference.expression === undefined) throw new Error("RF_GATE_DEPENDENCY_UNRESOLVED");
      output.push(dependencyLiteral(node.moduleReference.expression));
    } else if (ts.isImportTypeNode(node)) {
      if (!ts.isLiteralTypeNode(node.argument)) throw new Error("RF_GATE_DEPENDENCY_UNRESOLVED");
      output.push(dependencyLiteral(node.argument.literal));
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const argument = node.arguments[0];
      if (node.arguments.length !== 1 || argument === undefined) throw new Error("RF_GATE_DEPENDENCY_UNRESOLVED");
      output.push(dependencyLiteral(argument));
    } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "require") {
      const argument = node.arguments[0];
      if (node.arguments.length !== 1 || argument === undefined) throw new Error("RF_GATE_DEPENDENCY_UNRESOLVED");
      output.push(dependencyLiteral(argument));
    }
    const jsDocNodes = (node as ts.Node & { readonly jsDoc?: readonly ts.JSDoc[] }).jsDoc;
    if (jsDocNodes !== undefined) {
      for (const jsDocNode of jsDocNodes) {
        if (!visitedJSDoc.has(jsDocNode)) {
          visitedJSDoc.add(jsDocNode);
          visit(jsDocNode);
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  const frozen = Object.freeze(output);
  parsedCache.set(file, frozen);
  return frozen;
}

function relativeParts(root: string, file: string): readonly string[] {
  return relative(root, file).split(sep);
}

function moduleOf(root: string, file: string): string | undefined {
  return relativeParts(root, file)[0];
}

function isTestingPath(root: string, file: string, projection: OwnershipProjection): boolean {
  const rel = relativeParts(root, file);
  if (rel[0] === "testing") return true;
  if (rel[1] !== "testing") return false;
  return [...projection.productionRoots, ...projection.platformRoots].some((row) => row.root === rel[0]);
}

function targetParts(
  root: string,
  file: string,
  specifier: string,
  entrypoints: EntrypointMap,
): readonly string[] | undefined {
  if (specifier.startsWith(".")) {
    const rel = relative(root, resolve(dirname(file), specifier));
    if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`)) return undefined;
    return rel.split(sep);
  }
  if (specifier === SELF_PACKAGE || specifier.startsWith(`${SELF_PACKAGE}/`)) {
    const entry = entrypoints.get(specifier);
    if (entry === undefined || entry.state !== "implemented" || entry.sourceRefs.length !== 1) {
      throw new Error("RF_GATE_DEPENDENCY_UNRESOLVED");
    }
    const sourceRef = entry.sourceRefs[0]!.path;
    const prefix = "packages/sdk/src/";
    if (!sourceRef.startsWith(prefix)) throw new Error("RF_GATE_DEPENDENCY_UNRESOLVED");
    return sourceRef.slice(prefix.length).split("/");
  }
  return undefined;
}

function productionEdges(root: string, projection: OwnershipProjection, entrypoints: EntrypointMap): ReadonlyMap<string, ReadonlySet<string>> {
  const edges = new Map<string, Set<string>>();
  for (const file of sourceFiles(root)) {
    if (isTestingPath(root, file, projection)) continue;
    const from = moduleOf(root, file);
    if (from === undefined || from === "testing") continue;
    if (!edges.has(from)) edges.set(from, new Set());
    for (const specifier of parsedSpecifiers(file)) {
      const to = targetParts(root, file, specifier, entrypoints)?.[0];
      if (to === undefined || to === from || to === "testing") continue;
      edges.get(from)!.add(to);
    }
  }
  return edges;
}

function stronglyConnected(edges: ReadonlyMap<string, ReadonlySet<string>>): readonly (readonly string[])[] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const sccs: string[][] = [];
  let counter = 0;
  const connect = (v: string): void => {
    index.set(v, counter);
    low.set(v, counter);
    counter += 1;
    stack.push(v);
    onStack.add(v);
    for (const w of edges.get(v) ?? []) {
      if (!edges.has(w)) continue;
      if (!index.has(w)) {
        connect(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v)!, index.get(w)!));
      }
    }
    if (low.get(v) === index.get(v)) {
      const scc: string[] = [];
      for (;;) {
        const w = stack.pop()!;
        onStack.delete(w);
        scc.push(w);
        if (w === v) break;
      }
      sccs.push(scc.sort());
    }
  };
  for (const v of [...edges.keys()].sort()) {
    if (!index.has(v)) connect(v);
  }
  return Object.freeze(sccs.map((row) => Object.freeze(row)));
}

type OwnershipProjection = ReturnType<typeof parseRfProductionOwnership>;

function requirementIds(text: string): ReadonlyMap<string, number> {
  const section = text.slice(text.indexOf("## 5."), text.indexOf("## 6."));
  const counts = new Map<string, number>();
  for (const line of section.split("\n")) {
    const match = line.match(/^\|\s*([A-Z]+-[0-9]+[a-z]?|[A-Z]+[0-9]+)\s*\|/u);
    if (match?.[1] !== undefined) counts.set(match[1], (counts.get(match[1]) ?? 0) + 1);
  }
  return counts;
}

function roadmapRegistry(text: string): ReadonlyMap<string, Readonly<{ coverage: ReadonlySet<string> }>> {
  const start = text.indexOf("## 3. Item Registry");
  const tail = text.slice(start + "## 3. Item Registry".length);
  const end = tail.search(/\n## (?!#)/u);
  const section = end < 0 ? tail : tail.slice(0, end);
  const rows = new Map<string, Readonly<{ coverage: ReadonlySet<string> }>>();
  for (const line of section.split("\n")) {
    if (!line.startsWith("| ITEM-")) continue;
    const columns = line.split("|").map((column) => column.trim());
    const item = columns[1]?.split(/\s+/u)[0];
    const coverage = columns[3];
    if (item === undefined || coverage === undefined || rows.has(item)) throw new Error("RF_GATE_OWNER_UNKNOWN");
    const refs = new Set(coverage.match(/[A-Z]+-[0-9]+[a-z]?|[A-Z]+[0-9]+/gu) ?? []);
    rows.set(item, Object.freeze({ coverage: refs }));
  }
  if (rows.size !== 36) throw new Error("RF_GATE_OWNER_UNKNOWN");
  return rows;
}

function sourceRefOwners(entrypoints: EntrypointMap): ReadonlyMap<string, readonly string[]> {
  const output = new Map<string, string[]>();
  for (const entry of entrypoints.values()) {
    if (entry.state !== "implemented") continue;
    for (const sourceRef of entry.sourceRefs) {
      const owners = output.get(sourceRef.path) ?? [];
      owners.push(sourceRef.ownerItem);
      output.set(sourceRef.path, owners);
    }
  }
  return output;
}

function matchesLayout(layout: string, relativeToRoot: readonly string[]): boolean {
  if (layout === "*.ts") return relativeToRoot.length === 1 && relativeToRoot[0]?.endsWith(".ts") === true;
  if (!layout.endsWith("/**")) return false;
  const directory = layout.slice(0, -3).split("/");
  return relativeToRoot.length > directory.length
    && directory.every((part, index) => relativeToRoot[index] === part);
}

function productionLayoutOffenders(
  root: string,
  projection: OwnershipProjection,
  entrypoints: EntrypointMap,
  requirementsText: string,
  roadmapText: string,
): readonly string[] {
  const offenders: string[] = [];
  const registry = roadmapRegistry(roadmapText);
  const requirements = requirementIds(requirementsText);
  const roots = [...projection.productionRoots, ...projection.platformRoots];
  const rootByName = new Map(roots.map((row) => [row.root, row]));
  const rootSources = sourceRefOwners(entrypoints);
  for (const row of roots) {
    if (!registry.has(row.ownerItem)) offenders.push(`RF_GATE_OWNER_UNKNOWN:owner-item:${row.root}:${row.ownerItem}`);
    if ("requirementRefs" in row) {
      for (const ref of row.requirementRefs) {
        if (requirements.get(ref) !== 1) {
          offenders.push(`RF_GATE_ABSTRACTION_UNREACHABLE:requirement:${row.root}:${ref}`);
        }
        if (!registry.get(row.ownerItem)?.coverage.has(ref)) {
          offenders.push(`RF_GATE_ABSTRACTION_UNREACHABLE:coverage:${row.root}:${row.ownerItem}:${ref}`);
        }
      }
    }
  }
  for (const file of sourceFiles(root)) {
    if (isTestingPath(root, file, projection)) continue;
    const rel = relativeParts(root, file);
    if (rel.length === 1) {
      const sourceRef = `packages/sdk/src/${rel[0]!}`;
      const owners = rootSources.get(sourceRef) ?? [];
      const matches = roots.filter((row) => row.disposition !== "testing-only" && owners.includes(row.ownerItem));
      if (owners.length !== 1 || matches.length !== 1) {
        offenders.push(`RF_GATE_OWNER_UNKNOWN:${rel.join("/")}`);
      }
      continue;
    }
    const row = rootByName.get(rel[0]!);
    if (row === undefined || row.disposition === "testing-only") {
      offenders.push(`RF_GATE_OWNER_UNKNOWN:${rel.join("/")}`);
      continue;
    }
    const layoutMatches = row.allowedLayouts.filter((layout) => matchesLayout(layout, rel.slice(1)));
    if (layoutMatches.length !== 1) {
      offenders.push(`RF_GATE_ABSTRACTION_UNREACHABLE:${rel.join("/")}`);
    }
  }
  return Object.freeze(offenders.sort());
}

function coreReverseOffenders(root: string, projection: OwnershipProjection, entrypoints: EntrypointMap): readonly string[] {
  const moduleRoots = new Set(projection.productionRoots.map((row) => row.root));
  const offenders: string[] = [];
  for (const file of sourceFiles(root)) {
    if (isTestingPath(root, file, projection)) continue;
    const rel = relativeParts(root, file);
    if (!moduleRoots.has(rel[0]!) || rel[1] !== "core") continue;
    for (const specifier of parsedSpecifiers(file)) {
      const target = targetParts(root, file, specifier, entrypoints);
      if (target?.[0] === rel[0] &&
        (target[1] === "adapters" || target[1] === "extensions" || target[1] === "public" || target[1] === "testing")) {
        offenders.push(`${rel.join("/")}: ${specifier}`);
      }
    }
  }
  return Object.freeze(offenders.sort());
}

function foreignCoreDeepPathOffenders(root: string, projection: OwnershipProjection, entrypoints: EntrypointMap): readonly string[] {
  const offenders: string[] = [];
  for (const file of sourceFiles(root)) {
    if (isTestingPath(root, file, projection)) continue;
    const from = moduleOf(root, file);
    if (from === undefined) continue;
    for (const specifier of parsedSpecifiers(file)) {
      const target = targetParts(root, file, specifier, entrypoints);
      if (target === undefined || target[0] === from) continue;
      if (target[1] === "core" && (target[2] === "domain" || target[2] === "application")) {
        offenders.push(`${relativeParts(root, file).join("/")}: ${specifier}`);
      }
    }
  }
  return Object.freeze(offenders.sort());
}

function exportedDeclarationNames(source: ts.SourceFile): readonly string[] {
  const output: string[] = [];
  const exported = (node: ts.Node): boolean =>
    ts.canHaveModifiers(node) && (ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) ?? false);
  for (const statement of source.statements) {
    if (!exported(statement)) continue;
    if (ts.isFunctionDeclaration(statement) && statement.name !== undefined) output.push(statement.name.text);
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) output.push(declaration.name.text);
      }
    }
  }
  return Object.freeze(output);
}

function canonicalExactRefOwnerOffenders(root: string, projection: OwnershipProjection): readonly string[] {
  const owners = new Map<string, string[]>();
  for (const name of EXACT_REF_EXPORTS) owners.set(name, []);
  const parserOffenders: string[] = [];
  for (const file of sourceFiles(root)) {
    if (isTestingPath(root, file, projection)) continue;
    const sourceText = readFileSync(file, "utf8");
    const parsed = ts.createSourceFile(file, sourceText, ts.ScriptTarget.ES2024, true);
    const rel = relativeParts(root, file).join("/");
    for (const name of exportedDeclarationNames(parsed)) {
      if (owners.has(name)) owners.get(name)!.push(rel);
    }
    if (rel !== EXACT_REF_OWNER) {
      const hasPreimageTag = sourceText.includes("prologue-exact-ref-v1\\0");
      const hasEquivalentParser = Array.from(sourceText.matchAll(/JSON\.parse/gu)).some((match) => {
        const start = Math.max(0, match.index - 1_200);
        const end = Math.min(sourceText.length, match.index + 1_200);
        const window = sourceText.slice(start, end);
        return /(?:decodeExactRefV1|validateExactRef)/u.test(window) &&
          /(?:encodeCanonicalExactRefV1|canonicalExactRefBytes)/u.test(window);
      });
      if (hasPreimageTag || hasEquivalentParser) parserOffenders.push(`duplicate-parser:${rel}`);
    }
  }
  const offenders = [...parserOffenders];
  for (const name of EXACT_REF_EXPORTS) {
    const actual = owners.get(name) ?? [];
    if (actual.length !== 1 || actual[0] !== EXACT_REF_OWNER) offenders.push(`${name}:${actual.join(",")}`);
  }
  return Object.freeze(offenders.sort());
}

function writeFixture(root: string, relativeRef: string, source: string): string {
  const file = join(root, relativeRef);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, source.endsWith("\n") ? source : `${source}\n`, "utf8");
  return file;
}

function withFixture(run: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "prologue-rf-gate-"));
  try {
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function currentProjection(): OwnershipProjection {
  return parseRfProductionOwnership(readFileSync(ARCHITECTURE, "utf8"));
}

function currentProjectionJson(): Record<string, unknown> {
  const text = readFileSync(ARCHITECTURE, "utf8");
  const section = text.slice(text.indexOf("### 3.2 R-F current production ownership projection"));
  const match = section.match(/```json\n([\s\S]*?)\n```/u);
  if (match?.[1] === undefined) throw new Error("RF_GATE_POLICY_INVALID");
  return JSON.parse(match[1]) as Record<string, unknown>;
}

function projectionDocument(raw: unknown): string {
  return `### 3.2 R-F current production ownership projection\n\n\`\`\`json\n${JSON.stringify(raw)}\n\`\`\`\n`;
}

function fixtureEntrypoint(
  specifier: string,
  state: "implemented" | "unavailable",
  path?: string,
): EntrypointMap {
  const sourceRefs = state === "implemented" && path !== undefined
    ? Object.freeze([Object.freeze({ digest: `sha256:${"0".repeat(64)}`, ownerItem: "ITEM-01", path })])
    : Object.freeze([]);
  return new Map([[specifier, Object.freeze({
    specifier,
    state,
    reasonCode: state === "implemented" ? null : "ENTRYPOINT_SOURCE_UNAVAILABLE",
    sourceRefs,
  })]]);
}

function currentTopologySnapshot(): unknown {
  const projection = currentProjection();
  const entrypoints = currentEntrypointPlan();
  return Object.freeze({
    layouts: productionLayoutOffenders(
      SRC,
      projection,
      entrypoints,
      readFileSync(REQUIREMENTS, "utf8"),
      readFileSync(ROADMAP, "utf8"),
    ),
    sccs: stronglyConnected(productionEdges(SRC, projection, entrypoints)).filter((scc) => scc.length > 1),
    reverse: coreReverseOffenders(SRC, projection, entrypoints),
    foreignDeep: foreignCoreDeepPathOffenders(SRC, projection, entrypoints),
    exactRef: canonicalExactRefOwnerOffenders(SRC, projection),
  });
}

function copyEntrypointCliFixture(root: string, entrypoints: EntrypointMap): void {
  const paths = [
    "scripts/generate-entrypoints.mjs",
    "packages/sdk/test/fixtures/item-01/export-manifest.v2.json",
    "packages/sdk/package.json",
    ...[...entrypoints.values()].flatMap((entry) => entry.state === "implemented"
      ? entry.sourceRefs.map((sourceRef) => sourceRef.path)
      : []),
  ];
  for (const path of paths) {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(REPO, path), target);
  }
}

describe("WO-ITEM-01-025 R-F Gate topology", () => {
  it("is exact and repeatable across CLI binding, owner, reachability, SCC, and codec gates", () => {
    const first = currentTopologySnapshot();
    const second = currentTopologySnapshot();
    expect(first).toEqual({ layouts: [], sccs: [], reverse: [], foreignDeep: [], exactRef: [] });
    expect(second).toEqual(first);
  });

  it("matches the canonical scanner's eight extensions and six dependency forms", () => {
    withFixture((root) => {
      const extensionFiles = SOURCE_EXTENSIONS.map((extension, index) =>
        writeFixture(root, `alpha/core/domain/extension-${index}${extension}`, "require('../../../beta/core/domain/value.js');")
      );
      writeFixture(root, "beta/core/domain/value.ts", "export const value = 1;");
      expect(extensionFiles.map((file) => extname(file)).sort()).toEqual([...SOURCE_EXTENSIONS].sort());
      expect(extensionFiles.every((file) => parsedSpecifiers(file)[0] === "../../../beta/core/domain/value.js")).toBe(true);

      const formsFile = writeFixture(root, "alpha/core/domain/forms.ts", [
        "import value from '../../../beta/core/domain/import.js';",
        "export { value as exported } from '../../../beta/core/domain/export.js';",
        "import equal = require('../../../beta/core/domain/equal.js');",
        "type Imported = import('../../../beta/core/domain/type.js').Imported;",
        "void import('../../../beta/core/domain/dynamic.js');",
        "require('../../../beta/core/domain/commonjs.js');",
      ].join("\n"));
      expect(parsedSpecifiers(formsFile)).toHaveLength(DEPENDENCY_FORMS.length);

      const selfPackage = writeFixture(root, "alpha/core/domain/self-package.ts", "import '@prologue/sdk/beta';");
      const implemented = fixtureEntrypoint(
        "@prologue/sdk/beta",
        "implemented",
        "packages/sdk/src/beta/core/index.ts",
      );
      expect(targetParts(root, selfPackage, parsedSpecifiers(selfPackage)[0]!, implemented)).toEqual([
        "beta", "core", "index.ts",
      ]);
      expect(targetParts(
        root,
        selfPackage,
        SELF_PACKAGE,
        fixtureEntrypoint(SELF_PACKAGE, "implemented", "packages/sdk/src/package-info.ts"),
      )).toEqual(["package-info.ts"]);
      expect(() => targetParts(root, selfPackage, "@prologue/sdk/beta/core/domain/value.js", implemented))
        .toThrow("RF_GATE_DEPENDENCY_UNRESOLVED");
      expect(() => targetParts(
        root,
        selfPackage,
        "@prologue/sdk/beta",
        fixtureEntrypoint("@prologue/sdk/beta", "unavailable"),
      )).toThrow("RF_GATE_DEPENDENCY_UNRESOLVED");
      const noSourceRef = new Map<string, EntrypointEntry>([[SELF_PACKAGE, Object.freeze({
        specifier: SELF_PACKAGE,
        state: "implemented",
        reasonCode: null,
        sourceRefs: Object.freeze([]),
      })]]);
      expect(() => targetParts(root, selfPackage, SELF_PACKAGE, noSourceRef))
        .toThrow("RF_GATE_DEPENDENCY_UNRESOLVED");

      const nonLiteral = writeFixture(root, "alpha/core/domain/nonliteral.ts", "void import(target);");
      expect(() => parsedSpecifiers(nonLiteral)).toThrow("RF_GATE_DEPENDENCY_UNRESOLVED");
      const malformed = writeFixture(root, "alpha/core/domain/malformed.ts", "import {");
      expect(() => parsedSpecifiers(malformed)).toThrow("RF_GATE_PARSE_FAILED");
    });
  });

  it("rejects owner/layout drift, fake testing, reverse edges, SCCs, and duplicate codec owners", () => {
    withFixture((root) => {
      writeFixture(root, "model/domain/core/shim.ts", "export const shim = true;");
      writeFixture(root, "model/legacy.ts", "export const legacy = true;");
      writeFixture(root, "mystery/core/domain/orphan.ts", "export const orphan = true;");
      writeFixture(root, "host/unknown/child.ts", "export const unknown = true;");
      writeFixture(root, "model/core/application/reverse.ts", "import '../../adapters/legacy.js';");
      writeFixture(root, "alpha/core/domain/a.ts", "import '../../../beta/core/domain/b.js';");
      writeFixture(root, "beta/core/domain/b.ts", "import '../../../alpha/core/domain/a.js';");
      const fakeTesting = writeFixture(
        root,
        "model/core/testing/fake.ts",
        "import '../../../policy/core/application/foreign.js';",
      );
      const unknownRootTesting = writeFixture(
        root,
        "rogue/testing/shadow.ts",
        "import '../../policy/core/application/foreign.js';",
      );
      const declaredRootTesting = writeFixture(root, "model/testing/fixture.ts", "export const fixture = true;");
      const globalTesting = writeFixture(root, "testing/fixture.ts", "export const fixture = true;");
      writeFixture(root, EXACT_REF_OWNER, [
        "export function decodeCanonicalExactRefBytesV1(): void {}",
        "export function decodeExactRefV1(): void {}",
        "export function encodeCanonicalExactRefV1(): void {}",
      ].join("\n"));
      writeFixture(root, "model/adapters/duplicate-ref.ts", [
        "const tag = 'prologue-exact-ref-v1\\0';",
        "const value = decodeExactRefV1(JSON.parse(text), kind);",
        "encodeCanonicalExactRefV1(value, kind);",
      ].join("\n"));

      const projection = currentProjection();
      const entrypoints = new Map<string, EntrypointEntry>();
      expect(productionLayoutOffenders(
        root,
        projection,
        entrypoints,
        readFileSync(REQUIREMENTS, "utf8"),
        readFileSync(ROADMAP, "utf8"),
      )).toEqual([
        "RF_GATE_ABSTRACTION_UNREACHABLE:host/unknown/child.ts",
        "RF_GATE_ABSTRACTION_UNREACHABLE:model/legacy.ts",
        "RF_GATE_OWNER_UNKNOWN:alpha/core/domain/a.ts",
        "RF_GATE_OWNER_UNKNOWN:beta/core/domain/b.ts",
        "RF_GATE_OWNER_UNKNOWN:mystery/core/domain/orphan.ts",
        "RF_GATE_OWNER_UNKNOWN:rogue/testing/shadow.ts",
      ]);
      expect(isTestingPath(root, fakeTesting, projection)).toBe(false);
      expect(isTestingPath(root, unknownRootTesting, projection)).toBe(false);
      expect(isTestingPath(root, declaredRootTesting, projection)).toBe(true);
      expect(isTestingPath(root, globalTesting, projection)).toBe(true);
      expect(coreReverseOffenders(root, projection, entrypoints)).toEqual([
        "model/core/application/reverse.ts: ../../adapters/legacy.js",
      ]);
      expect(foreignCoreDeepPathOffenders(root, projection, entrypoints)).toEqual(expect.arrayContaining([
        "model/core/testing/fake.ts: ../../../policy/core/application/foreign.js",
        "rogue/testing/shadow.ts: ../../policy/core/application/foreign.js",
      ]));
      expect(stronglyConnected(productionEdges(root, projection, entrypoints)).filter((scc) => scc.length > 1)).toContainEqual([
        "alpha",
        "beta",
      ]);
      expect(canonicalExactRefOwnerOffenders(root, projection)).toContain("duplicate-parser:model/adapters/duplicate-ref.ts");
    });
  });

  it("cross-checks testing token, root union, registry owner, requirements, and mutation owner", () => {
    const current = currentProjectionJson();
    const invalidTesting = structuredClone(current) as { platformRoots: Array<Record<string, unknown>> };
    invalidTesting.platformRoots[0]!.allowedLayouts = ["testing-only"];
    expect(() => parseRfProductionOwnership(projectionDocument(invalidTesting))).toThrow("RF_GATE_POLICY_INVALID");

    const duplicateRoot = structuredClone(current) as { platformRoots: Array<Record<string, unknown>> };
    duplicateRoot.platformRoots[0]!.root = "agent";
    expect(() => parseRfProductionOwnership(projectionDocument(duplicateRoot))).toThrow("RF_GATE_POLICY_INVALID");

    const ownerMismatch = structuredClone(current) as { mutationFamilies: Array<Record<string, unknown>> };
    ownerMismatch.mutationFamilies[0]!.ownerItem = "ITEM-03";
    expect(() => parseRfProductionOwnership(projectionDocument(ownerMismatch))).toThrow("RF_GATE_POLICY_INVALID");

    const orphanRequirement = structuredClone(current) as { productionRoots: Array<Record<string, unknown>> };
    orphanRequirement.productionRoots.find((row) => row.root === "character")!.requirementRefs = ["NOPE-01"];
    const orphanProjection = parseRfProductionOwnership(projectionDocument(orphanRequirement));
    expect(productionLayoutOffenders(
      SRC,
      orphanProjection,
      currentEntrypointPlan(),
      readFileSync(REQUIREMENTS, "utf8"),
      readFileSync(ROADMAP, "utf8"),
    )).toContain("RF_GATE_ABSTRACTION_UNREACHABLE:requirement:character:NOPE-01");

    const wrongRegistryOwner = structuredClone(current) as { productionRoots: Array<Record<string, unknown>> };
    wrongRegistryOwner.productionRoots.find((row) => row.root === "artifact")!.ownerItem = "ITEM-36";
    const wrongOwnerProjection = parseRfProductionOwnership(projectionDocument(wrongRegistryOwner));
    expect(productionLayoutOffenders(
      SRC,
      wrongOwnerProjection,
      currentEntrypointPlan(),
      readFileSync(REQUIREMENTS, "utf8"),
      readFileSync(ROADMAP, "utf8"),
    )).toContain("RF_GATE_ABSTRACTION_UNREACHABLE:coverage:artifact:ITEM-36:AR-01");
  });

  it("uses raw CLI source bindings instead of a copied topology binding table", () => {
    withFixture((root) => {
      const current = currentEntrypointPlan();
      copyEntrypointCliFixture(root, current);
      const baseline = runEntrypointCli(root);
      expect(baseline.status).toBe(0);
      expect(() => parseEntrypointPlan(baseline.stdout)).not.toThrow();
      const mutableSourceRef = [...current.values()]
        .find((entry) => entry.state === "implemented" && entry.specifier !== SELF_PACKAGE)?.sourceRefs[0]?.path;
      expect(mutableSourceRef).toBeDefined();
      const sourcePath = join(root, mutableSourceRef!);
      writeFileSync(sourcePath, `${readFileSync(sourcePath, "utf8")}\nexport type RfBindingMutant = never;\n`, "utf8");
      const mutated = runEntrypointCli(root);
      expect(mutated.status === 0 && mutated.stdout === baseline.stdout).toBe(false);
    });
  });
});

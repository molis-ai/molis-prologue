import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_GRAPH = "packages/sdk/test/fixtures/item-06/write-owner-violations-v1.json";
const DEFAULT_SCAN = "packages/sdk/src";
const FORBIDDEN = new Set([
  "createAdminMutationService",
  "createAdminMutationLedger",
  "createAdminDeleteService",
]);
const SOURCE_EXTENSIONS = Object.freeze([".cjs", ".cts", ".js", ".jsx", ".mjs", ".mts", ".ts", ".tsx"]);
const SOURCE_EXT = new Set(SOURCE_EXTENSIONS);
const ARCHITECTURE_PATH = "docs/product/architecture.md";
const TYPECHECK_PATH = "tsconfig.typecheck.json";
const RF_PROJECTION_ID = "RFProductionOwnership/1";
const SEMANTIC_MUTATION_VERBS = new Set([
  "append", "appendChunk", "beginStage", "bindDispatchedAttempt", "bindForResource",
  "bindPreparedAttempt", "closeAttemptUses", "commit", "commitAtomic", "commitBatch",
  "commitCreateClaim", "commitDispatchedWithUse", "commitPatch", "commitRecord",
  "commitRetention", "commitSession", "create", "delete", "destroy",
  "destroyContentAuthority", "destroyOrphanAuthority", "destroySecret", "finalizeIndex",
  "issue", "markAttemptUnknown", "markDispatched", "mutateGoal", "prepareAttempt",
  "prepareOrphanPurge", "preparePatch", "preparePublishedPurge", "publish", "replace",
  "reserveCommand", "reserveCreateClaim", "revoke", "settleAttempt", "update", "write",
  "writeSecret",
]);
const MUTATION_OWNER_TYPE = /(?:Port|Repository|Store|Ledger|Queue|Writer|Authority|Guard)(?:V[1-9][0-9]*)?$/u;
const PLATFORM_MUTATION_SEEDS = Object.freeze([
  "packages/sdk/src/kernel/store.ts#AtomicStorePort.commit",
  "packages/sdk/src/kernel/store.ts#JournalStorePort.append",
  "packages/sdk/src/kernel/store.ts#SchemaMigrationHostPort.apply",
  "packages/sdk/src/host/contract.ts#SecureContentHostPort.beginStage",
  "packages/sdk/src/host/contract.ts#SecureContentHostPort.destroy",
  "packages/sdk/src/host/contract.ts#SecureContentHostPort.publish",
  "packages/sdk/src/host/contract.ts#SecureContentHostPort.write",
  "packages/sdk/src/storage/resource-content-authority.ts#ResourceContentAuthorityPort.destroyContentAuthority",
  "packages/sdk/src/storage/resource-content-authority.ts#ResourceContentAuthorityPort.destroyOrphanAuthority",
  "packages/sdk/src/storage/resource-reference-txn.ts#ResourceReferenceTxnPort.closeAttemptUses",
  "packages/sdk/src/storage/resource-reference-txn.ts#ResourceReferenceTxnPort.commitDispatchedWithUse",
  "packages/sdk/src/storage/resource-reference-txn.ts#ResourceReferenceTxnPort.preparePublishedPurge",
]);
const ADMIN_SERVICE_SEEDS = Object.freeze([
  "packages/sdk/src/admin/core/application/delete-service.ts#AdminDeleteService.delete",
  "packages/sdk/src/admin/core/application/mutation-service.ts#AdminMutationService.create",
  "packages/sdk/src/admin/core/application/mutation-service.ts#AdminMutationService.update",
]);
const REQUIRED_MUTATION_SEEDS = new Set([...PLATFORM_MUTATION_SEEDS, ...ADMIN_SERVICE_SEEDS]);

export class WriteOwnerError extends Error {
  /**
   * @param {"WRITE_OWNER_BYPASS" | "WRITE_OWNER_GRAPH_INVALID" | "RF_GATE_POLICY_INVALID" | "RF_GATE_MUTATION_OWNER_INVALID"} code
   */
  constructor(code, detail) {
    super(detail === undefined ? code : `${code}: ${detail}`);
    this.code = code;
    this.detail = detail;
  }
}

/**
 * @param {unknown} raw
 */
export function parseWriteOwnerGraph(raw) {
  if (typeof raw !== "object" || raw === null) {
    throw new WriteOwnerError("WRITE_OWNER_GRAPH_INVALID", "root");
  }
  const keys = Object.keys(raw).sort();
  if (keys.join(",") !== "cases,fixtureId,graph,schemaVersion") {
    throw new WriteOwnerError("WRITE_OWNER_GRAPH_INVALID", "root-keys");
  }
  const file = /** @type {Record<string, unknown>} */ (raw);
  if (file.schemaVersion !== 1 || file.fixtureId !== "FX-ITEM-06-006") {
    throw new WriteOwnerError("WRITE_OWNER_GRAPH_INVALID", "header");
  }
  const graph = file.graph;
  if (typeof graph !== "object" || graph === null) {
    throw new WriteOwnerError("WRITE_OWNER_GRAPH_INVALID", "graph");
  }
  const graphKeys = Object.keys(graph).sort();
  if (graphKeys.join(",") !== "genericWriters,kinds,kitWriters") {
    throw new WriteOwnerError("WRITE_OWNER_GRAPH_INVALID", "graph-keys");
  }
  const kinds = /** @type {Record<string, unknown>} */ (graph).kinds;
  if (!Array.isArray(kinds) || kinds.length < 1) {
    throw new WriteOwnerError("WRITE_OWNER_GRAPH_INVALID", "kinds");
  }
  /** @type {string[]} */
  const allow = [];
  for (const row of kinds) {
    if (typeof row !== "object" || row === null) {
      throw new WriteOwnerError("WRITE_OWNER_GRAPH_INVALID", "kind-row");
    }
    const record = /** @type {Record<string, unknown>} */ (row);
    if (typeof record.writeOwner !== "string") {
      throw new WriteOwnerError("WRITE_OWNER_GRAPH_INVALID", "writeOwner");
    }
    allow.push(record.writeOwner);
    if (!Array.isArray(record.delegates)) {
      throw new WriteOwnerError("WRITE_OWNER_GRAPH_INVALID", "delegates");
    }
    for (const delegate of record.delegates) {
      if (typeof delegate !== "string") {
        throw new WriteOwnerError("WRITE_OWNER_GRAPH_INVALID", "delegate");
      }
      allow.push(delegate);
    }
  }
  for (const key of ["genericWriters", "kitWriters"]) {
    const list = /** @type {Record<string, unknown>} */ (graph)[key];
    if (!Array.isArray(list)) {
      throw new WriteOwnerError("WRITE_OWNER_GRAPH_INVALID", key);
    }
    for (const entry of list) {
      if (typeof entry !== "string") {
        throw new WriteOwnerError("WRITE_OWNER_GRAPH_INVALID", key);
      }
      allow.push(entry);
    }
  }
  const cases = file.cases;
  if (!Array.isArray(cases) || cases.length < 1) {
    throw new WriteOwnerError("WRITE_OWNER_GRAPH_INVALID", "cases");
  }
  return {
    allowlist: new Set(allow),
    cases,
    fixtureId: "FX-ITEM-06-006",
  };
}

/**
 * @param {Set<string>} allowlist
 * @param {string} from
 * @param {string} importedName
 * @param {boolean} isTypeOnly
 */
export function judgeWriteOwnerEdge(allowlist, from, importedName, isTypeOnly) {
  if (isTypeOnly || !FORBIDDEN.has(importedName)) {
    return { status: "allow" };
  }
  if (allowlist.has(from)) {
    return { status: "allow" };
  }
  return { status: "deny", code: "WRITE_OWNER_BYPASS" };
}

/**
 * @param {unknown} file
 */
export function evaluateWriteOwnerCases(file) {
  const parsed = parseWriteOwnerGraph(file);
  return parsed.cases.map((row) => {
    if (typeof row !== "object" || row === null) {
      throw new WriteOwnerError("WRITE_OWNER_GRAPH_INVALID", "case");
    }
    const current = /** @type {Record<string, unknown>} */ (row);
    const actual = judgeWriteOwnerEdge(
      parsed.allowlist,
      String(current.from),
      String(current.importedName),
      current.isTypeOnly === true,
    );
    const expected = current.expected;
    if (typeof expected !== "object" || expected === null) {
      throw new WriteOwnerError("WRITE_OWNER_GRAPH_INVALID", "expected");
    }
    const want = /** @type {Record<string, unknown>} */ (expected);
    const ok = actual.status === want.status
      && (want.code === undefined || actual.code === want.code);
    return {
      id: String(current.id),
      ok,
      actual,
      expected: want,
    };
  });
}

/**
 * @param {string} sourceText
 * @param {string} fileName
 */
export function collectForbiddenValueImports(sourceText, fileName) {
  const sourceFile = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.ES2024,
    true,
    ts.ScriptKind.TS,
  );
  /** @type {string[]} */
  const names = [];
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || statement.importClause === undefined) continue;
    const specifier = statement.moduleSpecifier;
    if (!ts.isStringLiteral(specifier)) continue;
    if (!specifier.text.includes("mutation-service") && !specifier.text.includes("delete-service")) {
      continue;
    }
    const clause = statement.importClause;
    const clauseTypeOnly = clause.isTypeOnly === true;
    const bindings = clause.namedBindings;
    if (bindings === undefined || !ts.isNamedImports(bindings)) continue;
    for (const element of bindings.elements) {
      const imported = (element.propertyName ?? element.name).text;
      const typeOnly = clauseTypeOnly || element.isTypeOnly === true;
      if (!typeOnly && FORBIDDEN.has(imported)) names.push(imported);
    }
  }
  return names;
}

/**
 * @param {string} directory
 * @param {string[]} files
 */
function walkSources(directory, files) {
  for (const name of readdirSync(directory)) {
    const child = join(directory, name);
    const stat = statSync(child);
    if (stat.isDirectory()) {
      walkSources(child, files);
      continue;
    }
    if (SOURCE_EXT.has(extname(name))) files.push(child);
  }
}

/**
 * @param {string} scanRoot
 * @param {Set<string>} allowlist
 */
export function scanProductionWriters(scanRoot, allowlist) {
  /** @type {Array<Readonly<{ from: string; importedName: string }>>} */
  const bypasses = [];
  /** @type {string[]} */
  const files = [];
  walkSources(scanRoot, files);
  for (const filePath of files) {
    const from = relative(ROOT, filePath).replaceAll("\\", "/");
    const names = collectForbiddenValueImports(readFileSync(filePath, "utf8"), filePath);
    for (const importedName of names) {
      const judged = judgeWriteOwnerEdge(allowlist, from, importedName, false);
      if (judged.status === "deny") {
        bypasses.push({ from, importedName });
      }
    }
  }
  return bypasses;
}

function failRfPolicy(detail) {
  throw new WriteOwnerError("RF_GATE_POLICY_INVALID", detail);
}

function isClosedRecord(value, keys) {
  return typeof value === "object" && value !== null
    && Object.keys(value).sort().join(",") === [...keys].sort().join(",");
}

function stringArray(value, detail, allowEmpty = false) {
  if (!Array.isArray(value) || (!allowEmpty && value.length === 0)) failRfPolicy(detail);
  const rows = value.map((entry) => {
    if (typeof entry !== "string" || entry.length === 0) failRfPolicy(detail);
    return entry;
  });
  if (new Set(rows).size !== rows.length) failRfPolicy(`${detail}-duplicate`);
  return Object.freeze(rows);
}

function boundaryMatches(boundary, sourceRef) {
  if (boundary.endsWith("/**")) return sourceRef.startsWith(boundary.slice(0, -2));
  return sourceRef === boundary;
}

function validateBoundary(boundary, detail) {
  if (!boundary.startsWith("packages/sdk/src/") || boundary.includes("\\") || boundary.includes("../")
    || boundary.startsWith("/") || boundary.includes("#") || boundary.includes("*") && !boundary.endsWith("/**")
    || boundary.slice(0, -3).includes("*")) {
    failRfPolicy(detail);
  }
}

/**
 * @param {string} architectureText
 */
export function parseRfProductionOwnership(architectureText) {
  const marker = "### 3.2 R-F current production ownership projection";
  const start = architectureText.indexOf(marker);
  if (start < 0) failRfPolicy("projection-section");
  const tail = architectureText.slice(start + marker.length);
  const nextSection = tail.search(/\n## (?!#)/u);
  const section = nextSection < 0 ? tail : tail.slice(0, nextSection);
  const blocks = [...section.matchAll(/```json\n([\s\S]*?)\n```/gu)];
  if (blocks.length !== 1 || blocks[0]?.[1] === undefined) failRfPolicy("projection-block");
  let raw;
  try {
    raw = JSON.parse(blocks[0][1]);
  } catch {
    failRfPolicy("projection-json");
  }
  if (!isClosedRecord(raw, ["schemaVersion", "projectionId", "productionRoots", "platformRoots", "mutationFamilies"])) {
    failRfPolicy("projection-keys");
  }
  if (raw.schemaVersion !== 1 || raw.projectionId !== RF_PROJECTION_ID
    || !Array.isArray(raw.productionRoots) || !Array.isArray(raw.platformRoots)
    || !Array.isArray(raw.mutationFamilies)) {
    failRfPolicy("projection-header");
  }
  const roots = [];
  for (const [kind, rows] of [["production", raw.productionRoots], ["platform", raw.platformRoots]]) {
    for (const row of rows) {
      const keys = kind === "production"
        ? ["root", "ownerItem", "requirementRefs", "allowedLayouts", "disposition"]
        : ["root", "ownerItem", "allowedLayouts", "disposition"];
      if (!isClosedRecord(row, keys) || typeof row.root !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(row.root)
        || typeof row.ownerItem !== "string" || !/^ITEM-[0-9]{2}$/u.test(row.ownerItem)) {
        failRfPolicy(`${kind}-root-row`);
      }
      const layouts = stringArray(row.allowedLayouts, `${row.root}-layouts`);
      if (kind === "production") {
        if (row.disposition !== "requirement-owned") failRfPolicy(`${row.root}-disposition`);
        stringArray(row.requirementRefs, `${row.root}-requirements`);
      } else if (row.disposition !== "architecture-hard-boundary" && row.disposition !== "testing-only") {
        failRfPolicy(`${row.root}-disposition`);
      }
      for (const layout of layouts) {
        const testingOnly = row.root === "testing" && row.disposition === "testing-only"
          && layouts.length === 1 && layout === "testing-only";
        if (!testingOnly && layout !== "*.ts" && !/^[a-z0-9]+(?:-[a-z0-9]+)*\/\*\*$/u.test(layout)) {
          failRfPolicy(`${row.root}-layout-grammar`);
        }
        if (layout === "testing-only" && !testingOnly) failRfPolicy(`${row.root}-testing-token`);
      }
      if (row.root === "testing" && (row.disposition !== "testing-only" || layouts[0] !== "testing-only" || layouts.length !== 1)) {
        failRfPolicy("testing-root");
      }
      const directories = layouts.filter((layout) => layout.endsWith("/**")).map((layout) => layout.slice(0, -3));
      if (directories.some((left, index) => directories.some((right, other) => index !== other && right.startsWith(`${left}/`)))) {
        failRfPolicy(`${row.root}-layout-overlap`);
      }
      roots.push(Object.freeze({ ...row, allowedLayouts: layouts }));
    }
  }
  const rootNames = roots.map((row) => row.root);
  if (new Set(rootNames).size !== rootNames.length) failRfPolicy("root-overlap");
  const rootByName = new Map(roots.map((row) => [row.root, row]));
  const families = [];
  for (const row of raw.mutationFamilies) {
    if (!isClosedRecord(row, ["family", "ownerItem", "ownerRoot", "sinkSymbols", "writerBoundaries", "adapterImplementationBoundaries", "delegationBoundaries", "delegationRef"])
      || typeof row.family !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(row.family)
      || typeof row.ownerItem !== "string" || typeof row.ownerRoot !== "string"
      || row.delegationRef !== null && (typeof row.delegationRef !== "string" || !/^CTR-ITEM-[0-9]{2}-[0-9]{3}$/u.test(row.delegationRef))) {
      failRfPolicy("mutation-family-row");
    }
    const owner = rootByName.get(row.ownerRoot);
    if (owner === undefined || owner.ownerItem !== row.ownerItem) failRfPolicy(`${row.family}-owner`);
    const sinks = stringArray(row.sinkSymbols, `${row.family}-sinks`);
    if (sinks.some((sink) => !/^packages\/sdk\/src\/[a-z0-9./-]+#[A-Za-z_$][A-Za-z0-9_$]*\.[A-Za-z_$][A-Za-z0-9_$]*$/u.test(sink))) {
      failRfPolicy(`${row.family}-sink-grammar`);
    }
    const writers = stringArray(row.writerBoundaries, `${row.family}-writers`);
    const adapters = stringArray(row.adapterImplementationBoundaries, `${row.family}-adapters`, true);
    const delegates = stringArray(row.delegationBoundaries, `${row.family}-delegates`, true);
    for (const boundary of [...writers, ...adapters, ...delegates]) validateBoundary(boundary, `${row.family}-boundary`);
    if (writers.some((boundary) => !boundaryMatches(`packages/sdk/src/${row.ownerRoot}/**`, boundary.replace(/\/\*\*$/u, "/placeholder.ts")))) {
      failRfPolicy(`${row.family}-writer-root`);
    }
    families.push(Object.freeze({
      ...row,
      sinkSymbols: sinks,
      writerBoundaries: writers,
      adapterImplementationBoundaries: adapters,
      delegationBoundaries: delegates,
    }));
  }
  if (new Set(families.map((row) => row.family)).size !== families.length) failRfPolicy("mutation-family-duplicate");
  return Object.freeze({
    schemaVersion: 1,
    projectionId: RF_PROJECTION_ID,
    productionRoots: Object.freeze(roots.filter((row) => row.disposition === "requirement-owned")),
    platformRoots: Object.freeze(roots.filter((row) => row.disposition !== "requirement-owned")),
    mutationFamilies: Object.freeze(families),
  });
}

function isTestingSource(scanRoot, filePath, projection) {
  const parts = relative(scanRoot, filePath).split(/[\\/]/u);
  if (parts[0] === "testing") return true;
  if (parts[1] !== "testing") return false;
  return [...projection.productionRoots, ...projection.platformRoots].some((row) => row.root === parts[0]);
}

function productionSourceFiles(scanRoot, projection) {
  const files = [];
  walkSources(scanRoot, files);
  return Object.freeze(files.filter((file) => !isTestingSource(scanRoot, file, projection)).map((file) => resolve(file)).sort());
}

function canonicalSourceRef(scanRoot, filePath) {
  const suffix = relative(scanRoot, filePath).replaceAll("\\", "/");
  if (suffix === "" || suffix === ".." || suffix.startsWith("../")) failRfPolicy("source-outside-root");
  return `packages/sdk/src/${suffix}`;
}

function memberText(name) {
  if (name !== undefined && (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name))) return name.text;
  return undefined;
}

function topLevelName(node) {
  let current = node;
  while (current.parent !== undefined && !ts.isSourceFile(current.parent)) current = current.parent;
  if ((ts.isFunctionDeclaration(current) || ts.isClassDeclaration(current) || ts.isInterfaceDeclaration(current)
      || ts.isTypeAliasDeclaration(current) || ts.isEnumDeclaration(current)) && current.name !== undefined) {
    return current.name.text;
  }
  if (ts.isVariableStatement(current)) {
    const declaration = current.declarationList.declarations[0];
    if (declaration !== undefined && ts.isIdentifier(declaration.name)) return declaration.name.text;
  }
  return "<module>";
}

function isDeclarationName(node) {
  const parent = node.parent;
  return parent !== undefined && "name" in parent && parent.name === node
    && (ts.isDeclaration(parent) || ts.isPropertyAssignment(parent) || ts.isShorthandPropertyAssignment(parent));
}

function isCallTarget(node) {
  const parent = node.parent;
  if (parent === undefined) return false;
  if (ts.isCallExpression(parent) && parent.expression === node) return true;
  return ts.isPropertyAccessExpression(parent) && parent.expression === node
    && (parent.name.text === "call" || parent.name.text === "apply")
    && ts.isCallExpression(parent.parent) && parent.parent.expression === parent;
}

function isCallableObservation(node) {
  let current = node;
  while (current.parent !== undefined && !ts.isSourceFile(current.parent)) {
    const parent = current.parent;
    if (ts.isTypeOfExpression(parent)) return true;
    if (ts.isBinaryExpression(parent)) {
      const equality = parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken
        || parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
        || parent.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken
        || parent.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken;
      return equality;
    }
    if (ts.isCallExpression(parent) || ts.isNewExpression(parent) || ts.isReturnStatement(parent)) return false;
    if (ts.isFunctionLike(parent) || ts.isClassDeclaration(parent)) break;
    current = parent;
  }
  return false;
}

function isCaptureUse(node) {
  let current = node;
  while (current.parent !== undefined && (ts.isParenthesizedExpression(current.parent) || ts.isAsExpression(current.parent)
    || ts.isTypeAssertionExpression(current.parent) || ts.isNonNullExpression(current.parent))) {
    current = current.parent;
  }
  const parent = current.parent;
  if (parent === undefined) return false;
  if (ts.isVariableDeclaration(parent) && parent.initializer === current) return true;
  if (ts.isPropertyAssignment(parent) && parent.initializer === current) return true;
  if (ts.isBinaryExpression(parent)) {
    const equality = parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken
      || parent.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
      || parent.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken
      || parent.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken;
    return !equality;
  }
  if (ts.isCallExpression(parent) && parent.expression !== current) {
    const callee = parent.expression.getText();
    return callee.endsWith("bind") || callee.endsWith("bindMethod") || callee.endsWith("ownMethod")
      || callee.endsWith("captureMethod") || callee.endsWith("captureOptionalMethod");
  }
  return false;
}

function topLevelDeclaration(node) {
  let current = node;
  while (current.parent !== undefined && !ts.isSourceFile(current.parent)) current = current.parent;
  return current;
}

/**
 * Discover every semantic mutation declaration and use from the full production Program.
 * @param {{ scanRoot: string; projection: ReturnType<typeof parseRfProductionOwnership>; tsconfigPath?: string }} input
 */
export function scanMutationAuthority(input) {
  const scanRoot = resolve(input.scanRoot);
  const rootNames = productionSourceFiles(scanRoot, input.projection);
  const configPath = resolve(input.tsconfigPath ?? resolve(ROOT, TYPECHECK_PATH));
  const config = ts.readConfigFile(configPath, ts.sys.readFile);
  if (config.error !== undefined) throw new WriteOwnerError("RF_GATE_MUTATION_OWNER_INVALID", "tsconfig-read");
  const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, dirname(configPath), undefined, configPath);
  if (parsed.errors.length !== 0) throw new WriteOwnerError("RF_GATE_MUTATION_OWNER_INVALID", "tsconfig-parse");
  const program = ts.createProgram({ rootNames, options: parsed.options });
  if (program.getOptionsDiagnostics().length !== 0 || program.getGlobalDiagnostics().length !== 0
    || program.getSyntacticDiagnostics().length !== 0) {
    throw new WriteOwnerError("RF_GATE_MUTATION_OWNER_INVALID", "program-diagnostic");
  }
  const actualRoots = new Set(program.getRootFileNames().map((file) => resolve(file)));
  if (actualRoots.size !== rootNames.length || rootNames.some((file) => !actualRoots.has(file))) {
    throw new WriteOwnerError("RF_GATE_MUTATION_OWNER_INVALID", "program-root-set");
  }
  const checker = program.getTypeChecker();
  const declarationKey = new Map();
  const symbolKeys = new Map();
  const candidates = new Set();
  const concreteDeclarations = [];

  const registerExpandedMember = (sourceFile, ownerName, property) => {
    if (symbolKeys.has(property)) return;
    const method = property.name;
    const sourceRef = canonicalSourceRef(scanRoot, sourceFile.fileName);
    const key = `${sourceRef}#${ownerName}.${method}`;
    if (!REQUIRED_MUTATION_SEEDS.has(key)
      && (!MUTATION_OWNER_TYPE.test(ownerName) || !SEMANTIC_MUTATION_VERBS.has(method))) return;
    let propertyType;
    try {
      propertyType = checker.getTypeOfSymbolAtLocation(property, property.valueDeclaration ?? sourceFile);
    } catch {
      throw new WriteOwnerError("RF_GATE_MUTATION_OWNER_INVALID", `candidate-type-resolution:${key}`);
    }
    const signatures = propertyType.getCallSignatures();
    if (signatures.length === 0) return;
    const referencedKeys = new Set();
    for (const signature of signatures) {
      const declaration = signature.getDeclaration();
      const referenced = declaration === undefined ? undefined : declarationKey.get(declaration);
      if (referenced !== undefined) referencedKeys.add(referenced);
      for (const referencedKey of symbolKeys.get(declaration?.symbol) ?? []) referencedKeys.add(referencedKey);
    }
    if (referencedKeys.size > 1) {
      throw new WriteOwnerError("RF_GATE_MUTATION_OWNER_INVALID", `candidate-anchor-ambiguous:${key}`);
    }
    if (referencedKeys.size === 1) {
      symbolKeys.set(property, referencedKeys);
      return;
    }
    if (!candidates.has(key)) candidates.add(key);
    const prior = symbolKeys.get(property) ?? new Set();
    prior.add(key);
    symbolKeys.set(property, prior);
    for (const signature of signatures) {
      const declaration = signature.getDeclaration();
      if (declaration === undefined) continue;
      const existing = declarationKey.get(declaration);
      if (existing !== undefined && existing !== key) {
        throw new WriteOwnerError("RF_GATE_MUTATION_OWNER_INVALID", `candidate-anchor-ambiguous:${key}`);
      }
      declarationKey.set(declaration, key);
      const declarationPrior = symbolKeys.get(declaration.symbol) ?? new Set();
      declarationPrior.add(key);
      if (declaration.symbol !== undefined) symbolKeys.set(declaration.symbol, declarationPrior);
    }
  };

  const registerMember = (sourceFile, ownerName, member) => {
    const method = memberText(member.name);
    if (method === undefined) return;
    const sourceRef = canonicalSourceRef(scanRoot, sourceFile.fileName);
    const key = `${sourceRef}#${ownerName}.${method}`;
    if (!REQUIRED_MUTATION_SEEDS.has(key)
      && (!MUTATION_OWNER_TYPE.test(ownerName) || !SEMANTIC_MUTATION_VERBS.has(method))) return;
    if (declarationKey.has(member) || candidates.has(key)) {
      throw new WriteOwnerError("RF_GATE_MUTATION_OWNER_INVALID", `duplicate-declaration:${key}`);
    }
    candidates.add(key);
    declarationKey.set(member, key);
    const symbol = checker.getSymbolAtLocation(member.name);
    if (symbol === undefined) throw new WriteOwnerError("RF_GATE_MUTATION_OWNER_INVALID", `symbol-unresolved:${key}`);
    const prior = symbolKeys.get(symbol) ?? new Set();
    prior.add(key);
    symbolKeys.set(symbol, prior);
    if ((ts.isMethodDeclaration(member) && member.body !== undefined)
      || (ts.isPropertyDeclaration(member) && member.initializer !== undefined)) {
      concreteDeclarations.push([sourceFile, member, key]);
    }
  };

  const namedDeclarations = [];
  for (const fileName of rootNames) {
    const sourceFile = program.getSourceFile(fileName);
    if (sourceFile === undefined) throw new WriteOwnerError("RF_GATE_MUTATION_OWNER_INVALID", "source-missing");
    const collectNamedDeclarations = (node) => {
      if ((ts.isInterfaceDeclaration(node) || ts.isClassDeclaration(node)) && node.name !== undefined) {
        for (const member of node.members) registerMember(sourceFile, node.name.text, member);
      } else if (ts.isTypeAliasDeclaration(node) && ts.isTypeLiteralNode(node.type)) {
        for (const member of node.type.members) registerMember(sourceFile, node.name.text, member);
      }
      if ((ts.isInterfaceDeclaration(node) || ts.isClassDeclaration(node)
        || ts.isTypeAliasDeclaration(node)) && node.name !== undefined) {
        namedDeclarations.push([sourceFile, node]);
      }
      ts.forEachChild(node, collectNamedDeclarations);
    };
    collectNamedDeclarations(sourceFile);
  }
  for (const [sourceFile, statement] of namedDeclarations) {
    let namedType;
    try {
      namedType = checker.getTypeAtLocation(statement.name);
    } catch {
      throw new WriteOwnerError(
        "RF_GATE_MUTATION_OWNER_INVALID",
        `candidate-type-resolution:${canonicalSourceRef(scanRoot, sourceFile.fileName)}#${statement.name.text}`,
      );
    }
    for (const property of checker.getPropertiesOfType(namedType)) {
      registerExpandedMember(sourceFile, statement.name.text, property);
    }
  }
  for (const seed of REQUIRED_MUTATION_SEEDS) {
    if (!candidates.has(seed)) throw new WriteOwnerError("RF_GATE_MUTATION_OWNER_INVALID", `seed-missing:${seed}`);
  }
  const declaredSinks = new Set(input.projection.mutationFamilies.flatMap((row) => row.sinkSymbols));
  const declarationFindings = [
    ...[...candidates].filter((key) => !declaredSinks.has(key)).map((key) => `sink-unregistered:${key}`),
    ...[...declaredSinks].filter((key) => !candidates.has(key)).map((key) => `sink-undiscovered:${key}`),
  ];

  const keysForSymbol = (rawSymbol) => {
    if (rawSymbol === undefined) return [];
    let symbol = rawSymbol;
    if ((symbol.flags & ts.SymbolFlags.Alias) !== 0) {
      try {
        symbol = checker.getAliasedSymbol(symbol);
      } catch {
        throw new WriteOwnerError("RF_GATE_MUTATION_OWNER_INVALID", "candidate-alias-resolution");
      }
    }
    const direct = symbolKeys.get(symbol);
    if (direct !== undefined) return [...direct];
    const output = new Set();
    for (const declaration of symbol.declarations ?? []) {
      const key = declarationKey.get(declaration);
      if (key !== undefined) output.add(key);
    }
    return [...output];
  };
  const keysForExpression = (expression) => {
    const output = new Set();
    const location = ts.isPropertyAccessExpression(expression) ? expression.name : expression;
    for (const key of keysForSymbol(checker.getSymbolAtLocation(location))) output.add(key);
    let type;
    try {
      type = checker.getTypeAtLocation(expression);
    } catch {
      return [...output];
    }
    for (const signature of type.getCallSignatures()) {
      const declaration = signature.getDeclaration();
      const key = declaration === undefined ? undefined : declarationKey.get(declaration);
      if (key !== undefined) output.add(key);
      for (const nested of keysForSymbol(declaration?.symbol)) output.add(nested);
    }
    if (output.size > 1) {
      throw new WriteOwnerError(
        "RF_GATE_MUTATION_OWNER_INVALID",
        `candidate-ambiguous:${[...output].sort().join("|")}`,
      );
    }
    return [...output];
  };
  const portKeysForExpression = (expression) => {
    const output = new Set();
    let type;
    try {
      type = checker.getTypeAtLocation(expression);
    } catch {
      return [];
    }
    for (const property of checker.getPropertiesOfType(type)) {
      if (!SEMANTIC_MUTATION_VERBS.has(property.name)) continue;
      for (const key of keysForSymbol(property)) output.add(key);
    }
    return [...output];
  };
  const projectionRoots = [...input.projection.productionRoots, ...input.projection.platformRoots];
  const projectionRootByName = new Map(projectionRoots.map((row) => [row.root, row]));
  const rootFromSourceRef = (sourceRef) => sourceRef.slice("packages/sdk/src/".length).split("/")[0];
  const canonicalSinkOwner = (sinkSymbol) => {
    const sourceRef = sinkSymbol.split("#", 1)[0];
    const owner = projectionRootByName.get(rootFromSourceRef(sourceRef));
    if (owner === undefined) throw new WriteOwnerError("RF_GATE_MUTATION_OWNER_INVALID", `sink-owner:${sinkSymbol}`);
    return owner;
  };
  const canonicalSinkOwnerItem = (sinkSymbol) => canonicalSinkOwner(sinkSymbol).ownerItem;
  const canonicalSinkOwnerRoot = (sinkSymbol) => canonicalSinkOwner(sinkSymbol).root;
  for (const sink of candidates) canonicalSinkOwner(sink);

  const resolvedSymbol = (node) => {
    let symbol = checker.getSymbolAtLocation(node);
    if (symbol !== undefined && (symbol.flags & ts.SymbolFlags.Alias) !== 0) {
      try {
        symbol = checker.getAliasedSymbol(symbol);
      } catch {
        return undefined;
      }
    }
    return symbol;
  };
  const typeResolution = (type, seen = new Set()) => {
    if (seen.has(type)) return { typeText: checker.typeToString(type), ownerShaped: false, resolved: false };
    const nextSeen = new Set(seen);
    nextSeen.add(type);
    const typeText = checker.typeToString(type);
    const symbols = [];
    if (type.aliasSymbol !== undefined) symbols.push(type.aliasSymbol);
    const symbol = type.getSymbol();
    if (symbol !== undefined) symbols.push(symbol);
    const ownerShaped = symbols.some((candidate) => MUTATION_OWNER_TYPE.test(candidate.getName()))
      || /(?:^|[<|&,( ])(?:[A-Za-z_$][A-Za-z0-9_$]*\.)*[A-Za-z_$][A-Za-z0-9_$]*(?:Port|Repository|Store|Ledger|Queue|Writer|Authority|Guard)(?:V[1-9][0-9]*)?(?=$|[>\]|&,) ])/u.test(typeText);
    if (type.isUnionOrIntersection()) {
      for (const member of type.types) {
        const resolution = typeResolution(member, nextSeen);
        if (resolution.resolved) return { typeText, ownerShaped, resolved: true };
      }
    }
    const resolved = symbols.some((candidate) => (candidate.declarations?.length ?? 0) > 0);
    return { typeText, ownerShaped, resolved };
  };
  const typeNodeResolution = (typeNode) => {
    const typeText = typeNode.getText();
    let ownerShaped = false;
    let resolved = false;
    const visit = (node) => {
      if (ts.isTypeReferenceNode(node) || ts.isExpressionWithTypeArguments(node)) {
        const location = ts.isTypeReferenceNode(node) ? node.typeName : node.expression;
        const name = location.getText();
        if (MUTATION_OWNER_TYPE.test(name.split(".").at(-1) ?? name)) {
          ownerShaped = true;
          const symbol = resolvedSymbol(location);
          if ((symbol?.declarations?.length ?? 0) > 0) resolved = true;
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(typeNode);
    return { typeText, ownerShaped, resolved };
  };
  const indexedMutationName = (typeNode) => {
    if (!ts.isIndexedAccessTypeNode(typeNode) || !ts.isLiteralTypeNode(typeNode.indexType)) return undefined;
    const literal = typeNode.indexType.literal;
    return ts.isStringLiteral(literal) || ts.isNoSubstitutionTemplateLiteral(literal)
      ? literal.text : undefined;
  };
  const typeHasMutationMember = (type) => checker.getPropertiesOfType(type).some((property) => {
    if (!SEMANTIC_MUTATION_VERBS.has(property.name)) return false;
    try {
      return checker.getTypeOfSymbolAtLocation(property, property.valueDeclaration ?? property.declarations?.[0])
        .getCallSignatures().length > 0;
    } catch {
      throw new WriteOwnerError("RF_GATE_MUTATION_OWNER_INVALID", "candidate-member-type-resolution");
    }
  });
  const resolveMutationKeys = ({
    expression, symbol, type, typeNode, mutationName, usage, includePort = false,
  }) => {
    const output = new Set();
    if (expression !== undefined) {
      for (const key of keysForExpression(expression)) output.add(key);
      if (includePort) for (const key of portKeysForExpression(expression)) output.add(key);
    }
    for (const key of keysForSymbol(symbol)) output.add(key);
    if (type !== undefined) {
      for (const signature of type.getCallSignatures()) {
        const declaration = signature.getDeclaration();
        const key = declaration === undefined ? undefined : declarationKey.get(declaration);
        if (key !== undefined) output.add(key);
        for (const nested of keysForSymbol(declaration?.symbol)) output.add(nested);
      }
      if (includePort) {
        for (const property of checker.getPropertiesOfType(type)) {
          if (!SEMANTIC_MUTATION_VERBS.has(property.name)) continue;
          for (const key of keysForSymbol(property)) output.add(key);
        }
      }
    }
    if (!includePort && output.size > 1) {
      throw new WriteOwnerError(
        "RF_GATE_MUTATION_OWNER_INVALID",
        `candidate-${usage}-ambiguous:${[...output].sort().join("|")}`,
      );
    }
    let inspectedType = type;
    let resolution = typeNode === undefined ? undefined : typeNodeResolution(typeNode);
    if (resolution === undefined && expression !== undefined) {
      const subject = ts.isPropertyAccessExpression(expression) ? expression.expression : expression;
      try {
        inspectedType = checker.getTypeAtLocation(subject);
        resolution = typeResolution(inspectedType);
      } catch {
        throw new WriteOwnerError("RF_GATE_MUTATION_OWNER_INVALID", `candidate-${usage}-type-resolution`);
      }
    }
    if (resolution === undefined && type !== undefined) resolution = typeResolution(type);
    const property = expression !== undefined && ts.isPropertyAccessExpression(expression)
      ? expression.name.text : undefined;
    const declaredMutationName = typeNode === undefined ? undefined : indexedMutationName(typeNode);
    const semanticName = property !== undefined && SEMANTIC_MUTATION_VERBS.has(property)
      || mutationName !== undefined && SEMANTIC_MUTATION_VERBS.has(mutationName)
      || declaredMutationName !== undefined && SEMANTIC_MUTATION_VERBS.has(declaredMutationName);
    const mutationShaped = resolution?.ownerShaped === true && (semanticName
      || inspectedType !== undefined && (includePort || typeNode !== undefined || mutationName !== undefined)
        && typeHasMutationMember(inspectedType))
      || includePort && resolution?.ownerShaped === true && !resolution.resolved;
    if (output.size === 0 && mutationShaped) {
      const node = expression ?? typeNode ?? symbol?.valueDeclaration ?? symbol?.declarations?.[0];
      const typeText = resolution?.typeText ?? mutationName ?? declaredMutationName ?? "candidate";
      const detail = node === undefined
        ? typeText
        : `${canonicalSourceRef(scanRoot, node.getSourceFile().fileName)}#${topLevelName(node)}#${typeText}`;
      throw new WriteOwnerError("RF_GATE_MUTATION_OWNER_INVALID", `candidate-${usage}-unresolved:${detail}`);
    }
    return [...output];
  };
  const mutationKeysForExpression = (expression, usage, includePort = false) => {
    return resolveMutationKeys({ expression, usage, includePort });
  };
  const declarationRootsForExpression = (expression) => {
    const output = new Set();
    const location = ts.isPropertyAccessExpression(expression) ? expression.name : expression;
    const symbol = resolvedSymbol(location);
    const declarations = [...(symbol?.declarations ?? [])];
    try {
      for (const signature of checker.getTypeAtLocation(expression).getCallSignatures()) {
        const declaration = signature.getDeclaration();
        if (declaration !== undefined) declarations.push(declaration);
      }
    } catch {
      return output;
    }
    for (const declaration of declarations) {
      const fileName = declaration.getSourceFile().fileName;
      const rel = relative(scanRoot, fileName).replaceAll("\\", "/");
      if (rel !== "" && rel !== ".." && !rel.startsWith("../")) output.add(rel.split("/")[0]);
    }
    return output;
  };
  const unwrapExpression = (expression) => {
    let current = expression;
    while (ts.isParenthesizedExpression(current) || ts.isAsExpression(current)
      || ts.isTypeAssertionExpression(current) || ts.isNonNullExpression(current)
      || ts.isSatisfiesExpression(current)) {
      current = current.expression;
    }
    return current;
  };
  const hasLocalFunctionBody = (expression) => {
    const current = unwrapExpression(expression);
    if (ts.isArrowFunction(current) || ts.isFunctionExpression(current)) return true;
    if (ts.isCallExpression(current) && current.arguments.length === 1
      && (current.expression.getText() === "Object.freeze" || current.expression.getText() === "Object.seal"
        || current.expression.getText() === "Object.preventExtensions")) {
      return hasLocalFunctionBody(current.arguments[0]);
    }
    if (!ts.isIdentifier(current)) return false;
    const symbol = resolvedSymbol(current);
    return (symbol?.declarations ?? []).some((declaration) => {
      if (ts.isFunctionDeclaration(declaration)) return declaration.body !== undefined;
      if (ts.isVariableDeclaration(declaration) && declaration.initializer !== undefined) {
        return hasLocalFunctionBody(declaration.initializer);
      }
      return false;
    });
  };
  const symbolHasLocalFunctionBody = (symbol) => (symbol?.declarations ?? []).some((declaration) =>
    ts.isFunctionDeclaration(declaration) && declaration.body !== undefined
      || ts.isVariableDeclaration(declaration) && declaration.initializer !== undefined
        && hasLocalFunctionBody(declaration.initializer));
  const isLocallyConstructedPort = (expression) => {
    const current = unwrapExpression(expression);
    if (!ts.isIdentifier(current)) return false;
    const symbol = resolvedSymbol(current);
    return (symbol?.declarations ?? []).some((declaration) => {
      if (!ts.isVariableDeclaration(declaration) || declaration.initializer === undefined) return false;
      const initializer = unwrapExpression(declaration.initializer);
      if (ts.isObjectLiteralExpression(initializer)) return true;
      if (ts.isCallExpression(initializer) && initializer.arguments.length === 1
        && (initializer.expression.getText() === "Object.freeze" || initializer.expression.getText() === "Object.seal"
          || initializer.expression.getText() === "Object.preventExtensions")) {
        return ts.isObjectLiteralExpression(unwrapExpression(initializer.arguments[0]));
      }
      return false;
    });
  };
  const contextualObjectType = (object) => {
    let parent = object.parent;
    if (ts.isAsExpression(parent) || ts.isTypeAssertionExpression(parent) || ts.isSatisfiesExpression(parent)) {
      return checker.getTypeFromTypeNode(parent.type);
    }
    while (parent !== undefined && !ts.isFunctionLike(parent) && !ts.isSourceFile(parent)) parent = parent.parent;
    if (parent !== undefined && ts.isFunctionLike(parent)) {
      const signature = checker.getSignatureFromDeclaration(parent);
      if (signature !== undefined && parent.type !== undefined) return checker.getReturnTypeOfSignature(signature);
    }
    return checker.getContextualType(object);
  };
  const contextualValueType = (expression) => {
    const contextual = checker.getContextualType(expression);
    if (contextual !== undefined) return contextual;
    let current = expression;
    while (current.parent !== undefined && (ts.isParenthesizedExpression(current.parent)
      || ts.isAsExpression(current.parent) || ts.isTypeAssertionExpression(current.parent)
      || ts.isNonNullExpression(current.parent) || ts.isSatisfiesExpression(current.parent))) {
      current = current.parent;
    }
    const parent = current.parent;
    if (ts.isVariableDeclaration(parent) && parent.initializer === current && parent.type !== undefined) {
      return checker.getTypeFromTypeNode(parent.type);
    }
    if (ts.isBinaryExpression(parent) && parent.right === current
      && parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
      && parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      return checker.getTypeAtLocation(parent.left);
    }
    if (ts.isReturnStatement(parent)) {
      let owner = parent.parent;
      while (owner !== undefined && !ts.isFunctionLike(owner) && !ts.isSourceFile(owner)) owner = owner.parent;
      if (owner !== undefined && ts.isFunctionLike(owner)) {
        const signature = checker.getSignatureFromDeclaration(owner);
        if (signature !== undefined) return checker.getReturnTypeOfSignature(signature);
      }
    }
    return undefined;
  };
  const contextualValueTypeNode = (expression) => {
    let current = expression;
    while (current.parent !== undefined && (ts.isParenthesizedExpression(current.parent)
      || ts.isAsExpression(current.parent) || ts.isTypeAssertionExpression(current.parent)
      || ts.isNonNullExpression(current.parent) || ts.isSatisfiesExpression(current.parent))) {
      const parent = current.parent;
      if ((ts.isAsExpression(parent) || ts.isTypeAssertionExpression(parent)
        || ts.isSatisfiesExpression(parent)) && parent.type !== undefined) return parent.type;
      current = parent;
    }
    const parent = current.parent;
    if (ts.isVariableDeclaration(parent) && parent.initializer === current) return parent.type;
    if (ts.isReturnStatement(parent)) {
      let owner = parent.parent;
      while (owner !== undefined && !ts.isFunctionLike(owner) && !ts.isSourceFile(owner)) owner = owner.parent;
      if (owner !== undefined && ts.isFunctionLike(owner)) return owner.type;
    }
    return undefined;
  };
  const edges = new Map();
  const addEdge = (sourceFile, node, sinkSymbol, mode) => {
    const sourceRef = canonicalSourceRef(scanRoot, sourceFile.fileName);
    const key = `${sourceRef}#${topLevelName(node)}#${sinkSymbol}#${mode}`;
    edges.set(key, Object.freeze({ key, sourceRef, sinkSymbol, mode }));
  };
  for (const [sourceFile, member, key] of concreteDeclarations) addEdge(sourceFile, member, key, "implementation");

  for (const fileName of rootNames) {
    const sourceFile = program.getSourceFile(fileName);
    if (sourceFile === undefined) continue;
    const sourceRef = canonicalSourceRef(scanRoot, sourceFile.fileName);
    const sourceRoot = rootFromSourceRef(sourceRef);
    const exportedSymbols = new Set();
    const moduleSymbol = checker.getSymbolAtLocation(sourceFile);
    for (const exported of moduleSymbol === undefined ? [] : checker.getExportsOfModule(moduleSymbol)) {
      exportedSymbols.add(exported);
      if ((exported.flags & ts.SymbolFlags.Alias) !== 0) {
        try {
          exportedSymbols.add(checker.getAliasedSymbol(exported));
        } catch {
          throw new WriteOwnerError("RF_GATE_MUTATION_OWNER_INVALID", `export-alias-unresolved:${sourceRef}`);
        }
      }
    }
    const isModuleExportedSymbol = (symbol) => symbol !== undefined && exportedSymbols.has(symbol);
    const isModuleExportedDeclaration = (node) => {
      const declaration = topLevelDeclaration(node);
      if (ts.isVariableStatement(declaration)) {
        return declaration.declarationList.declarations.some((variable) =>
          ts.isIdentifier(variable.name) && isModuleExportedSymbol(resolvedSymbol(variable.name)));
      }
      if ((ts.isFunctionDeclaration(declaration) || ts.isClassDeclaration(declaration)
        || ts.isInterfaceDeclaration(declaration) || ts.isTypeAliasDeclaration(declaration)
        || ts.isEnumDeclaration(declaration)) && declaration.name !== undefined) {
        return isModuleExportedSymbol(resolvedSymbol(declaration.name));
      }
      return false;
    };
    const isModuleExportedVariable = (node) => ts.isIdentifier(node.name)
      && isModuleExportedSymbol(resolvedSymbol(node.name));
    const exportedBinding = (expression) => {
      let current = unwrapExpression(expression);
      while (ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current)) {
        current = unwrapExpression(current.expression);
      }
      return ts.isIdentifier(current) && isModuleExportedSymbol(resolvedSymbol(current));
    };
    const identityArgumentIndexes = (call, seen = new Set()) => {
      const calleeText = call.expression.getText();
      if ((calleeText === "Object.freeze" || calleeText === "Object.seal"
        || calleeText === "Object.preventExtensions") && call.arguments.length === 1) return [0];
      const callee = unwrapExpression(call.expression);
      const symbol = ts.isIdentifier(callee) || ts.isPropertyAccessExpression(callee)
        ? resolvedSymbol(ts.isPropertyAccessExpression(callee) ? callee.name : callee)
        : undefined;
      if (symbol === undefined || seen.has(symbol)) return [];
      const nextSeen = new Set(seen);
      nextSeen.add(symbol);
      const functionLikes = [];
      for (const declaration of symbol.declarations ?? []) {
        if (ts.isFunctionDeclaration(declaration) && declaration.body !== undefined) functionLikes.push(declaration);
        if (ts.isVariableDeclaration(declaration) && declaration.initializer !== undefined) {
          const initializer = unwrapExpression(declaration.initializer);
          if (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer)) functionLikes.push(initializer);
        }
      }
      const proven = new Set();
      for (const fn of functionLikes) {
        const parameterSymbols = fn.parameters.map((parameter) =>
          ts.isIdentifier(parameter.name) ? resolvedSymbol(parameter.name) : undefined);
        const parameterIndexFor = (expression) => {
          const current = unwrapExpression(expression);
          if (ts.isIdentifier(current)) {
            const target = resolvedSymbol(current);
            return parameterSymbols.findIndex((candidate) => candidate !== undefined && candidate === target);
          }
          if (ts.isCallExpression(current)) {
            const indexes = identityArgumentIndexes(current, nextSeen);
            const mapped = new Set();
            for (const index of indexes) {
              const argument = current.arguments[index];
              if (argument === undefined) return -1;
              const outerIndex = parameterIndexFor(argument);
              if (outerIndex < 0) return -1;
              mapped.add(outerIndex);
            }
            return mapped.size === 1 ? [...mapped][0] : -1;
          }
          return -1;
        };
        const returns = [];
        if (ts.isArrowFunction(fn) && !ts.isBlock(fn.body)) {
          returns.push(fn.body);
        } else {
          const collectReturns = (node) => {
            if (node !== fn && ts.isFunctionLike(node)) return;
            if (ts.isReturnStatement(node)) {
              if (node.expression !== undefined) returns.push(node.expression);
              return;
            }
            ts.forEachChild(node, collectReturns);
          };
          collectReturns(fn.body);
        }
        if (returns.length === 0) continue;
        const indexes = returns.map(parameterIndexFor);
        if (indexes.some((index) => index < 0) || new Set(indexes).size !== 1) continue;
        proven.add(indexes[0]);
      }
      return proven.size === 1 ? [...proven] : [];
    };
    const collectDelegatedKeys = (rootNode) => {
      const output = new Set();
      const collect = (node) => {
        const current = ts.isExpression(node) ? unwrapExpression(node) : node;
        if (ts.isArrowFunction(current) || ts.isFunctionExpression(current)
          || ts.isMethodDeclaration(current) || ts.isClassExpression(current)) return;
        if (ts.isIdentifier(current) || ts.isPropertyAccessExpression(current)
          || ts.isElementAccessExpression(current)) {
          if (!isDeclarationName(current) && !isCallableObservation(current) && !hasLocalFunctionBody(current)
            && !isLocallyConstructedPort(current)) {
            for (const key of mutationKeysForExpression(current, "delegate", true)) output.add(key);
          }
          return;
        }
        if (ts.isObjectLiteralExpression(current)) {
          for (const property of current.properties) {
            if (ts.isPropertyAssignment(property)) collect(property.initializer);
            else if (ts.isShorthandPropertyAssignment(property)) collect(property.name);
            else if (ts.isSpreadAssignment(property)) collect(property.expression);
          }
          return;
        }
        if (ts.isArrayLiteralExpression(current)) {
          for (const element of current.elements) collect(element);
          return;
        }
        if (ts.isConditionalExpression(current)) {
          collect(current.whenTrue);
          collect(current.whenFalse);
          return;
        }
        if (ts.isCallExpression(current)) {
          for (const index of identityArgumentIndexes(current)) {
            const argument = current.arguments[index];
            if (argument !== undefined) collect(argument);
          }
        }
      };
      collect(rootNode);
      return output;
    };
    const visit = (node) => {
      if (ts.isElementAccessExpression(node) && node.argumentExpression !== undefined
        && !ts.isStringLiteral(node.argumentExpression)
        && !ts.isNoSubstitutionTemplateLiteral(node.argumentExpression)
        && portKeysForExpression(node.expression).length > 0) {
        throw new WriteOwnerError("RF_GATE_MUTATION_OWNER_INVALID", "candidate-computed-property");
      }
      if (ts.isCallExpression(node)) {
        if (ts.isPropertyAccessExpression(node.expression)
          && (node.expression.name.text === "call" || node.expression.name.text === "apply")) {
          const mode = node.expression.name.text === "call" ? "call-bound" : "apply-bound";
          for (const key of mutationKeysForExpression(node.expression.expression, mode)) {
            addEdge(sourceFile, node, key, mode);
          }
        } else {
          const keys = mutationKeysForExpression(node.expression, "call");
          for (const key of keys) addEdge(sourceFile, node, key, "call");
        }
        const destinationRoots = declarationRootsForExpression(node.expression);
        if (sourceRoot === "composition" || [...destinationRoots].some((root) => root !== sourceRoot)) {
          for (const argument of node.arguments) {
            for (const key of collectDelegatedKeys(argument)) addEdge(sourceFile, node, key, "delegate");
          }
        }
      }
      const expressionLike = ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)
        || ts.isElementAccessExpression(node) || ts.isAsExpression(node) || ts.isParenthesizedExpression(node);
      if (expressionLike && !isDeclarationName(node) && !isCallTarget(node)
        && !isCallableObservation(node) && isCaptureUse(node)) {
        for (const key of mutationKeysForExpression(node, "capture")) addEdge(sourceFile, node, key, "capture");
      }
      if (sourceRoot === "composition" && ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)
        && node.initializer !== undefined && ts.isCallExpression(unwrapExpression(node.initializer))) {
        const initializer = unwrapExpression(node.initializer);
        const callee = ts.isCallExpression(initializer) ? initializer.expression.getText() : "";
        if (callee.endsWith("bind") || callee.endsWith("bindMethod") || callee.endsWith("ownMethod")
          || callee.endsWith("captureMethod") || callee.endsWith("captureOptionalMethod")) {
          for (const key of resolveMutationKeys({
            expression: node.name,
            type: node.type === undefined ? checker.getTypeAtLocation(node.name) : checker.getTypeFromTypeNode(node.type),
            typeNode: node.type,
            usage: "delegate",
            includePort: true,
          })) addEdge(sourceFile, node, key, "delegate");
        }
      }
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined
        && hasLocalFunctionBody(node.initializer)) {
        for (const key of resolveMutationKeys({
          expression: node.name,
          type: node.type === undefined ? checker.getTypeAtLocation(node.name) : checker.getTypeFromTypeNode(node.type),
          typeNode: node.type,
          usage: "implementation",
        })) addEdge(sourceFile, node, key, "implementation");
      }
      if (ts.isClassDeclaration(node)) {
        const implementedTypes = (node.heritageClauses ?? [])
          .filter((clause) => clause.token === ts.SyntaxKind.ImplementsKeyword)
          .flatMap((clause) => clause.types.map((typeNode) => ({
            typeNode,
            type: checker.getTypeAtLocation(typeNode),
          })));
        for (const member of node.members) {
          if (!ts.isMethodDeclaration(member) || member.body === undefined) continue;
          const name = memberText(member.name);
          if (name === undefined) continue;
          for (const implemented of implementedTypes) {
            const property = checker.getPropertyOfType(implemented.type, name);
            const propertyType = property === undefined
              ? undefined : checker.getTypeOfSymbolAtLocation(property, member);
            for (const key of resolveMutationKeys({
              symbol: property,
              type: propertyType,
              typeNode: implemented.typeNode,
              mutationName: name,
              usage: "implementation",
            })) {
              addEdge(sourceFile, member, key, "implementation");
            }
          }
        }
      }
      if (ts.isNewExpression(node)) {
        const targetType = contextualValueType(node);
        if (targetType !== undefined) {
          const targetTypeNode = contextualValueTypeNode(node);
          const constructor = unwrapExpression(node.expression);
          const symbol = ts.isIdentifier(constructor) || ts.isPropertyAccessExpression(constructor)
            ? resolvedSymbol(ts.isPropertyAccessExpression(constructor) ? constructor.name : constructor)
            : undefined;
          for (const declaration of symbol?.declarations ?? []) {
            if (!ts.isClassDeclaration(declaration) && !ts.isClassExpression(declaration)) continue;
            const explicitlyTyped = (declaration.heritageClauses ?? [])
              .some((clause) => clause.token === ts.SyntaxKind.ImplementsKeyword);
            if (explicitlyTyped) continue;
            for (const member of declaration.members) {
              if (!ts.isMethodDeclaration(member) || member.body === undefined) continue;
              const name = memberText(member.name);
              if (name === undefined) continue;
              const property = checker.getPropertyOfType(targetType, name);
              const propertyType = property === undefined
                ? undefined : checker.getTypeOfSymbolAtLocation(property, member);
              for (const key of resolveMutationKeys({
                symbol: property,
                type: propertyType,
                typeNode: targetTypeNode,
                mutationName: name,
                usage: "implementation",
              })) {
                addEdge(sourceFile, member, key, "implementation");
              }
            }
          }
        }
      }
      if (ts.isObjectLiteralExpression(node)) {
        const contextual = contextualObjectType(node);
        if (contextual !== undefined) {
          const contextualTypeNode = contextualValueTypeNode(node);
          for (const propertyNode of node.properties) {
            const name = memberText(propertyNode.name);
            const localBody = ts.isMethodDeclaration(propertyNode) && propertyNode.body !== undefined
              || ts.isPropertyAssignment(propertyNode) && hasLocalFunctionBody(propertyNode.initializer)
              || ts.isShorthandPropertyAssignment(propertyNode)
                && symbolHasLocalFunctionBody(checker.getShorthandAssignmentValueSymbol(propertyNode));
            if (!localBody) continue;
            const property = name === undefined ? undefined : checker.getPropertyOfType(contextual, name);
            const propertyType = property === undefined
              ? undefined : checker.getTypeOfSymbolAtLocation(property, propertyNode);
            const keys = resolveMutationKeys({
              symbol: property,
              type: propertyType,
              typeNode: contextualTypeNode,
              mutationName: name,
              usage: "implementation",
            });
            if (keys.length === 0) continue;
            for (const key of keys) addEdge(sourceFile, propertyNode, key, "implementation");
          }
        }
      }
      if (ts.isReturnStatement(node) && node.expression !== undefined
        && (sourceRoot === "composition" || isModuleExportedDeclaration(node))) {
        for (const key of collectDelegatedKeys(node.expression)) {
          addEdge(sourceFile, node, key, "delegate");
        }
      }
      if (ts.isVariableDeclaration(node) && node.initializer !== undefined && isModuleExportedVariable(node)) {
        const initializer = unwrapExpression(node.initializer);
        const delegatedExpression = ts.isArrowFunction(initializer) && !ts.isBlock(initializer.body)
          ? initializer.body
          : !ts.isArrowFunction(initializer) && !ts.isFunctionExpression(initializer)
            ? initializer
            : undefined;
        if (delegatedExpression !== undefined) {
          for (const key of collectDelegatedKeys(delegatedExpression)) {
            addEdge(sourceFile, node, key, "delegate");
          }
        }
      }
      if (ts.isBinaryExpression(node)
        && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
        && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
        && exportedBinding(node.left)) {
        for (const key of collectDelegatedKeys(node.right)) addEdge(sourceFile, node, key, "delegate");
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }

  const edgeFindings = [];
  const assignments = [];
  const authorityCounts = new Map(input.projection.mutationFamilies.map((row) => [row.family, 0]));
  for (const edge of [...edges.values()].sort((left, right) => left.key.localeCompare(right.key))) {
    const matching = input.projection.mutationFamilies.filter((row) => {
      if (!row.sinkSymbols.includes(edge.sinkSymbol)) return false;
      if ((edge.mode === "implementation" || edge.mode === "delegate")
        && row.ownerItem !== canonicalSinkOwnerItem(edge.sinkSymbol)) return false;
      const writer = row.writerBoundaries.some((boundary) => boundaryMatches(boundary, edge.sourceRef));
      const adapter = row.adapterImplementationBoundaries.some((boundary) => boundaryMatches(boundary, edge.sourceRef));
      const delegated = row.delegationBoundaries.some((boundary) => boundaryMatches(boundary, edge.sourceRef));
      if (edge.mode === "delegate") return delegated;
      if (edge.mode === "implementation") return writer || adapter;
      return writer;
    });
    if (matching.length !== 1) {
      edgeFindings.push(`edge-owner-${matching.length}:${edge.key}`);
      continue;
    }
    assignments.push(Object.freeze({ ...edge, family: matching[0].family, ownerItem: matching[0].ownerItem }));
    if (edge.mode !== "delegate") {
      authorityCounts.set(matching[0].family, (authorityCounts.get(matching[0].family) ?? 0) + 1);
    }
  }
  for (const [family, count] of authorityCounts) {
    if (count === 0) edgeFindings.push(`family-authority-missing:${family}`);
  }
  return Object.freeze({
    sourceCount: rootNames.length,
    candidateCount: candidates.size,
    edgeCount: edges.size,
    findings: Object.freeze([...declarationFindings, ...edgeFindings].sort()),
    edges: Object.freeze([...edges.values()].sort((left, right) => left.key.localeCompare(right.key))),
    assignments: Object.freeze(assignments.sort((left, right) => left.key.localeCompare(right.key))),
  });
}

function parseArgv(argv) {
  let graph = DEFAULT_GRAPH;
  let scan = DEFAULT_SCAN;
  let architecture = ARCHITECTURE_PATH;
  let tsconfig = TYPECHECK_PATH;
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === "--graph") {
      graph = argv[index + 1] ?? graph;
      index += 1;
      continue;
    }
    if (flag === "--scan") {
      scan = argv[index + 1] ?? scan;
      index += 1;
      continue;
    }
    if (flag === "--architecture") {
      architecture = argv[index + 1] ?? architecture;
      index += 1;
      continue;
    }
    if (flag === "--tsconfig") {
      tsconfig = argv[index + 1] ?? tsconfig;
      index += 1;
    }
  }
  return { graph, scan, architecture, tsconfig };
}

function main() {
  const { graph, scan, architecture, tsconfig } = parseArgv(process.argv.slice(2));
  const file = JSON.parse(readFileSync(resolve(ROOT, graph), "utf8"));
  const caseResults = evaluateWriteOwnerCases(file);
  const failedCases = caseResults.filter((row) => !row.ok);
  const parsed = parseWriteOwnerGraph(file);
  const bypasses = scanProductionWriters(resolve(ROOT, scan), parsed.allowlist);
  const projection = parseRfProductionOwnership(readFileSync(resolve(ROOT, architecture), "utf8"));
  const mutation = scanMutationAuthority({
    scanRoot: resolve(ROOT, scan),
    projection,
    tsconfigPath: resolve(ROOT, tsconfig),
  });
  if (failedCases.length > 0 || bypasses.length > 0 || mutation.findings.length > 0) {
    for (const row of failedCases) {
      process.stderr.write(`${row.id} expected ${JSON.stringify(row.expected)} got ${JSON.stringify(row.actual)}\n`);
    }
    for (const row of bypasses) {
      process.stderr.write(`WRITE_OWNER_BYPASS ${row.from} ${row.importedName}\n`);
    }
    for (const finding of mutation.findings) process.stderr.write(`RF_GATE_MUTATION_OWNER_INVALID ${finding}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(`WRITE_OWNER_OK cases=${caseResults.length} sources=${mutation.sourceCount} candidates=${mutation.candidateCount} edges=${mutation.edgeCount} scan=clean\n`);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}

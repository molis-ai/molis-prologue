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
const SOURCE_EXT = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".mjs", ".cjs"]);
const SKIP_DIRS = new Set([".generated", "coverage", "dist", "node_modules", "target"]);

export class WriteOwnerError extends Error {
  /**
   * @param {"WRITE_OWNER_BYPASS" | "WRITE_OWNER_GRAPH_INVALID"} code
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
    if (SKIP_DIRS.has(name)) continue;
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

function parseArgv(argv) {
  let graph = DEFAULT_GRAPH;
  let scan = DEFAULT_SCAN;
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
    }
  }
  return { graph, scan };
}

function main() {
  const { graph, scan } = parseArgv(process.argv.slice(2));
  const file = JSON.parse(readFileSync(resolve(ROOT, graph), "utf8"));
  const caseResults = evaluateWriteOwnerCases(file);
  const failedCases = caseResults.filter((row) => !row.ok);
  const parsed = parseWriteOwnerGraph(file);
  const bypasses = scanProductionWriters(resolve(ROOT, scan), parsed.allowlist);
  if (failedCases.length > 0 || bypasses.length > 0) {
    for (const row of failedCases) {
      process.stderr.write(`${row.id} expected ${JSON.stringify(row.expected)} got ${JSON.stringify(row.actual)}\n`);
    }
    for (const row of bypasses) {
      process.stderr.write(`WRITE_OWNER_BYPASS ${row.from} ${row.importedName}\n`);
    }
    process.exitCode = 1;
    return;
  }
  process.stdout.write(`WRITE_OWNER_OK cases=${caseResults.length} scan=clean\n`);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}

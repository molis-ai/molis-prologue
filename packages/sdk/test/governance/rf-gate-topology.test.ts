import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../../src", import.meta.url));

function sourceFiles(root: string): readonly string[] {
  const files: string[] = [];
  const visit = (directory: string): void => {
    if (!existsSync(directory)) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = `${directory}/${entry.name}`;
      if (entry.isDirectory()) visit(path);
      if (entry.isFile() && entry.name.endsWith(".ts")) files.push(path);
    }
  };
  visit(root);
  return Object.freeze(files.sort());
}

function parsedSpecifiers(file: string): readonly string[] {
  const parsed = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.ES2024, true);
  const output: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
      && node.moduleSpecifier
      && ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      output.push(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node)
      && node.expression.kind === ts.SyntaxKind.ImportKeyword
      && node.arguments[0]
      && ts.isStringLiteralLike(node.arguments[0])
    ) {
      output.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  return Object.freeze(output);
}

function moduleOf(file: string): string | undefined {
  const rel = relative(SRC, file).split(sep);
  return rel[0];
}

function isTestingPath(file: string): boolean {
  const rel = relative(SRC, file).split(sep);
  return rel[0] === "testing" || rel.includes("testing");
}

function targetModule(file: string, specifier: string): string | undefined {
  if (!specifier.startsWith(".")) return undefined;
  const resolved = resolve(dirname(file), specifier);
  const rel = relative(SRC, resolved);
  if (rel.startsWith("..") || rel === "") return undefined;
  return rel.split(sep)[0];
}

function productionEdges(): ReadonlyMap<string, ReadonlySet<string>> {
  const edges = new Map<string, Set<string>>();
  for (const file of sourceFiles(SRC)) {
    if (isTestingPath(file)) continue;
    const from = moduleOf(file);
    if (from === undefined || from === "testing") continue;
    if (!edges.has(from)) edges.set(from, new Set());
    for (const specifier of parsedSpecifiers(file)) {
      const to = targetModule(file, specifier);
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

describe("WO-ITEM-01-025 R-F Gate topology", () => {
  it("has no undeclared-exception flat production domain/application/ports", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(SRC)) {
      if (isTestingPath(file)) continue;
      const rel = relative(SRC, file).split(sep);
      if (rel.includes("extensions")) continue;
      if (rel.includes("core")) continue;
      if (rel[1] === "domain" || rel[1] === "application" || rel[1] === "ports") {
        offenders.push(rel.join("/"));
      }
    }
    expect(offenders).toEqual([]);
  });

  it("has no production multi-node SCC", () => {
    const sccs = stronglyConnected(productionEdges()).filter((scc) => scc.length > 1);
    expect(sccs).toEqual([]);
  });

  it("keeps foreign production off Admin Application and Domain deep paths", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(SRC)) {
      if (isTestingPath(file)) continue;
      const rel = relative(SRC, file).split(sep);
      if (rel[0] === "admin") continue;
      for (const specifier of parsedSpecifiers(file)) {
        if (
          specifier.includes("/admin/core/application/")
          || specifier.endsWith("/admin/core/application")
          || specifier.includes("/admin/core/domain/")
          || specifier.endsWith("/admin/core/domain")
        ) {
          offenders.push(`${rel.join("/")}: ${specifier}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps foreign production off Agent Domain deep paths", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(SRC)) {
      if (isTestingPath(file)) continue;
      const rel = relative(SRC, file).split(sep);
      if (rel[0] === "agent") continue;
      for (const specifier of parsedSpecifiers(file)) {
        if (specifier.includes("/agent/core/domain/") || specifier.endsWith("/agent/core/domain")) {
          offenders.push(`${rel.join("/")}: ${specifier}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps foreign production off Session Domain deep paths", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(SRC)) {
      if (isTestingPath(file)) continue;
      const rel = relative(SRC, file).split(sep);
      if (rel[0] === "session") continue;
      for (const specifier of parsedSpecifiers(file)) {
        if (specifier.includes("/session/core/domain/") || specifier.endsWith("/session/core/domain")) {
          offenders.push(`${rel.join("/")}: ${specifier}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps foreign production off every core domain/application deep path", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(SRC)) {
      if (isTestingPath(file)) continue;
      const from = moduleOf(file);
      if (from === undefined) continue;
      for (const specifier of parsedSpecifiers(file)) {
        if (!specifier.startsWith(".")) continue;
        const target = targetModule(file, specifier);
        if (target === undefined || target === from) continue;
        const resolved = relative(SRC, resolve(dirname(file), specifier)).split(sep);
        if (resolved[1] === "core" && (resolved[2] === "domain" || resolved[2] === "application")) {
          offenders.push(`${relative(SRC, file).split(sep).join("/")}: ${specifier}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

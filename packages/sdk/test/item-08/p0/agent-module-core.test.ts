import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../../../src", import.meta.url));
const AGENT = `${SRC}/agent`;
const CORE = `${AGENT}/core`;
const ADAPTERS = `${AGENT}/adapters`;
const KERNEL_ADMIN = resolve(SRC, "kernel/admin");
const RESOLUTION_OPTIONS: ts.CompilerOptions = Object.freeze({
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  target: ts.ScriptTarget.ES2024,
});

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

function parsedImports(file: string): readonly Readonly<{
  readonly specifier: string;
  readonly typeOnly: boolean;
}>[] {
  const parsed = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.ES2024, true);
  const output: Array<{ specifier: string; typeOnly: boolean }> = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)) {
      output.push({
        specifier: node.moduleSpecifier.text,
        typeOnly: node.importClause?.isTypeOnly === true,
      });
    } else if (
      ts.isExportDeclaration(node)
      && node.moduleSpecifier
      && ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      output.push({
        specifier: node.moduleSpecifier.text,
        typeOnly: node.isTypeOnly,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed);
  return Object.freeze(output);
}

function resolveSpecifier(file: string, specifier: string): string | undefined {
  return ts.resolveModuleName(specifier, file, RESOLUTION_OPTIONS, ts.sys).resolvedModule
    ?.resolvedFileName;
}

describe("WO-ITEM-08-014 Agent module-local core topology", () => {
  it("has core and adapter directories and no flat leftovers", () => {
    for (const path of [
      `${CORE}/domain`,
      `${CORE}/application/start-agent.ts`,
      `${CORE}/ports/file-port.ts`,
      `${CORE}/index.ts`,
      `${ADAPTERS}/file-port-input.ts`,
      `${ADAPTERS}/freeze-capabilities.ts`,
      `${ADAPTERS}/resolve-start-input.ts`,
    ]) {
      expect(existsSync(path), path).toBe(true);
    }
    for (const path of [
      `${AGENT}/domain`,
      `${AGENT}/application`,
      `${AGENT}/ports`,
      `${AGENT}/public`,
    ]) {
      expect(existsSync(path), path).toBe(false);
    }
  });

  it("keeps core free of kernel/admin, adapters, Host, Policy core, and Session public", () => {
    const joined = sourceFiles(CORE).map((path) => readFileSync(path, "utf8")).join("\n");
    expect(joined).toContain("decodeExactRefV1");
    expect(joined).toContain("encodeCanonicalExactRefV1");
    expect(joined).not.toContain("validateExactRef");
    expect(joined).not.toContain("canonicalExactRefBytes");
    expect(joined).not.toContain("/kernel/admin/");
    expect(joined).not.toContain("/session/public/");
    expect(joined).not.toContain("/policy/core/");
    expect(readFileSync(`${CORE}/index.ts`, "utf8")).not.toMatch(/export\s+\*/u);
    const offenders: string[] = [];
    for (const path of sourceFiles(CORE)) {
      for (const entry of parsedImports(path)) {
        if (!entry.specifier.startsWith(".")) continue;
        const target = resolveSpecifier(path, entry.specifier);
        if (target === undefined) continue;
        if (
          target.startsWith(`${KERNEL_ADMIN}/`)
          || target.startsWith(`${ADAPTERS}/`)
          || target.includes("/host/")
          || target.includes("/session/public/")
          || target.includes("/policy/core/")
        ) {
          offenders.push(`${path.slice(SRC.length + 1)}: ${entry.specifier}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps Policy fingerprint, Admin freeze, and Session-public resolver on the adapter side", () => {
    const filePort = readFileSync(`${ADAPTERS}/file-port-input.ts`, "utf8");
    const freeze = readFileSync(`${ADAPTERS}/freeze-capabilities.ts`, "utf8");
    const resolveStart = readFileSync(`${ADAPTERS}/resolve-start-input.ts`, "utf8");
    expect(filePort).toContain("fingerprintPolicyTarget");
    expect(filePort).toContain("/policy/core/");
    expect(freeze).toContain("/admin/core/index.js");
    expect(resolveStart).toContain("/session/public/");
    expect(resolveStart).toContain("requireExactRef");
    expect(filePort).not.toContain("validateExactRef");
    expect(filePort).not.toContain("/kernel/admin/");
  });
});

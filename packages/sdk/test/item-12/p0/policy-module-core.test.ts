import {
  existsSync,
  readFileSync,
  readdirSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../../../src", import.meta.url));
const POLICY = `${SRC}/policy`;
const CORE = `${POLICY}/core`;

function sourceFiles(root: string): readonly string[] {
  const files: string[] = [];
  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = `${directory}/${entry.name}`;
      if (entry.isDirectory()) visit(path);
      if (entry.isFile() && entry.name.endsWith(".ts")) files.push(path);
    }
  };
  visit(root);
  return Object.freeze(files.sort());
}

function moduleSpecifiers(source: string): readonly string[] {
  const specifiers: string[] = [];
  const pattern = /\bfrom\s+["']([^"']+)["']|\bimport\s*["']([^"']+)["']/gu;
  for (const match of source.matchAll(pattern)) {
    const value = match[1] ?? match[2];
    if (value !== undefined) specifiers.push(value);
  }
  return Object.freeze(specifiers);
}

describe("WO-ITEM-12-010 Policy module-local core topology", () => {
  it("has only real module-local core, adapter, and testing directories", () => {
    for (const path of [
      `${CORE}/domain`,
      `${CORE}/application`,
      `${CORE}/ports`,
      `${CORE}/index.ts`,
      `${POLICY}/adapters`,
      `${POLICY}/testing`,
    ]) {
      expect(existsSync(path), path).toBe(true);
    }
    for (const path of [
      `${POLICY}/domain`,
      `${POLICY}/application`,
      `${POLICY}/ports`,
      `${POLICY}/extensions`,
      `${POLICY}/public`,
      `${SRC}/testing/mock-policy.ts`,
      `${SRC}/testing/mock-sandbox-host.ts`,
      `${SRC}/testing/mock-policy-kit.ts`,
    ]) {
      expect(existsSync(path), path).toBe(false);
    }
    expect(readdirSync(POLICY).filter((entry) => entry.endsWith(".ts"))).toEqual([]);
  });

  it("keeps core dependencies inside Kernel and the Policy core", () => {
    for (const path of sourceFiles(CORE)) {
      const source = readFileSync(path, "utf8");
      for (const specifier of moduleSpecifiers(source)) {
        expect(specifier, `${path}: ${specifier}`).toMatch(/^\./u);
        const target = resolve(dirname(path), specifier);
        const allowed = target.startsWith(`${CORE}/`) || target.startsWith(`${SRC}/kernel/`);
        expect(allowed, `${path}: ${specifier} -> ${target}`).toBe(true);
      }
    }
  });

  it("routes foreign production consumers through the core index", () => {
    const offenders: string[] = [];
    for (const path of sourceFiles(SRC)) {
      if (path.startsWith(`${CORE}/`)) continue;
      const source = readFileSync(path, "utf8");
      for (const specifier of moduleSpecifiers(source)) {
        if (!specifier.startsWith(".")) continue;
        const target = resolve(dirname(path), specifier);
        if (
          target.startsWith(`${CORE}/domain/`)
          || target.startsWith(`${CORE}/application/`)
          || target.startsWith(`${CORE}/ports/`)
        ) {
          offenders.push(`${path.slice(SRC.length + 1)}: ${specifier}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps the core index explicit and free of adapter or testing exports", () => {
    const source = readFileSync(`${CORE}/index.ts`, "utf8");
    expect(source).toContain("evaluatePolicy");
    expect(source).toContain("PolicyReceiptPort");
    expect(source).not.toMatch(/export\s+\*/u);
    expect(source).not.toMatch(/(?:adapters|extensions|public|testing)/u);
  });

  it("has one canonical permission snapshot rule-set binding owner", () => {
    const declarations: string[] = [];
    for (const path of sourceFiles(SRC)) {
      const source = readFileSync(path, "utf8");
      if (/^(?:export\s+)?(?:interface|type)\s+PermissionSnapshotRuleSetBindingV1\b/mu.test(source)) {
        declarations.push(path.slice(SRC.length + 1));
      }
    }
    expect(declarations).toEqual([
      "policy/core/domain/permission-snapshot-content.ts",
    ]);
  });
});

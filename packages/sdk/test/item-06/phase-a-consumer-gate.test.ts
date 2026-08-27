import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../../src", import.meta.url));
const TEST = fileURLToPath(new URL("..", import.meta.url));
const ADMIN_SPEC = /kernel\/admin\//u;
const ADMIN_IMPORT = /from\s+["'][^"']*kernel\/admin[^"']*["']|import\(["'][^"']*kernel\/admin[^"']*["']\)/u;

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

describe("WO-ITEM-06-015 R-D kernel/admin closure", () => {
  it("keeps src free of kernel/admin specifiers", () => {
    const offenders: string[] = [];
    for (const path of sourceFiles(SRC)) {
      if (ADMIN_SPEC.test(readFileSync(path, "utf8"))) {
        offenders.push(path.slice(SRC.length + 1));
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps src and test free of kernel/admin import specifiers", () => {
    const offenders: string[] = [];
    for (const path of [...sourceFiles(SRC), ...sourceFiles(TEST)]) {
      if (ADMIN_IMPORT.test(readFileSync(path, "utf8"))) {
        offenders.push(path);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("detaches Host relation, Model testing, and Agent harness from kernel/admin", () => {
    for (const relative of [
      "host/tauri/permission-snapshot-relation.ts",
      "model/testing/credential-admin-conformance.ts",
      "testing/agent-input-builder.ts",
    ]) {
      const source = readFileSync(`${SRC}/${relative}`, "utf8");
      expect(source, relative).not.toContain("kernel/admin");
    }
  });
});

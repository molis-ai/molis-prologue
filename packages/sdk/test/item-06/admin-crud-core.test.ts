import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = fileURLToPath(new URL("../../src", import.meta.url));
const ADMIN = `${SRC}/admin`;
const CORE = `${ADMIN}/core`;
const KERNEL_ADMIN = `${SRC}/kernel/admin`;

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

describe("WO-ITEM-06-015 R-D Admin owner closure topology", () => {
  it("has admin core and testing files and no kernel/admin directory", () => {
    for (const path of [
      `${CORE}/domain/errors.ts`,
      `${CORE}/domain/commands.ts`,
      `${CORE}/domain/stored-record.ts`,
      `${CORE}/domain/conformance-data.ts`,
      `${CORE}/application/mutation-service.ts`,
      `${CORE}/application/queries.ts`,
      `${CORE}/application/delete-service.ts`,
      `${CORE}/application/freeze-service.ts`,
      `${CORE}/application/attachment-registry.ts`,
      `${CORE}/index.ts`,
      `${ADMIN}/testing/admin-conformance.ts`,
      `${ADMIN}/testing/admin-fixtures.ts`,
    ]) {
      expect(existsSync(path), path).toBe(true);
    }
    for (const path of [
      KERNEL_ADMIN,
      `${KERNEL_ADMIN}/conformance-data.ts`,
      `${SRC}/testing/admin-conformance.ts`,
      `${SRC}/testing/admin-fixtures.ts`,
      `${ADMIN}/public`,
    ]) {
      expect(existsSync(path), path).toBe(false);
    }
  });

  it("keeps admin core free of Host, Storage, kernel/admin, and export *", () => {
    const joined = sourceFiles(CORE).map((path) => readFileSync(path, "utf8")).join("\n");
    expect(joined).toContain("createAdminMutationService");
    expect(joined).not.toContain("/host/");
    expect(joined).not.toContain("/storage/");
    expect(joined).not.toContain("kernel/admin");
    expect(readFileSync(`${CORE}/index.ts`, "utf8")).not.toMatch(/export\s+\*/u);
  });
});

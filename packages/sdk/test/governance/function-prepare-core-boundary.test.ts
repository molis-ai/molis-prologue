import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const SOURCE_ROOT = resolve(ROOT, "src/function");
const CORE_ROOT = resolve(SOURCE_ROOT, "core");

function prepareSources(directory: string): readonly string[] {
  return readdirSync(directory)
    .filter((name) => name.startsWith("prepare-") && name.endsWith(".ts"))
    .sort();
}

function typescriptSources(directory: string): readonly string[] {
  const output: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolute = resolve(directory, entry.name);
    if (entry.isDirectory()) output.push(...typescriptSources(absolute));
    else if (entry.isFile() && entry.name.endsWith(".ts")) output.push(absolute);
  }
  return output.sort();
}

describe("WO-ITEM-05-017 Function prepare core boundary", () => {
  it("owns the complete prepare closure under Function core with no legacy source", () => {
    expect(prepareSources(resolve(CORE_ROOT, "domain"))).toHaveLength(25);
    expect(prepareSources(resolve(CORE_ROOT, "application"))).toHaveLength(37);
    expect(existsSync(resolve(CORE_ROOT, "ports/prepare-dependencies.ts"))).toBe(true);
    expect(existsSync(resolve(CORE_ROOT, "ports/prepare-freeze.ts"))).toBe(true);
    expect(prepareSources(resolve(SOURCE_ROOT, "domain"))).toEqual([]);
    expect(prepareSources(resolve(SOURCE_ROOT, "application"))).toEqual([]);
    for (const name of ["plan", "entries", "persist"]) {
      expect(existsSync(resolve(ROOT, `src/kernel/admin/prepare-freeze-${name}.ts`))).toBe(false);
    }
  });

  it("keeps core free of foreign public, generic Admin, Host, Storage and Provider edges", () => {
    const sources = [
      ...prepareSources(resolve(CORE_ROOT, "domain")).map((name) => resolve(CORE_ROOT, "domain", name)),
      ...prepareSources(resolve(CORE_ROOT, "application")).map((name) => resolve(CORE_ROOT, "application", name)),
      resolve(CORE_ROOT, "ports/prepare-dependencies.ts"),
      resolve(CORE_ROOT, "ports/prepare-freeze.ts"),
    ];
    const joined = sources.map((file) => readFileSync(file, "utf8")).join("\n");
    for (const forbidden of [
      "/session/public/",
      "/model/public/",
      "/kernel/admin/",
      "/host/",
      "/storage/",
      "/provider/",
      "canonicalExactRefBytes",
      "function readRef",
    ]) {
      expect(joined).not.toContain(forbidden);
    }
    expect(joined).toContain("decodeExactRefV1");
    expect(joined).toContain("encodeCanonicalExactRefV1");
  });

  it("projects every prepare source from the exact named core barrel", () => {
    const index = readFileSync(resolve(CORE_ROOT, "index.ts"), "utf8");
    for (const layer of ["domain", "application"] as const) {
      for (const name of prepareSources(resolve(CORE_ROOT, layer))) {
        expect(index).toContain(`./${layer}/${name.replace(/\.ts$/, ".js")}`);
      }
    }
    expect(index).toContain('./ports/prepare-dependencies.js');
    expect(index).toContain('./ports/prepare-freeze.js');
    expect(index).not.toContain("export *");
  });

  it("routes ten context wrappers through their local base application", () => {
    const delegates = Object.freeze({
      "prepare-deadline-check-context.ts": "base.checkDeadline",
      "prepare-record-stage-context.ts": "base.recordStage",
      "prepare-finalize-binding-context.ts": "base.finalizePreparationBinding",
      "prepare-function-freeze-context.ts": "base.freezeFunction",
      "prepare-contract-freeze-context.ts": "base.freezeContracts",
      "prepare-input-write-context.ts": "base.writePreparedInputForPreparation",
      "prepare-model-resolve-context.ts": "base.resolveModel",
      "prepare-function-recover-context.ts": "base.recoverFunction",
      "prepare-contract-recover-context.ts": "base.recoverContracts",
      "prepare-input-recover-context.ts": "base.recoverPreparedInputForPreparation",
    });
    for (const [name, call] of Object.entries(delegates)) {
      const source = readFileSync(resolve(CORE_ROOT, "application", name), "utf8");
      expect(source.split(call)).toHaveLength(2);
      expect(source).not.toContain("function ownMethod");
    }
  });

  it("keeps five remaining production consumers and 68 direct tests on core paths", () => {
    const productionConsumers = typescriptSources(SOURCE_ROOT).filter((file) => {
      if (file.startsWith(CORE_ROOT)) return false;
      return /core\/(?:application|domain)\/prepare-/.test(readFileSync(file, "utf8"));
    });
    expect(productionConsumers).toHaveLength(5);

    const directTests = typescriptSources(resolve(ROOT, "test/item-05")).filter((file) =>
      /src\/function\/core\/(?:application|domain)\/prepare-/.test(readFileSync(file, "utf8"))
    );
    expect(directTests).toHaveLength(68);
  });
});

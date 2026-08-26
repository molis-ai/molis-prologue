import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const SOURCE_ROOT = resolve(ROOT, "src/function");
const CORE_ROOT = resolve(SOURCE_ROOT, "core");
const APPLICATION_ROOT = resolve(CORE_ROOT, "application");
const DOMAIN_SOURCE = resolve(CORE_ROOT, "domain/prompt-intent-receipt.ts");
const PORT_SOURCE = resolve(CORE_ROOT, "ports/run-prompt-dependencies.ts");

function promptSources(directory: string): readonly string[] {
  return readdirSync(directory)
    .filter((name) => name.startsWith("run-product-function-prompt") && name.endsWith(".ts"))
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

describe("WO-ITEM-05-018 Function prompt core boundary", () => {
  it("owns the complete prompt closure under Function core with no legacy source", () => {
    expect(promptSources(APPLICATION_ROOT)).toHaveLength(14);
    expect(existsSync(DOMAIN_SOURCE)).toBe(true);
    expect(existsSync(PORT_SOURCE)).toBe(true);
    expect(promptSources(resolve(SOURCE_ROOT, "application"))).toEqual([]);
    expect(existsSync(resolve(SOURCE_ROOT, "domain/prompt-intent-receipt.ts"))).toBe(false);
  });

  it("keeps prompt core free of foreign implementation and legacy ExactRef edges", () => {
    const sources = [
      ...promptSources(APPLICATION_ROOT).map((name) => resolve(APPLICATION_ROOT, name)),
      DOMAIN_SOURCE,
      PORT_SOURCE,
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
    ]) expect(joined).not.toContain(forbidden);
    expect(joined).toContain("decodeExactRefV1");
    expect(joined).toContain("encodeCanonicalExactRefV1");
  });

  it("declares exactly nine method-specific sync-or-PromiseLike dependency Ports", () => {
    const source = readFileSync(PORT_SOURCE, "utf8");
    const interfaces = [...source.matchAll(/^export interface (RunPrompt\w+DependencyPort)/gm)]
      .map((match) => match[1]);
    expect(interfaces).toHaveLength(9);
    for (const method of [
      "recordProductFunctionPrompt",
      "writePromptIntent",
      "recoverPromptIntent",
      "readPromptIntent",
      "build",
      "compileModelInputIntent",
      "parseModelInputIntent",
      "resolve",
      "classifyModelCallTimeouts",
    ]) expect(source).toContain(`${method}(input: unknown): Result | PromiseLike<Result>`);
    expect(source).not.toContain("Session");
    expect(source).not.toContain("universal");
  });

  it("projects every prompt source and Port from the exact named core barrel", () => {
    const index = readFileSync(resolve(CORE_ROOT, "index.ts"), "utf8");
    for (const name of promptSources(APPLICATION_ROOT)) {
      expect(index).toContain(`./application/${name.replace(/\.ts$/, ".js")}`);
    }
    expect(index).toContain('./domain/prompt-intent-receipt.js');
    expect(index).toContain('./ports/run-prompt-dependencies.js');
    expect(index).not.toContain("export *");
  });

  it("switches exactly two production and ninety direct test consumers to core paths", () => {
    const productionConsumers = typescriptSources(SOURCE_ROOT).filter((file) => {
      if (file.startsWith(CORE_ROOT)) return false;
      return /core\/application\/run-product-function-prompt/.test(readFileSync(file, "utf8"));
    });
    expect(productionConsumers).toHaveLength(2);

    const directTests = typescriptSources(resolve(ROOT, "test/item-05")).filter((file) =>
      /src\/function\/core\/(?:application\/run-product-function-prompt|domain\/prompt-intent-receipt)/
        .test(readFileSync(file, "utf8")),
    );
    expect(directTests).toHaveLength(90);
  });
});

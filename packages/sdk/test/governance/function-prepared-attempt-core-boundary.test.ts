import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const SOURCE_ROOT = resolve(ROOT, "src/function");
const CORE_ROOT = resolve(SOURCE_ROOT, "core");
const APPLICATION_ROOT = resolve(CORE_ROOT, "application");
const PORT_SOURCE = resolve(CORE_ROOT, "ports/run-prepared-attempt-dependencies.ts");

function preparedSources(directory: string): readonly string[] {
  return readdirSync(directory)
    .filter((name) => name.startsWith("run-product-function-prepared-attempt-") && name.endsWith(".ts"))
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

describe("WO-ITEM-05-019 Function prepared-attempt core boundary", () => {
  it("owns all seventy-five applications under Function core with no legacy source", () => {
    expect(preparedSources(APPLICATION_ROOT)).toHaveLength(75);
    expect(preparedSources(resolve(SOURCE_ROOT, "application"))).toEqual([]);
    expect(existsSync(PORT_SOURCE)).toBe(true);
  });

  it("keeps prepared-attempt core free of foreign implementations and legacy ref decoders", () => {
    const sources = preparedSources(APPLICATION_ROOT)
      .map((name) => resolve(APPLICATION_ROOT, name));
    const joined = [...sources, PORT_SOURCE].map((file) => readFileSync(file, "utf8")).join("\n");
    for (const forbidden of [
      "/session/public/",
      "/model/public/",
      "/kernel/admin/",
      "/host/",
      "/storage/",
      "/provider/",
      "canonicalExactRefBytes",
      "function readRef",
      "function readProfileRef",
    ]) expect(joined).not.toContain(forbidden);
    expect(joined).toContain("decodeExactRefV1");
  });

  it("declares exactly twenty-four method-specific dependency Ports with frozen return parity", () => {
    const source = readFileSync(PORT_SOURCE, "utf8");
    const interfaces = [...source.matchAll(/^export interface (RunPreparedAttempt\w+DependencyPort)/gm)]
      .map((match) => match[1]);
    expect(interfaces).toHaveLength(24);
    for (const method of [
      "recordProductFunctionPreparedAttempt",
      "recordProductFunctionPreparedRequest",
      "recordProductFunctionDispatchPrepare",
      "recordProductFunctionDispatchRoute",
      "recordProductFunctionDispatchAuth",
      "recordProductFunctionDispatchHeader",
      "recordProductFunctionDispatchProfile",
      "recordProductFunctionExecuteIntent",
    ]) expect(source).toContain(`${method}(input: unknown): Promise<Result>`);
    expect(source.match(/Result \| PromiseLike<Result>/g)).toHaveLength(16);
    expect(source).not.toContain("Universal");
  });

  it("gives every factory typed and unknown overloads and exact named core projection", () => {
    const index = readFileSync(resolve(CORE_ROOT, "index.ts"), "utf8");
    for (const name of preparedSources(APPLICATION_ROOT)) {
      const source = readFileSync(resolve(APPLICATION_ROOT, name), "utf8");
      const factory = source.match(/export function (createProductFunctionRunPreparedAttempt\w+)/)?.[1];
      expect(factory, name).toBeDefined();
      expect(
        source.match(new RegExp(`export function ${factory}(?:<[^>]+>)?\\(`, "g")),
        name,
      ).toHaveLength(3);
      expect(source).toContain("input: unknown");
      const typedOverload = source.match(
        new RegExp(`export function ${factory}(?:<[^>]+>)?\\(input: Readonly<\\{[\\s\\S]*?\\}>\\):`),
      )?.[0];
      expect(typedOverload, name).toBeDefined();
      for (const dependency of typedOverload?.match(/\\b[A-Z]\\w*DependencyPort(?:<[^>]+>)?/g) ?? []) {
        expect(dependency, name).toMatch(/DependencyPort<[^>]+>$/);
      }
      expect(index).toContain(`./application/${name.replace(/\.ts$/, ".js")}`);
    }
    expect(index).toContain('./ports/run-prepared-attempt-dependencies.js');
    expect(index).not.toContain("export *");
  });

  it("switches one production and all seventy-six direct test consumers to core paths", () => {
    const productionConsumers = typescriptSources(SOURCE_ROOT).filter((file) => {
      if (file.startsWith(CORE_ROOT)) return false;
      return /core\/application\/run-product-function-prepared-attempt-/.test(readFileSync(file, "utf8"));
    });
    expect(productionConsumers).toHaveLength(1);

    const directTests = typescriptSources(resolve(ROOT, "test/item-05")).filter((file) =>
      /src\/function\/core\/application\/run-product-function-prepared-attempt-/
        .test(readFileSync(file, "utf8")),
    );
    expect(directTests).toHaveLength(76);
  });
});

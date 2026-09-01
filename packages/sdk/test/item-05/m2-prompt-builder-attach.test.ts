import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createM2ProductFunctionSourceV1 } from "../../src/function/adapters/m2-function-source.js";

const SOURCE = readFileSync(new URL("../../src/function/adapters/m2-function-source.ts", import.meta.url), "utf8");

function portGet() {
  const port = {};
  Object.defineProperty(port, "get", {
    value: Object.freeze(async () => {
      throw Object.freeze({ code: "FUNCTION_NOT_FOUND" });
    }),
    enumerable: true,
    configurable: false,
    writable: false,
  });
  return Object.freeze(port);
}

function stubRoot() {
  const ok = Object.freeze(async () => Object.freeze({}));
  return Object.freeze({
    schemaVersion: 1,
    functions: portGet(),
    contracts: Object.freeze({ get: ok }),
    promptBuilders: Object.freeze({ resolveUseLease: () => Object.freeze({}) }),
    validators: Object.freeze({ resolveUseLease: () => Object.freeze({}) }),
    session: Object.freeze({ inspectResultResource: ok }),
    model: Object.freeze({ prepare: ok, resume: ok, abandon: ok }),
    clock: Object.freeze({ now: () => Object.freeze({ wallTimeMs: 1, monotonicMs: 1, clockFingerprint: "clock" }) }),
  });
}

describe("WO-ITEM-05-027 public attachPromptBuilder leftover-pin", () => {
  it("leftover-pins attachPromptBuilder without capturing attach for run", () => {
    expect(SOURCE).toContain("attachPromptBuilder");
    expect(SOURCE).toContain('captureMethods(root.get("promptBuilders"), Object.freeze(["resolveUseLease"]))');
    expect(SOURCE).not.toContain('captureMethods(root.get("promptBuilders"), Object.freeze(["resolveUseLease", "attach"]))');
  });

  it("still constructs resolve-only promptBuilders with attachPromptBuilder leftover-pin", () => {
    const source = createM2ProductFunctionSourceV1(stubRoot());
    expect(typeof source.run).toBe("function");
    expect(typeof source.create).toBe("function");
    expect(typeof source.createContract).toBe("function");
    expect(typeof source.attachPromptBuilder).toBe("function");
  });

  it("throws FUNCTION_NOT_EXECUTABLE when attachPromptBuilder() hits a resolve-only registry", async () => {
    const source = createM2ProductFunctionSourceV1(stubRoot());
    await expect(source.attachPromptBuilder(Object.freeze({
      functionRef: Object.freeze({ kind: "product-function", id: "catalog.get", revision: 1 }),
      descriptor: Object.freeze({
        kind: "prompt_builder_v1",
        key: "catalog",
        version: "1",
        fingerprint: `sha256:${"1".repeat(64)}`,
      }),
      builder: async () => Object.freeze({ schemaVersion: 1, messages: Object.freeze([]) }),
    }))).rejects.toMatchObject({ code: "FUNCTION_NOT_EXECUTABLE" });
  });
});

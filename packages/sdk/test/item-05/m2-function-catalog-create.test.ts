import { describe, expect, it } from "vitest";
import { createM2ProductFunctionSourceV1 } from "../../src/function/adapters/m2-function-source.js";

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

describe("WO-ITEM-05-024 public Function catalog create leftover-pin", () => {
  it("still constructs get-only catalogs with create leftover-pin", () => {
    const source = createM2ProductFunctionSourceV1(stubRoot());
    expect(typeof source.run).toBe("function");
    expect(typeof source.create).toBe("function");
  });

  it("throws FUNCTION_INVALID when create() hits a get-only catalog", async () => {
    const source = createM2ProductFunctionSourceV1(stubRoot());
    await expect(source.create(Object.freeze({
      definition: Object.freeze({ functionId: "catalog.get" }),
      idempotencyKey: "fn-create-catalog-get",
    }))).rejects.toMatchObject({ code: "FUNCTION_INVALID" });
  });
});

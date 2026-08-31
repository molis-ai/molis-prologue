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

describe("WO-ITEM-05-025 public Contract catalog create leftover-pin", () => {
  it("still constructs get-only catalogs with createContract leftover-pin", () => {
    const source = createM2ProductFunctionSourceV1(stubRoot());
    expect(typeof source.run).toBe("function");
    expect(typeof source.create).toBe("function");
    expect(typeof source.createContract).toBe("function");
  });

  it("throws CONTRACT_INVALID when createContract() hits a get-only catalog", async () => {
    const source = createM2ProductFunctionSourceV1(stubRoot());
    await expect(source.createContract(Object.freeze({
      definition: Object.freeze({ contractId: "contract.fn.input" }),
      idempotencyKey: "contract-create-input",
    }))).rejects.toMatchObject({ code: "CONTRACT_INVALID" });
  });
});

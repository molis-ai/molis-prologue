import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createProductFunctionRunPromptPolicy } from "../../src/function/core/application/run-product-function-prompt-policy.js";
import { classifyModelCallTimeoutsV1 } from "../../src/model/core/domain/timeouts.js";

const SOURCE = readFileSync(
  new URL("../../src/function/core/application/run-product-function-prompt-policy.ts", import.meta.url),
  "utf8",
);
const NONE = Object.freeze({ kind: "none" as const });
const LEGAL = Object.freeze({
  structuredMode: NONE,
  connectMs: 1000,
  idleMs: 2000,
  totalMs: 30000,
});

function makePort() {
  let classifyCalls = 0;
  const mint = createProductFunctionRunPromptPolicy({
    timeouts: Object.freeze({
      classifyModelCallTimeouts: (input: unknown) => {
        classifyCalls += 1;
        return classifyModelCallTimeoutsV1(input);
      },
    }),
  });
  return Object.freeze({
    mint,
    classifyCounts: () => classifyCalls,
  });
}

function hostilePolicyRefs(): readonly Readonly<{ readonly label: string; readonly value: unknown }>[] {
  const symbol = { kind: "contract", id: "contract-1", revision: 1 } as Record<PropertyKey, unknown>;
  symbol[Symbol("extra")] = true;
  const accessor = { kind: "contract", revision: 1 } as Record<PropertyKey, unknown>;
  Object.defineProperty(accessor, "id", { enumerable: true, get: () => "contract-1" });
  const hidden = { kind: "contract", id: "contract-1" } as Record<PropertyKey, unknown>;
  Object.defineProperty(hidden, "revision", { enumerable: false, value: 1 });
  return [
    { label: "wrong-kind", value: { kind: "wrong", id: "contract-1", revision: 1 } },
    { label: "extra", value: { kind: "contract", id: "contract-1", revision: 1, extra: true } },
    { label: "symbol", value: symbol },
    { label: "accessor", value: accessor },
    { label: "hidden", value: hidden },
    { label: "empty-id", value: { kind: "contract", id: "", revision: 1 } },
    { label: "illegal-id", value: { kind: "contract", id: "bad id", revision: 1 } },
    { label: "overlong-id", value: { kind: "contract", id: "a".repeat(257), revision: 1 } },
    { label: "surrogate-id", value: { kind: "contract", id: "bad\ud800", revision: 1 } },
    { label: "bad-revision", value: { kind: "contract", id: "contract-1", revision: 0 } },
  ];
}

describe("WO-ITEM-05-008-POLICY createProductFunctionRunPromptPolicy", () => {
  it("extra-key is FUNCTION_NOT_EXECUTABLE with zero classify", async () => {
    const port = makePort();
    const result = await port.mint.mint({
      ...LEGAL,
      callback: true,
    });
    expect(result).toEqual({
      status: "error",
      error: {
        code: "FUNCTION_NOT_EXECUTABLE",
        retry: "never",
        recovery: "refresh_ref",
      },
    });
    expect(port.classifyCounts()).toBe(0);
  });

  it("mints an empty-tools policy from legal 010-C timeouts", async () => {
    const port = makePort();
    const result = await port.mint.mint(LEGAL);
    expect(result).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        structuredMode: NONE,
        connectTimeoutMs: 1000,
        idleTimeoutMs: 2000,
        totalTimeoutMs: 30000,
        tools: [],
        toolChoice: "none",
        parallelToolCalls: false,
      },
    });
    expect(port.classifyCounts()).toBe(1);
  });

  it("invalid timeouts map MODEL_INPUT_INVALID with no policy", async () => {
    const port = makePort();
    const result = await port.mint.mint({
      structuredMode: NONE,
      connectMs: 2000,
      idleMs: 2000,
      totalMs: 1000,
    });
    expect(result).toEqual({
      status: "error",
      error: {
        code: "MODEL_RESOLUTION_FAILED",
        retry: "new_operation",
        recovery: "refresh_ref",
      },
    });
    expect(port.classifyCounts()).toBe(1);
  });

  it("modelTotalMs extra-key is FUNCTION_NOT_EXECUTABLE", async () => {
    const port = makePort();
    const result = await port.mint.mint({
      ...LEGAL,
      modelTotalMs: 30000,
    });
    expect(result).toEqual({
      status: "error",
      error: {
        code: "FUNCTION_NOT_EXECUTABLE",
        retry: "never",
        recovery: "refresh_ref",
      },
    });
    expect(port.classifyCounts()).toBe(0);
  });

  it("keeps classify receiver, payload and sync/PromiseLike/error parity", async () => {
    const classified = classifyModelCallTimeoutsV1({ connectMs: 1000, idleMs: 2000, totalMs: 30000 });
    for (const asyncMode of [false, true]) {
      let calls = 0;
      let receiver: unknown;
      let payload: unknown;
      const host = {
        classifyModelCallTimeouts(input: unknown) {
          calls += 1;
          receiver = this;
          payload = input;
          return asyncMode ? Promise.resolve(classified) : classified;
        },
      };
      const result = await createProductFunctionRunPromptPolicy({ timeouts: host }).mint(LEGAL);
      expect(result.status).toBe("ok");
      expect(calls).toBe(1);
      expect(receiver).toBe(host);
      expect(payload).toEqual({ connectMs: 1000, idleMs: 2000, totalMs: 30000 });
      expect(Object.isFrozen(payload)).toBe(true);
    }

    const coded = Object.freeze({ code: "MODEL_INPUT_INVALID" });
    for (const reject of [false, true]) {
      const result = await createProductFunctionRunPromptPolicy({
        timeouts: {
          classifyModelCallTimeouts: () => reject ? Promise.reject(coded) : (() => { throw coded; })(),
        },
      }).mint(LEGAL);
      expect(result).toEqual({
        status: "error",
        error: { code: "MODEL_RESOLUTION_FAILED", retry: "new_operation", recovery: "refresh_ref" },
      });
    }
  });

  it.each(["throw", "reject"] as const)(
    "maps uncoded classifyModelCallTimeouts %s to reconciliation",
    async (failure) => {
      let calls = 0;
      const result = await createProductFunctionRunPromptPolicy({
        timeouts: {
          classifyModelCallTimeouts() {
            calls += 1;
            const error = Object.freeze({ reason: "opaque" });
            if (failure === "throw") throw error;
            return Promise.reject(error);
          },
        },
      }).mint(LEGAL);
      expect(calls).toBe(1);
      expect(result).toEqual({
        status: "error",
        error: { code: "RECONCILIATION_REQUIRED", retry: "never", recovery: "reconcile" },
      });
    },
  );

  it.each(hostilePolicyRefs())("rejects hostile output Contract ref $label before timeout classification", async ({ value }) => {
    const port = makePort();
    const result = await port.mint.mint({
      ...LEGAL,
      structuredMode: { kind: "native_required", outputContract: value },
    });
    expect(result).toEqual({
      status: "error",
      error: { code: "FUNCTION_NOT_EXECUTABLE", retry: "never", recovery: "refresh_ref" },
    });
    expect(port.classifyCounts()).toBe(0);
  });

  it("projects a legal unfrozen output Contract as a fresh frozen ref", async () => {
    const outputContract = { kind: "contract", id: "contract-1", revision: 1 };
    const result = await makePort().mint.mint({
      ...LEGAL,
      structuredMode: { kind: "native_required", outputContract },
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok" || result.value.structuredMode.kind === "none") return;
    expect(result.value.structuredMode.outputContract).not.toBe(outputContract);
    expect(result.value.structuredMode.outputContract).toEqual(outputContract);
    expect(Object.isFrozen(result.value.structuredMode.outputContract)).toBe(true);
  });

  it("source stays in function/kernel and does not import model domain", () => {
    expect(SOURCE).toContain("createProductFunctionRunPromptPolicy");
    expect(SOURCE).toContain("classifyModelCallTimeouts");
    expect(SOURCE).toContain("toolChoice");
    expect(SOURCE).toContain("modelTotalMs");
    expect(SOURCE).not.toContain("model/domain");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
  });
});

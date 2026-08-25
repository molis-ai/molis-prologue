import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createProductFunctionRunPromptPolicy } from "../../src/function/application/run-product-function-prompt-policy.js";
import { classifyModelCallTimeoutsV1 } from "../../src/model/core/domain/timeouts.js";

const SOURCE = readFileSync(
  new URL("../../src/function/application/run-product-function-prompt-policy.ts", import.meta.url),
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

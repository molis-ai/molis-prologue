import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createModelDispatchPrepare } from "../../src/model/application/dispatch-prepare.js";
import { compileModelDispatchPrepareIntentV1 } from "../../src/model/domain/dispatch-prepare-intent.js";

const SOURCE = readFileSync(
  new URL("../../src/model/application/dispatch-prepare.ts", import.meta.url),
  "utf8",
);
const LEGAL = Object.freeze({
  schemaVersion: 1 as const,
  requestBodyDigest: "sha256:9999999999999999999999999999999999999999999999999999999999999999",
  providerEffect: 0 as const,
});

function makePort() {
  let compileCalls = 0;
  let executeCalls = 0;
  const port = createModelDispatchPrepare({
    compile: Object.freeze({
      compileModelDispatchPrepare: (input: unknown) => {
        compileCalls += 1;
        return compileModelDispatchPrepareIntentV1(input);
      },
      execute: () => {
        executeCalls += 1;
        throw new Error("execute must not run");
      },
    }),
  });
  return Object.freeze({
    port,
    compileCounts: () => compileCalls,
    executeCounts: () => executeCalls,
  });
}

describe("WO-ITEM-03-012-B createModelDispatchPrepare", () => {
  it("extra-key is MODEL_INPUT_INVALID with zero compile", () => {
    const harness = makePort();
    expect(harness.port.prepare({
      ...LEGAL,
      execute: true,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.compileCounts()).toBe(0);
    expect(harness.executeCounts()).toBe(0);
  });

  it("dispatch is MODEL_INPUT_INVALID with zero compile", () => {
    const harness = makePort();
    expect(harness.port.prepare({
      ...LEGAL,
      dispatch: true,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.compileCounts()).toBe(0);
  });

  it("prepares phase with providerEffect 0", () => {
    const harness = makePort();
    expect(harness.port.prepare(LEGAL)).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        phase: "prepare",
        providerEffect: 0,
      },
    });
    expect(harness.compileCounts()).toBe(1);
    expect(harness.executeCounts()).toBe(0);
  });

  it("nonzero providerEffect is MODEL_INPUT_INVALID with zero compile", () => {
    const harness = makePort();
    expect(harness.port.prepare({
      ...LEGAL,
      providerEffect: 1,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.compileCounts()).toBe(0);
  });

  it("source stays in model application and does not call Host", () => {
    expect(SOURCE).toContain("createModelDispatchPrepare");
    expect(SOURCE).toContain("compileModelDispatchPrepare");
    expect(SOURCE).toContain("providerEffect");
    expect(SOURCE).toContain("phase");
    expect(SOURCE).not.toContain("model/domain");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("function/");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("fetch(");
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compileModelDispatchPrepareIntentV1 } from "../../src/model/core/domain/dispatch-prepare-intent.js";

const SOURCE = readFileSync(
  new URL("../../src/model/core/domain/dispatch-prepare-intent.ts", import.meta.url),
  "utf8",
);
const LEGAL = Object.freeze({
  schemaVersion: 1 as const,
  requestBodyDigest: "sha256:9999999999999999999999999999999999999999999999999999999999999999",
  providerEffect: 0 as const,
});

describe("WO-ITEM-03-012-A compileModelDispatchPrepareIntentV1", () => {
  it("extra-key is MODEL_INPUT_INVALID", () => {
    expect(compileModelDispatchPrepareIntentV1({
      ...LEGAL,
      execute: true,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
  });

  it("dispatch and prepareOrReplay are MODEL_INPUT_INVALID", () => {
    expect(compileModelDispatchPrepareIntentV1({
      ...LEGAL,
      dispatch: true,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(compileModelDispatchPrepareIntentV1({
      ...LEGAL,
      prepareOrReplay: true,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
  });

  it("compiles prepare phase with providerEffect 0", () => {
    expect(compileModelDispatchPrepareIntentV1(LEGAL)).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        phase: "prepare",
        providerEffect: 0,
      },
    });
  });

  it("nonzero providerEffect is MODEL_INPUT_INVALID", () => {
    expect(compileModelDispatchPrepareIntentV1({
      ...LEGAL,
      providerEffect: 1,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
  });

  it("source stays in model domain and does not call Host", () => {
    expect(SOURCE).toContain("compileModelDispatchPrepareIntentV1");
    expect(SOURCE).toContain("providerEffect");
    expect(SOURCE).toContain("prepare");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("function/");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("fetch(");
  });
});

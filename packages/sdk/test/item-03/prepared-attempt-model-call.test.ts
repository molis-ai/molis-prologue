import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compilePreparedAttemptModelCallIntentV1 } from "../../src/model/core/domain/prepared-attempt-model-call.js";

const SOURCE = readFileSync(
  new URL("../../src/model/core/domain/prepared-attempt-model-call.ts", import.meta.url),
  "utf8",
);
const LEGAL = Object.freeze({
  schemaVersion: 1 as const,
  operationRef: Object.freeze({
    kind: "operation" as const,
    id: "pfop:b686d8f10401a21972b99e81339af564a8b8597c41e60129d6ad8218f989cdab",
    revision: 10,
  }),
  attemptRef: Object.freeze({
    kind: "attempt" as const,
    id: "pfat:08c6084574947972835c6033d0fa4f6fa06a421393e370a16ebe17a4c66f3fcd",
    revision: 8,
  }),
  sessionRef: Object.freeze({
    kind: "session" as const,
    id: "sess-1",
    revision: 1,
  }),
  promptContentDigest: "sha256:5555555555555555555555555555555555555555555555555555555555555555",
  messageIntentFingerprint: "sha256:6666666666666666666666666666666666666666666666666666666666666666",
  messagesFingerprint: "sha256:7777777777777777777777777777777777777777777777777777777777777777",
  policy: Object.freeze({
    connectTimeoutMs: 1000,
    idleTimeoutMs: 2000,
    totalTimeoutMs: 30000,
    tools: Object.freeze([]),
    toolChoice: "none" as const,
    parallelToolCalls: false as const,
  }),
});

describe("WO-ITEM-03-010-D compilePreparedAttemptModelCallIntentV1", () => {
  it("extra-key is MODEL_INPUT_INVALID", () => {
    expect(compilePreparedAttemptModelCallIntentV1({
      ...LEGAL,
      callback: true,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
  });

  it("prepare and new operationId are MODEL_INPUT_INVALID", () => {
    expect(compilePreparedAttemptModelCallIntentV1({
      ...LEGAL,
      prepare: true,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(compilePreparedAttemptModelCallIntentV1({
      ...LEGAL,
      operationId: "pfop:new",
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
  });

  it("compiles existing-attempt intent with zero new counts", () => {
    expect(compilePreparedAttemptModelCallIntentV1(LEGAL)).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        disposition: "existing_attempt",
        newOperationCount: 0,
        newAttemptCount: 0,
      },
    });
  });

  it("maps Kernel decoder invalid before reading the policy dependency", () => {
    let policyReads = 0;
    const policy = new Proxy(LEGAL.policy, {
      get(target, key, receiver) {
        policyReads += 1;
        return Reflect.get(target, key, receiver);
      },
    });
    expect(compilePreparedAttemptModelCallIntentV1({
      ...LEGAL,
      operationRef: { kind: "session", id: "wrong-kind", revision: 1 },
      policy,
    })).toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
    expect(policyReads).toBe(0);
  });

  it("nonempty tools are MODEL_INPUT_INVALID", () => {
    expect(compilePreparedAttemptModelCallIntentV1({
      ...LEGAL,
      policy: Object.freeze({
        ...LEGAL.policy,
        tools: Object.freeze([{ name: "search" }]),
      }),
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
  });

  it("source stays in model domain and does not create operations", () => {
    expect(SOURCE).toContain("compilePreparedAttemptModelCallIntentV1");
    expect(SOURCE).toContain("existing_attempt");
    expect(SOURCE).toContain("newOperationCount");
    expect(SOURCE).toContain("prepareOrReplay");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("function/");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("prepareOrReplay(");
  });
});

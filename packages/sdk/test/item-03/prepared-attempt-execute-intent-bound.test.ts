import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

import { compilePreparedAttemptExecuteIntentBoundV1 } from "../../src/model/core/domain/prepared-attempt-execute-intent-bound.js";
import { compilePreparedAttemptExecuteIntentV1 } from "../../src/model/core/domain/prepared-attempt-execute-intent.js";
import { classifyModelCallTimeoutsV1 } from "../../src/model/core/domain/timeouts.js";

const SOURCE = readFileSync(
  new URL("../../src/model/core/domain/prepared-attempt-execute-intent-bound.ts", import.meta.url),
  "utf8",
);
const DIGEST = "sha256:9999999999999999999999999999999999999999999999999999999999999999" as const;
const OPERATION_REF = Object.freeze({
  kind: "operation" as const,
  id: "pfop:b686d8f10401a21972b99e81339af564a8b8597c41e60129d6ad8218f989cdab",
  revision: 10,
});
const ATTEMPT_REF = Object.freeze({
  kind: "attempt" as const,
  id: "pfat:08c6084574947972835c6033d0fa4f6fa06a421393e370a16ebe17a4c66f3fcd",
  revision: 8,
});
const OPENAI_PROFILE = Object.freeze({
  phase: "prepare" as const,
  routeKey: "openai.chat-completions.v1" as const,
  method: "POST" as const,
  authScheme: "bearer" as const,
  headerName: "content-type" as const,
  headerValue: "application/json" as const,
  providerEffect: 0 as const,
});
const ANTHROPIC_PROFILE = Object.freeze({
  phase: "prepare" as const,
  routeKey: "anthropic.messages.v1" as const,
  method: "POST" as const,
  authScheme: "x-api-key" as const,
  headerName: "content-type" as const,
  headerValue: "application/json" as const,
  providerEffect: 0 as const,
});
const LEGAL = Object.freeze({
  schemaVersion: 1 as const,
  operationRef: OPERATION_REF,
  attemptRef: ATTEMPT_REF,
  requestBodyDigest: DIGEST,
  profile: OPENAI_PROFILE,
  connectTimeoutMs: 1000,
  idleTimeoutMs: 2000,
  totalTimeoutMs: 30000,
});
const INVALID = Object.freeze({
  status: "error" as const,
  code: "MODEL_INPUT_INVALID" as const,
});

const counters = {
  timeouts: 0,
  executeIntent: 0,
};

vi.mock("../../src/model/core/domain/timeouts.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/model/core/domain/timeouts.js")>();
  return {
    ...actual,
    classifyModelCallTimeoutsV1: (input: unknown) => {
      counters.timeouts += 1;
      return actual.classifyModelCallTimeoutsV1(input);
    },
  };
});

vi.mock("../../src/model/core/domain/prepared-attempt-execute-intent.js", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("../../src/model/core/domain/prepared-attempt-execute-intent.js")
  >();
  return {
    ...actual,
    compilePreparedAttemptExecuteIntentV1: (input: unknown) => {
      counters.executeIntent += 1;
      return actual.compilePreparedAttemptExecuteIntentV1(input);
    },
  };
});

afterEach(() => {
  counters.timeouts = 0;
  counters.executeIntent = 0;
});

describe("WO-ITEM-03-010-K compilePreparedAttemptExecuteIntentBoundV1", () => {
  it("extra-key is MODEL_INPUT_INVALID and does not enter 010-J", () => {
    expect(compilePreparedAttemptExecuteIntentBoundV1({
      ...LEGAL,
      execute: true,
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentBoundV1({
      ...LEGAL,
      origin: "x",
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentBoundV1({
      ...LEGAL,
      path: "/v1",
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentBoundV1({
      ...LEGAL,
      url: "x",
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentBoundV1({
      ...LEGAL,
      authorization: "Bearer x",
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentBoundV1({
      ...LEGAL,
      profileRef: Object.freeze({ kind: "model-network-route-profile", id: "mnrp:x", revision: 1 }),
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentBoundV1({
      ...LEGAL,
      dispatch: true,
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentBoundV1({
      ...LEGAL,
      fetch: true,
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentBoundV1({
      ...LEGAL,
      Date: true,
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentBoundV1({
      ...LEGAL,
      prepareOrReplay: true,
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentBoundV1({
      ...LEGAL,
      operationId: "pfop:new",
    })).toEqual(INVALID);
    expect(counters.timeouts).toBe(0);
    expect(counters.executeIntent).toBe(0);
  });

  it("missing refs are MODEL_INPUT_INVALID", () => {
    const { operationRef: _operationRef, ...withoutOperation } = LEGAL;
    const { attemptRef: _attemptRef, ...withoutAttempt } = LEGAL;
    expect(compilePreparedAttemptExecuteIntentBoundV1(withoutOperation)).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentBoundV1(withoutAttempt)).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentBoundV1({
      ...LEGAL,
      operationRef: Object.freeze({
        kind: "session" as const,
        id: "sess-1",
        revision: 1,
      }),
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentBoundV1({
      ...LEGAL,
      attemptRef: Object.freeze({
        kind: "operation" as const,
        id: OPERATION_REF.id,
        revision: 10,
      }),
    })).toEqual(INVALID);
    expect(counters.executeIntent).toBe(0);
  });

  it("illegal timeout is MODEL_INPUT_INVALID and does not enter 010-J", () => {
    expect(compilePreparedAttemptExecuteIntentBoundV1({
      ...LEGAL,
      connectTimeoutMs: -0,
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentBoundV1({
      ...LEGAL,
      connectTimeoutMs: 99,
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentBoundV1({
      ...LEGAL,
      idleTimeoutMs: 300001,
      totalTimeoutMs: 300001,
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentBoundV1({
      ...LEGAL,
      connectTimeoutMs: 4000,
      idleTimeoutMs: 2000,
      totalTimeoutMs: 3000,
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentBoundV1({
      schemaVersion: 1,
      operationRef: OPERATION_REF,
      attemptRef: ATTEMPT_REF,
      requestBodyDigest: DIGEST,
      profile: OPENAI_PROFILE,
    })).toEqual(INVALID);
    expect(counters.timeouts).toBeGreaterThan(0);
    expect(counters.executeIntent).toBe(0);
  });

  it("binds openai and anthropic with refs, timeouts, and seven keys passthrough", () => {
    const openai = compilePreparedAttemptExecuteIntentBoundV1(LEGAL);
    expect(openai).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        disposition: "existing_attempt",
        newOperationCount: 0,
        newAttemptCount: 0,
        phase: "execute",
        providerEffect: 0,
        requestBodyDigest: DIGEST,
        profile: OPENAI_PROFILE,
        operationRef: OPERATION_REF,
        attemptRef: ATTEMPT_REF,
        connectTimeoutMs: 1000,
        idleTimeoutMs: 2000,
        totalTimeoutMs: 30000,
      },
    });
    expect(openai.status).toBe("ok");
    if (openai.status === "ok") {
      expect(openai.value.operationRef).toBe(OPERATION_REF);
      expect(openai.value.attemptRef).toBe(ATTEMPT_REF);
    }
    expect(compilePreparedAttemptExecuteIntentBoundV1({
      ...LEGAL,
      profile: ANTHROPIC_PROFILE,
    })).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        disposition: "existing_attempt",
        newOperationCount: 0,
        newAttemptCount: 0,
        phase: "execute",
        providerEffect: 0,
        requestBodyDigest: DIGEST,
        profile: ANTHROPIC_PROFILE,
        operationRef: OPERATION_REF,
        attemptRef: ATTEMPT_REF,
        connectTimeoutMs: 1000,
        idleTimeoutMs: 2000,
        totalTimeoutMs: 30000,
      },
    });
    expect(counters.timeouts).toBe(2);
    expect(counters.executeIntent).toBe(2);
    expect(compilePreparedAttemptExecuteIntentV1({
      schemaVersion: 1,
      requestBodyDigest: DIGEST,
      profile: OPENAI_PROFILE,
    }).status).toBe("ok");
    expect(classifyModelCallTimeoutsV1({
      connectMs: 1000,
      idleMs: 2000,
      totalMs: 30000,
    }).status).toBe("ok");
  });

  it("invalid 010-J profile does not invent digest or execute", () => {
    expect(compilePreparedAttemptExecuteIntentBoundV1({
      ...LEGAL,
      profile: Object.freeze({
        ...OPENAI_PROFILE,
        phase: "execute",
      }),
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentBoundV1({
      ...LEGAL,
      requestBodyDigest: "not-a-digest",
    })).toEqual(INVALID);
    expect(counters.timeouts).toBe(2);
    expect(counters.executeIntent).toBe(2);
  });

  it("source stays in model domain and does not invent digest", () => {
    expect(SOURCE).toContain("compilePreparedAttemptExecuteIntentBoundV1");
    expect(SOURCE).toContain("classifyModelCallTimeoutsV1");
    expect(SOURCE).toContain("compilePreparedAttemptExecuteIntentV1");
    expect(SOURCE).toContain("existing_attempt");
    expect(SOURCE).toContain("operationRef");
    expect(SOURCE).toContain("attemptRef");
    expect(SOURCE).toContain("connectTimeoutMs");
    expect(SOURCE).toContain("decodeExactRefV1");
    expect(SOURCE).toContain('decodedOperationRef.status !== "ok"');
    expect(SOURCE).toContain('decodedAttemptRef.status !== "ok"');
    expect(SOURCE).not.toContain("function/");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("known_not_dispatched");
    expect(SOURCE).not.toContain("dispatched");
    expect(SOURCE).not.toContain("execute()");
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { compilePreparedAttemptExecuteIntentV1 } from "../../src/model/core/domain/prepared-attempt-execute-intent.js";

const SOURCE = readFileSync(
  new URL("../../src/model/core/domain/prepared-attempt-execute-intent.ts", import.meta.url),
  "utf8",
);
const DIGEST = "sha256:9999999999999999999999999999999999999999999999999999999999999999" as const;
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
  requestBodyDigest: DIGEST,
  profile: OPENAI_PROFILE,
});
const INVALID = Object.freeze({
  status: "error" as const,
  code: "MODEL_INPUT_INVALID" as const,
});

describe("WO-ITEM-03-010-J compilePreparedAttemptExecuteIntentV1", () => {
  it("extra-key is MODEL_INPUT_INVALID", () => {
    expect(compilePreparedAttemptExecuteIntentV1({
      ...LEGAL,
      execute: true,
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentV1({
      ...LEGAL,
      origin: "x",
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentV1({
      ...LEGAL,
      path: "/v1",
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentV1({
      ...LEGAL,
      url: "x",
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentV1({
      ...LEGAL,
      authorization: "Bearer x",
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentV1({
      ...LEGAL,
      profileRef: Object.freeze({ kind: "model-network-route-profile", id: "mnrp:x", revision: 1 }),
    })).toEqual(INVALID);
  });

  it("missing digest or profile is MODEL_INPUT_INVALID", () => {
    expect(compilePreparedAttemptExecuteIntentV1({
      schemaVersion: 1,
      profile: OPENAI_PROFILE,
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentV1({
      schemaVersion: 1,
      requestBodyDigest: DIGEST,
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentV1({
      ...LEGAL,
      requestBodyDigest: "not-a-digest",
    })).toEqual(INVALID);
  });

  it("profile phase execute or extra profile key is MODEL_INPUT_INVALID", () => {
    expect(compilePreparedAttemptExecuteIntentV1({
      ...LEGAL,
      profile: Object.freeze({
        ...OPENAI_PROFILE,
        phase: "execute",
      }),
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentV1({
      ...LEGAL,
      profile: Object.freeze({
        ...OPENAI_PROFILE,
        origin: "x",
      }),
    })).toEqual(INVALID);
    expect(compilePreparedAttemptExecuteIntentV1({
      ...LEGAL,
      profile: Object.freeze({
        ...OPENAI_PROFILE,
        routeKey: "openai-compatible.chat-completions.v1",
      }),
    })).toEqual(INVALID);
  });

  it("compiles openai and anthropic with digest and seven keys passthrough", () => {
    expect(compilePreparedAttemptExecuteIntentV1(LEGAL)).toEqual({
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
      },
    });
    expect(compilePreparedAttemptExecuteIntentV1({
      schemaVersion: 1,
      requestBodyDigest: DIGEST,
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
      },
    });
  });

  it("source stays in model domain and does not invent digest", () => {
    expect(SOURCE).toContain("compilePreparedAttemptExecuteIntentV1");
    expect(SOURCE).toContain("existing_attempt");
    expect(SOURCE).toContain("providerEffect");
    expect(SOURCE).toContain("requestBodyDigest");
    expect(SOURCE).toContain("headerName");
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
  });
});

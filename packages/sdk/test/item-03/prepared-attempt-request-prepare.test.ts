import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { sha256Digest } from "../../src/kernel/sha256.js";
import { createPreparedAttemptRequestPrepare } from "../../src/model/adapters/network-preparation/prepared-attempt-request-prepare.js";

const SOURCE = readFileSync(
  new URL("../../src/model/adapters/network-preparation/prepared-attempt-request-prepare.ts", import.meta.url),
  "utf8",
);
const INTENT = Object.freeze({
  disposition: "existing_attempt" as const,
  newOperationCount: 0 as const,
  newAttemptCount: 0 as const,
});
const REQUEST = Object.freeze({
  schemaVersion: 1 as const,
  callId: "call-010-e",
  adapterRef: Object.freeze({ kind: "provider-adapter" as const, id: "pad:1", revision: 1 }),
  adapterDescriptorDigest: "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  providerModelName: "scripted-model-1",
  messages: Object.freeze([
    Object.freeze({
      role: "user" as const,
      parts: Object.freeze([
        Object.freeze({ kind: "text" as const, text: "hello" }),
      ]),
    }),
  ]),
  toolDefinitions: Object.freeze([]),
  structuredOutput: Object.freeze({ kind: "none" as const }),
  options: Object.freeze({
    toolChoice: Object.freeze({ kind: "none" as const }),
    parallelToolCalls: false,
  }),
  modelCapabilityFingerprint: "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  optionResolutionFingerprint: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
});

function wireDigest(body: Uint8Array): `sha256:${string}` {
  const prefix = new TextEncoder().encode("prologue-provider-wire-body-v1\0");
  const input = new Uint8Array(prefix.byteLength + body.byteLength);
  input.set(prefix);
  input.set(body, prefix.byteLength);
  return sha256Digest(input);
}

function makeAdapter() {
  let prepareCalls = 0;
  let executeCalls = 0;
  const body = new TextEncoder().encode("{\"ok\":true}");
  const bodyDigest = wireDigest(body);
  return Object.freeze({
    counts: () => Object.freeze({ prepareCalls, executeCalls }),
    adapter: Object.freeze({
      prepare: (input: unknown) => {
        prepareCalls += 1;
        void input;
        return Object.freeze({
          request: Object.freeze({
            routeKey: "scripted.route",
            method: "POST" as const,
            publicHeaders: Object.freeze([]),
            body,
            bodyDigest,
          }),
          state: Object.freeze({ phase: "awaiting_response" }),
        });
      },
      execute: () => {
        executeCalls += 1;
        throw new Error("execute must not run");
      },
    }),
  });
}

describe("WO-ITEM-03-010-E createPreparedAttemptRequestPrepare", () => {
  it("extra-key is MODEL_INPUT_INVALID with zero prepare", () => {
    const harness = makeAdapter();
    const port = createPreparedAttemptRequestPrepare({ adapter: harness.adapter });
    expect(port.prepare({
      intent: INTENT,
      request: REQUEST,
      execute: true,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.counts().prepareCalls).toBe(0);
    expect(harness.counts().executeCalls).toBe(0);
  });

  it("new operationId is MODEL_INPUT_INVALID with zero prepare", () => {
    const harness = makeAdapter();
    const port = createPreparedAttemptRequestPrepare({ adapter: harness.adapter });
    expect(port.prepare({
      intent: INTENT,
      request: REQUEST,
      operationId: "mcall_new",
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.counts().prepareCalls).toBe(0);
  });

  it("prepares wire request with providerEffect 0", () => {
    const harness = makeAdapter();
    const port = createPreparedAttemptRequestPrepare({ adapter: harness.adapter });
    const result = port.prepare({
      intent: INTENT,
      request: REQUEST,
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.value.providerEffect).toBe(0);
    expect(result.value.requestBodyDigest).toBe(result.value.request.bodyDigest);
    expect(result.value.request.method).toBe("POST");
    expect(harness.counts().prepareCalls).toBe(1);
    expect(harness.counts().executeCalls).toBe(0);
  });

  it("non-existing-attempt intent is MODEL_INPUT_INVALID", () => {
    const harness = makeAdapter();
    const port = createPreparedAttemptRequestPrepare({ adapter: harness.adapter });
    expect(port.prepare({
      intent: Object.freeze({
        disposition: "existing_attempt",
        newOperationCount: 1,
        newAttemptCount: 0,
      }),
      request: REQUEST,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.counts().prepareCalls).toBe(0);
  });

  it("preserves the ordinary-function receiver and sync/Promise/throw mapping", () => {
    const baseline = makeAdapter();
    const valid = baseline.adapter.prepare(REQUEST);
    let mode: "sync" | "resolve" | "reject" | "throw" = "sync";
    const adapter = {
      prepare(_input: unknown): unknown {
        expect(this).toBe(adapter);
        if (mode === "throw") throw new Error("private prepare failure");
        if (mode === "resolve") return Promise.resolve(valid);
        if (mode === "reject") {
          const rejected = Promise.reject(new Error("private prepare rejection"));
          void rejected.catch(() => undefined);
          return rejected;
        }
        return valid;
      },
    };
    const port = createPreparedAttemptRequestPrepare({ adapter });
    expect(port.prepare({ intent: INTENT, request: REQUEST }).status).toBe("ok");
    for (const next of ["resolve", "reject", "throw"] as const) {
      mode = next;
      expect(port.prepare({ intent: INTENT, request: REQUEST }))
        .toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
    }
  });

  it("source stays in model/kernel and does not import adapters", () => {
    expect(SOURCE).toContain("createPreparedAttemptRequestPrepare");
    expect(SOURCE).toContain("existing_attempt");
    expect(SOURCE).toContain("providerEffect");
    expect(SOURCE).toContain("validateCanonicalModelRequest");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("function/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("fetch(");
  });
});

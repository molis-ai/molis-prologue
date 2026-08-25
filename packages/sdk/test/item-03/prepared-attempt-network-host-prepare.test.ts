import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { sha256Digest } from "../../src/kernel/sha256.js";
import { createPreparedAttemptRequestPrepare } from "../../src/model/adapters/network-preparation/prepared-attempt-request-prepare.js";
import { createModelDispatchRouteProfilePrepare } from "../../src/model/adapters/network-preparation/dispatch-route-profile-prepare.js";
import { compileModelDispatchRouteProfileIntentV1 } from "../../src/model/core/domain/dispatch-route-profile-intent.js";
import { createModelNetworkHostPrepare } from "../../src/model/adapters/network-preparation/host-prepare.js";
import { createPreparedAttemptNetworkHostPrepare } from "../../src/model/adapters/network-preparation/prepared-attempt-network-host-prepare.js";

const SOURCE = readFileSync(
  new URL("../../src/model/adapters/network-preparation/prepared-attempt-network-host-prepare.ts", import.meta.url),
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
const OPENAI = "openai.chat-completions.v1" as const;
const ANTHROPIC = "anthropic.messages.v1" as const;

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

function makePort() {
  let compileCalls = 0;
  let hostCalls = 0;
  const adapterHarness = makeAdapter();
  const requestPrepare = createPreparedAttemptRequestPrepare({
    adapter: adapterHarness.adapter,
  });
  const profilePrepare = createModelDispatchRouteProfilePrepare({
    compile: Object.freeze({
      compileModelDispatchRouteProfile: (input: unknown) => {
        compileCalls += 1;
        return compileModelDispatchRouteProfileIntentV1(input);
      },
    }),
  });
  const host = createModelNetworkHostPrepare({
    profilePrepare: Object.freeze({
      prepare: (input: unknown) => profilePrepare.prepare(input),
      execute: () => {
        hostCalls += 1;
        throw new Error("inner execute must not run");
      },
    }),
  });
  const port = createPreparedAttemptNetworkHostPrepare({
    requestPrepare,
    networkHost: host,
  });
  return Object.freeze({
    port,
    adapterCounts: () => adapterHarness.counts(),
    compileCounts: () => compileCalls,
    hostCounts: () => hostCalls,
  });
}

describe("WO-ITEM-03-010-F createPreparedAttemptNetworkHostPrepare", () => {
  it("own keys are prepare and execute", () => {
    const harness = makePort();
    expect(Reflect.ownKeys(harness.port)).toEqual(["prepare", "execute"]);
  });

  it("extra-key is MODEL_INPUT_INVALID with zero prepare and compile", () => {
    const harness = makePort();
    expect(harness.port.prepare({
      intent: INTENT,
      request: REQUEST,
      routeKey: OPENAI,
      execute: true,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.port.prepare({
      intent: INTENT,
      request: REQUEST,
      routeKey: OPENAI,
      origin: "x",
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.port.prepare({
      intent: INTENT,
      request: REQUEST,
      routeKey: OPENAI,
      path: "/v1",
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.port.prepare({
      intent: INTENT,
      request: REQUEST,
      routeKey: OPENAI,
      url: "x",
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.port.prepare({
      intent: INTENT,
      request: REQUEST,
      routeKey: OPENAI,
      authorization: "Bearer x",
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.adapterCounts().prepareCalls).toBe(0);
    expect(harness.adapterCounts().executeCalls).toBe(0);
    expect(harness.compileCounts()).toBe(0);
    expect(harness.hostCounts()).toBe(0);
  });

  it("missing routeKey is MODEL_INPUT_INVALID with zero prepare and compile", () => {
    const harness = makePort();
    expect(harness.port.prepare({
      intent: INTENT,
      request: REQUEST,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.adapterCounts().prepareCalls).toBe(0);
    expect(harness.compileCounts()).toBe(0);
    expect(harness.hostCounts()).toBe(0);
  });

  it("request-prepare failure does not compile", () => {
    const harness = makePort();
    expect(harness.port.prepare({
      intent: Object.freeze({
        disposition: "existing_attempt",
        newOperationCount: 1,
        newAttemptCount: 0,
      }),
      request: REQUEST,
      routeKey: OPENAI,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.adapterCounts().prepareCalls).toBe(0);
    expect(harness.compileCounts()).toBe(0);
    expect(harness.hostCounts()).toBe(0);
  });

  it("prepares openai and anthropic with request digest and opaque profileRef", () => {
    const harness = makePort();
    const openai = harness.port.prepare({
      intent: INTENT,
      request: REQUEST,
      routeKey: OPENAI,
    });
    expect(openai).toMatchObject({
      status: "ok",
      value: {
        profileRef: {
          kind: "model-network-route-profile",
          id: "mnrp:openai.chat-completions.v1",
          revision: 1,
        },
        providerEffect: 0,
      },
    });
    if (!("value" in openai)) return;
    expect(openai.value.requestBodyDigest).toBe(openai.value.request.bodyDigest);
    expect(openai.value.request.method).toBe("POST");
    const anthropic = harness.port.prepare({
      intent: INTENT,
      request: REQUEST,
      routeKey: ANTHROPIC,
    });
    expect(anthropic).toMatchObject({
      status: "ok",
      value: {
        profileRef: {
          kind: "model-network-route-profile",
          id: "mnrp:anthropic.messages.v1",
          revision: 1,
        },
        providerEffect: 0,
      },
    });
    if (!("value" in anthropic)) return;
    expect(anthropic.value.requestBodyDigest).toBe(anthropic.value.request.bodyDigest);
    expect(harness.adapterCounts().prepareCalls).toBe(2);
    expect(harness.adapterCounts().executeCalls).toBe(0);
    expect(harness.compileCounts()).toBe(2);
    expect(harness.hostCounts()).toBe(0);
  });

  it("compatible routeKey is MODEL_INPUT_INVALID with zero compile", () => {
    const harness = makePort();
    expect(harness.port.prepare({
      intent: INTENT,
      request: REQUEST,
      routeKey: "openai-compatible.chat-completions.v1",
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.adapterCounts().prepareCalls).toBe(1);
    expect(harness.compileCounts()).toBe(0);
    expect(harness.hostCounts()).toBe(0);
  });

  it("execute is MODEL_INPUT_INVALID with zero prepare compile and host", () => {
    const harness = makePort();
    expect(harness.port.execute({
      intent: INTENT,
      request: REQUEST,
      routeKey: OPENAI,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.port.execute(Object.freeze({}))).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.adapterCounts().prepareCalls).toBe(0);
    expect(harness.adapterCounts().executeCalls).toBe(0);
    expect(harness.compileCounts()).toBe(0);
    expect(harness.hostCounts()).toBe(0);
  });

  it("preserves both ordinary receivers and outer sync/Promise/throw mapping", async () => {
    const baseline = makePort();
    let mode: "sync" | "resolve" | "reject" | "throw" = "sync";
    let hostMode: "sync" | "resolve" | "reject" | "throw" = "sync";
    const requestPrepare = {
      prepare(input: unknown): unknown {
        expect(this).toBe(requestPrepare);
        if (mode === "throw") throw new Error("private prepare failure");
        const result = baseline.port.prepare({
          intent: INTENT,
          request: REQUEST,
          routeKey: OPENAI,
        });
        if (result instanceof Promise) throw new Error("baseline unexpectedly async");
        if (result.status !== "ok") return result;
        const requestResult = Object.freeze({
          status: "ok" as const,
          value: Object.freeze({
            request: result.value.request,
            requestBodyDigest: result.value.requestBodyDigest,
            providerEffect: 0 as const,
          }),
        });
        if (mode === "resolve") return Promise.resolve(requestResult);
        if (mode === "reject") return Promise.reject(new Error("private prepare rejection"));
        return requestResult;
      },
    };
    const networkHost = {
      prepare(input: unknown): unknown {
        expect(this).toBe(networkHost);
        if (hostMode === "throw") throw new Error("private host prepare failure");
        const result = createModelNetworkHostPrepare({
          profilePrepare: {
            prepare(inner: unknown) {
              return createModelDispatchRouteProfilePrepare({
                compile: { compileModelDispatchRouteProfile: compileModelDispatchRouteProfileIntentV1 },
              }).prepare(inner);
            },
          },
        }).prepare(input);
        if (hostMode === "resolve") return Promise.resolve(result);
        if (hostMode === "reject") return Promise.reject(new Error("private host prepare rejection"));
        return result;
      },
    };
    const port = createPreparedAttemptNetworkHostPrepare({ requestPrepare, networkHost });
    const input = { intent: INTENT, request: REQUEST, routeKey: OPENAI };
    const sync = port.prepare(input);
    expect(sync).not.toBeInstanceOf(Promise);
    expect(sync).toMatchObject({ status: "ok" });
    mode = "resolve";
    await expect(port.prepare(input)).resolves.toMatchObject({ status: "ok" });
    mode = "reject";
    await expect(port.prepare(input)).resolves.toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
    mode = "throw";
    expect(port.prepare(input)).toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
    mode = "sync";
    hostMode = "resolve";
    await expect(port.prepare(input)).resolves.toMatchObject({ status: "ok" });
    hostMode = "reject";
    await expect(port.prepare(input)).resolves.toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    hostMode = "throw";
    expect(port.prepare(input)).toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
  });

  it("source stays in model/kernel and does not invent origin", () => {
    expect(SOURCE).toContain("createPreparedAttemptNetworkHostPrepare");
    expect(SOURCE).toContain("requestPrepare");
    expect(SOURCE).toContain("networkHost");
    expect(SOURCE).toContain("execute");
    expect(SOURCE).toContain("requestBodyDigest");
    expect(SOURCE).toContain("profileRef");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("function/");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("known_not_dispatched");
    expect(SOURCE).not.toContain("dispatched");
  });
});

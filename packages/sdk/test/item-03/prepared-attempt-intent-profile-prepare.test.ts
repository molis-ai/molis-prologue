import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { sha256Digest } from "../../src/kernel/sha256.js";
import { createPreparedAttemptRequestPrepare } from "../../src/model/adapters/network-preparation/prepared-attempt-request-prepare.js";
import { createPreparedAttemptNetworkHostPrepare } from "../../src/model/adapters/network-preparation/prepared-attempt-network-host-prepare.js";
import { createPreparedAttemptIntentNetworkPrepare } from "../../src/model/adapters/network-preparation/prepared-attempt-intent-network-prepare.js";
import { createPreparedAttemptIntentProfilePrepare } from "../../src/model/adapters/network-preparation/prepared-attempt-intent-profile-prepare.js";
import { createModelDispatchRouteProfilePrepare } from "../../src/model/adapters/network-preparation/dispatch-route-profile-prepare.js";
import { compileModelDispatchRouteProfileIntentV1 } from "../../src/model/core/domain/dispatch-route-profile-intent.js";
import { createModelNetworkHostPrepare } from "../../src/model/adapters/network-preparation/host-prepare.js";

const SOURCE = readFileSync(
  new URL("../../src/model/adapters/network-preparation/prepared-attempt-intent-profile-prepare.ts", import.meta.url),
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
const REQUEST = Object.freeze({
  schemaVersion: 1 as const,
  callId: "call-010-i",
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
const INVALID = Object.freeze({
  status: "error" as const,
  code: "MODEL_INPUT_INVALID" as const,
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

function countedHost(onCompile: () => void, onExecute: () => void) {
  return createModelNetworkHostPrepare({
    profilePrepare: Object.freeze({
      prepare: (input: unknown) => createModelDispatchRouteProfilePrepare({
        compile: Object.freeze({
          compileModelDispatchRouteProfile: (inner: unknown) => {
            onCompile();
            return compileModelDispatchRouteProfileIntentV1(inner);
          },
        }),
      }).prepare(input),
      execute: () => {
        onExecute();
        throw new Error("inner execute must not run");
      },
    }),
  });
}

function makePort() {
  let innerCompileCalls = 0;
  let outerCompileCalls = 0;
  let innerHostCalls = 0;
  let outerHostCalls = 0;
  const adapterHarness = makeAdapter();
  const intentNetworkPrepare = createPreparedAttemptIntentNetworkPrepare({
    requestNetworkPrepare: createPreparedAttemptNetworkHostPrepare({
      requestPrepare: createPreparedAttemptRequestPrepare({
        adapter: adapterHarness.adapter,
      }),
      networkHost: countedHost(
        () => {
          innerCompileCalls += 1;
        },
        () => {
          innerHostCalls += 1;
        },
      ),
    }),
  });
  const networkHost = countedHost(
    () => {
      outerCompileCalls += 1;
    },
    () => {
      outerHostCalls += 1;
    },
  );
  const port = createPreparedAttemptIntentProfilePrepare({
    intentNetworkPrepare,
    networkHost,
  });
  return Object.freeze({
    port,
    intentNetworkPrepare,
    networkHost,
    adapterCounts: () => adapterHarness.counts(),
    innerCompileCounts: () => innerCompileCalls,
    outerCompileCounts: () => outerCompileCalls,
    innerHostCounts: () => innerHostCalls,
    outerHostCounts: () => outerHostCalls,
  });
}

function legalInput(routeKey: string) {
  return Object.freeze({
    ...LEGAL,
    request: REQUEST,
    routeKey,
  });
}

describe("WO-ITEM-03-010-I createPreparedAttemptIntentProfilePrepare", () => {
  it("own keys are prepare and execute", () => {
    const harness = makePort();
    expect(Reflect.ownKeys(harness.port)).toEqual(["prepare", "execute"]);
  });

  it("extra-key is MODEL_INPUT_INVALID with zero prepare and outer compile", () => {
    const harness = makePort();
    const base = legalInput(OPENAI);
    expect(harness.port.prepare({
      ...base,
      execute: true,
    })).toEqual(INVALID);
    expect(harness.port.prepare({
      ...base,
      origin: "x",
    })).toEqual(INVALID);
    expect(harness.port.prepare({
      ...base,
      path: "/v1",
    })).toEqual(INVALID);
    expect(harness.port.prepare({
      ...base,
      url: "x",
    })).toEqual(INVALID);
    expect(harness.port.prepare({
      ...base,
      authorization: "Bearer x",
    })).toEqual(INVALID);
    expect(harness.port.prepare({
      ...base,
      operationId: "pfop:new",
    })).toEqual(INVALID);
    expect(harness.port.prepare({
      ...LEGAL,
      request: REQUEST,
    })).toEqual(INVALID);
    expect(harness.adapterCounts().prepareCalls).toBe(0);
    expect(harness.innerCompileCounts()).toBe(0);
    expect(harness.outerCompileCounts()).toBe(0);
    expect(harness.adapterCounts().executeCalls).toBe(0);
    expect(harness.innerHostCounts()).toBe(0);
    expect(harness.outerHostCounts()).toBe(0);
  });

  it("010-G failure does not enter outer 012-H", () => {
    const harness = makePort();
    expect(harness.port.prepare({
      ...LEGAL,
      policy: Object.freeze({
        ...LEGAL.policy,
        tools: Object.freeze([{ name: "search" }]),
      }),
      request: REQUEST,
      routeKey: OPENAI,
    })).toEqual(INVALID);
    expect(harness.adapterCounts().prepareCalls).toBe(0);
    expect(harness.innerCompileCounts()).toBe(0);
    expect(harness.outerCompileCounts()).toBe(0);
    expect(harness.outerHostCounts()).toBe(0);
  });

  it("prepares openai and anthropic with official profile seven keys", () => {
    const harness = makePort();
    const openai = harness.port.prepare(legalInput(OPENAI));
    expect(openai).toMatchObject({
      status: "ok",
      value: {
        intent: {
          disposition: "existing_attempt",
          newOperationCount: 0,
          newAttemptCount: 0,
        },
        profileRef: {
          kind: "model-network-route-profile",
          id: "mnrp:openai.chat-completions.v1",
          revision: 1,
        },
        profile: {
          phase: "prepare",
          routeKey: "openai.chat-completions.v1",
          method: "POST",
          authScheme: "bearer",
          headerName: "content-type",
          headerValue: "application/json",
          providerEffect: 0,
        },
        providerEffect: 0,
      },
    });
    if (!("value" in openai)) return;
    expect(openai.value.requestBodyDigest).toBe(openai.value.request.bodyDigest);
    const anthropic = harness.port.prepare(legalInput(ANTHROPIC));
    expect(anthropic).toMatchObject({
      status: "ok",
      value: {
        profileRef: {
          kind: "model-network-route-profile",
          id: "mnrp:anthropic.messages.v1",
          revision: 1,
        },
        profile: {
          phase: "prepare",
          routeKey: "anthropic.messages.v1",
          method: "POST",
          authScheme: "x-api-key",
          headerName: "content-type",
          headerValue: "application/json",
          providerEffect: 0,
        },
        providerEffect: 0,
      },
    });
    expect(harness.adapterCounts().prepareCalls).toBe(2);
    expect(harness.innerCompileCounts()).toBe(2);
    expect(harness.outerCompileCounts()).toBe(2);
    expect(harness.adapterCounts().executeCalls).toBe(0);
    expect(harness.innerHostCounts()).toBe(0);
    expect(harness.outerHostCounts()).toBe(0);
  });

  it("compatible routeKey is MODEL_INPUT_INVALID with zero outer compile", () => {
    const harness = makePort();
    expect(harness.port.prepare(legalInput("openai-compatible.chat-completions.v1"))).toEqual(INVALID);
    expect(harness.adapterCounts().prepareCalls).toBe(1);
    expect(harness.innerCompileCounts()).toBe(0);
    expect(harness.outerCompileCounts()).toBe(0);
    expect(harness.outerHostCounts()).toBe(0);
  });

  it("execute is MODEL_INPUT_INVALID with zero prepare compile and host", () => {
    const harness = makePort();
    expect(harness.port.execute(legalInput(OPENAI))).toEqual(INVALID);
    expect(harness.port.execute(Object.freeze({}))).toEqual(INVALID);
    expect(harness.intentNetworkPrepare.execute(Object.freeze({}))).toEqual(INVALID);
    expect(harness.networkHost.execute(Object.freeze({}))).toEqual(INVALID);
    expect(harness.adapterCounts().prepareCalls).toBe(0);
    expect(harness.innerCompileCounts()).toBe(0);
    expect(harness.outerCompileCounts()).toBe(0);
    expect(harness.adapterCounts().executeCalls).toBe(0);
    expect(harness.innerHostCounts()).toBe(0);
    expect(harness.outerHostCounts()).toBe(0);
  });

  it("preserves both ordinary receivers and outer sync/Promise/throw mapping", async () => {
    const baseline = makePort();
    let mode: "sync" | "resolve" | "reject" | "throw" = "sync";
    let hostMode: "sync" | "resolve" | "reject" | "throw" = "sync";
    const intentNetworkPrepare = {
      prepare(input: unknown): unknown {
        expect(this).toBe(intentNetworkPrepare);
        if (mode === "throw") throw new Error("private prepare failure");
        const result = baseline.intentNetworkPrepare.prepare(input);
        if (mode === "resolve") return Promise.resolve(result);
        if (mode === "reject") return Promise.reject(new Error("private prepare rejection"));
        return result;
      },
    };
    const networkHost = {
      prepare(input: unknown): unknown {
        expect(this).toBe(networkHost);
        if (hostMode === "throw") throw new Error("private host prepare failure");
        const result = baseline.networkHost.prepare(input);
        if (hostMode === "resolve") return Promise.resolve(result);
        if (hostMode === "reject") return Promise.reject(new Error("private host prepare rejection"));
        return result;
      },
    };
    const port = createPreparedAttemptIntentProfilePrepare({ intentNetworkPrepare, networkHost });
    const sync = port.prepare(legalInput(OPENAI));
    expect(sync).not.toBeInstanceOf(Promise);
    expect(sync).toMatchObject({ status: "ok" });
    mode = "resolve";
    await expect(port.prepare(legalInput(OPENAI))).resolves.toMatchObject({ status: "ok" });
    mode = "reject";
    await expect(port.prepare(legalInput(OPENAI))).resolves.toEqual(INVALID);
    mode = "throw";
    expect(port.prepare(legalInput(OPENAI))).toEqual(INVALID);
    mode = "sync";
    hostMode = "resolve";
    await expect(port.prepare(legalInput(OPENAI))).resolves.toMatchObject({ status: "ok" });
    hostMode = "reject";
    await expect(port.prepare(legalInput(OPENAI))).resolves.toEqual(INVALID);
    hostMode = "throw";
    expect(port.prepare(legalInput(OPENAI))).toEqual(INVALID);
  });

  it("source stays in model/kernel and does not invent origin", () => {
    expect(SOURCE).toContain("createPreparedAttemptIntentProfilePrepare");
    expect(SOURCE).toContain("intentNetworkPrepare");
    expect(SOURCE).toContain("networkHost");
    expect(SOURCE).toContain("existing_attempt");
    expect(SOURCE).toContain("profileRef");
    expect(SOURCE).toContain("headerName");
    expect(SOURCE).toContain("headerValue");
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

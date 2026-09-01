import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createModelDispatchRouteProfilePrepare } from "../../src/model/adapters/network-preparation/dispatch-route-profile-prepare.js";
import { compileModelDispatchRouteProfileIntentV1 } from "../../src/model/core/domain/dispatch-route-profile-intent.js";

const PORT_SOURCE = readFileSync(
  new URL("../../src/model/adapters/network-preparation/dispatch-route-profile-prepare.ts", import.meta.url),
  "utf8",
);
const DOMAIN_SOURCE = readFileSync(
  new URL("../../src/model/core/domain/dispatch-route-profile-intent.ts", import.meta.url),
  "utf8",
);
const DIGEST = "sha256:9999999999999999999999999999999999999999999999999999999999999999";
const OPENAI = Object.freeze({
  schemaVersion: 1 as const,
  requestBodyDigest: DIGEST,
  routeKey: "openai.chat-completions.v1" as const,
  providerEffect: 0 as const,
});
const ANTHROPIC = Object.freeze({
  schemaVersion: 1 as const,
  requestBodyDigest: DIGEST,
  routeKey: "anthropic.messages.v1" as const,
  providerEffect: 0 as const,
});

function makePort() {
  let compileCalls = 0;
  let executeCalls = 0;
  const port = createModelDispatchRouteProfilePrepare({
    compile: Object.freeze({
      compileModelDispatchRouteProfile: (input: unknown) => {
        compileCalls += 1;
        return compileModelDispatchRouteProfileIntentV1(input);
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

describe("WO-ITEM-03-012-F createModelDispatchRouteProfilePrepare", () => {
  it("extra-key is MODEL_INPUT_INVALID with zero compile", () => {
    const harness = makePort();
    expect(harness.port.prepare({
      ...OPENAI,
      execute: true,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.compileCounts()).toBe(0);
    expect(harness.executeCounts()).toBe(0);
  });

  it("origin path url and authorization are MODEL_INPUT_INVALID with zero compile", () => {
    const harness = makePort();
    expect(harness.port.prepare({
      ...OPENAI,
      origin: "https://api.openai.com",
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.port.prepare({
      ...OPENAI,
      path: "/v1/chat/completions",
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.port.prepare({
      ...OPENAI,
      url: "https://api.openai.com/v1/chat/completions",
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.port.prepare({
      ...OPENAI,
      authorization: "Bearer x",
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.compileCounts()).toBe(0);
    expect(harness.executeCounts()).toBe(0);
  });

  it("prepares openai and anthropic with opaque profileRef", () => {
    const harness = makePort();
    expect(harness.port.prepare(OPENAI)).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        phase: "prepare",
        routeKey: "openai.chat-completions.v1",
        method: "POST",
        authScheme: "bearer",
        headerName: "content-type",
        headerValue: "application/json",
        profileRef: {
          kind: "model-network-route-profile",
          id: "mnrp:openai.chat-completions.v1",
          revision: 1,
        },
        providerEffect: 0,
      },
    });
    expect(harness.port.prepare(ANTHROPIC)).toEqual({
      status: "ok",
      value: {
        schemaVersion: 1,
        phase: "prepare",
        routeKey: "anthropic.messages.v1",
        method: "POST",
        authScheme: "x-api-key",
        headerName: "content-type",
        headerValue: "application/json",
        profileRef: {
          kind: "model-network-route-profile",
          id: "mnrp:anthropic.messages.v1",
          revision: 1,
        },
        providerEffect: 0,
      },
    });
    expect(harness.compileCounts()).toBe(2);
    expect(harness.executeCounts()).toBe(0);
  });

  it("compatible routeKey is MODEL_INPUT_INVALID with zero compile", () => {
    const harness = makePort();
    expect(harness.port.prepare({
      schemaVersion: 1,
      requestBodyDigest: DIGEST,
      routeKey: "openai-compatible.chat-completions.v1",
      providerEffect: 0,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(compileModelDispatchRouteProfileIntentV1({
      schemaVersion: 1,
      requestBodyDigest: DIGEST,
      routeKey: "openai-compatible.chat-completions.v1",
      providerEffect: 0,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.compileCounts()).toBe(0);
    expect(harness.executeCounts()).toBe(0);
  });

  it("nonzero providerEffect is MODEL_INPUT_INVALID with zero compile", () => {
    const harness = makePort();
    expect(harness.port.prepare({
      ...OPENAI,
      providerEffect: 1,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.compileCounts()).toBe(0);
  });

  it("preserves the ordinary-function receiver and sync/Promise/throw mapping", () => {
    let mode: "sync" | "resolve" | "reject" | "throw" = "sync";
    const compile = {
      compileModelDispatchRouteProfile(input: unknown): unknown {
        expect(this).toBe(compile);
        if (mode === "throw") throw new Error("private compile failure");
        const result = compileModelDispatchRouteProfileIntentV1(input);
        if (mode === "resolve") return Promise.resolve(result);
        if (mode === "reject") {
          const rejected = Promise.reject(new Error("private compile rejection"));
          void rejected.catch(() => undefined);
          return rejected;
        }
        return result;
      },
    };
    const port = createModelDispatchRouteProfilePrepare({ compile });
    expect(port.prepare(OPENAI).status).toBe("ok");
    for (const next of ["resolve", "reject", "throw"] as const) {
      mode = next;
      expect(port.prepare(OPENAI)).toEqual({ status: "error", code: "MODEL_INPUT_INVALID" });
    }
  });

  it("source stays in model and does not invent origin or digest", () => {
    expect(PORT_SOURCE).toContain("createModelDispatchRouteProfilePrepare");
    expect(PORT_SOURCE).toContain("compileModelDispatchRouteProfile");
    expect(DOMAIN_SOURCE).toContain("compileModelDispatchRouteProfileIntentV1");
    expect(DOMAIN_SOURCE).toContain("model-network-route-profile");
    expect(DOMAIN_SOURCE).toContain("mnrp:openai.chat-completions.v1");
    expect(PORT_SOURCE).not.toContain("session/application");
    expect(PORT_SOURCE).not.toContain("function/");
    expect(PORT_SOURCE).not.toContain("adapters/");
    expect(PORT_SOURCE).not.toContain("host/");
    expect(PORT_SOURCE).not.toContain("Date.now");
    expect(PORT_SOURCE).not.toContain("fetch(");
    expect(PORT_SOURCE).not.toContain("https://");
    expect(DOMAIN_SOURCE).not.toContain("session/application");
    expect(DOMAIN_SOURCE).not.toContain("function/");
    expect(DOMAIN_SOURCE).not.toContain("adapters/");
    expect(DOMAIN_SOURCE).not.toContain("https://");
    expect(DOMAIN_SOURCE).not.toContain("Date.now");
    expect(DOMAIN_SOURCE).not.toContain("fetch(");
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createModelNetworkHostPrepare } from "../../src/model/ports/network-host.js";
import { createModelDispatchRouteProfilePrepare } from "../../src/model/application/dispatch-route-profile-prepare.js";
import { compileModelDispatchRouteProfileIntentV1 } from "../../src/model/domain/dispatch-route-profile-intent.js";

const SOURCE = readFileSync(
  new URL("../../src/model/ports/network-host.ts", import.meta.url),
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
  let hostCalls = 0;
  const profilePrepare = createModelDispatchRouteProfilePrepare({
    compile: Object.freeze({
      compileModelDispatchRouteProfile: (input: unknown) => {
        compileCalls += 1;
        return compileModelDispatchRouteProfileIntentV1(input);
      },
    }),
  });
  const port = createModelNetworkHostPrepare({
    profilePrepare: Object.freeze({
      prepare: (input: unknown) => profilePrepare.prepare(input),
      execute: () => {
        executeCalls += 1;
        throw new Error("inner execute must not run");
      },
    }),
  });
  return Object.freeze({
    port,
    compileCounts: () => compileCalls,
    executeCounts: () => executeCalls,
    hostCounts: () => hostCalls,
  });
}

describe("WO-ITEM-03-012-H createModelNetworkHostPrepare", () => {
  it("own keys are prepare and execute", () => {
    const harness = makePort();
    expect(Reflect.ownKeys(harness.port)).toEqual(["prepare", "execute"]);
  });

  it("extra-key is MODEL_INPUT_INVALID with zero compile", () => {
    const harness = makePort();
    expect(harness.port.prepare({
      ...OPENAI,
      execute: true,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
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
    expect(harness.hostCounts()).toBe(0);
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
    expect(harness.hostCounts()).toBe(0);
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
    expect(harness.compileCounts()).toBe(0);
    expect(harness.executeCounts()).toBe(0);
  });

  it("execute is MODEL_INPUT_INVALID with zero compile and no host", () => {
    const harness = makePort();
    expect(harness.port.execute({
      ...OPENAI,
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.port.execute(Object.freeze({}))).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(harness.compileCounts()).toBe(0);
    expect(harness.executeCounts()).toBe(0);
    expect(harness.hostCounts()).toBe(0);
  });

  it("source stays in model and does not invent origin", () => {
    expect(SOURCE).toContain("createModelNetworkHostPrepare");
    expect(SOURCE).toContain("profilePrepare");
    expect(SOURCE).toContain("execute");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("function/");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("https://");
    expect(SOURCE).not.toContain("known_not_dispatched");
    expect(SOURCE).not.toContain("dispatched");
  });
});

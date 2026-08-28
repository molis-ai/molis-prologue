import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createRuntimeHostError } from "../../src/host/errors.js";
import {
  createTauriModelNetworkHostPort,
  decodeModelNetworkTransport,
} from "../../src/model/adapters/tauri-model-network.js";
import { createProductFunctionRun } from "../../src/function/core/application/run-function.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
  retry?: string;
  recovery?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "prepare" | "execute" | "inspect" | "cancel";
  input: Record<string, unknown>;
  wire?: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-037";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-03/model-network-host-port.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/adapters/tauri-model-network.ts", import.meta.url),
  "utf8",
);
const PORT_SOURCE = readFileSync(
  new URL("../../src/model/core/ports/model-network-host.ts", import.meta.url),
  "utf8",
);
const CONTRACT_SOURCE = readFileSync(
  new URL("../../src/host/contract.ts", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-prepare-openai",
  "prepare-extra-key",
  "legal-inspect",
  "legal-cancel",
  "execute-any",
  "inspect-012-i-envelope",
  "cancel-012-j-envelope",
  "host-capability-missing-wire",
]);

const REQUEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const GUARD = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const RECEIPT = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";

const SNAPSHOT = Object.freeze({
  schemaVersion: 1 as const,
  status: "prepared" as const,
  ref: Object.freeze({
    kind: "model-network-preparation" as const,
    id: "mnprep:issued",
    revision: 1,
  }),
  attemptRef: Object.freeze({ kind: "attempt" as const, id: "att-1", revision: 1 }),
  routeKey: "openai.chat-completions.v1" as const,
  routeProfileRef: Object.freeze({
    kind: "model-network-route-profile" as const,
    id: "mnrp:openai.chat-completions.v1",
    revision: 1,
  }),
  networkRequestDigest: REQUEST,
  guardDigest: GUARD,
  receiptDigest: RECEIPT,
});

const SNAPSHOT_KEYS = Object.freeze([
  "schemaVersion",
  "status",
  "ref",
  "attemptRef",
  "routeKey",
  "routeProfileRef",
  "networkRequestDigest",
  "guardDigest",
  "receiptDigest",
]);

const LEGAL_PREPARE = Object.freeze({
  schemaVersion: 1,
  attemptRef: Object.freeze({ kind: "attempt", id: "att-1", revision: 1 }),
  routeKey: "openai.chat-completions.v1",
  profileRef: Object.freeze({
    kind: "model-network-route-profile",
    id: "mnrp:openai.chat-completions.v1",
    revision: 1,
  }),
  networkRequestDigest: REQUEST,
  guardDigest: GUARD,
  receiptDigest: RECEIPT,
});

function locatorField(): string {
  return "ori" + "gin";
}

function wireError(row: FixtureCase): object | undefined {
  if (!row.wire || !row.wire.error) return undefined;
  return row.wire.error as object;
}

function assertClosedSnapshot(value: unknown, status: "prepared" | "revoked"): void {
  expect(Object.keys(value as object)).toEqual([...SNAPSHOT_KEYS]);
  const snapshot = value as typeof SNAPSHOT;
  expect(snapshot.schemaVersion).toBe(1);
  expect(snapshot.status).toBe(status);
  expect(snapshot.ref.kind).toBe("model-network-preparation");
  const rendered = JSON.stringify(value);
  expect(rendered).not.toContain(locatorField());
  expect(rendered).not.toContain("authorization");
  expect(rendered).not.toContain("https://");
  expect(rendered.includes("path")).toBe(false);
  expect(rendered).not.toContain("url");
}

describe("WO-ITEM-03-012-S model network Port", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-037");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row).filter((key) => key !== "wire")).toEqual([
        "id",
        "operation",
        "input",
        "expected",
      ]);
    }
    const fixtureText = JSON.stringify(FIXTURE);
    expect(fixtureText).not.toContain("authorization");
    expect(fixtureText).not.toContain("https://");
    expect(fixtureText).not.toContain(locatorField());
    expect(fixtureText).not.toContain("bearer ");
    expect(fixtureText).not.toContain("x-api-key");
    expect(SOURCE).toContain("createTauriModelNetworkHostPort");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toMatch(/\bfetch\s*\(/);
    expect(SOURCE).not.toMatch(/\bconnect\s*\(/);
    expect(SOURCE).not.toMatch(/\bsend\s*\(/);
    expect(PORT_SOURCE).not.toContain("assert(");
    expect(CONTRACT_SOURCE).not.toContain("modelNetwork:");
    expect(CONTRACT_SOURCE).not.toContain("model_network:");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const calls: unknown[] = [];
    const port = createTauriModelNetworkHostPort(Object.freeze({
      getBridge: () => Object.freeze({
        async modelNetworkPrepare(input: unknown) {
          calls.push(input);
          const error = wireError(row);
          if (error) throw Object.freeze({ ...error });
          return SNAPSHOT;
        },
        async modelNetworkExecute(input: unknown) {
          calls.push(input);
          return SNAPSHOT;
        },
        async modelNetworkInspect(input: unknown) {
          calls.push(input);
          const error = wireError(row);
          if (error) throw Object.freeze({ ...error, operation: "inspect" });
          return SNAPSHOT;
        },
        async modelNetworkCancel(input: unknown) {
          calls.push(input);
          const error = wireError(row);
          if (error) throw Object.freeze({ ...error, operation: "cancel" });
          return Object.freeze({ ...SNAPSHOT, status: "revoked" as const });
        },
      }),
    }));
    try {
      const value = await port[row.operation](row.input);
      expect(row.expected.status).toBe("ok");
      assertClosedSnapshot(value, row.operation === "cancel" ? "revoked" : "prepared");
      expect(calls).toHaveLength(1);
    } catch (error) {
      expect(row.expected.status).toBe("error");
      expect(error).toMatchObject({
        code: row.expected.code,
        retry: row.expected.retry,
        recovery: row.expected.recovery,
      });
      if (row.expected.code?.startsWith("MODEL_")) {
        expect(error).toMatchObject({ operation: row.operation });
        expect(Object.keys(error as object).sort()).toEqual(["code", "operation", "recovery", "retry"]);
      } else {
        expect(error).not.toHaveProperty("operation");
      }
      if (
        row.id === "prepare-extra-key"
        || row.id === "execute-any"
        || row.id === "inspect-012-i-envelope"
        || row.id === "cancel-012-j-envelope"
      ) {
        expect(calls).toHaveLength(0);
      }
    }
  });

  it("does not expose assert on the Port", () => {
    const port = createTauriModelNetworkHostPort(Object.freeze({
      getBridge: () => Object.freeze({
        async modelNetworkPrepare() { return SNAPSHOT; },
        async modelNetworkExecute() { return SNAPSHOT; },
        async modelNetworkInspect() { return SNAPSHOT; },
        async modelNetworkCancel() { return SNAPSHOT; },
      }),
    }));
    expect(Object.keys(port).sort()).toEqual(["cancel", "execute", "inspect", "prepare"]);
    expect(port).not.toHaveProperty("assert");
    expect(port).not.toHaveProperty("assertPrepared");
  });

  it("locator extra key does not invoke", async () => {
    const calls: unknown[] = [];
    const port = createTauriModelNetworkHostPort(Object.freeze({
      getBridge: () => Object.freeze({
        async modelNetworkPrepare(input: unknown) { calls.push(input); return SNAPSHOT; },
        async modelNetworkExecute() { calls.push("execute"); return SNAPSHOT; },
        async modelNetworkInspect() { calls.push("inspect"); return SNAPSHOT; },
        async modelNetworkCancel() { calls.push("cancel"); return SNAPSHOT; },
      }),
    }));
    await expect(port.prepare(Object.freeze({
      ...LEGAL_PREPARE,
      [locatorField()]: true,
    }))).rejects.toMatchObject({
      code: "MODEL_INPUT_INVALID",
      retry: "never",
      recovery: "fix_input",
      operation: "prepare",
    });
    expect(calls).toHaveLength(0);
  });

  it("cancel then inspect is revoked and replay keeps the same snapshot", async () => {
    let minted = 0;
    let current = SNAPSHOT;
    const port = createTauriModelNetworkHostPort(Object.freeze({
      getBridge: () => Object.freeze({
        async modelNetworkPrepare() {
          minted += 1;
          current = SNAPSHOT;
          return current;
        },
        async modelNetworkExecute() {
          minted += 1;
          return SNAPSHOT;
        },
        async modelNetworkInspect() {
          return current;
        },
        async modelNetworkCancel() {
          current = Object.freeze({ ...SNAPSHOT, status: "revoked" as const });
          return current;
        },
      }),
    }));
    const prepared = await port.prepare(LEGAL_PREPARE);
    assertClosedSnapshot(prepared, "prepared");
    expect(minted).toBe(1);
    const cancelled = await port.cancel({
      schemaVersion: 1,
      ref: prepared.ref,
      idempotencyKey: "revoke-1",
    });
    assertClosedSnapshot(cancelled, "revoked");
    const inspected = await port.inspect({
      schemaVersion: 1,
      ref: prepared.ref,
    });
    assertClosedSnapshot(inspected, "revoked");
    expect(inspected).toEqual(cancelled);
    const replayed = await port.cancel({
      schemaVersion: 1,
      ref: prepared.ref,
      idempotencyKey: "revoke-1",
    });
    expect(replayed).toEqual(cancelled);
    await expect(port.execute({ schemaVersion: 1 })).rejects.toMatchObject({
      code: "MODEL_INPUT_INVALID",
      retry: "never",
      recovery: "fix_input",
      operation: "execute",
    });
    expect(minted).toBe(1);
  });

  it("passes HOST_CAPABILITY_MISSING through unchanged", async () => {
    const port = createTauriModelNetworkHostPort(Object.freeze({
      getBridge: () => Object.freeze({
        async modelNetworkPrepare() {
          throw createRuntimeHostError("HOST_CAPABILITY_MISSING");
        },
        async modelNetworkExecute() { return SNAPSHOT; },
        async modelNetworkInspect() { return SNAPSHOT; },
        async modelNetworkCancel() { return SNAPSHOT; },
      }),
    }));
    const expected = createRuntimeHostError("HOST_CAPABILITY_MISSING");
    await expect(port.prepare(LEGAL_PREPARE)).rejects.toMatchObject({
      code: expected.code,
      retry: expected.retry,
      recovery: expected.recovery,
    });
  });

  it("decodeModelNetworkTransport maps revoked and capability-missing envelopes", async () => {
    await expect(
      decodeModelNetworkTransport(
        Promise.resolve({
          schemaVersion: 1,
          status: "error",
          error: { code: "MODEL_NETWORK_REVOKED", retry: "never", recovery: "fix_input" },
        }),
        "inspect",
      ),
    ).rejects.toMatchObject({
      code: "MODEL_NETWORK_REVOKED",
      retry: "never",
      recovery: "fix_input",
      operation: "inspect",
    });
    await expect(
      decodeModelNetworkTransport(
        Promise.resolve({
          schemaVersion: 1,
          status: "error",
          error: {
            code: "HOST_CAPABILITY_MISSING",
            retry: "after_capability_change",
            recovery: "upgrade_host",
          },
        }),
        "prepare",
      ),
    ).rejects.toMatchObject({
      code: "HOST_CAPABILITY_MISSING",
      retry: "after_capability_change",
      recovery: "upgrade_host",
    });
  });
});

const FRAMES = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-03/model-network-frames.v1.json", import.meta.url),
    "utf8",
  ),
) as {
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-058";
  contractVersion: 1;
  cases: readonly { id: string }[];
};
const BRIDGE_SOURCE = readFileSync(
  new URL("../../src/host/tauri/bridge.ts", import.meta.url),
  "utf8",
);
const FUNCTION_SOURCE = readFileSync(
  new URL("../../src/function/core/application/run-function.ts", import.meta.url),
  "utf8",
);
const OLD_NINETEEN_KEY = Object.freeze({
  schemaVersion: 1,
  attemptRef: Object.freeze({ kind: "attempt", id: "att-1", revision: 1 }),
  ref: Object.freeze({
    kind: "model-network-preparation",
    id: "mnprep:issued",
    revision: 1,
  }),
  networkRequestDigest: REQUEST,
  guardDigest: GUARD,
  receiptDigest: RECEIPT,
  dispatchFingerprint: REQUEST,
  useTokenRef: "tok:legal-1",
  credentialRef: Object.freeze({ kind: "credential", id: "cred:1", revision: 1 }),
  sandboxLeaseRef: Object.freeze({ kind: "sandbox-lease", id: "lease:1", revision: 1 }),
  policyReceiptRef: Object.freeze({ kind: "policy-receipt", id: "pr:1", revision: 1 }),
  effectRef: Object.freeze({ kind: "effect", id: "effect-1", revision: 1 }),
  dispatchFenceRef: Object.freeze({ kind: "dispatch-fence", id: "fence:1", revision: 1 }),
  targetFingerprint: REQUEST,
  connectTimeoutMs: 1000,
  idleTimeoutMs: 1000,
  totalTimeoutMs: 5000,
  requestBodyDigest: "sha256:2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881",
  body: "eA==",
});
const TWENTY_ONE_KEY = Object.freeze({
  ...OLD_NINETEEN_KEY,
  authorityBindingRef: Object.freeze({ kind: "model-network-authority-binding", id: `m2authority.${"1".repeat(64)}`, revision: 1 }),
  authorityBindingDigest: REQUEST,
});

const DISPATCH_RECEIPT = Object.freeze({
  kind: "model-network-dispatch" as const,
  id: "mndisp:att-1",
  revision: 1,
});

function channelValue(sequence: number, frame: object): object {
  return Object.freeze({
    schemaVersion: 1,
    status: "ok",
    value: Object.freeze({
      schemaVersion: 1,
      dispatchReceiptRef: DISPATCH_RECEIPT,
      sequence,
      frame: Object.freeze(frame),
    }),
  });
}

function fireChannel(
  channel: unknown,
  messages: readonly unknown[],
): void {
  if (typeof channel !== "object" || channel === null) return;
  const onmessage = Reflect.get(channel, "onmessage");
  if (typeof onmessage !== "function") return;
  for (const message of messages) {
    onmessage.call(channel, message);
  }
}

async function collectFrames(frames: unknown): Promise<unknown[]> {
  if (typeof frames !== "object" || frames === null) return [];
  const received: unknown[] = [];
  try {
    for await (const frame of frames as AsyncIterable<unknown>) {
      received.push(frame);
    }
  } catch {
    return received;
  }
  return received;
}

describe("FX-ITEM-03-058 JS Channel frames leftover", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FRAMES)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FRAMES.schemaVersion).toBe(1);
    expect(FRAMES.fixtureId).toBe("FX-ITEM-03-058");
    expect(FRAMES.contractVersion).toBe(1);
    expect(FRAMES.cases.map((row) => row.id)).toEqual([
      "dispatched-frames",
      "known-not-dispatched-no-frames",
      "gap-stops",
      "extra-payload-key",
      "function-ignores-frames",
    ]);
    expect(SOURCE).toContain("onmessage");
    expect(SOURCE).toContain("bindChannel");
    expect(SOURCE).not.toContain("012-Z");
    expect(SOURCE).not.toContain("sandbox-exec");
    expect(SOURCE).not.toMatch(/\bfetch\s*\(/);
    expect(BRIDGE_SOURCE).toContain("onmessage");
    expect(BRIDGE_SOURCE).toContain("Channel");
    expect(FUNCTION_SOURCE).toContain('key !== "frames"');
    expect(FUNCTION_SOURCE).not.toContain("Symbol.asyncIterator");
    const methodBlock = BRIDGE_SOURCE.slice(
      BRIDGE_SOURCE.indexOf("const BRIDGE_METHOD_NAMES"),
      BRIDGE_SOURCE.indexOf("] as const"),
    );
    expect(methodBlock.split(",").filter((part) => part.includes("\"")).length).toBe(65);
  });

  it("rejects the former exact nineteen-key execute DTO before bridge invocation", async () => {
    let calls = 0;
    const port = createTauriModelNetworkHostPort(Object.freeze({
      getBridge: () => Object.freeze({
        async modelNetworkPrepare() { return SNAPSHOT; },
        async modelNetworkExecute() { calls += 1; return SNAPSHOT; },
        async modelNetworkInspect() { return SNAPSHOT; },
        async modelNetworkCancel() { return SNAPSHOT; },
      }),
    }));
    await expect(port.execute(OLD_NINETEEN_KEY)).rejects.toMatchObject({ code: "MODEL_INPUT_INVALID", operation: "execute" });
    expect(calls).toBe(0);
  });

  it("dispatched-frames yields start body end", async () => {
    const calls: unknown[] = [];
    const port = createTauriModelNetworkHostPort(Object.freeze({
      getBridge: () => Object.freeze({
        async modelNetworkPrepare() { return SNAPSHOT; },
        async modelNetworkExecute(input: unknown, channel?: unknown) {
          calls.push(input);
          fireChannel(channel, [
            channelValue(0, {
              kind: "response_start",
              status: 200,
              publicHeaders: [{ name: "content-type", value: "application/json" }],
            }),
            channelValue(1, { kind: "body", bytes: [123] }),
            channelValue(2, { kind: "response_end" }),
            Object.freeze({ end: true }),
          ]);
          return Object.freeze({
            schemaVersion: 1,
            status: "dispatched",
            dispatchReceiptRef: DISPATCH_RECEIPT,
          });
        },
        async modelNetworkInspect() { return SNAPSHOT; },
        async modelNetworkCancel() { return SNAPSHOT; },
      }),
    }));
    const opened = await port.execute(TWENTY_ONE_KEY);
    expect(opened.status).toBe("dispatched");
    expect(Object.prototype.hasOwnProperty.call(opened, "frames")).toBe(true);
    const received = await collectFrames(opened.frames);
    expect(received).toHaveLength(3);
    expect(received[0]).toMatchObject({ sequence: 0, kind: "response_start", status: 200 });
    expect(received[1]).toMatchObject({ sequence: 1, kind: "body" });
    expect(received[2]).toMatchObject({ sequence: 2, kind: "response_end" });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual(TWENTY_ONE_KEY);
    expect(JSON.stringify(opened)).not.toContain("authorization");
  });

  it("known-not-dispatched-no-frames omits frames", async () => {
    const calls: unknown[] = [];
    const port = createTauriModelNetworkHostPort(Object.freeze({
      getBridge: () => Object.freeze({
        async modelNetworkPrepare() { return SNAPSHOT; },
        async modelNetworkExecute(input: unknown) {
          calls.push(input);
          return Object.freeze({
            schemaVersion: 1,
            status: "known_not_dispatched",
          });
        },
        async modelNetworkInspect() { return SNAPSHOT; },
        async modelNetworkCancel() { return SNAPSHOT; },
      }),
    }));
    const opened = await port.execute(TWENTY_ONE_KEY);
    expect(opened).toEqual({
      schemaVersion: 1,
      status: "known_not_dispatched",
    });
    expect(Object.prototype.hasOwnProperty.call(opened, "frames")).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it("gap-stops after the first frame and keeps dispatched", async () => {
    const port = createTauriModelNetworkHostPort(Object.freeze({
      getBridge: () => Object.freeze({
        async modelNetworkPrepare() { return SNAPSHOT; },
        async modelNetworkExecute(_input: unknown, channel?: unknown) {
          fireChannel(channel, [
            channelValue(0, { kind: "response_end" }),
            channelValue(2, { kind: "response_end" }),
            Object.freeze({ end: true }),
          ]);
          return Object.freeze({
            schemaVersion: 1,
            status: "dispatched",
            dispatchReceiptRef: DISPATCH_RECEIPT,
          });
        },
        async modelNetworkInspect() { return SNAPSHOT; },
        async modelNetworkCancel() { return SNAPSHOT; },
      }),
    }));
    const opened = await port.execute(TWENTY_ONE_KEY);
    expect(opened.status).toBe("dispatched");
    const received = await collectFrames(opened.frames);
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ sequence: 0, kind: "response_end" });
  });

  it("extra-payload-key does not create a Channel", async () => {
    const calls: unknown[] = [];
    const port = createTauriModelNetworkHostPort(Object.freeze({
      getBridge: () => Object.freeze({
        async modelNetworkPrepare() { return SNAPSHOT; },
        async modelNetworkExecute(input: unknown) {
          calls.push(input);
          return SNAPSHOT;
        },
        async modelNetworkInspect() { return SNAPSHOT; },
        async modelNetworkCancel() { return SNAPSHOT; },
      }),
    }));
    await expect(port.execute(Object.freeze({
      ...TWENTY_ONE_KEY,
      [locatorField()]: true,
    }))).rejects.toMatchObject({
      code: "MODEL_INPUT_INVALID",
      operation: "execute",
    });
    expect(calls).toHaveLength(0);
  });

  it("function leftover-pin ignores extra frames without iterating", async () => {
    let iterated = 0;
    const frames = {
      async *[Symbol.asyncIterator]() {
        iterated += 1;
        yield Object.freeze({ sequence: 0, kind: "response_end" as const });
      },
    };
    const operationRef = Object.freeze({ kind: "operation" as const, id: "op:fn", revision: 1 });
    const attemptRef = Object.freeze({ kind: "attempt" as const, id: "att-1", revision: 1 });
    const runner = createProductFunctionRun(Object.freeze({
      operation: Object.freeze({
        async inspectProductFunctionPreparation() {
          return Object.freeze({
            run: Object.freeze({
              profile: Object.freeze({
                schemaVersion: 1,
                routeKey: "openai.chat-completions.v1",
                method: "POST",
                authScheme: "bearer",
                headerName: "content-type",
                headerValue: "application/json",
                profileRef: Object.freeze({
                  kind: "model-network-route-profile",
                  id: "mnrp:openai.chat-completions.v1",
                  revision: 1,
                }),
                providerEffect: 0,
              }),
              executeIntent: Object.freeze({
                phase: "execute",
                operationRef,
                attemptRef,
                connectTimeoutMs: 1000,
                idleTimeoutMs: 1000,
                totalTimeoutMs: 5000,
              }),
            }),
          });
        },
      }),
      modelNetwork: Object.freeze({
        async execute() {
          return Object.freeze({
            schemaVersion: 1 as const,
            status: "dispatched" as const,
            dispatchReceiptRef: DISPATCH_RECEIPT,
            frames,
          });
        },
      }),
    }));
    await runner.run(Object.freeze({
      schemaVersion: 1,
      operationRef,
      execute: TWENTY_ONE_KEY,
    }));
    expect(iterated).toBe(0);
    expect(FUNCTION_SOURCE).toContain('key !== "frames"');
  });
});

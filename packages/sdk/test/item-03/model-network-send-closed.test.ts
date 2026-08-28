import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  createTauriModelNetworkHostPort,
  decodeModelNetworkTransport,
} from "../../src/model/adapters/tauri-model-network.js";

type Expected = Readonly<{
  status: "ok" | "error";
  code?: string;
  retry?: string;
  recovery?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "execute";
  input: Record<string, unknown>;
  wire?: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-038";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../fixtures/item-03/model-network-send-closed.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/adapters/tauri-model-network.ts", import.meta.url),
  "utf8",
);
const RUST_SOURCE = readFileSync(
  new URL("../../../../crates/prologue-host-tauri/src/model_network.rs", import.meta.url),
  "utf8",
);

const REQUIRED_IDS = Object.freeze([
  "legal-six-key-prepared",
  "extra-key",
  "execute-any",
  "envelope-012-h",
  "inspect-fingerprint-forbidden",
  "reason-forbidden",
  "missing-row",
  "revoked",
]);

const REQUEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const GUARD = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const RECEIPT = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const FINGERPRINT = "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";

const SIX_KEY_EXECUTE = Object.freeze({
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
});

const LEGAL_EXECUTE = Object.freeze({
  ...SIX_KEY_EXECUTE,
  dispatchFingerprint: FINGERPRINT,
  authorityBindingRef: Object.freeze({ kind: "model-network-authority-binding", id: `m2authority.${"1".repeat(64)}`, revision: 1 }),
  authorityBindingDigest: REQUEST,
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

function locatorField(): string {
  return "ori" + "gin";
}

function invokeIds(): readonly string[] {
  return Object.freeze(["missing-row", "revoked"]);
}

describe("WO-ITEM-03-012-T model network send closed", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-038");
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
    expect(SOURCE).toContain("compileExecute");
    expect(SOURCE).toContain("MODEL_NETWORK_SEND_CLOSED");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toMatch(/\bfetch\s*\(/);
    expect(SOURCE).not.toMatch(/\bconnect\s*\(/);
    expect(SOURCE).not.toMatch(/\bsend\s*\(/);
    expect(SOURCE).not.toContain("https://");
    expect(RUST_SOURCE).toContain("http::Method::POST");
    expect(RUST_SOURCE).toContain("rustls::ProtocolVersion::TLSv1_2");
    expect(RUST_SOURCE).toContain("fn refuse_request_bytes");
    expect(RUST_SOURCE).not.toContain("fn execute");
    expect(RUST_SOURCE).not.toContain("fn send");
    expect(RUST_SOURCE).not.toContain("fn connect");
    expect(RUST_SOURCE).not.toContain("fn dns");
    expect(RUST_SOURCE).not.toContain("https://");
    expect(RUST_SOURCE).not.toContain("ClientConfig");
    expect(RUST_SOURCE).not.toContain("dangerous()");
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const calls: unknown[] = [];
    const port = createTauriModelNetworkHostPort(Object.freeze({
      getBridge: () => Object.freeze({
        async modelNetworkPrepare() {
          return {};
        },
        async modelNetworkExecute(input: unknown) {
          calls.push(input);
          if (row.wire) return row.wire;
          return {
            schemaVersion: 1,
            status: "error",
            error: {
              code: "MODEL_NETWORK_SEND_CLOSED",
              retry: "never",
              recovery: "fix_input",
            },
          };
        },
        async modelNetworkInspect() {
          return {};
        },
        async modelNetworkCancel() {
          return {};
        },
      }),
    }));
    await expect(port.execute(row.input)).rejects.toMatchObject({
      code: row.expected.code,
      retry: row.expected.retry,
      recovery: row.expected.recovery,
      operation: "execute",
    });
    if (invokeIds().includes(row.id)) {
      expect(calls).toHaveLength(1);
      expect(calls[0]).toEqual(row.input);
    } else {
      expect(calls).toHaveLength(0);
    }
  });

  it("locator extra key does not invoke", async () => {
    const calls: unknown[] = [];
    const port = createTauriModelNetworkHostPort(Object.freeze({
      getBridge: () => Object.freeze({
        async modelNetworkPrepare() { return {}; },
        async modelNetworkExecute(input: unknown) { calls.push(input); return {}; },
        async modelNetworkInspect() { return {}; },
        async modelNetworkCancel() { return {}; },
      }),
    }));
    await expect(port.execute(Object.freeze({
      ...LEGAL_EXECUTE,
      [locatorField()]: true,
    }))).rejects.toMatchObject({
      code: "MODEL_INPUT_INVALID",
      retry: "never",
      recovery: "fix_input",
      operation: "execute",
    });
    expect(calls).toHaveLength(0);
  });

  it("host ok is unavailable", async () => {
    const calls: unknown[] = [];
    const port = createTauriModelNetworkHostPort(Object.freeze({
      getBridge: () => Object.freeze({
        async modelNetworkPrepare() { return {}; },
        async modelNetworkExecute(input: unknown) {
          calls.push(input);
          return { schemaVersion: 1, status: "ok", value: { schemaVersion: 1 } };
        },
        async modelNetworkInspect() { return {}; },
        async modelNetworkCancel() { return {}; },
      }),
    }));
    await expect(port.execute(LEGAL_EXECUTE)).rejects.toMatchObject({
      code: "MODEL_NETWORK_UNAVAILABLE",
      retry: "after_restart",
      recovery: "reopen_runtime",
      operation: "execute",
    });
    expect(calls).toHaveLength(1);
  });

  it("same eight keys twice still refuse", async () => {
    const calls: unknown[] = [];
    const port = createTauriModelNetworkHostPort(Object.freeze({
      getBridge: () => Object.freeze({
        async modelNetworkPrepare() { return {}; },
        async modelNetworkExecute(input: unknown) {
          calls.push(input);
          return {
            schemaVersion: 1,
            status: "error",
            error: {
              code: "MODEL_NETWORK_SEND_CLOSED",
              retry: "never",
              recovery: "fix_input",
            },
          };
        },
        async modelNetworkInspect() { return {}; },
        async modelNetworkCancel() { return {}; },
      }),
    }));
    await expect(port.execute(LEGAL_EXECUTE)).rejects.toMatchObject({
      code: "MODEL_NETWORK_SEND_CLOSED",
      retry: "never",
      recovery: "fix_input",
      operation: "execute",
    });
    await expect(port.execute(LEGAL_EXECUTE)).rejects.toMatchObject({
      code: "MODEL_NETWORK_SEND_CLOSED",
      retry: "never",
      recovery: "fix_input",
      operation: "execute",
    });
    expect(calls).toHaveLength(2);
  });

  it("decodeModelNetworkTransport maps send-closed envelopes", async () => {
    await expect(
      decodeModelNetworkTransport(
        Promise.resolve({
          schemaVersion: 1,
          status: "error",
          error: { code: "MODEL_NETWORK_SEND_CLOSED", retry: "never", recovery: "fix_input" },
        }),
        "execute",
      ),
    ).rejects.toMatchObject({
      code: "MODEL_NETWORK_SEND_CLOSED",
      retry: "never",
      recovery: "fix_input",
      operation: "execute",
    });
  });
});

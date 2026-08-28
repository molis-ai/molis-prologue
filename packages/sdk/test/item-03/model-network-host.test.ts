import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createTauriModelNetworkHostPort } from "../../src/model/adapters/tauri-model-network.js";

type CaseRow = Readonly<{
  caseId: string;
  family: string;
  schedule: readonly string[];
  expected: Readonly<{ status: string; secondRequestCount: number }>;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-053";
  positiveCases: readonly CaseRow[];
  negativeCases: readonly CaseRow[];
  recoveryCases: readonly CaseRow[];
  concurrencyCases: readonly CaseRow[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-03/model-network-host.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/adapters/tauri-model-network.ts", import.meta.url),
  "utf8",
);
const RUST_SOURCE = readFileSync(
  new URL("../../../../crates/prologue-host-tauri/src/model_network.rs", import.meta.url),
  "utf8",
);
const LIB_SOURCE = readFileSync(
  new URL("../../../../crates/prologue-host-tauri/src/lib.rs", import.meta.url),
  "utf8",
);

const REQUEST = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const GUARD = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const RECEIPT = "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const FINGERPRINT = "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";

const EIGHT_KEY = Object.freeze({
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
  dispatchFingerprint: FINGERPRINT,
  useTokenRef: "tok:legal-1",
});

const TWENTY_ONE_KEY = Object.freeze({
  ...EIGHT_KEY,
  authorityBindingRef: Object.freeze({ kind: "model-network-authority-binding", id: `m2authority.${"1".repeat(64)}`, revision: 1 }),
  authorityBindingDigest: REQUEST,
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

describe("WO-ITEM-03-012 live send host oracle", () => {
  it("fixture root counts and forbidden bytes", () => {
    expect(Object.keys(FIXTURE).sort()).toEqual([
      "concurrencyCases",
      "fixtureId",
      "negativeCases",
      "positiveCases",
      "recoveryCases",
      "schemaVersion",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-053");
    expect(FIXTURE.positiveCases).toHaveLength(4);
    expect(FIXTURE.negativeCases).toHaveLength(10);
    expect(FIXTURE.recoveryCases).toHaveLength(6);
    expect(FIXTURE.concurrencyCases).toHaveLength(4);
    const rows = [
      ...FIXTURE.positiveCases,
      ...FIXTURE.negativeCases,
      ...FIXTURE.recoveryCases,
      ...FIXTURE.concurrencyCases,
    ];
    expect(rows.map((row) => row.caseId)).toEqual([
      "NET-POS-openai-planted-public",
      "NET-POS-anthropic-planted-public",
      "NET-POS-same-fingerprint-replay-zero-second",
      "NET-POS-header-names-no-auth-value",
      "NET-NEG-eight-key-invalid",
      "NET-NEG-lease-missing",
      "NET-NEG-policy-missing",
      "NET-NEG-fence-missing",
      "NET-NEG-empty-dns",
      "NET-NEG-loopback-planted",
      "NET-NEG-mixed-public-private",
      "NET-NEG-body-digest-mismatch",
      "NET-NEG-extra-authorization-header",
      "NET-NEG-compatible-route",
      "NET-REC-assert-fail-zero-write",
      "NET-REC-cancel-before-write",
      "NET-REC-cancel-after-frame-inspect-wins",
      "NET-REC-channel-end-without-response-end",
      "NET-REC-late-frame-ignored",
      "NET-REC-restart-after-promote-unknown",
      "NET-CON-two-execute-one-winner",
      "NET-CON-idle-vs-frame",
      "NET-CON-cancel-vs-terminal-inspect",
      "NET-CON-outstanding-unsent-at-most-one",
    ]);
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual(["caseId", "expected", "family", "schedule"]);
      expect(row.expected.secondRequestCount).toBe(0);
    }
    const text = JSON.stringify(FIXTURE);
    expect(text).not.toMatch(/bearer |x-api-key|api[_-]?key|secret|tokenValue|prompt|responseBody|https:\/\/|\/Users\//i);
    expect(SOURCE).toContain("compileExecute");
    expect(SOURCE).toContain("copyOpenResult");
    expect(SOURCE).not.toContain("new Date");
    expect(RUST_SOURCE).toContain("handle_with_touch");
    expect(RUST_SOURCE).not.toContain("fn execute");
    expect(RUST_SOURCE).not.toContain("fn send");
    expect(RUST_SOURCE).not.toContain("fn connect");
    expect(RUST_SOURCE).not.toContain("fn dns");
    expect(RUST_SOURCE).not.toContain("https://");
    expect(LIB_SOURCE).toContain("frames: Channel");
    expect(LIB_SOURCE).toContain("MODEL_NETWORK_TIMEOUT");
    expect(LIB_SOURCE).toContain("MODEL_NETWORK_CANCELLED");
  });

  it("rejects eight-key execute before invoke", async () => {
    const calls: unknown[] = [];
    const port = createTauriModelNetworkHostPort(Object.freeze({
      getBridge: () => Object.freeze({
        async modelNetworkPrepare() { return {}; },
        async modelNetworkExecute(input: unknown) { calls.push(input); return {}; },
        async modelNetworkInspect() { return {}; },
        async modelNetworkCancel() { return {}; },
      }),
    }));
    await expect(port.execute(EIGHT_KEY)).rejects.toMatchObject({
      code: "MODEL_INPUT_INVALID",
      operation: "execute",
    });
    expect(calls).toHaveLength(0);
  });

  it("opens known_not_dispatched for legal twenty-one-key mock", async () => {
    const calls: unknown[] = [];
    const port = createTauriModelNetworkHostPort(Object.freeze({
      getBridge: () => Object.freeze({
        async modelNetworkPrepare() { return {}; },
        async modelNetworkExecute(input: unknown) {
          calls.push(input);
          return {
            schemaVersion: 1,
            status: "known_not_dispatched",
          };
        },
        async modelNetworkInspect() { return {}; },
        async modelNetworkCancel() { return {}; },
      }),
    }));
    await expect(port.execute(TWENTY_ONE_KEY)).resolves.toEqual({
      schemaVersion: 1,
      status: "known_not_dispatched",
    });
    expect(calls).toHaveLength(1);
  });

  it("opens dispatched with receipt for planted mock", async () => {
    const port = createTauriModelNetworkHostPort(Object.freeze({
      getBridge: () => Object.freeze({
        async modelNetworkPrepare() { return {}; },
        async modelNetworkExecute() {
          return {
            schemaVersion: 1,
            status: "dispatched",
            dispatchReceiptRef: {
              kind: "model-network-dispatch",
              id: "mndisp:att-1",
              revision: 1,
            },
          };
        },
        async modelNetworkInspect() { return {}; },
        async modelNetworkCancel() { return {}; },
      }),
    }));
    const opened = await port.execute(TWENTY_ONE_KEY);
    expect(opened).toMatchObject({
      schemaVersion: 1,
      status: "dispatched",
      dispatchReceiptRef: {
        kind: "model-network-dispatch",
        id: "mndisp:att-1",
        revision: 1,
      },
    });
    expect(Object.prototype.hasOwnProperty.call(opened, "frames")).toBe(true);
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createTauriModelNetworkDurableDispatchAuthorityPortV1 } from "../../src/model/adapters/tauri-model-network.js";

const FIXTURE = JSON.parse(readFileSync(new URL("../fixtures/item-03/model-network-dispatch-inspection.v1.json", import.meta.url), "utf8"));
const D = `sha256:${"1".repeat(64)}`;
const BINDING = Object.freeze({ kind: "model-network-authority-binding" as const, id: `m2authority.${"1".repeat(64)}`, revision: 1 });
const ATTEMPT = Object.freeze({ kind: "attempt" as const, id: "attempt-1", revision: 1 });
const LEASE = Object.freeze({ kind: "sandbox-lease" as const, id: "lease-1", revision: 1 });
const POLICY = Object.freeze({ kind: "policy-receipt" as const, id: "policy-1", revision: 1 });
const EFFECT = Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 });
const FENCE = Object.freeze({ kind: "dispatch-fence" as const, id: "fence-1", revision: 1 });

function envelope(value: unknown) { return Object.freeze({ schemaVersion: 1, status: "ok", value }); }
function binding(phase: string) { return Object.freeze({ schemaVersion: 1, kind: "binding", authorityBindingRef: BINDING, authorityBindingDigest: D, attemptRef: ATTEMPT, sandboxLeaseRef: LEASE, policyReceiptRef: POLICY, originalPreparedEffectRef: EFFECT, dispatchFenceRef: FENCE, dispatchFingerprint: D, phase, receiptDigest: D, storeRevision: 1 }); }

describe("WO-ITEM-03-029 durable dispatch inspection adapter", () => {
  it.each(FIXTURE.phases)("closed-decodes stored binding phase %s", async (phase: string) => {
    const calls: unknown[] = [];
    const port = createTauriModelNetworkDurableDispatchAuthorityPortV1(Object.freeze({ getBridge: () => Object.freeze({
      async modelNetworkPrepare() {}, async modelNetworkExecute() {}, async modelNetworkCancel() {},
      async modelNetworkInspect(input: unknown) { calls.push(input); return envelope(binding(phase)); },
    }) }));
    await expect(port.inspectBinding(Object.freeze({ schemaVersion: 1, authorityBindingRef: BINDING }))).resolves.toMatchObject({ phase, authorityBindingDigest: D });
    expect(calls).toEqual([Object.freeze({ schemaVersion: 1, operation: "inspect_authority_binding", authorityBindingRef: BINDING })]);
  });

  it.each([
    Object.freeze({ schemaVersion: 1, status: "known_not_dispatched", receiptDigest: D, storeRevision: 4 }),
    Object.freeze({ schemaVersion: 1, status: "active", dispatchReceiptRef: Object.freeze({ kind: "model-network-dispatch", id: "mndisp:attempt-1", revision: 1 }), receiptDigest: D, storeRevision: 4 }),
    Object.freeze({ schemaVersion: 1, status: "dispatched_terminal", dispatchReceiptRef: Object.freeze({ kind: "model-network-dispatch", id: "mndisp:attempt-1", revision: 1 }), terminal: "ended", receiptDigest: D, storeRevision: 5 }),
    Object.freeze({ schemaVersion: 1, status: "unknown", reasonCode: "HOST_RESTARTED", receiptDigest: D, storeRevision: 5 }),
  ])("closed-decodes Host-owned $status", async (value) => {
    const port = createTauriModelNetworkDurableDispatchAuthorityPortV1(Object.freeze({ getBridge: () => Object.freeze({
      async modelNetworkPrepare() {}, async modelNetworkExecute() {}, async modelNetworkCancel() {}, async modelNetworkInspect() { return envelope(value); },
    }) }));
    await expect(port.inspect(Object.freeze({ schemaVersion: 1, authorityBindingRef: BINDING, authorityBindingDigest: D }))).resolves.toEqual(value);
  });

  it("rejects missing digest and malformed response without synthesizing state", async () => {
    let calls = 0;
    const port = createTauriModelNetworkDurableDispatchAuthorityPortV1(Object.freeze({ getBridge: () => Object.freeze({
      async modelNetworkPrepare() {}, async modelNetworkExecute() {}, async modelNetworkCancel() {}, async modelNetworkInspect() { calls += 1; return envelope({ schemaVersion: 1, status: "known_not_dispatched" }); },
    }) }));
    await expect(port.inspect(Object.freeze({ schemaVersion: 1, authorityBindingRef: BINDING }) as any)).rejects.toMatchObject({ code: "MODEL_INPUT_INVALID" });
    expect(calls).toBe(0);
    await expect(port.inspect(Object.freeze({ schemaVersion: 1, authorityBindingRef: BINDING, authorityBindingDigest: D }))).rejects.toMatchObject({ code: "HOST_RESPONSE_INVALID" });
  });
});

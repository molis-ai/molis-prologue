import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyHookRegistrationStateV1 } from "../../../src/hooks/core/domain/registration-state.js";
import { validateHookReceiptCoreV1 } from "../../../src/hooks/core/domain/receipt-core.js";
import { validateHookSnapshotCoreV1 } from "../../../src/hooks/core/domain/hook-snapshot.js";

type Expected = Readonly<{
  status: "ok" | "error";
  refId?: string;
  hookId?: string;
  eventId?: string;
  state?: string;
  replayed?: boolean;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-15-023";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-15/hook-receipt-core.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/hooks/core/domain/receipt-core.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-outcome",
  "missing-replayed",
  "missing-ref",
  "wrong-kind",
  "extra-root",
  "unknown-state",
] as const;

const LEGAL_DEF = Object.freeze({
  id: "hook.pre-tool",
  version: "1.0.0",
  priority: 10,
  events: Object.freeze(["PreToolUse"]),
  handler: Object.freeze({ kind: "callback", callbackId: "cb.1" }),
  retrySafety: "pure",
});

const LEGAL_STATE = Object.freeze({ state: "active" });

const LEGAL_SNAP = Object.freeze({
  schemaVersion: 1,
  ref: Object.freeze({ kind: "hook", id: "hook.1", revision: 1 }),
  state: "active",
  revision: 1,
  definition: LEGAL_DEF,
  registrationSequence: 0,
});

const LEGAL_RCPT = Object.freeze({
  schemaVersion: 1,
  ref: Object.freeze({ kind: "hook-receipt" as const, id: "hr.1", revision: 1 }),
  hookRef: Object.freeze({ kind: "hook" as const, id: "hook.1", revision: 1 }),
  sourceEventRef: Object.freeze({ kind: "event" as const, id: "ev.1", revision: 1 }),
  state: "prepared",
  replayed: false,
});

describe("FX-ITEM-15-023 HookReceipt core envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-15-023");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateHookReceiptCoreV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("HOOK_RECEIPT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("HOOK_RCPT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("HOOK_SNAPSHOT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("ADMIN_INPUT_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.ref)).toBe(true);
    expect(Object.isFrozen(result.value.hookRef)).toBe(true);
    expect(Object.isFrozen(result.value.sourceEventRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "ref",
      "hookRef",
      "sourceEventRef",
      "state",
      "replayed",
    ]);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.ref).toEqual({
      kind: "hook-receipt",
      id: row.expected.refId,
      revision: 1,
    });
    expect(result.value.hookRef).toEqual({
      kind: "hook",
      id: row.expected.hookId,
      revision: 1,
    });
    expect(result.value.sourceEventRef).toEqual({
      kind: "event",
      id: row.expected.eventId,
      revision: 1,
    });
    expect(result.value.state).toBe(row.expected.state);
    expect(result.value.replayed).toBe(row.expected.replayed);
    expect(Object.prototype.hasOwnProperty.call(result.value, "deliveryKey")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "outcome")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "timeoutMs")).toBe(false);
  });

  it("SNAP six-key and 001-F one-key envelopes are independently illegal here", () => {
    expect(validateHookSnapshotCoreV1(LEGAL_SNAP).status).toBe("ok");
    expect(classifyHookRegistrationStateV1(LEGAL_STATE).status).toBe("ok");
    expect(validateHookReceiptCoreV1(LEGAL_SNAP)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(validateHookReceiptCoreV1(LEGAL_STATE)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(validateHookSnapshotCoreV1(LEGAL_RCPT)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(classifyHookRegistrationStateV1(LEGAL_RCPT)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    const result = validateHookReceiptCoreV1(LEGAL_RCPT);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.ref.id).toBe("hr.1");
    expect(result.value.state).toBe("prepared");
    expect(result.value.replayed).toBe(false);
  });

  it("schemaVersion string 1 and replayed=1 are HOOK_OUTPUT_INVALID; replayed=true is ok", () => {
    expect(
      validateHookReceiptCoreV1({
        ...LEGAL_RCPT,
        schemaVersion: "1",
      }),
    ).toEqual({ status: "error", code: "HOOK_OUTPUT_INVALID" });
    expect(
      validateHookReceiptCoreV1({
        ...LEGAL_RCPT,
        replayed: 1,
      }),
    ).toEqual({ status: "error", code: "HOOK_OUTPUT_INVALID" });
    const replayed = validateHookReceiptCoreV1({
      ...LEGAL_RCPT,
      replayed: true,
    });
    expect(replayed.status).toBe("ok");
    if (replayed.status !== "ok") throw new Error("expected ok");
    expect(replayed.value.replayed).toBe(true);
  });

  it("running continued blocked failed reconciliation_required are legal invocation states", () => {
    for (const state of [
      "running",
      "continued",
      "blocked",
      "failed",
      "reconciliation_required",
    ] as const) {
      const result = validateHookReceiptCoreV1({
        ...LEGAL_RCPT,
        state,
      });
      expect(result.status).toBe("ok");
      if (result.status !== "ok") throw new Error("expected ok");
      expect(result.value.state).toBe(state);
    }
  });

  it("source does not extract SNAP/DEF/001-F or invent receipt codes", () => {
    expect(SOURCE).not.toContain("validateHookSnapshotCoreV1");
    expect(SOURCE).not.toContain("validateHookDefinitionP0V1");
    expect(SOURCE).not.toContain("classifyHookRegistrationStateV1");
    expect(SOURCE).not.toContain("classifyHookOutcomeV1");
    expect(SOURCE).not.toContain("validateHookIdentityV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("HOOK_RECEIPT_INVALID");
    expect(SOURCE).not.toContain("HOOK_RCPT_INVALID");
    expect(SOURCE).not.toContain("HOOK_SNAPSHOT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("character/domain");
  });
});

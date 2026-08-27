import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { classifyHookRegistrationStateV1 } from "../../../src/hooks/core/domain/registration-state.js";
import { validateHookReceiptAttemptV1 } from "../../../src/hooks/core/domain/receipt-attempt.js";
import { validateHookReceiptCoreV1 } from "../../../src/hooks/core/domain/receipt-core.js";
import { validateHookReceiptEffectV1 } from "../../../src/hooks/core/domain/receipt-effect.js";
import { validateHookReceiptJoinV1 } from "../../../src/hooks/core/domain/receipt-join.js";
import { validateHookSnapshotCoreV1 } from "../../../src/hooks/core/domain/hook-snapshot.js";

type Expected = Readonly<{
  status: "ok" | "error";
  refId?: string;
  hookId?: string;
  eventId?: string;
  state?: string;
  replayed?: boolean;
  effectId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-15-033";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-15/hook-receipt-join.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/hooks/core/domain/receipt-join.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-attempt",
  "extra-hash",
  "missing-effect",
  "missing-replayed",
  "wrong-kind",
  "extra-root",
  "extra-outcome",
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

const LEGAL_ATTEMPT = Object.freeze({
  ...LEGAL_RCPT,
  handlerAttemptRef: Object.freeze({ kind: "attempt" as const, id: "att.1", revision: 1 }),
});

const LEGAL_EFFECT_REF = Object.freeze({
  kind: "effect" as const,
  id: "eff.1",
  revision: 1,
});

const LEGAL_JOIN = Object.freeze({
  ...LEGAL_RCPT,
  effectRef: LEGAL_EFFECT_REF,
});

const LEGAL_EFFECT = Object.freeze({
  ...LEGAL_ATTEMPT,
  effectRef: LEGAL_EFFECT_REF,
});

describe("FX-ITEM-15-033 HookReceipt RCPT+effectRef envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-15-033");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateHookReceiptJoinV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("HOOK_JOIN_INVALID");
      expect(result.status === "error" && result.code).not.toBe("HOOK_EFFECT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("HOOK_ATTEMPT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("HOOK_RECEIPT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("HOOK_RCPT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("HOOK_SNAPSHOT_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.effectRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "ref",
      "hookRef",
      "sourceEventRef",
      "state",
      "replayed",
      "effectRef",
    ]);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.ref.id).toBe(row.expected.refId);
    expect(result.value.hookRef.id).toBe(row.expected.hookId);
    expect(result.value.sourceEventRef.id).toBe(row.expected.eventId);
    expect(result.value.state).toBe(row.expected.state);
    expect(result.value.replayed).toBe(row.expected.replayed);
    expect(result.value.effectRef).toEqual({
      kind: "effect",
      id: row.expected.effectId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "handlerAttemptRef")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "deliveryKey")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "outcome")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "timeoutMs")).toBe(false);
  });

  it("RCPT six-key, ATTEMPT seven-key, EFFECT eight-key, SNAP six-key and 001-F one-key envelopes are independently illegal here", () => {
    expect(validateHookReceiptCoreV1(LEGAL_RCPT).status).toBe("ok");
    expect(validateHookReceiptAttemptV1(LEGAL_ATTEMPT).status).toBe("ok");
    expect(validateHookReceiptEffectV1(LEGAL_EFFECT).status).toBe("ok");
    expect(validateHookSnapshotCoreV1(LEGAL_SNAP).status).toBe("ok");
    expect(classifyHookRegistrationStateV1(LEGAL_STATE).status).toBe("ok");
    expect(validateHookReceiptJoinV1(LEGAL_RCPT)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(validateHookReceiptJoinV1(LEGAL_ATTEMPT)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(validateHookReceiptJoinV1(LEGAL_EFFECT)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(validateHookReceiptJoinV1(LEGAL_SNAP)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(validateHookReceiptJoinV1(LEGAL_STATE)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(validateHookReceiptCoreV1(LEGAL_JOIN)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    const result = validateHookReceiptJoinV1(LEGAL_JOIN);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.effectRef).toEqual(LEGAL_EFFECT_REF);
  });

  it("schemaVersion string 1 and effectRef.revision=-0 are HOOK_OUTPUT_INVALID", () => {
    expect(
      validateHookReceiptJoinV1({
        ...LEGAL_JOIN,
        schemaVersion: "1",
      }),
    ).toEqual({ status: "error", code: "HOOK_OUTPUT_INVALID" });
    expect(
      validateHookReceiptJoinV1({
        ...LEGAL_JOIN,
        effectRef: { kind: "effect", id: "eff.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "HOOK_OUTPUT_INVALID" });
  });

  it("source extracts RCPT and does not invent join codes", () => {
    expect(SOURCE).toContain("validateHookReceiptCoreV1");
    expect(SOURCE).not.toContain("validateHookReceiptAttemptV1");
    expect(SOURCE).not.toContain("validateHookReceiptEffectV1");
    expect(SOURCE).not.toContain("validateHookSnapshotCoreV1");
    expect(SOURCE).not.toContain("validateHookDefinitionP0V1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("HOOK_JOIN_INVALID");
    expect(SOURCE).not.toContain("HOOK_EFFECT_INVALID");
    expect(SOURCE).not.toContain("HOOK_ATTEMPT_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("character/domain");
    expect(SOURCE).not.toContain("session/domain");
    expect(SOURCE).not.toContain("skill/domain");
  });
});

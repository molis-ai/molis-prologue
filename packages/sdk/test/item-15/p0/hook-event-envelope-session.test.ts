import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { validateHookEventEnvelopeCoreV1 } from "../../../src/hooks/core/domain/event-envelope.js";
import { validateHookEventEnvelopeSessionV1 } from "../../../src/hooks/core/domain/event-envelope-session.js";
import { validateHookEventsV1 } from "../../../src/hooks/core/domain/hook-events.js";
import { classifyHookRegistrationStateV1 } from "../../../src/hooks/core/domain/registration-state.js";
import { validateHookReceiptAttemptV1 } from "../../../src/hooks/core/domain/receipt-attempt.js";
import { validateHookReceiptCoreV1 } from "../../../src/hooks/core/domain/receipt-core.js";
import { validateHookReceiptEffectV1 } from "../../../src/hooks/core/domain/receipt-effect.js";
import { validateHookSnapshotCoreV1 } from "../../../src/hooks/core/domain/hook-snapshot.js";

type Expected = Readonly<{
  status: "ok" | "error";
  eventId?: string;
  type?: string;
  subjectKind?: string;
  subjectId?: string;
  deadlineAt?: string;
  sessionId?: string;
  code?: string;
}>;

type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-15-027";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(
    new URL("../../fixtures/item-15/hook-event-envelope-session.v1.json", import.meta.url),
    "utf8",
  ),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/hooks/core/domain/event-envelope-session.ts", import.meta.url),
  "utf8",
);
const CASE_IDS = [
  "legal-min",
  "extra-hash",
  "extra-run",
  "missing-session",
  "missing-type",
  "wrong-kind",
  "extra-root",
  "p1-type",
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

const LEGAL_EFFECT = Object.freeze({
  ...LEGAL_ATTEMPT,
  effectRef: Object.freeze({ kind: "effect" as const, id: "eff.1", revision: 1 }),
});

const LEGAL_EVENTS = Object.freeze({
  events: Object.freeze(["PreToolUse"]),
});

const LEGAL_EVENT = Object.freeze({
  schemaVersion: 1,
  eventRef: Object.freeze({ kind: "event" as const, id: "ev.1", revision: 1 }),
  type: "PreToolUse",
  subjectRef: Object.freeze({ kind: "session" as const, id: "sess.1", revision: 1 }),
  deadlineAt: "dl.1",
});

const LEGAL_SESSION_REF = Object.freeze({
  kind: "session" as const,
  id: "sess.1",
  revision: 1,
});

const LEGAL_SESS = Object.freeze({
  ...LEGAL_EVENT,
  sessionRef: LEGAL_SESSION_REF,
});

describe("FX-ITEM-15-027 HookEventEnvelope sessionRef envelope", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-15-027");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    const result = validateHookEventEnvelopeSessionV1(row.input);
    expect(result.status).toBe(row.expected.status);
    if (row.expected.status === "error") {
      expect(result.status === "error" && result.code).toBe(row.expected.code);
      expect(result.status === "error" && result.code).not.toBe("HOOK_EVENT_INVALID");
      expect(result.status === "error" && result.code).not.toBe("HOOK_ENVELOPE_INVALID");
      expect(result.status === "error" && result.code).not.toBe("HOOK_SESS_INVALID");
      expect(result.status === "error" && result.code).not.toBe("HOOK_SESSION_INVALID");
      return;
    }
    if (result.status !== "ok") throw new Error("expected ok");
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.value)).toBe(true);
    expect(Object.isFrozen(result.value.sessionRef)).toBe(true);
    expect(Object.keys(result)).toEqual(["status", "value"]);
    expect(Object.keys(result.value)).toEqual([
      "schemaVersion",
      "eventRef",
      "type",
      "subjectRef",
      "deadlineAt",
      "sessionRef",
    ]);
    expect(result.value.schemaVersion).toBe(1);
    expect(result.value.eventRef.id).toBe(row.expected.eventId);
    expect(result.value.type).toBe(row.expected.type);
    expect(result.value.subjectRef).toEqual({
      kind: row.expected.subjectKind,
      id: row.expected.subjectId,
      revision: 1,
    });
    expect(result.value.deadlineAt).toBe(row.expected.deadlineAt);
    expect(result.value.sessionRef).toEqual({
      kind: "session",
      id: row.expected.sessionId,
      revision: 1,
    });
    expect(Object.prototype.hasOwnProperty.call(result.value, "deliveryKey")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "runRef")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "resourceRefs")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(result.value, "timeoutMs")).toBe(false);
  });

  it("EVENT five-key, EFFECT eight-key, 001-G, RCPT six-key, SNAP six-key and 001-F one-key envelopes are independently illegal here", () => {
    expect(validateHookEventEnvelopeCoreV1(LEGAL_EVENT).status).toBe("ok");
    expect(validateHookReceiptEffectV1(LEGAL_EFFECT).status).toBe("ok");
    expect(validateHookReceiptAttemptV1(LEGAL_ATTEMPT).status).toBe("ok");
    expect(validateHookReceiptCoreV1(LEGAL_RCPT).status).toBe("ok");
    expect(validateHookSnapshotCoreV1(LEGAL_SNAP).status).toBe("ok");
    expect(classifyHookRegistrationStateV1(LEGAL_STATE).status).toBe("ok");
    expect(validateHookEventsV1(LEGAL_EVENTS).status).toBe("ok");
    expect(validateHookEventEnvelopeSessionV1(LEGAL_EVENT)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(validateHookEventEnvelopeSessionV1(LEGAL_EFFECT)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(validateHookEventEnvelopeSessionV1(LEGAL_EVENTS)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(validateHookEventEnvelopeSessionV1(LEGAL_RCPT)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(validateHookEventEnvelopeSessionV1(LEGAL_SNAP)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(validateHookEventEnvelopeSessionV1(LEGAL_STATE)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    expect(validateHookEventEnvelopeCoreV1(LEGAL_SESS)).toEqual({
      status: "error",
      code: "HOOK_OUTPUT_INVALID",
    });
    const result = validateHookEventEnvelopeSessionV1(LEGAL_SESS);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error("expected ok");
    expect(result.value.sessionRef).toEqual(LEGAL_SESSION_REF);
    expect(result.value.eventRef.id).toBe("ev.1");
  });

  it("sessionRef.revision=-0 is HOOK_OUTPUT_INVALID", () => {
    expect(
      validateHookEventEnvelopeSessionV1({
        ...LEGAL_SESS,
        sessionRef: { kind: "session", id: "sess.1", revision: -0 },
      }),
    ).toEqual({ status: "error", code: "HOOK_OUTPUT_INVALID" });
  });

  it("source extracts EVENT and does not invent session codes", () => {
    expect(SOURCE).toContain("validateHookEventEnvelopeCoreV1");
    expect(SOURCE).not.toContain("validateHookReceiptEffectV1");
    expect(SOURCE).not.toContain("validateHookReceiptAttemptV1");
    expect(SOURCE).not.toContain("validateHookReceiptCoreV1");
    expect(SOURCE).not.toContain("validateHookSnapshotCoreV1");
    expect(SOURCE).not.toContain("validateHookDefinitionP0V1");
    expect(SOURCE).not.toContain("validateHookEventsV1");
    expect(SOURCE).not.toContain("classifyHookOutcomeV1");
    expect(SOURCE).not.toContain("classifyHookRegistrationStateV1");
    expect(SOURCE).not.toContain("validateExactRef");
    expect(SOURCE).not.toContain("HOOK_EVENT_INVALID");
    expect(SOURCE).not.toContain("HOOK_ENVELOPE_INVALID");
    expect(SOURCE).not.toContain("HOOK_SESS_INVALID");
    expect(SOURCE).not.toContain("HOOK_SESSION_INVALID");
    expect(SOURCE).not.toContain("sha256Digest");
    expect(SOURCE).not.toContain("new Date");
    expect(SOURCE).not.toContain("from \"../../host");
    expect(SOURCE).not.toContain("character/domain");
    expect(SOURCE).not.toContain("session/domain");
    expect(SOURCE).not.toContain("skill/domain");
  });
});

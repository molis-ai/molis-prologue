import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import * as effectDomain from "../../../src/agent/core/domain/effect.js";
import {
  decodeEffectRecordV1,
  projectEffectSnapshotV1,
  proposeEffectTransitionV1,
  type EffectStateV1,
} from "../../../src/agent/core/domain/effect.js";
import * as pendingDomain from "../../../src/agent/core/domain/pending.js";
import {
  decodePendingRecordV1,
  projectPendingSnapshotV1,
  proposePendingTransitionV1,
  type PendingKindV1,
  type PendingStateV1,
} from "../../../src/agent/core/domain/pending.js";

type FixtureOperation =
  | "decode-pending"
  | "project-pending"
  | "transition-pending"
  | "decode-effect"
  | "project-effect"
  | "transition-effect";

type FixtureCase = Readonly<{
  readonly id: string;
  readonly operation: FixtureOperation;
  readonly input: unknown;
  readonly expected: unknown;
}>;

type Fixture = Readonly<{
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-10-001";
  readonly contractVersion: 2;
  readonly cases: readonly FixtureCase[];
}>;

type EffectCommandKind =
  | "authorize-by-policy"
  | "deny"
  | "cancel"
  | "commit-adjusted-prepared"
  | "begin-dispatch"
  | "settle-succeeded"
  | "settle-failed"
  | "require-reconciliation"
  | "reconcile-succeeded"
  | "reconcile-failed"
  | "keep-reconciliation"
  | "request-approval"
  | "authorize-by-approval"
  | "expire";

type Applicability = "applied" | "no-change" | "EFFECT_INVALID_TRANSITION";

const OPERATIONS = Object.freeze([
  "decode-pending",
  "project-pending",
  "transition-pending",
  "decode-effect",
  "project-effect",
  "transition-effect",
] as const);

const FIXTURE_URL = new URL("../../fixtures/item-10/state-transitions.v2.json", import.meta.url);
const FIXTURE = JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as Fixture;
const HASH_A = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const HASH_B = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const EXPIRES = "2026-08-13T00:00:00.000Z";
const MAX_REVISION = 2_147_483_647;

const PENDING_STATES = Object.freeze(["open", "resolved", "cancelled", "expired"] as const);
const PENDING_COMMANDS = Object.freeze(["respond", "cancel", "expire"] as const);
const PENDING_KINDS = Object.freeze(["text", "single_choice", "confirmation", "effect_approval"] as const);
const RESPONSE_FAMILIES = Object.freeze([
  "text",
  "single_choice",
  "confirmation",
  "allow",
  "adjust",
  "deny",
  "later",
] as const);

const EFFECT_STATES = Object.freeze([
  "prepared",
  "awaiting-approval",
  "authorized",
  "dispatching",
  "succeeded",
  "failed",
  "denied",
  "cancelled",
  "reconciliation-required",
] as const);

const EFFECT_COMMANDS = Object.freeze([
  "authorize-by-policy",
  "deny",
  "cancel",
  "commit-adjusted-prepared",
  "begin-dispatch",
  "settle-succeeded",
  "settle-failed",
  "require-reconciliation",
  "reconcile-succeeded",
  "reconcile-failed",
  "keep-reconciliation",
  "request-approval",
  "authorize-by-approval",
  "expire",
] as const);

const EFFECT_APPLICABILITY: Readonly<Record<EffectStateV1, Readonly<Record<EffectCommandKind, Applicability>>>> = {
  prepared: {
    "authorize-by-policy": "applied",
    deny: "applied",
    cancel: "applied",
    "commit-adjusted-prepared": "applied",
    "begin-dispatch": "EFFECT_INVALID_TRANSITION",
    "settle-succeeded": "EFFECT_INVALID_TRANSITION",
    "settle-failed": "EFFECT_INVALID_TRANSITION",
    "require-reconciliation": "EFFECT_INVALID_TRANSITION",
    "reconcile-succeeded": "EFFECT_INVALID_TRANSITION",
    "reconcile-failed": "EFFECT_INVALID_TRANSITION",
    "keep-reconciliation": "EFFECT_INVALID_TRANSITION",
    "request-approval": "EFFECT_INVALID_TRANSITION",
    "authorize-by-approval": "EFFECT_INVALID_TRANSITION",
    expire: "EFFECT_INVALID_TRANSITION",
  },
  "awaiting-approval": {
    "authorize-by-policy": "EFFECT_INVALID_TRANSITION",
    deny: "EFFECT_INVALID_TRANSITION",
    cancel: "EFFECT_INVALID_TRANSITION",
    "commit-adjusted-prepared": "applied",
    "begin-dispatch": "EFFECT_INVALID_TRANSITION",
    "settle-succeeded": "EFFECT_INVALID_TRANSITION",
    "settle-failed": "EFFECT_INVALID_TRANSITION",
    "require-reconciliation": "EFFECT_INVALID_TRANSITION",
    "reconcile-succeeded": "EFFECT_INVALID_TRANSITION",
    "reconcile-failed": "EFFECT_INVALID_TRANSITION",
    "keep-reconciliation": "EFFECT_INVALID_TRANSITION",
    "request-approval": "EFFECT_INVALID_TRANSITION",
    "authorize-by-approval": "EFFECT_INVALID_TRANSITION",
    expire: "EFFECT_INVALID_TRANSITION",
  },
  authorized: {
    "authorize-by-policy": "EFFECT_INVALID_TRANSITION",
    deny: "EFFECT_INVALID_TRANSITION",
    cancel: "applied",
    "commit-adjusted-prepared": "applied",
    "begin-dispatch": "applied",
    "settle-succeeded": "EFFECT_INVALID_TRANSITION",
    "settle-failed": "EFFECT_INVALID_TRANSITION",
    "require-reconciliation": "EFFECT_INVALID_TRANSITION",
    "reconcile-succeeded": "EFFECT_INVALID_TRANSITION",
    "reconcile-failed": "EFFECT_INVALID_TRANSITION",
    "keep-reconciliation": "EFFECT_INVALID_TRANSITION",
    "request-approval": "EFFECT_INVALID_TRANSITION",
    "authorize-by-approval": "EFFECT_INVALID_TRANSITION",
    expire: "EFFECT_INVALID_TRANSITION",
  },
  dispatching: {
    "authorize-by-policy": "EFFECT_INVALID_TRANSITION",
    deny: "EFFECT_INVALID_TRANSITION",
    cancel: "EFFECT_INVALID_TRANSITION",
    "commit-adjusted-prepared": "EFFECT_INVALID_TRANSITION",
    "begin-dispatch": "EFFECT_INVALID_TRANSITION",
    "settle-succeeded": "applied",
    "settle-failed": "applied",
    "require-reconciliation": "applied",
    "reconcile-succeeded": "EFFECT_INVALID_TRANSITION",
    "reconcile-failed": "EFFECT_INVALID_TRANSITION",
    "keep-reconciliation": "EFFECT_INVALID_TRANSITION",
    "request-approval": "EFFECT_INVALID_TRANSITION",
    "authorize-by-approval": "EFFECT_INVALID_TRANSITION",
    expire: "EFFECT_INVALID_TRANSITION",
  },
  succeeded: {
    "authorize-by-policy": "EFFECT_INVALID_TRANSITION",
    deny: "EFFECT_INVALID_TRANSITION",
    cancel: "EFFECT_INVALID_TRANSITION",
    "commit-adjusted-prepared": "EFFECT_INVALID_TRANSITION",
    "begin-dispatch": "EFFECT_INVALID_TRANSITION",
    "settle-succeeded": "EFFECT_INVALID_TRANSITION",
    "settle-failed": "EFFECT_INVALID_TRANSITION",
    "require-reconciliation": "EFFECT_INVALID_TRANSITION",
    "reconcile-succeeded": "EFFECT_INVALID_TRANSITION",
    "reconcile-failed": "EFFECT_INVALID_TRANSITION",
    "keep-reconciliation": "EFFECT_INVALID_TRANSITION",
    "request-approval": "EFFECT_INVALID_TRANSITION",
    "authorize-by-approval": "EFFECT_INVALID_TRANSITION",
    expire: "EFFECT_INVALID_TRANSITION",
  },
  failed: {
    "authorize-by-policy": "EFFECT_INVALID_TRANSITION",
    deny: "EFFECT_INVALID_TRANSITION",
    cancel: "EFFECT_INVALID_TRANSITION",
    "commit-adjusted-prepared": "EFFECT_INVALID_TRANSITION",
    "begin-dispatch": "EFFECT_INVALID_TRANSITION",
    "settle-succeeded": "EFFECT_INVALID_TRANSITION",
    "settle-failed": "EFFECT_INVALID_TRANSITION",
    "require-reconciliation": "EFFECT_INVALID_TRANSITION",
    "reconcile-succeeded": "EFFECT_INVALID_TRANSITION",
    "reconcile-failed": "EFFECT_INVALID_TRANSITION",
    "keep-reconciliation": "EFFECT_INVALID_TRANSITION",
    "request-approval": "EFFECT_INVALID_TRANSITION",
    "authorize-by-approval": "EFFECT_INVALID_TRANSITION",
    expire: "EFFECT_INVALID_TRANSITION",
  },
  denied: {
    "authorize-by-policy": "EFFECT_INVALID_TRANSITION",
    deny: "EFFECT_INVALID_TRANSITION",
    cancel: "EFFECT_INVALID_TRANSITION",
    "commit-adjusted-prepared": "EFFECT_INVALID_TRANSITION",
    "begin-dispatch": "EFFECT_INVALID_TRANSITION",
    "settle-succeeded": "EFFECT_INVALID_TRANSITION",
    "settle-failed": "EFFECT_INVALID_TRANSITION",
    "require-reconciliation": "EFFECT_INVALID_TRANSITION",
    "reconcile-succeeded": "EFFECT_INVALID_TRANSITION",
    "reconcile-failed": "EFFECT_INVALID_TRANSITION",
    "keep-reconciliation": "EFFECT_INVALID_TRANSITION",
    "request-approval": "EFFECT_INVALID_TRANSITION",
    "authorize-by-approval": "EFFECT_INVALID_TRANSITION",
    expire: "EFFECT_INVALID_TRANSITION",
  },
  cancelled: {
    "authorize-by-policy": "EFFECT_INVALID_TRANSITION",
    deny: "EFFECT_INVALID_TRANSITION",
    cancel: "EFFECT_INVALID_TRANSITION",
    "commit-adjusted-prepared": "EFFECT_INVALID_TRANSITION",
    "begin-dispatch": "EFFECT_INVALID_TRANSITION",
    "settle-succeeded": "EFFECT_INVALID_TRANSITION",
    "settle-failed": "EFFECT_INVALID_TRANSITION",
    "require-reconciliation": "EFFECT_INVALID_TRANSITION",
    "reconcile-succeeded": "EFFECT_INVALID_TRANSITION",
    "reconcile-failed": "EFFECT_INVALID_TRANSITION",
    "keep-reconciliation": "EFFECT_INVALID_TRANSITION",
    "request-approval": "EFFECT_INVALID_TRANSITION",
    "authorize-by-approval": "EFFECT_INVALID_TRANSITION",
    expire: "EFFECT_INVALID_TRANSITION",
  },
  "reconciliation-required": {
    "authorize-by-policy": "EFFECT_INVALID_TRANSITION",
    deny: "EFFECT_INVALID_TRANSITION",
    cancel: "EFFECT_INVALID_TRANSITION",
    "commit-adjusted-prepared": "EFFECT_INVALID_TRANSITION",
    "begin-dispatch": "EFFECT_INVALID_TRANSITION",
    "settle-succeeded": "EFFECT_INVALID_TRANSITION",
    "settle-failed": "EFFECT_INVALID_TRANSITION",
    "require-reconciliation": "EFFECT_INVALID_TRANSITION",
    "reconcile-succeeded": "applied",
    "reconcile-failed": "applied",
    "keep-reconciliation": "no-change",
    "request-approval": "EFFECT_INVALID_TRANSITION",
    "authorize-by-approval": "EFFECT_INVALID_TRANSITION",
    expire: "EFFECT_INVALID_TRANSITION",
  },
};

const APPLIED_AFTER: Readonly<Record<string, EffectStateV1>> = {
  "prepared:authorize-by-policy": "authorized",
  "prepared:deny": "denied",
  "prepared:cancel": "cancelled",
  "prepared:commit-adjusted-prepared": "prepared",
  "awaiting-approval:commit-adjusted-prepared": "prepared",
  "authorized:cancel": "cancelled",
  "authorized:commit-adjusted-prepared": "prepared",
  "authorized:begin-dispatch": "dispatching",
  "dispatching:settle-succeeded": "succeeded",
  "dispatching:settle-failed": "failed",
  "dispatching:require-reconciliation": "reconciliation-required",
  "reconciliation-required:reconcile-succeeded": "succeeded",
  "reconciliation-required:reconcile-failed": "failed",
};

function exactKeys(input: object): readonly PropertyKey[] {
  return Reflect.ownKeys(input);
}

function assertFixtureShape(fixture: Fixture): void {
  if (
    JSON.stringify(exactKeys(fixture)) !== JSON.stringify(["schemaVersion", "fixtureId", "contractVersion", "cases"]) ||
    fixture.schemaVersion !== 1 ||
    fixture.fixtureId !== "FX-ITEM-10-001" ||
    fixture.contractVersion !== 2 ||
    !Array.isArray(fixture.cases)
  ) {
    throw new Error("invalid FX-ITEM-10-001 root");
  }
  for (const row of fixture.cases) {
    if (
      JSON.stringify(exactKeys(row)) !== JSON.stringify(["id", "operation", "input", "expected"]) ||
      typeof row.id !== "string" ||
      !OPERATIONS.includes(row.operation)
    ) {
      throw new Error(`invalid FX-ITEM-10-001 row ${String(row.id)}`);
    }
  }
}

assertFixtureShape(FIXTURE);

function runFixtureCase(row: FixtureCase): unknown {
  if (row.operation === "decode-pending") {
    return decodePendingRecordV1(row.input);
  }
  if (row.operation === "project-pending") {
    return projectPendingSnapshotV1(row.input);
  }
  if (row.operation === "transition-pending") {
    return proposePendingTransitionV1(row.input);
  }
  if (row.operation === "decode-effect") {
    return decodeEffectRecordV1(row.input);
  }
  if (row.operation === "project-effect") {
    return projectEffectSnapshotV1(row.input);
  }
  return proposeEffectTransitionV1(row.input);
}

function expectRecursivelyFrozen(input: unknown, seen = new Set<object>()): void {
  if (typeof input !== "object" || input === null || seen.has(input)) {
    return;
  }
  seen.add(input);
  expect(Object.isFrozen(input)).toBe(true);
  for (const ownKey of Reflect.ownKeys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input, ownKey);
    expect(descriptor).toBeDefined();
    expect("value" in (descriptor ?? {})).toBe(true);
    if (descriptor && "value" in descriptor) {
      expectRecursivelyFrozen(descriptor.value, seen);
    }
  }
}

function ref(kind: string, id: string, revision: number): { kind: string; id: string; revision: number } {
  return { kind, id, revision };
}

function preparedEffect(revision = 1): Record<string, unknown> {
  return {
    schemaVersion: 1,
    ref: ref("effect", "effect-1", revision),
    sessionRef: ref("session", "session-1", 1),
    operationRef: ref("operation", "operation-1", 1),
    capability: { kind: "tool", operation: "invoke" },
    implementationRef: ref("tool", "tool-1", 1),
    effectClass: "mutating_local",
    state: "prepared",
    inputHash: HASH_A,
    expiresAt: EXPIRES,
    permissionSnapshotRef: ref("permission-snapshot", "perm-1", 1),
  };
}

function effectRecord(state: EffectStateV1, revision = 1): Record<string, unknown> {
  const base = preparedEffect(revision);
  if (state === "prepared") {
    return base;
  }
  if (state === "awaiting-approval") {
    return {
      ...base,
      state,
      policyReceiptRef: ref("policy-receipt", "policy-1", 1),
      approvalPendingRef: ref("pending", "pending-effect_approval", 1),
    };
  }
  if (state === "authorized") {
    return {
      ...base,
      state,
      policyReceiptRef: ref("policy-receipt", "policy-1", 1),
      authorizationSource: "policy",
    };
  }
  if (state === "dispatching" || state === "reconciliation-required") {
    return {
      ...base,
      state,
      policyReceiptRef: ref("policy-receipt", "policy-1", 1),
      authorizationSource: "policy",
      fenceRef: ref("dispatch-fence", "fence-1", 1),
    };
  }
  if (state === "succeeded" || state === "failed") {
    return {
      ...base,
      state,
      policyReceiptRef: ref("policy-receipt", "policy-1", 1),
      authorizationSource: "policy",
      fenceRef: ref("dispatch-fence", "fence-1", 1),
      terminalReceiptRef: ref("effect-receipt", "receipt-1", 1),
    };
  }
  if (state === "denied") {
    return { ...base, state, denialReasonCode: "policy-denied" };
  }
  return { ...base, state };
}

function effectCommand(kind: EffectCommandKind, revision: number): Record<string, unknown> {
  const command: Record<string, unknown> = { kind, effectRef: ref("effect", "effect-1", revision) };
  if (kind === "authorize-by-policy" || kind === "request-approval") {
    command.policyReceiptRef = ref("policy-receipt", "policy-1", 1);
  }
  if (kind === "authorize-by-approval") {
    command.grantRef = ref("authorization-grant", "grant-1", 1);
  }
  if (kind === "begin-dispatch") {
    command.fenceRef = ref("dispatch-fence", "fence-1", 1);
  }
  if (
    kind === "settle-succeeded" ||
    kind === "settle-failed" ||
    kind === "reconcile-succeeded" ||
    kind === "reconcile-failed"
  ) {
    command.effectReceiptRef = ref("effect-receipt", "receipt-1", 1);
  }
  if (kind === "commit-adjusted-prepared") {
    command.inputHash = HASH_B;
  }
  return command;
}

function pendingRecord(kind: PendingKindV1, state: PendingStateV1, revision = 1): Record<string, unknown> {
  const record: Record<string, unknown> = {
    schemaVersion: 1,
    ref: ref("pending", `pending-${kind}`, revision),
    sessionRef: ref("session", "session-1", 1),
    operationRef: ref("operation", "operation-1", 1),
    state,
    kind,
    safePromptSummary: "prompt",
    expiresAt: EXPIRES,
  };
  if (kind === "text") {
    record.textMaxUtf8Bytes = 64;
  }
  if (kind === "single_choice") {
    record.options = [
      { id: "opt-a", value: "alpha" },
      { id: "opt-b", value: "beta" },
    ];
  }
  if (kind === "effect_approval") {
    record.effectRef = ref("effect", "effect-1", 2);
  }
  return record;
}

function responseFor(family: (typeof RESPONSE_FAMILIES)[number]): Record<string, unknown> {
  if (family === "text") {
    return { kind: "text", text: "hello" };
  }
  if (family === "single_choice") {
    return { kind: "single_choice", optionId: "opt-a" };
  }
  if (family === "confirmation") {
    return { kind: "confirmation", confirmed: true };
  }
  if (family === "adjust") {
    return { kind: "adjust", canonicalInput: { path: "relative" } };
  }
  if (family === "deny") {
    return { kind: "deny", reasonCode: "user-denied" };
  }
  return { kind: family };
}

function compatible(kind: PendingKindV1, family: string): boolean {
  if (kind === "text") {
    return family === "text";
  }
  if (kind === "single_choice") {
    return family === "single_choice";
  }
  if (kind === "confirmation") {
    return family === "confirmation";
  }
  return family === "allow" || family === "adjust" || family === "deny" || family === "later";
}

function awaitingEffect(revision = 2): Record<string, unknown> {
  return effectRecord("awaiting-approval", revision);
}

function approvalPending(revision = 1, effectRevision = 2): Record<string, unknown> {
  return {
    ...pendingRecord("effect_approval", "open", revision),
    effectRef: ref("effect", "effect-1", effectRevision),
  };
}

describe("CTR-ITEM-10-000 Pending / Effect pure domain", () => {
  for (const row of FIXTURE.cases) {
    it(`fixture ${row.id}`, () => {
      const actual = runFixtureCase(row);
      expect(actual).toEqual(row.expected);
      expectRecursivelyFrozen(actual);
    });
  }

  it("covers Pending state x respond/cancel/expire", () => {
    for (const state of PENDING_STATES) {
      for (const command of PENDING_COMMANDS) {
        const record = pendingRecord("text", state);
        const input = {
          record,
          command: command === "respond"
            ? {
              kind: "respond",
              pendingRef: ref("pending", "pending-text", 1),
              response: { kind: "text", text: "hello" },
            }
            : { kind: command, pendingRef: ref("pending", "pending-text", 1) },
        };
        const result = proposePendingTransitionV1(input);
        if (state === "open") {
          expect(result.status).toBe("ok");
          if (result.status === "ok" && "afterPending" in result.value) {
            expect(result.value.afterPending.ref.revision).toBe(2);
            expect(result.value.afterPending.state).toBe(
              command === "respond" ? "resolved" : command === "cancel" ? "cancelled" : "expired",
            );
          }
        } else {
          expect(result).toEqual({ status: "error", code: "PENDING_NOT_OPEN" });
        }
      }
    }
  });

  it("covers open kind x response family compatibility", () => {
    for (const kind of PENDING_KINDS) {
      for (const family of RESPONSE_FAMILIES) {
        const record = pendingRecord(kind, "open");
        const command: Record<string, unknown> = {
          kind: "respond",
          pendingRef: ref("pending", `pending-${kind}`, 1),
          response: responseFor(family),
        };
        if (family === "allow") {
          command.approvalFacts = { grantRef: ref("authorization-grant", "grant-1", 1) };
        }
        const input: Record<string, unknown> = { record, command };
        if (kind === "effect_approval" && compatible(kind, family)) {
          input.boundEffect = awaitingEffect();
        }
        const result = proposePendingTransitionV1(input);
        if (!compatible(kind, family)) {
          expect(result).toEqual({ status: "error", code: "PENDING_KIND_MISMATCH" });
        } else {
          expect(result.status).toBe("ok");
        }
      }
    }
  });

  it("resolves single_choice selectedValue and rejects unknown optionId", () => {
    const record = pendingRecord("single_choice", "open");
    const accepted = proposePendingTransitionV1({
      record,
      command: {
        kind: "respond",
        pendingRef: ref("pending", "pending-single_choice", 1),
        response: { kind: "single_choice", optionId: "opt-b" },
      },
    });
    expect(accepted.status).toBe("ok");
    if (accepted.status === "ok" && "acceptedResponse" in accepted.value) {
      expect(accepted.value.acceptedResponse).toEqual({
        kind: "single_choice",
        optionId: "opt-b",
        selectedValue: "beta",
      });
    }
    expect(proposePendingTransitionV1({
      record,
      command: {
        kind: "respond",
        pendingRef: ref("pending", "pending-single_choice", 1),
        response: { kind: "single_choice", optionId: "opt-missing" },
      },
    })).toEqual({ status: "error", code: "PENDING_RESPONSE_INVALID" });
  });

  it("rejects confirmation non-boolean after kind match", () => {
    expect(proposePendingTransitionV1({
      record: pendingRecord("confirmation", "open"),
      command: {
        kind: "respond",
        pendingRef: ref("pending", "pending-confirmation", 1),
        response: { kind: "confirmation", confirmed: "yes" },
      },
    })).toEqual({ status: "error", code: "PENDING_RESPONSE_INVALID" });
  });

  it("applies effect_approval pair allow/adjust/deny/later/cancel/expire", () => {
    const pending = approvalPending();
    const boundEffect = awaitingEffect();
    const allow = proposePendingTransitionV1({
      record: pending,
      command: {
        kind: "respond",
        pendingRef: ref("pending", "pending-effect_approval", 1),
        response: { kind: "allow" },
        approvalFacts: { grantRef: ref("authorization-grant", "grant-1", 1) },
      },
      boundEffect,
    });
    expect(allow.status).toBe("ok");
    if (allow.status === "ok" && "effectMutation" in allow.value) {
      expect(allow.value.proposalKind).toBe("pending-transition");
      expect(allow.value.afterPending.state).toBe("resolved");
      expect(allow.value.afterPending.effectRef).toEqual(ref("effect", "effect-1", 3));
      expect(allow.value.effectMutation?.afterEffect.state).toBe("authorized");
      expect(allow.value.effectMutation?.afterEffect.authorizationSource).toBe("approval");
      expect(allow.value.effectMutation?.afterEffect.approvalPendingRef).toEqual(ref("pending", "pending-effect_approval", 1));
      expect(allow.value.effectMutation?.afterEffect.expiresAt).toBe(EXPIRES);
    }

    const adjust = proposePendingTransitionV1({
      record: pending,
      command: {
        kind: "respond",
        pendingRef: ref("pending", "pending-effect_approval", 1),
        response: { kind: "adjust", canonicalInput: { path: "relative" } },
      },
      boundEffect,
    });
    expect(adjust.status).toBe("ok");
    if (adjust.status === "ok") {
      expect(adjust.value).toMatchObject({
        proposalKind: "adjustment-intent",
        afterPending: { state: "resolved", effectRef: ref("effect", "effect-1", 3) },
        acceptedResponse: { kind: "adjust", canonicalInput: { path: "relative" } },
        adjustmentIntent: { beforeEffectRef: ref("effect", "effect-1", 2) },
      });
      expect("effectMutation" in adjust.value).toBe(false);
      expect("afterEffect" in adjust.value).toBe(false);
    }

    const deny = proposePendingTransitionV1({
      record: pending,
      command: {
        kind: "respond",
        pendingRef: ref("pending", "pending-effect_approval", 1),
        response: { kind: "deny", reasonCode: "user-denied" },
      },
      boundEffect,
    });
    expect(deny.status).toBe("ok");
    if (deny.status === "ok" && "effectMutation" in deny.value) {
      expect(deny.value.afterPending.state).toBe("resolved");
      expect(deny.value.effectMutation?.afterEffect.state).toBe("denied");
      expect(deny.value.effectMutation?.afterEffect.denialReasonCode).toBe("user-denied");
      expect(deny.value.effectMutation?.afterEffect.expiresAt).toBe(EXPIRES);
    }

    const later = proposePendingTransitionV1({
      record: pending,
      command: {
        kind: "respond",
        pendingRef: ref("pending", "pending-effect_approval", 1),
        response: { kind: "later" },
      },
      boundEffect,
    });
    expect(later.status).toBe("ok");
    if (later.status === "ok" && "afterPending" in later.value) {
      expect(later.value.afterPending.state).toBe("open");
      expect(later.value.afterPending.ref.revision).toBe(2);
      expect(later.value.afterPending.effectRef).toEqual(ref("effect", "effect-1", 2));
      expect("effectMutation" in later.value).toBe(false);
    }

    const cancel = proposePendingTransitionV1({
      record: pending,
      command: { kind: "cancel", pendingRef: ref("pending", "pending-effect_approval", 1) },
      boundEffect,
    });
    expect(cancel.status).toBe("ok");
    if (cancel.status === "ok" && "effectMutation" in cancel.value) {
      expect(cancel.value.afterPending.state).toBe("cancelled");
      expect(cancel.value.effectMutation?.afterEffect.state).toBe("cancelled");
      expect(cancel.value.effectMutation?.afterEffect.expiresAt).toBe(EXPIRES);
    }

    const expire = proposePendingTransitionV1({
      record: pending,
      command: { kind: "expire", pendingRef: ref("pending", "pending-effect_approval", 1) },
      boundEffect,
    });
    expect(expire.status).toBe("ok");
    if (expire.status === "ok" && "effectMutation" in expire.value) {
      expect(expire.value.afterPending.state).toBe("expired");
      expect(expire.value.effectMutation?.afterEffect.state).toBe("denied");
      expect(expire.value.effectMutation?.afterEffect.denialReasonCode).toBe("approval-expired");
    }
  });

  it("creates awaiting approval from prepared via open-effect-approval", () => {
    const created = proposePendingTransitionV1({
      pendingCreate: {
        ...approvalPending(1, 2),
      },
      command: {
        kind: "open-effect-approval",
        policyReceiptRef: ref("policy-receipt", "policy-1", 1),
      },
      boundEffect: preparedEffect(1),
    });
    expect(created.status).toBe("ok");
    if (created.status === "ok" && "pendingCreate" in created.value) {
      expect(created.value.pendingCreate.ref.revision).toBe(1);
      expect(created.value.pendingCreate.effectRef).toEqual(ref("effect", "effect-1", 2));
      expect(created.value.afterEffect.state).toBe("awaiting-approval");
      expect(created.value.afterEffect.approvalPendingRef).toEqual(ref("pending", "pending-effect_approval", 1));
      expect(created.value.afterEffect.expiresAt).toBe(EXPIRES);
    }
  });

  it("covers Effect state x standalone/pair command applicability", () => {
    for (const state of EFFECT_STATES) {
      for (const command of EFFECT_COMMANDS) {
        const record = effectRecord(state);
        const result = proposeEffectTransitionV1({
          record,
          command: effectCommand(command, 1),
        });
        const expected = EFFECT_APPLICABILITY[state][command];
        if (expected === "EFFECT_INVALID_TRANSITION") {
          expect(result).toEqual({ status: "error", code: "EFFECT_INVALID_TRANSITION" });
        } else if (expected === "no-change") {
          expect(result.status).toBe("ok");
          if (result.status === "ok") {
            expect(result.value.afterEffect.ref.revision).toBe(1);
            expect(result.value.afterEffect.state).toBe("reconciliation-required");
            expect(result.value.afterEffect.expiresAt).toBe(EXPIRES);
          }
        } else {
          expect(result.status).toBe("ok");
          if (result.status === "ok") {
            expect(result.value.afterEffect.ref.revision).toBe(2);
            expect(result.value.afterEffect.state).toBe(APPLIED_AFTER[`${state}:${command}`]);
            expect(result.value.afterEffect.expiresAt).toBe(EXPIRES);
            expect(result.value.afterEffect.ref.id).toBe("effect-1");
          }
        }
      }
    }
  });

  it("commits adjusted prepared from three legal source states", () => {
    for (const state of ["prepared", "awaiting-approval", "authorized"] as const) {
      const record = effectRecord(state);
      const result = proposeEffectTransitionV1({
        record,
        command: {
          kind: "commit-adjusted-prepared",
          effectRef: ref("effect", "effect-1", 1),
          inputHash: HASH_B,
        },
      });
      expect(result.status).toBe("ok");
      if (result.status === "ok") {
        expect(result.value.afterEffect.state).toBe("prepared");
        expect(result.value.afterEffect.inputHash).toBe(HASH_B);
        expect(result.value.afterEffect.expiresAt).toBe(EXPIRES);
        expect(result.value.afterEffect.policyReceiptRef).toBeUndefined();
        expect(result.value.afterEffect.authorizationSource).toBeUndefined();
        expect(result.value.afterEffect.grantRef).toBeUndefined();
        expect(result.value.afterEffect.approvalPendingRef).toBeUndefined();
      }
    }
  });

  it("enforces revision increment, stale, not-found and exhaustion", () => {
    const stalePending = proposePendingTransitionV1({
      record: pendingRecord("text", "open", 2),
      command: {
        kind: "respond",
        pendingRef: ref("pending", "pending-text", 1),
        response: { kind: "text", text: "hello" },
      },
    });
    expect(stalePending).toEqual({ status: "error", code: "PENDING_STALE_REVISION", currentRevision: 2 });
    expect(proposePendingTransitionV1({
      record: pendingRecord("text", "open"),
      command: {
        kind: "respond",
        pendingRef: ref("pending", "other-pending", 1),
        response: { kind: "text", text: "hello" },
      },
    })).toEqual({ status: "error", code: "PENDING_NOT_FOUND" });
    const exhaustedPending = pendingRecord("text", "open", MAX_REVISION);
    expect(proposePendingTransitionV1({
      record: exhaustedPending,
      command: {
        kind: "respond",
        pendingRef: ref("pending", "pending-text", MAX_REVISION),
        response: { kind: "text", text: "hello" },
      },
    })).toEqual({ status: "error", code: "PENDING_REVISION_EXHAUSTED" });

    expect(proposeEffectTransitionV1({
      record: effectRecord("prepared", 4),
      command: { kind: "deny", effectRef: ref("effect", "effect-1", 1) },
    })).toEqual({ status: "error", code: "EFFECT_STALE_REVISION", currentRevision: 4 });
    expect(proposeEffectTransitionV1({
      record: effectRecord("prepared"),
      command: { kind: "deny", effectRef: ref("effect", "missing", 1) },
    })).toEqual({ status: "error", code: "EFFECT_NOT_FOUND" });
    expect(proposeEffectTransitionV1({
      record: effectRecord("prepared", MAX_REVISION),
      command: { kind: "deny", effectRef: ref("effect", "effect-1", MAX_REVISION) },
    })).toEqual({ status: "error", code: "EFFECT_REVISION_EXHAUSTED" });
    expect(proposePendingTransitionV1({
      record: approvalPending(1, MAX_REVISION),
      command: {
        kind: "respond",
        pendingRef: ref("pending", "pending-effect_approval", 1),
        response: { kind: "adjust", canonicalInput: { path: "relative" } },
      },
      boundEffect: awaitingEffect(MAX_REVISION),
    })).toEqual({ status: "error", code: "EFFECT_REVISION_EXHAUSTED" });
  });

  it("applies boundEffect precedence after pending record/command/open/kind/response", () => {
    let boundReads = 0;
    const hostileBound = {};
    Object.defineProperty(hostileBound, "schemaVersion", {
      enumerable: true,
      get() {
        boundReads += 1;
        throw new Error("bound-secret");
      },
    });
    expect(proposePendingTransitionV1({
      record: pendingRecord("text", "open"),
      command: {
        kind: "respond",
        pendingRef: ref("pending", "pending-text", 1),
        response: { kind: "allow" },
      },
      boundEffect: hostileBound,
    })).toEqual({ status: "error", code: "PENDING_KIND_MISMATCH" });
    expect(boundReads).toBe(0);

    expect(proposePendingTransitionV1({
      record: approvalPending(),
      command: {
        kind: "respond",
        pendingRef: ref("pending", "pending-effect_approval", 1),
        response: { kind: "allow" },
      },
    })).toEqual({ status: "error", code: "PENDING_RESPONSE_INVALID" });

    expect(proposePendingTransitionV1({
      record: approvalPending(),
      command: {
        kind: "respond",
        pendingRef: ref("pending", "pending-effect_approval", 1),
        response: { kind: "allow" },
        approvalFacts: { grantRef: ref("authorization-grant", "grant-1", 1) },
      },
    })).toEqual({ status: "error", code: "PENDING_EFFECT_MISMATCH" });

    expect(proposePendingTransitionV1({
      record: approvalPending(),
      command: {
        kind: "respond",
        pendingRef: ref("pending", "pending-effect_approval", 1),
        response: { kind: "allow" },
        approvalFacts: { grantRef: ref("authorization-grant", "grant-1", 1) },
      },
      boundEffect: hostileBound,
    })).toEqual({ status: "error", code: "EFFECT_INVALID" });

    expect(proposePendingTransitionV1({
      record: pendingRecord("text", "open"),
      command: {
        kind: "respond",
        pendingRef: ref("pending", "pending-text", 1),
        response: { kind: "text", text: "hello" },
      },
      boundEffect: awaitingEffect(),
    })).toEqual({ status: "error", code: "PENDING_EFFECT_MISMATCH" });

    expect(proposePendingTransitionV1({
      record: approvalPending(),
      command: {
        kind: "respond",
        pendingRef: ref("pending", "pending-effect_approval", 1),
        response: { kind: "allow" },
        approvalFacts: { grantRef: ref("authorization-grant", "grant-1", 1) },
      },
      boundEffect: preparedEffect(2),
    })).toEqual({ status: "error", code: "PENDING_EFFECT_MISMATCH" });

    expect(proposePendingTransitionV1({
      record: { ...approvalPending(), effectRef: ref("effect", "effect-1", 9) },
      command: {
        kind: "respond",
        pendingRef: ref("pending", "pending-effect_approval", 1),
        response: { kind: "later" },
      },
      boundEffect: awaitingEffect(),
    })).toEqual({ status: "error", code: "PENDING_EFFECT_MISMATCH" });

    expect(proposePendingTransitionV1({
      record: approvalPending(),
      command: {
        kind: "respond",
        pendingRef: ref("pending", "pending-effect_approval", 1),
        response: { kind: "later" },
      },
      boundEffect: {
        ...awaitingEffect(),
        approvalPendingRef: ref("pending", "pending-approval", 2),
      },
    })).toEqual({ status: "error", code: "PENDING_EFFECT_MISMATCH" });
  });

  it("projects confirmation without invented options and keeps pending expiresAt", () => {
    const projected = projectPendingSnapshotV1(pendingRecord("confirmation", "open"));
    expect(projected).toEqual({
      status: "ok",
      value: {
        ref: ref("pending", "pending-confirmation", 1),
        sessionRef: ref("session", "session-1", 1),
        operationRef: ref("operation", "operation-1", 1),
        state: "open",
        kind: "confirmation",
        safePromptSummary: "prompt",
        expiresAt: EXPIRES,
        revision: 1,
      },
    });
  });

  it("settles hostile descriptor, proxy and mutation cases without throwing", () => {
    let reads = 0;
    const getterInput: Record<string, unknown> = {
      command: { kind: "deny", effectRef: ref("effect", "effect-1", 1) },
    };
    Object.defineProperty(getterInput, "record", {
      enumerable: true,
      get() {
        reads += 1;
        throw new Error("raw-record-secret");
      },
    });
    expect(proposeEffectTransitionV1(getterInput)).toEqual({ status: "error", code: "EFFECT_INVALID" });
    expect(reads).toBe(0);

    const symbolRecord = preparedEffect();
    Object.defineProperty(symbolRecord, Symbol("extra"), { enumerable: true, value: "nope" });
    expect(decodeEffectRecordV1(symbolRecord)).toEqual({ status: "error", code: "EFFECT_INVALID" });

    const inherited = Object.assign(Object.create({ leaked: "path/secret" }), preparedEffect());
    expect(decodeEffectRecordV1(inherited)).toEqual({ status: "error", code: "EFFECT_INVALID" });

    const nullProto = Object.assign(Object.create(null), preparedEffect());
    expect(decodeEffectRecordV1(nullProto)).toEqual({ status: "error", code: "EFFECT_INVALID" });

    const sparse = pendingRecord("single_choice", "open");
    const options: unknown[] = [];
    options[1] = { id: "opt-a", value: "alpha" };
    sparse.options = options;
    expect(decodePendingRecordV1(sparse)).toEqual({ status: "error", code: "PENDING_INVALID" });

    const throwing = new Proxy({}, {
      ownKeys() {
        throw new Error("raw-proxy-secret");
      },
    });
    expect(() => decodePendingRecordV1(throwing)).not.toThrow();
    expect(() => decodeEffectRecordV1(throwing)).not.toThrow();
    expect(() => proposePendingTransitionV1(throwing)).not.toThrow();
    expect(() => proposeEffectTransitionV1(throwing)).not.toThrow();
    expect(JSON.stringify(proposePendingTransitionV1(throwing))).not.toContain("raw-proxy-secret");

    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    expect(decodePendingRecordV1(revoked.proxy)).toEqual({ status: "error", code: "PENDING_INVALID" });
    expect(decodeEffectRecordV1(revoked.proxy)).toEqual({ status: "error", code: "EFFECT_INVALID" });

    const record = preparedEffect();
    const first = proposeEffectTransitionV1({
      record,
      command: {
        kind: "authorize-by-policy",
        effectRef: ref("effect", "effect-1", 1),
        policyReceiptRef: ref("policy-receipt", "policy-1", 1),
      },
    });
    const second = proposeEffectTransitionV1({
      record,
      command: {
        kind: "authorize-by-policy",
        effectRef: ref("effect", "effect-1", 1),
        policyReceiptRef: ref("policy-receipt", "policy-1", 1),
      },
    });
    expect(first).toEqual(second);
    expect(first.status).toBe("ok");
    if (first.status === "ok" && second.status === "ok") {
      expect(first.value.beforeEffectRef).toEqual(second.value.beforeEffectRef);
      expect(first.value.afterEffect).not.toBe(record);
      expect(first.value).not.toBe(second.value);
      record.inputHash = HASH_B;
      expect(first.value.afterEffect.inputHash).toBe(HASH_A);
      expectRecursivelyFrozen(first);
    }
  });

  it("exports only the seven Contract value functions", () => {
    const pendingFns = Object.keys(pendingDomain)
      .filter((key) => typeof pendingDomain[key as keyof typeof pendingDomain] === "function")
      .sort();
    const effectFns = Object.keys(effectDomain)
      .filter((key) => typeof effectDomain[key as keyof typeof effectDomain] === "function")
      .sort();
    expect(pendingFns).toEqual([
      "decodePendingRecordV1",
      "projectPendingSnapshotV1",
      "proposePendingTransitionV1",
    ]);
    expect(effectFns).toEqual([
      "decodeEffectRecordV1",
      "projectEffectSnapshotV1",
      "proposeEffectTransitionV1",
      "proposePendingBoundEffectTransitionV1",
    ]);
  });

  it("copies own __proto__/constructor/prototype keys as ordinary frozen data", () => {
    const canonicalInput = Object.create(Object.prototype) as { [key: string]: unknown };
    Object.defineProperty(canonicalInput, "__proto__", {
      configurable: true,
      enumerable: true,
      writable: true,
      value: "owned-proto",
    });
    Object.defineProperty(canonicalInput, "constructor", {
      configurable: true,
      enumerable: true,
      writable: true,
      value: "owned-constructor",
    });
    Object.defineProperty(canonicalInput, "prototype", {
      configurable: true,
      enumerable: true,
      writable: true,
      value: "owned-prototype",
    });
    const result = proposePendingTransitionV1({
      record: approvalPending(),
      command: {
        kind: "respond",
        pendingRef: ref("pending", "pending-effect_approval", 1),
        response: { kind: "adjust", canonicalInput },
      },
      boundEffect: awaitingEffect(),
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok" || !("acceptedResponse" in result.value)) {
      return;
    }
    const copied = (result.value.acceptedResponse as { canonicalInput: object }).canonicalInput;
    expect(Object.getPrototypeOf(copied)).toBe(Object.prototype);
    expect(Object.isFrozen(copied)).toBe(true);
    expect(copied).not.toBe(canonicalInput);
    for (const key of ["__proto__", "constructor", "prototype"] as const) {
      expect(Object.hasOwn(copied, key)).toBe(true);
      const descriptor = Object.getOwnPropertyDescriptor(copied, key);
      expect(descriptor).toMatchObject({
        enumerable: true,
        value: canonicalInput[key],
      });
      expect(descriptor && "get" in descriptor).toBe(false);
    }
    Object.defineProperty(canonicalInput, "__proto__", {
      configurable: true,
      enumerable: true,
      writable: true,
      value: "mutated",
    });
    expect(Object.getOwnPropertyDescriptor(copied, "__proto__")?.value).toBe("owned-proto");
  });

  it("rejects orphan and incomplete Effect lineage and accepts reachable closed forms", () => {
    const reachableDenied = [
      { ...effectRecord("denied") },
      {
        ...effectRecord("denied"),
        policyReceiptRef: ref("policy-receipt", "policy-1", 1),
        approvalPendingRef: ref("pending", "pending-effect_approval", 1),
      },
    ];
    for (const record of reachableDenied) {
      expect(decodeEffectRecordV1(record).status).toBe("ok");
    }

    const reachableCancelled = [
      effectRecord("cancelled"),
      {
        ...effectRecord("cancelled"),
        policyReceiptRef: ref("policy-receipt", "policy-1", 1),
        approvalPendingRef: ref("pending", "pending-effect_approval", 1),
      },
      {
        ...effectRecord("cancelled"),
        policyReceiptRef: ref("policy-receipt", "policy-1", 1),
        authorizationSource: "policy",
      },
      {
        ...effectRecord("cancelled"),
        policyReceiptRef: ref("policy-receipt", "policy-1", 1),
        approvalPendingRef: ref("pending", "pending-effect_approval", 1),
        authorizationSource: "approval",
        grantRef: ref("authorization-grant", "grant-1", 1),
      },
    ];
    for (const record of reachableCancelled) {
      expect(decodeEffectRecordV1(record).status).toBe("ok");
    }

    const invalidLineage = [
      { ...effectRecord("denied"), grantRef: ref("authorization-grant", "grant-1", 1) },
      { ...effectRecord("denied"), policyReceiptRef: ref("policy-receipt", "policy-1", 1) },
      { ...effectRecord("denied"), approvalPendingRef: ref("pending", "pending-effect_approval", 1) },
      { ...effectRecord("denied"), authorizationSource: "policy" },
      {
        ...effectRecord("denied"),
        policyReceiptRef: ref("policy-receipt", "policy-1", 1),
        authorizationSource: "policy",
      },
      { ...effectRecord("cancelled"), grantRef: ref("authorization-grant", "grant-1", 1) },
      { ...effectRecord("cancelled"), policyReceiptRef: ref("policy-receipt", "policy-1", 1) },
      { ...effectRecord("cancelled"), approvalPendingRef: ref("pending", "pending-effect_approval", 1) },
      { ...effectRecord("cancelled"), authorizationSource: "approval" },
      {
        ...effectRecord("cancelled"),
        policyReceiptRef: ref("policy-receipt", "policy-1", 1),
        authorizationSource: "approval",
      },
      {
        ...effectRecord("cancelled"),
        fenceRef: ref("dispatch-fence", "fence-1", 1),
      },
      {
        ...effectRecord("cancelled"),
        denialReasonCode: "user-cancelled",
      },
    ];
    for (const record of invalidLineage) {
      expect(decodeEffectRecordV1(record)).toEqual({ status: "error", code: "EFFECT_INVALID" });
    }
  });

  it("recomputes the same proposal and does not select a concurrent winner", () => {
    const input = {
      record: pendingRecord("text", "open"),
      command: {
        kind: "respond",
        pendingRef: ref("pending", "pending-text", 1),
        response: { kind: "text", text: "hello" },
      },
    };
    const left = proposePendingTransitionV1(input);
    const right = proposePendingTransitionV1(input);
    expect(left).toEqual(right);
    if (left.status === "ok" && right.status === "ok" && "beforePendingRef" in left.value && "beforePendingRef" in right.value) {
      expect(left.value.beforePendingRef).toEqual(right.value.beforePendingRef);
      expect(left.value).not.toBe(right.value);
    }
  });
});

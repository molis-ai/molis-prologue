import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { persistOpenPendingV1 } from "../../../src/agent/core/application/persist-pending.js";
import { getOpenPendingV1 } from "../../../src/agent/core/application/get-pending.js";
import { createAskUserBuiltin } from "../../../src/tool/adapters/builtin/ask-user.js";
import { createAtomicStoreKernel } from "../../../src/storage/atomic-store.js";

type Expected = Readonly<{
  status?: "ok";
  pendingKind?: string;
  code?: string;
  calls: number;
}>;

type CaseInput = Readonly<{
  kind?: string;
  envelopeKind?: string;
  origin?: boolean;
  hunk?: boolean;
}>;

type FixtureCase = Readonly<{
  id: string;
  operation: "ask-user" | "factory";
  input: CaseInput;
  expected: Expected;
}>;

type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-14-018";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-14/builtin-ask-user.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../../src/tool/adapters/builtin/ask-user.ts", import.meta.url),
  "utf8",
);

const OWNER = Object.freeze({ appId: "app.example", ownerSubjectId: "owner.example" });
const SESSION_REF = Object.freeze({ kind: "session" as const, id: "session-1", revision: 1 });
const OPERATION_REF = Object.freeze({ kind: "operation" as const, id: "operation-1", revision: 1 });
const STORE_EPOCH = `sha256:${"cd".repeat(32)}` as const;

const REQUIRED_IDS = Object.freeze([
  "text-ok",
  "confirmation-ok",
  "single-choice-ok",
  "effect-approval-blocked",
  "run-command-blocked",
  "origin-forbidden",
  "hunk-forbidden",
  "factory-missing-pending",
]);

function pendingRecord(kind: string, id: string): Record<string, unknown> {
  const record: Record<string, unknown> = {
    schemaVersion: 1,
    ref: { kind: "pending", id, revision: 1 },
    sessionRef: SESSION_REF,
    operationRef: OPERATION_REF,
    state: "open",
    kind,
    safePromptSummary: `ask ${kind}`,
    expiresAt: "2026-08-13T00:00:00.000Z",
  };
  if (kind === "text") record.textMaxUtf8Bytes = 64;
  if (kind === "single_choice") {
    record.options = Object.freeze([
      Object.freeze({ id: "opt-a", value: "alpha" }),
      Object.freeze({ id: "opt-b", value: "beta" }),
    ]);
  }
  if (kind === "effect_approval") {
    record.effectRef = { kind: "effect", id: "effect-1", revision: 1 };
  }
  return record;
}

function wrapPersist(counts: { persist: number }) {
  return {
    async persistOpenPending(input: unknown) {
      counts.persist += 1;
      return persistOpenPendingV1(input);
    },
  };
}

async function runCase(row: FixtureCase): Promise<{
  result?: unknown;
  error?: { code: string };
  calls: number;
}> {
  const counts = { persist: 0 };
  const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
  try {
    if (row.operation === "factory") {
      createAskUserBuiltin(row.input);
      return { calls: counts.persist };
    }
    const builtin = createAskUserBuiltin({ pending: wrapPersist(counts) });
    const envelope: Record<string, unknown> = {
      store,
      runtimeOwner: OWNER,
      record: pendingRecord(row.input.kind ?? "text", `pending:${row.id}`),
      idempotencyKey: `ask-${row.id}`,
    };
    if (typeof row.input.envelopeKind === "string") envelope.kind = row.input.envelopeKind;
    if (row.input.origin) envelope.origin = "https://example.invalid";
    if (row.input.hunk) envelope.hunk = { grammar: "hunk-v1" };
    const result = await builtin.invoke(envelope);
    return { result, calls: counts.persist };
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String((error as { code?: unknown }).code)
        : "UNKNOWN";
    return { error: { code }, calls: counts.persist };
  }
}

describe("FX-ITEM-14-018 ask-user builtin", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-14-018");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it.each(FIXTURE.cases)("$id", async (row) => {
    const observed = await runCase(row);
    expect(observed.calls).toBe(row.expected.calls);
    if (row.expected.code) {
      expect(observed.error?.code).toBe(row.expected.code);
      expect(observed.result).toBeUndefined();
      return;
    }
    expect(observed.error).toBeUndefined();
    expect(Object.isFrozen(observed.result)).toBe(true);
    const result = observed.result as {
      status: string;
      value?: { record: { kind: string }; pendingRef: { kind: string } };
    };
    expect(result.status).toBe(row.expected.status);
    expect(result.value?.record.kind).toBe(row.expected.pendingKind);
    expect(result.value?.pendingRef.kind).toBe("pending");
  });

  it("ships persistOpenPendingV1 on the real store path", async () => {
    const store = createAtomicStoreKernel({ cursorEpoch: STORE_EPOCH });
    const builtin = createAskUserBuiltin({
      pending: { persistOpenPending: persistOpenPendingV1 },
    });
    const result = await builtin.invoke({
      store,
      runtimeOwner: OWNER,
      record: pendingRecord("text", "pending:shipped"),
      idempotencyKey: "ask-shipped",
    });
    expect((result as { status: string }).status).toBe("ok");
    const loaded = await getOpenPendingV1({
      store,
      runtimeOwner: OWNER,
      pendingRef: { kind: "pending", id: "pending:shipped", revision: 1 },
    });
    expect(loaded.status).toBe("ok");
    if (loaded.status !== "ok") return;
    expect(loaded.value.record.kind).toBe("text");
    expect(loaded.value.record.state).toBe("open");
  });

  it("source stays an AskUser adapter", () => {
    expect(SOURCE).toContain("createAskUserBuiltin");
    expect(SOURCE).toContain("persistOpenPending");
    expect(SOURCE).toContain("user_visible_effect");
    expect(SOURCE).not.toContain("agent/application");
    expect(SOURCE).not.toContain("persist-pending");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("host/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("node:fs");
    expect(SOURCE).not.toContain("fetch(");
    expect(SOURCE).not.toContain("FX-ITEM-14-003");
    expect(SOURCE).not.toContain("FX-ITEM-14-005");
    expect(SOURCE).not.toContain("waiting-input");
  });
});

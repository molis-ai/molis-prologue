import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  createM3InvokeSkillTargetV1,
} from "../../../src/skill/core/domain/m3-invoke-skill.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-20/m3-invoke-skill-target.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-20-059"; cases: readonly { id: string }[] };
const SOURCE = readFileSync(
  new URL("../../../src/skill/core/domain/m3-invoke-skill.ts", import.meta.url),
  "utf8",
);

const INVOKE = Object.freeze({
  schemaVersion: 1,
  sessionRef: Object.freeze({ kind: "session" as const, id: "sess.1", revision: 1 }),
  runRef: Object.freeze({ kind: "agent-run" as const, id: "run.1", revision: 1 }),
  turnRef: Object.freeze({ kind: "turn" as const, id: "turn.1", revision: 1 }),
  operationRef: Object.freeze({ kind: "operation" as const, id: "op.1", revision: 1 }),
  target: Object.freeze({
    kind: "skill-ref" as const,
    skillRef: Object.freeze({ kind: "skill" as const, id: "skill.1", revision: 1 }),
  }),
  args: Object.freeze({}),
  idempotencyKey: "invoke.1",
});

function expectedDigest(input: {
  invocationRef: { kind: string; id: string; revision: number };
  operationRef: { kind: string; id: string; revision: number };
  idempotencyKey: string;
}): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-invoke-skill",
      invocationRef: {
        kind: input.invocationRef.kind,
        id: input.invocationRef.id,
        revision: input.invocationRef.revision,
      },
      operationRef: {
        kind: input.operationRef.kind,
        id: input.operationRef.id,
        revision: input.operationRef.revision,
      },
      mode: "finite",
      idempotencyKey: input.idempotencyKey,
    },
    limits: {
      maxDepth: 8,
      maxNodes: 4096,
      maxObjectProperties: 32,
      maxArrayItems: 64,
      maxStringUtf8Bytes: 65536,
      maxCanonicalBytes: 262144,
    },
  });
  if (encoded.status !== "valid") throw new Error("oracle");
  const prefix = new TextEncoder().encode("prologue-m3-invoke-skill-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return `sha256:${createHash("sha256").update(combined).digest("hex")}`;
}

describe("WO-ITEM-20-011 M3 invoke-skill target", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-20-059");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "skill-ref-ok",
      "invoke-replay",
      "intent-run-mismatch",
      "invoke-extra-key",
      "model-only",
      "factory-extra-key",
      "leftover-pin-empty-id",
      "leftover-pin-latest-revision",
      "leftover-pin-non-integer-revision",
      "same-key-operation-conflict",
    ]);
    expect(SOURCE).not.toContain("composition/");
    expect(SOURCE).not.toContain("execute(");
    expect(SOURCE).not.toContain("policy/");
    expect(SOURCE).not.toContain("startAgentRunV1");
    expect(SOURCE).not.toContain("validateExactRef");
  });

  it("skill-ref-ok", async () => {
    const target = createM3InvokeSkillTargetV1({ schemaVersion: 1, executionMode: "full" });
    const result = await target.invoke(INVOKE);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.handle.kind).toBe("m3-invoke-skill");
    expect(result.handle.state).toBe("prepared");
    expect(result.handle.mode).toBe("finite");
    expect(result.handle.replayed).toBe(false);
    expect(result.handle.handleDigest).toBe(expectedDigest({
      invocationRef: result.handle.invocationRef,
      operationRef: result.handle.operationRef,
      idempotencyKey: INVOKE.idempotencyKey,
    }));
  });

  it("invoke-replay", async () => {
    const target = createM3InvokeSkillTargetV1({ schemaVersion: 1, executionMode: "full" });
    const first = await target.invoke(INVOKE);
    const second = await target.invoke(INVOKE);
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") return;
    expect(first.handle.replayed).toBe(false);
    expect(second.handle.replayed).toBe(true);
    expect(second.handle.handleDigest).toBe(first.handle.handleDigest);
  });

  it("intent-run-mismatch and extra-key", async () => {
    const target = createM3InvokeSkillTargetV1({ schemaVersion: 1, executionMode: "full" });
    const mismatch = await target.invoke({
      ...INVOKE,
      target: Object.freeze({
        kind: "skill-intent",
        intent: Object.freeze({
          ref: Object.freeze({ kind: "skill-intent", id: "intent.1", revision: 1 }),
          skillRef: Object.freeze({ kind: "skill", id: "skill.1", revision: 1 }),
          expiresAt: "exp.1",
          runRef: Object.freeze({ kind: "agent-run", id: "run.other", revision: 1 }),
          turnRef: Object.freeze({ kind: "turn", id: "turn.1", revision: 1 }),
        }),
      }),
    });
    expect(mismatch).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    const extra = await target.invoke({ ...INVOKE, zzz: true });
    expect(extra).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    const symbolArgs = await target.invoke({
      ...INVOKE,
      args: { [Symbol("x")]: 1 },
    });
    expect(symbolArgs).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    const first = await target.invoke(INVOKE);
    expect(first.status).toBe("ok");
    const conflict = await target.invoke({
      ...INVOKE,
      operationRef: Object.freeze({ kind: "operation", id: "op.other", revision: 1 }),
    });
    expect(conflict).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    const afterConflict = await target.invoke(INVOKE);
    expect(afterConflict.status).toBe("ok");
    if (afterConflict.status === "ok") {
      expect(afterConflict.handle.replayed).toBe(true);
      expect(afterConflict.handle.handleDigest).toBe(
        first.status === "ok" ? first.handle.handleDigest : "",
      );
    }
  });

  it("leftover-pin rejects empty latest and non-integer skill refs", async () => {
    const target = createM3InvokeSkillTargetV1({ schemaVersion: 1, executionMode: "full" });
    const emptyId = await target.invoke({
      ...INVOKE,
      target: Object.freeze({
        kind: "skill-ref",
        skillRef: Object.freeze({ kind: "skill", id: "", revision: 1 }),
      }),
    });
    expect(emptyId).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    const latest = await target.invoke({
      ...INVOKE,
      target: Object.freeze({
        kind: "skill-ref",
        skillRef: Object.freeze({ kind: "skill", id: "skill.1", revision: "latest" }),
      }),
    });
    expect(latest).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    const nonInteger = await target.invoke({
      ...INVOKE,
      target: Object.freeze({
        kind: "skill-ref",
        skillRef: Object.freeze({ kind: "skill", id: "skill.1", revision: 1.5 }),
      }),
    });
    expect(nonInteger).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    const failedFirst = await target.invoke({ ...INVOKE, zzz: true });
    expect(failedFirst).toEqual({ status: "error", code: "SKILL_INVALID_MANIFEST" });
    const afterFailure = await target.invoke(INVOKE);
    expect(afterFailure.status).toBe("ok");
    if (afterFailure.status === "ok") expect(afterFailure.handle.replayed).toBe(false);
  });

  it("model-only", async () => {
    const target = createM3InvokeSkillTargetV1({ schemaVersion: 1, executionMode: "model_only" });
    const result = await target.invoke(INVOKE);
    expect(result).toEqual({ status: "error", code: "SKILL_MODE_UNAVAILABLE" });
  });

  it("factory-extra-key", () => {
    try {
      createM3InvokeSkillTargetV1({ schemaVersion: 1, executionMode: "full", zzz: true });
      throw new Error("expected throw");
    } catch (error) {
      expect(error).toEqual({ code: "RUNTIME_OPTIONS_INVALID" });
      expect(error instanceof Error).toBe(false);
    }
  });
});

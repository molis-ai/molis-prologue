import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createM3ToolBrokerSourceV1 } from "../../../src/tool/core/index.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-14/m3-tool-broker-source.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-14-026"; cases: readonly { id: string }[] };
const SOURCE = readFileSync(
  new URL("../../../src/tool/core/application/m3-tool-broker-source.ts", import.meta.url),
  "utf8",
);
const DOMAIN = readFileSync(
  new URL("../../../src/tool/core/domain/m3-tool-broker.ts", import.meta.url),
  "utf8",
);

const DIGEST = `sha256:${"ab".repeat(32)}`;
const EFFECT_REF = Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 });
const TOOL_REF = Object.freeze({ kind: "tool" as const, id: "tool.run-command", revision: 1 });
const AUTHORIZED = Object.freeze({
  schemaVersion: 1,
  kind: "m3-authorized-effect",
  effectRef: EFFECT_REF,
  state: "authorized",
  inputHash: DIGEST,
  storeRevision: 1,
  handleDigest: `sha256:${"cd".repeat(32)}`,
});
const COMMAND = Object.freeze({
  schemaVersion: 1,
  kind: "m3-authorized-root-command",
  effectRef: EFFECT_REF,
  checkpointRef: Object.freeze({ kind: "checkpoint" as const, id: "ckpt-1", revision: 1 }),
  rootRef: Object.freeze({ kind: "authorized-root" as const, id: "root-1", revision: 1 }),
  state: "prepared",
  commandKind: "execute-program",
  handleDigest: `sha256:${"ef".repeat(32)}`,
});

function expectedId(idempotencyKey: string): string {
  const digest = createHash("sha256").update(`prologue-m3-tool-call-id-v1\0${idempotencyKey}`).digest("hex");
  return `tcall.${digest}`;
}

function expectedDigest(input: {
  callRef: { kind: string; id: string; revision: number };
  effectRef: { kind: string; id: string; revision: number };
  toolRef: { kind: string; id: string; revision: number };
  authorizedHandleDigest: string;
  commandHandleDigest: string;
  idempotencyKey: string;
}): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-tool-call",
      callRef: input.callRef,
      effectRef: input.effectRef,
      toolRef: input.toolRef,
      commandKind: "execute-program",
      authorizedHandleDigest: input.authorizedHandleDigest,
      commandHandleDigest: input.commandHandleDigest,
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
  const prefix = new TextEncoder().encode("prologue-m3-tool-call-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return `sha256:${createHash("sha256").update(combined).digest("hex")}`;
}

describe("WO-ITEM-14-013 M3 Tool broker source", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-14-026");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "legal-prepare",
      "prepare-replay",
      "authorized-state-mismatch",
      "effect-mismatch",
      "command-state-mismatch",
      "prepare-extra-key",
      "factory-extra-key",
    ]);
    for (const text of [SOURCE, DOMAIN]) {
      expect(text).not.toContain("composition/");
      expect(text).not.toContain("host/");
      expect(text).not.toContain("execute(");
      expect(text).not.toContain("spawn");
      expect(text).not.toContain("checkpoint/");
      expect(text).not.toContain("policy/");
    }
  });

  it("legal-prepare and independent digest", async () => {
    const source = createM3ToolBrokerSourceV1({ schemaVersion: 1 });
    const result = await source.prepare({
      schemaVersion: 1,
      authorizedHandle: AUTHORIZED,
      commandHandle: COMMAND,
      toolRef: TOOL_REF,
      idempotencyKey: "tool-1",
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.keys(result.handle).sort()).toEqual([
      "callRef",
      "commandKind",
      "effectRef",
      "handleDigest",
      "kind",
      "schemaVersion",
      "state",
      "toolRef",
    ]);
    expect(result.handle.schemaVersion).toBe(1);
    expect(result.handle.kind).toBe("m3-tool-call");
    expect(result.handle.state).toBe("prepared");
    expect(result.handle.commandKind).toBe("execute-program");
    expect(Object.isFrozen(result.handle)).toBe(true);
    expect(result.handle.callRef.id).toBe(expectedId("tool-1"));
    expect(result.handle.effectRef).toEqual(EFFECT_REF);
    expect(result.handle.toolRef).toEqual(TOOL_REF);
    expect(result.handle.handleDigest).toBe(expectedDigest({
      callRef: { kind: "tool-call", id: expectedId("tool-1"), revision: 1 },
      effectRef: EFFECT_REF,
      toolRef: TOOL_REF,
      authorizedHandleDigest: AUTHORIZED.handleDigest,
      commandHandleDigest: COMMAND.handleDigest,
      idempotencyKey: "tool-1",
    }));
  });

  it("prepare-replay digest equal", async () => {
    const source = createM3ToolBrokerSourceV1({ schemaVersion: 1 });
    const input = {
      schemaVersion: 1,
      authorizedHandle: AUTHORIZED,
      commandHandle: COMMAND,
      toolRef: TOOL_REF,
      idempotencyKey: "tool-1",
    };
    const first = await source.prepare(input);
    const second = await source.prepare(input);
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") return;
    expect(second.handle.handleDigest).toBe(first.handle.handleDigest);
  });

  it("negatives", async () => {
    const source = createM3ToolBrokerSourceV1({ schemaVersion: 1 });
    const base = {
      schemaVersion: 1,
      authorizedHandle: AUTHORIZED,
      commandHandle: COMMAND,
      toolRef: TOOL_REF,
      idempotencyKey: "tool-1",
    };
    expect(await source.prepare({
      ...base,
      authorizedHandle: { ...AUTHORIZED, state: "prepared" },
    })).toEqual({ status: "error", code: "TOOL_INPUT_INVALID" });
    expect(await source.prepare({
      ...base,
      commandHandle: { ...COMMAND, effectRef: { kind: "effect", id: "effect-other", revision: 1 } },
    })).toEqual({ status: "error", code: "TOOL_INPUT_INVALID" });
    expect(await source.prepare({
      ...base,
      commandHandle: { ...COMMAND, state: "authorized" },
    })).toEqual({ status: "error", code: "TOOL_INPUT_INVALID" });
    expect(await source.prepare({ ...base, zzz: true })).toEqual({
      status: "error",
      code: "TOOL_INPUT_INVALID",
    });
  });

  it("factory-extra-key", () => {
    try {
      createM3ToolBrokerSourceV1({ schemaVersion: 1, zzz: true });
      throw new Error("expected throw");
    } catch (error) {
      expect(error).toEqual({ code: "RUNTIME_OPTIONS_INVALID" });
      expect(error instanceof Error).toBe(false);
    }
  });
});

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { createM3AuthorizedRootSourceV1 } from "../../../src/agent/adapters/m3-authorized-root-source.js";
import { RESOLUTION_RECEIPT_FINGERPRINT_LIMITS } from "../../../src/agent/core/domain/resolution-receipt.js";
import { encodeCanonicalJsonValueV1 } from "../../../src/kernel/canonical-json.js";

const FIXTURE = JSON.parse(
  readFileSync(new URL("../../fixtures/item-13/m3-authorized-root-source.v1.json", import.meta.url), "utf8"),
) as { fixtureId: "FX-ITEM-13-059"; cases: readonly { id: string }[] };
const SOURCE = readFileSync(
  new URL("../../../src/agent/adapters/m3-authorized-root-source.ts", import.meta.url),
  "utf8",
);
const DOMAIN = readFileSync(
  new URL("../../../src/agent/core/domain/m3-authorized-root.ts", import.meta.url),
  "utf8",
);

const DIGEST = `sha256:${"ab".repeat(32)}`;
const EFFECT_REF = Object.freeze({ kind: "effect" as const, id: "effect-1", revision: 1 });
const CHECKPOINT_REF = Object.freeze({ kind: "checkpoint" as const, id: "ckpt-1", revision: 1 });
const ROOT_REF = Object.freeze({ kind: "authorized-root" as const, id: "root-1", revision: 1 });
const PATH_REF = Object.freeze({ kind: "opaque-path" as const, id: "cwd-1", revision: 1 });

const AUTHORIZED = Object.freeze({
  schemaVersion: 1,
  kind: "m3-authorized-effect",
  effectRef: EFFECT_REF,
  state: "authorized",
  inputHash: DIGEST,
  storeRevision: 1,
  handleDigest: `sha256:${"cd".repeat(32)}`,
});
const CHECKPOINT = Object.freeze({
  schemaVersion: 1,
  kind: "m3-before-mutation-checkpoint",
  checkpointRef: CHECKPOINT_REF,
  state: "capturing",
  reason: "before_mutation",
  storeRevision: 1,
  handleDigest: `sha256:${"ef".repeat(32)}`,
});

function commandIntent(extra: Record<string, unknown> = {}) {
  return {
    kind: "execute-program",
    spec: {
      executable: { basename: "node" },
      argv: ["--version"],
      cwdRef: {
        schemaVersion: 1,
        ref: PATH_REF,
        rootRef: ROOT_REF,
        grantRevision: 1,
        kind: "directory",
        sizeClass: "empty",
        mtimeMs: null,
        identityFingerprint: DIGEST,
        safeRelativeDisplay: "workspace",
      },
      env: {},
      timeoutMs: 1000,
      outputLimitBytes: 1024,
    },
    ...extra,
  };
}

function expectedDigest(input: {
  effectRef: { kind: string; id: string; revision: number };
  checkpointRef: { kind: string; id: string; revision: number };
  rootRef: { kind: string; id: string; revision: number };
  executableBasename: string;
  argv: readonly string[];
  cwdRef: { kind: string; id: string; revision: number };
  timeoutMs: number;
  outputLimitBytes: number;
  inputHash: string;
  authorizedHandleDigest: string;
  checkpointHandleDigest: string;
  idempotencyKey: string;
}): string {
  const encoded = encodeCanonicalJsonValueV1({
    schemaVersion: 1,
    value: {
      schemaVersion: 1,
      kind: "m3-authorized-root-command",
      effectRef: input.effectRef,
      checkpointRef: input.checkpointRef,
      rootRef: input.rootRef,
      commandKind: "execute-program",
      executableBasename: input.executableBasename,
      argv: input.argv,
      cwdRef: { ref: input.cwdRef, rootRef: input.rootRef },
      timeoutMs: input.timeoutMs,
      outputLimitBytes: input.outputLimitBytes,
      inputHash: input.inputHash,
      authorizedHandleDigest: input.authorizedHandleDigest,
      checkpointHandleDigest: input.checkpointHandleDigest,
      idempotencyKey: input.idempotencyKey,
    },
    limits: RESOLUTION_RECEIPT_FINGERPRINT_LIMITS,
  });
  if (encoded.status !== "valid") throw new Error("oracle");
  const prefix = new TextEncoder().encode("prologue-m3-authorized-root-command-v1\0");
  const combined = new Uint8Array(prefix.byteLength + encoded.bytes.byteLength);
  combined.set(prefix, 0);
  combined.set(encoded.bytes, prefix.byteLength);
  return `sha256:${createHash("sha256").update(combined).digest("hex")}`;
}

describe("WO-ITEM-13-012 M3 Authorized Root command source", () => {
  it("fixture identity and source scan", () => {
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-13-059");
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([
      "legal-prepare",
      "prepare-replay",
      "shell-extra",
      "authorized-state-mismatch",
      "checkpoint-reason-mismatch",
      "prepare-extra-key",
      "factory-extra-key",
    ]);
    for (const text of [SOURCE, DOMAIN]) {
      expect(text).not.toContain("composition/");
      expect(text).not.toContain("host/");
      expect(text).not.toContain("spawn");
      expect(text).not.toContain("child_process");
      expect(text).not.toContain("checkpoint/");
      expect(text).not.toContain("policy/");
      expect(text).not.toContain("tool/adapters");
    }
  });

  it("legal-prepare and independent digest", async () => {
    const source = createM3AuthorizedRootSourceV1({ schemaVersion: 1 });
    const result = await source.prepare({
      schemaVersion: 1,
      authorizedHandle: AUTHORIZED,
      checkpointHandle: CHECKPOINT,
      commandIntent: commandIntent(),
      idempotencyKey: "cmd-1",
    });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(Object.keys(result)).toEqual(["status", "handle"]);
    expect(Object.keys(result.handle).sort()).toEqual([
      "checkpointRef",
      "commandKind",
      "effectRef",
      "handleDigest",
      "kind",
      "rootRef",
      "schemaVersion",
      "state",
    ]);
    expect(result.handle.kind).toBe("m3-authorized-root-command");
    expect(result.handle.state).toBe("prepared");
    expect(result.handle.commandKind).toBe("execute-program");
    expect(Object.isFrozen(result.handle)).toBe(true);
    expect(result.handle.effectRef).toEqual(EFFECT_REF);
    expect(result.handle.checkpointRef).toEqual(CHECKPOINT_REF);
    expect(result.handle.rootRef).toEqual(ROOT_REF);
    expect(result.handle.handleDigest).toBe(expectedDigest({
      effectRef: EFFECT_REF,
      checkpointRef: CHECKPOINT_REF,
      rootRef: ROOT_REF,
      executableBasename: "node",
      argv: ["--version"],
      cwdRef: PATH_REF,
      timeoutMs: 1000,
      outputLimitBytes: 1024,
      inputHash: AUTHORIZED.inputHash,
      authorizedHandleDigest: AUTHORIZED.handleDigest,
      checkpointHandleDigest: CHECKPOINT.handleDigest,
      idempotencyKey: "cmd-1",
    }));
  });

  it("prepare-replay digest equal", async () => {
    const source = createM3AuthorizedRootSourceV1({ schemaVersion: 1 });
    const input = {
      schemaVersion: 1,
      authorizedHandle: AUTHORIZED,
      checkpointHandle: CHECKPOINT,
      commandIntent: commandIntent(),
      idempotencyKey: "cmd-1",
    };
    const first = await source.prepare(input);
    const second = await source.prepare(input);
    expect(first.status).toBe("ok");
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") return;
    expect(second.handle.handleDigest).toBe(first.handle.handleDigest);
    const withEnv = await source.prepare({
      ...input,
      commandIntent: commandIntent(),
    });
    const envIntent = commandIntent();
    (envIntent.spec as { env: Record<string, string> }).env = { NODE_ENV: "test" };
    const envChanged = await source.prepare({
      ...input,
      commandIntent: envIntent,
    });
    expect(withEnv.status).toBe("ok");
    expect(envChanged.status).toBe("ok");
    if (withEnv.status === "ok" && envChanged.status === "ok") {
      expect(envChanged.handle.handleDigest).toBe(withEnv.handle.handleDigest);
    }
  });

  it("negatives", async () => {
    const source = createM3AuthorizedRootSourceV1({ schemaVersion: 1 });
    const base = {
      schemaVersion: 1,
      authorizedHandle: AUTHORIZED,
      checkpointHandle: CHECKPOINT,
      commandIntent: commandIntent(),
      idempotencyKey: "cmd-1",
    };
    expect(await source.prepare({ ...base, commandIntent: commandIntent({ shell: true }) })).toEqual({
      status: "error",
      code: "COMMAND_INTENT_INVALID",
    });
    expect(await source.prepare({
      ...base,
      authorizedHandle: { ...AUTHORIZED, state: "prepared" },
    })).toEqual({ status: "error", code: "ROOT_INPUT_INVALID" });
    expect(await source.prepare({
      ...base,
      checkpointHandle: { ...CHECKPOINT, reason: "manual" },
    })).toEqual({ status: "error", code: "ROOT_INPUT_INVALID" });
    const extra = await source.prepare({ ...base, zzz: true });
    expect(extra).toEqual({ status: "error", code: "ROOT_INPUT_INVALID" });
    expect(Object.keys(extra)).toEqual(["status", "code"]);
  });

  it("factory-extra-key", () => {
    try {
      createM3AuthorizedRootSourceV1({ schemaVersion: 1, zzz: true });
      throw new Error("expected throw");
    } catch (error) {
      expect(error).toEqual({ code: "RUNTIME_OPTIONS_INVALID" });
      expect(error instanceof Error).toBe(false);
    }
  });
});

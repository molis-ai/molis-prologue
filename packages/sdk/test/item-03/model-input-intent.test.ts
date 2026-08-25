import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  compileModelInputIntentV1,
  parseModelInputIntentV1,
} from "../../src/model/core/domain/model-input-intent.js";

type FixtureCase = Readonly<{
  id: string;
  operation: "compile-model-input-intent";
  input: Record<string, unknown>;
  expected: Readonly<{ status: "error"; code: string }>;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-027";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-03/model-input-intent.v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/core/domain/model-input-intent.ts", import.meta.url),
  "utf8",
);
const RESOLVED_SOURCE = readFileSync(
  new URL("../../src/model/core/domain/resolved-model-input.ts", import.meta.url),
  "utf8",
);
const REQUIRED_IDS = Object.freeze(["extra-key"]);
const LEGAL = Object.freeze({
  schemaVersion: 1 as const,
  messages: Object.freeze([
    Object.freeze({
      role: "user" as const,
      parts: Object.freeze([
        Object.freeze({ kind: "text" as const, text: "hello" }),
      ]),
    }),
  ]),
});

describe("WO-ITEM-03-009-D compileModelInputIntentV1", () => {
  it("fixture root and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-027");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...REQUIRED_IDS]);
  });

  it("extra-key is MODEL_INPUT_INVALID", () => {
    const result = compileModelInputIntentV1(FIXTURE.cases[0]?.input);
    expect(result).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
  });

  it("compiles text-only messages and parses the same intent", () => {
    const compiled = compileModelInputIntentV1(LEGAL);
    expect(compiled.status).toBe("ok");
    if (compiled.status !== "ok") return;
    expect(compiled.value.schemaVersion).toBe(1);
    expect(compiled.value.messages).toEqual(LEGAL.messages);
    expect(compiled.value.canonicalUtf8Bytes).toBe(compiled.value.canonicalBytes.byteLength);
    expect(compiled.value.messageIntentFingerprint.startsWith("sha256:")).toBe(true);
    const parsed = parseModelInputIntentV1({
      source: compiled.value.canonicalBytes,
      expectedMessageIntentFingerprint: compiled.value.messageIntentFingerprint,
    });
    expect(parsed.status).toBe("ok");
    if (parsed.status !== "ok") return;
    expect(parsed.value.messageIntentFingerprint).toBe(compiled.value.messageIntentFingerprint);
    expect(Array.from(parsed.value.canonicalBytes)).toEqual(Array.from(compiled.value.canonicalBytes));
    expect(parsed.value.messages).toEqual(compiled.value.messages);
  });

  it("rejects a fingerprint that does not match the source", () => {
    const compiled = compileModelInputIntentV1(LEGAL);
    expect(compiled.status).toBe("ok");
    if (compiled.status !== "ok") return;
    const result = parseModelInputIntentV1({
      source: compiled.value.canonicalBytes,
      expectedMessageIntentFingerprint: "sha256:8888888888888888888888888888888888888888888888888888888888888888",
    });
    expect(result).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
  });

  it("rejects empty messages and role/part mismatch", () => {
    expect(compileModelInputIntentV1({
      schemaVersion: 1,
      messages: [],
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
    expect(compileModelInputIntentV1({
      schemaVersion: 1,
      messages: [
        {
          role: "system",
          parts: [{ kind: "resource", ref: { kind: "result-resource", id: "r1", revision: 1 } }],
        },
      ],
    })).toEqual({
      status: "error",
      code: "MODEL_INPUT_INVALID",
    });
  });

  it("source stays in model/kernel and does not bind resources", () => {
    expect(SOURCE).toContain("compileModelInputIntentV1");
    expect(SOURCE).toContain("parseModelInputIntentV1");
    expect(RESOLVED_SOURCE).toContain("prologue-model-input-intent-codec-v1");
    expect(SOURCE).not.toContain("bindForUse");
    expect(SOURCE).not.toContain("session/application");
    expect(SOURCE).not.toContain("adapters/");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("promptBuilder(");
    expect(SOURCE).not.toContain("FX-ITEM-05-015");
  });
});

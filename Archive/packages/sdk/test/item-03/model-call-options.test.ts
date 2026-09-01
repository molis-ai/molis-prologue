import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { ExactRef } from "../../src/kernel/identity.js";
import type { ModelCapabilities, ModelOptionCapabilities } from "../../src/model/core/index.js";
import {
  preflightModelCallOptionsV1,
  type ModelCallOptionsV1,
  type ModelOptionResolutionReceiptV1,
} from "../../src/model/core/domain/model-call.js";
import type { ProviderOptionCapabilities } from "../../src/model/core/index.js";

type Expected = Readonly<{ kind?: "receipt"; code?: string }>;
type FixtureCase = Readonly<{
  id: string;
  input: Record<string, unknown>;
  expected: Expected;
}>;
type Fixture = Readonly<{
  schemaVersion: 1;
  fixtureId: "FX-ITEM-03-016";
  contractVersion: 1;
  cases: readonly FixtureCase[];
}>;

const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-03/model-call-options-v1.json", import.meta.url), "utf8"),
) as Fixture;
const SOURCE = readFileSync(
  new URL("../../src/model/core/domain/model-call.ts", import.meta.url),
  "utf8",
);
const ENCODER = new TextEncoder();
const CASE_IDS = [
  "empty-tools-defaults",
  "temperature-ok",
  "temperature-out-of-range",
  "max-tokens-over-budget",
  "required-tool-on-empty",
  "nonempty-definitions",
  "unsupported-seed",
  "stop-too-long",
  "extra-key",
] as const;

const MODEL_REF = Object.freeze({
  kind: "model" as const,
  id: "model:gpt-4",
  revision: 1,
});
const ADAPTER_REF = Object.freeze({
  kind: "provider-adapter" as const,
  id: "provider:openai:1.0.0",
  revision: 1,
});

function sha(bytes: Uint8Array): `sha256:${string}` {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function utf8(value: string): Uint8Array {
  return ENCODER.encode(value);
}

function frame(value: Uint8Array): Uint8Array {
  const output = new Uint8Array(value.byteLength + 4);
  output[0] = (value.byteLength >>> 24) & 0xff;
  output[1] = (value.byteLength >>> 16) & 0xff;
  output[2] = (value.byteLength >>> 8) & 0xff;
  output[3] = value.byteLength & 0xff;
  output.set(value, 4);
  return output;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

function opt(value: Uint8Array | undefined): Uint8Array {
  if (value === undefined) return new Uint8Array([0x00]);
  return concat([new Uint8Array([0x01]), frame(value)]);
}

function exactRefBytes(ref: ExactRef<string>): Uint8Array {
  return utf8(
    "prologue-exact-ref-v1\0" +
      `{"kind":${JSON.stringify(ref.kind)},"id":${JSON.stringify(ref.id)},"revision":${ref.revision}}`,
  );
}

function optionsJson(options: ModelOptionCapabilities): string {
  return "{\"temperature\":" + (options.temperature === undefined ? "null" : JSON.stringify(options.temperature)) +
    ",\"topP\":" + (options.topP === undefined ? "null" : JSON.stringify(options.topP)) +
    ",\"stopSequences\":" + (options.stopSequences === undefined ? "null" : JSON.stringify(options.stopSequences)) +
    ",\"seed\":" + JSON.stringify(options.seed) +
    ",\"toolChoice\":" + JSON.stringify(options.toolChoice) +
    ",\"parallelToolCalls\":" + JSON.stringify(options.parallelToolCalls) +
    ",\"reasoningEfforts\":" + JSON.stringify(options.reasoningEfforts) + "}";
}

function capabilitiesJson(capabilities: ModelCapabilities): string {
  return "{\"input\":" + JSON.stringify(capabilities.input) +
    ",\"toolCalls\":" + JSON.stringify(capabilities.toolCalls) +
    ",\"nativeStructuredOutput\":" + JSON.stringify(capabilities.nativeStructuredOutput) +
    ",\"reasoning\":" + JSON.stringify(capabilities.reasoning) +
    ",\"maxInputTokens\":" + (capabilities.maxInputTokens === undefined ? "null" : String(capabilities.maxInputTokens)) +
    ",\"maxOutputTokens\":" + (capabilities.maxOutputTokens === undefined ? "null" : String(capabilities.maxOutputTokens)) +
    ",\"options\":" + optionsJson(capabilities.options) + "}";
}

function optionsFingerprint(options: ModelCallOptionsV1): `sha256:${string}` {
  return sha(concat([
    utf8("prologue-model-call-options-v1\0"),
    opt(options.maxOutputTokens === undefined ? undefined : utf8(String(options.maxOutputTokens))),
    opt(options.temperature === undefined ? undefined : utf8(JSON.stringify(options.temperature))),
    opt(options.topP === undefined ? undefined : utf8(JSON.stringify(options.topP))),
    opt(options.stopSequences === undefined ? undefined : concat([
      frame(utf8(String(options.stopSequences.length))),
      ...options.stopSequences.map((item) => frame(utf8(item))),
    ])),
    opt(options.seed === undefined ? undefined : utf8(String(options.seed))),
    opt(options.toolChoice === undefined ? undefined : utf8(options.toolChoice.kind)),
    opt(
      options.parallelToolCalls === undefined
        ? undefined
        : utf8(options.parallelToolCalls ? "true" : "false"),
    ),
    opt(options.reasoningEffort === undefined ? undefined : utf8(options.reasoningEffort)),
  ]));
}

function expectedReceipt(
  requested: ModelCallOptionsV1,
  capabilities: ModelCapabilities,
): Pick<
  ModelOptionResolutionReceiptV1,
  | "requestedOptionsFingerprint"
  | "effectiveOptionsFingerprint"
  | "toolDefinitionsFingerprint"
  | "capabilityFingerprint"
  | "unsupportedFields"
> {
  const effective: ModelCallOptionsV1 = {
    ...requested,
    toolChoice: { kind: "none" },
    parallelToolCalls: false,
  };
  return {
    requestedOptionsFingerprint: optionsFingerprint(requested),
    effectiveOptionsFingerprint: optionsFingerprint(effective),
    toolDefinitionsFingerprint: sha(concat([
      utf8("prologue-model-call-tools-v1\0"),
      frame(utf8("0")),
    ])),
    capabilityFingerprint: sha(concat([
      utf8("prologue-model-call-capability-v1\0"),
      frame(exactRefBytes(MODEL_REF)),
      frame(exactRefBytes(ADAPTER_REF)),
      frame(utf8(capabilitiesJson(capabilities))),
    ])),
    unsupportedFields: [],
  };
}

function baseOptionCapabilities(overrides: {
  seed?: boolean | undefined;
  temperature?: Readonly<{ min: number; max: number }> | undefined;
} = {}): ModelOptionCapabilities {
  const result: ModelOptionCapabilities = {
    seed: overrides.seed ?? false,
    toolChoice: Object.freeze(["auto", "exact_tool", "none", "required"] as const),
    parallelToolCalls: false,
    reasoningEfforts: Object.freeze([]),
    ...(overrides.temperature === undefined
      ? { temperature: Object.freeze({ min: 0, max: 2 }) }
      : { temperature: Object.freeze(overrides.temperature) }),
    topP: Object.freeze({ min: 0, max: 1 }),
    stopSequences: Object.freeze({ maxItems: 8, maxUtf8BytesPerItem: 64 }),
  };
  return Object.freeze(result);
}

function baseCapabilities(optionOverrides: {
  seed?: boolean | undefined;
  temperature?: Readonly<{ min: number; max: number }> | undefined;
} = {}): ModelCapabilities {
  return Object.freeze({
    input: Object.freeze(["text"] as const),
    toolCalls: true,
    nativeStructuredOutput: false,
    reasoning: "none",
    options: baseOptionCapabilities(optionOverrides),
  });
}

function buildInput(row: FixtureCase): unknown {
  if (row.id === "extra-key") {
    return {
      modelRef: MODEL_REF,
      adapterRef: ADAPTER_REF,
      options: {},
      modelCapabilities: baseCapabilities(),
      adapterOptions: baseOptionCapabilities({}),
      owner: "no",
    };
  }
  const temperature = row.input.modelTemperature as Readonly<{ min: number; max: number }> | undefined;
  const adapterTemperature = row.input.adapterTemperature as Readonly<{ min: number; max: number }> | undefined;
  const modelSeed = row.input.modelSeed === false ? false : undefined;
  const adapterSeed = row.input.adapterSeed === false ? false : undefined;
  const options = { ...(row.input.options as Record<string, unknown>) };
  if (typeof row.input.stopUtf8Bytes === "number") {
    options.stopSequences = ["a".repeat(row.input.stopUtf8Bytes)];
  }
  const modelCapabilities = baseCapabilities({
    seed: modelSeed,
    temperature,
  });
  const adapterOptions = baseOptionCapabilities({
    seed: adapterSeed,
    temperature: adapterTemperature,
  });
  const built: Record<string, unknown> = {
    modelRef: MODEL_REF,
    adapterRef: ADAPTER_REF,
    options,
    modelCapabilities,
    adapterOptions,
  };
  if (row.input.toolDefinitions !== undefined) built.toolDefinitions = row.input.toolDefinitions;
  if (row.input.budget !== undefined) built.budget = row.input.budget;
  return built;
}

function requestedFromRow(row: FixtureCase): ModelCallOptionsV1 {
  const raw = { ...(row.input.options as Record<string, unknown>) };
  if (typeof row.input.stopUtf8Bytes === "number") {
    raw.stopSequences = ["a".repeat(row.input.stopUtf8Bytes)];
  }
  return raw as ModelCallOptionsV1;
}

describe("FX-ITEM-03-016 empty-tools option preflight", () => {
  it("fixture header and closed case order", () => {
    expect(Object.keys(FIXTURE)).toEqual(["schemaVersion", "fixtureId", "contractVersion", "cases"]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-03-016");
    expect(FIXTURE.contractVersion).toBe(1);
    expect(FIXTURE.cases.map((row) => row.id)).toEqual([...CASE_IDS]);
  });

  it.each(FIXTURE.cases)("$id", (row) => {
    if (row.expected.code) {
      expect(() => preflightModelCallOptionsV1(buildInput(row))).toThrowError(
        expect.objectContaining({
          name: "ModelDomainError",
          code: row.expected.code,
          message: row.expected.code,
        }),
      );
      return;
    }
    const capabilities = baseCapabilities();
    const receipt = preflightModelCallOptionsV1(buildInput(row));
    const expected = expectedReceipt(requestedFromRow(row), capabilities);
    expect(receipt.schemaVersion).toBe(1);
    expect(receipt.modelRef).toEqual(MODEL_REF);
    expect(receipt.adapterRef).toEqual(ADAPTER_REF);
    expect(receipt.unsupportedFields).toEqual([]);
    expect(receipt.requestedOptionsFingerprint).toBe(expected.requestedOptionsFingerprint);
    expect(receipt.effectiveOptionsFingerprint).toBe(expected.effectiveOptionsFingerprint);
    expect(receipt.toolDefinitionsFingerprint).toBe(expected.toolDefinitionsFingerprint);
    expect(receipt.capabilityFingerprint).toBe(expected.capabilityFingerprint);
    expect(receipt.requestedOptionsFingerprint).not.toBe(receipt.effectiveOptionsFingerprint);
    expect(Object.isFrozen(receipt)).toBe(true);
    expect(JSON.stringify(receipt)).not.toContain("/Users/");
    expect(JSON.stringify(receipt)).not.toContain("SECRET");
  });

  it.each([
    ["malformed model ref", "modelRef", { kind: "model", id: "model:invalid", revision: 0 }],
    [
      "malformed adapter ref",
      "adapterRef",
      { kind: "provider-adapter", id: "provider-adapter:invalid", revision: 0 },
    ],
  ] as const)("maps %s to the frozen Model input error without Admin leakage", (_case, field, ref) => {
    const input = {
      modelRef: MODEL_REF,
      adapterRef: ADAPTER_REF,
      options: {},
      modelCapabilities: baseCapabilities(),
      adapterOptions: baseOptionCapabilities({}),
      [field]: ref,
    };
    let thrown: unknown;
    try {
      preflightModelCallOptionsV1(input);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Error);
    expect(Object.keys(thrown as object)).toEqual(["name", "code", "retry", "recovery"]);
    expect(thrown).toMatchObject({
      name: "ModelDomainError",
      code: "MODEL_INPUT_INVALID",
      message: "MODEL_INPUT_INVALID",
      retry: "never",
      recovery: "fix_input",
    });
    expect(Object.prototype.hasOwnProperty.call(thrown, "cause")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(thrown, "context")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(thrown, "ref")).toBe(false);
    expect(Object.isFrozen(thrown)).toBe(true);
    expect(JSON.stringify(thrown)).not.toContain("ADMIN_INPUT_INVALID");
  });

  it("does not read object getters", () => {
    let gets = 0;
    const input = new Proxy(
      {
        modelRef: MODEL_REF,
        adapterRef: ADAPTER_REF,
        options: {},
        modelCapabilities: baseCapabilities(),
        adapterOptions: baseOptionCapabilities({}),
        toolDefinitions: [],
      },
      {
        get(target, key, receiver) {
          gets += 1;
          return Reflect.get(target, key, receiver);
        },
      },
    );
    const receipt = preflightModelCallOptionsV1(input);
    expect(gets).toBe(0);
    expect(receipt.unsupportedFields).toEqual([]);
  });

  it("source stays domain-only", () => {
    expect(SOURCE).toContain("preflightModelCallOptionsV1");
    expect(SOURCE).not.toContain("call-model");
    expect(SOURCE).not.toContain("FrozenModelToolBundle");
    expect(SOURCE).not.toContain("markDispatched");
    expect(SOURCE).not.toContain("Date.now");
    expect(SOURCE).not.toContain("Math.random");
    expect(SOURCE).not.toContain("item-14");
    expect(SOURCE).not.toContain("tool/adapters");
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  createOpenAIChatCompletionsDialectAdapter,
  type OpenAIChatCompletionsDialectConfig,
  type OpenAIChatStreamState,
} from "../../src/model/adapters/openai-chat-completions-core.js";
import {
  createOpenAIChatCompletionsAdapter,
  OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR,
} from "../../src/model/adapters/openai.js";
import type { CanonicalModelRequest, ProviderWireFrame } from "../../src/model/domain/canonical-model.js";
import {
  createProviderAdapterBinding,
  providerAdapterDescriptorDigest,
  validateProviderAdapterDescriptor,
} from "../../src/model/domain/provider.js";

type FixtureExpected = Readonly<{
  readonly wireRequestCount: number;
  readonly networkDispatchCount: number;
  readonly terminalEventCount: number;
  readonly result: unknown;
}>;

type FixtureCase = Readonly<{
  readonly caseId: string;
  readonly kind: string;
  readonly assertionIds: readonly string[];
  readonly mutantIds: readonly string[];
  readonly input: unknown;
  readonly expected: Readonly<{ readonly base: FixtureExpected; readonly mutants: Readonly<Record<string, FixtureExpected>> }>;
}>;

type AdapterFixture = Readonly<{
  readonly header: Readonly<Record<string, unknown>>;
  readonly cases: readonly FixtureCase[];
}>;

const TEXT_ENCODER = new TextEncoder();
const FIXTURE = JSON.parse(
  readFileSync(new URL("../fixtures/item-03/openai-adapter-v1.json", import.meta.url), "utf8"),
) as AdapterFixture;
const RAW_STREAM_LINES = readFileSync(
  new URL("../fixtures/item-03/openai-stream-v1.jsonl", import.meta.url),
  "utf8",
).trimEnd().split("\n");

const ASSERTION_IDS = [
  "OAI-ASSERT-001", "OAI-ASSERT-002", "OAI-ASSERT-003", "OAI-ASSERT-004", "OAI-ASSERT-005",
  "OAI-ASSERT-006", "OAI-ASSERT-007", "OAI-ASSERT-008", "OAI-ASSERT-009", "OAI-ASSERT-010",
  "OAI-ASSERT-011", "OAI-ASSERT-012", "OAI-ASSERT-013", "OAI-ASSERT-014", "OAI-ASSERT-015",
] as const;

const MUTANT_IDS = [
  "OAI-MUT-001", "OAI-MUT-002", "OAI-MUT-003", "OAI-MUT-004", "OAI-MUT-005", "OAI-MUT-006",
  "OAI-MUT-007", "OAI-MUT-008", "OAI-MUT-009", "OAI-MUT-010", "OAI-MUT-011", "OAI-MUT-012",
  "OAI-MUT-013", "OAI-MUT-014", "OAI-MUT-015", "OAI-MUT-016", "OAI-MUT-017", "OAI-MUT-018",
  "OAI-MUT-019", "OAI-MUT-020", "OAI-MUT-021", "OAI-MUT-022", "OAI-MUT-023", "OAI-MUT-024",
  "OAI-MUT-025", "OAI-MUT-026", "OAI-MUT-027", "OAI-MUT-028", "OAI-MUT-029", "OAI-MUT-030",
  "OAI-MUT-031", "OAI-MUT-032", "OAI-MUT-033", "OAI-MUT-034", "OAI-MUT-035", "OAI-MUT-036",
  "OAI-MUT-037", "OAI-MUT-038", "OAI-MUT-039", "OAI-MUT-040",
] as const;

const DIGEST_A = "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" as const;
const DIGEST_B = "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" as const;

function fixtureCase(caseId: string): FixtureCase {
  const entry = FIXTURE.cases.find((candidate) => candidate.caseId === caseId);
  if (entry === undefined) throw new Error("missing fixture case");
  return entry;
}

function expectFixtureCase(caseId: string, assertionIds: readonly string[], mutantIds: readonly string[]): FixtureCase {
  const entry = fixtureCase(caseId);
  expect(entry.assertionIds).toEqual(assertionIds);
  expect(entry.mutantIds).toEqual(mutantIds);
  expect(Object.keys(entry.expected.base)).toEqual([
    "wireRequestCount",
    "networkDispatchCount",
    "terminalEventCount",
    "result",
  ]);
  expect(Object.keys(entry.expected.mutants)).toEqual(mutantIds);
  for (const mutation of mutantIds) {
    expect(Object.keys(entry.expected.mutants[mutation]!)).toEqual([
      "wireRequestCount",
      "networkDispatchCount",
      "terminalEventCount",
      "result",
    ]);
  }
  return entry;
}

function request(overrides: Partial<CanonicalModelRequest> = {}): CanonicalModelRequest {
  const binding = createProviderAdapterBinding(OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR);
  return {
    schemaVersion: 1,
    callId: "call-openai-test",
    adapterRef: binding.adapterRef,
    adapterDescriptorDigest: binding.descriptorDigest,
    providerModelName: "gpt-test",
    messages: [{ role: "user", parts: [{ kind: "text", text: "hi" }] }],
    toolDefinitions: [],
    structuredOutput: { kind: "none" },
    options: {},
    modelCapabilityFingerprint: DIGEST_A,
    optionResolutionFingerprint: DIGEST_B,
    ...overrides,
  };
}

function adapter() {
  return createOpenAIChatCompletionsAdapter();
}

function startFrame(sequence = 0, status = 200, headers: readonly Readonly<{ readonly name: string; readonly value: string }>[] = [
  { name: "content-type", value: "text/event-stream" },
]): ProviderWireFrame {
  return { sequence, kind: "response_start", status, publicHeaders: headers };
}

function bodyFrame(sequence: number, text: string | Uint8Array): ProviderWireFrame {
  return {
    sequence,
    kind: "body",
    bytes: typeof text === "string" ? TEXT_ENCODER.encode(text) : new Uint8Array(text),
  };
}

function endFrame(sequence: number): ProviderWireFrame {
  return { sequence, kind: "response_end" };
}

function runFrames(frames: readonly ProviderWireFrame[], value = adapter(), initial = request()): {
  readonly state: OpenAIChatStreamState;
  readonly events: readonly unknown[];
  readonly result: ReturnType<typeof value.finalize>;
} {
  let state = value.prepare(initial).state;
  const events: unknown[] = [];
  for (const frame of frames) {
    const transition = value.consume(frame, state);
    state = transition.state;
    events.push(...transition.events);
  }
  return { state, events, result: value.finalize(state) };
}

function correctedRecords(lineEnding = "\n"): readonly string[] {
  const records = RAW_STREAM_LINES.slice(2, -1).map((line) => {
    const parsed = JSON.parse(line) as { readonly frame: { readonly bodyUtf8: string } };
    return parsed.frame.bodyUtf8.replaceAll("\n", lineEnding);
  });
  return records;
}

function everyByteFrames(records: readonly string[]): readonly ProviderWireFrame[] {
  const frames: ProviderWireFrame[] = [startFrame(0)];
  let sequence = 1;
  for (const record of records) {
    for (const byte of TEXT_ENCODER.encode(record)) {
      frames.push(bodyFrame(sequence, new Uint8Array([byte])));
      sequence += 1;
    }
  }
  frames.push(endFrame(sequence));
  return frames;
}

function failureCode(result: ReturnType<ReturnType<typeof adapter>["finalize"]>): string {
  return result.terminal === "failed" ? result.failure.code : "NOT_FAILED";
}

function protocolFrame(text: string, sequence = 1): ProviderWireFrame {
  return bodyFrame(sequence, text);
}

function compiledSchema(): CanonicalModelRequest["toolDefinitions"][number]["inputSchema"] {
  return {
    schemaDialect: "prologue-json-schema-2020-12@1" as const,
    schema: { additionalProperties: false, properties: { answer: { type: "string" } }, required: ["answer"], type: "object" },
    schemaCanonicalJson: "{\"additionalProperties\":false,\"properties\":{\"answer\":{\"type\":\"string\"}},\"required\":[\"answer\"],\"type\":\"object\"}",
    schemaFingerprint: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc" as const,
    metrics: { canonicalBytes: 95, maxDepth: 3, nodeCount: 4, propertyDeclarationCount: 1, maxRefHops: 0 },
  } as const;
}

function expectThrowsCode(action: () => unknown, code: string): void {
  try {
    action();
  } catch (error) {
    expect(error).toMatchObject({ code });
    return;
  }
  throw new Error("expected provider rejection");
}

describe("FX-ITEM-03-018 OpenAI Chat Completions adapter", () => {
  it("OAI-CASE-001 descriptor/config exact (OAI-MUT-001..004)", () => {
    expectFixtureCase("OAI-CASE-001", ["OAI-ASSERT-001"], ["OAI-MUT-001", "OAI-MUT-002", "OAI-MUT-003", "OAI-MUT-004"]);
    expect(OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR).toMatchObject({
      protocolVersion: 1,
      providerId: "openai",
      semanticVersion: "1.0.0",
      implementationFingerprint: "sha256:bfb5653717578fd8fdb104487afe8e7e246d9d341411bff0121d2064ca92cd39",
    });
    expect(providerAdapterDescriptorDigest(OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR)).toBe(
      "sha256:9742011a234bc1cefd29d3fda1277301fe362b41d264c47b160cc0dcc33a872a",
    );
    const descriptorMutation = structuredClone(OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR) as Record<string, unknown>;
    descriptorMutation.implementationFingerprint = "sha256:0fb5653717578fd8fdb104487afe8e7e246d9d341411bff0121d2064ca92cd39";
    const baseConfig = {
      schemaVersion: 1,
      dialectId: "openai-chat-completions-v1",
      descriptor: OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR,
      routeKey: "openai.chat-completions.v1",
      messageContentMode: "typed_text_parts",
      maxOutputTokensField: "max_completion_tokens",
      toolDefinitionStrict: true,
      structuredOutputMode: "json_schema_and_json_object",
      reasoningDeltaField: null,
      insufficientSystemResourceFailure: false,
    } satisfies OpenAIChatCompletionsDialectConfig;
    expectThrowsCode(() => createOpenAIChatCompletionsDialectAdapter({ ...baseConfig, descriptor: descriptorMutation } as unknown as OpenAIChatCompletionsDialectConfig), "PROVIDER_CAPABILITY_INVALID");
    expectThrowsCode(() => createOpenAIChatCompletionsDialectAdapter({ ...baseConfig, capabilities: true } as unknown as OpenAIChatCompletionsDialectConfig), "PROVIDER_INVALID");
    expectThrowsCode(() => createOpenAIChatCompletionsDialectAdapter({ ...baseConfig, routeKey: "openai-compatible.chat-completions.v1" } as OpenAIChatCompletionsDialectConfig), "PROVIDER_CAPABILITY_INVALID");
  });

  it("OAI-CASE-002 request minimal bytes (OAI-MUT-005..006)", () => {
    const entry = expectFixtureCase("OAI-CASE-002", ["OAI-ASSERT-002", "OAI-ASSERT-003"], ["OAI-MUT-005", "OAI-MUT-006"]);
    const prepared = adapter().prepare(request());
    expect(new TextDecoder().decode(prepared.request.body)).toBe((entry.expected.base.result as { body: string }).body);
    expect(prepared.request.body.byteLength).toBe(149);
    expect(prepared.request.bodyDigest).toBe((entry.expected.base.result as { bodyDigest: string }).bodyDigest);
    expect(prepared.request).toEqual(expect.objectContaining({ routeKey: "openai.chat-completions.v1", method: "POST" }));
    expect(prepared.request.publicHeaders).toEqual([{ name: "content-type", value: "application/json" }]);
  });

  it("OAI-CASE-003 full options bytes (OAI-MUT-007)", () => {
    const entry = expectFixtureCase("OAI-CASE-003", ["OAI-ASSERT-002", "OAI-ASSERT-004"], ["OAI-MUT-007"]);
    const prepared = adapter().prepare(request({
      options: {
        maxOutputTokens: 7,
        parallelToolCalls: false,
        reasoningEffort: "low",
        seed: 42,
        stopSequences: ["END"],
        temperature: 0.25,
        toolChoice: { kind: "none" },
        topP: 0.9,
      },
    }));
    expect(new TextDecoder().decode(prepared.request.body)).toBe((entry.expected.base.result as { body: string }).body);
    expect(prepared.request.body.byteLength).toBe(305);
    expect(prepared.request.bodyDigest).toBe((entry.expected.base.result as { bodyDigest: string }).bodyDigest);
  });

  it("OAI-CASE-004 tool history and exact tool choice (OAI-MUT-008..009)", () => {
    expectFixtureCase("OAI-CASE-004", ["OAI-ASSERT-005"], ["OAI-MUT-008", "OAI-MUT-009"]);
    const toolRef = { kind: "tool" as const, id: "tool:weather", revision: 1 };
    const schema = compiledSchema();
    const prepared = adapter().prepare(request({
      messages: [
        { role: "user", parts: [{ kind: "text", text: "weather" }] },
        { role: "assistant", parts: [{ kind: "tool_call", toolCallId: "call_1", name: "weather", argumentsText: "{\"city\":\"SF\"}" }] },
        { role: "tool", parts: [{ kind: "tool_result", toolCallId: "call_1", text: "sunny" }] },
      ],
      toolDefinitions: [{ toolRef, name: "weather", description: "get weather", inputSchema: schema }],
      options: { toolChoice: { kind: "exact_tool", toolRef } },
    }));
    const body = new TextDecoder().decode(prepared.request.body);
    expect(body).toContain("\"tool_choice\":{\"function\":{\"name\":\"weather\"},\"type\":\"function\"}");
    expect(body).toContain("\"strict\":true");
    expect(body).not.toContain("schemaFingerprint");
  });

  it("OAI-CASE-005 native structured mapping (OAI-MUT-010..011)", () => {
    expectFixtureCase("OAI-CASE-005", ["OAI-ASSERT-006"], ["OAI-MUT-010", "OAI-MUT-011"]);
    const prepared = adapter().prepare(request({
      structuredOutput: {
        kind: "native_required",
        outputContract: { kind: "contract", id: "contract:test-output", revision: 1 },
        compiledSchema: compiledSchema(),
      },
    }));
    const body = new TextDecoder().decode(prepared.request.body);
    expect(body).toContain("\"response_format\":{\"json_schema\":");
    expect(body).toContain("\"name\":\"schema_293bc382142c65322d5df1ca054f8709f\"");
    expect(body).not.toContain("schemaFingerprint");
    expect(prepared.state.structuredOutputSchemaFingerprint).toBe(
      "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
    );
  });

  it("OAI-CASE-006 validated JSON mapping (OAI-MUT-012)", () => {
    expectFixtureCase("OAI-CASE-006", ["OAI-ASSERT-006"], ["OAI-MUT-012"]);
    const prepared = adapter().prepare(request({
      structuredOutput: {
        kind: "validated_json",
        outputContract: { kind: "contract", id: "contract:test-output", revision: 1 },
        compiledSchema: compiledSchema(),
      },
    }));
    expect(new TextDecoder().decode(prepared.request.body)).toContain("\"response_format\":{\"type\":\"json_object\"}");
  });

  it("OAI-CASE-007 provider model pre-dispatch deny (OAI-MUT-013)", () => {
    expectFixtureCase("OAI-CASE-007", ["OAI-ASSERT-007"], ["OAI-MUT-013"]);
    expectThrowsCode(() => adapter().prepare({ ...request(), providerModelName: "unsafe model" }), "PROVIDER_INVALID");
  });

  it("OAI-CASE-008 resource/role pre-dispatch deny (OAI-MUT-014)", () => {
    expectFixtureCase("OAI-CASE-008", ["OAI-ASSERT-007"], ["OAI-MUT-014"]);
    expectThrowsCode(() => adapter().prepare(request({
      messages: [{ role: "user", parts: [{ kind: "resource", ref: { kind: "result-resource", id: "resource:x", revision: 1 }, mediaType: "text/plain" }] }],
    })), "PROVIDER_INVALID");
  });

  it("OAI-CASE-009 Tool/schema/choice pre-dispatch deny (OAI-MUT-015..016)", () => {
    expectFixtureCase("OAI-CASE-009", ["OAI-ASSERT-005", "OAI-ASSERT-007"], ["OAI-MUT-015", "OAI-MUT-016"]);
    expectThrowsCode(() => adapter().prepare(request({ options: { toolChoice: { kind: "exact_tool", toolRef: { kind: "tool", id: "tool:missing", revision: 1 } } } })), "PROVIDER_CAPABILITY_INVALID");
    expectThrowsCode(() => adapter().prepare(request({ options: { toolChoice: { kind: "auto" } } })), "PROVIDER_CAPABILITY_INVALID");
    expectThrowsCode(() => adapter().prepare(request({ options: { toolChoice: { kind: "required" } } })), "PROVIDER_CAPABILITY_INVALID");
  });

  it("OAI-CASE-010 native schema deny (OAI-MUT-017)", () => {
    expectFixtureCase("OAI-CASE-010", ["OAI-ASSERT-006", "OAI-ASSERT-007"], ["OAI-MUT-017"]);
    const invalidSchema = { ...compiledSchema(), schemaCanonicalJson: "{}" };
    expectThrowsCode(() => adapter().prepare(request({ structuredOutput: { kind: "native_required", outputContract: { kind: "contract", id: "contract:test-output", revision: 1 }, compiledSchema: invalidSchema } })), "PROVIDER_CAPABILITY_INVALID");
  });

  it("OAI-CASE-011 body overflow deny (OAI-MUT-018)", () => {
    expectFixtureCase("OAI-CASE-011", ["OAI-ASSERT-002", "OAI-ASSERT-007"], ["OAI-MUT-018"]);
    expectThrowsCode(() => adapter().prepare(request({
      messages: Array.from({ length: 5 }, () => ({ role: "user" as const, parts: [{ kind: "text" as const, text: "x".repeat(262_144) }] })),
    })), "PROVIDER_CAPABILITY_INVALID");
  });

  it("OAI-CASE-012 LF every-byte stream (OAI-MUT-019)", () => {
    expectFixtureCase("OAI-CASE-012", ["OAI-ASSERT-008", "OAI-ASSERT-012", "OAI-ASSERT-015"], ["OAI-MUT-019"]);
    const run = runFrames(everyByteFrames(correctedRecords()));
    expect(run.events).toEqual([
      { kind: "started" },
      { kind: "text_delta", text: "hi" },
      { kind: "usage", inputTokens: 3, outputTokens: 1, provenance: "reported" },
      { kind: "finished", finishReason: "stop" },
    ]);
    expect(run.result).toMatchObject({ terminal: "finished", finishReason: "stop", usage: { inputTokens: 3, outputTokens: 1, provenance: "reported" } });
  });

  it("OAI-CASE-013 CRLF every-byte stream (OAI-MUT-020)", () => {
    expectFixtureCase("OAI-CASE-013", ["OAI-ASSERT-008", "OAI-ASSERT-012", "OAI-ASSERT-015"], ["OAI-MUT-020"]);
    const run = runFrames(everyByteFrames(correctedRecords("\r\n")));
    expect(run.events).toEqual([
      { kind: "started" },
      { kind: "text_delta", text: "hi" },
      { kind: "usage", inputTokens: 3, outputTokens: 1, provenance: "reported" },
      { kind: "finished", finishReason: "stop" },
    ]);
    expect(run.result).toMatchObject({ terminal: "finished", finishReason: "stop" });
  });

  it("OAI-CASE-014 Tool accumulation (OAI-MUT-021..022)", () => {
    expectFixtureCase("OAI-CASE-014", ["OAI-ASSERT-005", "OAI-ASSERT-011", "OAI-ASSERT-015"], ["OAI-MUT-021", "OAI-MUT-022"]);
    const frames = [
      startFrame(),
      protocolFrame("data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"function\":{\"arguments\":\"{\",\"name\":\"first\"},\"id\":\"call_0\",\"index\":0,\"type\":\"function\"},{\"function\":{\"arguments\":\"[\",\"name\":\"second\"},\"id\":\"call_1\",\"index\":1,\"type\":\"function\"}]},\"finish_reason\":null,\"index\":0}]}\n\n"),
      protocolFrame("data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"function\":{\"arguments\":\"}\"},\"index\":0},{\"function\":{\"arguments\":\"]\"},\"index\":1}]},\"finish_reason\":null,\"index\":0}]}\n\n", 2),
      protocolFrame("data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"tool_calls\",\"index\":0}]}\n\n", 3),
      protocolFrame("data: [DONE]\n\n", 4),
      endFrame(5),
    ];
    const run = runFrames(frames);
    expect(run.events).toEqual(expect.arrayContaining([
      { kind: "tool_call_delta", callId: "call_0", name: "first", argumentsText: "{" },
      { kind: "tool_call_delta", callId: "call_1", name: "second", argumentsText: "[" },
      { kind: "tool_call_delta", callId: "call_0", argumentsText: "}" },
      { kind: "tool_call_delta", callId: "call_1", argumentsText: "]" },
      { kind: "finished", finishReason: "tool_calls" },
    ]));
  });

  it("OAI-CASE-015 missing usage becomes unknown (OAI-MUT-023)", () => {
    expectFixtureCase("OAI-CASE-015", ["OAI-ASSERT-012", "OAI-ASSERT-015"], ["OAI-MUT-023"]);
    const run = runFrames([
      startFrame(),
      protocolFrame("data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\",\"index\":0}]}\n\n"),
      protocolFrame("data: [DONE]\n\n", 2),
      endFrame(3),
    ]);
    expect(run.events).toContainEqual({ kind: "usage", inputTokens: null, outputTokens: null, provenance: "unknown" });
    expect(run.result).toMatchObject({ terminal: "finished", usage: { inputTokens: null, outputTokens: null, provenance: "unknown" } });
  });

  it("OAI-CASE-016 tamper-evident state (OAI-MUT-024..025)", () => {
    expectFixtureCase("OAI-CASE-016", ["OAI-ASSERT-009", "OAI-ASSERT-015"], ["OAI-MUT-024", "OAI-MUT-025"]);
    const value = adapter();
    const prepared = value.prepare(request());
    const started = value.consume(startFrame(), prepared.state).state;
    const partial = value.consume(bodyFrame(1, "data: {\"choices\""), started).state;
    partial.pendingBytes[0] = 0x78;
    const transition = value.consume(bodyFrame(2, ":[]}\n\n"), partial);
    expect(transition.events).toEqual([{ kind: "failed", failure: expect.objectContaining({ code: "PROTOCOL" }) }]);
    const scalarTamper = { ...started, nextWireSequence: 7 } as OpenAIChatStreamState;
    expect(value.consume(bodyFrame(1, "data: [DONE]\n\n"), scalarTamper).events).toEqual([
      { kind: "failed", failure: expect.objectContaining({ code: "PROTOCOL" }) },
    ]);
  });

  it("OAI-CASE-017 fatal UTF-8 and exact SSE grammar (OAI-MUT-026..030)", () => {
    expectFixtureCase("OAI-CASE-017", ["OAI-ASSERT-010", "OAI-ASSERT-015"], ["OAI-MUT-026", "OAI-MUT-027", "OAI-MUT-028", "OAI-MUT-029", "OAI-MUT-030"]);
    const invalids: readonly (string | Uint8Array)[] = [
      new Uint8Array([0xc3, 0x28]),
      "data: [DONE]\r\r",
      "data: [DONE]\n\r\n",
      ": comment\n\n",
      "data: {}\ndata: {}\n\n",
      "data: {\"choices\":[],\"choices\":[]}\n\n",
    ];
    for (const invalid of invalids) {
      const run = runFrames([startFrame(), bodyFrame(1, invalid)]);
      expect(failureCode(run.result)).toBe("PROTOCOL");
    }
  });

  it("bounds pending SSE bytes at 262144 with one terminal and no repair", () => {
    const value = adapter();
    let state = value.prepare(request()).state;
    state = value.consume(startFrame(), state).state;
    const fragment = new Uint8Array(65_536).fill(0x78);
    for (let sequence = 1; sequence <= 4; sequence += 1) {
      const transition = value.consume(bodyFrame(sequence, fragment), state);
      expect(transition.events).toEqual([]);
      state = transition.state;
    }
    expect(state.phase).toBe("streaming");
    expect(state.bufferedBytes).toBe(262_144);
    expect(state.pendingBytes.byteLength).toBe(262_144);

    const overflow = value.consume(bodyFrame(5, new Uint8Array([0x78])), state);
    expect(overflow.events).toEqual([
      { kind: "failed", failure: expect.objectContaining({ code: "PROTOCOL" }) },
    ]);
    expect(overflow.state.phase).toBe("failed");
    expect(failureCode(value.finalize(overflow.state))).toBe("PROTOCOL");

    const late = value.consume(bodyFrame(6, new Uint8Array([0x78])), overflow.state);
    expect(late.events).toEqual([]);
    expect(late.state.stateDigest).toBe(overflow.state.stateDigest);
  });

  it("OAI-CASE-018 choice/response drift (OAI-MUT-031..032)", () => {
    expectFixtureCase("OAI-CASE-018", ["OAI-ASSERT-011", "OAI-ASSERT-015"], ["OAI-MUT-031", "OAI-MUT-032"]);
    const multiple = runFrames([startFrame(), protocolFrame("data: {\"choices\":[{\"delta\":{},\"finish_reason\":null,\"index\":0},{\"delta\":{},\"finish_reason\":null,\"index\":1}]}\n\n")]);
    expect(failureCode(multiple.result)).toBe("PROTOCOL");
    const drift = runFrames([startFrame(), protocolFrame("data: {\"choices\":[{\"delta\":{},\"finish_reason\":null,\"index\":0}],\"id\":\"one\"}\n\n"), protocolFrame("data: {\"choices\":[{\"delta\":{},\"finish_reason\":null,\"index\":0}],\"id\":\"two\"}\n\n", 2)]);
    expect(failureCode(drift.result)).toBe("PROTOCOL");
  });

  it("OAI-CASE-019 Tool drift (OAI-MUT-033..034)", () => {
    expectFixtureCase("OAI-CASE-019", ["OAI-ASSERT-011", "OAI-ASSERT-015"], ["OAI-MUT-033", "OAI-MUT-034"]);
    const gap = runFrames([startFrame(), protocolFrame("data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"function\":{\"name\":\"tool\"},\"id\":\"call\",\"index\":1,\"type\":\"function\"}]},\"finish_reason\":null,\"index\":0}]}\n\n")]);
    expect(failureCode(gap.result)).toBe("PROTOCOL");
    const idDrift = runFrames([startFrame(), protocolFrame("data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"function\":{\"name\":\"tool\"},\"id\":\"call-1\",\"index\":0,\"type\":\"function\"}]},\"finish_reason\":null,\"index\":0}]}\n\n"), protocolFrame("data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"function\":{\"arguments\":\"{}\"},\"id\":\"call-2\",\"index\":0}]},\"finish_reason\":null,\"index\":0}]}\n\n", 2)]);
    expect(failureCode(idDrift.result)).toBe("PROTOCOL");
  });

  it("OAI-CASE-020 usage total drift (OAI-MUT-035..036)", () => {
    expectFixtureCase("OAI-CASE-020", ["OAI-ASSERT-012", "OAI-ASSERT-015"], ["OAI-MUT-035", "OAI-MUT-036"]);
    const nonEmpty = runFrames([startFrame(), protocolFrame("data: {\"choices\":[{\"delta\":{},\"finish_reason\":null,\"index\":0}],\"usage\":{\"completion_tokens\":1,\"prompt_tokens\":1}}\n\n")]);
    expect(failureCode(nonEmpty.result)).toBe("PROTOCOL");
    const total = runFrames([startFrame(), protocolFrame("data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\",\"index\":0}]}\n\n"), protocolFrame("data: {\"choices\":[],\"usage\":{\"completion_tokens\":1,\"prompt_tokens\":1,\"total_tokens\":3}}\n\n", 2)]);
    expect(failureCode(total.result)).toBe("PROTOCOL");
  });

  it("OAI-CASE-021 refusal/content filter redaction (OAI-MUT-037)", () => {
    expectFixtureCase("OAI-CASE-021", ["OAI-ASSERT-013", "OAI-ASSERT-015"], ["OAI-MUT-037"]);
    const marker = "SECRET_REFUSAL_MARKER";
    const run = runFrames([startFrame(), protocolFrame(`data: {"choices":[{"delta":{"refusal":"${marker}"},"finish_reason":null,"index":0}]}\n\n`)]);
    expect(run.events).toEqual([{ kind: "started" }, { kind: "failed", failure: expect.objectContaining({ code: "CONTENT_FILTER" }) }]);
    expect(JSON.stringify(run.result)).not.toContain(marker);
  });

  it("OAI-CASE-022 HTTP status map and retry-after (OAI-MUT-038)", () => {
    expectFixtureCase("OAI-CASE-022", ["OAI-ASSERT-014", "OAI-ASSERT-015"], ["OAI-MUT-038"]);
    const statuses = [401, 403, 408, 429, 422, 503] as const;
    const expected = ["AUTH", "AUTH", "TIMEOUT", "RATE_LIMIT", "INVALID_REQUEST", "UNAVAILABLE"];
    const actual = statuses.map((status) => {
      const run = runFrames([startFrame(0, status, status === 429 ? [{ name: "retry-after", value: "1.25" }] : [])]);
      return failureCode(run.result);
    });
    expect(actual).toEqual(expected);
    const limited = runFrames([startFrame(0, 429, [{ name: "retry-after", value: "1.25" }])]);
    expect(limited.result).toMatchObject({ terminal: "failed", failure: { retryAfterMs: 1250 } });
    expect(failureCode(runFrames([startFrame(0, 400)]).result)).toBe("INVALID_REQUEST");
  });

  it("OAI-CASE-023 early response end (OAI-MUT-039)", () => {
    expectFixtureCase("OAI-CASE-023", ["OAI-ASSERT-015"], ["OAI-MUT-039"]);
    const run = runFrames([startFrame(), endFrame(1)]);
    expect(failureCode(run.result)).toBe("PROTOCOL");
    expect(run.events).not.toContainEqual({ kind: "finished", finishReason: "stop" });
  });

  it("OAI-CASE-024 body after DONE is a single protocol terminal (OAI-MUT-040)", () => {
    expectFixtureCase("OAI-CASE-024", ["OAI-ASSERT-012", "OAI-ASSERT-015"], ["OAI-MUT-040"]);
    const value = adapter();
    const prepared = value.prepare(request());
    const started = value.consume(startFrame(), prepared.state).state;
    const finish = value.consume(protocolFrame("data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\",\"index\":0}]}\n\n"), started).state;
    const done = value.consume(protocolFrame("data: [DONE]\n\n", 2), finish).state;
    const failed = value.consume(protocolFrame("data: {\"choices\":[]}\n\n", 3), done);
    expect(failed.events).toEqual([{ kind: "failed", failure: expect.objectContaining({ code: "PROTOCOL" }) }]);
    expect(value.consume(protocolFrame("data: {\"choices\":[]}\n\n", 4), failed.state).events).toEqual([]);
    expect(failureCode(value.finalize(failed.state))).toBe("PROTOCOL");
    const fresh = adapter().prepare(request());
    expect(failureCode(adapter().finalize(fresh.state))).toBe("PROTOCOL");
    const cancelAdapter = adapter();
    const cancellable = cancelAdapter.prepare(request());
    const cancelled = cancelAdapter.cancel("caller", cancellable.state);
    expect(cancelled.events).toEqual([{ kind: "cancelled", reason: "caller" }]);
    expect(cancelAdapter.cancel("caller", cancelled.state).events).toEqual([]);
    expect(cancelAdapter.finalize(cancelled.state)).toMatchObject({ terminal: "cancelled", reason: "caller" });
  });

  it("closed dialect config drives tool strictness, reasoning delta, and insufficient-resource failure", () => {
    const compatibleDescriptor = validateProviderAdapterDescriptor({
      protocolVersion: 1,
      providerId: "openai-compatible",
      semanticVersion: "1.0.0",
      implementationFingerprint: "sha256:14a45b48c0f0607d4de0fd84c5071e7c5f15fb823b7fa49b31deb7f9b845c48f",
      capabilities: {
        input: ["text"],
        streaming: true,
        toolCalls: true,
        nativeStructuredOutput: false,
        reasoningMetadata: true,
        options: {
          temperature: { min: 0, max: 2 },
          topP: { min: 0, max: 1 },
          stopSequences: { maxItems: 4, maxUtf8BytesPerItem: 1024 },
          seed: false,
          toolChoice: ["auto", "exact_tool", "none", "required"],
          parallelToolCalls: false,
          reasoningEfforts: [],
        },
      },
    });
    const compatible = createOpenAIChatCompletionsDialectAdapter({
      schemaVersion: 1,
      dialectId: "openai-compatible-chat-completions-v1",
      descriptor: compatibleDescriptor,
      routeKey: "openai-compatible.chat-completions.v1",
      messageContentMode: "concatenated_text",
      maxOutputTokensField: "max_tokens",
      toolDefinitionStrict: false,
      structuredOutputMode: "json_object_only",
      reasoningDeltaField: "reasoning_content",
      insufficientSystemResourceFailure: true,
    });
    const binding = createProviderAdapterBinding(compatibleDescriptor);
    const toolRef = { kind: "tool" as const, id: "tool:weather", revision: 1 };
    const prepared = compatible.prepare({
      ...request({
        adapterRef: binding.adapterRef,
        adapterDescriptorDigest: binding.descriptorDigest,
        toolDefinitions: [{ toolRef, name: "weather", description: "get weather", inputSchema: compiledSchema() }],
        options: { toolChoice: { kind: "auto" } },
      }),
    });
    const body = new TextDecoder().decode(prepared.request.body);
    expect(body).toContain("\"name\":\"weather\"");
    expect(body).not.toContain("\"strict\"");
    expect(body).toContain("\"content\":\"hi\"");
    const reasoning = (() => {
      let state = prepared.state;
      const events: unknown[] = [];
      for (const frame of [
        startFrame(),
        protocolFrame("data: {\"choices\":[{\"delta\":{\"content\":\"hi\",\"reasoning_content\":\"think\"},\"finish_reason\":null,\"index\":0}]}\n\n"),
        protocolFrame("data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\",\"index\":0}]}\n\n", 2),
        protocolFrame("data: {\"choices\":[],\"usage\":{\"completion_tokens\":1,\"completion_tokens_details\":{\"reasoning_tokens\":2},\"prompt_tokens\":3,\"total_tokens\":4}}\n\n", 3),
        protocolFrame("data: [DONE]\n\n", 4),
        endFrame(5),
      ]) {
        const transition = compatible.consume(frame, state);
        state = transition.state;
        events.push(...transition.events);
      }
      return { events, result: compatible.finalize(state) };
    })();
    expect(reasoning.events).toEqual([
      { kind: "started" },
      { kind: "reasoning_metadata", summary: "think" },
      { kind: "text_delta", text: "hi" },
      { kind: "usage", inputTokens: 3, outputTokens: 1, provenance: "reported" },
      { kind: "finished", finishReason: "stop" },
    ]);
    expect(reasoning.result).toMatchObject({ terminal: "finished", finishReason: "stop", usage: { inputTokens: 3, outputTokens: 1, provenance: "reported" } });
    // OpenAI path must still reject reasoning_content and resource-exhaust finish.
    expect(failureCode(runFrames([
      startFrame(),
      protocolFrame("data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"x\"},\"finish_reason\":null,\"index\":0}]}\n\n"),
    ]).result)).toBe("PROTOCOL");
    const exhausted = (() => {
      let state = prepared.state;
      const transition = compatible.consume(startFrame(), state);
      state = transition.state;
      const failed = compatible.consume(
        protocolFrame("data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"insufficient_system_resource\",\"index\":0}]}\n\n"),
        state,
      );
      return failed;
    })();
    expect(exhausted.events).toEqual([{ kind: "failed", failure: expect.objectContaining({ code: "UNAVAILABLE", retryEligible: true }) }]);
    // Extra config keys cannot open the closed dialect surface.
    expectThrowsCode(() => createOpenAIChatCompletionsDialectAdapter({
      schemaVersion: 1,
      dialectId: "openai-chat-completions-v1",
      descriptor: OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR,
      routeKey: "openai.chat-completions.v1",
      messageContentMode: "typed_text_parts",
      maxOutputTokensField: "max_completion_tokens",
      toolDefinitionStrict: true,
      structuredOutputMode: "json_schema_and_json_object",
      reasoningDeltaField: null,
      insufficientSystemResourceFailure: false,
      extraHook: true,
    } as unknown as OpenAIChatCompletionsDialectConfig), "PROVIDER_INVALID");
  });

  it("fixture registry is a closed 24-case / 15-assertion / 40-mutant oracle", () => {
    expect(Object.keys(FIXTURE)).toEqual(["header", "cases"]);
    expect(FIXTURE.header).toEqual({
      kind: "adapter_contract_fixture",
      schemaVersion: 1,
      fixtureId: "FX-ITEM-03-018",
      protocol: "openai-chat-completions-v1",
      rawFixtureHeader: {
        kind: "fixture",
        schemaVersion: 1,
        fixtureId: "FX-ITEM-03-001",
        protocol: "openai-chat-completions-v1",
        metadata: { brandHint: null },
      },
      networkDispatchCount: 0,
    });
    expect(FIXTURE.cases.map((entry) => entry.caseId)).toEqual(Array.from({ length: 24 }, (_, index) => `OAI-CASE-${String(index + 1).padStart(3, "0")}`));
    expect([...new Set(FIXTURE.cases.flatMap((entry) => entry.assertionIds))].sort()).toEqual(ASSERTION_IDS);
    expect([...new Set(FIXTURE.cases.flatMap((entry) => entry.mutantIds))]).toEqual(MUTANT_IDS);
    for (const entry of FIXTURE.cases) {
      expect(entry.expected.base.networkDispatchCount).toBe(0);
      for (const mutation of Object.values(entry.expected.mutants)) expect(mutation.networkDispatchCount).toBe(0);
    }
  });
});

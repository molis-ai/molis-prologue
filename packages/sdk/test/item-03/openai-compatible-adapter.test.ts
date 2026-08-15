import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  createProviderAdapterBinding,
  type ProviderProtocolError,
  type ProviderProtocolErrorCode,
} from "../../src/model/domain/provider.js";
import {
  validateCanonicalModelRequest,
  type CanonicalModelEvent,
  type CanonicalModelRequest,
  type ProviderFailure,
  type ProviderWireFrame,
} from "../../src/model/domain/canonical-model.js";
import {
  createOpenAIChatCompletionsDialectAdapter,
  type OpenAIChatCompletionsDialectConfig,
} from "../../src/model/adapters/openai-chat-completions-core.js";
import {
  OPENAI_COMPATIBLE_CHAT_COMPLETIONS_V1_DESCRIPTOR,
  createOpenAICompatibleChatCompletionsAdapter,
} from "../../src/model/adapters/openai-compatible.js";

type FixtureCase = Readonly<{
  readonly caseId: string;
  readonly kind: string;
  readonly assertionIds: readonly string[];
  readonly input: Readonly<Record<string, unknown>>;
  readonly expected: Readonly<{
    readonly wireRequestCount: number;
    readonly networkDispatchCount: number;
    readonly terminalEventCount: number;
  }>;
}>;

type AdapterFixture = Readonly<{
  readonly header: Readonly<Record<string, unknown>>;
  readonly cases: readonly FixtureCase[];
}>;

type RawFixtureLine = Readonly<{
  readonly kind: string;
  readonly frame?: Readonly<{
    readonly sequence: number;
    readonly kind: "response_start" | "body" | "response_end";
    readonly status?: number;
    readonly publicHeaders?: readonly Readonly<{ readonly name: string; readonly value: string }>[];
    readonly bodyUtf8?: string;
  }>;
}>;

const TEXT_ENCODER = new TextEncoder();
const FIXTURE_URL = new URL("../fixtures/item-03/openai-compatible-adapter-v1.json", import.meta.url);
const RAW_FIXTURE_URL = new URL("../fixtures/item-03/openai-compatible-deepseek-v1.jsonl", import.meta.url);
const ADAPTER_SOURCE_URL = new URL("../../src/model/adapters/openai-compatible.ts", import.meta.url);
const BINDING = createProviderAdapterBinding(OPENAI_COMPATIBLE_CHAT_COMPLETIONS_V1_DESCRIPTOR);
const ALL_CASE_IDS = Array.from({ length: 28 }, (_, index) =>
  `COMPAT-CASE-${String(index + 1).padStart(3, "0")}`,
);
const ALL_ASSERTION_IDS = Array.from({ length: 17 }, (_, index) =>
  `COMPAT-ASSERT-${String(index + 1).padStart(3, "0")}`,
);
const COMPILED_SCHEMA = Object.freeze({
  schemaDialect: "prologue-json-schema-2020-12@1",
  schema: Object.freeze({ type: "object" }),
  schemaCanonicalJson: "{\"type\":\"object\"}",
  schemaFingerprint: "sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc",
  metrics: Object.freeze({
    canonicalBytes: 17,
    maxDepth: 1,
    nodeCount: 1,
    propertyDeclarationCount: 0,
    maxRefHops: 0,
  }),
}) as CanonicalModelRequest["toolDefinitions"][number]["inputSchema"];

function loadFixture(): AdapterFixture {
  return JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as AdapterFixture;
}

function protocolErrorCode(error: unknown): ProviderProtocolErrorCode | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  return (error as ProviderProtocolError).code;
}

function expectProviderError(action: () => unknown, code: ProviderProtocolErrorCode): void {
  try {
    action();
  } catch (error) {
    expect(protocolErrorCode(error)).toBe(code);
    return;
  }
  throw new Error("expected provider protocol error");
}

function baseRequest(overrides: {
  readonly messages?: CanonicalModelRequest["messages"];
  readonly toolDefinitions?: CanonicalModelRequest["toolDefinitions"];
  readonly structuredOutput?: CanonicalModelRequest["structuredOutput"];
  readonly options?: CanonicalModelRequest["options"];
  readonly providerModelName?: string;
} = {}): CanonicalModelRequest {
  return validateCanonicalModelRequest({
    schemaVersion: 1,
    callId: "call-compatible-03",
    adapterRef: BINDING.adapterRef,
    adapterDescriptorDigest: BINDING.descriptorDigest,
    providerModelName: overrides.providerModelName ?? "compatible-test",
    messages: overrides.messages ?? [{ role: "user", parts: [{ kind: "text", text: "hi" }] }],
    toolDefinitions: overrides.toolDefinitions ?? [],
    structuredOutput: overrides.structuredOutput ?? { kind: "none" },
    options: overrides.options ?? { maxOutputTokens: 64 },
    modelCapabilityFingerprint:
      "sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    optionResolutionFingerprint:
      "sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  });
}

function bodyFrame(sequence: number, bodyUtf8: string): ProviderWireFrame {
  return Object.freeze({ sequence, kind: "body", bytes: TEXT_ENCODER.encode(bodyUtf8) });
}

function sseRecord(value: unknown, newline: "lf" | "crlf" = "lf"): string {
  const separator = newline === "lf" ? "\n" : "\r\n";
  return `data: ${JSON.stringify(value)}${separator}${separator}`;
}

function doneRecord(newline: "lf" | "crlf" = "lf"): string {
  const separator = newline === "lf" ? "\n" : "\r\n";
  return `data: [DONE]${separator}${separator}`;
}

function loadRawFrames(newline: "lf" | "crlf" = "lf"): readonly ProviderWireFrame[] {
  const frames: ProviderWireFrame[] = [];
  for (const line of readFileSync(RAW_FIXTURE_URL, "utf8").trim().split("\n")) {
    const entry = JSON.parse(line) as RawFixtureLine;
    if (entry.kind !== "wire_frame" || entry.frame === undefined) continue;
    if (entry.frame.kind === "response_start") {
      frames.push(Object.freeze({
        sequence: entry.frame.sequence,
        kind: "response_start",
        status: entry.frame.status!,
        publicHeaders: entry.frame.publicHeaders!,
      }));
      continue;
    }
    if (entry.frame.kind === "body") {
      const bodyUtf8 = newline === "lf"
        ? entry.frame.bodyUtf8!
        : entry.frame.bodyUtf8!.replace(/\n/g, "\r\n");
      frames.push(bodyFrame(entry.frame.sequence, bodyUtf8));
      continue;
    }
    frames.push(Object.freeze({ sequence: entry.frame.sequence, kind: "response_end" }));
  }
  return Object.freeze(frames);
}

function splitRawBodiesEveryByte(newline: "lf" | "crlf"): readonly ProviderWireFrame[] {
  const source = loadRawFrames(newline);
  const start = source.find((frame) => frame.kind === "response_start");
  const end = source.find((frame) => frame.kind === "response_end");
  if (start === undefined || end === undefined || start.kind !== "response_start" || end.kind !== "response_end") {
    throw new Error("invalid accepted raw fixture");
  }
  const frames: ProviderWireFrame[] = [Object.freeze({
    sequence: 0,
    kind: "response_start",
    status: start.status,
    publicHeaders: start.publicHeaders,
  })];
  let sequence = 1;
  for (const frame of source) {
    if (frame.kind !== "body") continue;
    for (let index = 0; index < frame.bytes.byteLength; index += 1) {
      frames.push(Object.freeze({
        sequence,
        kind: "body",
        bytes: frame.bytes.slice(index, index + 1),
      }));
      sequence += 1;
    }
  }
  frames.push(Object.freeze({ sequence, kind: "response_end" }));
  return Object.freeze(frames);
}

function runFrames(
  adapter: ReturnType<typeof createOpenAICompatibleChatCompletionsAdapter>,
  state: ReturnType<typeof adapter.prepare>["state"],
  frames: readonly ProviderWireFrame[],
): Readonly<{ readonly events: readonly CanonicalModelEvent[]; readonly state: ReturnType<typeof adapter.prepare>["state"] }> {
  let current = state;
  const events: CanonicalModelEvent[] = [];
  for (const frame of frames) {
    const transition = adapter.consume(frame, current);
    current = transition.state;
    events.push(...transition.events);
  }
  return Object.freeze({ events: Object.freeze(events), state: current });
}

function failureFrom(events: readonly CanonicalModelEvent[]): ProviderFailure | undefined {
  const event = events.find((candidate) => candidate.kind === "failed");
  return event !== undefined && event.kind === "failed" ? event.failure : undefined;
}

function terminalCount(events: readonly CanonicalModelEvent[]): number {
  return events.filter((event) =>
    event.kind === "finished" || event.kind === "failed" || event.kind === "cancelled"
  ).length;
}

function redactScan(value: unknown, markers: readonly string[]): void {
  const serialized = JSON.stringify(value);
  for (const marker of markers) expect(serialized.includes(marker)).toBe(false);
}

function expectExactUtf8Bytes(actual: Uint8Array, expected: string): void {
  expect([...actual]).toEqual([...TEXT_ENCODER.encode(expected)]);
}

function exactCompatibleConfig(): OpenAIChatCompletionsDialectConfig {
  return Object.freeze({
    schemaVersion: 1,
    dialectId: "openai-compatible-chat-completions-v1",
    descriptor: OPENAI_COMPATIBLE_CHAT_COMPLETIONS_V1_DESCRIPTOR,
    routeKey: "openai-compatible.chat-completions.v1",
    messageContentMode: "concatenated_text",
    maxOutputTokensField: "max_tokens",
    toolDefinitionStrict: false,
    structuredOutputMode: "json_object_only",
    reasoningDeltaField: "reasoning_content",
    insufficientSystemResourceFailure: true,
  });
}

describe("FX-ITEM-03-020 openai-compatible adapter closed matrix", () => {
  const fixture = loadFixture();
  const adapter = createOpenAICompatibleChatCompletionsAdapter();

  it("consumes the frozen 28-case / 17-assertion matrix and accepted raw header", () => {
    expect(fixture.header).toEqual({
      kind: "adapter_contract_fixture",
      schemaVersion: 1,
      fixtureId: "FX-ITEM-03-020",
      protocol: "openai-compatible-chat-completions-v1",
      rawFixtureHeader: {
        kind: "fixture",
        schemaVersion: 1,
        fixtureId: "FX-ITEM-03-003",
        protocol: "openai-compatible-chat-completions-v1",
        metadata: { brandHint: "deepseek-fixture-only" },
      },
      networkDispatchCount: 0,
    });
    expect(fixture.cases.map((entry) => entry.caseId)).toEqual(ALL_CASE_IDS);
    const assertionIds = new Set<string>();
    for (const entry of fixture.cases) {
      expect([...entry.assertionIds]).toEqual([...entry.assertionIds].sort());
      expect(entry.expected.networkDispatchCount).toBe(0);
      for (const assertionId of entry.assertionIds) assertionIds.add(assertionId);
    }
    expect([...assertionIds].sort()).toEqual(ALL_ASSERTION_IDS);
    const rawHeader = JSON.parse(readFileSync(RAW_FIXTURE_URL, "utf8").split("\n", 1)[0]!) as unknown;
    expect(rawHeader).toEqual(fixture.header.rawFixtureHeader);
  });

  it("COMPAT-CASE-001/002 descriptor, exact tuple and wrapper-only surface", () => {
    const entry = fixture.cases[0]!;
    expect(entry.expected.wireRequestCount).toBe(0);
    expect(adapter.descriptor).toEqual(OPENAI_COMPATIBLE_CHAT_COMPLETIONS_V1_DESCRIPTOR);
    expect(adapter.descriptor).toMatchObject({
      protocolVersion: 1,
      providerId: "openai-compatible",
      semanticVersion: "1.0.0",
      implementationFingerprint:
        "sha256:14a45b48c0f0607d4de0fd84c5071e7c5f15fb823b7fa49b31deb7f9b845c48f",
    });
    expect(adapter.descriptor.capabilities).toEqual({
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
    });
    expectProviderError(() => {
      createOpenAIChatCompletionsDialectAdapter(Object.freeze({
        ...exactCompatibleConfig(),
        routeKey: "openai-compatible.chat-completions.drift",
      }));
    }, "PROVIDER_CAPABILITY_INVALID");
    const source = readFileSync(ADAPTER_SOURCE_URL, "utf8");
    expect(source.includes("createOpenAIChatCompletionsDialectAdapter")).toBe(true);
    for (const forbidden of ["Decoder", "fetch", "endpoint", "brandHint", "providerModelName", "process.env"]) {
      expect(source.includes(forbidden)).toBe(false);
    }
  });

  it("COMPAT-CASE-003/004/005/013 exact portable request bytes and concatenated text", () => {
    const request = baseRequest({
      messages: [{
        role: "user",
        parts: [{ kind: "text", text: "a" }, { kind: "text", text: "b" }],
      }],
      options: { maxOutputTokens: 64 },
    });
    const prepared = adapter.prepare(request);
    const expectedBody =
      "{\"max_tokens\":64,\"messages\":[{\"content\":\"ab\",\"role\":\"user\"}],\"model\":\"compatible-test\",\"n\":1,\"stream\":true,\"stream_options\":{\"include_usage\":true}}";
    expectExactUtf8Bytes(prepared.request.body, expectedBody);
    expect(prepared.request.routeKey).toBe("openai-compatible.chat-completions.v1");
    expect(prepared.request.method).toBe("POST");
    expect(prepared.request.publicHeaders).toEqual([{ name: "content-type", value: "application/json" }]);
    expect(Object.keys(prepared.request).sort()).toEqual(["body", "bodyDigest", "method", "publicHeaders", "routeKey"]);
    expect(expectedBody.includes("max_completion_tokens")).toBe(false);
    expect(expectedBody.includes("endpoint")).toBe(false);
    expect(adapter.prepare(request).request.bodyDigest).toBe(prepared.request.bodyDigest);
  });

  it("COMPAT-CASE-006/007/008 maps standard Tools and json_object without a schema downgrade", () => {
    const toolDefinitions: CanonicalModelRequest["toolDefinitions"] = [{
      toolRef: { kind: "tool", id: "tool:echo", revision: 1 },
      name: "echo",
      description: "echo",
      inputSchema: COMPILED_SCHEMA,
    }];
    const toolPrepared = adapter.prepare(baseRequest({ toolDefinitions }));
    const expectedToolBody =
      "{\"max_tokens\":64,\"messages\":[{\"content\":\"hi\",\"role\":\"user\"}],\"model\":\"compatible-test\",\"n\":1,\"stream\":true,\"stream_options\":{\"include_usage\":true},\"tools\":[{\"function\":{\"description\":\"echo\",\"name\":\"echo\",\"parameters\":{\"type\":\"object\"}},\"type\":\"function\"}]}";
    expectExactUtf8Bytes(toolPrepared.request.body, expectedToolBody);
    expect(expectedToolBody.includes("\"strict\"")).toBe(false);
    const validated = adapter.prepare(baseRequest({
      structuredOutput: {
        kind: "validated_json",
        outputContract: { kind: "contract", id: "contract:output", revision: 1 },
        compiledSchema: COMPILED_SCHEMA,
      },
    }));
    const expectedValidatedBody =
      "{\"max_tokens\":64,\"messages\":[{\"content\":\"hi\",\"role\":\"user\"}],\"model\":\"compatible-test\",\"n\":1,\"response_format\":{\"type\":\"json_object\"},\"stream\":true,\"stream_options\":{\"include_usage\":true}}";
    expectExactUtf8Bytes(validated.request.body, expectedValidatedBody);
    expect(expectedValidatedBody.includes("schemaFingerprint")).toBe(false);
    expect(validated.state.structuredOutputSchemaFingerprint).toBe(COMPILED_SCHEMA.schemaFingerprint);
    expectProviderError(() => {
      adapter.prepare(baseRequest({
        structuredOutput: {
          kind: "native_required",
          outputContract: { kind: "contract", id: "contract:output", revision: 1 },
          compiledSchema: COMPILED_SCHEMA,
        },
      }));
    }, "PROVIDER_CAPABILITY_INVALID");
  });

  it("COMPAT-CASE-009/010/011/012 rejects unsupported options and resources before request creation", () => {
    expectProviderError(() => adapter.prepare(baseRequest({ options: { maxOutputTokens: 64, seed: 1 } })), "PROVIDER_CAPABILITY_INVALID");
    expectProviderError(() => adapter.prepare(baseRequest({ options: { maxOutputTokens: 64, parallelToolCalls: true } })), "PROVIDER_CAPABILITY_INVALID");
    expectProviderError(() => adapter.prepare(baseRequest({ options: { maxOutputTokens: 64, reasoningEffort: "low" } })), "PROVIDER_CAPABILITY_INVALID");
    expectProviderError(() => adapter.prepare(baseRequest({
      messages: [{
        role: "user",
        parts: [{
          kind: "resource",
          ref: { kind: "result-resource", id: "result-resource:one", revision: 1 },
          mediaType: "image/png",
        }],
      }],
    })), "PROVIDER_INVALID");
  });

  it("COMPAT-CASE-014/016/023 parses the accepted DeepSeek-shaped fixture through the shared core", () => {
    const prepared = adapter.prepare(baseRequest());
    const result = runFrames(adapter, prepared.state, loadRawFrames());
    expect(result.events).toEqual([
      { kind: "started" },
      { kind: "reasoning_metadata", summary: "think" },
      { kind: "text_delta", text: "hi" },
      { kind: "usage", inputTokens: 3, outputTokens: 1, provenance: "reported" },
      { kind: "finished", finishReason: "stop" },
    ]);
    expect(terminalCount(result.events)).toBe(1);
    expect(adapter.finalize(result.state)).toMatchObject({
      terminal: "finished",
      finishReason: "stop",
      usage: { inputTokens: 3, outputTokens: 1, provenance: "reported" },
    });
  });

  it("COMPAT-CASE-015 preserves LF/CRLF byte-split event, state and result parity", () => {
    const lf = runFrames(adapter, adapter.prepare(baseRequest()).state, splitRawBodiesEveryByte("lf"));
    const crlf = runFrames(adapter, adapter.prepare(baseRequest()).state, splitRawBodiesEveryByte("crlf"));
    expect(crlf.events).toEqual(lf.events);
    expect(adapter.finalize(crlf.state)).toEqual(adapter.finalize(lf.state));
    expect(crlf.state.stateDigest).not.toBe(lf.state.stateDigest);
  });

  it("COMPAT-CASE-016 orders reasoning metadata before same-delta text", () => {
    const prepared = adapter.prepare(baseRequest());
    const result = runFrames(adapter, prepared.state, [
      loadRawFrames()[0]!,
      bodyFrame(1, sseRecord({
        choices: [{ index: 0, delta: { content: "answer", reasoning_content: "plan" }, finish_reason: null }],
      })),
    ]);
    expect(result.events).toEqual([
      { kind: "started" },
      { kind: "reasoning_metadata", summary: "plan" },
      { kind: "text_delta", text: "answer" },
    ]);
  });

  it("COMPAT-CASE-017 retains completion_tokens when reasoning token details are present", () => {
    const prepared = adapter.prepare(baseRequest());
    const result = runFrames(adapter, prepared.state, [
      loadRawFrames()[0]!,
      bodyFrame(1, sseRecord({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })),
      bodyFrame(2, sseRecord({
        choices: [],
        usage: {
          prompt_tokens: 3,
          completion_tokens: 1,
          completion_tokens_details: { reasoning_tokens: 2 },
        },
      })),
      bodyFrame(3, doneRecord()),
      Object.freeze({ sequence: 4, kind: "response_end" }),
    ]);
    expect(result.events).toContainEqual({ kind: "usage", inputTokens: 3, outputTokens: 1, provenance: "reported" });
    expect(adapter.finalize(result.state)).toMatchObject({ terminal: "finished", usage: { outputTokens: 1 } });
  });

  it("COMPAT-CASE-018 streams standard Tool deltas through the shared accumulator", () => {
    const prepared = adapter.prepare(baseRequest());
    const result = runFrames(adapter, prepared.state, [
      loadRawFrames()[0]!,
      bodyFrame(1, sseRecord({
        choices: [{
          index: 0,
          delta: {
            tool_calls: [{
              index: 0,
              id: "call_1",
              type: "function",
              function: { name: "echo", arguments: "{\"x\":" },
            }],
          },
          finish_reason: null,
        }],
      })),
      bodyFrame(2, sseRecord({
        choices: [{
          index: 0,
          delta: { tool_calls: [{ index: 0, function: { arguments: "1}" } }] },
          finish_reason: null,
        }],
      })),
    ]);
    expect(result.events).toEqual([
      { kind: "started" },
      { kind: "tool_call_delta", callId: "call_1", name: "echo", argumentsText: "{\"x\":" },
      { kind: "tool_call_delta", callId: "call_1", argumentsText: "1}" },
    ]);
  });

  it("COMPAT-CASE-019 maps insufficient_system_resource to retry-eligible UNAVAILABLE", () => {
    const prepared = adapter.prepare(baseRequest());
    const result = runFrames(adapter, prepared.state, [
      loadRawFrames()[0]!,
      bodyFrame(1, sseRecord({ choices: [{ index: 0, delta: {}, finish_reason: "insufficient_system_resource" }] })),
    ]);
    expect(failureFrom(result.events)).toEqual({ code: "UNAVAILABLE", retryEligible: true, dispatchKnown: true });
    expect(result.events.some((event) => event.kind === "finished")).toBe(false);
    expect(terminalCount(result.events)).toBe(1);
  });

  it("COMPAT-CASE-020/021 fail closed on response identity and choice drift", () => {
    const idDrift = runFrames(adapter, adapter.prepare(baseRequest()).state, [
      loadRawFrames()[0]!,
      bodyFrame(1, sseRecord({ id: "chat_1", choices: [{ index: 0, delta: {}, finish_reason: null }] })),
      bodyFrame(2, sseRecord({ id: "chat_2", choices: [{ index: 0, delta: {}, finish_reason: null }] })),
    ]);
    expect(failureFrom(idDrift.events)?.code).toBe("PROTOCOL");
    const choiceDrift = runFrames(adapter, adapter.prepare(baseRequest()).state, [
      loadRawFrames()[0]!,
      bodyFrame(1, sseRecord({ choices: [{ index: 1, delta: {}, finish_reason: null }] })),
    ]);
    expect(failureFrom(choiceDrift.events)?.code).toBe("PROTOCOL");
  });

  it("COMPAT-CASE-022 rejects tampered digest-covered state", () => {
    const prepared = adapter.prepare(baseRequest());
    const started = adapter.consume(loadRawFrames()[0]!, prepared.state);
    const tampered = {
      ...started.state,
      pendingBytes: new Uint8Array([0x61]),
    } as typeof started.state;
    const result = adapter.consume(bodyFrame(1, sseRecord({ choices: [{ index: 0, delta: {}, finish_reason: null }] })), tampered);
    expect(failureFrom(result.events)?.code).toBe("PROTOCOL");
    expect(terminalCount(result.events)).toBe(1);
  });

  it("COMPAT-CASE-024/025 rejects early end and body after DONE", () => {
    const early = runFrames(adapter, adapter.prepare(baseRequest()).state, [
      loadRawFrames()[0]!,
      Object.freeze({ sequence: 1, kind: "response_end" }),
    ]);
    expect(failureFrom(early.events)?.code).toBe("PROTOCOL");
    const afterDone = runFrames(adapter, adapter.prepare(baseRequest()).state, [
      loadRawFrames()[0]!,
      bodyFrame(1, sseRecord({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })),
      bodyFrame(2, doneRecord()),
      bodyFrame(3, sseRecord({ choices: [{ index: 0, delta: {}, finish_reason: null }] })),
    ]);
    expect(failureFrom(afterDone.events)?.code).toBe("PROTOCOL");
    expect(afterDone.events.some((event) => event.kind === "finished")).toBe(false);
  });

  it("COMPAT-CASE-026/027 redacts HTTP and content-filter raw markers", () => {
    const marker = "SECRET_COMPAT_MARKER_8a1e";
    const http = adapter.consume(Object.freeze({
      sequence: 0,
      kind: "response_start",
      status: 429,
      publicHeaders: Object.freeze([
        Object.freeze({ name: "retry-after", value: "3" }),
        Object.freeze({ name: "x-error-detail", value: marker }),
      ]),
    }), adapter.prepare(baseRequest()).state);
    expect(failureFrom(http.events)).toEqual({
      code: "RATE_LIMIT",
      retryEligible: true,
      dispatchKnown: true,
      status: 429,
      retryAfterMs: 3000,
    });
    redactScan({ events: http.events, result: adapter.finalize(http.state) }, [marker]);
    const contentFilter = runFrames(adapter, adapter.prepare(baseRequest()).state, [
      loadRawFrames()[0]!,
      bodyFrame(1, sseRecord({
        choices: [{ index: 0, delta: { refusal: marker }, finish_reason: null }],
      })),
    ]);
    expect(failureFrom(contentFilter.events)).toEqual({
      code: "CONTENT_FILTER",
      retryEligible: false,
      dispatchKnown: true,
    });
    redactScan({ events: contentFilter.events, result: adapter.finalize(contentFilter.state) }, [marker]);
  });

  it("COMPAT-CASE-028 is brand-agnostic and cancellation remains the sole terminal", () => {
    const source = readFileSync(ADAPTER_SOURCE_URL, "utf8");
    expect(source.includes("brandHint")).toBe(false);
    const prepared = adapter.prepare(baseRequest());
    const started = adapter.consume(loadRawFrames()[0]!, prepared.state);
    const cancelled = adapter.cancel("caller", started.state);
    expect(cancelled.events).toEqual([{ kind: "cancelled", reason: "caller" }]);
    const late = adapter.consume(bodyFrame(1, doneRecord()), cancelled.state);
    expect(late.events).toEqual([]);
    expect(adapter.finalize(cancelled.state)).toMatchObject({ terminal: "cancelled", reason: "caller" });
    expect(terminalCount(cancelled.events)).toBe(1);
  });
});

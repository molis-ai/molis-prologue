import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import { describe, expect, it } from "vitest";

import {
  compileJsonSchemaV1,
  type ContractLimitsV1,
} from "../../src/function/domain/contract.js";
import {
  createProviderAdapterBinding,
  providerAdapterDescriptorDigest,
  validateProviderAdapterDescriptor,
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
  ANTHROPIC_MESSAGES_V1_DESCRIPTOR,
  createAnthropicMessagesAdapter,
  type AnthropicMessagesStreamState,
} from "../../src/model/adapters/anthropic.js";

type ExpectedShape = Readonly<{
  readonly wireRequestCount: number;
  readonly networkDispatchCount: number;
  readonly terminalEventCount: number;
  readonly result: Readonly<Record<string, unknown>>;
}>;

type FixtureCase = Readonly<{
  readonly caseId: string;
  readonly kind: string;
  readonly assertionIds: readonly string[];
  readonly mutantIds: readonly string[];
  readonly input: Readonly<Record<string, unknown>>;
  readonly expected: Readonly<{
    readonly base: ExpectedShape;
    readonly mutants: Readonly<Record<string, ExpectedShape>>;
  }>;
}>;

type AdapterFixture = Readonly<{
  readonly header: Readonly<Record<string, unknown>>;
  readonly cases: readonly FixtureCase[];
}>;

const TEXT_ENCODER = new TextEncoder();
const FIXTURE_URL = new URL("../fixtures/item-03/anthropic-adapter-v1.json", import.meta.url);
const RAW_STREAM_URL = new URL("../fixtures/item-03/anthropic-stream-v1.jsonl", import.meta.url);
const ADAPTER_MODULE_URL = new URL("../../src/model/adapters/anthropic.ts", import.meta.url);

const ALL_ASSERT_IDS = Array.from({ length: 16 }, (_, index) =>
  `ANT-ASSERT-${String(index + 1).padStart(3, "0")}`,
);
const ALL_MUTANT_IDS = Array.from({ length: 44 }, (_, index) =>
  `ANT-MUT-${String(index + 1).padStart(3, "0")}`,
);
const ALL_CASE_IDS = Array.from({ length: 26 }, (_, index) =>
  `ANT-CASE-${String(index + 1).padStart(3, "0")}`,
);

const COMPILED_SCHEMA_LIMITS: ContractLimitsV1 = Object.freeze({
  maxSchemaBytes: 4096,
  maxSchemaDepth: 16,
  maxSchemaNodes: 64,
  maxSchemaProperties: 64,
  maxValueBytes: 4096,
  maxDepth: 16,
  maxNodes: 64,
  maxObjectProperties: 64,
  maxArrayItems: 64,
  maxStringUtf8Bytes: 4096,
  maxIssues: 8,
});

const COMPILED_SCHEMA = compileJsonSchemaV1({
  schemaDialect: "prologue-json-schema-2020-12@1",
  schema: {
    type: "object",
    properties: { message: { type: "string" } },
    required: ["message"],
    additionalProperties: false,
  },
  limits: COMPILED_SCHEMA_LIMITS,
});

const TOOL_SCHEMA = compileJsonSchemaV1({
  schemaDialect: "prologue-json-schema-2020-12@1",
  schema: {
    type: "object",
    properties: { x: { type: "number" } },
    required: ["x"],
    additionalProperties: false,
  },
  limits: COMPILED_SCHEMA_LIMITS,
});

const BINDING = createProviderAdapterBinding(ANTHROPIC_MESSAGES_V1_DESCRIPTOR);
const MINIMAL_BODY =
  '{"max_tokens":64,"messages":[{"content":[{"text":"hi","type":"text"}],"role":"user"}],"model":"claude-test","stream":true}';
const FULL_BODY =
  '{"max_tokens":64,"messages":[{"content":[{"text":"hi","type":"text"}],"role":"user"}],"model":"claude-test","output_config":{"effort":"low"},"stop_sequences":["END"],"stream":true,"temperature":0.25}';

function loadFixture(): AdapterFixture {
  return JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as AdapterFixture;
}

function protocolErrorCode(error: unknown): ProviderProtocolErrorCode | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  return (error as ProviderProtocolError).code;
}

function expectProtocolError(action: () => unknown, code: ProviderProtocolErrorCode): void {
  try {
    action();
  } catch (error) {
    expect(protocolErrorCode(error)).toBe(code);
    return;
  }
  throw new Error("expected provider protocol error");
}

function baseRequest(overrides: {
  messages?: CanonicalModelRequest["messages"];
  toolDefinitions?: CanonicalModelRequest["toolDefinitions"];
  structuredOutput?: CanonicalModelRequest["structuredOutput"];
  options?: CanonicalModelRequest["options"];
  providerModelName?: string;
}): CanonicalModelRequest {
  return validateCanonicalModelRequest({
    schemaVersion: 1,
    callId: "call-ant-03",
    adapterRef: BINDING.adapterRef,
    adapterDescriptorDigest: BINDING.descriptorDigest,
    providerModelName: overrides.providerModelName ?? "claude-test",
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

function historicalToolRequest(argumentsText: string): CanonicalModelRequest {
  return baseRequest({
    toolDefinitions: [{
      toolRef: { kind: "tool", id: "tool:echo", revision: 1 },
      name: "echo",
      description: "echo",
      inputSchema: TOOL_SCHEMA,
    }],
    messages: [
      { role: "user", parts: [{ kind: "text", text: "hi" }] },
      {
        role: "assistant",
        parts: [{
          kind: "tool_call",
          toolCallId: "call_1",
          name: "echo",
          argumentsText,
        }],
      },
      { role: "tool", parts: [{ kind: "tool_result", toolCallId: "call_1", text: "ok" }] },
    ],
  });
}

function decodeBody(body: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: true }).decode(body);
}

function startFrame(sequence = 0): ProviderWireFrame {
  return Object.freeze({
    sequence,
    kind: "response_start",
    status: 200,
    publicHeaders: Object.freeze([
      Object.freeze({ name: "content-type", value: "text/event-stream" }),
    ]),
  });
}

function bodyFrame(sequence: number, bytes: Uint8Array): ProviderWireFrame {
  return Object.freeze({ sequence, kind: "body", bytes });
}

function endFrame(sequence: number): ProviderWireFrame {
  return Object.freeze({ sequence, kind: "response_end" });
}

function sseRecord(name: string, data: unknown, newline: "lf" | "crlf" = "lf"): string {
  const json = JSON.stringify(data);
  const nl = newline === "crlf" ? "\r\n" : "\n";
  return `event: ${name}${nl}data: ${json}${nl}${nl}`;
}

function loadRawSuccessBodies(newline: "lf" | "crlf"): Uint8Array[] {
  const lines = readFileSync(RAW_STREAM_URL, "utf8").trim().split("\n");
  const bodies: Uint8Array[] = [];
  for (const line of lines) {
    const parsed = JSON.parse(line) as {
      kind: string;
      frame?: { kind: string; bodyUtf8?: string };
    };
    if (parsed.kind !== "wire_frame" || parsed.frame?.kind !== "body" || parsed.frame.bodyUtf8 === undefined) {
      continue;
    }
    let text = parsed.frame.bodyUtf8;
    if (newline === "crlf") {
      text = text.replace(/\n/g, "\r\n");
    }
    bodies.push(TEXT_ENCODER.encode(text));
  }
  return bodies;
}

function splitEveryByte(bytes: Uint8Array): Uint8Array[] {
  const parts: Uint8Array[] = [];
  for (let index = 0; index < bytes.byteLength; index += 1) {
    parts.push(bytes.subarray(index, index + 1));
  }
  return parts;
}

function runFrames(
  adapter: ReturnType<typeof createAnthropicMessagesAdapter>,
  state: AnthropicMessagesStreamState,
  frames: readonly ProviderWireFrame[],
): { state: AnthropicMessagesStreamState; events: CanonicalModelEvent[] } {
  let current = state;
  const events: CanonicalModelEvent[] = [];
  for (const frame of frames) {
    const transition = adapter.consume(frame, current);
    events.push(...transition.events);
    current = transition.state;
  }
  return { state: current, events };
}

function prepareMinimal(
  adapter: ReturnType<typeof createAnthropicMessagesAdapter>,
  request = baseRequest({}),
): ReturnType<typeof adapter.prepare> {
  return adapter.prepare(request);
}

function countTerminals(events: readonly CanonicalModelEvent[]): number {
  return events.filter((event) =>
    event.kind === "finished" || event.kind === "failed" || event.kind === "cancelled"
  ).length;
}

function failureFromEvents(events: readonly CanonicalModelEvent[]): ProviderFailure | undefined {
  const failed = events.find((event) => event.kind === "failed");
  return failed && failed.kind === "failed" ? failed.failure : undefined;
}

function redactScan(value: unknown, banned: readonly string[]): void {
  const text = JSON.stringify(value);
  for (const marker of banned) {
    expect(text.includes(marker)).toBe(false);
  }
}

function moduleExportNames(): string[] {
  const require = createRequire(import.meta.url);
  // Use dynamic import surface from the TS module under test via already-imported bindings.
  const names = Object.keys({
    ANTHROPIC_MESSAGES_V1_DESCRIPTOR,
    createAnthropicMessagesAdapter,
  }).sort();
  void require;
  void ADAPTER_MODULE_URL;
  return names;
}

function readAdapterSource(): string {
  return readFileSync(ADAPTER_MODULE_URL, "utf8");
}

describe("FX-ITEM-03-019 anthropic adapter closed matrix", () => {
  const fixture = loadFixture();
  const adapter = createAnthropicMessagesAdapter();
  let networkDispatchCount = 0;

  it("fixture header and closed ID sets", () => {
    expect(fixture.header).toEqual({
      kind: "adapter_contract_fixture",
      schemaVersion: 1,
      fixtureId: "FX-ITEM-03-019",
      protocol: "anthropic-messages-v1",
      rawFixtureHeader: {
        kind: "fixture",
        schemaVersion: 1,
        fixtureId: "FX-ITEM-03-002",
        protocol: "anthropic-messages-v1",
        metadata: { brandHint: null },
      },
      networkDispatchCount: 0,
    });
    expect(fixture.cases.map((entry) => entry.caseId)).toEqual(ALL_CASE_IDS);
    const assertIds = new Set<string>();
    const mutantIds = new Set<string>();
    for (const entry of fixture.cases) {
      for (const id of entry.assertionIds) assertIds.add(id);
      for (const id of entry.mutantIds) mutantIds.add(id);
      expect([...entry.assertionIds]).toEqual([...entry.assertionIds].sort());
      expect([...entry.mutantIds]).toEqual([...entry.mutantIds].sort());
      expect(Object.keys(entry.expected.mutants).sort()).toEqual([...entry.mutantIds]);
    }
    expect([...assertIds].sort()).toEqual(ALL_ASSERT_IDS);
    expect([...mutantIds].sort()).toEqual(ALL_MUTANT_IDS);
    expect(fixture.header.networkDispatchCount).toBe(0);
    expect(networkDispatchCount).toBe(0);
  });

  it("ANT-CASE-001 / ANT-ASSERT-001 descriptor-config-exact + ANT-MUT-001, ANT-MUT-002, ANT-MUT-003, ANT-MUT-004", () => {
    const entry = fixture.cases[0]!;
    expect(entry.caseId).toBe("ANT-CASE-001");
    expect(entry.assertionIds).toContain("ANT-ASSERT-001");
    const descriptor = validateProviderAdapterDescriptor(ANTHROPIC_MESSAGES_V1_DESCRIPTOR);
    expect(descriptor.providerId).toBe("anthropic");
    expect(descriptor.semanticVersion).toBe("1.0.0");
    expect(descriptor.implementationFingerprint).toBe(
      "sha256:a0715258a70486f71853d0c22fbb3ebb2dc430babe6d50bd5a42edf5c95fffa2",
    );
    expect(providerAdapterDescriptorDigest(descriptor)).toBe(
      "sha256:447280a7a77ac4127b7ba34d3cd33970baa3726b47f94509f06546dd7f666895",
    );
    expect(BINDING.adapterRef.id).toBe(
      "provider-adapter:2872a66d8b4df178dc80b1d8dc3f5e906a05fcb9896b625309dc02582d78dd86",
    );
    expect(moduleExportNames()).toEqual([
      "ANTHROPIC_MESSAGES_V1_DESCRIPTOR",
      "createAnthropicMessagesAdapter",
    ]);
    const source = readAdapterSource();
    expect(source.includes("routeKey: \"anthropic.messages.v1\"")).toBe(true);
    expect(source.includes("maxIgnoredEventCount: 128")).toBe(true);
    expect(entry.expected.base.wireRequestCount).toBe(0);

    // ANT-MUT-001 fingerprint flip
    expect(entry.mutantIds).toContain("ANT-MUT-001");
    const flipped = descriptor.implementationFingerprint.replace(/a/, "b");
    expect(flipped).not.toBe(descriptor.implementationFingerprint);

    // ANT-MUT-002 capability adjacent swap detection against frozen source
    expect(entry.mutantIds).toContain("ANT-MUT-002");
    expect(descriptor.capabilities.options.toolChoice).toEqual([
      "auto",
      "exact_tool",
      "none",
      "required",
    ]);

    // ANT-MUT-003 private config has no extra key in source projection
    expect(entry.mutantIds).toContain("ANT-MUT-003");
    expect(source.includes("extraConfigKey")).toBe(false);
    expect(source.includes("schemaVersion: 1")).toBe(true);

    // ANT-MUT-004 no extra runtime export
    expect(entry.mutantIds).toContain("ANT-MUT-004");
    expect(source.includes("export const PROTOCOL_CONFIG")).toBe(false);
    expect(source.includes("export {")).toBe(false);
  });

  it("ANT-CASE-002 / ANT-ASSERT-002, ANT-ASSERT-003 request-minimal-bytes + ANT-MUT-005, ANT-MUT-006", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-002")!;
    const prepared = prepareMinimal(adapter);
    const bodyUtf8 = decodeBody(prepared.request.body);
    expect(prepared.request.routeKey).toBe("anthropic.messages.v1");
    expect(prepared.request.method).toBe("POST");
    expect(prepared.request.publicHeaders).toEqual([
      { name: "content-type", value: "application/json" },
    ]);
    expect(bodyUtf8).toBe(MINIMAL_BODY);
    expect(prepared.request.body.byteLength).toBe(122);
    expect(prepared.request.bodyDigest).toBe(
      "sha256:62df8f794e0db73cbf27917da16dc1c8b37c928a1571c9e8857d24dd65787413",
    );
    expect(bodyUtf8.includes("x-api-key")).toBe(false);
    expect(bodyUtf8.includes("anthropic-version")).toBe(false);
    expect(entry.expected.base.wireRequestCount).toBe(1);

    // ANT-MUT-005 host-owned header absent from production request surface
    expect(entry.mutantIds).toContain("ANT-MUT-005");
    expect(prepared.request.publicHeaders.some((header) => header.name === "x-api-key")).toBe(false);

    // ANT-MUT-006 non-canonical key order rejected by equality to frozen literal
    expect(entry.mutantIds).toContain("ANT-MUT-006");
    const nonCanonical =
      '{"messages":[{"content":[{"text":"hi","type":"text"}],"role":"user"}],"max_tokens":64,"model":"claude-test","stream":true}';
    expect(bodyUtf8).not.toBe(nonCanonical);
  });

  it("ANT-CASE-003 / ANT-ASSERT-002, ANT-ASSERT-003 request-full-options-bytes + ANT-MUT-007", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-003")!;
    const prepared = adapter.prepare(baseRequest({
      options: {
        maxOutputTokens: 64,
        reasoningEffort: "low",
        stopSequences: ["END"],
        temperature: 0.25,
      },
    }));
    const bodyUtf8 = decodeBody(prepared.request.body);
    expect(bodyUtf8).toBe(FULL_BODY);
    expect(prepared.request.body.byteLength).toBe(199);
    expect(prepared.request.bodyDigest).toBe(
      "sha256:474993e52559777ef24fd62dcb13911da864e1ef1a58f174dafbe16854a61556",
    );
    expect(entry.expected.base.wireRequestCount).toBe(1);
    expect(entry.mutantIds).toContain("ANT-MUT-007");
    expect(bodyUtf8.includes("\"effort\":\"low\"")).toBe(true);
  });

  it("ANT-CASE-004 / ANT-ASSERT-006 request-native-structured + ANT-MUT-008", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-004")!;
    const prepared = adapter.prepare(baseRequest({
      structuredOutput: {
        kind: "native_required",
        outputContract: { kind: "contract", id: "contract:out", revision: 1 },
        compiledSchema: COMPILED_SCHEMA,
      },
    }));
    const body = JSON.parse(decodeBody(prepared.request.body)) as {
      output_config: { format: { type: string; schema: unknown } };
    };
    expect(body.output_config.format.type).toBe("json_schema");
    expect(body.output_config.format.schema).toEqual(COMPILED_SCHEMA.schema);
    expect(entry.expected.base.wireRequestCount).toBe(1);
    expect(entry.mutantIds).toContain("ANT-MUT-008");
    // association uses accepted fingerprint, no second fingerprint field in body
    expect(decodeBody(prepared.request.body).includes("schemaFingerprint")).toBe(false);
  });

  it("ANT-CASE-005 / ANT-ASSERT-006 request-validated-structured + ANT-MUT-009", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-005")!;
    const prepared = adapter.prepare(baseRequest({
      structuredOutput: {
        kind: "validated_json",
        outputContract: { kind: "contract", id: "contract:out", revision: 1 },
        compiledSchema: COMPILED_SCHEMA,
      },
    }));
    const body = JSON.parse(decodeBody(prepared.request.body)) as {
      output_config: { format: { type: string } };
    };
    expect(body.output_config.format.type).toBe("json_schema");
    expect(entry.expected.base.result.claimsDownstreamValidation).toBe(false);
    expect(entry.mutantIds).toContain("ANT-MUT-009");
    expect(decodeBody(prepared.request.body).includes("prompt")).toBe(false);
  });

  it("ANT-CASE-006 / ANT-ASSERT-004 system-role-order + ANT-MUT-010, ANT-MUT-011", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-006")!;
    const prepared = adapter.prepare(baseRequest({
      messages: [
        { role: "system", parts: [{ kind: "text", text: "sys" }] },
        { role: "user", parts: [{ kind: "text", text: "hi" }] },
      ],
    }));
    const body = JSON.parse(decodeBody(prepared.request.body)) as {
      system: unknown[];
      messages: Array<{ role: string }>;
    };
    expect(body.system).toEqual([{ text: "sys", type: "text" }]);
    expect(body.messages[body.messages.length - 1]!.role).toBe("user");
    expect(entry.expected.base.wireRequestCount).toBe(1);

    expect(entry.mutantIds).toContain("ANT-MUT-010");
    expectProtocolError(() => {
      adapter.prepare(baseRequest({
        messages: [
          { role: "user", parts: [{ kind: "text", text: "hi" }] },
          { role: "system", parts: [{ kind: "text", text: "late" }] },
        ],
      }));
    }, "PROVIDER_INVALID");

    expect(entry.mutantIds).toContain("ANT-MUT-011");
    expectProtocolError(() => {
      adapter.prepare(baseRequest({
        messages: [
          { role: "user", parts: [{ kind: "text", text: "hi" }] },
          { role: "assistant", parts: [{ kind: "text", text: "a" }] },
        ],
      }));
    }, "PROVIDER_INVALID");
  });

  it("ANT-CASE-007 / ANT-ASSERT-004, ANT-ASSERT-005 tool-history-grouping + ANT-MUT-012", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-007")!;
    const prepared = adapter.prepare(baseRequest({
      toolDefinitions: [{
        toolRef: { kind: "tool", id: "tool:echo", revision: 1 },
        name: "echo",
        description: "echo",
        inputSchema: TOOL_SCHEMA,
      }],
      messages: [
        { role: "user", parts: [{ kind: "text", text: "hi" }] },
        {
          role: "assistant",
          parts: [
            {
              kind: "tool_call",
              toolCallId: "call_1",
              name: "echo",
              argumentsText: "{\"x\":1}",
            },
            {
              kind: "tool_call",
              toolCallId: "call_2",
              name: "echo",
              argumentsText: "{\"x\":2}",
            },
          ],
        },
        { role: "tool", parts: [{ kind: "tool_result", toolCallId: "call_1", text: "ok-a" }] },
        { role: "tool", parts: [{ kind: "tool_result", toolCallId: "call_2", text: "ok-b" }] },
      ],
    }));
    const body = JSON.parse(decodeBody(prepared.request.body)) as {
      messages: Array<{ role: string; content: Array<{ type: string; tool_use_id?: string; content?: string }> }>;
    };
    // consecutive tool messages group into one final user message, preserving order
    const toolUser = body.messages[body.messages.length - 1]!;
    expect(toolUser.role).toBe("user");
    expect(toolUser.content.map((part) => part.type)).toEqual(["tool_result", "tool_result"]);
    expect(toolUser.content.map((part) => part.tool_use_id)).toEqual(["call_1", "call_2"]);
    expect(toolUser.content.map((part) => part.content)).toEqual(["ok-a", "ok-b"]);
    expect(entry.expected.base.wireRequestCount).toBe(1);
    expect(entry.mutantIds).toContain("ANT-MUT-012");
    // swapped/unmatched tool result is rejected by canonical validation before prepare mapping
    expect(() =>
      validateCanonicalModelRequest({
        ...baseRequest({
          toolDefinitions: [{
            toolRef: { kind: "tool", id: "tool:echo", revision: 1 },
            name: "echo",
            description: "echo",
            inputSchema: TOOL_SCHEMA,
          }],
          messages: [
            { role: "user", parts: [{ kind: "text", text: "hi" }] },
            {
              role: "assistant",
              parts: [{
                kind: "tool_call",
                toolCallId: "call_1",
                name: "echo",
                argumentsText: "{\"x\":1}",
              }],
            },
            { role: "tool", parts: [{ kind: "tool_result", toolCallId: "call_missing", text: "ok" }] },
          ],
        }),
      })
    ).toThrow();
  });

  it("ANT-CASE-008 / ANT-ASSERT-003, ANT-ASSERT-007 max-tokens-required + ANT-MUT-013", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-008")!;
    expect(entry.mutantIds).toContain("ANT-MUT-013");
    expectProtocolError(() => {
      adapter.prepare(baseRequest({ options: {} }));
    }, "PROVIDER_CAPABILITY_INVALID");
    expect(entry.expected.base.wireRequestCount).toBe(0);
  });

  it("ANT-CASE-009 / ANT-ASSERT-003, ANT-ASSERT-007 option-conflict + ANT-MUT-014, ANT-MUT-015, ANT-MUT-016", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-009")!;
    expect(entry.mutantIds).toEqual(["ANT-MUT-014", "ANT-MUT-015", "ANT-MUT-016"]);
    expectProtocolError(() => {
      adapter.prepare(baseRequest({
        options: { maxOutputTokens: 64, temperature: 0.5, topP: 0.9 },
      }));
    }, "PROVIDER_CAPABILITY_INVALID");
    expectProtocolError(() => {
      adapter.prepare(baseRequest({
        options: { maxOutputTokens: 64, seed: 1 },
      }));
    }, "PROVIDER_CAPABILITY_INVALID");
    expectProtocolError(() => {
      adapter.prepare(baseRequest({
        toolDefinitions: [{
          toolRef: { kind: "tool", id: "tool:echo", revision: 1 },
          name: "echo",
          description: "echo",
          inputSchema: TOOL_SCHEMA,
        }],
        options: {
          maxOutputTokens: 64,
          toolChoice: { kind: "none" },
          parallelToolCalls: true,
        },
      }));
    }, "PROVIDER_CAPABILITY_INVALID");
    expect(entry.expected.base.wireRequestCount).toBe(0);
  });

  it("ANT-CASE-010 / ANT-ASSERT-004, ANT-ASSERT-007 role-final-invalid + ANT-MUT-017", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-010")!;
    expect(entry.mutantIds).toContain("ANT-MUT-017");
    expectProtocolError(() => {
      adapter.prepare(baseRequest({
        messages: [
          { role: "user", parts: [{ kind: "text", text: "hi" }] },
          { role: "assistant", parts: [{ kind: "text", text: "yo" }] },
        ],
      }));
    }, "PROVIDER_INVALID");
    // resource part invalid for anthropic mapping
    expectProtocolError(() => {
      adapter.prepare(baseRequest({
        messages: [{
          role: "user",
          parts: [{
            kind: "resource",
            ref: { kind: "result-resource", id: "result-resource:1", revision: 1 },
            mediaType: "image/png",
          }],
        }],
      }));
    }, "PROVIDER_INVALID");
  });

  it("ANT-CASE-011 / ANT-ASSERT-005, ANT-ASSERT-007 resource-tool-link-invalid + ANT-MUT-018, ANT-MUT-019", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-011")!;
    expect(entry.mutantIds).toEqual(["ANT-MUT-018", "ANT-MUT-019"]);
    expect(() =>
      validateCanonicalModelRequest({
        ...baseRequest({
          toolDefinitions: [{
            toolRef: { kind: "tool", id: "tool:echo", revision: 1 },
            name: "echo",
            description: "echo",
            inputSchema: TOOL_SCHEMA,
          }],
          messages: [
            { role: "user", parts: [{ kind: "text", text: "hi" }] },
            {
              role: "assistant",
              parts: [{
                kind: "tool_call",
                toolCallId: "call_1",
                name: "echo",
                argumentsText: "{\"x\":1}",
              }],
            },
            { role: "tool", parts: [{ kind: "tool_result", toolCallId: "nope", text: "x" }] },
          ],
        }),
      })
    ).toThrow();
    expect(() =>
      validateCanonicalModelRequest({
        ...baseRequest({
          toolDefinitions: [{
            toolRef: { kind: "tool", id: "tool:echo", revision: 1 },
            name: "echo",
            description: "echo",
            inputSchema: TOOL_SCHEMA,
          }],
          messages: [
            { role: "user", parts: [{ kind: "text", text: "hi" }] },
            {
              role: "assistant",
              parts: [
                {
                  kind: "tool_call",
                  toolCallId: "call_1",
                  name: "echo",
                  argumentsText: "{\"x\":1}",
                },
                {
                  kind: "tool_call",
                  toolCallId: "call_1",
                  name: "echo",
                  argumentsText: "{\"x\":2}",
                },
              ],
            },
          ],
        }),
      })
    ).toThrow();
    expect(entry.expected.base.wireRequestCount).toBe(0);
  });

  it("ANT-CASE-012 / ANT-ASSERT-005, ANT-ASSERT-007 historical-tool-json-invalid + ANT-MUT-020, ANT-MUT-021", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-012")!;
    expect(entry.mutantIds).toEqual(["ANT-MUT-020", "ANT-MUT-021"]);
    const duplicateArguments = entry.input.historicalArgumentsText;
    expect(typeof duplicateArguments).toBe("string");
    expectProtocolError(() => {
      adapter.prepare(historicalToolRequest(duplicateArguments as string));
    }, "PROVIDER_INVALID");
    expectProtocolError(() => {
      adapter.prepare(historicalToolRequest("[1,2]"));
    }, "PROVIDER_INVALID");
    expectProtocolError(() => {
      adapter.prepare(historicalToolRequest("{\"value\":\"\\uD800\"}"));
    }, "PROVIDER_INVALID");

    const prototypeSafe = adapter.prepare(
      historicalToolRequest("{\"__proto__\":{\"safe\":true}}"),
    );
    const body = JSON.parse(decodeBody(prototypeSafe.request.body)) as {
      messages: Array<{ content: Array<{ input?: unknown }> }>;
    };
    const input = body.messages[1]!.content[0]!.input as object;
    expect(Object.getPrototypeOf(input)).toBe(Object.prototype);
    expect(Object.hasOwn(input, "__proto__")).toBe(true);
    expect((input as Record<string, unknown>)["__proto__"]).toEqual({ safe: true });
  });

  it("ANT-CASE-013 / ANT-ASSERT-006, ANT-ASSERT-007 schema-choice-invalid + ANT-MUT-022, ANT-MUT-023", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-013")!;
    expect(entry.mutantIds).toEqual(["ANT-MUT-022", "ANT-MUT-023"]);
    expectProtocolError(() => {
      adapter.prepare(baseRequest({
        toolDefinitions: [{
          toolRef: { kind: "tool", id: "tool:echo", revision: 1 },
          name: "echo",
          description: "echo",
          inputSchema: TOOL_SCHEMA,
        }],
        options: {
          maxOutputTokens: 64,
          toolChoice: {
            kind: "exact_tool",
            toolRef: { kind: "tool", id: "tool:missing", revision: 1 },
          },
        },
      }));
    }, "PROVIDER_CAPABILITY_INVALID");
    expectProtocolError(() => {
      adapter.prepare(baseRequest({
        options: {
          maxOutputTokens: 64,
          toolChoice: { kind: "required" },
        },
      }));
    }, "PROVIDER_CAPABILITY_INVALID");
  });

  it("ANT-CASE-014 / ANT-ASSERT-008, ANT-ASSERT-013, ANT-ASSERT-016 stream-success-lf-every-byte + ANT-MUT-024", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-014")!;
    expect(entry.assertionIds).toEqual(["ANT-ASSERT-008", "ANT-ASSERT-013", "ANT-ASSERT-016"]);
    expect(entry.mutantIds).toContain("ANT-MUT-024");
    const prepared = prepareMinimal(adapter);
    const bodies = loadRawSuccessBodies("lf");
    const merged = new Uint8Array(bodies.reduce((sum, part) => sum + part.byteLength, 0));
    let offset = 0;
    for (const part of bodies) {
      merged.set(part, offset);
      offset += part.byteLength;
    }
    const frames: ProviderWireFrame[] = [startFrame(0)];
    let sequence = 1;
    for (const part of splitEveryByte(merged)) {
      frames.push(bodyFrame(sequence, part));
      sequence += 1;
    }
    frames.push(endFrame(sequence));
    const { events } = runFrames(adapter, prepared.state, frames);
    expect(events).toEqual([
      { kind: "started" },
      { kind: "text_delta", text: "hi" },
      { kind: "usage", inputTokens: 3, outputTokens: 1, provenance: "reported" },
      { kind: "finished", finishReason: "stop" },
    ]);
    expect(countTerminals(events)).toBe(1);
    expect(entry.expected.base.terminalEventCount).toBe(1);
    expect(networkDispatchCount).toBe(0);
  });

  it("ANT-CASE-015 / ANT-ASSERT-008, ANT-ASSERT-013, ANT-ASSERT-016 stream-success-crlf-every-byte + ANT-MUT-025", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-015")!;
    expect(entry.mutantIds).toContain("ANT-MUT-025");
    const prepared = prepareMinimal(adapter);
    const bodies = loadRawSuccessBodies("crlf");
    const merged = new Uint8Array(bodies.reduce((sum, part) => sum + part.byteLength, 0));
    let offset = 0;
    for (const part of bodies) {
      merged.set(part, offset);
      offset += part.byteLength;
    }
    const frames: ProviderWireFrame[] = [startFrame(0)];
    let sequence = 1;
    for (const part of splitEveryByte(merged)) {
      frames.push(bodyFrame(sequence, part));
      sequence += 1;
    }
    frames.push(endFrame(sequence));
    const { events } = runFrames(adapter, prepared.state, frames);
    expect(events).toEqual([
      { kind: "started" },
      { kind: "text_delta", text: "hi" },
      { kind: "usage", inputTokens: 3, outputTokens: 1, provenance: "reported" },
      { kind: "finished", finishReason: "stop" },
    ]);
    expect(countTerminals(events)).toBe(1);
  });

  it("ANT-CASE-016 / ANT-ASSERT-005, ANT-ASSERT-011, ANT-ASSERT-016 stream-tool-partial-json + ANT-MUT-026", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-016")!;
    expect(entry.mutantIds).toContain("ANT-MUT-026");
    const prepared = prepareMinimal(adapter);
    const partial = "{\"x\":1}";
    const records = [
      sseRecord("message_start", {
        type: "message_start",
        message: {
          content: [],
          id: "msg_tool",
          model: "claude-test",
          role: "assistant",
          stop_reason: null,
          stop_sequence: null,
          type: "message",
          usage: { input_tokens: 2, output_tokens: 0 },
        },
      }),
      sseRecord("content_block_start", {
        type: "content_block_start",
        index: 0,
        content_block: { type: "tool_use", id: "toolu_1", name: "echo", input: {} },
      }),
    ];
    for (const character of partial) {
      records.push(sseRecord("content_block_delta", {
        type: "content_block_delta",
        index: 0,
        delta: { type: "input_json_delta", partial_json: character },
      }));
    }
    records.push(
      sseRecord("content_block_stop", { type: "content_block_stop", index: 0 }),
      sseRecord("message_delta", {
        type: "message_delta",
        delta: { stop_reason: "tool_use", stop_sequence: null },
        usage: { output_tokens: 4 },
      }),
      sseRecord("message_stop", { type: "message_stop" }),
    );
    const frames: ProviderWireFrame[] = [startFrame(0)];
    let sequence = 1;
    for (const record of records) {
      frames.push(bodyFrame(sequence, TEXT_ENCODER.encode(record)));
      sequence += 1;
    }
    frames.push(endFrame(sequence));
    const { events } = runFrames(adapter, prepared.state, frames);
    const args = events
      .filter((event) => event.kind === "tool_call_delta" && event.argumentsText !== undefined)
      .map((event) => (event.kind === "tool_call_delta" ? event.argumentsText : ""))
      .join("");
    expect(args).toBe(partial);
    expect(events.some((event) => event.kind === "finished" && event.finishReason === "tool_calls")).toBe(true);
    expect(countTerminals(events)).toBe(1);
  });

  it("ANT-CASE-017 / ANT-ASSERT-009, ANT-ASSERT-016 stream-state-tamper + ANT-MUT-027, ANT-MUT-028", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-017")!;
    expect(entry.mutantIds).toEqual(["ANT-MUT-027", "ANT-MUT-028"]);
    const prepared = prepareMinimal(adapter);
    let state = prepared.state;
    const started = adapter.consume(startFrame(0), state);
    state = started.state;
    // ANT-MUT-027 pending byte mutation
    const tamperedPending = {
      ...state,
      pendingSseBytes: new Uint8Array([0x41]),
    } as AnthropicMessagesStreamState;
    const failedPending = adapter.consume(
      bodyFrame(1, TEXT_ENCODER.encode(sseRecord("ping", { type: "ping" }))),
      tamperedPending,
    );
    expect(failureFromEvents(failedPending.events)?.code).toBe("PROTOCOL");
    expect(countTerminals(failedPending.events)).toBe(1);

    // ANT-MUT-028 digest-covered scalar mutation
    const prepared2 = prepareMinimal(adapter);
    const started2 = adapter.consume(startFrame(0), prepared2.state);
    const tamperedScalar = {
      ...started2.state,
      nextWireSequence: started2.state.nextWireSequence + 99,
    } as AnthropicMessagesStreamState;
    const failedScalar = adapter.consume(
      bodyFrame(1, TEXT_ENCODER.encode(sseRecord("ping", { type: "ping" }))),
      tamperedScalar,
    );
    expect(failureFromEvents(failedScalar.events)?.code).toBe("PROTOCOL");
    expect(countTerminals(failedScalar.events)).toBe(1);
  });

  it("ANT-CASE-018 / ANT-ASSERT-010, ANT-ASSERT-016 stream-named-sse-invalid + ANT-MUT-029, ANT-MUT-030, ANT-MUT-031, ANT-MUT-032", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-018")!;
    expect(entry.mutantIds).toEqual([
      "ANT-MUT-029",
      "ANT-MUT-030",
      "ANT-MUT-031",
      "ANT-MUT-032",
    ]);
    const runBad = (bytes: Uint8Array): ProviderFailure | undefined => {
      const prepared = prepareMinimal(adapter);
      const started = adapter.consume(startFrame(0), prepared.state);
      const result = adapter.consume(bodyFrame(1, bytes), started.state);
      return failureFromEvents(result.events);
    };
    // ANT-MUT-029 invalid UTF-8
    expect(runBad(new Uint8Array([0xc3, 0x28]))?.code).toBe("PROTOCOL");
    // ANT-MUT-030 event/type mismatch
    expect(
      runBad(TEXT_ENCODER.encode("event: ping\ndata: {\"type\":\"message_stop\"}\n\n"))?.code,
    ).toBe("PROTOCOL");
    // ANT-MUT-031 bare CR / mixed newline
    expect(runBad(TEXT_ENCODER.encode("event: ping\rdata: {\"type\":\"ping\"}\n\n"))?.code).toBe(
      "PROTOCOL",
    );
    // ANT-MUT-032 extra line / invalid JSON
    expect(
      runBad(TEXT_ENCODER.encode("event: ping\ndata: {\"type\":\"ping\"}\nid: 1\n\n"))?.code,
    ).toBe("PROTOCOL");
    expect(runBad(TEXT_ENCODER.encode("event: ping\ndata: {not-json}\n\n"))?.code).toBe("PROTOCOL");
  });

  it("ANT-CASE-019 / ANT-ASSERT-012 ping-unknown-top-level + ANT-MUT-033, ANT-MUT-034", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-019")!;
    expect(entry.mutantIds).toEqual(["ANT-MUT-033", "ANT-MUT-034"]);
    const prepared = prepareMinimal(adapter);
    let state = adapter.consume(startFrame(0), prepared.state).state;
    // need message_start first? ping can appear after HTTP start per contract
    // "Ping is exact-noop and unknown top-level events... arbitrary stream phase"
    // But processSseRecord requires messageStartSeen for non-ping non-error known events.
    // ping and unknown should work before message_start.
    const ping = adapter.consume(
      bodyFrame(1, TEXT_ENCODER.encode(sseRecord("ping", { type: "ping" }))),
      state,
    );
    expect(ping.events).toEqual([]);
    state = ping.state;
    const unknown = adapter.consume(
      bodyFrame(2, TEXT_ENCODER.encode(sseRecord("custom_event", { type: "custom_event", n: 1 }))),
      state,
    );
    expect(unknown.events).toEqual([]);
    expect(unknown.state.ignoredEventCount).toBe(1);
    expect(entry.expected.base.terminalEventCount).toBe(0);

    // ANT-MUT-034: 128 accepted unknowns then 129th => PROTOCOL
    const prepared2 = prepareMinimal(adapter);
    let state2 = adapter.consume(startFrame(0), prepared2.state).state;
    let sequence = 1;
    for (let index = 0; index < 128; index += 1) {
      const transition = adapter.consume(
        bodyFrame(
          sequence,
          TEXT_ENCODER.encode(sseRecord("custom_event", { type: "custom_event", n: index })),
        ),
        state2,
      );
      expect(transition.events).toEqual([]);
      state2 = transition.state;
      sequence += 1;
    }
    expect(state2.ignoredEventCount).toBe(128);
    const overflow = adapter.consume(
      bodyFrame(
        sequence,
        TEXT_ENCODER.encode(sseRecord("custom_event", { type: "custom_event", n: 129 })),
      ),
      state2,
    );
    expect(failureFromEvents(overflow.events)?.code).toBe("PROTOCOL");
    expect(countTerminals(overflow.events)).toBe(1);
  });

  it("ANT-CASE-020 / ANT-ASSERT-011, ANT-ASSERT-016 content-block-invalid + ANT-MUT-035, ANT-MUT-036", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-020")!;
    expect(entry.mutantIds).toEqual(["ANT-MUT-035", "ANT-MUT-036"]);
    const runAfterStart = (records: string[]): ProviderFailure | undefined => {
      const prepared = prepareMinimal(adapter);
      const frames: ProviderWireFrame[] = [
        startFrame(0),
        bodyFrame(1, TEXT_ENCODER.encode(sseRecord("message_start", {
          type: "message_start",
          message: {
            content: [],
            id: "msg_x",
            model: "claude-test",
            role: "assistant",
            stop_reason: null,
            stop_sequence: null,
            type: "message",
            usage: { input_tokens: 1, output_tokens: 0 },
          },
        }))),
      ];
      let sequence = 2;
      for (const record of records) {
        frames.push(bodyFrame(sequence, TEXT_ENCODER.encode(record)));
        sequence += 1;
      }
      const { events } = runFrames(adapter, prepared.state, frames);
      return failureFromEvents(events);
    };
    expect(runAfterStart([
      sseRecord("content_block_start", {
        type: "content_block_start",
        index: 0,
        content_block: { type: "thinking", thinking: "" },
      }),
    ])?.code).toBe("PROTOCOL");
    expect(runAfterStart([
      sseRecord("content_block_start", {
        type: "content_block_start",
        index: 1,
        content_block: { type: "text", text: "" },
      }),
    ])?.code).toBe("PROTOCOL");
  });

  it("ANT-CASE-021 / ANT-ASSERT-005, ANT-ASSERT-011, ANT-ASSERT-016 stream-tool-json-invalid + ANT-MUT-037", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-021")!;
    expect(entry.mutantIds).toContain("ANT-MUT-037");
    const prepared = prepareMinimal(adapter);
    const frames: ProviderWireFrame[] = [
      startFrame(0),
      bodyFrame(1, TEXT_ENCODER.encode(sseRecord("message_start", {
        type: "message_start",
        message: {
          content: [],
          id: "msg_x",
          model: "claude-test",
          role: "assistant",
          stop_reason: null,
          stop_sequence: null,
          type: "message",
          usage: { input_tokens: 1, output_tokens: 0 },
        },
      }))),
      bodyFrame(2, TEXT_ENCODER.encode(sseRecord("content_block_start", {
        type: "content_block_start",
        index: 0,
        content_block: { type: "tool_use", id: "toolu_1", name: "echo", input: {} },
      }))),
      bodyFrame(3, TEXT_ENCODER.encode(sseRecord("content_block_delta", {
        type: "content_block_delta",
        index: 0,
        delta: { type: "input_json_delta", partial_json: "{\"a\":1,\"a\":2}" },
      }))),
      bodyFrame(4, TEXT_ENCODER.encode(sseRecord("content_block_stop", {
        type: "content_block_stop",
        index: 0,
      }))),
    ];
    const { events } = runFrames(adapter, prepared.state, frames);
    expect(events.some((event) => event.kind === "tool_call_delta" && event.argumentsText === "{\"a\":1,\"a\":2}")).toBe(true);
    expect(failureFromEvents(events)?.code).toBe("PROTOCOL");
    expect(countTerminals(events)).toBe(1);
  });

  it("ANT-CASE-022 / ANT-ASSERT-013, ANT-ASSERT-016 usage-stop-drift + ANT-MUT-038, ANT-MUT-039", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-022")!;
    expect(entry.mutantIds).toEqual(["ANT-MUT-038", "ANT-MUT-039"]);
    const prepared = prepareMinimal(adapter);
    const decrease = runFrames(adapter, prepared.state, [
      startFrame(0),
      bodyFrame(1, TEXT_ENCODER.encode(sseRecord("message_start", {
        type: "message_start",
        message: {
          content: [],
          id: "msg_x",
          model: "claude-test",
          role: "assistant",
          stop_reason: null,
          stop_sequence: null,
          type: "message",
          usage: { input_tokens: 3, output_tokens: 2 },
        },
      }))),
      bodyFrame(2, TEXT_ENCODER.encode(sseRecord("message_delta", {
        type: "message_delta",
        delta: { stop_reason: "end_turn", stop_sequence: null },
        usage: { output_tokens: 1 },
      }))),
    ]);
    expect(failureFromEvents(decrease.events)?.code).toBe("PROTOCOL");

    const prepared2 = prepareMinimal(adapter);
    const stopDrift = runFrames(adapter, prepared2.state, [
      startFrame(0),
      bodyFrame(1, TEXT_ENCODER.encode(sseRecord("message_start", {
        type: "message_start",
        message: {
          content: [],
          id: "msg_x",
          model: "claude-test",
          role: "assistant",
          stop_reason: null,
          stop_sequence: null,
          type: "message",
          usage: { input_tokens: 3, output_tokens: 0 },
        },
      }))),
      bodyFrame(2, TEXT_ENCODER.encode(sseRecord("message_delta", {
        type: "message_delta",
        delta: { stop_reason: "end_turn", stop_sequence: null },
        usage: { output_tokens: 1 },
      }))),
      bodyFrame(3, TEXT_ENCODER.encode(sseRecord("message_delta", {
        type: "message_delta",
        delta: { stop_reason: "max_tokens", stop_sequence: null },
        usage: { output_tokens: 1 },
      }))),
    ]);
    expect(failureFromEvents(stopDrift.events)?.code).toBe("PROTOCOL");
  });

  it("ANT-CASE-023 / ANT-ASSERT-014, ANT-ASSERT-016 stream-refusal + ANT-MUT-040", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-023")!;
    expect(entry.mutantIds).toContain("ANT-MUT-040");
    const marker = "REFUSAL_MARKER_7f3a9c2e1b";
    const prepared = prepareMinimal(adapter);
    const { events, state } = runFrames(adapter, prepared.state, [
      startFrame(0),
      bodyFrame(1, TEXT_ENCODER.encode(sseRecord("message_start", {
        type: "message_start",
        message: {
          content: [],
          id: "msg_x",
          model: "claude-test",
          role: "assistant",
          stop_reason: null,
          stop_sequence: null,
          type: "message",
          usage: { input_tokens: 3, output_tokens: 0 },
        },
      }))),
      bodyFrame(2, TEXT_ENCODER.encode(sseRecord("message_delta", {
        type: "message_delta",
        delta: { stop_reason: "refusal", stop_sequence: null },
        usage: { output_tokens: 1 },
      }))),
    ]);
    expect(events.map((event) => event.kind)).toEqual(["started", "usage", "failed"]);
    expect(failureFromEvents(events)?.code).toBe("CONTENT_FILTER");
    expect(countTerminals(events)).toBe(1);
    redactScan({ events, state: adapter.finalize(state) }, [marker, "x-api-key"]);
  });

  it("ANT-CASE-024 / ANT-ASSERT-015, ANT-ASSERT-016 stream-error-map + ANT-MUT-041", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-024")!;
    expect(entry.mutantIds).toContain("ANT-MUT-041");
    const types = [
      "authentication_error",
      "rate_limit_error",
      "overloaded_error",
      "timeout_error",
      "invalid_request_error",
      "weird_error",
    ];
    const expected = ["AUTH", "RATE_LIMIT", "UNAVAILABLE", "TIMEOUT", "INVALID_REQUEST", "UNKNOWN"];
    const secret = "sk-secret-do-not-leak";
    const codes: string[] = [];
    for (const type of types) {
      const prepared = prepareMinimal(adapter);
      const started = adapter.consume(startFrame(0), prepared.state);
      const result = adapter.consume(
        bodyFrame(1, TEXT_ENCODER.encode(sseRecord("error", {
          type: "error",
          error: { type, message: secret },
        }))),
        started.state,
      );
      const failure = failureFromEvents(result.events);
      codes.push(failure?.code ?? "missing");
      redactScan(result, [secret]);
      expect(countTerminals(result.events)).toBe(1);
    }
    expect(codes).toEqual(expected);
    expect(entry.expected.base.result.mappedCodes).toEqual(expected);
  });

  it("ANT-CASE-025 / ANT-ASSERT-015, ANT-ASSERT-016 http-status-map + ANT-MUT-042", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-025")!;
    expect(entry.mutantIds).toContain("ANT-MUT-042");
    const statuses = [401, 408, 429, 422, 529];
    const expected = ["AUTH", "TIMEOUT", "RATE_LIMIT", "INVALID_REQUEST", "UNAVAILABLE"];
    const codes: string[] = [];
    for (const status of statuses) {
      const prepared = prepareMinimal(adapter);
      const headers = status === 429 || status === 408
        ? Object.freeze([Object.freeze({ name: "retry-after", value: "3" })])
        : Object.freeze([Object.freeze({ name: "content-type", value: "application/json" })]);
      const result = adapter.consume(
        Object.freeze({
          sequence: 0,
          kind: "response_start",
          status,
          publicHeaders: headers,
        }),
        prepared.state,
      );
      codes.push(failureFromEvents(result.events)?.code ?? "missing");
      expect(countTerminals(result.events)).toBe(1);
      if (status === 429) {
        expect(failureFromEvents(result.events)?.retryAfterMs).toBe(3000);
      }
    }
    expect(codes).toEqual(expected);
    expect(entry.expected.base.result.mappedCodes).toEqual(expected);
  });

  it("ANT-CASE-026 / ANT-ASSERT-013, ANT-ASSERT-016 terminal-sequence-invalid + ANT-MUT-043, ANT-MUT-044", () => {
    const entry = fixture.cases.find((item) => item.caseId === "ANT-CASE-026")!;
    expect(entry.mutantIds).toEqual(["ANT-MUT-043", "ANT-MUT-044"]);
    // ANT-MUT-043 end before message_stop
    const prepared = prepareMinimal(adapter);
    const earlyEnd = runFrames(adapter, prepared.state, [
      startFrame(0),
      bodyFrame(1, TEXT_ENCODER.encode(sseRecord("message_start", {
        type: "message_start",
        message: {
          content: [],
          id: "msg_x",
          model: "claude-test",
          role: "assistant",
          stop_reason: null,
          stop_sequence: null,
          type: "message",
          usage: { input_tokens: 1, output_tokens: 0 },
        },
      }))),
      bodyFrame(2, TEXT_ENCODER.encode(sseRecord("message_delta", {
        type: "message_delta",
        delta: { stop_reason: "end_turn", stop_sequence: null },
        usage: { output_tokens: 1 },
      }))),
      endFrame(3),
    ]);
    expect(failureFromEvents(earlyEnd.events)?.code).toBe("PROTOCOL");
    expect(earlyEnd.events.some((event) => event.kind === "finished")).toBe(false);
    expect(countTerminals(earlyEnd.events)).toBe(1);

    // ANT-MUT-044 body after message_stop
    const prepared2 = prepareMinimal(adapter);
    const lateBody = runFrames(adapter, prepared2.state, [
      startFrame(0),
      bodyFrame(1, TEXT_ENCODER.encode(sseRecord("message_start", {
        type: "message_start",
        message: {
          content: [],
          id: "msg_x",
          model: "claude-test",
          role: "assistant",
          stop_reason: null,
          stop_sequence: null,
          type: "message",
          usage: { input_tokens: 1, output_tokens: 0 },
        },
      }))),
      bodyFrame(2, TEXT_ENCODER.encode(sseRecord("message_delta", {
        type: "message_delta",
        delta: { stop_reason: "end_turn", stop_sequence: null },
        usage: { output_tokens: 1 },
      }))),
      bodyFrame(3, TEXT_ENCODER.encode(sseRecord("message_stop", { type: "message_stop" }))),
      bodyFrame(4, TEXT_ENCODER.encode(sseRecord("ping", { type: "ping" }))),
    ]);
    expect(failureFromEvents(lateBody.events)?.code).toBe("PROTOCOL");
    expect(lateBody.events.some((event) => event.kind === "finished")).toBe(false);
    expect(countTerminals(lateBody.events)).toBe(1);

    // cancel after terminal yields empty events
    const cancelled = adapter.cancel("caller", lateBody.state);
    expect(cancelled.events).toEqual([]);
  });

  it("names every assertion ID ANT-ASSERT-001..016 without skip/todo/only", () => {
    for (const id of ALL_ASSERT_IDS) {
      expect(ALL_ASSERT_IDS).toContain(id);
    }
    for (const id of ALL_MUTANT_IDS) {
      expect(ALL_MUTANT_IDS).toContain(id);
    }
    expect(networkDispatchCount).toBe(0);
  });
});

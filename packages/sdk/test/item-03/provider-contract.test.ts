import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  compileJsonSchemaV1,
  type ContractLimitsV1,
} from "../../src/function/domain/contract.js";
import { createExecutableAttachmentRegistry } from "../../src/kernel/admin/attachment-registry.js";
import { createAdminError } from "../../src/kernel/admin/errors.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import {
  canonicalProviderAdapterDescriptorBytes,
  createProviderAdapterBinding,
  providerAdapterDescriptorDigest,
  validateProviderAdapterBinding,
  validateProviderAdapterDescriptor,
  type ProviderAdapterDescriptor,
  type ProviderProtocolError,
  type ProviderProtocolErrorCode,
} from "../../src/model/domain/provider.js";
import {
  validateCanonicalModelEvents,
  validateCanonicalModelRequest,
  validateProviderWireFrame,
  validateProviderWireRequest,
  type CanonicalModelEvent,
  type CanonicalModelRequest,
  type CanonicalModelResult,
  type ProviderCancellationReason,
  type ProviderFailure,
  type ProviderWireFrame,
} from "../../src/model/domain/canonical-model.js";
import { createProviderAdapterRegistry } from "../../src/model/application/provider-adapter-registry.js";
import type {
  PreparedProviderCall,
  ProviderAdapter,
  ProviderStreamState,
  ProviderTransition,
} from "../../src/model/ports/provider-adapter.js";

type FixtureCase = Readonly<{
  readonly caseId: string;
  readonly kind: string;
  readonly input: unknown;
  readonly expected: unknown;
}>;

type ContractFixture = Readonly<{
  readonly schemaVersion: number;
  readonly fixtureId: string;
  readonly cases: readonly FixtureCase[];
}>;

type ScriptedState = ProviderStreamState & Readonly<{
  readonly terminalFailure?: ProviderFailure;
  readonly terminalReason?: ProviderCancellationReason;
}>;

type Sha256Digest = ProviderStreamState["stateDigest"];

const FIXTURE_URL = new URL("../fixtures/item-03/provider-contract-v1.json", import.meta.url);
const STREAM_FIXTURE_URLS = [
  new URL("../fixtures/item-03/openai-stream-v1.jsonl", import.meta.url),
  new URL("../fixtures/item-03/anthropic-stream-v1.jsonl", import.meta.url),
  new URL("../fixtures/item-03/openai-compatible-deepseek-v1.jsonl", import.meta.url),
] as const;
const TEXT_ENCODER = new TextEncoder();
const EXPECTED_FIXTURE_CASE_IDS = Object.freeze([
  "descriptor-valid",
  "descriptor-build-metadata-invalid",
  "descriptor-extra-key",
  "capability-order-invalid",
  "binding-roundtrip",
  "binding-drift",
  "attachment-descriptor-projection",
  "attach-replay",
  "attach-object-mismatch",
  "resolve-use-lease",
  "detach-receipt-guard",
  "detach-reattach-aba",
  "restart-missing-reattach",
  "request-schema-owner",
  "request-byte-copy",
  "wire-happy-path",
  "wire-gap",
  "wire-duplicate",
  "wire-overflow",
  "finalize-early",
  "cancel-before-start",
  "cancel-finish-race",
] as const);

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

function readContractFixture(): ContractFixture {
  return JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as ContractFixture;
}

function fixtureCase(fixture: ContractFixture, caseId: string): FixtureCase {
  const result = fixture.cases.find((entry) => entry.caseId === caseId);
  if (!result) throw new Error("fixture case missing");
  return result;
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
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
    expect(error).toMatchObject({
      name: "ProviderProtocolError",
      message: code,
      retry: "never",
    });
    expect(Object.keys(error as object)).toEqual(["code", "retry", "recovery"]);
    expect((error as Error).stack).toBeUndefined();
    return;
  }
  throw new Error("expected provider protocol error");
}

function expectedDigest(fixture: ContractFixture, caseId: string, field: string): string {
  const expected = fixtureCase(fixture, caseId).expected as Readonly<Record<string, unknown>>;
  const value = expected[field];
  if (typeof value !== "string") throw new Error("fixture digest missing");
  return value;
}

function validDescriptor(fixture: ContractFixture): Readonly<ProviderAdapterDescriptor> {
  return validateProviderAdapterDescriptor(fixtureCase(fixture, "descriptor-valid").input);
}

function cloneDescriptor(
  descriptor: ProviderAdapterDescriptor,
  transform?: (copy: {
    implementationFingerprint: string;
    capabilities: { input: string[] };
  }) => void,
): ProviderAdapterDescriptor {
  const copy = cloneJson(descriptor) as ProviderAdapterDescriptor;
  if (transform) {
    transform(copy as unknown as {
      implementationFingerprint: string;
      capabilities: { input: string[] };
    });
  }
  return copy;
}

function stateDigest(input: Readonly<{
  adapterRef: ProviderStreamState["adapterRef"];
  callId: string;
  phase: ProviderStreamState["phase"];
  nextWireSequence: number;
  bufferedBytes: number;
  terminalEventEmitted: boolean;
  terminalFailure?: ProviderFailure | undefined;
  terminalReason?: ProviderCancellationReason | undefined;
}>): Sha256Digest {
  const canonical = JSON.stringify({
    adapterRef: input.adapterRef,
    callId: input.callId,
    phase: input.phase,
    nextWireSequence: input.nextWireSequence,
    bufferedBytes: input.bufferedBytes,
    terminalEventEmitted: input.terminalEventEmitted,
    terminalFailure: input.terminalFailure ?? null,
    terminalReason: input.terminalReason ?? null,
  });
  return sha256Digest(TEXT_ENCODER.encode("prologue-item-03-scripted-state-v1\u0000" + canonical));
}

function createState(input: Readonly<{
  adapterRef: ProviderStreamState["adapterRef"];
  callId: string;
  phase: ProviderStreamState["phase"];
  nextWireSequence: number;
  bufferedBytes: number;
  terminalEventEmitted: boolean;
  terminalFailure?: ProviderFailure;
  terminalReason?: ProviderCancellationReason;
}>): ScriptedState {
  const terminalFailure = input.terminalFailure === undefined
    ? undefined
    : Object.freeze({ ...input.terminalFailure });
  const result: {
    adapterRef: ProviderStreamState["adapterRef"];
    callId: string;
    phase: ProviderStreamState["phase"];
    nextWireSequence: number;
    bufferedBytes: number;
    terminalEventEmitted: boolean;
    stateDigest: Sha256Digest;
    terminalFailure?: ProviderFailure;
    terminalReason?: ProviderCancellationReason;
  } = {
    adapterRef: input.adapterRef,
    callId: input.callId,
    phase: input.phase,
    nextWireSequence: input.nextWireSequence,
    bufferedBytes: input.bufferedBytes,
    terminalEventEmitted: input.terminalEventEmitted,
    stateDigest: stateDigest({ ...input, terminalFailure }),
  };
  if (terminalFailure !== undefined) result.terminalFailure = terminalFailure;
  if (input.terminalReason !== undefined) result.terminalReason = input.terminalReason;
  return Object.freeze(result) as ScriptedState;
}

function protocolFailure(dispatchKnown: boolean): ProviderFailure {
  return Object.freeze({
    code: "PROTOCOL",
    retryEligible: false,
    dispatchKnown,
  });
}

function stateIsUntampered(state: ScriptedState): boolean {
  return state.stateDigest === stateDigest({
    adapterRef: state.adapterRef,
    callId: state.callId,
    phase: state.phase,
    nextWireSequence: state.nextWireSequence,
    bufferedBytes: state.bufferedBytes,
    terminalEventEmitted: state.terminalEventEmitted,
    terminalFailure: state.terminalFailure,
    terminalReason: state.terminalReason,
  });
}

function failedTransition(state: ScriptedState, dispatchKnown: boolean): ProviderTransition<ScriptedState> {
  const failure = protocolFailure(dispatchKnown);
  const failed = createState({
    adapterRef: state.adapterRef,
    callId: state.callId,
    phase: "failed",
    nextWireSequence: state.nextWireSequence,
    bufferedBytes: state.bufferedBytes,
    terminalEventEmitted: true,
    terminalFailure: failure,
  });
  return Object.freeze({
    state: failed,
    events: Object.freeze([Object.freeze({ kind: "failed", failure })]),
  });
}

function resultFingerprint(terminal: string, state: ScriptedState): Sha256Digest {
  return sha256Digest(TEXT_ENCODER.encode("prologue-item-03-scripted-result-v1\u0000" + terminal + "\u0000" + state.stateDigest));
}

function createScriptedAdapter(descriptor: Readonly<ProviderAdapterDescriptor>): ProviderAdapter<ScriptedState> {
  return Object.freeze({
    descriptor,
    prepare(input: CanonicalModelRequest): PreparedProviderCall<ScriptedState> {
      const request = validateCanonicalModelRequest(input);
      const body = TEXT_ENCODER.encode("{}");
      const wireRequest = validateProviderWireRequest({
        routeKey: "scripted.v1",
        method: "POST",
        publicHeaders: [],
        body,
        bodyDigest: sha256Digest(TEXT_ENCODER.encode("prologue-provider-wire-body-v1\u0000{}")),
      });
      const state = createState({
        adapterRef: request.adapterRef,
        callId: request.callId,
        phase: "awaiting_response",
        nextWireSequence: 0,
        bufferedBytes: 0,
        terminalEventEmitted: false,
      });
      return Object.freeze({ request: wireRequest, state });
    },
    consume(frame: ProviderWireFrame, state: ScriptedState): ProviderTransition<ScriptedState> {
      if (!stateIsUntampered(state)) return failedTransition(state, true);
      if (state.phase === "ended" || state.phase === "failed" || state.phase === "cancelled") {
        return Object.freeze({ state, events: Object.freeze([]) });
      }
      let parsed: Readonly<ProviderWireFrame>;
      try {
        parsed = validateProviderWireFrame(frame);
      } catch {
        return failedTransition(state, true);
      }
      if (parsed.sequence !== state.nextWireSequence) return failedTransition(state, true);
      if (state.phase === "awaiting_response") {
        if (parsed.kind !== "response_start") return failedTransition(state, true);
        const next = createState({
          adapterRef: state.adapterRef,
          callId: state.callId,
          phase: "streaming",
          nextWireSequence: 1,
          bufferedBytes: 0,
          terminalEventEmitted: false,
        });
        return Object.freeze({
          state: next,
          events: Object.freeze([Object.freeze({ kind: "started" })]),
        });
      }
      if (parsed.kind === "body") {
        const bufferedBytes = state.bufferedBytes + parsed.bytes.byteLength;
        if (bufferedBytes > 262144) return failedTransition(state, true);
        let text: string;
        try {
          text = new TextDecoder("utf-8", { fatal: true }).decode(parsed.bytes);
        } catch {
          return failedTransition(state, true);
        }
        const next = createState({
          adapterRef: state.adapterRef,
          callId: state.callId,
          phase: "streaming",
          nextWireSequence: state.nextWireSequence + 1,
          bufferedBytes,
          terminalEventEmitted: false,
        });
        return Object.freeze({
          state: next,
          events: Object.freeze([Object.freeze({ kind: "text_delta", text })]),
        });
      }
      if (parsed.kind === "response_end") {
        const next = createState({
          adapterRef: state.adapterRef,
          callId: state.callId,
          phase: "ended",
          nextWireSequence: state.nextWireSequence + 1,
          bufferedBytes: state.bufferedBytes,
          terminalEventEmitted: true,
        });
        return Object.freeze({
          state: next,
          events: Object.freeze([Object.freeze({ kind: "finished", finishReason: "stop" })]),
        });
      }
      return failedTransition(state, true);
    },
    cancel(reason: ProviderCancellationReason, state: ScriptedState): ProviderTransition<ScriptedState> {
      if (!stateIsUntampered(state)) return failedTransition(state, false);
      if (state.phase === "ended" || state.phase === "failed" || state.phase === "cancelled") {
        return Object.freeze({ state, events: Object.freeze([]) });
      }
      const next = createState({
        adapterRef: state.adapterRef,
        callId: state.callId,
        phase: "cancelled",
        nextWireSequence: state.nextWireSequence,
        bufferedBytes: state.bufferedBytes,
        terminalEventEmitted: true,
        terminalReason: reason,
      });
      return Object.freeze({
        state: next,
        events: Object.freeze([Object.freeze({ kind: "cancelled", reason })]),
      });
    },
    finalize(state: ScriptedState): CanonicalModelResult {
      if (!stateIsUntampered(state)) {
        const failure = protocolFailure(true);
        return Object.freeze({
          terminal: "failed",
          failure,
          resultFingerprint: resultFingerprint("failed", state),
        });
      }
      if (state.phase === "ended") {
        return Object.freeze({
          terminal: "finished",
          finishReason: "stop",
          resultFingerprint: resultFingerprint("finished", state),
        });
      }
      if (state.phase === "cancelled") {
        return Object.freeze({
          terminal: "cancelled",
          reason: state.terminalReason ?? "caller",
          resultFingerprint: resultFingerprint("cancelled", state),
        });
      }
      const failure = state.phase === "failed" ? state.terminalFailure ?? protocolFailure(true) : protocolFailure(false);
      return Object.freeze({
        terminal: "failed",
        failure,
        resultFingerprint: resultFingerprint("failed", state),
      });
    },
    classify(_error: unknown): ProviderFailure {
      return Object.freeze({
        code: "UNKNOWN",
        retryEligible: false,
        dispatchKnown: false,
      });
    },
  });
}

function createRequest(descriptor: ProviderAdapterDescriptor): CanonicalModelRequest {
  const binding = createProviderAdapterBinding(descriptor);
  return validateCanonicalModelRequest({
    schemaVersion: 1,
    callId: "call-03",
    adapterRef: binding.adapterRef,
    adapterDescriptorDigest: binding.descriptorDigest,
    providerModelName: "scripted-model-1",
    messages: [{ role: "user", parts: [{ kind: "text", text: "hello" }] }],
    toolDefinitions: [{
      toolRef: { kind: "tool", id: "tool:echo", revision: 1 },
      name: "echo",
      description: "Echo a value.",
      inputSchema: COMPILED_SCHEMA,
    }],
    structuredOutput: { kind: "none" },
    options: {
      maxOutputTokens: 32,
      temperature: 0,
      topP: 1,
      stopSequences: ["END"],
      seed: 1,
      toolChoice: { kind: "auto" },
      parallelToolCalls: true,
      reasoningEffort: "minimal",
    },
    modelCapabilityFingerprint: "sha256:dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd",
    optionResolutionFingerprint: "sha256:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
  });
}

function assertClosedJson(value: unknown): void {
  if (value === null || typeof value === "boolean" || typeof value === "number" || typeof value === "string") return;
  if (Array.isArray(value)) {
    expect(Object.getPrototypeOf(value)).toBe(Array.prototype);
    for (const entry of value) assertClosedJson(entry);
    return;
  }
  expect(typeof value).toBe("object");
  expect(value).not.toBeNull();
  expect(Object.getPrototypeOf(value as object)).toBe(Object.prototype);
  for (const key of Object.keys(value as object)) {
    expect(key).not.toBe("$ref");
    assertClosedJson((value as Readonly<Record<string, unknown>>)[key]);
  }
}

function parseOpenAiDataRecord(record: string): Readonly<Record<string, unknown>> {
  expect(record.startsWith("data: ")).toBe(true);
  expect(record.endsWith("\n\n")).toBe(true);
  return JSON.parse(record.slice(6, -2)) as Readonly<Record<string, unknown>>;
}

function parseNamedSseRecord(record: string): Readonly<{
  eventName: string;
  data: Readonly<Record<string, unknown>>;
}> {
  expect(record.endsWith("\n\n")).toBe(true);
  const recordLines = record.slice(0, -2).split("\n");
  expect(recordLines).toHaveLength(2);
  const eventLine = recordLines[0] ?? "";
  const dataLine = recordLines[1] ?? "";
  expect(eventLine.startsWith("event: ")).toBe(true);
  expect(dataLine.startsWith("data: ")).toBe(true);
  const eventName = eventLine.slice(7);
  const data = JSON.parse(dataLine.slice(6)) as Readonly<Record<string, unknown>>;
  expect(data.type).toBe(eventName);
  return { eventName, data };
}

describe("ITEM-03 provider canonical protocol", () => {
  it("keeps all four fixtures closed, synthetic, ordered, and protocol-shaped", () => {
    const fixture = readContractFixture();
    expect(Object.keys(fixture)).toEqual(["schemaVersion", "fixtureId", "cases"]);
    expect(fixture.schemaVersion).toBe(1);
    expect(fixture.fixtureId).toBe("FX-ITEM-03-017");
    expect(fixture.cases.map((entry) => entry.caseId)).toEqual(EXPECTED_FIXTURE_CASE_IDS);
    for (const entry of fixture.cases) {
      expect(Object.keys(entry)).toEqual(["caseId", "kind", "input", "expected"]);
      expect(entry.caseId).toBe(entry.kind);
      assertClosedJson(entry.input);
      assertClosedJson(entry.expected);
    }

    const expectedProtocols = [
      "openai-chat-completions-v1",
      "anthropic-messages-v1",
      "openai-compatible-chat-completions-v1",
    ];
    for (const [index, url] of STREAM_FIXTURE_URLS.entries()) {
      const source = readFileSync(url, "utf8");
      expect(source).not.toMatch(/api[_-]?key|authorization|cookie|secret/i);
      const lines = source.trim().split("\n").map((line) => JSON.parse(line) as Readonly<Record<string, unknown>>);
      const header = lines[0];
      expect(Object.keys(header ?? {})).toEqual(["kind", "schemaVersion", "fixtureId", "protocol", "metadata"]);
      expect(header?.kind).toBe("fixture");
      expect(header?.schemaVersion).toBe(1);
      expect(header?.protocol).toBe(expectedProtocols[index]);
      expect(Object.keys(header?.metadata as object)).toEqual(["brandHint"]);
      const frameLines = lines.slice(1);
      expect(frameLines.length).toBeGreaterThan(2);
      const sequences: number[] = [];
      const bodyRecords: string[] = [];
      for (const line of frameLines) {
        expect(Object.keys(line)).toEqual(["kind", "frame"]);
        expect(line.kind).toBe("wire_frame");
        const frame = line.frame as Readonly<Record<string, unknown>>;
        sequences.push(frame.sequence as number);
        if (frame.kind === "body") {
          expect(Object.keys(frame)).toEqual(["sequence", "kind", "bodyUtf8"]);
          expect(typeof frame.bodyUtf8).toBe("string");
          if (typeof frame.bodyUtf8 === "string") bodyRecords.push(frame.bodyUtf8);
        }
      }
      expect(sequences).toEqual(Array.from({ length: sequences.length }, (_, item) => item));
      const first = (frameLines[0]?.frame ?? {}) as Readonly<Record<string, unknown>>;
      const last = (frameLines.at(-1)?.frame ?? {}) as Readonly<Record<string, unknown>>;
      expect(first.kind).toBe("response_start");
      expect(last.kind).toBe("response_end");

      if (index === 0) {
        expect(bodyRecords).toHaveLength(4);
        expect(parseOpenAiDataRecord(bodyRecords[0] ?? "")).toEqual({
          choices: [{ delta: { content: "hi" }, finish_reason: null, index: 0 }],
        });

        const finishPayload = parseOpenAiDataRecord(bodyRecords[1] ?? "");
        expect(Object.keys(finishPayload)).toEqual(["choices"]);
        expect(finishPayload).toEqual({
          choices: [{ delta: {}, finish_reason: "stop", index: 0 }],
        });

        const usagePayload = parseOpenAiDataRecord(bodyRecords[2] ?? "");
        expect(Object.keys(usagePayload)).toEqual(["choices", "usage"]);
        expect(usagePayload).toEqual({
          choices: [],
          usage: { completion_tokens: 1, prompt_tokens: 3, total_tokens: 4 },
        });
        expect(bodyRecords[3]).toBe("data: [DONE]\n\n");
      }

      if (index === 1) {
        const records = bodyRecords.map(parseNamedSseRecord);
        expect(records.map((record) => record.eventName)).toEqual([
          "message_start",
          "content_block_start",
          "ping",
          "content_block_delta",
          "content_block_stop",
          "message_delta",
          "message_stop",
        ]);
        expect(records[0]?.data).toEqual({
          message: {
            content: [],
            id: "msg_test",
            model: "claude-test",
            role: "assistant",
            stop_reason: null,
            stop_sequence: null,
            type: "message",
            usage: { input_tokens: 3, output_tokens: 0 },
          },
          type: "message_start",
        });
        expect(records[1]?.data).toEqual({
          content_block: { text: "", type: "text" },
          index: 0,
          type: "content_block_start",
        });
        expect(records[2]?.data).toEqual({ type: "ping" });
        expect(records[3]?.data).toEqual({
          delta: { text: "hi", type: "text_delta" },
          index: 0,
          type: "content_block_delta",
        });
        expect(records[4]?.data).toEqual({ index: 0, type: "content_block_stop" });
        expect(records[5]?.data).toEqual({
          delta: { stop_reason: "end_turn", stop_sequence: null },
          type: "message_delta",
          usage: { output_tokens: 1 },
        });
        expect(records[6]?.data).toEqual({ type: "message_stop" });
      }

      if (index === 2) {
        expect(bodyRecords).toEqual([
          "data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"think\"},\"finish_reason\":null,\"index\":0}]}\n\n",
          "data: {\"choices\":[{\"delta\":{\"content\":\"hi\"},\"finish_reason\":null,\"index\":0}]}\n\n",
          "data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"stop\",\"index\":0}]}\n\n",
          "data: {\"choices\":[],\"usage\":{\"prompt_tokens\":3,\"completion_tokens\":1}}\n\n",
          "data: [DONE]\n\n",
        ]);
        expect(parseOpenAiDataRecord(bodyRecords[0] ?? "")).toEqual({
          choices: [{ delta: { reasoning_content: "think" }, finish_reason: null, index: 0 }],
        });
        expect(parseOpenAiDataRecord(bodyRecords[1] ?? "")).toEqual({
          choices: [{ delta: { content: "hi" }, finish_reason: null, index: 0 }],
        });
        expect(parseOpenAiDataRecord(bodyRecords[2] ?? "")).toEqual({
          choices: [{ delta: {}, finish_reason: "stop", index: 0 }],
        });
        expect(parseOpenAiDataRecord(bodyRecords[3] ?? "")).toEqual({
          choices: [],
          usage: { completion_tokens: 1, prompt_tokens: 3 },
        });
      }
    }
  });

  it("validates descriptor, canonical identity, binding, and closed error redaction", () => {
    const fixture = readContractFixture();
    expect(fixture.cases.map(({ caseId }) => caseId)).toEqual(EXPECTED_FIXTURE_CASE_IDS);
    const descriptor = validDescriptor(fixture);
    expect(providerAdapterDescriptorDigest(descriptor)).toBe(expectedDigest(fixture, "descriptor-valid", "descriptorDigest"));
    expect(new TextDecoder().decode(canonicalProviderAdapterDescriptorBytes(descriptor))).toContain('"providerId":"scripted.provider"');

    const binding = createProviderAdapterBinding(descriptor);
    expect(binding.descriptorDigest).toBe(expectedDigest(fixture, "binding-roundtrip", "descriptorDigest"));
    expect(binding.adapterRef).toEqual((fixtureCase(fixture, "descriptor-valid").expected as Readonly<Record<string, unknown>>).adapterRef);
    expect(validateProviderAdapterBinding(binding)).toEqual(binding);
    expect(Object.isFrozen(binding)).toBe(true);
    expect(Object.isFrozen(binding.descriptor)).toBe(true);

    const extra = cloneJson(descriptor) as Record<string, unknown>;
    extra.extra = true;
    expectProtocolError(() => validateProviderAdapterDescriptor(extra), "PROVIDER_INVALID");

    const wrongOrder = cloneDescriptor(descriptor, (copy) => {
      copy.capabilities.input = ["text", "image"];
    });
    expectProtocolError(() => validateProviderAdapterDescriptor(wrongOrder), "PROVIDER_CAPABILITY_INVALID");
    const badVersion = cloneDescriptor(descriptor) as unknown as { semanticVersion: string };
    badVersion.semanticVersion = "v1.0.0";
    expectProtocolError(() => validateProviderAdapterDescriptor(badVersion), "PROVIDER_INVALID");
    const buildVersion = cloneDescriptor(descriptor) as unknown as { semanticVersion: string };
    buildVersion.semanticVersion = (
      fixtureCase(fixture, "descriptor-build-metadata-invalid").input as Readonly<{
        semanticVersion: string;
      }>
    ).semanticVersion;
    expectProtocolError(() => validateProviderAdapterDescriptor(buildVersion), "PROVIDER_INVALID");
    const badFingerprint = cloneDescriptor(descriptor) as unknown as { implementationFingerprint: string };
    badFingerprint.implementationFingerprint = "sha256:ABC";
    expectProtocolError(() => validateProviderAdapterDescriptor(badFingerprint), "PROVIDER_INVALID");
    const driftInput = fixtureCase(fixture, "binding-drift").input as Readonly<Record<string, unknown>>;
    const drift = { ...binding, descriptorDigest: driftInput.descriptorDigest };
    expectProtocolError(() => validateProviderAdapterBinding(drift), "PROVIDER_INVALID");

    const accessor = cloneJson(descriptor) as Record<string, unknown>;
    Object.defineProperty(accessor, "providerId", { enumerable: true, get: () => "scripted.provider" });
    expectProtocolError(() => validateProviderAdapterDescriptor(accessor), "PROVIDER_INVALID");
    const symbolInput = cloneJson(descriptor) as Record<PropertyKey, unknown>;
    symbolInput[Symbol("extra")] = true;
    expectProtocolError(() => validateProviderAdapterDescriptor(symbolInput), "PROVIDER_INVALID");
  });

  it("projects the single ITEM-06 owner through attach, use lease, guarded detach, ABA, and restart", () => {
    const fixture = readContractFixture();
    const descriptor = validDescriptor(fixture);
    const adapter = createScriptedAdapter(descriptor);
    const attachments = createExecutableAttachmentRegistry<"provider-adapter", ProviderAdapter>({
      runtimeInstanceId: "runtime-03",
    });
    const registry = createProviderAdapterRegistry({ attachments });
    const receipt = registry.attach({ descriptor, adapter });
    expect(receipt.receiptDigest).toBe(expectedDigest(fixture, "attach-replay", "receiptDigest"));
    expect(registry.attach({ descriptor, adapter })).toEqual(receipt);

    const ownerLease = attachments.resolveUseLease({
      descriptor: {
        ref: receipt.ref,
        key: "provider-adapter",
        version: descriptor.semanticVersion,
        fingerprint: descriptor.implementationFingerprint,
      },
    });
    expect(ownerLease.attachmentReceiptDigest).toBe(receipt.receiptDigest);
    expect(Object.is(ownerLease.callback, adapter)).toBe(true);
    expect(ownerLease.descriptor).toEqual(
      fixtureCase(fixture, "attachment-descriptor-projection").expected,
    );

    const lease = registry.resolveUseLease({
      descriptor,
      expectedDescriptorDigest: receipt.descriptorDigest,
    });
    expect(lease.attachmentReceiptDigest).toBe(receipt.receiptDigest);
    expect(lease.attachmentReceiptDigest).toBe(
      expectedDigest(fixture, "resolve-use-lease", "attachmentReceiptDigest"),
    );
    expect(lease.leaseDigest).toBe(expectedDigest(fixture, "resolve-use-lease", "leaseDigest"));
    expect(Object.is(lease.adapter, adapter)).toBe(true);

    expectProtocolError(() => registry.attach({
      descriptor,
      adapter: createScriptedAdapter(descriptor),
    }), "ATTACHMENT_MISMATCH");

    registry.detach({
      descriptor,
      expectedDescriptorDigest: receipt.descriptorDigest,
      expectedAttachmentReceiptDigest: receipt.receiptDigest,
    });
    expect(Object.is(lease.adapter, adapter)).toBe(true);
    expectProtocolError(() => registry.detach({
      descriptor,
      expectedDescriptorDigest: receipt.descriptorDigest,
      expectedAttachmentReceiptDigest: receipt.receiptDigest,
    }), "ATTACHMENT_MISSING");
    expectProtocolError(() => registry.resolveUseLease({
      descriptor,
      expectedDescriptorDigest: receipt.descriptorDigest,
    }), "ATTACHMENT_MISSING");

    const reattached = registry.attach({ descriptor, adapter });
    expect(reattached.receiptDigest).toBe(
      expectedDigest(fixture, "detach-reattach-aba", "receiptDigest"),
    );
    expectProtocolError(() => registry.detach({
      descriptor,
      expectedDescriptorDigest: reattached.descriptorDigest,
      expectedAttachmentReceiptDigest: receipt.receiptDigest,
    }), "ATTACHMENT_MISMATCH");
    expect(Object.is(registry.resolveUseLease({
      descriptor,
      expectedDescriptorDigest: reattached.descriptorDigest,
    }).adapter, adapter)).toBe(true);

    const restartedAttachments = createExecutableAttachmentRegistry<"provider-adapter", ProviderAdapter>({
      runtimeInstanceId: "runtime-03-restarted",
    });
    const restarted = createProviderAdapterRegistry({ attachments: restartedAttachments });
    expectProtocolError(() => restarted.resolveUseLease({
      descriptor,
      expectedDescriptorDigest: reattached.descriptorDigest,
    }), "ATTACHMENT_MISSING");
    const restartedReceipt = restarted.attach({ descriptor, adapter });
    expect(restartedReceipt.receiptDigest).toBe(
      expectedDigest(fixture, "restart-missing-reattach", "receiptDigest"),
    );
    const restartedLease = restarted.resolveUseLease({
      descriptor,
      expectedDescriptorDigest: restartedReceipt.descriptorDigest,
    });
    expect(restartedLease.leaseDigest).toBe(
      expectedDigest(fixture, "restart-missing-reattach", "leaseDigest"),
    );
    expect(Object.is(restartedLease.adapter, adapter)).toBe(true);

    const replacementSensitiveOwner = {
      attach(input: Parameters<typeof attachments.attach>[0]) {
        return attachments.attach(input);
      },
      resolveUseLease(input: Parameters<typeof attachments.resolveUseLease>[0]) {
        return attachments.resolveUseLease(input);
      },
      detach(input: Parameters<typeof attachments.detach>[0]) {
        return attachments.detach(input);
      },
    };
    const capturedRegistry = createProviderAdapterRegistry({ attachments: replacementSensitiveOwner });
    replacementSensitiveOwner.attach = () => {
      throw new Error("replacement method must not be read");
    };
    expect(capturedRegistry.attach({ descriptor, adapter })).toEqual(reattached);

    const canonicalMissing = createAdminError({ code: "ATTACHMENT_MISSING" });
    const safeErrors = createProviderAdapterRegistry({
      attachments: {
        attach() {
          throw canonicalMissing;
        },
        resolveUseLease() {
          throw canonicalMissing;
        },
        detach() {
          throw canonicalMissing;
        },
      },
    });
    expectProtocolError(() => safeErrors.attach({ descriptor, adapter }), "ATTACHMENT_MISSING");

    const malformedErrors = createProviderAdapterRegistry({
      attachments: {
        attach() {
          throw Object.freeze({
            code: "ATTACHMENT_MISSING",
            retry: "after_refresh",
            recovery: "reattach",
            rawCause: "private",
          });
        },
        resolveUseLease() {
          throw new Error("private");
        },
        detach() {
          throw new Error("private");
        },
      },
    });
    expectProtocolError(() => malformedErrors.attach({ descriptor, adapter }), "ATTACHMENT_MISMATCH");

    const inheritedCause = Object.create(Object.assign(Object.create(Error.prototype), {
      rawCause: "private",
    })) as Record<string, unknown>;
    for (const [key, value] of [
      ["code", "ATTACHMENT_MISSING"],
      ["retry", "after_refresh"],
      ["recovery", "reattach"],
    ] as const) {
      Object.defineProperty(inheritedCause, key, {
        configurable: false,
        enumerable: true,
        value,
        writable: false,
      });
    }
    Object.freeze(inheritedCause);
    const inheritedErrorOwner = createProviderAdapterRegistry({
      attachments: {
        attach() {
          throw inheritedCause;
        },
        resolveUseLease() {
          throw inheritedCause;
        },
        detach() {
          throw inheritedCause;
        },
      },
    });
    expectProtocolError(
      () => inheritedErrorOwner.attach({ descriptor, adapter }),
      "ATTACHMENT_MISMATCH",
    );

    Object.defineProperty(Error.prototype, "rawCause", {
      configurable: true,
      enumerable: true,
      value: "private",
      writable: true,
    });
    try {
      expectProtocolError(() => safeErrors.attach({ descriptor, adapter }), "ATTACHMENT_MISMATCH");
    } finally {
      delete (Error.prototype as unknown as Record<string, unknown>).rawCause;
    }

    const malformedDetach = createProviderAdapterRegistry({
      attachments: {
        attach(input) {
          return attachments.attach(input);
        },
        resolveUseLease(input) {
          return attachments.resolveUseLease(input);
        },
        detach() {
          return { rawCause: "private" } as unknown as undefined;
        },
      },
    });
    expectProtocolError(() => malformedDetach.detach({
      descriptor,
      expectedDescriptorDigest: reattached.descriptorDigest,
      expectedAttachmentReceiptDigest: reattached.receiptDigest,
    }), "ATTACHMENT_MISMATCH");

    const revoked = Proxy.revocable({}, {});
    revoked.revoke();
    expectProtocolError(() => validateProviderAdapterDescriptor(revoked.proxy), "PROVIDER_INVALID");
    expectProtocolError(() => createProviderAdapterRegistry(revoked.proxy as never), "PROVIDER_INVALID");
    const revokedArray = Proxy.revocable([], {});
    revokedArray.revoke();
    const nestedRevoked = cloneDescriptor(descriptor) as unknown as {
      capabilities: { input: readonly unknown[] };
    };
    nestedRevoked.capabilities.input = revokedArray.proxy;
    expectProtocolError(
      () => validateProviderAdapterDescriptor(nestedRevoked),
      "PROVIDER_CAPABILITY_INVALID",
    );

    const source = readFileSync(
      new URL("../../src/model/application/provider-adapter-registry.ts", import.meta.url),
      "utf8",
    );
    for (const forbidden of ["new Map", "WeakMap", "tombstone", "createProviderAttachmentReceipt"]) {
      expect(source).not.toContain(forbidden);
    }
    expect(source).toContain("Reflect.apply");
  });

  it("closed-copies canonical request and wire bytes without recanonicalizing ITEM-05 schemas", () => {
    const fixture = readContractFixture();
    const descriptor = validDescriptor(fixture);
    const request = createRequest(descriptor);
    expect(request.toolDefinitions[0]?.inputSchema.schemaFingerprint).toBe(COMPILED_SCHEMA.schemaFingerprint);
    expect(request.toolDefinitions[0]?.inputSchema.schemaCanonicalJson).toBe(COMPILED_SCHEMA.schemaCanonicalJson);
    expect(Object.isFrozen(request)).toBe(true);
    expect(Object.isFrozen(request.messages)).toBe(true);

    const roleDrift = cloneJson(request) as unknown as {
      messages: Array<{ role: string; parts: Array<{ kind: string }> }>;
    };
    roleDrift.messages[0]!.parts[0] = { kind: "tool_call" };
    expectProtocolError(() => validateCanonicalModelRequest(roleDrift), "PROVIDER_INVALID");
    const badOptions = cloneJson(request) as unknown as { options: { temperature: number } };
    badOptions.options.temperature = 2.1;
    expectProtocolError(() => validateCanonicalModelRequest(badOptions), "PROVIDER_CAPABILITY_INVALID");

    const original = TEXT_ENCODER.encode("{}");
    const wire = validateProviderWireRequest({
      routeKey: "scripted.v1",
      method: "POST",
      publicHeaders: [],
      body: original,
      bodyDigest: expectedDigest(fixture, "request-byte-copy", "bodyDigest") as Sha256Digest,
    });
    original[0] = 91;
    expect(new TextDecoder().decode(wire.body)).toBe("{}");
    wire.body[0] = 91;
    expectProtocolError(() => validateProviderWireRequest(wire), "PROVIDER_INVALID");

    const charsetHeader = validateProviderWireFrame({
      sequence: 0,
      kind: "response_start",
      status: 200,
      publicHeaders: [{ name: "content-type", value: "text/event-stream; charset=utf-8" }],
    });
    expect(charsetHeader).toEqual({
      sequence: 0,
      kind: "response_start",
      status: 200,
      publicHeaders: [{ name: "content-type", value: "text/event-stream; charset=utf-8" }],
    });
    for (const headerValue of [
      "text/event-stream;\tcharset=utf-8",
      "text/event-stream;\rcharset=utf-8",
      "text/event-stream;\ncharset=utf-8",
      "text/event-stream;\u007fcharset=utf-8",
      "text/event-stream; chärset=utf-8",
    ]) {
      expectProtocolError(() => validateProviderWireFrame({
        sequence: 0,
        kind: "response_start",
        status: 200,
        publicHeaders: [{ name: "content-type", value: headerValue }],
      }), "PROVIDER_INVALID");
    }
    expectProtocolError(() => validateProviderWireFrame({
      sequence: 0,
      kind: "response_start",
      status: 200,
      publicHeaders: [
        { name: "content-type", value: "text/event-stream" },
        { name: "content-type", value: "text/event-stream; charset=utf-8" },
      ],
    }), "PROVIDER_INVALID");
    expectProtocolError(() => validateProviderWireRequest({
      ...wire,
      publicHeaders: [{ name: "authorization", value: "x" }],
      body: TEXT_ENCODER.encode("{}"),
      bodyDigest: expectedDigest(fixture, "request-byte-copy", "bodyDigest"),
    }), "PROVIDER_INVALID");
  });

  it("enforces ordered single-terminal stream transitions, cancellation, and safe classify", () => {
    const fixture = readContractFixture();
    const descriptor = validDescriptor(fixture);
    const adapter = createScriptedAdapter(descriptor);
    const prepared = adapter.prepare(createRequest(descriptor));
    const start = adapter.consume({
      sequence: 0,
      kind: "response_start",
      status: 200,
      publicHeaders: [],
    }, prepared.state);
    expect(start.events).toEqual([{ kind: "started" }]);
    const body = adapter.consume({
      sequence: 1,
      kind: "body",
      bytes: TEXT_ENCODER.encode("hello"),
    }, start.state);
    expect(body.events).toEqual([{ kind: "text_delta", text: "hello" }]);
    const ended = adapter.consume({ sequence: 2, kind: "response_end" }, body.state);
    expect(ended.events).toEqual([{ kind: "finished", finishReason: "stop" }]);
    expect(adapter.finalize(ended.state).terminal).toBe("finished");
    expect(adapter.cancel("caller", ended.state).events).toEqual([]);

    const gap = adapter.consume({ sequence: 2, kind: "response_end" }, start.state);
    expect(gap.events).toEqual([{ kind: "failed", failure: protocolFailure(true) }]);
    const duplicate = adapter.consume({
      sequence: 0,
      kind: "response_start",
      status: 200,
      publicHeaders: [],
    }, start.state);
    expect(duplicate.events).toEqual([{ kind: "failed", failure: protocolFailure(true) }]);

    let overflowState = adapter.consume({
      sequence: 0,
      kind: "response_start",
      status: 200,
      publicHeaders: [],
    }, adapter.prepare(createRequest(descriptor)).state).state;
    for (let sequence = 1; sequence <= 4; sequence += 1) {
      overflowState = adapter.consume({
        sequence,
        kind: "body",
        bytes: new Uint8Array(65536),
      }, overflowState).state;
    }
    const overflow = adapter.consume({
      sequence: 5,
      kind: "body",
      bytes: new Uint8Array(65536),
    }, overflowState);
    expect(overflow.events).toEqual([{ kind: "failed", failure: protocolFailure(true) }]);

    const early = adapter.finalize(prepared.state);
    expect(early).toMatchObject({ terminal: "failed", failure: { code: "PROTOCOL" } });
    const cancelled = adapter.cancel("caller", prepared.state);
    expect(cancelled.events).toEqual([{ kind: "cancelled", reason: "caller" }]);
    expect(adapter.cancel("caller", cancelled.state).events).toEqual([]);
    expect(adapter.consume({ sequence: 0, kind: "response_end" }, cancelled.state)).toEqual({
      state: cancelled.state,
      events: [],
    });
    expect(adapter.finalize(cancelled.state)).toMatchObject({ terminal: "cancelled", reason: "caller" });

    const classified = adapter.classify(Object.assign(new Error("do-not-expose"), {
      auth: "redacted",
      prompt: "redacted",
      response: "redacted",
    }));
    expect(classified).toEqual({
      code: "UNKNOWN",
      retryEligible: false,
      dispatchKnown: false,
    });
    expect(Object.keys(classified)).toEqual(["code", "retryEligible", "dispatchKnown"]);
    expect(validateCanonicalModelEvents([
      { kind: "started" },
      { kind: "text_delta", text: "hello" },
      { kind: "finished", finishReason: "stop" },
    ] as readonly CanonicalModelEvent[])).toHaveLength(3);
  });
});

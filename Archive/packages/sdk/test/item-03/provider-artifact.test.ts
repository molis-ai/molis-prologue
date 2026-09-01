import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import type { ExactRef, OwnerScope } from "../../src/kernel/identity.js";
import { sha256Digest } from "../../src/kernel/sha256.js";
import {
  createProviderAdapterBinding,
  createProviderArtifactDecoderV1,
  validateCanonicalModelEvents,
  validateCanonicalModelResult,
  validateProviderArtifactFinishedV1,
  type CanonicalModelRequest,
  type ProviderAdapter,
  type ProviderArtifactDigestV1,
  type ProviderArtifactFinishedV1,
  type ProviderArtifactStateV1,
  type ProviderArtifactTerminalV1,
  type ProviderStreamState,
  type ProviderWireFrame,
} from "../../src/model/core/index.js";
import {
  createProviderArtifactResultResourceWriterV1,
  mapProviderArtifactToResultResourceCreateInputV1,
} from "../../src/model/adapters/provider-result-resource.js";
import {
  createOpenAIChatCompletionsAdapter,
  OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR,
} from "../../src/model/adapters/openai.js";
import {
  ANTHROPIC_MESSAGES_V1_DESCRIPTOR,
  createAnthropicMessagesAdapter,
} from "../../src/model/adapters/anthropic.js";
import {
  computeResultResourceManifestDigest,
  createResultResourceApplicationService,
  type ResultResourceApi,
  type ResultResourceCreateInput,
  type ResultResourcePublishedManifestV1,
  type ResultResourceSnapshot,
  type ResultResourceRetentionControlV1,
  type ResultResourceStageRef,
  type ResultResourceStorePort,
  type Sha256Digest,
} from "../../src/session/core/index.js";

type Fixture = Readonly<{
  header: Readonly<Record<string, unknown>>;
  literal: Readonly<Record<string, string>>;
  drift: Readonly<Record<string, Readonly<Record<string, string>>>>;
  sensitiveMarkers: readonly string[];
}>;

const FIXTURE = JSON.parse(readFileSync(
  new URL("../fixtures/item-03/provider-artifact-v1.json", import.meta.url),
  "utf8",
)) as Fixture;
const ENCODER = new TextEncoder();
const DECODER = new TextDecoder("utf-8", { fatal: true });
const RESULT_ONE = `sha256:${"1".repeat(64)}` as const;
const RESULT_TWO = `sha256:${"2".repeat(64)}` as const;
const SESSION = Object.freeze({ kind: "session" as const, id: "s1", revision: 1 });
const OPERATION = Object.freeze({ kind: "operation" as const, id: "o1", revision: 1 });
const ATTEMPT = Object.freeze({ kind: "attempt" as const, id: "a1", revision: 1 });
const FENCE = sha256Digest(ENCODER.encode("provider-artifact-fixture-fence"));
const INDEX_ROOT = sha256Digest(ENCODER.encode("provider-artifact-fixture-index"));
const OWNER: OwnerScope = Object.freeze({ appId: "prologue.fixture", ownerSubjectId: "provider-artifact" });

function errorCode(error: unknown): unknown {
  if (typeof error !== "object" || error === null) return undefined;
  return Object.getOwnPropertyDescriptor(error, "code")?.value;
}

function expectCode(action: () => unknown, code: string): unknown {
  try {
    action();
  } catch (error) {
    expect(errorCode(error)).toBe(code);
    return error;
  }
  throw new Error("expected error");
}

async function expectCodeAsync(action: () => Promise<unknown>, code: string): Promise<unknown> {
  try {
    await action();
  } catch (error) {
    expect(errorCode(error)).toBe(code);
    return error;
  }
  throw new Error("expected error");
}

function terminalArtifact(input: Readonly<{
  text?: string;
  argumentsText?: string;
  resultFingerprint?: `sha256:${string}`;
}> = {}): ProviderArtifactFinishedV1 {
  const decoder = createProviderArtifactDecoderV1();
  let state = decoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT });
  const visibleText = input.text ?? "Aβ";
  const textEvents = visibleText.length > 262_144
    ? [
        { kind: "text_delta" as const, text: visibleText.slice(0, 262_144) },
        { kind: "text_delta" as const, text: visibleText.slice(262_144) },
      ]
    : [{ kind: "text_delta" as const, text: visibleText }];
  state = decoder.consume([], state);
  state = decoder.consume([
    { kind: "started" },
    ...textEvents,
    { kind: "reasoning_metadata", summary: "r1" },
    { kind: "tool_call_delta", callId: "c1", name: "lookup", argumentsText: input.argumentsText ?? "{}" },
    { kind: "usage", inputTokens: 1, outputTokens: 2, provenance: "reported" },
    { kind: "finished", finishReason: "tool_calls" },
  ], state);
  const artifact = decoder.finalize({
    terminal: "finished",
    finishReason: "tool_calls",
    usage: { inputTokens: 1, outputTokens: 2, provenance: "reported" },
    resultFingerprint: input.resultFingerprint ?? RESULT_ONE,
  }, state);
  if (artifact.terminal !== "finished") throw new Error("finished artifact expected");
  return artifact;
}

function clone<T>(input: T): T {
  return structuredClone(input);
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.byteLength;
  }
  return result;
}

function u32be(value: number): Uint8Array {
  return Uint8Array.of((value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255);
}

function digestFrame(value: Uint8Array): Uint8Array {
  return concatBytes([u32be(value.byteLength), value]);
}

function taggedDigest(tag: string, parts: readonly Uint8Array[]): ProviderArtifactDigestV1 {
  return sha256Digest(concatBytes([ENCODER.encode(tag), ...parts])) as ProviderArtifactDigestV1;
}

function recomputeStateFingerprint(
  state: ProviderArtifactStateV1,
  publishedTerminalDigest?: ProviderArtifactDigestV1,
): ProviderArtifactDigestV1 {
  const terminalDigest = publishedTerminalDigest ?? taggedDigest(
    "prologue.provider-artifact.terminal.v1\0",
    [digestFrame(ENCODER.encode("none"))],
  );
  return taggedDigest("prologue.provider-artifact.state.v1\0", [
    digestFrame(ENCODER.encode(state.identity.identityFingerprint)),
    digestFrame(ENCODER.encode(state.phase)),
    Uint8Array.of(state.started ? 1 : 0),
    u32be(state.batchCount),
    u32be(state.eventCount),
    u32be(state.deltaCount),
    digestFrame(ENCODER.encode(state.text.contentDigest)),
    digestFrame(ENCODER.encode(state.tools.toolDigest)),
    digestFrame(ENCODER.encode(state.reasoning.reasoningDigest)),
    digestFrame(ENCODER.encode(state.usage.usageDigest)),
    digestFrame(ENCODER.encode(terminalDigest)),
  ]);
}

function refingerprintState(
  state: ProviderArtifactStateV1,
  publishedTerminalDigest?: ProviderArtifactDigestV1,
): ProviderArtifactStateV1 {
  return Object.freeze({ ...state, stateFingerprint: recomputeStateFingerprint(state, publishedTerminalDigest) });
}

function frameDigest(index: number, bytes: Uint8Array): Sha256Digest {
  const tag = ENCODER.encode("prologue.resource.chunk.v1\0");
  const number = new Uint8Array(8);
  new DataView(number.buffer).setBigUint64(0, BigInt(index), false);
  const value = new Uint8Array(tag.byteLength + number.byteLength + bytes.byteLength);
  value.set(tag);
  value.set(number, tag.byteLength);
  value.set(bytes, tag.byteLength + number.byteLength);
  return sha256Digest(value);
}

class ProductionStore implements ResultResourceStorePort {
  readonly calls = { inspect: 0, begin: 0, append: 0, publish: 0, open: 0 };
  readonly acquisitions = { value: 0 };
  beginResponseLoss = false;
  publishResponseLoss = false;
  private beginLost = false;
  private lost = false;
  private stage?: {
    idempotencyKey: string;
    commandFingerprint: Sha256Digest;
    resourceId: string;
    sessionRef: ExactRef<"session">;
    acceptedClock: Readonly<{ wallTimeMs: number; monotonicMs: number; clockFingerprint: string }>;
    chunks: Uint8Array[];
  };
  private manifest?: ResultResourcePublishedManifestV1;
  private control?: ResultResourceRetentionControlV1;
  private publishedKey?: string;
  private publishedFingerprint?: Sha256Digest;

  async capabilities() {
    return Object.freeze({ schemaVersion: 1 as const, maxResourceBytes: 1_048_576, maxOpenStages: 8 });
  }

  async inspectWrite(input: Readonly<{ idempotencyKey: string; commandFingerprint: Sha256Digest }>) {
    this.calls.inspect += 1;
    if (this.manifest && input.idempotencyKey === this.publishedKey && input.commandFingerprint === this.publishedFingerprint) {
      return Object.freeze({ kind: "published" as const, commandFingerprint: input.commandFingerprint, manifest: this.manifest, replayed: true as const });
    }
    if (this.stage && input.idempotencyKey === this.stage.idempotencyKey && input.commandFingerprint === this.stage.commandFingerprint) {
      return Object.freeze({
        kind: "staging" as const,
        commandFingerprint: input.commandFingerprint,
        stageRef: "stage:1" as ResultResourceStageRef,
        nextChunkIndex: this.stage.chunks.length,
        durableBytes: this.stage.chunks.reduce((total, value) => total + value.byteLength, 0),
        acceptedClock: this.stage.acceptedClock,
      });
    }
    return Object.freeze({ kind: "absent" as const });
  }

  async beginStage(input: Parameters<ResultResourceStorePort["beginStage"]>[0]) {
    this.calls.begin += 1;
    if (this.manifest?.ref.id === input.resourceId) {
      throw Object.freeze({ code: "REVISION_CONFLICT", retry: "new_operation", recovery: "refresh_ref", currentRevision: 1 });
    }
    this.stage = {
      idempotencyKey: input.idempotencyKey,
      commandFingerprint: input.commandFingerprint,
      resourceId: input.resourceId,
      sessionRef: Object.freeze({ ...input.sessionRef }),
      acceptedClock: Object.freeze({ ...input.clockReading }),
      chunks: [],
    };
    if (this.beginResponseLoss && !this.beginLost) {
      this.beginLost = true;
      throw new Error("begin response lost");
    }
    return Object.freeze({ stageRef: "stage:1" as ResultResourceStageRef, nextChunkIndex: 0 as const, acceptedClock: this.stage.acceptedClock, replayed: false });
  }

  async appendChunk(input: Parameters<ResultResourceStorePort["appendChunk"]>[0]) {
    this.calls.append += 1;
    if (!this.stage) throw new Error("missing stage");
    if (input.chunkIndex === this.stage.chunks.length) this.stage.chunks.push(new Uint8Array(input.bytes));
    return Object.freeze({
      chunkIndex: input.chunkIndex,
      chunkDigest: frameDigest(input.chunkIndex, input.bytes),
      durableBytes: input.expectedDurableBytes + input.bytes.byteLength,
      replayed: false,
    });
  }

  async finalizeIndex() {
    if (!this.stage) throw new Error("missing stage");
    const length = this.stage.chunks.reduce((total, value) => total + value.byteLength, 0);
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of this.stage.chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return Object.freeze({ chunkIndexRootDigest: INDEX_ROOT, contentDigest: sha256Digest(bytes), indexPageCount: length === 0 ? 0 : 1, replayed: false });
  }

  async publish(input: Parameters<ResultResourceStorePort["publish"]>[0]) {
    this.calls.publish += 1;
    const manifest = Object.freeze({ ...input.manifest, manifestDigest: computeResultResourceManifestDigest(input.manifest) });
    this.manifest = manifest;
    this.publishedKey = input.idempotencyKey;
    this.publishedFingerprint = input.commandFingerprint;
    this.control = Object.freeze({
      schemaVersion: 1 as const,
      ref: manifest.ref,
      sessionRef: manifest.sessionRef,
      manifestDigest: manifest.manifestDigest,
      retentionRevision: 1,
      retention: manifest.retention,
      updatedAtMs: manifest.updatedAtMs,
      state: "available" as const,
    });
    if (this.publishResponseLoss && !this.lost) {
      this.lost = true;
      throw new Error("publish response lost");
    }
    return Object.freeze({ manifest, replayed: false });
  }

  async getPublished(ref: ExactRef<"result-resource">) {
    return this.manifest?.ref.id === ref.id && this.manifest.ref.revision === ref.revision ? this.manifest : null;
  }

  async getControl(ref: ExactRef<"result-resource">) {
    return this.control && this.control.ref.id === ref.id && this.control.ref.revision === ref.revision ? this.control : null;
  }

  async listPublished() {
    return Object.freeze({ manifests: Object.freeze(this.manifest ? [this.manifest] : []) });
  }

  openVerifiedRead(input: Parameters<ResultResourceStorePort["openVerifiedRead"]>[0]) {
    this.calls.open += 1;
    const chunks = this.stage?.chunks.map((value) => new Uint8Array(value)) ?? [];
    let index = 0;
    let absoluteOffset = 0;
    return {
      async next() {
        if (index >= chunks.length) return Object.freeze({ done: true as const, value: undefined });
        const bytes = chunks[index]!;
        const result = Object.freeze({
          chunkIndex: index,
          absoluteOffset,
          bytes: new Uint8Array(bytes),
          chunkDigest: frameDigest(index, bytes),
          chunkIndexRootDigest: INDEX_ROOT,
        });
        index += 1;
        absoluteOffset += bytes.byteLength;
        return Object.freeze({ done: false as const, value: result });
      },
      async return() { return Object.freeze({ done: true as const, value: undefined }); },
      [Symbol.asyncIterator]() { return this; },
    };
  }
}

function productionResourceService(store = new ProductionStore()): Readonly<{ api: ResultResourceApi; store: ProductionStore }> {
  const application = createResultResourceApplicationService({
    store,
    sessionBindings: {
      async bindForResource(input) {
        return Object.freeze({ sessionRef: Object.freeze({ ...input.sessionRef }), stateAtFence: "active" as const, resourceFenceDigest: FENCE });
      },
    },
    attemptBindings: {
      async bindDispatchedAttempt(input) {
        return Object.freeze({
          attemptRef: Object.freeze({ ...input.attemptRef }),
          operationRef: Object.freeze({ ...input.operationRef }),
          sessionRef: Object.freeze({ ...input.sessionRef }),
          dispatchFenceDigest: FENCE,
          purpose: input.purpose,
        });
      },
    },
    clock: { sampleClock: () => Object.freeze({ wallTimeMs: 100, monotonicMs: 100, clockFingerprint: FENCE }) },
    ownerScope: OWNER,
  });
  const api: ResultResourceApi = Object.freeze({
    create(input: ResultResourceCreateInput) {
      const source = input.chunks;
      const counted = Object.freeze({
        [Symbol.asyncIterator]() {
          store.acquisitions.value += 1;
          return source[Symbol.asyncIterator]();
        },
      });
      return application.create(Object.freeze({ ...input, chunks: counted }));
    },
    regenerate: (input) => application.regenerate(input),
    get: (ref) => application.get(ref),
    list: (input) => application.list(input),
    read: (input) => application.read(input),
  });
  return Object.freeze({ api, store });
}

async function readAll(api: ResultResourceApi, ref: ExactRef<"result-resource">): Promise<string> {
  const stream = api.read({ ref });
  const chunks: Uint8Array[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  const length = chunks.reduce((total, value) => total + value.byteLength, 0);
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return DECODER.decode(bytes);
}

function canonicalRequest(adapter: ProviderAdapter, providerModelName: string, maxOutputTokens?: number): CanonicalModelRequest {
  const binding = createProviderAdapterBinding(adapter.descriptor);
  return {
    schemaVersion: 1,
    callId: `call-${providerModelName}`,
    adapterRef: binding.adapterRef,
    adapterDescriptorDigest: binding.descriptorDigest,
    providerModelName,
    messages: [{ role: "user", parts: [{ kind: "text", text: "hi" }] }],
    toolDefinitions: [],
    structuredOutput: { kind: "none" },
    options: maxOutputTokens ? { maxOutputTokens } : {},
    modelCapabilityFingerprint: `sha256:${"a".repeat(64)}`,
    optionResolutionFingerprint: `sha256:${"b".repeat(64)}`,
  };
}

function fixtureFrames(url: URL): readonly ProviderWireFrame[] {
  const frames: ProviderWireFrame[] = [];
  for (const line of readFileSync(url, "utf8").trim().split("\n")) {
    const row = JSON.parse(line) as { kind: string; frame?: Record<string, unknown> };
    if (row.kind !== "wire_frame" || !row.frame) continue;
    if (row.frame.kind === "body") {
      frames.push(Object.freeze({ sequence: row.frame.sequence as number, kind: "body", bytes: ENCODER.encode(row.frame.bodyUtf8 as string) }));
    } else {
      frames.push(row.frame as ProviderWireFrame);
    }
  }
  return frames;
}

function transitionArtifact(
  adapter: ProviderAdapter<ProviderStreamState>,
  request: CanonicalModelRequest,
  frames: readonly ProviderWireFrame[],
  identity: Readonly<{ sessionRef: ExactRef<"session">; operationRef: ExactRef<"operation">; attemptRef: ExactRef<"attempt"> }>,
): ProviderArtifactTerminalV1 {
  const artifactDecoder = createProviderArtifactDecoderV1();
  let artifactState = artifactDecoder.create({ schemaVersion: 1, ...identity });
  let providerState = adapter.prepare(request).state;
  for (const frame of frames) {
    const transition = adapter.consume(frame, providerState);
    providerState = transition.state;
    artifactState = artifactDecoder.consume(transition.events, artifactState);
  }
  return artifactDecoder.finalize(adapter.finalize(providerState), artifactState);
}

describe("FX-ITEM-03-071 canonical Provider artifact producer", () => {
  it("executes the frozen U32BE/FRAME literal independently", () => {
    expect(FIXTURE.header).toEqual({
      kind: "provider_artifact_fixture",
      schemaVersion: 1,
      fixtureId: "FX-ITEM-03-071",
      contractId: "CTR-ITEM-03-086",
      designRevision: 3,
    });
    const artifact = terminalArtifact();
    expect(artifact.resourceId).toBe(FIXTURE.literal.resourceId);
    expect(artifact.identity.identityFingerprint).toBe(FIXTURE.literal.identityDigest);
    expect(artifact.text.contentDigest).toBe(FIXTURE.literal.contentDigest);
    expect(artifact.reasoning.reasoningDigest).toBe(FIXTURE.literal.reasoningDigest);
    expect(artifact.tools.toolDigest).toBe(FIXTURE.literal.toolDigest);
    expect(artifact.usage.usageDigest).toBe(FIXTURE.literal.usageDigest);
    expect(artifact.terminalDigest).toBe(FIXTURE.literal.terminalDigest);
    expect(artifact.artifactFingerprint).toBe(FIXTURE.literal.artifactFingerprint);
    expect(artifact.idempotencyKey).toBe(FIXTURE.literal.idempotencyKey);

    const body = terminalArtifact({ text: "Aγ" });
    expect(body.resourceId).toBe(artifact.resourceId);
    expect(body.text.contentDigest).toBe(FIXTURE.drift.body!.contentDigest);
    expect(body.artifactFingerprint).toBe(FIXTURE.drift.body!.artifactFingerprint);
    const control = terminalArtifact({ argumentsText: '{"x":1}' });
    expect(control.tools.toolDigest).toBe(FIXTURE.drift.control!.toolDigest);
    expect(control.artifactFingerprint).toBe(FIXTURE.drift.control!.artifactFingerprint);
    expect(terminalArtifact({ resultFingerprint: RESULT_TWO }).artifactFingerprint).toBe(FIXTURE.drift.result!.artifactFingerprint);
  });

  it("closed-decodes canonical results and uniquely projects validator failures", () => {
    const valid = validateCanonicalModelResult({ terminal: "finished", finishReason: "stop", resultFingerprint: RESULT_ONE });
    expect(Object.isFrozen(valid)).toBe(true);
    const sharedEvent = { kind: "text_delta" as const, text: "shared" };
    expect(validateCanonicalModelEvents([sharedEvent, sharedEvent])).toHaveLength(2);
    expect(errorCode(expectCode(() => validateCanonicalModelResult({ ...valid, extra: true }), "PROVIDER_INVALID"))).toBe("PROVIDER_INVALID");
    const decoder = createProviderArtifactDecoderV1();
    let state = decoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT });
    state = decoder.consume([{ kind: "started" }, { kind: "finished", finishReason: "stop" }], state);
    expectCode(() => decoder.finalize({ terminal: "finished", finishReason: "stop", resultFingerprint: "secret" }, state), "PROVIDER_ARTIFACT_INVALID");
  });

  it("enforces the terminal matrix, empty batches, usage parity, and Tool first-seen order", () => {
    const decoder = createProviderArtifactDecoderV1();
    let state = decoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT });
    state = decoder.consume([], state);
    state = decoder.consume([
      { kind: "started" },
      { kind: "tool_call_delta", callId: "b", name: "beta", argumentsText: "{" },
      { kind: "tool_call_delta", callId: "a", name: "alpha", argumentsText: "1" },
      { kind: "tool_call_delta", callId: "b", argumentsText: "}" },
      { kind: "text_delta", text: "" },
      { kind: "reasoning_metadata", summary: "" },
      { kind: "finished", finishReason: "tool_calls" },
    ], state);
    const terminal = decoder.finalize({ terminal: "finished", finishReason: "tool_calls", resultFingerprint: RESULT_ONE }, state);
    expect(terminal.tools.calls.map((call) => [call.callId, call.argumentsText])).toEqual([["b", "{}"], ["a", "1"]]);
    expect(state.batchCount).toBe(2);
    expect(state.deltaCount).toBe(5);
    expect(() => decoder.consume([{ kind: "text_delta", text: "late" }], state)).toThrow();
    expectCode(() => decoder.finalize({ terminal: "finished", finishReason: "stop", resultFingerprint: RESULT_ONE }, state), "PROVIDER_ARTIFACT_INVALID");

    const preFailed = decoder.consume([{ kind: "failed", failure: { code: "TIMEOUT", retryEligible: true, dispatchKnown: false } }], decoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT }));
    expect(decoder.finalize({ terminal: "failed", failure: { code: "TIMEOUT", retryEligible: true, dispatchKnown: false }, resultFingerprint: RESULT_ONE }, preFailed).terminal).toBe("failed");
    const preCancelled = decoder.consume([{ kind: "cancelled", reason: "caller" }], decoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT }));
    expect(decoder.finalize({ terminal: "cancelled", reason: "caller", resultFingerprint: RESULT_ONE }, preCancelled).terminal).toBe("cancelled");

    let postFailed = decoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT });
    postFailed = decoder.consume([
      { kind: "started" },
      { kind: "text_delta", text: "failed-observation" },
      { kind: "failed", failure: { code: "UNAVAILABLE", retryEligible: true, dispatchKnown: true } },
    ], postFailed);
    const failedArtifact = decoder.finalize({
      terminal: "failed",
      failure: { code: "UNAVAILABLE", retryEligible: true, dispatchKnown: true },
      resultFingerprint: RESULT_ONE,
    }, postFailed);
    expect(failedArtifact.terminal).toBe("failed");
    expect(failedArtifact.text.text).toBe("failed-observation");

    let postCancelled = decoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT });
    postCancelled = decoder.consume([
      { kind: "started" },
      { kind: "reasoning_metadata", summary: "cancelled-observation" },
      { kind: "cancelled", reason: "caller" },
    ], postCancelled);
    const cancelledArtifact = decoder.finalize({ terminal: "cancelled", reason: "caller", resultFingerprint: RESULT_ONE }, postCancelled);
    expect(cancelledArtifact.terminal).toBe("cancelled");
    expect(cancelledArtifact.reasoning.summaries).toEqual(["cancelled-observation"]);

    let emptyPresent = decoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT });
    emptyPresent = decoder.consume([{ kind: "started" }, { kind: "text_delta", text: "" }], emptyPresent);
    expect(emptyPresent.deltaCount).toBe(1);
    expect(emptyPresent.text.utf8Bytes).toBe(0);
  });

  it("enforces usage absent/present parity and exact token/provenance equality", () => {
    const decoder = createProviderArtifactDecoderV1();
    const create = () => decoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT });

    const absentState = decoder.consume([{ kind: "started" }, { kind: "finished", finishReason: "stop" }], create());
    const absent = decoder.finalize({ terminal: "finished", finishReason: "stop", resultFingerprint: RESULT_ONE }, absentState);
    expect(absent.usage.present).toBe(false);
    expectCode(() => decoder.finalize({
      terminal: "finished",
      finishReason: "stop",
      usage: { inputTokens: 1, outputTokens: 2, provenance: "reported" },
      resultFingerprint: RESULT_ONE,
    }, absentState), "PROVIDER_ARTIFACT_INVALID");

    const presentState = decoder.consume([
      { kind: "started" },
      { kind: "usage", inputTokens: 1, outputTokens: 2, provenance: "reported" },
      { kind: "finished", finishReason: "stop" },
    ], create());
    const validResult = {
      terminal: "finished" as const,
      finishReason: "stop" as const,
      usage: { inputTokens: 1, outputTokens: 2, provenance: "reported" as const },
      resultFingerprint: RESULT_ONE,
    };
    const present = decoder.finalize(validResult, presentState);
    expect(present.usage).toEqual({
      present: true,
      observation: { inputTokens: 1, outputTokens: 2, provenance: "reported" },
      usageDigest: present.usage.usageDigest,
    });
    expectCode(() => decoder.finalize({ ...validResult, usage: { ...validResult.usage, inputTokens: 2 } }, presentState), "PROVIDER_ARTIFACT_INVALID");
    expectCode(() => decoder.finalize({ ...validResult, usage: { ...validResult.usage, outputTokens: 3 } }, presentState), "PROVIDER_ARTIFACT_INVALID");
    expectCode(() => decoder.finalize({ ...validResult, usage: { ...validResult.usage, provenance: "estimated" } }, presentState), "PROVIDER_ARTIFACT_INVALID");
    expectCode(() => decoder.finalize({ terminal: "finished", finishReason: "stop", resultFingerprint: RESULT_ONE }, presentState), "PROVIDER_ARTIFACT_INVALID");
  });

  it("preserves exact artifacts across decoder instances, structuredClone, and JSON roundtrip", () => {
    const firstDecoder = createProviderArtifactDecoderV1();
    let state = firstDecoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT });
    state = firstDecoder.consume([{ kind: "started" }, { kind: "text_delta", text: "cross-decoder" }], state);
    state = firstDecoder.consume([
      { kind: "reasoning_metadata", summary: "reason" },
      { kind: "tool_call_delta", callId: "c1", name: "lookup", argumentsText: "{" },
      { kind: "tool_call_delta", callId: "c1", argumentsText: "}" },
      { kind: "usage", inputTokens: 3, outputTokens: 4, provenance: "reported" },
      { kind: "finished", finishReason: "tool_calls" },
    ], state);
    const result = {
      terminal: "finished" as const,
      finishReason: "tool_calls" as const,
      usage: { inputTokens: 3, outputTokens: 4, provenance: "reported" as const },
      resultFingerprint: RESULT_ONE,
    };
    const expected = firstDecoder.finalize(result, state);

    const cloneDecoder = createProviderArtifactDecoderV1();
    const clonedState = cloneDecoder.consume([], structuredClone(state));
    expect(cloneDecoder.finalize(structuredClone(result), clonedState)).toEqual(expected);

    const jsonDecoder = createProviderArtifactDecoderV1();
    const jsonState = jsonDecoder.consume([], JSON.parse(JSON.stringify(state)) as unknown);
    const roundtrip = jsonDecoder.finalize(JSON.parse(JSON.stringify(result)) as unknown, jsonState);
    expect(roundtrip).toEqual(expected);
    expect(Object.isFrozen(roundtrip)).toBe(true);
    expect(Object.isFrozen(roundtrip.tools.calls)).toBe(true);
  });

  it("rejects publicly re-fingerprinted states that violate phase lanes or minimum text delta history", () => {
    const decoder = createProviderArtifactDecoderV1();
    const rich = terminalArtifact();
    const awaiting = decoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT });

    const forgedAwaiting = refingerprintState({
      ...clone(awaiting),
      batchCount: 1,
      eventCount: 4,
      deltaCount: 3,
      text: rich.text,
      reasoning: rich.reasoning,
      tools: rich.tools,
      usage: rich.usage,
    });
    expectCode(() => decoder.consume([], forgedAwaiting), "PROVIDER_ARTIFACT_INVALID");

    const forgedAwaitingCounts = refingerprintState({
      ...clone(awaiting),
      batchCount: 1,
      eventCount: 1,
      deltaCount: 1,
    });
    expectCode(() => decoder.consume([], forgedAwaitingCounts), "PROVIDER_ARTIFACT_INVALID");

    const preStartRows = [
      {
        event: { kind: "failed" as const, failure: { code: "TIMEOUT" as const, retryEligible: true, dispatchKnown: false } },
        result: { terminal: "failed" as const, failure: { code: "TIMEOUT" as const, retryEligible: true, dispatchKnown: false }, resultFingerprint: RESULT_ONE },
      },
      {
        event: { kind: "cancelled" as const, reason: "caller" as const },
        result: { terminal: "cancelled" as const, reason: "caller" as const, resultFingerprint: RESULT_ONE },
      },
    ];
    for (const row of preStartRows) {
      const validState = decoder.consume([row.event], decoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT }));
      const validTerminal = decoder.finalize(row.result, validState);
      const forged = refingerprintState({
        ...clone(validState),
        eventCount: 5,
        deltaCount: 3,
        text: rich.text,
        reasoning: rich.reasoning,
        tools: rich.tools,
        usage: rich.usage,
      }, validTerminal.terminalDigest);
      expectCode(() => decoder.finalize(row.result, forged), "PROVIDER_ARTIFACT_INVALID");
    }

    const block = "x".repeat(262_144);
    let crossBatch = decoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT });
    crossBatch = decoder.consume([{ kind: "started" }, { kind: "text_delta", text: block }], crossBatch);
    crossBatch = decoder.consume([{ kind: "text_delta", text: block }], crossBatch);
    const oversizedHistoryText = `${block}${block}x`;
    const forgedStreaming = refingerprintState({
      ...clone(crossBatch),
      text: Object.freeze({
        text: oversizedHistoryText,
        utf8Bytes: 524_289,
        contentDigest: sha256Digest(ENCODER.encode(oversizedHistoryText)) as ProviderArtifactDigestV1,
      }),
    });
    expectCode(() => decoder.consume([], forgedStreaming), "PROVIDER_ARTIFACT_INVALID");

    const finishedState = decoder.consume([{ kind: "finished", finishReason: "stop" }], crossBatch);
    const finishedResult = { terminal: "finished" as const, finishReason: "stop" as const, resultFingerprint: RESULT_ONE };
    const validFinished = decoder.finalize(finishedResult, finishedState);
    const forgedFinished = refingerprintState({ ...clone(finishedState), text: forgedStreaming.text }, validFinished.terminalDigest);
    expectCode(() => decoder.finalize(finishedResult, forgedFinished), "PROVIDER_ARTIFACT_INVALID");
  });

  it("rejects deceptive and throwing Proxies at every decoder and validator trust boundary", async () => {
    const decoder = createProviderArtifactDecoderV1();
    const createInput = { schemaVersion: 1 as const, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT };
    expectCode(() => decoder.create(new Proxy(createInput, {})), "PROVIDER_ARTIFACT_INVALID");

    const initial = decoder.create(createInput);
    expectCode(() => validateCanonicalModelEvents(new Proxy([{ kind: "started" }], {})), "PROVIDER_INVALID");
    expectCode(() => decoder.consume(new Proxy([{ kind: "started" }], {}), initial), "PROVIDER_ARTIFACT_INVALID");
    expectCode(() => decoder.consume([], new Proxy(initial, {})), "PROVIDER_ARTIFACT_INVALID");

    const finishedState = decoder.consume([{ kind: "started" }, { kind: "finished", finishReason: "stop" }], initial);
    const result = { terminal: "finished" as const, finishReason: "stop" as const, resultFingerprint: RESULT_ONE };
    expectCode(() => validateCanonicalModelResult(new Proxy(result, {})), "PROVIDER_INVALID");
    expectCode(() => decoder.finalize(new Proxy(result, {}), finishedState), "PROVIDER_ARTIFACT_INVALID");
    expectCode(() => decoder.finalize(result, new Proxy(finishedState, {})), "PROVIDER_ARTIFACT_INVALID");

    const artifact = terminalArtifact();
    expectCode(() => validateProviderArtifactFinishedV1(new Proxy(artifact, {})), "PROVIDER_ARTIFACT_INVALID");
    const deceptiveArtifact = clone(artifact);
    const visibleCall = clone(artifact.tools.calls[0]!);
    const hiddenOverflowTarget = Array.from({ length: 129 }, (_, index) => ({
      callId: `hidden-${index}`,
      name: "hidden",
      argumentsText: "",
      argumentsUtf8Bytes: 0,
    }));
    (deceptiveArtifact.tools as { calls: unknown[] }).calls = new Proxy(hiddenOverflowTarget, {
      get(target, key, receiver) {
        if (key === "length") return 1;
        return Reflect.get(target, key, receiver);
      },
      ownKeys() { return ["0", "length"]; },
      getOwnPropertyDescriptor(_target, key) {
        if (key === "0") return { configurable: true, enumerable: true, writable: true, value: visibleCall };
        if (key === "length") return { configurable: false, enumerable: false, writable: true, value: 1 };
        return undefined;
      },
    });
    expectCode(() => validateProviderArtifactFinishedV1(deceptiveArtifact), "PROVIDER_ARTIFACT_INVALID");

    const { api, store } = productionResourceService();
    const writer = createProviderArtifactResultResourceWriterV1({ resources: api });
    await expectCodeAsync(() => writer.create(new Proxy({ schemaVersion: 1 as const, artifact }, {})), "PROVIDER_ARTIFACT_INVALID");
    await expectCodeAsync(() => writer.create({ schemaVersion: 1, artifact: new Proxy(artifact, {}) }), "PROVIDER_ARTIFACT_INVALID");
    expect(store.acquisitions.value).toBe(0);
    expectCode(
      () => validateProviderArtifactFinishedV1(new Proxy({}, { ownKeys() { throw new Error("raw-provider-frame-marker"); } })),
      "PROVIDER_ARTIFACT_INVALID",
    );
  });

  it("rejects nested accessors, cycles, and missing structuredClone without invoking accessors", () => {
    const decoder = createProviderArtifactDecoderV1();
    const initial = decoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT });
    const stateWithAccessor = clone(initial);
    let accessorReads = 0;
    Object.defineProperty(stateWithAccessor.text, "text", {
      configurable: true,
      enumerable: true,
      get() { accessorReads += 1; return ""; },
    });
    expectCode(() => decoder.consume([], stateWithAccessor), "PROVIDER_ARTIFACT_INVALID");

    const artifactWithAccessor = clone(terminalArtifact());
    Object.defineProperty(artifactWithAccessor.identity.sessionRef, "id", {
      configurable: true,
      enumerable: true,
      get() { accessorReads += 1; return SESSION.id; },
    });
    expectCode(() => validateProviderArtifactFinishedV1(artifactWithAccessor), "PROVIDER_ARTIFACT_INVALID");
    expect(accessorReads).toBe(0);

    const cyclicState = clone(initial) as ProviderArtifactStateV1 & { cycle?: unknown };
    cyclicState.cycle = cyclicState;
    expectCode(() => decoder.consume([], cyclicState), "PROVIDER_ARTIFACT_INVALID");
    const cyclicArtifact = clone(terminalArtifact()) as ProviderArtifactFinishedV1 & { cycle?: unknown };
    cyclicArtifact.cycle = cyclicArtifact.tools;
    (cyclicArtifact.tools as ProviderArtifactFinishedV1["tools"] & { cycle?: unknown }).cycle = cyclicArtifact;
    expectCode(() => validateProviderArtifactFinishedV1(cyclicArtifact), "PROVIDER_ARTIFACT_INVALID");

    const untrustedState = clone(initial);
    const untrustedArtifact = clone(terminalArtifact());
    const cloneDescriptor = Object.getOwnPropertyDescriptor(globalThis, "structuredClone");
    Object.defineProperty(globalThis, "structuredClone", { configurable: true, writable: true, value: undefined });
    try {
      expectCode(() => decoder.consume([], untrustedState), "PROVIDER_ARTIFACT_INVALID");
      expectCode(() => validateProviderArtifactFinishedV1(untrustedArtifact), "PROVIDER_ARTIFACT_INVALID");
      expectCode(() => validateCanonicalModelResult({ terminal: "finished", finishReason: "stop", resultFingerprint: RESULT_ONE }), "PROVIDER_INVALID");
    } finally {
      if (cloneDescriptor) Object.defineProperty(globalThis, "structuredClone", cloneDescriptor);
      else Reflect.deleteProperty(globalThis, "structuredClone");
    }
  });

  it("enforces call-wide delta and transcript limits", () => {
    const decoder = createProviderArtifactDecoderV1();
    let state = decoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT });
    state = decoder.consume([{ kind: "started" }], state);
    const block = "x".repeat(262_144);
    for (let index = 0; index < 4; index += 1) state = decoder.consume([{ kind: "text_delta", text: block }], state);
    expect(state.text.utf8Bytes).toBe(1_048_576);
    expectCode(() => decoder.consume([{ kind: "text_delta", text: "x" }], state), "PROVIDER_ARTIFACT_TOO_LARGE");

    let deltas = decoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT });
    deltas = decoder.consume([{ kind: "started" }], deltas);
    const maxTranscriptDeltas = Array.from({ length: 256 }, () => ({ kind: "text_delta" as const, text: "x".repeat(256) }));
    for (let index = 0; index < 16; index += 1) deltas = decoder.consume(maxTranscriptDeltas, deltas);
    expect(deltas.deltaCount).toBe(4_096);
    expect(deltas.text.utf8Bytes).toBe(1_048_576);
    expect(deltas.text.contentDigest).toBe(sha256Digest(ENCODER.encode(deltas.text.text)));
    expectCode(() => decoder.consume([{ kind: "text_delta", text: "" }], deltas), "PROVIDER_ARTIFACT_TOO_LARGE");

    let encodedBytes = 0;
    let encodeCalls = 0;
    const originalEncode = TextEncoder.prototype.encode;
    const encodeSpy = vi.spyOn(TextEncoder.prototype, "encode").mockImplementation(function encode(input = "") {
      const output = originalEncode.call(this, input);
      encodedBytes += output.byteLength;
      encodeCalls += 1;
      return output;
    });
    try {
      for (let index = 0; index < 100; index += 1) deltas = decoder.consume([], deltas);
    } finally {
      encodeSpy.mockRestore();
    }
    expect(encodedBytes).toBeLessThan(65_536);
    expect(encodeCalls).toBeLessThanOrEqual(1_200);

    let reasoning = decoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT });
    reasoning = decoder.consume([{ kind: "started" }, { kind: "reasoning_metadata", summary: block }], reasoning);
    expectCode(() => decoder.consume([{ kind: "reasoning_metadata", summary: "x" }], reasoning), "PROVIDER_ARTIFACT_TOO_LARGE");

    let distinct = decoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT });
    distinct = decoder.consume([
      { kind: "started" },
      ...Array.from({ length: 128 }, (_, index) => ({ kind: "tool_call_delta" as const, callId: `c${index}`, name: "tool" })),
    ], distinct);
    expectCode(() => decoder.consume([{ kind: "tool_call_delta", callId: "overflow", name: "tool" }], distinct), "PROVIDER_ARTIFACT_TOO_LARGE");

    let perTool = decoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT });
    perTool = decoder.consume([{ kind: "started" }, { kind: "tool_call_delta", callId: "c", name: "tool", argumentsText: block }], perTool);
    expectCode(() => decoder.consume([{ kind: "tool_call_delta", callId: "c", argumentsText: "x" }], perTool), "PROVIDER_ARTIFACT_TOO_LARGE");

    let allTools = decoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT });
    allTools = decoder.consume([
      { kind: "started" },
      ...Array.from({ length: 4 }, (_, index) => ({ kind: "tool_call_delta" as const, callId: `c${index}`, name: "tool", argumentsText: block })),
    ], allTools);
    expectCode(() => decoder.consume([{ kind: "tool_call_delta", callId: "overflow", name: "tool", argumentsText: "x" }], allTools), "PROVIDER_ARTIFACT_TOO_LARGE");

    let batches = decoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT });
    for (let index = 0; index < 4_096; index += 1) batches = decoder.consume([], batches);
    expectCode(() => decoder.consume([], batches), "PROVIDER_ARTIFACT_TOO_LARGE");
  });

  it("keeps maximum Tool and Reasoning histories out of present-empty encoding work", () => {
    const decoder = createProviderArtifactDecoderV1();
    const create = () => decoder.create({ schemaVersion: 1, sessionRef: SESSION, operationRef: OPERATION, attemptRef: ATTEMPT });
    const block = "x".repeat(262_144);

    let reasoning = decoder.consume([
      { kind: "started" },
      { kind: "reasoning_metadata", summary: block },
    ], create());
    let reasoningEncodedBytes = 0;
    let reasoningEncodeCalls = 0;
    const originalEncode = TextEncoder.prototype.encode;
    let spy = vi.spyOn(TextEncoder.prototype, "encode").mockImplementation(function encode(input = "") {
      const output = originalEncode.call(this, input);
      reasoningEncodedBytes += output.byteLength;
      reasoningEncodeCalls += 1;
      return output;
    });
    try {
      let remaining = 4_095;
      while (remaining > 0) {
        const count = Math.min(256, remaining);
        reasoning = decoder.consume(Array.from({ length: count }, () => ({ kind: "reasoning_metadata" as const, summary: "" })), reasoning);
        remaining -= count;
      }
    } finally {
      spy.mockRestore();
    }
    expect(reasoning.deltaCount).toBe(4_096);
    expect(reasoning.reasoning.utf8Bytes).toBe(262_144);
    expect(reasoning.reasoning.summaries).toHaveLength(4_096);
    expect(Object.isFrozen(reasoning.reasoning.summaries)).toBe(true);
    expect(reasoningEncodedBytes).toBeLessThan(65_536);
    expect(reasoningEncodeCalls).toBeLessThan(16_000);
    reasoning = decoder.consume([{ kind: "finished", finishReason: "stop" }], reasoning);
    const reasoningArtifact = decoder.finalize({ terminal: "finished", finishReason: "stop", resultFingerprint: RESULT_ONE }, reasoning);
    expect(reasoningArtifact.terminal).toBe("finished");
    if (reasoningArtifact.terminal === "finished") expect(validateProviderArtifactFinishedV1(clone(reasoningArtifact))).toEqual(reasoningArtifact);

    let tools = decoder.consume([
      { kind: "started" },
      ...Array.from({ length: 4 }, (_, index) => ({
        kind: "tool_call_delta" as const,
        callId: `c${index}`,
        name: "tool",
        argumentsText: block,
      })),
    ], create());
    const toolDigestBeforeEmpty = tools.tools.toolDigest;
    let toolEncodedBytes = 0;
    let toolEncodeCalls = 0;
    spy = vi.spyOn(TextEncoder.prototype, "encode").mockImplementation(function encode(input = "") {
      const output = originalEncode.call(this, input);
      toolEncodedBytes += output.byteLength;
      toolEncodeCalls += 1;
      return output;
    });
    try {
      let remaining = 4_092;
      while (remaining > 0) {
        const count = Math.min(256, remaining);
        tools = decoder.consume(Array.from({ length: count }, () => ({
          kind: "tool_call_delta" as const,
          callId: "c0",
          argumentsText: "",
        })), tools);
        remaining -= count;
      }
    } finally {
      spy.mockRestore();
    }
    expect(tools.deltaCount).toBe(4_096);
    expect(tools.tools.argumentsUtf8Bytes).toBe(1_048_576);
    expect(tools.tools.toolDigest).toBe(toolDigestBeforeEmpty);
    expect(Object.isFrozen(tools.tools.calls)).toBe(true);
    expect(toolEncodedBytes).toBeLessThan(65_536);
    expect(toolEncodeCalls).toBeLessThan(24_000);
    tools = decoder.consume([{ kind: "finished", finishReason: "tool_calls" }], tools);
    const toolArtifact = decoder.finalize({ terminal: "finished", finishReason: "tool_calls", resultFingerprint: RESULT_ONE }, tools);
    expect(toolArtifact.terminal).toBe("finished");
    if (toolArtifact.terminal === "finished") expect(validateProviderArtifactFinishedV1(clone(toolArtifact))).toEqual(toolArtifact);
  });

  it("rejects forged full graphs before create and returns only safe errors", async () => {
    const artifact = terminalArtifact();
    const rows: Array<(value: ReturnType<typeof clone<ProviderArtifactFinishedV1>>) => void> = [
      (value) => { (value.text as { text: string }).text = "forged"; },
      (value) => { (value.tools.calls[0] as { name: string }).name = "forged"; },
      (value) => { (value.identity.sessionRef as { id: string }).id = "forged"; },
      (value) => { (value as { finishReason: string }).finishReason = "stop"; },
      (value) => { (value as { artifactFingerprint: string }).artifactFingerprint = RESULT_TWO; },
      (value) => { (value as { resourceId: string }).resourceId = "model-output:forged"; },
      (value) => { (value as { idempotencyKey: string }).idempotencyKey = "provider-artifact:forged"; },
    ];
    for (const mutate of rows) {
      const forged = clone(artifact);
      mutate(forged);
      let creates = 0;
      const writer = createProviderArtifactResultResourceWriterV1({ resources: { async create() { creates += 1; throw new Error("unreachable"); } } });
      const error = await expectCodeAsync(() => writer.create({ schemaVersion: 1, artifact: forged }), "PROVIDER_ARTIFACT_INVALID");
      expect(creates).toBe(0);
      expect(Reflect.ownKeys(error as object)).toEqual(["name", "message", "stack", "code", "retry", "recovery"]);
      expect(Object.keys(error as object)).toEqual(["code", "retry", "recovery"]);
      expect(JSON.stringify(error)).not.toContain("forged");
      for (const marker of FIXTURE.sensitiveMarkers) expect(JSON.stringify(error)).not.toContain(marker);
    }
    expectCode(() => validateProviderArtifactFinishedV1(new Proxy({}, { ownKeys() { throw new Error("raw-provider-frame-marker"); } })), "PROVIDER_ARTIFACT_INVALID");

    const forged = clone(artifact);
    (forged.text as { text: string }).text = "forged";
    const { api, store } = productionResourceService();
    const productionWriter = createProviderArtifactResultResourceWriterV1({ resources: api });
    await expectCodeAsync(() => productionWriter.create({ schemaVersion: 1, artifact: forged }), "PROVIDER_ARTIFACT_INVALID");
    expect(store.acquisitions.value).toBe(0);
  });

  it("maps only a native dense Tool calls length overflow to too-large", async () => {
    const artifact = terminalArtifact();
    const denseOverflow = clone(artifact);
    (denseOverflow.tools as { calls: unknown[] }).calls = Array.from({ length: 129 }, (_, index) => ({
      callId: `c${index}`,
      name: "tool",
      argumentsText: "",
      argumentsUtf8Bytes: 0,
    }));
    expectCode(() => validateProviderArtifactFinishedV1(denseOverflow), "PROVIDER_ARTIFACT_TOO_LARGE");
    let creates = 0;
    const writer = createProviderArtifactResultResourceWriterV1({ resources: { async create() { creates += 1; throw new Error("unreachable"); } } });
    await expectCodeAsync(() => writer.create({ schemaVersion: 1, artifact: denseOverflow }), "PROVIDER_ARTIFACT_TOO_LARGE");
    expect(creates).toBe(0);

    const sparseOverflow = clone(artifact);
    (sparseOverflow.tools as { calls: unknown[] }).calls = new Array(129);
    expectCode(() => validateProviderArtifactFinishedV1(sparseOverflow), "PROVIDER_ARTIFACT_INVALID");

    const accessorOverflow = clone(artifact);
    const accessorCalls = Array.from({ length: 129 }, () => ({ callId: "c", name: "tool", argumentsText: "", argumentsUtf8Bytes: 0 }));
    Object.defineProperty(accessorCalls, "128", { get() { return {}; }, enumerable: true, configurable: true });
    (accessorOverflow.tools as { calls: unknown[] }).calls = accessorCalls;
    expectCode(() => validateProviderArtifactFinishedV1(accessorOverflow), "PROVIDER_ARTIFACT_INVALID");

    const proxyOverflow = clone(artifact);
    (proxyOverflow.tools as { calls: unknown[] }).calls = new Proxy(
      Array.from({ length: 129 }, () => ({})),
      { ownKeys() { throw new Error("raw-provider-frame-marker"); } },
    );
    expectCode(() => validateProviderArtifactFinishedV1(proxyOverflow), "PROVIDER_ARTIFACT_INVALID");
  });

  it("maps revision 2 paired refs and provides re-iterable fresh 262144-byte chunks", async () => {
    const artifact = terminalArtifact({ text: "x".repeat(262_144) + "β" });
    const controller = new AbortController();
    const mapped = mapProviderArtifactToResultResourceCreateInputV1({ schemaVersion: 1, artifact, signal: controller.signal });
    expect(mapped.producedByOperationRef).toEqual(OPERATION);
    expect(mapped.producedByAttemptRef).toEqual(ATTEMPT);
    expect(mapped.retention).toEqual({ kind: "session" });
    expect(mapped.signal).toBe(controller.signal);
    const collect = async () => {
      const chunks: Uint8Array[] = [];
      for await (const chunk of mapped.chunks) chunks.push(chunk);
      return chunks;
    };
    const first = await collect();
    const second = await collect();
    expect(first.map((chunk) => chunk.byteLength)).toEqual([262_144, 2]);
    expect(second.map((chunk) => chunk.byteLength)).toEqual([262_144, 2]);
    first[0]![0] = 0;
    expect(second[0]![0]).toBe("x".charCodeAt(0));
    const empty = mapProviderArtifactToResultResourceCreateInputV1({ schemaVersion: 1, artifact: terminalArtifact({ text: "" }) });
    let count = 0;
    for await (const _chunk of empty.chunks) count += 1;
    expect(count).toBe(0);
  });

  it("calls production ResultResource once, recovers publish response loss, replays without body, and rejects coherent drift", async () => {
    const artifact = terminalArtifact();
    const store = new ProductionStore();
    store.publishResponseLoss = true;
    const { api } = productionResourceService(store);
    const writer = createProviderArtifactResultResourceWriterV1({ resources: api });
    const receipt = await writer.create({ schemaVersion: 1, artifact });
    expect(receipt.resourceRef).toEqual({ kind: "result-resource", id: artifact.resourceId, revision: 1 });
    expect(store.calls.publish).toBe(1);
    expect(store.calls.append).toBe(1);
    expect(store.acquisitions.value).toBe(1);
    const appendAfterFirst = store.calls.append;
    await writer.create({ schemaVersion: 1, artifact });
    expect(store.calls.append).toBe(appendAfterFirst);
    expect(store.acquisitions.value).toBe(1);
    expect(await readAll(api, receipt.resourceRef)).toBe("Aβ");

    for (const drift of [
      terminalArtifact({ text: "Aγ" }),
      terminalArtifact({ argumentsText: '{"x":1}' }),
      terminalArtifact({ resultFingerprint: RESULT_TWO }),
    ]) {
      const beforeAppend = store.calls.append;
      const error = await expectCodeAsync(() => writer.create({ schemaVersion: 1, artifact: drift }), "REVISION_CONFLICT");
      expect((error as { currentRevision?: number }).currentRevision).toBe(1);
      expect(store.calls.append).toBe(beforeAppend);
      expect(store.acquisitions.value).toBe(1);
    }
  });

  it("recovers begin response loss inside one production create and acquires the body once", async () => {
    const artifact = terminalArtifact();
    const store = new ProductionStore();
    store.beginResponseLoss = true;
    const { api } = productionResourceService(store);
    const writer = createProviderArtifactResultResourceWriterV1({ resources: api });
    const receipt = await writer.create({ schemaVersion: 1, artifact });
    expect(receipt.resourceRef).toEqual({ kind: "result-resource", id: artifact.resourceId, revision: 1 });
    expect(store.calls.begin).toBe(1);
    expect(store.calls.append).toBe(1);
    expect(store.calls.publish).toBe(1);
    expect(store.acquisitions.value).toBe(1);
  });

  it("runs real OpenAI and Anthropic transitions through decoder, writer, production Application, and read", async () => {
    const rows = [
      {
        adapter: createOpenAIChatCompletionsAdapter() as ProviderAdapter<ProviderStreamState>,
        request: canonicalRequest(createOpenAIChatCompletionsAdapter(), "gpt-test"),
        frames: fixtureFrames(new URL("../fixtures/item-03/openai-stream-v1.jsonl", import.meta.url)),
        identity: { sessionRef: Object.freeze({ kind: "session" as const, id: "openai-session", revision: 1 }), operationRef: Object.freeze({ kind: "operation" as const, id: "openai-operation", revision: 1 }), attemptRef: Object.freeze({ kind: "attempt" as const, id: "openai-attempt", revision: 1 }) },
      },
      {
        adapter: createAnthropicMessagesAdapter() as ProviderAdapter<ProviderStreamState>,
        request: canonicalRequest(createAnthropicMessagesAdapter(), "claude-test", 64),
        frames: fixtureFrames(new URL("../fixtures/item-03/anthropic-stream-v1.jsonl", import.meta.url)),
        identity: { sessionRef: Object.freeze({ kind: "session" as const, id: "anthropic-session", revision: 1 }), operationRef: Object.freeze({ kind: "operation" as const, id: "anthropic-operation", revision: 1 }), attemptRef: Object.freeze({ kind: "attempt" as const, id: "anthropic-attempt", revision: 1 }) },
      },
    ];
    for (const row of rows) {
      const artifact = transitionArtifact(row.adapter, row.request, row.frames, row.identity);
      expect(artifact.terminal).toBe("finished");
      if (artifact.terminal !== "finished") continue;
      const { api } = productionResourceService();
      const writer = createProviderArtifactResultResourceWriterV1({ resources: api });
      const receipt = await writer.create({ schemaVersion: 1, artifact });
      expect(await readAll(api, receipt.resourceRef)).toBe("hi");
      expect(receipt.contentDigest).toBe(sha256Digest(ENCODER.encode("hi")));
    }
    expect(OPENAI_CHAT_COMPLETIONS_V1_DESCRIPTOR.providerId).toBe("openai");
    expect(ANTHROPIC_MESSAGES_V1_DESCRIPTOR.providerId).toBe("anthropic");
  });

  it("maps only malformed foreign snapshots to reconciliation and preserves Resource owner errors", async () => {
    const artifact = terminalArtifact();
    const malformedCreate = (async () => Object.freeze({})) as ResultResourceApi["create"];
    const malformed = createProviderArtifactResultResourceWriterV1({ resources: { create: malformedCreate } });
    const error = await expectCodeAsync(() => malformed.create({ schemaVersion: 1, artifact }), "RECONCILIATION_REQUIRED");
    expect(Object.keys(error as object)).toEqual(["code", "retry", "recovery"]);
    const ownerError = Object.freeze({ code: "REVISION_CONFLICT", retry: "new_operation", recovery: "refresh_ref", currentRevision: 1 });
    const preserving = createProviderArtifactResultResourceWriterV1({ resources: { async create() { throw ownerError; } } });
    try {
      await preserving.create({ schemaVersion: 1, artifact });
      throw new Error("expected owner error");
    } catch (caught) {
      expect(caught).toBe(ownerError);
    }
  });

  it("reconciles every hostile foreign published snapshot graph without a second create or body acquisition", async () => {
    const artifact = terminalArtifact();
    const rows: Array<(snapshot: ResultResourceSnapshot) => unknown> = [
      (snapshot) => new Proxy(snapshot, {}),
      (snapshot) => ({ ...snapshot, ref: new Proxy(snapshot.ref, {}) }),
      (snapshot) => ({ ...snapshot, lineage: new Proxy([], {}) }),
      (snapshot) => {
        const value = { ...snapshot } as Record<string, unknown>;
        value.cycle = value;
        return value;
      },
      (snapshot) => {
        const ref = { ...snapshot.ref } as Record<string, unknown>;
        ref.cycle = ref;
        return { ...snapshot, ref };
      },
    ];
    for (const transform of rows) {
      const { api, store } = productionResourceService();
      let creates = 0;
      const create = (async (input: ResultResourceCreateInput) => {
        creates += 1;
        return transform(await api.create(input));
      }) as ResultResourceApi["create"];
      const writer = createProviderArtifactResultResourceWriterV1({ resources: { create } });
      await expectCodeAsync(() => writer.create({ schemaVersion: 1, artifact }), "RECONCILIATION_REQUIRED");
      expect(creates).toBe(1);
      expect(store.acquisitions.value).toBe(1);
    }

    let accessorReads = 0;
    const accessorRows: Array<(snapshot: ResultResourceSnapshot) => unknown> = [
      (snapshot) => {
        const value = { ...snapshot };
        Object.defineProperty(value, "state", {
          configurable: true,
          enumerable: true,
          get() { accessorReads += 1; return snapshot.state; },
        });
        return value;
      },
      (snapshot) => {
        const ref = { ...snapshot.ref };
        Object.defineProperty(ref, "id", {
          configurable: true,
          enumerable: true,
          get() { accessorReads += 1; return snapshot.ref.id; },
        });
        return { ...snapshot, ref };
      },
    ];
    for (const transform of accessorRows) {
      const { api, store } = productionResourceService();
      let creates = 0;
      const create = (async (input: ResultResourceCreateInput) => {
        creates += 1;
        const snapshot = await api.create(input);
        return transform(snapshot);
      }) as ResultResourceApi["create"];
      const writer = createProviderArtifactResultResourceWriterV1({ resources: { create } });
      await expectCodeAsync(() => writer.create({ schemaVersion: 1, artifact }), "RECONCILIATION_REQUIRED");
      expect(creates).toBe(1);
      expect(store.acquisitions.value).toBe(1);
      expect(accessorReads).toBe(0);
    }

    const cloneDescriptor = Object.getOwnPropertyDescriptor(globalThis, "structuredClone");
    {
      const { api, store } = productionResourceService();
      let creates = 0;
      const create = (async (input: ResultResourceCreateInput) => {
        creates += 1;
        const snapshot = await api.create(input);
        Object.defineProperty(globalThis, "structuredClone", { configurable: true, writable: true, value: undefined });
        return snapshot;
      }) as ResultResourceApi["create"];
      const writer = createProviderArtifactResultResourceWriterV1({ resources: { create } });
      try {
        await expectCodeAsync(() => writer.create({ schemaVersion: 1, artifact }), "RECONCILIATION_REQUIRED");
      } finally {
        if (cloneDescriptor) Object.defineProperty(globalThis, "structuredClone", cloneDescriptor);
        else Reflect.deleteProperty(globalThis, "structuredClone");
      }
      expect(creates).toBe(1);
      expect(store.acquisitions.value).toBe(1);
    }
  });
});

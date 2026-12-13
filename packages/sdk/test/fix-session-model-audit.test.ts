import { sessionCommands } from "../src/session/core/index.js";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { createResourceLifecycle, createResourceStore } from "../src/resource/core/index.js";
import {
  buildExport,
  collectRun,
  createPrologueError,
  createRuntime,
  parseDocument,
  planRewind,
  readExport,
  repairArguments,
  type ContextCompactor,
  type DocumentParser,
  type ModelEvent,
  type PrologueError,
  type PrologueHost,
  type ProtocolAdapter,
  type RewindWorkspacePort,
} from "../src/index.js";
import type { CheckpointSummary, HostStorage } from "../src/host/core/index.js";
import { createFunctionEngine, createFunctionRegistry } from "../src/function/core/index.js";
import { mintRef, redactPublicText } from "../src/kernel/core/index.js";
import { createUsageLedger } from "../src/model/core/index.js";
import { createModelResponses } from "../src/model/core/model-response.js";
import { createImageSurface } from "../src/model/core/image-surface.js";
import { createAnthropicCompatibleParser } from "../src/model/plugin/anthropic-compatible.js";
import { createOpenAICompatibleParser } from "../src/model/plugin/openai-compatible.js";
import { OPENAI_TRANSCRIPTIONS } from "../src/model/plugin/openai-speech.js";
import { OPENAI_IMAGES } from "../src/model/plugin/openai-images.js";
import { BUILT_IN_ADAPTERS } from "../src/model/plugin/registry.js";
import { buildMultipart } from "../src/model/plugin/multipart.js";
import { createStoredPublishedResources } from "../src/resource/core/index.js";
import { ScopedStorage } from "../src/runtime/core/index.js";
import { createSessionLifecycle, searchSessions, startRun } from "../src/session/core/index.js";
import { entryData } from "../src/session/core/entries.js";
import { deserializeEvents, serializeEvents } from "../src/session/core/export.js";
import { readEntries, readLedger, RUN_BLOCK_KIND, RUN_KIND, SESSION_KIND } from "../src/session/core/records.js";
import {
  listSessionRunRecords,
  persistRunStart,
  purgeSessionRunRecords,
  scanSessionRuns,
  readUnfinishedRun,
  RunBlockJournal,
} from "../src/session/core/run-journal.js";
import { createMemoryHost, MemoryStorage } from "../src/testing/api/index.js";

const APP = { appId: "prologue.audit-fix", appVersion: "0.1.0" };
const IDENTITY = { app: APP, ownerSubjectId: "owner-1", runtimeInstanceId: "rt-1" };
const ONE_PIXEL_PNG_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=";
const OPENAI_ADAPTER = BUILT_IN_ADAPTERS.find((one) => one.protocol === "openai-compatible")!;

function scoped(backing: HostStorage = new MemoryStorage()): ScopedStorage {
  return new ScopedStorage(backing, IDENTITY);
}

function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

async function failure(work: () => Promise<unknown>): Promise<PrologueError> {
  try {
    await work();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected failure");
}

function syncFailure(work: () => unknown): PrologueError {
  try {
    work();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("Expected failure");
}

describe("P0-14: session run-journal belongsToSession dot-prefix isolation", () => {
  it("does not list or purge runs belonging to session 's.1' when operating on session 's'", async () => {
    const store = scoped();
    await persistRunStart({
      store,
      sessionId: "s",
      runId: "r0",
      startedAtMs: 1,
      events: [{ type: "prompt", role: "user", text: "from s", atMs: 1 }],
      assertBeforeAccept: undefined,
      assertMutable: undefined,
    });
    await persistRunStart({
      store,
      sessionId: "s.1",
      runId: "r1",
      startedAtMs: 2,
      events: [{ type: "prompt", role: "user", text: "from s.1", atMs: 2 }],
      assertBeforeAccept: undefined,
      assertMutable: undefined,
    });
    // Also seed a corrupt-metadata record with prefix "s." to verify fallback still cleans it up.
    await store.commit({
      kind: RUN_KIND,
      id: "s.corrupt",
      expectedVersion: 0,
      metadata: { broken: true },
      secureBody: bytes("{}"),
    });

    const listedS = await listSessionRunRecords(store, "s");
    expect(listedS.map((one) => one.id).sort()).toEqual(["s.corrupt", "s.r0"]);

    await purgeSessionRunRecords(store, await scanSessionRuns(store, new Set(["s"])), "s", () => undefined);
    expect(await store.get({ kind: RUN_KIND, id: "s.r0" })).toBeUndefined();
    expect(await store.get({ kind: RUN_KIND, id: "s.corrupt" })).toBeUndefined();
    const survivor = await store.get({ kind: RUN_KIND, id: "s.1.r1" });
    expect(survivor).toBeDefined();
    expect(survivor?.tombstoned).toBe(false);
  });
});

describe("P0-15: function execute idempotency scope, validation order, and bounded ledger", () => {
  it("isolates the same idempotencyKey across distinct contractRef.id values and validates circular/BigInt input before fingerprinting", async () => {
    const registry = createFunctionRegistry();
    const validators = {
      validateInput(value: unknown) {
        if (
          typeof value !== "object" ||
          value === null ||
          typeof (value as { value?: unknown }).value !== "string"
        ) {
          return { ok: false as const, why: "value must be a string" };
        }
        return { ok: true as const };
      },
      validateOutput(value: unknown) {
        if (
          typeof value !== "object" ||
          value === null ||
          typeof (value as { echoed?: unknown }).echoed !== "string"
        ) {
          return { ok: false as const, why: "echoed must be a string" };
        }
        return { ok: true as const };
      },
    };
    const alpha = registry.register({ id: "fn-alpha", version: 1, label: "alpha", validators });
    const beta = registry.register({ id: "fn-beta", version: 1, label: "beta", validators });

    let calls = 0;
    const engine = createFunctionEngine({
      registry,
      call: async ({ text }) => {
        calls += 1;
        return {
          runRef: mintRef("run", `fn-run-${calls}`),
          text: JSON.stringify({ echoed: text }),
          terminal: { type: "completed" },
        };
      },
    });
    const credRef = mintRef("credential", "cred-1");
    const common = {
      protocol: "openai-compatible" as const,
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: credRef,
    };

    const first = await engine.run({
      ...common,
      contractRef: alpha.ref,
      input: { value: "hello" },
      idempotencyKey: "shared-key",
      prompt: () => "alpha-out",
    });
    const second = await engine.run({
      ...common,
      contractRef: beta.ref,
      input: { value: "world" },
      idempotencyKey: "shared-key",
      prompt: () => "beta-out",
    });
    const replayA = await engine.run({
      ...common,
      contractRef: alpha.ref,
      input: { value: "hello" },
      idempotencyKey: "shared-key",
      prompt: () => "should-not-run",
    });

    expect(calls).toBe(2);
    expect(first.output).toEqual({ echoed: "alpha-out" });
    expect(second.output).toEqual({ echoed: "beta-out" });
    expect(replayA.output).toEqual({ echoed: "alpha-out" });
    expect(replayA.replayed).toBe(true);

    // Same contract + same key + different input still conflicts.
    const conflict = await failure(() =>
      engine.run({
        ...common,
        contractRef: alpha.ref,
        input: { value: "different" },
        idempotencyKey: "shared-key",
      }),
    );
    expect(conflict.code).toBe("FUNCTION_IDEMPOTENCY_CONFLICT");

    // Circular input throws FUNCTION_INPUT_INVALID (never raw TypeError / RangeError).
    const circular: Record<string, unknown> = { value: "ok" };
    circular["self"] = circular;
    const circularErr = await failure(() =>
      engine.run({
        ...common,
        contractRef: alpha.ref,
        input: circular,
        idempotencyKey: "circ-key",
      }),
    );
    expect(circularErr.code).toBe("FUNCTION_INPUT_INVALID");

    // BigInt input throws FUNCTION_INPUT_INVALID (never raw TypeError from JSON.stringify).
    const bigIntErr = await failure(() =>
      engine.run({
        ...common,
        contractRef: alpha.ref,
        input: { value: "ok", extra: 42n },
        idempotencyKey: "bigint-key",
      }),
    );
    expect(bigIntErr.code).toBe("FUNCTION_INPUT_INVALID");
  });
});

describe("P1-01 & P1-02: SSE parser single-terminal guard, Anthropic empty deltas, OpenAI control/refusal/tool IDs", () => {
  it("Anthropic parser never emits completed after fail() and preserves thinking signature across empty deltas", () => {
    const events: ModelEvent[] = [];
    const parser = createAnthropicCompatibleParser((event) => events.push(event));
    parser.push(
      'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}\n\n' +
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":""}}\n\n' +
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"step 1"}}\n\n' +
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"sig-abc"}}\n\n' +
        'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n' +
        'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}\n\n' +
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":""}}\n\n' +
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"answer"}}\n\n' +
        'event: content_block_stop\ndata: {"type":"content_block_stop","index":1}\n\n' +
        'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"}}\n\n' +
        'event: message_stop\ndata: {"type":"message_stop"}\n\n',
    );
    parser.finish("completed");

    expect(events.some((one) => one.type === "unknown")).toBe(false);
    expect(parser.nativeContent?.()).toEqual([
      { type: "thinking", thinking: "step 1", signature: "sig-abc" },
      { type: "text", text: "answer" },
    ]);

    // Error frame in trailing line without newline followed by finish("completed") emits ONLY one terminal event.
    const errEvents: ModelEvent[] = [];
    const errParser = createAnthropicCompatibleParser((event) => errEvents.push(event));
    errParser.push('event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"busy"}}');
    errParser.finish("completed");
    const terminals = errEvents.filter((one) => one.type === "failed" || one.type === "completed");
    expect(terminals.map((one) => one.type)).toEqual(["failed"]);
  });

  it("OpenAI parser ignores standard empty opening frames, respects delta.refusal, mints unique tool IDs, and stays closed after fail()", () => {
    // 1. Standard initial frame + duplicate-name parallel tool calls without IDs + colliding explicit ID
    const toolEvents: ModelEvent[] = [];
    const toolParser = createOpenAICompatibleParser((event) => toolEvents.push(event));
    toolParser.push(
      'data: {"choices":[{"index":0,"delta":{"role":"assistant","content":"","refusal":null}}]}\n' +
        'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"name":"read","arguments":"{\\"path\\":\\"a.ts\\"}"}}]}}]}\n' +
        'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":1,"function":{"name":"read","arguments":"{\\"path\\":\\"b.ts\\"}"}}]}}]}\n' +
        'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":2,"id":"tool-2","function":{"name":"read","arguments":"{\\"path\\":\\"c.ts\\"}"}}]}}]}\n' +
        'data: {"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}\n' +
        "data: [DONE]\n",
    );
    toolParser.finish("completed");

    expect(toolEvents.some((one) => one.type === "unknown")).toBe(false);
    const calls = toolEvents.filter(
      (one): one is Extract<ModelEvent, { type: "tool-call" }> => one.type === "tool-call",
    );
    expect(calls).toHaveLength(3);
    expect(new Set(calls.map((one) => one.call.id)).size).toBe(3);

    // 2. delta.refusal followed by finish_reason:"stop" must fail with MODEL_REFUSED
    const refusalEvents: ModelEvent[] = [];
    const refusalParser = createOpenAICompatibleParser((event) => refusalEvents.push(event));
    refusalParser.push(
      'data: {"choices":[{"index":0,"delta":{"role":"assistant","content":null,"refusal":"Cannot comply"}}]}\n' +
        'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n' +
        "data: [DONE]\n",
    );
    refusalParser.finish("completed");
    const refusalTerminal = refusalEvents.filter((one) => one.type === "failed" || one.type === "completed");
    expect(refusalTerminal).toHaveLength(1);
    expect(refusalTerminal[0]?.type).toBe("failed");
    if (refusalTerminal[0]?.type === "failed") {
      expect(refusalTerminal[0].error.code).toBe("MODEL_REFUSED");
    }

    // 3. Error frame followed by [DONE] and finish("completed") emits ONLY failed
    const errEvents: ModelEvent[] = [];
    const errParser = createOpenAICompatibleParser((event) => errEvents.push(event));
    errParser.push('data: {"error":{"message":"upstream down"}}\ndata: [DONE]');
    errParser.finish("completed");
    const errTerminals = errEvents.filter((one) => one.type === "failed" || one.type === "completed");
    expect(errTerminals.map((one) => one.type)).toEqual(["failed"]);
  });
});

describe("P1-03: single-shot Run recordUsage exception safety & reveal() subscriber isolation", () => {
  it("reaches terminal state even when usage.record() and readClock() throw on success and failure paths, and isolates throwing subscribers", async () => {
    const baseHost = createMemoryHost({
      network: { model: true },
      script: {
        frames: [
          'data: {"choices":[{"index":0,"delta":{"content":"hello"}}]}\n',
          'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n',
          "data: [DONE]\n",
        ],
      },
    });
    let clockCalls = 0;
    const host: PrologueHost = {
      ...baseHost,
      readClock: async () => {
        clockCalls += 1;
        if (clockCalls > 1) throw new Error("clock unavailable after execution");
        return baseHost.readClock();
      },
    };
    const throwingUsage = {
      ...createUsageLedger(),
      record: () => {
        throw new Error("usage storage failed");
      },
    };
    const cred = await baseHost.writeCredential({
      label: "k",
      secret: { plaintext: bytes("sk-test") },
    });
    const run = startRun({
      host,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "hi" }],
      },
      runRef: mintRef("run", "r-usage-err"),
      selectAdapter: () => OPENAI_ADAPTER,
      bindAttachments: () => ({ wire: [], substitutions: [] }),
      assertBindable: () => undefined,
      usage: throwingUsage,
      startedAtMs: 1,
      onTerminal: () => undefined,
    });

    const seenByGood: ModelEvent[] = [];
    run.subscribe((event) => {
      if (event.type === "text-delta") {
        throw new Error("bad subscriber");
      }
    });
    const done = new Promise<void>((resolve) => {
      run.subscribe((event) => {
        seenByGood.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });

    await done;
    expect(run.state).toBe("completed");
    expect(seenByGood.some((one) => one.type === "text-delta" && one.text === "hello")).toBe(true);
    expect(seenByGood.at(-1)?.type).toBe("completed");

    // Catch path: executeModelNetwork throws AFTER streaming a chunk AND usage.record() throws -> must still reach "failed".
    const failingHost: PrologueHost = {
      ...baseHost,
      prepareModelNetwork: async () => ({ id: "h-fail" }),
      executeModelNetwork: async ({ onFrame }) => {
        onFrame('data: {"choices":[{"index":0,"delta":{"content":"partial"}}]}\n');
        throw createPrologueError("MODEL_NETWORK_FAILED", "connection dropped");
      },
      inspectModelNetwork: async () => ({ dispatched: true, status: "failed", retryable: false, retryAfterMs: undefined }),
    };
    const failedRun = startRun({
      host: failingHost,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "hi" }],
      },
      runRef: mintRef("run", "r-usage-catch-err"),
      selectAdapter: () => OPENAI_ADAPTER,
      bindAttachments: () => ({ wire: [], substitutions: [] }),
      assertBindable: () => undefined,
      usage: throwingUsage,
      startedAtMs: 1,
      onTerminal: () => undefined,
    });
    const failedTerminal = await new Promise<ModelEvent>((resolve) => {
      failedRun.subscribe((event) => {
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve(event);
        }
      });
    });
    expect(failedRun.state).toBe("failed");
    expect(failedTerminal.type).toBe("failed");
  });
});

describe("P1-04: Session serialized RMW updates & refresh() synchronization across handles", () => {
  it("preserves all concurrent updateMetadata and noteRewound writes and syncs handles on refresh()", async () => {
    const host = createMemoryHost({
      network: { model: true },
      script: {
        frames: [
          'data: {"choices":[{"index":0,"delta":{"reasoning_content":"hidden thought","content":"visible reply"}}]}\n',
          "data: [DONE]\n",
        ],
      },
    });
    const runtime = await createRuntime({ app: APP, host, network: { model: true } });
    try {
      const a = await runtime.sessions.create();
      const b = (await runtime.sessions.open(a.ref))!;
      expect(b).toBeDefined();

      // Concurrent metadata patches must not drop each other.
      await Promise.all([
        a.updateMetadata({ tags: ["alpha"] }),
        b.updateMetadata({ favorite: true }),
        a.updateMetadata({ title: "shared" }),
      ]);
      const meta = await b.metadata();
      expect(meta.tags).toEqual(["alpha"]);
      expect(meta.favorite).toBe(true);
      expect(meta.title).toBe("shared");

      // Concurrent noteRewound calls must retain every record.
      await Promise.all([
        sessionCommands(a).rewind(10, async () => ({ target: { run: { kind: "run", id: "r1", revision: 1 }, seq: 0 }, restored: ["a.ts"], view: [] })),
        sessionCommands(b).rewind(20, async () => ({ target: { run: { kind: "run", id: "r2", revision: 1 }, seq: 0 }, restored: ["b.ts"], view: [] })),
      ]);
      const rewinds = await a.rewinds();
      expect(rewinds.map((one) => one.runId).sort()).toEqual(["r1", "r2"]);

      // Handle A adopts a run and enables privacy; Handle B must observe both via refresh().
      await sessionCommands(a).adoptRun(mintRef("run", "r-synced"), [
        { type: "prompt", role: "user", text: "hi", atMs: 1 },
        { type: "text-delta", text: "ok" },
        { type: "completed" },
      ]);
      await a.updateMetadata({ privacy: true });

      expect((await b.terminalRuns()).map((one) => one.id)).toEqual(["r-synced"]);
      const entry = await b.appendEntry({ key: "note", data: { seen: true }, about: { run: mintRef("run", "r-synced") } });
      expect(entry.about?.run.id).toBe("r-synced");

      // Starting a run on handle B picks up privacy:true from handle A via refresh().
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: bytes("sk-x") } });
      const run = await b.startRun({
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "check" }],
      });
      const observed: ModelEvent[] = [];
      await new Promise<void>((resolve) => {
        run.subscribe((event) => {
          observed.push(event);
          if (event.type === "completed" || event.type === "failed") resolve();
        });
      });
      expect(observed.some((one) => one.type === "reasoning-delta")).toBe(false);
      expect(observed.some((one) => one.type === "text-delta" && one.text === "visible reply")).toBe(true);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("P1-05 & P3-10: ResourceStore revoke/expireAt/publishDurable/openStagedBytes/gc/parseDocument", () => {
  it("revoke syncs lifecycle to purged and persists snapshot; expireAt refuses revoked/purged/orphan refs", async () => {
    const savedSnapshots: unknown[] = [];
    let next = 0;
    const store = createResourceStore(
      () => `res-${(next += 1)}`,
      undefined,
      {
        load: async () => undefined,
        save: async (snapshot) => {
          savedSnapshots.push(snapshot);
        },
      },
    );
    const s1 = store.stage({ mediaKind: "text", byteLength: 3, label: "a" });
    s1.write(bytes("abc"));
    const h1 = s1.publish();
    store.expireAt(h1.ref, 100);
    await store.settle();

    await store.revoke(h1.ref);
    await store.settle();
    expect(store.lifeOf(h1.ref, 0)?.state).toBe("purged");
    expect(syncFailure(() => store.assertUsable(h1.ref, 0)).code).toBe("RESOURCE_NOT_PUBLISHED");
    expect(syncFailure(() => store.expireAt(h1.ref, 9999)).code).toBe("RESOURCE_NOT_PUBLISHED");
    expect(savedSnapshots.at(-1)).toEqual({ edges: [], originals: [], expiries: [] });

    // Orphan discarded stage cannot be revived by expireAt.
    const orphan = store.stage({ mediaKind: "text", byteLength: 2, label: "orphan" });
    orphan.discard();
    expect(syncFailure(() => store.expireAt(orphan.ref, 500)).code).toBe("RESOURCE_NOT_PUBLISHED");
  });

  it("publishDurable releases full bytes from in-memory map while remaining readable via readChunk", async () => {
    const storage = new MemoryStorage();
    const store = createResourceStore(
      () => "dur-1",
      undefined,
      undefined,
      createStoredPublishedResources(storage, 4),
    );
    const stage = store.stage({ mediaKind: "text", byteLength: 8, label: "durable" });
    stage.write(bytes("abcdefgh"));
    const handle = await stage.publishDurable();

    expect(syncFailure(() => store.read(handle.ref, 0)).code).toBe("RESOURCE_HOST_BACKED");
    const first = await store.readChunk(handle.ref, 0, 4);
    expect(new TextDecoder().decode(first.bytes)).toBe("abcd");
    expect(first.done).toBe(false);
    const second = await store.readChunk(handle.ref, 4, 4);
    expect(new TextDecoder().decode(second.bytes)).toBe("efgh");
    expect(second.done).toBe(true);
  });

  it("concurrent declared stage() accounts for openStagedBytes, gc serializes collect(), and parseDocument enforces maxBytes", async () => {
    let id = 0;
    const store = createResourceStore(() => `cap-${(id += 1)}`, {
      maxBytes: 10,
      maxChunkBytes: 10,
      maxOpenStages: 4,
      maxTotalBytes: 12,
    });
    const first = store.stage({ mediaKind: "text", byteLength: 8, label: "first" });
    expect(syncFailure(() => store.stage({ mediaKind: "text", byteLength: 5, label: "second" })).code).toBe(
      "RESOURCE_CAPACITY_FULL",
    );
    first.discard();

    // Concurrent collect() must not double-purge the same resource.
    const life = createResourceLifecycle();
    const ref = mintRef("resource", "gc-1");
    life.track(ref, { expiresAtMs: 10 });
    life.lease({ ref, holder: "old", expiresAtMs: 20 });
    let purgeCalls = 0;
    const [r1, r2] = await Promise.all([
      life.collect({
        nowMs: 100,
        purge: async () => {
          purgeCalls += 1;
          await new Promise((resolve) => setTimeout(resolve, 15));
        },
      }),
      life.collect({
        nowMs: 100,
        purge: async () => {
          purgeCalls += 1;
        },
      }),
    ]);
    expect(purgeCalls).toBe(1);
    expect(r1.purged.length + r2.purged.length).toBe(1);

    // parseDocument enforces limits.maxBytes before invoking parser.
    let parserCalled = false;
    const parser: DocumentParser = {
      mediaTypes: ["text/plain"],
      parse: async () => {
        parserCalled = true;
        return { text: "ok" };
      },
    };
    const over = await failure(() =>
      parseDocument({
        parser,
        bytes: new Uint8Array(16),
        mediaType: "text/plain",
        limits: { maxChars: 100, maxBytes: 8 },
      }),
    );
    expect(over.code).toBe("RESOURCE_LIMIT_EXCEEDED");
    expect(parserCalled).toBe(false);
  });
});

describe("P1-16: bounded timeout in model-response & image-surface", () => {
  it("handles huge timeoutMs (> 2^31-1) without RangeError and maps timeout to MODEL_NETWORK_FAILED", async () => {
    const base = createMemoryHost({ network: { model: true } });
    const cred = await base.writeCredential({ label: "k", secret: { plaintext: bytes("sk-x") } });

    const okHost: PrologueHost = {
      ...base,
      prepareModelNetwork: async () => ({ id: "h1" }),
      executeModelNetwork: async ({ onResponse, onBytes }) => {
        onResponse?.({ status: 200, contentType: "application/json" });
        onBytes?.(bytes(JSON.stringify({ data: [{ b64_json: ONE_PIXEL_PNG_B64 }] })));
        return "completed";
      },
      cancelModelNetwork: async () => undefined,
      inspectModelNetwork: async () => ({ dispatched: true, status: "completed", retryable: false, retryAfterMs: undefined }),
    };

    const responses = createModelResponses(okHost);
    const res = await responses.request({
      channel: "model",
      endpoint: "https://api.example.com/v1/test",
      credentialRef: cred.ref,
      authScheme: "bearer",
      extraHeaders: {},
      body: bytes("{}"),
      timeoutMs: 1e15,
    });
    expect(new TextDecoder().decode(res.bytes)).toContain(ONE_PIXEL_PNG_B64);

    // Image surface with huge timeoutMs succeeds cleanly without RangeError.
    const resourceStore = createResourceStore(() => "img-1");
    const surface = createImageSurface({
      responses,
      resources: {
        assertUsable: (ref, atMs) => resourceStore.assertUsable(ref, atMs),
        readAllBytes: async () => new Uint8Array(0),
        stage: (spec) => resourceStore.stage(spec),
        revoke: (ref) => resourceStore.revoke(ref),
      },
      usage: createUsageLedger(),
      selectAdapter: () => OPENAI_IMAGES,
      assertReady: () => undefined,
      defaultTimeoutMs: 1e15,
      limits: { maxImages: 4, maxImageBytes: 1024 * 1024, maxResponseBytes: 1024 * 1024 },
    });
    const receipt = await surface.generate({
      protocol: "openai-images",
      endpoint: "https://api.example.com/v1/images/generations",
      credentialRef: cred.ref,
      model: "gpt-image-1",
      prompt: "pixel",
      timeoutMs: 1e15,
    });
    expect(receipt.images).toHaveLength(1);

    // Short timeout produces PrologueError("MODEL_NETWORK_FAILED"), not bare DOMException.
    const slowResponses = createModelResponses({
      ...base,
      prepareModelNetwork: async () => ({ id: "h-slow" }),
      executeModelNetwork: async () => await new Promise(() => undefined),
      cancelModelNetwork: async () => undefined,
      inspectModelNetwork: async () => ({ dispatched: true, status: "failed", retryable: false, retryAfterMs: undefined }),
    });
    const timedOut = await failure(() =>
      slowResponses.request({
        channel: "model",
        endpoint: "https://api.example.com/v1/test",
        credentialRef: cred.ref,
        authScheme: "bearer",
        extraHeaders: {},
        body: bytes("{}"),
        timeoutMs: 25,
      }),
    );
    expect(timedOut.code).toBe("MODEL_NETWORK_FAILED");
  });
});

describe("P1-17: planRewind delta merging / steer-withdrawn / mid-run checkpoint boundary & forkSession anchor scope", () => {
  it("merges text-deltas, skips/rejects withdrawn steers, and bounds mid-run steer checkpoints", async () => {
    const run1 = mintRef("run", "r1");
    const events: ModelEvent[] = [
      { type: "prompt", role: "user", text: "opening", atMs: 100 },
      { type: "text-delta", text: "Hel" },
      { type: "text-delta", text: "lo" },
      { type: "turn-changes", turn: 0, changes: [{ path: "a.ts", byteLength: 2, digest: "d1", checkpointId: "cp-before" }] },
      { type: "prompt", role: "user", text: "withdrawn msg", atMs: 150, steerId: "st-gone" },
      { type: "steer-withdrawn", steerId: "st-gone" },
      { type: "prompt", role: "user", text: "mid steer", atMs: 200, steerId: "st-keep" },
      { type: "text-delta", text: "Par" },
      { type: "text-delta", text: "t2" },
      { type: "turn-changes", turn: 1, changes: [{ path: "b.ts", byteLength: 2, digest: "d2", checkpointId: "cp-after" }] },
      { type: "completed" },
    ];

    // Cannot target withdrawn steer.
    const badTarget = await failure(() =>
      planRewind({
        ledgers: [{ run: run1, events }],
        sessionId: "s1",
        target: { run: run1, seq: 4 },
        scope: "conversation-only",
      }),
    );
    expect(badTarget.code).toBe("SESSION_REWIND_TARGET_INVALID");

    const checkpoints: CheckpointSummary[] = [
      { checkpointId: "cp-before", sessionId: "s1", runId: "r1", paths: ["a.ts"], takenAtMs: 120 },
      { checkpointId: "cp-after", sessionId: "s1", runId: "r1", paths: ["b.ts"], takenAtMs: 220 },
    ];
    const workspace: RewindWorkspacePort = {
      checkpoints: async () => checkpoints,
      previewRewind: async (id) => ({
        checkpointId: id,
        sessionId: "s1",
        runId: "r1",
        fingerprint: `fp-${id}`,
        files: [{ path: id === "cp-before" ? "a.ts" : "b.ts", current: "cur", restored: "old" }],
      }),
      rewind: async () => ({ restored: [] }),
    };

    const plan = await planRewind({
      ledgers: [{ run: run1, events }],
      sessionId: "s1",
      target: { run: run1, seq: 6 },
      workspace,
    });
    // Merged text-deltas ("Hello"), skipped withdrawn steer, included mid steer.
    expect(plan.view).toEqual([
      { role: "user", text: "opening" },
      { role: "assistant", text: "Hello" },
      { role: "user", text: "mid steer" },
    ]);
    // Merged dropped assistant message ("Part2") counts as 1 message, not 2 deltas.
    expect(plan.droppedMessages).toBe(1);
    // Only cp-after (not cp-before!) is scheduled for rewind.
    expect(plan.checkpoints.map((one) => one.checkpointId)).toEqual(["cp-after"]);
  });

  it("forkSession anchored summary only reads inherited runs, passes user prompts in instructions, and inheritance:none never leaks", async () => {
    const seenInputs: Parameters<ContextCompactor>[0][] = [];
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      slots: {
        "context-compaction": {
          implementation: "test",
          version: "1.0.0",
          impl: async (input) => {
            seenInputs.push(input);
            return "anchored-summary";
          },
        },
      },
    });
    try {
      const parent = await runtime.sessions.create();
      const r1 = mintRef("run", "r1");
      const r2 = mintRef("run", "r2");
      await sessionCommands(parent).adoptRun(r1, [
        { type: "prompt", role: "user", text: "first question", atMs: 1 },
        { type: "text-delta", text: "first answer" },
        { type: "completed" },
      ]);
      await sessionCommands(parent).adoptRun(r2, [
        { type: "prompt", role: "user", text: "FUTURE SECRET QUESTION", atMs: 2 },
        { type: "text-delta", text: "FUTURE SECRET ANSWER" },
        { type: "completed" },
      ]);

      const anchored = await parent.fork({ inheritance: "anchored", anchor: r1, summarise: true });
      expect(anchored.receipt.summary).toBe("anchored-summary");
      expect(seenInputs).toHaveLength(1);
      expect(JSON.stringify(seenInputs[0])).not.toContain("FUTURE SECRET");
      expect(seenInputs[0]?.older.map((one) => one.text)).toEqual(["first answer"]);
      expect(seenInputs[0]?.instructions).toEqual(["first question"]);

      const noneFork = await parent.fork({ inheritance: "none", summarise: true });
      expect(noneFork.receipt.summary).toBeUndefined();
      expect(seenInputs).toHaveLength(1);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("P2-02: kernel redact stateless across repeated calls", () => {
  it("consistently redacts secrets and OS paths across repeated invocations", () => {
    const sample = "Bearer sk-1234567890abcdef123456 at /Users/alice/secret.txt";
    const first = redactPublicText(sample);
    const second = redactPublicText(sample);
    expect(first).toBe(second);
    expect(first).not.toContain("sk-1234567890abcdef123456");
    expect(first).not.toContain("/Users/alice/secret.txt");
  });
});

describe("P3-09, P3-10, P3-11: entries, search, export, multipart/speech/repair, records/journal/purge/collectRun", () => {
  it("entries.ts handles cross-realm plain objects while rejecting cycles and deep nesting", () => {
    const crossRealm = vm.runInNewContext("({ nested: { ok: true } })") as { nested: { ok: boolean } };
    expect(entryData({ key: "k", data: crossRealm }, { maxEntries: 10, maxEntryBytes: 1024 })).toEqual({
      nested: { ok: true },
    });

    const cyclic: Record<string, unknown> = {};
    cyclic["self"] = cyclic;
    expect(
      syncFailure(() => entryData({ key: "k", data: cyclic as never }, { maxEntries: 10, maxEntryBytes: 1024 })).code,
    ).toBe("SESSION_ENTRY_INVALID");

    let deep: Record<string, unknown> = { leaf: 1 };
    for (let i = 0; i < 70; i += 1) deep = { child: deep };
    expect(
      syncFailure(() => entryData({ key: "k", data: deep as never }, { maxEntries: 10, maxEntryBytes: 1024 })).code,
    ).toBe("SESSION_ENTRY_INVALID");
  });

  it("search.ts clamps NaN bounds, reports damaged pages, and isolates corrupt session records in finish()", async () => {
    const base = new MemoryStorage();
    const lifecycle = createSessionLifecycle();
    let getCalls = 0;
    const backing: HostStorage = {
      get: async (input) => {
        if (input.kind.endsWith(`~${SESSION_KIND}`) && input.id === "s-corrupt-late") {
          getCalls += 1;
          if (getCalls >= 1) {
            return {
              kind: input.kind,
              id: input.id,
              version: 2,
              tombstoned: false,
              hasSecureBody: true,
              updatedAtMs: 1,
              metadata: { state: 12345 },
            };
          }
        }
        return base.get(input);
      },
      list: async (input) => {
        const page = await base.list(input);
        return input.kind.endsWith(`~${SESSION_KIND}`)
          ? { ...page, damaged: ["s-damaged-envelope"] }
          : page;
      },
      commit: (input) => base.commit(input),
      commitBatch: (inputs) => base.commitBatch(inputs),
      remove: (input) => base.remove(input),
      purge: (input) => base.purge(input),
      discard: (input) => base.discard(input),
      readSecure: (input) => base.readSecure(input),
    };
    const store = scoped(backing);

    await store.commit({
      kind: SESSION_KIND,
      id: "s-corrupt-late",
      expectedVersion: 0,
      metadata: { state: "active", runs: ["r1"] },
      secureBody: bytes("{}"),
    });
    await store.commit({
      kind: RUN_KIND,
      id: "s-corrupt-late.r1",
      expectedVersion: 0,
      metadata: { sessionId: "s-corrupt-late", runId: "r1", state: "completed" },
      secureBody: bytes(
        serializeEvents([
          { type: "prompt", role: "user", text: "needle word", atMs: 1 },
          { type: "completed" },
        ]),
      ),
    });

    const report = await searchSessions(
      { store, captureSession: lifecycle.capture },
      { text: "needle", limit: Number.NaN, excerptChars: Number.NaN },
    );
    expect(report.hits).toEqual([]);
    const unreadableIds = report.unreadable.map((one) => one.session.id).sort();
    expect(unreadableIds).toEqual(["s-corrupt-late", "s-damaged-envelope"]);
  });

  it("export.ts redacts object keys and avoids reviving __error inside tool-call inputs", () => {
    const exported = buildExport({
      sessionId: "s1",
      runs: [
        {
          runId: "r1",
          events: [
            {
              type: "tool-call",
              call: {
                id: "c1",
                name: "inspect",
                input: { "/Users/alice/private.env": "ok", "sk-1234567890abcdef123456": "v" },
              },
            },
            { type: "completed" },
          ],
        },
      ],
      entries: [
        {
          seq: 1,
          atMs: 1,
          key: "app.marker",
          data: { "/Users/alice/private.env": "val" },
        },
      ],
    });
    const serializedExport = JSON.stringify(exported);
    expect(serializedExport).not.toContain("/Users/alice/private.env");
    expect(serializedExport).not.toContain("sk-1234567890abcdef123456");
    expect(exported.entries?.[0]?.key).toBe("app.marker");

    // deserializeEvents must not turn a tool-call input object containing __error:true into an Error instance.
    const serialized = serializeEvents([
      {
        type: "tool-call",
        call: { id: "c1", name: "echo", input: { payload: { __error: true, name: "Fake", message: "not-an-error" } } },
      },
      { type: "failed", error: createPrologueError("MODEL_NETWORK_FAILED", "real failure") },
    ]);
    const restored = deserializeEvents(serialized);
    const toolCall = restored[0];
    expect(toolCall?.type).toBe("tool-call");
    if (toolCall?.type === "tool-call") {
      expect(toolCall.call.input["payload"] instanceof Error).toBe(false);
      expect(toolCall.call.input["payload"]).toEqual({ __error: true, name: "Fake", message: "not-an-error" });
    }
    const failed = restored[1];
    expect(failed?.type).toBe("failed");
    if (failed?.type === "failed") {
      expect(failed.error instanceof Error).toBe(true);
      expect(failed.error.code).toBe("MODEL_NETWORK_FAILED");
    }
    expect(syncFailure(() => deserializeEvents("{not-json")).code).toBe("RUN_NOT_REPLAYABLE");
  });

  it("multipart escapes headers & avoids binary boundary collisions; speech sanitizes extension; repair combines fence + trailing comma", () => {
    const payload = bytes("binary-contains-prologue-0-boundary-inside");
    const built = buildMultipart([
      { name: 'field"\r\nX-Inject: 1', value: "val" },
      {
        name: "file",
        value: {
          bytes: payload,
          filename: 'a"\r\nb.bin',
          mediaType: "application/octet-stream\r\nX-Evil: yes",
        },
      },
    ]);
    const bodyText = new TextDecoder().decode(built.bytes);
    expect(built.contentType).not.toContain("prologue-0-boundary");
    expect(bodyText).not.toContain("\r\nX-Inject:");
    expect(bodyText).not.toContain("\r\nX-Evil:");
    expect(bodyText).toContain('filename="a%22%0D%0Ab.bin"');

    const speechBody = OPENAI_TRANSCRIPTIONS.buildBody({
      request: { model: "whisper-1", audio: mintRef("resource", "r1") },
      audio: { bytes: bytes("abc"), mediaType: 'audio/x-wav;foo="\r\nInject: 1' },
    });
    const speechText = new TextDecoder().decode(speechBody.bytes);
    expect(speechText).toContain('filename="audio.wav"');
    expect(speechText).not.toContain("\r\nInject:");

    expect(repairArguments('```JSON\n{"path": "a.ts", "items": [1, 2,],}\n```')).toEqual({
      path: "a.ts",
      items: [1, 2],
    });
  });

  it("records.ts guards missing state & bad entries JSON, run-journal returns post-fold record, previewPurge counts resources, collectRun preserves surrogate pairs", async () => {
    const store = scoped();
    // 1. Missing metadata.state in RUN_KIND must NOT be treated as terminal/replayable.
    await store.commit({
      kind: RUN_KIND,
      id: "s1.missing-state",
      expectedVersion: 0,
      metadata: { sessionId: "s1", runId: "missing-state" },
      secureBody: bytes(serializeEvents([{ type: "completed" }])),
    });
    expect(await readLedger(store, "s1", "missing-state")).toBeUndefined();

    // 2. Malformed entries JSON throws SESSION_LEDGER_COMMIT_FAILED (not raw SyntaxError).
    await store.commit({
      kind: "entries",
      id: "s-bad-entries",
      expectedVersion: 0,
      metadata: { sessionId: "s-bad-entries", count: 1 },
      secureBody: bytes("{broken"),
    });
    expect((await failure(() => readEntries(store, "s-bad-entries"))).code).toBe("SESSION_LEDGER_COMMIT_FAILED");

    // 3. readUnfinishedRun returns post-fold `after.record` when version bumps concurrently during read.
    const foldBacking = new MemoryStorage();
    const foldStore = scoped(foldBacking);
    const opening: ModelEvent[] = [{ type: "prompt", role: "user", text: "go", atMs: 1 }];
    await persistRunStart({
      store: foldStore,
      sessionId: "sfold",
      runId: "rf",
      startedAtMs: 1,
      events: opening,
      assertBeforeAccept: undefined,
      assertMutable: undefined,
    });
    const delta: ModelEvent = { type: "text-delta", text: "hello world" };
    const blockJournal = new RunBlockJournal(foldStore, "sfold", "rf");
    await blockJournal.append({ from: 1, events: [delta], prefix: () => [...opening, delta] });
    // Wrap foldBacking so during readPrefixOnce (reading RUN_BLOCK_KIND), a concurrent fold bumps RUN_KIND version.
    let bumped = false;
    const racingReader = scoped({
      get: async (input) => {
        if (!bumped && input.kind.endsWith(`~${RUN_BLOCK_KIND}`)) {
          bumped = true;
          const current = (await foldStore.get({ kind: RUN_KIND, id: "sfold.rf" }))!;
          await foldStore.commit({
            kind: RUN_KIND,
            id: "sfold.rf",
            expectedVersion: current.version,
            metadata: { sessionId: "sfold", runId: "rf", state: "running", through: 2, nextBlock: 1 },
            secureBody: bytes(serializeEvents([...opening, delta])),
          });
        }
        return foldBacking.get(input);
      },
      list: (input) => foldBacking.list(input),
      commit: (input) => foldBacking.commit(input),
      commitBatch: (inputs) => foldBacking.commitBatch(inputs),
      remove: (input) => foldBacking.remove(input),
      purge: (input) => foldBacking.purge(input),
      discard: (input) => foldBacking.discard(input),
      readSecure: (input) => foldBacking.readSecure(input),
    });
    const progress = await readUnfinishedRun(racingReader, "sfold", "rf");
    expect(progress?.events).toHaveLength(2);
    expect(progress?.record.version).toBe((await foldStore.get({ kind: RUN_KIND, id: "sfold.rf" }))?.version);

    // 4. previewPurge().resources counts unique referenced resources on both durable and ephemeral sessions.
    const runtime = await createRuntime({ app: APP, host: createMemoryHost() });
    try {
      const durable = await runtime.sessions.create();
      const resA = mintRef("resource", "res-a");
      const resB = mintRef("resource", "res-b");
      await sessionCommands(durable).adoptRun(mintRef("run", "r1"), [
        { type: "tool-result", callId: "c1", name: "read", text: "ok", resourceRef: resA },
        { type: "command-receipt", callId: "c-cmd", commandId: "cmd-1", effectRef: mintRef("effect", "e1"), receiptRef: resB },
        { type: "completed" },
      ]);
      await sessionCommands(durable).adoptRun(mintRef("run", "r2"), [
        { type: "tool-result", callId: "c2", name: "read", text: "ok", resourceRef: resA },
        { type: "completed" },
      ]);
      expect((await durable.previewPurge()).resources).toBe(2);

      const ephemeral = await runtime.sessions.create({ ephemeral: true });
      await sessionCommands(ephemeral).adoptRun(mintRef("run", "e1"), [
        { type: "tool-result", callId: "c1", name: "read", text: "ok", resourceRef: resA },
        { type: "completed" },
      ]);
      expect((await ephemeral.previewPurge()).resources).toBe(1);
    } finally {
      await runtime.shutdown();
    }

    // 5. collectRun truncates safely without leaving a dangling high surrogate.
    const fakeRun = {
      ref: mintRef("run", "r-surrogate"),
      state: "completed" as const,
      subscribe: (listener: (event: ModelEvent) => void) => {
        listener({ type: "text-delta", text: "a😀b" });
        listener({ type: "completed" });
        return () => undefined;
      },
      cancel: async () => undefined,
    };
    const collected = await collectRun(fakeRun, {
      signal: new AbortController().signal,
      maxTextChars: 2,
      maxEvents: 10,
    });
    expect(collected.truncated).toBe(true);
    expect(collected.text).toBe("a");
  });
});

describe("Round-2 core review fixes (#1-#12 & minor)", () => {
  it("#1: inFlightCommits are never evicted by failedCommits LRU pressure", async () => {
    const baseHost = createMemoryHost({
      network: { model: true },
      script: {
        frames: [
          'data: {"choices":[{"index":0,"delta":{"content":"slow reply"}}],"usage":{"prompt_tokens":1,"completion_tokens":1}}\n',
          'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n',
          "data: [DONE]\n",
        ],
      },
    });
    const inner = baseHost.storage;
    let releaseSlow!: () => void;
    let slowEntered!: () => void;
    const slowStarted = new Promise<void>((resolve) => {
      slowEntered = resolve;
    });
    const slowGate = new Promise<void>((resolve) => {
      releaseSlow = resolve;
    });
    const host: PrologueHost = {
      ...baseHost,
      storage: {
        get: (input) => inner.get(input),
        list: (input) => inner.list(input),
        commit: async (input) => {
          if (input.kind.endsWith(`~${RUN_KIND}`) && input.id.includes(".run-fail-")) {
            throw createPrologueError("STORAGE_UNAVAILABLE", "forced commit failure");
          }
          return inner.commit(input);
        },
        commitBatch: (inputs) => inner.commitBatch(inputs),
        remove: (input) => inner.remove(input),
        purge: (input) => inner.purge(input),
        discard: async (input) => {
          if (input.kind.endsWith(`~${RUN_BLOCK_KIND}`)) {
            slowEntered();
            await slowGate;
          }
          return inner.discard(input);
        },
        readSecure: (input) => inner.readSecure(input),
      },
    };
    const runtime = await createRuntime({ app: APP, host, network: { model: true } });
    try {
      const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: bytes("sk-x") } });
      const session = await runtime.sessions.create();
      const slowRun = await session.startRun({
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "slow prompt" }],
      });
      await slowStarted;

      // Trigger 66 failed commits (> MAX_RETAINED_FAILED_COMMITS = 64) while slowRun's settlement is still in flight
      // in `blocks.settle()` (outside `serialize`). All 66 reject immediately while slowRun stays in `inFlightCommits`.
      for (let i = 0; i < 66; i += 1) {
        await expect(
          sessionCommands(session).adoptRun(mintRef("run", `run-fail-${i}`), [{ type: "completed" }]),
        ).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE" });
      }

      // queueInput calls settlePending() -> must STILL wait for slowRun (proving slowRun was not evicted).
      let queueSettled = false;
      const queuedPromise = session.queueInput({ text: "after slow" }).then((receipt) => {
        queueSettled = true;
        return receipt;
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(queueSettled).toBe(false);

      releaseSlow();
      const queuedReceipt = await queuedPromise;
      expect(queuedReceipt.inputId.length).toBeGreaterThan(0);

      const replayed = await session.replay(slowRun.ref);
      expect(replayed.some((one) => one.type === "text-delta" && one.text === "slow reply")).toBe(true);

      // Failed commits remain tracked (bounded LRU) so conversation() refuses to pretend history is clean.
      expect((await failure(() => session.conversation())).code).toBe("SESSION_LEDGER_COMMIT_FAILED");
    } finally {
      await runtime.shutdown();
    }
  });

  it("#2: gc track() updates expiry in-place and collect() re-reads live state after await", async () => {
    const store = createResourceStore(() => `r-${Math.random().toString(36).slice(2)}`);
    const s1 = store.stage({ mediaKind: "text", byteLength: 2, label: "first" });
    s1.write(bytes("aa"));
    const h1 = s1.publish();
    const s2 = store.stage({ mediaKind: "text", byteLength: 2, label: "second" });
    s2.write(bytes("bb"));
    const h2 = s2.publish();
    store.expireAt(h1.ref, 100);
    store.expireAt(h2.ref, 100);

    // Direct lifecycle test with async yield during ref1 purge + concurrent ref2 renewal.
    const life = createResourceLifecycle();
    life.track(h1.ref, { expiresAtMs: 100 });
    life.track(h2.ref, { expiresAtMs: 100 });
    const purgedIds: string[] = [];
    const receipt = await life.collect({
      nowMs: 200,
      purge: async (ref) => {
        purgedIds.push(ref.id);
        if (ref.id === h1.ref.id) {
          await Promise.resolve();
          // Renew ref2 while ref1 purge is awaiting.
          life.track(h2.ref, { expiresAtMs: 999_999 });
        }
      },
    });
    expect(purgedIds).toEqual([h1.ref.id]);
    expect(receipt.purged.map((one) => one.id)).toEqual([h1.ref.id]);
    expect(life.inspect(h1.ref, 200)?.state).toBe("purged");
    expect(life.inspect(h2.ref, 200)?.state).toBe("live");
    expect(life.inspect(h2.ref, 200)?.expiresAtMs).toBe(999_999);

    // Store-level test with host-backed async destroy yielding while store.expireAt renews ref2.
    let n = 0;
    const store2 = createResourceStore(() => `hb-${(n += 1)}`);
    const r1 = store2.adoptHostBytes(
      { stageId: "st-1", byteLength: 1, digest: "d1", label: "one", mediaType: "text/plain" },
      async () => ({ bytes: bytes("1"), done: true }),
      async () => {
        await Promise.resolve();
        store2.expireAt(r2, 999_999);
      },
    );
    const r2 = store2.adoptHostBytes(
      { stageId: "st-2", byteLength: 1, digest: "d2", label: "two", mediaType: "text/plain" },
      async () => ({ bytes: bytes("2"), done: true }),
      async () => {
        throw new Error("renewed resource must not be destroyed");
      },
    );
    store2.publishHostBatch([r1, r2]);
    store2.expireAt(r1, 100);
    store2.expireAt(r2, 100);

    const storeReceipt = await store2.collect(200);
    expect(storeReceipt.purged.map((one) => one.id)).toEqual([r1.id]);
    expect(store2.lifeOf(r2, 200)?.state).toBe("live");
    expect(store2.inspect(r2)?.ref.id).toBe(r2.id);
    expect((await store2.readChunk(r2, 0)).bytes).toEqual(bytes("2"));
  });

  it("#3 & #9: readExport rejects circular/BigInt/non-JSON payloads with zero orphan sessions, normalizes entry data, and buildExport deduplicates colliding redacted keys", async () => {
    // #9 colliding redacted object keys preserve every value without leaking secrets/paths.
    const exported = buildExport({
      sessionId: "s-collide",
      runs: [
        {
          runId: "r1",
          events: [
            {
              type: "tool-call",
              call: {
                id: "c1",
                name: "diff",
                input: {
                  "/Users/alice/one.ts": "v1",
                  "[path]#2": "existing",
                  "/Users/alice/two.ts": "v2",
                },
              },
            },
            { type: "completed" },
          ],
        },
      ],
    });
    const toolEv = exported.runs[0]!.events[0]!;
    expect(toolEv.type).toBe("tool-call");
    if (toolEv.type === "tool-call") {
      expect(toolEv.call.input).toEqual({
        "[path]": "v1",
        "[path]#2": "existing",
        "[path]#3": "v2",
      });
    }
    expect(JSON.stringify(exported)).not.toContain("/Users/alice/");

    // #3 readExport normalizes entry.data undefined values when called directly.
    const withUndefinedEntry = readExport({
      sessionId: "s-norm",
      runs: [{ runId: "r1", events: [{ type: "completed" }] }],
      entries: [
        {
          seq: 1,
          atMs: 10,
          key: "k",
          data: { keep: 1, drop: undefined, list: [1, undefined] },
        },
      ],
    });
    expect(withUndefinedEntry.entries?.[0]?.data).toEqual({ keep: 1, list: [1, null] });
    expect(Object.hasOwn(withUndefinedEntry.entries?.[0]?.data as object, "drop")).toBe(false);

    // #3 circular, BigInt, Date, Map, Set, Uint8Array, NaN in tool-call.call.input are rejected before creating any session.
    const cyclicInput: Record<string, unknown> = { ok: true };
    cyclicInput["self"] = cyclicInput;
    const badInputs: Record<string, unknown>[] = [
      cyclicInput,
      { amount: 42n },
      { when: new Date(0) },
      { lookup: new Map([["a", 1]]) },
      { flags: new Set(["x"]) },
      { raw: new Uint8Array([1, 2]) },
      { score: Number.NaN },
    ];
    const runtime = await createRuntime({ app: APP, host: createMemoryHost() });
    try {
      const before = await runtime.sessions.list();
      for (const badInput of badInputs) {
        const pkg = {
          sessionId: "s-bad",
          runs: [
            {
              runId: "r1",
              events: [
                { type: "tool-call", call: { id: "c1", name: "fn", input: badInput } },
                { type: "completed" },
              ],
            },
          ],
        };
        expect(syncFailure(() => readExport(pkg)).code).toBe("SESSION_EXPORT_INVALID");
        expect((await failure(() => runtime.sessions.import(pkg))).code).toBe("SESSION_EXPORT_INVALID");
      }
      expect(await runtime.sessions.list()).toEqual(before);
    } finally {
      await runtime.shutdown();
    }
  });

  it("#5: function execute re-indexes byKey on forget() and eviction without leaking or losing surviving contracts", async () => {
    const registry = createFunctionRegistry();
    let allowBeta = true;
    const alpha = registry.register({
      id: "fn-a",
      version: 1,
      label: "alpha",
      validators: {
        validateInput: () => ({ ok: true }),
        validateOutput: () => ({ ok: true }),
      },
    });
    const beta = registry.register({
      id: "fn-b",
      version: 1,
      label: "beta",
      validators: {
        validateInput: () => ({ ok: true }),
        validateOutput: () => (allowBeta ? { ok: true } : { ok: false, why: "reloaded validator rejected old output" }),
      },
    });

    let failCall = false;
    let callSeq = 0;
    const engine = createFunctionEngine({
      registry,
      call: async ({ text }) => {
        callSeq += 1;
        if (failCall) {
          return { runRef: mintRef("run", `r-${callSeq}`), text: "", terminal: { type: "failed", error: createPrologueError("MODEL_NETWORK_FAILED", "down") } };
        }
        return {
          runRef: mintRef("run", `r-${callSeq}`),
          text: JSON.stringify({ from: text }),
          terminal: { type: "completed" },
        };
      },
    });
    const common = {
      protocol: "openai-compatible" as const,
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: mintRef("credential", "c1"),
    };

    await engine.run({ ...common, contractRef: alpha.ref, input: { x: 1 }, idempotencyKey: "k1", prompt: () => "alpha" });
    await engine.run({ ...common, contractRef: beta.ref, input: { x: 2 }, idempotencyKey: "k1", prompt: () => "beta" });

    // Invalidate beta's cached entry via validator hot-reload, then fail beta's rerun -> forget([beta, k1], k1).
    allowBeta = false;
    failCall = true;
    expect(
      (await failure(() => engine.run({ ...common, contractRef: beta.ref, input: { x: 2 }, idempotencyKey: "k1", prompt: () => "beta2" }))).code,
    ).toBe("FUNCTION_RUN_FAILED");

    // byKey["k1"] must re-point to surviving [alpha, k1] rather than returning FUNCTION_RUN_NOT_REPLAYABLE.
    const replayed = await engine.replay("k1");
    expect(replayed.contractRef.id).toBe(alpha.ref.id);
    expect(replayed.output).toEqual({ from: "alpha" });
    expect(replayed.replayed).toBe(true);

    // Hydrate > 1024 entries whose receipt.idempotencyKey is missing: oldest key must be evicted from byKey without leaking.
    const loaded = Array.from({ length: 1026 }, (_, i) => ({
      idempotencyKey: `hyd-${i}`,
      contractVersion: 1,
      inputFingerprint: JSON.stringify({ i }),
      receipt: {
        runRef: mintRef("run", `hr-${i}`),
        contractRef: alpha.ref,
        contractVersion: 1,
        output: { i },
        replayed: false,
      },
    }));
    const hydratedEngine = createFunctionEngine({
      registry,
      attempts: { load: async () => loaded, save: async () => undefined },
      call: async () => {
        throw new Error("should not call");
      },
    });
    await hydratedEngine.hydrate();
    expect((await failure(() => hydratedEngine.replay("hyd-0"))).code).toBe("FUNCTION_RUN_NOT_REPLAYABLE");
    expect((await hydratedEngine.replay("hyd-1025")).output).toEqual({ i: 1025 });
  });

  it("#6: planRewind preserves pre-steer same-turn edits and treats seq=0 carriedOpening / post-injected opening as opening targets", async () => {
    const run1 = mintRef("run", "r1");
    // Same-turn mid-run steer: cp1 written at T=100 BEFORE steer at T=150; cp2 at T=180 AFTER steer;
    // both reported in Turn 1's turn-changes before steer-applied; cp3 in Turn 2 after steer-applied (even with clock drift T=140).
    const sameTurnEvents: ModelEvent[] = [
      { type: "prompt", role: "user", text: "opening", atMs: 50 },
      { type: "tool-call", call: { id: "t1", name: "write", input: { path: "a.ts" } } },
      { type: "tool-result", callId: "t1", name: "write", text: "ok" },
      { type: "prompt", role: "user", text: "mid steer", atMs: 150, steerId: "st-1" },
      { type: "tool-result", callId: "t2", name: "write", text: "ok" },
      {
        type: "turn-changes",
        turn: 0,
        changes: [
          { path: "a.ts", byteLength: 1, digest: "d1", checkpointId: "cp1" },
          { path: "b.ts", byteLength: 1, digest: "d2", checkpointId: "cp2" },
        ],
      },
      { type: "steer-applied", steerId: "st-1" },
      {
        type: "turn-changes",
        turn: 1,
        changes: [{ path: "c.ts", byteLength: 1, digest: "d3", checkpointId: "cp3" }],
      },
      { type: "completed" },
    ];
    const mkWorkspace = (cps: CheckpointSummary[]): RewindWorkspacePort => ({
      checkpoints: async () => cps,
      previewRewind: async (id) => ({
        checkpointId: id,
        sessionId: "s1",
        runId: "r1",
        fingerprint: `fp-${id}`,
        files: [{ path: `${id}.ts`, current: "cur", restored: "old" }],
      }),
      rewind: async () => ({ restored: [] }),
    });

    const midPlan = await planRewind({
      ledgers: [{ run: run1, events: sameTurnEvents }],
      sessionId: "s1",
      target: { run: run1, seq: 3 },
      workspace: mkWorkspace([
        { checkpointId: "cp1", sessionId: "s1", runId: "r1", paths: ["a.ts"], takenAtMs: 100 },
        { checkpointId: "cp2", sessionId: "s1", runId: "r1", paths: ["b.ts"], takenAtMs: 180 },
        { checkpointId: "cp3", sessionId: "s1", runId: "r1", paths: ["c.ts"], takenAtMs: 140 },
      ]),
    });
    expect(midPlan.checkpoints.map((one) => one.checkpointId)).toEqual(["cp3", "cp2"]);

    // seq=0 carriedOpening (has steerId) must NOT be misclassified as mid-run when clock jumped backward & no turn-changes.
    const carriedEvents: ModelEvent[] = [
      { type: "prompt", role: "user", text: "carried", atMs: 500, steerId: "st-carry", carried: { from: "r0" } },
      { type: "steer-applied", steerId: "st-carry" },
      { type: "cancelled" },
    ];
    const carriedPlan = await planRewind({
      ledgers: [{ run: run1, events: carriedEvents }],
      sessionId: "s1",
      target: { run: run1, seq: 0 },
      workspace: mkWorkspace([
        { checkpointId: "cp-clock-back", sessionId: "s1", runId: "r1", paths: ["a.ts"], takenAtMs: 400 },
      ]),
    });
    expect(carriedPlan.checkpoints.map((one) => one.checkpointId)).toEqual(["cp-clock-back"]);

    // Opening user prompt after an <injected> peer prompt at seq=0 must also be treated as opening (rewinds all run checkpoints).
    const injectedEvents: ModelEvent[] = [
      { type: "prompt", role: "user", text: "peer note", atMs: 500, source: "peer", injection: mintRef("envelope", "env-1") },
      { type: "prompt", role: "user", text: "user opening", atMs: 500 },
      { type: "cancelled" },
    ];
    const injectedPlan = await planRewind({
      ledgers: [{ run: run1, events: injectedEvents }],
      sessionId: "s1",
      target: { run: run1, seq: 1 },
      workspace: mkWorkspace([
        { checkpointId: "cp-clock-back", sessionId: "s1", runId: "r1", paths: ["a.ts"], takenAtMs: 400 },
      ]),
    });
    expect(injectedPlan.checkpoints.map((one) => one.checkpointId)).toEqual(["cp-clock-back"]);
  });

  it("#7: discard/markOrphan guard published & purged states, failed revoke stays consistent and retries in collect(), and hydrate skips blocked refs", async () => {
    // 7.1: stage.discard() after publish() or revoke() is a no-op; markOrphan() never overrides live/purged.
    let idSeq = 0;
    const store = createResourceStore(() => `r7-${(idSeq += 1)}`);
    const st1 = store.stage({ mediaKind: "text", byteLength: 3, label: "live" });
    st1.write(bytes("abc"));
    const h1 = st1.publish();
    st1.discard();
    expect(store.lifeOf(h1.ref, 0)?.state).toBe("live");
    expect(store.read(h1.ref, 0).bytes).toEqual(bytes("abc"));
    store.life.markOrphan(h1.ref);
    expect(store.lifeOf(h1.ref, 0)?.state).toBe("live");

    await store.revoke(h1.ref);
    st1.discard();
    store.life.markOrphan(h1.ref);
    expect(store.lifeOf(h1.ref, 0)?.state).toBe("purged");
    expect((await store.collect(0)).purged).toEqual([]);

    // 7.2: revoke() physical destroy failure immediately marks life unavailable ("orphan", 0 leases) and collect() retries cleanup.
    let failDestroy = true;
    let destroyCalls = 0;
    const saved: unknown[] = [];
    const store2 = createResourceStore(
      () => `r7b-${(idSeq += 1)}`,
      undefined,
      {
        load: async () => undefined,
        save: async (snap) => {
          saved.push(snap);
        },
      },
    );
    const hbRef = store2.adoptHostBytes(
      { stageId: "st-fail", byteLength: 3, digest: "d", label: "hb", mediaType: "text/plain" },
      async () => ({ bytes: bytes("abc"), done: true }),
      async () => {
        destroyCalls += 1;
        if (failDestroy) {
          throw createPrologueError("STORAGE_UNAVAILABLE", "destroy failed");
        }
      },
    );
    store2.publishHostBytes(hbRef);
    store2.lease({ ref: hbRef, holder: "run-1", expiresAtMs: 10_000 });
    expect((await failure(() => store2.revoke(hbRef))).code).toBe("STORAGE_UNAVAILABLE");
    expect(destroyCalls).toBe(1);
    expect(store2.inspect(hbRef)).toBeUndefined();
    expect(store2.lifeOf(hbRef, 0)?.state).toBe("orphan");
    expect(store2.lifeOf(hbRef, 0)?.leases).toBe(0);
    expect(syncFailure(() => store2.assertUsable(hbRef, 0)).code).toBe("RESOURCE_NOT_PUBLISHED");
    expect(syncFailure(() => store2.lease({ ref: hbRef, holder: "run-2", expiresAtMs: 10_000 })).code).toBe(
      "RESOURCE_NOT_PUBLISHED",
    );

    failDestroy = false;
    const collected = await store2.collect(0);
    expect(destroyCalls).toBe(2);
    expect(collected.purged.map((one) => one.id)).toEqual([hbRef.id]);
    expect(store2.lifeOf(hbRef, 0)?.state).toBe("purged");
    await store2.settle();
    expect(saved.at(-1)).toEqual({ edges: [], originals: [], expiries: [] });

    // 7.3: hydrate() skips blocked refs across originals, edges, and expiries without throwing RESOURCE_NOT_PUBLISHED.
    const parentRef = mintRef("resource", "orig-revoked");
    const childRef = mintRef("resource", "child-live");
    const blockedChildRef = mintRef("resource", "child-revoked");
    const store3 = createResourceStore(
      () => "unused",
      undefined,
      {
        load: async () => ({
          originals: [parentRef.id],
          edges: [
            { parent: parentRef, child: childRef, kind: "preview" },
            { parent: parentRef, child: blockedChildRef, kind: "output" },
          ],
          expiries: [
            { id: parentRef.id, atMs: 100 },
            { id: childRef.id, atMs: 200 },
          ],
        }),
        save: async () => undefined,
      },
    );
    await store3.hydrate();
    await store3.revoke(parentRef);
    await store3.revoke(blockedChildRef);
    await expect(store3.hydrate()).resolves.toBeUndefined();
    expect(store3.lifeOf(parentRef, 0)?.state).toBe("purged");
    expect(store3.lifeOf(blockedChildRef, 0)?.state).toBe("purged");
    expect(store3.lifeOf(childRef, 0)?.state).toBe("live");
    expect(store3.lineageOf(childRef).originDeleted).toBe(true);
  });

  it("#8: forkSession flushes assistant text on mid-run prompts, skips unapplied steers, and deduplicates carried/repeated instructions", async () => {
    const seen: Parameters<ContextCompactor>[0][] = [];
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      slots: {
        "context-compaction": {
          implementation: "test",
          version: "1.0.0",
          impl: async (input) => {
            seen.push(input);
            return "clean-summary";
          },
        },
      },
    });
    try {
      const parent = await runtime.sessions.create();
      await sessionCommands(parent).adoptRun(mintRef("run", "r1"), [
        { type: "prompt", role: "user", text: "initial task", atMs: 1 },
        { type: "text-delta", text: "before steer" },
        { type: "prompt", role: "user", text: "applied steer", atMs: 2, steerId: "st-applied" },
        { type: "steer-applied", steerId: "st-applied" },
        { type: "text-delta", text: "after steer" },
        // Unapplied steer in r1: never got steer-applied in r1, will be carried to r2.
        { type: "prompt", role: "user", text: "carried steer", atMs: 3, steerId: "st-carried" },
        // Unapplied steer never applied in any run.
        { type: "prompt", role: "user", text: "never applied", atMs: 4, steerId: "st-never" },
        { type: "completed" },
      ]);
      await sessionCommands(parent).adoptRun(mintRef("run", "r2"), [
        // Cumulative opening repeats "initial task" plus carried steer with steer-applied.
        { type: "prompt", role: "user", text: "initial task", atMs: 10 },
        { type: "prompt", role: "user", text: "carried steer", atMs: 10, steerId: "st-carried", carried: { from: "r1" } },
        { type: "steer-applied", steerId: "st-carried" },
        { type: "text-delta", text: "r2 reply" },
        { type: "completed" },
      ]);

      const { receipt } = await parent.fork({ inheritance: "all", summarise: true });
      expect(receipt.summary).toBe("clean-summary");
      expect(seen).toHaveLength(1);
      expect(seen[0]?.older.map((one) => one.text)).toEqual(["before steer", "after steer", "r2 reply"]);
      expect(seen[0]?.instructions).toEqual(["initial task", "applied steer", "carried steer"]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("#10: searchSessions clamps fractional bounds (0.5) to 1 instead of 0", async () => {
    const runtime = await createRuntime({ app: APP, host: createMemoryHost() });
    try {
      const session = await runtime.sessions.create();
      await sessionCommands(session).adoptRun(mintRef("run", "r1"), [
        { type: "prompt", role: "user", text: "find needle here", atMs: 1 },
        { type: "completed" },
      ]);
      const report = await runtime.sessions.search({
        text: "needle",
        limit: 0.5,
        excerptChars: 0.5,
      });
      expect(report.hits).toHaveLength(1);
      expect(report.hits[0]?.excerpt.length).toBeGreaterThan(0);
    } finally {
      await runtime.shutdown();
    }
  });

  it("#11: OpenAI and Anthropic parsers prevent synthetic/provider streaming tool ID collisions", () => {
    // OpenAI: index 0 has empty id and emits early when index 1 arrives; index 2 later supplies real id "tool-1"
    // AND index 3 supplies a duplicate of index 0's synthetic id -> all 4 emitted IDs must be unique.
    const openaiEvents: ModelEvent[] = [];
    const openai = createOpenAICompatibleParser((event) => openaiEvents.push(event));
    openai.push(
      'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"","function":{"name":"read","arguments":"{\\"p\\":1}"}}]}}]}\n' +
        'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":1,"id":"call_b","function":{"name":"read","arguments":"{\\"p\\":2}"}}]}}]}\n' +
        'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":2,"id":"tool-1","function":{"name":"read","arguments":"{\\"p\\":3}"}}]}}]}\n' +
        'data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":3,"id":"prologue_synth_1","function":{"name":"read","arguments":"{\\"p\\":4}"}}]}}]}\n' +
        'data: {"choices":[{"index":0,"delta":{},"finish_reason":"tool_calls"}]}\n' +
        "data: [DONE]\n",
    );
    openai.finish("completed");
    const openaiCalls = openaiEvents.filter(
      (one): one is Extract<ModelEvent, { type: "tool-call" }> => one.type === "tool-call",
    );
    expect(openaiCalls).toHaveLength(4);
    expect(new Set(openaiCalls.map((one) => one.call.id)).size).toBe(4);
    expect(openaiCalls[2]?.call.id).toBe("tool-1");

    // Anthropic: block 0 has real id "tool-2" (and another with "prologue_synth_2"), block 1 omits id -> unique IDs.
    const anthropicEvents: ModelEvent[] = [];
    const anthropic = createAnthropicCompatibleParser((event) => anthropicEvents.push(event));
    anthropic.push(
      'data: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"tool-2","name":"read","input":{}}}\n' +
        'data: {"type":"content_block_stop","index":0}\n' +
        'data: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"prologue_synth_3","name":"read","input":{}}}\n' +
        'data: {"type":"content_block_stop","index":1}\n' +
        'data: {"type":"content_block_start","index":2,"content_block":{"type":"tool_use","id":"","name":"read","input":{}}}\n' +
        'data: {"type":"content_block_stop","index":2}\n' +
        'data: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n' +
        'data: {"type":"message_stop"}\n',
    );
    anthropic.finish("completed");
    const anthropicCalls = anthropicEvents.filter(
      (one): one is Extract<ModelEvent, { type: "tool-call" }> => one.type === "tool-call",
    );
    expect(anthropicCalls).toHaveLength(3);
    expect(new Set(anthropicCalls.map((one) => one.call.id)).size).toBe(3);
    expect(anthropicCalls[0]?.call.id).toBe("tool-2");
    expect(anthropicCalls[1]?.call.id).toBe("prologue_synth_3");
  });

  it("#12 & minor: run omits usage-recorded when usage.record throws, avoids UnhandledPromiseRejection if parser.fail throws, and model-response does not leak timer on invalid signal", async () => {
    const baseHost = createMemoryHost({
      network: { model: true },
      script: {
        frames: [
          'data: {"choices":[{"index":0,"delta":{"content":"ok"}}]}\n',
          'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n',
          "data: [DONE]\n",
        ],
      },
    });
    const cred = await baseHost.writeCredential({ label: "k", secret: { plaintext: bytes("sk-x") } });

    // 12a: usage.record() throws -> no usage-recorded event emitted, run still completes.
    const events: ModelEvent[] = [];
    const run = startRun({
      host: baseHost,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "hi" }],
      },
      runRef: mintRef("run", "r-no-usage-lie"),
      selectAdapter: () => OPENAI_ADAPTER,
      bindAttachments: () => ({ wire: [], substitutions: [] }),
      assertBindable: () => undefined,
      usage: {
        ...createUsageLedger(),
        record: () => {
          throw new Error("ledger down");
        },
      },
      startedAtMs: 1,
      onTerminal: () => undefined,
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        events.push(event);
        if (event.type === "completed" || event.type === "failed") resolve();
      });
    });
    expect(run.state).toBe("completed");
    expect(events.some((one) => one.type === "usage-recorded")).toBe(false);

    // 12b: parser.fail() throws inside catch without cancel() -> still emits failed terminal and zero UnhandledPromiseRejection.
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
      const brokenAdapter: ProtocolAdapter = {
        ...OPENAI_ADAPTER,
        createParser: () => ({
          push: () => undefined,
          finish: () => {
            throw new Error("parser finish blew up");
          },
          fail: () => {
            throw new Error("parser fail blew up");
          },
        }),
      };
      const failingHost: PrologueHost = {
        ...baseHost,
        prepareModelNetwork: async () => ({ id: "h-broken" }),
        executeModelNetwork: async () => {
          throw createPrologueError("MODEL_NETWORK_FAILED", "boom");
        },
        inspectModelNetwork: async () => ({ dispatched: false, status: "failed", retryable: false, retryAfterMs: undefined }),
      };
      const brokenRun = startRun({
        host: failingHost,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "hi" }],
        },
        runRef: mintRef("run", "r-parser-fail-throws"),
        selectAdapter: () => brokenAdapter,
        bindAttachments: () => ({ wire: [], substitutions: [] }),
        assertBindable: () => undefined,
        usage: createUsageLedger(),
        startedAtMs: 1,
        onTerminal: () => undefined,
      });
      const terminal = await new Promise<ModelEvent>((resolve) => {
        brokenRun.subscribe((event) => {
          if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
            resolve(event);
          }
        });
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(terminal.type).toBe("failed");
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }

    // Minor: invalid signal throws before arming timeout in model-response.ts.
    const responses = createModelResponses(baseHost);
    expect(() =>
      responses.request(
        {
          channel: "model",
          endpoint: "https://api.example.com/v1/test",
          credentialRef: cred.ref,
          authScheme: "bearer",
          extraHeaders: {},
          body: bytes("{}"),
          timeoutMs: 60_000,
        },
        "not-a-signal" as never,
      ),
    ).toThrow(TypeError);
  });
});

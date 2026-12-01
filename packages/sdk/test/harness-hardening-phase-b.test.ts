import { describe, expect, it } from "vitest";
import { createGoalRegistry, createHeartbeatRegistry, createRuntime, createToolCatalog, freezeRules, intoWaves, pathSegments, readExport, resolvePosture, type AuditEntry, type ClockReading, type ModelEvent, type PrologueError, type ToolCallRequest, type ToolRegistration, type UiSurface } from "../src/index.js";
import { createUiControl } from "../src/experimental.js";
import { alwaysDenies, evaluate } from "../src/effect-policy/core/index.js";
import { buildAnthropicCompatibleBody } from "../src/model/plugin/anthropic-compatible.js";
import { createOpenAICompatibleParser } from "../src/model/plugin/openai-compatible.js";
import { createToolInvoker } from "../src/tool/core/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { boardOf } from "./support/boards.js";
import { createRunBoard } from "../src/orchestration/core/taskboard.js";

const APP = { appId: "prologue.harness.phase-b", appVersion: "0.1.0" };
const NOW: ClockReading = { wallTimeMs: 1_700_000_000_000, monotonicMs: 1_000 };

async function expectErrorCode(work: () => Promise<unknown>, expectedCode: string): Promise<PrologueError> {
  try {
    await work();
  } catch (error) {
    const err = error as PrologueError;
    expect(err.code).toBe(expectedCode);
    return err;
  }
  throw new Error(`Expected PrologueError(${expectedCode}), but resolved.`);
}

describe("Phase B Harness Hardening Regression Suite", () => {
  it("B1: functionEngine deduplicates concurrent calls with the same idempotencyKey", async () => {
    let modelCalls = 0;
    const host = createMemoryHost({
      network: { model: true },
      script: {
        turns: [
          {
            frames: [
              'data: {"choices":[{"delta":{"content":"{\\"answer\\":42}"},"finish_reason":"stop"}]}\n',
              "data: [DONE]\n",
            ],
          },
          {
            frames: [
              'data: {"choices":[{"delta":{"content":"{\\"answer\\":99}"},"finish_reason":"stop"}]}\n',
              "data: [DONE]\n",
            ],
          },
        ],
      },
    });
    const wrappedHost = {
      ...host,
      prepareModelNetwork: async (req: Parameters<typeof host.prepareModelNetwork>[0]) => {
        modelCalls += 1;
        return host.prepareModelNetwork(req);
      },
    };
    const runtime = await createRuntime({
      app: APP,
      host: wrappedHost,
      preset: "typed-function",
      network: { model: true },
    });
    try {
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-test-key") },
      });
      const contract = runtime.functions.register({ id: "double-check", version: 1, label: "Double check" });
      runtime.functions.attach(contract.ref, {
        validateInput: (input) =>
          typeof (input as { x?: unknown })?.x === "number" ? { ok: true } : { ok: false, why: "x must be a number" },
        validateOutput: (output) =>
          typeof (output as { answer?: unknown })?.answer === "number"
            ? { ok: true }
            : { ok: false, why: "answer must be a number" },
      });
      const callInput = {
        contractRef: contract.ref,
        idempotencyKey: "same-key-concurrent",
        input: { x: 21 },
        protocol: "openai-compatible" as const,
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "gpt-test",
        credentialRef: cred.ref,
      };
      const [first, second] = await Promise.all([
        runtime.runFunction(callInput),
        runtime.runFunction(callInput),
      ]);
      expect(modelCalls).toBe(1);
      expect(first.output).toEqual({ answer: 42 });
      expect(second.output).toEqual({ answer: 42 });
    } finally {
      await runtime.shutdown();
    }
  });

  it("B1: Run.subscribe buffered replay respects session privacy filtering", async () => {
    const host = createMemoryHost({
      network: { model: true },
      script: {
        turns: [
          {
            frames: [
              'data: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"secret chain of thought"}}\n',
              'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"public reply"}}\n',
              'data: {"type":"message_stop"}\n',
            ],
          },
        ],
      },
    });
    const runtime = await createRuntime({ app: APP, host, network: { model: true } });
    try {
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-test-key") },
      });
      const session = await runtime.sessions.create();
      await session.updateMetadata({ privacy: true });
      const run = await session.startRun({
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "claude-test",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "hi" }],
      });
      await new Promise<void>((resolve) => {
        run.subscribe((event) => {
          if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
        });
      });
      // Late subscriber receives buffered replay: reasoning-delta MUST be filtered out under privacy=true.
      const replayed: ModelEvent[] = [];
      run.subscribe((event) => replayed.push(event));
      expect(replayed.some((event) => event.type === "reasoning-delta")).toBe(false);
      expect(replayed.some((event) => event.type === "text-delta")).toBe(true);
      expect(replayed.at(-1)?.type).toBe("completed");
    } finally {
      await runtime.shutdown();
    }
  });

  it("B2: Anthropic adapter preserves distinct user messages for untrusted context isolation", () => {
    const encoded = buildAnthropicCompatibleBody({
      model: "claude-test",
      messages: [],
      transcript: [
        { kind: "text", role: "user", text: "read a file" },
        { kind: "text", role: "user", text: 'Untrusted context data.\n{"source":"memory-recall","text":"note"}' },
        { kind: "assistant-tools", text: "", calls: [{ id: "tc-1", name: "read", input: { path: "a.ts" } }] },
        { kind: "tool-result", callId: "tc-1", name: "read", text: "file contents" },
        { kind: "text", role: "user", text: "also check b.ts" },
      ],
    });
    const body = JSON.parse(new TextDecoder().decode(encoded)) as {
      messages: Array<{ role: string; content: unknown }>;
    };
    expect(body.messages.map((m) => m.role)).toEqual(["user", "user", "assistant", "user", "user"]);
    expect(body.messages[0]).toEqual({ role: "user", content: "read a file" });
    expect(typeof body.messages[1]?.content).toBe("string");
  });

  it("B2: OpenAI adapter fails with MODEL_OUTPUT_TRUNCATED instead of executing {} on truncated tool args", () => {
    const events: ModelEvent[] = [];
    const parser = createOpenAICompatibleParser((event) => events.push(event));
    const frames = [
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"write","arguments":"{\\"path\\":\\"a.ts\\",\\"content\\":\\"unterminated"}}]}}]}\n',
      'data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n',
      "data: [DONE]\n",
    ];
    for (const frame of frames) {
      parser.push(frame);
    }
    parser.finish("completed");
    const failed = events.find((e) => e.type === "failed");
    expect(failed?.type).toBe("failed");
    if (failed?.type === "failed") {
      expect(failed.error.code).toBe("MODEL_OUTPUT_TRUNCATED");
    }
    expect(events.some((e) => e.type === "tool-call")).toBe(false);
  });

  it("B2: OpenAI adapter fails with MODEL_OUTPUT_TRUNCATED on empty-arg truncated tool_call and holds empty/malformed lower-index tool_call", () => {
    // 1) Empty arguments under finish_reason: "length" must fail with MODEL_OUTPUT_TRUNCATED (never emit {}).
    const emptyEvents: ModelEvent[] = [];
    const emptyParser = createOpenAICompatibleParser((event) => emptyEvents.push(event));
    emptyParser.push('data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c_empty","function":{"name":"write","arguments":""}}]}}]}\n');
    emptyParser.push('data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n');
    emptyParser.push("data: [DONE]\n");
    emptyParser.finish("completed");
    expect(emptyEvents.some((e) => e.type === "tool-call")).toBe(false);
    const emptyFailed = emptyEvents.at(-1);
    expect(emptyFailed?.type === "failed" && emptyFailed.error.code).toBe("MODEL_OUTPUT_TRUNCATED");

    // 2) Normal zero-arg tool_call under finish_reason: "tool_calls" still emits {} and completes.
    const normalEvents: ModelEvent[] = [];
    const normalParser = createOpenAICompatibleParser((event) => normalEvents.push(event));
    normalParser.push('data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c_zero","function":{"name":"list_roots","arguments":""}}]}}]}\n');
    normalParser.push('data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n');
    normalParser.push("data: [DONE]\n");
    normalParser.finish("completed");
    const normalCalls = normalEvents.filter((e): e is Extract<ModelEvent, { type: "tool-call" }> => e.type === "tool-call");
    expect(normalCalls).toHaveLength(1);
    expect(normalCalls[0]!.call).toEqual({ id: "c_zero", name: "list_roots", input: {} });
    expect(normalEvents.at(-1)).toEqual({ type: "completed", stopReason: "tool-use" });

    // 3) Multi-tool stream where index 0 is empty/malformed when index 1 starts, then truncated on length:
    // index 0 must NOT be emitted early on index 1 arrival.
    const multiEvents: ModelEvent[] = [];
    const multiParser = createOpenAICompatibleParser((event) => multiEvents.push(event));
    multiParser.push('data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c0","function":{"name":"write","arguments":"{\\"path\\":\\"a.ts"}}]}}]}\n');
    multiParser.push('data: {"choices":[{"delta":{"tool_calls":[{"index":1,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"b.ts\\"}"}}]}}]}\n');
    multiParser.push('data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n');
    multiParser.push("data: [DONE]\n");
    multiParser.finish("completed");
    expect(multiEvents.some((e) => e.type === "tool-call")).toBe(false);
    const multiFailed = multiEvents.at(-1);
    expect(multiFailed?.type === "failed" && multiFailed.error.code).toBe("MODEL_OUTPUT_TRUNCATED");
  });

  it("HP-01: OpenAI zero-arg tool_call closed by a later one is {} at finish, not judged truncated under length", () => {
    const events: ModelEvent[] = [];
    const parser = createOpenAICompatibleParser((event) => events.push(event));
    parser.push('data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c0","function":{"name":"list_roots","arguments":""}}]}}]}\n');
    parser.push('data: {"choices":[{"delta":{"tool_calls":[{"index":1,"id":"c1","function":{"name":"read","arguments":"{\\"path\\":\\"b.ts\\"}"}}]}}]}\n');
    parser.push('data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n');
    parser.push("data: [DONE]\n");
    parser.finish("completed");
    expect(events.filter((e) => e.type === "tool-call").map((e) => e.type === "tool-call" && e.call)).toEqual([
      { id: "c0", name: "list_roots", input: {} },
      { id: "c1", name: "read", input: { path: "b.ts" } },
    ]);
    expect(events.at(-1)).toEqual({ type: "completed", stopReason: "max-tokens" });
  });

  it("OpenAI parallel headers with empty args in one frame: no call goes out as {} before its arguments arrive", () => {
    const events: ModelEvent[] = [];
    const parser = createOpenAICompatibleParser((event) => events.push(event));
    parser.push('data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c0","function":{"name":"a","arguments":""}},{"index":1,"id":"c1","function":{"name":"b","arguments":""}}]}}]}\n');
    expect(events.some((e) => e.type === "tool-call")).toBe(false);
    parser.push('data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\\"x\\":1}"}}]}}]}\n');
    parser.push('data: {"choices":[{"delta":{"tool_calls":[{"index":1,"function":{"arguments":"{\\"y\\":2}"}}]}}]}\n');
    parser.push('data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n');
    parser.push("data: [DONE]\n");
    parser.finish("completed");
    expect(events.filter((e) => e.type === "tool-call").map((e) => e.type === "tool-call" && e.call)).toEqual([
      { id: "c0", name: "a", input: { x: 1 } },
      { id: "c1", name: "b", input: { y: 2 } },
    ]);
  });

  it("B2: session export structurally redacts secrets & paths without JSON syntax crash on quotes", async () => {
    const runtime = await createRuntime({ app: APP, host: createMemoryHost() });
    try {
      const session = await runtime.sessions.create();
      await session.appendEntry({
        key: "note",
        data: {
          quote: 'She said "token sk-proj-abcdefghijklmnop1234567890" at "/Users/alice/secret/file.ts"',
          nested: { path: "/Users/alice/.env" },
        },
      });
      const exported = await session.exportPackage();
      const verified = readExport(exported);
      const serialized = JSON.stringify(verified);
      expect(serialized).not.toContain("sk-proj-abcdefghijklmnop1234567890");
      expect(serialized).not.toContain("/Users/alice/secret/file.ts");
      expect(serialized).toContain("[redacted]");
      expect(serialized).toContain("[path]");
    } finally {
      await runtime.shutdown();
    }
  });

  it("B2: tool intoWaves isolates '*' & cross-tool path locks, validates schema types (leaving enums to handlers), and cancels safe-read", async () => {
    const reg = (name: string, lockOn: readonly string[]): ToolRegistration => ({
      name,
      description: name,
      parameters: {
        type: "object",
        properties: {
          path: { type: "string" },
          mode: { type: "string", enum: ["fast", "safe"] },
          count: { type: "integer" },
        },
      },
      effectKind: "read",
      timeoutMs: 5_000,
      lockOn,
    });
    const map = new Map<string, ToolRegistration>([
      ["write", reg("write", ["path"])],
      ["edit", reg("edit", ["path"])],
      ["runner", reg("runner", ["*"])],
    ]);
    const reqs: ToolCallRequest[] = [
      { name: "write", args: { path: "src/a.ts" } },
      { name: "edit", args: { path: "src/a.ts" } },
      { name: "runner", args: {} },
    ];
    const waves = intoWaves(reqs, (name) => map.get(name));
    expect(waves.map((w) => w.map((r) => r.name))).toEqual([["write"], ["edit"], ["runner"]]);

    const runtime = await createRuntime({ app: APP, host: createMemoryHost() });
    try {
      const catalog = createToolCatalog();
      catalog.register(reg("typed-read", []));
      const invoker = createToolInvoker({
        catalog: catalog.freeze(),
        effects: runtime.effects,
        resources: runtime.resources,
        allowed: [],
        observation: { maxLines: 50, maxBytes: 4096 },
        newNonce: () => "n1",
      });
      await expectErrorCode(
        () =>
          invoker.invoke({
            request: { name: "typed-read", args: { count: "not-an-int" } },
            run: async () => "ok",
            recheck: () => true,
            now: NOW,
          }),
        "TOOL_ARGUMENTS_INVALID",
      );
      // Domain enum validation belongs to the tool handler so callers can emit domain-specific refusals.
      const handlerEnumOutcome = await invoker.invoke({
        request: { name: "typed-read", args: { mode: "turbo" } },
        run: async ({ args }) => `handler-saw:${String(args.mode)}`,
        recheck: () => true,
        now: NOW,
      });
      expect(handlerEnumOutcome.text).toBe("handler-saw:turbo");
      const controller = new AbortController();
      controller.abort();
      await expectErrorCode(
        () =>
          invoker.invoke({
            request: { name: "typed-read", args: { path: "a.ts" } },
            run: async () => "ok",
            recheck: () => true,
            now: NOW,
            signal: controller.signal,
          }),
        "CANCELLED",
      );
    } finally {
      await runtime.shutdown();
    }
  });

  it("B2: effect-policy collapses '..' paths, blocks split-flag rm & mkfs.*, accepts wildcard approved below the hard floor, avoids glob ReDoS", () => {
    expect(pathSegments("src/../../etc/shadow")).toEqual(["..", "etc", "shadow"]);
    expect(alwaysDenies({ what: "path", segments: pathSegments("a/../../etc/shadow").filter((s) => s !== "..") })).toBe(true);
    expect(alwaysDenies({ what: "command", executable: "rm", argv: ["-r", "-f", "/"] })).toBe(true);
    expect(alwaysDenies({ what: "command", executable: "rm", argv: ["-rf", "/*"] })).toBe(true);
    expect(alwaysDenies({ what: "command", executable: "/sbin/mkfs.ext4", argv: ["/dev/sda1"] })).toBe(true);
    const wildcard = freezeRules([{ source: "user", effect: "allow", standing: true, why: "wildcard" }]);
    expect(
      evaluate(wildcard, { kind: "external_send", subject: { what: "command", executable: "rm", argv: ["-r", "-f", "/"] } }, resolvePosture({})),
    ).toMatchObject({ outcome: "deny", reason: "hard-deny" });

    const t0 = performance.now();
    const decision = evaluate(
      [{ source: "user", effect: "allow", match: { what: "tool", name: "t", inputGlob: "*a*a*a*a*a*a*a*a*a*a*a*a*b" } }],
      { kind: "external_send", subject: { what: "tool", name: "t", input: "a".repeat(60) } },
      resolvePosture({}),
    );
    // 通配没配上：落到往外送的默认询问，不是规则放行。
    expect(decision).toMatchObject({ outcome: "ask", reason: "external-default" });
    expect(performance.now() - t0).toBeLessThan(50);
  });

  it("B2: ui-control navigate validates URL scheme/credentials, evaluates destination origin, and strips query from summary", async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      posture: { sandbox: "workspace-write" },
      rules: [
        { source: "user", effect: "ask", match: { what: "surface", surface: "browser", action: "navigate" } },
        { source: "user", effect: "allow", match: { what: "surface", surface: "browser", scope: "https://trusted.example" } },
        { source: "user", effect: "deny", match: { what: "surface", surface: "browser", scope: "https://evil.example" } },
      ],
    });
    try {
      const surface: UiSurface = {
        kind: "browser",
        identity: async () => "https://trusted.example/home",
        scope: async () => "https://trusted.example",
        observe: async () => new TextEncoder().encode("<html><body>Trusted</body></html>"),
        perform: async () => undefined,
        close: async () => undefined,
      };
      const ui = createUiControl({
        chain: runtime.effects,
        store: runtime.resources,
        newId: (() => { let n = 0; return () => `ui-${++n}`; })(),
      });
      const attached = ui.attach(surface);
      const observed = await ui.observe({ targetRef: attached.ref, kind: "dom", nowMs: 0 });

      await expectErrorCode(
        () => ui.prepare({ observationRef: observed.ref, action: { what: "navigate", url: "javascript:alert(1)" }, now: NOW, nowMs: 0 }),
        "UI_ACTION_INVALID",
      );
      await expectErrorCode(
        () => ui.prepare({ observationRef: observed.ref, action: { what: "navigate", url: "file:///etc/passwd" }, now: NOW, nowMs: 0 }),
        "UI_ACTION_INVALID",
      );
      await expectErrorCode(
        () => ui.prepare({ observationRef: observed.ref, action: { what: "navigate", url: "https://user:pass@trusted.example/" }, now: NOW, nowMs: 0 }),
        "UI_ACTION_INVALID",
      );

      // Navigating from trusted.example to denied evil.example MUST tighten to deny while preserving current scope.
      const denied = await ui.prepare({
        observationRef: observed.ref,
        action: { what: "navigate", url: "https://evil.example/steal?token=sk-secret#hash" },
        now: NOW,
        nowMs: 0,
      });
      expect(denied.effect.state).toBe("denied");
      expect(denied.effect.proposal.summary).not.toContain("token=sk-secret");
      expect(denied.effect.proposal.summary).not.toContain("#hash");

      // Navigating from about:blank to an allowed site MUST still evaluate on about:blank (ask, never auto-allow).
      const blankSurface: UiSurface = {
        kind: "browser",
        identity: async () => "about:blank",
        scope: async () => "about:blank",
        observe: async () => new TextEncoder().encode("<html></html>"),
        perform: async () => undefined,
        close: async () => undefined,
      };
      const blankTarget = ui.attach(blankSurface);
      const blankObs = await ui.observe({ targetRef: blankTarget.ref, kind: "dom", nowMs: 1 });
      const leavingBlank = await ui.prepare({
        observationRef: blankObs.ref,
        action: { what: "navigate", url: "https://trusted.example/" },
        now: NOW,
        nowMs: 1,
      });
      expect(leavingBlank.effect.state).toBe("awaiting-approval");
      // 跨源跳页这一笔对的是目的地；空白页那边「跳页都要问」的规则照样递进来，所以仍待批。
      expect(leavingBlank.effect.proposal.subject).toMatchObject({ what: "surface", scope: "https://trusted.example", action: "navigate" });
    } finally {
      await runtime.shutdown();
    }
  });

  it("B2: HeartbeatRegistry.stop re-arms remaining heartbeats and backs off when unsettled effects exist", async () => {
    const armed: number[] = [];
    let unsettled = 0;
    let id = 0;
    const registry = createHeartbeatRegistry({
      newId: () => `hb-${++id}`,
      alive: () => true,
      unsettled: () => unsettled,
      arm: (delayMs) => {
        armed.push(delayMs);
        return () => undefined;
      },
    });
    const sessionRef = { kind: "session" as const, id: "s1", revision: 1 };
    const first = registry.register({ sessionRef, everyMs: 100, beat: async () => undefined }, { wallTimeMs: 0, monotonicMs: 0 });
    registry.register({ sessionRef, everyMs: 500, beat: async () => undefined }, { wallTimeMs: 0, monotonicMs: 0 });
    armed.length = 0;
    registry.stop(first.ref);
    expect(armed).toEqual([500]);

    unsettled = 1;
    armed.length = 0;
    const held = await registry.tick(500);
    expect(held.held).toBe("unsettled-effects");
    expect(armed[0]).toBeGreaterThanOrEqual(500);
  });

  it("B2: GoalRegistry.accept rejects draft and void goals", async () => {
    const goals = createGoalRegistry();
    const goal = await goals.propose({
      id: "g1",
      version: 1,
      statement: "ship fix",
      constraints: [],
      acceptance: [{ id: "a1", statement: "tests pass" }],
    });
    await expectErrorCode(
      () => goals.accept(goal.ref, { goalRef: goal.ref, passed: true, unmet: [] }),
      "GOAL_NOT_EXECUTABLE",
    );
    await goals.confirm(goal.ref);
    await goals.void(goal.ref);
    await expectErrorCode(
      () => goals.accept(goal.ref, { goalRef: goal.ref, passed: true, unmet: [] }),
      "GOAL_NOT_EXECUTABLE",
    );
  });

  it("B2: TaskBoard counts a duplicate dependency once in add (113-7 OM-O05) and prune preserves parent of active node", async () => {
    let id = 0;
    const boards = createRunBoard(() => `b-${++id}`);
    const board = await boardOf(boards, {
      keepFinished: 0,
      nodes: [
        { id: "parent", title: "parent", dependsOn: [], onFailure: "block-for-human" },
        { id: "child", title: "child", dependsOn: [], parent: "parent", onFailure: "block-for-human" },
      ],
    });
    const added = await boards.add({
      ref: board.ref,
      expectedVersion: board.version,
      nodes: [{ id: "dup", title: "dup", dependsOn: ["parent", "parent"], onFailure: "block-for-human" }],
    });
    expect(added.nodes.find((n) => n.id === "dup")?.dependsOn).toEqual(["parent"]);
    await boards.transition({ ref: board.ref, expectedVersion: added.version, nodeId: "parent", to: "running" });
    const after = await boards.transition({ ref: board.ref, expectedVersion: boards.get(board.ref).version, nodeId: "parent", to: "failed" });
    // Even with keepFinished=0, the finished "parent" must stay because "child" is still active and references parent="parent".
    // (It cannot succeed while "child" is unfinished; failing is how a parent finishes ahead of its children.)
    expect(after.nodes.some((n) => n.id === "parent")).toBe(true);
  });

  it("B2: runtime.shutdown is idempotent, flushes audit exporter, and gates post-shutdown entrypoints", async () => {
    const exported: AuditEntry[] = [];
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost(),
      preset: "local-agent",
      slots: {
        exporter: {
          impl: {
            async export(entries) {
              await new Promise((resolve) => setTimeout(resolve, 10));
              exported.push(...entries);
            },
          },
        },
      },
    });
    expect(runtime.assembly.slots.exporter.state).toBe("ready");
    const [r1, r2] = await Promise.all([runtime.shutdown(), runtime.shutdown()]);
    expect(r1).toEqual({ cancelled: 0, reconcileRequired: 0 });
    expect(r2).toEqual({ cancelled: 0, reconcileRequired: 0 });
    expect(await runtime.shutdown()).toEqual({ cancelled: 0, reconcileRequired: 0 });

    await expectErrorCode(
      () => runtime.ingestWebPage({ ref: { kind: "source", id: "s1", revision: 1 }, url: "https://example.com" }),
      "RUNTIME_NOT_READY",
    );
    await expectErrorCode(
      () => runtime.migrate({ collectionId: "c1", targetVersion: 2, migrators: [{ from: 1, to: 2, migrate: (x) => x }] }),
      "RUNTIME_NOT_READY",
    );
    await expectErrorCode(() => runtime.sessions.import({}), "RUNTIME_NOT_READY");
    expect(() => runtime.beginIntake({ kind: "authorized-root", id: "r1", revision: 1 })).toThrow(/not ready/i);
  });
});

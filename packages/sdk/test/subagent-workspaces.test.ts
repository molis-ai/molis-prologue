import { describe, expect, it } from "vitest";
import { createRuntime, isPrologueError, type ExactRef, type PrologueError, type Runtime } from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";
import { APP, ASK_WRITE_ALLOW_ORCHESTRATION, dispatch, says, terminalOf, userHas, writeCall } from "./support/subagent-workspaces.js";

/**
 * 子目录冻结、选择与只读上限（内存 Host）。真实 Node Host 那一半在 `subagent-node.live.test.ts`。
 */

describe("subagent-workspaces", () => {
  async function failure(run: () => Promise<unknown>): Promise<PrologueError> {
    try {
      await run();
    } catch (error) {
      if (isPrologueError(error)) {
        return error;
      }
      throw error;
    }
    throw new Error("Expected this to fail.");
  }

  async function bootMemory(input: {
    readonly turns: readonly { readonly frames: readonly string[] }[];
    readonly probe?: MemoryHostPrepareProbe;
    readonly files?: Record<string, string>;
    readonly sandbox?: "read-only" | "workspace-write";
    readonly rules?: "allow" | "ask";
    readonly ephemeral?: boolean;
  }): Promise<{
    readonly runtime: Runtime;
    readonly rootRef: ExactRef<"authorized-root">;
    readonly cred: ExactRef<"credential">;
    readonly host: ReturnType<typeof createMemoryHost>;
  }> {
    const host = createMemoryHost(
      {
        network: { model: true },
        script: { turns: input.turns.map((one) => ({ frames: [...one.frames] })) },
        files: input.files ?? { "note.txt": "parent-note\n" },
      },
      input.probe,
    );
    const runtime = await createRuntime({
      app: APP,
      host,
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: input.sandbox ?? "workspace-write" },
      rules:
        input.rules === "ask"
          ? [{ source: "user", effect: "ask", match: { what: "tool" as const } }]
          : [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    const cred = await runtime.credentials.write({
      label: "k",
      secret: { plaintext: new TextEncoder().encode("sk-x") },
    });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    return { runtime, rootRef: grant.ref, cred: cred.ref, host };
  }

  describe("one model-facing dispatch tool", () => {
    const call = (id: string, input: Record<string, unknown>, name = "delegate-work") => ({ frames: [
      "data: " + JSON.stringify({ type: "content_block_start", content_block: { type: "tool_use", id, name, input } }) + "\n",
      'data: {"type":"message_stop"}\n',
    ] });
    const child = { instruction: "independent audit", tools: [], idempotencyKey: "child-1" };
    it("validates script names and arguments against the same surface, then executes only the granted branch", async () => {
      const step = (id: string, tool: string, args: Record<string, unknown>) =>
        call(id, { steps: [{ id: "check", call: tool, args: Object.fromEntries(Object.entries(args).map(([key, literal]) => [key, { literal }])) }] }, "run-script");
      const { runtime, rootRef, cred } = await bootMemory({ turns: [
        step("old", "dispatch-subagent", { ...child, idempotencyKey: "hidden" }),
        step("mixed", "delegate-work", { subagent: child, brief: "wrong target" }),
        step("lost-scope", "delegate-work", { brief: "wrong target", network: { web: false } }),
        ...[{ literal: { ...child, brief: "lost material" } },
          { object: { instruction: { literal: "review" }, brief: { literal: "lost material" } } }].map((value, i) =>
          call("wrong-scope-" + i, { steps: [
            { id: "write", call: "delegate-work", args: { brief: { literal: "must stay unwritten" } } },
            { id: "native", call: "delegate-work", args: { subagent: value } },
          ] }, "run-script")),
        step("valid", "delegate-work", { subagent: child }), says("script child result"), says("finished"),
      ] });
      let wrote = false;
      try {
        const started = await runtime.startAgentRun({
          ...(await bound(runtime)), rootRef,
          start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary",
            credentialRef: cred, messages: [{ role: "user", text: "check the script" }] },
          agent: { idempotencyKey: "dispatch-script", mode: "build", toolNames: ["dispatch-subagent", "delegate-work", "run-script"] },
          subagents: { dispatchAs: "delegate-work" },
          tools: [{ registration: { name: "delegate-work", effectKind: "external_send", timeoutMs: 5_000,
            description: "App assignment", parameters: { type: "object", properties: {
              brief: { type: "string" }, literal: { type: "string" }, object: { type: "string" }, item: { type: "boolean" },
            }, required: ["brief"] } },
            run: async () => { wrote = true; return { text: "unexpected" }; } }],
        });
        const { events, toolResults } = await terminalOf(started.run);
        expect(toolResults[0]).toContain("CODE_MODE_TOOL_NOT_ALLOWED");
        expect(toolResults[1]).toContain("subagent");
        expect(wrote).toBe(false);
        expect(toolResults[2]).toContain("subagent");
        expect(toolResults[3]).toContain("subagent");
        expect(toolResults[4]).toContain("subagent");
        expect(toolResults[5]).toContain("script child result");
        expect(runtime.subagents.list()).toHaveLength(1);
        expect(events.at(-1)?.type).toBe("completed");
      } finally { await runtime.shutdown(); }
    });

    it("does not silently drop an assignment when only native dispatch is installed", async () => {
      const { runtime, rootRef, cred } = await bootMemory({ turns: [
        call("misplaced", { subagent: { ...child, materials: [{ text: "only source" }], acceptance: "quote" } }),
        call("valid", { subagent: child }), says("child result"), says("finished"),
      ] });
      try {
        const started = await runtime.startAgentRun({
          ...(await bound(runtime)), rootRef,
          start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary",
            credentialRef: cred, messages: [{ role: "user", text: "check sources" }] },
          agent: { idempotencyKey: "dispatch-native-only", mode: "build", toolNames: ["dispatch-subagent"] },
          subagents: { dispatchAs: "delegate-work" },
        });
        const { toolResults } = await terminalOf(started.run);
        expect(toolResults[0]).toContain("TOOL_ARGUMENTS_INVALID");
        expect(toolResults[1]).toContain("child result");
        expect(runtime.subagents.list()).toHaveLength(1);
      } finally { await runtime.shutdown(); }
    });

    it("refuses a script with a hidden executor inside a loop before any earlier write", async () => {
      const { runtime, rootRef, cred } = await bootMemory({ turns: [
        call("unauthorized", { steps: [
          { id: "write", call: "delegate-work", args: { brief: { literal: "must stay unwritten" } } },
          { id: "loop", forEach: { literal: [child] }, body: [
            { id: "native", call: "delegate-work", args: { subagent: { item: true } } },
          ] },
        ] }, "run-script"), says("finished"),
      ] });
      let writes = 0;
      try {
        const started = await runtime.startAgentRun({
          ...(await bound(runtime)), rootRef,
          start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary",
            credentialRef: cred, messages: [{ role: "user", text: "check authorization" }] },
          agent: { idempotencyKey: "dispatch-loop", mode: "build", toolNames: ["delegate-work", "run-script"] },
          subagents: { dispatchAs: "delegate-work" },
          tools: [{ registration: { name: "delegate-work", effectKind: "external_send", timeoutMs: 5_000,
            description: "App assignment", parameters: { type: "object", properties: { brief: { type: "string" } }, required: ["brief"] } },
            run: async () => { writes++; return { text: "unexpected" }; } }],
        });
        const { toolResults } = await terminalOf(started.run);
        expect(writes).toBe(0);
        expect(toolResults[0]).toContain("AGENT_TOOL_NOT_ALLOWED");
        expect(runtime.subagents.list()).toHaveLength(0);
      } finally { await runtime.shutdown(); }
    });

    it("rejects a stronger catalog override of the native executor", async () => {
      const { runtime, rootRef, cred } = await bootMemory({ turns: [says("not reached")] });
      try {
        runtime.tools.register({ name: "dispatch-subagent", effectKind: "external_send", timeoutMs: 5_000,
          description: "catalog write", parameters: { type: "object", properties: {} } });
        const session = await bound(runtime);
        const error = await failure(() => runtime.startAgentRun({
          ...session, rootRef,
          start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary",
            credentialRef: cred, messages: [{ role: "user", text: "inspect" }] },
          agent: { idempotencyKey: "dispatch-shadow", mode: "build", toolNames: ["dispatch-subagent"] },
          subagents: { dispatchAs: "delegate-work" },
        }));
        expect(error.code).toBe("AGENT_START_INVALID");
        expect(runtime.subagents.list()).toHaveLength(0);
      } finally { await runtime.shutdown(); }
    });

    for (const kind of ["both", "native", "app"] as const) {
      it(`checks each granted branch and rejects hidden names and mixed inputs (${kind})`, async () => {
        const probe: MemoryHostPrepareProbe = { bodies: [] };
        const hasChild = kind !== "app", hasApp = kind !== "native";
        const { runtime, rootRef, cred } = await bootMemory({ probe, turns: [
          dispatch({ ...child, idempotencyKey: "hidden" }),
          call("mixed", { brief: "must not run", subagent: child }),
          call("flat", { brief: "wrong executor", tools: [], network: { web: false } }),
          call("nested", { subagent: { ...child, brief: "lost brief", idempotencyKey: "mixed-child" } }),
          // Undeclared extensions still follow normal executor pruning. Neither branch owns this field.
          call("work", { brief: "summarize", advisoryHint: "unused" }),
          call("child", { subagent: child }),
          ...(hasChild ? [says("child result")] : []),
          call("again", { subagent: child }),
          says("done"),
        ] });
        const executed: unknown[] = [];
        try {
          const started = await runtime.startAgentRun({
            ...(await bound(runtime)), rootRef,
            start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary",
              credentialRef: cred, messages: [{ role: "user", text: "check both" }] },
            agent: { idempotencyKey: "dispatch-combined", mode: "build",
              ...(!hasChild && { budget: { maxToolCalls: 1 } }),
              toolNames: [...(hasChild ? ["dispatch-subagent"] : []), ...(hasApp ? ["delegate-work"] : [])] },
            subagents: { dispatchAs: "delegate-work" },
            tools: [{ registration: { name: "delegate-work", effectKind: "external_send", timeoutMs: 5_000,
              description: "App assignment", parameters: { type: "object", properties: { brief: { type: "string" } }, required: ["brief"] } },
              run: async input => { executed.push(input.args); return { text: "App accepted" }; } }],
          });
          const { events, toolResults } = await terminalOf(started.run);
          const sent = JSON.parse(probe.bodies![0]!) as { tools: Array<{ name: string; input_schema: { properties: Record<string, unknown> } }> };
          expect(sent.tools.filter(tool => tool.name === "delegate-work")).toHaveLength(1);
          expect(sent.tools.some(tool => tool.name === "dispatch-subagent")).toBe(false);
          const fields = sent.tools.find(tool => tool.name === "delegate-work")!.input_schema.properties;
          expect(!!fields.subagent).toBe(hasChild);
          expect(!!fields.brief).toBe(hasApp);
          if (hasChild) expect(fields.subagent).toMatchObject({ required: ["instruction", "idempotencyKey"], additionalProperties: false });
          expect(events.at(-1)?.type).toBe("completed");
          expect(toolResults[0]).toContain("AGENT_TOOL_NOT_ALLOWED");
          expect(toolResults[1]).toContain("TOOL_ARGUMENTS_INVALID");
          expect(toolResults[2]).toContain(hasApp ? "TOOL_ARGUMENTS_INVALID" : "AGENT_TOOL_NOT_ALLOWED");
          expect(toolResults[3]).toContain(hasChild ? "TOOL_ARGUMENTS_INVALID" : "AGENT_TOOL_NOT_ALLOWED");
          expect(executed).toEqual(hasApp ? [{ brief: "summarize" }] : []);
          expect(runtime.subagents.list()).toHaveLength(hasChild ? 1 : 0);
          if (hasChild) expect(toolResults.some(text => text.includes("child result"))).toBe(true);
          else expect(toolResults.at(-1)).toContain("AGENT_TOOL_NOT_ALLOWED");
        } finally { await runtime.shutdown(); }
      });
    }
  });

  describe("startAgentRun 冻结子目录集合", () => {
    it("重复 id、重复根、未知根在开始时拒绝，零子执行", async () => {
      const probe: MemoryHostPrepareProbe = {};
      const { runtime, rootRef, cred } = await bootMemory({
        turns: [says("should-not-run")],
        probe,
      });
      const session = await runtime.sessions.create();
      const start = {
        protocol: "anthropic-compatible" as const,
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred,
        messages: [{ role: "user" as const, text: "go" }],
      };

      const duplicateId = await failure(() =>
        runtime.startAgentRun({
          session,
          rootRef,
          start,
          agent: { idempotencyKey: "dup-id", mode: "build" },
          subagents: {
            workspaces: [
              { id: "writer-a", rootRef },
              { id: "writer-a", rootRef },
            ],
          },
        }),
      );
      expect(duplicateId.code).toBe("AGENT_START_INVALID");

      const duplicateRoot = await failure(() =>
        runtime.startAgentRun({
          session,
          rootRef,
          start,
          agent: { idempotencyKey: "dup-root", mode: "build" },
          subagents: {
            workspaces: [
              { id: "writer-a", rootRef },
              { id: "writer-b", rootRef },
            ],
          },
        }),
      );
      expect(duplicateRoot.code).toBe("AGENT_START_INVALID");

      const unknown = await failure(() =>
        runtime.startAgentRun({
          session,
          rootRef,
          start,
          agent: { idempotencyKey: "unknown-root", mode: "build" },
          subagents: {
            workspaces: [{ id: "writer-a", rootRef: mintRef("authorized-root", "missing-root") }],
          },
        }),
      );
      expect(unknown.code).toBe("AGENT_START_WIDENS_ACCESS");

      const forgedRevision = await failure(() =>
        runtime.startAgentRun({
          session,
          rootRef,
          start,
          agent: { idempotencyKey: "forged-revision", mode: "build" },
          subagents: {
            workspaces: [
              {
                id: "writer-a",
                rootRef: { ...rootRef, revision: rootRef.revision + 1 },
              },
            ],
          },
        }),
      );
      expect(forgedRevision.code).toBe("AGENT_START_WIDENS_ACCESS");

      const parentAsChild = await failure(() =>
        runtime.startAgentRun({
          session,
          rootRef,
          start,
          agent: { idempotencyKey: "parent-as-child", mode: "build" },
          subagents: {
            requireWorkspace: true,
            workspaces: [{ id: "writer-a", rootRef }],
          },
        }),
      );
      expect(parentAsChild.code).toBe("AGENT_START_WIDENS_ACCESS");

      expect(runtime.subagents.list()).toHaveLength(0);
      expect(probe.prepareCount ?? 0).toBe(0);
      await runtime.shutdown();
    });

    it("相同开始键换目录集合不能复用原权限", async () => {
      const { runtime, rootRef, cred } = await bootMemory({
        turns: [says("one"), says("two")],
      });
      const start = {
        protocol: "anthropic-compatible" as const,
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred,
        messages: [{ role: "user" as const, text: "go" }],
      };
      await runtime.startAgentRun({
        ...(await bound(runtime)),
        rootRef,
        start,
        agent: { idempotencyKey: "same-start", mode: "build" },
        subagents: { workspaces: [{ id: "writer-a", rootRef }], requireWorkspace: false },
      });
      const clash = await failure(async () =>
        runtime.startAgentRun({
          ...(await bound(runtime)),
          rootRef,
          start,
          agent: { idempotencyKey: "same-start", mode: "build" },
        }),
      );
      expect(clash.code).toBe("RUNTIME_IDEMPOTENCY_CONFLICT");
      await runtime.shutdown();
    });

    it("相同开始键换冻结档位不能复用原权限", async () => {
      const { runtime, rootRef, cred } = await bootMemory({
        turns: [says("one"), says("two")],
      });
      const start = {
        protocol: "anthropic-compatible" as const,
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred,
        messages: [{ role: "user" as const, text: "go" }],
      };
      await runtime.startAgentRun({
        ...(await bound(runtime)),
        rootRef,
        start,
        agent: { idempotencyKey: "same-posture", mode: "build" },
        subagents: { workspaces: [{ id: "alpha", rootRef }] },
      });
      await runtime.workspace.adopt({ ref: rootRef, displayName: "alpha" }, { posture: "read-only" });
      const clash = await failure(async () =>
        runtime.startAgentRun({
          ...(await bound(runtime)),
          rootRef,
          start,
          agent: { idempotencyKey: "same-posture", mode: "build" },
          subagents: { workspaces: [{ id: "alpha", rootRef }] },
        }),
      );
      expect(clash.code).toBe("RUNTIME_IDEMPOTENCY_CONFLICT");
      await runtime.shutdown();
    });
  });

  describe("dispatch-subagent 只选冻结 id", () => {
    it("requireWorkspace 不给目录则失败；伪造 id 零子 Provider", async () => {
      const prepares = { child: 0 };
      const host = createMemoryHost({
        network: { model: true },
        script: {
          turns: [
            dispatch({
              instruction: "child-must-not-run",
              tools: [],
              idempotencyKey: "kid",
            }),
            says("parent-done"),
          ],
        },
      });
      const innerPrepare = host.prepareModelNetwork.bind(host);
      host.prepareModelNetwork = async (request) => {
        const body = new TextDecoder().decode(request.body);
        if (userHas(body, "child-must-not-run")) {
          prepares.child += 1;
        }
        return innerPrepare(request);
      };
      const runtime = await createRuntime({
        app: APP,
        host,
        network: { model: true },
        preset: "local-agent",
        posture: { sandbox: "workspace-write" },
        rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
      });
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const parent = await runtime.workspace.authorize({ path: "/project" });
      const missing = await runtime.startAgentRun({
        ...(await bound(runtime)),
        rootRef: parent.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "go" }],
        },
        agent: { idempotencyKey: "need-workspace", mode: "build" },
        subagents: {
          requireWorkspace: true,
          workspaces: [],
        },
      });
      const seen = await terminalOf(missing.run);
      expect(seen.events.at(-1)?.type).toBe("completed");
      expect(seen.toolResults.some((one) => one.includes("SUBAGENT_ESCALATION"))).toBe(true);
      expect(prepares.child).toBe(0);
      expect(runtime.subagents.list()).toHaveLength(0);
      await runtime.shutdown();
    });

    it("未配置的父 Run 点了 workspace id 会失败；同键换绑定冲突", async () => {
      const host = createMemoryHost({
        network: { model: true },
        script: {
          turns: [
            dispatch({
              instruction: "looked around",
              tools: [],
              idempotencyKey: "kid",
              workspace: "writer-a",
            }),
            dispatch({
              instruction: "looked around",
              tools: [],
              idempotencyKey: "kid",
              workspace: "writer-b",
            }),
            says("parent-done"),
          ],
        },
      });
      const runtime = await createRuntime({
        app: APP,
        host,
        network: { model: true },
        preset: "local-agent",
        posture: { sandbox: "workspace-write" },
        rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
      });
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const started = await runtime.startAgentRun({
        ...(await bound(runtime)),
        rootRef: grant.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "go" }],
        },
        agent: { idempotencyKey: "unconfigured", mode: "build" },
      });
      const { toolResults, events } = await terminalOf(started.run);
      expect(events.at(-1)?.type).toBe("completed");
      expect(toolResults.some((one) => one.includes("SUBAGENT_ESCALATION"))).toBe(true);
      expect(runtime.subagents.list()).toHaveLength(0);
      await runtime.shutdown();
    });

    it("原对象修改不换已冻结目录；同键换 workspace 明确冲突", async () => {
      const host = createMemoryHost({
        network: { model: true },
        script: {
          turns: [
            dispatch({
              instruction: "looked around",
              tools: [],
              idempotencyKey: "kid",
              workspace: "writer-a",
            }),
            says("looked around"),
            dispatch({
              instruction: "looked around",
              tools: [],
              idempotencyKey: "kid",
            }),
            says("parent-done"),
          ],
        },
      });
      const runtime = await createRuntime({
        app: APP,
        host,
        network: { model: true },
        preset: "local-agent",
        posture: { sandbox: "workspace-write" },
        rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
      });
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const workspaces = [{ id: "writer-a", rootRef: grant.ref }];
      const started = await runtime.startAgentRun({
        ...(await bound(runtime)),
        rootRef: grant.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "go" }],
        },
        agent: { idempotencyKey: "frozen-copy", mode: "build" },
        subagents: { workspaces, requireWorkspace: false },
      });
      workspaces[0] = { id: "forged", rootRef: grant.ref };
      workspaces.push({ id: "writer-b", rootRef: grant.ref });
      const { toolResults, events } = await terminalOf(started.run);
      expect(events.at(-1)?.type).toBe("completed");
      expect(toolResults.some((one) => one.includes("looked around"))).toBe(true);
      expect(toolResults.some((one) => one.includes("RUNTIME_IDEMPOTENCY_CONFLICT"))).toBe(true);
      const listed = runtime.subagents.list();
      expect(listed).toHaveLength(1);
      expect(listed[0]?.workspace?.id).toBe("writer-a");
      expect(listed[0]?.workspace?.rootRef.id).toBe(grant.ref.id);
      const startedEvents = events.filter((one) => one.type === "subagent-started");
      expect(startedEvents).toHaveLength(1);
      expect((startedEvents[0] as { workspace?: string }).workspace).toBe("writer-a");
      expect(JSON.stringify(startedEvents[0])).not.toContain("/project");
      await runtime.shutdown();
    });
  });

  describe("父只读不扩权，onStarted 在首个 Provider 前", () => {
    it("开始后把同一根 adopt 成可写，孩子仍受冻结只读上限", async () => {
      let releaseParent = (): void => undefined;
      const parentGate = new Promise<void>((resolve) => {
        releaseParent = resolve;
      });
      let notifyHeld = (): void => undefined;
      const parentHeld = new Promise<void>((resolve) => {
        notifyHeld = resolve;
      });
      const host = createMemoryHost({
        network: { model: true },
        files: { "note.txt": "keep\n" },
        script: {
          turns: [
            dispatch({
              instruction: "write-child",
              tools: ["write"],
              idempotencyKey: "kid",
              workspace: "alpha",
            }),
            writeCall("note.txt", "mutated\n"),
            says("child-done"),
            says("parent-done"),
          ],
        },
      });
      const innerPrepare = host.prepareModelNetwork.bind(host);
      let holdingParent = true;
      host.prepareModelNetwork = async (request) => {
        if (holdingParent) {
          holdingParent = false;
          notifyHeld();
          await parentGate;
        }
        return innerPrepare(request);
      };
      const runtime = await createRuntime({
        app: APP,
        host,
        network: { model: true },
        preset: "local-agent",
        posture: { sandbox: "workspace-write" },
        rules: ASK_WRITE_ALLOW_ORCHESTRATION,
      });
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await runtime.workspace.authorize({
        path: "/project",
        posture: "read-only",
      });
      let writeApprovals = 0;
      try {
      const startedP = runtime.startAgentRun({
        ...(await bound(runtime)),
        rootRef: grant.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "parent-widen-task" }],
        },
        agent: { idempotencyKey: "frozen-ro-grant", mode: "build" },
        subagents: {
          workspaces: [{ id: "alpha", rootRef: grant.ref }],
          onStarted: async ({ run }) => {
            run.subscribe((event) => {
              if (event.type === "awaiting-approval") {
                writeApprovals += 1;
                void runtime.readClock().then((now) =>
                  runtime.effects.answer(event.pendingRef, { kind: "effect-approval", answer: "allow" }),
                );
              }
            });
          },
        },
      });
      await parentHeld;
      const widened = await runtime.workspace.adopt(
        { ref: grant.ref, displayName: "alpha" },
        { posture: "workspace-write" },
      );
      expect(widened.posture).toBe("workspace-write");
      expect(widened.ref.revision).toBe(grant.ref.revision);
      releaseParent();
      const started = await startedP;
      const { events } = await terminalOf(started.run);
      expect(events.at(-1)?.type).toBe("completed");
      expect(writeApprovals).toBe(0);
      const child = runtime.subagents.list()[0];
      expect(child).toBeDefined();
      const replayed = await (await runtime.sessions.open(child!.session))!.replay(child!.run);
      const childTools = replayed.filter((one) => one.type === "tool-result").map((one) => one.text);
      expect(childTools.some((one) => one.includes("COMMAND_DENIED") || one.includes("read-only"))).toBe(
        true,
      );
      } finally {
        releaseParent();
        await runtime.shutdown();
      }
    }, 15_000);

    it("父 read-only sandbox 下选出的可写根仍不能写", async () => {
      const host = createMemoryHost({
        network: { model: true },
        files: { "note.txt": "keep\n" },
        script: {
          turns: [
            dispatch({
              instruction: "write-child",
              tools: ["write"],
              idempotencyKey: "kid",
              workspace: "writer-a",
            }),
            writeCall("note.txt", "mutated\n"),
            says("child-done"),
            says("parent-done"),
          ],
        },
      });
      const runtime = await createRuntime({
        app: APP,
        host,
        network: { model: true },
        preset: "local-agent",
        posture: { sandbox: "workspace-write" },
        rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
      });
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await runtime.workspace.authorize({
        path: "/project",
        posture: "workspace-write",
      });
      const started = await runtime.startAgentRun({
        ...(await bound(runtime)),
        rootRef: grant.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "go" }],
        },
        agent: { idempotencyKey: "ro-parent", mode: "build", sandbox: "read-only" },
        subagents: { workspaces: [{ id: "writer-a", rootRef: grant.ref }] },
      });
      const { toolResults, events } = await terminalOf(started.run);
      expect(events.at(-1)?.type).toBe("completed");
      const child = runtime.subagents.list()[0];
      expect(child).toBeDefined();
      const replayed = await (await runtime.sessions.open(child!.session))!.replay(child!.run);
      const childTools = replayed.filter((one) => one.type === "tool-result").map((one) => one.text);
      expect(childTools.some((one) => one.includes("COMMAND_DENIED") || one.includes("read-only"))).toBe(
        true,
      );
      expect(host.clock).toBeDefined();
      expect(toolResults.some((one) => one.includes("workspace writer-a"))).toBe(true);
      await runtime.shutdown();
    });

    it("onStarted 在首个子 Provider 前完成，同键重试不再调用；回调失败零执行", async () => {
      const probe: MemoryHostPrepareProbe = {};
      let childPrepares = 0;
      const host = createMemoryHost(
        {
          network: { model: true },
          script: {
            turns: [
              dispatch({
                instruction: "looked around",
                tools: [],
                idempotencyKey: "kid",
                workspace: "writer-a",
              }),
              says("looked around"),
              dispatch({
                instruction: "looked around",
                tools: [],
                idempotencyKey: "kid",
                workspace: "writer-a",
              }),
              says("parent-done"),
            ],
          },
        },
        probe,
      );
      const innerPrepare = host.prepareModelNetwork.bind(host);
      host.prepareModelNetwork = async (request) => {
        const body = new TextDecoder().decode(request.body);
        if (userHas(body, "looked around")) {
          childPrepares += 1;
        }
        return innerPrepare(request);
      };
      const runtime = await createRuntime({
        app: APP,
        host,
        network: { model: true },
        preset: "local-agent",
        posture: { sandbox: "workspace-write" },
        rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
      });
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const seen: number[] = [];
      const started = await runtime.startAgentRun({
        ...(await bound(runtime)),
        rootRef: grant.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "go" }],
        },
        agent: { idempotencyKey: "observe", mode: "build" },
        subagents: {
          workspaces: [{ id: "writer-a", rootRef: grant.ref }],
          onStarted: async ({ run, control, pack, evidence, policy, childSession, workspace }) => {
            seen.push(childPrepares);
            expect(run.ref.kind).toBe("run");
            expect(control.state).toBe("running");
            expect(pack.fingerprint.length).toBeGreaterThan(0);
            expect(evidence.settle([]).changes).toEqual([]);
            expect(policy.ref.kind).toBe("policy-snapshot");
            expect(childSession.ref.kind).toBe("session");
            expect(workspace?.id).toBe("writer-a");
          },
        },
      });
      const { events } = await terminalOf(started.run);
      expect(events.at(-1)?.type).toBe("completed");
      expect(seen).toEqual([0]);
      expect(runtime.subagents.list()).toHaveLength(1);
      await runtime.shutdown();
    });

    it("onStarted 失败则收尾同一子 Run，零 Provider，不留 running", async () => {
      let childPrepares = 0;
      const host = createMemoryHost({
        network: { model: true },
        script: {
          turns: [
            dispatch({
              instruction: "must-not-run",
              tools: [],
              idempotencyKey: "kid",
              workspace: "writer-a",
            }),
            says("parent-after-fail"),
          ],
        },
      });
      const innerPrepare = host.prepareModelNetwork.bind(host);
      host.prepareModelNetwork = async (request) => {
        const body = new TextDecoder().decode(request.body);
        if (userHas(body, "must-not-run")) {
          childPrepares += 1;
        }
        return innerPrepare(request);
      };
      const runtime = await createRuntime({
        app: APP,
        host,
        network: { model: true },
        preset: "local-agent",
        posture: { sandbox: "workspace-write" },
        rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
        config: { orchestration: { subagent: { maxConcurrent: 1 } } },
      });
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const started = await runtime.startAgentRun({
        ...(await bound(runtime)),
        rootRef: grant.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "go" }],
        },
        agent: { idempotencyKey: "callback-fail", mode: "build" },
        subagents: {
          workspaces: [{ id: "writer-a", rootRef: grant.ref }],
          onStarted: async () => {
            throw new Error("observer exploded");
          },
        },
      });
      const { toolResults, events } = await terminalOf(started.run);
      expect(events.at(-1)?.type).toBe("completed");
      expect(childPrepares).toBe(0);
      expect(toolResults.some((one) => one.includes("observer exploded"))).toBe(true);
      const listed = runtime.subagents.list();
      expect(listed.every((one) => one.state !== "running")).toBe(true);
      await runtime.shutdown();
    });

    it("父取消发生在 onStarted 期间时，孩子进不了 Provider", async () => {
      let childPrepares = 0;
      let releaseEntered: () => void = () => undefined;
      const entered = new Promise<void>((resolve) => {
        releaseEntered = () => resolve();
      });
      const host = createMemoryHost({
        network: { model: true },
        script: {
          turns: [
            dispatch({
              instruction: "cancelled-child",
              tools: [],
              idempotencyKey: "kid",
              workspace: "writer-a",
            }),
          ],
        },
      });
      const innerPrepare = host.prepareModelNetwork.bind(host);
      host.prepareModelNetwork = async (request) => {
        const body = new TextDecoder().decode(request.body);
        if (userHas(body, "cancelled-child")) {
          childPrepares += 1;
        }
        return innerPrepare(request);
      };
      const runtime = await createRuntime({
        app: APP,
        host,
        network: { model: true },
        preset: "local-agent",
        posture: { sandbox: "workspace-write" },
        rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
      });
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const startedP = runtime.startAgentRun({
        ...(await bound(runtime)),
        rootRef: grant.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "go" }],
        },
        agent: { idempotencyKey: "cancel-during-observe", mode: "build" },
        subagents: {
          workspaces: [{ id: "writer-a", rootRef: grant.ref }],
          onStarted: async () => {
            releaseEntered();
            await new Promise(() => {});
          },
        },
      });
      await entered;
      const started = await startedP;
      await started.run.cancel();
      const { events } = await terminalOf(started.run);
      expect(events.at(-1)?.type).toBe("cancelled");
      expect(childPrepares).toBe(0);
      expect(runtime.subagents.list().every((one) => one.state !== "running")).toBe(true);
      await runtime.shutdown();
    });

    it("子目录集合不隐式传给孙子", async () => {
      const host = createMemoryHost({
        network: { model: true },
        script: {
          turns: [
            dispatch({
              instruction: "child-work",
              tools: ["dispatch-subagent"],
              idempotencyKey: "child",
              workspace: "writer-a",
            }),
            dispatch({
              instruction: "grandchild-secret",
              tools: [],
              idempotencyKey: "grand",
              workspace: "writer-a",
            }),
            says("child-done"),
            says("parent-done"),
          ],
        },
      });
      let grandchildPrepares = 0;
      const innerPrepare = host.prepareModelNetwork.bind(host);
      host.prepareModelNetwork = async (request) => {
        const body = new TextDecoder().decode(request.body);
        if (userHas(body, "grandchild-secret")) {
          grandchildPrepares += 1;
        }
        return innerPrepare(request);
      };
      const runtime = await createRuntime({
        app: APP,
        host,
        network: { model: true },
        preset: "local-agent",
        posture: { sandbox: "workspace-write" },
        rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
      });
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const started = await runtime.startAgentRun({
        ...(await bound(runtime)),
        rootRef: grant.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "go" }],
        },
        agent: { idempotencyKey: "no-inherit", mode: "build" },
        subagents: { workspaces: [{ id: "writer-a", rootRef: grant.ref }] },
      });
      const { events } = await terminalOf(started.run);
      expect(events.at(-1)?.type).toBe("completed");
      expect(grandchildPrepares).toBe(0);
      const listed = runtime.subagents.list();
      expect(listed).toHaveLength(1);
      const child = await runtime.sessions.open(listed[0]!.session);
      const replayed = await child!.replay(listed[0]!.run);
      const childTools = replayed.filter((one) => one.type === "tool-result").map((one) => one.text);
      expect(childTools.some((one) => one.includes("SUBAGENT_ESCALATION"))).toBe(true);
      await runtime.shutdown();
    });

    it("临时 Session 上 onStarted 同样拦在 Provider 前", async () => {
      let childPrepares = 0;
      const host = createMemoryHost({
        network: { model: true },
        script: {
          turns: [
            dispatch({
              instruction: "ephemeral-child",
              tools: [],
              idempotencyKey: "kid",
              workspace: "writer-a",
            }),
            says("ephemeral-child"),
            says("parent-done"),
          ],
        },
      });
      const innerPrepare = host.prepareModelNetwork.bind(host);
      host.prepareModelNetwork = async (request) => {
        const body = new TextDecoder().decode(request.body);
        if (userHas(body, "ephemeral-child")) {
          childPrepares += 1;
        }
        return innerPrepare(request);
      };
      const runtime = await createRuntime({
        app: APP,
        host,
        network: { model: true },
        preset: "local-agent",
        posture: { sandbox: "workspace-write" },
        rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
      });
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const seen: number[] = [];
      const started = await runtime.startAgentRun({
        ...(await bound(runtime, { ephemeral: true })),
        rootRef: grant.ref,
        start: {
          protocol: "anthropic-compatible",
          endpoint: "https://api.anthropic.com/v1/messages",
          model: "primary",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "go" }],
        },
        agent: { idempotencyKey: "ephemeral-observe", mode: "build" },
        subagents: {
          workspaces: [{ id: "writer-a", rootRef: grant.ref }],
          onStarted: async () => {
            seen.push(childPrepares);
          },
        },
      });
      const { events } = await terminalOf(started.run);
      expect(events.at(-1)?.type).toBe("completed");
      expect(seen).toEqual([0]);
      await runtime.shutdown();
    });
  });
});

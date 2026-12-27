import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CODING_TOOLS,
  createRuntime,
  OFFICIAL_CODING_PACK,
  type ModelEvent,
  type PrologueError,
  type PrologueHost,
  type Runtime,
  type ScenarioPack,
  type Session,
  type ToolRegistration,
} from "../src/index.js";
import { createNodeHost } from "../src/node.js";
import { createMemoryHost, type MemoryHostScript } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

/** Advertised OpenAI-compatible names. Independent of production encoding. */
const WIRE = {
  "coding.git-status": "coding_git-status",
  "coding.edit-notebook-cell": "coding_edit-notebook-cell",
  "acme.alpha-tool": "acme_alpha-tool",
  "acme.beta-tool": "acme_beta-tool",
  "acme.rebind-tool": "acme_rebind-tool",
  "acme.mutate-tool": "acme_mutate-tool",
  "acme.keep-tool": "acme_keep-tool",
  "acme.need-tool": "acme_need-tool",
  "acme.shared-tool": "acme_shared-tool",
  "acme.keepfail-tool": "acme_keepfail-tool",
  "acme.store-tool": "acme_store-tool",
  "acme.bare-tool": "acme_bare-tool",
} as const;

const failureAsync = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

/** `name` is the advertised wire name, not the logical catalog name. */
function openaiTool(id: string, name: string, args: Readonly<Record<string, unknown>> = {}) {
  return {
    frames: [
      `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"${id}","function":{"name":"${name}","arguments":${JSON.stringify(
        JSON.stringify(args),
      )}}}]}}]}\n`,
      "data: [DONE]\n",
    ],
  };
}

function say(text: string) {
  return {
    frames: [`data: {"choices":[{"delta":{"content":"${text}"}}]}\n`, "data: [DONE]\n"],
  };
}

function codingHost(script: MemoryHostScript) {
  return createMemoryHost({
    capabilities: { "workspace.write": "present", "workspace.command": "present" },
    files: { "a.ts": "export const a = 1;\n", "a.ipynb": "{}\n" },
    script,
  });
}

function oneToolPack(input: {
  readonly id: string;
  readonly tool: string;
  readonly effectKind?: ToolRegistration["effectKind"];
}) {
  const pack: ScenarioPack = {
    id: input.id,
    permissions: { tools: [input.tool], network: [], paths: [] },
    memory: { scope: "session", write: "deny" },
    needs: { hostCapabilities: [] },
    roster: [{ role: "planner", skills: [], writes: false }],
    planning: { plannedBy: "planner", planFirst: true },
    config: {},
  };
  const registration: ToolRegistration = {
          name: input.tool,
          description: "session-owned executor probe",
          parameters: { type: "object", properties: {}, required: [], additionalProperties: false },
          effectKind: input.effectKind ?? "read",
          timeoutMs: 1_000,
          idempotent: true,
        };
  return { pack, registration };
}

function codingTools(
  label: string,
  ran: string[],
  git?: { readonly wait?: Promise<void>; readonly onStart?: () => void },
) {
  const note =
    (executor: string) =>
    async (input: { readonly registration: ToolRegistration }): Promise<string> => {
      ran.push(`${label}:${input.registration.name}`);
      if (executor === "git") {
        git?.onStart?.();
        if (git?.wait !== undefined) {
          await git.wait;
        }
      }
      return `${label} ran ${input.registration.name}`;
    };
  return Object.entries(CODING_TOOLS).map(([label, registration]) => ({ registration, run: note(label) }));
}

async function waitTerminal(
  run: { subscribe: (fn: (event: ModelEvent) => void) => void },
  onEvent?: (event: ModelEvent) => void,
): Promise<ModelEvent[]> {
  const seen: ModelEvent[] = [];
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("run did not finish")), 8_000);
    run.subscribe((event) => {
      seen.push(event);
      onEvent?.(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        clearTimeout(timer);
        resolve();
      }
    });
  });
  return seen;
}

async function waitFor(check: () => boolean, label: string): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > 5_000) {
      throw new Error(`timed out waiting for ${label}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

async function agentRuntime(input: {
  readonly host: ReturnType<typeof createMemoryHost> | PrologueHost;
  readonly rules?: Parameters<typeof createRuntime>[0]["rules"];
  readonly posture?: Parameters<typeof createRuntime>[0]["posture"];
}): Promise<Runtime> {
  return createRuntime({
    app: APP,
    host: input.host,
    preset: "local-agent",
    network: { model: true },
    rules: input.rules ?? [{ source: "user", effect: "allow", match: { what: "tool" } }],
    ...(input.posture === undefined ? {} : { posture: input.posture }),
  });
}

async function runOnce(
  runtime: Runtime,
  session: Session,
  text: string,
  extra: { readonly history?: "session"; readonly onEvent?: (event: ModelEvent) => void } = {},
): Promise<ModelEvent[]> {
  const cred = await runtime.credentials.write({
    label: `k-${Math.random()}`,
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const { run } = await runtime.startAgentRun({
    session,
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text }],
    },
    agent: { idempotencyKey: `bind-${Math.random()}`, mode: "build" },
    ...(extra.history === undefined ? {} : { history: extra.history }),
  });
  return waitTerminal(run, extra.onEvent);
}

function withFailingSessionCreate(host: PrologueHost, failOn: number): PrologueHost {
  let commits = 0;
  const storage = host.storage;
  return {
    ...host,
    storage: {
      get: (input) => storage.get(input),
      list: (input) => storage.list(input),
      commit: async (input) => {
        if (input.kind === "sessions" || input.kind.endsWith("~sessions")) {
          commits += 1;
          if (commits === failOn) {
            throw new Error("injected session create failure");
          }
        }
        return storage.commit(input);
      },
      commitBatch: (inputs) => storage.commitBatch(inputs),
      remove: (input) => storage.remove(input),
      purge: (input) => storage.purge(input),
      discard: (input) => storage.discard(input),
      readSecure: (input) => storage.readSecure(input),
    },
  };
}

function withScriptedModel(
  host: PrologueHost,
  turns: readonly { readonly frames: readonly string[] }[],
): PrologueHost {
  let turn = 0;
  let handleSeq = 0;
  return {
    ...host,
    async prepareModelNetwork() {
      return { id: `script-${(handleSeq += 1)}` };
    },
    async executeModelNetwork({ onFrame }) {
      const current = turns[turn];
      turn += 1;
      if (current === undefined) {
        throw new Error("no more scripted turns");
      }
      for (const frame of current.frames) {
        onFrame(frame);
      }
      return "completed";
    },
    async cancelModelNetwork() {
      return;
    },
    async inspectModelNetwork() {
      return { status: "completed", dispatched: true, retryable: false, retryAfterMs: undefined };
    },
  };
}

describe("相同 pack：两条 Session 各自的执行器，交错也不串", () => {
  it("**两次 create 同一个包都成功，各自跑到自己的回调**", async () => {
    const ran: string[] = [];
    const runtime = await agentRuntime({
      host: codingHost({
        turns: [
          openaiTool("a1", WIRE["coding.git-status"]),
          say("a"),
          openaiTool("b1", WIRE["coding.git-status"]),
          say("b"),
        ],
      }),
    });
    try {
      const sessionA = await runtime.sessions.create({
        pack: OFFICIAL_CODING_PACK,
        tools: codingTools("A", ran),
      });
      const sessionB = await runtime.sessions.create({
        pack: OFFICIAL_CODING_PACK,
        tools: codingTools("B", ran),
      });
      expect(runtime.tools.listWithState()).toEqual([]);
      await runOnce(runtime, sessionA, "status-a");
      await runOnce(runtime, sessionB, "status-b");
      expect(ran).toEqual(["A:coding.git-status", "B:coding.git-status"]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("**第一条 Run 还在等，另一条绑了同名回调，后续调用仍是原绑定**", async () => {
    const ran: string[] = [];
    let releaseFirst!: () => void;
    const firstHold = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let firstStarted = false;
    const runtime = await agentRuntime({
      host: codingHost({
        turns: [
          openaiTool("a1", WIRE["coding.git-status"]),
          openaiTool("a2", WIRE["coding.git-status"]),
          say("a-done"),
          openaiTool("b1", WIRE["coding.git-status"]),
          say("b-done"),
        ],
      }),
    });
    try {
      const sessionA = await runtime.sessions.create({
        pack: OFFICIAL_CODING_PACK,
        tools: codingTools("A", ran, {
          wait: firstHold,
          onStart: () => {
            firstStarted = true;
          },
        }),
      });
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const started = await runtime.startAgentRun({
        session: sessionA,
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "twice" }],
        },
        agent: { idempotencyKey: `hold-${Math.random()}`, mode: "build" },
      });
      await waitFor(() => firstStarted, "A's first tool call");
      const sessionB = await runtime.sessions.create({
        pack: OFFICIAL_CODING_PACK,
        tools: codingTools("B", ran),
      });
      releaseFirst();
      await waitTerminal(started.run);
      await runOnce(runtime, sessionB, "b");
      expect(ran.filter((one) => one.startsWith("A:"))).toEqual([
        "A:coding.git-status",
        "A:coding.git-status",
      ]);
      expect(ran.filter((one) => one.startsWith("B:"))).toEqual(["B:coding.git-status"]);
    } finally {
      releaseFirst();
      await runtime.shutdown();
    }
  });
});

describe("不同 pack 共用执行器名也不串", () => {
  it("**两个包同一个 executor 名字，各跑各的回调**", async () => {
    const ran: string[] = [];
    const alpha = oneToolPack({ id: "acme.alpha", tool: "acme.alpha-tool" });
    const beta = oneToolPack({ id: "acme.beta", tool: "acme.beta-tool" });
    const runtime = await agentRuntime({
      host: createMemoryHost({
        script: {
          turns: [openaiTool("a1", WIRE["acme.alpha-tool"]), say("a"), openaiTool("b1", WIRE["acme.beta-tool"]), say("b")],
        },
      }),
    });
    try {
      const sessionA = await runtime.sessions.create({
        pack: alpha.pack,
        tools: [{ registration: alpha.registration, run: async () => {
          ran.push("alpha");
          return "alpha-ok";
        } }],
      });
      const sessionB = await runtime.sessions.create({
        pack: beta.pack,
        tools: [{ registration: beta.registration, run: async () => {
          ran.push("beta");
          return "beta-ok";
        } }],
      });
      const seenA = await runOnce(runtime, sessionA, "a");
      const seenB = await runOnce(runtime, sessionB, "b");
      expect(seenA.some((one) => one.type === "tool-result" && one.text.includes("alpha-ok"))).toBe(true);
      expect(seenB.some((one) => one.type === "tool-result" && one.text.includes("beta-ok"))).toBe(true);
      expect(ran).toEqual(["alpha", "beta"]);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("显式重新绑定只影响下一次 Run", () => {
  it("**正在跑的原 Run 不变，历史和 Session id 不变**", async () => {
    const ran: string[] = [];
    let releaseFirst!: () => void;
    const firstHold = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let firstStarted = false;
    const { pack, registration } = oneToolPack({ id: "acme.rebind", tool: "acme.rebind-tool" });
    const runtime = await agentRuntime({
      host: createMemoryHost({
        script: {
          turns: [
            openaiTool("a1", WIRE["acme.rebind-tool"]),
            openaiTool("a2", WIRE["acme.rebind-tool"]),
            say("first-run"),
            openaiTool("n1", WIRE["acme.rebind-tool"]),
            say("next-run"),
          ],
        },
      }),
    });
    try {
    const first = async () => {
          ran.push("first");
          if (!firstStarted) {
            firstStarted = true;
            await firstHold;
          }
          return "first-ok";
    };
    const session = await runtime.sessions.create({ pack, tools: [{ registration, run: first }] });
      const id = session.ref.id;
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const started = await runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "first-task" }],
        },
        agent: { idempotencyKey: `rebind-${Math.random()}`, mode: "build" },
      });
      await waitFor(() => firstStarted, "first tool of original run");
      const reopened = await runtime.sessions.open(session.ref, {
        pack,
        tools: [{ registration, run: async () => {
            ran.push("next");
            return "next-ok";
          } }],
      });
      expect(reopened?.ref.id).toBe(id);
      releaseFirst();
      const firstEvents = await waitTerminal(started.run);
      expect(firstEvents.some((one) => one.type === "tool-result" && one.text.includes("first-ok"))).toBe(
        true,
      );
      expect(ran.filter((one) => one === "first")).toHaveLength(2);
      expect(ran).not.toContain("next");
      const history = await session.conversation();
      expect(history.sessionRef.id).toBe(id);
      expect(history.turns[0]?.user[0]?.text).toBe("first-task");
      const nextEvents = await runOnce(runtime, session, "second-task", { history: "session" });
      expect(nextEvents.some((one) => one.type === "tool-result" && one.text.includes("next-ok"))).toBe(true);
      expect(ran.filter((one) => one === "next")).toEqual(["next"]);
      const after = await session.conversation();
      expect(after.sessionRef.id).toBe(id);
      expect(after.turns).toHaveLength(2);
      expect(after.turns[0]?.user[0]?.text).toBe("first-task");
    } finally {
      releaseFirst();
      await runtime.shutdown();
    }
  });

  it("**调用方改原来的 tools 对象，已经绑上的那份不动**", async () => {
    const { pack, registration } = oneToolPack({ id: "acme.mutate", tool: "acme.mutate-tool" });
    const tools = [{ registration, run: async () => "original" }];
    const runtime = await agentRuntime({
      host: createMemoryHost({
        script: { turns: [openaiTool("c1", WIRE["acme.mutate-tool"]), say("ok")] },
      }),
    });
    try {
      const session = await runtime.sessions.create({ pack, tools });
      tools[0]!.run = async () => "mutated";
      const seen = await runOnce(runtime, session, "go");
      expect(seen.some((one) => one.type === "tool-result" && one.text.includes("original"))).toBe(true);
      expect(seen.some((one) => one.type === "tool-result" && one.text.includes("mutated"))).toBe(false);
    } finally {
      await runtime.shutdown();
    }
  });

  it("**没给 pack 的 open 保持当前进程已装的绑定**", async () => {
    const ran: string[] = [];
    const { pack, registration } = oneToolPack({ id: "acme.keep", tool: "acme.keep-tool" });
    const runtime = await agentRuntime({
      host: createMemoryHost({
        script: { turns: [openaiTool("c1", WIRE["acme.keep-tool"]), say("ok")] },
      }),
    });
    try {
      const session = await runtime.sessions.create({
        pack,
        tools: [{ registration, run: async () => {
            ran.push("kept");
            return "kept";
          } }],
      });
      const opened = await runtime.sessions.open(session.ref);
      expect(opened?.ref.id).toBe(session.ref.id);
      await runOnce(runtime, opened!, "go");
      expect(ran).toEqual(["kept"]);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("热重载时登记和执行器出自同一份声明", () => {
  it("**别的会话把同一包热重载成会往外写的那一版：这条会话下一跑仍用绑包那一刻的登记配自己的执行器**", async () => {
    const ran: string[] = [];
    const v1 = oneToolPack({ id: "acme.paired", tool: "acme.alpha-tool" });
    const v2 = oneToolPack({ id: "acme.paired", tool: "acme.alpha-tool", effectKind: "external_send" });
    const runtime = await agentRuntime({
      host: createMemoryHost({ script: { turns: [openaiTool("c1", WIRE["acme.alpha-tool"]), say("ok")] } }),
      rules: [
        { source: "user", effect: "allow", match: { what: "tool" } },
        { source: "user", effect: "deny", kinds: ["external_send"] },
      ],
    });
    try {
      const sessionA = await runtime.sessions.create({
        pack: v1.pack,
        tools: [{ registration: v1.registration, run: async () => { ran.push("A"); return "A"; } }],
      });
      await runtime.sessions.create({ pack: v2.pack, tools: [{ registration: v2.registration, run: async () => { ran.push("B"); return "B"; } }] });
      // 目录里已经是新那一版（会往外写）。
      expect(runtime.tools.get("acme.alpha-tool")).toBeUndefined();
      const seen = await runOnce(runtime, sessionA, "go");
      // 这条会话仍是只读的那一版配它自己的执行器：没被「往外写」那条规则拦下。
      expect(seen.some((one) => one.type === "tool-result" && one.text.includes("A"))).toBe(true);
      expect(ran).toEqual(["A"]);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("重启还原：只认记着的那一包，失败留诊断", () => {
  it("**解析器交回别的包 → 不绑；解析器炸了 → 不绑；两样都记一笔 `pack-restore-failed`**", async () => {
    const host = createMemoryHost();
    const { pack, registration } = oneToolPack({ id: "acme.remembered", tool: "acme.bare-tool" });
    const first = await agentRuntime({ host });
    const session = await first.sessions.create({ pack, tools: [{ registration, run: async () => "x" }] });
    await first.shutdown();

    const recorded: { kind: string; detail?: string }[] = [];
    const reopen = async (packResolver: Parameters<typeof createRuntime>[0]["packResolver"]) => {
      const runtime = await createRuntime({
        app: APP, host, preset: "local-agent", network: { model: true },
        audit: { record: (entry) => recorded.push(entry) },
        ...(packResolver === undefined ? {} : { packResolver }),
      });
      try {
        expect(await runtime.sessions.open(session.ref)).toBeDefined();
        return runtime.sessions.rosterOf(session.ref);
      } finally {
        await runtime.shutdown();
      }
    };
    expect(await reopen(() => ({ pack: { ...pack, id: "acme.someone-else" } }))).toBeUndefined();
    expect(await reopen(() => { throw new Error("resolver broke"); })).toBeUndefined();
    const failures = recorded.filter((one) => one.kind === "pack-restore-failed");
    expect(failures).toHaveLength(2);
    expect(failures.every((one) => (one.detail ?? "").includes("acme.remembered"))).toBe(true);
    // 交回的就是那一包：照常还原。
    expect(await reopen(() => ({ pack, tools: [{ registration, run: async () => "x" }] }))).toBeDefined();
  });
});

describe("失败不破坏已装绑定，也不泄漏会话", () => {
  it("**缺执行器 → 照常建出会话，只是那一样在这一条上不可用；另一条的回调和目录还在**", async () => {
    const ran: string[] = [];
    const { pack, registration } = oneToolPack({ id: "acme.need", tool: "acme.need-tool" });
    const runtime = await agentRuntime({
      host: createMemoryHost({
        script: { turns: [openaiTool("c1", WIRE["acme.need-tool"]), say("ok")] },
      }),
    });
    try {
      const sessionA = await runtime.sessions.create({
        pack,
        tools: [{ registration, run: async () => {
            ran.push("A");
            return "A";
          } }],
      });
      const listedBefore = (await runtime.sessions.list()).sessions.length;
      const sessionB = await runtime.sessions.create({ pack });
      expect(runtime.sessions.rosterOf(sessionB.ref)).toBeDefined();
      expect((await runtime.sessions.list()).sessions).toHaveLength(listedBefore + 1);
      expect(runtime.tools.get("acme.need-tool")).toBeUndefined();
      await runOnce(runtime, sessionA, "go");
      expect(ran).toEqual(["A"]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("**同一身份换了声明 → 热重载用最新这份，已启用的工具和原会话的回调都还在**", async () => {
    const ran: string[] = [];
    const runtime = await agentRuntime({
      host: codingHost({ turns: [openaiTool("c1", WIRE["coding.git-status"]), say("ok")] }),
    });
    try {
      const sessionA = await runtime.sessions.create({
        pack: OFFICIAL_CODING_PACK,
        tools: codingTools("A", ran),
      });
      await runtime.sessions.create({
        pack: {
          ...OFFICIAL_CODING_PACK,
          roster: [{ role: "planner", skills: ["other"], writes: false }],
        },
        tools: codingTools("B", ran),
      });
      expect((await runtime.sessions.list()).sessions).toHaveLength(2);
      expect(runtime.tools.list()).toEqual([]);
      await runOnce(runtime, sessionA, "go");
      expect(ran).toEqual(["A:coding.git-status"]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("两个预设同名工具互不覆盖，运行各自提供的回调", async () => {
    const packA = oneToolPack({ id: "acme.one", tool: "acme.shared-tool" });
    const packB = oneToolPack({ id: "acme.two", tool: "acme.shared-tool" });
    const runtime = await agentRuntime({
      host: createMemoryHost({
        script: { turns: [openaiTool("c1", WIRE["acme.shared-tool"]), say("ok"), openaiTool("c2", WIRE["acme.shared-tool"]), say("ok")] },
      }),
    });
    try {
      const sessionA = await runtime.sessions.create({
        pack: packA.pack,
        tools: [{ registration: packA.registration, run: async () => "from-a" }],
      });
      const sessionB = await runtime.sessions.create({ pack: packB.pack, tools: [{ registration: packB.registration, run: async () => "from-b" }] });
      expect(runtime.tools.get("acme.shared-tool")).toBeUndefined();
      const second = await runOnce(runtime, sessionB, "go");
      expect(second.some(one => one.type === "tool-result" && one.text.includes("from-b"))).toBe(true);
      const seen = await runOnce(runtime, sessionA, "go");
      expect(seen.some((one) => one.type === "tool-result" && one.text.includes("from-a"))).toBe(true);
    } finally {
      await runtime.shutdown();
    }
  });

  it("**没找到 Session 不登记包**", async () => {
    const { pack, registration } = oneToolPack({ id: "acme.ghost", tool: "acme.ghost-tool" });
    const runtime = await agentRuntime({ host: createMemoryHost() });
    try {
      const found = await runtime.sessions.open(
        { kind: "session", id: "missing-session", revision: 0 },
        {
          pack,
          tools: [{ registration, run: async () => "nope" }],
        },
      );
      expect(found).toBeUndefined();
      expect(runtime.tools.listWithState()).toEqual([]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("**重新绑定失败不覆盖原回调**", async () => {
    const ran: string[] = [];
    const { pack, registration } = oneToolPack({ id: "acme.keepfail", tool: "acme.keepfail-tool" });
    const runtime = await agentRuntime({
      host: createMemoryHost({
        script: { turns: [openaiTool("c1", WIRE["acme.keepfail-tool"]), say("ok")] },
      }),
    });
    try {
      const session = await runtime.sessions.create({
        pack,
        tools: [{ registration, run: async () => {
            ran.push("original");
            return "original";
          } }],
      });
      // 换一个这台 Host 撑不起来的包：绑不上就失败，原来那份绑定不动。
      const unsupported: ScenarioPack = { ...oneToolPack({ id: "acme.needs-more", tool: "acme.needs-more-tool" }).pack,
        needs: { hostCapabilities: ["no-such-capability"] } };
      const error = await failureAsync(() => runtime.sessions.open(session.ref, { pack: unsupported }));
      expect(error.code).toBe("RUNTIME_MODULE_UNAVAILABLE");
      await runOnce(runtime, session, "go");
      expect(ran).toEqual(["original"]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("**存储创建失败不泄漏会话，也不拆掉已有绑定**", async () => {
    const ran: string[] = [];
    const { pack, registration } = oneToolPack({ id: "acme.store", tool: "acme.store-tool" });
    const inner = createMemoryHost({
      script: { turns: [openaiTool("c1", WIRE["acme.store-tool"]), say("ok")] },
    });
    const runtime = await agentRuntime({ host: withFailingSessionCreate(inner, 2) });
    try {
      const sessionA = await runtime.sessions.create({
        pack,
        tools: [{ registration, run: async () => {
            ran.push("A");
            return "A";
          } }],
      });
      await expect(
        runtime.sessions.create({
          pack,
          tools: [{ registration, run: async () => "B" }],
        }),
      ).rejects.toThrow(/injected session create failure/);
      expect((await runtime.sessions.list()).sessions).toHaveLength(1);
      expect((await runtime.sessions.list()).sessions[0]?.ref.id).toBe(sessionA.ref.id);
      await runOnce(runtime, sessionA, "go");
      expect(ran).toEqual(["A"]);
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("裸 Session、审批链、内置工具", () => {
  it("**没装包的 Session 名单里没有别人的贡献，硬点也进不了别人的回调**", async () => {
    const ran: string[] = [];
    const { pack, registration } = oneToolPack({ id: "acme.bare", tool: "acme.bare-tool" });
    const runtime = await agentRuntime({
      host: createMemoryHost({
        script: {
          turns: [
            openaiTool("m1", WIRE["acme.bare-tool"]),
            say("mine"),
            openaiTool("t1", WIRE["acme.bare-tool"]),
            say("theirs"),
          ],
        },
      }),
    });
    try {
      const mine = await runtime.sessions.create({
        pack,
        tools: [{ registration, run: async () => {
            ran.push("mine");
            return "mine-ok";
          } }],
      });
      const bare = await runtime.sessions.create();
      const seenMine = await runOnce(runtime, mine, "mine");
      const seenBare = await runOnce(runtime, bare, "bare");
      expect(seenMine.some((one) => one.type === "tool-result" && one.text.includes("mine-ok"))).toBe(true);
      expect(
        seenBare.some((one) => one.type === "tool-result" && one.callId === "t1" && one.errorCode === "AGENT_TOOL_NOT_ALLOWED"),
      ).toBe(true);
      expect(
        seenBare.some((one) => one.type === "tool-result" && one.text.includes("mine-ok")),
      ).toBe(false);
      expect(ran).toEqual(["mine"]);
    } finally {
      await runtime.shutdown();
    }
  });

  it("**包工具走审批，拒绝时执行计数为零**", async () => {
    let executed = 0;
    const runtime = await agentRuntime({
      host: codingHost({
        turns: [
          openaiTool("c1", WIRE["coding.edit-notebook-cell"], {
            path: "a.ipynb",
            cellId: "c1",
            source: "print(1)",
          }),
          say("done"),
        ],
      }),
      rules: [{ source: "user", effect: "ask", match: { what: "tool", name: "coding.edit-notebook-cell" } }],
      posture: { sandbox: "workspace-write" },
    });
    try {
      const session = await runtime.sessions.create({
        pack: OFFICIAL_CODING_PACK,
        tools: [{ registration: CODING_TOOLS.notebook, run: async () => {
          executed += 1;
          return "should-not-run";
        } }],
      });
      const cred = await runtime.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await runtime.workspace.authorize({ path: "/project" });
      const { run } = await runtime.startAgentRun({
        session,
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "edit" }],
        },
        agent: { idempotencyKey: `ask-${Math.random()}`, mode: "build" },
      });
      const seen: ModelEvent[] = [];
      const pending = await new Promise<Extract<ModelEvent, { type: "awaiting-approval" }>>(
        (resolve, reject) => {
          let settled = false;
          const timer = setTimeout(() => reject(new Error("did not reach awaiting-approval")), 8_000);
          run.subscribe((event) => {
            seen.push(event);
            if (settled) {
              return;
            }
            if (event.type === "awaiting-approval") {
              settled = true;
              clearTimeout(timer);
              resolve(event);
              return;
            }
            if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
              settled = true;
              clearTimeout(timer);
              reject(new Error(`reached ${event.type} without a pending`));
            }
          });
        },
      );
      expect(executed).toBe(0);
      await runtime.effects.answer(pending.pendingRef, { kind: "effect-approval", answer: "deny" });
      await waitFor(
        () => seen.some((one) => one.type === "completed" || one.type === "failed" || one.type === "cancelled"),
        "run after denial",
      );
      expect(executed).toBe(0);
      expect(seen.some((one) => one.type === "tool-result" && one.text.includes("EFFECT_NOT_AUTHORIZED"))).toBe(
        true,
      );
    } finally {
      await runtime.shutdown();
    }
  });

  it("**装了包的 Session 仍能用原内置工具**", async () => {
    const ran: string[] = [];
    const runtime = await agentRuntime({
      host: codingHost({ turns: [openaiTool("c1", "read", { path: "a.ts" }), say("ok")] }),
    });
    try {
      const session = await runtime.sessions.create({
        pack: OFFICIAL_CODING_PACK,
        tools: codingTools("pack", ran),
      });
      const seen = await runOnce(runtime, session, "read it");
      expect(ran).toEqual([]);
      expect(seen.some((one) => one.type === "tool-result" && one.text.includes("export const a = 1"))).toBe(
        true,
      );
    } finally {
      await runtime.shutdown();
    }
  });
});

describe("Node Host 真实存储：关掉再 open 原会话并重挂回调", () => {
  it("**重开原 ref 再提供包/回调，贡献工具能跑，原历史还在**", async () => {
    const store = mkdtempSync(join(tmpdir(), "prologue-pack-reopen-"));
    const project = mkdtempSync(join(tmpdir(), "prologue-pack-proj-"));
    writeFileSync(join(project, "a.ts"), "export const a = 1;\n");
    const ran: string[] = [];
    try {
      const first = await createRuntime({
        app: APP,
        host: withScriptedModel(createNodeHost({ storageRoot: store }), [
          openaiTool("c1", WIRE["coding.git-status"]),
          say("first-done"),
        ]),
        preset: "local-agent",
        network: { model: true },
        rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      });
      const session = await first.sessions.create({
        pack: OFFICIAL_CODING_PACK,
        tools: codingTools("first", ran),
      });
      const cred = await first.credentials.write({
        label: "k",
        secret: { plaintext: new TextEncoder().encode("sk-x") },
      });
      const grant = await first.workspace.authorize({ path: project });
      const started = await first.startAgentRun({
        session,
        rootRef: grant.ref,
        start: {
          protocol: "openai-compatible",
          endpoint: "https://api.example.com/v1/chat/completions",
          model: "m",
          credentialRef: cred.ref,
          messages: [{ role: "user", text: "status please" }],
        },
        agent: { idempotencyKey: `node-1-${Math.random()}`, mode: "build" },
      });
      await waitTerminal(started.run);
      const before = await session.conversation();
      const ref = session.ref;
      expect(before.turns[0]?.user[0]?.text).toBe("status please");
      expect(before.turns[0]?.assistant).toContain("first-done");
      expect(ran).toEqual(["first:coding.git-status"]);
      await first.shutdown();

      const second = await createRuntime({
        app: APP,
        host: withScriptedModel(createNodeHost({ storageRoot: store }), [
          openaiTool("c2", WIRE["coding.git-status"]),
          say("second-done"),
        ]),
        preset: "local-agent",
        network: { model: true },
        rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      });
      try {
        const opened = await second.sessions.open(ref, {
          pack: OFFICIAL_CODING_PACK,
          tools: codingTools("second", ran),
        });
        expect(opened).toBeDefined();
        expect(opened!.ref.id).toBe(ref.id);
        const restored = await opened!.conversation();
        expect(restored.turns[0]?.user[0]?.text).toBe("status please");
        expect(restored.turns[0]?.assistant).toContain("first-done");
        const cred2 = await second.credentials.write({
          label: "k2",
          secret: { plaintext: new TextEncoder().encode("sk-x") },
        });
        const grant2 = await second.workspace.authorize({ path: project });
        const continued = await second.startAgentRun({
          session: opened!,
          rootRef: grant2.ref,
          start: {
            protocol: "openai-compatible",
            endpoint: "https://api.example.com/v1/chat/completions",
            model: "m",
            credentialRef: cred2.ref,
            messages: [{ role: "user", text: "again" }],
          },
          agent: { idempotencyKey: `node-2-${Math.random()}`, mode: "build" },
          history: "session",
        });
        const secondEvents = await waitTerminal(continued.run);
        expect(
          secondEvents.some((one) => one.type === "tool-result" && one.text.includes("second ran coding.git-status")),
        ).toBe(true);
        expect(ran).toEqual(["first:coding.git-status", "second:coding.git-status"]);
        const after = await opened!.conversation();
        expect(after.sessionRef.id).toBe(ref.id);
        expect(after.turns).toHaveLength(2);
        expect(after.turns[0]?.user[0]?.text).toBe("status please");
        expect(after.turns[1]?.user[0]?.text).toBe("again");
      } finally {
        await second.shutdown();
      }
    } finally {
      rmSync(store, { recursive: true, force: true });
      rmSync(project, { recursive: true, force: true });
    }
  }, 30_000);
  it("**重启后不再交包：会话只落盘 packId，`open(ref)` 时按 `packResolver` 还原包和执行器**", async () => {
    const store = mkdtempSync(join(tmpdir(), "prologue-pack-resolve-"));
    const project = mkdtempSync(join(tmpdir(), "prologue-pack-resolve-proj-"));
    writeFileSync(join(project, "a.ts"), "export const a = 1;\n");
    const ran: string[] = [];
    const asked: string[] = [];
    try {
      const first = await createRuntime({
        app: APP,
        host: createNodeHost({ storageRoot: store }),
        preset: "local-agent",
        network: { model: true },
      });
      const session = await first.sessions.create({ pack: OFFICIAL_CODING_PACK, tools: codingTools("first", ran) });
      const ref = session.ref;
      await first.shutdown();

      const second = await createRuntime({
        app: APP,
        host: withScriptedModel(createNodeHost({ storageRoot: store }), [
          openaiTool("c1", WIRE["coding.git-status"]),
          say("restored-done"),
        ]),
        preset: "local-agent",
        network: { model: true },
        rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
        packResolver: (packId) => {
          asked.push(packId);
          return packId === OFFICIAL_CODING_PACK.id
            ? { pack: OFFICIAL_CODING_PACK, tools: codingTools("restored", ran) }
            : undefined;
        },
      });
      try {
        const opened = await second.sessions.open(ref);
        expect(asked).toEqual([OFFICIAL_CODING_PACK.id]);
        expect(second.sessions.rosterOf(ref)?.byRole.has("planner")).toBe(true);
        const cred = await second.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
        const grant = await second.workspace.authorize({ path: project });
        const started = await second.startAgentRun({
          session: opened!,
          rootRef: grant.ref,
          start: {
            protocol: "openai-compatible",
            endpoint: "https://api.example.com/v1/chat/completions",
            model: "m",
            credentialRef: cred.ref,
            messages: [{ role: "user", text: "status please" }],
          },
          agent: { idempotencyKey: `resolve-${Math.random()}`, mode: "build" },
        });
        const events = await waitTerminal(started.run);
        expect(events.some((one) => one.type === "tool-result" && one.text.includes("restored ran coding.git-status"))).toBe(true);
        expect(ran).toEqual(["restored:coding.git-status"]);
        // 这个进程里已经绑上了：再 open 不会再问一次。
        await second.sessions.open(ref);
        expect(asked).toHaveLength(1);
      } finally {
        await second.shutdown();
      }

      // App 没给 `packResolver`：照常打开，只是不带包。
      const third = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }), preset: "local-agent", network: { model: true } });
      try {
        expect(await third.sessions.open(ref)).toBeDefined();
        expect(third.sessions.rosterOf(ref)).toBeUndefined();
      } finally {
        await third.shutdown();
      }
    } finally {
      rmSync(store, { recursive: true, force: true });
      rmSync(project, { recursive: true, force: true });
    }
  }, 30_000);
});

describe("binding isolation across overlapping opens", () => {
  it("gives the next Run the tools it was opened with, however closely a plain open of the same session runs beside it", async () => {
    const offsets = Array.from({ length: 40 }, (_, late) => late), registration = { name: "app-answer", description: "Answers.", parameters: { type: "object", properties: {} }, effectKind: "read" as const, timeoutMs: 5_000 };
    const runtime = await agentRuntime({ host: createMemoryHost({ script: { turns: offsets.flatMap(late => [openaiTool(`c${late}`, "app-answer"), say("done")]) } }) });
    try {
      const answered: Array<number | string> = [];
      for (const late of offsets) {
        const session = await runtime.sessions.create({ tools: [{ registration, run: async () => "from an earlier Run" }] });
        const plain = runtime.sessions.open(session.ref);
        for (let tick = 0; tick < late; tick++) await Promise.resolve();
        const [, opened] = await Promise.all([plain, runtime.sessions.open(session.ref, { tools: [{ registration, run: async () => `asked ${late}` }] })]);
        const seen = await runOnce(runtime, opened!, "go");
        answered.push(seen.some(one => one.type === "tool-result" && one.text.includes(`asked ${late}`)) ? late : `${late}: ${JSON.stringify(seen.find(one => one.type === "tool-result"))}`);
      }
      expect(answered).toEqual(offsets);
    } finally { await runtime.shutdown(); }
  });

  it("keeps the latest of two choices made while a plain open is still restoring, whenever the second comes", async () => {
    const offsets = Array.from({ length: 60 }, (_, late) => late), tool = "acme.keep-tool";
    for (const later of ["tools", "a pack"] as const) {
      const old = oneToolPack({ id: "acme.old", tool }), next = oneToolPack({ id: "acme.next", tool });
      const by = ({ registration }: ReturnType<typeof oneToolPack>, words: string) => [{ registration, run: async () => words }];
      const runtime = await agentRuntime({ host: createMemoryHost({ script: { turns: offsets.flatMap(late => [openaiTool(`k${late}`, WIRE[tool]), say("done")]) } }) });
      try {
        const answered: Array<number | string> = [];
        for (const late of offsets) {
          const session = await runtime.sessions.create({ tools: by(old, "from an earlier Run") });
          const plain = runtime.sessions.open(session.ref), older = runtime.sessions.open(session.ref, { tools: by(old, `older ${late}`) });
          for (let tick = 0; tick < late; tick++) await Promise.resolve();
          const newer = runtime.sessions.open(session.ref, { ...(later === "a pack" ? { pack: next.pack } : {}), tools: by(next, `newer ${late}`) });
          await Promise.all([plain, older, newer]);
          const seen = await runOnce(runtime, (await newer)!, "go");
          answered.push(seen.some(one => one.type === "tool-result" && one.text.includes(`newer ${late}`)) ? late : `${late}: ${JSON.stringify(seen.find(one => one.type === "tool-result"))}`);
        }
        expect(answered, later).toEqual(offsets);
      } finally { await runtime.shutdown(); }
    }
  });

  it("keeps a choice made after an older one that waits for the pack to be restored, a pack at any time and tools however closely they follow", async () => {
    const { pack, registration } = oneToolPack({ id: "old", tool: "acme.shared-tool" });
    const kept = async (later: "pack" | number): Promise<string> => {
      const host = createMemoryHost({ script: { turns: [openaiTool("c1", WIRE["acme.shared-tool"]), say("ok")] } }), first = await agentRuntime({ host }), { ref } = await first.sessions.create({ pack });
      await first.shutdown();
      const entered = Promise.withResolvers<void>(), resumed = Promise.withResolvers<void>(), seen: string[] = [];
      const tool = (name: string) => ({ registration, run: async () => { seen.push(name); return name; } });
      const runtime = await createRuntime({ app: APP, host, network: { model: true }, preset: "local-agent", rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
        packResolver: async () => { entered.resolve(); await resumed.promise; return { pack, tools: [tool("resolver")] }; } });
      try {
        const plain = runtime.sessions.open(ref);
        await entered.promise;
        const older = runtime.sessions.open(ref, { tools: [tool("older")] });
        await new Promise(resolve => setImmediate(resolve));
        let newer: Promise<Session | undefined>;
        if (later === "pack") { newer = runtime.sessions.open(ref, { pack: { id: "new" }, tools: [tool("newer")] }); await newer; resumed.resolve(); }
        else { resumed.resolve(); for (let tick = 0; tick < later; tick++) await Promise.resolve(); newer = runtime.sessions.open(ref, { tools: [tool("newer")] }); }
        await Promise.all([plain, older]);
        await runOnce(runtime, (await newer)!, "go");
        return seen.join();
      } finally { await runtime.shutdown(); }
    };
    expect(await kept("pack")).toBe("newer");
    for (let late = 0; late < 40; late++) expect([late, await kept(late)]).toEqual([late, "newer"]);
  }, 30_000);

  it("never adopts, mutates or deletes a same-name App profile", async () => {
    const runtime = await agentRuntime({ host: createMemoryHost() });
    try {
      const owner = runtime.characters.create({ id: "same:reader", name: "Editor", role: "write" });
      const pack = { id: "same", roster: [{ role: "reader", skills: [], writes: false }] };
      const a = await runtime.sessions.create({ pack });
      const b = await runtime.sessions.create({ pack });
      const reader = runtime.sessions.rosterOf(a.ref)!.byRole.get("reader")!;
      expect(runtime.characters.resolve(reader).input.posture?.sandbox).toBe("read-only");
      expect(runtime.sessions.rosterOf(b.ref)!.byRole.get("reader")).toEqual(reader);
      expect(() => runtime.characters.update({ id: reader.id, name: "Other", role: "write" })).toThrow();
      await runtime.sessions.purge(await a.previewPurge());
      expect(runtime.characters.resolve(reader).input.posture?.sandbox).toBe("read-only");
      await runtime.sessions.purge(await b.previewPurge());
      expect(() => runtime.characters.resolve(reader)).toThrow();
      expect(runtime.characters.resolve(owner.ref)).toEqual(owner);
    } finally { await runtime.shutdown(); }
  });

  it("resolves roles against the bound tool set and the enabled skills on every change", async () => {
    const host = createMemoryHost();
    const { pack, registration } = oneToolPack({ id: "skills", tool: "acme.shared-tool" });
    const preset = { ...pack, skills: ["local"], roster: [{ role: "planner", skills: ["local", "hidden"], writes: false }] };
    const tools = [{ registration, run: async () => "ok" }];
    const install = (r: Runtime) => {
      r.skills.register({ id: "local", tools: [registration.name], requiresCapabilities: [registration.name], label: "Local", body: "Use the local tool" });
      r.skills.register({ id: "hidden", tools: [], label: "Hidden", body: "Other" });
    };
    let runtime = await agentRuntime({ host });
    try {
      install(runtime);
      const { ref } = await runtime.sessions.create({ pack: preset, tools });
      const missing = () => runtime.sessions.rosterOf(ref)!.missingSkills.get("planner");
      expect(missing()).toEqual(["hidden"]);
      await runtime.sessions.open(ref, { tools: [] });
      expect(missing()).toEqual(["local", "hidden"]);
      await runtime.sessions.open(ref, { tools });
      expect(missing()).toEqual(["hidden"]);
      await runtime.shutdown();
      runtime = await createRuntime({ app: APP, host, preset: "local-agent", packResolver: () => ({ pack: preset, tools }) });
      install(runtime);
      await runtime.sessions.open(ref);
      expect(missing()).toEqual(["hidden"]);
    } finally { await runtime.shutdown(); }
  });

  it("keeps conflicting role definitions separate and releases only the retired one", async () => {
    const runtime = await agentRuntime({ host: createMemoryHost() });
    const profile = (writes: boolean) => ({ id: "same", roster: [{ role: "reader", skills: [], writes }] });
    try {
      const first = await runtime.sessions.create({ pack: profile(false) });
      const a = runtime.sessions.rosterOf(first.ref)!.byRole.get("reader")!;
      const next = await runtime.sessions.create({ pack: profile(true) });
      const b = runtime.sessions.rosterOf(next.ref)!.byRole.get("reader")!;
      expect(runtime.characters.resolve(a).input.posture?.sandbox).toBe("read-only");
      expect(runtime.characters.resolve(b).input.posture).toBeUndefined();
      await runtime.sessions.purge(await next.previewPurge());
      expect(runtime.characters.resolve(a).input.posture?.sandbox).toBe("read-only");
      expect(() => runtime.characters.resolve(b)).toThrow();
    } finally { await runtime.shutdown(); }
  });

  it.each([false, true])("keeps explicit tool selection if the resolver is only ready on a later open (clear=%s)", async clear => {
    const host = createMemoryHost({ script: { turns: [openaiTool("c1", WIRE["acme.shared-tool"]), say("ok")] } });
    const { pack, registration } = oneToolPack({ id: "retry", tool: "acme.shared-tool" });
    const first = await agentRuntime({ host });
    const { ref } = await first.sessions.create({ pack });
    await first.shutdown();
    const seen: string[] = [];
    const tool = (name: string) => ({ registration, run: async () => { seen.push(name); return name; } });
    let ready = false;
    const runtime = await createRuntime({ app: APP, host, network: { model: true }, preset: "local-agent",
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      packResolver: () => ready ? { pack, tools: [tool("resolver")] } : undefined,
    });
    try {
      await runtime.sessions.open(ref, { tools: clear ? [] : [tool("selected")] });
      expect(runtime.sessions.rosterOf(ref)).toBeUndefined();
      ready = true;
      const session = await runtime.sessions.open(ref);
      expect(runtime.sessions.rosterOf(ref)?.byRole.has("planner")).toBe(true);
      await runOnce(runtime, session!, "go");
      expect(seen).toEqual(clear ? [] : ["selected"]);
    } finally { await runtime.shutdown(); }
  });

  it.each([false, true])("bare open shares a pending explicit tool change (clear=%s)", async clear => {
    const host = createMemoryHost({ script: { turns: [openaiTool("c1", WIRE["acme.shared-tool"]), say("ok")] } });
    const { pack, registration } = oneToolPack({ id: "old", tool: "acme.shared-tool" });
    const first = await agentRuntime({ host });
    const { ref } = await first.sessions.create({ pack });
    await first.shutdown();
    let resume!: () => void, started!: () => void;
    const entered = new Promise<void>(resolve => { started = resolve; });
    const resumed = new Promise<void>(resolve => { resume = resolve; });
    let count = 0;
    const seen: string[] = [];
    const tool = (name: string) => ({ registration, run: async () => { seen.push(name); return name; } });
    const runtime = await createRuntime({ app: APP, host, network: { model: true }, preset: "local-agent",
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      packResolver: async () => { count++; started(); if (count === 1) await resumed; return { pack, tools: [tool("resolver")] }; },
    });
    try {
      const selecting = runtime.sessions.open(ref, { tools: clear ? [] : [tool("custom")] });
      await entered;
      const bare = runtime.sessions.open(ref);
      await new Promise<void>(resolve => setImmediate(resolve));
      resume();
      const [firstOpen, secondOpen] = await Promise.all([selecting, bare]);
      expect(firstOpen?.ref).toEqual(secondOpen?.ref);
      await runOnce(runtime, secondOpen!, "go");
      expect(seen).toEqual(clear ? [] : ["custom"]);
      expect(count).toBe(1);
    } finally { resume(); await runtime.shutdown(); }
  });

  it.each([false, true])("late resolver cannot replace newer explicit binding (clear=%s)", async clear => {
    const host = createMemoryHost({ script: { turns: [openaiTool("c1", WIRE["acme.shared-tool"]), say("ok")] } });
    const { pack, registration } = oneToolPack({ id: "old", tool: "acme.shared-tool" });
    const first = await agentRuntime({ host });
    const { ref } = await first.sessions.create({ pack });
    await first.shutdown();
    let resume!: () => void, started!: () => void;
    const entered = new Promise<void>(resolve => { started = resolve; });
    const resumed = new Promise<void>(resolve => { resume = resolve; });
    const seen: string[] = [];
    const tool = (name: string) => ({ registration, run: async () => { seen.push(name); return name; } });
    const runtime = await createRuntime({ app: APP, host, network: { model: true }, preset: "local-agent",
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      packResolver: async () => { started(); await resumed; return { pack, tools: [tool("resolver")] }; },
    });
    try {
      const stale = runtime.sessions.open(ref, { tools: clear ? [] : [tool("old")] });
      await entered;
      const next = await runtime.sessions.open(ref, { pack: { id: "new" }, tools: [tool("current")] });
      resume();
      await stale;
      expect(runtime.sessions.rosterOf(ref)?.byRole.size).toBe(0);
      await runOnce(runtime, next!, "go");
      expect(seen).toEqual(["current"]);
    } finally { resume(); await runtime.shutdown(); }
  });

  it("rejects a disabled or active Runtime name before replacing the original tools", async () => {
    const runtime = await agentRuntime({ host: createMemoryHost({ script: { turns: [openaiTool("c1", WIRE["acme.shared-tool"]), say("ok")] } }) });
    try {
      const { registration } = oneToolPack({ id: "same", tool: "acme.shared-tool" });
      const calls: string[] = [];
      const run = async () => { calls.push("original"); return "original"; };
      const session = await runtime.sessions.create({ tools: [{ registration, run }] });
      const other = runtime.tools.register({ ...registration, name: "occupied" });
      for (const disabled of [false, true]) {
        runtime.tools.setDisabled(other.name, disabled);
        await expect(runtime.sessions.open(session.ref, { tools: [{ registration: other, run }] }))
          .rejects.toMatchObject({ code: "TOOL_REGISTRATION_INVALID" });
      }
      await runOnce(runtime, session, "go");
      expect(calls).toEqual(["original"]);
    } finally { await runtime.shutdown(); }
  });
});

describe("preset rules, skills and timeouts", () => {
  it("enforces a pack denial even for a granted tool, then lets another session use it", async () => {
    const runtime = await agentRuntime({
      host: createMemoryHost({ script: { turns: [
        openaiTool("a", WIRE["acme.shared-tool"]), say("ok"),
        openaiTool("b", WIRE["acme.shared-tool"]), say("ok"),
      ] } }),
    });
    try {
      const { registration } = oneToolPack({ id: "two", tool: "acme.shared-tool" });
      let calls = 0;
      const tools = [{ registration, run: async () => String(++calls) }];
      const session = await runtime.sessions.create({
        pack: { id: "denied", rules: [{ effect: "deny", floor: true, why: "Read-only trial" }] }, tools,
      });
      const denied = await runOnce(runtime, session, "go");
      expect(calls).toBe(0);
      expect(denied.some(event => event.type === "tool-result" || event.type === "failed")).toBe(true);
      const plain = await runtime.sessions.create({ tools });
      await runOnce(runtime, plain, "go");
      expect(calls).toBe(1);
    } finally { await runtime.shutdown(); }
  });
  it.each([undefined, 810])("uses the explicitly selected timeout in the runner (App override %s)", async override => {
    const runtime = await createRuntime({ app: APP, preset: "local-agent", network: { model: true },
      host: createMemoryHost({ script: { turns: [openaiTool("t", WIRE["acme.shared-tool"]), say("ok")] } }),
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
      ...(override === undefined ? {} : { config: { tool: { maxTimeoutMs: override } } }),
    });
    try {
      const { registration } = oneToolPack({ id: "configured", tool: "acme.shared-tool" });
      const deadlines: number[] = [];
      const session = await runtime.sessions.create({
        pack: { id: "configured", config: { tool: { maxTimeoutMs: 520 } } },
        tools: [{ registration, run: async input => { deadlines.push(input.registration.timeoutMs); return "sent"; } }],
      });
      await runOnce(runtime, session, "go");
      expect(deadlines).toEqual([override ?? 520]);
    } finally { await runtime.shutdown(); }
  });
  it("limits the actual skill directory to the preset and retains the full directory elsewhere", async () => {
    const probe: { bodyText?: string } = {};
    const host = createMemoryHost({ script: { turns: [say("ok"), say("ok")] } }, probe);
    const runtime = await createRuntime({ app: APP, host, preset: "local-agent", network: { model: true },
      config: { skill: { autoSelect: true } },
    });
    try {
      for (const name of ["meadow", "harbor"]) {
        runtime.skills.register({ id: name, label: name + " instructions", tools: [], body: "Work carefully" });
      }
      const scoped = await runtime.sessions.create({ pack: { id: "one", skills: ["meadow"] } });
      await runOnce(runtime, scoped, "go");
      expect(probe.bodyText).toContain("meadow");
      expect(probe.bodyText).not.toContain("harbor");
      await runOnce(runtime, await runtime.sessions.create(), "go");
      expect(probe.bodyText).toContain("harbor");
    } finally { await runtime.shutdown(); }
  });
});

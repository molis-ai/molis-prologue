import { describe, expect, it } from "vitest";
import {
  createRuntime,
  type ModelEvent,
  type Runtime,
  type SkillManifest,
} from "../src/index.js";
import {
  createMemoryHost,
  type MemoryHostPrepareProbe,
} from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const COMMIT_BODY = "INLINE-BODY-COMMIT-DO-NOT-PRELOAD inspect $target";
const DIAGNOSE_BODY = "INLINE-BODY-DIAGNOSE-DO-NOT-PRELOAD just look";
const MANUAL_BODY = "INLINE-BODY-MANUAL-DO-NOT-PRELOAD stay hidden";
const OTHER_BODY = "INLINE-BODY-OTHER-DO-NOT-PRELOAD not selected";
const GATED_BODY = "INLINE-BODY-GATED-DO-NOT-PRELOAD missing capability";
const CHANGED_BODY = "CHANGED-AFTER-START-BODY-MUST-NOT-APPEAR";

const COMMIT_PARAMETERS = {
  type: "object" as const,
  properties: {
    target: { type: "string" as const, description: "File or symbol to inspect" },
    depth: {
      type: "object" as const,
      properties: { files: { type: "number" as const } },
      required: ["files"],
    },
  },
  required: ["target"],
  additionalProperties: false,
};

const CHANGED_PARAMETERS = {
  type: "object" as const,
  properties: {
    target: { type: "string" as const },
    extra: { type: "string" as const, description: "added after start" },
  },
  required: ["target", "extra"],
};

const COMMIT: SkillManifest = {
  id: "commit",
  version: 1,
  label: "Write a commit message",
  shape: "bounded",
  tools: [],
  body: COMMIT_BODY,
  autoSelectable: true,
  parameters: COMMIT_PARAMETERS,
};

const DIAGNOSE: SkillManifest = {
  id: "diagnose-fix",
  version: 1,
  label: "Diagnose a problem",
  shape: "bounded",
  tools: [],
  body: DIAGNOSE_BODY,
  autoSelectable: true,
};

const MANUAL: SkillManifest = {
  id: "manual",
  version: 1,
  label: "manual only",
  shape: "bounded",
  tools: [],
  body: MANUAL_BODY,
  autoSelectable: false,
  parameters: {
    type: "object",
    properties: { hidden: { type: "string" } },
    required: ["hidden"],
  },
};

const OTHER: SkillManifest = {
  id: "other",
  version: 1,
  label: "another auto skill",
  shape: "bounded",
  tools: [],
  body: OTHER_BODY,
  autoSelectable: true,
  parameters: {
    type: "object",
    properties: { unused: { type: "string" } },
    required: ["unused"],
  },
};

const GATED: SkillManifest = {
  id: "gated",
  version: 1,
  label: "needs a missing capability",
  shape: "bounded",
  tools: [],
  body: GATED_BODY,
  autoSelectable: true,
  requiresCapabilities: ["no-such-capability"],
  parameters: {
    type: "object",
    properties: { blocked: { type: "string" } },
    required: ["blocked"],
  },
};

type Protocol = "openai-compatible" | "anthropic-compatible";

const PROTOCOLS: readonly Protocol[] = ["openai-compatible", "anthropic-compatible"];

const openaiSays = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});

const openaiCalls = (name: string, args: unknown) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"${name}","arguments":${JSON.stringify(
      JSON.stringify(args),
    )}}}]}}]}\n`,
    "data: [DONE]\n",
  ],
});

const anthropicSays = (text: string) => ({
  frames: [
    `data: ${JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text } })}\n`,
    `data: ${JSON.stringify({ type: "message_stop" })}\n`,
  ],
});

const anthropicCalls = (name: string, args: unknown) => ({
  frames: [
    `data: ${JSON.stringify({
      type: "content_block_start",
      content_block: { type: "tool_use", id: "c1", name, input: args },
    })}\n`,
    `data: ${JSON.stringify({ type: "message_stop" })}\n`,
  ],
});

type ScriptTurn =
  | { readonly kind: "say"; readonly text: string }
  | { readonly kind: "call"; readonly name: string; readonly args: unknown };

function scriptFor(
  protocol: Protocol,
  turns: readonly ScriptTurn[],
): { readonly turns: readonly { readonly frames: readonly string[] }[] } {
  return {
    turns: turns.map((turn) =>
      turn.kind === "say"
        ? protocol === "openai-compatible"
          ? openaiSays(turn.text)
          : anthropicSays(turn.text)
        : protocol === "openai-compatible"
          ? openaiCalls(turn.name, turn.args)
          : anthropicCalls(turn.name, turn.args),
    ),
  };
}

function endpointOf(protocol: Protocol): string {
  return protocol === "openai-compatible"
    ? "https://api.example.com/v1/chat/completions"
    : "https://api.anthropic.com/v1/messages";
}

async function agentRuntime(
  host: ReturnType<typeof createMemoryHost>,
  options: { readonly autoSelect?: boolean } = {},
): Promise<Runtime> {
  return createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user" as const, effect: "allow" as const, match: { what: "tool" as const } }],
    ...(options.autoSelect === true ? { config: { skill: { autoSelect: true } } } : {}),
  });
}

function registerCatalog(runtime: Runtime): void {
  for (const manifest of [COMMIT, DIAGNOSE, MANUAL, OTHER, GATED]) {
    runtime.skills.register(manifest);
  }
}

async function startRun(
  runtime: Runtime,
  protocol: Protocol,
  extra: { readonly skillNames?: readonly string[]; readonly key?: string } = {},
): Promise<{ readonly run: Awaited<ReturnType<Runtime["startAgentRun"]>>["run"] }> {
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const started = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: (await runtime.workspace.authorize({ path: "/project" })).ref,
    start: {
      protocol,
      endpoint: endpointOf(protocol),
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "干活" }],
    },
    agent: {
      idempotencyKey: extra.key ?? `sk-${Math.random()}`.replace(".", "-"),
      mode: "build",
      ...(extra.skillNames === undefined ? {} : { skillNames: extra.skillNames }),
    },
  });
  return { run: started.run };
}

function waitTerminal(run: { subscribe: (listener: (event: ModelEvent) => void) => void }): Promise<readonly ModelEvent[]> {
  const seen: ModelEvent[] = [];
  return new Promise((resolve) => {
    run.subscribe((event) => {
      seen.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve(seen);
      }
    });
  });
}

const resultText = (seen: readonly ModelEvent[]): string =>
  seen
    .filter((one) => one.type === "tool-result")
    .map((one) => (one as { text: string }).text)
    .join("\n");

function payloadOf(body: string): Record<string, unknown> {
  return JSON.parse(body) as Record<string, unknown>;
}

function catalogTextOf(payload: Record<string, unknown>): string {
  const parts: string[] = [];
  const system = payload.system;
  if (typeof system === "string") {
    parts.push(system);
  } else if (Array.isArray(system)) {
    for (const block of system) {
      const text = (block as { text?: unknown }).text;
      if (typeof text === "string") {
        parts.push(text);
      }
    }
  }
  const messages = payload.messages;
  if (Array.isArray(messages)) {
    for (const message of messages) {
      const row = message as { role?: unknown; content?: unknown };
      if (row.role === "system" && typeof row.content === "string") {
        parts.push(row.content);
      }
    }
  }
  return parts.join("\n");
}

function catalogSlice(catalog: string, id: string, version: number): string {
  const start = `skill ${id}@${version}`;
  const index = catalog.indexOf(start);
  if (index < 0) {
    return "";
  }
  const rest = catalog.slice(index);
  const next = rest.search(/\nskill /);
  return next < 0 ? rest : rest.slice(0, next);
}

function jsonValuesIn(text: string): unknown[] {
  const found: unknown[] = [];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] !== "{") {
      continue;
    }
    let last: unknown;
    for (let j = i + 1; j <= text.length; j += 1) {
      try {
        last = JSON.parse(text.slice(i, j));
      } catch {
        continue;
      }
    }
    if (last !== undefined) {
      found.push(last);
    }
  }
  return found;
}

function invokeSkillSpec(payload: Record<string, unknown>): {
  readonly description: string;
  readonly parameters: Record<string, unknown>;
} {
  const tools = payload.tools;
  if (!Array.isArray(tools)) {
    throw new Error("first request has no tools");
  }
  for (const tool of tools) {
    const record = tool as Record<string, unknown>;
    const fn = record.function as Record<string, unknown> | undefined;
    if (fn?.name === "invoke-skill") {
      return {
        description: String(fn.description ?? ""),
        parameters: (fn.parameters as Record<string, unknown>) ?? {},
      };
    }
    if (record.name === "invoke-skill") {
      return {
        description: String(record.description ?? ""),
        parameters: (record.input_schema as Record<string, unknown>) ?? {},
      };
    }
  }
  throw new Error("first request is missing invoke-skill");
}

function assertNoEarlyBodies(blob: string): void {
  expect(blob).not.toContain(COMMIT_BODY);
  expect(blob).not.toContain(DIAGNOSE_BODY);
  expect(blob).not.toContain(MANUAL_BODY);
  expect(blob).not.toContain(OTHER_BODY);
  expect(blob).not.toContain(GATED_BODY);
  expect(blob).not.toContain(CHANGED_BODY);
}

function assertInvokeSkillContract(payload: Record<string, unknown>): void {
  const invoke = invokeSkillSpec(payload);
  const properties = (invoke.parameters.properties ?? {}) as Record<string, unknown>;
  const required = Array.isArray(invoke.parameters.required) ? invoke.parameters.required : [];
  const paramField = properties.parameters as { description?: unknown } | undefined;
  const guidance = `${invoke.description}\n${typeof paramField?.description === "string" ? paramField.description : ""}`;
  expect(properties.task).toBeUndefined();
  expect(properties.arguments).toBeUndefined();
  expect(required).toEqual(["skill"]);
  expect(guidance).toMatch(/explicitly declares/i);
  expect(guidance).toMatch(/conversation/i);
  expect(guidance).toMatch(/omit|empty object/i);
  expect(guidance).toMatch(/task/i);
}

function holdFirstModel(inner: ReturnType<typeof createMemoryHost>): {
  readonly host: ReturnType<typeof createMemoryHost>;
  readonly arrived: Promise<void>;
  readonly release: () => void;
} {
  let releaseGate = (): void => {};
  let noteArrived = (): void => {};
  const arrived = new Promise<void>((resolve) => {
    noteArrived = resolve;
  });
  const held = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });
  let first = true;
  const execute = inner.executeModelNetwork.bind(inner);
  return {
    host: new Proxy(inner, {
      get(target, prop, receiver) {
        if (prop === "executeModelNetwork") {
          return async (input: Parameters<typeof execute>[0]) => {
            if (first) {
              first = false;
              noteArrived();
              await held;
            }
            return execute(input);
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    }) as ReturnType<typeof createMemoryHost>,
    arrived,
    release: () => releaseGate(),
  };
}

describe("Skill 调用前可见参数合同", () => {
  it.each(PROTOCOLS)(
    "**%s 首请求带完整参数元数据、无正文，并过滤未选用项**",
    async (protocol) => {
      const probe: MemoryHostPrepareProbe = {};
      const runtime = await agentRuntime(
        createMemoryHost({ script: scriptFor(protocol, [{ kind: "say", text: "好" }]) } as never, probe),
        { autoSelect: true },
      );
      try {
        registerCatalog(runtime);
        const started = await startRun(runtime, protocol, {
          skillNames: ["commit", "diagnose-fix", "manual"],
          key: `meta-${protocol}`,
        });
        await waitTerminal(started.run);
        const first = probe.bodies?.[0] ?? probe.bodyText;
        expect(first).toEqual(expect.any(String));
        const payload = payloadOf(first as string);
        const catalog = catalogTextOf(payload);
        const commit = catalogSlice(catalog, "commit", 1);
        const diagnose = catalogSlice(catalog, "diagnose-fix", 1);

        expect(commit).toContain("commit@1");
        expect(commit).toContain("bounded");
        expect(commit).toContain("Write a commit message");
        expect(jsonValuesIn(commit)).toContainEqual(COMMIT_PARAMETERS);

        expect(diagnose).toContain("diagnose-fix@1");
        expect(diagnose).toContain("Diagnose a problem");
        expect(diagnose).toMatch(/no parameters/i);
        expect(diagnose).toMatch(/omit parameters|empty object/i);
        expect(
          jsonValuesIn(diagnose).filter(
            (value) => typeof value === "object" && value !== null && Object.keys(value as object).length > 0,
          ),
        ).toEqual([]);

        expect(catalogSlice(catalog, "manual", 1)).toBe("");
        expect(catalogSlice(catalog, "other", 1)).toBe("");
        expect(catalogSlice(catalog, "gated", 1)).toBe("");
        expect(catalog).not.toContain("hidden");
        expect(catalog).not.toContain("unused");
        expect(catalog).not.toContain("blocked");
        expect(catalog).not.toContain("added after start");

        assertNoEarlyBodies(first as string);
        assertInvokeSkillContract(payload);
      } finally {
        await runtime.shutdown();
      }
    },
    40_000,
  );

  it("**autoSelect 关闭时首请求没有目录项**", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const protocol: Protocol = "openai-compatible";
    const runtime = await agentRuntime(
      createMemoryHost({ script: scriptFor(protocol, [{ kind: "say", text: "好" }]) } as never, probe),
    );
    try {
      registerCatalog(runtime);
      const started = await startRun(runtime, protocol, { key: "off" });
      await waitTerminal(started.run);
      const first = probe.bodies?.[0] ?? probe.bodyText ?? "";
      const catalog = catalogTextOf(payloadOf(first));
      expect(catalog).not.toContain("skill commit@1");
      expect(catalog).not.toContain("skill diagnose-fix@1");
      assertNoEarlyBodies(first);
      assertInvokeSkillContract(payloadOf(first));
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**同一 Run 快照不跟后续登记走，合法 invoke 仍加载启动正文**", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const protocol: Protocol = "openai-compatible";
    const inner = createMemoryHost(
      {
        script: scriptFor(protocol, [
          { kind: "call", name: "invoke-skill", args: { skill: "commit@1", mode: "inline", parameters: { target: "parser.ts", depth: { files: 3 } } } },
          { kind: "say", text: "收工" },
        ]),
      } as never,
      probe,
    );
    const gated = holdFirstModel(inner);
    const runtime = await agentRuntime(gated.host, { autoSelect: true });
    try {
      runtime.skills.register({ ...COMMIT });
      runtime.hooks.register({
        id: "mutate-skill-before-pack",
        event: "prompt-submit",
        blocking: false,
        handler: () => {
          runtime.skills.update({
            ...COMMIT,
            label: "changed label",
            body: CHANGED_BODY,
            parameters: CHANGED_PARAMETERS,
          });
          return { kind: "allow" };
        },
      });
      const started = await startRun(runtime, protocol, { skillNames: ["commit"], key: "snap" });
      await gated.arrived;
      runtime.skills.update({
        ...COMMIT,
        label: "changed again",
        body: CHANGED_BODY,
        parameters: CHANGED_PARAMETERS,
      });
      gated.release();
      const seen = await waitTerminal(started.run);
      const bodies = probe.bodies ?? [];
      expect(bodies.length).toBeGreaterThanOrEqual(2);
      for (const body of bodies) {
        const catalog = catalogTextOf(payloadOf(body));
        const commit = catalogSlice(catalog, "commit", 1);
        expect(jsonValuesIn(commit)).toContainEqual(COMMIT_PARAMETERS);
        expect(commit).toContain("Write a commit message");
        expect(commit).not.toContain("changed label");
        expect(commit).not.toContain("changed again");
        expect(commit).not.toContain("added after start");
        expect(body).not.toContain(COMMIT_BODY);
        expect(body).not.toContain(CHANGED_BODY);
        assertInvokeSkillContract(payloadOf(body));
      }
      const text = resultText(seen);
      expect(text).toContain("parser.ts");
      expect(text).toContain("INLINE-BODY-COMMIT-DO-NOT-PRELOAD");
      expect(text).not.toContain(CHANGED_BODY);
      expect(text).not.toContain("SKILL_PARAMETERS_INVALID");
    } finally {
      gated.release();
      await runtime.shutdown();
    }
  }, 40_000);

  it("**无 schema 的合法空参数能加载正文**", async () => {
    const probe: MemoryHostPrepareProbe = {};
    const protocol: Protocol = "anthropic-compatible";
    const runtime = await agentRuntime(
      createMemoryHost(
        {
          script: scriptFor(protocol, [
            { kind: "call", name: "invoke-skill", args: { skill: "diagnose-fix@1", mode: "inline" } },
            { kind: "say", text: "好" },
          ]),
        } as never,
        probe,
      ),
      { autoSelect: true },
    );
    try {
      runtime.skills.register({ ...DIAGNOSE });
      const started = await startRun(runtime, protocol, { key: "empty-ok" });
      const seen = await waitTerminal(started.run);
      const first = probe.bodies?.[0] ?? "";
      const diagnose = catalogSlice(catalogTextOf(payloadOf(first)), "diagnose-fix", 1);
      expect(diagnose).toMatch(/no parameters/i);
      expect(first).not.toContain(DIAGNOSE_BODY);
      expect(resultText(seen)).toContain(DIAGNOSE_BODY);
      expect(resultText(seen)).not.toContain("SKILL_PARAMETERS_INVALID");
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**无 schema 的非空参数仍拒绝**", async () => {
    const protocol: Protocol = "openai-compatible";
    const runtime = await agentRuntime(
      createMemoryHost({
        script: scriptFor(protocol, [
          {
            kind: "call",
            name: "invoke-skill",
            args: { skill: "diagnose-fix@1", mode: "inline", parameters: { task: "fix it" } },
          },
          { kind: "say", text: "好" },
        ]),
      } as never),
      { autoSelect: true },
    );
    try {
      runtime.skills.register({ ...DIAGNOSE });
      const started = await startRun(runtime, protocol, { key: "empty-bad" });
      const text = resultText(await waitTerminal(started.run));
      expect(text).toContain("SKILL_PARAMETERS_INVALID");
      expect(text).not.toContain(DIAGNOSE_BODY);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);

  it("**有 schema 的不合法输入仍拒绝**", async () => {
    const protocol: Protocol = "openai-compatible";
    const runtime = await agentRuntime(
      createMemoryHost({
        script: scriptFor(protocol, [
          {
            kind: "call",
            name: "invoke-skill",
            args: { skill: "commit@1", mode: "inline", parameters: { depth: { files: 3 } } },
          },
          { kind: "say", text: "好" },
        ]),
      } as never),
      { autoSelect: true },
    );
    try {
      runtime.skills.register({ ...COMMIT });
      const started = await startRun(runtime, protocol, { key: "schema-bad" });
      const text = resultText(await waitTerminal(started.run));
      expect(text).toContain("SKILL_PARAMETERS_INVALID");
      expect(text).not.toContain(COMMIT_BODY);
    } finally {
      await runtime.shutdown();
    }
  }, 40_000);
});

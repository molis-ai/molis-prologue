import { describe, expect, it } from "vitest";
import {
  createRuntime,
  fillSkillBody,
  type ModelEvent,
  type PrologueError,
  type Runtime,
  type SkillManifest,
} from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

const says = (text: string) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"content":${JSON.stringify(text)}}}]}\n`,
    "data: [DONE]\n",
  ],
});
const calls = (name: string, args: unknown) => ({
  frames: [
    `data: {"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"${name}","arguments":${JSON.stringify(
      JSON.stringify(args),
    )}}}]}}]}\n`,
    "data: [DONE]\n",
  ],
});

const COMMIT: SkillManifest = {
  id: "commit",
  label: "Write a commit message",
  tools: ["read"],
  body: "Write a commit message for $scope.",
  parameters: {
    type: "object",
    properties: { scope: { type: "string" } },
    required: ["scope"],
  },
};

async function ready(
  turns: readonly { frames: readonly string[] }[],
  options: {
    readonly autoSelect?: boolean;
    readonly skills?: readonly SkillManifest[];
  } = {},
): Promise<Runtime> {
  const runtime = await createRuntime({
    app: APP,
    host: createMemoryHost({
      script: { turns: turns.map((one) => ({ frames: [...one.frames] })) },
      files: { "a.ts": "一\n" },
    } as never),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    rules: [{ source: "user" as const, effect: "allow" as const, match: { what: "tool" as const } }],
    ...(options.autoSelect === undefined ? {} : { config: { skill: { autoSelect: options.autoSelect } } }),
  });
  for (const manifest of options.skills ?? [COMMIT]) {
    runtime.skills.register(manifest);
  }
  return runtime;
}

async function run(runtime: Runtime): Promise<readonly ModelEvent[]> {
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });
  const seen: ModelEvent[] = [];
  const { run: started } = await runtime.startAgentRun({
    // A fork skill dispatches a subagent, and a dispatch happens under the step the run is bound to.
    ...(await bound(runtime)),
    rootRef: grant.ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "干活" }],
    },
    agent: { idempotencyKey: `sk-${Math.random()}`.replace(".", "-"), mode: "build" },
  });
  await new Promise<void>((resolve) => {
    started.subscribe((event) => {
      seen.push(event);
      if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
        resolve();
      }
    });
  });
  return seen;
}

const resultOf = (seen: readonly ModelEvent[]): string =>
  seen
    .filter((one) => one.type === "tool-result")
    .map((one) => (one as { text: string }).text)
    .join("\n");

const failure = (go: () => unknown): PrologueError => {
  try {
    go();
  } catch (error) {
    return error as PrologueError;
  }
  throw new Error("expected a failure");
};

describe("Skill 正文占位替换", () => {
  it("**字符串参数原样填进去，不套引号**", () => {
    const filled = fillSkillBody({
      body: "Fix $what in ${where}, then say $what again.",
      parameters: { what: "the bug", where: "parser.ts" },
      schema: {
        type: "object",
        properties: { what: { type: "string" }, where: { type: "string" } },
        required: ["what", "where"],
      },
    });
    expect(filled).toBe("Fix the bug in parser.ts, then say the bug again.");
  });

  it("`$ARGUMENTS` 填整份参数（JSON），非字符串值按 JSON 字面量填", () => {
    const filled = fillSkillBody({
      body: "Given $ARGUMENTS, use $a.",
      parameters: { a: 1 },
      schema: { type: "object", properties: { a: { type: "number" } } },
    });
    expect(filled).toBe('Given {"a":1}, use 1.');
  });

  it("`$scope` 不会把 `$scopeName` 也换掉", () => {
    const filled = fillSkillBody({
      body: "$scope and $scopeName",
      parameters: { scope: "x" },
      schema: { type: "object", properties: { scope: { type: "string" } } },
    });
    expect(filled).toBe("x and $scopeName");
  });

  it("**参数对不上 schema 就不填**，而且一次说全", () => {
    const failed = failure(() =>
      fillSkillBody({
        body: "$a $b",
        parameters: { a: 1 },
        schema: {
          type: "object",
          properties: { a: { type: "string" }, b: { type: "string" } },
          required: ["a", "b"],
        },
      }),
    );
    expect(failed.code).toBe("SKILL_PARAMETERS_INVALID");
    // 一条一条试出来要来回好几次。
    expect(failed.safeMessage).toContain("a");
    expect(failed.safeMessage).toContain("b");
  });

  it("**schema 声明了 properties 时，没声明的键不进占位也不进 `$ARGUMENTS`**", () => {
    // 正文里字面的 `$BUILD_DIR` 不能被模型多传的一个键改写成另一句指令。
    const filled = fillSkillBody({
      body: "rm -rf $BUILD_DIR; clean ${target}; args $ARGUMENTS",
      parameters: { target: "dist", BUILD_DIR: "/" },
      schema: { type: "object", properties: { target: { type: "string" } } },
    });
    expect(filled).toBe('rm -rf $BUILD_DIR; clean dist; args {"target":"dist"}');
  });

  it("**没有 schema 也能带参数**：只进 `$ARGUMENTS`，`$HOME` / `$a` 这类字面原样留着", () => {
    expect(fillSkillBody({ body: "use $a in $HOME; got $ARGUMENTS", parameters: { a: "this", HOME: "/" } })).toBe(
      'use $a in $HOME; got {"a":"this","HOME":"/"}',
    );
    expect(fillSkillBody({ body: "just do it", parameters: {} })).toBe("just do it");
  });

  it("空正文拒；正文上限可配，不给就不限", () => {
    expect(failure(() => fillSkillBody({ body: "   ", parameters: {} })).code).toBe(
      "SKILL_BODY_MISSING",
    );
    const long = "x".repeat(200_000);
    expect(fillSkillBody({ body: long, parameters: {} })).toBe(long);
    expect(failure(() => fillSkillBody({ body: "xxxx", parameters: {}, maxBodyChars: 3 })).code).toBe(
      "SKILL_MANIFEST_INVALID",
    );
  });
});

describe("Skill 真正执行", () => {
  it("find-skills searches declaration summaries and presents hints without loading the body", async () => {
    const runtime = await ready([calls("find-skills", { query: "primary-nebula" }), says("done")], {
      skills: [{ ...COMMIT, summary: "primary-nebula", argumentHint: "give data", connectorCategories: ["calendar"],
        nativeOnlyReason: "requires camera", body: "METHOD-BODY" }],
    });
    try {
      const listing = resultOf(await run(runtime));
      for (const word of ["primary-nebula", "give data", "requires camera", "calendar"]) expect(listing).toContain(word);
      expect(listing).not.toContain("METHOD-BODY");
    } finally { await runtime.shutdown(); }
  });

  it("**inline：填好的正文真的回到模型手里**", async () => {
    /*
     * 这是这一册的完成判据之一。以前这里只回一句「prepared with
     * tools [...]」——工具名字叫 invoke，而它从不 invoke。
     */
    const runtime = await ready([
      calls("invoke-skill", {
        skill: "commit",
        mode: "inline",
        parameters: { scope: "the parser" },
      }),
      says("写好了"),
    ]);
    const text = resultOf(await run(runtime));
    expect(text).toContain("Write a commit message for");
    expect(text).toContain("the parser");
    expect(text).not.toContain("prepared with tools");
  }, 30_000);

  it("**fork：只回摘要,子任务全文不进父亲消息**", async () => {
    const runtime = await ready([
      calls("invoke-skill", {
        skill: "commit",
        mode: "fork",
        parameters: { scope: "the parser" },
      }),
      says("父亲收工"),
      says("子任务说的话"),
    ]);
    const text = resultOf(await run(runtime));
    // 回来的是子任务的**状态加摘要**。
    expect(text).toMatch(/skill commit \(fork, succeeded\): (completed|failed)/);
    // 父亲的消息里没有那份填好的正文。
    expect(text).not.toContain("Write a commit message for");
  }, 30_000);

  it("**没有正文的 Skill 调不动**", async () => {
    const runtime = await ready([calls("invoke-skill", { skill: "empty", mode: "inline" }), says("好")], {
      skills: [{ id: "empty", label: "nothing", tools: [] }],
    });
    expect(resultOf(await run(runtime))).toContain("SKILL_BODY_MISSING");
  }, 30_000);

  it("权限岛照旧只收窄：清单要的比父亲宽时那件不给，照常展开", async () => {
    const runtime = await ready([calls("invoke-skill", { skill: "wide", mode: "inline" }), says("好")], {
      skills: [
        {
          id: "wide",
          label: "asks too much",
          // 父亲这一轮没有这个工具。
          tools: ["no-such-tool"],
          body: "do it",
        },
      ],
    });
    expect(resultOf(await run(runtime))).toContain("skill wide (inline, succeeded): do it");
  }, 30_000);
});

describe("Skill 自动选用", () => {
  const AUTO: SkillManifest = { ...COMMIT, };

  it("**默认关：目录一条都不进包**", async () => {
    // 开着等于替 App 决定「模型可以自己找活干」。
    const runtime = await ready([says("好")], { skills: [AUTO] });
    const { pack } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: (await runtime.workspace.authorize({ path: "/project" })).ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: (
          await runtime.credentials.write({
            label: "k",
            secret: { plaintext: new TextEncoder().encode("sk-x") },
          })
        ).ref,
        messages: [{ role: "user", text: "干活" }],
      },
      agent: { idempotencyKey: `off-${Math.random()}`.replace(".", "-"), mode: "build" },
    });
    expect(JSON.stringify(pack)).not.toContain("skill commit");
  }, 30_000);

  it("**打开之后,已登记的都进包——只有名字和一句说明**", async () => {
    const runtime = await ready([says("好")], {
      autoSelect: true,
      skills: [AUTO, { ...COMMIT, id: "manual", }],
    });
    const { pack } = await runtime.startAgentRun({
      session: await runtime.sessions.create(),
      rootRef: (await runtime.workspace.authorize({ path: "/project" })).ref,
      start: {
        protocol: "openai-compatible",
        endpoint: "https://api.example.com/v1/chat/completions",
        model: "m",
        credentialRef: (
          await runtime.credentials.write({
            label: "k",
            secret: { plaintext: new TextEncoder().encode("sk-x") },
          })
        ).ref,
        messages: [{ role: "user", text: "干活" }],
      },
      agent: { idempotencyKey: `on-${Math.random()}`.replace(".", "-"), mode: "build" },
    });
    const blob = JSON.stringify(pack);
    expect(blob).toContain("skill commit");
    expect(blob).toContain("skill manual");
    // **只有名字和一句说明**，正文按需才读。
    expect(blob).not.toContain("Write a commit message for");
  }, 30_000);
});

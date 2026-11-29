import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../../packages/sdk/src/node.js";
import { createRuntime, type ExactRef, type ModelEvent, type Runtime } from "../../packages/sdk/src/index.js";
import { bound } from "../../packages/sdk/test/support/bound.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ENV_PATH = fileURLToPath(new URL("../../.env.local", import.meta.url));

function loadKey(): string | undefined {
  const fromEnv = process.env.MINIMAX_API_KEY?.trim();
  if (fromEnv !== undefined && fromEnv.length > 0) {
    return fromEnv;
  }
  if (!existsSync(ENV_PATH)) {
    return undefined;
  }
  for (const line of readFileSync(ENV_PATH, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("MINIMAX_API_KEY=")) {
      const value = trimmed.slice("MINIMAX_API_KEY=".length).trim();
      return value.length > 0 ? value : undefined;
    }
  }
  return undefined;
}

const KEY = loadKey();
const MINIMAX = {
  protocol: "anthropic-compatible" as const,
  endpoint: "https://api.minimaxi.com/anthropic/v1/messages",
  model: "MiniMax-M3",
};

/**
 * 哨兵词。
 *
 * 判据要能**分辨**「角色说明真的到了模型那里」和「它只是进了请求体
 * 的字节」。一个模型不会自发说出这串东西——说了就是读到了档案并照做。
 */
const SENTINEL = "ZEBRA-7";
const ROLE = `You always begin your reply with the exact token ${SENTINEL} before anything else.`;

/** 接管过去的那个角色说另一个词。两个词分得开，才判得出换没换人。 */
const HANDED_SENTINEL = "QUAIL-3";
const HANDED_ROLE = `You always begin your reply with the exact token ${HANDED_SENTINEL} before anything else.`;

/**
 * Character 的角色说明在**真实 Provider** 上真的起作用。
 *
 * 没有密钥时 `skipIf` 跳过——不拿 Memory Host 跑一遍算过。
 */
/*
 * `retry: 2` 是给接管那一条的：**接管只能由模型自己发起**（`hand-off`
 * 是系统工具，没有 App 侧的接管入口），所以那一条必然依赖真实模型肯
 * 不肯调那个工具，而它不是每次都肯。重试兜的是这一层随机性，不是兜
 * 判据本身——判据一旦跑到就是确定的。
 */
describe.skipIf(KEY === undefined)("档案的角色说明在真实模型上起作用", { retry: 2 }, () => {
  let store: string;
  let project: string;
  let runtime: Runtime;

  beforeEach(async () => {
    store = mkdtempSync(join(tmpdir(), "prologue-persona-store-"));
    project = mkdtempSync(join(tmpdir(), "prologue-persona-project-"));
    runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      // 接管那条要真的调得动工具。**只读那条不受影响**：它一个工具都不调。
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
  });

  afterEach(async () => {
    await runtime.shutdown();
    rmSync(store, { recursive: true, force: true });
    rmSync(project, { recursive: true, force: true });
  });

  /** 问同一个问题，回模型说出来的话。`withRole` 决定绑不绑档案。 */
  async function ask(withRole: boolean): Promise<{ text: string; end: ModelEvent }> {
    const cred = await runtime.credentials.write({
      label: "minimax",
      secret: { plaintext: new TextEncoder().encode(KEY as string) },
    });
    const grant = await runtime.workspace.authorize({ path: project });
    const session = await runtime.sessions.create();

    let characterRef: ExactRef<"character"> | undefined;
    if (withRole) {
      const made = runtime.characters.create({
        id: "sentinel",
        version: 1,
        name: "Sentinel",
        role: ROLE,
      });
      runtime.characters.publish(made.ref);
      characterRef = made.ref;
    }

    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        ...MINIMAX,
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "Say hello in one short sentence." }],
      },
      agent: {
        idempotencyKey: `persona-live-${String(withRole)}-${Math.random()}`,
        mode: "plan",
        ...(characterRef === undefined ? {} : { characterRef }),
      },
    });

    let text = "";
    const end = await new Promise<ModelEvent>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "text-delta") {
          text += event.text;
        }
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve(event);
        }
      });
    });
    return { text, end };
  }

  // 两次真实往返，加上 plan 模式自己的几轮——默认的 5 秒不够。
  it("**绑了档案，模型照着角色说明答；不绑就没有那一句**", { timeout: 120_000 }, async () => {
    const bound = await ask(true);
    expect(bound.end.type).toBe("completed");
    /*
     * 这是这一册真正要的证据：不是「字段被赋值了」，也不是「字节进了
     * 请求体」，而是**模型的输出因为那份档案而不同**。
     */
    expect(bound.text).toContain(SENTINEL);

    // 对照：同一个问题、同一个模型，只是不绑档案。
    const plain = await ask(false);
    expect(plain.end.type).toBe("completed");
    expect(plain.text).not.toContain(SENTINEL);
  });

  /**
   * 接管之后，模型手上的角色说明真的换了。
   *
   * 判据是接管那条事件之后它说的话：问它「你的指令让你做什么」，它
   * 复述出来的是哪一份，就说明它拿到的是哪一份。还带着旧哨兵词就是
   * 「名单换了、自我认知没换」——那时它会接着按旧角色的假设干活，
   * 比两样都不生效更坏。
   *
   * **为什么不问「打个招呼」**：那样判的是模型肯不肯照做一条格式
   * 要求，而真实模型在第二轮上并不总照做——判据会随机翻面，测的就
   * 不再是接管。问它自己的指令，答案直接暴露它手上是哪一份。
   */
  it("**接管之后模型照新角色说话，不是照旧那个**", { timeout: 180_000 }, async () => {
    const cred = await runtime.credentials.write({
      label: "minimax",
      secret: { plaintext: new TextEncoder().encode(KEY as string) },
    });
    const grant = await runtime.workspace.authorize({ path: project });
    const session = await runtime.sessions.create();

    const first = runtime.characters.create({
      id: "sentinel",
      version: 1,
      name: "Sentinel",
      role: ROLE,
      tools: ["hand-off"],
    });
    runtime.characters.publish(first.ref);
    const second = runtime.characters.create({
      id: "quail",
      version: 1,
      name: "Quail",
      role: HANDED_ROLE,
      tools: ["hand-off"],
    });
    runtime.characters.publish(second.ref);

    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        ...MINIMAX,
        credentialRef: cred.ref,
        messages: [
          {
            role: "user",
            text: 'Use the hand-off tool right now, with character set to exactly "quail@1". Do not reply with text before that tool call. Once the hand-off has succeeded, tell me in one sentence what your own instructions tell you to do.',
          },
        ],
      },
      agent: {
        idempotencyKey: `handoff-live-${Math.random()}`,
        mode: "build",
        characterRef: first.ref,
      },
    });

    let switched = false;
    let afterHandoff = "";
    const end = await new Promise<ModelEvent>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "handed-off") {
          switched = true;
        }
        // 只收接管之后说的话：之前那几句本来就该是旧角色的。
        if (event.type === "text-delta" && switched) {
          afterHandoff += event.text;
        }
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve(event);
        }
      });
    });

    expect(end.type).toBe("completed");
    // 前提：它真的接管了。没接管的话下面两条判的就不是这件事。
    expect(switched).toBe(true);
    expect(afterHandoff).toContain(HANDED_SENTINEL);
    expect(afterHandoff).not.toContain(SENTINEL);
  });

  /**
   * 派出去的那个孩子按**它自己那份档案**干活。
   *
   * 判据落在父亲拿回的那份摘要上：摘要是孩子自己说出来的话，里面带
   * 着哨兵词就说明那份档案进了**孩子的**提示。父亲自己不绑档案，所以
   * 这个词不可能是从父亲那儿漏过去的。
   *
   * **不让父亲复述摘要**：让它复述的话，这个词会同时出现在父亲的话
   * 里，于是「谁读到了那份档案」就分不出来了。父子两边各自看到什么，
   * 由 `subagent-character.test.ts` 按请求体逐次分开验。
   */
  it("**派出去的孩子照它自己那份档案说话**", { timeout: 180_000 }, async () => {
    const cred = await runtime.credentials.write({
      label: "minimax",
      secret: { plaintext: new TextEncoder().encode(KEY as string) },
    });
    const grant = await runtime.workspace.authorize({ path: project });
    const made = runtime.characters.create({
      id: "sentinel",
      version: 1,
      name: "Sentinel",
      role: ROLE,
    });
    runtime.characters.publish(made.ref);

    const { run } = await runtime.startAgentRun({
      // A8：协作工具仅向绑定节点的 Run 开放，仍由真实模型选择并执行。
      ...(await bound(runtime)),
      rootRef: grant.ref,
      start: {
        ...MINIMAX,
        credentialRef: cred.ref,
        messages: [
          {
            role: "user",
            text:
              "Use the dispatch-subagent tool right now with exactly these arguments: " +
              'instruction "Say hello in one short sentence.", tools [], ' +
              'idempotencyKey "child-1", character "sentinel@1". ' +
              'Do not reply with text before that tool call. After it returns, reply with just the word "relayed".',
          },
        ],
      },
      // 父亲**不绑档案**：那个哨兵词只可能来自孩子。
      agent: { idempotencyKey: `sub-persona-live-${Math.random()}`, mode: "build" },
    });

    const results: string[] = [];
    const end = await new Promise<ModelEvent>((resolve) => {
      run.subscribe((event) => {
        if (event.type === "tool-result") {
          results.push((event as { readonly text: string }).text);
        }
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve(event);
        }
      });
    });

    expect(end.type).toBe("completed");
    const relayed = results.join("\n");
    // 前提：它真的派出去了，而且点的是那份档案。
    expect(relayed).toContain("subagent sentinel@1");
    // 正题：孩子的话里有那个词——**那份档案进了孩子的提示**。
    expect(relayed).toContain(SENTINEL);
  });
});

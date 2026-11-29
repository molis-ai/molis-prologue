import { describe, expect, it } from "vitest";
import { createRuntime, type ExactRef, type ModelEvent, type PrologueError } from "../src/index.js";
import { createMemoryHost, type MemoryHostPrepareProbe } from "../src/testing/api/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ANSWER = [
  'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"ok"}}\n',
  'data: {"type":"message_stop"}\n',
];

interface Persona {
  readonly name: string;
  readonly role: string;
  /** 绑一份长指令。不给就只有角色那一句。 */
  readonly instructions?: string;
  /** 把那份指令弄成读不回来的，用来核偏好落空那条路。 */
  readonly breakInstructions?: boolean;
  /** 直接写在档案里的一小段人设。 */
  readonly persona?: string;
}

/**
 * 跑一次 Agent，回**真的送到线上的请求体**。
 *
 * 断言落在 `probe.bodyText` 上而不是内部状态：这一册要的是「模型真的
 * 看到了那句话」，而不是「某个字段被赋值了」。
 */
async function runWith(
  persona?: Persona,
  /** 项目自己那份 `AGENTS.md`。给了就一并信任，用来核两者的先后。 */
  projectInstructions?: string,
  toolNames?: readonly string[],
): Promise<{
  readonly body: string | undefined;
  /**
   * 请求体里的 `system` 字段。
   *
   * 断言落在这儿而不是整个体上：**指令档和数据档都在体里**，只看体
   * 分不出人格是以指令身份进去的还是掉成了一段数据——而那正是「这个
   * 角色生不生效」的分界。
   */
  readonly system: string;
  readonly prepareCount: number;
  readonly last: ModelEvent | undefined;
  readonly failure: PrologueError | undefined;
}> {
  const probe: MemoryHostPrepareProbe = {};
  const host = createMemoryHost(
    {
      script: { frames: ANSWER },
      ...(projectInstructions === undefined ? {} : { files: { "AGENTS.md": projectInstructions } }),
    },
    probe,
  );
  const runtime = await createRuntime({
    app: APP,
    host,
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
  });
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const grant = await runtime.workspace.authorize({ path: "/project" });

  let characterRef: ExactRef<"character"> | undefined;
  if (persona !== undefined) {
    let instructionsRef: ExactRef<"resource"> | undefined;
    if (persona.instructions !== undefined) {
      const bytes = new TextEncoder().encode(persona.instructions);
      const stage = runtime.resources.stage({
        mediaKind: "text",
        byteLength: bytes.byteLength,
        label: "role instructions",
      });
      stage.write(bytes);
      instructionsRef = stage.publish().ref;
      if (persona.breakInstructions === true) {
        // 过期**加上一次真的回收**：只标过期的话字节还在，照样读得出来。
        const now = await runtime.readClock();
        runtime.resources.expireAt(instructionsRef, now.wallTimeMs - 1);
        await runtime.collectResources();
      }
    }
    const made = runtime.characters.create({
      id: persona.name.toLowerCase(),
      name: persona.name,
      role: persona.role,
      ...(persona.persona === undefined ? {} : { persona: persona.persona }),
      ...(instructionsRef === undefined ? {} : { instructionsRef }),
    });
    characterRef = made.ref;
  }

  const session = await runtime.sessions.create();
  const seen: ModelEvent[] = [];
  let failure: PrologueError | undefined;
  try {
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.anthropic.com/v1/messages",
        model: "primary",
        credentialRef: cred.ref,
        messages: [{ role: "user", text: "what should you be doing" }],
      },
      agent: {
        idempotencyKey: `persona-${Math.random()}`,
        mode: "plan",
        ...(toolNames === undefined ? {} : { toolNames }),
        ...(characterRef === undefined ? {} : { characterRef }),
      },
      ...(projectInstructions === undefined ? {} : { context: { projectTrusted: true } }),
    });
    await new Promise<void>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
          resolve();
        }
      });
    });
  } catch (error) {
    failure = error as PrologueError;
  }
  return {
    body: probe.bodyText,
    system:
      (JSON.parse(probe.bodyText ?? "{}") as { readonly system?: string }).system ?? "",
    prepareCount: probe.prepareCount ?? 0,
    last: seen.at(-1),
    failure,
  };
}

describe("档案上的角色说明要真的进这一轮的提示", () => {
  it("**绑了档案，模型就读到自己是谁——而且是以指令身份**", async () => {
    const { system, last } = await runWith({
      name: "Reviewer",
      role: "reads and comments, never writes",
    });
    expect(last?.type).toBe("completed");
    /*
     * 名字和职责都要在。
     *
     * 只给职责的话，接管之后模型说不出自己现在是谁——而事件账上那条
     * `handed-off` 记的正是名字。
     */
    expect(system).toContain("You are Reviewer.");
    expect(system).toContain("reads and comments, never writes");
  });

  it("**不绑档案，这一段一个字都没有**", async () => {
    const { body, system, last } = await runWith();
    expect(last?.type).toBe("completed");
    /*
     * 默认执行者不是一份隐形档案，它就是「这一次本来有什么」。凭空
     * 多一句自我介绍等于替 App 定了人格。
     */
    expect(system).not.toContain("You are");
    expect(system).not.toContain("You inspect a local project");
    // 用户说的话照样送到了——少的只有人格那一段。
    expect(body).toContain("what should you be doing");
  });

  it("无工具的非编码角色不会收到 SDK 强加的文件检查流程", async () => {
    const instruction = "Respond only about the supplied prose; no workspace inspection is needed.";
    const { system, body, last } = await runWith({ name: "Editor", role: "comments on supplied prose", instructions: instruction }, undefined, []);
    expect(last?.type).toBe("completed");
    expect(system).toContain(instruction);
    expect(system).not.toMatch(/\b(list|search|read)\b/);
    expect(JSON.parse(body!).tools ?? []).toHaveLength(0);
  });

  it("只开放 read 时不向角色宣称 list 或 search 可用", async () => {
    const instruction = "Inspect the known file directly with read.";
    const { system, body, last } = await runWith({ name: "Verifier", role: "checks a named file", instructions: instruction }, undefined, ["read"]);
    expect(last?.type).toBe("completed");
    expect(system).toContain(instruction);
    expect(system).not.toMatch(/\b(list|search)\b/);
    expect(JSON.parse(body!).tools.map((tool: { name: string }) => tool.name)).toEqual(["read"]);
  });

  it("**绑的长指令正文真的读出来送进去**", async () => {
    const { system, last } = await runWith({
      name: "Archivist",
      role: "keeps the record",
      instructions: "Cite the file and line for every claim you make.",
    });
    expect(last?.type).toBe("completed");
    expect(system).toContain("You are Archivist.");
    expect(system).toContain("Cite the file and line for every claim you make.");
  });

  it("**「你是谁」排在「这个项目的规矩」之前**", async () => {
    /*
     * 反过来的话，一份角色说明会读起来像是对项目规矩的补充，而它定的
     * 是这一轮由谁来干——那是更外层的一件事。
     *
     * 守的是**来源选得对**：顺序由 `packContext` 按来源等级排
     * （`developer` → 项目约定 → 用户 → 数据），把人格换成别的来源，
     * 这一条就红。
     *
     * **只在 `system` 字段内部比先后。** 拿整个请求体的字节位置比是错
     * 的：这条线的 `system` 和 `messages` 是两个字段，人格掉出指令档
     * 变成数据时它会跑进 `messages`，而那个字段在 JSON 里更靠前——于
     * 是「排在前面」照样成立，测试测不出任何东西。
     */
    const { system } = await runWith(
      { name: "Reviewer", role: "reads and comments" },
      "Project rule: always run the linter before you answer.",
    );
    const persona = system.indexOf("You are Reviewer.");
    const project = system.indexOf("always run the linter");
    expect(persona).toBeGreaterThanOrEqual(0);
    expect(project).toBeGreaterThan(persona);
  });

  it("**绑的指令已经不在了：照样起，只是不带那份说明**", async () => {
    const { failure, system } = await runWith({
      name: "Archivist",
      role: "keeps the record",
      instructions: "Cite the file and line for every claim.",
      breakInstructions: true,
    });
    // 档案上的说明是偏好：落空不让这一次起不来，角色那一句照样在。
    expect(failure).toBeUndefined();
    expect(system).toContain("You are Archivist.");
    expect(system).not.toContain("Cite the file and line");
  });

  it("**档案里直接写的人设也以指令身份送进去**", async () => {
    const { system } = await runWith({
      name: "Editor",
      role: "edits prose",
      persona: "Prefer short sentences and active voice.",
    });
    expect(system).toContain("You are Editor.");
    expect(system).toContain("Prefer short sentences and active voice.");
  });
});

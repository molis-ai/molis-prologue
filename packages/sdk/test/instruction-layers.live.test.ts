import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { testNodeHost } from "./support/node-host.js";
import {
  createRuntime,
  instructionLayers,
  MAX_INSTRUCTION_CHARS,
  type PrologueError,
  type Runtime,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };

let project: string;

beforeEach(() => {
  project = mkdtempSync(join(tmpdir(), "layers-"));
  writeFileSync(join(project, "AGENTS.md"), "root says: use pnpm\n");
  mkdirSync(join(project, "packages", "sdk"), { recursive: true });
  writeFileSync(join(project, "packages", "AGENTS.md"), "packages says: no default exports\n");
  writeFileSync(join(project, "packages", "sdk", "AGENTS.md"), "sdk says: no deep imports\n");
});

afterEach(() => rmSync(project, { recursive: true, force: true }));

async function ready(maxInstructionChars?: number, wholeReadBytes?: number): Promise<{ runtime: Runtime; ref: Awaited<ReturnType<Runtime["workspace"]["authorize"]>>["ref"] }> {
  const runtime = await createRuntime({
    app: APP,
    host: testNodeHost(),
    preset: "local-agent",
    network: { model: true },
    posture: { sandbox: "workspace-write" },
    config: {
      ...(maxInstructionChars === undefined ? {} : { context: { maxInstructionChars } }),
      ...(wholeReadBytes === undefined ? {} : { workspace: { read: { wholeReadBytes } } }),
    },
  });
  const grant = await runtime.workspace.authorize({ path: project });
  return { runtime, ref: grant.ref };
}

async function packed(runtime: Runtime, ref: Parameters<typeof runtime.workspace.get>[0], trusted = true) {
  const cred = await runtime.credentials.write({
    label: "k",
    secret: { plaintext: new TextEncoder().encode("sk-x") },
  });
  const { pack } = await runtime.startAgentRun({
    session: await runtime.sessions.create(),
    rootRef: ref,
    start: {
      protocol: "openai-compatible",
      endpoint: "https://api.example.com/v1/chat/completions",
      model: "m",
      credentialRef: cred.ref,
      messages: [{ role: "user", text: "hi" }],
    },
    agent: { idempotencyKey: `lay-${Math.random()}`, mode: "plan" },
    context: { projectTrusted: trusted },
  });
  return pack;
}

describe("指令按层", () => {
  it("层是从根走到当前工作目录", () => {
    expect(instructionLayers(".")).toEqual(["."]);
    expect(instructionLayers("packages/sdk")).toEqual([".", "packages", "packages/sdk"]);
    // 前导 `./` 和多余的分隔不产生空层。
    expect(instructionLayers("./packages//sdk")).toEqual([".", "packages", "packages/sdk"]);
  });

  it("越根的工作目录直接拒", () => {
    // 授权根之外没有「上一层」。
    let failed: PrologueError | undefined;
    try {
      instructionLayers("packages/../../etc");
    } catch (error) {
      failed = error as PrologueError;
    }
    expect(failed?.code).toBe("CONTEXT_PROJECT_UNTRUSTED");
  });

  it("在根上只带根那一份", async () => {
    const { runtime, ref } = await ready();
    const texts = (await packed(runtime, ref)).items.map((one) => one.text).join("\n");
    expect(texts).toContain("root says");
    expect(texts).not.toContain("packages says");
    expect(texts).not.toContain("sdk says");
  });

  it("换到深处，路上每一层都带上，越深越靠后", async () => {
    // 只读根那份的话，monorepo 里最具体的那一份规矩永远不生效
    // ——而那恰恰是最该生效的一份。
    const { runtime, ref } = await ready();
    runtime.workspace.changeWorkingDirectory(ref, "packages/sdk");
    const items = (await packed(runtime, ref)).items;
    const at = (needle: string) => items.findIndex((one) => one.text.includes(needle));
    expect(at("root says")).toBeGreaterThanOrEqual(0);
    expect(at("packages says")).toBeGreaterThan(at("root says"));
    expect(at("sdk says")).toBeGreaterThan(at("packages says"));
  });

  it("每一层都带着自己的出处", async () => {
    const { runtime, ref } = await ready();
    runtime.workspace.changeWorkingDirectory(ref, "packages/sdk");
    const origins = (await packed(runtime, ref))
      .items.filter((one) => one.source === "project-instructions")
      .map((one) => one.origin);
    expect(origins).toEqual(["AGENTS.md", "packages/AGENTS.md", "packages/sdk/AGENTS.md"]);
  });

  it("中间层没有说明就跳过，不算失败", async () => {
    rmSync(join(project, "packages", "AGENTS.md"));
    const { runtime, ref } = await ready();
    runtime.workspace.changeWorkingDirectory(ref, "packages/sdk");
    const texts = (await packed(runtime, ref)).items.map((one) => one.text).join("\n");
    expect(texts).toContain("root says");
    expect(texts).toContain("sdk says");
  });

  it("项目未信任时，每一层都不带——不是只挡根那一层", async () => {
    const { runtime, ref } = await ready();
    runtime.workspace.changeWorkingDirectory(ref, "packages/sdk");
    const items = (await packed(runtime, ref, false)).items;
    expect(items.filter((one) => one.source === "project-instructions")).toHaveLength(0);
  });

  it("项目未信任时，那些文件**一次都没读过**", async () => {
    // 「读了再丢」和「没读」在结果上一样，在别处不一样：一个未信任的
    // 项目里，读这件事本身就是不该发生的。
    const host = testNodeHost();
    const reads: string[] = [];
    const counted = {
      ...host,
      readFile: (one: Parameters<typeof host.readFile>[0]) => {
        reads.push(one.path);
        return host.readFile(one);
      },
    } as typeof host;
    const runtime = await createRuntime({
      app: APP,
      host: counted,
      preset: "local-agent",
      network: { model: true },
      posture: { sandbox: "workspace-write" },
    });
    const grant = await runtime.workspace.authorize({ path: project });
    runtime.workspace.changeWorkingDirectory(grant.ref, "packages/sdk");
    reads.length = 0;
    await packed(runtime, grant.ref, false);
    expect(reads.filter((one) => one.endsWith("AGENTS.md"))).toHaveLength(0);

    // 信任之后才读，而且**三层都读**。
    reads.length = 0;
    await packed(runtime, grant.ref, true);
    expect(reads.filter((one) => one.endsWith("AGENTS.md"))).toHaveLength(3);
  });

  it("正文有界：超过 App 配的上限被截断并留痕", async () => {
    const limit = 4_000;
    writeFileSync(join(project, "AGENTS.md"), "x".repeat(limit + 500));
    const { runtime, ref } = await ready(limit);
    const item = (await packed(runtime, ref)).items.find(
      (one) => one.source === "project-instructions",
    );
    expect(item?.text).toContain("truncated");
    // 一份说明再长也不该把这一轮的窗口吃光。
    expect(item?.text.length).toBeLessThan(limit + 300);
  });

  it("keeps all trusted instructions when no workspace preview was selected", async () => {
    const rules = Array.from({ length: 3_000 }, (_, at) => `rule ${String(at).padStart(5, "0")} keep it tidy`).join("\n");
    writeFileSync(join(project, "AGENTS.md"), rules);
    const { runtime, ref } = await ready();
    const item = (await packed(runtime, ref)).items.find((one) => one.source === "project-instructions");
    expect(item?.text).toBe(`AGENTS.md\n${rules}`);
    expect(runtime.workspace.observedOn(ref).seen("AGENTS.md")).toBeUndefined();
  });

  it("App 明确整读预览时不额外加读项目指令，截断留痕", async () => {
    const lines = Array.from({ length: 3_000 }, (_, at) => `rule ${String(at).padStart(5, "0")} keep it tidy`);
    writeFileSync(join(project, "AGENTS.md"), lines.join("\n"));
    const { runtime, ref } = await ready(undefined, 64 * 1024);
    const item = (await packed(runtime, ref)).items.find((one) => one.source === "project-instructions");
    expect(item?.text).toContain("rule 00000");
    expect(item?.text).toContain("rule 02200");
    expect(item?.text).not.toContain("rule 02999");
    expect(item?.text).toContain("larger than the Host read limit");
  });

  it("显式预览给足时说明整份进包，不留痕", async () => {
    const lines = Array.from({ length: 1_500 }, (_, at) => `line ${String(at).padStart(5, "0")} ${"z".repeat(40)}`);
    writeFileSync(join(project, "AGENTS.md"), lines.join("\n"));
    const { runtime, ref } = await ready(undefined, 90 * 1024);
    const item = (await packed(runtime, ref)).items.find((one) => one.source === "project-instructions");
    expect(item?.text).toBe(`AGENTS.md\n${lines.join("\n")}`);
  });

  it("工作区可读取大于 2 MiB 的说明，指令预算仍然单独生效", async () => {
    writeFileSync(join(project, "AGENTS.md"), "q".repeat(3 * 1024 * 1024));
    const { runtime, ref } = await ready();
    const item = (await packed(runtime, ref)).items.find((one) => one.source === "project-instructions");
    expect(item?.text.startsWith("AGENTS.md\n")).toBe(true);
    expect(item?.text).toContain("cut at " + MAX_INSTRUCTION_CHARS + " characters");
    expect(item?.text.split("\n")[1]).toBe("q".repeat(MAX_INSTRUCTION_CHARS));
  });

  it("默认上限给足一份长约定：三万字的说明整份进包", async () => {
    const long = "y".repeat(30_000);
    expect(long.length).toBeLessThan(MAX_INSTRUCTION_CHARS);
    writeFileSync(join(project, "AGENTS.md"), long);
    const { runtime, ref } = await ready();
    const item = (await packed(runtime, ref)).items.find(
      (one) => one.source === "project-instructions",
    );
    expect(item?.text).toBe(`AGENTS.md\n${long}`);
  });
});

import { describe, expect, it } from "vitest";
import { createRuntime, createSkillRegistry, type ModelEvent } from "../src/index.js";
import { createMemoryHost } from "../src/testing/api/index.js";
import { bound } from "./support/bound.js";
import { skillFinder } from "../src/agent/core/skill-tools.js";
import { freezeStart } from "../src/agent/core/index.js";
import { resolvePosture } from "../src/effect-policy/core/index.js";

const APP = { appId: "prologue.skills", appVersion: "0.1.0" };

const manifest = (over: Record<string, unknown> = {}) => ({
  id: "s1",
  label: "Tidy a change",
  tools: [] as string[],
  body: "THE BODY: tidy one change",
  description: "Tidy a change before review",
  whenToUse: ["before review", "clean up a diff"],
  whenNotToUse: ["publish a release"],
  appliesTo: ["review", "diff"],
  resources: [{ path: "refs/checklist.md", kind: "reference" as const, text: "CHECKLIST TEXT" }],
  ...over,
});

const say = (text: string) => ({
  frames: [
    `data: {"type":"content_block_delta","delta":{"type":"text_delta","text":${JSON.stringify(text)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

const call = (name: string, args: Record<string, unknown>) => ({
  frames: [
    `data: {"type":"content_block_start","content_block":{"type":"tool_use","id":"c-${name}","name":${JSON.stringify(name)},"input":${JSON.stringify(args)}}}\n`,
    'data: {"type":"message_stop"}\n',
  ],
});

describe("Skill 目录、显式选择与按需读取", () => {
  it("**目录只带元数据，正文要 read 才出来**", () => {
    const registry = createSkillRegistry();
    const skill = registry.register(manifest());
    const catalog = registry.catalog({ capabilities: [] });
    expect(catalog.entries).toHaveLength(1);
    const entry = catalog.entries[0]!;
    expect(entry.description).toBe("Tidy a change before review");
    expect(entry.whenToUse).toEqual(["before review", "clean up a diff"]);
    expect(entry.appliesTo).toEqual(["review", "diff"]);
    expect(entry.tools).toEqual([]);
    // 正文不在目录里：元数据不是正文。
    expect(JSON.stringify(entry)).not.toContain("THE BODY");
    expect(registry.read({ ref: skill.ref, part: { kind: "body" } }).text).toBe("THE BODY: tidy one change");
    expect(registry.read({ ref: skill.ref, part: { kind: "resource", path: "refs/checklist.md" } }).text).toBe("CHECKLIST TEXT");
  });

  it("keeps caller selection explicit and intersects it with capability grants", () => {
    const registry = createSkillRegistry();
    const ids = Array.from({ length: 12 }, (_, i) => "entry-" + i);
    for (const id of ids) registry.register(manifest({ id, whenNotToUse: ["diff"], appliesTo: ["diff"] }));
    registry.register(manifest({ id: "other", requiresCapabilities: ["media"] }));
    const selected = registry.catalog({ capabilities: [], ids: [...ids, "other"] });
    expect(selected.entries.map(entry => entry.id)).toEqual([...ids].sort());
    expect(selected.entries.every(entry => entry.whenNotToUse?.[0] === "diff")).toBe(true);
    expect(registry.catalog({ capabilities: ["media"], ids: [] }).entries).toEqual([]);
    expect(registry.catalog({ capabilities: ["media"], ids: ["other"] }).entries.map(e => e.id)).toEqual(["other"]);
  });

  it.each(["..\\outside", "C:/report.txt", "reference\u0000/hidden"])("keeps resource paths relative (%s)", path => {
    expect(() => createSkillRegistry().register(manifest({ resources: [{ path, kind: "reference", text: "" }] })))
      .toThrow(expect.objectContaining({ code: "SKILL_RESOURCE_PATH_INVALID" }));
  });

  it("**路径逃逸在登记就被拒，缺失的那一份读不到**", () => {
    const codeOf = (work: () => unknown): string | undefined => {
      try { work(); return undefined; } catch (error) { return (error as { readonly code?: string }).code; }
    };
    const registry = createSkillRegistry();
    for (const path of ["../secret.md", "/etc/passwd", "a/../../b.md"]) {
      expect(codeOf(() => registry.register(manifest({ resources: [{ path, kind: "reference", text: "x" }] })))).toBe("SKILL_RESOURCE_PATH_INVALID");
    }
    const skill = registry.register(manifest());
    expect(codeOf(() => registry.read({ ref: skill.ref, part: { kind: "resource", path: "refs/missing.md" } }))).toBe("SKILL_RESOURCE_NOT_FOUND");
    const noBody = registry.register(manifest({ id: "s2", body: undefined }));
    expect(codeOf(() => registry.read({ ref: noBody.ref, part: { kind: "body" } }))).toBe("SKILL_BODY_MISSING");
    // 同一 id 替换后，实时登记不再提供旧参考材料。
    const v2 = registry.register(manifest({ version: 2, resources: [] }));
    expect(codeOf(() => registry.read({ ref: v2.ref, part: { kind: "resource", path: "refs/checklist.md" } }))).toBe("SKILL_RESOURCE_NOT_FOUND");
  });
});

describe("Skill 的两件系统工具", () => {
  it("**find-skills 只回元数据，read-skill 才把正文交出来**", { timeout: 20_000 }, async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ network: { model: true }, script: { turns: [
        call("find-skills", { query: "diff" }),
        call("read-skill", { skill: "s1", part: "reference:refs/checklist.md" }),
        call("read-skill", { skill: "s1" }),
        say("done"),
      ] } }),
      network: { model: true },
      preset: "local-agent",
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    const registry = runtime.skills;
    registry.register(manifest());
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const { run: started } = await runtime.startAgentRun({
      ...(await bound(runtime)),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary",
        credentialRef: cred.ref, messages: [{ role: "user", text: "clean up the diff" }],
      },
      agent: { idempotencyKey: `skills-${Math.random()}`, mode: "build", skillNames: ["s1"] },
    });
    const results: string[] = [];

    await new Promise<void>((resolve) => {
      started.subscribe((event: ModelEvent) => {

        if (event.type === "tool-result") results.push((event as { readonly text: string }).text);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
      });
    });
    const found = results.find((one) => one.includes("s1"));
    expect(found).toBeDefined();
    expect(found).toContain("Tidy a change before review");
    expect(found).toContain("why listed");
    // 找的时候没有正文。
    expect(found).not.toContain("THE BODY");
    expect(results.some((one) => one.includes("CHECKLIST TEXT"))).toBe(true);
    expect(results.some((one) => one.includes("THE BODY: tidy one change"))).toBe(true);
    await runtime.shutdown();
  });

  it("**名单外的 Skill 找也找不到、读也读不到**", { timeout: 20_000 }, async () => {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ network: { model: true }, script: { turns: [
        call("find-skills", {}),
        call("read-skill", { skill: "other" }),
        say("done"),
      ] } }),
      network: { model: true },
      preset: "local-agent",
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
    });
    runtime.skills.register(manifest());
    runtime.skills.register(manifest({ id: "other" }));
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const { run: started } = await runtime.startAgentRun({
      ...(await bound(runtime)),
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary",
        credentialRef: cred.ref, messages: [{ role: "user", text: "x" }],
      },
      agent: { idempotencyKey: `skills-${Math.random()}`, mode: "build", skillNames: ["s1"] },
    });
    const results: string[] = [];
    await new Promise<void>((resolve) => {
      started.subscribe((event: ModelEvent) => {
        if (event.type === "tool-result") results.push((event as { readonly text: string }).text);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
      });
    });
    const listed = results.find((one) => one.includes("why listed"));
    expect(listed).toBeDefined();
    expect(listed).not.toContain("other");
    expect(results.some((one) => one.includes("AGENT_START_WIDENS_ACCESS"))).toBe(true);
    await runtime.shutdown();
  });
});

describe("Skill 自动选用的开关与可发现性", () => {
  async function runWith(input: { readonly autoSelect?: boolean; readonly turns: readonly { frames: readonly string[] }[]; readonly manifests: readonly Record<string, unknown>[] }) {
    const runtime = await createRuntime({
      app: APP,
      host: createMemoryHost({ network: { model: true }, script: { turns: input.turns.map(one => ({ frames: [...one.frames] })) } }),
      network: { model: true },
      preset: "local-agent",
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
      ...(input.autoSelect === undefined ? {} : { config: { skill: { autoSelect: input.autoSelect } } }),
    });
    for (const one of input.manifests) runtime.skills.register(one as never);
    const cred = await runtime.credentials.write({ label: "k", secret: { plaintext: new TextEncoder().encode("sk-x") } });
    const grant = await runtime.workspace.authorize({ path: "/project" });
    const { run } = await runtime.startAgentRun({
      ...(await bound(runtime)),
      rootRef: grant.ref,
      start: { protocol: "anthropic-compatible", endpoint: "https://api.anthropic.com/v1/messages", model: "primary",
        credentialRef: cred.ref, messages: [{ role: "user", text: "clean up the diff" }] },
      agent: { idempotencyKey: `skill-gate-${Math.random()}`, mode: "build" },
    });
    const results: string[] = [];
    await new Promise<void>((resolve) => {
      run.subscribe((event: ModelEvent) => {
        if (event.type === "tool-result") results.push((event as { readonly text: string }).text);
        if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") resolve();
      });
    });
    await runtime.shutdown();
    return results;
  }

  it("**autoSelect 关着也能用 find-skills**：已登记的 Skill 默认可发现", { timeout: 20_000 }, async () => {
    const results = await runWith({ turns: [call("find-skills", {}), say("done")], manifests: [manifest()] });
    const found = results.join("\n");
    expect(found).not.toContain("TOOL_UNAVAILABLE");
    expect(found).toContain("s1");
  });

  it("**find-skills 列出全部已登记的**", { timeout: 20_000 }, async () => {
    const results = await runWith({
      autoSelect: true,
      turns: [call("find-skills", {}), say("done")],
      manifests: [manifest({ id: "visible" }), manifest({ id: "also-visible" })],
    });
    const found = results.join("\n");
    expect(found).toContain("visible");
    expect(found).toContain("also-visible");
  });
});

describe("find-skills 按命中几个词排序（113-7 A-10）", () => {
  it("命中一个词也列；命中多的排前；一个都没命中的不列；理由里说命中了几个", async () => {
    const registry = createSkillRegistry();
    registry.register(manifest({ id: "one-word", label: "Diff helper", description: "works on a diff", whenToUse: [], appliesTo: [] }));
    registry.register(manifest({ id: "two-words", label: "Review a diff", description: "review the diff", whenToUse: [], appliesTo: [] }));
    registry.register(manifest({ id: "none", label: "Release notes", description: "write notes", whenToUse: [], appliesTo: [] }));
    const frozen = freezeStart({ start: { idempotencyKey: "k" }, posture: resolvePosture({ sandbox: "read-only" }), assembled: { workspace: true },
      defaultMaxTurns: 8, networkCeiling: { model: true }, availableToolNames: [] });
    const find = skillFinder({ skills: registry, frozen, capabilities: () => [] });
    const found = await find({ query: "review diff" });
    expect(found.map((one) => one.id)).toEqual(["two-words", "one-word"]);
    expect(found[1]?.reason).toContain("1 of 2 words");
    expect(found[0]?.reason).not.toContain("of 2 words");
  });
});

import { describe, expect, it } from "vitest";
import { createSkillRegistry, discoverSkills, parseSkillMarkdown } from "../src/index.js";

describe("SKILL.md declaration", () => {
  const header = [
    "\ufeff---", "name: 007 # identifier", "summary: Learn #1", "description: \"Explain \\\"units\\\"\" # note",
    "when_to_use: 'it''s time'", 'when_not_to_use: ["not, now", later]', "applies_to: workshop",
    "tools: [read, write] # tools", "connector_categories: calendar", "user_invocable: false",
    "argument_hint: a # detail", "native_only_reason: no adapter", "other:", "  name: not-a-skill", "---", "",
  ].join("\r\n");
  const body = "\r\n" + "说明".repeat(10_001) + "\r\nTAIL_007\n";
  it("preserves author spelling and full body, registers only when asked", async () => {
    const text = header + body;
    const index = await discoverSkills({ maxSummaryChars: 5, dirs: ["here"], read: async () => [{ path: "a/SKILL.md", text }] });
    const { metadata, body: selected } = parseSkillMarkdown(text);
    expect(index.candidates).toEqual([{ path: "a/SKILL.md", name: "007", summary: "Learn", metadata }]);
    expect(JSON.stringify(index)).not.toContain("TAIL_007");
    expect(metadata).toEqual({
      id: "007", summary: "Learn #1", description: 'Explain "units"', appliesTo: ["workshop"],
      whenToUse: ["it's time"], whenNotToUse: ["not, now", "later"], tools: ["read", "write"],
      connectorCategories: ["calendar"], humanInvocable: false, argumentHint: "a # detail", nativeOnlyReason: "no adapter",
    });
    expect(selected).toBe(body);
    const registry = createSkillRegistry();
    const { ref } = registry.register({ ...metadata, id: "unit", label: "Units", tools: ["read"], body: selected });
    expect(registry.read({ ref, part: { kind: "body" } }).text).toBe(body);
    expect(registry.catalog({ capabilities: [], ids: [] }).entries).toEqual([]);
    expect(registry.catalog({ capabilities: [], ids: ["unit", "unknown", "unit"] }).entries.map(one => one.id)).toEqual(["unit"]);
    const first = registry.catalog({ capabilities: [] }).entries[0]!;
    expect(first).toMatchObject({ tools: ["read"], humanInvocable: false, connectorCategories: ["calendar"] });
    Object.assign(first.connectorCategories!, ["changed"]);
    expect(registry.resolve(ref).manifest.connectorCategories).toEqual(["calendar"]);
  });

  it("preserves application metadata and resources of any business size through registration", () => {
    const description = "用途".repeat(1200);
    const tags = Array.from({ length: 33 }, (_, n) => "tag" + n + "z".repeat(65));
    const rules = Array.from({ length: 17 }, (_, n) => String(n) + "rule".repeat(126));
    const { metadata } = parseSkillMarkdown([
      "---", "name: manual", "description: " + description, "applies_to: " + JSON.stringify(tags),
      "when_to_use: " + JSON.stringify(rules), "when_not_to_use: " + JSON.stringify(rules), "---", "",
    ].join("\n"));
    const registry = createSkillRegistry();
    const resources = Array.from({ length: 65 }, (_, n) => ({
      path: "directory/".repeat(54) + n, kind: "reference" as const,
      text: n === 64 ? "文".repeat(200_001) + "end" : String(n),
    }));
    const { ref } = registry.register({ ...metadata, id: "manual", label: "Manual", tools: [], resources });
    expect(registry.catalog({ capabilities: [] }).entries[0]).toMatchObject({
      description, appliesTo: tags, whenToUse: rules, whenNotToUse: rules,
    });
    const last = resources.at(-1)!;
    expect(registry.read({ ref, part: { kind: "resource", path: last.path } }).text === last.text).toBe(true);
  });

  it("reports ambiguity and isolates invalid siblings without manufacturing an identity", async () => {
    const index = await discoverSkills({ maxSummaryChars: 3, dirs: ["."], read: async () => [
      { path: "a/SKILL.md", text: header + body }, { path: "b/SKILL.md", text: header + "other" },
      { path: "c/SKILL.md", text: "---\nname: first\nname: second\n---\n" + body },
      { path: "d/SKILL.md", text: "hi🔥\n" + body },
    ] });
    expect(index.candidates.map(item => [item.name, item.summary])).toEqual([["007", "Lea"], ["007", "Lea"], ["d", "hi"]]);
    expect(index.problems).toEqual([
      { path: "c/SKILL.md", code: "invalid-header" },
      { path: "a/SKILL.md", code: "duplicate-name" }, { path: "b/SKILL.md", code: "duplicate-name" },
    ]);
    expect(JSON.stringify(index)).not.toContain("TAIL_007");
  });

  it("rejects malformed registration at the public seam without replacing the previous definition", () => {
    const registry = createSkillRegistry();
    const manifest = { id: "unit", label: "Units", tools: ["read"], humanInvocable: false };
    const { ref } = registry.register(manifest);
    for (const invalid of [{ tools: "read" }, { tools: [0] }, { humanInvocable: "false" }]) {
      expect(() => Reflect.apply(registry.register, registry, [{ ...manifest, ...invalid }]))
        .toThrow(expect.objectContaining({ code: "SKILL_MANIFEST_INVALID" }));
    }
    expect(registry.resolve(ref).manifest).toEqual(manifest);
  });

  it.each(["user_invocable: true\n  user_invocable: false", "tools: [read]\n  tools: [write]", "user-invocable: false", "user_invocable: 'false'", "tools: [a, b", "name: *alias", "tools: [a,,b]", "name: [bad]"])(
    "rejects unsupported declaration %s", line => {
      expect(() => parseSkillMarkdown("---\n" + line + "\n---\n")).toThrow(expect.objectContaining({ code: "SKILL_MANIFEST_INVALID" }));
    },
  );
});

it("indexes each entry before asking the directory for the next, preserving partial coverage", async () => {
  let consumed = false;
  const seen: string[] = [];
  const result = await discoverSkills({
    dirs: ["stream", "other"], maxSummaryChars: 80,
    async *read(dir) {
      if (dir === "stream") {
        yield { path: "stream/b/SKILL.md", get text() { consumed = true; return "# First"; } };
        seen.push(consumed ? "indexed" : "buffered");
        yield { path: "stream/c/SKILL.md", text: "---\ninvalid\n---\n" };
        throw new Error("directory interrupted");
      }
      yield { path: "other/a/SKILL.md", text: "# Last" };
    },
  });
  expect(seen).toEqual(["indexed"]);
  expect(result.candidates.map(item => item.summary)).toEqual(["Last", "First"]);
  expect(result.problems).toEqual([
    { path: "stream/c/SKILL.md", code: "invalid-header" },
    { path: "stream", code: "unreadable" },
  ]);
});

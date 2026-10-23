import { memoryFixture } from "./fixtures/memory-automatic-formation.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type Runtime } from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "mem-project-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const ready = (): Promise<Runtime> => {
  const f = memoryFixture(APP.appId, [{ scope: "project", owner: "project-a" }, { scope: "project", owner: "project-b" }, { scope: "user", owner: "alice" }], ["save", "read", "manage-read", "delete"]);
  return createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }), preset: "local-agent", config: f.config, memoryAuthority: f.memoryAuthority });
};

describe("project 作用域的记忆", () => {
  it("**两个项目各在各的格子里：召回、列举、整格删除都不越界，重启后仍是如此**", async () => {
    const first = await ready();
    const a = { scope: "project" as const, owner: "project-a" };
    const b = { scope: "project" as const, owner: "project-b" };
    await first.memory.write({ ...a, text: "A 项目的术语：北极星指标叫 NSM", origin: "chat 2026-09-28" });
    await first.memory.write({ ...b, text: "B 项目的术语：北极星指标叫 KPI-1", origin: "chat 2026-09-28" });
    await first.memory.write({ scope: "user", owner: "alice", text: "回答用要点列表", origin: "chat 2026-09-28" });
    expect((await first.memory.recall({ receiptId: "memory-project-scope-recall-1", scopes: [a], keywords: ["北极星"] })).hits.map((hit) => hit.entry.text)).toEqual(["A 项目的术语：北极星指标叫 NSM"]);
    expect((await first.memory.list(b)).map((entry) => entry.text)).toEqual(["B 项目的术语：北极星指标叫 KPI-1"]);
    await first.shutdown();

    const second = await ready();
    try {
      await second.memory.hydrate([a, b]);
      expect((await second.memory.list(a)).map((entry) => entry.scope)).toEqual(["project"]);
      const preview = (await second.memory.previewScope(a));
      await second.memory.removeScope({ operationId: "remove-scope", ...a, fingerprint: preview.fingerprint });
      expect((await second.memory.list(a))).toEqual([]);
      expect((await second.memory.list(b)).map((entry) => entry.text)).toEqual(["B 项目的术语：北极星指标叫 KPI-1"]);
    } finally {
      await second.shutdown();
    }
  });
});

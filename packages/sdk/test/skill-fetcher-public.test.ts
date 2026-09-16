import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  createGitSkillFetcher,
  createRuntime,
  installSkill,
  type SkillFetchPort,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const SKILL_TEXT =
  "---\nname: commit\ndescription: Write a commit message\n---\n\nWrite a commit message.\n";
const NESTED_TEXT = "a nested note\n";

let work: string;
let store: string;

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), "skill-fetch-dir-"));
  store = mkdtempSync(join(tmpdir(), "skill-fetch-store-"));
  writeFileSync(join(work, "SKILL.md"), SKILL_TEXT);
  mkdirSync(join(work, "nested"));
  writeFileSync(join(work, "nested", "hello.txt"), NESTED_TEXT);
});
afterEach(() => {
  for (const dir of [work, store]) rmSync(dir, { recursive: true, force: true });
});

describe("公开入口把现有取包器交给消费 App", () => {
  it("**目录源相对路径/正文正确,零命令,同一包能装**", async () => {
    const host = createNodeHost({ storageRoot: store });
    const runtime = await createRuntime({
      app: APP,
      host,
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
    });
    try {
      const grant = await runtime.workspace.authorize({ path: work });
      const reader = runtime.workspace.reader(grant.ref, runtime.workspace.ignoreFor(grant.ref));
      let commands = 0;
      const port: SkillFetchPort = {
        listDir: ({ path }) => reader.list({ path: path === "" ? "." : path }),
        readFile: async ({ path }) => {
          const file = await reader.read({ path: path === "" ? "." : path });
          return { path: file.path, text: file.text };
        },
        runCommand: async () => {
          commands += 1;
          throw new Error("directory fetch must not run a command");
        },
      };
      const fetch = createGitSkillFetcher({
        port,
        workRoot: grant.ref,
        stagingDir: "staged",
      });
      const source = { kind: "directory" as const, path: "" };
      const pack = await fetch(source, { maxFiles: 200, maxBytes: 1_000_000 });
      expect(Object.fromEntries(pack.files.map((file) => [file.path, file.text]))).toEqual({
        "SKILL.md": SKILL_TEXT,
        "nested/hello.txt": NESTED_TEXT,
      });
      expect(pack.files).toHaveLength(2);
      expect(commands).toBe(0);

      const written: (typeof pack)[] = [];
      const installed = await installSkill({
        id: "commit",
        source,
        fetch: async () => pack,
        installed: { has: () => false },
        commit: async (one) => {
          written.push(one);
        },
      });
      expect(installed.files).toEqual(pack.files.map((file) => file.path));
      expect(installed.enabled).toBe(false);
      expect(written).toEqual([pack]);
    } finally {
      await runtime.shutdown();
    }
  });
});

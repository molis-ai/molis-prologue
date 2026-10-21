import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import { createRuntime, type ModelEvent, type PrologueError } from "../src/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import { bound } from "./support/bound.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
const ENV_PATH = fileURLToPath(new URL("../../../.env.local", import.meta.url));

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

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "prologue-board-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/**
 * 负责人和进展**跨进程还在**，同一个键跨进程也还是同一张板。
 *
 * 真落盘、真读回来：这两栏是这一刀新加的，而它们只在 `hydrate` 那道
 * 边界上才谈得上「回得来」——内存里那张表怎么测都还是那张表。
 */
describe("板上的负责人和进展落在真盘上", () => {
  it("**重启之后负责人和那几条进展都还在**", async () => {
    const first = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
    const made = first.characters.create({ id: "worker", version: 1, name: "Worker", role: "does it" });
    first.characters.publish(made.ref);
    const board = await first.boards.admit({
      nodes: [
        { id: "read", title: "read it", dependsOn: [], onFailure: "fail-dependents", assignee: made.ref },
        { id: "fix", title: "fix it", dependsOn: ["read"], onFailure: "block-for-human" },
      ],
      idempotencyKey: "sprint-1",
    });
    const reported = await first.boards.report({
      ref: board.ref,
      expectedVersion: board.version,
      nodeId: "read",
      by: made.ref,
      note: "two callers found",
      atMs: 1_700_000_000_000,
      to: "running",
    });
    await first.shutdown();

    const second = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
    try {
      const back = second.boards.get(board.ref);
      const read = back.nodes.find((one) => one.id === "read");
      /*
       * **这才是「另一个角色看得见别人干到哪」的下限。**
       *
       * 只有状态回来的话，一个跑到一半的节点在别人眼里和没开工没有
       * 区别；进展回不来，重启之后那句「找到两个调用点」就没了，接手
       * 的人得从头再查一遍。
       */
      expect(read?.state).toBe("running");
      expect(read?.assignee?.id).toBe("worker@1");
      expect(read?.reports).toHaveLength(1);
      expect(read?.reports[0]?.note).toBe("two callers found");
      expect(read?.reports[0]?.by?.id).toBe("worker@1");
      expect(read?.reports[0]?.atMs).toBe(1_700_000_000_000);
      expect(back.version).toBe(reported.version);
      // 没派人的那一个**回来还是没派人**，不是被填上了什么。
      expect(back.nodes.find((one) => one.id === "fix")?.assignee).toBeUndefined();
    } finally {
      await second.shutdown();
    }
  }, 30_000);

  it("**重启之后同一个键还是回原来那一张**，换了内容仍是冲突", async () => {
    const plan = {
      nodes: [{ id: "read", title: "read it", dependsOn: [], onFailure: "fail-dependents" as const }],
      idempotencyKey: "sprint-1",
    };
    const first = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
    const board = await first.boards.admit(plan);
    await first.shutdown();

    const second = await createRuntime({ app: APP, host: createNodeHost({ storageRoot: root }) });
    try {
      /*
       * 键和指纹**跟着板一起落盘**。不落的话「不双份」只在本进程成立：
       * 崩一次之后同一个键会再长一张，而两个角色于是各拿着半份计划。
       */
      expect((await second.boards.admit(plan)).ref.id).toBe(board.ref.id);
      // 同一个键换了内容仍然是冲突——**不是「照新的改一遍」**。
      const clash = await second.boards
        .admit({
          nodes: [{ id: "other", title: "something else", dependsOn: [], onFailure: "fail-dependents" }],
          idempotencyKey: "sprint-1",
        })
        .then(
          () => {
            throw new Error("expected a conflict");
          },
          (error: unknown) => error as PrologueError,
        );
      expect(clash.code).toBe("TASKBOARD_CONFLICT");
      expect(second.boards.get(board.ref).nodes.map((one) => one.id)).toEqual(["read"]);
    } finally {
      await second.shutdown();
    }
  }, 30_000);
});

/** 从 `board-plan` 那句回答里认板的 id。**模型接下来用的就是这个。** */
function boardIdIn(text: string): string {
  const found = /board (\S+) at version/.exec(text);
  if (found?.[1] === undefined) {
    throw new Error(`no board id in: ${text}`);
  }
  return found[1];
}

/*
 * `retry: 2` 兜的是「真实模型这一轮肯不肯照着说的参数调工具」，不是兜
 * 判据——判据一旦跑到就是确定的：板在盘上，节点、负责人、进展都是可
 * 逐条核对的事实。
 */
describe.skipIf(KEY === undefined)("真实模型自己往板上拆图、报进展", { retry: 2 }, () => {
  it("**模型拆的图落在真盘上，另一个角色在上面报了进展**", { timeout: 240_000 }, async () => {
    const project = mkdtempSync(join(tmpdir(), "prologue-board-project-"));
    const runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: root }),
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" } }],
    });
    const planner = runtime.characters.create({
      id: "planner",
      version: 1,
      name: "Planner",
      role: "breaks work into steps and hands them out",
    });
    runtime.characters.publish(planner.ref);
    const worker = runtime.characters.create({
      id: "worker",
      version: 1,
      name: "Worker",
      role: "does one step at a time",
    });
    runtime.characters.publish(worker.ref);

    const cred = await runtime.credentials.write({
      label: "minimax",
      secret: { plaintext: new TextEncoder().encode(KEY as string) },
    });
    const grant = await runtime.workspace.authorize({ path: project });

    /** 起一条 Run，说一句话，回工具结果那几行。 */
    const ask = async (text: string, characterRef: typeof planner.ref): Promise<readonly string[]> => {
      const { run } = await runtime.startAgentRun({
        // A8：协作工具仅向绑定节点的 Run 开放，仍由真实模型选择并执行。
        ...(await bound(runtime)),
        rootRef: grant.ref,
        start: { ...MINIMAX, credentialRef: cred.ref, messages: [{ role: "user", text }] },
        agent: { idempotencyKey: `board-live-${Math.random()}`, mode: "build", characterRef },
      });
      const results: string[] = [];
      const end = await new Promise<ModelEvent>((resolve) => {
        run.subscribe((event) => {
          if (event.type === "tool-result") {
            results.push(event.text);
          }
          if (event.type === "completed" || event.type === "failed" || event.type === "cancelled") {
            resolve(event);
          }
        });
      });
      expect(end.type).toBe("completed");
      return results;
    };

    try {
      const planned = await ask(
        "Use the board-plan tool right now with exactly these two nodes: " +
          'first {id: "read", title: "read the auth code", onFailure: "fail-dependents"}, ' +
          'second {id: "fix", title: "fix what read finds", dependsOn: ["read"], ' +
          'onFailure: "block-for-human", assignee: "worker@1"}. ' +
          'Use idempotencyKey "sprint-1". Do not reply with text before that tool call. ' +
          'After it returns, reply with just the word "planned".',
        planner.ref,
      );
      const board = boardIdIn(planned.join("\n"));

      /*
       * 盘上那张才是真相。**模型说了什么不算**——它可以回一句「已经
       * 排好了」而一个节点都没写。
       */
      const onDisk = runtime.boards.get(mintRef("task-board", board));
      expect(onDisk.nodes.map((one) => one.id)).toEqual(["read", "fix"]);
      expect(onDisk.nodes.find((one) => one.id === "fix")?.assignee?.id).toBe("worker@1");
      expect(onDisk.nodes.find((one) => one.id === "fix")?.dependsOn).toEqual(["read"]);

      /*
       * 换一个角色、换一条会话，手上只有那个 id。
       *
       * **这是「共享工作区」的全部意思**：板归执行层而不是某一次 Run，
       * 所以另一个角色读得到别人拆的图，也报得上自己干到哪。
       */
      const worked = await ask(
        `The task board is "${board}", currently at version ${String(onDisk.version)}. ` +
          "Use the board-read tool once to see it, then use the board-report tool once on node " +
          '"read" with note "found two callers of the old helper" and state "running". ' +
          'Then reply with just the word "reported".',
        worker.ref,
      );
      expect(worked.join("\n")).toContain("read [ready]");

      const after = runtime.boards.get(mintRef("task-board", board));
      const read = after.nodes.find((one) => one.id === "read");
      expect(read?.state).toBe("running");
      expect(read?.reports).toHaveLength(1);
      expect(read?.reports[0]?.note).toContain("two callers");
      // **谁报的由引擎填。** 模型点不到这个字段，所以它冒充不了别人。
      expect(read?.reports[0]?.by?.id).toBe("worker@1");
    } finally {
      await runtime.shutdown();
      rmSync(project, { recursive: true, force: true });
    }
  });
});

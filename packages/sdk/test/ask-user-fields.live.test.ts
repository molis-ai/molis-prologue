import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  createRuntime,
  validateQuestionnaireAnswer,
  type ModelEvent,
  type PendingQuestion,
  type Runtime,
} from "../src/index.js";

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
const TYPES = ["choice", "text", "number", "date", "datetime", "reference"] as const;

const QUESTIONS: readonly PendingQuestion[] = [
  { index: 0, id: "day", type: "date", prompt: "哪一天？", options: [], min: "2026-10-12" },
  { index: 1, id: "minutes", type: "number", prompt: "多久？", options: [], integer: true, min: 15, max: 120, default: 30 },
  { index: 2, id: "goal", type: "reference", prompt: "关联哪个 Goal？", options: [], refKinds: ["goal"] },
  { index: 3, id: "format", prompt: "方式？", options: [{ index: 0, label: "线上", description: "人少", recommended: true }, { index: 1, label: "线下" }] },
];

/**
 * 真实 Node Host、真实磁盘：带类型的问卷落盘，关掉 Runtime，换一个读回来，
 * 原题原样、照样答得动；答完再换一个，读到的是已结束的那一笔和它的值。
 */
describe("带类型的问卷在真实 Node Host 上跨重启", () => {
  let store: string;

  beforeEach(() => {
    store = mkdtempSync(join(tmpdir(), "prologue-ask-fields-"));
  });
  afterEach(() => {
    rmSync(store, { recursive: true, force: true });
  });

  async function boot(): Promise<Runtime> {
    return createRuntime({ app: APP, host: createNodeHost({ storageRoot: store }), config: { tool: { askUserQuestionTypes: [...TYPES] } } });
  }

  it("落盘、换 Runtime 读回、逐题校验、作答、再换 Runtime 读到结束的那一笔", async () => {
    const first = await boot();
    const opened = await first.effects.pendings.open(
      { kind: "questionnaire", why: "约复盘会", questions: QUESTIONS, ttlMs: 60 * 60 * 1000 },
      await first.readClock(),
    );
    await first.shutdown();

    const second = await boot();
    await second.restorePendings();
    const back = second.effects.pendings.get(opened.ref);
    expect(back?.state).toBe("open");
    expect(back?.questions).toEqual(opened.questions);
    const wrong = [
      { question: 0, value: "2026-10-01" },
      { question: 1, value: 200 },
      { question: 2, value: [] },
      { question: 3, indexes: [] },
    ];
    expect(validateQuestionnaireAnswer(back!.questions, wrong).map((one) => [one.id, one.reason])).toEqual([
      ["day", "too-early"],
      ["minutes", "too-large"],
      ["goal", "required"],
      ["format", "required"],
    ]);
    await expect(second.effects.pendings.answer(opened.ref, { kind: "questionnaire", answers: wrong }, await second.readClock()))
      .rejects.toMatchObject({ code: "PENDING_KIND_MISMATCH" });
    const outcome = await second.effects.pendings.answer(opened.ref, {
      kind: "questionnaire",
      answers: [
        { question: 0, value: "2026-10-13" },
        { question: 1, value: 45 },
        { question: 2, value: [{ kind: "goal", id: "g-42", label: "十月发布" }] },
        { question: 3, indexes: [0] },
      ],
    }, await second.readClock());
    expect(outcome.picked?.map((one) => one.value ?? one.labels)).toEqual(["2026-10-13", 45, [{ kind: "goal", id: "g-42", label: "十月发布" }], ["线上"]]);
    await second.shutdown();

    const third = await boot();
    const settled = await third.effects.pendings.read(opened.ref);
    expect(settled?.state).toBe("settled");
    expect(settled?.questions[3]?.options[0]?.recommended).toBe(true);
    expect((await third.restorePendings()).map((one) => one.ref.id)).not.toContain(opened.ref.id);
    await third.shutdown();
  });
});

type Awaiting = Extract<ModelEvent, { type: "awaiting-input" }>;

/**
 * 真实模型拿到带类型的 ask-user 参数，自己写出日期题与对象题；人在 App 里填，
 * 答案作为工具结果回到同一个 Run。`retry: 2` 兜的是模型肯不肯在第一轮就问，不是兜判据。
 */
describe.skipIf(KEY === undefined)("真实模型用带类型的 ask-user", { retry: 2 }, () => {
  let store: string;
  let project: string;
  let runtime: Runtime;

  beforeEach(async () => {
    store = mkdtempSync(join(tmpdir(), "prologue-ask-fields-model-"));
    project = mkdtempSync(join(tmpdir(), "prologue-ask-fields-project-"));
    runtime = await createRuntime({
      app: APP,
      host: createNodeHost({ storageRoot: store }),
      network: { model: true },
      preset: "local-agent",
      posture: { sandbox: "workspace-write" },
      rules: [{ source: "user", effect: "allow", match: { what: "tool" as const } }],
      config: { tool: { askUserQuestionTypes: [...TYPES] } },
    });
  });
  afterEach(async () => {
    await runtime.shutdown();
    rmSync(store, { recursive: true, force: true });
    rmSync(project, { recursive: true, force: true });
  });

  it("模型问日期与 Goal，人答完，同一个 Run 带着值继续", async () => {
    const cred = await runtime.credentials.write({ label: "minimax", secret: { plaintext: new TextEncoder().encode(KEY ?? "") } });
    const grant = await runtime.workspace.authorize({ path: project });
    const session = await runtime.sessions.create();
    const seen: ModelEvent[] = [];
    const { run } = await runtime.startAgentRun({
      session,
      rootRef: grant.ref,
      start: {
        protocol: "anthropic-compatible",
        endpoint: "https://api.minimaxi.com/anthropic/v1/messages",
        model: "MiniMax-M3",
        credentialRef: cred.ref,
        messages: [{
          role: "user",
          text: "帮我约一个复盘会。你还不知道日期，也不知道关联哪个 Goal。用 ask-user 一次问完：日期用 date 题，Goal 用 reference 题（refKinds 写 goal）。拿到答案后用一句话复述日期和 Goal 的名字。",
        }],
      },
      agent: { idempotencyKey: `live-fields-${Date.now()}`, mode: "build", toolNames: ["ask-user"] },
    });
    const awaiting = new Promise<Awaiting>((resolve) => {
      run.subscribe((event) => {
        seen.push(event);
        if (event.type === "awaiting-input") {
          resolve(event);
        }
      });
    });
    const event = await awaiting;
    const pending = runtime.effects.pendings.get(event.pendingRef)!;
    const date = pending.questions.find((one) => one.type === "date");
    const goal = pending.questions.find((one) => one.type === "reference");
    expect(date).toBeDefined();
    expect(goal?.refKinds).toContain("goal");
    const answers = pending.questions.map((one) => {
      if (one.type === "date") return { question: one.index, value: "2026-10-16" };
      if (one.type === "reference") return { question: one.index, value: [{ kind: "goal", id: "g-7", label: "十月发布复盘" }] };
      if (one.type === "number") return { question: one.index, value: typeof one.min === "number" ? one.min : 30 };
      if (one.type === "text") return { question: one.index, value: "无" };
      if (one.type === "datetime") return { question: one.index, value: "2026-10-16T10:00:00+08:00" };
      return { question: one.index, indexes: [0] };
    });
    expect(validateQuestionnaireAnswer(pending.questions, answers)).toEqual([]);
    await runtime.effects.pendings.answer(event.pendingRef, { kind: "questionnaire", answers }, await runtime.readClock());
    await new Promise<void>((resolve, reject) => {
      const timer = setInterval(() => {
        if (seen.some((one) => one.type === "completed" || one.type === "failed")) {
          clearInterval(timer);
          resolve();
        }
      }, 50);
      setTimeout(() => { clearInterval(timer); reject(new Error("run did not finish")); }, 90_000);
    });
    expect(seen.some((one) => one.type === "completed")).toBe(true);
    const said = seen.filter((one) => one.type === "text-delta").map((one) => ("text" in one ? one.text : "")).join("");
    expect(said).toContain("十月发布复盘");
  }, 120_000);
});

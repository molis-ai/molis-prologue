import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNodeHost } from "../src/node.js";
import {
  createRuntime,
  validateQuestionnaireAnswer,
  type PendingQuestion,
  type Runtime,
} from "../src/index.js";

const APP = { appId: "prologue.harness", appVersion: "0.1.0" };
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

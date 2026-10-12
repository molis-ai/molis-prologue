/**
 * **开始一次 Agent 运行时，会话排队里的输入带不带。**
 *
 * 获准消费只有一种来源：App 开跑时明说（`queued`），或 App 把这条会话设成了 `auto`。历史里看得见、
 * 上一跑读到过、子任务完成了，都不算——子任务唤醒的续跑由写回那一侧明说 `leave`。见
 * [会话级持久排队合同](../../../../../docs/slices/input-queue.md)。
 */

import { createPrologueError } from "../../kernel/core/index.js";
import type { QueuedInput, Session } from "../../session/core/index.js";

/** App 在开跑时说的：全带、不带，或点名带哪几条。 */
export type AgentRunQueued = "carry" | "leave" | readonly string[];

/** 同步校验并复制。在第一次 `await` 之前调：调用方事后改数组，改不了这一跑带哪几条。 */
export function freezeQueuedChoice(queued: unknown): AgentRunQueued | undefined {
  if (queued === undefined || queued === "carry" || queued === "leave") return queued;
  if (!Array.isArray(queued) || queued.length < 1 || queued.some((one) => typeof one !== "string" || one.length < 1)
    || new Set(queued).size !== queued.length) {
    throw createPrologueError(
      "AGENT_START_INVALID",
      'queued is "carry", "leave", or a non-empty list of distinct queued input ids.',
    );
  }
  return Object.freeze([...queued as readonly string[]]);
}

/**
 * 读这条会话的排队：要带的那几条（点名的必须都还排着，否则这一次起不来、零出网），以及给控制面起头的键表。
 * 真正「带走」在 Session 开跑那一笔里再核一次。
 */
export async function resolveQueuedInputs(
  session: Session,
  queued: AgentRunQueued | undefined,
): Promise<{
  readonly carried: readonly QueuedInput[];
  readonly knownKeys: ReadonlyMap<string, { readonly inputId: string; readonly fingerprint: string }>;
}> {
  const view = await session.inputQueue();
  const choice = queued ?? (view.carry === "auto" ? "carry" : "leave");
  let carried: readonly QueuedInput[] = [];
  if (choice === "carry") {
    carried = view.queued;
  } else if (choice !== "leave") {
    carried = choice.map((id) => {
      const held = view.queued.find((one) => one.inputId === id);
      if (held === undefined) {
        throw createPrologueError("AGENT_START_INVALID", `"${id}" is not queued in this session; nothing was started.`);
      }
      return held;
    });
  }
  return { carried, knownKeys: await session.knownInputKeys() };
}

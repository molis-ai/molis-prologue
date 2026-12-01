/**
 * **谁能读、改哪张板：App 给规则**（[任务板重构](../../../../../docs/slices/taskboard-refactor.md) T4）。
 *
 * SDK 不认识「项目」「对话」「账号」：哪些板同属一处、能不能互相交办，只有 App 说得清。所以这里只有一个问 App 的口，
 * 不内置任何判断；不给规则就是这台 Runtime 的每一张板都可读可写（同一作用域默认有权）。
 *
 * 问它的只有模型那一侧：板工具读板、改板、接步骤、派子任务、交接，`board-wait` 等别的板上的一步，以及会话之间
 * 寄信够不够得着。App 自己调 `runtime.boards`（含删板）是受信的调用方，不问它。
 *
 * 规则只收窄，换不掉板自己的规矩：只有负责人报进展、代次、报告人由 Runtime 填。
 */

import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";

/** 问规则的是谁：模型这一跑所在的会话，和它绑的角色（有的话）。 */
export interface BoardAccessor {
  readonly session: ExactRef<"session">;
  readonly character?: ExactRef<"character">;
}

/**
 * App 的板规则：`who` 能不能 `read` / `write` 板 `board`（板 id）。同步回答——它在改图那一个同步段里问，问完紧接着写。
 * 抛错按不许算。
 */
export type BoardAccess = (who: BoardAccessor, board: string, action: "read" | "write") => boolean;

/** 规则许不许。没给规则：许。规则抛错：不许。 */
export function boardAllows(access: BoardAccess | undefined, who: BoardAccessor, board: string, action: "read" | "write"): boolean {
  if (access === undefined) return true;
  try {
    return access(who, board, action) === true;
  } catch {
    return false;
  }
}

/** 不许就 `TASKBOARD_ACCESS_DENIED`，什么都没动。 */
export function assertBoardAccess(access: BoardAccess | undefined, who: BoardAccessor, board: string, action: "read" | "write"): void {
  if (boardAllows(access, who, board, action)) return;
  throw createPrologueError(
    "TASKBOARD_ACCESS_DENIED",
    `This session may not ${action === "read" ? "read" : "change"} task board ${board}; the app's board rule refuses it. Nothing changed.`,
  );
}

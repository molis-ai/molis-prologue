/**
 * 装配相、句柄和各成员文件共用的小东西：Runtime 是否 ready 的检查，以及两份公开的工具名常量。
 */

import type { RuntimeState } from "./runtime.js";
import { createPrologueError } from "../../kernel/core/index.js";

/**
 * The system tools an App-tools run (`workspace: "app"`) may name: none of them reads or writes a workspace.
 * A bound top-level run may also wait on an App's read-only external checker through the existing continuation.
 */
export const APP_MODE_SYSTEM_TOOLS = ["ask-user", "update-todo", "find-tools", "context-remaining", "acknowledge-inputs", "board-wait",
  // Handing bounded sub-tasks to children reaches no directory of its own: the child is another App-tools round, and the
  // tools it may use are still only this Session's pack tools and this same list. That is what makes an App-tools Agent
  // (an assistant with business tools) able to work in the background without ever gaining a file or command tool.
  "dispatch-subagent", "await-subagents", "steer-subagent",
  // A dispatched child holds a task-board step: reading it and reporting on it need no directory either. Without a bound
  // board the two answer TASKBOARD_NOT_BOUND, exactly like everywhere else.
  "board-read", "board-report"] as const;

/**
 * Interface control in an App-tools run: only while an interface is attached that this Session may use (its own, or
 * one attached for everyone). Looking and acting still go through the same rules, approvals and receipts; a run with
 * nothing attached is refused these names at start, like any other tool it cannot use.
 */
export const APP_MODE_SURFACE_TOOLS = ["surface-list", "surface-observe", "surface-act"] as const;

export interface ReadinessCells {
  readonly state: RuntimeState;
  readonly stopping?: boolean;
  readonly shutdownPromise?: Promise<unknown> | undefined;
}

export function isRuntimeReady(cells: ReadinessCells): boolean {
  return cells.state === "ready" && cells.stopping !== true && cells.shutdownPromise === undefined;
}

export function assertReady(cells: ReadinessCells): void {
  if (!isRuntimeReady(cells)) {
    throw createPrologueError("RUNTIME_NOT_READY", "Runtime is not ready.");
  }
}

/**
 * 装配相、句柄和各成员文件共用的小东西：Runtime 是否 ready 的检查。
 */

import type { RuntimeState } from "./runtime.js";
import { createPrologueError } from "../../kernel/core/index.js";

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

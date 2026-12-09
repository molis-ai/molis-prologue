import { pathSegments } from "../../effect-policy/core/index.js";
import type { ToolRegistration } from "./catalog.js";
import type { SystemToolAvailability } from "./system.js";

/*
 * 闭集工具和副作用链怎么对上：谁的一笔由主人送进链、主体从参数里怎么认，换了执行器时门落回哪儿，哪些只读不是同参同果。
 */

/** 写哪条路径：从参数里的相对路径认出来。 */
export const pathSubject: NonNullable<ToolRegistration["subjectOf"]> = (args) =>
  typeof args.path === "string" ? { what: "path", segments: pathSegments(args.path) } : undefined;

/** 跑哪条命令：可执行文件加 argv，和工作区送进链的同一个形状。 */
export const commandSubject: NonNullable<ToolRegistration["subjectOf"]> = (args) =>
  typeof args.executable === "string"
    ? { what: "command", executable: args.executable, argv: Array.isArray(args.argv) ? args.argv.filter((one): one is string => typeof one === "string") : [] }
    : undefined;

/** 主体只有主人到动手那一刻才认得出（哪台界面、哪个交互进程）：地板按工具名判，这一笔仍由主人送进链。 */
export const namedByOwner: NonNullable<ToolRegistration["subjectOf"]> = () => undefined;

/**
 * 归只读、却每次都是新的一件事的那几样（提问、派活、写板、抓取、改待办……）：不标 `idempotent`，不同时飞（流里不提前开跑），
 * 也不算「再调一次就拿得回」。其余只读标 `idempotent: true`。
 */
export const ONE_SHOT_READS: ReadonlySet<string> = new Set([
  "ask-user", "dispatch-subagent", "steer-subagent", "invoke-skill", "run-script", "hand-off", "session-create", "session-fork",
  "leave-plan", "board-open", "board-plan", "board-revise", "board-report", "board-wait", "web-search", "fetch-page", "transcribe",
  "command-stop", "await-commands", "find-tools", "surface-observe",
  // 改这一跑自己的状态（待办清单、睡一会儿）：同一轮两次不能并排飞，也不是「再调一次就拿得回」。
  "update-todo", "sleep",
]);

/**
 * 这一跑的工具不由内置执行器去做时，闭集里那几样**不交给主人**：去掉 `subjectOf`，门留在经纪人这一层按工具名过。
 *
 * 换执行器换的是「怎么执行」，不是「要不要过门」——副作用去哪儿只有那个执行器知道，本块不能指望它把门递给主人。
 */
export function gatedByBroker(tools: readonly SystemToolAvailability[]): readonly SystemToolAvailability[] {
  return Object.freeze(tools.map((one) => {
    if (one.registration.subjectOf === undefined) return one;
    const { subjectOf: _owned, ...registration } = one.registration;
    return Object.freeze({ ...one, registration: Object.freeze(registration) });
  }));
}

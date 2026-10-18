/**
 * 工作区经资源引用公开的几份 JSON，各自的 `kind`。
 *
 * App 读审查资源和回执时按它分辨是哪一种。从这里取同一份，不在 App 里再写一遍字面量：种类换了名字，
 * 两边一起变。
 */

/** 一条待审命令（`CommandReview`）。 */
export const WORKSPACE_COMMAND_KIND = "workspace-command";

/** 一条跑完的命令留下的回执（`WorkspaceCommandRecord`）：`run-command` 的，也有写后检查的。 */
export const WORKSPACE_COMMAND_RECEIPT_KIND = "workspace-command-receipt";

/** 一次待审回退（`RewindReview`）。 */
export const WORKSPACE_REWIND_KIND = "workspace-rewind";

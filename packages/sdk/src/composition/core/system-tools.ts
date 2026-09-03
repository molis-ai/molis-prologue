import { createPrologueError, type ClockReading, type ExactRef } from "../../kernel/core/index.js";
import type { ToolRunner } from "../../tool/core/index.js";
import type { Workspace, WorkspaceMutator } from "../../workspace/core/index.js";
import type { PendingLedger } from "../../effect-policy/core/index.js";
import type { IgnoreRules } from "../../context/core/index.js";

/**
 * 系统工具闭集的**默认执行器**。
 *
 * 这是装配，不是内核：它把闭集里的名字接到这台 Runtime 真有的能力上。
 * **它是插件缝** —— App 可以整个换掉（`createAgentRunner({ tools })`），
 * 换成自己的工具集。换不掉的是它下游那条副作用链：无论谁来执行，
 * 会改外界的动作都由 `ToolInvoker` 送进同一条门。
 */
export function createSystemToolRunner(input: {
  readonly workspace: Workspace;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly mutator: WorkspaceMutator;
  readonly pendings: PendingLedger;
  /** 忽略规则。**默认搜索和列举打不中被忽略的路径**——规则不生效等于没做。 */
  readonly ignore: IgnoreRules;
  readonly now: () => Promise<ClockReading>;
}): ToolRunner {
  const reader = input.workspace.reader(input.rootRef);

  const text = (value: unknown, field: string): string => {
    if (typeof value !== "string" || value.length < 1) {
      throw createPrologueError("TOOL_ARGUMENTS_INVALID", `"${field}" is required.`);
    }
    return value;
  };

  return async ({ registration, args }): Promise<string> => {
    switch (registration.name) {
      case "list": {
        const listed = await reader.list({ path: typeof args.path === "string" ? args.path : "." });
        // 被忽略的默认看不见。它们在磁盘上还在，只是不进默认集合。
        const visible = listed.entries.filter((entry) => input.ignore.isVisible(entry.path));
        return visible.length < 1
          ? "(empty)"
          : visible.map((entry) => `${entry.kind}\t${entry.path}`).join("\n");
      }
      case "search": {
        const found = await reader.search({
          query: text(args.query, "query"),
          path: typeof args.path === "string" ? args.path : ".",
        });
        const visible = found.matches.filter((m) => input.ignore.isVisible(m.path));
        return visible.length < 1
          ? "(no matches)"
          : visible.map((m) => `${m.path}:${m.line}:${m.text}`).join("\n");
      }
      case "read": {
        const path = text(args.path, "path");
        // 读也受忽略约束：硬敏感路径即使被点名也读不到。
        const hidden = input.ignore.hiddenBecause(path);
        if (hidden !== undefined) {
          throw createPrologueError("ROOT_PATH_PROTECTED", `"${path}" is not in the default set: ${hidden}.`);
        }
        return (await reader.read({ path })).text;
      }

      case "write": {
        // 走工作区的补丁路径——**不绕过副作用链**，基础内容照样复核。
        const plan = await input.mutator.preparePatch({
          path: text(args.path, "path"),
          nextText: text(args.text, "text"),
        });
        const receipt = await input.mutator.applyPatch(plan, await input.now());
        return `wrote ${receipt.path} (${receipt.byteLength} bytes, checkpoint ${receipt.checkpointId})`;
      }
      case "edit": {
        const path = text(args.path, "path");
        const find = text(args.find, "find");
        const current = (await reader.read({ path })).text;
        if (!current.includes(find)) {
          throw createPrologueError("TOOL_ARGUMENTS_INVALID", "That exact text is not in the file.");
        }
        const plan = await input.mutator.preparePatch({
          path,
          nextText: current.replace(find, text(args.replace, "replace")),
        });
        const receipt = await input.mutator.applyPatch(plan, await input.now());
        return `edited ${receipt.path} (checkpoint ${receipt.checkpointId})`;
      }
      case "run-command": {
        const plan = input.mutator.prepareCommand({
          executable: text(args.executable, "executable"),
          argv: Array.isArray(args.argv) ? args.argv.map(String) : [],
        });
        const receipt = await input.mutator.runCommand(plan, await input.now());
        // 退出码是执行事实。**不在这里下「测试通过」的结论。**
        return [
          `exit ${receipt.timedOut ? "timed-out" : String(receipt.exitCode)}`,
          receipt.stdout && `stdout:\n${receipt.stdout}`,
          receipt.stderr && `stderr:\n${receipt.stderr}`,
        ]
          .filter(Boolean)
          .join("\n");
      }
      case "ask-user": {
        // 问人走同一个等待实体，不给 Agent 另开一条「问」的路。
        const pending = input.pendings.open(
          { kind: "text", why: text(args.why, "why"), ttlMs: 10 * 60 * 1000 },
          await input.now(),
        );
        return `waiting on ${pending.ref.id}: ${pending.why}`;
      }
      default:
        // 闭集里但这台 Runtime 没接的：明确不可用，不假装成功。
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          `The "${registration.name}" tool has no executor wired on this Runtime.`,
        );
    }
  };
}

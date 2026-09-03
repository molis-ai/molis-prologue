import { createPrologueError, type ClockReading, type ExactRef } from "../../kernel/core/index.js";
import type { ToolRunner } from "../../tool/core/index.js";
import type { Workspace, WorkspaceMutator } from "../../workspace/core/index.js";
import type { PendingLedger } from "../../effect-policy/core/index.js";
import type { SkillInvocationMode, SkillReceipt } from "../../skill/core/index.js";
import type { SubagentReport, SubagentRequest } from "../../orchestration/core/index.js";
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
  /**
   * 派一个子 Agent。**由装配根提供**——它才知道怎么开一条新 Session。
   * 不装就是这一项不可用，而不是从闭集里消失。
   */
  readonly dispatchSubagent?: (request: SubagentRequest) => Promise<SubagentReport>;
  /** 跑一个 Skill。同上，由装配根提供。 */
  readonly invokeSkill?: (input: {
    readonly skill: string;
    readonly parameters: Readonly<Record<string, unknown>>;
    readonly mode: SkillInvocationMode;
  }) => Promise<SkillReceipt>;
  /**
   * 编排入口。**每一个都只调用已有主人**——真正写 Session 的仍是 Session，
   * 真正写投递的仍是投递。这一层不另存一份状态。
   */
  readonly orchestration?: {
    listSessions(): Promise<readonly string[]>;
    createSession(): Promise<string>;
    forkSession(input: {
      readonly session: string;
      readonly inheritance: "none" | "all" | "anchored";
      readonly anchor?: string;
    }): Promise<string>;
    send(input: {
      readonly to: string;
      readonly kind: string;
      readonly body: string;
      readonly idempotencyKey: string;
    }): Promise<{ readonly id: string; readonly state: string }>;
    waitOn(envelope: string): Promise<{ readonly state: string }>;
    archiveSession(session: string): Promise<void>;
    inject(input: {
      readonly session: string;
      readonly text: string;
      readonly idempotencyKey: string;
    }): Promise<{ readonly id: string; readonly state: string }>;
  };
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
      case "dispatch-subagent": {
        if (input.dispatchSubagent === undefined) {
          throw createPrologueError(
            "TOOL_UNAVAILABLE",
            'The "dispatch-subagent" tool has no executor wired on this Runtime.',
          );
        }
        // **名单必须显式给。** 省略不等于继承父亲已经批准过的集合。
        if (!Array.isArray(args.tools)) {
          throw createPrologueError(
            "TOOL_ARGUMENTS_INVALID",
            'A subagent needs an explicit "tools" list; omitting it does not inherit this run\'s tools.',
          );
        }
        const report = await input.dispatchSubagent({
          idempotencyKey: text(args.idempotencyKey, "idempotencyKey"),
          instruction: text(args.instruction, "instruction"),
          tools: (args.tools as unknown[]).map((name) => String(name)),
        });
        // 回给模型的**只有摘要和引用**。子对话原文不灌进父亲消息。
        return [
          `subagent ${report.state}: ${report.summary}`,
          ...report.refs.map((ref) => `resource ${ref.id}`),
        ].join("\n");
      }

      case "invoke-skill": {
        if (input.invokeSkill === undefined) {
          throw createPrologueError(
            "TOOL_UNAVAILABLE",
            'The "invoke-skill" tool has no executor wired on this Runtime.',
          );
        }
        const receipt = await input.invokeSkill({
          skill: text(args.skill, "skill"),
          parameters: (args.parameters as Readonly<Record<string, unknown>>) ?? {},
          mode: args.mode === "fork" ? "fork" : "inline",
        });
        return [
          `skill ${receipt.skillRef.id} (${receipt.mode}): ${receipt.summary}`,
          ...receipt.refs.map((ref) => `resource ${ref.id}`),
        ].join("\n");
      }

      case "session-list":
      case "session-create":
      case "session-fork":
      case "session-send":
      case "session-wait":
      case "session-archive":
      case "session-inject": {
        const orchestration = input.orchestration;
        if (orchestration === undefined) {
          throw createPrologueError(
            "TOOL_UNAVAILABLE",
            `The "${registration.name}" tool has no executor wired on this Runtime.`,
          );
        }
        switch (registration.name) {
          case "session-list": {
            // **读回来的是数据。** 只给引用，不给标题正文——
            // 一个从别的会话读到的标题不该以指令身份进模型。
            return (await orchestration.listSessions()).join("\n");
          }
          case "session-create": {
            return `session ${await orchestration.createSession()}`;
          }
          case "session-fork": {
            const inheritance = args.inheritance;
            if (inheritance !== "none" && inheritance !== "all" && inheritance !== "anchored") {
              throw createPrologueError(
                "TOOL_ARGUMENTS_INVALID",
                'A fork needs inheritance of "none", "all" or "anchored".',
              );
            }
            const id = await orchestration.forkSession({
              session: text(args.session, "session"),
              inheritance,
              ...(typeof args.anchor === "string" ? { anchor: args.anchor } : {}),
            });
            return `session ${id}`;
          }
          case "session-send": {
            const receipt = await orchestration.send({
              to: text(args.to, "to"),
              kind: text(args.kind, "kind"),
              body: text(args.body, "body"),
              idempotencyKey: text(args.idempotencyKey, "idempotencyKey"),
            });
            // **送达不是接受。** 回执如实说现在到哪一步。
            return `envelope ${receipt.id} is ${receipt.state}`;
          }
          case "session-wait": {
            const held = await orchestration.waitOn(text(args.envelope, "envelope"));
            // **游标仍在 Session。** 这里只是读一眼状态。
            return `envelope is ${held.state}`;
          }
          case "session-archive": {
            await orchestration.archiveSession(text(args.session, "session"));
            return "archived";
          }
          default: {
            const receipt = await orchestration.inject({
              session: text(args.session, "session"),
              text: text(args.text, "text"),
              idempotencyKey: text(args.idempotencyKey, "idempotencyKey"),
            });
            // 注入**走 Session 写入口**，不直写事件账本。
            return `injected as envelope ${receipt.id} (${receipt.state})`;
          }
        }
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

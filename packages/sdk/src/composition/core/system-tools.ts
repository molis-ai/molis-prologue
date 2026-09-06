import { createPrologueError, type ClockReading, type ExactRef } from "../../kernel/core/index.js";
import type { CodeRun, CodeScript, ToolRunner } from "../../tool/core/index.js";
import type { Workspace, WorkspaceMutator } from "../../workspace/core/index.js";
import type { PendingLedger } from "../../effect-policy/core/index.js";
import type { SkillInvocationMode, SkillReceipt } from "../../skill/core/index.js";
import { MCP_TOOL_PREFIX } from "../../mcp/core/index.js";
import type {
  SubagentHandle,
  SubagentReport,
  SubagentRequest,
} from "../../orchestration/core/index.js";
import type { IgnoreRules } from "../../context/core/index.js";
import { isCommandAllowed, type ModeLimits, type TodoList, type TodoState } from "../../agent/core/index.js";
import type { EvidenceLedger } from "../../observability/core/index.js";

/**
 * 系统工具闭集的**默认执行器**。
 *
 * 这是装配，不是内核：它把闭集里的名字接到这台 Runtime 真有的能力上。
 * **它是插件缝** —— App 可以整个换掉（`createAgentRunner({ tools })`），
 * 换成自己的工具集。换不掉的是它下游那条副作用链：无论谁来执行，
 * 会改外界的动作都由 `ToolInvoker` 送进同一条门。
 */
/**
 * 模型可见的会话编排面。**这是 `collaboration` 那一槽的窄口。**
 *
 * 每一个方法**只调用已有主人**：真正写 Session 的仍是 Session，真正
 * 写投递的仍是投递。换掉这一份就换掉了「多个执行单元怎么协作」，
 * 而不用碰 Session 本身。
 */
export interface SessionControlSurface {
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

export function createSystemToolRunner(input: {
  readonly workspace: Workspace;
  readonly rootRef: ExactRef<"authorized-root">;
  readonly mutator: WorkspaceMutator;
  readonly pendings: PendingLedger;
  /** 忽略规则。**默认搜索和列举打不中被忽略的路径**——规则不生效等于没做。 */
  readonly ignore: IgnoreRules;
  readonly now: () => Promise<ClockReading>;
  /**
   * 这一轮的模式限制。
   *
   * 不给就是「模式这一层不额外限制」——`createSystemToolRunner` 在一次
   * Run 之外也造得出来，那时根本没有模式可言。
   */
  readonly limits?: ModeLimits;
  /**
   * 这一跑的待办清单。**只在一次 Run 里有**——它不跨 Run，也不进
   * 任何登记表。不给就是这一项不可用，而不是从闭集里消失。
   */
  readonly todo?: TodoList;
  /**
   * 完成证据账。**每一笔真实回执都记一条**——收口时对着它核，而不是
   * 按模型说的话标完成。
   *
   * 不给就是不记：`createSystemToolRunner` 在一次 Run 之外也造得出来，
   * 那时没有「这一次声称做了什么」可核。
   */
  readonly evidence?: EvidenceLedger;
  /**
   * 派一个子 Agent。**由装配根提供**——它才知道怎么开一条新 Session。
   * 不装就是这一项不可用，而不是从闭集里消失。
   */
  /**
   * 派一个子 Agent。
   *
   * 回的是把手加一份**可能还没有**的结果：丢到后台时结果是 `undefined`
   * ——那时它才刚开始跑，编一个结果出来父亲会照着它往下干。
   */
  readonly dispatchSubagent?: (
    request: SubagentRequest & {
      readonly background?: boolean;
      readonly maxToolCalls?: number;
      readonly maxTurns?: number;
    },
  ) => Promise<{
    readonly handle: SubagentHandle;
    readonly report: SubagentReport | undefined;
  }>;
  /**
   * 把一次 `tools/call` 真的经传输发出去。
   *
   * 没接就是这台 Runtime 上没有那条连接——**明确不可用**，不假装成功。
   */
  readonly callMcpTool?: (input: {
    readonly connection: string;
    readonly tool: string;
    readonly args: Readonly<Record<string, unknown>>;
  }) => Promise<string>;
  /** 等已经派出去的那几个，或者跟其中一个说话。 */
  readonly subagents?: {
    wait(input: {
      readonly refs?: readonly string[];
      readonly mode: "any" | "all";
      readonly timeoutMs: number;
    }): Promise<{
      readonly settled: readonly {
        readonly handle: SubagentHandle;
        readonly report: SubagentReport;
      }[];
      readonly pending: readonly SubagentHandle[];
      readonly timedOut: boolean;
    }>;
    steer(ref: string, text: string, when: "now" | "next"): void;
  };
  /** 跑一个 Skill。同上，由装配根提供。 */
  readonly invokeSkill?: (input: {
    readonly skill: string;
    readonly parameters: Readonly<Record<string, unknown>>;
    readonly mode: SkillInvocationMode;
  }) => Promise<SkillReceipt>;
  /**
   * 换个角色接着跑。
   *
   * 由装配根接上：这一层不认识角色登记表，也够不着这一次的天花板
   * ——而接管**不扩权**这件事正是靠那两样判出来的。
   */
  readonly handOff?: (input: {
    readonly character: string;
    readonly drop: readonly string[];
    readonly why: string | undefined;
  }) => Promise<{ readonly to: string; readonly dropped: readonly string[] }>;
  /**
   * 跑一段编排脚本。
   *
   * 由装配根接上：这一层不认识解释器，也不认识那条工具调用链——
   * 脚本里每一次调用**逐个走同一道门**，那条门只有装配根手里有。
   */
  readonly runScript?: (input: {
    readonly script: CodeScript;
  }) => Promise<CodeRun>;
  /**
   * 编排入口。**每一个都只调用已有主人**——真正写 Session 的仍是 Session，
   * 真正写投递的仍是投递。这一层不另存一份状态。
   */
  readonly orchestration?: SessionControlSurface;
  /**
   * 抓一页公开网页。**只读、有界、不是通用 HTTP 后门。**
   *
   * 没接就是没有——`fetch-page` 报明确不可用，而不是静默返回空。
   */
  readonly fetchPage?: (
    url: string,
  ) => Promise<{ readonly text: string; readonly truncated: boolean }>;
  /**
   * 读一张图片，**经资源引用**交出去。
   *
   * 返回的是引用，不是字节：磁盘路径和整份 base64 都不该出现在模型
   * 看得到的地方——路径泄露本机布局，base64 会把一张图撑满上下文。
   */
  readonly readImage?: (path: string) => Promise<{
    readonly ref: string;
    readonly mediaType: string;
    readonly byteLength: number;
  }>;

}): ToolRunner {
  // 忽略规则跟着这一次的装配走——**读也要拦**，不只是列表过滤。
  const reader = input.workspace.reader(input.rootRef, input.ignore);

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
        // 记的是**真实回执**：收口时对着它核，而不是按模型说的话标完成。
        input.evidence?.noteChange(receipt);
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
        input.evidence?.noteChange(receipt);
        return `edited ${receipt.path} (checkpoint ${receipt.checkpointId})`;
      }
      case "run-command": {
        const executable = text(args.executable, "executable");
        const argv = Array.isArray(args.argv) ? args.argv.map(String) : [];
        /*
         * `debug` 只跑点名的那几条。
         *
         * 判在 `runCommand` **之前**——那一步才会 `effects.prepare`，
         * 拒在它后面会在账上留下一条从没打算做的动作。（`prepareCommand`
         * 本身零副作用，所以放它前面还是后面看不出差别，这里取前面
         * 只是少做一次白工。）
         */
        if (input.limits !== undefined && !isCommandAllowed(input.limits, [executable, ...argv].join(" "))) {
          throw createPrologueError(
            "AGENT_MODE_UNAVAILABLE",
            `The "${input.limits.mode}" mode only runs named diagnostics: ` +
              `${input.limits.diagnosticCommands?.join(", ")}.`,
          );
        }
        const plan = input.mutator.prepareCommand({ executable, argv });
        const receipt = await input.mutator.runCommand(plan, await input.now());
        // 退出码是执行事实。**不在这里下「测试通过」的结论。**
        input.evidence?.noteCheck({ executable, argv, receipt });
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
      case "read-image": {
        if (input.readImage === undefined) {
          throw createPrologueError(
            "TOOL_UNAVAILABLE",
            'The "read-image" tool has no executor wired on this Runtime.',
          );
        }
        const image = await input.readImage(text(args.path, "path"));
        /*
         * **只回引用和形状**。
         *
         * 不回路径：那是本机布局，模型不该知道。不回 base64：一张图
         * 能把整个上下文撑满，而下一轮真正要用它的时候按引用取就够了。
         */
        return `image ${image.ref} (${image.mediaType}, ${image.byteLength} bytes)`;
      }
      case "fetch-page": {
        if (input.fetchPage === undefined) {
          throw createPrologueError(
            "TOOL_UNAVAILABLE",
            'The "fetch-page" tool has no executor wired on this Runtime.',
          );
        }
        const url = text(args.url, "url");
        /*
         * **只认 https。** 明文 http 在传输里就能被改，而抓回来的正文
         * 是要进模型的——改得动它就等于能往模型嘴里塞话。
         *
         * 地址闸（私网、回环、元数据地址、重定向换来源）在出网那一侧，
         * 这里不重复一遍：判据只有一处。
         */
        if (!url.startsWith("https://")) {
          throw createPrologueError(
            "TOOL_ARGUMENTS_INVALID",
            "fetch-page only takes an https URL; plaintext http can be rewritten in transit.",
          );
        }
        const page = await input.fetchPage(url);
        /*
         * 截过就**明说**。
         *
         * 不说的话模型会把半页当整页读——它看不出后面还有内容，于是
         * 按一个不完整的前提往下推。
         */
        return page.truncated
          ? `${page.text}\n[truncated: the page was longer than this run's observation cap]`
          : page.text;
      }
      case "update-todo": {
        if (input.todo === undefined) {
          throw createPrologueError(
            "TOOL_UNAVAILABLE",
            'The "update-todo" tool has no list wired on this Runtime; it only exists inside a run.',
          );
        }
        // 两种用法分得开：整批换掉，或者改一条的状态。**不混**——
        // 一次调用同时干两件事，回执上说不清到底发生了什么。
        if (Array.isArray(args["items"])) {
          const entries = (args["items"] as readonly Record<string, unknown>[]).map((one) => ({
            text: text(one["text"], "text"),
            ...(typeof one["nodeRef"] === "string" ? { nodeRef: one["nodeRef"] } : {}),
          }));
          input.todo.replace(entries);
          return `todo: ${entries.length} item(s) recorded`;
        }
        input.todo.setState(text(args["id"], "id"), text(args["state"], "state") as TodoState);
        const one = input.todo.items.find((item) => item.id === args["id"]);
        return `todo: "${one?.text ?? ""}" is now ${one?.state ?? "unknown"}`;
      }
      case "leave-plan": {
        // 没有出口的模式不给出口。ask 只读且**没有出口**——这正是它和
        // plan 的区别，中途冒出一个能转成可写的口子就没区别了。
        if (input.limits !== undefined && !input.limits.mayLeavePlan) {
          throw createPrologueError(
            "AGENT_MODE_UNAVAILABLE",
            `The "${input.limits.mode}" mode has no exit to build; only "plan" does.`,
          );
        }
        /*
         * 离开计划**要专门点一次头**，而且点头**不等于批准后续任何写入**。
         *
         * 它落成一笔确认等待——和别的问人走同一个实体，不另开一条
         * 「离开计划」的路。人点头之后每一笔写入仍要单独过门；把这一
         * 次点头当成对所有后续写入的批准，是这一册明确不学的那条。
         */
        const pending = input.pendings.open(
          {
            kind: "confirmation",
            why:
              "Leave plan mode? Leaving plan is not approval for any specific write — " +
              "each write still goes through the gate on its own.",
            ttlMs: 10 * 60 * 1000,
          },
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
        const dispatched = await input.dispatchSubagent({
          idempotencyKey: text(args.idempotencyKey, "idempotencyKey"),
          instruction: text(args.instruction, "instruction"),
          tools: (args.tools as unknown[]).map((name) => String(name)),
          background: args.background === true,
          ...(typeof args.maxToolCalls === "number" ? { maxToolCalls: args.maxToolCalls } : {}),
          ...(typeof args.maxTurns === "number" ? { maxTurns: args.maxTurns } : {}),
        });
        if (dispatched.report === undefined) {
          /*
           * 丢到后台了。**回的是把手，不是结果**——把一个还没发生的
           * 结果说成「已完成」，父亲会照着它往下干。
           */
          return `subagent ${dispatched.handle.ref.id} is running; await-subagents will collect it`;
        }
        // 回给模型的**只有摘要和引用**。子对话原文不灌进父亲消息。
        return [
          `subagent ${dispatched.report.state}: ${dispatched.report.summary}`,
          ...dispatched.report.refs.map((ref) => `resource ${ref.id}`),
        ].join("\n");
      }

      case "await-subagents": {
        if (input.subagents === undefined) {
          throw createPrologueError(
            "TOOL_UNAVAILABLE",
            'The "await-subagents" tool has no executor wired on this Runtime.',
          );
        }
        const outcome = await input.subagents.wait({
          ...(Array.isArray(args.refs)
            ? { refs: (args.refs as unknown[]).map((one) => String(one)) }
            : {}),
          mode: args.mode === "all" ? "all" : "any",
          timeoutMs: typeof args.timeoutMs === "number" ? args.timeoutMs : 0,
        });
        /*
         * **超时不是失败。** 说清谁回来了、谁还在跑就行——把它变成
         * 一次错误的话，模型会以为那几个孩子出事了，而它们只是还没
         * 干完。
         */
        return [
          ...outcome.settled.map(
            (one) => `subagent ${one.handle.ref.id} ${one.report.state}: ${one.report.summary}`,
          ),
          ...outcome.pending.map((one) => `subagent ${one.ref.id} is still running`),
          outcome.timedOut ? "the wait timed out; the ones above are still running" : "",
        ]
          .filter((line) => line.length > 0)
          .join("\n");
      }

      case "steer-subagent": {
        if (input.subagents === undefined) {
          throw createPrologueError(
            "TOOL_UNAVAILABLE",
            'The "steer-subagent" tool has no executor wired on this Runtime.',
          );
        }
        input.subagents.steer(
          text(args.ref, "ref"),
          text(args.text, "text"),
          args.when === "now" ? "now" : "next",
        );
        return args.when === "now"
          ? "that subagent's current turn was interrupted; it will pick this up next"
          : "that subagent will pick this up on its next turn";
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

      case "hand-off": {
        if (input.handOff === undefined) {
          throw createPrologueError(
            "TOOL_UNAVAILABLE",
            'The "hand-off" tool has no executor wired on this Runtime.',
          );
        }
        const done = await input.handOff({
          character: text(args.character, "character"),
          drop: Array.isArray(args.drop)
            ? args.drop.filter((one): one is string => typeof one === "string")
            : [],
          why: typeof args.why === "string" ? args.why : undefined,
        });
        /*
         * **说清交给了谁、丢了什么。**
         *
         * 模型下一轮要知道自己已经不是刚才那个角色了；只回一句「好」
         * 的话，它会接着按旧角色的假设干活。
         */
        return [
          `handed off to ${done.to}`,
          done.dropped.length > 0
            ? `history dropped: ${done.dropped.join(", ")}`
            : "the whole history came along",
        ].join("\n");
      }

      case "run-script": {
        if (input.runScript === undefined) {
          throw createPrologueError(
            "TOOL_UNAVAILABLE",
            'The "run-script" tool has no interpreter wired on this Runtime.',
          );
        }
        const script: CodeScript =
          args.result === undefined
            ? { steps: (args.steps ?? []) as CodeScript["steps"] }
            : {
                steps: (args.steps ?? []) as CodeScript["steps"],
                result: args.result as NonNullable<CodeScript["result"]>,
              };
        const done = await input.runScript({ script });
        /*
         * **每一次调用一条回执,按发生顺序。**
         *
         * 合并成一句总结的话，「第三次读失败了」就没地方说；而模型
         * 接下来会照着一个它以为跑完了的结果往下干。
         */
        const lines = done.calls.map(
          (one) => `${one.stepId} (${one.tool}): ${one.state === "failed" ? `failed — ` : ""}${one.text}`,
        );
        if (done.state === "succeeded") {
          return [...lines, `result: ${typeof done.result === "string" ? done.result : JSON.stringify(done.result ?? null)}`].join("\n");
        }
        // **跑到哪儿就说到哪儿。** 停下来那一刻之前的调用都真的发生过。
        return [
          ...lines,
          `${done.state} at ${done.stoppedAt ?? "?"}: ${done.why ?? ""}`,
          "(the calls above already happened and were not undone)",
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

      case "bounded-script":
        /*
         * **整个 SDK 都还没做这一项**，不是这台 Runtime 没接——两句话
         * 意思不同：一个该去装，一个装不了。
         *
         * 它的主人（`workspace/command`）把它标成 `应有`。做它要先定
         * 两件这一册没规定的事：允许哪些解释器、脚本正文落在哪儿又
         * 什么时候清掉。`sh -c <正文>` 能过命令那道门（它只拒 shell
         * 字符串**当可执行文件名**），但那就是任意 `eval`——正是这一
         * 项明确不做的东西。
         */
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'The "bounded-script" tool is not implemented in this SDK yet: a bounded script needs an ' +
            "interpreter allowlist and a place for the script body, and neither is specified. " +
            "Running it as a shell string would be arbitrary eval, which this tool explicitly is not.",
        );
      default: {
        /*
         * MCP 带进来的那些。
         *
         * 名字长这样：`mcp:<连接>/<工具>`——前缀就是这儿的用处，不必
         * 再维护一张「哪个工具来自哪个连接」的表。**它们和闭集里的
         * 工具走同一道门**：到这一步，`invoke` 那一侧已经核过名字、
         * 版本、形状，也已经过完副作用链，这里只负责真的发出去。
         */
        if (registration.name.startsWith(MCP_TOOL_PREFIX)) {
          if (input.callMcpTool === undefined) {
            throw createPrologueError(
              "TOOL_UNAVAILABLE",
              `The "${registration.name}" tool needs an MCP connection this Runtime does not have.`,
            );
          }
          const rest = registration.name.slice(MCP_TOOL_PREFIX.length);
          const at = rest.indexOf("/");
          if (at < 0) {
            throw createPrologueError(
              "TOOL_ARGUMENTS_INVALID",
              `"${registration.name}" is not a well-formed MCP tool name.`,
            );
          }
          return input.callMcpTool({
            connection: rest.slice(0, at),
            tool: rest.slice(at + 1),
            args,
          });
        }
        // 闭集里但这台 Runtime 没接的：明确不可用，不假装成功。
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          `The "${registration.name}" tool has no executor wired on this Runtime.`,
        );
      }
    }
  };
}

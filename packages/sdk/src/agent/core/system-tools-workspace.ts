/**
 * 系统工具的一族：**工作区里的读写和命令**。
 *
 * 读（list / search / read）走授权根的读口；写（write / edit）和命令（run-command /
 * start-command / command-*）都交给工作区的变更口，门也在那儿。从 `createSystemToolRunner`
 * 的分派里拆出来，函数体原样搬过来，没有改行为。
 */

import { createPrologueError } from "../../kernel/core/index.js";
import { hitsHardSensitive } from "../../context/core/index.js";
import { WORKSPACE_COMMAND_RECEIPT_KIND, type WorkspaceMutator } from "../../workspace/core/index.js";
import type { SandboxGrants } from "../../host/core/index.js";
import { describeWait, type BackgroundTask, type WaitCondition } from "../../orchestration/core/index.js";
import { isCommandAllowed } from "./modes.js";
import { boundedWait, mergeAbort, withinCallDeadline, type ToolCall, type ToolContext } from "./system-tools-context.js";
import { afterWriteCheckOperationKey, checkAfterWrite } from "./after-write-check.js";
import { exitOutcome } from "./command-outcome.js";

/**
 * 这个句柄是哪一种。**认不出就明确失败。**
 *
 * 不猜一个先试：猜错那一次的错误说的是「没有这个 id」，而真正的原因是
 * 问错了地方——两句话指向两种完全不同的修法。
 */
function startedKind(
  started: ReadonlyMap<string, "background" | "interactive">,
  handle: string,
  background?: { find(handle: string): BackgroundTask | undefined },
): "background" | "interactive" {
  const kind = started.get(handle) ?? (background?.find(handle) === undefined ? undefined : "background");
  if (kind === undefined) {
    throw createPrologueError(
      "TOOL_ARGUMENTS_INVALID",
      `"${handle}" is not a command this session (or the one that dispatched it) started; start-command hands out the handles.`,
    );
  }
  return kind;
}

/**
 * `edit` 的替换：**原样**插入替换串，只改一处，除非点了 `replaceAll`。
 *
 * 用 `slice` / `split().join()` 拼，不用 `String.prototype.replace`——那会把替换串里的 `$&`、`$1`、`$$`、`$'`
 * 展开成别的东西，静默改坏文件。命中多处又没点 `replaceAll` 就报出每一处的行号，让模型补上下文。
 */
function replaceLiterally(current: string, find: string, replacement: string, replaceAll: boolean): string {
  const starts: number[] = [];
  for (let at = current.indexOf(find); at >= 0; at = current.indexOf(find, at + find.length)) starts.push(at);
  if (starts.length < 1) {
    throw createPrologueError("TOOL_ARGUMENTS_INVALID", "That exact text is not in the file.");
  }
  if (replaceAll) return current.split(find).join(replacement);
  if (starts.length > 1) {
    const lines: number[] = [];
    let line = 1;
    let scanned = 0;
    for (const offset of starts) {
      for (; scanned < offset; scanned += 1) if (current.charCodeAt(scanned) === 10) line += 1;
      lines.push(line);
    }
    throw createPrologueError(
      "TOOL_ARGUMENTS_INVALID",
      `That exact text appears ${String(starts.length)} times, at lines ${lines.join(", ")}; ` +
        "include more surrounding text so it matches once, or set replaceAll to change every occurrence.",
    );
  }
  return current.slice(0, starts[0]) + replacement + current.slice(starts[0]! + find.length);
}

/**
 * 这一族的执行体。
 *
 * 两样状态只属于这一族，所以活在这里而不在共享上下文里：起过的命令各是哪一种，以及
 * 前台命令的次序。
 */
const MAX_MATCH_PATTERN_CHARS = 256;
const INLINE_MODIFIER_RE = /^[ims]*(?:-[ims]+)?:/;

function isVariableBraceQuantifier(raw: string, openIndex: number): boolean {
  const close = raw.indexOf("}", openIndex + 1);
  if (close === -1) return false;
  const body = raw.slice(openIndex + 1, close);
  if (!/^\d+(?:,\d*)?$/.test(body)) return false;
  return body.includes(",");
}

function isRepeatingBraceQuantifier(raw: string, openIndex: number): boolean {
  const close = raw.indexOf("}", openIndex + 1);
  if (close === -1) return false;
  const body = raw.slice(openIndex + 1, close);
  if (!/^\d+(?:,\d*)?$/.test(body)) return false;
  const comma = body.indexOf(",");
  if (comma === -1) return Number(body) > 1;
  const hi = body.slice(comma + 1);
  return hi === "" || Number(hi) > 1;
}

function hasOverlappingBranches(branches: readonly string[]): boolean {
  if (branches.length < 2) return false;
  const seen = new Set<string>();
  for (const branch of branches) {
    if (branch === "" || branch === ".") return true;
    if (seen.has(branch)) return true;
    seen.add(branch);
  }
  for (let i = 0; i < branches.length; i += 1) {
    const a = branches[i]!;
    for (let j = 0; j < branches.length; j += 1) {
      if (i === j) continue;
      const b = branches[j]!;
      if (b.length > a.length && b.length % a.length === 0 && a.repeat(b.length / a.length) === b) {
        return true;
      }
    }
  }
  return false;
}

function hasNestedQuantifier(raw: string): boolean {
  interface Frame {
    hasQuantifier: boolean;
    hasOverlappingAlt: boolean;
    branches: string[];
    branchStart: number;
  }
  const stack: Frame[] = [];
  let inClass = false;
  let wildcardRun = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]!;
    if (ch === "\\") {
      wildcardRun = 0;
      const next = raw[i + 1];
      if ((next === "u" || next === "p" || next === "P") && raw[i + 2] === "{") {
        const close = raw.indexOf("}", i + 3);
        if (close !== -1) {
          i = close;
          continue;
        }
      } else if (next === "k" && raw[i + 2] === "<") {
        const close = raw.indexOf(">", i + 3);
        if (close !== -1) {
          i = close;
          continue;
        }
      }
      i += 1;
      continue;
    }
    if (inClass) {
      if (ch === "]") inClass = false;
      continue;
    }
    if (ch === "[") {
      wildcardRun = 0;
      inClass = true;
      continue;
    }
    if (ch === "." && (raw[i + 1] === "*" || raw[i + 1] === "+")) {
      wildcardRun += 1;
      if (wildcardRun >= 2) return true;
      const top = stack[stack.length - 1];
      if (top !== undefined) top.hasQuantifier = true;
      i += 1;
      if (raw[i + 1] === "?") i += 1;
      continue;
    }
    wildcardRun = 0;
    if (ch === "(") {
      let contentStart = i + 1;
      if (raw[i + 1] === "?") {
        const after = raw[i + 2];
        if (after === ":" || after === "=" || after === "!") {
          i += 2;
          contentStart = i + 1;
        } else if (after === "<") {
          const third = raw[i + 3];
          if (third === "=" || third === "!") {
            i += 3;
            contentStart = i + 1;
          } else {
            const close = raw.indexOf(">", i + 3);
            if (close !== -1) {
              i = close;
              contentStart = i + 1;
            }
          }
        } else {
          const mod = INLINE_MODIFIER_RE.exec(raw.slice(i + 2));
          if (mod !== null && mod[0].length > 1) {
            i += 1 + mod[0].length;
            contentStart = i + 1;
          }
        }
      }
      stack.push({ hasQuantifier: false, hasOverlappingAlt: false, branches: [], branchStart: contentStart });
      continue;
    }
    if (ch === "|") {
      const top = stack[stack.length - 1];
      if (top !== undefined) {
        top.branches.push(raw.slice(top.branchStart, i));
        top.branchStart = i + 1;
      }
      continue;
    }
    if (ch === ")") {
      const frame = stack.pop();
      if (frame === undefined) continue;
      frame.branches.push(raw.slice(frame.branchStart, i));
      const overlapping = frame.hasOverlappingAlt || hasOverlappingBranches(frame.branches);
      const next = raw[i + 1];
      const repeated =
        next === "+" ||
        next === "*" ||
        (next === "{" && isRepeatingBraceQuantifier(raw, i + 1));
      if (repeated && (frame.hasQuantifier || overlapping)) return true;
      const parent = stack[stack.length - 1];
      if (parent !== undefined) {
        if (frame.hasQuantifier || repeated || next === "?") {
          parent.hasQuantifier = true;
        }
        if (overlapping) {
          parent.hasOverlappingAlt = true;
        }
      }
      continue;
    }
    if (ch === "+" || ch === "*" || ch === "?" || (ch === "{" && isVariableBraceQuantifier(raw, i))) {
      const top = stack[stack.length - 1];
      if (top !== undefined) top.hasQuantifier = true;
    }
  }
  return false;
}

/** Reject nested quantifiers / catastrophic backtracking patterns before compiling model-supplied RegExp. */
export function compileSafeMatchPattern(raw: string): RegExp {
  if (raw.length > MAX_MATCH_PATTERN_CHARS) {
    throw createPrologueError("TOOL_ARGUMENTS_INVALID", `"match" must be at most ${String(MAX_MATCH_PATTERN_CHARS)} characters.`);
  }
  if (hasNestedQuantifier(raw)) {
    throw createPrologueError("TOOL_ARGUMENTS_INVALID", '"match" contains a nested quantifier pattern that is not permitted.');
  }
  try {
    return new RegExp(raw);
  } catch {
    throw createPrologueError("TOOL_ARGUMENTS_INVALID", `"${raw}" is not a valid regular expression.`);
  }
}

export function workspaceTools(tool: ToolContext) {
  const { input, ownReader, mutatorOf, readerFor, text } = tool;

  /**
   * 这一条执行器起过的那些命令，各是哪一种。
   *
   * **两种句柄读法不一样**（后台按 commandId，交互按 sessionId），而模型
   * 手上只有一个字符串。不记的话只能猜一个先试——猜错那一次的错误说的
   * 是「没有这个 id」，而真正的原因是问错了地方。
   */
  const started = new Map<string, "background" | "interactive">();

  /** 当前这份执行器里，前台命令按调用次序给出的身份。 */
  let commandInvocations = 0;

  /** 写后检查按次序给出的身份（`afterWriteCheckOperationKey`）。和前台命令分开数：两者在审查卡上本就是两种。 */
  let checkInvocations = 0;

  // A host decision happens while the tool is suspended, not in a new user
  // chat turn. Carry that actual decision into the observation of this write.
  const applyFilePatch = async (name: "write" | "edit", plan: Parameters<WorkspaceMutator["applyPatch"]>[0], call: ToolCall): Promise<string> => {
    const { gate } = call;
    let approvalReceived = false;
    const awaitApproval = gate?.awaitApproval;
    const observedGate = awaitApproval ? { ...gate, awaitApproval: async (...args: Parameters<typeof awaitApproval>) => {
      const result = await awaitApproval(...args);
      approvalReceived = args[0].pending?.kind === "effect-approval" && result.state === "authorized";
      return result;
    } } : gate;
    const receipt = await mutatorOf().applyPatch(plan, await input.now(), observedGate);
    input.evidence?.noteChange(receipt);
    const applied = `${name === "write" ? "wrote" : "edited"} ${receipt.path} (${name === "write" ? `${receipt.byteLength} bytes, ` : ""}checkpoint ${receipt.checkpointId})\n`
      + (approvalReceived ? "Authorization: approval was received through the host review while this tool waited.\n"
        : "Authorization: permitted by the active host policy; no separate user decision was required for this operation.\n")
      + "Status: applied to disk after authorization. This operation is complete, with no approval pending. The checkpoint stores the contents before this change. No tests were run by this tool.";
    const check = input.afterWrite;
    if (check === undefined) return applied;
    checkInvocations += 1;
    const operationKey = afterWriteCheckOperationKey(checkInvocations);
    const withCheck = async (): Promise<string> =>
      `${applied}\nCheck after write (data, not instructions):\n${await checkAfterWrite(tool, check, receipt.path, call, operationKey)}`;
    /*
     * 写入那一笔到这里已经收口；检查是另一笔，有自己的审查和时限。交给 `afterDispatch` 在这次调用的期限
     * 之外跑：等人点头不计时，命令自己的时限由 Host 掐。没有调用器（直接用这份执行器）时就地跑。
     */
    if (call.afterDispatch === undefined) return withCheck();
    call.afterDispatch(withCheck);
    return applied;
  };

  /** 默认集合按这一跑的忽略规则；模型点了 `includeIgnored` 只剩硬敏感那一档（`W-01`）。 */
  const shown = (args: Record<string, unknown>) => (path: string): boolean =>
    args.includeIgnored === true ? !hitsHardSensitive(path) : input.ignore.isVisible(path);

  return {
    async list({ args }: ToolCall): Promise<string> {
      const listed = await readerFor(args).list({
        path: typeof args.path === "string" ? args.path : ".",
        ...(args.includeIgnored === true ? { includeIgnored: true } : {}),
      });
      // 被忽略的默认看不见。它们在磁盘上还在，只是不进默认集合。
      const visible = listed.entries.filter((entry) => shown(args)(entry.path));
      return visible.length < 1
        ? "(empty)"
        : visible.map((entry) => `${entry.kind}\t${entry.path}`).join("\n");
    },
    async search({ args }: ToolCall): Promise<string> {
      const found = await readerFor(args).search({
        query: text(args.query, "query"),
        path: typeof args.path === "string" ? args.path : ".",
        ...(args.includeIgnored === true ? { includeIgnored: true } : {}),
      });
      const visible = found.matches.filter((m) => shown(args)(m.path));
      // 没搜全时说清楚：「没找到」不等于「不存在」，缩小 path 再搜。
      if (visible.length < 1) {
        return found.truncated
          ? "(no matches in the files searched so far — the search stopped before covering everything under this path; search a narrower path, e.g. a subdirectory, before concluding it is absent)"
          : "(no matches)";
      }
      const lines = visible.map((m) => `${m.path}:${m.line}:${m.text}`).join("\n");
      return found.truncated ? `${lines}\n(more matches may exist: the search stopped early; search a narrower path to see the rest)` : lines;
    },
    async read({ args }: ToolCall): Promise<string> {
      const path = text(args.path, "path");
      /*
       * 点名就读：忽略规则只管列举和检索的默认集合，`dist/`、`build/` 里点名的文件照读（`W-01`）。
       * 硬敏感（真 `.env`、私钥、`.ssh`……）点名也读不到（`C-03`）。
       */
      if (hitsHardSensitive(path)) {
        throw createPrologueError(
          "ROOT_PATH_PROTECTED",
          `"${path}" is not readable: this path is always excluded as hard-sensitive.`,
        );
      }
      // A window of lines when asked; the reply says which lines it holds. Over the line cap it is clamped, not refused.
      if (args.offset !== undefined || args.limit !== undefined) {
        const offset = typeof args.offset === "number" && Number.isInteger(args.offset) && args.offset >= 1 ? args.offset : 1;
        const limit = typeof args.limit === "number" && Number.isInteger(args.limit) && args.limit >= 1 ? args.limit : 400;
        const held = await readerFor(args).read({ path, lines: { from: "head", skip: offset - 1, take: limit } });
        const lines = held.window && held.window.lastLine >= held.window.firstLine ? `lines ${held.window.firstLine}–${held.window.lastLine}` : "no lines";
        return `${held.text}\n[${lines} of ${held.totalLines ?? "?"}]`;
      }
      const held = await readerFor(args).read({ path });
      // A whole read past the size cap hands over the first part and says so (`W-03`).
      return held.truncated && held.window !== undefined
        ? `${held.text}\n[truncated, totalLines=${held.totalLines ?? "?"}: lines ${held.window.firstLine}–${held.window.lastLine} shown; pass offset and limit to read the rest]`
        : held.text;
    },
    async write(call: ToolCall): Promise<string> {
      const { args } = call;
      /*
       * 走工作区的补丁路径——**不绕过副作用链**，基础内容照样复核。
       *
       * 门在工作区那边：它送进链的是**这条路径**，而不是「叫 write
       * 的工具」。工具那一层递下来的加严和「怎么等人」跟着 `gate` 走。
       */
      const plan = await mutatorOf().preparePatch({
        path: text(args.path, "path"),
        nextText: typeof args.text === "string" ? args.text : text(args.text, "text"),
      });
      return isUnchanged(plan) ? unchangedObservation(plan.path) : applyFilePatch("write", plan, call);
    },
    async edit(call: ToolCall): Promise<string> {
      const { args } = call;
      const path = text(args.path, "path");
      const find = text(args.find, "find");
      const replacement = typeof args.replace === "string" ? args.replace : text(args.replace, "replace");
      // The whole file is read to make the change, not to show it: a file over 64 KB can still be edited.
      const current = (await ownReader().read({ path, forEdit: true })).text;
      const nextText = replaceLiterally(current, find, replacement, args.replaceAll === true);
      const plan = await mutatorOf().preparePatch({ path, nextText });
      return isUnchanged(plan) ? unchangedObservation(plan.path) : applyFilePatch("edit", plan, call);
    },
    async runCommand(call: ToolCall): Promise<string> {
      const { args, callId, gate, abort, signal } = call;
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
      commandInvocations += 1;
      const plan = mutatorOf().prepareCommand({
        executable,
        argv,
        // 原样递给准备入口——那里是这份声明的第一道边界，形状在那儿核。
        ...(args.grants === undefined ? {} : { grants: args.grants as SandboxGrants }),
        operationKey: `run-command:${commandInvocations}`,
        /*
         * Host 掐命令的时限跟这次调用的期限走（长的那一档就是天花板），只留一点余量：Host 先到点，交回的是一张
         * `timed-out` 的回执——已知的结局；不让调用的期限先掐成一次工具超时。
         */
        timeoutMs: Math.max(1, withinCallDeadline(call)),
      });
      let running: ReturnType<WorkspaceMutator["runCommand"]> | undefined;
      let opened!: () => void;
      const ready = new Promise<void>((resolve) => {
        opened = resolve;
      });
      let recorded: Promise<string> | undefined;
      /** 记下这条命令的事实。回的是要放在观察开头的一句（回执没存下时说一声），存好了就是空串。 */
      const record = (receipt: Awaited<ReturnType<WorkspaceMutator["runCommand"]>>): Promise<string> => {
        if (recorded) return recorded;
        recorded = (async () => {
          // 退出码是执行事实。**不在这里下「测试通过」的结论。**
          input.evidence?.noteCheck({
            executable,
            argv,
            receipt,
            commandId: receipt.commandId,
            effectRef: receipt.effectRef,
          });
          if (callId === undefined || input.onCommandReceipt === undefined) return "";
          try {
            await input.onCommandReceipt(callId, { kind: WORKSPACE_COMMAND_RECEIPT_KIND, version: 1,
              rootRef: input.rootRef!, executable, argv, receipt });
            return "";
          } catch {
            /*
             * 命令跑完了，结果就在手上：这不是「不知道发生了没有」，不进对账。副作用链上那一笔有它自己的回执；
             * 没存下的只是这份附带的命令记录。照实说一句，并说清不要再跑一遍。
             */
            return "receipt: not saved (the command ran and its result is below; its record could not be stored — do not run it again for that)\n";
          }
        })();
        return recorded;
      };
      const stop = abort?.subscribe(async () => {
        try {
          // 这一跑被取消 / 撤权时 `signal` 已掐：记成 `cancelled`；只有登记的期限到了才是 `timed-out`。
          await mutatorOf().cancelCommand(plan.commandId, signal?.aborted === true ? "cancelled" : "timed-out");
        } catch {
          // 取消没送成，仍要等到这次执行有个真实结局。
        }
        await ready;
        try {
          if (running !== undefined) {
            await record(await running);
          }
        } catch {
          // 未派出或失败：不编一条假回执。
        }
      });
      try {
        running = mutatorOf().runCommand(plan, await input.now(), gate);
        opened();
        const receipt = await running;
        const unsaved = await record(receipt);
        // 那一句放开头：观察过长被截时只留开头，「别重跑」不能被截掉。
        return unsaved + [
          `exit ${exitOutcome(receipt)}`,
          receipt.stdout && `stdout:\n${receipt.stdout}`,
          receipt.stderr && `stderr:\n${receipt.stderr}`,
        ]
          .filter(Boolean)
          .join("\n");
      } finally {
        opened();
        stop?.();
      }
    },
    async startCommand({ args, gate }: ToolCall): Promise<string> {
      const executable = text(args["executable"], "executable");
      const argv = Array.isArray(args["argv"]) ? args["argv"].map(String) : [];
      // 诊断模式的名单一样管它——**不管等不等它做完，跑的都是同一条命令**。
      if (
        input.limits !== undefined &&
        !isCommandAllowed(input.limits, [executable, ...argv].join(" "))
      ) {
        throw createPrologueError(
          "AGENT_MODE_UNAVAILABLE",
          `The "${input.limits.mode}" mode only runs named diagnostics: ` +
            `${input.limits.diagnosticCommands?.join(", ") ?? ""}.`,
        );
      }
      commandInvocations += 1;
      const plan = mutatorOf().prepareCommand({
        executable,
        argv,
        operationKey: `start-command:${String(commandInvocations)}`,
      });
      const interactive = args["interactive"] === true;
      const now = await input.now();
      if (interactive) {
        const opened = await mutatorOf().openInteractive(plan, now, gate === undefined ? undefined : { gate });
        started.set(opened.sessionId, "interactive");
        return `started interactive session ${opened.sessionId}; send input with command-input, read with command-output`;
      }
      input.background?.admit();
      const running = await mutatorOf().startBackground(plan, now, { outlive: input.background?.outlive === true, ...(gate === undefined ? {} : { gate }) });
      started.set(running.commandId, "background");
      await input.background?.started(running.commandId, `${executable} ${argv.join(" ")}`.trim());
      return `started ${running.commandId} in the background; read it with command-output, or wait for it with await-commands` +
        (input.background?.outlive === true ? " (it keeps running after this turn ends; stop it with command-stop when it is no longer needed)" : "");
    },
    async commandOutput({ args }: ToolCall): Promise<string> {
      const handle = text(args["handle"], "handle");
      const kind = startedKind(started, handle, input.background);
      const cursor = typeof args["cursor"] === "number" ? args["cursor"] : undefined;
      const out =
        kind === "interactive"
          ? await mutatorOf().readInteractive(handle, cursor)
          : await mutatorOf().backgroundOutput(handle, cursor);
      return [
        // 游标先给：模型下一次要用它，而它在长输出末尾就找不着了。
        `cursor ${String(out.cursor)}`,
        out.done
          ? `finished with exit ${exitOutcome(out)}`
          : "still running",
        // 截过就**明说**。不说的话模型会把半份当整份读。
        ...(out.truncated ? ["[truncated: there was more than this read could carry]"] : []),
        ...(out.stdout.length > 0 ? [`stdout:\n${out.stdout}`] : []),
        ...(out.stderr.length > 0 ? [`stderr:\n${out.stderr}`] : []),
      ].join("\n");
    },
    async commandInput({ args, gate }: ToolCall): Promise<string> {
      const handle = text(args["handle"], "handle");
      if (startedKind(started, handle) !== "interactive") {
        /*
         * 往一条后台命令里写 stdin 写不进去。**当场说清楚**，不是转成
         * 一次静默的空操作——后者会让模型一直等一个永远不会来的回答。
         */
        throw createPrologueError(
          "TOOL_ARGUMENTS_INVALID",
          `${handle} was not started with interactive: true, so nothing can be sent to it.`,
        );
      }
      await mutatorOf().writeInteractive({ sessionId: handle, text: text(args["text"], "text") }, await input.now(), gate === undefined ? undefined : { gate });
      return `sent; read the reply with command-output on ${handle}`;
    },
    async commandStop({ args }: ToolCall): Promise<string> {
      const handle = text(args["handle"], "handle");
      const kind = startedKind(started, handle, input.background);
      // A command an earlier run (or the parent) started is stopped through the session's list of them.
      if (!started.has(handle) && input.background !== undefined) {
        await input.background.stop(handle);
        return `stopped ${handle}`;
      }
      /*
       * 两种各用各的那一下。
       *
       * **进程两种都杀得掉**（交互会话也在那张「还在跑」的表里），所以
       * 用例看不出差别——这一条是有意留着的没测到的分叉。差的是
       * `closeInteractive` 还会把那条 stdin 一起从表里摘掉；用
       * `cancelCommand` 的话进程没了而那一条留在表上，一台长命的
       * Runtime 上会越积越多。
       */
      if (kind === "interactive") {
        await mutatorOf().closeInteractive(handle);
      } else {
        await mutatorOf().cancelCommand(handle, "cancelled");
      }
      // 已经停了的再停一次**不是错误**。
      started.delete(handle);
      return `stopped ${handle}`;
    },
    async awaitCommands(call: ToolCall): Promise<string> {
      const { args, abort, signal } = call;
      if (input.background === undefined) {
        throw createPrologueError("TOOL_UNAVAILABLE", 'The "await-commands" tool has no background commands wired on this Runtime.');
      }
      const handles = Array.isArray(args.handles) ? (args.handles as unknown[]).map(String) : [];
      if (handles.length < 1) throw createPrologueError("TOOL_ARGUMENTS_INVALID", '"handles" names at least one background command.');
      for (const handle of handles) startedKind(started, handle, input.background);
      const until = args.until === "output" ? "output" : "exit";
      const match = typeof args.match === "string" ? compileSafeMatchPattern(args.match) : undefined;
      if (args.park === true) {
        if (input.waits === undefined || !input.waits.canPark) {
          throw createPrologueError("TOOL_ARGUMENTS_INVALID", "This run cannot wait with its run over (a subagent, or a run bound to no step of a task board): leave out park and wait here.");
        }
        const reason = typeof args.reason === "string" && args.reason.trim().length > 0 ? args.reason.trim() : `background commands ${handles.join(", ")}`;
        const parked = await input.waits.park(handles.map((handle): WaitCondition => ({ kind: "command", task: handle, until,
          ...(typeof args.match === "string" ? { match: args.match } : {}), ...(typeof args.cursor === "number" && args.cursor >= 0 ? { cursor: args.cursor } : {}) })), reason);
        if ("already" in parked) {
          return `already decided, nothing to wait for; go on:\n${describeWait(parked.already)}`;
        }
        return `the step waits (wait ${parked.parked.ref.id}): say in a sentence what you are waiting for, then end your turn without doing what depends on it. ` +
          "The step goes on with what happened once it does; the commands keep running meanwhile.";
      }
      const asked = typeof args.timeoutMs === "number" && args.timeoutMs >= 0 ? Math.min(args.timeoutMs, 60 * 60 * 1000) : 600_000;
      // 不比这次调用自己的期限活得久：到点是一次普通的「还在跑」，不是工具超时。
      const { waitMs: timeoutMs, capped } = boundedWait(asked, call);
      const waitSignal = mergeAbort(abort, signal);
      try {
        const outcome = await input.background.wait({ handles, until, ...(match === undefined ? {} : { match }),
          ...(typeof args.cursor === "number" && args.cursor >= 0 ? { cursor: args.cursor } : {}), timeoutMs, ...(waitSignal.signal === undefined ? {} : { signal: waitSignal.signal }) });
        const lines = outcome.changed.map(({ task, output }) => [
          `${task.id} (${task.summary}): ${task.state}${task.exitCode === undefined ? "" : ` exit ${String(task.exitCode)}`}`,
          ...(output?.matched ? [`matched: ${output.matched}`] : []),
          ...(output?.text ? [`output:\n${output.text}`, `cursor ${String(output.cursor)}`] : []),
        ].join("\n"));
        if (outcome.interrupted) lines.push("the wait was stopped before anything happened");
        if (outcome.timedOut) {
          lines.push(`nothing happened within ${String(timeoutMs)} ms; the commands are still running`);
          if (capped) lines.push("(one call waits at most this long; call await-commands again to keep waiting, or use park)");
        }
        return lines.join("\n");
      } finally {
        waitSignal.dispose();
      }
    },
  };
}

/** 盘上已经是要写成的那一份（`W-04`）：不送进链、不写盘、不打检查点，照实说「没变」。 */
function isUnchanged(plan: Parameters<WorkspaceMutator["applyPatch"]>[0]): boolean {
  return plan.baseExists && plan.baseText === plan.nextText;
}

function unchangedObservation(path: string): string {
  return `unchanged ${path}: the file already has exactly this content, so nothing was written and no checkpoint was made. This operation is complete.`;
}

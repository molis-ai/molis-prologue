/**
 * 系统工具的一族：**Agent 自己回合里用的**——问人、记待办、离开计划、调技能、交接、
 * 跑脚本、看剩余窗口、找工具、睡。
 *
 * 从 `createSystemToolRunner` 的分派里拆出来，函数体原样搬过来，没有改行为。
 */

import { createPrologueError } from "../../kernel/core/index.js";
import type { CodeScript } from "../../tool/core/index.js";
import {
  assertQuestionsAreBounded,
  freezeQuestions,
  isPendingQuestionType,
  type PendingOption,
  type PendingQuestion,
  type PendingQuestionType,
  type PendingSettlement,
} from "../../effect-policy/core/index.js";
import type { TodoState } from "../../agent/core/index.js";
import { mergeAbort, type ToolCall, type ToolContext } from "./system-tools-context.js";

function parseAskUserQuestions(
  raw: unknown,
  types: readonly PendingQuestionType[] | undefined,
  kinds: readonly Readonly<{ kind: string; title: string }>[] | undefined,
): readonly PendingQuestion[] | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (!Array.isArray(raw) || raw.length < 1) {
    throw createPrologueError("TOOL_ARGUMENTS_INVALID", '"questions" must be a nonempty list.');
  }
  if (types !== undefined) {
    return parseTypedQuestions(raw, types, kinds);
  }
  return raw.map((one, index) => {
    if (typeof one !== "object" || one === null || Array.isArray(one)) {
      throw createPrologueError("TOOL_ARGUMENTS_INVALID", "Each question must be an object.");
    }
    const row = one as Record<string, unknown>;
    if (typeof row.prompt !== "string" || row.prompt.length < 1) {
      throw createPrologueError("TOOL_ARGUMENTS_INVALID", 'Each question needs a "prompt".');
    }
    if (!Array.isArray(row.options) || row.options.length < 1) {
      throw createPrologueError("TOOL_ARGUMENTS_INVALID", 'Each question needs "options".');
    }
    const options = row.options.map((opt, optIndex) => {
      // Models often write a choice as { label, description }: the label is the choice.
      const named = opt !== null && typeof opt === "object" ? (opt as Record<string, unknown>) : undefined;
      const label = typeof opt === "string" ? opt : [named?.label, named?.text, named?.value].find((value): value is string => typeof value === "string");
      if (label !== undefined) {
        if (label.length < 1) {
          throw createPrologueError("TOOL_ARGUMENTS_INVALID", "An option label may not be empty.");
        }
        return { index: optIndex, label };
      }
      throw createPrologueError("TOOL_ARGUMENTS_INVALID", 'Question options are plain labels, like "options": ["Rename now", "Keep the old name"].');
    });
    return {
      index,
      prompt: row.prompt,
      options,
      ...(row.multiple === true ? { multiple: true } : {}),
      ...(row.allowOther === true ? { allowOther: true } : {}),
    };
  });
}

const TYPED_KEYS: ReadonlySet<string> = new Set([
  "prompt", "id", "type", "required", "help", "options", "multiple", "allowOther", "default",
  "multiline", "maxLength", "min", "max", "integer", "unit", "refKinds", "maxCount",
]);

function invalid(message: string): never {
  throw createPrologueError("TOOL_ARGUMENTS_INVALID", message);
}

/**
 * App 声明了题型时的解析。**写错了就说清楚，不静默丢**：名单外的题型、
 * 不认识的字段、写坏的约束都当场失败，模型照着消息改了再问。
 */
function parseTypedQuestions(
  raw: readonly unknown[],
  types: readonly PendingQuestionType[],
  kinds: readonly Readonly<{ kind: string; title: string }>[] | undefined,
): readonly PendingQuestion[] {
  const questions = raw.map((one, index): PendingQuestion => {
    if (typeof one !== "object" || one === null || Array.isArray(one)) {
      invalid("Each question must be an object.");
    }
    const row = one as Record<string, unknown>;
    const unknown = Object.keys(row).filter((key) => !TYPED_KEYS.has(key));
    if (unknown.length > 0) {
      invalid(`Question ${index} has fields this app does not read: ${unknown.join(", ")}.`);
    }
    if (typeof row.prompt !== "string" || row.prompt.length < 1) {
      invalid('Each question needs a "prompt".');
    }
    const type = row.type ?? "choice";
    if (!isPendingQuestionType(type) || !types.includes(type)) {
      invalid(`This app can show these question types: ${types.join(", ")}. "${String(type)}" is not one of them.`);
    }
    const options = type === "choice" ? typedOptions(row.options, index) : [];
    if (type !== "choice" && row.options !== undefined) {
      invalid(`Question ${index} is a ${type} question; only choice questions take options.`);
    }
    const picked = options.filter((option) => option.prefilled).map((option) => option.option.index);
    const refKinds = row.refKinds === undefined ? undefined : textList(row.refKinds, index);
    // App 列了种类：名单外的当场失败，并告诉模型有哪几类，改了再问。
    const outside = kinds === undefined ? [] : (refKinds ?? []).filter((kind) => !kinds.some((one) => one.kind === kind));
    if (outside.length > 0) {
      invalid(`Question ${index} asks for kinds of object this app does not have: ${outside.join(", ")}. `
        + `This app has: ${kinds!.map((one) => `${one.kind} (${one.title})`).join(", ")}.`);
    }
    return {
      index,
      prompt: row.prompt,
      options: options.map((option) => option.option),
      ...booleanField(row, "multiple", index),
      ...booleanField(row, "allowOther", index),
      ...booleanField(row, "required", index),
      ...booleanField(row, "multiline", index),
      ...booleanField(row, "integer", index),
      ...textField(row, "id", index),
      ...textField(row, "help", index),
      ...textField(row, "unit", index),
      ...(type === "choice" ? {} : { type }),
      ...(type === "choice" ? (picked.length > 0 ? { default: picked } : {}) : typedDefault(row.default, type, index)),
      ...(row.maxLength === undefined ? {} : { maxLength: numberOf(row.maxLength, "maxLength", index) }),
      ...(row.maxCount === undefined ? {} : { maxCount: numberOf(row.maxCount, "maxCount", index) }),
      ...(row.min === undefined ? {} : { min: bound(row.min, type, index) }),
      ...(row.max === undefined ? {} : { max: bound(row.max, type, index) }),
      ...(refKinds === undefined ? {} : { refKinds }),
    };
  });
  try {
    assertQuestionsAreBounded(questions);
  } catch (error) {
    invalid(error instanceof Error ? error.message : "These questions do not fit together.");
  }
  return freezeQuestions(questions);
}

function typedOptions(raw: unknown, index: number): readonly { option: PendingOption; prefilled: boolean }[] {
  if (!Array.isArray(raw) || raw.length < 1) {
    invalid(`Question ${index} is a choice question and needs "options".`);
  }
  return raw.map((one, optIndex) => {
    const row = typeof one === "string" ? { label: one } : (one as Record<string, unknown> | null);
    if (row === null || typeof row !== "object" || typeof row.label !== "string" || row.label.length < 1) {
      invalid(`Question ${index}'s options each need a "label".`);
    }
    if (row.description !== undefined && typeof row.description !== "string") {
      invalid(`Question ${index}'s option descriptions must be text.`);
    }
    if ((row.recommended !== undefined && typeof row.recommended !== "boolean") || (row.default !== undefined && typeof row.default !== "boolean")) {
      invalid(`Question ${index}'s option "recommended" and "default" are true or false.`);
    }
    return {
      option: {
        index: optIndex,
        label: row.label,
        ...(typeof row.description === "string" ? { description: row.description } : {}),
        ...(row.recommended === true ? { recommended: true } : {}),
      },
      prefilled: row.default === true,
    };
  });
}

function booleanField(row: Record<string, unknown>, name: string, index: number): Record<string, boolean> {
  if (row[name] === undefined) {
    return {};
  }
  if (typeof row[name] !== "boolean") {
    invalid(`Question ${index}'s "${name}" is true or false.`);
  }
  return { [name]: row[name] as boolean };
}

function textField(row: Record<string, unknown>, name: string, index: number): Record<string, string> {
  if (row[name] === undefined) {
    return {};
  }
  if (typeof row[name] !== "string") {
    invalid(`Question ${index}'s "${name}" must be text.`);
  }
  return { [name]: row[name] as string };
}

function numberOf(value: unknown, name: string, index: number): number {
  const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof number !== "number" || !Number.isFinite(number)) {
    invalid(`Question ${index}'s "${name}" must be a number.`);
  }
  return number;
}

function textList(value: unknown, index: number): readonly string[] {
  if (!Array.isArray(value) || !value.every((one) => typeof one === "string")) {
    invalid(`Question ${index}'s "refKinds" is a list of kinds.`);
  }
  return value as readonly string[];
}

/** 数字题的界是数，日期题的界是字符串。模型常把数写成字符串，按题型读回来。 */
function bound(value: unknown, type: PendingQuestionType, index: number): number | string {
  if (type === "number") {
    return numberOf(value, "min/max", index);
  }
  if (typeof value !== "string") {
    invalid(`Question ${index}'s bounds are written like its answers.`);
  }
  return value;
}

function typedDefault(value: unknown, type: PendingQuestionType, index: number): { default?: string | number } {
  if (value === undefined) {
    return {};
  }
  if (type === "number") {
    return { default: numberOf(value, "default", index) };
  }
  if (typeof value !== "string") {
    invalid(`Question ${index}'s "default" is written like its answer.`);
  }
  return { default: value };
}

/**
 * 模型能拿这个编号在处理说明里指向问题（`pending` 目标）。答上了的题，编号的键叫 `answered`（这份答案答的是哪道题），
 * 不叫 `pending`：模型把 `"pending": <id>` 照字面读成「还在等」，拿到答案也不往下做。
 */
export function formatAskUserAnswer(settled: PendingSettlement): string {
  const id = settled.pending.ref.id;
  if (settled.unavailable === true) {
    throw createPrologueError(
      "PENDING_ALREADY_SETTLED",
      `Question ${id} has no recoverable answer.`,
    );
  }
  if (settled.pending.state === "cancelled") {
    throw createPrologueError("CANCELLED", `Question ${id} was cancelled before it was answered.`);
  }
  if (settled.pending.state === "expired") {
    throw createPrologueError("PENDING_EXPIRED", `Question ${id} expired before it was answered.`);
  }
  if (settled.picked !== undefined) {
    return JSON.stringify({ kind: "questionnaire", picked: settled.picked, answered: id });
  }
  if (settled.value !== undefined) {
    return JSON.stringify({ kind: "text", value: settled.value, answered: id });
  }
  throw createPrologueError("PENDING_ALREADY_SETTLED", `Question ${id} has no recoverable answer.`);
}

/** 这一族的执行体。 */
export function agentTools(tool: ToolContext) {
  const { input, text } = tool;

  return {
    async askUser({ args, gate, abort, origin, waitForInput, onQuestion, onQuestionClosed, signal }: ToolCall): Promise<string> {
      // 问人走同一个等待实体，不给 Agent 另开一条「问」的路。
      const questions = parseAskUserQuestions(args.questions, input.askUserQuestionTypes, input.askUserReferenceKinds);
      // 为哪条输入问的：必须是这一跑读到的；没读到就**零问题**（下面还没开 Pending）。
      const about = args.about === undefined ? undefined : tool.inputPointers([args.about], "about")[0];
      const source = origin ?? gate?.origin;
      const now = await input.now();
      const pending = await input.pendings.open(
        {
          kind: questions === undefined ? "text" : "questionnaire",
          why: text(args.why, "why"),
          ttlMs: input.inputWaitTtlMs ?? 10 * 60 * 1000,
          ...(questions === undefined ? {} : { questions }),
          ...(source === undefined ? {} : { origin: source }),
          ...(about === undefined ? {} : { about }),
        },
        now,
      );
      onQuestion?.({
        pendingRef: pending.ref,
        kind: pending.kind,
        why: pending.why,
        ...(pending.origin === undefined ? {} : { origin: pending.origin }),
        ...(pending.about === undefined ? {} : { about: pending.about }),
      });
      const waitSignal = mergeAbort(abort, signal);
      try {
        const waiting = input.pendings.whenSettled(pending.ref, now, waitSignal.signal);
        const settled = waitForInput === undefined ? await waiting : await waitForInput(waiting);
        // 落定了就在账上记一笔（只带引用），再把结果交回模型。
        const state = settled.pending.state;
        if (state === "settled" || state === "expired" || state === "cancelled") {
          onQuestionClosed?.({ pendingRef: settled.pending.ref, state, ...(pending.about === undefined ? {} : { about: pending.about }) });
        }
        return formatAskUserAnswer(settled);
      } finally {
        waitSignal.dispose();
      }
    },
    async updateTodo({ args }: ToolCall): Promise<string> {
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
          ...(one["id"] === undefined ? {} : { id: one["id"] as string }),
        }));
        input.todo.replace(entries);
        // 回编号：模型才能在处理说明里指向其中一条，也才能按编号改状态。
        return [`todo: ${entries.length} item(s) recorded`, ...input.todo.items.map((one) => `${one.id}: ${one.text}`)].join("\n");
      }
      input.todo.setState(text(args["id"], "id"), text(args["state"], "state") as TodoState);
      const one = input.todo.items.find((item) => item.id === args["id"]);
      return `todo: "${one?.text ?? ""}" is now ${one?.state ?? "unknown"}`;
    },
    async acknowledgeInputs({ args, callId }: ToolCall): Promise<string> {
      if (input.acknowledgeInputs === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'The "acknowledge-inputs" tool only means something inside a run; this one has no inputs to acknowledge.',
        );
      }
      // 形状与按处理方式的必填、「读到」与目标的核对都在说明账里；这里只转交。
      const binding = input.collaboration?.();
      return input.acknowledgeInputs(args["items"], {
        ...(callId === undefined ? {} : { toolCallId: callId }),
        ...(binding === undefined ? {} : { binding }),
      });
    },
    async leavePlan({ gate }: ToolCall): Promise<string> {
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
      const pending = await input.pendings.open(
        {
          kind: "confirmation",
          why:
            "Leave plan mode? Leaving plan is not approval for any specific write — " +
            "each write still goes through the gate on its own.",
          ttlMs: 10 * 60 * 1000,
          ...(gate?.origin === undefined ? {} : { origin: gate.origin }),
        },
        await input.now(),
      );
      return `waiting on ${pending.ref.id}: ${pending.why}`;
    },
    async invokeSkill({ args }: ToolCall): Promise<string> {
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
      /*
       * 回执说得出四件事：跑的是哪一版、谁点的、成没成、为什么选它。
       * **不带正文**——正文只在 `read-skill`／内联展开那一处出现。
       */
      return [
        `skill ${receipt.skillRef.id} (${receipt.mode}, ${receipt.status}): ${receipt.summary}`,
        `asked by: ${receipt.source}`,
        ...(receipt.selectionReason === undefined ? [] : [`why selected: ${receipt.selectionReason}`]),
        ...(receipt.usage === undefined ? [] : [`tool calls: ${receipt.usage.toolCalls}`]),
        ...receipt.refs.map((ref) => `resource ${ref.id}`),
      ].join("\n");
    },
    async findSkills({ args }: ToolCall): Promise<string> {
      if (input.findSkills === undefined) {
        throw createPrologueError("TOOL_UNAVAILABLE", 'The "find-skills" tool has no executor wired on this Runtime.');
      }
      const found = await input.findSkills({
        ...(typeof args.query === "string" && args.query.length > 0 ? { query: args.query } : {}),
        ...(typeof args.limit === "number" ? { limit: args.limit } : {}),
      });
      if (found.length === 0) return "no skill in this run matches; none was selected";
      /*
       * 一行一份，只给元数据。**正文不在这儿**：模型要正文就 `read-skill`，
       * 要跑就 `invoke-skill`——两个动作各说各的，不给它「看一眼就当读了」
       * 的错觉。
       */
      return found.map((one) => [
        `${one.id}@${one.version} — ${one.label}`,
        one.description === undefined ? undefined : `  what: ${one.description}`,
        one.whenToUse === undefined ? undefined : `  when: ${one.whenToUse.join(" | ")}`,
        one.whenNotToUse === undefined ? undefined : `  not when: ${one.whenNotToUse.join(" | ")}`,
        one.appliesTo === undefined ? undefined : `  applies to: ${one.appliesTo.join(", ")}`,
        `  tools: ${one.tools.length === 0 ? "(none)" : one.tools.join(", ")}`,
        `  why listed: ${one.reason}`,
      ].filter((line): line is string => line !== undefined).join("\n")).join("\n\n");
    },
    async readSkill({ args }: ToolCall): Promise<string> {
      if (input.readSkill === undefined) {
        throw createPrologueError("TOOL_UNAVAILABLE", 'The "read-skill" tool has no executor wired on this Runtime.');
      }
      const read = await input.readSkill({
        skill: text(args.skill, "skill"),
        ...(typeof args.part === "string" && args.part.length > 0 ? { part: args.part } : {}),
      });
      const where = read.part.kind === "body" ? "body" : `${read.part.kind}:${read.part.path}`;
      return `skill ${read.id}@${read.version} ${where}\n\n${read.text}`;
    },
    async handOff({ args }: ToolCall): Promise<string> {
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
    },
    async runScript({ args }: ToolCall): Promise<string> {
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
    },
    async boundedScript(): Promise<string> {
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
    },
    async sleep({ args }: ToolCall): Promise<string> {
      if (input.sleep === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'The "sleep" tool only means something inside a run; this one has no run to pause.',
        );
      }
      const ms = typeof args.ms === "number" ? args.ms : Number.NaN;
      // 上限与形状在控制面核：超了当场失败，不截短。
      const { untilMs } = await input.sleep(ms);
      return `sleeping ${String(ms)} ms (until ${String(untilMs)}); this batch finishes first and the run continues on its own when the time is up`;
    },
    async contextRemaining(): Promise<string> {
      if (input.contextRemaining === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'The "context-remaining" tool only means something inside a run; this one has no packed context.',
        );
      }
      const room = input.contextRemaining();
      const left = room.window - room.used;
      return [
        `${String(left)} of ${String(room.window)} tokens left (${String(room.used)} used).`,
        /*
         * **说清这是估的。** 真正的计数在对方那边，而两边的分词器不
         * 一样；把它当成精确数用来卡边界，会在最紧的那一次差出几百。
         */
        `Counted as "${room.basis}" — an estimate from this side, not the provider's own count.`,
      ].join("\n");
    },
    async findTools({ args }: ToolCall): Promise<string> {
      if (input.findTools === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'Nothing is deferred on this Runtime, so "find-tools" has nothing to look up; ' +
            "every tool already carries its parameters.",
        );
      }
      const query = typeof args["query"] === "string" ? args["query"] : "";
      const found = input.findTools(query);
      if (found.length === 0) {
        /*
         * **一条也没命中就说一条也没命中。** 回一段空的话，模型看到的
         * 和「这个工具坏了」是同一个样子，而它多半会换个词再搜一遍。
         *
         * 空查询走不到这儿：一条都没延后的时候这一项**根本不在这一轮
         * 的名单上**（装配根摘掉了它），而只要有一条延后，空查询就至少
         * 命中那一条。
         */
        return `No deferred tool matches every word in "${query}".`;
      }
      /*
       * **整份 schema 原样回。** 这一项存在的全部理由就是把那份形状
       * 交出去——截断它等于让模型拿着半份形状去调。
       */
      return found
        .map((one) =>
          [
            `${one.name}: ${one.description}`,
            `parameters: ${JSON.stringify(one.parameters)}`,
          ].join("\n"),
        )
        .join("\n\n");
    },
  };
}

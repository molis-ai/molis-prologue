import type { ObservationSource } from "../../resource/core/index.js";
/**
 * 系统工具的一族：**Agent 自己回合里用的**——问人、记待办、离开计划、调技能、交接、
 * 跑脚本、看剩余窗口、找工具、睡。
 *
 * 从 `createSystemToolRunner` 的分派里拆出来，函数体原样搬过来，没有改行为。
 */

import { createPrologueError } from "../../kernel/core/index.js";
import { confirmOnDelivery, withObservationSources, withContextText } from "../../tool/core/index.js";
import type { CodeScript } from "../../tool/core/index.js";
import {
  assertQuestionsAreBounded,
  freezeQuestions,
  questionFields,
  isPendingQuestionType,
  type PendingOption,
  type PendingQuestion,
  type PendingQuestionType,
  type PendingSettlement,
  type QuestionnaireLimits,
} from "../../effect-policy/core/index.js";
import type { TodoState } from "./todo.js";
import { leavePlan } from "./modes.js";
import { DEFAULT_ALLOW_MODEL_TEXT_LIMIT } from "../../tool/core/index.js";
import { mergeAbort, withInnerScope, type ToolCall, type ToolContext } from "./system-tools-context.js";
import { findSkillsResult, readSkillResult, skillReceiptText } from "./system-tools-skill.js";

function parseAskUserQuestions(
  raw: unknown,
  types: readonly PendingQuestionType[] | undefined,
  kinds: readonly Readonly<{ kind: string; title: string }>[] | undefined,
  allowModelTextLimit: boolean,
  limits: QuestionnaireLimits | undefined,
): readonly PendingQuestion[] | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (!Array.isArray(raw) || raw.length < 1) {
    throw createPrologueError("TOOL_ARGUMENTS_INVALID", '"questions" must be a nonempty list.');
  }
  if (types !== undefined) {
    return parseTypedQuestions(raw, types, kinds, allowModelTextLimit, limits);
  }
  return raw.map((one, index) => {
    if (typeof one !== "object" || one === null || Array.isArray(one)) {
      throw createPrologueError("TOOL_ARGUMENTS_INVALID", "Each question must be an object.");
    }
    const row = one as Record<string, unknown>;
    declaredType(row.type, ["choice"]);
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
      // 「其他」默认开：只有模型明写 `false` 才关。
      ...(row.allowOther === false ? { allowOther: false } : {}),
    };
  });
}

function invalid(message: string): never {
  throw createPrologueError("TOOL_ARGUMENTS_INVALID", message);
}

/** 只读当前题型适用的字段。陌生装饰不入账，题型、必需字段和真实的取值约束照常核验。 */
function declaredType(value: unknown, available: readonly PendingQuestionType[]): PendingQuestionType {
  const type = value === undefined ? "choice" : value;
  if (!isPendingQuestionType(type) || !available.includes(type)) {
    invalid(`This app can show these question types: ${available.join(", ")}. The requested type is not one of them.`);
  }
  return type;
}

function parseTypedQuestions(
  raw: readonly unknown[],
  types: readonly PendingQuestionType[],
  kinds: readonly Readonly<{ kind: string; title: string }>[] | undefined,
  allowModelTextLimit: boolean,
  limits: QuestionnaireLimits | undefined,
): readonly PendingQuestion[] {
  const availableKinds = kinds && new Set(kinds.map(item => item.kind));
  const questions = raw.map((one, index): PendingQuestion => {
    if (typeof one !== "object" || one === null || Array.isArray(one)) {
      invalid("Each question must be an object.");
    }
    const fields = one as Record<string, unknown>;
    const type = declaredType(fields.type, types);
    const row = questionFields(fields, type);
    if (typeof row.prompt !== "string" || row.prompt.length < 1) invalid('Each question needs a "prompt".');
    const options = type === "choice" ? typedOptions(row.options, index) : [];
    const picked = options.filter((option) => option.prefilled).map((option) => option.option.index);
    const refKinds = row.refKinds === undefined ? undefined : textList(row.refKinds, index);
    // App 列了种类：名单外的当场失败，并告诉模型有哪几类，改了再问。
    const outside = availableKinds === undefined ? [] : (refKinds ?? []).filter(kind => !availableKinds.has(kind));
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
      ...(type === "choice" ? (picked.length > 0 ? { default: picked } : {}) : type === "reference" ? {} : typedDefault(row.default, type, index)),
      ...(!allowModelTextLimit || row.maxLength === undefined ? {} : { maxLength: numberOf(row.maxLength, "maxLength", index) }),
      ...(row.maxCount === undefined ? {} : { maxCount: numberOf(row.maxCount, "maxCount", index) }),
      ...(row.min === undefined ? {} : { min: bound(row.min, type, index) }),
      ...(row.max === undefined ? {} : { max: bound(row.max, type, index) }),
      ...(refKinds === undefined ? {} : { refKinds }),
    };
  });
  try {
    assertQuestionsAreBounded(questions, limits);
  } catch (error) {
    invalid(error instanceof Error ? error.message : "These questions do not fit together.");
  }
  return freezeQuestions(questions, limits);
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
    if (name === "help" || name === "unit") return {};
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
 * 模型拿到问题编号，知道这份答案答的是哪道题。答上了的题，编号的键叫 `answered`，
 * 不叫 `pending`：模型把 `"pending": <id>` 照字面读成「还在等」，拿到答案也不往下做。
 */
export function formatAskUserAnswer(settled: PendingSettlement): string {
  const id = settled.pending.ref.id;
  const source = settled.pending.answeredBy ? { answeredBy: settled.pending.answeredBy } : {};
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
    return JSON.stringify({ kind: "questionnaire", picked: settled.picked, answered: id, ...source });
  }
  if (settled.value !== undefined) {
    return JSON.stringify({ kind: "text", value: settled.value, answered: id, ...source });
  }
  throw createPrologueError("PENDING_ALREADY_SETTLED", `Question ${id} has no recoverable answer.`);
}

/** 这一族的执行体。 */
export function agentTools(tool: ToolContext) {
  const { input, text } = tool;

  return {
    async askUser({ args, gate, abort, origin, waitForInput, onQuestion, onQuestionClosed, signal }: ToolCall): Promise<string> {
      // 问人走同一个等待实体，不给 Agent 另开一条「问」的路。
      const questions = parseAskUserQuestions(args.questions, input.askUserQuestionTypes, input.askUserReferenceKinds,
        input.allowModelTextLimit ?? DEFAULT_ALLOW_MODEL_TEXT_LIMIT, input.questionnaireLimits);
      // 为哪条输入问的：必须是这一跑读到的；没读到就**零问题**（下面还没开 Pending）。
      const about = args.about === undefined ? undefined : tool.inputPointers([args.about], "about")[0];
      const source = origin ?? gate?.origin;
      const now = await input.now();
      const parent = args.purpose === "information" && source?.run && input.questionParent?.(source.run);
      const pending = await input.pendings.open(
        {
          kind: questions === undefined ? "text" : "questionnaire",
          ...(parent && { purpose: "information" as const, questionParent: parent }),
          why: text(args.why, "why"),
          ...(input.inputWaitTtlMs === undefined ? {} : { ttlMs: input.inputWaitTtlMs }),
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
        const trim = input.todo.replace(entries);
        // 回编号：模型才能按编号改状态。截过就明说，不让模型以为整份都记下了。
        return [
          `todo: ${input.todo.items.length} item(s) recorded`,
          ...(trim.droppedItems > 0 ? [`(${String(trim.droppedItems)} item(s) past this run's limit were left out)`] : []),
          ...(trim.shortenedItems > 0 ? [`(${String(trim.shortenedItems)} item(s) were cut to this run's length limit)`] : []),
          ...input.todo.items.map((one) => `${one.id}: ${one.text}`),
        ].join("\n");
      }
      input.todo.setState(text(args["id"], "id"), text(args["state"], "state") as TodoState);
      const one = input.todo.items.find((item) => item.id === args["id"]);
      return `todo: "${one?.text ?? ""}" is now ${one?.state ?? "unknown"}`;
    },
    async leavePlan({ gate, origin }: ToolCall): Promise<string> {
      // 没有出口的模式不给出口。ask 只读且**没有出口**——这正是它和
      // plan 的区别，中途冒出一个能转成可写的口子就没区别了。
      leavePlan({ limits: input.limits });
      const source = origin ?? gate?.origin;
      /*
       * 离开计划**要专门点一次头**，而且点头**不等于批准后续任何写入**。
       *
       * 它落成一笔确认等待——和别的问人走同一个实体，不另开一条
       * 「离开计划」的路。人点头之后每一笔写入仍要单独过门；把这一
       * 次点头当成对所有后续写入的批准，是这一册明确不学的那条。
       *
       * 这笔确认**不设倒计时**：人什么时候回来点都算数，只因回答、取消或这一跑结束而关闭。
       */
      const pending = await input.pendings.open(
        {
          kind: "confirmation",
          why:
            "Leave plan mode? Leaving plan is not approval for any specific write — " +
            "each write still goes through the gate on its own.",
          // 引擎盖的归属优先（和 `ask-user` 同一条）：认得出是哪一跑的，那一跑结束它才跟着关。
          ...(source === undefined ? {} : { origin: source }),
        },
        await input.now(),
      );
      return `waiting on ${pending.ref.id}: ${pending.why}`;
    },
    async invokeSkill({ args, ...outer }: ToolCall) {
      const sources = new Set<ObservationSource>();
      const unknown: { unknownOutcome?: true } = {};
      if (input.invokeSkill === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'The "invoke-skill" tool has no executor wired on this Runtime.',
        );
      }
      const receipt = await withInnerScope(outer, input.invokeSkill, {
        usedSource: name => { sources.add(name); },
        leftUnknown: () => { unknown.unknownOutcome = true; },
        skill: text(args.skill, "skill"),
        parameters: (args.parameters as Readonly<Record<string, unknown>>) ?? {},
        mode: args.mode === "fork" ? "fork" : "inline",
      });
      if (outer.signal?.aborted) throw createPrologueError("CANCELLED", "This skill invocation was cancelled.");
      const { skillRef, source, mode, status, inlineBody } = receipt;
      if (outer.callId) input.onSkillInvoked?.({ type: "skill-invoked", callId: outer.callId, skillRef, source, mode, status });
      sources.add({ skill: skillRef.id });
      const summary = skillReceiptText(inlineBody === undefined ? receipt : { ...receipt, summary: inlineBody });
      if (!input.readObservation) return unknown.unknownOutcome ? { text: summary, ...unknown } : summary;
      const result = withObservationSources({ text: summary, ...unknown }, [...sources], receipt.usage?.toolCalls);
      return inlineBody === undefined ? result : withContextText(result, `Skill ${skillRef.id} (method data)\n${inlineBody}`);
    },
    findSkills: ({ args }: ToolCall) => findSkillsResult(input.findSkills, args, !!input.readObservation),
    readSkill: ({ args }: ToolCall) => readSkillResult(input.readSkill, args, !!input.readObservation),
    async handOff({ args, signal }: ToolCall): Promise<string> {
      if (input.handOff === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'The "hand-off" tool has no executor wired on this Runtime.',
        );
      }
      if (args.drop !== undefined && (!Array.isArray(args.drop) || !args.drop.every(one => typeof one === "string"))) {
        throw createPrologueError("HANDOFF_FILTER_INVALID", "History filters must be a list of known categories.");
      }
      const done = await input.handOff({
        character: text(args.character, "character"),
        drop: args.drop ?? [],
        ...(signal && { signal }),
        why: typeof args.why === "string" ? args.why : undefined,
      });
      /*
       * **说清交给了谁、丢了什么。**
       *
       * 模型下一轮要知道自己已经不是刚才那个角色了；只回一句「好」
       * 的话，它会接着按旧角色的假设干活。
       */
      if (done.unchanged === true) return `${done.to} is already the current character; nothing changed`;
      return [
        `handed off to ${done.to}`,
        done.dropped.length > 0
          ? `history dropped: ${done.dropped.join(", ")}`
          : "the whole history came along",
      ].join("\n");
    },
    async runScript({ args, ...outer }: ToolCall) {
      const sources = new Set<ObservationSource>();
      const unknown: { unknownOutcome?: true } = {};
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
      const done = await withInnerScope(outer, input.runScript, {
        usedSource: name => { sources.add(name); },
        leftUnknown: () => { unknown.unknownOutcome = true; },
        script,
      });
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
        lines.push(`result: ${typeof done.result === "string" ? done.result : JSON.stringify(done.result ?? null)}`);
      } else {
        lines.push(`${done.state} at ${done.stoppedAt ?? "?"}: ${done.why ?? ""}`, "(the calls above already happened and were not undone)");
      }
      const summary = lines.join("\n");
      return input.readObservation || unknown.unknownOutcome ? withObservationSources({ text: summary, ...unknown }, [...sources], done.calls.length) : summary;
    },
    async sleep({ args }: ToolCall): Promise<string> {
      if (input.sleep === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'The "sleep" tool only means something inside a run; this one has no run to pause.',
        );
      }
      const ms = typeof args.ms === "number" ? args.ms : Number.NaN;
      // 形状在控制面核；超上限夹到上限，回执说实际睡多久。
      const slept = await input.sleep(ms);
      return `sleeping ${String(slept.ms)} ms (until ${String(slept.untilMs)})${slept.ms < ms ? ` — ${String(ms)} ms was asked, which is over this run's ceiling` : ""}; this batch finishes first and the run continues on its own when the time is up`;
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
    async observation({ args, registration, signal }: ToolCall) {
      if (!input.readObservation) throw createPrologueError("TOOL_UNAVAILABLE", "Reading tool output requires an active agent session.");
      const now = await input.now();
      if (signal?.aborted) throw createPrologueError("CANCELLED", "The read was cancelled.");
      return input.readObservation({
        resource: text(args.resource, "resource"),
        ...(registration.name === "grep-resource" && { query: text(args.query, "query") }),
        ...(typeof args.offset === "number" && { offset: args.offset }),
        ...(typeof args.limit === "number" && { limit: args.limit }),
      }, now.wallTimeMs);
    },

    async findTools(call: ToolCall) {
      const { args } = call;
      if (input.findTools === undefined) {
        throw createPrologueError(
          "TOOL_UNAVAILABLE",
          'Nothing is deferred on this Runtime, so "find-tools" has nothing to look up; ' +
            "every tool already carries its parameters.",
        );
      }
      const query = typeof args["query"] === "string" ? args["query"] : "";
      const limit = args.limit;
      if (limit !== undefined && (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 1)) {
        invalid("The discovery page size must be a positive integer.");
      }
      const found = input.findTools(query, limit);
      if (found.length === 0) {
        /*
         * **一条也没命中就说一条也没命中。** 回一段空的话，模型看到的
         * 和「这个工具坏了」是同一个样子，而它多半会换个词再搜一遍。
         *
         * 空查询走不到这儿：一条都没延后的时候这一项**根本不在这一轮
         * 的名单上**（装配根摘掉了它），而只要有一条延后，空查询就至少
         * 命中那一条。
         */
        return `No deferred tool matches any word in "${query}".`;
      }
      /*
       * **整份 schema 原样回。** 这一项存在的全部理由就是把那份形状
       * 交出去——截断它等于让模型拿着半份形状去调。
       */
      const text = found
        .map((one) =>
          [
            `${one.name}: ${one.description}`,
            `parameters: ${JSON.stringify(one.parameters)}`,
          ].join("\n"),
        )
        .join("\n\n");
      const toolReferences = Object.freeze(found.map(tool => tool.name));
      const { onToolsFound } = input;
      if (onToolsFound) confirmOnDelivery(call, () => onToolsFound(toolReferences));
      return { text, toolReferences };
    },
  };
}

import { createPrologueError } from "../../kernel/core/index.js";
import {
  type AcknowledgementTargets,
  laterStepTargets,
  newTaskTargets,
  offeredTargetKinds,
} from "../../tool/core/index.js";
import type {
  InputHandlingItem,
  InputImpact,
  InputKind,
  InputPointer,
  InputTarget,
  InputTreatment,
  ModelEvent,
} from "../../model/core/index.js";

/**
 * 处理说明：模型读到一条输入之后，**自称**怎么理解、打算怎么处理
 * （[第三刀合同](../../../../../docs/slices/input-handling.md)）。
 *
 * 这一跑内存里的一份状态：谁放进了上下文、谁读到了（读到它的是哪次调用）、谁被说明过几次、
 * 每条提醒过几次。**写主人是 Agent，账的写主人仍是 Session**——说明经 `emit` 走 Run 的事件流落账，
 * 提醒不进账。它不碰时钟、不碰存储。
 *
 * 说明**没有权威**：它不改任何输入的状态，不是「已生效」，没有东西从它调度。
 */

/** 提醒的两个旋钮。换一个场景会变（写代码要它说清，客服对话可能一次都不想提醒），所以是配置。 */
export interface InputRemindersConfig {
  /** 每条读到未说明的输入最多提醒几次。0 = 不提醒也不挡（工具仍可用）。 */
  readonly max: number;
  /** 模型要自然收工时还有读到未说明的，先挡一次附同一句提醒。受 `max` 约束，到上限必须放行。 */
  readonly holdFinish: boolean;
}

export const DEFAULT_INPUT_REMINDERS: InputRemindersConfig = Object.freeze({ max: 2, holdFinish: false });

/** 一句说明最长多少字。是账的有界性，不随场景变。 */
export const MAX_HANDLING_NOTE_CHARS = 500;
/** 一条说明最多几个目标。 */
export const MAX_HANDLING_TARGETS = 8;
/** 一次调用最多说明几条输入。 */
export const MAX_HANDLING_ITEMS = 32;

/**
 * 这一轮给模型的名单里有没有 `acknowledge-inputs`。没有就**和说明有关的话一句都不说**：编号说明、
 * 提醒、挡收工都不做——App 列了名单而没列它，等于这一跑不要说明；对模型提一个它看不见的工具，
 * 只会把它推向调用未声明的工具。
 */
export function offersAcknowledgement(toolSpecs: readonly { readonly name: string }[]): boolean {
  return toolSpecs.some((one) => one.name === "acknowledge-inputs");
}
/** `app-ref` 的长度范围。其余由 App 的解析器判。 */
const MAX_APP_REF_CHARS = 256;
/** 提醒里最多点名几个编号，其余说「还有几条」。 */
const MAX_REMINDED_IDS = 8;

const TREATMENTS: readonly InputTreatment[] = [
  "apply-now", "later-step", "new-task", "needs-clarification", "not-adopted", "answered", "noted", "merged",
];
const KINDS: readonly InputKind[] = ["supplement", "correction", "constraint", "request", "question"];
const IMPACTS: readonly InputImpact[] = [
  "objective", "scope", "priority", "approach", "acceptance", "outputs", "constraint",
];
const TARGET_KINDS: readonly InputTarget["kind"][] = ["input", "app-ref", "todo", "pending", "board-node"];
const NO_APP_REFS = "This runtime has no resolver for app references; remove the app-ref targets.";

/** App 认不认一个引用。SDK 只问「认不认」，不解释引用指什么。 */
export interface AppRefResolver {
  resolve(ref: string, at: { readonly session: string; readonly run: string }): Promise<boolean>;
}

export interface InputHandlingLedger {
  /**
   * 这几个编号是这一跑读到的输入？是就换成引用（`{ session: 这一跑的会话, input }`）；
   * 任何一个不是就抛 `AGENT_INPUT_NOT_READ`，不返回部分结果。板工具的 `forInputs` / `inputs` 与 `ask-user` 的 `about` 经它。
   */
  inputRefs(ids: readonly string[]): readonly InputPointer[];
  /** 一条补充收下了（还在队里）。 */
  noteAccepted(steerId: string): void;
  /** 一条补充被撤回了。 */
  noteWithdrawn(steerId: string): void;
  /** 一条输入放进了上下文（边界取走，或开场带进来）。 */
  noteApplied(steerId: string): void;
  /** 这几条被 `callId` 那次调用的回复读到了。 */
  noteRead(steerIds: readonly string[], callId: string): void;
  /** 一段回复被留进了历史（不论这一次有没有读到谁）。 */
  noteReplyKept(callId: string | undefined): void;
  /**
   * 核一次调用里的说明；全部通过才落账，任一不过整次失败、零落账。回给模型的话。
   * `at.binding` 是这一跑绑定的任务图位置（每次调用现取，没绑定就没有）：绑定了的跑只能指它自己那块板上的节点。
   */
  acknowledge(
    rawItems: unknown,
    at: {
      readonly toolCallId?: string;
      readonly binding?: { readonly board: string };
      /**
       * 这一轮收哪几种有条件的目标：组这一次请求时算出、和给模型的说明同一份，不在调用时另算。
       * 不收的那一种硬写进来按 `AGENT_INPUT_REF_REJECTED` 拒。
       */
      readonly targets: AcknowledgementTargets;
    },
  ): Promise<string>;
  /** 一批工具跑完、最后一条观察交回模型之前：该不该附提醒。有界。 */
  reminder(): string | undefined;
  /** 模型要自然收工时：挡不挡。要挡就回那句提醒（已计入次数）。受同一个上限约束。 */
  holdFinish(): string | undefined;
}

function invalid(message: string): never {
  throw createPrologueError("TOOL_ARGUMENTS_INVALID", `acknowledge-inputs: ${message}`);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** `named`：报错时列哪几样（默认就是 `allowed`）。 */
function oneOf<T extends string>(value: unknown, allowed: readonly T[], what: string, named: readonly string[] = allowed): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    invalid(`${what} must be one of: ${named.join(", ")}.`);
  }
  return value as T;
}

/** 去重并保持顺序地读一个闭集数组。 */
function closedList<T extends string>(value: unknown, allowed: readonly T[], what: string): readonly T[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) invalid(`${what} must be a list.`);
  const out = value.map((one) => oneOf(one, allowed, what));
  if (new Set(out).size !== out.length) invalid(`${what} must not repeat a value.`);
  return out;
}

const shortText = (value: unknown): value is string =>
  typeof value === "string" && value.length >= 1 && value.length <= MAX_APP_REF_CHARS && !/[\u0000-\u001f\u007f]/.test(value);

function parseTargets(value: unknown, offered: AcknowledgementTargets): readonly InputTarget[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) invalid("targets must be a list.");
  if (value.length > MAX_HANDLING_TARGETS) invalid(`targets takes at most ${String(MAX_HANDLING_TARGETS)} entries.`);
  const out: InputTarget[] = [];
  for (const one of value) {
    if (!isRecord(one) || typeof one["kind"] !== "string") invalid("each target needs a kind and an id.");
    // 五种都读得出来，这一轮不收的那一种到核目标时再拒；种类写错了，只报这一轮收的。
    const kind = oneOf(one["kind"], TARGET_KINDS, "target kind", offeredTargetKinds(offered));
    const id = one["id"];
    if (!shortText(id)) invalid(`a target id is 1-${String(MAX_APP_REF_CHARS)} characters without control characters.`);
    const board = one["board"];
    if (kind === "board-node") {
      // 节点的身份是（板，节点）：缺板、板写得不对，都是形状错，不去猜是哪一块。
      if (!shortText(board)) invalid('a "board-node" target needs "board": the id of the board the node is on.');
    } else if (board !== undefined) {
      invalid(`only a "board-node" target takes "board".`);
    }
    const target: InputTarget = kind === "board-node" ? { kind, board: board as string, id } : { kind, id };
    if (out.some((held) => held.kind === target.kind && held.id === target.id && (held.kind !== "board-node" || (target.kind === "board-node" && held.board === target.board)))) {
      invalid("targets must not repeat.");
    }
    out.push(Object.freeze(target));
  }
  return out;
}

/** 形状与按处理方式的必填。不碰这一跑的状态。 */
function parseItem(raw: unknown, offered: AcknowledgementTargets): Omit<InputHandlingItem, "targets"> & { readonly targets: readonly InputTarget[] } {
  if (!isRecord(raw)) invalid("each item is an object.");
  const input = raw["input"];
  if (typeof input !== "string" || input.length < 1) invalid("each item needs the id of the input it is about.");
  const treatment = oneOf(raw["treatment"], TREATMENTS, "treatment");
  const kind = raw["kind"] === undefined ? undefined : oneOf(raw["kind"], KINDS, "kind");
  const impacts = closedList(raw["impacts"], IMPACTS, "impacts");
  const targets = parseTargets(raw["targets"], offered);
  const note = raw["note"];
  if (note !== undefined) {
    if (typeof note !== "string" || note.trim().length < 1) invalid("note must say something.");
    if (note.length > MAX_HANDLING_NOTE_CHARS) invalid(`note takes at most ${String(MAX_HANDLING_NOTE_CHARS)} characters.`);
  }
  const has = (...kinds: readonly InputTarget["kind"][]): boolean => targets.some((one) => kinds.includes(one.kind));
  if (treatment === "not-adopted" && note === undefined) invalid('"not-adopted" needs a note saying why.');
  // 有真的东西可指时指它就行，没有时用 note 说清（模型不必为了凑必填而选错处理方式）。
  if (treatment === "new-task" && note === undefined && !has("board-node", "app-ref")) {
    const created = newTaskTargets(offered);
    invalid(`"new-task" needs a note saying what${created === undefined ? "" : `, or ${created.startsWith("a") ? "an" : "a"} ${created} target for the task already created`}.`);
  }
  if (treatment === "needs-clarification" && note === undefined && !has("pending")) {
    invalid('"needs-clarification" needs a note saying what to ask, or a pending target for the question already asked.');
  }
  if (treatment === "later-step" && note === undefined && !has("board-node", "todo", "app-ref")) {
    const later = laterStepTargets(offered);
    invalid(`"later-step" needs ${later === undefined ? "" : `a ${later} target, or `}a note saying which step.`);
  }
  if (treatment === "merged" && !targets.some((one) => one.kind === "input")) {
    invalid('"merged" needs an input target: the other input it is merged with.');
  }
  if (input.length > MAX_APP_REF_CHARS) invalid("an input id is too long.");
  return Object.freeze({
    steerId: input,
    treatment,
    ...(kind === undefined ? {} : { kind }),
    targets,
    impacts,
    ...(note === undefined ? {} : { note }),
  });
}

/**
 * 造这一跑的说明账。
 *
 * - `emit`：事件出口（Run 的事件流）。
 * - `resolveAppRef`：App 注入的解析器，已绑好这一跑的会话与 Run。**没注入时 `app-ref` 一律拒，零调用**。
 * - `limits`：提醒的两个旋钮（`config.agent.inputReminders`）。
 * - `isCancelled`：解析器等待之后这一跑被取消了就不落账。
 */
export function createInputHandling(deps: {
  readonly emit: (event: ModelEvent) => void;
  readonly resolveAppRef?: ((ref: string) => Promise<boolean>) | undefined;
  readonly limits: InputRemindersConfig;
  readonly isCancelled?: () => boolean;
  /** 这一跑的会话。板工具、`ask-user` 经 `inputRefs` 拿到的引用都盖这个，模型给不了别的会话。 */
  readonly session?: string;
  /** 这一跑当前待办清单上有哪些编号（取用时才读：清单在说明账之后才建）。没有清单就没有 `todo` 目标。 */
  readonly todoIds?: () => readonly string[];
  /** 那块板上有没有这个节点。读不到、抛错都按「没有」算。 */
  readonly nodeExists?: (board: string, node: string) => Promise<boolean>;
  /** 这个会话里有没有这个待答问题。读不到、抛错都按「没有」算。 */
  readonly pendingExists?: (id: string) => Promise<boolean>;
}): InputHandlingLedger {
  /** 收下了，还没放进上下文。 */
  const accepted = new Set<string>();
  const withdrawn = new Set<string>();
  /** 放进过上下文的，按放进去的顺序。 */
  const applied: string[] = [];
  /** 读到的：编号 → 读到它的那次调用。按读到的顺序。 */
  const read = new Map<string, string>();
  const handled = new Set<string>();
  const reminded = new Map<string, number>();
  let replyNo = 0;
  let lastReplyCall: string | undefined;
  let lastRemindedReply = -1;

  const assertRead = (id: string): void => {
    if (withdrawn.has(id)) {
      throw createPrologueError("AGENT_INPUT_NOT_READ", `Input ${id} was withdrawn; it never reached your context.`);
    }
    if (!read.has(id)) {
      throw createPrologueError(
        "AGENT_INPUT_NOT_READ",
        accepted.has(id)
          ? `Input ${id} is still queued and not in your context yet.`
          : applied.includes(id)
            ? `Input ${id} is in your context but a reply carrying it has not been kept yet; acknowledge it after your next reply.`
            : `Input ${id} is not an input of this run that you have read.`,
      );
    }
  };

  const reject = (what: string): never => {
    throw createPrologueError("AGENT_INPUT_REF_REJECTED", what);
  };
  const exists = async (look: (() => Promise<boolean>) | undefined, what: string): Promise<void> => {
    let found = false;
    try {
      found = look === undefined ? false : await look();
    } catch {
      // 读口的异常正文不交给模型：按「没有」算。
      found = false;
    }
    if (!found) reject(what);
  };
  /** todo / board-node / pending：各自的主人认不认。 */
  const checkOwnTargets = async (targets: readonly InputTarget[], bound: string | undefined): Promise<void> => {
    for (const target of targets) {
      if (target.kind === "todo") {
        const ids = deps.todoIds?.();
        if (ids === undefined) reject("This run has no todo list; remove the todo targets.");
        else if (!ids.includes(target.id)) reject(`There is no todo item "${target.id}" in this run's list.`);
      }
    }
    for (const target of targets) {
      if (target.kind === "board-node") {
        if (bound !== undefined && bound !== target.board) {
          reject(`This run works on board ${bound}; a step on board ${target.board} cannot be pointed at from here.`);
        }
        const { board, id } = target;
        await exists(deps.nodeExists === undefined ? undefined : () => deps.nodeExists!(board, id), `There is no step "${id}" on board ${board}.`);
      }
    }
    for (const target of targets) {
      if (target.kind === "pending") {
        const { id } = target;
        await exists(deps.pendingExists === undefined ? undefined : () => deps.pendingExists!(id), `There is no question "${id}" in this session.`);
      }
    }
  };

  const remindText = (ids: readonly string[]): string => {
    const shown = ids.slice(0, MAX_REMINDED_IDS).join(", ");
    const more = ids.length > MAX_REMINDED_IDS ? ` and ${String(ids.length - MAX_REMINDED_IDS)} more` : "";
    return (
      `${ids.length === 1 ? "An input" : "Inputs"} you have read ${ids.length === 1 ? "has" : "have"} not been acknowledged yet: ${shown}${more}. ` +
      "Call acknowledge-inputs to say how you understand and will handle them. " +
      "That only records your statement; it changes nothing and is not a reply to the person. " +
      "This note comes from the runtime, not from the person."
    );
  };

  /** 还欠一句说明、也还没提醒到上限的。 */
  const due = (ids: Iterable<string>): string[] =>
    [...ids].filter((id) => !handled.has(id) && (reminded.get(id) ?? 0) < deps.limits.max);

  return {
    inputRefs(ids): readonly InputPointer[] {
      if (deps.session === undefined) {
        throw createPrologueError("AGENT_INPUT_NOT_READ", "This runtime has no session for these inputs; leave the input ids out.");
      }
      for (const id of ids) assertRead(id);
      return Object.freeze(ids.map((id) => Object.freeze({ session: deps.session as string, input: id })));
    },
    noteAccepted(steerId): void {
      accepted.add(steerId);
    },
    noteWithdrawn(steerId): void {
      accepted.delete(steerId);
      withdrawn.add(steerId);
    },
    noteApplied(steerId): void {
      accepted.delete(steerId);
      if (!applied.includes(steerId)) applied.push(steerId);
    },
    noteRead(steerIds, callId): void {
      for (const id of steerIds) read.set(id, callId);
    },
    noteReplyKept(callId): void {
      replyNo += 1;
      lastReplyCall = callId;
    },

    async acknowledge(rawItems, at): Promise<string> {
      if (!Array.isArray(rawItems) || rawItems.length < 1) invalid("items must list at least one input.");
      if (rawItems.length > MAX_HANDLING_ITEMS) invalid(`items takes at most ${String(MAX_HANDLING_ITEMS)} inputs per call.`);
      const items = rawItems.map((one) => parseItem(one, at.targets));
      const named = items.map((one) => one.steerId);
      if (new Set(named).size !== named.length) invalid("an input may appear only once per call.");
      // 先核「读到没有」，再核目标——错误码因此分得开：点名的输入不对是一回事，目标不对是另一回事。
      for (const item of items) assertRead(item.steerId);
      for (const item of items) {
        for (const target of item.targets) {
          if (target.kind !== "input") continue;
          if (target.id === item.steerId) invalid("an input cannot be a target of its own acknowledgement.");
          if (!applied.includes(target.id)) invalid(`input target ${target.id} is not an input of this run that is in your context.`);
        }
      }
      /*
       * 这一轮未放行的目标种类（没注入解析器的 app-ref、名单里没有任务图工具的 board-node、或显式关闭的 todo）：
       * 不去问谁、不读清单，整笔拒。默认 todo 静态放行，不存在的 todo id 由下方 `checkOwnTargets` 逐项拒掉。
       */
      const kinds = new Set(items.flatMap((one) => one.targets.map((t) => t.kind)));
      if (kinds.has("app-ref") && !at.targets.appRef) reject(NO_APP_REFS);
      if (kinds.has("board-node") && !at.targets.boardNode) {
        reject("This run lists no task-board tool, so it has no step to point at; remove the board-node targets.");
      }
      if (kinds.has("todo") && !at.targets.todo) {
        reject("This turn lists no update-todo tool and this run's todo list was empty, so it has no item to point at; remove the todo targets.");
      }
      // 任务图节点、待办、问题：都是这个 SDK 自己的事实，先于问 App 核。每个不同的目标只读一次，不跨调用缓存。
      await checkOwnTargets(items.flatMap((one) => one.targets), at.binding?.board);
      // app-ref 最后问：前面任何一项不过，就不白叫 App 一次。每个不同的引用只问一次，不跨调用缓存。
      const refs = [...new Set(items.flatMap((one) => one.targets.filter((t) => t.kind === "app-ref").map((t) => t.id)))];
      if (refs.length > 0) {
        if (deps.resolveAppRef === undefined) {
          throw createPrologueError("AGENT_INPUT_REF_REJECTED", NO_APP_REFS);
        }
        for (const ref of refs) {
          let known = false;
          try {
            known = await deps.resolveAppRef(ref);
          } catch {
            // 解析器的异常正文不交给模型：按「不认」算。
            known = false;
          }
          if (!known) throw createPrologueError("AGENT_INPUT_REF_REJECTED", `The app does not recognise the reference "${ref}".`);
        }
      }
      if (deps.isCancelled?.() === true) {
        throw createPrologueError("CANCELLED", "The run was cancelled before the acknowledgement was recorded.");
      }
      deps.emit({
        type: "inputs-acknowledged",
        ...(lastReplyCall === undefined ? {} : { callId: lastReplyCall }),
        ...(at.toolCallId === undefined ? {} : { toolCallId: at.toolCallId }),
        items: Object.freeze(items),
      });
      for (const item of items) handled.add(item.steerId);
      return (
        `Recorded your statement for ${items.map((one) => `${one.steerId} (${one.treatment})`).join(", ")}. ` +
        "This is your declaration, not a record that anything happened."
      );
    },

    reminder(): string | undefined {
      if (deps.limits.max < 1 || lastRemindedReply === replyNo) return undefined;
      const ids = due(read.keys());
      if (ids.length < 1) return undefined;
      for (const id of ids) reminded.set(id, (reminded.get(id) ?? 0) + 1);
      lastRemindedReply = replyNo;
      return remindText(ids);
    },

    holdFinish(): string | undefined {
      if (!deps.limits.holdFinish || deps.limits.max < 1) return undefined;
      // 这段将要留下的回复也会读到已放进上下文的那几条：把它们算上。
      const ids = due([...read.keys(), ...applied.filter((id) => !read.has(id))]);
      if (ids.length < 1) return undefined;
      for (const id of ids) reminded.set(id, (reminded.get(id) ?? 0) + 1);
      return remindText(ids);
    },
  };
}

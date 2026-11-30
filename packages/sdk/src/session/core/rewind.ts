import {
  createPrologueError,
  type ClockReading,
  type ExactRef,
} from "../../kernel/core/index.js";
import type { CheckpointSummary, RewindPreview } from "../../host/core/index.js";
import type { ModelEvent, ModelMessage } from "../../model/core/index.js";

/**
 * 回到**某一条已有的用户消息**那一刻：它之后的对话从模型视野里拿掉，
 * 工作区回到那时候的样子。
 *
 * **这不是分叉**——分叉是另开一条，回退是这一条往回走。
 *
 * **人发起。** 模型不能自己回退，那等于让它抹掉自己刚做过的事。
 */

/** 回到哪一条。**只能是一条用户消息。** */
export interface RewindTarget {
  readonly run: ExactRef<"run">;
  /** 那条消息在这本账里的序号。 */
  readonly seq: number;
}

/**
 * 回退回到哪一层。`conversation-and-files`（缺省）：对话视野和工作区一起回；`conversation-only`：只把对话
 * 视野拿回那一刻，工作区不碰——人自己决定文件留着现在的样子。
 */
export type RewindScope = "conversation-only" | "conversation-and-files";

export interface RewindPlan {
  readonly target: RewindTarget;
  readonly scope: RewindScope;
  /** 那一刻，按 Host 的钟。检查点按它挑。 */
  readonly atMs: number;
  /** 会从视野里拿掉几条消息。 */
  readonly droppedMessages: number;
  /** 会从视野里拿掉几次 Run。 */
  readonly droppedRuns: number;
  /**
   * 要恢复的文件，以及每个文件**回退之后会变成哪一版**。
   *
   * 两个字段都是 Host 算的**摘要**，不是正文：一份预览要能在界面上
   * 摊开给人看，而把整棵工作区的正文塞进去正好办不到这件事。要看
   * 具体差在哪，拿摘要去问工作区。
   *
   * 同一个文件被改过好几次时，取的是**最早那一版**——回退回的是那一
   * 刻的样子，不是上一次改动之前的样子。
   */
  readonly files: readonly {
    readonly path: string;
    /** 盘上现在那一份的摘要。文件不存在时 `undefined`。 */
    readonly current: string | undefined;
    /** 回退之后那一份的摘要。当时不存在则 `undefined`（回退＝删掉）。 */
    readonly restored: string | undefined;
  }[];
  /**
   * 要按倒序应用的那几个检查点，**新的在前**。
   *
   * 倒着应用，同一个文件上更早的那一版就会盖掉更晚的那一版，最后落到
   * 「那一刻的样子」。顺着应用的话，最后落下的是最近一次改动之前的
   * 样子——那不是人要回的地方。
   */
  readonly checkpoints: readonly { readonly checkpointId: string; readonly fingerprint: string }[];
  /** 回退之后模型该看到的那段历史。**给调用方拿去开下一轮。** */
  readonly view: readonly ModelMessage[];
}

/** 一次回退的回执。 */
export interface RewindReceipt {
  readonly target: RewindTarget;
  /** 真的落回盘上的那些路径。 */
  readonly restored: readonly string[];
  readonly view: readonly ModelMessage[];
}

/** 这一段历史里，Session 这一侧看得见的那几本账。 */
export interface LedgerSlice {
  readonly run: ExactRef<"run">;
  readonly events: readonly ModelEvent[];
}

/**
 * 工作区那一侧要用到的三件事。
 *
 * **只要这三样。** Session 不认识工作区——按 §3.6，跨模块只走窄口。
 */
export interface RewindWorkspacePort {
  checkpoints(sessionId?: string): Promise<readonly CheckpointSummary[]>;
  previewRewind(checkpointId: string): Promise<RewindPreview>;
  rewind(
    checkpointId: string,
    now: ClockReading,
    expectPreview?: string,
  ): Promise<{ readonly restored: readonly string[] }>;
}

/** 一本账里的一条事件变成模型看得见的一条消息。不是消息就是 `undefined`。 */
function asMessage(event: ModelEvent): ModelMessage | undefined {
  if (event.type === "prompt") {
    return { role: event.role, text: event.text };
  }
  if (event.type === "text-delta") {
    return { role: "assistant", text: event.text };
  }
  return undefined;
}

/**
 * 排一次回退。**只看，不动任何东西。**
 *
 * 先说清将从视野里拿掉几轮、工作区将恢复哪些文件——人是照着这一份
 * 按的确认。
 */
export async function planRewind(input: {
  /** 这条会话所有已终态的账，**按发生顺序**。 */
  readonly ledgers: readonly LedgerSlice[];
  readonly sessionId: string;
  readonly target: RewindTarget;
  /** 缺省 `conversation-and-files`。 */
  readonly scope?: RewindScope;
  /** `conversation-and-files` 时必须给；`conversation-only` 不碰工作区。 */
  readonly workspace?: RewindWorkspacePort;
}): Promise<RewindPlan> {
  const scope = input.scope ?? "conversation-and-files";
  const at = input.ledgers.findIndex((one) => one.run.id === input.target.run.id);
  if (at < 0) {
    throw createPrologueError(
      "SESSION_REWIND_TARGET_INVALID",
      "That run is not part of this session's committed history.",
    );
  }
  const anchor = input.ledgers[at]!.events[input.target.seq];
  if (anchor?.type !== "prompt" || anchor.role !== "user") {
    /*
     * **只能选用户消息。**
     *
     * 选在模型说到一半的地方，回退之后那一轮就成了「问了一半」——
     * 下一次请求会带着一个没有对应提问的半截回答。
     */
    throw createPrologueError(
      "SESSION_REWIND_TARGET_INVALID",
      "A rewind may only target an existing user message.",
    );
  }

  const view: ModelMessage[] = [];
  let droppedMessages = 0;
  for (const [index, slice] of input.ledgers.entries()) {
    for (const [seq, event] of slice.events.entries()) {
      const message = asMessage(event);
      if (message === undefined) {
        continue;
      }
      // 目标那一条**留着**：人要回到「说这句话的那一刻」，
      // 而那一刻这句话已经说出口了。
      if (index > at || (index === at && seq > input.target.seq)) {
        droppedMessages += 1;
      } else {
        view.push(message);
      }
    }
  }

  /*
   * 那一刻之后打的检查点，全都要回。
   *
   * 一个检查点只盖它那一次改动碰过的路径，所以只回最早那一个的话，
   * 后面几次改过的文件会原封不动留在盘上——而人以为整个工作区都回
   * 去了。
   *
   * **按 Run 挑，不按时刻。** 目标那条消息是它那本账的开头，所以
   * 「那一刻之后」正好等于「这一条以及后面几条 Run 打的」。时刻做不了
   * 这件事：一次提问和紧接着的一次写落在同一毫秒里是常事，那时先后
   * 根本分不出来，回退会停在中间某一版上而人以为回到头了。
   *
   * 不属于任何一次 Run 的检查点（App 自己改的文件）**不碰**：它们不是
   * 这场对话的一部分，把人手工改的东西一起推掉是另一回事。
   */
  if (scope === "conversation-only") {
    return Object.freeze({
      target: input.target,
      scope,
      atMs: anchor.atMs,
      droppedMessages,
      droppedRuns: input.ledgers.length - at - 1,
      files: Object.freeze([]),
      checkpoints: Object.freeze([]),
      view: Object.freeze(view),
    });
  }
  const workspace = input.workspace;
  if (workspace === undefined) {
    throw createPrologueError("ROOT_NOT_FOUND", "Rewinding files needs an authorized workspace root.");
  }
  const after = new Set(input.ledgers.slice(at).map((one) => one.run.id));
  const listed = await workspace.checkpoints(input.sessionId);
  // 合同说 `listCheckpoints` 早的在前，所以倒过来就是新的在前。
  const since = listed.filter((one) => one.runId !== undefined && after.has(one.runId)).reverse();

  const checkpoints: { checkpointId: string; fingerprint: string }[] = [];
  /** path → 回退之后那一版。**倒着走，所以后写的是更早那一版。** */
  const restored = new Map<string, { current: string | undefined; restored: string | undefined }>();
  for (const one of since) {
    /*
     * 预览取不到就是**整体失败**。
     *
     * 不悄悄退成「只回对话不回文件」——那会让模型对着不存在的代码说话，
     * 而它自己完全看不出这件事。只回对话要人显式选 `conversation-only`。
     */
    const preview = await workspace.previewRewind(one.checkpointId);
    checkpoints.push({ checkpointId: one.checkpointId, fingerprint: preview.fingerprint });
    for (const file of preview.files) {
      const held = restored.get(file.path);
      restored.set(file.path, {
        // 盘上现在是哪一版：**第一次见到的那个**才是现状，
        // 后面几个检查点记的是更早的中间态。
        current: held === undefined ? file.current : held.current,
        restored: file.restored,
      });
    }
  }

  return Object.freeze({
    target: input.target,
    scope,
    atMs: anchor.atMs,
    droppedMessages,
    droppedRuns: input.ledgers.length - at - 1,
    files: Object.freeze(
      [...restored.entries()].map(([path, one]) =>
        Object.freeze({ path, current: one.current, restored: one.restored }),
      ),
    ),
    checkpoints: Object.freeze(checkpoints),
    view: Object.freeze(view),
  });
}

/**
 * 真回退。
 *
 * **走同一条副作用链**（预览 → 批准 → 回执）——回退本身也是一次受控
 * 动作，不是一次绕过门的内部操作。删掉一整天的改动比写一个文件更该
 * 让人看一眼。
 *
 * 检查点在中途没了就抛，**已经落回去的那些留在盘上**：这一步是可以
 * 重放的（同一个检查点回两次结果一样），所以重来一次会把剩下的补完
 * ——比在半路上「回滚这次回滚」实在得多，那需要另一套快照。
 */
export async function applyRewind(input: {
  readonly plan: RewindPlan;
  /** 计划里有检查点时必须给。 */
  readonly workspace?: RewindWorkspacePort;
  readonly now: ClockReading;
  /**
   * 显式可选：预览之后文件又被改过也照样回退（不报 `CHECKPOINT_STALE`）。会盖掉预览之后的那些改动，
   * 所以只给人看过并选了「仍然回退」的那一次用；缺省不开。
   */
  readonly force?: boolean;
}): Promise<RewindReceipt> {
  const restored: string[] = [];
  if (input.plan.checkpoints.length > 0) {
    const workspace = input.workspace;
    if (workspace === undefined) {
      throw createPrologueError("ROOT_NOT_FOUND", "Rewinding files needs an authorized workspace root.");
    }
    /*
     * **先把所有指纹核一遍，再动第一个字节。**
     *
     * 人是照着那份预览按的确认；预览之后外面又改过的话，这次确认针对的
     * 是一份已经不存在的现状，按下去会把别人的改动悄悄盖掉。
     *
     * 核在前面而不是逐个带 `expectPreview` 下去：这一串回退**自己就在
     * 改盘**，第一个应用完，后面那几个的指纹必然对不上——那时报「外面
     * 改过了」纯属自己吓自己，而且会停在一个回了一半的工作区上。
     */
    if (input.force !== true) {
      for (const one of input.plan.checkpoints) {
        const now = await workspace.previewRewind(one.checkpointId);
        if (now.fingerprint !== one.fingerprint) {
          throw createPrologueError(
            "CHECKPOINT_STALE",
            "The files changed since that rewind was previewed; nothing was written. Preview again.",
          );
        }
      }
    }
    for (const one of input.plan.checkpoints) {
      const receipt = await workspace.rewind(one.checkpointId, input.now);
      for (const path of receipt.restored) {
        if (!restored.includes(path)) {
          restored.push(path);
        }
      }
    }
  }
  return Object.freeze({
    target: input.plan.target,
    restored: Object.freeze(restored),
    view: input.plan.view,
  });
}

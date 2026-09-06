import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import type { PrologueHost } from "../../host/core/index.js";
import type {
  ModelEvent,
  ResourceBinding,
  SelectAdapter,
  StartRunInput,
  UsageLedger,
} from "../../model/core/index.js";
import type { BoundAttachments } from "../../resource/core/index.js";
import { assertAssembled, type AssembledModules, type ScopedStorage } from "../../runtime/core/index.js";
import {
  assertSummaryIsBounded,
  selectInheritedRuns,
  type ForkInput,
  type ForkReceipt,
} from "./fork.js";
import { buildExport, readExport, serializeEvents, type SessionExport } from "./export.js";
import { startRun, type Run, type RunDriver, type TerminalRunState } from "./run.js";

// 终态那几个值也从这一册转出去：接终态回调的人要拿它做全表。
export type { TerminalRunState };
import {
  assertObjective,
  type ObjectiveInput,
  type SessionObjective,
} from "./objective.js";
import {
  applyMetadataPatch,
  EMPTY_METADATA,
  type SessionMetadata,
  type SessionMetadataPatch,
} from "./metadata.js";
import {
  readLedger,
  runRecordId,
  RUN_KIND,
  secureBodyFor,
  SESSION_KIND,
  type Persisted,
} from "./records.js";

/** 一次回退发生过的事实。 */
export interface SessionRewind {
  readonly runId: string;
  readonly seq: number;
  readonly atMs: number;
  readonly restored: readonly string[];
}

/**
 * - `active`：能开 Run。
 * - `archived`：墓碑。**可以再恢复成活跃**——归档不是删除。
 * - `purged`：按密钥作废，正文再也读不出来。
 */
export type SessionState = "active" | "archived" | "purged";

/** 清除前的预览。**过期预览不能拿来真删**，所以它带着当时的版本。 */
export interface PurgePreview {
  readonly sessionRef: ExactRef<"session">;
  /** 会一起作废的已终态 Run 数。 */
  readonly runs: number;
  /**
   * 会跟着一起作废的资源份数。
   *
   * **人要决定的是「这一下会毁掉多少东西」**，而 Run 数说不全这件事：
   * 一次 Run 可能挂着几十份资源正文。
   */
  readonly resources: number;
  /**
   * 这一下要不要毁钥。
   *
   * 落盘的 Session 是**按密钥作废**的——毁了就再也读不出来，和「删了一条
   * 记录」不是一回事。临时 Session 本来就没落盘，所以不毁钥。
   */
  readonly destroysKey: boolean;
  /** 预览时这条记录的版本。真删时版本变了就作废。 */
  readonly atVersion: number;
}

/** 一条已被接受、还没进下一轮的注入。 */
export interface Injection {
  readonly envelope: ExactRef<"envelope">;
  readonly from: ExactRef<"session">;
  readonly text: string;
}

export interface InjectionReceipt {
  readonly envelope: ExactRef<"envelope">;
  /** 它会进哪一轮之前——也就是这条 Session 接下来的第几次 Run。 */
  readonly beforeRun: number;
}

/** 目录里的一条。**只给事实，不给正文**。 */
export interface SessionSummary {
  readonly ref: ExactRef<"session">;
  readonly state: SessionState;
  /** 这条上已终态的 Run 数。 */
  readonly runs: number;
  /**
   * App 自己写下的那几样标记。**不含对话正文。**
   *
   * 隐私开关不在这里：它是这条会话怎么发事件的事，不是目录里的一栏。
   */
  readonly tags: readonly string[];
  readonly favorite: boolean;
  readonly title: string | undefined;
}

export interface SessionPage {
  readonly sessions: readonly SessionSummary[];
  /** 还有下一页时给游标；没有就是没有。 */
  readonly cursor: string | undefined;
}

export interface Session {
  readonly ref: ExactRef<"session">;
  readonly state: SessionState;
  /** 临时 Session 不落盘，**不承诺跨进程**。 */
  readonly ephemeral: boolean;
  startRun(input: StartRunInput, drive?: RunDriver): Promise<Run>;
  /**
   * 已终态的 Run 按精确引用回放。**Provider 调用次数为零**——
   * 回放读的是事件账，不是再打一次模型。
   *
   * 事件账落盘，所以**重启之后仍然回放得出来**。
   */
  replay(runRef: ExactRef<"run">): Promise<readonly ModelEvent[]>;
  /** 这条 Session 上已终态的 Run。分叉选锚点、导出都要它。 */
  terminalRuns(): Promise<readonly ExactRef<"run">[]>;
  /** 接一本已终态事件账。分叉和导入用；**不是给业务代码伪造历史的口子**。 */
  adoptRun(runRef: ExactRef<"run">, events: readonly ModelEvent[]): Promise<void>;
  /**
   * 从已提交历史分出一条旁路。
   *
   * **打开中的批准、密钥、授权根能力、正在跑的回合都不跟着走**——
   * 新线看不到父线还没批的那次写文件。
   */
  fork(input: ForkInput): Promise<{ readonly session: Session; readonly receipt: ForkReceipt }>;
  /** 打成一个**已脱敏**的包：没有密钥，没有裸路径。SDK 只给包，不上传。 */
  exportPackage(): Promise<SessionExport>;
  archive(): Promise<void>;
  restore(): Promise<void>;
  /**
   * 收下一封已被接受的注入信，进**下一轮**的上下文。
   *
   * 三条：
   *   · 走 Session **唯一的写入口**——不直写事件账，也不另开一本。
   *   · 进去的是**数据**，来源是 `cross-session`。从别的会话来的字不该
   *     以指令身份进模型（见 `context/untrusted`）。
   *   · **要被接受才算进去。** 光发一封信不算——那封信在投递箱里，
   *     收件 Session 的下一轮里还没有它。
   *
   * 返回一个回执：这一条什么时候进的、进的是哪一轮之前。
   */
  acceptInjected(input: {
    readonly envelope: ExactRef<"envelope">;
    readonly from: ExactRef<"session">;
    readonly text: string;
  }): Promise<InjectionReceipt>;
  /** 还没被下一轮带走的注入条目。**空就是空。** */
  pendingInjections(): Promise<readonly Injection[]>;
  /**
   * 给人用的元数据：标签、收藏、标题、隐私开关。**跨重启还在。**
   *
   * 只给事实，**界面怎么画归 App**。
   */
  /**
   * 这条会话被回退过几次，按发生顺序。**空就是没回退过。**
   *
   * 回退删的是视野不是历史，所以 `replay` 仍然给整本账；这几条是
   * 「视野为什么比账短」的答案。
   */
  rewinds(): Promise<readonly SessionRewind[]>;
  /**
   * 记一笔「回退发生过」。**装配根用的**——它手上同时有会话和工作区，
   * 而 Session 不认识工作区。不是给业务代码伪造历史的口子。
   */
  noteRewound(input: SessionRewind): Promise<void>;
  /**
   * 这条会话上登记的目标。**没有就是没有**——没登记时循环照常收工。
   */
  objective(): Promise<SessionObjective | undefined>;
  /**
   * 登记一个「干到做成为止」的目标。**人登记**。
   *
   * 目标还活着的时候，循环不许自然收工——模型说「我做完了」不算数，
   * 得按证据关掉。
   */
  setObjective(input: ObjectiveInput): Promise<SessionObjective>;
  /**
   * 换一份目标状态。**装配根用的**——循环每一轮判完把新的写回来。
   * 人要关掉目标走 `closeObjective`。
   */
  noteObjective(next: SessionObjective): Promise<void>;
  /**
   * 人把目标关掉。**模型关不了**——它可以提议，但自己关等于让它给
   * 自己判及格。
   */
  closeObjective(): Promise<void>;
  metadata(): Promise<SessionMetadata>;
  /**
   * 改元数据。没给的那几样保持原样，不是清空。
   *
   * **App 写，模型写不了**——让模型给自己打标签或收藏，等于让它影响
   * 人下次检索时看到什么。
   */
  updateMetadata(patch: SessionMetadataPatch): Promise<SessionMetadata>;
  previewPurge(): Promise<PurgePreview>;
  purge(preview: PurgePreview): Promise<void>;
}

export interface SessionDeps {
  readonly host: PrologueHost;
  readonly assembled: AssembledModules;
  readonly store: ScopedStorage;
  readonly track: (run: Run) => void;
  /** 分支摘要留多长。装配根按 `config.session.branchSummaryChars` 发下来。 */
  readonly branchSummaryChars: number;
  /**
   * 生成分支摘要的那个人。**由装配给**（和压缩共用一个槽）——
   * 写摘要要么调模型、要么按规则截，两样都是产品判断。
   *
   * 不给就是不生成：分叉照常进行，回执里标明没有摘要。
   */
  readonly summariseBranch?: (input: {
    readonly older: readonly { readonly role: string; readonly text: string }[];
  }) => Promise<string>;
  readonly newId: () => string;
  /**
   * 事件账落盘失败时叫一声。
   *
   * 落盘是异步的、事件是同步发的，所以这一条只能事后报。**不能悄悄吞掉**
   * ——那等于「回放不了但没人知道」。
   */
  readonly onLedgerFailure?: (runRef: ExactRef<"run">, error: unknown) => void;
  /**
   * 一次 Run 走到终态了。
   *
   * **每次终态恰好一遍**：取消那条路不经过循环的正常出口，所以这一
   * 处（而不是循环里）才是唯一走得全的地方。完成通知接在它上面。
   *
   * 不给就是没人听——Session 不替 App 决定要不要通知。
   */
  readonly onRunSettled?: (input: {
    readonly sessionRef: ExactRef<"session">;
    readonly runRef: ExactRef<"run">;
    /** 停在哪一种终态。**Run 的状态机说的**，不是从事件里猜的。 */
    readonly state: TerminalRunState;
    readonly events: readonly ModelEvent[];
  }) => void;
  /** 装配好的协议名单。Session 不认识具体协议，只负责把它传下去。 */
  readonly selectAdapter: SelectAdapter;
  /** 资源绑定的解析器（含血缘核对）。Session 同样只是传下去。 */
  readonly bindAttachments: (bindings: readonly ResourceBinding[], nowMs: number) => BoundAttachments;
  readonly assertBindable: (binding: ResourceBinding) => void;
  /** 跨次预算。整个 Runtime 一本账——每条 Session 一本就没有「跨次」了。 */
  readonly usage: UsageLedger;
}


/**
 * 唯一的 Session 工厂。新建和重开走同一条路，区别只在起始版本与状态——
 * 持久化逻辑因此只有一份。
 */
/** 盘上那份变成内存里那份。缺字段就是**默认值**，不是「坏了」。 */
function metadataFrom(held: Persisted["meta"]): SessionMetadata {
  if (held === undefined) {
    return EMPTY_METADATA;
  }
  return Object.freeze({
    tags: Object.freeze([...(held.tags ?? [])]),
    favorite: held.favorite ?? false,
    title: held.title,
    privacy: held.privacy ?? false,
  });
}

function makeSession(
  deps: SessionDeps,
  seed: {
    readonly id: string;
    readonly state: SessionState;
    readonly version: number;
    readonly ephemeral: boolean;
    readonly runs: readonly string[];
    readonly meta: SessionMetadata;
  },
): Session {
  const ref = mintRef("session", seed.id);
  // 进程内的一份快取。**真值在盘上**——这里只是省一次读。
  const terminal = new Map<string, readonly ModelEvent[]>();
  /**
   * 已被接受、还没进下一轮的注入条目。
   *
   * 放在这里而不是直接写进事件账：**注入要进的是「下一轮模型看见什么」**，
   * 那是上下文，不是历史。写进账里等于伪造一条从没发生过的回合。
   */
  let runCount = seed.runs.length;
  // 已终态 Run 的落盘顺序。分叉锚点和导出都按它走。
  const order: string[] = [...seed.runs];
  let state = seed.state;
  let version = seed.version;

  /**
   * 临时 Session 的注入队列。
   *
   * 它本来就不落盘，所以只能放在进程内——和它「不承诺跨进程」那条一致。
   */
  const ephemeralInjected: { envelope: string; from: string; text: string }[] = [];

  /** 读这条 Session 现在挂着的注入。落盘的那种从盘上读，**不吃闭包里的旧值**。 */
  const readInjected = async (): Promise<
    readonly { envelope: string; from: string; text: string }[]
  > => {
    if (seed.ephemeral) {
      return [...ephemeralInjected];
    }
    const record = await deps.store.get({ kind: SESSION_KIND, id: seed.id });
    const held = record?.metadata as unknown as Persisted | undefined;
    return held?.injected ?? [];
  };

  /**
   * **落盘只有这一条路。**
   *
   * 这条记录上挂着状态、Run 目录、注入队列和元数据四样，而每一次写
   * 只改其中一样。以前三个写入点各自把整份重建一遍，于是每加一个
   * 字段就要记得在三处都带上它——漏一处的后果是「改了状态，标签
   * 没了」，而那种丢失事后根本看不出是谁弄的。
   *
   * 这里先读回当前那份，只覆盖 `patch` 点到的字段，剩下的原样带走。
   */
  const commitPersisted = async (patch: Partial<Persisted>): Promise<void> => {
    const current = await deps.store.get({ kind: SESSION_KIND, id: seed.id });
    const held = current?.metadata as unknown as Persisted | undefined;
    const record = await deps.store.commit({
      kind: SESSION_KIND,
      id: seed.id,
      expectedVersion: current?.version ?? version,
      metadata: {
        /*
         * **整份原样带走，再盖上要改的那几个。**
         *
         * 不逐个字段列：列过一次就漏过一次——`objective` 就是这么丢的，
         * 一次 Run 走到终态会写一下状态，而那一下把目标抹了。字段还会
         * 再加，而每加一个都记得回来补一行这件事是靠不住的。
         */
        ...held,
        state: held?.state ?? state,
        runs: held?.runs ?? [...order],
        injected: held?.injected ?? [],
        ...patch,
      } satisfies Persisted as unknown as Record<string, unknown>,
      // 状态变更保留加密体；只有清除才作废它。
      secureBody: secureBodyFor(seed.id),
    });
    version = record.version;
  };

  const writeInjected = async (
    next: readonly { envelope: string; from: string; text: string }[],
  ): Promise<void> => {
    if (seed.ephemeral) {
      ephemeralInjected.length = 0;
      ephemeralInjected.push(...next);
      return;
    }
    await commitPersisted({ injected: [...next] });
  };

  const persist = async (next: SessionState): Promise<void> => {
    if (!seed.ephemeral) {
      // Run 目录也一起写回：终态那一笔正是靠它记下去的。
      await commitPersisted({ state: next, runs: [...order] });
    }
    state = next;
  };

  /**
   * 元数据的进程内一份。
   *
   * 隐私开关要**逐条事件同步读**——每条事件回盘上问一次是不可能的。
   * 所以它的作用域是「本进程这一次」：别的进程改了开关，这一份要等
   * 下次 `open` 才看得见。写这一侧仍然以盘上那份为准。
   */
  let meta: SessionMetadata = seed.meta;

  /** 临时 Session 的回退记录。它本来就不落盘。 */
  const ephemeralRewinds: SessionRewind[] = [];
  /** 临时 Session 的目标。同上。 */
  let ephemeralObjective: SessionObjective | undefined;

  /**
   * 一条 Run 走到终态：**先把事件账落盘，再记进目录**。
   *
   * 反过来会留下「目录里有、账上没有」的悬挂——重启后回放会找不到东西，
   * 而调用方以为它在。
   */
  const recordTerminal = async (runId: string, events: readonly ModelEvent[]): Promise<void> => {
    terminal.set(runId, events);
    if (seed.ephemeral) {
      // 临时 Session 不落盘，**也不承诺跨进程**。
      order.push(runId);
      return;
    }
    await deps.store.commit({
      kind: RUN_KIND,
      id: runRecordId(seed.id, runId),
      expectedVersion: 0,
      metadata: { sessionId: seed.id, runId },
      // 事件里有模型说的话。**进加密体**，不明文躺在盘上。
      secureBody: new TextEncoder().encode(serializeEvents(events)),
    });
    order.push(runId);
    await persist(state);
  };

  const assertActive = (): void => {
    if (state !== "active") {
      throw createPrologueError(
        "SESSION_NOT_ACTIVE",
        `This session is ${state}; only an active session can start or replay work.`,
      );
    }
  };

  const assertNotPurged = (what: string): void => {
    if (state === "purged") {
      // 清除是按密钥作废，回不来。不能假装成功。
      throw createPrologueError("SESSION_NOT_ACTIVE", `A purged session cannot be ${what}.`);
    }
  };

  return {
    ref,
    get state() {
      return state;
    },
    ephemeral: seed.ephemeral,

    async acceptInjected(input: {
      envelope: ExactRef<"envelope">;
      from: ExactRef<"session">;
      text: string;
    }): Promise<InjectionReceipt> {
      assertActive();
      const held = await readInjected();
      // 同一封信只收一次。重复接受不该让同一段话进两遍。
      if (!held.some((one) => one.envelope === input.envelope.id)) {
        await writeInjected([
          ...held,
          { envelope: input.envelope.id, from: input.from.id, text: input.text },
        ]);
      }
      return { envelope: input.envelope, beforeRun: runCount + 1 };
    },

    async pendingInjections(): Promise<readonly Injection[]> {
      return (await readInjected()).map((one) => ({
        envelope: mintRef("envelope", one.envelope),
        from: mintRef("session", one.from),
        text: one.text,
      }));
    },

    async startRun(start: StartRunInput, drive?: RunDriver): Promise<Run> {
      assertActive();
      assertAssembled(deps.assembled, "model", "Starting a model run");
      // 带授权根就是 Agent 那条路：要装了 Agent 和工作区才有。
      // 未装配时这里失败，出网和读盘次数都为零。
      if (start.rootRef !== undefined) {
        assertAssembled(deps.assembled, "agent", "Running an Agent over a project");
        assertAssembled(deps.assembled, "workspace", "Reading a project");
      }
      /*
       * 把已接受的注入放到这一轮**最前面**，而且标成 `cross-session`
       * 那一类的数据——从别的会话来的字排在指令之后、不以指令身份进模型。
       *
       * 带走就清掉：注入是**一次性**进下一轮，不是每一轮都重放一遍。
       */
      const carried = await readInjected();
      if (carried.length > 0) {
        // 带走就清掉：注入是**一次性**进下一轮，不是每轮重放一遍。
        await writeInjected([]);
      }
      const withInjections: StartRunInput =
        carried.length === 0
          ? start
          : {
              ...start,
              messages: [
                ...carried.map((one) => ({
                  role: "user" as const,
                  text: `<injected from="${one.from}">\n${one.text}\n</injected>`,
                })),
                ...start.messages,
              ],
            };
      runCount += 1;
      // **时刻由 Host 的钟说了算。** 回退要拿这一刻去对检查点，
      // 而 JS 自己那个钟在别的进程眼里不算数。
      const startedAtMs = (await deps.host.readClock()).wallTimeMs;
      const run = startRun({
        startedAtMs,
        host: deps.host,
        start: withInjections,
        runRef: mintRef("run", deps.newId()),
        selectAdapter: deps.selectAdapter,
        bindAttachments: deps.bindAttachments,
        assertBindable: deps.assertBindable,
        usage: deps.usage,
        // 逐条事件现读，所以给的是取值的方法，不是开跑时的那个值。
        privacy: () => meta.privacy,
        onTerminal: (runId, events, state) => {
          // 落盘是异步的，而事件是同步发出来的。失败要看得见——
          // 悄悄吞掉就等于「回放不了但没人知道」。
          void recordTerminal(runId, events).catch((error: unknown) => {
            deps.onLedgerFailure?.(mintRef("run", runId), error);
          });
          /*
           * **终态告诉 App。**
           *
           * 接在这里而不是在循环里：这一处每次终态**恰好走一遍**——
           * 取消那条路不经过循环的正常出口，接在循环上会漏掉它。
           *
           * 通知发不出去不改 Run 的终态，那一条在通知器自己那侧兜着；
           * 这里连 `await` 都不用等——等它的话，一个慢落点会把「这一
           * 跑结束了」这件事拖住。
           */
          void deps.onRunSettled?.({
            // **会话身份从这儿带过去**：装配根那一份 deps 是所有会话
            // 共用的，它自己认不出这一条是哪一个。
            sessionRef: mintRef("session", seed.id),
            runRef: mintRef("run", runId),
            state,
            events,
          });
        },
        ...(drive === undefined ? {} : { drive }),
      });
      deps.track(run);
      return run;
    },

    async terminalRuns(): Promise<readonly ExactRef<"run">[]> {
      assertActive();
      return order.map((runId) => mintRef("run", runId));
    },

    async fork(input: ForkInput): Promise<{ readonly session: Session; readonly receipt: ForkReceipt }> {
      assertActive();
      const committed = order.map((runId) => mintRef("run", runId));
      const inherited = selectInheritedRuns({ committed, fork: input });
      /*
       * 摘要有两种来源：调用方自己给一段，或者**让引擎生成**。
       *
       * 生成要有摘要器。没装、或者生成挂了，都是「这一次没有摘要」
       * ——**不带着半份父对话冒充摘要**：半份对话看起来像摘要，而
       * 新线会照着它干活。
       */
      let summary = input.summary === undefined ? undefined : input.summary;
      if (summary === undefined && input.summarise === true && deps.summariseBranch !== undefined) {
        const older: { role: string; text: string }[] = [];
        for (const runRef of committed) {
          for (const event of await this.replay(runRef)) {
            if (event.type === "text-delta") {
              older.push({ role: "assistant", text: event.text });
            }
            if (event.type === "tool-result") {
              older.push({ role: "tool", text: `${event.name}: ${event.text}` });
            }
          }
        }
        if (older.length > 0) {
          try {
            /*
             * 生成出来的**也要过上界**，而且**超了按「这次没有摘要」
             * 算**，不是让整次分叉失败。
             *
             * 超界是摘要器的毛病；让用户的分叉因为插件的毛病而做不成，
             * 罚错了人。调用方自己写的那一段不一样——那是调用方的错，
             * 要当面报（见下面那一句）。
             */
            summary = assertSummaryIsBounded(
              await deps.summariseBranch({ older }),
              deps.branchSummaryChars,
            );
          } catch {
            // 生成挂了、或者生成出来的太长，都是「这一次没有摘要」。
            // **不编一段，也不带着半份父对话冒充摘要。**
            summary = undefined;
          }
        }
      }
      // 调用方自己给的那一段超界是**调用方的错**，当面报。
      summary =
        input.summary === undefined
          ? summary
          : assertSummaryIsBounded(input.summary, deps.branchSummaryChars);

      const child = await createSession(deps, { ephemeral: seed.ephemeral });
      // **只搬已提交的事件账。** 打开中的批准、密钥、授权根能力和正在跑的
      // 回合根本不在候选里——候选只有已终态的 Run。
      for (const runRef of inherited) {
        const events = await this.replay(runRef);
        await child.adoptRun(runRef, events);
      }
      return {
        session: child,
        receipt: {
          session: child.ref,
          parent: ref,
          inheritance: input.inheritance,
          inherited,
          summary,
        },
      };
    },

    /** 把一本已终态事件账接过来。**只在分叉和导入时用。** */
    async adoptRun(runRef: ExactRef<"run">, events: readonly ModelEvent[]): Promise<void> {
      await recordTerminal(runRef.id, events);
    },

    async exportPackage(): Promise<SessionExport> {
      assertActive();
      const runs: { runId: string; events: readonly ModelEvent[] }[] = [];
      for (const runId of order) {
        runs.push({ runId, events: await this.replay(mintRef("run", runId)) });
      }
      return buildExport({ sessionId: seed.id, runs });
    },

    async replay(runRef: ExactRef<"run">): Promise<readonly ModelEvent[]> {
      assertActive();
      const cached = terminal.get(runRef.id);
      if (cached !== undefined) {
        return cached;
      }
      // 进程内没有就去盘上找。**这才是重启之后还回放得出来的原因。**
      const held = seed.ephemeral ? undefined : await readLedger(deps.store, seed.id, runRef.id);
      if (held !== undefined) {
        terminal.set(runRef.id, held);
        return held;
      }
      {
        // 没到终态、或不是这个 Session 的 Run。不含糊地报不可回放，
        // 也不悄悄再打一次模型。
        throw createPrologueError(
          "RUN_NOT_REPLAYABLE",
          "Only a run that already reached a terminal state can be replayed by reference.",
        );
      }
    },

    async archive(): Promise<void> {
      assertNotPurged("archived");
      await persist("archived");
    },

    async restore(): Promise<void> {
      assertNotPurged("restored");
      await persist("active");
    },

    async rewinds(): Promise<readonly SessionRewind[]> {
      if (seed.ephemeral) {
        return Object.freeze([...ephemeralRewinds]);
      }
      const record = await deps.store.get({ kind: SESSION_KIND, id: seed.id });
      const held = record?.metadata as unknown as Persisted | undefined;
      return Object.freeze((held?.rewinds ?? []).map((one) => Object.freeze({ ...one })));
    },

    async noteRewound(one: SessionRewind): Promise<void> {
      assertActive();
      const held = await this.rewinds();
      if (seed.ephemeral) {
        ephemeralRewinds.push({ ...one });
        return;
      }
      await commitPersisted({ rewinds: [...held, { ...one }] });
    },

    async objective(): Promise<SessionObjective | undefined> {
      if (seed.ephemeral) {
        return ephemeralObjective;
      }
      const record = await deps.store.get({ kind: SESSION_KIND, id: seed.id });
      const held = record?.metadata as unknown as Persisted | undefined;
      return held?.objective === undefined
        ? undefined
        : (Object.freeze({ ...held.objective }) as unknown as SessionObjective);
    },

    async setObjective(objectiveInput: ObjectiveInput): Promise<SessionObjective> {
      assertActive();
      const next = assertObjective(objectiveInput);
      await this.noteObjective(next);
      return next;
    },

    async noteObjective(next: SessionObjective): Promise<void> {
      if (seed.ephemeral) {
        ephemeralObjective = next;
        return;
      }
      await commitPersisted({
        objective: {
          description: next.description,
          conditions: [...next.conditions],
          state: next.state,
          stalledTurns: next.stalledTurns,
          maxStalledTurns: next.maxStalledTurns,
        },
      });
    },

    async closeObjective(): Promise<void> {
      const held = await this.objective();
      if (held === undefined) {
        // 没登记过就没什么可关。**不是错误。**
        return;
      }
      await this.noteObjective(Object.freeze({ ...held, state: "closed" as const }));
    },

    async metadata(): Promise<SessionMetadata> {
      if (seed.ephemeral) {
        return meta;
      }
      // 落盘的那种**从盘上读**，不吃闭包里的旧值——别的实例改过的，
      // 这里要看得见。
      const record = await deps.store.get({ kind: SESSION_KIND, id: seed.id });
      const held = record?.metadata as unknown as Persisted | undefined;
      meta = metadataFrom(held?.meta);
      return meta;
    },

    async updateMetadata(patch: SessionMetadataPatch): Promise<SessionMetadata> {
      // 已清除的会话没有元数据可改——记录本身已经作废了。
      assertNotPurged("relabelled");
      const next = applyMetadataPatch(await this.metadata(), patch);
      if (!seed.ephemeral) {
        await commitPersisted({
          meta: {
            tags: [...next.tags],
            favorite: next.favorite,
            ...(next.title === undefined ? {} : { title: next.title }),
            privacy: next.privacy,
          },
        });
      }
      meta = next;
      return next;
    },

    async previewPurge(): Promise<PurgePreview> {
      assertNotPurged("previewed");
      /*
       * 资源份数从已终态 Run 的账里数。
       *
       * 数不出来时**报 0 是错的**——那会让人以为没东西可毁。所以数不动
       * 就让预览失败，宁可让人再看一眼。
       */
      let resources = 0;
      for (const id of terminal.keys()) {
        const record = await deps.store.get({ kind: RUN_KIND, id });
        const held = record?.metadata as { resources?: unknown } | undefined;
        if (Array.isArray(held?.resources)) {
          resources += held.resources.length;
        }
      }
      return {
        sessionRef: ref,
        runs: terminal.size,
        resources,
        // 临时 Session 本来没落盘，所以没有钥匙可毁。
        destroysKey: !seed.ephemeral,
        atVersion: version,
      };
    },

    async purge(preview: PurgePreview): Promise<void> {
      if (preview.sessionRef.id !== seed.id) {
        throw createPrologueError("SESSION_NOT_ACTIVE", "That purge preview is for another session.");
      }
      // 过期预览不能拿来真删：中间状态变过就作废，让调用方重新看一遍。
      if (preview.atVersion !== version) {
        throw createPrologueError(
          "SESSION_PURGE_PREVIEW_STALE",
          "This session changed after the purge preview; look at it again before purging.",
        );
      }
      if (!seed.ephemeral) {
        // **先清事件账再清 Session**。反过来的话，Session 那条没了而
        // 各个 Run 的账还躺在盘上——那里面有模型说过的每一句话，
        // 而且再也没有目录指向它们，谁也不会去清。
        for (const runId of order) {
          const id = runRecordId(seed.id, runId);
          const record = await deps.store.get({ kind: RUN_KIND, id });
          if (record === undefined) {
            continue;
          }
          if (!record.tombstoned) {
            await deps.store.remove({ kind: RUN_KIND, id, expectedVersion: record.version });
          }
          await deps.store.purge({ kind: RUN_KIND, id });
        }
        // 按密钥作废：先墓碑（记录还在账上），再物理清掉带密钥的正文。
        const tombstone = await deps.store.remove({
          kind: SESSION_KIND,
          id: seed.id,
          expectedVersion: version,
        });
        version = tombstone.version;
        await deps.store.purge({ kind: SESSION_KIND, id: seed.id });
      }
      terminal.clear();
      order.length = 0;
      state = "purged";
    },
  };
}

export async function createSession(
  deps: SessionDeps,
  options: { readonly ephemeral?: boolean } = {},
): Promise<Session> {
  const id = deps.newId();
  const ephemeral = options.ephemeral === true;
  if (ephemeral) {
    return makeSession(deps, {
      id,
      state: "active",
      version: 0,
      ephemeral: true,
      runs: [],
      meta: EMPTY_METADATA,
    });
  }
  // 默认加密：Session 的私有正文走加密体，元数据只留状态。
  // 加密不可用时这里就失败，不会退成明文存一份。
  const record = await deps.store.commit({
    kind: SESSION_KIND,
    id,
    expectedVersion: 0,
    metadata: { state: "active" } satisfies Persisted as unknown as Record<string, unknown>,
    secureBody: secureBodyFor(id),
  });
  return makeSession(deps, {
    id,
    state: "active",
    version: record.version,
    ephemeral: false,
    runs: [],
    meta: EMPTY_METADATA,
  });
}

/**
 * 按精确引用把落盘的 Session 打开。
 *
 * 异应用拿不到——`store` 已经按应用身份隔离，越权看到的是「没有」。
 * 已清除的也是「没有」：报「不许」会泄漏邻域里到底有没有这条。
 */
/**
 * 从一个包新建 Session。
 *
 * **校验后成为新 Session，不直写事件账本**——包坏了、版本认不出来都在
 * 这一步失败，不半懂不懂地导进去让人以为拿回了完整会话。
 * **不迁移密钥和授权根。**
 */
export async function importSession(deps: SessionDeps, value: unknown): Promise<Session> {
  const held = readExport(value);
  const session = await createSession(deps);
  for (const run of held.runs) {
    await session.adoptRun(mintRef("run", run.runId), run.events);
  }
  return session;
}

export async function openSession(
  deps: SessionDeps,
  ref: ExactRef<"session">,
): Promise<Session | undefined> {
  const held = await deps.store.get({ kind: SESSION_KIND, id: ref.id });
  if (held === undefined || held.tombstoned) {
    return undefined;
  }
  const persisted = held.metadata as unknown as Persisted;
  return makeSession(deps, {
    id: ref.id,
    state: persisted.state,
    version: held.version,
    ephemeral: false,
    // 重开时把已终态 Run 的目录带回来。没有它，回放就只剩「这个进程里跑过的」。
    runs: Array.isArray(persisted.runs) ? [...persisted.runs] : [],
    // 标签、收藏、标题、隐私开关也带回来。**跨重启还在**，否则「打了
    // 标签」这件事只在上一个进程里成立。
    meta: metadataFrom(persisted.meta),
  });
}

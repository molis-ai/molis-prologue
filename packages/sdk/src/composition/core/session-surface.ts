/**
 * **App 手上的会话那一族**：建、找、翻、回退、导入。
 *
 * 从装配根里搬出来的，判据和 `surfaces.ts` 一样——它不闭包捕获装配根的
 * 任何局部，需要什么全靠参数拿。所以它读得懂：一屏之内说得完「这台
 * Runtime 上的会话怎么来、怎么找、怎么回到之前那一刻」。
 *
 * 和 `surfaces.ts` 那三样分开，是因为**点的人不同**：那边是模型在一次
 * Run 里点的（编排、派子任务、调技能），这边是 App 点的。同一个词
 * 「会话」在两边指的事也不同——那边是「从这条会话分叉出一条新的」，
 * 这边是「这台机器上有哪些会话」。
 *
 * 场景包装在这一层，见 `create`。
 */

import { createPrologueError, mintRef, type ClockReading, type ExactRef } from "../../kernel/core/index.js";
import {
  applyRewind,
  planRewind,
  type LedgerSlice,
  type RewindPlan,
  type RewindReceipt,
  type RewindTarget,
  type RewindWorkspacePort,
} from "../../session/core/rewind.js";
import {
  createSession,
  importSession,
  openSession,
  searchSessions,
  type Session,
  type SessionPage,
  type SessionSearchQuery,
  type SessionSearchReport,
  type SessionState,
  type SessionSummary,
} from "../../session/core/index.js";
import {
  assertAssembled,
  assertCapability,
  type AssembledModules,
  type CapabilityReport,
  type ScopedStorage,
} from "../../runtime/core/index.js";
import type { InstalledPack, PackRegistry, ScenarioPack } from "../../scenario-pack/core/index.js";
import type { ToolRunner } from "../../tool/core/index.js";
import type { Runtime } from "./runtime.js";

export interface SessionSurfaceDeps {
  /**
   * Runtime 还没就绪 / 已经停了就失败。
   *
   * **只有这一样传检查本身**，因为它读的是一个会变的字段（Runtime 停了之后
   * 同一个调用要开始失败）。`assertCapability` 和 `assertAssembled` 是纯函数，
   * 这边直接 import——把纯函数也塞进依赖表只会让人以为它们可替换。
   */
  readonly assertReady: () => void;
  readonly report: CapabilityReport;
  readonly assembled: AssembledModules;
  readonly store: ScopedStorage;
  readonly sessionDeps: () => Parameters<typeof createSession>[0];
  /** 这台 Runtime 见过哪些会话。**导出和跨会话操作要靠它认人。** */
  readonly knownSessions: Set<string>;
  readonly ledgersOf: (session: Session) => Promise<readonly LedgerSlice[]>;
  readonly rewindMutator: (rootRef: ExactRef<"authorized-root">, sessionId: string) => RewindWorkspacePort;
  readonly readClock: () => Promise<ClockReading>;
  readonly packs: PackRegistry;
  /** 包声明的执行器，按名字。见装配根里那一段。 */
  readonly packExecutors: Map<string, ToolRunner>;
  /** 哪条会话装了哪个包。 */
  readonly sessionPacks: Map<string, { readonly installed: InstalledPack; readonly pack: ScenarioPack }>;
}

export function sessionSurface(deps: SessionSurfaceDeps): Runtime["sessions"] {
  return {
    async list(
      listInput: {
        readonly limit?: number;
        readonly cursor?: string;
        readonly tags?: readonly string[];
        readonly favorite?: boolean;
      } = {},
    ): Promise<SessionPage> {
      deps.assertReady();
      const want = listInput.limit ?? 50;
      const filtering = listInput.tags !== undefined || listInput.favorite !== undefined;
      const sessions: SessionSummary[] = [];
      let cursor = listInput.cursor;
      let scanned = 0;

      /*
       * 筛的时候**接着往下翻，直到凑够一页或者翻完**。
       *
       * 只筛当前这一页的话，一页里一条都不匹配就会回一个空页外加
       * 一个游标——调用方看到空的，多半就不翻了，而后面明明还有。
       * 上界仍然在（`scanned`），一次列表不该把整块盘读一遍。
       */
      for (;;) {
        const page = await deps.store.list(
          cursor === undefined
            ? { kind: "sessions", limit: want }
            : { kind: "sessions", limit: want, cursor },
        );
        scanned += page.records.length;
        for (const record of page.records) {
          /*
           * **墓碑的不列。**
           *
           * 判据是 `tombstoned`，不是 metadata 里的 state——清除是「先墓碑
           * 再物理清除」两步，做到一半（墓碑成功、清除失败）就会留下一条
           * 内容已作废的记录。按 state 判的话它照样被列出来，而它的正文
           * 已经读不出来了。
           */
          if (record.tombstoned) {
            continue;
          }
          const held = record.metadata as {
            state?: SessionState;
            runs?: readonly string[];
            meta?: {
              tags?: readonly string[];
              favorite?: boolean;
              title?: string;
            };
          };
          const tags = held.meta?.tags ?? [];
          const favorite = held.meta?.favorite ?? false;
          // 给了几个标签就要**每个都挂着**：筛「工作」且「紧急」的人
          // 要的是同时满足，不是随便满足一个。
          if (listInput.tags !== undefined && !listInput.tags.every((one) => tags.includes(one))) {
            continue;
          }
          if (listInput.favorite !== undefined && favorite !== listInput.favorite) {
            continue;
          }
          sessions.push({
            ref: mintRef("session", record.id),
            state: held.state ?? "active",
            runs: held.runs?.length ?? 0,
            tags: [...tags],
            favorite,
            title: held.meta?.title,
          });
        }
        cursor = page.cursor;
        if (cursor === undefined || sessions.length >= want || !filtering || scanned >= 2_000) {
          break;
        }
      }
      return {
        sessions: sessions.slice(0, want),
        ...(cursor === undefined ? {} : { cursor }),
      } as SessionPage;
    },

    async search(
      query: SessionSearchQuery,
      options: { readonly cancelled?: () => boolean } = {},
    ): Promise<SessionSearchReport> {
      deps.assertReady();
      assertCapability(deps.report, "storage", "Searching sessions");
      return searchSessions(
        options.cancelled === undefined
          ? { store: deps.store }
          : { store: deps.store, cancelled: options.cancelled },
        query,
      );
    },

    async previewRewind(rewindInput: {
      readonly session: Session;
      readonly rootRef: ExactRef<"authorized-root">;
      readonly to: RewindTarget;
    }): Promise<RewindPlan> {
      deps.assertReady();
      assertAssembled(deps.assembled, "workspace", "Rewinding a session");
      return planRewind({
        ledgers: await deps.ledgersOf(rewindInput.session),
        sessionId: rewindInput.session.ref.id,
        target: rewindInput.to,
        workspace: deps.rewindMutator(rewindInput.rootRef, rewindInput.session.ref.id),
      });
    },

    async rewind(rewindInput: {
      readonly session: Session;
      readonly rootRef: ExactRef<"authorized-root">;
      readonly plan: RewindPlan;
    }): Promise<RewindReceipt> {
      deps.assertReady();
      assertAssembled(deps.assembled, "workspace", "Rewinding a session");
      const receipt = await applyRewind({
        plan: rewindInput.plan,
        workspace: deps.rewindMutator(rewindInput.rootRef, rewindInput.session.ref.id),
        now: await deps.readClock(),
      });
      /*
       * **先动盘，再记账。**
       *
       * 反过来的话，崩在两者之间会留下「账上说回退过、文件没回去」
       * ——那正是这一册明说不许出现的那一半：模型会对着不存在的
       * 代码说话。这个顺序留下的另一半是「文件回去了、账上没记」，
       * 而回退是可重放的（同一个检查点回两次结果一样），再按一次就
       * 补上了。
       */
      await rewindInput.session.noteRewound({
        runId: receipt.target.run.id,
        seq: receipt.target.seq,
        atMs: rewindInput.plan.atMs,
        restored: receipt.restored,
      });
      return receipt;
    },

    async create(
      options: {
        readonly ephemeral?: boolean;
        readonly pack?: ScenarioPack;
        readonly executors?: Readonly<Record<string, ToolRunner>>;
      } = {},
    ): Promise<Session> {
      deps.assertReady();
      // 落盘的 Session 要 Host 真有存储。临时的不用——它显式声明
      // 不承诺跨进程。
      if (options.ephemeral !== true) {
        assertCapability(deps.report, "storage", "A persisted session");
      }
      /*
       * **包在建出会话之前就得站得住。**
       *
       * 装不上的话这里抛，而会话还没建——不留一条「装了个半截包」的
       * 会话。`prepare` 校形状（含来源、权限、舰队和规划者对得上），
       * `enable` 校 Host 能力并把工具写进目录；缺能力时它整体不启用、
       * 副作用为零，那时 `why` 里说得出缺哪几样。
       */
      const wanted = options.pack;
      let ready: InstalledPack | undefined;
      if (wanted !== undefined) {
        // 执行器先入表：`enable` 要靠它判每个工具可不可调。
        const added = Object.entries(options.executors ?? {});
        for (const [name, runner] of added) {
          deps.packExecutors.set(name, runner);
        }
        const forget = (): void => {
          // 装不上就把刚填进去的名字撤掉，别让下一个包误判「已提供」。
          for (const [name] of added) {
            deps.packExecutors.delete(name);
          }
        };
        try {
          deps.packs.prepare(wanted);
          ready = deps.packs.enable(wanted.id);
        } catch (error) {
          forget();
          throw error;
        }
        if (ready.why !== undefined) {
          forget();
          /*
           * 和槽不可用同一个码：**这台 Runtime 上装不起来**。
           *
           * 不是 `SCENARIO_PACK_INVALID`——包本身没问题，是这台机器
           * 缺它要的东西。`why` 里说得出缺哪几样。
           */
          throw createPrologueError("RUNTIME_MODULE_UNAVAILABLE", ready.why);
        }
      }
      const session = await createSession(deps.sessionDeps(), options);
      deps.knownSessions.add(session.ref.id);
      if (wanted !== undefined && ready !== undefined) {
        deps.sessionPacks.set(session.ref.id, { installed: ready, pack: wanted });
      }
      return session;
    },

    async open(ref: ExactRef<"session">): Promise<Session | undefined> {
      deps.assertReady();
      assertCapability(deps.report, "storage", "Opening a persisted session");
      const session = await openSession(deps.sessionDeps(), ref);
      if (session !== undefined) {
        deps.knownSessions.add(session.ref.id);
      }
      return session;
    },

    /**
     * 从一个包新建 Session。**不迁移密钥和授权根**——
     * 那两样是这台机器上的事实，不跟着包走。
     */
    import(value: unknown): Promise<Session> {
      return importSession(deps.sessionDeps(), value);
    },
  };
}

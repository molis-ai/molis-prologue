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
 * 场景包装在这一层，见 `create` / `open`：各条会话自己的执行器，
 * Run 开跑时冻一份；`open(ref, { pack, executors })` 只换下一次 Run。
 */

import { mintRef, type ClockReading, type ExactRef } from "../../kernel/core/index.js";
import {
  applyRewind,
  createSession,
  importSession,
  openSession,
  previewSessionPurges,
  purgeSession,
  purgeSessions,
  readSessionPackId,
  recordSessionPack,
  planRewind,
  type RewindScope,
  searchSessions,
  type LedgerSlice,
  type RewindPlan,
  type RewindReceipt,
  type RewindTarget,
  type RewindWorkspacePort,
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
import type { CharacterRegistry } from "../../character/core/index.js";
import type { PackRegistry, ScenarioPack } from "../../scenario-pack/core/index.js";
import { freezeDynamicTools, type DynamicTool, type ToolCatalogLimits, type ToolRunner } from "../../tool/core/index.js";
import type { Runtime } from "./runtime.js";
import {
  bindSessionPack,
  releaseSessionPackBinding,
  type PackParameterBranches,
  type PackResolver,
  type PackRoster,
  type SessionPackBinding,
} from "../../scenario-pack/core/index.js";

interface SessionSurfaceDeps {
  readonly recovery: ReturnType<typeof import("./session-recovery.js").sessionRecovery>;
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
  /** 舰队落成的那几份档案登在这张表上。**实体仍是 Character。** */
  readonly characters: CharacterRegistry;
  /** 技能名 → 精确引用。**认不出来就是认不出来**，包整个不启用。 */
  readonly skillRefOf: (name: string) => ExactRef<"skill"> | undefined;
  /**
   * 目录启用要看的执行器**名字**并集。
   *
   * 回调不进这张表：各条会话自己握着自己的那一份，Run 开跑时再冻。
   */
  readonly providedExecutorNames: Set<string>;
  /** 哪条会话装了哪个包、用哪一组执行器。 */
  readonly sessionPacks: Map<string, SessionPackBinding>;
  readonly pinnedPackBindings: Set<SessionPackBinding>;
  readonly activePackBindings: () => readonly SessionPackBinding[];
  readonly sessionDynamicTools: Map<string, readonly DynamicTool[]>;
  readonly toolLimits: ToolCatalogLimits;
  /** App 在装配时给的：重开记着包身份的会话时，按 `packId` 还原那一包和执行器。不给就不还原。 */
  readonly packResolver?: PackResolver;
  /** 还原没成时记一笔诊断（Runtime 自己的失败记录与审计出口）。不改打开的结果。 */
  readonly notePackRestoreFailed: (detail: string, code?: string) => void;
}

type PackBindOptions = Pick<Parameters<typeof bindSessionPack>[0], "executors" | "parameterBranches">;

function bindPackOn(deps: SessionSurfaceDeps, pack: ScenarioPack, options: PackBindOptions): SessionPackBinding {
  return bindSessionPack({
    packs: deps.packs,
    characters: deps.characters,
    skillRefOf: deps.skillRefOf,
    providedExecutorNames: deps.providedExecutorNames,
    pack,
    executors: options.executors,
    parameterBranches: options.parameterBranches,
  });
}

/**
 * 重启后第一次打开一条记着包身份的会话：按 `packId` 问 App 要回那一包和执行器，再绑上。
 *
 * **还原不了不拖垮打开**：App 没给 `packResolver`、这一次回 `undefined`、或者绑不上（例如 Host 少了
 * 这一包要的能力），会话照常打开，只是不带包；之后仍可 `open(ref, { pack })` 显式装。
 */
async function restoreSessionPack(deps: SessionSurfaceDeps, ref: ExactRef<"session">): Promise<void> {
  if (deps.packResolver === undefined) return;
  const packId = await readSessionPackId(deps.sessionDeps().store, ref);
  if (packId === undefined) return;
  try {
    const resolved = await deps.packResolver(packId);
    if (resolved === undefined) return;
    if (resolved.pack.id !== packId) {
      // 交回的不是记着的那一包：不绑，免得会话悄悄换了一套剖面。
      deps.notePackRestoreFailed(`The pack resolver returned a different pack for "${packId}"; the session opened without a pack.`);
      return;
    }
    deps.sessionPacks.set(ref.id, bindPackOn(deps, resolved.pack, resolved));
  } catch (error) {
    // 还原失败只是这一次不带包，不是打不开；但要留一笔，不悄悄吞掉。
    deps.notePackRestoreFailed(
      `The pack "${packId}" could not be restored; the session opened without a pack.`,
      (error as { code?: unknown } | undefined)?.code as string | undefined,
    );
  }
}

export function sessionSurface(deps: SessionSurfaceDeps): Runtime["sessions"] {
  const bindPack = (pack: ScenarioPack, options: PackBindOptions): SessionPackBinding => bindPackOn(deps, pack, options);
  return {
    inspectRecovery: deps.recovery.inspect,
    recoverRun: deps.recovery.close,
    answerInterrupted: deps.recovery.answerInterrupted,
    purge(preview) {
      deps.assertReady();
      assertCapability(deps.report, "storage", "Purging a persisted Session");
      return purgeSession(deps.sessionDeps(), preview);
    },
    previewPurgeMany(refs) {
      deps.assertReady();
      assertCapability(deps.report, "storage", "Previewing persisted Session purges");
      const sessionDeps = deps.sessionDeps();
      return previewSessionPurges(sessionDeps.store, refs.map(ref => ref.id), sessionDeps.reviewResourcesOf);
    },
    purgeMany(previews) {
      deps.assertReady();
      assertCapability(deps.report, "storage", "Purging persisted Sessions");
      return purgeSessions(deps.sessionDeps(), previews);
    },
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
          // Host tombstones and Session-owned purge receipts have no readable Session.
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
          if (held.state === "purged") continue;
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
      const visible: { summary: SessionSummary; current: () => boolean }[] = [];
      for (const summary of sessions.slice(0, want)) {
        const current = deps.sessionDeps().lifecycle.capture(summary.ref);
        if (await openSession(deps.sessionDeps(), summary.ref)) visible.push({ summary, current });
      }
      return {
        sessions: visible.filter(one => one.current()).map(one => one.summary),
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
          ? { store: deps.store, captureSession: deps.sessionDeps().lifecycle.capture }
          : { store: deps.store, captureSession: deps.sessionDeps().lifecycle.capture, cancelled: options.cancelled },
        query,
      );
    },

    async previewRewind(rewindInput: {
      readonly session: Session;
      readonly rootRef?: ExactRef<"authorized-root">;
      readonly to: RewindTarget;
      readonly scope?: RewindScope;
    }): Promise<RewindPlan> {
      deps.assertReady();
      const scope = rewindInput.scope ?? "conversation-and-files";
      if (scope === "conversation-and-files") assertAssembled(deps.assembled, "workspace", "Rewinding a session's files");
      return planRewind({
        ledgers: await deps.ledgersOf(rewindInput.session),
        sessionId: rewindInput.session.ref.id,
        target: rewindInput.to,
        scope,
        ...(scope === "conversation-only" || rewindInput.rootRef === undefined ? {}
          : { workspace: deps.rewindMutator(rewindInput.rootRef, rewindInput.session.ref.id) }),
      });
    },

    async rewind(rewindInput: {
      readonly session: Session;
      readonly rootRef?: ExactRef<"authorized-root">;
      readonly plan: RewindPlan;
      readonly force?: boolean;
    }): Promise<RewindReceipt> {
      deps.assertReady();
      const touchesFiles = rewindInput.plan.checkpoints.length > 0;
      if (touchesFiles) assertAssembled(deps.assembled, "workspace", "Rewinding a session's files");
      const receipt = await applyRewind({
        plan: rewindInput.plan,
        ...(!touchesFiles || rewindInput.rootRef === undefined ? {}
          : { workspace: deps.rewindMutator(rewindInput.rootRef, rewindInput.session.ref.id) }),
        now: await deps.readClock(),
        ...(rewindInput.force === true ? { force: true } : {}),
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
        readonly parameterBranches?: PackParameterBranches;
        readonly tools?: readonly DynamicTool[];
      } = {},
    ): Promise<Session> {
      deps.assertReady();
      if (options.ephemeral !== true) assertCapability(deps.report, "storage", "A persisted session");
      const dynamic = options.tools === undefined ? undefined : freezeDynamicTools(options.tools, deps.toolLimits);
      const binding = options.pack === undefined ? undefined : bindPack(options.pack, options);
      if (binding !== undefined) deps.pinnedPackBindings.add(binding);
      let session: Session;
      try {
        // 落盘的只有包身份，随第一份记录一起写：重启后按它由 App 的 `packResolver` 还原。
        session = await createSession(deps.sessionDeps(), { ...options, ...(options.pack === undefined ? {} : { packId: options.pack.id }) });
      } catch (error) {
        if (binding !== undefined) deps.pinnedPackBindings.delete(binding);
        releaseSessionPackBinding({
          released: binding,
          remaining: deps.activePackBindings(),
          providedExecutorNames: deps.providedExecutorNames,
          characters: deps.characters,
          ...(binding?.previousCharacters === undefined ? {} : { restoreCharacters: binding.previousCharacters }),
        });
        throw error;
      }
      if (options.ephemeral !== true) deps.knownSessions.add(session.ref.id);
      if (binding !== undefined) {
        deps.sessionPacks.set(session.ref.id, binding);
        deps.pinnedPackBindings.delete(binding);
      }
      if (dynamic !== undefined) {
        if (dynamic.length > 0) deps.sessionDynamicTools.set(session.ref.id, dynamic);
        else deps.sessionDynamicTools.delete(session.ref.id);
      }
      return session;
    },

    async open(
      ref: ExactRef<"session">,
      options?: {
        readonly pack?: ScenarioPack;
        readonly executors?: Readonly<Record<string, ToolRunner>>;
        readonly parameterBranches?: PackParameterBranches;
        readonly tools?: readonly DynamicTool[];
      },
    ): Promise<Session | undefined> {
      deps.assertReady();
      assertCapability(deps.report, "storage", "Opening a persisted session");
      const session = await openSession(deps.sessionDeps(), ref);
      if (session === undefined) return undefined;
      deps.knownSessions.add(session.ref.id);
      const dynamic = options?.tools === undefined ? undefined : freezeDynamicTools(options.tools, deps.toolLimits);
      if (options?.pack !== undefined) {
        const previous = deps.sessionPacks.get(session.ref.id);
        const nextBinding = bindPack(options.pack, options);
        if (previous !== undefined) deps.pinnedPackBindings.add(previous);
        deps.sessionPacks.set(session.ref.id, nextBinding);
        try {
          await recordSessionPack(deps.sessionDeps().store, session.ref.id, options.pack.id);
        } catch (error) {
          if (previous === undefined) deps.sessionPacks.delete(session.ref.id);
          else {
            deps.sessionPacks.set(session.ref.id, previous);
            deps.pinnedPackBindings.delete(previous);
          }
          releaseSessionPackBinding({
            released: nextBinding,
            remaining: deps.activePackBindings(),
            providedExecutorNames: deps.providedExecutorNames,
            characters: deps.characters,
            ...(nextBinding.previousCharacters === undefined ? {} : { restoreCharacters: nextBinding.previousCharacters }),
          });
          throw error;
        }
        if (previous !== undefined) deps.pinnedPackBindings.delete(previous);
        releaseSessionPackBinding({
          released: previous,
          remaining: deps.activePackBindings(),
          providedExecutorNames: deps.providedExecutorNames,
          characters: deps.characters,
        });
      } else if (!deps.sessionPacks.has(session.ref.id)) await restoreSessionPack(deps, session.ref);
      if (dynamic !== undefined) {
        if (dynamic.length > 0) deps.sessionDynamicTools.set(session.ref.id, dynamic);
        else deps.sessionDynamicTools.delete(session.ref.id);
      }
      return session;
    },

    /**
     * 从一个包新建 Session。**不迁移密钥和授权根**——
     * 那两样是这台机器上的事实，不跟着包走。
     */
    rosterOf(ref): PackRoster | undefined {
      deps.assertReady();
      const held = deps.sessionPacks.get(ref.id);
      if (held === undefined) {
        return undefined;
      }
      // **回副本。** 拿到之后改它碰不到这条会话对下一次 Run 的绑定。
      return {
        byRole: new Map(held.roster.byRole),
        plannedBy: held.roster.plannedBy,
        planFirst: held.roster.planFirst,
        missingSkills: new Map(held.roster.missingSkills),
      };
    },

    import(value: unknown): Promise<Session> { deps.assertReady(); return importSession(deps.sessionDeps(), value); },
  };
}

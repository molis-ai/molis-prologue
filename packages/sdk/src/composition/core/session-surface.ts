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

import { createPrologueError, validateExactRef, type ClockReading, type ExactRef } from "../../kernel/core/index.js";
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
  sessionCommands, createRewindPlans,
  type Session,
  type SessionPage,
  type SessionSearchQuery,
  type SessionSearchReport,
  listSessions,
} from "../../session/core/index.js";
import {
  assertAssembled,
  assertCapability,
  type AssembledModules,
  type CapabilityReport,
  type ScopedStorage,
} from "../../runtime/core/index.js";
import type { CharacterRegistry } from "../../character/core/index.js";
import { clonePack, type ScenarioPack } from "../../scenario-pack/core/index.js";
import { freezeDynamicTools, type DynamicTool, type ToolCatalog, assertDynamicNames } from "../../tool/core/index.js";
import type { Runtime } from "./runtime.js";
import {
  bindSessionPack,
  releaseSessionPackBinding,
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
  /** 舰队落成的那几份档案登在这张表上。**实体仍是 Character。** */
  readonly characters: CharacterRegistry;
  readonly skillRefs: (pack: ScenarioPack, tools: readonly DynamicTool[]) => ReadonlyMap<string, ExactRef<"skill">>;
  /** 预设与具体工具各自只在所属会话有效。 */
  readonly sessionPacks: Map<string, SessionPackBinding>;
  readonly pinnedPackBindings: Set<SessionPackBinding>;
  readonly activePackBindings: () => readonly SessionPackBinding[];
  readonly sessionDynamicTools: Map<string, readonly DynamicTool[]>;
  readonly tools: ToolCatalog;
  /** App 在装配时给的：重开记着包身份的会话时，按 `packId` 还原那一包和执行器。不给就不还原。 */
  readonly packResolver?: PackResolver;
  /** 还原没成时记一笔诊断（Runtime 自己的失败记录与审计出口）。不改打开的结果。 */
  readonly notePackRestoreFailed: (detail: string, code?: string) => void;
}

function sessionTools(
  options: { readonly tools?: readonly DynamicTool[]; readonly pack?: ScenarioPack } | undefined,
  catalog: ToolCatalog,
) {
  if (!options) return undefined;
  if ("executors" in options || "parameterBranches" in options) {
    throw createPrologueError("RUNTIME_OPTIONS_INVALID", "Put run and parameterBranches on each DynamicTool in tools.");
  }
  if (options.tools === undefined && options.pack === undefined) return undefined;
  const tools = freezeDynamicTools(options.tools ?? [], catalog.limits);
  if (tools.length) assertDynamicNames(catalog.freeze(), tools.map(({ registration }) => registration));
  return tools;
}

function bindPackOn(deps: SessionSurfaceDeps, pack: ScenarioPack, tools: readonly DynamicTool[] = []): SessionPackBinding {
  const skills = pack.roster?.length ? deps.skillRefs(pack, tools) : undefined;
  return bindSessionPack({
    hostCapabilities: deps.report.effective,
    characters: deps.characters,
    skillRefOf: name => skills?.get(name),
    pack,
  });
}

/**
 * 重启后第一次打开一条记着包身份的会话：按 `packId` 问 App 要回那一包和执行器，再绑上。
 *
 * **还原不了不拖垮打开**：App 没给 `packResolver`、这一次回 `undefined`、或者绑不上（例如 Host 少了
 * 这一包要的能力），会话照常打开，只是不带包；之后仍可 `open(ref, { pack })` 显式装。
 */
async function restoreSessionPack(
  deps: SessionSurfaceDeps, ref: ExactRef<"session">, current: () => boolean,
  choice: { tools?: readonly DynamicTool[] },
): Promise<void> {
  if (deps.packResolver === undefined) return;
  const packId = await readSessionPackId(deps.sessionDeps().store, ref);
  if (packId === undefined || !current()) return;
  try {
    const resolved = await deps.packResolver(packId);
    deps.assertReady();
    // An explicit rebind or purge during an async lookup takes precedence.
    if (!current() || resolved === undefined || deps.sessionPacks.has(ref.id) || !deps.knownSessions.has(ref.id)) return;
    if (resolved.pack.id !== packId) {
      // 交回的不是记着的那一包：不绑，免得会话悄悄换了一套剖面。
      deps.notePackRestoreFailed(`The pack resolver returned a different pack for "${packId}"; the session opened without a pack.`);
      return;
    }
    const tools = choice.tools ?? deps.sessionDynamicTools.get(ref.id) ?? sessionTools(resolved, deps.tools);
    deps.sessionPacks.set(ref.id, bindPackOn(deps, resolved.pack, tools));
    if (tools !== undefined) deps.sessionDynamicTools.set(ref.id, tools);
  } catch (error) {
    // 还原失败只是这一次不带包，不是打不开；但要留一笔，不悄悄吞掉。
    deps.notePackRestoreFailed(
      `The pack "${packId}" could not be restored; the session opened without a pack.`,
      (error as { code?: unknown } | undefined)?.code as string | undefined,
    );
  }
}

export function sessionSurface(deps: SessionSurfaceDeps): Runtime["sessions"] {
  const rewinds = createRewindPlans();
  // A plain open can join an in-flight restore. Only explicit choices change the binding.
  // `by`: whoever last gave tools or a pack while it was in flight. `left`: the tools the session has as it is done.
  type Restore = { tools?: readonly DynamicTool[]; by?: object; left?: readonly DynamicTool[] | undefined; ready: Promise<void> };
  const restoring = new Map<string, Restore>();
  const replaceBinding = (id: string, next: SessionPackBinding) => {
    const previous = deps.sessionPacks.get(id);
    deps.sessionPacks.set(id, next);
    releaseSessionPackBinding({ released: previous, remaining: deps.activePackBindings(), characters: deps.characters });
  };
  const rewindRoot = (ref?: ExactRef<"authorized-root">) => {
    if (!ref) return;
    const root = validateExactRef(ref, "authorized-root");
    if (root.revision !== 1) throw createPrologueError("ROOT_NOT_FOUND", "That directory grant revision is unavailable.");
    return root;
  };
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
      return previewSessionPurges(sessionDeps.store, refs.map(ref => ref.id), sessionDeps.reviewResourcesOf, sessionDeps.handoffPurge);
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
      return listSessions(deps.sessionDeps(), listInput);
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
      const { session, scope = "conversation-and-files" } = rewindInput;
      sessionCommands(session, deps.sessionDeps().lifecycle);
      const target = { run: { ...rewindInput.to.run }, seq: rewindInput.to.seq };
      const root = rewindRoot(rewindInput.rootRef);
      if (scope === "conversation-and-files") assertAssembled(deps.assembled, "workspace", "Rewinding a session's files");
      const plan = await planRewind({
        ledgers: await deps.ledgersOf(session), sessionId: session.ref.id, target, scope,
        ...(scope === "conversation-only" || !root ? {} : { workspace: deps.rewindMutator(root, session.ref.id) }),
      });
      return rewinds.issue(plan, session.ref.id, root?.id);
    },

    async rewind(rewindInput: {
      readonly session: Session;
      readonly rootRef?: ExactRef<"authorized-root">;
      readonly plan: RewindPlan;
      readonly force?: boolean;
    }): Promise<RewindReceipt> {
      deps.assertReady();
      const { session, plan, force } = rewindInput;
      const commands = sessionCommands(session, deps.sessionDeps().lifecycle);
      const root = rewindRoot(rewindInput.rootRef);
      rewinds.check(plan, session.ref.id, root?.id);
      const touchesFiles = plan.checkpoints.length > 0;
      if (touchesFiles) assertAssembled(deps.assembled, "workspace", "Rewinding a session's files");
      const receipt = await commands.rewind(plan.atMs, async () => applyRewind({
        plan,
        ...(!touchesFiles || !root ? {} : { workspace: deps.rewindMutator(root, session.ref.id) }),
        now: await deps.readClock(),
        ...(force === true ? { force: true } : {}),
      }));
      return receipt;
    },

    async create(
      options: {
        readonly beforeSingleDispatch?: () => Promise<void | (() => void)>;
        readonly ephemeral?: boolean;
        readonly pack?: ScenarioPack;
        readonly tools?: readonly DynamicTool[];
      } = {},
    ): Promise<Session> {
      deps.assertReady();
      const ephemeral = options.ephemeral === true;
      const beforeSingleDispatch = options.beforeSingleDispatch;
      if (beforeSingleDispatch !== undefined && (!ephemeral || typeof beforeSingleDispatch !== "function")) {
        throw createPrologueError("RUNTIME_OPTIONS_INVALID", "An ephemeral single-call dispatch check must be a function.");
      }
      if (!ephemeral) assertCapability(deps.report, "storage", "A persisted session");
      const dynamic = sessionTools(options, deps.tools);
      const binding = options.pack === undefined ? undefined : bindPackOn(deps, options.pack, dynamic);
      if (binding !== undefined) deps.pinnedPackBindings.add(binding);
      const bind = (session: Session) => {
        if (!ephemeral) deps.knownSessions.add(session.ref.id);
        if (binding !== undefined) {
          deps.sessionPacks.set(session.ref.id, binding);
          deps.pinnedPackBindings.delete(binding);
        }
        if (dynamic?.length) deps.sessionDynamicTools.set(session.ref.id, dynamic);
      };
      try {
        // 落盘的只有包身份，随第一份记录一起写：重启后按它由 App 的 `packResolver` 还原。
        const sessionDeps = deps.sessionDeps();
        return await createSession(beforeSingleDispatch ? { ...sessionDeps, beforeSingleDispatch } : sessionDeps, { ephemeral, ...(options.pack === undefined ? {} : { packId: options.pack.id }) }, bind);
      } catch (error) {
        if (binding !== undefined) deps.pinnedPackBindings.delete(binding);
        releaseSessionPackBinding({
          released: binding,
          remaining: deps.activePackBindings(),
          characters: deps.characters,
        });
        throw error;
      }
    },

    async open(
      ref: ExactRef<"session">,
      options?: {
        readonly pack?: ScenarioPack;
        readonly tools?: readonly DynamicTool[];
      },
    ): Promise<Session | undefined> {
      deps.assertReady();
      assertCapability(deps.report, "storage", "Opening a persisted session");
      const dynamic = sessionTools(options, deps.tools);
      const pack = options?.pack && clonePack(options.pack);
      const session = await openSession(deps.sessionDeps(), ref);
      if (session === undefined) return undefined;
      deps.knownSessions.add(session.ref.id);
      const mine = {}, inFlight = restoring.get(session.ref.id);
      if (inFlight && (pack !== undefined || dynamic !== undefined)) inFlight.by = mine;
      if (pack !== undefined) {
        const nextBinding = bindPackOn(deps, pack, dynamic);
        deps.pinnedPackBindings.add(nextBinding);
        try {
          await recordSessionPack(deps.sessionDeps().store, session.ref.id, pack.id);
          deps.assertReady();
          if (!deps.knownSessions.has(session.ref.id)) {
            throw createPrologueError("SESSION_NOT_ACTIVE", "This session has been purged.");
          }
        } catch (error) {
          deps.pinnedPackBindings.delete(nextBinding);
          releaseSessionPackBinding({
            released: nextBinding,
            remaining: deps.activePackBindings(),
            characters: deps.characters,
          });
          throw error;
        }
        deps.pinnedPackBindings.delete(nextBinding);
        restoring.delete(session.ref.id);
        replaceBinding(session.ref.id, nextBinding);
      } else {
        const id = session.ref.id;
        const held = deps.sessionPacks.get(id);
        if (held === undefined) {
          const pending = restoring.get(id);
          if (pending) {
            if (dynamic !== undefined) pending.tools = dynamic;
            await pending.ready;
            // 那次还原可能已经写完、只差收尾：这时交来的工具赶不上它，由自己补上。等的时候又有人交了别的，以后交的为准。
            const now = deps.sessionDynamicTools.get(id);
            if (dynamic !== undefined && now !== dynamic && now === pending.left && pending.by === mine && !restoring.has(id) && deps.knownSessions.has(id)) {
              const restored = deps.sessionPacks.get(id);
              if (restored?.pack.roster?.some(role => role.skills.length)) replaceBinding(id, bindPackOn(deps, restored.pack, dynamic));
              deps.sessionDynamicTools.set(id, dynamic);
            }
          } else {
            const current = () => restoring.get(id) === choice && deps.knownSessions.has(id);
            const choice: Restore = {
              ...(dynamic && { tools: dynamic }),
              ready: Promise.resolve().then(() => restoreSessionPack(deps, session.ref, current, choice)).then(() => {
                if (current() && !deps.sessionPacks.has(id) && choice.tools) deps.sessionDynamicTools.set(id, choice.tools);
                choice.left = deps.sessionDynamicTools.get(id);
              }).finally(() => {
                if (restoring.get(id) === choice) restoring.delete(id);
              }),
            };
            restoring.set(id, choice);
            await choice.ready;
          }
          return session;
        }
        if (dynamic !== undefined && held.pack.roster?.some(role => role.skills.length)) {
          replaceBinding(id, bindPackOn(deps, held.pack, dynamic));
        }
      }
      if (dynamic !== undefined) deps.sessionDynamicTools.set(session.ref.id, dynamic);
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

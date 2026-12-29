import type { WorkspaceOwner } from "../../workspace/core/index.js";
import { routeSubagentModel } from "../../orchestration/core/index.js";
import { type Character } from "../../character/core/index.js";
import type { PolicySnapshot } from "../../effect-policy/core/index.js";
import { snapshotAgentRequest, narrowerSandbox, narrowAgent, requireRenewedRoot, freezeQueuedChoice, continuedContext, type RenewedRoot } from "../../agent/core/index.js";
import { childControls } from "./subagent-completion.js";
/**
 * **继续一个结束的子代理：同一子任务的新尝试。**
 *
 * 沿原来的父子关系开在同一个子会话上；权限按登记时留下的那一份求交——请求
 * 比它宽就拒，不静默削。旧结果留在各自那一跑里，不覆盖。
 */
import type { Runtime } from "./runtime.js";
import type { ContextCompactor } from "../../context/core/index.js";
import type { AgentContextOptions, AgentControl, AgentStartInput } from "../../agent/core/index.js";
import type { StartRunInput } from "../../model/core/index.js";
import { createPrologueError, isPrologueError, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
import { handBackStep, type BoardLimits, type SubagentAuthority, type SubagentHandle, type SubagentRegistry, type SubagentReport, type RunBoard } from "../../orchestration/core/index.js";
import { attemptReport, type ChildStartBarrier } from "../../orchestration/core/index.js";
import { snapshotRunRequest, type ChildRegistration, type Run, type SessionOpeningReader } from "../../session/core/index.js";
import { assertSubagentAuthority, reopenCancelledAuthority, requireSubagentTarget, type SubagentTarget } from "../../orchestration/core/index.js";

export async function continueSubagent(input: {
  readonly runtime: Runtime;
  readonly workspace: WorkspaceOwner;
  readonly roleRef: (session: string, role: NonNullable<SubagentHandle["packRole"]>) => ExactRef<"character"> | undefined;
  readonly registry: SubagentRegistry;
  readonly child: ExactRef<"subagent">;
  readonly expected?: Omit<SubagentTarget, "child">;
  readonly resumeReservation?: string;
  readonly renewedRoot?: RenewedRoot;
  readonly start: StartRunInput;
  readonly agent: AgentStartInput;
  readonly resolveCheck?: import("../../agent/core/index.js").ResolveCheck;
  readonly resolveBatchChecks?: import("../../agent/core/index.js").ResolveBatchChecks;
  readonly context?: AgentContextOptions;
  readonly compactor?: ContextCompactor;
  readonly history?: "session";
  readonly queued?: Parameters<Runtime["startAgentRun"]>[0]["queued"];
  readonly readOpening?: SessionOpeningReader;
  readonly maxReportSummaryChars: number;
  readonly onSettled?: (handle: SubagentHandle, report: SubagentReport) => void;
  readonly onInput?: (handle: SubagentHandle, inputId: string) => Promise<void>;
  readonly prepareRow: (row: NonNullable<ReturnType<SubagentRegistry["prepareAttempt"]>["row"]>) => ReturnType<ChildRegistration["prepare"]>;
  readonly startRun: (input: Parameters<Runtime["startAgentRun"]>[0], assertCurrent: () => void, profile: Character | undefined, registration: ChildRegistration) => ReturnType<Runtime["startAgentRun"]>;
  readonly barrier?: ChildStartBarrier;
  /** The board the child's step is on: the new attempt is opened and bound there (113-7 G2). */
  readonly boards: { readonly store: RunBoard; readonly limits: BoardLimits; readonly now: () => Promise<number> };
}): Promise<{ readonly run: Run; readonly control: AgentControl; readonly policy: PolicySnapshot }> {
  const child = validateExactRef(input.child, "subagent");
  const handle = input.registry.get(child);
  if (handle === undefined || handle.ref.revision !== child.revision) {
    throw createPrologueError("SUBAGENT_NOT_FOUND", `Subagent "${input.child.id}" is not registered.`);
  }
  if (handle.state === "running") {
    throw createPrologueError("SUBAGENT_STILL_RUNNING", `Subagent "${input.child.id}" is still running; wait for it or stop it before continuing.`);
  }
  const expected = input.expected === undefined ? undefined : structuredClone(input.expected);
  /*
   * The step this attempt holds. Reopening it for the new attempt moves it to a new generation, so the authority checks
   * after that read the moved one, not the one the finished attempt left.
   */
  let authority: SubagentAuthority | undefined = expected === undefined
    ? reopenCancelledAuthority(input.boards.store, handle) : handle.authority;
  const withAuthority = (one: SubagentHandle): SubagentHandle => authority === undefined ? one : { ...one, authority };
  const assertCurrent = () => assertSubagentAuthority(input.boards.store, withAuthority(handle), input.registry);
  if (expected !== undefined) requireSubagentTarget(input.registry, { ...expected, child });
  if (handle.state === "reconcile-required") throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "This child needs reconciliation before it can continue.");
  assertCurrent();
  if (input.readOpening !== undefined && input.history !== "session") {
    throw createPrologueError("AGENT_START_INVALID", "A caller opening reader requires session history.");
  }
  const requestedAgent = snapshotAgentRequest(input.agent);
  const requestedStart = snapshotRunRequest(input.start);
  const context = continuedContext(handle.envelope?.context, input.context);
  const renewal = input.renewedRoot === undefined ? undefined : {
    previous: validateExactRef(input.renewedRoot.previous, "authorized-root"),
    current: validateExactRef(input.renewedRoot.current, "authorized-root"),
  };
  if (renewal !== undefined && (expected === undefined || requestedStart.rootRef !== undefined)) {
    throw createPrologueError("SUBAGENT_ESCALATION", "Renewing a workspace needs the exact parent and attempt and a single new grant.");
  }
  const renewed = renewal === undefined ? undefined : requireRenewedRoot(input.workspace, handle, renewal, requestedAgent.sandbox);
  const root = renewal?.current ?? handle.root;
  const queued = freezeQueuedChoice(input.queued);
  const childRef = Object.freeze({ ...handle.ref });
  const release = input.registry.claimContinuation(childRef);
  let startedRun: Run | undefined;
  let registration: ReturnType<SubagentRegistry["prepareAttempt"]> | undefined;
  let registeringRun: ExactRef<"run"> | undefined;
  let registered = false, accepted = false, cancelled = false;
  let withdrawal: ReturnType<typeof Promise.withResolvers<void>> | undefined;
  let settleReport!: (report: SubagentReport) => void, rejectReport!: (error: unknown) => void;
  const settled = new Promise<SubagentReport>((resolve, reject) => { settleReport = resolve; rejectReport = reject; });
  void settled.catch(() => undefined);
  let handBack: ((state: string) => Promise<void>) | undefined;
  try {
    if (renewed !== undefined) {
      const workspace = input.workspace;
      await workspace.reader(renewed.ref, workspace.ignoreFor(renewed.ref), { observe: false }).list({});
    }
    const assertReservation = () => {
      if (handle.queued !== input.resumeReservation) throw createPrologueError("SUBAGENT_NOT_RUNNING", "The reservation changed.");
      if (input.resumeReservation !== undefined) input.registry.assertReservation(handle);
    };
    const session = await input.runtime.sessions.open(handle.session);
    if (session === undefined) {
      throw createPrologueError("SESSION_NOT_ACTIVE", "That subagent's session is not available; nothing was started.");
    }
    const role = handle.packRole && input.roleRef(handle.session.id, handle.packRole);
    if (handle.packRole && !role) {
      throw createPrologueError("CHARACTER_NOT_FOUND", "Restore the inherited preset and role before continuing this child.");
    }
    const character = role ?? handle.character;
    const profile = character && input.runtime.characters.resolve(character);
    const agent = narrowAgent(requestedAgent, role ? { ...handle, character: role } : handle, profile, input.runtime.identity.app.appId);
    const start = routeSubagentModel(input.runtime.models, requestedStart,
      (agent.toolNames?.length ?? 0) > 0, profile?.input.model);
    const assertDispatch = renewal === undefined ? assertCurrent : () => {
      const target = expected!;
      const current = requireSubagentTarget(input.registry, { ...target, child: childRef, expectedRun: registeringRun ?? target.expectedRun });
      assertSubagentAuthority(input.boards.store, withAuthority(current), input.registry);
      if ((accepted ? input.workspace.get(renewal.current)
        : requireRenewedRoot(input.workspace, handle, renewal, requestedAgent.sandbox)) !== renewed) {
        throw createPrologueError("SUBAGENT_ESCALATION", "The renewed workspace changed while preparing the attempt.");
      }
    };
    assertDispatch();
    /*
     * A continuation is a new attempt of the same subtask, on the same step (113-7 G2): the step comes back to the child
     * (reopened when it had ended, handed over when the dispatcher holds it), and the run opens and binds its attempt
     * there like any bound run. A child dispatched before steps were recorded has none to reopen.
     */
    if (authority === undefined) {
      throw createPrologueError("SUBAGENT_ESCALATION", "This child has no retained task authority; nothing was started.");
    }
    const step = authority;
    const reopened = await input.boards.store.resume({ ref: step.board, nodeId: step.node, session: handle.session,
      beforeResume() {
        assertReservation();
        const current = input.registry.get(childRef);
        if (!current || current.session.id !== handle.session.id || current.parentSession.id !== handle.parentSession.id) {
          throw createPrologueError("SUBAGENT_NOT_FOUND", "The child or its parent changed while preparing the attempt.");
        }
        assertDispatch();
      },
      note: "the app continued this subtask", atMs: (await input.runtime.readClock()).wallTimeMs, limits: input.boards.limits });
    const held = reopened.nodes.find((one) => one.id === step.node)!;
    authority = Object.freeze({ ...step, generation: held.generation });
    // Wherever the step ends up (handed back or not), the registry records it: the next continuation checks that generation.
    handBack = (state: string): Promise<void> => handBackStep({
      boards: input.boards, ref: step.board, step: { node: step.node, generation: authority!.generation }, above: step.parentNode ?? held.parent,
      child: handle.session, parentSession: handle.parentSession, outcome: { childKey: handle.key, state },
      onHandback: (generation) => { authority = Object.freeze({ ...authority!, generation }); },
    }).catch(() => undefined);
    input.barrier?.hold(handle.session.id);
    const started = await input.startRun({
      session,
      collaboration: { board: step.board.id, node: step.node },
      ...(root === undefined ? {} : { rootRef: root }),
      ...(input.resolveCheck && { resolveCheck: input.resolveCheck }),
      ...(input.resolveBatchChecks && { resolveBatchChecks: input.resolveBatchChecks }),
      ...(context && { context }),
      ...(input.compactor && { compactor: input.compactor }),
      ...(input.history === undefined ? {} : { history: input.history }),
      ...(queued === undefined ? {} : { queued }),
      ...(input.readOpening === undefined ? {} : { readOpening: input.readOpening }),
      start,
      agent: {
        ...agent,
        /*
         * The board keeps one attempt per start key on a step. Every continuation is a new attempt on a new generation, so
         * its key there is scoped to that generation: the same key again is a new attempt, as continuations always were.
         */
        ...(agent.idempotencyKey === undefined ? {} : { idempotencyKey: `${agent.idempotencyKey}#g${String(authority.generation)}` }),
        ...(renewed === undefined ? {} : { sandbox: narrowerSandbox(agent.sandbox ?? renewed.posture, renewed.posture) }),
        ...(character && { characterRef: character }),
      },
    }, assertDispatch, profile, {
      async prepare(run) {
        assertReservation();
        assertDispatch();
        registeringRun = run;
        registration = input.registry.prepareAttempt(childRef, run, {
          settled, authority: () => authority!,
          cancel: async () => {
            cancelled = true;
            if (input.resumeReservation) return (withdrawal ??= Promise.withResolvers<void>()).promise;
          },
          steer: () => { throw createPrologueError("SUBAGENT_NOT_RUNNING", "The continuation has not been accepted."); },
        }, renewal?.current, role);
        await registration.pending;
        return registration.row ? input.prepareRow(registration.row) : undefined;
      },
      assertCurrent() {
        if (cancelled) throw createPrologueError("CANCELLED", "The continuation was cancelled before acceptance.");
        registration!.assertCurrent();
        assertDispatch();
      },
      accepted() { accepted = true; },
    });
    startedRun = started.run;
    const controls = childControls(started, settled, () => authority!, input.onInput);
    registered = true;
    registration!.accept(controls);
    const summary = attemptReport(handle.session, input.maxReportSummaryChars,
      () => input.registry.requiresReconciliation(handle.session.id));
    started.run.subscribe(event => {
      const report = summary.observe(event);
      if (!report) return;
      input.registry.trackSettlement(handBack!(report.state).then(() => {
        const current = input.registry.recordContinuationEnd(childRef, started.run.ref, report, authority);
        settleReport(report);
        if (current) input.onSettled?.(current, report);
      }));
    });
    if (cancelled) throw createPrologueError("CANCELLED", "The continuation was cancelled during acceptance.");
    assertCurrent();
    input.barrier?.release(handle.session.id);
    return { run: started.run, control: started.control, policy: started.policy };
  } catch (error) {
    input.barrier?.abort(handle.session.id);
    await startedRun?.cancel().catch(() => undefined);
    /*
     * Reopened but never started: the step goes back to what it was before this continuation took it (a step that had
     * succeeded is still succeeded, so the step above it is not held up). Only if it moved on since does it go back to
     * the dispatcher, as after an attempt that ends unfinished.
     */
    const unconfirmed = accepted || (isPrologueError(error) && error.code === "STORAGE_RECONCILE_REQUIRED" && "subject" in error);
    if (!registered) {
      registration?.decline(unconfirmed);
      rejectReport(error);
    }
    if (!registered && !unconfirmed && handBack !== undefined) {
      const step = authority!;
      await input.boards.store.abandonResume({ ref: step.board, nodeId: step.node, generation: step.generation,
        note: "the continuation did not start", atMs: await input.boards.now(), limits: input.boards.limits })
        .catch(() => handBack!("refused"));
      input.registry.recordAuthority(childRef, authority!);
    }
    if (withdrawal) {
      if (registered) withdrawal.resolve();
      else if (unconfirmed) withdrawal.reject(error);
      else {
        const previous = input.registry.get(childRef);
        if (previous?.run.id === handle.run.id && previous.queued === input.resumeReservation) {
          await input.registry.cancel(childRef).then(withdrawal.resolve, withdrawal.reject);
        } else withdrawal.reject(error);
      }
    }
    throw error;
  } finally {
    withdrawal?.reject(createPrologueError("STORAGE_RECONCILE_REQUIRED", "The cancellation could not be confirmed."));
    release();
  }
}

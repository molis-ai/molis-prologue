import type { PolicySnapshot } from "../../effect-policy/core/index.js";
import { freezeMemoryFilter, freezeQueuedChoice, type FrozenMemoryFilter } from "../../agent/core/index.js";
import { childControls, handBackStep } from "./subagent-completion.js";
/**
 * **继续一个结束的子代理：同一子任务的新尝试。**
 *
 * 沿原来的父子关系开在同一个子会话上；权限按登记时留下的那一份求交——请求
 * 比它宽就拒，不静默削。旧结果留在各自那一跑里，不覆盖。
 */
import type { Runtime } from "./runtime.js";
import type { AgentControl, AgentStartInput } from "../../agent/core/index.js";
import type { StartRunInput } from "../../model/core/index.js";
import { createPrologueError, validateExactRef, type ExactRef } from "../../kernel/core/index.js";
import { assertReportIsBounded, type BoardLimits, type SubagentAuthority, type SubagentEnvelope, type SubagentHandle, type SubagentRegistry, type SubagentReport, type RunBoard } from "../../orchestration/core/index.js";
import { subagentReportStateFromEvent, type ChildStartBarrier } from "../../orchestration/core/index.js";
import type { Run, SessionOpeningReader } from "../../session/core/index.js";
import { assertSubagentAuthority, requireSubagentTarget, type SubagentTarget } from "../../orchestration/core/index.js";

const SANDBOX_RANK: Readonly<Record<string, number>> = { "read-only": 0, "workspace-write": 1, "danger-full-access": 2 };
const sandboxRank = (value: string | undefined) => value !== undefined && Object.hasOwn(SANDBOX_RANK, value) ? SANDBOX_RANK[value] : undefined;
type RenewedRoot = NonNullable<Parameters<Runtime["subagents"]["continue"]>[0]["renewedRoot"]>;

/**
 * The namespace list a continuation runs under: the dispatch's unless the continuation names a narrower one. A
 * continuation memory recipe without a filter keeps the dispatch's (dropping it would widen the reads); a filter that
 * names a namespace the dispatch did not is an escalation.
 */
function continuedMemoryFilter(dispatched: FrozenMemoryFilter | undefined,
  asked: NonNullable<AgentStartInput["memory"]>["filter"]): FrozenMemoryFilter | undefined {
  if (asked === undefined) return dispatched;
  const narrowed = freezeMemoryFilter(asked);
  if (dispatched !== undefined && narrowed.namespace.some((one) => !dispatched.namespace.includes(one))) {
    throw createPrologueError("SUBAGENT_ESCALATION", "A continuation cannot read memory namespaces beyond what the dispatch did.");
  }
  return narrowed;
}

/** The Host owns paths. The App proves directory continuity, while this gate binds the exact grant and its ceiling. */
function requireRenewedRoot(runtime: Runtime, handle: SubagentHandle, renewal: RenewedRoot, sandbox?: AgentStartInput["sandbox"]) {
  const { previous, current } = renewal;
  if (handle.root?.id !== previous.id || handle.root.revision !== previous.revision
      || current.id === previous.id || runtime.workspace.get(previous) !== undefined) {
    throw createPrologueError("SUBAGENT_ESCALATION", "Only the current attempt's unavailable workspace grant can be renewed.");
  }
  const root = runtime.workspace.get(current);
  if (root === undefined || root.ref.kind !== current.kind || root.ref.id !== current.id || root.ref.revision !== current.revision) {
    throw createPrologueError("ROOT_NOT_FOUND", "The renewed workspace needs a current authorized root.");
  }
  const ceiling = sandboxRank(handle.envelope?.sandbox ?? "read-only");
  const granted = sandboxRank(root.posture);
  const requested = sandboxRank(sandbox ?? root.posture);
  if (root.workingDirectory !== "." || ceiling === undefined || granted === undefined || requested === undefined
      || granted > ceiling || requested > granted) {
    throw createPrologueError("SUBAGENT_ESCALATION", "The new workspace grant must start at its root and stay within the dispatch's sandbox ceiling.");
  }
  return root;
}

/*
 * A continuation's check and its start are separated by awaits (`sessions.open`, `startAgentRun`). Two concurrent
 * calls would both pass the "not running" check and start two attempts, the second overwriting the first's registration.
 * This claim is synchronously taken and released in a finally; it is per registry instance, so two runtimes cannot
 * collide on a child id.
 */
const inFlight = new WeakMap<SubagentRegistry, Set<string>>();
function claimContinuation(registry: SubagentRegistry, child: ExactRef<"subagent">): () => void {
  const held = inFlight.get(registry) ?? new Set<string>();
  inFlight.set(registry, held);
  if (held.has(child.id)) throw createPrologueError("SUBAGENT_STILL_RUNNING", `Subagent "${child.id}" is already being continued; wait for that attempt to start.`);
  held.add(child.id);
  return () => { held.delete(child.id); };
}

const isReadOnlyMode = (mode: string): boolean => mode === "read-only" || mode === "plan";

/** A continuation may keep the recorded mode or move to a read-only one; it must never move to a wider mode. */
function narrowMode(recorded: string, requested: string): boolean {
  return requested === recorded || isReadOnlyMode(requested);
}

/**
 * Every requested kind must be one the dispatch recorded; a new kind would widen the questions this attempt can ask.
 * None recorded means any kind was allowed, so any list narrows it.
 */
function narrowKinds(recorded: readonly Readonly<{ kind: string; title: string }>[] | undefined, requested: readonly Readonly<{ kind: string; title: string }>[]): boolean {
  if (recorded === undefined) return true;
  const held = new Set(recorded.map((one) => one.kind));
  return requested.every((one) => held.has(one.kind));
}

/**
 * The new attempt's input, intersected with the dispatch envelope: tools, network, mode, sandbox, question kinds and
 * memory only narrow, and a wider ask is refused rather than silently dropped. Without `memory` the attempt keeps exactly
 * the recipe it was dispatched with (a row from before that was recorded reads none); an explicit one may turn recall
 * off, never on, and never writes. Budget and mounts may be set for the new attempt (the App's call; the child's own start
 * clamps mounts to what is enabled). Guardrails and the working directory stay as dispatched.
 */
function narrowAgent(input: AgentStartInput, handle: { readonly tools?: readonly string[]; readonly envelope?: SubagentEnvelope; readonly character?: ExactRef<"character"> }): AgentStartInput {
  const envelope = handle.envelope;
  if (handle.tools === undefined || envelope === undefined) {
    throw createPrologueError(
      "SUBAGENT_ESCALATION",
      "That subagent was dispatched before continuations recorded their permission envelope; nothing was started.",
    );
  }
  if (input.guardrailNames !== undefined || input.workingDirectory !== undefined) {
    throw createPrologueError("SUBAGENT_ESCALATION", "A continuation keeps the guardrails and working directory it was dispatched with.");
  }
  if (input.characterRef !== undefined && (handle.character === undefined || input.characterRef.id !== handle.character.id || input.characterRef.revision !== handle.character.revision)) {
    throw createPrologueError("SUBAGENT_ESCALATION", "A continuation keeps the character it was dispatched with.");
  }
  const asked = input.toolNames ?? handle.tools;
  const outside = asked.filter((name) => !handle.tools?.includes(name));
  if (outside.length > 0) {
    throw createPrologueError("SUBAGENT_ESCALATION", `A continuation cannot widen the subagent's permissions: ${outside.sort().join(", ")} ${outside.length === 1 ? "is" : "are"} outside the set it was dispatched with.`);
  }
  const network = input.network;
  if (network !== undefined && (
    (network.model === true && !envelope.network.model)
    || (network.web === true && !envelope.network.web)
    || (network.loopback === true && envelope.network.loopback !== true)
  )) {
    throw createPrologueError("SUBAGENT_ESCALATION", "A continuation cannot widen the subagent's network allowance.");
  }
  const mode = input.mode ?? envelope.mode;
  if (!narrowMode(envelope.mode, mode)) {
    throw createPrologueError("SUBAGENT_ESCALATION", `A continuation cannot move a subagent from "${envelope.mode}" to the wider mode "${mode}".`);
  }
  if (input.sandbox !== undefined) {
    const recorded = sandboxRank(envelope.sandbox);
    const wanted = sandboxRank(input.sandbox);
    if (recorded === undefined || wanted === undefined || wanted > recorded) {
      throw createPrologueError("SUBAGENT_ESCALATION", "A continuation cannot widen the subagent's sandbox posture.");
    }
  }
  const dispatched = envelope.memory ?? { recall: false, write: false };
  if (input.memory !== undefined && ((input.memory.recall === true && !dispatched.recall) || input.memory.write === true)) {
    throw createPrologueError("SUBAGENT_ESCALATION", "A continuation cannot read or write memory beyond what the dispatch did.");
  }
  const filter = continuedMemoryFilter(dispatched.filter as FrozenMemoryFilter | undefined, input.memory?.filter);
  const kinds = input.askUserReferenceKinds;
  if (kinds !== undefined && !narrowKinds(envelope.askUserReferenceKinds, kinds)) {
    throw createPrologueError("SUBAGENT_ESCALATION", "A continuation cannot widen the kinds of objects this subagent may ask about.");
  }
  const resolvedLoopback = network === undefined
    ? envelope.network.loopback
    : network.loopback === undefined
      ? envelope.network.loopback
      : envelope.network.loopback === true && network.loopback === true;
  return {
    ...input,
    // Kept as dispatched unless narrowed; a subagent never writes memory.
    memory: input.memory === undefined
      ? dispatched as NonNullable<AgentStartInput["memory"]>
      : { ...input.memory, recall: dispatched.recall && input.memory.recall !== false, write: false, ...(filter === undefined ? {} : { filter }) },
    toolNames: [...asked],
    mode,
    network: network === undefined
      ? { ...envelope.network }
      : {
          model: network.model === undefined ? envelope.network.model : envelope.network.model && network.model,
          web: network.web === undefined ? envelope.network.web : envelope.network.web && network.web,
          ...(resolvedLoopback === undefined ? {} : { loopback: resolvedLoopback }),
        },
    ...(input.sandbox === undefined && envelope.sandbox !== undefined
      ? { sandbox: envelope.sandbox as NonNullable<AgentStartInput["sandbox"]> }
      : {}),
    ...(kinds === undefined && envelope.askUserReferenceKinds !== undefined ? { askUserReferenceKinds: envelope.askUserReferenceKinds } : {}),
  };
}

export async function continueSubagent(input: {
  readonly runtime: Runtime;
  readonly registry: SubagentRegistry;
  readonly child: ExactRef<"subagent">;
  readonly expected?: Omit<SubagentTarget, "child">;
  readonly renewedRoot?: RenewedRoot;
  readonly start: StartRunInput;
  readonly agent: AgentStartInput;
  readonly history?: "session";
  readonly queued?: Parameters<Runtime["startAgentRun"]>[0]["queued"];
  readonly readOpening?: SessionOpeningReader;
  readonly maxReportSummaryChars: number;
  readonly onSettled?: (handle: SubagentHandle, report: SubagentReport) => void;
  readonly onInput?: (handle: SubagentHandle, inputId: string) => Promise<void>;
  readonly startRun?: (input: Parameters<Runtime["startAgentRun"]>[0], assertCurrent?: () => void) => ReturnType<Runtime["startAgentRun"]>;
  readonly barrier?: ChildStartBarrier;
  /** The board the child's step is on: the new attempt is opened and bound there (113-7 G2). */
  readonly boards: { readonly store: RunBoard; readonly limits: BoardLimits; readonly now: () => Promise<number> };
}): Promise<{ readonly run: Run; readonly control: AgentControl; readonly policy: PolicySnapshot }> {
  const handle = input.registry.get(input.child);
  if (handle === undefined) {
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
  let authority: SubagentAuthority | undefined = handle.authority;
  const withAuthority = (one: SubagentHandle): SubagentHandle => authority === undefined ? one : { ...one, authority };
  const assertCurrent = expected === undefined ? undefined : () => assertSubagentAuthority(input.boards.store, withAuthority(handle), input.registry);
  if (expected !== undefined) {
    requireSubagentTarget(input.registry, { child: input.child, ...expected });
    assertCurrent!();
    if (handle.state === "reconcile-required") throw createPrologueError("STORAGE_RECONCILE_REQUIRED", "This child needs reconciliation before it can continue.");
  }
  if (input.readOpening !== undefined && input.history !== "session") {
    throw createPrologueError("AGENT_START_INVALID", "A caller opening reader requires session history.");
  }
  const requestedAgent = structuredClone(input.agent);
  const start = structuredClone(input.start);
  const renewal = input.renewedRoot === undefined ? undefined : {
    previous: validateExactRef(input.renewedRoot.previous, "authorized-root"),
    current: validateExactRef(input.renewedRoot.current, "authorized-root"),
  };
  if (renewal !== undefined && (expected === undefined || start.rootRef !== undefined)) {
    throw createPrologueError("SUBAGENT_ESCALATION", "Renewing a workspace needs the exact parent and attempt and a single new grant.");
  }
  const renewed = renewal === undefined ? undefined : requireRenewedRoot(input.runtime, handle, renewal, requestedAgent.sandbox);
  const agent = narrowAgent(requestedAgent, handle);
  const root = renewal?.current ?? handle.root;
  const queued = freezeQueuedChoice(input.queued);
  const childRef = Object.freeze({ ...handle.ref });
  const release = claimContinuation(input.registry, childRef);
  let startedRun: Run | undefined;
  let handBack: ((state: string) => Promise<void>) | undefined;
  try {
    if (renewed !== undefined) {
      const workspace = input.runtime.workspace;
      await workspace.reader(renewed.ref, workspace.ignoreFor(renewed.ref), { observe: false }).list({});
    }
    const session = await input.runtime.sessions.open(handle.session);
    if (session === undefined) {
      throw createPrologueError("SESSION_NOT_ACTIVE", "That subagent's session is not available; nothing was started.");
    }
    const assertDispatch = renewal === undefined ? assertCurrent : () => {
      const target = expected!;
      const current = requireSubagentTarget(input.registry, { ...target, child: childRef, expectedRun: startedRun?.ref ?? target.expectedRun });
      assertSubagentAuthority(input.boards.store, withAuthority(current), input.registry);
      if (requireRenewedRoot(input.runtime, handle, renewal, requestedAgent.sandbox) !== renewed) {
        throw createPrologueError("SUBAGENT_ESCALATION", "The renewed workspace changed while preparing the attempt.");
      }
    };
    assertDispatch?.();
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
      note: "the app continued this subtask", atMs: await input.boards.now(), limits: input.boards.limits });
    const held = reopened.nodes.find((one) => one.id === step.node)!;
    authority = Object.freeze({ ...step, generation: held.generation });
    // Wherever the step ends up (handed back or not), the registry records it: the next continuation checks that generation.
    handBack = (state: string): Promise<void> => handBackStep({
      boards: input.boards, ref: step.board, step: { node: step.node, generation: authority!.generation }, above: held.parent,
      child: handle.session, parentSession: handle.parentSession, childKey: handle.key, state,
      onHandback: (generation) => { authority = Object.freeze({ ...authority!, generation }); },
    }).catch(() => undefined).then(() => { input.registry.recordAuthority(childRef, authority!); });
    input.barrier?.hold(handle.session.id);
    const started = await (input.startRun ?? input.runtime.startAgentRun)({
      session,
      collaboration: { board: step.board.id, node: step.node },
      ...(root === undefined ? {} : { rootRef: root }),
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
        ...(renewed === undefined ? {} : { sandbox: requestedAgent.sandbox ?? renewed.posture }),
        ...(handle.character === undefined ? {} : { characterRef: handle.character }),
      },
    }, assertDispatch);
    startedRun = started.run;
    /*
     * Bind the new attempt to the registry before its first turn: the live control plane (cancel, steer, wait) follows
     * this run, not the one that just finished.
     */
    let settleReport!: (report: SubagentReport) => void;
    const settled = new Promise<SubagentReport>((resolve) => { settleReport = resolve; });
    void settled.catch(() => undefined);
    const controls = childControls(started, settled, () => authority!, input.onInput);
    /*
     * 这一跑收工时把登记表带回终态：续跑也是同一个子任务的一次尝试，它的
     * 结果同样要落得下。正文只留最后一段助手发言——和派出的回报同一条口径。
     */
    let summary = "";
    started.run.subscribe((event) => {
      if (event.type === "tool-call") summary = "";
      else if (event.type === "text-delta") summary += event.text;
      // `tripped` is a terminal Run state too; the shared mapping records it as failed.
      else if (subagentReportStateFromEvent(event.type) !== undefined) {
        const state = subagentReportStateFromEvent(event.type)!;
        const max = Math.max(1, input.maxReportSummaryChars);
        const report = assertReportIsBounded(
          {
            sessionRef: handle.session,
            state,
            summary: summary.trim().length > 0 ? summary.trim().slice(0, max) : `the subagent ended as ${state} without saying anything`.slice(0, max),
            refs: [],
            terminal: true,
            ...(event.type === "failed" ? { error: { code: event.error.code } } : {}),
          },
          max,
        );
        // What the attempt leaves unfinished goes back to the dispatcher, as after the dispatch's own attempt.
        void handBack!(state).then(() => {
          input.registry.recordContinuationEnd(childRef, report);
          settleReport(report);
          input.onSettled?.({ ...handle, run: started.run.ref, ...(root === undefined ? {} : { root }), state }, report);
        });
      }
    });
    await input.registry.recordAttempt(childRef, started.run.ref, controls, renewal?.current);
    assertCurrent?.();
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
    if (startedRun === undefined && handBack !== undefined) {
      const step = authority!;
      await input.boards.store.abandonResume({ ref: step.board, nodeId: step.node, generation: step.generation,
        note: "the continuation did not start", atMs: await input.boards.now(), limits: input.boards.limits })
        .then(() => { input.registry.recordAuthority(childRef, step); }, () => handBack!("refused"));
    }
    throw error;
  } finally {
    release();
  }
}

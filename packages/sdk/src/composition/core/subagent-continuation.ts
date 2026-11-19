import type { PolicySnapshot } from "../../effect-policy/core/index.js";
import { freezeQueuedChoice } from "../../agent/core/index.js";
import { childControls } from "./subagent-completion.js";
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
import { assertReportIsBounded, type SubagentEnvelope, type SubagentHandle, type SubagentRegistry, type SubagentReport } from "../../orchestration/core/index.js";
import { subagentReportStateFromEvent, type ChildStartBarrier } from "../../orchestration/core/index.js";
import type { Run, SessionOpeningReader } from "../../session/core/index.js";
import { assertSubagentAuthority, requireSubagentTarget, type SubagentTarget } from "../../orchestration/core/index.js";
import { claimUnusedWorkspaceRoot } from "../../workspace/core/index.js";

const SANDBOX_RANK: Readonly<Record<string, number>> = { "read-only": 0, "workspace-write": 1, "danger-full-access": 2 };
const sandboxRank = (value: string | undefined) => value !== undefined && Object.hasOwn(SANDBOX_RANK, value) ? SANDBOX_RANK[value] : undefined;
type RenewedRoot = NonNullable<Parameters<Runtime["subagents"]["continue"]>[0]["renewedRoot"]>;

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
  if (root.trusted || root.workingDirectory !== "." || ceiling === undefined || granted === undefined || requested === undefined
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

const isReadOnlyMode = (mode: string): boolean => mode === "plan" || mode === "ask";

/** A continuation may keep the recorded mode or move to a read-only one; it must never move to a wider mode. */
function narrowMode(recorded: string, requested: string): boolean {
  return requested === recorded || (isReadOnlyMode(requested) && !isReadOnlyMode(recorded));
}

/** Every recorded kind must still be there; a new kind would widen the questions this attempt can ask. */
function narrowKinds(recorded: readonly Readonly<{ kind: string; title: string }>[] | undefined, requested: readonly Readonly<{ kind: string; title: string }>[]): boolean {
  if (recorded === undefined) return false;
  const held = new Set(recorded.map((one) => one.kind));
  return requested.every((one) => held.has(one.kind));
}

/**
 * The new attempt's input, intersected with the dispatch envelope. Anything the dispatch did not record is refused
 * rather than silently dropped: a continuation that cannot prove it is no wider must not start.
 */
function narrowAgent(input: AgentStartInput, handle: { readonly tools?: readonly string[]; readonly envelope?: SubagentEnvelope; readonly character?: ExactRef<"character"> }): AgentStartInput {
  const envelope = handle.envelope;
  if (handle.tools === undefined || envelope === undefined) {
    throw createPrologueError(
      "SUBAGENT_ESCALATION",
      "That subagent was dispatched before continuations recorded their permission envelope; nothing was started.",
    );
  }
  if (input.memory !== undefined || input.mount !== undefined) {
    throw createPrologueError("SUBAGENT_ESCALATION", "A continuation cannot add memory or mounts the dispatch did not record.");
  }
  if (input.guardrailNames !== undefined || input.budget !== undefined || input.workingDirectory !== undefined) {
    throw createPrologueError("SUBAGENT_ESCALATION", "A continuation cannot set guardrails, a budget or a working directory the dispatch did not record.");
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
  if (network !== undefined && ((network.model === true && !envelope.network.model) || (network.web === true && !envelope.network.web))) {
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
  const kinds = input.askUserReferenceKinds;
  if (kinds !== undefined && !narrowKinds(envelope.askUserReferenceKinds, kinds)) {
    throw createPrologueError("SUBAGENT_ESCALATION", "A continuation cannot widen the kinds of objects this subagent may ask about.");
  }
  return {
    ...input,
    // A continuation does not read memory: the recall recipe belonged to the dispatch (and its parent), not to this
    // attempt. Turning recall off is the narrowing direction and avoids freezing recall without a consumer/scene.
    memory: { recall: false, write: false },
    toolNames: [...asked],
    mode,
    network: network === undefined ? { ...envelope.network } : { model: envelope.network.model && network.model === true, web: envelope.network.web && network.web === true },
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
}): Promise<{ readonly run: Run; readonly control: AgentControl; readonly policy: PolicySnapshot }> {
  const handle = input.registry.get(input.child);
  if (handle === undefined) {
    throw createPrologueError("SUBAGENT_NOT_FOUND", `Subagent "${input.child.id}" is not registered.`);
  }
  if (handle.state === "running") {
    throw createPrologueError("SUBAGENT_STILL_RUNNING", `Subagent "${input.child.id}" is still running; wait for it or stop it before continuing.`);
  }
  const expected = input.expected === undefined ? undefined : structuredClone(input.expected);
  const assertCurrent = expected === undefined ? undefined : () => assertSubagentAuthority(input.runtime.boards, handle, input.registry);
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
      assertSubagentAuthority(input.runtime.boards, current, input.registry);
      if (requireRenewedRoot(input.runtime, handle, renewal, requestedAgent.sandbox) !== renewed) {
        throw createPrologueError("SUBAGENT_ESCALATION", "The renewed workspace changed while preparing the attempt.");
      }
    };
    assertDispatch?.();
    if (renewed !== undefined && !claimUnusedWorkspaceRoot(renewed)) {
      throw createPrologueError("SUBAGENT_ESCALATION", "A renewed workspace grant must be unused by other attempts.");
    }
    input.barrier?.hold(handle.session.id);
    const started = await (input.startRun ?? input.runtime.startAgentRun)({
      session,
      ...(root === undefined ? { workspace: "app" as const } : { rootRef: root }),
      ...(input.history === undefined ? {} : { history: input.history }),
      ...(queued === undefined ? {} : { queued }),
      ...(input.readOpening === undefined ? {} : { readOpening: input.readOpening }),
      start,
      agent: {
        ...agent,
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
    const controls = childControls(started, settled, undefined, input.onInput);
    /*
     * 这一跑收工时把登记表带回终态：续跑也是同一个子任务的一次尝试，它的
     * 结果同样要落得下。正文只留最后一段助手发言——和派出的回报同一条口径。
     */
    let summary = "";
    started.run.subscribe((event) => {
      if (event.type === "tool-call") summary = "";
      else if (event.type === "text-delta") summary += event.text;
      // `tripped` / `circuit-tripped` are terminal Run states too; the shared mapping records them as failed.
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
        input.registry.recordContinuationEnd(childRef, report);
        settleReport(report);
        input.onSettled?.({ ...handle, run: started.run.ref, ...(root === undefined ? {} : { root }), state }, report);
      }
    });
    await input.registry.recordAttempt(childRef, started.run.ref, controls, renewal?.current);
    assertCurrent?.();
    input.barrier?.release(handle.session.id);
    return { run: started.run, control: started.control, policy: started.policy };
  } catch (error) {
    input.barrier?.abort(handle.session.id);
    await startedRun?.cancel().catch(() => undefined);
    throw error;
  } finally {
    release();
  }
}

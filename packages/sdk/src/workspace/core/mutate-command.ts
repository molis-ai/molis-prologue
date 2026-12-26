/**
 * **命令与进程的实现。** 合同见 `mutate-contract.ts`，共用底座见 `mutate-context.ts`。
 */

import { createPrologueError, fingerprintJson, mintRef, type ClockReading } from "../../kernel/core/index.js";
import {
  commandDurationMs,
  describeSandboxGrants,
  commandProgressRelay,
  normalizeSandboxGrants,
  type BackgroundOutput,
  type PatchReceipt,
  type CommandReceipt,
  type SandboxGrants,
} from "../../host/core/index.js";
import { workspaceOperationKey, type MutatorContext } from "./mutate-context.js";
import { dispatchOutcomeUnknown, type CommandExecutionMode, type EffectChain, type EffectGate, type RuleMatcher } from "../../effect-policy/core/index.js";
import { assertNamedCommand, readOnlyArgv, type CommandPlan, type WorkspaceCommandProgress, type WorkspaceCommandReceipt, type WorkspaceMutator } from "./mutate-contract.js";
import { WORKSPACE_COMMAND_KIND } from "./resource-kinds.js";

// Only the write handler associates an applied receipt. Neither public command input nor a review key can set it.
const writeForCheck = new WeakMap<CommandPlan, PatchReceipt>();
export function prepareWriteCheck(
  writer: WorkspaceMutator, receipt: PatchReceipt,
  command: Pick<CommandPlan, "executable" | "argv" | "cwd" | "timeoutMs" | "operationKey" | "stdin">,
): CommandPlan {
  const plan = writer.prepareCommand(command);
  writeForCheck.set(plan, receipt);
  return plan;
}

/** 提案摘要里那一句「外加什么」。没点名就什么都不加。 */
function grantsSuffix(grants: SandboxGrants | undefined): string {
  return grants === undefined ? "" : ` (+ ${describeSandboxGrants(grants)})`;
}

const DEFAULT_ENV_ALLOWLIST = ["PATH", "HOME", "LANG", "TZ"] as const;
/** No business deadline unless the caller supplies one. Use the existing serializable duration representation. */
export const DEFAULT_COMMAND_TIMEOUT_MS = Number.MAX_SAFE_INTEGER;

/**
 * **命令与进程：准备 → 过门 → 派出，前台、后台、交互进程，以及取消和收场。**
 *
 * 放后台不降低门槛，交互进程每一次写也单独过门——这些最容易变成不过门的通用执行器。
 * 前台命令的停止原因、正在等人的那一笔、还活着的后台命令和交互进程，记在这一簇自己的状态里；
 * 取消状态（`cancellation`）和补丁共用。
 */
/** A literal executable token, including a relative workspace script where the caller permits one. */
export function isCommandToken(value: unknown): value is string {
  return typeof value === "string" && value !== "" && !/[\0\s;&|><$`]/.test(value);
}

export function attachCommandMutations(
  context: MutatorContext,
): Pick<
  WorkspaceMutator,
  | "prepareCommand"
  | "cancelCommand"
  | "abortForeground"
  | "startBackground"
  | "openInteractive"
  | "writeInteractive"
  | "readInteractive"
  | "closeInteractive"
  | "backgroundOutput"
  | "waitBackground"
  | "reapBackground"
  | "runCommand"
> {
  const { input, rootRef, runIdNow, boundOrigin, gated, gates, cancellation } = context;
  /**
   * 这一份 mutator 起过、还没收掉的后台命令。Run 结束时按它清场。
   *
   * 名单里留没留一条已经结束的，**在结果上看不出来**：`cancelCommand`
   * 对一条已经结束的命令返回 `false`，收场名单里也就不会有它。所以
   * 下面那几处 `delete` 是**防止这个集合无限长**，不是行为——一个跑了
   * 一整天的 mutator 起过几千条命令，那才是它们的用处。
   */
  const started = new Set<string>();
  /** 这一份 mutator 开过、还没关的交互进程。Run 结束时一起关掉。 */
  type StopState = { reason?: "cancelled" | "timed-out" };
  const sessions = new Map<string, StopState>();
  /**
   * 还活着的后台命令与交互进程各自登记在放行它们的那一笔上：App 撤了那一笔所靠的授权，就停下它们（`stopOnRevoke`）。
   * 进程收掉时退订。
   */
  const revocationHolds = new Map<string, () => void>();
  const holdUntilRevoked = (effect: Parameters<EffectChain["stopOnRevoke"]>[0], id: string, stop: () => Promise<unknown>): void => {
    revocationHolds.set(id, input.effects.stopOnRevoke(effect, () => {
      void stop().catch(() => undefined);
    }));
  };
  const releaseHold = (id: string): void => {
    revocationHolds.get(id)?.();
    revocationHolds.delete(id);
  };
  /** 正在等人或正在派出的前台命令。取消按它通知 Host。 */
  const inflight = new Map<string, number>();
  /**
   * 这一笔前台操作第一次已接受的停止原因。
   *
   * 记在 mutator 上、跟 commandId 走：工具期限和 Run 取消都经
   * `cancelCommand`，Host 只看得见「收到了取消」。第一次留下，迟到的
   * 改不掉；已经正常完成的回执不会因为事后通知被改成停止。
   */
  // A reachable plan can still be submitted. A live interactive session may
  // outlast its plan. Both retain the same first stop without owning one another.
  const commands = new Map<string, StopState>();
  const forgetPlan = new FinalizationRegistry<string>(id => { commands.delete(id); });
  const rememberStop = (id: string, reason: "cancelled" | "timed-out"): void => {
    const state = commands.get(id) ?? sessions.get(id);
    if (state) state.reason ??= reason;
  };
  const requestCancel = async (
    commandId: string,
    reason: "cancelled" | "timed-out",
  ): Promise<boolean> => {
    rememberStop(commandId, reason);
    if (revocationHolds.has(commandId) && !sessions.has(commandId)) started.add(commandId);
    const stopped = await input.host.cancelCommand(commandId);
    started.delete(commandId);
    if (!sessions.has(commandId)) releaseHold(commandId);
    return stopped;
  };
  const closeInteractive = async (sessionId: string): Promise<void> => {
    const state = sessions.get(sessionId);
    if (state) state.reason ??= "cancelled";
    input.effects.forget(interactiveWriteMatcher(sessionId));
    await input.host.closeInteractive(sessionId);
    // The workspace relinquishes this handle. Consume the Host's retained final read
    // unless an outstanding reader already collected it.
    await input.host.readInteractive({ sessionId, waitMs: 0 }).catch(() => undefined);
    if (sessions.delete(sessionId)) releaseHold(sessionId);
  };
  const stoppedBeforeDispatch = (commandId: string): boolean =>
    cancellation.signal.aborted || commands.get(commandId)?.reason !== undefined;
  const notDispatchedError = () =>
    createPrologueError(
      "CANCELLED",
      cancellation.signal.aborted
        ? "This run was cancelled; the command was not dispatched."
        : "This command was stopped before it was dispatched.",
    );

  // Execution mode changes what the user sees and approves. Keep the same discriminator for both.
  const modes = new WeakMap<CommandPlan, CommandExecutionMode>();
  const authorizeCommand = async (plan: CommandPlan, now: ClockReading, mode: CommandExecutionMode, gate?: EffectGate) => {
    if (mode === "interactive" && plan.stdin !== undefined) {
      throw createPrologueError("RUNTIME_OPTIONS_INVALID", "An interactive session has a live standard input; write to it instead of giving one.");
    }
    if (modes.has(plan) && modes.get(plan) !== mode) {
      throw createPrologueError("EFFECT_NOT_AUTHORIZED", "Prepare a separate command for this execution mode.");
    }
    modes.set(plan, mode);
    const stopped = () => stoppedBeforeDispatch(plan.commandId);
    if (stopped()) throw notDispatchedError();
    const { fingerprint: _display, commandId: _handle, ...operation } = plan;
    const written = writeForCheck.get(plan);
    if (written) {
      if (mode !== "foreground" || plan.escalate || plan.grants ||
          plan.envAllowlist.length !== DEFAULT_ENV_ALLOWLIST.length ||
          DEFAULT_ENV_ALLOWLIST.some((name, i) => name !== plan.envAllowlist[i])) {
        throw createPrologueError("EFFECT_NOT_AUTHORIZED", "A write check must use the standard foreground command environment.");
      }
      context.assertPrepared(written, "applied");
    }
    const scope = written ? { afterWrite: { rootRef, path: written.path, cwd: plan.cwd, timeoutMs: plan.timeoutMs } } : {};
    const inputFingerprint = await workspaceOperationKey({ root: rootRef, run: runIdNow(), mode, operation, ...scope });
    const background = mode === "background" || mode === "outliving";
    const suffix = mode === "interactive" ? " (interactive session)"
      : mode === "outliving" ? " (in the background, survives the run)" : background ? " (in the background)" : "";
    const effect = await gated(
      {
        kind: "exec",
        subject: { what: "command", executable: plan.executable, argv: plan.argv, executionMode: mode, ...scope },
        ...(plan.escalate === true ? { escalation: true as const } : {}),
        ...(plan.grants === undefined ? {} : { grants: plan.grants }),
        summary: `${plan.executable} ${plan.argv.join(" ")}`.trim() +
          (plan.escalate === true ? " (outside the sandbox)" : "") + grantsSuffix(plan.grants) + suffix,
        inputFingerprint,
      },
      now,
      gates.gateFor(gate, stopped),
      () => input.publishReview(Object.freeze({
        kind: WORKSPACE_COMMAND_KIND,
        version: 1,
        rootRef,
        executable: plan.executable,
        argv: plan.argv,
        cwd: plan.cwd,
        envAllowlist: plan.envAllowlist,
        timeoutMs: plan.timeoutMs,
        escalate: plan.escalate === true,
        ...(plan.grants === undefined ? {} : { grants: plan.grants }),
        ...(background && { background: true as const }),
        ...(mode === "outliving" && { outlivesRun: true as const }),
        ...(mode === "interactive" && { interactive: true as const }),
        ...(plan.operationKey === undefined ? {} : { operationKey: plan.operationKey }),
        ...(plan.stdin === undefined ? {} : { stdin: plan.stdin }),
      })),
      () => {
        context.assertPrepared(plan, "command");
        if (stopped()) throw notDispatchedError();
      },
    );
    if (stopped() || effect.state === "cancelled") {
      if (effect.state === "awaiting-approval" || effect.state === "authorized") await input.effects.cancel(effect.ref);
      throw notDispatchedError();
    }
    return effect;
  };

  // The caller cannot clean up a handle that has not yet been delivered. Keep
  // ownership across Host launch, the dispatch receipt, and its durable commit.
  const launchProcess = async (
    plan: CommandPlan, now: ClockReading, mode: Exclude<CommandExecutionMode, "foreground">, gate?: EffectGate,
  ): Promise<string> => {
    context.assertPrepared(plan, "command");
    const effect = await authorizeCommand(plan, now, mode, gate);
    let handle: string | undefined;
    const register = (id: string) => {
      if (mode === "interactive") sessions.set(id, commands.get(plan.commandId)!);
      else started.add(id);
    };
    const stop = (id: string) => mode === "interactive" ? closeInteractive(id) : requestCancel(id, "cancelled");
    try {
      await input.effects.dispatch(effect.ref, {
        recheck: () => input.limits.mayRunCommands && !stoppedBeforeDispatch(plan.commandId),
        run: async () => {
          if (stoppedBeforeDispatch(plan.commandId)) throw notDispatchedError();
          context.assertPrepared(plan, "command");
          try {
            handle = mode === "interactive"
              ? (await input.host.openInteractive({ rootRef, ...plan })).sessionId
              : (await input.host.startBackgroundCommand({ rootRef, ...plan })).commandId;
          } catch (error) {
            if (dispatchOutcomeUnknown(error)) {
              // The preassigned cancellation id is usable even without a returned handle.
              register(plan.commandId);
              await stop(plan.commandId).catch(() => undefined);
            }
            throw error;
          }
          register(handle);
          const id = handle;
          holdUntilRevoked(effect.ref, id, () => stop(id));
        },
      });
      if (handle === undefined) throw createPrologueError("COMMAND_FAILED", "No process handle was returned.");
      if (stoppedBeforeDispatch(plan.commandId)) {
        throw createPrologueError("CANCELLED", "The process was stopped before handoff.");
      }
      if (mode === "interactive") coverInteractiveWrites(input.effects, handle, runIdNow());
      if (mode === "outliving") started.delete(handle);
      return handle;
    } catch (error) {
      // An unconfirmed stop remains registered for reapBackground. Preserve the
      // dispatch failure, especially when the effect requires reconciliation.
      if (handle !== undefined) await stop(handle).catch(() => undefined);
      throw error;
    }
  };

  return {
    prepareCommand({ executable, argv, cwd, envAllowlist, timeoutMs, escalate, grants, operationKey, stdin }): CommandPlan {
      if (!input.limits.mayRunCommands) {
        // plan 态：命令次数必须为零，**连 shell 一起禁**。
        throw createPrologueError(
          "COMMAND_DENIED",
          `The "${input.limits.mode}" mode may not run commands.`,
        );
      }
      if (typeof executable !== "string" || executable.trim() === "") {
        throw createPrologueError("COMMAND_DENIED", "A command needs an executable name.");
      }
      assertNamedCommand(input.limits, [executable, ...(argv ?? [])].join(" "));
      argv = readOnlyArgv(input.limits, executable, argv ?? []);
      // 一段 shell 字符串会被拆成「可执行文件」加参数——那正是要挡住的。
      if (!isCommandToken(executable)) {
        throw createPrologueError(
          "COMMAND_DENIED",
          "A command must be a bare executable name plus argv, not a shell string.",
        );
      }
      /*
       * 出沙箱（`escalate`）已经盖住「沙箱内多要这几样」：两句一起说时按出沙箱那一笔算，点名的那几样不再单列
       * （`W-05`）。出沙箱照样单独过门、照样再问。
       * 第一道边界：App 或模型给的原始输入在这里核形状、正规化——一起给时形状照样核。
       */
      const normalized = grants === undefined ? undefined : normalizeSandboxGrants(grants);
      if (escalate === true && !input.commandEscalation) {
        throw createPrologueError("HOST_CAPABILITY_MISSING", "The Host has not enabled commands outside this workspace.");
      }
      const named = escalate === true ? undefined : normalized;
      const trustedKey =
        typeof operationKey === "string" && operationKey.trim() !== "" ? operationKey : undefined;
      const plan = {
        executable,
        argv: Object.freeze([...(argv ?? [])]),
        cwd: cwd ?? input.root.workingDirectory,
        envAllowlist: Object.freeze([...(envAllowlist ?? DEFAULT_ENV_ALLOWLIST)]),
        timeoutMs: commandDurationMs(timeoutMs ?? input.commandTimeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS),
        // 进指纹：沙箱内外是**两笔**，不是同一笔换了个开关。
        ...(escalate === true ? { escalate: true as const } : {}),
        // 同理：点了名的也是另一笔——人批的是「外加这几样」。
        ...(named === undefined ? {} : { grants: named }),
        ...(trustedKey === undefined ? {} : { operationKey: trustedKey }),
        // 换了输入就是另一笔：人批的是「拿这一份跑」。
        ...(typeof stdin === "string" ? { stdin } : {}),
      };
      /*
       * `commandId` **不进指纹**。
       *
       * 指纹回答的是「这是不是同一笔」；两次同样的命令就该是同一笔，
       * 而它们各有各的取消凭据。把它算进去的话，幂等和批准都会因为
       * 一个每次都不同的 id 而永远对不上。
       *
       * 授权根、真实 Run、执行侧 operationKey 要进来：同检查在同 Run
       * 修完再跑是新的一笔；新 Run / 新根也是新的一笔。
       */
      const commandId = `cmd-${input.newId()}`;
      const runNow = runIdNow();
      const prepared = context.prepared({
        ...plan,
        commandId,
        fingerprint: fingerprintJson({ root: rootRef, run: runNow, plan }),
      }, runNow, "command");
      commands.set(commandId, {});
      forgetPlan.register(prepared, commandId);
      return prepared;
    },

    async cancelCommand(commandId, reason): Promise<boolean> {
      return requestCancel(commandId, reason === "timed-out" ? "timed-out" : "cancelled");
    },

    async abortForeground(): Promise<void> {
      cancellation.abort();
      // 先记下原因再等 Host：和工具期限交错时，第一次接受的留下。
      for (const id of inflight.keys()) {
        rememberStop(id, "cancelled");
      }
      await gates.cancelAwaiting();
      await Promise.all([...inflight.keys()].map((id) => requestCancel(id, "cancelled")));
    },

    async startBackground(plan, now, options): Promise<{ commandId: string }> {
      return { commandId: await launchProcess(plan, now, options?.outlive ? "outliving" : "background", options?.gate) };
    },

    async openInteractive(plan, now, options): Promise<{ sessionId: string }> {
      return { sessionId: await launchProcess(plan, now, "interactive", options?.gate) };
    },

    async writeInteractive({ sessionId, text }, now, options): Promise<void> {
      /*
       * **每一次写仍然送进链**（取消、撤权、地板、显式拒绝照样拦得住），写什么进提案摘要，人看得见。
       * 开进程时那一道门已经批过往这个会话里写（见 `openInteractive`），所以默认不再逐行问。
       */
      const state = sessions.get(sessionId);
      const stopped = (): boolean => cancellation.signal.aborted || state?.reason !== undefined;
      if (stopped()) throw notDispatchedError();
      const origin = boundOrigin(options?.gate);
      const runNow = runIdNow();
      const effect = await gated(
        {
          kind: "exec",
          subject: { what: "command", executable: "stdin", argv: [sessionId] },
          summary: `write to interactive session ${sessionId}: ${text.slice(0, 200)}`,
          inputFingerprint: fingerprintJson({
            kind: "stdin",
            root: rootRef.id,
            ...(runNow === undefined ? {} : { run: runNow }),
            operation: input.newId(),
            sessionId,
            text,
          }),
          ...(origin === undefined ? {} : { origin }),
        },
        now,
        gates.gateFor(options?.gate, stopped),
      );
      if (stopped() || effect.state === "cancelled") {
        if (effect.state === "awaiting-approval") await input.effects.cancel(effect.ref);
        throw notDispatchedError();
      }
      await input.effects.dispatch(effect.ref, {
        recheck: () => input.limits.mayRunCommands && !stopped(),
        run: async () => {
          if (stopped()) throw notDispatchedError();
          await input.host.writeInteractive({ sessionId, text });
        },
      });
    },

    async readInteractive(sessionId, cursor, stderrCursor, waitMs): Promise<BackgroundOutput> {
      return input.host.readInteractive({
        ...(waitMs === undefined ? {} : { waitMs }),
        ...(stderrCursor === undefined ? {} : { stderrCursor }),
        sessionId,
        ...(cursor === undefined ? {} : { cursor }),
      });
    },

    closeInteractive,

    async backgroundOutput(commandId, cursor, stderrCursor): Promise<BackgroundOutput> {
      return input.host.readBackgroundOutput({
        ...(stderrCursor === undefined ? {} : { stderrCursor }),
        commandId,
        ...(cursor === undefined ? {} : { cursor }),
      });
    },

    async waitBackground(commandId): Promise<CommandReceipt> {
      const receipt = await input.host.waitBackgroundCommand(commandId);
      started.delete(commandId);
      releaseHold(commandId);
      return receipt;
    },

    async reapBackground(): Promise<readonly string[]> {
      const results = await Promise.allSettled([
        ...[...sessions.keys()].map(async id => { await closeInteractive(id); return id; }),
        ...[...started].map(async id => (await requestCancel(id, "cancelled")) ? id : undefined),
      ]);
      const killed: string[] = [];
      for (const result of results) {
        if (result.status === "rejected") {
          throw createPrologueError("COMMAND_FAILED", "Process cleanup is not confirmed. Only unconfirmed handles require cleanup.");
        }
        if (result.value !== undefined) killed.push(result.value);
      }
      return Object.freeze(killed);
    },

    async runCommand(plan, now, gate, onProgress): Promise<WorkspaceCommandReceipt> {
      context.assertPrepared(plan, "command");
      // A rejected concurrent retry must not remove the live dispatch from abortForeground.
      inflight.set(plan.commandId, (inflight.get(plan.commandId) ?? 0) + 1);
      let dispatched = false, authorized = false;
      let bytes: number | undefined;
      const report = (phase: WorkspaceCommandProgress["phase"], tail?: readonly string[]): void => {
        if (!onProgress) return;
        try {
          onProgress({ commandId: plan.commandId, phase, ...(bytes !== undefined && { bytes }), ...(tail?.length && { tail }) });
        } catch { /* A presentation listener cannot change approval, dispatch or outcome. */ }
      };
      const relay = onProgress && commandProgressRelay(sample => {
        bytes = sample.bytes;
        report("running", bytes ? sample.tail : undefined);
      }, () => !stoppedBeforeDispatch(plan.commandId));
      try {
        const effect = await authorizeCommand(plan, now, "foreground", gate);
        authorized = effect.state === "authorized";
        if (authorized) report("authorized");
        if (stoppedBeforeDispatch(plan.commandId)) {
          if (effect.state === "awaiting-approval" || effect.state === "authorized") await input.effects.cancel(effect.ref);
          throw notDispatchedError();
        }
        let receipt: CommandReceipt | undefined;
        await input.effects.dispatch(effect.ref, {
          recheck: () => input.limits.mayRunCommands,
          timeoutMs: plan.timeoutMs,
          run: async () => {
            if (stoppedBeforeDispatch(plan.commandId)) {
              throw notDispatchedError();
            }
            dispatched = true;
            report("dispatched");
            if (stoppedBeforeDispatch(plan.commandId)) throw notDispatchedError();
            context.assertPrepared(plan, "command");
            receipt = await input.host.runCommand({ rootRef, ...plan }, relay?.push);
          },
        });
        if (receipt === undefined) {
          throw createPrologueError("COMMAND_FAILED", "The command produced no receipt.");
        }
        const reason = commands.get(plan.commandId)?.reason;
        return Object.freeze({
          ...receipt,
          commandId: plan.commandId,
          effectRef: effect.ref,
          ...(receipt.cancelled && reason !== undefined ? { stopReason: reason } : {}),
        });
      } finally {
        relay?.finish();
        if (authorized || dispatched) report("finished");
        const remaining = inflight.get(plan.commandId)! - 1;
        if (remaining) inflight.set(plan.commandId, remaining);
        else inflight.delete(plan.commandId);
      }
    }
  };
}

function interactiveWriteMatcher(sessionId: string): RuleMatcher {
  const match: RuleMatcher = {
    what: "command",
    executable: "stdin",
    argvPrefix: Object.freeze([sessionId]),
  };
  return Object.freeze(match);
}

/**
 * 开这个交互进程时过的那一道门**也盖住之后往里写**：人批的是「开一个 shell 来用」，不是「开一个 shell、然后每敲
 * 一行再问我一次」。只盖这一个会话（`stdin` + 会话号），记在这一跑上，跑完或关掉会话就不再算；地板与显式拒绝照样盖得过它。
 */
function coverInteractiveWrites(effects: EffectChain, sessionId: string, runId: string | undefined): void {
  effects.remember(
    Object.freeze({
      source: "runtime",
      effect: "allow",
      standing: true,
      match: interactiveWriteMatcher(sessionId),
      why: "Opening this interactive session was allowed; writing to it is part of that.",
    }),
    runId === undefined ? undefined : { run: mintRef("run", runId) },
  );
}

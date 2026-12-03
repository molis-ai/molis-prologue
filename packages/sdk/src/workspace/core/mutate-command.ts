/**
 * **命令与进程的实现。** 合同见 `mutate-contract.ts`，共用底座见 `mutate-context.ts`。
 */

import { createPrologueError, fingerprintJson, mintRef } from "../../kernel/core/index.js";
import {
  describeSandboxGrants,
  normalizeSandboxGrants,
  type BackgroundOutput,
  type CommandReceipt,
  type SandboxGrants,
} from "../../host/core/index.js";
import type { MutatorContext } from "./mutate-context.js";
import type { EffectChain, RuleMatcher } from "../../effect-policy/core/index.js";
import { assertNamedCommand, readOnlyArgv, type CommandPlan, type WorkspaceCommandReceipt, type WorkspaceMutator } from "./mutate-contract.js";
import { WORKSPACE_COMMAND_KIND } from "./resource-kinds.js";

/** 提案摘要里那一句「外加什么」。没点名就什么都不加。 */
function grantsSuffix(grants: SandboxGrants | undefined): string {
  return grants === undefined ? "" : ` (+ ${describeSandboxGrants(grants)})`;
}

const DEFAULT_ENV_ALLOWLIST = ["PATH", "HOME", "LANG", "TZ"] as const;
/**
 * 调用方不给 `timeoutMs` 时一条命令跑多久（`config.workspace.commandTimeoutMs` 的默认值）。构建、装依赖、跑测试
 * 常常过一分钟，所以默认两分钟（`W-05`）；模型的 `run-command` 不走这里，它跟这次调用的期限。
 */
export const DEFAULT_COMMAND_TIMEOUT_MS = 120_000;

/**
 * **命令与进程：准备 → 过门 → 派出，前台、后台、交互进程，以及取消和收场。**
 *
 * 放后台不降低门槛，交互进程每一次写也单独过门——这些最容易变成不过门的通用执行器。
 * 前台命令的停止原因、正在等人的那一笔、还活着的后台命令和交互进程，记在这一簇自己的状态里；
 * 取消状态（`cancellation`）和补丁共用。
 */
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
  const sessions = new Set<string>();
  /**
   * 还活着的后台命令与交互进程各自登记在放行它们的那一笔上：App 撤了那一笔所靠的授权，就停下它们（`stopOnRevoke`）。
   * 进程收掉时退订。
   */
  const revocationHolds = new Map<string, () => void>();
  const holdUntilRevoked = (effect: Parameters<EffectChain["stopOnRevoke"]>[0], id: string, stop: () => Promise<unknown>): void => {
    revocationHolds.set(id, input.effects.stopOnRevoke(effect, () => {
      revocationHolds.delete(id);
      void stop().catch(() => undefined);
    }));
  };
  const releaseHold = (id: string): void => {
    revocationHolds.get(id)?.();
    revocationHolds.delete(id);
  };
  /** 正在等人或正在派出的前台命令。取消按它通知 Host。 */
  const inflight = new Set<string>();
  /**
   * 这一笔前台操作第一次已接受的停止原因。
   *
   * 记在 mutator 上、跟 commandId 走：工具期限和 Run 取消都经
   * `cancelCommand`，Host 只看得见「收到了取消」。第一次留下，迟到的
   * 改不掉；已经正常完成的回执不会因为事后通知被改成停止。
   */
  const MAX_STOP_INTENTS = 4096;
  const stopIntent = new Map<string, "cancelled" | "timed-out">();
  /** 派出前即被取消的命令号：与活跃 `stopIntent` 分开记，既防重放跑出进程，又不挤占仍在运行的交互/后台停止意图槽位。 */
  const cancelledBeforeDispatch = new Set<string>();
  const rememberStop = (commandId: string, reason: "cancelled" | "timed-out"): void => {
    if (!stopIntent.has(commandId)) {
      stopIntent.set(commandId, reason);
      while (stopIntent.size > MAX_STOP_INTENTS) {
        const oldest = stopIntent.keys().next().value;
        if (oldest === undefined) break;
        stopIntent.delete(oldest);
      }
    }
  };
  const rememberPreCancelled = (commandId: string): void => {
    cancelledBeforeDispatch.delete(commandId);
    cancelledBeforeDispatch.add(commandId);
    while (cancelledBeforeDispatch.size > MAX_STOP_INTENTS) {
      const oldest = cancelledBeforeDispatch.values().next().value;
      if (oldest === undefined) break;
      cancelledBeforeDispatch.delete(oldest);
    }
  };
  const requestCancel = async (
    commandId: string,
    reason: "cancelled" | "timed-out",
  ): Promise<boolean> => {
    rememberStop(commandId, reason);
    started.delete(commandId);
    releaseHold(commandId);
    return input.host.cancelCommand(commandId);
  };
  const stoppedBeforeDispatch = (commandId: string): boolean =>
    cancellation.aborted || stopIntent.has(commandId) || cancelledBeforeDispatch.has(commandId);
  const notDispatchedError = () =>
    createPrologueError(
      "CANCELLED",
      cancellation.aborted
        ? "This run was cancelled; the command was not dispatched."
        : "This command was stopped before it was dispatched.",
    );

  return {
    prepareCommand({ executable, argv, cwd, envAllowlist, timeoutMs, escalate, grants, operationKey }): CommandPlan {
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
      if (/[\s;&|><$`]/.test(executable)) {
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
      const named = escalate === true ? undefined : normalized;
      const trustedKey =
        typeof operationKey === "string" && operationKey.trim() !== "" ? operationKey : undefined;
      const plan = {
        executable,
        argv: Object.freeze([...(argv ?? [])]),
        cwd: cwd ?? input.root.workingDirectory,
        envAllowlist: Object.freeze([...(envAllowlist ?? DEFAULT_ENV_ALLOWLIST)]),
        timeoutMs: timeoutMs ?? input.commandTimeoutMs ?? DEFAULT_COMMAND_TIMEOUT_MS,
        // 进指纹：沙箱内外是**两笔**，不是同一笔换了个开关。
        ...(escalate === true ? { escalate: true as const } : {}),
        // 同理：点了名的也是另一笔——人批的是「外加这几样」。
        ...(named === undefined ? {} : { grants: named }),
        ...(trustedKey === undefined ? {} : { operationKey: trustedKey }),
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
      return Object.freeze({
        ...plan,
        commandId,
        fingerprint: fingerprintJson({
          kind: "command",
          root: rootRef.id,
          ...(runNow === undefined ? {} : { run: runNow }),
          ...(trustedKey === undefined ? {} : { operation: trustedKey }),
          executable: plan.executable,
          argv: plan.argv,
          cwd: plan.cwd,
          envAllowlist: plan.envAllowlist,
          timeoutMs: plan.timeoutMs,
          ...(plan.escalate === true ? { escalate: true } : {}),
          ...(plan.grants === undefined ? {} : { grants: plan.grants }),
        }),
      });
    },

    async cancelCommand(commandId, reason): Promise<boolean> {
      return requestCancel(commandId, reason === "timed-out" ? "timed-out" : "cancelled");
    },

    async abortForeground(): Promise<void> {
      cancellation.aborted = true;
      cancellation.controller.abort();
      // 先记下原因再等 Host：和工具期限交错时，第一次接受的留下。
      for (const id of inflight) {
        rememberStop(id, "cancelled");
      }
      await gates.cancelAwaiting();
      await Promise.all([...inflight].map((id) => requestCancel(id, "cancelled")));
    },

    async startBackground(plan, now, options): Promise<{ commandId: string }> {
      /*
       * Reviewed like any command: the person sees exactly what will run, and that it keeps running — the review says
       * it is a background command, and whether it outlives this run.
       */
      const reviewRef = await input.publishReview(
        Object.freeze({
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
          background: true,
          ...(options?.outlive === true ? { outlivesRun: true } : {}),
          ...(plan.operationKey === undefined ? {} : { operationKey: plan.operationKey }),
        }),
      );
      const effect = await gated(
        {
          kind: "exec",
          subject: { what: "command", executable: plan.executable, argv: plan.argv },
          ...(plan.escalate === true ? { escalation: true as const } : {}),
          ...(plan.grants === undefined ? {} : { grants: plan.grants }),
          // 摘要里说清是后台——人批的是「让它在后台一直跑」，那和
          // 「跑一下就完」不是同一件事。
          summary:
            `${plan.executable} ${plan.argv.join(" ")}`.trim() + grantsSuffix(plan.grants) + " (in the background)",
          inputFingerprint: plan.fingerprint,
          reviewRef,
        },
        now,
        gates.gateFor(options?.gate, () => stoppedBeforeDispatch(plan.commandId)),
      );
      if (stoppedBeforeDispatch(plan.commandId) || effect.state === "cancelled") {
        if (effect.state === "awaiting-approval") await input.effects.cancel(effect.ref);
        throw notDispatchedError();
      }
      let handle: { commandId: string } | undefined;
      await input.effects.dispatch(effect.ref, {
        recheck: () => input.limits.mayRunCommands && !stoppedBeforeDispatch(plan.commandId),
        run: async () => {
          if (stoppedBeforeDispatch(plan.commandId)) throw notDispatchedError();
          handle = await input.host.startBackgroundCommand({ rootRef, ...plan });
        },
      });
      if (handle === undefined) {
        throw createPrologueError("COMMAND_FAILED", "That background command produced no handle.");
      }
      if (options?.outlive !== true) started.add(handle.commandId);
      const { commandId } = handle;
      holdUntilRevoked(effect.ref, commandId, () => requestCancel(commandId, "cancelled"));
      return handle;
    },

    async openInteractive(plan, now, options): Promise<{ sessionId: string }> {
      const origin = boundOrigin(options?.gate);
      const effect = await gated(
        {
          kind: "exec",
          subject: { what: "command", executable: plan.executable, argv: plan.argv },
          ...(plan.escalate === true ? { escalation: true as const } : {}),
          ...(plan.grants === undefined ? {} : { grants: plan.grants }),
          summary:
            `${plan.executable} ${plan.argv.join(" ")}`.trim() + grantsSuffix(plan.grants) + " (interactive session)",
          inputFingerprint: plan.fingerprint,
          ...(origin === undefined ? {} : { origin }),
        },
        now,
        gates.gateFor(options?.gate, () => stoppedBeforeDispatch(plan.commandId)),
      );
      if (stoppedBeforeDispatch(plan.commandId) || effect.state === "cancelled") {
        if (effect.state === "awaiting-approval") await input.effects.cancel(effect.ref);
        throw notDispatchedError();
      }
      let handle: { sessionId: string } | undefined;
      await input.effects.dispatch(effect.ref, {
        recheck: () => input.limits.mayRunCommands && !stoppedBeforeDispatch(plan.commandId),
        run: async () => {
          if (stoppedBeforeDispatch(plan.commandId)) throw notDispatchedError();
          handle = await input.host.openInteractive({ rootRef, ...plan });
        },
      });
      if (handle === undefined) {
        throw createPrologueError("COMMAND_FAILED", "That interactive session produced no handle.");
      }
      sessions.add(handle.sessionId);
      coverInteractiveWrites(input.effects, handle.sessionId, runIdNow());
      const { sessionId } = handle;
      holdUntilRevoked(effect.ref, sessionId, async () => {
        sessions.delete(sessionId);
        stopIntent.delete(sessionId);
        input.effects.forget(interactiveWriteMatcher(sessionId));
        await input.host.closeInteractive(sessionId);
      });
      return handle;
    },

    async writeInteractive({ sessionId, text }, now, options): Promise<void> {
      /*
       * **每一次写仍然送进链**（取消、撤权、地板、显式拒绝照样拦得住），写什么进提案摘要，人看得见。
       * 开进程时那一道门已经批过往这个会话里写（见 `openInteractive`），所以默认不再逐行问。
       */
      const stopped = (): boolean => cancellation.aborted || stopIntent.has(sessionId);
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

    async readInteractive(sessionId, cursor): Promise<BackgroundOutput> {
      return input.host.readInteractive({
        sessionId,
        ...(cursor === undefined ? {} : { cursor }),
      });
    },

    async closeInteractive(sessionId): Promise<void> {
      sessions.delete(sessionId);
      stopIntent.delete(sessionId);
      releaseHold(sessionId);
      input.effects.forget(interactiveWriteMatcher(sessionId));
      await input.host.closeInteractive(sessionId);
    },

    async backgroundOutput(commandId, cursor): Promise<BackgroundOutput> {
      return input.host.readBackgroundOutput({
        commandId,
        ...(cursor === undefined ? {} : { cursor }),
      });
    },

    async waitBackground(commandId): Promise<CommandReceipt> {
      const receipt = await input.host.waitBackgroundCommand(commandId);
      started.delete(commandId);
      stopIntent.delete(commandId);
      releaseHold(commandId);
      return receipt;
    },

    async reapBackground(): Promise<readonly string[]> {
      const killed: string[] = [];
      // 交互进程和后台命令一起收：两样都是「还活着的子进程」。
      for (const sessionId of [...sessions]) {
        await input.host.closeInteractive(sessionId);
        sessions.delete(sessionId);
        stopIntent.delete(sessionId);
        releaseHold(sessionId);
        input.effects.forget(interactiveWriteMatcher(sessionId));
        killed.push(sessionId);
      }
      for (const commandId of [...started]) {
        if (await input.host.cancelCommand(commandId)) {
          killed.push(commandId);
        }
        started.delete(commandId);
        stopIntent.delete(commandId);
        releaseHold(commandId);
      }
      return Object.freeze(killed);
    },

    async runCommand(plan, now, gate): Promise<WorkspaceCommandReceipt> {
      inflight.add(plan.commandId);
      let dispatched = false;
      try {
        if (stoppedBeforeDispatch(plan.commandId)) {
          throw notDispatchedError();
        }
        const reviewRef = await input.publishReview(
          Object.freeze({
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
            ...(plan.operationKey === undefined ? {} : { operationKey: plan.operationKey }),
          }),
        );
        const wrappedGate = gates.gateFor(gate, () => stoppedBeforeDispatch(plan.commandId));
        const effect = await gated(
          {
            kind: "exec",
            subject: { what: "command", executable: plan.executable, argv: plan.argv },
            // 逃出沙箱的一律再问。见 `PolicyTarget.escalation`。
            ...(plan.escalate === true ? { escalation: true as const } : {}),
            // 沙箱内点名多要的也再问。见 `PolicyTarget.grants`。
            ...(plan.grants === undefined ? {} : { grants: plan.grants }),
            summary:
              `${plan.executable} ${plan.argv.join(" ")}`.trim() +
              (plan.escalate === true ? " (outside the sandbox)" : "") +
              grantsSuffix(plan.grants),
            inputFingerprint: plan.fingerprint,
            reviewRef,
          },
          now,
          wrappedGate,
        );
        if (stoppedBeforeDispatch(plan.commandId) || effect.state === "cancelled") {
          if (effect.state === "awaiting-approval") {
            await input.effects.cancel(effect.ref);
          }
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
            receipt = await input.host.runCommand({ rootRef, ...plan });
          },
        });
        if (receipt === undefined) {
          throw createPrologueError("COMMAND_FAILED", "The command produced no receipt.");
        }
        const reason = stopIntent.get(plan.commandId);
        return Object.freeze({
          ...receipt,
          commandId: plan.commandId,
          effectRef: effect.ref,
          ...(receipt.cancelled && reason !== undefined ? { stopReason: reason } : {}),
        });
      } finally {
        inflight.delete(plan.commandId);
        if (!dispatched && !cancellation.aborted && stopIntent.has(plan.commandId)) {
          rememberPreCancelled(plan.commandId);
        }
        stopIntent.delete(plan.commandId);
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

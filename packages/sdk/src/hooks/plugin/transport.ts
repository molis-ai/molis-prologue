import { createPrologueError, redactPublicText, type ExactRef } from "../../kernel/core/index.js";
import { MAX_VERDICT_CHARS, readVerdict, type HookContext, type HookHandler, type HookVerdict } from "../core/index.js";

/**
 * 钩子到点之后**用什么跑**。
 *
 * 三种可换的执行器：命令型、HTTP 型、Prompt 型。每一种都只认一个
 * **窄口**（`HookCommandPort` 等），自己不碰 OS——过不过门取决于装配
 * 时把什么接进那个窄口：接 mutator 就走命令那道门，接网络闸就受地址
 * 闸管，Prompt 型算一次模型调用、进预算。
 *
 * **这里保证不了「一定过门」。** 这几个工厂现在没有装配根接线，port
 * 由 App 自己填；填一个裸 Host 进来，这一次钩子就在策略和审批之外
 * 跑了。要「钩子不可能是后门」，得让装配根拥有这个接线，而不是靠
 * 这一段注释。
 *
 * 不拥有：事件点在哪（那是总线）、命令怎么过门、网络闸本身。这一册
 * 只负责「把一个外部东西的回话读成一个裁决」。
 */

/** 命令型、HTTP 型的缺省超时。**都有超时和输出上限**——一个不回来的钩子就是一次挂起。各自的 `timeoutMs` 盖得过它。 */
export const DEFAULT_HOOK_TIMEOUT_MS = 5_000;
/** Prompt 型的缺省超时。它是一次模型调用，5 秒常常还没回话。 */
const DEFAULT_PROMPT_HOOK_TIMEOUT_MS = 30_000;
export const MAX_HOOK_OUTPUT_CHARS = MAX_VERDICT_CHARS;

/**
 * 默认透传的环境变量，理由见 `envAllowlist`。
 *
 * 都是普通的进程环境：解析裸可执行名（`PATH`）、找用户目录下的配置（`HOME`、`USER`）、语言与时区（`LANG`、
 * `TZ`）、临时目录（`TMPDIR`）。名字像密钥的、改写加载的注入变量，Host 拼环境时照样剥掉，名单里点了也不给。
 */
const DEFAULT_ENV_ALLOWLIST: readonly string[] = Object.freeze(["PATH", "HOME", "USER", "LANG", "TZ", "TMPDIR"]);

function toPayload(context: HookContext): string {
  return JSON.stringify({
    event: context.event,
    ...(context.invocationId === undefined ? {} : { invocationId: context.invocationId }),
    ...(context.toolName === undefined ? {} : { tool: context.toolName }),
    ...(context.input === undefined ? {} : { input: context.input }),
  });
}

/**
 * 读不懂就是失败。
 *
 * 抛出去而不是回一个 `allow`：总线那一侧把「抛了」按失败算，而失败
 * 该不该挡住后续由登记时的 `blocking` 决定。在这里替它决定成放行，
 * 等于让一个坏掉的钩子把拒绝变成允许。
 */
function must(text: string, what: string, maxChars = MAX_HOOK_OUTPUT_CHARS): HookVerdict {
  const verdict = readVerdict(text, maxChars);
  if (verdict === undefined) {
    throw createPrologueError(
      "HOOK_VERDICT_UNREADABLE",
      `${what} did not answer with a usable verdict; a hook that cannot be read is a failure, not an allow.`,
    );
  }
  return verdict;
}

/** 该停了（总线关了，或这次调用所属的那一跑停了，`signal` 已掐）就不再起外部的活：停下之后不该再冒出一个进程或一记请求。 */
function notCancelled(context: HookContext): void {
  if (context.signal?.aborted === true) {
    throw createPrologueError("CANCELLED", "The run or the hook bus stopped before this hook started; nothing was run.");
  }
}

function raceWithSignal<T>(
  work: Promise<T>,
  signal: AbortSignal | undefined,
  onAbort?: () => void,
): Promise<T> {
  if (signal === undefined) {
    return work;
  }
  const cancelledError = (): ReturnType<typeof createPrologueError> =>
    createPrologueError("CANCELLED", "The hook was cancelled before it finished.");
  if (signal.aborted) {
    work.catch(() => undefined);
    try {
      onAbort?.();
    } catch {
      // 取消通知失败不盖掉取消结论。
    }
    return Promise.reject(cancelledError());
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const cleanup = (): void => {
      signal.removeEventListener("abort", handleAbort);
    };
    const handleAbort = (): void => {
      if (settled) return;
      settled = true;
      cleanup();
      work.catch(() => undefined);
      try {
        onAbort?.();
      } catch {
        // 取消通知失败不盖掉取消结论。
      }
      reject(cancelledError());
    };
    signal.addEventListener("abort", handleAbort, { once: true });
    work.then(
      (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      },
    );
  });
}

let hookCommandSeq = 0;

type CancellableCommandPort = HookCommandPort & {
  readonly cancelCommand?: (commandId: string) => Promise<boolean>;
};

type CancellableHttpPort = HookHttpPort & {
  readonly cancelModelNetwork?: (handle: { readonly id: string }) => Promise<void>;
};

/** 命令型要 Host 的哪一件事。**只要跑命令这一个方法。** */
export interface HookCommandPort {
  runCommand(request: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly executable: string;
    readonly argv: readonly string[];
    readonly cwd: string;
    readonly envAllowlist: readonly string[];
    /** 事件正文。Host 整段写进子进程的 stdin 随即关掉。 */
    readonly stdin: string;
    readonly timeoutMs: number;
  }): Promise<{
    readonly exitCode: number | undefined;
    readonly stdout: string;
    readonly stderr: string;
    readonly timedOut: boolean;
  }>;
}

export interface CommandHookSpec {
  readonly rootRef: ExactRef<"authorized-root">;
  readonly executable: string;
  readonly argv?: readonly string[];
  readonly cwd?: string;
  /**
   * 允许透传的环境变量名。缺省是 `PATH`、`HOME`、`USER`、`LANG`、`TZ`、`TMPDIR`；给了就只给名单里的。
   *
   * `PATH` 必须在：Host 那道门只收**裸的可执行名**，而没有 `PATH` 就解析不出裸名——装在用户目录里的（nvm 的
   * node、项目里的 formatter）一律起不来（`COMMAND_FAILED`）。其余几个是钩子脚本最常用的普通环境；名字像密钥的
   * 和改写加载的注入变量由 Host 剥掉，点了名也不给。
   */
  readonly envAllowlist?: readonly string[];
  readonly timeoutMs?: number;
  readonly maxOutputChars?: number;
}

/**
 * 命令型：跑一条有界外部命令。
 *
 * 事件正文（一行 JSON）**从 stdin 递进去**，读完就是 EOF（`PL-18`）：不走 argv——argv 有长度上限
 * （`ARG_MAX`，一次大的工具输入就起不来），同机的人用 `ps` 也看得见；也不进环境变量——环境会被子进程
 * 继承下去，而一次工具调用的输入里可能有不该扩散的东西。`argv` 原样是登记时写的那几个。
 *
 * 退出码 0：stdout 是一个能读的裁决就按那个裁决；**什么也没说就是放行**（只做记录、格式化的脚本不必学会说
 * `{"kind":"allow"}`）。钩子的放行盖不过地板和别人的拒绝，所以这一条放不松任何东西。stdout 说了话却读不懂、
 * 非零退出、超时，一律失败。起不来的命令（名字写错、不在 `PATH` 上）是 Host 报的失败，不是退出 0。
 */
export function commandHook(port: HookCommandPort, spec: CommandHookSpec): HookHandler {
  return async (context) => {
    notCancelled(context);
    const cancellable = port as CancellableCommandPort;
    const commandId = typeof cancellable.cancelCommand === "function" ? `hook-cmd-${++hookCommandSeq}` : undefined;
    const request = {
      rootRef: spec.rootRef,
      executable: spec.executable,
      argv: [...(spec.argv ?? [])],
      cwd: spec.cwd ?? ".",
      envAllowlist: spec.envAllowlist ?? DEFAULT_ENV_ALLOWLIST,
      stdin: toPayload(context),
      timeoutMs: spec.timeoutMs ?? DEFAULT_HOOK_TIMEOUT_MS,
      ...(commandId === undefined ? {} : { commandId }),
      ...(context.signal === undefined ? {} : { signal: context.signal }),
    };
    const receipt = await raceWithSignal(
      port.runCommand(request),
      context.signal,
      commandId === undefined
        ? undefined
        : () => {
            void cancellable.cancelCommand?.(commandId).catch(() => undefined);
          },
    );
    notCancelled(context);
    if (receipt.timedOut) {
      throw createPrologueError(
        "HOOK_TRANSPORT_FAILED",
        `Hook command "${spec.executable}" timed out.`,
      );
    }
    if (receipt.exitCode !== 0) {
      const stderr = redactPublicText(receipt.stderr.slice(0, 4_096)).slice(0, 400);
      throw createPrologueError(
        "HOOK_TRANSPORT_FAILED",
        `Hook command "${spec.executable}" exited ${receipt.exitCode ?? "without a code"}: ${stderr}`,
      );
    }
    if (receipt.stdout.trim().length === 0) {
      return { kind: "allow" };
    }
    return must(receipt.stdout, `Hook command "${spec.executable}"`, spec.maxOutputChars);
  };
}

/**
 * 一个**有类型的目的地**。
 *
 * 钩子配置里写的是这个名字，不是一个网址——所以「这条钩子往哪儿发」
 * 是 App 装配时定下的，跑起来之后改不动。接受任意网址的话，一份被
 * 改过的配置就能把每一次工具调用的输入发到任何地方去。
 */
export interface HookDestination {
  readonly name: string;
  readonly endpoint: string;
  /** 这一记用哪把钥匙。值不进 JavaScript，只握引用。 */
  readonly credentialRef?: ExactRef<"credential">;
}

/** HTTP 型要 Host 的哪两件事。**只要出网那两个方法。** */
export interface HookHttpPort {
  prepareModelNetwork(input: {
    readonly channel: "hook";
    readonly endpoint: string;
    readonly credentialRef?: ExactRef<"credential">;
    readonly body: Uint8Array;
    readonly timeoutMs: number;
    readonly authScheme: "bearer" | "none";
  }): Promise<{ readonly id: string }>;
  executeModelNetwork(input: {
    readonly handle: { readonly id: string };
    readonly onFrame: (chunk: string) => void;
  }): Promise<unknown>;
}

/**
 * HTTP 型：打一记有界 HTTP。
 *
 * **只打登记过的目的地。** 地址闸、只认 https（回环除外）、重定向换
 * 来源要拒——那几条判据在出网那一侧只有一份，这里不重写。通道标成
 * `hook`：**放行了网页不等于放行了钩子往外发**，前者是读一页公开
 * 内容，后者是把这台机器上正在发生的事送出去。
 */
export function httpHook(
  port: HookHttpPort,
  input: {
    /** 允许的目的地。**跑起来之后加不了。** */
    readonly destinations: readonly HookDestination[];
    /** 这条钩子打哪一个。**必须是上面名单里的名字。** */
    readonly to: string;
    readonly timeoutMs?: number;
    readonly maxOutputChars?: number;
  },
): HookHandler {
  // 名单在造这个钩子的时候就冻住：跑起来之后改不动。
  const target = input.destinations.findLast(one => one.name === input.to);
  if (target === undefined) {
    /*
     * **登记时就失败。**
     *
     * 一条指向不存在目的地的钩子，等到事件到点才失败的话，中间那段
     * 时间里它一直挂在那儿看起来是好的。
     */
    throw createPrologueError(
      "HOOK_DESTINATION_UNKNOWN",
      `There is no registered hook destination named "${input.to}"; hooks post to named destinations, never to an arbitrary URL.`,
    );
  }
  const { endpoint, name } = target;
  const credentialRef = target.credentialRef && { ...target.credentialRef };
  const limit = input.maxOutputChars ?? MAX_HOOK_OUTPUT_CHARS;
  const timeoutMs = input.timeoutMs ?? DEFAULT_HOOK_TIMEOUT_MS;
  return async (context) => {
    notCancelled(context);
    const cancellable = port as CancellableHttpPort;
    const prepareRequest = {
      channel: "hook" as const,
      endpoint,
      ...(credentialRef === undefined ? {} : { credentialRef }),
      body: new TextEncoder().encode(toPayload(context)),
      timeoutMs,
      authScheme: (credentialRef === undefined ? "none" : "bearer") as "bearer" | "none",
      ...(context.signal === undefined ? {} : { signal: context.signal }),
    };
    const preparing = port.prepareModelNetwork(prepareRequest);
    let cancelledHandle = false;
    const cancelHandleOnce = (targetHandle: { readonly id: string }): void => {
      if (cancelledHandle) return;
      cancelledHandle = true;
      void cancellable.cancelModelNetwork?.(targetHandle).catch(() => undefined);
    };
    if (context.signal !== undefined) {
      void preparing.then(
        (resolved) => {
          if (context.signal?.aborted === true) {
            cancelHandleOnce(resolved);
          }
        },
        () => undefined,
      );
    }
    const handle = await raceWithSignal(preparing, context.signal);
    if (context.signal?.aborted === true) {
      cancelHandleOnce(handle);
      notCancelled(context);
    }
    let body = "";
    let overflow: Error | undefined;
    const executeRequest = {
      handle,
      onFrame: (chunk: string) => {
        if (body.length + chunk.length > limit) {
          overflow = createPrologueError("HOOK_VERDICT_UNREADABLE", "The HTTP hook response exceeded the application limit.");
          cancelHandleOnce(handle);
          throw overflow;
        }
        body += chunk;
      },
      ...(context.signal === undefined ? {} : { signal: context.signal }),
    };
    const outcome = await raceWithSignal(
      port.executeModelNetwork(executeRequest),
      context.signal,
      () => {
        cancelHandleOnce(handle);
      },
    );
    notCancelled(context);
    // A Host can settle cancellation normally after onFrame threw.
    if (overflow) throw overflow;
    if (outcome === "cancelled") throw createPrologueError("CANCELLED", "The HTTP hook did not finish.");
    return must(body, `Hook destination "${name}"`, limit);
  };
}

/**
 * 跑一次有界提示。**这算一次模型调用**，所以它进预算。
 *
 * 是个窄 Port：这一册自己不知道怎么跟模型说话，装配根把那条链接进来。
 */
export type HookPromptPort = (input: {
  readonly prompt: string;
  readonly timeoutMs: number;
}) => Promise<string>;

/**
 * Prompt 型：让模型看一眼这件事，回一个裁决。
 *
 * 回话读不懂同样是失败。这一条尤其要紧：模型**很容易**回一段像话
 * 但不成结构的东西，而把那种回答读成放行，等于让一次跑偏的生成
 * 决定一笔真副作用做不做。裹在 Markdown 代码围栏里的 JSON 照读（见 `readVerdict`）。
 *
 * 缺省等 30 秒。总线那一侧没写 `timeoutMs` 的登记也等 30 秒，所以两边不会先掐掉对方。
 */
export function promptHook(
  port: HookPromptPort,
  spec: { readonly instruction: string; readonly timeoutMs?: number; readonly maxOutputChars?: number },
): HookHandler {
  return async (context) => {
    notCancelled(context);
    const request = {
      prompt: `${spec.instruction}\n\n${toPayload(context)}`,
      timeoutMs: spec.timeoutMs ?? DEFAULT_PROMPT_HOOK_TIMEOUT_MS,
      ...(context.signal === undefined ? {} : { signal: context.signal }),
    };
    const text = await raceWithSignal(port(request), context.signal);
    notCancelled(context);
    return must(text, "The prompt hook", spec.maxOutputChars);
  };
}

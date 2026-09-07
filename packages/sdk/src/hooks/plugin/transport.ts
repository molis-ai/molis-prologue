import { createPrologueError, type ExactRef } from "../../kernel/core/index.js";
import { readVerdict, type HookContext, type HookHandler, type HookVerdict } from "../core/index.js";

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

/** 各自的上界。**都有超时和输出上限**——一个不回来的钩子就是一次挂起。 */
export const DEFAULT_HOOK_TIMEOUT_MS = 5_000;
/** 读回来的输出最多留多少。超了截断——**只影响解析，不影响判定**。 */
export const MAX_HOOK_OUTPUT_CHARS = 8_192;

/** 默认透传的环境变量。**只有 `PATH`**，理由见 `envAllowlist`。 */
const DEFAULT_ENV_ALLOWLIST: readonly string[] = Object.freeze(["PATH"]);

function toPayload(context: HookContext): string {
  return JSON.stringify({
    event: context.event,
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
function must(text: string, what: string): HookVerdict {
  const verdict = readVerdict(text.slice(0, MAX_HOOK_OUTPUT_CHARS));
  if (verdict === undefined) {
    throw createPrologueError(
      "HOOK_VERDICT_UNREADABLE",
      `${what} did not answer with a usable verdict; a hook that cannot be read is a failure, not an allow.`,
    );
  }
  return verdict;
}

/** 命令型要 Host 的哪一件事。**只要跑命令这一个方法。** */
export interface HookCommandPort {
  runCommand(request: {
    readonly rootRef: ExactRef<"authorized-root">;
    readonly executable: string;
    readonly argv: readonly string[];
    readonly cwd: string;
    readonly envAllowlist: readonly string[];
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
   * 允许透传的环境变量名。**默认只有 `PATH`。**
   *
   * 名单里多放一个都等于把那个变量交给一段 App 挂上来的命令，所以
   * 默认那份只留一个。`PATH` 留着不是图方便：Host 那道门只收**裸的
   * 可执行名**，而没有 `PATH` 就解析不出裸名——系统自带的二进制还
   * 能碰上，装在用户目录里的（nvm 的 node、项目里的 formatter）一律
   * 起不来，而且报出来的是「没有退出码」，看着像那条命令自己崩了。
   */
  readonly envAllowlist?: readonly string[];
  readonly timeoutMs?: number;
}

/**
 * 命令型：跑一条有界外部命令。
 *
 * 事件正文**从最后一个参数递进去**，不进环境变量——环境会被子进程
 * 继承下去，而一次工具调用的输入里可能有不该扩散的东西。
 *
 * 退出码 0 且 stdout 是一个能读的裁决，就按那个裁决；其余一律失败。
 * 「退出 0 就当放行」听起来体贴，但一条写错了名字的钩子也会退出 0
 * ——那时我们会把「什么都没跑」读成「它说可以」。
 */
export function commandHook(port: HookCommandPort, spec: CommandHookSpec): HookHandler {
  return async (context) => {
    const receipt = await port.runCommand({
      rootRef: spec.rootRef,
      executable: spec.executable,
      argv: [...(spec.argv ?? []), toPayload(context)],
      cwd: spec.cwd ?? ".",
      envAllowlist: spec.envAllowlist ?? DEFAULT_ENV_ALLOWLIST,
      timeoutMs: spec.timeoutMs ?? DEFAULT_HOOK_TIMEOUT_MS,
    });
    if (receipt.timedOut) {
      throw createPrologueError(
        "HOOK_TRANSPORT_FAILED",
        `Hook command "${spec.executable}" timed out.`,
      );
    }
    if (receipt.exitCode !== 0) {
      throw createPrologueError(
        "HOOK_TRANSPORT_FAILED",
        `Hook command "${spec.executable}" exited ${receipt.exitCode ?? "without a code"}: ${receipt.stderr.slice(0, 400)}`,
      );
    }
    return must(receipt.stdout, `Hook command "${spec.executable}"`);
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
  },
): HookHandler {
  // 名单在造这个钩子的时候就冻住：跑起来之后改不动。
  const allowed = new Map(input.destinations.map((one) => [one.name, one] as const));
  const target = allowed.get(input.to);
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
  return async (context) => {
    const handle = await port.prepareModelNetwork({
      channel: "hook",
      endpoint: target.endpoint,
      ...(target.credentialRef === undefined ? {} : { credentialRef: target.credentialRef }),
      body: new TextEncoder().encode(toPayload(context)),
      timeoutMs: input.timeoutMs ?? DEFAULT_HOOK_TIMEOUT_MS,
      authScheme: target.credentialRef === undefined ? "none" : "bearer",
    });
    let body = "";
    await port.executeModelNetwork({
      handle,
      onFrame: (chunk) => {
        if (body.length < MAX_HOOK_OUTPUT_CHARS) {
          body += chunk;
        }
      },
    });
    return must(body, `Hook destination "${target.name}"`);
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
 * 决定一笔真副作用做不做。
 */
export function promptHook(
  port: HookPromptPort,
  spec: { readonly instruction: string; readonly timeoutMs?: number },
): HookHandler {
  return async (context) => {
    const text = await port({
      prompt: `${spec.instruction}\n\n${toPayload(context)}`,
      timeoutMs: spec.timeoutMs ?? DEFAULT_HOOK_TIMEOUT_MS,
    });
    return must(text, "The prompt hook");
  };
}

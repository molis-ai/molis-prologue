import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { createPrologueError, zeroize, type ExactRef } from "../../kernel/core/index.js";
import type { PrologueHost } from "../core/index.js";
import { createNodeHost, type NodeHostOptions } from "./node.js";

/**
 * 没有图形窗口的 Host 装配。给 CI 和本机服务用。
 *
 * 不拥有：握手合同本身、能力四态的定义、CI 怎么配。
 *
 * **握手合同和桌面完全一样，能力表照实不同。** 旧版把「没有 UI」当成
 * 一个 flag 塞进桌面 Host，于是原生选择器那条路在 CI 里靠 `if` 绕过去
 * ——绕过去的那一次没人拦。这里是**另一个装配**：同一台执行器，另一
 * 张能力表，另一条凭证入口。
 *
 * 少的是**能力**，不是**门**。沙箱档、派出栅栏、路径证明、只写凭证，
 * 一样不少——它们全在底下那台 Node Host 上，这一层一条都没绕开。
 */

export interface HeadlessHostOptions extends NodeHostOptions {
  /**
   * 授权根**靠配置点名**。
   *
   * 没有窗口就没有人可点，所以名单在这儿定死。**点名之外的路径一律
   * 拒**——包括点过的那个根底下的子目录：那些通过根的引用够得着，
   * 不需要再单独授权一次。
   *
   * 不给就是一个根都没点名，`authorizeRoot` 全拒。
   */
  readonly roots?: readonly string[];
  /**
   * 从哪儿读环境。默认 `process.env`。
   *
   * 做成可换的是为了让用例能确定地验——不是为了留一条第二入口。
   */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /**
   * 哪几个环境变量是凭证：**标签 → 环境变量名**。
   *
   * 点了名而环境里没有，**构造就失败**。不这么做的话，那一次 Run 会
   * 一路跑到发网那一步才炸，而报出来的是「认证失败」——人会去查密钥
   * 对不对，而真正的事实是它压根没进来。
   */
  readonly credentials?: Readonly<Record<string, string>>;
}

export interface HeadlessHost extends PrologueHost {
  /**
   * 环境注入进来的那几把钥匙：标签 → 引用。
   *
   * **只有引用。** 值在构造那一刻就交给了底下那台 Host 的只写入口，
   * 这一侧连一份拷贝都没留——`inspectCredential` 也读不回明文。
   */
  readonly credentialRefs: ReadonlyMap<string, ExactRef<"credential">>;
}

export async function createHeadlessHost(options: HeadlessHostOptions = {}): Promise<HeadlessHost> {
  const inner = createNodeHost(options);
  const env = options.env ?? process.env;

  /*
   * 点名的根**先解析成真实路径**。
   *
   * 存的是解析后的：`/tmp` 和 `/private/tmp` 在 macOS 上是同一处，
   * 按字面比的话，配置里写哪一种就只有那一种过得去。
   */
  const named = new Set<string>();
  for (const one of options.roots ?? []) {
    try {
      named.add(realpathSync(resolve(one)));
    } catch {
      throw createPrologueError(
        "ROOT_NOT_FOUND",
        `A configured authorized root does not exist; nothing was authorized.`,
      );
    }
  }

  const credentialRefs = new Map<string, ExactRef<"credential">>();
  for (const [label, variable] of Object.entries(options.credentials ?? {})) {
    const raw = env[variable];
    if (raw === undefined || raw.length === 0) {
      throw createPrologueError(
        "RUNTIME_OPTIONS_INVALID",
        // **名字要说出来**，值一个字都不说：人得知道去补哪一条。
        `The credential "${label}" was configured to come from ${variable}, but that variable is empty; nothing was started.`,
      );
    }
    /*
     * **走底下那台 Host 的只写入口**，不另开一本账。
     *
     * 另开一本的话，「读不回明文」就得在两处各成立一次——而其中一处
     * 迟早会为了调试方便留个口子。
     */
    const bytes = new TextEncoder().encode(raw);
    try {
      const snapshot = await inner.writeCredential({ label, secret: { plaintext: bytes } });
      credentialRefs.set(label, snapshot.ref);
    } finally {
      // 这一侧那份拷贝当场抹掉。入口那一侧自己也会抹它拿走的那份。
      zeroize(bytes);
    }
  }

  /*
   * **把 `intake` 从对象上摘掉**，不是把它设成 `undefined`。
   *
   * 没有窗口就没有原生选择器，合同要的是「这个键不存在」。设成
   * `undefined` 在 `exactOptionalPropertyTypes` 下是另一回事，而给一个
   * 假装能吸入的实现比没有更糟。
   */
  const { intake, ...executor } = inner;
  void intake;

  const credentialVars = new Set(Object.values(options.credentials ?? {}).map((name) => name.toUpperCase()));
  const stripCredentialEnv = <T extends { readonly envAllowlist: readonly string[] }>(request: T): T =>
    credentialVars.size === 0
      ? request
      : { ...request, envAllowlist: request.envAllowlist.filter((name) => !credentialVars.has(name.toUpperCase())) };

  return {
    ...executor,
    credentialRefs,
    runCommand: (request) => executor.runCommand(stripCredentialEnv(request)),
    ...(executor.startBackgroundCommand === undefined
      ? {}
      : { startBackgroundCommand: (request) => executor.startBackgroundCommand!(stripCredentialEnv(request)) }),
    ...(executor.openInteractive === undefined
      ? {}
      : { openInteractive: (request) => executor.openInteractive!(stripCredentialEnv(request)) }),

    async handshake(input) {
      const receipt = await inner.handshake(input);
      return {
        ...receipt,
        manifest: {
          ...receipt.manifest,
          capabilities: {
            ...receipt.manifest.capabilities,
            /*
             * **照实报。** 没有窗口 → 没有原生选择器 → 本机吸入不存在。
             *
             * `secrets` 仍然是 `present`：这台 Host 确实握得住钥匙、
             * 用得了钥匙，只是钥匙从环境进来而不是从钥匙串。能力表
             * 说的是「会不会」，不是「存在哪儿」。
             */
            "resource.intake": "absent",
          },
          /*
           * **没有窗口可关，所以关窗口它还在。**
           *
           * 后台队列拿这一条决定能不能说「关窗口仍在跑」——分册里那句
           * 「没有无界面进程时不能宣称关窗口仍在跑」，落点就是它。
           */
          detached: true,
        },
      };
    },

    async authorizeRoot(input) {
      let canonical: string;
      try {
        canonical = realpathSync(resolve(input.path));
      } catch {
        throw createPrologueError("ROOT_NOT_FOUND", "The folder does not exist.");
      }
      if (!named.has(canonical)) {
        /*
         * **不是「先给你，回头再说」。**
         *
         * 桌面那条路上这一步是人点出来的；这里没有人可点，名单就是
         * 那个人。名单外的一律拒——降级成「反正是 CI，放行吧」的话，
         * 无界面就成了绕过授权根的那条路。
         */
        throw createPrologueError(
          "ROOT_PATH_DENIED",
          "That folder is not one of this headless Host's configured roots; nothing was authorized.",
        );
      }
      return inner.authorizeRoot({ path: canonical });
    },

    async prepareModelNetwork(input) {
      if (input.attachments !== undefined && input.attachments.length > 0) {
        /*
         * 附件要从本机吸入来，而本机吸入在这台 Host 上是 `absent`。
         *
         * **在准备这一步就明确失败**，不是让它一路走到发网再说：那时
         * 报出来的会是一句「找不到那一份暂存」，听起来像文件没了，而
         * 事实是这台 Host 从一开始就没有那条路。
         */
        throw createPrologueError(
          "HOST_CAPABILITY_MISSING",
          "This headless Host has no local intake, so a request cannot carry attachments.",
        );
      }
      return inner.prepareModelNetwork(input);
    },
  };
}

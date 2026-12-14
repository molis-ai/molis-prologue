/**
 * 子进程的输入输出和环境里，两台 Host（Node、Tauri）必须说同一句的那几件事。
 *
 * 拥有：后台 / 交互进程输出窗口的缺省大小与夹紧范围（`HP-27`），「代理地址里带没带凭据」的判据。
 * 不拥有：窗口本身、拼环境本身——那在各自的 Host 里。Rust 侧的同名常量在 `prologue-host-contract`，
 * 两边一一对应（`tauri-contract.test.ts` 对账）。
 */

/**
 * 后台命令、交互进程每一路输出（stdout、stderr 各一份）最多留多少字节。只留最新的，旧的滑出去。
 *
 * 这是 Host 的选项（`createNodeHost({ processOutputWindowBytes })`、Tauri 插件配置
 * `processOutputWindowBytes`），这里只是缺省值。4 MiB：stdio MCP 的一条大答复（工具清单、读一份资源）
 * 在读的人来得及取走之前整条装得下——子进程那头抽得比读快，窗口小于一条答复就会把它切断。
 */
export const DEFAULT_PROCESS_OUTPUT_WINDOW_BYTES = 4 * 1024 * 1024;

/**
 * 窗口夹紧到的范围。下限让一行输出、一个完整字符装得下；上限是内存地板（`L5`）：
 * 每一路输出各占一份，一台 Host 上可以同时开着许多个进程。
 */
export const PROCESS_OUTPUT_WINDOW_RANGE = { min: 4 * 1024, max: 64 * 1024 * 1024 } as const;

/**
 * 已经结束的后台命令，输出合起来最多留几扇窗口那么多（`L5`）：超了从最早结束的那一条起放掉，放掉的再读报
 * `COMMAND_FAILED`。没有这一条，每一条结束了的命令都一直占着 2 × 窗口，开得多就耗尽内存。
 * 交互进程不归它管——关掉之后交出 `done` 那一次读就放掉了。
 */
export const FINISHED_BACKGROUND_OUTPUT_WINDOWS = 8;

/** 配的窗口夹进范围；不是有限数就用缺省。超限不报错，夹紧。 */
export function clampProcessOutputWindow(bytes: number | undefined): number {
  if (bytes === undefined || !Number.isFinite(bytes)) return DEFAULT_PROCESS_OUTPUT_WINDOW_BYTES;
  return Math.min(PROCESS_OUTPUT_WINDOW_RANGE.max, Math.max(PROCESS_OUTPUT_WINDOW_RANGE.min, Math.floor(bytes)));
}

/**
 * 一个代理地址里带没带用户名 / 密码：**值里有 `@` 就当带了**。
 *
 * 不按 URL 去解析：`http:/user:pass@proxy`、反斜杠写法这些解析器读不成或读法不一的，凭据照样在里面。
 * 代理地址本身用不着 `@`，所以宁可多扣一个干净但怪的值，也不把一份凭据交给第三方子进程。两台 Host 同一条。
 */
export function carriesUserinfo(value: string): boolean {
  return value.includes("@");
}

/** 在所有姿态下都拒的可执行文件。危险档也关不掉。 */
const NEVER_RUN = ["mkfs", "dd", "shutdown", "reboot", "sudo", "su", "chown"];

/**
 * 只动**授权根里**的路径才放行的那几个（`D-20`）：每一个路径操作数都得落在根里、不是根本身、
 * 不碰受保护的元数据。越界删照旧拒——这是工作区里的 `rm`，不是整台机器的。
 */
const ROOT_BOUND = ["rm", "rmdir", "chmod"];

const stemOf = (executable: string): string => executable.replace(/\.(?:exe|cmd|bat)$/i, "").toLowerCase();

/** Shared lexical classification. The Host separately checks the resolved target and operands. */
export function commandProgram(name: string) {
  const stem = stemOf(name);
  return { stem, denied: NEVER_RUN.includes(stem), rootBound: ROOT_BOUND.includes(stem) };
}

/** 直接命令、检查器配置和 IPC 共用整毫秒的可表示范围。Infinity 不得落成 JSON null。 */
export function commandDurationMs(ms: number): number {
  return ms > Number.MAX_SAFE_INTEGER ? Number.MAX_SAFE_INTEGER : ms;
}

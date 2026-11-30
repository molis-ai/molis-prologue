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

/** 配的窗口夹进范围；不是有限数就用缺省。超限不报错，夹紧。 */
export function clampProcessOutputWindow(bytes: number | undefined): number {
  if (bytes === undefined || !Number.isFinite(bytes)) return DEFAULT_PROCESS_OUTPUT_WINDOW_BYTES;
  return Math.min(PROCESS_OUTPUT_WINDOW_RANGE.max, Math.max(PROCESS_OUTPUT_WINDOW_RANGE.min, Math.floor(bytes)));
}

/**
 * 一个代理地址里带没带用户名 / 密码。没写 scheme 的按 `http://` 读；读不成时见 `@` 就当带了。
 *
 * 子进程是第三方代码：`http://user:pass@proxy` 原样递过去，就是把一份凭据交给了外面。
 */
export function carriesUserinfo(value: string): boolean {
  const text = value.trim();
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`);
    return url.username !== "" || url.password !== "";
  } catch {
    return text.includes("@");
  }
}

import type { ExactRef, Runtime } from "../src/index.js";

/**
 * 交互进程和后台命令**从公开入口够得着**。
 *
 * 这是一条类型层的门：`createMutator` 回的那份合同上少了任何一个，这
 * 文件就编不过。少了的话那几个方法只有 Host 和 MCP 那条管道用得上，
 * 而 App 一行都调不到——代码在、注释在、没有人用得上。
 */
export function reachable(runtime: Runtime, rootRef: ExactRef<"authorized-root">): unknown[] {
  const mutator = runtime.createMutator({ rootRef });
  return [
    mutator.openInteractive,
    mutator.writeInteractive,
    mutator.readInteractive,
    mutator.closeInteractive,
    mutator.startBackground,
    mutator.backgroundOutput,
    mutator.waitBackground,
  ];
}

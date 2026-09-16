import { describe, expect, it } from "vitest";
import { readAllBytes } from "../src/resource/core/index.js";
import { mintRef } from "../src/kernel/core/index.js";
import type { PrologueError } from "../src/index.js";

const REF = mintRef("resource", "r-1");

const failure = (go: () => Promise<unknown>): Promise<PrologueError> =>
  go().then(
    () => {
      throw new Error("expected a failure");
    },
    (error: unknown) => error as PrologueError,
  );

/** 一个照剧本回块的假存储。**真存储回不出这些形状**，所以只能这么测。 */
const store = (chunks: readonly { bytes: Uint8Array; done: boolean }[]) => {
  let at = 0;
  return {
    readChunk: async () => {
      const held = chunks[Math.min(at, chunks.length - 1)]!;
      at += 1;
      return { offset: 0, bytes: held.bytes, done: held.done };
    },
  };
};

describe("整份读出来", () => {
  it("**按块拼起来，顺序不乱**", async () => {
    const bytes = await readAllBytes(
      store([
        { bytes: Uint8Array.from([1, 2]), done: false },
        { bytes: Uint8Array.from([3, 4, 5]), done: true },
      ]),
      REF,
      100,
    );
    expect([...bytes]).toEqual([1, 2, 3, 4, 5]);
  });

  it("**超界整份失败，不给半份**", async () => {
    /*
     * 半份图片解出来是坏的，而坏在哪要到很远的地方才看得出来。
     */
    const error = await failure(() =>
      readAllBytes(store([{ bytes: new Uint8Array(50), done: false }]), REF, 60),
    );
    expect(error.code).toBe("RESOURCE_LIMIT_EXCEEDED");
  });

  it("**回了空块又说没读完：当场失败，不转死循环**", async () => {
    /*
     * 再转一圈还是零——这就是个死循环。**当场失败**好过把进程挂在这儿。
     *
     * 真存储回不出这个形状，所以只有拿假存储才测得到它。这也正是
     * `readAllBytes` 收的是 `Pick<ResourceStore, "readChunk">` 而不是
     * 整个 store 的原因：窄口才递得进一个替身。
     */
    const error = await failure(() =>
      readAllBytes(store([{ bytes: new Uint8Array(0), done: false }]), REF, 100),
    );
    expect(error.code).toBe("RESOURCE_NOT_PUBLISHED");
  });
});

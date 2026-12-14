/**
 * 改已有文件之前，模型**必须先看过当前这一版**。
 *
 * 没看过就写，等于凭记忆改文件——而模型的「记忆」是上一次会话、
 * 另一个分支、或者干脆是它编的。基础内容对不上时冲突还能挡住一部分，
 * 但那是事后；这一条是事前。
 *
 * 记的是**读到的那一版的摘要**，不是「读过没读过」：读过一版旧的
 * 之后文件被别人改了，那和没读过一样危险。
 */
export interface ObservationLog {
  /** 记一次读。 */
  note(path: string, digest: string): void;
  /** 这条路径上，调用方看过的是哪一版。没看过是 `undefined`。 */
  seen(path: string): string | undefined;
}

class FileObservations implements ObservationLog {
  readonly #seen = new Map<string, string>();
  note = (path: string, digest: string): void => { this.#seen.set(normalize(path), digest); };
  seen = (path: string): string | undefined => this.#seen.get(normalize(path));
  get empty(): boolean { return this.#seen.size === 0; }
}

export function createObservationLog(): ObservationLog {
  return new FileObservations();
}

/** Inspect only the presence of observations, never disclose paths or digests to an admitting caller. */
export function unobserved(log: ObservationLog): boolean {
  return log instanceof FileObservations && log.empty;
}

function normalize(path: string): string {
  return path.replace(/^\.\//, "").replace(/\/+$/, "");
}

/** 统一 diff 里的一块。 */
export interface Hunk {
  /** 旧文件里从第几行起（1 起算）。 */
  readonly fromLine: number;
  readonly fromCount: number;
  readonly toLine: number;
  readonly toCount: number;
  /** 带前缀的行：空格是上下文，`-` 删，`+` 增。 */
  readonly lines: readonly string[];
}

/** 一块前后各带几行上下文。 */
const HUNK_CONTEXT = 3;

export interface UnifiedDiff {
  readonly path: string;
  readonly hunks: readonly Hunk[];
  /** 渲染成文本的统一 diff，给人看。 */
  readonly text: string;
}

/**
 * 按**统一 diff** 预览，而不是每次交出整份新文件。
 *
 * 交整份的话，人要在几百行里自己找出改了哪三行——而审批恰恰是靠
 * 「看清改了什么」才有意义的。
 */
export function unifiedDiff(input: {
  readonly path: string;
  readonly before: string;
  readonly after: string;
}): UnifiedDiff {
  const a = input.before === "" ? [] : input.before.split("\n");
  const b = input.after === "" ? [] : input.after.split("\n");
  // Peel identical edges first. Inserting a line in a large file should not turn
  // all subsequent lines into edits. Leave the surrounding context in the diff.
  const common = Math.min(a.length, b.length);
  let head = 0, tail = 0;
  while (head < common && a[head] === b[head]) head++;
  while (tail < common - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const offset = Math.max(0, head - HUNK_CONTEXT);
  const skipTail = Math.max(0, tail - HUNK_CONTEXT);
  const ops = diffLines(a.slice(offset, a.length - skipTail), b.slice(offset, b.length - skipTail));

  const hunks: Hunk[] = [];
  let at = 0;
  while (at < ops.length) {
    if (ops[at]?.kind === "same") {
      at += 1;
      continue;
    }
    // 一块：从这处改动往前数 `HUNK_CONTEXT` 行，一直吃到下一段足够长的
    // 相同区域为止。
    let from = at;
    let back = 0;
    while (from > 0 && ops[from - 1]?.kind === "same" && back < HUNK_CONTEXT) {
      from -= 1;
      back += 1;
    }
    let to = at;
    let run = 0;
    while (to < ops.length) {
      if (ops[to]?.kind === "same") {
        run += 1;
        if (run > HUNK_CONTEXT * 2) {
          break;
        }
      } else {
        run = 0;
      }
      to += 1;
    }
    const tail = Math.max(0, run - HUNK_CONTEXT);
    const slice = ops.slice(from, to - tail);
    at = to - tail;

    const fromLine = offset + slice[0]!.fromLine;
    const toLine = offset + slice[0]!.toLine;
    let fromCount = 0, toCount = 0;
    const lines = slice.map(op => {
      if (op.kind !== "add") fromCount++;
      if (op.kind !== "del") toCount++;
      return (op.kind === "same" ? " " : op.kind === "del" ? "-" : "+") + op.text;
    });
    hunks.push(
      Object.freeze({
        fromLine,
        fromCount,
        toLine,
        toCount,
        lines: Object.freeze(lines),
      }),
    );
  }

  const text = hunks
    .map(
      (hunk) =>
        `@@ -${hunk.fromLine},${hunk.fromCount} +${hunk.toLine},${hunk.toCount} @@\n${hunk.lines.join("\n")}`,
    )
    .join("\n");
  return Object.freeze({
    path: input.path,
    hunks: Object.freeze(hunks),
    text,
  });
}

interface Op {
  readonly kind: "same" | "del" | "add";
  readonly text: string;
  readonly fromLine: number;
  readonly toLine: number;
}

/**
 * 最长公共子序列的行级 diff。
 *
 * 用 LCS 而不是逐行按下标比：插一行会让后面每一行都被算成「改过」，
 * 而实际上只改了一行——那种 diff 人看了会以为整个文件都被重写了。
 *
 * Only the matching algorithm has a memory threshold. Keep the previous 4000²
 * work area in a flat 16-bit table (the LCS cannot exceed the shorter side).
 * Beyond it, linear comparison still includes every addition and deletion.
 */
const LCS_CELLS = 4000 * 4000;
function diffLines(a: readonly string[], b: readonly string[]): readonly Op[] {
  const stride = b.length + 1;
  const cells = (a.length + 1) * stride;
  if (!a.length || !b.length || cells > LCS_CELLS) return cheapDiff(a, b);
  const table = new Uint16Array(cells);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const index = i * stride + j;
      table[index] = a[i] === b[j]
        ? table[index + stride + 1]! + 1
        : Math.max(table[index + stride]!, table[index + 1]!);
    }
  }
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      ops.push({ kind: "same", text: a[i] as string, fromLine: i + 1, toLine: j + 1 });
      i += 1;
      j += 1;
      continue;
    }
    const down = table[(i + 1) * stride + j]!;
    const right = table[i * stride + j + 1]!;
    if (down >= right) {
      ops.push({ kind: "del", text: a[i] as string, fromLine: i + 1, toLine: j + 1 });
      i += 1;
    } else {
      ops.push({ kind: "add", text: b[j] as string, fromLine: i + 1, toLine: j + 1 });
      j += 1;
    }
  }
  while (i < a.length) {
    ops.push({ kind: "del", text: a[i] as string, fromLine: i + 1, toLine: j + 1 });
    i += 1;
  }
  while (j < b.length) {
    ops.push({ kind: "add", text: b[j] as string, fromLine: i + 1, toLine: j + 1 });
    j += 1;
  }
  return Object.freeze(ops);
}

/** 太大就逐行比。**不如 LCS 好看，但它一定跑得完。** */
function cheapDiff(a: readonly string[], b: readonly string[]): readonly Op[] {
  const ops: Op[] = [];
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i += 1) {
    const left = a[i];
    const right = b[i];
    if (left === right && left !== undefined) {
      ops.push({ kind: "same", text: left, fromLine: i + 1, toLine: i + 1 });
      continue;
    }
    if (left !== undefined) {
      ops.push({ kind: "del", text: left, fromLine: i + 1, toLine: i + 1 });
    }
    if (right !== undefined) {
      ops.push({ kind: "add", text: right, fromLine: i + 1, toLine: i + 1 });
    }
  }
  return Object.freeze(ops);
}

/**
 * 同一路径上的写**按顺序排队**（进程内）。
 *
 * 两笔写同时落到同一个文件上，后一笔读到的基础内容是前一笔写之前的
 * ——于是它会把前一笔的改动整个盖掉，而两笔都报成功。
 *
 * 跨进程那一半要租约（`host/lease`），不在这里。
 */
export function createPathQueue(): { run<T>(path: string, work: () => Promise<T>): Promise<T> } {
  const tails = new Map<string, Promise<unknown>>();
  return {
    run<T>(path: string, work: () => Promise<T>): Promise<T> {
      const key = normalize(path);
      const previous = tails.get(key) ?? Promise.resolve();
      // 前一笔失败也要接着排下一笔——一笔写失败不该把这条路径锁死。
      const next = previous.then(work, work);
      const tail = next.then(
        () => undefined,
        () => undefined,
      );
      tails.set(key, tail);
      void tail.then(() => {
        if (tails.get(key) === tail) {
          tails.delete(key);
        }
      });
      return next;
    },
  };
}

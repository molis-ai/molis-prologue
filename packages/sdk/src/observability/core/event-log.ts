import { createPrologueError } from "../../kernel/core/index.js";
import type { LogHandle } from "../../host/core/index.js";

/**
 * 事件账：**游标、背压和溢出**。
 *
 * 它**建在** `host/log` 上——那一册管字节，这一册管「第几条事件、
 * 读到哪了」。**不允许第二套事件真相**：落盘那份是真相，内存里的
 * 投影和它对不上时以落盘为准。
 */
export interface LoggedEvent {
  /** 单调递增，**不复用**。重启后接着往下排，不重排。 */
  readonly seq: number;
  readonly payload: unknown;
}

export interface EventGap {
  /** 从这一条到那一条没拿到（含两头）。 */
  readonly from: number;
  readonly to: number;
}

export interface EventSubscription {
  /**
   * 读一批。**读到哪了**由调用方拿着游标决定。
   *
   * 订阅时给了 `after`、而那之后已经有落盘的事件：补读完成之前这里回空，补完之后先交历史、再交新来的，序号
   * 从小到大、不重不漏（漏了的在 `gaps` 里）。
   */
  next(): readonly LoggedEvent[];
  /**
   * 这个订阅漏掉了哪几段。
   *
   * **缺口要看得出来**：一个静默丢帧的订阅和一个什么都没发生的
   * 订阅在观感上一模一样，而前者的调用方本该回去补读。
   */
  readonly gaps: readonly EventGap[];
  /** 补读历史那一段完成了（没有要补的就是立刻完成）。补读失败不抛：没补上的那一段记进 `gaps`。 */
  readonly ready: Promise<void>;
  /** 退订。**不影响别人。** */
  close(): void;
}

/** 一个订阅缺省最多积压多少条。慢的那个不能把引擎拖死；`createEventLog({ maxBuffer })` 可改。 */
export const MAX_SUBSCRIBER_BUFFER = 4_096;

export interface EventLog {
  /** 追加一条。回它的序号。 */
  append(payload: unknown): Promise<number>;
  /**
   * 按游标订阅：**从这个序号之后**开始收。
   *
   * 不给就是从现在开始。给了、而那之后已有落盘的事件，就先从落盘那份补读它们进缓冲（**仍然有界**：多出缓冲的
   * 那些最老的记成缺口，按序号 `readFrom` 补），再接着收新来的。越界、或者不是序号，**明确报错**。
   */
  subscribe(input?: { readonly after?: number }): EventSubscription;
  /**
   * 按序号补读。
   *
   * 越界、或者序号已经被清掉了，都**明确报错**——静默从头开始会让
   * 订阅方以为自己没漏。
   */
  readFrom(input: { readonly after: number; readonly limit?: number }): Promise<readonly LoggedEvent[]>;
  /** 现在排到第几条。 */
  readonly lastSeq: number;
  /** 把落盘那份读回来。**重启后先调它**，序号才接得上。 */
  hydrate(): Promise<void>;
}

interface Subscriber {
  buffer: LoggedEvent[];
  readonly gaps: EventGap[];
  closed: boolean;
  /** 补读还没完成：新来的先攒着，`next()` 回空，免得把序号大的先交出去。 */
  backfilling: boolean;
}

/** 一次读多少字节。一条比它长的时候按倍数放大再读，直到 `MAX_READ_BYTES`。 */
const READ_BYTES = 256 * 1024;
/** 单次读的上限（防 OOM）。一条连这么大都装不下，就当它是写到一半的尾巴。 */
const MAX_READ_BYTES = 64 * 1024 * 1024;
/** 每隔多少条记一个「序号 → 字节偏移」的跳点。翻页时从最近的跳点读起，不从字节 0 扫。 */
const SKIP_EVERY = 128;
/** 稀疏跳点上界（`L5` 防 OOM）：超界时步长翻倍压缩，保持全段均匀分布。 */
const MAX_SKIPS = 4_096;
/** 单个订阅的离散缺口段上界（`L5` 防 OOM）：超界时合并最老两段，保守扩大补读区间，永不隐藏漏帧。 */
const MAX_GAPS = 256;
const RECORD_END = 0x0a;
const UTF8_ENCODER = new TextEncoder();

/** 缓冲满了，丢最老那条并把它的序号并进缺口——连续丢就并成一段。 */
function dropOldest(one: Subscriber): void {
  const dropped = one.buffer.shift();
  if (dropped === undefined) return;
  noteGap(one, dropped.seq, dropped.seq);
}

/** 记一段缺口。缺口按序号排好，相邻或重叠的并成一段；超出段数上界时合并最老两段以保保守覆盖且内存有界。 */
function noteGap(one: Subscriber, from: number, to: number): void {
  const all = [...one.gaps, { from, to }].sort((a, b) => a.from - b.from);
  const merged: EventGap[] = [];
  for (const gap of all) {
    const last = merged[merged.length - 1];
    if (last !== undefined && last.to >= gap.from - 1) {
      merged[merged.length - 1] = { from: last.from, to: Math.max(last.to, gap.to) };
    } else {
      merged.push(gap);
    }
  }
  while (merged.length > MAX_GAPS) {
    const first = merged[0]!;
    const second = merged[1]!;
    merged.splice(0, 2, { from: first.from, to: Math.max(first.to, second.to) });
  }
  one.gaps.length = 0;
  one.gaps.push(...merged);
}

export function createEventLog(input: {
  /** 落盘那一段。**真相在这里。** */
  readonly log: LogHandle;
  readonly maxBuffer?: number;
}): EventLog {
  const rawBuffer = input.maxBuffer;
  const cap =
    rawBuffer !== undefined && Number.isFinite(rawBuffer)
      ? Math.max(1, Math.floor(rawBuffer))
      : MAX_SUBSCRIBER_BUFFER;
  const subscribers = new Set<Subscriber>();
  let lastSeq = 0;
  /** 稀疏跳点，按序号升序：`seq` 那条从字节 `at` 开始。 */
  interface SkipIndex {
    points: { seq: number; at: number }[];
    skipEvery: number;
    sinceSkip: number;
  }
  const newSkipIndex = (): SkipIndex => ({
    points: [],
    skipEvery: SKIP_EVERY,
    sinceSkip: SKIP_EVERY,
  });
  let skipIndex = newSkipIndex();

  const noteInto = (index: SkipIndex, seq: number, at: number): void => {
    const last = index.points[index.points.length - 1];
    if (last !== undefined && seq <= last.seq) return;
    if (index.sinceSkip >= index.skipEvery) {
      if (index.points.length >= MAX_SKIPS) {
        const compacted: { seq: number; at: number }[] = [];
        for (let i = 0; i < index.points.length; i += 2) compacted.push(index.points[i]!);
        index.points = compacted;
        index.skipEvery *= 2;
      }
      index.points.push({ seq, at });
      index.sinceSkip = 0;
    }
    index.sinceSkip += 1;
  };

  const noteOffset = (seq: number, at: number): void => {
    noteInto(skipIndex, seq, at);
  };

  /** 从 `after` 之后那条可能在的地方读起：最后一个序号不大于 `after` 的跳点，没有就从头。 */
  const startFor = (after: number): number => {
    const points = skipIndex.points;
    let low = 0;
    let high = points.length - 1;
    let at = 0;
    while (low <= high) {
      const mid = (low + high) >> 1;
      const point = points[mid]!;
      if (point.seq <= after) {
        at = point.at;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    return at;
  };

  /**
   * 从字节 `from` 往后一条一条读，交给 `visit`；`visit` 回 `false` 就停。
   *
   * 读不懂的那一条跳过。**不因为一条坏了就整段读不出来**——它后面那些仍然是好的，而恢复正是靠它们。一条比一次
   * 读的量还长时放大再读，不把它当成「读到头了」。
   */
  const scan = async (from: number, visit: (event: LoggedEvent, at: number) => boolean): Promise<void> => {
    const decoder = new TextDecoder();
    let at = from;
    let want = READ_BYTES;
    for (;;) {
      const slice = await input.log.read({ at, maxBytes: want });
      if (slice.bytes.byteLength === 0) {
        if (slice.partialTail && want < MAX_READ_BYTES) {
          want = Math.min(want * 4, MAX_READ_BYTES);
          continue;
        }
        return;
      }
      want = READ_BYTES;
      let start = 0;
      while (start < slice.bytes.byteLength) {
        let end = slice.bytes.indexOf(RECORD_END, start);
        if (end < 0) end = slice.bytes.byteLength;
        if (end > start) {
          try {
            const held = JSON.parse(decoder.decode(slice.bytes.subarray(start, end))) as LoggedEvent;
            if (typeof held.seq === "number" && !visit(held, at + start)) return;
          } catch {
            // 读不懂的那一条跳过。
          }
        }
        start = end + 1;
      }
      at = slice.next;
    }
  };

  const readAfter = async (after: number, limit: number | undefined): Promise<LoggedEvent[]> => {
    const out: LoggedEvent[] = [];
    if (limit !== undefined && limit <= 0) return out;
    await scan(startFor(after), (one) => {
      if (one.seq > after) out.push(one);
      return limit === undefined || out.length < limit;
    });
    return out;
  };

  const assertCursor = (after: number): void => {
    if (!Number.isInteger(after) || after < 0) {
      throw createPrologueError(
        "OBSERVABILITY_CURSOR_INVALID",
        `${after} is not a sequence number.`,
      );
    }
    if (after > lastSeq) {
      // **越界明确报错**，不静默从头开始——那会让订阅方以为没漏。
      throw createPrologueError(
        "OBSERVABILITY_CURSOR_INVALID",
        `This log is at ${lastSeq}; there is nothing after ${after}.`,
      );
    }
  };

  /**
   * 把 `after` 之后、订阅那一刻已经落盘的那一段补进缓冲。只读最后 `cap` 条那么多：更老的直接记成缺口，调用方按
   * 序号补——补读不能把「有界」破掉。读失败也只是缺口。
   */
  const backfill = async (held: Subscriber, after: number, upTo: number): Promise<void> => {
    const from = Math.max(after, upTo - cap);
    let history: LoggedEvent[] = [];
    try {
      history = (await readAfter(from, undefined)).filter((one) => one.seq <= upTo);
    } catch {
      noteGap(held, from + 1, upTo);
    }
    if (from > after) {
      noteGap(held, after + 1, from);
    }
    const newest = history[history.length - 1]?.seq ?? from;
    held.buffer = [...history, ...held.buffer.filter((one) => one.seq > newest)];
    while (held.buffer.length > cap) dropOldest(held);
    held.backfilling = false;
  };

  /** 落盘那份读回来过没有。没读过的时候 `lastSeq` 还不是真相，游标不能拿它判越界。 */
  let hydrated = false;
  let hydrating: Promise<void> | undefined;
  const hydrate = (): Promise<void> => {
    if (hydrating !== undefined) return hydrating;
    /*
     * **落盘那份是真相。** 重启后序号从它接着往下排——内存里那个
     * 计数器一重启就归零，接着用它会让新事件顶掉旧序号。整趟扫盘先累加到
     * 局部状态，成功后再原子提交 `lastSeq` 与跳点表，避免半水合污染或并发竞态。
     */
    let scannedMaxSeq = 0;
    const scannedSkips = newSkipIndex();
    const run = scan(0, (one, at) => {
      scannedMaxSeq = Math.max(scannedMaxSeq, one.seq);
      noteInto(scannedSkips, one.seq, at);
      return true;
    }).then(() => {
      lastSeq = Math.max(lastSeq, scannedMaxSeq);
      if (scannedSkips.points.length > 0) {
        const tailAfter = scannedSkips.points[scannedSkips.points.length - 1]!.seq;
        for (const point of skipIndex.points) {
          if (point.seq > tailAfter) {
            noteInto(scannedSkips, point.seq, point.at);
          }
        }
        skipIndex = scannedSkips;
      }
      hydrated = true;
    });
    hydrating = run;
    const clear = (): void => {
      if (hydrating === run) hydrating = undefined;
    };
    void run.then(clear, clear);
    return run;
  };

  /** 内部写串行队列：确保落盘与订阅投递严格按占号顺序发生，不依赖底层 `LogHandle` 自己串行。 */
  let writeLane: Promise<void> = Promise.resolve();

  return {
    get lastSeq() {
      return lastSeq;
    },

    hydrate,

    append(payload): Promise<number> {
      /*
       * **先校验序列化，再占序号并串行落盘。** 占号是同步的，两次并发追加拿不到同一个号；写队列保证
       * 落盘和投递顺序与占号顺序严格一致。序列化失败不空烧序号并异步拒绝；落盘失败的那个号就空着，
       * 不再发给别人——「不复用」比「没有空号」要紧。
       */
      const tentativeSeq = lastSeq + 1;
      let serialized: string;
      let bytes: Uint8Array;
      try {
        serialized = JSON.stringify({ seq: tentativeSeq, payload });
        bytes = UTF8_ENCODER.encode(serialized);
      } catch (error) {
        return Promise.reject(error);
      }
      const seq = lastSeq + 1;
      lastSeq = seq;
      const held: LoggedEvent = { seq, payload };
      if (seq !== tentativeSeq) {
        try {
          bytes = UTF8_ENCODER.encode(JSON.stringify(held));
        } catch (error) {
          return Promise.reject(error);
        }
      }
      const run = writeLane.then(async () => {
        // **先落盘再发给订阅方。** 反过来的话，崩在两者之间时订阅方
        // 见过的那条在账上不存在，而账才是真相。
        const receipt = await input.log.append(bytes);
        noteOffset(seq, receipt.at);

        for (const one of subscribers) {
          if (one.closed) {
            continue;
          }
          if (one.buffer.length >= cap) {
            /*
             * **慢的那个丢帧，但缺口标出来。**
             *
             * 无限积压会把引擎拖死；静默丢帧则让订阅方以为自己没漏。
             */
            dropOldest(one);
          }
          one.buffer.push(held);
        }
        return seq;
      });
      writeLane = run.then(() => undefined, () => undefined);
      return run;
    },

    subscribe(request): EventSubscription {
      const after = request?.after;
      let ready: Promise<void>;
      let held: Subscriber;
      if (after !== undefined && !hydrated) {
        /*
         * **还没 `hydrate` 就按游标订**：先把落盘那份读回来，再判游标、补历史——这时的 `lastSeq` 还不是真相，拿它判
         * 越界会把一个好游标当成坏的。读回来之后游标仍在末尾之后，就从那时开始收；读回失败就从现在开始收。
         */
        if (!Number.isInteger(after) || after < 0) assertCursor(after);
        held = { buffer: [], gaps: [], closed: false, backfilling: true };
        const pending = held;
        ready = hydrate().then(
          () => (after < lastSeq ? backfill(pending, after, lastSeq) : undefined),
          () => undefined,
        ).finally(() => {
          pending.backfilling = false;
        });
      } else {
        if (after !== undefined) assertCursor(after);
        const upTo = lastSeq;
        held = { buffer: [], gaps: [], closed: false, backfilling: after !== undefined && after < upTo };
        ready = held.backfilling ? backfill(held, after ?? upTo, upTo) : Promise.resolve();
      }
      subscribers.add(held);
      return {
        next(): readonly LoggedEvent[] {
          if (held.backfilling) return Object.freeze([]);
          const taken = held.buffer;
          held.buffer = [];
          return Object.freeze(taken);
        },
        get gaps() {
          return Object.freeze([...held.gaps]);
        },
        ready,
        close(): void {
          held.closed = true;
          // 从表里摘掉。**这一句在行为上看不出来**——`closed` 已经让
          // `append` 跳过它了；摘掉是为了不让这张表越攒越长，
          // 一条跑了一整天的会话会订上几千次。
          subscribers.delete(held);
        },
      };
    },

    async readFrom({ after, limit }): Promise<readonly LoggedEvent[]> {
      if (!Number.isInteger(after) || after < 0) assertCursor(after);
      if (hydrating !== undefined) {
        await hydrating;
      } else if (!hydrated && (lastSeq === 0 || after > lastSeq)) {
        await hydrate();
      }
      assertCursor(after);
      return Object.freeze(await readAfter(after, limit));
    },
  };
}

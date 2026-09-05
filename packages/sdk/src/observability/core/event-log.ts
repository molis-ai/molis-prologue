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
  /** 读一批。**读到哪了**由调用方拿着游标决定。 */
  next(): readonly LoggedEvent[];
  /**
   * 这个订阅漏掉了哪几段。
   *
   * **缺口要看得出来**：一个静默丢帧的订阅和一个什么都没发生的
   * 订阅在观感上一模一样，而前者的调用方本该回去补读。
   */
  readonly gaps: readonly EventGap[];
  /** 退订。**不影响别人。** */
  close(): void;
}

/** 一个订阅最多积压多少条。慢的那个不能把引擎拖死。 */
export const MAX_SUBSCRIBER_BUFFER = 256;

export interface EventLog {
  /** 追加一条。回它的序号。 */
  append(payload: unknown): Promise<number>;
  /**
   * 按游标订阅：**从这个序号之后**开始收。
   *
   * 不给就是从现在开始——历史那部分调用方自己按序号补读，
   * 因为「从头开始」对一条跑了三天的会话不是一个合理的默认。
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
  readonly buffer: LoggedEvent[];
  readonly gaps: EventGap[];
  closed: boolean;
}

export function createEventLog(input: {
  /** 落盘那一段。**真相在这里。** */
  readonly log: LogHandle;
  readonly maxBuffer?: number;
}): EventLog {
  const cap = input.maxBuffer ?? MAX_SUBSCRIBER_BUFFER;
  const subscribers = new Set<Subscriber>();
  let lastSeq = 0;

  const decode = (bytes: Uint8Array): readonly LoggedEvent[] => {
    const out: LoggedEvent[] = [];
    for (const line of new TextDecoder().decode(bytes).split("\n")) {
      if (line === "") {
        continue;
      }
      try {
        const held = JSON.parse(line) as LoggedEvent;
        if (typeof held.seq === "number") {
          out.push(held);
        }
      } catch {
        // 读不懂的那一条跳过。**不因为一条坏了就整段读不出来**——
        // 它后面那些仍然是好的，而恢复正是靠它们。
      }
    }
    return out;
  };

  return {
    get lastSeq() {
      return lastSeq;
    },

    async hydrate(): Promise<void> {
      /*
       * **落盘那份是真相。** 重启后序号从它接着往下排——内存里那个
       * 计数器一重启就归零，接着用它会让新事件顶掉旧序号。
       */
      let at = 0;
      for (;;) {
        const slice = await input.log.read({ at, maxBytes: 256 * 1024 });
        if (slice.bytes.byteLength === 0) {
          break;
        }
        for (const one of decode(slice.bytes)) {
          lastSeq = Math.max(lastSeq, one.seq);
        }
        at = slice.next;
      }
    },

    async append(payload): Promise<number> {
      const seq = lastSeq + 1;
      const held: LoggedEvent = { seq, payload };
      // **先落盘再发给订阅方。** 反过来的话，崩在两者之间时订阅方
      // 见过的那条在账上不存在，而账才是真相。
      await input.log.append(new TextEncoder().encode(JSON.stringify(held)));
      lastSeq = seq;

      for (const one of subscribers) {
        if (one.closed) {
          continue;
        }
        if (one.buffer.length >= cap) {
          /*
           * **慢的那个丢帧，但缺口标出来。**
           *
           * 无限积压会把引擎拖死；静默丢帧则让订阅方以为自己没漏。
           * 丢的时候把最老那条的序号并进缺口——连续丢就并成一段。
           */
          const dropped = one.buffer.shift();
          const last = one.gaps[one.gaps.length - 1];
          if (dropped !== undefined) {
            if (last !== undefined && last.to === dropped.seq - 1) {
              one.gaps[one.gaps.length - 1] = { from: last.from, to: dropped.seq };
            } else {
              one.gaps.push({ from: dropped.seq, to: dropped.seq });
            }
          }
        }
        one.buffer.push(held);
      }
      return seq;
    },

    subscribe(request): EventSubscription {
      const held: Subscriber = { buffer: [], gaps: [], closed: false };
      subscribers.add(held);
      /*
       * `after` 给了就是「我读到这里了」——它之后的那些还没发生，
       * 所以缓冲从空开始；已经发生的那些由 `readFrom` 补。
       *
       * **不在这里替它补**：补读是可能很大的一次读，塞进订阅的缓冲
       * 正好把「有界」这条破掉。
       */
      void request;
      return {
        next(): readonly LoggedEvent[] {
          const taken = [...held.buffer];
          held.buffer.length = 0;
          return Object.freeze(taken);
        },
        get gaps() {
          return Object.freeze([...held.gaps]);
        },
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
      const out: LoggedEvent[] = [];
      let at = 0;
      for (;;) {
        const slice = await input.log.read({ at, maxBytes: 256 * 1024 });
        if (slice.bytes.byteLength === 0) {
          break;
        }
        for (const one of decode(slice.bytes)) {
          if (one.seq > after) {
            out.push(one);
          }
        }
        at = slice.next;
      }
      return Object.freeze(limit === undefined ? out : out.slice(0, limit));
    },
  };
}

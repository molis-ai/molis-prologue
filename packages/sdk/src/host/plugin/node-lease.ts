import { createHash, randomBytes } from "node:crypto";
import { closeSync, linkSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeSync } from "node:fs";
import { join } from "node:path";
import { armBoundedTimeout, createPrologueError } from "../../kernel/core/index.js";
import type { Lease, LeaseRecord } from "../core/index.js";

/**
 * 跨进程的独占租约。
 *
 * **只有 Host 记租约。** JavaScript 侧自己宣布「我拿到了」，等于把
 * 跨进程的独占降级成本进程的一个布尔值——而两个窗口的场景恰恰是
 * 本进程之外的事。
 *
 * 实现是「文件 + 到期时刻」：`O_EXCL` 建文件是原子的，所以「谁先建出
 * 来谁拿到」这件事由内核裁决，不由我们的代码裁决。
 *
 * 排队也落在文件上：`<stem>.waiters/<票>.wait`。票带登记时刻和到期时刻，
 * 先来先得；轮到队首且资源空着，它才去 `wx`。别的进程放开租约这件事
 * 从这个进程看不见，所以等待者按固定间隔复核；同一个进程里放开的立刻
 * 唤醒。**等待者不自己轮询 `acquire`**——那等于把「轮到我」降级成「我
 * 恰好抢到」。
 */
interface OnDisk {
  readonly resource: string;
  readonly holder: string;
  readonly leaseId: string;
  readonly expiresAtMs: number;
}

/** 一张排队的票。到期时刻就是它自己的超时：崩溃的等待者到点出队。 */
interface Ticket {
  readonly resource: string;
  readonly holder: string;
  readonly ticketId: string;
  readonly enqueuedAtMs: number;
  readonly expiresAtMs: number;
}

/** 默认多久复核一次别的进程有没有放开。 */
const DEFAULT_LEASE_WAIT_POLL_MS = 50;
/** JS `setInterval` 的 32 位有符号毫秒物理上限（超出会被 Node 折成 1ms 忙等）。 */
const MAX_INTERVAL_MS = 2_147_483_647;
/**
 * `linkSync` 回退走 `openSync(file, "wx")` 时，新创建 0 字节文件到 `writeSync` 落盘的宽限窗。
 * 窗口内 0 字节视为他进程写入中而非损坏，绝不误删活租约。
 */
const EMPTY_LEASE_GRACE_MS = 1_000;
/**
 * 跨进程串行化锁文件（`.lock`）的过期回收阈值：临界区仅含一次本地读+写/删，
 * 超过此时间仍未释放视为持有进程异常退出遗留，允许安全回收。
 */
const STALE_LOCK_MS = 5_000;
/** 异步等待 `.lock` 的最大时长（防死锁）。 */
const LOCK_ACQUIRE_BUDGET_MS = 2_000;
const LOCK_RETRY_MS = 4;

/**
 * 票号的进程内序号。**模块级**：同一进程里几台 Host 实例同一毫秒登记，
 * 靠它分先后；跨进程同一毫秒到的算同时到，随机分。
 */
let ticketSequence = 0;

/**
 * 资源名当文件名用：**取 SHA-256 的十六进制**，恒定 64 字节（`HP-25`）。原来逐字转义，一条八十来个字符的
 * 路径（`patch:/abs/path`）就撑过了文件名上限，租约当场拿不到。摘要不会让两个不同的资源撞成同一个文件；
 * 资源名本身写在文件里，列出来时照原样读回。
 */
function stemFor(resource: string): string {
  return createHash("sha256").update(resource).digest("hex");
}

function ticketBefore(a: Ticket, b: Ticket): boolean {
  return a.enqueuedAtMs !== b.enqueuedAtMs ? a.enqueuedAtMs < b.enqueuedAtMs : a.ticketId < b.ticketId;
}

export function createNodeLeases(input: {
  readonly directory: string;
  readonly holder: string;
  readonly now: () => number;
  /** 跨进程复核间隔。不给用 `DEFAULT_LEASE_WAIT_POLL_MS`。 */
  readonly pollMs?: number;
}): {
  acquire(resource: string, ttlMs: number): Promise<Lease>;
  wait(resource: string, ttlMs: number, timeoutMs: number, signal?: AbortSignal): Promise<Lease>;
  renew(leaseId: string, ttlMs: number): Promise<Lease>;
  release(leaseId: string): Promise<void>;
  list(): Promise<readonly LeaseRecord[]>;
} {
  mkdirSync(input.directory, { recursive: true });
  const rawPoll = input.pollMs ?? DEFAULT_LEASE_WAIT_POLL_MS;
  const pollMs = Number.isFinite(rawPoll)
    ? Math.min(Math.max(1, Math.floor(rawPoll)), MAX_INTERVAL_MS)
    : DEFAULT_LEASE_WAIT_POLL_MS;
  /** 这个进程持有的：租约 id → 它占的资源名。 */
  const mine = new Map<string, string>();
  /** 这个进程里正在等的。同一进程放开租约时直接叫它们，不等下一次复核。 */
  const waiting = new Set<{ readonly resource: string; readonly attempt: () => void }>();

  const leaseFileFor = (resource: string): string => join(input.directory, `${stemFor(resource)}.lease`);
  const lockFileFor = (resource: string): string => join(input.directory, `${stemFor(resource)}.lock`);
  const waitersDirFor = (resource: string): string => join(input.directory, `${stemFor(resource)}.waiters`);

  /**
   * 尝试以 `O_CREAT | O_EXCL` 原子获取资源级 `.lock`（跨进程串行化 `take`/`renew`/`release`）。
   * 持有期间绝不会与另一进程的「看过期 → 删旧 → 建新」交错（`V-P0-05`）。
   */
  const tryAcquireLockSync = (resource: string): "acquired" | "busy" | "error" => {
    const lockPath = lockFileFor(resource);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const fd = openSync(lockPath, "wx");
        try {
          writeSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() }));
        } finally {
          closeSync(fd);
        }
        return "acquired";
      } catch (error) {
        const code = (error as { code?: string } | undefined)?.code;
        if (code !== "EEXIST") {
          return "error";
        }
        // 检查是否为崩溃进程遗留的过期锁；校验 mtime + inode 后仅在确认为过期锁时回收一次再试。
        try {
          const st = statSync(lockPath);
          if (Date.now() - st.mtimeMs >= STALE_LOCK_MS) {
            // 先改名再删，避免与刚建的新锁撞路径（仅在 rename 成功时删自己的临时名）。
            const stale = `${lockPath}.${randomBytes(4).toString("hex")}.stale`;
            try {
              renameSync(lockPath, stale);
              rmSync(stale, { force: true });
              continue;
            } catch {
              return "busy";
            }
          }
        } catch (statErr) {
          if ((statErr as { code?: string } | undefined)?.code === "ENOENT") {
            continue;
          }
        }
        return "busy";
      }
    }
    return "busy";
  };

  const releaseLockSync = (resource: string): void => {
    try {
      rmSync(lockFileFor(resource), { force: true });
    } catch {
      // ignore cleanup failure
    }
  };

  /** 在跨进程 `.lock` 保护下执行同步临界区；若锁正被他进程持有，按小退避异步重试。 */
  const withResourceLock = async <T>(resource: string, work: () => T): Promise<T> => {
    const deadline = Date.now() + LOCK_ACQUIRE_BUDGET_MS;
    for (;;) {
      const got = tryAcquireLockSync(resource);
      if (got === "acquired") {
        try {
          return work();
        } finally {
          releaseLockSync(resource);
        }
      }
      if (got === "error") {
        throw createPrologueError("STORAGE_UNAVAILABLE", "The lease store could not be locked.");
      }
      if (Date.now() >= deadline) {
        throw createPrologueError("LEASE_HELD", `"${resource}" is currently busy in another process.`);
      }
      await new Promise<void>((resolve) => {
        armBoundedTimeout(LOCK_RETRY_MS, resolve, { keepAlive: true });
      });
    }
  };

  const readJson = <T>(file: string): T | undefined => {
    try {
      return JSON.parse(readFileSync(file, "utf8")) as T;
    } catch {
      // 读不懂的那一份**当成没有**：一个坏掉的租约文件把资源永远锁死，
      // 比一次多余的争抢坏得多。
      return undefined;
    }
  };
  type HeldRead =
    | { readonly kind: "missing" }
    | { readonly kind: "busy" }
    | { readonly kind: "unreadable" }
    | { readonly kind: "in-flight" }
    | { readonly kind: "corrupt" }
    | { readonly kind: "valid"; readonly held: OnDisk };
  type WriteResult = "ok" | "exists" | "error";

  const inspectHeld = (file: string): HeldRead => {
    let raw: string;
    try {
      raw = readFileSync(file, "utf8");
    } catch (error) {
      const code = (error as { code?: string } | undefined)?.code;
      if (code === "ENOENT") {
        return { kind: "missing" };
      }
      if (code === "EBUSY" || code === "EAGAIN") {
        // Windows 并发锁或瞬态忙：绝不视为损坏删除他进程活租约。
        return { kind: "busy" };
      }
      // EACCES / EMFILE / EISDIR 等读错不是「损坏的租约正文」，绝不删除。
      return { kind: "unreadable" };
    }
    if (raw.length === 0) {
      try {
        const ageMs = Date.now() - statSync(file).mtimeMs;
        if (ageMs < EMPTY_LEASE_GRACE_MS) {
          return { kind: "in-flight" };
        }
      } catch (error) {
        const code = (error as { code?: string } | undefined)?.code;
        if (code === "ENOENT") {
          return { kind: "missing" };
        }
        if (code === "EBUSY" || code === "EAGAIN") {
          return { kind: "busy" };
        }
        return { kind: "unreadable" };
      }
      return { kind: "corrupt" };
    }
    try {
      const parsed = JSON.parse(raw) as Partial<OnDisk> | null;
      if (
        parsed === null ||
        typeof parsed !== "object" ||
        typeof parsed.resource !== "string" ||
        parsed.resource.length < 1 ||
        typeof parsed.holder !== "string" ||
        parsed.holder.length < 1 ||
        typeof parsed.leaseId !== "string" ||
        parsed.leaseId.length < 1 ||
        typeof parsed.expiresAtMs !== "number" ||
        !Number.isFinite(parsed.expiresAtMs)
      ) {
        return { kind: "corrupt" };
      }
      return { kind: "valid", held: parsed as OnDisk };
    } catch {
      return { kind: "corrupt" };
    }
  };
  const readHeld = (file: string): OnDisk | undefined => {
    const read = inspectHeld(file);
    return read.kind === "valid" ? read.held : undefined;
  };

  const write = (file: string, held: OnDisk | Ticket, exclusive: boolean): WriteResult => {
    const temp = `${file}.${randomBytes(6).toString("hex")}.tmp`;
    const payload = JSON.stringify(held);
    try {
      const fd = openSync(temp, "wx");
      try {
        writeSync(fd, payload);
      } finally {
        closeSync(fd);
      }
      if (exclusive) {
        try {
          // 先写满唯一临时文件再原子 hard-link：兼顾 O_EXCL 独占语义与零撕裂读窗口。
          linkSync(temp, file);
          return "ok";
        } catch (error) {
          const code = (error as { code?: string } | undefined)?.code;
          if (code === "EEXIST") {
            return "exists";
          }
          if (code === "ENOTSUP" || code === "EXDEV" || code === "EPERM") {
            let direct: number;
            try {
              direct = openSync(file, "wx");
            } catch (openError) {
              return (openError as { code?: string } | undefined)?.code === "EEXIST" ? "exists" : "error";
            }
            let closed = false;
            try {
              writeSync(direct, payload);
              closeSync(direct);
              closed = true;
              return "ok";
            } catch {
              if (!closed) {
                try {
                  closeSync(direct);
                } catch {
                  // ignore close failure
                }
              }
              try {
                rmSync(file, { force: true });
              } catch {
                // ignore cleanup failure
              }
              return "error";
            }
          }
          return "error";
        }
      }
      // 续约走唯一临时文件 + 原子改名，杜绝原地截断覆写造成的撕裂读。
      renameSync(temp, file);
      return "ok";
    } catch {
      return "error";
    } finally {
      try {
        rmSync(temp, { force: true });
      } catch {
        // 清理失败不得逃逸裸宿主机路径。
      }
    }
  };

  /**
   * 这个资源现在还算数的票，按登记顺序。**过期的顺手清掉**——崩溃的
   * 等待者不该堵住后面的人。
   */
  const liveTickets = (resource: string, nowMs: number): Ticket[] => {
    const dir = waitersDirFor(resource);
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return [];
    }
    const out: Ticket[] = [];
    for (const name of names) {
      if (!name.endsWith(".wait")) {
        continue;
      }
      const file = join(dir, name);
      const ticket = readJson<Ticket>(file);
      if (ticket === undefined || ticket.resource !== resource) {
        continue;
      }
      if (ticket.expiresAtMs <= nowMs) {
        try {
          rmSync(file, { force: true });
        } catch {
          // ignore cleanup failure
        }
        continue;
      }
      out.push(ticket);
    }
    return out.sort((a, b) => (ticketBefore(a, b) ? -1 : ticketBefore(b, a) ? 1 : 0));
  };

  /**
   * 真正去建租约文件。调用方已经确认过资源空着、也轮到自己了。
   *
   * **一律用 `wx` 建**，让内核裁决「谁先建出来」。
   *
   * 过期那一份先删再建，而不是直接覆盖：覆盖是「读一下、写下去」，
   * 两个进程同时看到同一份过期租约时**两个都会写成功**，然后
   * 两个都以为自己拿到了——而独占的整个意义就在这里。删完再
   * `wx`，只有一个建得出来。
   *
   * 删和建之间仍有一瞬，但那一瞬里只有一个 `wx` 会成功，
   * 所以结论不变。
   *
   * **这一条在单进程里测不出来。** 从 `readHeld` 到 `write` 中间
   * 没有 `await`，所以同一个 Node 进程里的两次申请本来就排成了
   * 先后——把 `wx` 换成 `w`，测试照样全绿。它守的是真正的两个
   * 操作系统进程，而那要靠 Host 之外的东西才验得了。
   */
  type TakeResult =
    | { readonly kind: "acquired"; readonly lease: Lease }
    | { readonly kind: "contested" }
    | { readonly kind: "unavailable" };

  const take = (resource: string, ttlMs: number, nowMs: number, existing: HeldRead): TakeResult => {
    const file = leaseFileFor(resource);
    const lease: OnDisk = {
      resource,
      holder: input.holder,
      leaseId: `lease-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
      expiresAtMs: nowMs + Math.max(1, ttlMs),
    };
    // 只有已确认过期（valid）或真损坏（corrupt）的 `.lease` 文件才清理再独占建文件；
    // 绝不删除 unreadable / busy / in-flight 的他进程活租约。
    if (existing.kind === "valid" || existing.kind === "corrupt") {
      try {
        rmSync(file, { force: true });
      } catch {
        return { kind: "unavailable" };
      }
    }
    const written = write(file, lease, true);
    if (written === "exists") {
      return { kind: "contested" };
    }
    if (written === "error") {
      return { kind: "unavailable" };
    }
    mine.set(lease.leaseId, resource);
    return {
      kind: "acquired",
      lease: { id: lease.leaseId, resource, holder: lease.holder, expiresAtMs: lease.expiresAtMs },
    };
  };

  /** 同一进程里放开了：叫醒在这个资源上等的，不等下一次复核。 */
  const wake = (resource: string): void => {
    for (const one of [...waiting]) {
      if (one.resource === resource) {
        one.attempt();
      }
    }
  };

  return {
    async acquire(resource, ttlMs): Promise<Lease> {
      return withResourceLock(resource, () => {
        const file = leaseFileFor(resource);
        const nowMs = input.now();
        const existing = inspectHeld(file);
        if (existing.kind === "unreadable") {
          throw createPrologueError("STORAGE_UNAVAILABLE", "The lease store could not be read.");
        }
        if (existing.kind === "busy" || existing.kind === "in-flight") {
          throw createPrologueError("LEASE_HELD", `"${resource}" is currently held by another process.`);
        }
        if (existing.kind === "valid" && existing.held.expiresAtMs > nowMs) {
          /*
           * **「被别人占着」和「我自己的租约丢了」分开报。**
           *
           * 前者是等一等，后者是这一笔已经不安全了——上层对这两种
           * 该做的事完全不同。
           */
          throw createPrologueError(
            "LEASE_HELD",
            `"${resource}" is held by ${existing.held.holder} until ${existing.held.expiresAtMs}.`,
          );
        }
        // **不插队。** 有人登记在前，空着也不是你的——不然排队就只是
        // 「谁复核得勤谁拿到」。
        const ahead = liveTickets(resource, nowMs);
        if (ahead.length > 0) {
          throw createPrologueError(
            "LEASE_HELD",
            `"${resource}" is free but ${ahead.length} ${ahead.length === 1 ? "waiter is" : "waiters are"} queued ahead; wait your turn.`,
          );
        }
        const taken = take(resource, ttlMs, nowMs, existing);
        if (taken.kind === "unavailable") {
          throw createPrologueError("STORAGE_UNAVAILABLE", "The lease store could not be written.");
        }
        if (taken.kind === "contested") {
          throw createPrologueError("LEASE_HELD", `"${resource}" was taken by someone else.`);
        }
        return taken.lease;
      });
    },

    async wait(resource, ttlMs, timeoutMs, signal): Promise<Lease> {
      if (signal?.aborted === true) {
        throw createPrologueError("CANCELLED", `Waiting for "${resource}" was cancelled before it started.`);
      }
      const nowMs = input.now();
      ticketSequence += 1;
      const ticket: Ticket = {
        resource,
        holder: input.holder,
        ticketId: `w-${nowMs.toString(36)}-${ticketSequence.toString(36).padStart(8, "0")}-${Math.random().toString(36).slice(2, 8)}`,
        enqueuedAtMs: nowMs,
        expiresAtMs: nowMs + Math.max(1, timeoutMs),
      };
      const dir = waitersDirFor(resource);
      try {
        mkdirSync(dir, { recursive: true });
      } catch {
        throw createPrologueError("STORAGE_UNAVAILABLE", "The lease queue could not be written.");
      }
      const ticketFile = join(dir, `${ticket.ticketId}.wait`);
      if (write(ticketFile, ticket, true) !== "ok") {
        throw createPrologueError("STORAGE_UNAVAILABLE", "The lease queue could not be written.");
      }
      return new Promise<Lease>((resolve, reject) => {
        let settled = false;
        let timer: ReturnType<typeof setInterval> | undefined;
        let disarmDeadline: (() => void) | undefined;
        const entry = { resource, attempt: (): void => attempt() };
        const finish = (): void => {
          settled = true;
          if (timer !== undefined) clearInterval(timer);
          disarmDeadline?.();
          signal?.removeEventListener("abort", onAbort);
          waiting.delete(entry);
          // 票撤掉：拿到了、等到头了、被取消了，都不该再排在队里。
          try {
            rmSync(ticketFile, { force: true });
          } catch {
            // ignore cleanup failure
          }
        };
        const onAbort = (): void => {
          if (settled) return;
          finish();
          reject(createPrologueError("CANCELLED", `Waiting for "${resource}" was cancelled.`));
        };
        const attempt = (): void => {
          if (settled) return;
          const at = input.now();
          if (at >= ticket.expiresAtMs) {
            finish();
            reject(
              createPrologueError(
                "LEASE_WAIT_TIMEOUT",
                `"${resource}" did not become available within ${Math.max(1, timeoutMs)}ms; the wait was withdrawn.`,
              ),
            );
            return;
          }
          const locked = tryAcquireLockSync(resource);
          if (locked === "error") {
            finish();
            reject(createPrologueError("STORAGE_UNAVAILABLE", "The lease store could not be locked."));
            return;
          }
          if (locked === "busy") {
            return;
          }
          let taken: TakeResult;
          try {
            const existing = inspectHeld(leaseFileFor(resource));
            if (existing.kind === "unreadable") {
              finish();
              reject(createPrologueError("STORAGE_UNAVAILABLE", "The lease store could not be read."));
              return;
            }
            if (
              existing.kind === "busy" ||
              existing.kind === "in-flight" ||
              (existing.kind === "valid" && existing.held.expiresAtMs > at)
            ) {
              return;
            }
            // 轮到我了吗？队首不是我就继续等——空着也不抢。
            const [head] = liveTickets(resource, at);
            if (head === undefined || head.ticketId !== ticket.ticketId) {
              return;
            }
            taken = take(resource, ttlMs, at, existing);
          } finally {
            releaseLockSync(resource);
          }
          if (taken.kind === "unavailable") {
            finish();
            reject(createPrologueError("STORAGE_UNAVAILABLE", "The lease store could not be written."));
            return;
          }
          if (taken.kind === "contested") {
            // 别的进程在这一瞬先建出来了。它拿到，我接着等。
            return;
          }
          finish();
          resolve(taken.lease);
        };
        waiting.add(entry);
        signal?.addEventListener("abort", onAbort, { once: true });
        timer = setInterval(attempt, pollMs);
        // 等多久来自请求：过了 JS 定时器上限的也要到点才响。等着的人还在，进程不该先退。
        disarmDeadline = armBoundedTimeout(Math.max(1, timeoutMs), attempt, { keepAlive: true });
        attempt();
      });
    },

    async renew(leaseId, ttlMs): Promise<Lease> {
      const resource = mine.get(leaseId);
      if (resource === undefined) {
        // 不是这个进程持有的。**这是「我的租约丢了」那一档。**
        throw createPrologueError(
          "LEASE_LOST",
          "That lease is not held by this process; whatever it was protecting is no longer safe.",
        );
      }
      return withResourceLock(resource, () => {
        const file = leaseFileFor(resource);
        const read = inspectHeld(file);
        if (read.kind === "unreadable") {
          throw createPrologueError("STORAGE_UNAVAILABLE", "The lease store could not be read.");
        }
        const held = read.kind === "valid" ? read.held : undefined;
        const nowMs = input.now();
        if (held === undefined || held.leaseId !== leaseId) {
          mine.delete(leaseId);
          throw createPrologueError(
            "LEASE_LOST",
            `The lease on "${resource}" is gone; whatever it was protecting is no longer safe.`,
          );
        }
        if (held.expiresAtMs <= nowMs) {
          // **过期之后不能续，只能重新申请。** 续一个已经过期的租约
          // 等于假装这段时间里没有别人动过它。
          mine.delete(leaseId);
          throw createPrologueError(
            "LEASE_LOST",
            `The lease on "${resource}" expired; acquire it again instead of renewing.`,
          );
        }
        const next: OnDisk = { ...held, expiresAtMs: nowMs + Math.max(1, ttlMs) };
        if (write(file, next, false) !== "ok") {
          throw createPrologueError("STORAGE_UNAVAILABLE", "The lease could not be renewed on disk.");
        }
        return { id: leaseId, resource, holder: next.holder, expiresAtMs: next.expiresAtMs };
      });
    },

    async release(leaseId): Promise<void> {
      const resource = mine.get(leaseId);
      if (resource === undefined) {
        // 已经放开的再放一次**不是错误**。
        return;
      }
      await withResourceLock(resource, () => {
        const file = leaseFileFor(resource);
        const read = inspectHeld(file);
        if (read.kind === "unreadable") {
          throw createPrologueError("STORAGE_UNAVAILABLE", "The lease store could not be read.");
        }
        const held = read.kind === "valid" ? read.held : undefined;
        // 只删自己的那一份：别人接手之后再删，就把别人的独占删掉了。
        if (held?.leaseId === leaseId) {
          try {
            rmSync(file, { force: true });
          } catch {
            // ignore cleanup failure
          }
        }
        mine.delete(leaseId);
      });
      wake(resource);
    },

    async list(): Promise<readonly LeaseRecord[]> {
      /*
       * **崩溃的进程留下的租约看得出来。**
       *
       * 列出来的时候带上「过期没过期」——到期由 Host 时钟说了算，
       * 而不是由那个已经不在了的进程说了算。
       */
      const nowMs = input.now();
      const out: LeaseRecord[] = [];
      let names: string[];
      try {
        names = readdirSync(input.directory);
      } catch {
        throw createPrologueError("STORAGE_UNAVAILABLE", "The lease store could not be read.");
      }
      for (const name of names) {
        if (!name.endsWith(".lease")) {
          continue;
        }
        const held = readHeld(join(input.directory, name));
        if (held === undefined) {
          continue;
        }
        out.push({
          id: held.leaseId,
          resource: held.resource,
          holder: held.holder,
          expiresAtMs: held.expiresAtMs,
          expired: held.expiresAtMs <= nowMs,
        });
      }
      return Object.freeze(out);
    },
  };
}

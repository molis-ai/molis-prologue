import { createPrologueError, stableStringify, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { assertMemoryMeta, type MemoryEntry, type MemoryMeta, type MemoryScope, type MemoryStore } from "./memory.js";

/**
 * 待认可的候选：**落盘、分作用域**，进库只有两条路——人接受，或 App 登记的确定性策略晋升。
 *
 * 为什么不是 `ExtractionInbox`：那一份只在进程内存里（重启就没了），不分作用域，接受只能由人点。
 * App 要“人事后可撤销的自动记住”时，批准者必须是**有版本的规则**，而不是假装人点了接受——
 * 所以晋升单独一个入口，批准者写在条目上（`meta.approvedBy`）。
 *
 * **不另开写入路径**：接受和晋升都经 `MemoryStore.write` 那一个入口。
 */
export interface ScopedCandidate {
  readonly ref: ExactRef<"memory-candidate">;
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly text: string;
  readonly origin: string;
  readonly tags: readonly string[];
  /** 进库时写到条目上的结构化信息（批准者除外，由这一册写）。 */
  readonly meta: MemoryMeta;
  readonly state: "pending" | "accepted" | "promoted" | "discarded" | "expired";
  readonly createdAtMs: number;
  readonly settledAtMs?: number;
  /** 进了库的话，是哪一条。 */
  readonly entry?: ExactRef<"memory">;
}

export interface StoredCandidate {
  readonly id: string;
  readonly scope: MemoryScope;
  readonly owner: string;
  readonly text: string;
  readonly origin: string;
  readonly tags: readonly string[];
  readonly meta: MemoryMeta;
  readonly state: ScopedCandidate["state"];
  readonly createdAtMs: number;
  readonly settledAtMs?: number;
  readonly entryId?: string;
  /** 决定已占用，正式记忆尚未确认；公开状态仍 pending。 */
  readonly decision?: { readonly input: string };
}

/** 候选怎么落盘。形状同 `MemoryRowStore`，另一张表。 */
export interface CandidateRowStore {
  put(input: {
    readonly scope: { readonly kind: "owner"; readonly id: string };
    readonly id: string;
    readonly version: number;
    readonly shape: number;
    readonly value: StoredCandidate;
    readonly expectedAt?: number;
  }): Promise<{ readonly at: number }>;
  get?(scope: { readonly kind: "owner"; readonly id: string }, id: string, version: number): Promise<{ readonly value: StoredCandidate; readonly at?: number } | undefined>;
  list(scope: { readonly kind: "owner"; readonly id: string }): Promise<readonly { readonly value: StoredCandidate; readonly at?: number }[]>;
  purge(scope: { readonly kind: "owner"; readonly id: string }, id: string, version: number): Promise<void>;
}

export interface CandidateBox {
  /** 把落盘的读回来。重启后先调它。 */
  hydrate(scopes: readonly { readonly scope: MemoryScope; readonly owner: string }[]): Promise<void>;
  /**
   * 提一条候选。**同一格子里同一句话只算一条**（空白与大小写不计）：已有未作废的就返回那一条。
   * 候选**不进召回**——它还不是记忆。
   */
  propose(input: {
    readonly scope: MemoryScope;
    readonly owner: string;
    readonly text: string;
    readonly origin: string;
    readonly tags?: readonly string[];
    readonly meta?: MemoryMeta;
  }): Promise<ScopedCandidate>;
  get(ref: ExactRef<"memory-candidate">): ScopedCandidate | undefined;
  list(query: { readonly scope: MemoryScope; readonly owner: string }): readonly ScopedCandidate[];
  /**
   * 人接受（可以改写正文）。批准者记为人。`origin` / `meta` 让 App 写上进库那一刻的出处与信息（批准者仍由这一册写）。
   */
  accept(ref: ExactRef<"memory-candidate">, change?: { readonly text?: string; readonly origin?: string; readonly meta?: MemoryMeta }): Promise<MemoryEntry>;
  /**
   * App 登记的确定性策略晋升。**不是模型**：调用方是 App 自己的规则代码，名字和版本写进条目的
   * `meta.approvedBy`，人事后看得见“谁批准的”，也就撤得回。
   */
  promote(ref: ExactRef<"memory-candidate">, by: { readonly policy: string; readonly version: number },
    change?: { readonly origin?: string; readonly meta?: MemoryMeta }): Promise<MemoryEntry>;
  /**
   * 候选并入一条**已有**的记忆：它纠正的是那一条，App 已经经 `MemoryStore.update` 改了正文（同一个写入口）。
   * 这一册把候选记成接受或晋升，并把批准者写到那一条上。
   */
  settleInto(ref: ExactRef<"memory-candidate">, entry: ExactRef<"memory">, by: { readonly by: "person" } | { readonly by: "policy"; readonly policy: string; readonly version: number }): Promise<MemoryEntry>;
  discard(ref: ExactRef<"memory-candidate">): Promise<ScopedCandidate>;
  /** 过了等待期：不再提，也不进库。 */
  expire(ref: ExactRef<"memory-candidate">): Promise<ScopedCandidate>;
  /** 物理清除（例如它变成的那条记忆被删了，候选里的原话也该走）。 */
  purge(ref: ExactRef<"memory-candidate">): Promise<void>;
}

const SHAPE = 1;
const ROW_VERSION = 1;
const same = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s+/g, "");

export function createCandidateBox(input: {
  readonly memory: MemoryStore;
  readonly newId: () => string;
  /** 墙钟（毫秒），走 Runtime 的 Port。不给就记 0——这一册不直取系统时钟。 */
  readonly now?: () => Promise<number>;
  readonly store?: CandidateRowStore;
}): CandidateBox {
  const held = new Map<string, StoredCandidate>();
  const versions = new Map<string, number>();
  // 所有决定读已提交状态；前一次失败也不毒化队列。
  let writes = Promise.resolve();
  const enqueue = <T>(work: () => Promise<T>): Promise<T> => {
    const run = writes.then(work, work);
    writes = run.then(() => undefined, () => undefined);
    return run;
  };
  const clock = async (): Promise<number> => (input.now === undefined ? 0 : await input.now());
  const encodeOwner = (text: string): string => {
    let out = "";
    for (const ch of text) {
      if (ch === "_") out += "__";
      else if (/[A-Za-z0-9.-]/.test(ch)) out += ch;
      else for (const byte of new TextEncoder().encode(ch)) out += `_${byte.toString(16).padStart(2, "0")}`;
    }
    return out;
  };
  const scopeOf = (scope: MemoryScope, owner: string) => ({ kind: "owner" as const, id: `${scope}-${encodeOwner(owner)}` });
  const view = (row: StoredCandidate): ScopedCandidate => Object.freeze({
    ref: mintRef("memory-candidate", row.id), scope: row.scope, owner: row.owner, text: row.text, origin: row.origin, tags: Object.freeze([...row.tags]),
    meta: Object.freeze({ ...row.meta }), state: row.state, createdAtMs: row.createdAtMs,
    ...(row.settledAtMs === undefined ? {} : { settledAtMs: row.settledAtMs }),
    ...(row.entryId === undefined ? {} : { entry: mintRef("memory", row.entryId) }),
  });
  // **先落盘，再进表。**
  const save = async (row: StoredCandidate): Promise<void> => {
    if (input.store !== undefined) {
      const receipt = await input.store.put({ scope: scopeOf(row.scope, row.owner), id: row.id, version: ROW_VERSION, shape: SHAPE, value: row, expectedAt: versions.get(row.id) ?? 0 });
      versions.set(row.id, receipt.at);
    }
    held.set(row.id, row);
  };
  const pending = async (ref: ExactRef<"memory-candidate">): Promise<StoredCandidate> => {
    let row = held.get(ref.id);
    if (row !== undefined && input.store !== undefined) {
      if (input.store.get === undefined) throw createPrologueError("STORAGE_UNAVAILABLE", "Candidate decisions need a store that can reread its version.");
      const current = await input.store.get(scopeOf(row.scope, row.owner), row.id, ROW_VERSION);
      if (current !== undefined) {
        if (current.at === undefined) throw createPrologueError("STORAGE_UNAVAILABLE", "Candidate decisions need the record's storage version.");
        row = current.value;
        held.set(row.id, row);
        versions.set(row.id, current.at);
      } else row = undefined;
    }
    if (row === undefined) throw createPrologueError("MEMORY_NOT_ACCEPTED", "That memory candidate does not exist.");
    if (row.state !== "pending") throw createPrologueError("MEMORY_NOT_ACCEPTED", `That candidate is already ${row.state}.`);
    return row;
  };
  const reserve = async (row: StoredCandidate, decision: unknown): Promise<StoredCandidate> => {
    const canonical = stableStringify(decision);
    if (row.decision !== undefined) {
      if (row.decision.input !== canonical) throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate has already started a different decision.");
      return row;
    }
    const reserved = { ...row, decision: { input: canonical } };
    await save(reserved);
    return reserved;
  };
  const assertUndecided = (row: StoredCandidate): void => {
    if (row.decision !== undefined) throw createPrologueError("MEMORY_NOT_ACCEPTED", "That candidate's decision must be completed before it can be discarded or removed.");
  };
  const settle = async (row: StoredCandidate, text: string, approvedBy: NonNullable<MemoryMeta["approvedBy"]>, state: "accepted" | "promoted",
    change: { readonly origin?: string; readonly meta?: MemoryMeta } = {}): Promise<MemoryEntry> => {
    const { approvedBy: _ignored, ...meta } = change.meta ?? row.meta;
    assertMemoryMeta({ ...meta, approvedBy });
    row = await reserve(row, { state, text, origin: change.origin?.trim() ? change.origin : row.origin, meta, approvedBy });
    // **走同一个写入口。** 批准者由这一册写上，不从候选或调用方读。
    const entry = await input.memory.write({ idempotencyKey: `candidate.${row.id}`, scope: row.scope, owner: row.owner, text, origin: change.origin?.trim() ? change.origin : row.origin, tags: row.tags, meta: { ...meta, approvedBy } });
    await save({ ...row, text, state, settledAtMs: await clock(), entryId: entry.ref.id });
    return entry;
  };

  return {
    async hydrate(scopes): Promise<void> {
      return enqueue(async () => {
        if (input.store === undefined) return;
        for (const one of scopes) for (const row of await input.store.list(scopeOf(one.scope, one.owner))) {
          held.set(row.value.id, row.value);
          if (row.at !== undefined) versions.set(row.value.id, row.at);
        }
      });
    },

    async propose(request): Promise<ScopedCandidate> {
      return enqueue(async () => {
        if (request.text.trim().length < 1) throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory candidate needs text.");
        if (request.origin.trim().length < 1) throw createPrologueError("MEMORY_NOT_ACCEPTED", "A memory candidate needs an origin.");
        const { approvedBy: _ignored, ...meta } = request.meta ?? {};
        assertMemoryMeta(meta);
        const existing = [...held.values()].find((row) => row.scope === request.scope && row.owner === request.owner && row.state !== "expired" && same(row.text) === same(request.text));
        if (existing !== undefined) return view(existing);
        const row: StoredCandidate = { id: input.newId(), scope: request.scope, owner: request.owner, text: request.text, origin: request.origin,
          tags: [...(request.tags ?? [])], meta, state: "pending", createdAtMs: await clock() };
        await save(row);
        return view(row);
      });
    },

    get(ref): ScopedCandidate | undefined {
      const row = held.get(ref.id);
      return row === undefined ? undefined : view(row);
    },

    list(query): readonly ScopedCandidate[] {
      return Object.freeze([...held.values()].filter((row) => row.scope === query.scope && row.owner === query.owner).map(view));
    },

    async accept(ref, change = {}): Promise<MemoryEntry> {
      return enqueue(async () => {
        const row = await pending(ref);
        const text = change.text?.trim() ? change.text.trim() : row.text;
        return settle(row, text, { by: "person" }, "accepted", change);
      });
    },

    async promote(ref, by, change = {}): Promise<MemoryEntry> {
      return enqueue(async () => {
        const row = await pending(ref);
        if (typeof by.policy !== "string" || !by.policy.trim() || !Number.isSafeInteger(by.version) || by.version < 1) {
          throw createPrologueError("MEMORY_NOT_ACCEPTED", "A promotion names the App's policy and its version.");
        }
        return settle(row, row.text, { by: "policy", policy: by.policy, version: by.version }, "promoted", change);
      });
    },

    async settleInto(ref, entryRef, by): Promise<MemoryEntry> {
      return enqueue(async () => {
        let row = await pending(ref);
        if (by.by === "policy" && (typeof by.policy !== "string" || !by.policy.trim() || !Number.isSafeInteger(by.version) || by.version < 1)) {
          throw createPrologueError("MEMORY_NOT_ACCEPTED", "A promotion names the App's policy and its version.");
        }
        const entry = input.memory.get(entryRef);
        if (entry === undefined || entry.scope !== row.scope || entry.owner !== row.owner) {
          throw createPrologueError("MEMORY_NOT_ACCEPTED", "A candidate settles only into a live memory of its own scope and owner.");
        }
        const approvedBy = by.by === "person" ? { by: "person" as const } : { by: "policy" as const, policy: by.policy, version: by.version };
        row = await reserve(row, { state: by.by === "person" ? "accepted" : "promoted", entryId: entry.ref.id, approvedBy });
        const updated = await input.memory.setMeta(entryRef, { ...entry.meta, approvedBy });
        await save({ ...row, state: by.by === "person" ? "accepted" : "promoted", settledAtMs: await clock(), entryId: entry.ref.id });
        return updated;
      });
    },

    async discard(ref): Promise<ScopedCandidate> {
      return enqueue(async () => {
        const row = await pending(ref);
        assertUndecided(row);
        const next: StoredCandidate = { ...row, state: "discarded", settledAtMs: await clock() };
        await save(next);
        return view(next);
      });
    },

    async expire(ref): Promise<ScopedCandidate> {
      return enqueue(async () => {
        const row = await pending(ref);
        assertUndecided(row);
        const next: StoredCandidate = { ...row, state: "expired", settledAtMs: await clock() };
        await save(next);
        return view(next);
      });
    },

    async purge(ref): Promise<void> {
      return enqueue(async () => {
        const row = held.get(ref.id);
        if (row?.state === "pending") assertUndecided(await pending(ref));
        if (row !== undefined && input.store !== undefined) await input.store.purge(scopeOf(row.scope, row.owner), ref.id, ROW_VERSION);
        held.delete(ref.id);
      });
    },
  };
}

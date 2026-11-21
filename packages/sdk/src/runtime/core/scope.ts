import { createPrologueError, type RuntimeIdentity } from "../../kernel/core/index.js";
import {
  assertStorageSegment,
  OWNER_SEPARATOR,
  type HostStorage,
  type StorageCommitInput,
  type StorageKind,
  type StorageListPage,
  type StorageRecord,
  type StorageObservation,
  type StorageObservationReader,
} from "../../host/core/index.js";

/**
 * 按应用身份隔离的存储视图。
 *
 * Host 的存储是原语，不认识「谁的数据」。身份**只能由握手派生**，
 * 所以这一层由 Runtime 加：每条记录的 `kind` 前面缀上应用身份，
 * 两个 App 装在同一台电脑上也读不到彼此的东西。
 *
 * 越权的形状是**「没有」而不是「不许」**——`get` 返回 `undefined`，
 * `list` 返回空。报「不许」会泄漏邻域里到底有没有这条记录。
 */
export type ScopedStorageReader = Pick<ScopedStorage, "get" | "list" | "readSecure" | "observations">;

class ScopedStorageView {
  private readonly prefix: string;
  constructor(
    protected readonly host: Pick<HostStorage, "get" | "list" | "readSecure" | "observations">,
    identity: RuntimeIdentity,
  ) {
    // 身份来自握手回执，App 传不进来。这里再校验一次是因为它要拼进
    // 寻址片段——寻址片段的规则由存储合同说了算。
    this.prefix = `${assertStorageSegment(identity.app.appId, "kind")}~`;
  }

  /** 调用方的片段不许含保留分隔符，否则可以拼出别人的前缀。 */
  protected own(value: string, field: "kind" | "id"): string {
    const checked = assertStorageSegment(value, field);
    if (checked.includes(OWNER_SEPARATOR)) {
      throw createPrologueError(
        "STORAGE_KEY_INVALID",
        `A storage ${field} may not contain "${OWNER_SEPARATOR}"; it is reserved for owner scoping.`,
      );
    }
    return checked;
  }

  protected scoped(kind: StorageKind): string {
    return `${this.prefix}${this.own(kind, "kind")}`;
  }

  protected strip(record: StorageRecord): StorageRecord {
    // 回执里给回调用方自己的 kind，不把内部前缀漏出去。
    return { ...record, kind: record.kind.slice(this.prefix.length) };
  }

  observations(kind: string): StorageObservationReader | undefined {
    const reader = this.host.observations?.(this.scoped(kind));
    if (reader === undefined) return undefined;
    // Preserve object identity only inside this observation chain, never across queries.
    const wrap = (source: StorageObservation, previous?: { source: StorageObservation; view: StorageObservation }): StorageObservation => {
      const records = source.records.map(record => {
        if (record === undefined) return undefined;
        const oldIndex = previous?.source.records.indexOf(record);
        return oldIndex !== undefined && oldIndex >= 0 ? previous!.view.records[oldIndex] : this.strip(record);
      });
      const view: StorageObservation = { ids: source.ids, records, cost: source.cost,
        readSecure: id => source.readSecure(this.own(id, "id")),
        ...(source.readSecureMany === undefined ? {} : {
          readSecureMany: (ids: readonly string[]) => source.readSecureMany!(ids.map(id => this.own(id, "id"))),
        }),
        ...(source.readAuthenticatedMany === undefined ? {} : {
          readAuthenticatedMany: (requests: readonly { readonly id: string; readonly proof?: object }[]) =>
            source.readAuthenticatedMany!(requests.map(one => ({ ...one, id: this.own(one.id, "id") }))),
        }),
        refresh: async ids => wrap(await source.refresh(ids.map(id => this.own(id, "id"))), { source, view }) };
      return Object.freeze(view);
    };
    return {
      assertCurrent: () => reader.assertCurrent(),
      capture: async ids => wrap(await reader.capture(ids.map(id => this.own(id, "id")))),
      page: async input => { const page = await reader.page(input); return { ...page, observation: wrap(page.observation) }; },
      ...(reader.pagePrefix === undefined ? {} : {
        pagePrefix: async (input: { readonly prefix: string; readonly limit: number; readonly cursor?: string; readonly retainAuthentication?: true }) => {
          const page = await reader.pagePrefix!({ ...input, prefix: this.own(input.prefix, "id") });
          return { ...page, observation: wrap(page.observation) };
        },
      }),
    };
  }

  async get(input: { kind: StorageKind; id: string }): Promise<StorageRecord | undefined> {
    const held = await this.host.get({ kind: this.scoped(input.kind), id: this.own(input.id, "id") });
    return held === undefined ? undefined : this.strip(held);
  }

  async list(input: { kind: StorageKind; limit?: number; cursor?: string }): Promise<StorageListPage> {
    const page = await this.host.list(
      input.cursor === undefined
        ? { kind: this.scoped(input.kind), limit: input.limit ?? 100 }
        : { kind: this.scoped(input.kind), limit: input.limit ?? 100, cursor: input.cursor },
    );
    const records = page.records.map((record) => this.strip(record));
    return { ...page, records };
  }

  async readSecure(input: { kind: StorageKind; id: string }): Promise<Uint8Array> {
    return this.host.readSecure({ kind: this.scoped(input.kind), id: this.own(input.id, "id") });
  }
}


/** Read projection shares the execution store's exact App namespace rules. */
export function createScopedStorageReader(host: Pick<HostStorage, "get" | "list" | "readSecure" | "observations">, identity: RuntimeIdentity): ScopedStorageReader {
  return new ScopedStorageView(host, identity);
}

export type StorageWriteOperation = "commit" | "commitBatch" | "remove" | "purge" | "discard";

export interface StorageWriteEntry {
  readonly kind: StorageKind;
  readonly id: string;
}

export interface StorageWriteContext {
  readonly operation: StorageWriteOperation;
  readonly entries: readonly StorageWriteEntry[];
}

/**
 * Trusted App write fence and logical write observer on `ScopedStorage`.
 * Receives logical `kind` names (e.g. `"sessions"`, `"memories"`, `"memory-candidates"`) without exposing the
 * Runtime's internal owner prefix. Can only tighten/observe; never bypasses Runtime closed state or Host checks.
 */
export interface StorageGuard {
  /** Synchronous notification when a write begins; optional returned cleanup runs in `finally`. */
  onWriteStart?(context: StorageWriteContext): (() => void) | void;
  /**
   * Optional pre-write revocation check. May await external state, then return a synchronous read-only fence
   * invoked immediately before the Host write (and inside `commitGuarded` when used).
   */
  beforeWrite?(context: StorageWriteContext): void | (() => void) | Promise<void | (() => void)>;
}

function invokeSyncFence(fence: () => void): void {
  const result: unknown = fence();
  if (result !== undefined) {
    void Promise.resolve(result).catch(() => undefined);
    throw createPrologueError(
      "EFFECT_NOT_AUTHORIZED",
      "A storage write authorization fence must complete synchronously.",
    );
  }
}

export class ScopedStorage extends ScopedStorageView {
  constructor(
    private readonly writer: HostStorage,
    identity: RuntimeIdentity,
    private readonly guard?: StorageGuard,
  ) {
    super(writer, identity);
  }
  mountMemory(): void { this.writer.mountMemory?.([this.scoped("memories"), this.scoped("memory-candidates")]); }
  private closed = false;
  /** Fence new dispatches after Runtime settlement; an already dispatched Host call cannot be revoked here. */
  close(): void {
    this.closed = true;
  }

  private assertOpen(): void {
    if (this.closed) throw createPrologueError("RUNTIME_NOT_READY", "This Runtime storage is closed.");
  }

  private write<T>(
    operation: StorageWriteOperation,
    entries: readonly StorageWriteEntry[],
    dispatch: (fence?: () => void) => Promise<T>,
    deferFence = false,
  ): Promise<T> {
    this.assertOpen();
    const guard = this.guard;
    if (guard === undefined) return dispatch();
    const context: StorageWriteContext = Object.freeze({
      operation,
      entries: Object.freeze(entries.map((entry) => Object.freeze({ kind: entry.kind, id: entry.id }))),
    });
    const onSettled = guard.onWriteStart?.(context);
    const finish = (work: Promise<T>): Promise<T> =>
      onSettled === undefined ? work : work.finally(() => onSettled());
    if (guard.beforeWrite === undefined) {
      try { return finish(dispatch()); }
      catch (error) { onSettled?.(); return Promise.reject(error); }
    }
    let checked: void | (() => void) | Promise<void | (() => void)>;
    try { checked = guard.beforeWrite(context); }
    catch (error) { onSettled?.(); return Promise.reject(error); }
    const isThenable = checked !== null && checked !== undefined
      && (typeof checked === "object" || typeof checked === "function")
      && "then" in checked && typeof (checked as PromiseLike<unknown>).then === "function";
    if (!isThenable) {
      try {
        this.assertOpen();
        const fence = typeof checked === "function" ? () => invokeSyncFence(checked as () => void) : undefined;
        if (!deferFence) fence?.();
        return finish(dispatch(fence));
      } catch (error) {
        onSettled?.();
        return Promise.reject(error);
      }
    }
    return (async () => {
      try {
        const resolved = await checked;
        this.assertOpen();
        const fence = typeof resolved === "function" ? () => invokeSyncFence(resolved) : undefined;
        if (!deferFence) fence?.();
        return await dispatch(fence);
      } finally {
        onSettled?.();
      }
    })();
  }

  async commit(input: StorageCommitInput, assertCurrent?: () => void): Promise<StorageRecord> {
    if (assertCurrent !== undefined) return (await this.commitBatch([input], assertCurrent))[0]!;
    const kind = this.scoped(input.kind);
    const id = this.own(input.id, "id");
    const scoped = { ...input, kind, id };
    const hasGuarded = this.writer.commitGuarded !== undefined;
    return this.strip(
      await this.write(
        "commit",
        [{ kind: input.kind, id }],
        (fence) =>
          fence !== undefined && this.writer.commitGuarded !== undefined
            ? this.writer.commitGuarded([scoped], fence).then((records) => records[0]!)
            : this.writer.commit(scoped),
        hasGuarded,
      ),
    );
  }

  async commitBatch(inputs: readonly StorageCommitInput[], assertCurrent?: () => void): Promise<readonly StorageRecord[]> {
    const entries: StorageWriteEntry[] = [];
    const scoped = inputs.map((input) => {
      const id = this.own(input.id, "id");
      entries.push({ kind: input.kind, id });
      return { ...input, kind: this.scoped(input.kind), id };
    });
    const hasGuarded = this.writer.commitGuarded !== undefined;
    const dispatch = (fence?: () => void) => {
      if (assertCurrent === undefined && fence === undefined) return this.writer.commitBatch(scoped);
      if (this.writer.commitGuarded === undefined) {
        if (assertCurrent !== undefined) throw createPrologueError("STORAGE_UNAVAILABLE", "This Host does not support guarded storage commits.");
        return this.writer.commitBatch(scoped);
      }
      const composed =
        fence === undefined
          ? assertCurrent!
          : assertCurrent === undefined
            ? fence
            : () => { fence(); assertCurrent(); };
      return this.writer.commitGuarded(scoped, composed);
    };
    return (await this.write("commitBatch", entries, dispatch, hasGuarded)).map((record) => this.strip(record));
  }

  async remove(input: { kind: StorageKind; id: string; expectedVersion: number }): Promise<StorageRecord> {
    const kind = this.scoped(input.kind);
    const id = this.own(input.id, "id");
    return this.strip(
      await this.write("remove", [{ kind: input.kind, id }], () =>
        this.writer.remove({ ...input, kind, id }),
      ),
    );
  }

  async purge(input: { kind: StorageKind; id: string }): Promise<void> {
    const kind = this.scoped(input.kind);
    const id = this.own(input.id, "id");
    await this.write("purge", [{ kind: input.kind, id }], () =>
      this.writer.purge({ kind, id }),
    );
  }

  async discard(input: { kind: StorageKind; id: string; syncDirectory?: boolean }): Promise<void> {
    const kind = this.scoped(input.kind);
    const id = this.own(input.id, "id");
    await this.write("discard", [{ kind: input.kind, id }], () =>
      this.writer.discard({
        kind,
        id,
        ...(input.syncDirectory === undefined ? {} : { syncDirectory: input.syncDirectory }),
      }),
    );
  }

}

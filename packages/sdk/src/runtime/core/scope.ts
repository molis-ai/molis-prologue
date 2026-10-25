import { createPrologueError, type RuntimeIdentity } from "../../kernel/core/index.js";
import {
  assertStorageSegment,
  OWNER_SEPARATOR,
  type HostStorage,
  type StorageCommitInput,
  type StorageKind,
  type StorageListPage,
  type StorageRecord,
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
export type ScopedStorageReader = Pick<ScopedStorage, "get" | "list" | "readSecure" | "readObservations">;

class ScopedStorageView {
  private readonly prefix: string;
  readonly readObservations?: NonNullable<HostStorage["readObservations"]>;
  constructor(
    protected readonly host: Pick<HostStorage, "get" | "list" | "readSecure" | "readObservations">,
    identity: RuntimeIdentity,
  ) {
    // 身份来自握手回执，App 传不进来。这里再校验一次是因为它要拼进
    // 寻址片段——寻址片段的规则由存储合同说了算。
    this.prefix = `${assertStorageSegment(identity.app.appId, "kind")}~`;
    const observations = host.readObservations;
    if (typeof observations?.read === "function" && typeof observations.list === "function") this.readObservations = Object.freeze<NonNullable<HostStorage["readObservations"]>>({
      read: async query => {
        const result = await observations.read({ ...query, kind: this.scoped(query.kind), id: this.own(query.id, "id") });
        return result === undefined ? undefined : { ...result, record: this.strip(result.record) };
      },
      list: async query => {
        const previous = query.previous?.map(one => ({ id: this.own(one.id, "id"), observation: one.observation }));
        const page = await observations.list({ ...query, kind: this.scoped(query.kind), ...(previous === undefined ? {} : { previous }) });
        return { ...page, records: page.records.map(result => ({ ...result, record: this.strip(result.record) })) };
      },
    });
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
export function createScopedStorageReader(host: Pick<HostStorage, "get" | "list" | "readSecure">, identity: RuntimeIdentity): ScopedStorageReader {
  return new ScopedStorageView(host, identity);
}

export class ScopedStorage extends ScopedStorageView {
  constructor(private readonly writer: HostStorage, identity: RuntimeIdentity) { super(writer, identity); }
  private closed = false;
  /** Fence new dispatches after Runtime settlement; an already dispatched Host call cannot be revoked here. */
  close(): void {
    this.closed = true;
  }

  private write<T>(dispatch: () => Promise<T>): Promise<T> {
    if (this.closed) throw createPrologueError("RUNTIME_NOT_READY", "This Runtime storage is closed.");
    return dispatch();
  }

  async commit(input: StorageCommitInput): Promise<StorageRecord> {
    return this.strip(await this.write(() => this.writer.commit({ ...input, kind: this.scoped(input.kind), id: this.own(input.id, "id") })));
  }

  async commitBatch(inputs: readonly StorageCommitInput[]): Promise<readonly StorageRecord[]> {
    const scoped = inputs.map((input) => ({
      ...input,
      kind: this.scoped(input.kind),
      id: this.own(input.id, "id"),
    }));
    return (await this.write(() => this.writer.commitBatch(scoped))).map((record) => this.strip(record));
  }

  async remove(input: { kind: StorageKind; id: string; expectedVersion: number }): Promise<StorageRecord> {
    return this.strip(await this.write(() => this.writer.remove({ ...input, kind: this.scoped(input.kind), id: this.own(input.id, "id") })));
  }

  async purge(input: { kind: StorageKind; id: string }): Promise<void> {
    await this.write(() => this.writer.purge({ kind: this.scoped(input.kind), id: this.own(input.id, "id") }));
  }

  async discard(input: { kind: StorageKind; id: string; syncDirectory?: boolean }): Promise<void> {
    await this.write(() => this.writer.discard({
      kind: this.scoped(input.kind),
      id: this.own(input.id, "id"),
      ...(input.syncDirectory === undefined ? {} : { syncDirectory: input.syncDirectory }),
    }));
  }

}

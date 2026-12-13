import { createPrologueError, isPrologueError, mintRef, stableStringify } from "../../kernel/core/index.js";
import type { Artifact, ArtifactState } from "./artifact.js";

/**
 * 资产登记表怎么落盘。**装配根接上**——这一册不认识存储。
 *
 * 形状和任务图 / 记忆那几份一样，存法的合同在
 * `runtime/registry-store`，这里只声明用得着的读写、版本和清除。
 */
type ArtifactScope = { readonly kind: "global" };
type SavedRow = { readonly id: string; readonly at: number; readonly version: number; readonly shape: number; readonly value: StoredArtifact };
export interface ArtifactRowStore {
  put(input: {
    readonly scope: ArtifactScope;
    readonly id: string;
    readonly version: number;
    readonly shape: number;
    readonly value: StoredArtifact;
    readonly expectedAt: number;
    readonly beforeCommit: () => Promise<() => void>;
    readonly afterAuthorization: () => Promise<void>;
  }): Promise<{ readonly at: number }>;
  list(scope: ArtifactScope): Promise<readonly SavedRow[]>;
  get(scope: ArtifactScope, id: string, version: number): Promise<SavedRow | undefined>;
  identity(scope: ArtifactScope, id: string, version: number): Promise<{ readonly at: number; readonly tombstoned: boolean } | undefined>;
  purge(scope: ArtifactScope, id: string, version: number, options: {
    readonly expectedAt: number;
    readonly beforeCommit: () => Promise<() => void>;
  }): Promise<void>;
}

/** 落盘那一行长什么样。**正文仍然只有引用。** */
export interface StoredArtifact {
  readonly id: string;
  readonly type: string;
  readonly title: string;
  readonly bodyRef: string | undefined;
  readonly index: Readonly<Record<string, string | number | boolean>>;
  readonly related: readonly string[];
  readonly state: ArtifactState;
  readonly version: number;
  readonly origin: string | undefined;
  /** 上一版。**回退要它**，所以它也得跟着落盘。 */
  readonly previous:
    | {
        readonly title: string;
        readonly bodyRef: string | undefined;
        readonly version: number;
      }
    | undefined;
}

export interface Held {
  at: number;
  artifact: Artifact;
  /** 上一版。回退回到它。 */
  previous: Artifact | undefined;
}

export function isIndex(value: unknown): value is Artifact["index"] {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return (proto === Object.prototype || proto === null) && Object.values(value).every(field =>
    typeof field === "string" || typeof field === "boolean" || (typeof field === "number" && Number.isFinite(field)));
}

function isValidStoredArtifact(value: unknown): value is StoredArtifact {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Partial<StoredArtifact>;
  if (
    typeof row.id !== "string" ||
    row.id.length === 0 ||
    typeof row.type !== "string" ||
    row.type.length === 0 ||
    typeof row.title !== "string" ||
    (row.bodyRef !== undefined && typeof row.bodyRef !== "string") ||
    row.index === null ||
    typeof row.index !== "object" ||
    !isIndex(row.index) ||
    !Array.isArray(row.related) ||
    row.related.some((each) => typeof each !== "string") ||
    (row.state !== "candidate" && row.state !== "published") ||
    typeof row.version !== "number" ||
    !Number.isSafeInteger(row.version) ||
    row.version < 1 ||
    (row.origin !== undefined && typeof row.origin !== "string") ||
    (row.state === "candidate" && !row.origin)
  ) {
    return false;
  }
  if (row.previous !== undefined) {
    if (
      row.previous === null ||
      typeof row.previous !== "object" ||
      Array.isArray(row.previous) ||
      typeof row.previous.title !== "string" ||
      (row.previous.bodyRef !== undefined && typeof row.previous.bodyRef !== "string") ||
      typeof row.previous.version !== "number" ||
      row.previous.version !== row.version - 1 ||
      row.previous.version < 1
    ) {
      return false;
    }
  }
  return true;
}

const scope = { kind: "global" } as const;
const SHAPE = 1;
const ROW_VERSION = 1;

function encode({ artifact, previous }: Held): StoredArtifact {
  return {
    id: artifact.ref.id, type: artifact.type, title: artifact.title, bodyRef: artifact.bodyRef?.id,
    index: artifact.index, related: artifact.related.map(each => each.id), state: artifact.state,
    version: artifact.version, origin: artifact.origin,
    previous: previous && { title: previous.title, bodyRef: previous.bodyRef?.id, version: previous.version },
  };
}

function decode(row: SavedRow): Held | undefined {
  const one = row.value;
  if (row.version !== ROW_VERSION || row.shape !== SHAPE || !isValidStoredArtifact(one) || row.id !== one.id) return;
  const body = (id?: string) => id === undefined ? undefined : Object.freeze(mintRef("resource", id));
  const artifact: Artifact = Object.freeze({
    ref: Object.freeze(mintRef("artifact", one.id)),
    type: one.type, title: one.title, bodyRef: body(one.bodyRef),
    index: Object.freeze({ ...one.index }),
    related: Object.freeze(one.related.map(id => Object.freeze(mintRef("artifact", id)))),
    state: one.state, version: one.version, origin: one.origin,
  });
  const { previous } = one;
  return { at: row.at, artifact, previous: previous && Object.freeze({
    ...artifact, title: previous.title, bodyRef: body(previous.bodyRef), version: previous.version,
  }) };
}

type Checks = { readonly afterAuthorization: () => Promise<void>; readonly current: () => void };

/** One logical row per artifact. Record shape, domain revision and Host CAS position are distinct. */
export function artifactStorage(store: ArtifactRowStore, skipped?: () => void) {
  const uncertain = new Set<string>();
  const reconcile = (id: string): never => {
    uncertain.add(id);
    const error = createPrologueError("STORAGE_RECONCILE_REQUIRED", "The artifact write could not be confirmed. Reopen and check the record before making a new decision.");
    Object.defineProperty(error, "subject", { value: Object.freeze(mintRef("artifact", id)), enumerable: true });
    throw error;
  };
  const assertKnown = (id: string) => { if (uncertain.has(id)) reconcile(id); };
  return {
    async load(): Promise<Map<string, Held>> {
      const rows = new Map<string, Held>();
      for (const row of await store.list(scope)) {
        try {
          const entry = decode(row);
          if (entry) { rows.set(row.id, entry); continue; }
        } catch { /* Invalid references only invalidate the row that contains them. */ }
        skipped?.();
      }
      return rows;
    },
    async save(next: Held, checks: Checks): Promise<number> {
      const value = encode(next);
      const { id } = value;
      assertKnown(id);
      let dispatched = false;
      try {
        const receipt = await store.put({
          scope, id, version: ROW_VERSION, shape: SHAPE, value, expectedAt: next.at,
          afterAuthorization: checks.afterAuthorization,
          beforeCommit: async () => () => { checks.current(); dispatched = true; },
        });
        return receipt.at;
      } catch (error) {
        if (!dispatched || isPrologueError(error) && error.code === "STORAGE_CONFLICT") throw error;
        const saved = await store.get(scope, id, ROW_VERSION).catch(() => reconcile(id));
        if (!saved && next.at === 0 || saved?.at === next.at) throw error;
        if (saved?.at === next.at + 1 && saved.id === id && saved.shape === SHAPE &&
          stableStringify(saved.value) === stableStringify(value)) return saved.at;
        return reconcile(id);
      }
    },
    async discard(entry: Held, ready: () => void): Promise<void> {
      const id = entry.artifact.ref.id;
      assertKnown(id);
      let dispatched = false;
      try {
        await store.purge(scope, id, ROW_VERSION, {
          expectedAt: entry.at, beforeCommit: async () => () => { ready(); dispatched = true; },
        });
      } catch (error) {
        if (!dispatched || isPrologueError(error) && error.code === "STORAGE_CONFLICT") throw error;
        const identity = await store.identity(scope, id, ROW_VERSION).catch(() => reconcile(id));
        if (!identity) return;
        if (identity.at === entry.at) throw error;
        return reconcile(id);
      }
    },
    async requireRelated(refs: Artifact["related"]): Promise<void> {
      for (const ref of refs) {
        const row = await store.get(scope, ref.id, ROW_VERSION);
        if (!row || row.id !== row.value?.id || !isValidStoredArtifact(row.value)) {
          throw createPrologueError("ARTIFACT_NOT_FOUND", "That related artifact is no longer available.");
        }
      }
    },
  };
}

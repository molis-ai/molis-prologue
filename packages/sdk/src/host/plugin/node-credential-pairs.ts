import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import type { CredentialSnapshot, StorageObservation } from "../core/index.js";
import { NodeStorage } from "./node-storage.js";

type Ref = ExactRef<"credential">;
interface Client {
  readonly tokenEndpoint: string;
  readonly clientId: string;
}
interface Tokens {
  readonly access: string;
  readonly refresh?: string;
}
interface Pair extends Client, Tokens {
  readonly label: string;
}
const kind = "mcp-oauth";

function unreadable(): never {
  throw createPrologueError("STORAGE_ENCRYPTION_UNAVAILABLE", "The credential could not be read.");
}

function decode(observation: StorageObservation, id: string): Pair {
  const bytes = observation.readSecure(id);
  try {
    const value: Pair = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof value.label !== "string" || !value.label.startsWith("mcp-oauth:") ||
        typeof value.tokenEndpoint !== "string" || typeof value.clientId !== "string" ||
        typeof value.access !== "string" || !value.access ||
        (value.refresh !== undefined && typeof value.refresh !== "string")) return unreadable();
    return value;
  } catch {
    return unreadable();
  } finally {
    bytes.fill(0);
  }
}

/** Only the trusted Node adapter and Host share this capability. */
export class NodeCredentialPairs {
  private db?: NodeStorage;
  private identity?: string;
  constructor(private readonly root: string) {}

  bind(appId: string): void {
    this.identity ??= appId;
  }

  private get store(): NodeStorage {
    if (!this.identity) throw createPrologueError("RUNTIME_NOT_READY", "Complete the Host handshake before using durable credentials.");
    const scope = createHash("sha256").update(this.identity).digest("hex");
    return this.db ??= new NodeStorage(join(this.root, "oauth", scope));
  }

  close(): void {
    this.db?.close();
  }

  private async read(id: string) {
    const view = await this.store.observations(kind).capture([id]);
    if (view.damaged?.length) return unreadable();
    const record = view.records[0];
    if (!record || record.tombstoned) return;
    return { pair: decode(view, id), version: record.version };
  }

  async access(id: string) {
    const row = await this.read(id);
    return row && { label: row.pair.label, secret: row.pair.access, version: row.version };
  }

  async list(): Promise<CredentialSnapshot[]> {
    const snapshots: CredentialSnapshot[] = [];
    if (!this.identity) return snapshots;
    const reader = this.store.observations(kind);
    let cursor: string | undefined;
    do {
      // Internal SQLite paging only. All pages are consumed.
      const page = await reader.page({ limit: 128, ...(cursor === undefined ? {} : { cursor }) });
      if (page.damaged?.length) return unreadable();
      for (const row of page.observation.records) {
        if (!row || row.tombstoned) continue;
        const { label } = decode(page.observation, row.id);
        snapshots.push({ ref: mintRef("credential", row.id), label, version: row.version, state: "ready" });
      }
      cursor = page.cursor;
    } while (cursor !== undefined);
    return snapshots;
  }

  private async write(id: string, expectedVersion: number, pair: Pair): Promise<number> {
    const secureBody = new TextEncoder().encode(JSON.stringify(pair));
    try {
      const row = await this.store.commit({ kind, id, expectedVersion, metadata: {}, secureBody });
      return row.version;
    } finally {
      secureBody.fill(0);
    }
  }

  async prepare(label: string, previous?: Ref): Promise<(pair: Client & Tokens) => Promise<Ref>> {
    if (!label.startsWith("mcp-oauth:")) throw createPrologueError("MCP_AUTH_FAILED", "Expected an MCP OAuth label.");
    // Bind this attempt to the durable version before exchanging the code.
    const store = this.store;
    const current = previous && await this.read(previous.id);
    if (previous && current?.pair.label !== label) throw createPrologueError("MCP_AUTH_FAILED", "The connection has changed.");
    const ref = previous ?? mintRef("credential", `oauth-${randomUUID()}`);
    return async pair => {
      if (store !== this.store) throw createPrologueError("MCP_AUTH_FAILED", "The Host has changed.");
      await this.write(ref.id, current?.version ?? 0, { ...pair, label });
      return ref;
    };
  }

  async rotate(ref: Ref, client: Client & { readonly connectionId?: string },
    request: (token: string, refused: () => void) => Promise<Tokens>): Promise<void> {
    const row = await this.read(ref.id);
    if (!row?.pair.refresh) throw createPrologueError("MCP_AUTH_FAILED", "That connection has no refresh token; authorize it again.");
    const { refresh, ...current } = row.pair;
    if (client.tokenEndpoint !== current.tokenEndpoint || client.clientId !== current.clientId ||
        (client.connectionId !== undefined && current.label !== `mcp-oauth:${client.connectionId}`)) {
      throw createPrologueError("MCP_AUTH_FAILED", "The authorization belongs to another connection or client.");
    }
    // Claim before dispatch across Host instances. A definite refusal can release the claim.
    const version = await this.write(ref.id, row.version, current);
    let rejected = false;
    let reply: Tokens;
    try {
      reply = await request(refresh, () => { rejected = true; });
    } catch (error) {
      if (rejected) await this.write(ref.id, version, row.pair);
      throw error;
    }
    await this.write(ref.id, version, { ...current, access: reply.access, refresh: reply.refresh ?? refresh });
  }

  async destroy(ref: Ref, expectedVersion?: number): Promise<void> {
    // A reference is random and never reused. The same transaction removes both tokens
    // even during a rotation. A late CAS cannot recreate a missing record.
    if (expectedVersion === undefined) await this.store.discard({ kind, id: ref.id });
    else await this.store.commitBatch([{ kind, id: ref.id, metadata: {}, expectedVersion, batchAction: "discard" }]);
  }
}

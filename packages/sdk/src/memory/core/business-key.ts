import { createPrologueError, stableStringify } from "../../kernel/core/index.js";
import type { MemoryBusinessKey, MemoryInput, MemoryScope, StoredMemory } from "./memory-record.js";

/** Business identity is immutable; its digest addresses one row, never authorizes it. */
export function assertBusinessKey(key: MemoryBusinessKey): void {
  if (key === null || typeof key !== "object" || Object.keys(key).some((field) => !["domain", "key"].includes(field))
    || typeof key.domain !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(key.domain)
    || typeof key.key !== "string" || !key.key.length || key.key.length > 200) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "A business key needs a declared domain and bounded nonempty key.");
  }
}

export async function businessMemoryId(identity: {
  readonly scope: MemoryScope; readonly owner: string; readonly namespace?: string | undefined; readonly key: MemoryBusinessKey;
}): Promise<string> {
  assertBusinessKey(identity.key);
  const tuple = stableStringify(["memory-business-key", 1, identity.scope, identity.owner,
    identity.namespace ?? null, identity.key.domain, identity.key.key]);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(tuple)));
  return `key1.${btoa(String.fromCharCode(...digest)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

export function assertMemoryWriteMode(input: MemoryInput): void {
  const keyed = input.mode === "reject" || input.mode === "replace";
  if (!keyed) {
    if ((input.mode !== undefined && input.mode !== "append") || input.key !== undefined
      || "expectedVersion" in input || "operationId" in input || "ref" in input) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "Append cannot bind a business key or replacement condition.");
    }
    return;
  }
  assertBusinessKey(input.key);
  if (Object.keys(input).some((field) => !["scope", "owner", "mode", "key", "expectedVersion", "operationId", "text", "origin", "tags", "meta", "signal", ...(input.mode === "replace" ? ["ref"] : [])].includes(field))
    || !["user", "app", "character", "session", "project"].includes(input.scope)
    || typeof input.owner !== "string" || !input.owner.length || typeof input.text !== "string" || typeof input.origin !== "string"
    || (input.tags !== undefined && (!Array.isArray(input.tags) || input.tags.some((tag) => typeof tag !== "string")))
    || input.idempotencyKey !== undefined || typeof input.operationId !== "string" || !input.operationId.trim()
    || !Number.isSafeInteger(input.expectedVersion) || (input.mode === "reject" ? input.expectedVersion !== 0 : input.expectedVersion < 1)
    || (input.mode === "replace" && (input.ref?.kind !== "memory" || typeof input.ref.id !== "string"
      || input.ref.revision !== 1 || !Array.isArray(input.tags) || input.meta === undefined))) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "A keyed write needs its fixed operation, observed version and complete replacement.");
  }
}

export async function assertStoredBusinessIdentity(row: StoredMemory, shape: number): Promise<void> {
  if (shape < 5 && (row.key !== undefined || row.supersedes !== undefined || row.id.startsWith("key1."))) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "An older memory shape cannot bind a business key.");
  }
  if (row.key === undefined) {
    if (row.id.startsWith("key1.") || row.supersedes !== undefined) {
      throw createPrologueError("MEMORY_NOT_ACCEPTED", "That memory is missing its business identity.");
    }
    return;
  }
  const namespace = row.tombstoned ? row.deletedIdentity?.namespace : row.meta?.namespace;
  if (row.id !== await businessMemoryId({ scope: row.scope, owner: row.owner, key: row.key,
    ...(namespace === undefined ? {} : { namespace }) })) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "That memory does not match its canonical business identity.");
  }
  const supersedes = row.supersedes;
  if (supersedes !== undefined && (row.tombstoned || supersedes.ref?.kind !== "memory" || supersedes.ref.id !== row.id
    || supersedes.ref.revision !== 1 || !Number.isSafeInteger(supersedes.version) || supersedes.version < 1 || supersedes.version >= row.version)) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "That memory has an invalid replacement relationship.");
  }
}

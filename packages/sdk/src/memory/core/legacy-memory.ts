import { createPrologueError, mintRef, type ExactRef } from "../../kernel/core/index.js";
import { decodeCandidateRow, candidateView, CANDIDATE_ROW_SHAPE, type StoredCandidate } from "./candidate-records.js";
import { decodeMemoryRow, MEMORY_ROW_SHAPE, restoreMemoryEntry, type MemoryMeta, type MemoryScope, type MemoryStoredRow, type StoredMemory } from "./memory-record.js";
import { memoryAccessTarget, type MemoryAccessTarget } from "./access.js";
import type { MemoryAdoptionRecord } from "./adoption.js";

export interface LegacyMemoryRow<T> {
  readonly value: T;
  readonly target: MemoryAccessTarget;
  readonly record: MemoryAdoptionRecord;
  readonly toShape: number;
  readonly needsReconcile: boolean;
}

function known(value: unknown, fields: readonly string[]): void {
  if (value === null || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !fields.includes(key))) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "That legacy memory has an unsupported stored field.");
  }
}

function projection(ref: ExactRef<"memory"> | ExactRef<"memory-candidate">, row: { version: number; scope: MemoryScope; owner: string; meta?: MemoryMeta }, state: MemoryAdoptionRecord["state"]): MemoryAdoptionRecord {
  const { evidence: _evidence, appliesWhen: _when, ...meta } = row.meta ?? {};
  return { ref, version: row.version, scope: row.scope, owner: row.owner, meta, state };
}

export async function legacyMemoryRow(stored: MemoryStoredRow, expected: { scope: MemoryScope; owner: string; id?: string }): Promise<LegacyMemoryRow<StoredMemory>> {
  const old = stored.shape === 1 || stored.shape === 2;
  if (old) known(stored.value, ["id", "scope", "owner", "text", "origin", "tags", "version", "tombstoned", "meta", "paused", "createdAtMs", "updatedAtMs", "creationInput"]);
  const raw = stored.value as StoredMemory;
  if (old && raw?.tombstoned && raw.meta === undefined) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "That old tombstone no longer has an authorization identity.");
  }
  // Old remove preserved paused. It is readable for inspection, but conversion cannot invent which state to retire.
  const blocked = old && raw?.tombstoned === true && raw.paused !== undefined;
  const value = await decodeMemoryRow(blocked ? { ...stored, value: { ...raw, paused: undefined } } : stored, expected);
  const identity = old && raw?.tombstoned && raw.meta !== undefined
    ? Object.fromEntries(Object.entries(raw.meta).filter(([key]) => ["namespace", "kind", "classification", "sessionRef"].includes(key))) : undefined;
  const row = blocked ? raw : identity === undefined ? value : { ...value, deletedIdentity: identity };
  const entry = restoreMemoryEntry(value);
  // Old tombstones still retain their original metadata. Use that real identity only during maintenance.
  const deletedIdentity = old && row.tombstoned ? row.meta : row.deletedIdentity;
  return { value: row, target: memoryAccessTarget(entry, deletedIdentity), toShape: old ? MEMORY_ROW_SHAPE : stored.shape,
    needsReconcile: blocked, record: projection(entry.ref, row, row.tombstoned ? "tombstoned" : row.disabled ? "disabled" : row.paused ? "paused" : "active") };
}

export async function legacyCandidateRow(stored: MemoryStoredRow, expected: { appId: string; scope: MemoryScope; owner: string; id?: string }): Promise<LegacyMemoryRow<StoredCandidate>> {
  const old = stored.shape === 1 || stored.shape === 2;
  if (old) known(stored.value, ["id", "version", "scope", "owner", "text", "origin", "tags", "meta", "state", "createdAtMs", "settledAtMs", "entryId", "entryVersion", "decision"]);
  const raw = stored.value as StoredCandidate;
  const oldDecision = old && raw?.decision !== undefined && Object.keys(raw.decision).length === 1 && typeof raw.decision.input === "string";
  const version = stored.shape === 1 && raw?.version === undefined ? 1 : raw?.version;
  const { decision: _decision, ...withoutDecision } = raw ?? {};
  const value = await decodeCandidateRow({ ...stored, value: oldDecision ? { ...withoutDecision, version } : raw }, expected);
  const terminal = value.state !== "pending";
  if (old && terminal && (!Number.isFinite(value.settledAtMs)
    || (["accepted", "promoted"].includes(value.state) && !value.entryId?.trim()))) {
    throw createPrologueError("MEMORY_NOT_ACCEPTED", "That legacy candidate has no complete terminal identity.");
  }
  const row = oldDecision && !terminal ? { ...value, decision: raw.decision } : value;
  return { value: row, target: memoryAccessTarget(candidateView(value)), toShape: old ? CANDIDATE_ROW_SHAPE : stored.shape,
    needsReconcile: !terminal && row.decision !== undefined, record: projection(mintRef("memory-candidate", value.id), value, value.state) };
}

import { createPrologueError } from "../../kernel/core/index.js";
import { encodeMetadata, type StorageCommitInput } from "../../host/core/index.js";
import type { ModelEvent } from "../../model/core/index.js";
import type { ScopedStorage } from "../../runtime/core/index.js";
import { SESSION_KIND, readPersisted } from "./records.js";

/** Ephemeral Sessions use the same admission rule, with their original in-memory inbox. */
export function consumeEphemeralInjections(pending: { envelope: string; text: string }[], receipts: ReadonlyMap<string, number>, events: readonly ModelEvent[]): void {
  const consumed = new Set<string>();
  for (const event of events) {
    if (event.type !== "prompt" || event.injection === undefined) continue;
    const original = pending.find(one => one.envelope === event.injection!.id);
    if (event.role !== "user" || event.source !== "peer" || !receipts.has(event.injection.id) || (original && event.text !== original.text)) {
      throw createPrologueError("SESSION_INPUT_INVALID", "This Run cannot consume an injection that was not accepted by its Session.");
    }
    consumed.add(event.injection.id);
  }
  for (let i = pending.length - 1; i >= 0; i--) if (consumed.has(pending[i]!.envelope)) pending.splice(i, 1);
}

/** Prepare the original Session row for the same commit as the Run that takes its accepted input. */
export async function injectionConsumption(input: {
  readonly store: ScopedStorage;
  readonly session: string;
  readonly secureBody: Uint8Array;
  readonly carried?: readonly { readonly envelope: string }[];
  readonly events?: readonly ModelEvent[];
}): Promise<StorageCommitInput | undefined> {
  const prompts = input.events?.filter((event): event is Extract<ModelEvent, { type: "prompt" }> => event.type === "prompt" && event.injection !== undefined) ?? [];
  if ((input.carried?.length ?? 0) === 0 && prompts.length === 0) return undefined;
  const current = await input.store.get({ kind: SESSION_KIND, id: input.session });
  const held = readPersisted(current);
  if (current === undefined || current.tombstoned || held?.state !== "active") throw createPrologueError("SESSION_NOT_ACTIVE", "Only an active Session can consume its injections.");
  const pending = held.injected ?? [];
  const ids = new Set(input.carried?.map(one => one.envelope) ?? []);
  if ([...ids].some(id => !pending.some(one => one.envelope === id))) throw createPrologueError("STORAGE_CONFLICT", "Another run consumed this Session's injection; nothing was dispatched.");
  for (const event of prompts) {
    const id = event.injection!.id;
    const original = pending.find(one => one.envelope === id);
    if (event.role !== "user" || event.source !== "peer" || (!original && !held.injectionReceipts?.some(one => one.envelope === id)) || (original && event.text !== original.text)) {
      throw createPrologueError("SESSION_INPUT_INVALID", "This Run cannot consume an injection that was not accepted by its Session.");
    }
    if (original !== undefined) ids.add(id);
  }
  if (ids.size === 0) return undefined;
  return { kind: SESSION_KIND, id: input.session, expectedVersion: current.version,
    metadata: encodeMetadata({ ...held, injected: pending.filter(one => !ids.has(one.envelope)) }), secureBody: input.secureBody,
  };
}

import { createRuntimeHostError } from "../../host/errors.js";
import type { ClockPort, JournalStorePort, LeaseStorePort } from "../../host/contract.js";
import type { ExactRef, RuntimeIdentity } from "../../kernel/identity.js";
import type { CanonicalEventPayloadRegistry, SafeEventValue } from "../../session/domain/event.js";
import {
  createEventJournalStore,
  type EventJournalStorePort,
} from "../../session/ports/event-journal-store.js";
import type { EventJournalWakeOutcome, EventJournalWakePort } from "../../session/ports/event-subscription-wake.js";
import { createJournalStoreKernel } from "../../storage/journal-store.js";
import { createLeaseStoreKernel, type LeaseStoreKernel } from "../../storage/lease-store.js";
import {
  ITEM04_MEMORY_MAX_PHYSICAL_EVENTS,
  type MemoryCoordinator,
} from "./coordinator.js";

export interface MemoryEventPorts {
  readonly journalKernel: JournalStorePort;
  readonly leaseStore: LeaseStorePort;
  readonly leaseKernel: LeaseStoreKernel;
  readonly eventStore: EventJournalStorePort;
  readonly wake: EventJournalWakePort;
  readonly payloadRegistry: CanonicalEventPayloadRegistry;
}

export interface CreateMemoryEventInput {
  readonly coordinator: MemoryCoordinator;
  readonly identity: RuntimeIdentity;
  readonly clock: ClockPort;
  readonly reuse?: {
    readonly journalKernel: JournalStorePort;
    readonly leaseStore: LeaseStorePort;
  } | undefined;
}

const KIND_PATTERN = /^[a-z][a-z0-9]*(?:[._][a-z][a-z0-9]*){0,7}$/;
const MAX_DEPTH = 8;
const MAX_NODES = 512;
const MAX_ARRAY = 256;
const MAX_KEYS = 128;

function copySafe(input: unknown, depth: number, count: { value: number }): SafeEventValue | undefined {
  count.value += 1;
  if (count.value > MAX_NODES || depth > MAX_DEPTH) return undefined;
  if (input === null || typeof input === "boolean") return input;
  if (typeof input === "string") {
    if (new TextEncoder().encode(input).byteLength > 4096) return undefined;
    return input;
  }
  if (typeof input === "number") {
    if (!Number.isSafeInteger(input) || Object.is(input, -0)) return Object.is(input, -0) ? 0 : undefined;
    return input;
  }
  if (Array.isArray(input)) {
    if (Object.getPrototypeOf(input) !== Array.prototype || input.length > MAX_ARRAY) return undefined;
    const names = Object.getOwnPropertyNames(input);
    const symbols = Object.getOwnPropertySymbols(input);
    if (symbols.length !== 0) return undefined;
    const output: SafeEventValue[] = [];
    for (let index = 0; index < input.length; index += 1) {
      if (!names.includes(String(index))) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return undefined;
      const copied = copySafe(descriptor.value, depth + 1, count);
      if (copied === undefined && descriptor.value !== undefined) return undefined;
      if (copied === undefined && descriptor.value !== null && typeof descriptor.value !== "boolean") {
        return undefined;
      }
      output.push(copied as SafeEventValue);
    }
    return Object.freeze(output);
  }
  if (typeof input !== "object") return undefined;
  if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
  const names = Object.getOwnPropertyNames(input);
  const symbols = Object.getOwnPropertySymbols(input);
  if (symbols.length !== 0 || names.length > MAX_KEYS) return undefined;
  const output: { [key: string]: SafeEventValue } = {};
  for (const key of names) {
    if (new TextEncoder().encode(key).byteLength > 128) return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true || descriptor.value === undefined) {
      return undefined;
    }
    const copied = copySafe(descriptor.value, depth + 1, count);
    if (copied === undefined && descriptor.value !== null && typeof descriptor.value !== "boolean") {
      return undefined;
    }
    output[key] = copied as SafeEventValue;
  }
  return Object.freeze(output);
}

export function createMemoryEventPorts(input: CreateMemoryEventInput): MemoryEventPorts {
  const coordinator = input.coordinator;
  const leaseKernel = input.reuse?.leaseStore && "assertCurrentFence" in input.reuse.leaseStore
    ? input.reuse.leaseStore as LeaseStoreKernel
    : createLeaseStoreKernel({
      clock: Object.freeze({
        now: () => input.clock.now(),
      }),
    });
  const leaseStore = input.reuse?.leaseStore ?? leaseKernel;
  const journalKernel = input.reuse?.journalKernel ?? createJournalStoreKernel({
    assertCurrentFence: (fence) => {
      leaseKernel.assertCurrentFence(fence);
    },
  });
  const innerStore = createEventJournalStore({
    identity: input.identity,
    journal: journalKernel,
    leases: leaseStore,
  });
  const waiters = new Map<string, Set<{
    resolve: (value: EventJournalWakeOutcome) => void;
    abort: () => void;
  }>>();

  function streamKey(ref: ExactRef<"event-stream">): string {
    return `${ref.id}\0${ref.revision}`;
  }

  function notify(ref: ExactRef<"event-stream">): void {
    const key = streamKey(ref);
    const pending = waiters.get(key);
    if (!pending) return;
    for (const waiter of pending) {
      waiter.resolve(Object.freeze({ kind: "advanced" as const }));
    }
    pending.clear();
  }

  const eventStore: EventJournalStorePort = Object.freeze({
    async append(request: Parameters<EventJournalStorePort["append"]>[0]) {
      return coordinator.withBarrier(async () =>
        coordinator.runPoint("event.store.append", "before_call", async () =>
          coordinator.runPoint("event.store.append", "after_commit_before_receipt", async () => {
            const current = coordinator.inspect().physicalEventCount;
            if (current >= ITEM04_MEMORY_MAX_PHYSICAL_EVENTS) {
              throw createRuntimeHostError("STORAGE_UNAVAILABLE");
            }
            const receipt = await innerStore.append(request);
            if (!receipt.replayed) {
              coordinator.recordEvent({
                streamId: request.streamRef.id,
                streamRevision: request.streamRef.revision,
                count: current + 1,
                lastSequence: receipt.event.sequence,
                tailDigest: receipt.encodedEventDigest,
              });
              coordinator.incrementGeneration();
              notify(request.streamRef);
            }
            return receipt;
          }),
        ),
      );
    },
    read: (request: Parameters<EventJournalStorePort["read"]>[0]) => innerStore.read(request),
    inspect: (request: Parameters<EventJournalStorePort["inspect"]>[0]) => innerStore.inspect(request),
  });

  const wake: EventJournalWakePort = Object.freeze({
    async waitForAdvance(request: Parameters<EventJournalWakePort["waitForAdvance"]>[0]) {
      coordinator.assertOpen();
      return coordinator.runPoint("event.wake.wait", "before_call", async () => {
        const key = streamKey(request.streamRef);
        return new Promise<EventJournalWakeOutcome>((resolve) => {
          const entry = {
            resolve,
            abort: () => {
              resolve(Object.freeze({ kind: "cancelled" as const }));
            },
          };
          let bucket = waiters.get(key);
          if (!bucket) {
            bucket = new Set();
            waiters.set(key, bucket);
          }
          bucket.add(entry);
          coordinator.addWaiter(entry.abort);
          const onAbort = () => {
            bucket.delete(entry);
            resolve(Object.freeze({ kind: "cancelled" as const }));
          };
          if (request.signal.aborted) {
            onAbort();
            return;
          }
          request.signal.addEventListener("abort", onAbort, { once: true });
        });
      });
    },
  });

  const payloadRegistry: CanonicalEventPayloadRegistry = Object.freeze({
    get(request: Parameters<CanonicalEventPayloadRegistry["get"]>[0]) {
      if (typeof request.kind !== "string" || !KIND_PATTERN.test(request.kind) || request.schemaVersion !== 1) {
        return null;
      }
      return Object.freeze({
        kind: request.kind,
        schemaVersion: 1 as const,
        maxEncodedBytes: 16_384,
        validate(value: unknown) {
          const copied = copySafe(value, 0, { value: 0 });
          if (copied === undefined && value !== null && typeof value !== "boolean") {
            return Object.freeze({ ok: false as const, code: "EVENT_INVALID" as const });
          }
          return Object.freeze({ ok: true as const, value: copied as SafeEventValue });
        },
      });
    },
  });

  return Object.freeze({
    journalKernel,
    leaseStore,
    leaseKernel,
    eventStore,
    wake,
    payloadRegistry,
  });
}

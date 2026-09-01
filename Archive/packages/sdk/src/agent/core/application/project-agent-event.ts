import type { AtomicStorePort, StoredEnvelope } from "../../../kernel/store.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type OwnerScope } from "../../../kernel/identity.js";
import {
  projectAgentEventV1,
  type AgentEventV1,
} from "../domain/event.js";
import { validateAgentSubscribeWindowV1 } from "../domain/subscribe-window.js";
import {
  AGENT_RUN_STORE_CODEC,
  type AgentRunStoreEnvelopeV1,
} from "./start-agent.js";
import {
  copyExactRefForAgent,
  decodeAgentRunRecordV1,
  freezeDeep,
  readClosedDataObject,
  snapshotValue,
} from "../domain/run.js";

export type SubscribeProjectedAgentEventsErrorCodeV1 = "EVENT_INPUT_INVALID";

export type SubscribeProjectedAgentEventsResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: AsyncIterable<AgentEventV1>;
    }>
  | Readonly<{
      readonly status: "error";
      readonly code: SubscribeProjectedAgentEventsErrorCodeV1;
    }>;

const INPUT_REQUIRED = Object.freeze([
  "store",
  "owner",
  "subscribe",
  "runRef",
  "limit",
  "bufferSize",
] as const);
const FORBIDDEN = Object.freeze([
  "origin",
  "path",
  "fetch",
  "afterCursor",
  "cursor",
  "sequence",
  "pending",
  "Date",
  "execute",
  "grant",
  "host",
] as const);
const OWNER_REQUIRED = Object.freeze(["appId", "ownerSubjectId"] as const);
const RUN_KIND = "agent-run";
const STREAM_KIND = "event-stream";
const STREAM_REVISION = 1;

class DecodeFailure {
  readonly code: SubscribeProjectedAgentEventsErrorCodeV1 = "EVENT_INPUT_INVALID";
}

function rejected(): SubscribeProjectedAgentEventsResultV1 {
  return Object.freeze({ status: "error" as const, code: "EVENT_INPUT_INVALID" as const });
}

function reject(): never {
  throw new DecodeFailure();
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function decodeOwner(value: unknown): OwnerScope {
  const snapshot = readClosedDataObject(value, OWNER_REQUIRED);
  if (!snapshot) reject();
  const appId = snapshotValue(snapshot, "appId");
  const ownerSubjectId = snapshotValue(snapshot, "ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") reject();
  const owner = Object.freeze({ appId, ownerSubjectId });
  try {
    deriveOwnerNamespaceDigest(owner);
  } catch {
    reject();
  }
  return owner;
}

function decodeStore(value: unknown): AtomicStorePort {
  if (typeof value !== "object" || value === null) reject();
  try {
    const get = Reflect.get(value, "get");
    if (typeof get !== "function") reject();
  } catch (error) {
    if (error instanceof DecodeFailure) throw error;
    reject();
  }
  return value as AtomicStorePort;
}

function decodeSubscribe(value: unknown): (raw: unknown) => unknown {
  if (typeof value !== "object" || value === null) reject();
  try {
    const descriptor = Object.getOwnPropertyDescriptor(value, "subscribe");
    if (
      descriptor === undefined ||
      !isDataDescriptor(descriptor) ||
      descriptor.enumerable !== true ||
      typeof descriptor.value !== "function"
    ) {
      reject();
    }
    return Function.prototype.bind.call(descriptor.value, value) as (raw: unknown) => unknown;
  } catch (error) {
    if (error instanceof DecodeFailure) throw error;
    reject();
  }
}

function decodeInput(value: unknown): Readonly<{
  store: AtomicStorePort;
  owner: OwnerScope;
  subscribe: (raw: unknown) => unknown;
  runRef: ExactRef<"agent-run">;
  limit: unknown;
  bufferSize: unknown;
}> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) reject();
  try {
    if (Object.getPrototypeOf(value) !== Object.prototype) reject();
    const allow = new Set<string>(INPUT_REQUIRED);
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string" || !allow.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
        reject();
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        reject();
      }
    }
  } catch (error) {
    if (error instanceof DecodeFailure) throw error;
    reject();
  }
  const snapshot = readClosedDataObject(value, INPUT_REQUIRED);
  if (!snapshot) reject();
  const runRef = copyExactRefForAgent(snapshotValue(snapshot, "runRef"), "agent-run");
  if (!runRef) reject();
  return Object.freeze({
    store: decodeStore(snapshotValue(snapshot, "store")),
    owner: decodeOwner(snapshotValue(snapshot, "owner")),
    subscribe: decodeSubscribe(snapshotValue(snapshot, "subscribe")),
    runRef,
    limit: snapshotValue(snapshot, "limit"),
    bufferSize: snapshotValue(snapshot, "bufferSize"),
  });
}

async function loadRun(
  store: AtomicStorePort,
  owner: OwnerScope,
  runId: string,
): Promise<StoredEnvelope<AgentRunStoreEnvelopeV1> | null> {
  try {
    return await store.get({
      owner,
      kind: RUN_KIND,
      id: runId,
      codec: AGENT_RUN_STORE_CODEC,
    });
  } catch {
    return null;
  }
}

function mapCanonical(event: unknown, runRef: ExactRef<"agent-run">): unknown {
  if (typeof event !== "object" || event === null) {
    return Object.freeze({ kind: "source-event-unknown" as const, runRef });
  }
  try {
    if (Object.getPrototypeOf(event) !== Object.prototype) {
      return Object.freeze({ kind: "source-event-unknown" as const, runRef });
    }
    const kindDescriptor = Object.getOwnPropertyDescriptor(event, "kind");
    if (
      kindDescriptor === undefined ||
      !isDataDescriptor(kindDescriptor) ||
      kindDescriptor.enumerable !== true ||
      typeof kindDescriptor.value !== "string"
    ) {
      return Object.freeze({ kind: "source-event-unknown" as const, runRef });
    }
    const kind = kindDescriptor.value;
    const payloadDescriptor = Object.getOwnPropertyDescriptor(event, "safePayload");
    if (payloadDescriptor === undefined) {
      return Object.freeze({ kind, runRef });
    }
    if (
      !isDataDescriptor(payloadDescriptor) ||
      payloadDescriptor.enumerable !== true ||
      typeof payloadDescriptor.value !== "object" ||
      payloadDescriptor.value === null ||
      Array.isArray(payloadDescriptor.value)
    ) {
      return Object.freeze({ kind: "source-event-unknown" as const, runRef });
    }
    const facts: {
      kind: string;
      runRef: ExactRef<"agent-run">;
      [key: string]: unknown;
    } = { kind, runRef };
    for (const key of Reflect.ownKeys(payloadDescriptor.value)) {
      if (typeof key !== "string" || key === "kind" || key === "runRef") {
        return Object.freeze({ kind: "source-event-unknown" as const, runRef });
      }
      const nested = Object.getOwnPropertyDescriptor(payloadDescriptor.value, key);
      if (
        nested === undefined ||
        !isDataDescriptor(nested) ||
        nested.enumerable !== true
      ) {
        return Object.freeze({ kind: "source-event-unknown" as const, runRef });
      }
      facts[key] = nested.value;
    }
    return Object.freeze(facts);
  } catch {
    return Object.freeze({ kind: "source-event-unknown" as const, runRef });
  }
}

function projectMapped(event: unknown, runRef: ExactRef<"agent-run">): AgentEventV1 {
  const projected = projectAgentEventV1(mapCanonical(event, runRef));
  if (projected.status === "ok") return projected.value;
  const unknown = projectAgentEventV1(
    Object.freeze({ kind: "source-event-unknown" as const, runRef }),
  );
  if (unknown.status !== "ok") reject();
  return unknown.value;
}

async function subscribeInner(raw: unknown): Promise<SubscribeProjectedAgentEventsResultV1> {
  const input = decodeInput(raw);
  const window = validateAgentSubscribeWindowV1(
    Object.freeze({
      limit: input.limit,
      bufferSize: input.bufferSize,
    }),
  );
  if (window.status !== "ok") return window;
  const row = await loadRun(input.store, input.owner, input.runRef.id);
  if (row === null) reject();
  const decoded = decodeAgentRunRecordV1(row.value.run);
  if (decoded.status !== "ok" || decoded.value.ref.id !== input.runRef.id) reject();
  const streamRef = Object.freeze({
    kind: STREAM_KIND,
    id: decoded.value.sessionRef.id,
    revision: STREAM_REVISION,
  });
  const subscription = input.subscribe(
    Object.freeze({
      streamRef,
      bufferLimit: window.value.bufferSize,
    }),
  );
  if (typeof subscription !== "object" || subscription === null) reject();
  const iterator = Reflect.get(subscription, Symbol.asyncIterator);
  if (typeof iterator !== "function") reject();
  const runRef = input.runRef;
  const source = subscription as AsyncIterable<unknown>;
  const value: AsyncIterable<AgentEventV1> = {
    async *[Symbol.asyncIterator]() {
      for await (const event of source) {
        yield projectMapped(event, runRef);
      }
    },
  };
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze(value),
  });
}

export async function subscribeProjectedAgentEventsV1(
  input: unknown,
): Promise<SubscribeProjectedAgentEventsResultV1> {
  try {
    return freezeDeep(await subscribeInner(input));
  } catch (caught) {
    if (caught instanceof DecodeFailure) return rejected();
    throw caught;
  }
}

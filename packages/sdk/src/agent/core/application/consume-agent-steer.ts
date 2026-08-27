import type { AtomicStorePort, StoredEnvelope } from "../../../kernel/store.js";
import { deriveOwnerNamespaceDigest, type ExactRef, type OwnerScope } from "../../../kernel/identity.js";
import {
  persistAgentSteerV1,
  type PersistAgentSteerErrorCodeV1,
  type PersistAgentSteerResultV1,
} from "./steer-agent.js";
import {
  AGENT_RUN_STORE_CODEC,
  type AgentRunStoreEnvelopeV1,
} from "./start-agent.js";
import {
  copyExactRefForAgent,
  decodeAgentRunRecordV1,
  freezeDeep,
  isDomainId,
  readClosedDataObject,
  snapshotValue,
  type AgentRunRecordV1,
} from "../domain/run.js";

export type ConsumeAgentSteerAtBoundaryResultV1 = PersistAgentSteerResultV1;

const INPUT_REQUIRED = Object.freeze(["store", "owner", "runRef", "idempotencyKey"] as const);
const OWNER_REQUIRED = Object.freeze(["appId", "ownerSubjectId"] as const);
const RUN_KIND = "agent-run";

class DecodeFailure {
  readonly code: PersistAgentSteerErrorCodeV1;
  constructor(code: PersistAgentSteerErrorCodeV1) {
    this.code = code;
  }
}

function rejected(code: PersistAgentSteerErrorCodeV1): PersistAgentSteerResultV1 {
  return Object.freeze({ status: "error" as const, code });
}

function reject(code: PersistAgentSteerErrorCodeV1): never {
  throw new DecodeFailure(code);
}

function decodeOwner(value: unknown): OwnerScope {
  const snapshot = readClosedDataObject(value, OWNER_REQUIRED);
  if (!snapshot) reject("STEER_INPUT_INVALID");
  const appId = snapshotValue(snapshot, "appId");
  const ownerSubjectId = snapshotValue(snapshot, "ownerSubjectId");
  if (typeof appId !== "string" || typeof ownerSubjectId !== "string") reject("STEER_INPUT_INVALID");
  const owner = Object.freeze({ appId, ownerSubjectId });
  try {
    deriveOwnerNamespaceDigest(owner);
  } catch {
    reject("STEER_INPUT_INVALID");
  }
  return owner;
}

function decodeStore(value: unknown): AtomicStorePort {
  if (typeof value !== "object" || value === null) reject("STEER_INPUT_INVALID");
  try {
    const get = Reflect.get(value, "get");
    const commit = Reflect.get(value, "commit");
    if (typeof get !== "function" || typeof commit !== "function") reject("STEER_INPUT_INVALID");
  } catch (error) {
    if (error instanceof DecodeFailure) throw error;
    reject("STEER_INPUT_INVALID");
  }
  return value as AtomicStorePort;
}

function decodeInput(value: unknown): Readonly<{
  store: AtomicStorePort;
  owner: OwnerScope;
  runRef: ExactRef<"agent-run">;
  idempotencyKey: string;
}> {
  const snapshot = readClosedDataObject(value, INPUT_REQUIRED);
  if (!snapshot) reject("STEER_INPUT_INVALID");
  const idempotencyKey = snapshotValue(snapshot, "idempotencyKey");
  const runRef = copyExactRefForAgent(snapshotValue(snapshot, "runRef"), "agent-run");
  if (!isDomainId(idempotencyKey) || !runRef) reject("STEER_INPUT_INVALID");
  return Object.freeze({
    store: decodeStore(snapshotValue(snapshot, "store")),
    owner: decodeOwner(snapshotValue(snapshot, "owner")),
    runRef,
    idempotencyKey,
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

function activeTurn(record: AgentRunRecordV1): AgentRunRecordV1["turns"][number] | undefined {
  if (record.activeTurnId === undefined) return undefined;
  return record.turns.find((turn) => turn.id === record.activeTurnId);
}

async function consumeInner(raw: unknown): Promise<PersistAgentSteerResultV1> {
  const input = decodeInput(raw);
  const row = await loadRun(input.store, input.owner, input.runRef.id);
  if (row === null) reject("TURN_NOT_ACTIVE");
  const decoded = decodeAgentRunRecordV1(row.value.run);
  if (decoded.status !== "ok" || decoded.value.ref.id !== input.runRef.id) {
    reject("STEER_INPUT_INVALID");
  }
  const turn = activeTurn(decoded.value);
  if (turn === undefined) reject("TURN_NOT_ACTIVE");
  return persistAgentSteerV1(Object.freeze({
    store: input.store,
    owner: input.owner,
    runRef: input.runRef,
    command: Object.freeze({ kind: "consume" as const }),
    facts: Object.freeze({
      runState: decoded.value.state,
      turnState: turn.state,
    }),
    idempotencyKey: input.idempotencyKey,
  }));
}

export async function consumeAgentSteerAtBoundaryV1(
  input: unknown,
): Promise<ConsumeAgentSteerAtBoundaryResultV1> {
  try {
    return freezeDeep(await consumeInner(input));
  } catch (caught) {
    if (caught instanceof DecodeFailure) return rejected(caught.code);
    throw caught;
  }
}

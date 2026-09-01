import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type { AtomicStorePort, StoredEnvelope } from "../../../kernel/store.js";
import { copyExactRefForAgent } from "../domain/run.js";
import {
  AGENT_BUDGET_STORE_CODEC,
  type AgentBudgetStoreEnvelopeV1,
  type PersistAgentBudgetValueV1,
} from "./budget-ledger.js";

export type GetAgentBudgetResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistAgentBudgetValueV1 }>
  | Readonly<{
      readonly status: "error";
      readonly code: "BUDGET_INVALID" | "BUDGET_NOT_FOUND";
    }>;

const ROOT_KEYS = Object.freeze(["store", "owner", "runRef"] as const);
const FORBIDDEN = Object.freeze([
  "execute",
  "path",
  "cursor",
  "permissionSnapshot",
  "createdAt",
  "updatedAt",
  "queryFingerprint",
  "ownerFingerprint",
  "current",
  "latest",
  "origin",
  "command",
  "facts",
  "initialLedger",
] as const);
const BUDGET_KIND = "agent-budget";

function invalid(): GetAgentBudgetResultV1 {
  return Object.freeze({ status: "error" as const, code: "BUDGET_INVALID" as const });
}

function notFound(): GetAgentBudgetResultV1 {
  return Object.freeze({ status: "error" as const, code: "BUDGET_NOT_FOUND" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedOwn(
  input: unknown,
  allow: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
        return undefined;
      }
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      values.set(key, descriptor.value);
    }
    return values;
  } catch {
    return undefined;
  }
}

function decodeStore(value: unknown): AtomicStorePort | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    const get = Reflect.get(value, "get");
    if (typeof get !== "function") return undefined;
  } catch {
    return undefined;
  }
  return value as AtomicStorePort;
}

function decodeOwner(value: unknown): OwnerScope | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    const appId = Object.getOwnPropertyDescriptor(value, "appId")?.value;
    const ownerSubjectId = Object.getOwnPropertyDescriptor(value, "ownerSubjectId")?.value;
    if (typeof appId !== "string" || typeof ownerSubjectId !== "string") return undefined;
    const owner = Object.freeze({ appId, ownerSubjectId });
    deriveOwnerNamespaceDigest(owner);
    return owner;
  } catch {
    return undefined;
  }
}

function okValue(
  ledger: AgentBudgetStoreEnvelopeV1["ledger"],
  accounting: AgentBudgetStoreEnvelopeV1["lastCommand"]["accounting"],
  runRef: ExactRef<"agent-run">,
  storeRevision: number,
): GetAgentBudgetResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ ledger, accounting, runRef, storeRevision }),
  });
}

export async function getAgentBudgetV1(input: unknown): Promise<GetAgentBudgetResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("owner"));
  const runRef = copyExactRefForAgent(root.get("runRef"), "agent-run");
  if (!store || !owner || !runRef) return invalid();

  let row: StoredEnvelope<AgentBudgetStoreEnvelopeV1> | null;
  try {
    row = await store.get({
      owner,
      kind: BUDGET_KIND,
      id: runRef.id,
      codec: AGENT_BUDGET_STORE_CODEC,
    });
  } catch {
    return invalid();
  }

  if (row === null) return notFound();
  const envelope = row.value;
  if (envelope.runRef.id !== runRef.id || envelope.runRef.revision !== runRef.revision) {
    return notFound();
  }

  return okValue(envelope.ledger, envelope.lastCommand.accounting, envelope.runRef, row.ref.revision);
}

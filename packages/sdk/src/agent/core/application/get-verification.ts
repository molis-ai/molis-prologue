import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import { deriveOwnerNamespaceDigest } from "../../../kernel/identity.js";
import type { AtomicStorePort, StoredEnvelope } from "../../../kernel/store.js";
import { copyExactRefForAgent } from "../domain/run.js";
import {
  AGENT_VERIFICATION_STORE_CODEC,
  type AgentVerificationStoreEnvelopeV1,
  type PersistAgentVerificationValueV1,
} from "./verification-ledger.js";

export type GetAgentVerificationResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: PersistAgentVerificationValueV1 }>
  | Readonly<{
      readonly status: "error";
      readonly code: "VERIFICATION_INPUT_INVALID" | "VERIFICATION_NOT_FOUND";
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
] as const);
const VERIFY_KIND = "agent-verification";

function invalid(): GetAgentVerificationResultV1 {
  return Object.freeze({ status: "error" as const, code: "VERIFICATION_INPUT_INVALID" as const });
}

function notFound(): GetAgentVerificationResultV1 {
  return Object.freeze({ status: "error" as const, code: "VERIFICATION_NOT_FOUND" as const });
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
  record: AgentVerificationStoreEnvelopeV1["record"],
  runRef: ExactRef<"agent-run">,
  storeRevision: number,
): GetAgentVerificationResultV1 {
  return Object.freeze({
    status: "ok" as const,
    value: Object.freeze({ record, runRef, storeRevision }),
  });
}

export async function getAgentVerificationV1(input: unknown): Promise<GetAgentVerificationResultV1> {
  const root = readClosedOwn(input, ROOT_KEYS);
  if (!root || root.size !== ROOT_KEYS.length) return invalid();
  const store = decodeStore(root.get("store"));
  const owner = decodeOwner(root.get("owner"));
  const runRef = copyExactRefForAgent(root.get("runRef"), "agent-run");
  if (!store || !owner || !runRef) return invalid();

  let row: StoredEnvelope<AgentVerificationStoreEnvelopeV1> | null;
  try {
    row = await store.get({
      owner,
      kind: VERIFY_KIND,
      id: runRef.id,
      codec: AGENT_VERIFICATION_STORE_CODEC,
    });
  } catch {
    return invalid();
  }

  if (row === null) return notFound();
  const envelope = row.value;
  if (envelope.runRef.id !== runRef.id || envelope.runRef.revision !== runRef.revision) {
    return notFound();
  }

  return okValue(envelope.record, envelope.runRef, row.ref.revision);
}

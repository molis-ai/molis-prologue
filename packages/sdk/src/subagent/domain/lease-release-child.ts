import {
  validateWorkerReleaseCommandV1,
  type WorkerReleaseCommandResultV1,
  type WorkerReleaseCommandV1,
} from "./lease-release.js";

export type WorkerReleaseChildV1 = Readonly<{
  readonly leaseRef: WorkerReleaseCommandV1["leaseRef"];
  readonly fence: WorkerReleaseCommandV1["fence"];
  readonly idempotencyKey: WorkerReleaseCommandV1["idempotencyKey"];
  readonly terminalChildRevision: number;
}>;

export type WorkerReleaseChildResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: WorkerReleaseChildV1 }>
  | Extract<WorkerReleaseCommandResultV1, { readonly status: "error" }>;

const ROOT_KEYS = Object.freeze([
  "leaseRef",
  "fence",
  "idempotencyKey",
  "terminalChildRevision",
] as const);
const FORBIDDEN = Object.freeze([
  "leaseMs",
  "state",
  "childRef",
  "workerRef",
  "expiresAt",
  "replayed",
  "fingerprint",
  "persist",
  "callback",
  "execute",
  "grant",
  "path",
] as const);
const REVISION_MAX = 2147483647;

function invalid(): WorkerReleaseChildResultV1 {
  return Object.freeze({ status: "error" as const, code: "SUBAGENT_ASSIGNMENT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isTerminalChildRevision(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0) &&
    value >= 1 &&
    value <= REVISION_MAX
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

export function validateWorkerReleaseChildV1(input: unknown): WorkerReleaseChildResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 4) return invalid();
    for (const key of ROOT_KEYS) {
      if (!root.has(key)) return invalid();
    }
    const released = validateWorkerReleaseCommandV1(
      Object.freeze({
        leaseRef: root.get("leaseRef"),
        fence: root.get("fence"),
        idempotencyKey: root.get("idempotencyKey"),
      }),
    );
    if (released.status === "error") return released;
    const terminalChildRevision = root.get("terminalChildRevision");
    if (!isTerminalChildRevision(terminalChildRevision)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        leaseRef: released.value.leaseRef,
        fence: released.value.fence,
        idempotencyKey: released.value.idempotencyKey,
        terminalChildRevision,
      }),
    });
  } catch {
    return invalid();
  }
}

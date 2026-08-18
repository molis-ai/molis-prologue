export type SessionDirectoryOperationBucketV1 =
  | "active"
  | "terminal"
  | "reconciliationRequired";

export type SessionDirectoryOperationBucketValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly bucket: SessionDirectoryOperationBucketV1;
}>;

export type SessionDirectoryOperationCountsValueV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly active: number;
  readonly terminal: number;
  readonly reconciliationRequired: number;
}>;

export type SessionDirectoryOperationBucketResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryOperationBucketValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "SESSION_INVALID" }>;

export type SessionDirectoryOperationCountsResultV1 =
  | Readonly<{
      readonly status: "ok";
      readonly value: SessionDirectoryOperationCountsValueV1;
    }>
  | Readonly<{ readonly status: "error"; readonly code: "SESSION_INVALID" }>;

const CLASSIFY_KEYS = Object.freeze(["schemaVersion", "state"] as const);
const COMPILE_KEYS = Object.freeze(["schemaVersion", "states"] as const);
const FORBIDDEN = Object.freeze(["title", "cursor", "purge", "Date", "attempt"] as const);
const MAX_SAFE = 9007199254740991;

const BUCKETS = Object.freeze({
  prepared: "active",
  running: "active",
  completed: "terminal",
  failed: "terminal",
  cancelled: "terminal",
  reconciliation_required: "reconciliationRequired",
} as const);

type OperationStateLiteral = keyof typeof BUCKETS;

function invalid(): SessionDirectoryOperationBucketResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SESSION_INVALID" as const,
  });
}

function countsInvalid(): SessionDirectoryOperationCountsResultV1 {
  return Object.freeze({
    status: "error" as const,
    code: "SESSION_INVALID" as const,
  });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosed(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return undefined;
  }
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (
        typeof key !== "string" ||
        !allow.has(key) ||
        (FORBIDDEN as readonly string[]).includes(key)
      ) {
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
    for (const key of required) {
      if (!values.has(key)) return undefined;
    }
    return values;
  } catch {
    return undefined;
  }
}

function isOperationState(value: unknown): value is OperationStateLiteral {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(BUCKETS, value);
}

function bucketOf(state: OperationStateLiteral): SessionDirectoryOperationBucketV1 {
  return BUCKETS[state];
}

function readStates(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) {
    return undefined;
  }
  const states: string[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index);
    if (
      descriptor === undefined ||
      !isDataDescriptor(descriptor) ||
      descriptor.enumerable !== true ||
      typeof descriptor.value !== "string"
    ) {
      return undefined;
    }
    states.push(descriptor.value);
  }
  return states;
}

export function classifySessionDirectoryOperationBucketV1(
  input: unknown,
): SessionDirectoryOperationBucketResultV1 {
  try {
    const root = readClosed(input, CLASSIFY_KEYS);
    if (!root) return invalid();
    if (root.get("schemaVersion") !== 1) return invalid();
    const state = root.get("state");
    if (!isOperationState(state)) return invalid();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        bucket: bucketOf(state),
      }),
    });
  } catch {
    return invalid();
  }
}

export function compileSessionDirectoryOperationCountsV1(
  input: unknown,
): SessionDirectoryOperationCountsResultV1 {
  try {
    const root = readClosed(input, COMPILE_KEYS);
    if (!root) return countsInvalid();
    if (root.get("schemaVersion") !== 1) return countsInvalid();
    const states = readStates(root.get("states"));
    if (!states) return countsInvalid();
    let active = 0;
    let terminal = 0;
    let reconciliationRequired = 0;
    for (const state of states) {
      if (!isOperationState(state)) return countsInvalid();
      const bucket = bucketOf(state);
      if (bucket === "active") {
        if (active === MAX_SAFE) return countsInvalid();
        active += 1;
      } else if (bucket === "terminal") {
        if (terminal === MAX_SAFE) return countsInvalid();
        terminal += 1;
      } else {
        if (reconciliationRequired === MAX_SAFE) return countsInvalid();
        reconciliationRequired += 1;
      }
    }
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        schemaVersion: 1 as const,
        active,
        terminal,
        reconciliationRequired,
      }),
    });
  } catch {
    return countsInvalid();
  }
}

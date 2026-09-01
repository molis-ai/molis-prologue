export type AskUserBuiltinErrorCode =
  | "TOOL_INPUT_INVALID"
  | "TOOL_DISPATCH_UNAVAILABLE";

export type AskUserBuiltinError = Readonly<{
  readonly name: "ToolBuiltinError";
  readonly code: AskUserBuiltinErrorCode;
  readonly category: "validation" | "unavailable";
  readonly retryable: false;
  readonly recovery: "none";
}>;

export interface AskUserBuiltin {
  readonly builtinId: "ask-user";
  readonly effectClass: "user_visible_effect";
  invoke(input: unknown): Promise<unknown>;
}

const PENDING_METHOD = "persistOpenPending";
const INVOKE_REQUIRED = Object.freeze([
  "store",
  "runtimeOwner",
  "record",
  "idempotencyKey",
] as const);
const INVOKE_OPTIONAL = Object.freeze(["kind"] as const);
const BLOCKED_KINDS = Object.freeze([
  "write-file",
  "edit-file",
  "run-command",
  "script",
  "web-fetch",
] as const);
const ORDINARY_PENDING = Object.freeze(["text", "single_choice", "confirmation"] as const);

type ClosedObject = Readonly<{
  keys: readonly string[];
  values: ReadonlyMap<string, unknown>;
}>;

type PersistOpenPending = (input: unknown) => Promise<unknown>;

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function readClosedObject(value: unknown): ClosedObject | undefined {
  try {
    if (typeof value !== "object" || value === null) return undefined;
    if (Object.getPrototypeOf(value) !== Object.prototype) return undefined;
    const keys: string[] = [];
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== "string") return undefined;
      const descriptor = Reflect.getOwnPropertyDescriptor(value, key);
      if (
        descriptor === undefined ||
        !isDataDescriptor(descriptor) ||
        descriptor.enumerable !== true
      ) {
        return undefined;
      }
      keys.push(key);
      values.set(key, descriptor.value);
    }
    return Object.freeze({ keys: Object.freeze(keys), values });
  } catch {
    return undefined;
  }
}

function extraKey(keys: readonly string[], allow: ReadonlySet<string>): string | undefined {
  for (const key of keys) {
    if (!allow.has(key)) return key;
  }
  return undefined;
}

function isBlockedKind(value: unknown): boolean {
  return typeof value === "string" && (BLOCKED_KINDS as readonly string[]).includes(value);
}

function isOrdinaryPendingKind(value: unknown): boolean {
  return typeof value === "string" && (ORDINARY_PENDING as readonly string[]).includes(value);
}

export function createAskUserBuiltinError(
  code: AskUserBuiltinErrorCode = "TOOL_INPUT_INVALID",
): AskUserBuiltinError {
  return Object.freeze({
    name: "ToolBuiltinError",
    code,
    category: code === "TOOL_DISPATCH_UNAVAILABLE" ? "unavailable" as const : "validation" as const,
    retryable: false,
    recovery: "none",
  });
}

function freezeDeep<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (Object.isFrozen(value)) return value;
  if (Array.isArray(value)) {
    for (const item of value) freezeDeep(item);
    return Object.freeze(value);
  }
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor) freezeDeep(descriptor.value);
  }
  return Object.freeze(value);
}

export function readAskUserPendingPort(input: unknown): PersistOpenPending | undefined {
  const object = readClosedObject(input);
  if (!object || object.keys.length !== 1 || !object.values.has("pending")) return undefined;
  const pending = object.values.get("pending");
  if (typeof pending !== "object" || pending === null) return undefined;
  const descriptor = Reflect.getOwnPropertyDescriptor(pending, PENDING_METHOD);
  const method =
    descriptor && isDataDescriptor(descriptor)
      ? descriptor.value
      : (pending as Record<string, unknown>)[PENDING_METHOD];
  if (typeof method !== "function") return undefined;
  return (payload: unknown) => Promise.resolve(method.call(pending, payload));
}

function recordKind(record: unknown): unknown {
  const object = readClosedObject(record);
  return object?.values.get("kind");
}

function parseInvoke(input: unknown): Readonly<{
  blocked: boolean;
  payload?: Readonly<{
    store: unknown;
    runtimeOwner: unknown;
    record: unknown;
    idempotencyKey: unknown;
  }>;
}> | undefined {
  const object = readClosedObject(input);
  if (!object) return undefined;
  const allow = new Set<string>([...INVOKE_REQUIRED, ...INVOKE_OPTIONAL]);
  if (extraKey(object.keys, allow) !== undefined) return undefined;
  const kind = object.values.get("kind");
  if (object.values.has("kind") && isBlockedKind(kind)) {
    return Object.freeze({ blocked: true });
  }
  if (object.values.has("kind") && kind !== "ask-user") return undefined;
  for (const key of INVOKE_REQUIRED) {
    if (!object.values.has(key)) return undefined;
  }
  const record = object.values.get("record");
  const pendingKind = recordKind(record);
  if (pendingKind === "effect_approval" || isBlockedKind(pendingKind)) {
    return Object.freeze({ blocked: true });
  }
  if (pendingKind !== undefined && !isOrdinaryPendingKind(pendingKind)) return undefined;
  return Object.freeze({
    blocked: false,
    payload: Object.freeze({
      store: object.values.get("store"),
      runtimeOwner: object.values.get("runtimeOwner"),
      record,
      idempotencyKey: object.values.get("idempotencyKey"),
    }),
  });
}

export function createAskUserBuiltin(input: unknown): AskUserBuiltin {
  const persistOpenPending = readAskUserPendingPort(input);
  if (!persistOpenPending) throw createAskUserBuiltinError();
  return Object.freeze({
    builtinId: "ask-user" as const,
    effectClass: "user_visible_effect" as const,
    async invoke(raw: unknown): Promise<unknown> {
      const parsed = parseInvoke(raw);
      if (!parsed) throw createAskUserBuiltinError();
      if (parsed.blocked || parsed.payload === undefined) {
        throw createAskUserBuiltinError("TOOL_DISPATCH_UNAVAILABLE");
      }
      return freezeDeep(await persistOpenPending(Object.freeze({
        store: parsed.payload.store,
        runtimeOwner: parsed.payload.runtimeOwner,
        record: parsed.payload.record,
        idempotencyKey: parsed.payload.idempotencyKey,
      })));
    },
  });
}

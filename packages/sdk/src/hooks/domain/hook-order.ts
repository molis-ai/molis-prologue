export type HookOrderItemV1 = Readonly<{
  readonly priority: number;
  readonly registrationSequence: number;
  readonly id: string;
}>;

export type HookOrderValueV1 = Readonly<{
  readonly hooks: readonly HookOrderItemV1[];
}>;

export type HookOrderResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: HookOrderValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: "HOOK_ORDER_INPUT_INVALID" }>;

const ROOT_KEYS = Object.freeze(["hooks"] as const);
const HOOK_KEYS = Object.freeze(["priority", "registrationSequence", "id"] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "deliveryKey",
  "definitionFingerprint",
  "owner",
  "callback",
  "execute",
  "grant",
  "latest",
] as const);
const MAX_ID_UTF8 = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): HookOrderResultV1 {
  return Object.freeze({ status: "error" as const, code: "HOOK_ORDER_INPUT_INVALID" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isSafeInt(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    !Object.is(value, -0)
  );
}

function isId(value: unknown): value is string {
  if (typeof value !== "string" || value.includes("\0")) return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= MAX_ID_UTF8;
}

function readClosed(
  input: unknown,
  required: readonly string[],
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allow = new Set<string>(required);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allow.has(key) || (FORBIDDEN as readonly string[]).includes(key)) {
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

function decodeHook(input: unknown): HookOrderItemV1 | undefined {
  const values = readClosed(input, HOOK_KEYS);
  if (!values) return undefined;
  const priority = values.get("priority");
  const registrationSequence = values.get("registrationSequence");
  const id = values.get("id");
  if (!isSafeInt(priority) || !isSafeInt(registrationSequence) || !isId(id)) return undefined;
  return Object.freeze({ priority, registrationSequence, id });
}

function tripleKey(hook: HookOrderItemV1): string {
  return `${hook.priority}\u0000${hook.registrationSequence}\u0000${hook.id}`;
}

function compareHooks(left: HookOrderItemV1, right: HookOrderItemV1): number {
  if (left.priority !== right.priority) return left.priority - right.priority;
  if (left.registrationSequence !== right.registrationSequence) {
    return left.registrationSequence - right.registrationSequence;
  }
  if (left.id < right.id) return -1;
  if (left.id > right.id) return 1;
  return 0;
}

export function orderHooksV1(input: unknown): HookOrderResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const raw = root.get("hooks");
    if (!Array.isArray(raw)) return invalid();
    const hooks: HookOrderItemV1[] = [];
    const seen = new Set<string>();
    for (let index = 0; index < raw.length; index += 1) {
      const hook = decodeHook(raw[index]);
      if (!hook) return invalid();
      const key = tripleKey(hook);
      if (seen.has(key)) return invalid();
      seen.add(key);
      hooks.push(hook);
    }
    const ordered = hooks.slice().sort(compareHooks);
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        hooks: Object.freeze(ordered),
      }),
    });
  } catch {
    return invalid();
  }
}

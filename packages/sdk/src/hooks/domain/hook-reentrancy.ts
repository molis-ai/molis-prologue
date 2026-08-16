export type HookReentrancyFrameV1 = Readonly<{
  readonly hookRef: string;
  readonly eventRef: string;
}>;

export type HookReentrancyValueV1 = Readonly<{
  readonly stack: readonly HookReentrancyFrameV1[];
}>;

export type HookReentrancyErrorCodeV1 = "HOOK_OUTPUT_INVALID" | "HOOK_REENTRANCY_LIMIT";

export type HookReentrancyResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: HookReentrancyValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: HookReentrancyErrorCodeV1 }>;

export const MAX_HOOK_REENTRANCY_DEPTH = 8;

const ROOT_KEYS = Object.freeze(["stack", "next"] as const);
const FRAME_KEYS = Object.freeze(["hookRef", "eventRef"] as const);
const FORBIDDEN = Object.freeze(["fingerprint", "callback", "execute", "grant", "deliveryKey"] as const);
const MAX_REF_UTF8 = 256;
const TEXT_ENCODER = new TextEncoder();

function invalid(): HookReentrancyResultV1 {
  return Object.freeze({ status: "error" as const, code: "HOOK_OUTPUT_INVALID" as const });
}

function limited(): HookReentrancyResultV1 {
  return Object.freeze({ status: "error" as const, code: "HOOK_REENTRANCY_LIMIT" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function isRef(value: unknown): value is string {
  if (typeof value !== "string" || value.includes("\0")) return false;
  const bytes = TEXT_ENCODER.encode(value).byteLength;
  return bytes >= 1 && bytes <= MAX_REF_UTF8;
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

function decodeFrame(input: unknown): HookReentrancyFrameV1 | undefined {
  const values = readClosed(input, FRAME_KEYS);
  if (!values) return undefined;
  const hookRef = values.get("hookRef");
  const eventRef = values.get("eventRef");
  if (!isRef(hookRef) || !isRef(eventRef)) return undefined;
  return Object.freeze({ hookRef, eventRef });
}

function frameKey(frame: HookReentrancyFrameV1): string {
  return `${frame.hookRef}\u0000${frame.eventRef}`;
}

export function checkHookReentrancyV1(input: unknown): HookReentrancyResultV1 {
  try {
    const root = readClosed(input, ROOT_KEYS);
    if (!root) return invalid();
    const rawStack = root.get("stack");
    if (!Array.isArray(rawStack) || rawStack.length > MAX_HOOK_REENTRANCY_DEPTH) return invalid();
    const stack: HookReentrancyFrameV1[] = [];
    const seen = new Set<string>();
    for (let index = 0; index < rawStack.length; index += 1) {
      const frame = decodeFrame(rawStack[index]);
      if (!frame) return invalid();
      const key = frameKey(frame);
      if (seen.has(key)) return invalid();
      seen.add(key);
      stack.push(frame);
    }
    const next = decodeFrame(root.get("next"));
    if (!next) return invalid();
    if (stack.length === MAX_HOOK_REENTRANCY_DEPTH || seen.has(frameKey(next))) return limited();
    return Object.freeze({
      status: "ok" as const,
      value: Object.freeze({
        stack: Object.freeze([...stack, next]),
      }),
    });
  } catch {
    return invalid();
  }
}

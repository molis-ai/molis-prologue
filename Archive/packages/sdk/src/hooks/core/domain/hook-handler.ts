import type { ExactRef } from "../../../kernel/identity.js";

export type HookHandlerV1 =
  | Readonly<{
      readonly kind: "callback";
      readonly callbackId: string;
    }>
  | Readonly<{
      readonly kind: "command";
      readonly commandTemplateRef: ExactRef<"command-template">;
    }>;

export type HookHandlerValueV1 = Readonly<{
  readonly handler: HookHandlerV1;
}>;

export type HookHandlerErrorCodeV1 = "HOOK_OUTPUT_INVALID" | "HOOK_HANDLER_UNAVAILABLE";

export type HookHandlerResultV1 =
  | Readonly<{ readonly status: "ok"; readonly value: HookHandlerValueV1 }>
  | Readonly<{ readonly status: "error"; readonly code: HookHandlerErrorCodeV1 }>;

const ROOT_KEYS = Object.freeze(["handler"] as const);
const CALLBACK_KEYS = Object.freeze(["kind", "callbackId"] as const);
const COMMAND_KEYS = Object.freeze(["kind", "commandTemplateRef"] as const);
const REF_KEYS = Object.freeze(["kind", "id", "revision"] as const);
const FORBIDDEN = Object.freeze([
  "fingerprint",
  "execute",
  "grant",
  "path",
  "events",
  "filter",
  "timeoutMs",
  "retrySafety",
  "deliveryKey",
  "callback",
] as const);
const P1_KINDS = Object.freeze(["http", "prompt"] as const);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$/;
const REVISION_MAX = 2147483647;
const TEXT_ENCODER = new TextEncoder();

function invalid(): HookHandlerResultV1 {
  return Object.freeze({ status: "error" as const, code: "HOOK_OUTPUT_INVALID" as const });
}

function unavailable(): HookHandlerResultV1 {
  return Object.freeze({ status: "error" as const, code: "HOOK_HANDLER_UNAVAILABLE" as const });
}

function isDataDescriptor(descriptor: PropertyDescriptor): boolean {
  return (
    Object.prototype.hasOwnProperty.call(descriptor, "value") &&
    typeof descriptor.get !== "function" &&
    typeof descriptor.set !== "function"
  );
}

function hasUnpairedSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      index += 1;
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) return true;
  }
  return false;
}

function utf8Length(value: string): number {
  return TEXT_ENCODER.encode(value).byteLength;
}

function isCallbackId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !hasUnpairedSurrogate(value) &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= 256
  );
}

function isExactId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    utf8Length(value) >= 1 &&
    utf8Length(value) <= 256 &&
    ID_PATTERN.test(value)
  );
}

function isExactRevision(value: unknown): value is number {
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
  forbidden: readonly string[] = FORBIDDEN,
): ReadonlyMap<string, unknown> | undefined {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return undefined;
    const allowSet = new Set<string>(allow);
    const values = new Map<string, unknown>();
    for (const key of Reflect.ownKeys(input)) {
      if (typeof key !== "string" || !allowSet.has(key) || forbidden.includes(key)) {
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

function readExactRef(input: unknown): ExactRef<"command-template"> | undefined {
  const closed = readClosedOwn(input, REF_KEYS, Object.freeze([]));
  if (!closed || closed.size !== 3) return undefined;
  const kind = closed.get("kind");
  const id = closed.get("id");
  const revision = closed.get("revision");
  if (kind !== "command-template" || !isExactId(id) || !isExactRevision(revision)) {
    return undefined;
  }
  return Object.freeze({ kind: "command-template" as const, id, revision });
}

export function validateHookHandlerV1(input: unknown): HookHandlerResultV1 {
  try {
    const root = readClosedOwn(input, ROOT_KEYS);
    if (!root || root.size !== 1) return invalid();
    const handlerValue = root.get("handler");
    if (typeof handlerValue !== "object" || handlerValue === null || Array.isArray(handlerValue)) {
      return invalid();
    }
    let kind: unknown;
    try {
      kind = Object.getOwnPropertyDescriptor(handlerValue, "kind")?.value;
    } catch {
      return invalid();
    }
    if (typeof kind === "string" && (P1_KINDS as readonly string[]).includes(kind)) {
      return unavailable();
    }
    if (kind === "callback") {
      const closed = readClosedOwn(handlerValue, CALLBACK_KEYS, Object.freeze([]));
      if (!closed || closed.size !== 2) return invalid();
      const callbackId = closed.get("callbackId");
      if (!isCallbackId(callbackId)) return invalid();
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({
          handler: Object.freeze({ kind: "callback" as const, callbackId }),
        }),
      });
    }
    if (kind === "command") {
      const closed = readClosedOwn(handlerValue, COMMAND_KEYS, Object.freeze([]));
      if (!closed || closed.size !== 2) return invalid();
      const commandTemplateRef = readExactRef(closed.get("commandTemplateRef"));
      if (!commandTemplateRef) return invalid();
      return Object.freeze({
        status: "ok" as const,
        value: Object.freeze({
          handler: Object.freeze({ kind: "command" as const, commandTemplateRef }),
        }),
      });
    }
    return invalid();
  } catch {
    return invalid();
  }
}

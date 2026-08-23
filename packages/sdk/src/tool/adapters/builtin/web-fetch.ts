export type WebFetchBuiltinErrorCode =
  | "TOOL_INPUT_INVALID"
  | "TOOL_DISPATCH_UNAVAILABLE"
  | "WEB_TARGET_DENIED";

export type WebFetchBuiltinError = Readonly<{
  readonly name: "ToolBuiltinError";
  readonly code: WebFetchBuiltinErrorCode;
  readonly category: "validation" | "unavailable" | "policy";
  readonly retryable: false;
  readonly recovery: "none";
}>;

export interface WebFetchBuiltin {
  readonly builtinId: "web-fetch";
  readonly effectClass: "safe_read";
  invoke(input: unknown): Promise<unknown>;
}

const WEB_METHOD = "fetch";
const INVOKE_REQUIRED = Object.freeze(["url"] as const);
const INVOKE_OPTIONAL = Object.freeze(["kind"] as const);
const BLOCKED_KINDS = Object.freeze([
  "write-file",
  "edit-file",
  "run-command",
  "script",
  "ask-user",
] as const);
const HTTPS_PREFIX = "https://";
const RETROW_CODES = Object.freeze([
  "WEB_TARGET_DENIED",
  "WEB_RESPONSE_INVALID",
  "TOOL_POLICY_DENIED",
] as const);

type ClosedObject = Readonly<{
  keys: readonly string[];
  values: ReadonlyMap<string, unknown>;
}>;

type WebFetchFn = (input: unknown) => Promise<unknown>;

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

export function createWebFetchBuiltinError(
  code: WebFetchBuiltinErrorCode = "TOOL_INPUT_INVALID",
): WebFetchBuiltinError {
  const category =
    code === "TOOL_DISPATCH_UNAVAILABLE"
      ? ("unavailable" as const)
      : code === "WEB_TARGET_DENIED"
        ? ("policy" as const)
        : ("validation" as const);
  return Object.freeze({
    name: "ToolBuiltinError",
    code,
    category,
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

function readWebFetch(input: unknown): WebFetchFn | undefined {
  const object = readClosedObject(input);
  if (!object || object.keys.length !== 1 || !object.values.has("web")) return undefined;
  const web = object.values.get("web");
  if (typeof web !== "object" || web === null) return undefined;
  const descriptor = Reflect.getOwnPropertyDescriptor(web, WEB_METHOD);
  const method =
    descriptor && isDataDescriptor(descriptor)
      ? descriptor.value
      : (web as Record<string, unknown>)[WEB_METHOD];
  if (typeof method !== "function") return undefined;
  return (raw: unknown) => Promise.resolve(method(raw));
}

function hasUserinfo(url: string): boolean {
  const rest = url.slice(HTTPS_PREFIX.length);
  const slash = rest.indexOf("/");
  const authority = slash === -1 ? rest : rest.slice(0, slash);
  return authority.includes("@");
}

function parseInvoke(
  input: unknown,
):
  | Readonly<{ blocked: true }>
  | Readonly<{ blocked: false; denied: true }>
  | Readonly<{ blocked: false; denied: false; url: string }>
  | undefined {
  const object = readClosedObject(input);
  if (!object) return undefined;
  const allow = new Set<string>([...INVOKE_REQUIRED, ...INVOKE_OPTIONAL]);
  if (extraKey(object.keys, allow) !== undefined) return undefined;
  const kind = object.values.get("kind");
  if (object.values.has("kind") && isBlockedKind(kind)) {
    return Object.freeze({ blocked: true as const });
  }
  if (object.values.has("kind") && kind !== "web-fetch") return undefined;
  if (!object.values.has("url")) return undefined;
  const url = object.values.get("url");
  if (typeof url !== "string") return undefined;
  if (!url.startsWith(HTTPS_PREFIX) || hasUserinfo(url)) {
    return Object.freeze({ blocked: false as const, denied: true as const });
  }
  return Object.freeze({ blocked: false as const, denied: false as const, url });
}

function rethrowCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  try {
    const code = Reflect.get(error, "code");
    if (typeof code === "string" && (RETROW_CODES as readonly string[]).includes(code)) {
      return code;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function createWebFetchBuiltin(input: unknown): WebFetchBuiltin {
  const fetch = readWebFetch(input);
  if (!fetch) throw createWebFetchBuiltinError();
  return Object.freeze({
    builtinId: "web-fetch" as const,
    effectClass: "safe_read" as const,
    async invoke(raw: unknown): Promise<unknown> {
      const parsed = parseInvoke(raw);
      if (!parsed) throw createWebFetchBuiltinError();
      if (parsed.blocked) throw createWebFetchBuiltinError("TOOL_DISPATCH_UNAVAILABLE");
      if (parsed.denied) throw createWebFetchBuiltinError("WEB_TARGET_DENIED");
      try {
        const result = await fetch(Object.freeze({ url: parsed.url }));
        return freezeDeep(result);
      } catch (error) {
        if (rethrowCode(error) !== undefined) throw error;
        throw createWebFetchBuiltinError();
      }
    },
  });
}

import type { HostCapabilityRequest } from "../host/contract.js";
import { sha256Digest } from "../kernel/sha256.js";
import { mergeHostRequirements } from "./capability-requirements.js";

export type CapabilityPresetId =
  | "model_only"
  | "finite_ai_workflow"
  | "local_agent";

export type RuntimeModuleId =
  | "model"
  | "session"
  | "function"
  | "app-data"
  | "tool"
  | "skill"
  | "agent"
  | "character"
  | "memory"
  | "artifact"
  | "mcp"
  | "plugin"
  | "hooks"
  | "permissions"
  | "ui-control";

export interface RuntimePresetRequest {
  readonly preset: CapabilityPresetId;
  readonly enable?: readonly RuntimeModuleId[];
  readonly disable?: readonly RuntimeModuleId[];
}

export type RuntimeModuleDescriptor =
  | Readonly<{
      schemaVersion: 1;
      module: RuntimeModuleId;
      availability: "implemented";
      implementationFingerprint: string;
      unavailableReasonCode?: never;
      dependencies: readonly RuntimeModuleId[];
      requiredHostCapabilities: readonly HostCapabilityRequest[];
      optionalHostCapabilities: readonly HostCapabilityRequest[];
    }>
  | Readonly<{
      schemaVersion: 1;
      module: RuntimeModuleId;
      availability: "unavailable";
      implementationFingerprint?: never;
      unavailableReasonCode: string;
      dependencies: readonly RuntimeModuleId[];
      requiredHostCapabilities: readonly HostCapabilityRequest[];
      optionalHostCapabilities: readonly HostCapabilityRequest[];
    }>;

export interface RuntimeModuleRegistrySnapshot {
  readonly schemaVersion: 1;
  readonly descriptors: readonly RuntimeModuleDescriptor[];
  readonly snapshotDigest: `sha256:${string}`;
}

export interface RuntimeCompositionPlan {
  readonly schemaVersion: 1;
  readonly preset: CapabilityPresetId;
  readonly moduleRegistryDigest: `sha256:${string}`;
  readonly requestedModules: readonly RuntimeModuleId[];
  readonly disabledModules: readonly RuntimeModuleId[];
  readonly requiredHostCapabilities: readonly HostCapabilityRequest[];
  readonly optionalHostCapabilities: readonly HostCapabilityRequest[];
  readonly planDigest: `sha256:${string}`;
}

export type CapabilityCompositionErrorCode =
  | "CAPABILITY_PRESET_UNKNOWN"
  | "CAPABILITY_MODULE_UNKNOWN"
  | "CAPABILITY_OVERRIDE_CONFLICT"
  | "CAPABILITY_REGISTRY_INVALID"
  | "CAPABILITY_PLAN_INVALID"
  | "CAPABILITY_TRUTH_INVALID";

export type CapabilityCompositionCauseRef =
  | "request"
  | "module-registry"
  | "composition-plan"
  | "host-manifest"
  | "truth";

export class CapabilityCompositionError extends Error {
  declare readonly code: CapabilityCompositionErrorCode;
  declare readonly retryable: false;
  declare readonly causeRef: CapabilityCompositionCauseRef;

  constructor(
    code: CapabilityCompositionErrorCode,
    causeRef: CapabilityCompositionCauseRef,
  ) {
    super(code);
    Object.defineProperties(this, {
      name: {
        configurable: false,
        enumerable: false,
        value: "CapabilityCompositionError",
        writable: false,
      },
      stack: {
        configurable: false,
        enumerable: false,
        value: undefined,
        writable: false,
      },
      code: {
        configurable: false,
        enumerable: true,
        value: code,
        writable: false,
      },
      retryable: {
        configurable: false,
        enumerable: true,
        value: false,
        writable: false,
      },
      causeRef: {
        configurable: false,
        enumerable: true,
        value: causeRef,
        writable: false,
      },
    });
    Object.freeze(this);
  }
}

const MODULE_ORDER = Object.freeze([
  "agent",
  "app-data",
  "artifact",
  "character",
  "function",
  "hooks",
  "mcp",
  "memory",
  "model",
  "permissions",
  "plugin",
  "session",
  "skill",
  "tool",
  "ui-control",
] as const satisfies readonly RuntimeModuleId[]);

const PRESET_BASELINES = Object.freeze({
  finite_ai_workflow: Object.freeze(["app-data", "function", "model", "session"] as const),
  local_agent: Object.freeze(["agent", "model", "permissions", "session", "tool"] as const),
  model_only: Object.freeze(["model", "session"] as const),
}) satisfies Readonly<Record<CapabilityPresetId, readonly RuntimeModuleId[]>>;

const RESOLVER_INPUT_KEYS = ["request", "moduleRegistry"] as const;
const REQUEST_KEY_VARIANTS = [
  ["preset"],
  ["preset", "enable"],
  ["preset", "disable"],
  ["preset", "enable", "disable"],
] as const;
const REGISTRY_KEYS = ["schemaVersion", "descriptors", "snapshotDigest"] as const;
const IMPLEMENTED_DESCRIPTOR_KEYS = [
  "schemaVersion",
  "module",
  "availability",
  "implementationFingerprint",
  "dependencies",
  "requiredHostCapabilities",
  "optionalHostCapabilities",
] as const;
const UNAVAILABLE_DESCRIPTOR_KEYS = [
  "schemaVersion",
  "module",
  "availability",
  "unavailableReasonCode",
  "dependencies",
  "requiredHostCapabilities",
  "optionalHostCapabilities",
] as const;
const HOST_REQUEST_KEYS = ["id", "minMajor", "minMinor", "required"] as const;

const SAFE_ASCII_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$/;
const STABLE_REASON_PATTERN = /^[A-Z][A-Z0-9_]{0,127}$/;
const CAPABILITY_ID_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*(?:@[1-9][0-9]*)?$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const REGISTRY_DIGEST_PREFIX = "prologue-runtime-module-registry-v1\0";
const PLAN_DIGEST_PREFIX = "prologue-runtime-composition-plan-v1\0";

type ParsedRequest = Readonly<{
  preset: CapabilityPresetId;
  enable: readonly RuntimeModuleId[];
  disable: readonly RuntimeModuleId[];
}>;

type ClosedDataValues = Readonly<{
  variant: number;
  values: readonly unknown[];
}>;

function reject(
  code: CapabilityCompositionErrorCode,
  causeRef: CapabilityCompositionCauseRef,
): never {
  throw new CapabilityCompositionError(code, causeRef);
}

function compareCodeUnits(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

function readOneOfExactDataValues(
  input: unknown,
  keyVariants: readonly (readonly string[])[],
): ClosedDataValues | undefined {
  if (typeof input !== "object" || input === null) {
    return undefined;
  }

  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) {
      return undefined;
    }
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.some((key) => typeof key !== "string")) {
      return undefined;
    }
    const stringKeys = ownKeys as string[];
    const variant = keyVariants.findIndex((keys) => (
      keys.length === stringKeys.length &&
      stringKeys.every((key) => keys.includes(key))
    ));
    if (variant < 0) {
      return undefined;
    }
    const expectedKeys = keyVariants[variant];
    if (!expectedKeys) {
      return undefined;
    }
    const values: unknown[] = [];
    for (const key of expectedKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return Object.freeze({ variant, values: Object.freeze(values) });
  } catch {
    return undefined;
  }
}

function readExactDataValues(
  input: unknown,
  expectedKeys: readonly string[],
): readonly unknown[] | undefined {
  return readOneOfExactDataValues(input, [expectedKeys])?.values;
}

function readArrayDataValues(input: unknown): readonly unknown[] | undefined {
  try {
    if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) {
      return undefined;
    }
    const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
    if (
      !lengthDescriptor ||
      !("value" in lengthDescriptor) ||
      lengthDescriptor.enumerable !== false ||
      !Number.isSafeInteger(lengthDescriptor.value) ||
      lengthDescriptor.value < 0
    ) {
      return undefined;
    }
    const length = lengthDescriptor.value as number;
    const ownKeys = Reflect.ownKeys(input);
    if (ownKeys.length !== length + 1) {
      return undefined;
    }
    for (const ownKey of ownKeys) {
      if (typeof ownKey !== "string") {
        return undefined;
      }
      if (ownKey === "length") {
        continue;
      }
      const index = Number(ownKey);
      if (!Number.isInteger(index) || index < 0 || index >= length || String(index) !== ownKey) {
        return undefined;
      }
    }
    const values: unknown[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        return undefined;
      }
      values.push(descriptor.value);
    }
    return Object.freeze(values);
  } catch {
    return undefined;
  }
}

function isPresetId(value: unknown): value is CapabilityPresetId {
  return value === "model_only" ||
    value === "finite_ai_workflow" ||
    value === "local_agent";
}

function isModuleId(value: unknown): value is RuntimeModuleId {
  return typeof value === "string" && (MODULE_ORDER as readonly string[]).includes(value);
}

function isVersionNumber(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 65_535;
}

function isDigest(value: unknown): value is `sha256:${string}` {
  return typeof value === "string" && DIGEST_PATTERN.test(value);
}

function isImplementationFingerprint(value: unknown): value is string {
  return typeof value === "string" &&
    new TextEncoder().encode(value).byteLength >= 1 &&
    new TextEncoder().encode(value).byteLength <= 256 &&
    SAFE_ASCII_PATTERN.test(value);
}

function isUnavailableReason(value: unknown): value is string {
  return typeof value === "string" &&
    new TextEncoder().encode(value).byteLength >= 1 &&
    new TextEncoder().encode(value).byteLength <= 128 &&
    STABLE_REASON_PATTERN.test(value);
}

function isCapabilityId(value: unknown): value is string {
  return typeof value === "string" &&
    new TextEncoder().encode(value).byteLength >= 1 &&
    new TextEncoder().encode(value).byteLength <= 128 &&
    CAPABILITY_ID_PATTERN.test(value);
}

function parseModuleArray(input: unknown): readonly RuntimeModuleId[] | undefined {
  const values = readArrayDataValues(input);
  if (!values) {
    return undefined;
  }
  const modules: RuntimeModuleId[] = [];
  const seen = new Set<RuntimeModuleId>();
  for (const value of values) {
    if (!isModuleId(value) || seen.has(value)) {
      return undefined;
    }
    seen.add(value);
    modules.push(value);
  }
  modules.sort((left, right) => compareCodeUnits(left, right));
  return Object.freeze(modules);
}

function parseOverrideArray(
  input: unknown,
): Readonly<{ modules: readonly RuntimeModuleId[]; duplicate: boolean }> | undefined {
  const values = readArrayDataValues(input);
  if (!values) {
    return undefined;
  }
  const modules: RuntimeModuleId[] = [];
  const seen = new Set<RuntimeModuleId>();
  let duplicate = false;
  for (const value of values) {
    if (!isModuleId(value)) {
      return undefined;
    }
    if (seen.has(value)) {
      duplicate = true;
    } else {
      seen.add(value);
      modules.push(value);
    }
  }
  modules.sort((left, right) => compareCodeUnits(left, right));
  return Object.freeze({ modules: Object.freeze(modules), duplicate });
}

function parseRequest(input: unknown): ParsedRequest {
  const parsed = readOneOfExactDataValues(input, REQUEST_KEY_VARIANTS);
  if (!parsed || !isPresetId(parsed.values[0])) {
    return reject("CAPABILITY_PRESET_UNKNOWN", "request");
  }
  const expectedKeys: readonly string[] | undefined = REQUEST_KEY_VARIANTS[parsed.variant];
  if (!expectedKeys) {
    return reject("CAPABILITY_PRESET_UNKNOWN", "request");
  }
  const enableIndex = expectedKeys.indexOf("enable");
  const disableIndex = expectedKeys.indexOf("disable");
  const enable = enableIndex < 0
    ? Object.freeze({ modules: Object.freeze([] as RuntimeModuleId[]), duplicate: false })
    : parseOverrideArray(parsed.values[enableIndex]);
  const disable = disableIndex < 0
    ? Object.freeze({ modules: Object.freeze([] as RuntimeModuleId[]), duplicate: false })
    : parseOverrideArray(parsed.values[disableIndex]);
  if (!enable || !disable) {
    return reject("CAPABILITY_MODULE_UNKNOWN", "request");
  }
  if (
    enable.duplicate ||
    disable.duplicate
  ) {
    return reject("CAPABILITY_OVERRIDE_CONFLICT", "request");
  }
  const enabledModules = enable.modules;
  const disabledModules = disable.modules;
  const disabledSet = new Set(disabledModules);
  if (enabledModules.some((module) => disabledSet.has(module))) {
    return reject("CAPABILITY_OVERRIDE_CONFLICT", "request");
  }
  return Object.freeze({
    preset: parsed.values[0],
    enable: Object.freeze([...enabledModules]),
    disable: Object.freeze([...disabledModules]),
  });
}

function parseHostRequestArray(
  input: unknown,
  required: boolean,
): readonly HostCapabilityRequest[] | undefined {
  const rows = readArrayDataValues(input);
  if (!rows) {
    return undefined;
  }
  const requests: HostCapabilityRequest[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const values = readExactDataValues(row, HOST_REQUEST_KEYS);
    if (
      !values ||
      !isCapabilityId(values[0]) ||
      !isVersionNumber(values[1]) ||
      !isVersionNumber(values[2]) ||
      values[3] !== required ||
      seen.has(values[0])
    ) {
      return undefined;
    }
    seen.add(values[0]);
    requests.push(Object.freeze({
      id: values[0],
      minMajor: values[1],
      minMinor: values[2],
      required,
    }));
  }
  requests.sort((left, right) => compareCodeUnits(left.id, right.id));
  return Object.freeze(requests);
}

function parseDescriptor(input: unknown): RuntimeModuleDescriptor | undefined {
  const parsed = readOneOfExactDataValues(input, [
    IMPLEMENTED_DESCRIPTOR_KEYS,
    UNAVAILABLE_DESCRIPTOR_KEYS,
  ]);
  if (!parsed) {
    return undefined;
  }
  const values = parsed.values;
  const schemaVersion = values[0];
  const module = values[1];
  const availability = values[2];
  const variantValue = values[3];
  const dependencies = parseModuleArray(values[4]);
  const requiredHostCapabilities = parseHostRequestArray(values[5], true);
  const optionalHostCapabilities = parseHostRequestArray(values[6], false);
  if (
    schemaVersion !== 1 ||
    !isModuleId(module) ||
    !dependencies ||
    dependencies.includes(module) ||
    !requiredHostCapabilities ||
    !optionalHostCapabilities
  ) {
    return undefined;
  }
  const requiredIds = new Set(requiredHostCapabilities.map(({ id }) => id));
  if (optionalHostCapabilities.some(({ id }) => requiredIds.has(id))) {
    return undefined;
  }
  if (parsed.variant === 0) {
    if (availability !== "implemented" || !isImplementationFingerprint(variantValue)) {
      return undefined;
    }
    return Object.freeze({
      schemaVersion: 1 as const,
      module,
      availability: "implemented" as const,
      implementationFingerprint: variantValue,
      dependencies,
      requiredHostCapabilities,
      optionalHostCapabilities,
    });
  }
  if (availability !== "unavailable" || !isUnavailableReason(variantValue)) {
    return undefined;
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    module,
    availability: "unavailable" as const,
    unavailableReasonCode: variantValue,
    dependencies,
    requiredHostCapabilities,
    optionalHostCapabilities,
  });
}

function hasDependencyCycle(descriptors: readonly RuntimeModuleDescriptor[]): boolean {
  const descriptorsByModule = new Map(descriptors.map((descriptor) => [descriptor.module, descriptor]));
  const visiting = new Set<RuntimeModuleId>();
  const visited = new Set<RuntimeModuleId>();
  const visit = (module: RuntimeModuleId): boolean => {
    if (visiting.has(module)) {
      return true;
    }
    if (visited.has(module)) {
      return false;
    }
    visiting.add(module);
    const descriptor = descriptorsByModule.get(module);
    if (!descriptor || descriptor.dependencies.some((dependency) => visit(dependency))) {
      return true;
    }
    visiting.delete(module);
    visited.add(module);
    return false;
  };
  return MODULE_ORDER.some((module) => visit(module));
}

function quote(value: string): string {
  return JSON.stringify(value);
}

function serializeStringArray(values: readonly string[]): string {
  return `[${values.map(quote).join(",")}]`;
}

function serializeHostRequest(request: HostCapabilityRequest): string {
  return `{"id":${quote(request.id)},"minMajor":${request.minMajor},"minMinor":${request.minMinor},"required":${request.required ? "true" : "false"}}`;
}

function serializeHostRequests(requests: readonly HostCapabilityRequest[]): string {
  return `[${requests.map(serializeHostRequest).join(",")}]`;
}

function serializeDescriptor(descriptor: RuntimeModuleDescriptor): string {
  const variant = descriptor.availability === "implemented"
    ? `"implementationFingerprint":${quote(descriptor.implementationFingerprint)}`
    : `"unavailableReasonCode":${quote(descriptor.unavailableReasonCode)}`;
  return `{"schemaVersion":1,"module":${quote(descriptor.module)},"availability":${quote(descriptor.availability)},${variant},` +
    `"dependencies":${serializeStringArray(descriptor.dependencies)},` +
    `"requiredHostCapabilities":${serializeHostRequests(descriptor.requiredHostCapabilities)},` +
    `"optionalHostCapabilities":${serializeHostRequests(descriptor.optionalHostCapabilities)}}`;
}

function deriveRegistryDigest(descriptors: readonly RuntimeModuleDescriptor[]): `sha256:${string}` {
  const json = `{"schemaVersion":1,"descriptors":[${descriptors.map(serializeDescriptor).join(",")}]}`;
  return sha256Digest(new TextEncoder().encode(REGISTRY_DIGEST_PREFIX + json));
}

function parseRegistry(input: unknown): Readonly<RuntimeModuleRegistrySnapshot> {
  const values = readExactDataValues(input, REGISTRY_KEYS);
  const descriptorRows = values ? readArrayDataValues(values[1]) : undefined;
  if (
    !values ||
    values[0] !== 1 ||
    !descriptorRows ||
    descriptorRows.length !== MODULE_ORDER.length ||
    !isDigest(values[2])
  ) {
    return reject("CAPABILITY_REGISTRY_INVALID", "module-registry");
  }
  const descriptors: RuntimeModuleDescriptor[] = [];
  const seen = new Set<RuntimeModuleId>();
  for (const descriptorRow of descriptorRows) {
    const descriptor = parseDescriptor(descriptorRow);
    if (!descriptor || seen.has(descriptor.module)) {
      return reject("CAPABILITY_REGISTRY_INVALID", "module-registry");
    }
    seen.add(descriptor.module);
    descriptors.push(descriptor);
  }
  if (MODULE_ORDER.some((module) => !seen.has(module))) {
    return reject("CAPABILITY_REGISTRY_INVALID", "module-registry");
  }
  descriptors.sort((left, right) => compareCodeUnits(left.module, right.module));
  if (hasDependencyCycle(descriptors)) {
    return reject("CAPABILITY_REGISTRY_INVALID", "module-registry");
  }
  const snapshotDigest = deriveRegistryDigest(descriptors);
  if (snapshotDigest !== values[2]) {
    return reject("CAPABILITY_REGISTRY_INVALID", "module-registry");
  }
  return Object.freeze({
    schemaVersion: 1 as const,
    descriptors: Object.freeze(descriptors),
    snapshotDigest,
  });
}

function serializePlanWithoutDigest(plan: Omit<RuntimeCompositionPlan, "planDigest">): string {
  return `{"schemaVersion":1,"preset":${quote(plan.preset)},` +
    `"moduleRegistryDigest":${quote(plan.moduleRegistryDigest)},` +
    `"requestedModules":${serializeStringArray(plan.requestedModules)},` +
    `"disabledModules":${serializeStringArray(plan.disabledModules)},` +
    `"requiredHostCapabilities":${serializeHostRequests(plan.requiredHostCapabilities)},` +
    `"optionalHostCapabilities":${serializeHostRequests(plan.optionalHostCapabilities)}}`;
}

function derivePlanDigest(plan: Omit<RuntimeCompositionPlan, "planDigest">): `sha256:${string}` {
  return sha256Digest(new TextEncoder().encode(
    PLAN_DIGEST_PREFIX + serializePlanWithoutDigest(plan),
  ));
}

const M2_IMPLEMENTED = Object.freeze({
  agent: Object.freeze([] as RuntimeModuleId[]),
  "app-data": Object.freeze([] as RuntimeModuleId[]),
  function: Object.freeze(["model", "session"] as RuntimeModuleId[]),
  model: Object.freeze(["session"] as RuntimeModuleId[]),
  permissions: Object.freeze([] as RuntimeModuleId[]),
  session: Object.freeze([] as RuntimeModuleId[]),
  tool: Object.freeze([] as RuntimeModuleId[]),
} as const);

function m2ImplementationFingerprint(module: RuntimeModuleId): string {
  return sha256Digest(new TextEncoder().encode(`prologue-m2-module-source-v1\0${module}`));
}

function buildCurrentRegistry(): Readonly<RuntimeModuleRegistrySnapshot> {
  const descriptors = Object.freeze(MODULE_ORDER.map((module) => {
    const dependencies = M2_IMPLEMENTED[module as keyof typeof M2_IMPLEMENTED];
    if (dependencies) {
      return Object.freeze({
        schemaVersion: 1 as const,
        module,
        availability: "implemented" as const,
        implementationFingerprint: m2ImplementationFingerprint(module),
        dependencies: Object.freeze([...dependencies] as RuntimeModuleId[]),
        requiredHostCapabilities: Object.freeze([] as HostCapabilityRequest[]),
        optionalHostCapabilities: Object.freeze([] as HostCapabilityRequest[]),
      });
    }
    return Object.freeze({
      schemaVersion: 1 as const,
      module,
      availability: "unavailable" as const,
      unavailableReasonCode: "ENTRYPOINT_SOURCE_UNAVAILABLE",
      dependencies: Object.freeze([] as RuntimeModuleId[]),
      requiredHostCapabilities: Object.freeze([] as HostCapabilityRequest[]),
      optionalHostCapabilities: Object.freeze([] as HostCapabilityRequest[]),
    });
  }));
  return Object.freeze({
    schemaVersion: 1 as const,
    descriptors,
    snapshotDigest: deriveRegistryDigest(descriptors),
  });
}

const CURRENT_RUNTIME_MODULE_REGISTRY = buildCurrentRegistry();

export function resolveRuntimePreset(input: Readonly<{
  readonly request: RuntimePresetRequest;
  readonly moduleRegistry: RuntimeModuleRegistrySnapshot;
}>): Readonly<RuntimeCompositionPlan> {
  const outerValues = readExactDataValues(input, RESOLVER_INPUT_KEYS);
  if (!outerValues) {
    return reject("CAPABILITY_PRESET_UNKNOWN", "request");
  }
  const request = parseRequest(outerValues[0]);
  const registry = parseRegistry(outerValues[1]);
  const descriptorsByModule = new Map(
    registry.descriptors.map((descriptor) => [descriptor.module, descriptor]),
  );
  const requestedSet = new Set<RuntimeModuleId>(PRESET_BASELINES[request.preset]);
  for (const module of request.enable) {
    requestedSet.add(module);
  }
  const disabledSet = new Set(request.disable);
  for (const module of disabledSet) {
    requestedSet.delete(module);
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (const module of MODULE_ORDER) {
      if (!requestedSet.has(module)) {
        continue;
      }
      const descriptor = descriptorsByModule.get(module);
      if (!descriptor) {
        return reject("CAPABILITY_REGISTRY_INVALID", "module-registry");
      }
      for (const dependency of descriptor.dependencies) {
        if (disabledSet.has(dependency)) {
          return reject("CAPABILITY_OVERRIDE_CONFLICT", "request");
        }
        if (!requestedSet.has(dependency)) {
          requestedSet.add(dependency);
          changed = true;
        }
      }
    }
  }
  if (!requestedSet.has("model") || !requestedSet.has("session")) {
    return reject("CAPABILITY_OVERRIDE_CONFLICT", "request");
  }

  const requestedModules = Object.freeze(MODULE_ORDER.filter((module) => requestedSet.has(module)));
  const disabledModules = Object.freeze(MODULE_ORDER.filter((module) => !requestedSet.has(module)));
  const requestedDescriptors = requestedModules.map((module) => descriptorsByModule.get(module)!);
  const requirements = mergeHostRequirements(requestedDescriptors);
  const preimage = Object.freeze({
    schemaVersion: 1 as const,
    preset: request.preset,
    moduleRegistryDigest: registry.snapshotDigest,
    requestedModules,
    disabledModules,
    requiredHostCapabilities: requirements.required,
    optionalHostCapabilities: requirements.optional,
  });
  return Object.freeze({
    ...preimage,
    planDigest: derivePlanDigest(preimage),
  });
}

export function getCurrentRuntimeModuleRegistrySnapshot(): Readonly<RuntimeModuleRegistrySnapshot> {
  return CURRENT_RUNTIME_MODULE_REGISTRY;
}

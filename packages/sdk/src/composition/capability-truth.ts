import type { HostCapabilityManifest, HostCapabilityRequest } from "../host/contract.js";
import { validateHostManifest } from "../host/manifest.js";
import { sha256Digest } from "../kernel/sha256.js";
import {
  CapabilityCompositionError,
  getCurrentRuntimeModuleRegistrySnapshot,
  resolveRuntimePreset,
} from "./capability-presets.js";
import type {
  CapabilityPresetId,
  RuntimeCompositionPlan,
  RuntimeModuleDescriptor,
  RuntimeModuleId,
  RuntimeModuleRegistrySnapshot,
} from "./capability-presets.js";

export type RuntimeCapabilityModuleTruth =
  | Readonly<{ module: RuntimeModuleId; state: "disabled" }>
  | Readonly<{
      module: RuntimeModuleId;
      state: "ready";
      implementationFingerprint: string;
    }>
  | Readonly<{
      module: RuntimeModuleId;
      state: "unavailable";
      reasonCode: "MODULE_IMPLEMENTATION_UNAVAILABLE";
    }>
  | Readonly<{
      module: RuntimeModuleId;
      state: "unavailable";
      reasonCode: "HOST_CAPABILITY_MISSING";
      missingCapabilityIds: readonly string[];
    }>;

export interface RuntimeCapabilityTruthReceipt {
  readonly schemaVersion: 1;
  readonly compositionPlanDigest: `sha256:${string}`;
  readonly moduleRegistryDigest: `sha256:${string}`;
  readonly hostManifestDigest: `sha256:${string}`;
  readonly ready: boolean;
  readonly effectiveModules: readonly RuntimeCapabilityModuleTruth[];
  readonly missingRequiredHostCapabilityIds: readonly string[];
  readonly missingOptionalHostCapabilityIds: readonly string[];
  readonly receiptDigest: `sha256:${string}`;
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

const TRUTH_INPUT_KEYS = ["compositionPlan", "moduleRegistry", "hostManifest"] as const;
const PLAN_VALIDATION_INPUT_KEYS = ["compositionPlan", "moduleRegistry"] as const;
const CURRENT_TRUTH_INPUT_KEYS = ["compositionPlan", "hostManifest"] as const;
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
const PLAN_KEYS = [
  "schemaVersion",
  "preset",
  "moduleRegistryDigest",
  "requestedModules",
  "disabledModules",
  "requiredHostCapabilities",
  "optionalHostCapabilities",
  "planDigest",
] as const;

const CAPABILITY_ID_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)*(?:@[1-9][0-9]*)?$/;
const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;
const PLAN_DIGEST_PREFIX = "prologue-runtime-composition-plan-v1\0";
const TRUTH_DIGEST_PREFIX = "prologue-runtime-capability-truth-v1\0";

type ClosedDataValues = Readonly<{
  variant: number;
  values: readonly unknown[];
}>;

function rejectPlan(): never {
  throw new CapabilityCompositionError("CAPABILITY_PLAN_INVALID", "composition-plan");
}

function rejectRegistry(): never {
  throw new CapabilityCompositionError("CAPABILITY_REGISTRY_INVALID", "module-registry");
}

function rejectHostManifest(): never {
  throw new CapabilityCompositionError("CAPABILITY_TRUTH_INVALID", "host-manifest");
}

function rejectTruth(): never {
  throw new CapabilityCompositionError("CAPABILITY_TRUTH_INVALID", "truth");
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

function cloneArrayCandidate(input: unknown): unknown[] | undefined {
  const values = readArrayDataValues(input);
  return values ? [...values] : undefined;
}

function cloneHostRequestCandidates(input: unknown): HostCapabilityRequest[] | undefined {
  const rows = readArrayDataValues(input);
  if (!rows) {
    return undefined;
  }
  const requests: HostCapabilityRequest[] = [];
  for (const row of rows) {
    const values = readExactDataValues(row, HOST_REQUEST_KEYS);
    if (!values) {
      return undefined;
    }
    requests.push({
      id: values[0] as string,
      minMajor: values[1] as number,
      minMinor: values[2] as number,
      required: values[3] as boolean,
    });
  }
  return requests;
}

function cloneRegistryCandidate(input: unknown): RuntimeModuleRegistrySnapshot {
  const values = readExactDataValues(input, REGISTRY_KEYS);
  const descriptorRows = values ? readArrayDataValues(values[1]) : undefined;
  if (!values || !descriptorRows) {
    return rejectRegistry();
  }
  const descriptors: RuntimeModuleDescriptor[] = [];
  for (const row of descriptorRows) {
    const parsed = readOneOfExactDataValues(row, [
      IMPLEMENTED_DESCRIPTOR_KEYS,
      UNAVAILABLE_DESCRIPTOR_KEYS,
    ]);
    if (!parsed) {
      return rejectRegistry();
    }
    const dependencies = cloneArrayCandidate(parsed.values[4]);
    const requiredHostCapabilities = cloneHostRequestCandidates(parsed.values[5]);
    const optionalHostCapabilities = cloneHostRequestCandidates(parsed.values[6]);
    if (!dependencies || !requiredHostCapabilities || !optionalHostCapabilities) {
      return rejectRegistry();
    }
    const common = {
      schemaVersion: parsed.values[0] as 1,
      module: parsed.values[1] as RuntimeModuleId,
      availability: parsed.values[2],
      dependencies: dependencies as RuntimeModuleId[],
      requiredHostCapabilities,
      optionalHostCapabilities,
    };
    descriptors.push((parsed.variant === 0
      ? {
          schemaVersion: common.schemaVersion,
          module: common.module,
          availability: common.availability,
          implementationFingerprint: parsed.values[3],
          dependencies: common.dependencies,
          requiredHostCapabilities: common.requiredHostCapabilities,
          optionalHostCapabilities: common.optionalHostCapabilities,
        }
      : {
          schemaVersion: common.schemaVersion,
          module: common.module,
          availability: common.availability,
          unavailableReasonCode: parsed.values[3],
          dependencies: common.dependencies,
          requiredHostCapabilities: common.requiredHostCapabilities,
          optionalHostCapabilities: common.optionalHostCapabilities,
        }) as RuntimeModuleDescriptor);
  }
  const candidate = {
    schemaVersion: values[0] as 1,
    descriptors,
    snapshotDigest: values[2] as `sha256:${string}`,
  } satisfies RuntimeModuleRegistrySnapshot;

  resolveRuntimePreset({
    request: { preset: "model_only" },
    moduleRegistry: candidate,
  });

  const canonicalDescriptors = [...candidate.descriptors]
    .sort((left, right) => compareCodeUnits(left.module, right.module))
    .map((descriptor) => {
      const dependencies = Object.freeze([...descriptor.dependencies].sort(compareCodeUnits));
      const requiredHostCapabilities = Object.freeze(
        [...descriptor.requiredHostCapabilities]
          .sort((left, right) => compareCodeUnits(left.id, right.id))
          .map((request) => Object.freeze({ ...request })),
      );
      const optionalHostCapabilities = Object.freeze(
        [...descriptor.optionalHostCapabilities]
          .sort((left, right) => compareCodeUnits(left.id, right.id))
          .map((request) => Object.freeze({ ...request })),
      );
      return descriptor.availability === "implemented"
        ? Object.freeze({
            schemaVersion: 1 as const,
            module: descriptor.module,
            availability: "implemented" as const,
            implementationFingerprint: descriptor.implementationFingerprint,
            dependencies,
            requiredHostCapabilities,
            optionalHostCapabilities,
          })
        : Object.freeze({
            schemaVersion: 1 as const,
            module: descriptor.module,
            availability: "unavailable" as const,
            unavailableReasonCode: descriptor.unavailableReasonCode,
            dependencies,
            requiredHostCapabilities,
            optionalHostCapabilities,
          });
    });
  return Object.freeze({
    schemaVersion: 1 as const,
    descriptors: Object.freeze(canonicalDescriptors),
    snapshotDigest: candidate.snapshotDigest,
  });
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

function isCapabilityId(value: unknown): value is string {
  return typeof value === "string" &&
    new TextEncoder().encode(value).byteLength >= 1 &&
    new TextEncoder().encode(value).byteLength <= 128 &&
    CAPABILITY_ID_PATTERN.test(value);
}

function parseCanonicalModuleArray(input: unknown): readonly RuntimeModuleId[] | undefined {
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
  const canonical = [...modules].sort(compareCodeUnits);
  if (canonical.some((module, index) => module !== modules[index])) {
    return undefined;
  }
  return Object.freeze(modules);
}

function parseCanonicalHostRequestArray(
  input: unknown,
  required: boolean,
): readonly HostCapabilityRequest[] | undefined {
  const rows = readArrayDataValues(input);
  if (!rows) {
    return undefined;
  }
  const requests: HostCapabilityRequest[] = [];
  const seen = new Set<string>();
  let previousId: string | undefined;
  for (const row of rows) {
    const values = readExactDataValues(row, HOST_REQUEST_KEYS);
    if (
      !values ||
      !isCapabilityId(values[0]) ||
      !isVersionNumber(values[1]) ||
      !isVersionNumber(values[2]) ||
      values[3] !== required ||
      seen.has(values[0]) ||
      (previousId !== undefined && compareCodeUnits(previousId, values[0]) >= 0)
    ) {
      return undefined;
    }
    seen.add(values[0]);
    previousId = values[0];
    requests.push(Object.freeze({
      id: values[0],
      minMajor: values[1],
      minMinor: values[2],
      required,
    }));
  }
  return Object.freeze(requests);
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

function mergeHostRequirements(
  descriptors: readonly RuntimeModuleDescriptor[],
): Readonly<{
  required: readonly HostCapabilityRequest[];
  optional: readonly HostCapabilityRequest[];
}> {
  const merged = new Map<string, HostCapabilityRequest>();
  for (const descriptor of descriptors) {
    for (const request of [
      ...descriptor.requiredHostCapabilities,
      ...descriptor.optionalHostCapabilities,
    ]) {
      const previous = merged.get(request.id);
      const stronger = !previous ||
        request.minMajor > previous.minMajor ||
        (request.minMajor === previous.minMajor && request.minMinor > previous.minMinor);
      merged.set(request.id, Object.freeze({
        id: request.id,
        minMajor: stronger || !previous ? request.minMajor : previous.minMajor,
        minMinor: stronger || !previous ? request.minMinor : previous.minMinor,
        required: request.required || previous?.required === true,
      }));
    }
  }
  const canonical = [...merged.values()].sort((left, right) => compareCodeUnits(left.id, right.id));
  return Object.freeze({
    required: Object.freeze(canonical.filter(({ required }) => required)),
    optional: Object.freeze(canonical.filter(({ required }) => !required)),
  });
}

function hostRequestsEqual(
  left: readonly HostCapabilityRequest[],
  right: readonly HostCapabilityRequest[],
): boolean {
  return left.length === right.length && left.every((request, index) => {
    const other = right[index];
    return other !== undefined &&
      request.id === other.id &&
      request.minMajor === other.minMajor &&
      request.minMinor === other.minMinor &&
      request.required === other.required;
  });
}

function parsePlan(
  input: unknown,
  registry: Readonly<RuntimeModuleRegistrySnapshot>,
): Readonly<RuntimeCompositionPlan> {
  const values = readExactDataValues(input, PLAN_KEYS);
  if (!values) {
    return rejectPlan();
  }
  const requestedModules = parseCanonicalModuleArray(values[3]);
  const disabledModules = parseCanonicalModuleArray(values[4]);
  const requiredHostCapabilities = parseCanonicalHostRequestArray(values[5], true);
  const optionalHostCapabilities = parseCanonicalHostRequestArray(values[6], false);
  if (
    values[0] !== 1 ||
    !isPresetId(values[1]) ||
    !isDigest(values[2]) ||
    !requestedModules ||
    !disabledModules ||
    !requiredHostCapabilities ||
    !optionalHostCapabilities ||
    !isDigest(values[7]) ||
    values[2] !== registry.snapshotDigest
  ) {
    return rejectPlan();
  }
  const requestedSet = new Set(requestedModules);
  const disabledSet = new Set(disabledModules);
  if (
    requestedModules.length + disabledModules.length !== MODULE_ORDER.length ||
    MODULE_ORDER.some((module) => requestedSet.has(module) === disabledSet.has(module)) ||
    !requestedSet.has("model") ||
    !requestedSet.has("session")
  ) {
    return rejectPlan();
  }
  const descriptorsByModule = new Map(
    registry.descriptors.map((descriptor) => [descriptor.module, descriptor]),
  );
  for (const module of requestedModules) {
    const descriptor = descriptorsByModule.get(module);
    if (!descriptor || descriptor.dependencies.some((dependency) => !requestedSet.has(dependency))) {
      return rejectPlan();
    }
  }
  const requiredIds = new Set(requiredHostCapabilities.map(({ id }) => id));
  if (optionalHostCapabilities.some(({ id }) => requiredIds.has(id))) {
    return rejectPlan();
  }
  const expectedRequirements = mergeHostRequirements(
    requestedModules.map((module) => descriptorsByModule.get(module)!),
  );
  if (
    !hostRequestsEqual(requiredHostCapabilities, expectedRequirements.required) ||
    !hostRequestsEqual(optionalHostCapabilities, expectedRequirements.optional)
  ) {
    return rejectPlan();
  }
  const preimage = Object.freeze({
    schemaVersion: 1 as const,
    preset: values[1],
    moduleRegistryDigest: values[2],
    requestedModules,
    disabledModules,
    requiredHostCapabilities,
    optionalHostCapabilities,
  });
  const planDigest = derivePlanDigest(preimage);
  if (planDigest !== values[7]) {
    return rejectPlan();
  }
  return Object.freeze({ ...preimage, planDigest });
}

function capabilitySatisfied(
  request: HostCapabilityRequest,
  manifest: Readonly<HostCapabilityManifest>,
): boolean {
  const capability = manifest.capabilities.find(({ id }) => id === request.id);
  return capability !== undefined && (
    capability.major > request.minMajor ||
    (capability.major === request.minMajor && capability.minor >= request.minMinor)
  );
}

function serializeTruthRow(row: RuntimeCapabilityModuleTruth): string {
  if (row.state === "disabled") {
    return `{"module":${quote(row.module)},"state":"disabled"}`;
  }
  if (row.state === "ready") {
    return `{"module":${quote(row.module)},"state":"ready","implementationFingerprint":${quote(row.implementationFingerprint)}}`;
  }
  if (row.reasonCode === "MODULE_IMPLEMENTATION_UNAVAILABLE") {
    return `{"module":${quote(row.module)},"state":"unavailable","reasonCode":"MODULE_IMPLEMENTATION_UNAVAILABLE"}`;
  }
  return `{"module":${quote(row.module)},"state":"unavailable","reasonCode":"HOST_CAPABILITY_MISSING",` +
    `"missingCapabilityIds":${serializeStringArray(row.missingCapabilityIds)}}`;
}

function serializeTruthWithoutDigest(
  receipt: Omit<RuntimeCapabilityTruthReceipt, "receiptDigest">,
): string {
  return `{"schemaVersion":1,"compositionPlanDigest":${quote(receipt.compositionPlanDigest)},` +
    `"moduleRegistryDigest":${quote(receipt.moduleRegistryDigest)},` +
    `"hostManifestDigest":${quote(receipt.hostManifestDigest)},` +
    `"ready":${receipt.ready ? "true" : "false"},` +
    `"effectiveModules":[${receipt.effectiveModules.map(serializeTruthRow).join(",")}],` +
    `"missingRequiredHostCapabilityIds":${serializeStringArray(receipt.missingRequiredHostCapabilityIds)},` +
    `"missingOptionalHostCapabilityIds":${serializeStringArray(receipt.missingOptionalHostCapabilityIds)}}`;
}

function deriveTruthDigest(
  receipt: Omit<RuntimeCapabilityTruthReceipt, "receiptDigest">,
): `sha256:${string}` {
  return sha256Digest(new TextEncoder().encode(
    TRUTH_DIGEST_PREFIX + serializeTruthWithoutDigest(receipt),
  ));
}

export function validateRuntimeCompositionPlan(input: Readonly<{
  readonly compositionPlan: RuntimeCompositionPlan;
  readonly moduleRegistry: RuntimeModuleRegistrySnapshot;
}>): Readonly<RuntimeCompositionPlan> {
  const outerValues = readExactDataValues(input, PLAN_VALIDATION_INPUT_KEYS);
  if (!outerValues) {
    return rejectPlan();
  }
  const registry = cloneRegistryCandidate(outerValues[1]);
  return parsePlan(outerValues[0], registry);
}

export function createRuntimeCapabilityTruth(input: Readonly<{
  readonly compositionPlan: RuntimeCompositionPlan;
  readonly moduleRegistry: RuntimeModuleRegistrySnapshot;
  readonly hostManifest: HostCapabilityManifest;
}>): Readonly<RuntimeCapabilityTruthReceipt> {
  const outerValues = readExactDataValues(input, TRUTH_INPUT_KEYS);
  if (!outerValues) {
    return rejectTruth();
  }
  const registry = cloneRegistryCandidate(outerValues[1]);
  const compositionPlan = parsePlan(outerValues[0], registry);
  let hostManifest: Readonly<HostCapabilityManifest>;
  try {
    hostManifest = validateHostManifest(outerValues[2]);
  } catch {
    return rejectHostManifest();
  }

  const missingRequiredHostCapabilityIds = Object.freeze(
    compositionPlan.requiredHostCapabilities
      .filter((request) => !capabilitySatisfied(request, hostManifest))
      .map(({ id }) => id)
      .sort(compareCodeUnits),
  );
  const missingOptionalHostCapabilityIds = Object.freeze(
    compositionPlan.optionalHostCapabilities
      .filter((request) => !capabilitySatisfied(request, hostManifest))
      .map(({ id }) => id)
      .sort(compareCodeUnits),
  );
  const requestedSet = new Set(compositionPlan.requestedModules);
  const descriptorsByModule = new Map(
    registry.descriptors.map((descriptor) => [descriptor.module, descriptor]),
  );
  const effectiveModules: RuntimeCapabilityModuleTruth[] = [];
  for (const module of MODULE_ORDER) {
    if (!requestedSet.has(module)) {
      effectiveModules.push(Object.freeze({ module, state: "disabled" as const }));
      continue;
    }
    const descriptor = descriptorsByModule.get(module);
    if (!descriptor) {
      return rejectTruth();
    }
    if (descriptor.availability === "unavailable") {
      effectiveModules.push(Object.freeze({
        module,
        state: "unavailable" as const,
        reasonCode: "MODULE_IMPLEMENTATION_UNAVAILABLE" as const,
      }));
      continue;
    }
    const missingCapabilityIds = descriptor.requiredHostCapabilities
      .filter((request) => !capabilitySatisfied(request, hostManifest))
      .map(({ id }) => id)
      .sort(compareCodeUnits);
    if (missingCapabilityIds.length > 0) {
      effectiveModules.push(Object.freeze({
        module,
        state: "unavailable" as const,
        reasonCode: "HOST_CAPABILITY_MISSING" as const,
        missingCapabilityIds: Object.freeze(missingCapabilityIds),
      }));
      continue;
    }
    effectiveModules.push(Object.freeze({
      module,
      state: "ready" as const,
      implementationFingerprint: descriptor.implementationFingerprint,
    }));
  }
  const frozenEffectiveModules = Object.freeze(effectiveModules);
  const ready = missingRequiredHostCapabilityIds.length === 0 &&
    frozenEffectiveModules.every((row) => !requestedSet.has(row.module) || row.state === "ready");
  const preimage = Object.freeze({
    schemaVersion: 1 as const,
    compositionPlanDigest: compositionPlan.planDigest,
    moduleRegistryDigest: registry.snapshotDigest,
    hostManifestDigest: hostManifest.manifestDigest as `sha256:${string}`,
    ready,
    effectiveModules: frozenEffectiveModules,
    missingRequiredHostCapabilityIds,
    missingOptionalHostCapabilityIds,
  });
  const receiptDigest = deriveTruthDigest(preimage);
  if (!isDigest(receiptDigest)) {
    return rejectTruth();
  }
  return Object.freeze({ ...preimage, receiptDigest });
}

export function createCurrentRuntimeCapabilityTruth(input: Readonly<{
  readonly compositionPlan: RuntimeCompositionPlan;
  readonly hostManifest: HostCapabilityManifest;
}>): Readonly<RuntimeCapabilityTruthReceipt> {
  const outerValues = readExactDataValues(input, CURRENT_TRUTH_INPUT_KEYS);
  if (!outerValues) {
    return rejectTruth();
  }
  return createRuntimeCapabilityTruth({
    compositionPlan: outerValues[0] as RuntimeCompositionPlan,
    moduleRegistry: getCurrentRuntimeModuleRegistrySnapshot(),
    hostManifest: outerValues[1] as HostCapabilityManifest,
  });
}

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as presetSourceValues from "../../src/composition/capability-presets.js";
import {
  CapabilityCompositionError,
  getCurrentRuntimeModuleRegistrySnapshot,
  resolveRuntimePreset,
} from "../../src/composition/capability-presets.js";
import type {
  CapabilityCompositionCauseRef,
  CapabilityCompositionErrorCode,
  RuntimeCompositionPlan,
  RuntimeModuleId,
  RuntimeModuleRegistrySnapshot,
  RuntimePresetRequest,
} from "../../src/composition/capability-presets.js";
import * as truthSourceValues from "../../src/composition/capability-truth.js";
import {
  createCurrentRuntimeCapabilityTruth,
  createRuntimeCapabilityTruth,
  validateRuntimeCompositionPlan,
} from "../../src/composition/capability-truth.js";
import type {
  RuntimeCapabilityModuleTruth,
  RuntimeCapabilityTruthReceipt,
} from "../../src/composition/capability-truth.js";
import type {
  HostCapabilityManifest,
  HostCapabilityRequest,
} from "../../src/host/contract.js";
import { validateHostManifest } from "../../src/host/manifest.js";

type Digest = `sha256:${string}`;

type HostRequestFixture = {
  id: string;
  minMajor: number;
  minMinor: number;
  required: boolean;
};

type DescriptorFixture = {
  schemaVersion: number;
  module: string;
  availability: string;
  implementationFingerprint?: string;
  unavailableReasonCode?: string;
  dependencies: string[];
  requiredHostCapabilities: HostRequestFixture[];
  optionalHostCapabilities: HostRequestFixture[];
};

type RegistrySectionFixture = {
  schemaVersion: number;
  descriptors: DescriptorFixture[];
  expectedSnapshotDigest: Digest;
};

type ManifestCapabilityFixture = {
  id: string;
  major: number;
  minor: number;
  commandIds: string[];
};

type ManifestFixture = {
  schemaVersion: number;
  protocol: { major: number; minor: number };
  hostInstanceId: string;
  platform: string;
  capabilities: ManifestCapabilityFixture[];
  attestationRef: string;
  manifestDigest: Digest;
};

type ExpectedUnavailableModule = {
  module: string;
  reasonCode: string;
  missingCapabilityIds: string[];
};

type ExpectedFixture = {
  phase: "resolver-error" | "truth-error" | "receipt";
  errorCode: CapabilityCompositionErrorCode | null;
  causeRef: CapabilityCompositionCauseRef | null;
  requestedModules: string[];
  disabledModules: string[];
  readyModules: string[];
  unavailableModules: ExpectedUnavailableModule[];
  missingRequiredHostCapabilityIds: string[];
  missingOptionalHostCapabilityIds: string[];
  ready: boolean | null;
  planDigest: Digest | null;
  receiptDigest: Digest | null;
};

type CaseFixture = {
  caseId: string;
  registry: "current" | "synthetic";
  request: { preset: string; enable: string[]; disable: string[] };
  hostProfileId: string;
  mutantId: string | null;
  expected: ExpectedFixture;
};

type MutantFixture = {
  mutantId: string;
  target: string;
  operation: string;
  expectedPhase: "resolver-error" | "truth-error" | "receipt";
  expectedCode: CapabilityCompositionErrorCode | null;
};

type Fixture = {
  schemaVersion: 1;
  fixtureId: "FX-ITEM-01-009";
  moduleOrder: string[];
  presetProfiles: Array<{ preset: string; baselineModules: string[] }>;
  currentRegistryOracle: RegistrySectionFixture;
  syntheticImplementedRegistry: RegistrySectionFixture;
  hostProfiles: Array<{ profileId: string; manifest: ManifestFixture }>;
  cases: CaseFixture[];
  mutants: MutantFixture[];
};

type RegistryCandidate = {
  schemaVersion: number;
  descriptors: DescriptorFixture[];
  snapshotDigest: Digest;
};

type PlanCandidate = {
  schemaVersion: number;
  preset: string;
  moduleRegistryDigest: Digest;
  requestedModules: string[];
  disabledModules: string[];
  requiredHostCapabilities: HostRequestFixture[];
  optionalHostCapabilities: HostRequestFixture[];
  planDigest: Digest;
};

type TruthRowOracle =
  | { module: string; state: "disabled" }
  | { module: string; state: "ready"; implementationFingerprint: string }
  | { module: string; state: "unavailable"; reasonCode: "MODULE_IMPLEMENTATION_UNAVAILABLE" }
  | {
      module: string;
      state: "unavailable";
      reasonCode: "HOST_CAPABILITY_MISSING";
      missingCapabilityIds: string[];
    };

type MatrixOutcome = {
  phase: "resolver-error" | "truth-error" | "receipt";
  error?: unknown;
  plan?: Readonly<RuntimeCompositionPlan>;
  receipt?: Readonly<RuntimeCapabilityTruthReceipt>;
  oracleRegistry: RegistryCandidate;
  oracleHost: ManifestFixture;
};

const FIXTURE_URL = new URL(
  "../fixtures/item-01/capability-preset-matrix-v1.json",
  import.meta.url,
);
const PACKAGE_JSON_URL = new URL("../../package.json", import.meta.url);
const PACKAGE_INFO_URL = new URL("../../src/package-info.ts", import.meta.url);
const CAPABILITY_TRUTH_SOURCE_URL = new URL(
  "../../src/composition/capability-truth.ts",
  import.meta.url,
);
const EXPORT_MANIFEST_URL = new URL(
  "../fixtures/item-01/export-manifest.v2.json",
  import.meta.url,
);
const API_REPORT_URL = new URL(
  "../../../../api-report/@prologue-sdk.api.md",
  import.meta.url,
);

const FIXTURE = JSON.parse(readFileSync(FIXTURE_URL, "utf8")) as Fixture;
const MODULE_ORDER = [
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
] as const satisfies readonly RuntimeModuleId[];

const CURRENT_REGISTRY_DIGEST =
  "sha256:f04adc0c1fdc13f35ba01565414a68d528ed4241d9e0c29703877f0cc084b2fa" as const;
const SYNTHETIC_REGISTRY_DIGEST =
  "sha256:2d8901053186ad5b51c01a09acedfb900af61602904c5535716689dc1f8ed8ef" as const;
const MUTATED_UNAVAILABLE_REGISTRY_DIGEST =
  "sha256:d2dca92d14524198d56ac6ae449ba1f2d1c4d34e01aa20b683a76544db43b5c3" as const;

function clone<T>(input: T): T {
  return structuredClone(input);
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

function quote(value: string): string {
  return JSON.stringify(value);
}

function hashOracle(preimage: string): Digest {
  return `sha256:${createHash("sha256").update(preimage, "utf8").digest("hex")}`;
}

function serializeStringArray(values: readonly string[]): string {
  return `[${values.map(quote).join(",")}]`;
}

function serializeHostRequest(request: HostRequestFixture | HostCapabilityRequest): string {
  return `{"id":${quote(request.id)},"minMajor":${request.minMajor},` +
    `"minMinor":${request.minMinor},"required":${request.required ? "true" : "false"}}`;
}

function serializeHostRequests(
  requests: readonly (HostRequestFixture | HostCapabilityRequest)[],
): string {
  return `[${requests.map(serializeHostRequest).join(",")}]`;
}

function serializeDescriptorOracle(descriptor: DescriptorFixture): string {
  const dependencies = [...descriptor.dependencies].sort(compareCodeUnits);
  const requiredHostCapabilities = [...descriptor.requiredHostCapabilities]
    .sort((left, right) => compareCodeUnits(left.id, right.id));
  const optionalHostCapabilities = [...descriptor.optionalHostCapabilities]
    .sort((left, right) => compareCodeUnits(left.id, right.id));
  const variant = descriptor.availability === "implemented"
    ? `"implementationFingerprint":${quote(descriptor.implementationFingerprint ?? "")}`
    : `"unavailableReasonCode":${quote(descriptor.unavailableReasonCode ?? "")}`;
  return `{"schemaVersion":${descriptor.schemaVersion},"module":${quote(descriptor.module)},` +
    `"availability":${quote(descriptor.availability)},${variant},` +
    `"dependencies":${serializeStringArray(dependencies)},` +
    `"requiredHostCapabilities":${serializeHostRequests(requiredHostCapabilities)},` +
    `"optionalHostCapabilities":${serializeHostRequests(optionalHostCapabilities)}}`;
}

function registryDigestOracle(registry: RegistryCandidate): Digest {
  const descriptors = [...registry.descriptors]
    .sort((left, right) => compareCodeUnits(left.module, right.module));
  const json = `{"schemaVersion":${registry.schemaVersion},` +
    `"descriptors":[${descriptors.map(serializeDescriptorOracle).join(",")}]}`;
  return hashOracle("prologue-runtime-module-registry-v1\0" + json);
}

function serializePlanWithoutDigest(plan: Omit<PlanCandidate, "planDigest">): string {
  return `{"schemaVersion":${plan.schemaVersion},"preset":${quote(plan.preset)},` +
    `"moduleRegistryDigest":${quote(plan.moduleRegistryDigest)},` +
    `"requestedModules":${serializeStringArray(plan.requestedModules)},` +
    `"disabledModules":${serializeStringArray(plan.disabledModules)},` +
    `"requiredHostCapabilities":${serializeHostRequests(plan.requiredHostCapabilities)},` +
    `"optionalHostCapabilities":${serializeHostRequests(plan.optionalHostCapabilities)}}`;
}

function planDigestOracle(plan: Omit<PlanCandidate, "planDigest">): Digest {
  return hashOracle(
    "prologue-runtime-composition-plan-v1\0" + serializePlanWithoutDigest(plan),
  );
}

function serializeTruthRowOracle(row: TruthRowOracle): string {
  if (row.state === "disabled") {
    return `{"module":${quote(row.module)},"state":"disabled"}`;
  }
  if (row.state === "ready") {
    return `{"module":${quote(row.module)},"state":"ready",` +
      `"implementationFingerprint":${quote(row.implementationFingerprint)}}`;
  }
  if (row.reasonCode === "MODULE_IMPLEMENTATION_UNAVAILABLE") {
    return `{"module":${quote(row.module)},"state":"unavailable",` +
      `"reasonCode":"MODULE_IMPLEMENTATION_UNAVAILABLE"}`;
  }
  return `{"module":${quote(row.module)},"state":"unavailable",` +
    `"reasonCode":"HOST_CAPABILITY_MISSING",` +
    `"missingCapabilityIds":${serializeStringArray(row.missingCapabilityIds)}}`;
}

function truthDigestOracle(input: Readonly<{
  schemaVersion: number;
  compositionPlanDigest: Digest;
  moduleRegistryDigest: Digest;
  hostManifestDigest: Digest;
  ready: boolean;
  effectiveModules: readonly TruthRowOracle[];
  missingRequiredHostCapabilityIds: readonly string[];
  missingOptionalHostCapabilityIds: readonly string[];
}>): Digest {
  const json = `{"schemaVersion":${input.schemaVersion},` +
    `"compositionPlanDigest":${quote(input.compositionPlanDigest)},` +
    `"moduleRegistryDigest":${quote(input.moduleRegistryDigest)},` +
    `"hostManifestDigest":${quote(input.hostManifestDigest)},` +
    `"ready":${input.ready ? "true" : "false"},` +
    `"effectiveModules":[${input.effectiveModules.map(serializeTruthRowOracle).join(",")}],` +
    `"missingRequiredHostCapabilityIds":${serializeStringArray(input.missingRequiredHostCapabilityIds)},` +
    `"missingOptionalHostCapabilityIds":${serializeStringArray(input.missingOptionalHostCapabilityIds)}}`;
  return hashOracle("prologue-runtime-capability-truth-v1\0" + json);
}

function manifestDigestOracle(manifest: ManifestFixture): Digest {
  const capabilities = [...manifest.capabilities]
    .sort((left, right) => compareCodeUnits(left.id, right.id))
    .map((capability) => {
      const commandIds = [...capability.commandIds].sort(compareCodeUnits);
      return `{"id":${quote(capability.id)},"major":${capability.major},` +
        `"minor":${capability.minor},"commandIds":${serializeStringArray(commandIds)}}`;
    })
    .join(",");
  const json = `{"schemaVersion":${manifest.schemaVersion},` +
    `"protocol":{"major":${manifest.protocol.major},"minor":${manifest.protocol.minor}},` +
    `"hostInstanceId":${quote(manifest.hostInstanceId)},` +
    `"platform":${quote(manifest.platform)},"capabilities":[${capabilities}],` +
    `"attestationRef":${quote(manifest.attestationRef)}}`;
  return hashOracle("prologue-host-manifest-v1\0" + json);
}

function registryFromSection(section: RegistrySectionFixture): RegistryCandidate {
  return {
    schemaVersion: section.schemaVersion,
    descriptors: clone(section.descriptors),
    snapshotDigest: section.expectedSnapshotDigest,
  };
}

function productRegistry(input: RegistryCandidate): RuntimeModuleRegistrySnapshot {
  return input as unknown as RuntimeModuleRegistrySnapshot;
}

function productRequest(input: CaseFixture["request"]): RuntimePresetRequest {
  return input as unknown as RuntimePresetRequest;
}

function productManifest(input: ManifestFixture): HostCapabilityManifest {
  return input as unknown as HostCapabilityManifest;
}

function requireDescriptor(registry: RegistryCandidate, module: string): DescriptorFixture {
  const descriptor = registry.descriptors.find((candidate) => candidate.module === module);
  if (!descriptor) {
    throw new Error(`fixture missing descriptor ${module}`);
  }
  return descriptor;
}

function flipDigestLastHex(digest: Digest): Digest {
  const replacement = digest.endsWith("0") ? "1" : "0";
  return `${digest.slice(0, -1)}${replacement}` as Digest;
}

function applyPreResolverMutation(
  operation: string | undefined,
  registry: RegistryCandidate,
  host: ManifestFixture,
): void {
  if (operation === "append_duplicate_model_descriptor") {
    registry.descriptors.push(clone(requireDescriptor(registry, "model")));
  } else if (operation === "delete_model_descriptor") {
    registry.descriptors = registry.descriptors.filter(({ module }) => module !== "model");
  } else if (operation === "flip_snapshot_digest_last_hex") {
    registry.snapshotDigest = flipDigestLastHex(registry.snapshotDigest);
  } else if (operation === "set_tool_dependency_skill") {
    requireDescriptor(registry, "tool").dependencies = ["skill"];
  } else if (operation === "delete_model_fingerprint") {
    delete requireDescriptor(registry, "model").implementationFingerprint;
  } else if (operation === "retain_fingerprint_on_unavailable_function") {
    const descriptor = requireDescriptor(registry, "function");
    descriptor.availability = "unavailable";
    descriptor.unavailableReasonCode = "FIXTURE_MODULE_UNAVAILABLE";
  } else if (operation === "make_function_unavailable_and_recompute") {
    const descriptor = requireDescriptor(registry, "function");
    descriptor.availability = "unavailable";
    delete descriptor.implementationFingerprint;
    descriptor.unavailableReasonCode = "FIXTURE_MODULE_UNAVAILABLE";
    descriptor.dependencies = [];
    descriptor.requiredHostCapabilities = [];
    descriptor.optionalHostCapabilities = [];
    registry.snapshotDigest = registryDigestOracle(registry);
  } else if (operation === "reverse_input_arrays") {
    registry.descriptors.reverse();
    for (const descriptor of registry.descriptors) {
      descriptor.dependencies.reverse();
      descriptor.requiredHostCapabilities.reverse();
      descriptor.optionalHostCapabilities.reverse();
    }
    host.capabilities.reverse();
    for (const capability of host.capabilities) {
      capability.commandIds.reverse();
    }
  } else if (operation === "flip_host_manifest_digest_last_hex") {
    host.manifestDigest = flipDigestLastHex(host.manifestDigest);
  }
}

function mutablePlan(input: Readonly<RuntimeCompositionPlan>): PlanCandidate {
  return clone(input) as unknown as PlanCandidate;
}

function applyPostResolverMutation(
  operation: string | undefined,
  plan: PlanCandidate,
): void {
  if (operation === "bind_plan_to_current_registry") {
    plan.moduleRegistryDigest = CURRENT_REGISTRY_DIGEST;
    plan.planDigest = planDigestOracle(plan);
  } else if (operation === "flip_plan_digest_last_hex") {
    plan.planDigest = flipDigestLastHex(plan.planDigest);
  }
}

function findMutant(row: CaseFixture): MutantFixture | undefined {
  if (row.mutantId === null) {
    return undefined;
  }
  const mutant = FIXTURE.mutants.find(({ mutantId }) => mutantId === row.mutantId);
  if (!mutant) {
    throw new Error(`fixture missing mutant ${row.mutantId}`);
  }
  return mutant;
}

function findHost(profileId: string): ManifestFixture {
  const profile = FIXTURE.hostProfiles.find((candidate) => candidate.profileId === profileId);
  if (!profile) {
    throw new Error(`fixture missing Host profile ${profileId}`);
  }
  return clone(profile.manifest);
}

function assertDeepFrozen(value: unknown, seen = new WeakSet<object>()): void {
  if (typeof value !== "object" || value === null || seen.has(value)) {
    return;
  }
  seen.add(value);
  expect(Object.isFrozen(value)).toBe(true);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor) {
      assertDeepFrozen(descriptor.value, seen);
    }
  }
}

function attemptFrozenGraphMutation(value: unknown, seen = new WeakSet<object>()): void {
  if (typeof value !== "object" || value === null || seen.has(value)) {
    return;
  }
  seen.add(value);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor) {
      attemptFrozenGraphMutation(descriptor.value, seen);
      expect(Reflect.set(value, key, descriptor.value)).toBe(false);
    }
  }
  expect(Reflect.defineProperty(value, "__fixtureMutation", {
    configurable: true,
    enumerable: true,
    value: "mutated",
    writable: true,
  })).toBe(false);
}

function mutateResolverAliases(
  request: CaseFixture["request"],
  registry: RegistryCandidate,
): void {
  request.enable.push("artifact");
  request.disable.push("function");
  registry.descriptors.reverse();
  const model = registry.descriptors.find(({ module }) => module === "model");
  model?.requiredHostCapabilities.reverse();
  if (model) {
    model.implementationFingerprint = "fixture-module:model:mutated";
  }
}

function mutateTruthAliases(
  plan: PlanCandidate,
  registry: RegistryCandidate,
  host: ManifestFixture,
): void {
  plan.requestedModules.reverse();
  plan.requiredHostCapabilities.reverse();
  registry.descriptors.reverse();
  host.capabilities.reverse();
  host.capabilities[0]?.commandIds.reverse();
}

function executeMatrixRow(row: CaseFixture): MatrixOutcome {
  const mutant = findMutant(row);
  const operation = mutant?.operation;
  const request = clone(row.request);
  const mutableRegistryInput = row.registry === "current"
    ? registryFromSection(FIXTURE.currentRegistryOracle)
    : registryFromSection(FIXTURE.syntheticImplementedRegistry);
  const host = findHost(row.hostProfileId);
  applyPreResolverMutation(operation, mutableRegistryInput, host);
  const oracleRegistry = clone(mutableRegistryInput);
  const oracleHost = clone(host);
  const registryInput = row.registry === "current"
    ? getCurrentRuntimeModuleRegistrySnapshot()
    : productRegistry(mutableRegistryInput);

  let plan: Readonly<RuntimeCompositionPlan>;
  try {
    plan = resolveRuntimePreset({
      request: productRequest(request),
      moduleRegistry: registryInput,
    });
  } catch (error) {
    return { phase: "resolver-error", error, oracleRegistry, oracleHost };
  }

  const planInput = mutablePlan(plan);
  applyPostResolverMutation(operation, planInput);
  const truthRegistry = clone(mutableRegistryInput);
  const truthHost = clone(host);

  if (operation === "mutate_aliases_and_outputs") {
    const planBefore = JSON.stringify(plan);
    mutateResolverAliases(request, mutableRegistryInput);
    expect(JSON.stringify(plan)).toBe(planBefore);
    assertDeepFrozen(plan);
    attemptFrozenGraphMutation(plan);
  }

  try {
    const receipt = operation === "use_current_truth_wrapper" || row.registry === "current"
      ? createCurrentRuntimeCapabilityTruth({
          compositionPlan: planInput as unknown as RuntimeCompositionPlan,
          hostManifest: productManifest(truthHost),
        })
      : createRuntimeCapabilityTruth({
          compositionPlan: planInput as unknown as RuntimeCompositionPlan,
          moduleRegistry: productRegistry(truthRegistry),
          hostManifest: productManifest(truthHost),
        });
    if (operation === "mutate_aliases_and_outputs") {
      const receiptBefore = JSON.stringify(receipt);
      mutateTruthAliases(planInput, truthRegistry, truthHost);
      expect(JSON.stringify(receipt)).toBe(receiptBefore);
      assertDeepFrozen(receipt);
      attemptFrozenGraphMutation(receipt);
    }
    return { phase: "receipt", plan, receipt, oracleRegistry, oracleHost };
  } catch (error) {
    return { phase: "truth-error", error, plan, oracleRegistry, oracleHost };
  }
}

function expectStableCompositionError(
  error: unknown,
  code: CapabilityCompositionErrorCode,
  causeRef: CapabilityCompositionCauseRef,
): void {
  expect(error).toBeInstanceOf(CapabilityCompositionError);
  const typed = error as CapabilityCompositionError;
  expect(typed.name).toBe("CapabilityCompositionError");
  expect(typed.message).toBe(code);
  expect(typed.code).toBe(code);
  expect(typed.retryable).toBe(false);
  expect(typed.causeRef).toBe(causeRef);
  expect(Object.keys(typed)).toEqual(["code", "retryable", "causeRef"]);
  expect(Object.isFrozen(typed)).toBe(true);
  expect(typed.stack).toBeUndefined();
  expect("cause" in typed).toBe(false);
  expect(JSON.stringify(typed)).not.toContain("secret");
  expect(JSON.stringify(typed)).not.toContain("absolute/path");
}

function mergeRequirementsOracle(
  registry: RegistryCandidate,
  requestedModules: readonly string[],
): Readonly<{ required: HostRequestFixture[]; optional: HostRequestFixture[] }> {
  const merged = new Map<string, HostRequestFixture>();
  for (const module of requestedModules) {
    const descriptor = requireDescriptor(registry, module);
    for (const request of [
      ...descriptor.requiredHostCapabilities,
      ...descriptor.optionalHostCapabilities,
    ]) {
      const previous = merged.get(request.id);
      const stronger = !previous ||
        request.minMajor > previous.minMajor ||
        (request.minMajor === previous.minMajor && request.minMinor > previous.minMinor);
      merged.set(request.id, {
        id: request.id,
        minMajor: stronger || !previous ? request.minMajor : previous.minMajor,
        minMinor: stronger || !previous ? request.minMinor : previous.minMinor,
        required: request.required || previous?.required === true,
      });
    }
  }
  const canonical = [...merged.values()].sort((left, right) => compareCodeUnits(left.id, right.id));
  return {
    required: canonical.filter(({ required }) => required),
    optional: canonical.filter(({ required }) => !required),
  };
}

function effectiveRowsOracle(
  expected: ExpectedFixture,
  registry: RegistryCandidate,
): TruthRowOracle[] {
  const ready = new Set(expected.readyModules);
  const unavailable = new Map(
    expected.unavailableModules.map((row) => [row.module, row]),
  );
  return MODULE_ORDER.map((module): TruthRowOracle => {
    if (ready.has(module)) {
      const fingerprint = requireDescriptor(registry, module).implementationFingerprint;
      if (!fingerprint) {
        throw new Error(`fixture ready module missing fingerprint ${module}`);
      }
      return { module, state: "ready", implementationFingerprint: fingerprint };
    }
    const missing = unavailable.get(module);
    if (!missing) {
      return { module, state: "disabled" };
    }
    if (missing.reasonCode === "MODULE_IMPLEMENTATION_UNAVAILABLE") {
      return { module, state: "unavailable", reasonCode: "MODULE_IMPLEMENTATION_UNAVAILABLE" };
    }
    return {
      module,
      state: "unavailable",
      reasonCode: "HOST_CAPABILITY_MISSING",
      missingCapabilityIds: [...missing.missingCapabilityIds],
    };
  });
}

function projectReceipt(receipt: Readonly<RuntimeCapabilityTruthReceipt>): Readonly<{
  readyModules: string[];
  unavailableModules: ExpectedUnavailableModule[];
}> {
  const readyModules: string[] = [];
  const unavailableModules: ExpectedUnavailableModule[] = [];
  for (const row of receipt.effectiveModules) {
    if (row.state === "ready") {
      readyModules.push(row.module);
    } else if (row.state === "unavailable") {
      unavailableModules.push({
        module: row.module,
        reasonCode: row.reasonCode,
        missingCapabilityIds: row.reasonCode === "HOST_CAPABILITY_MISSING"
          ? [...row.missingCapabilityIds]
          : [],
      });
    }
  }
  return { readyModules, unavailableModules };
}

describe("CTR-ITEM-01-006 capability preset, registry, and Host truth", () => {
  it("validates the literal fixture schema, current/synthetic registry oracles, and four Host manifests", () => {
    expect(Object.keys(FIXTURE)).toEqual([
      "schemaVersion",
      "fixtureId",
      "moduleOrder",
      "presetProfiles",
      "currentRegistryOracle",
      "syntheticImplementedRegistry",
      "hostProfiles",
      "cases",
      "mutants",
    ]);
    expect(FIXTURE.schemaVersion).toBe(1);
    expect(FIXTURE.fixtureId).toBe("FX-ITEM-01-009");
    expect(FIXTURE.moduleOrder).toEqual(MODULE_ORDER);
    expect(FIXTURE.presetProfiles.map(({ preset }) => preset)).toEqual([
      "finite_ai_workflow",
      "local_agent",
      "model_only",
    ]);
    for (const profile of FIXTURE.presetProfiles) {
      expect(Object.keys(profile)).toEqual(["preset", "baselineModules"]);
    }
    for (const section of [
      FIXTURE.currentRegistryOracle,
      FIXTURE.syntheticImplementedRegistry,
    ]) {
      expect(Object.keys(section)).toEqual([
        "schemaVersion",
        "descriptors",
        "expectedSnapshotDigest",
      ]);
      expect(section.descriptors).toHaveLength(15);
      expect(section.descriptors.map(({ module }) => module)).toEqual(MODULE_ORDER);
      expect(registryDigestOracle(registryFromSection(section))).toBe(
        section.expectedSnapshotDigest,
      );
    }
    expect(FIXTURE.currentRegistryOracle.expectedSnapshotDigest).toBe(CURRENT_REGISTRY_DIGEST);
    expect(FIXTURE.syntheticImplementedRegistry.expectedSnapshotDigest).toBe(
      SYNTHETIC_REGISTRY_DIGEST,
    );
    for (const descriptor of FIXTURE.currentRegistryOracle.descriptors) {
      expect(Object.keys(descriptor)).toEqual([
        "schemaVersion",
        "module",
        "availability",
        "unavailableReasonCode",
        "dependencies",
        "requiredHostCapabilities",
        "optionalHostCapabilities",
      ]);
      expect(descriptor).toMatchObject({
        availability: "unavailable",
        unavailableReasonCode: "ENTRYPOINT_SOURCE_UNAVAILABLE",
        dependencies: [],
        requiredHostCapabilities: [],
        optionalHostCapabilities: [],
      });
      expect("implementationFingerprint" in descriptor).toBe(false);
    }
    for (const descriptor of FIXTURE.syntheticImplementedRegistry.descriptors) {
      expect(Object.keys(descriptor)).toEqual([
        "schemaVersion",
        "module",
        "availability",
        "implementationFingerprint",
        "dependencies",
        "requiredHostCapabilities",
        "optionalHostCapabilities",
      ]);
      expect(descriptor.implementationFingerprint).toBe(
        `fixture-module:${descriptor.module}:v1`,
      );
      expect("unavailableReasonCode" in descriptor).toBe(false);
    }

    expect(FIXTURE.hostProfiles.map(({ profileId }) => profileId)).toEqual([
      "complete",
      "optional-missing",
      "required-missing",
      "unrelated-extra",
    ]);
    for (const profile of FIXTURE.hostProfiles) {
      expect(Object.keys(profile)).toEqual(["profileId", "manifest"]);
      expect(Object.keys(profile.manifest)).toEqual([
        "schemaVersion",
        "protocol",
        "hostInstanceId",
        "platform",
        "capabilities",
        "attestationRef",
        "manifestDigest",
      ]);
      expect(manifestDigestOracle(profile.manifest)).toBe(profile.manifest.manifestDigest);
      const accepted = validateHostManifest(productManifest(clone(profile.manifest)));
      expect(accepted.manifestDigest).toBe(profile.manifest.manifestDigest);
      assertDeepFrozen(accepted);
    }

    expect(FIXTURE.cases).toHaveLength(30);
    expect(FIXTURE.cases.map(({ caseId }) => caseId)).toEqual(
      [...FIXTURE.cases.map(({ caseId }) => caseId)].sort(compareCodeUnits),
    );
    for (const row of FIXTURE.cases) {
      expect(Object.keys(row)).toEqual([
        "caseId",
        "registry",
        "request",
        "hostProfileId",
        "mutantId",
        "expected",
      ]);
      expect(Object.keys(row.request)).toEqual(["preset", "enable", "disable"]);
      expect(Object.keys(row.expected)).toEqual([
        "phase",
        "errorCode",
        "causeRef",
        "requestedModules",
        "disabledModules",
        "readyModules",
        "unavailableModules",
        "missingRequiredHostCapabilityIds",
        "missingOptionalHostCapabilityIds",
        "ready",
        "planDigest",
        "receiptDigest",
      ]);
      for (const unavailable of row.expected.unavailableModules) {
        expect(Object.keys(unavailable)).toEqual([
          "module",
          "reasonCode",
          "missingCapabilityIds",
        ]);
      }
    }
    expect(FIXTURE.mutants).toHaveLength(13);
    for (const mutant of FIXTURE.mutants) {
      expect(Object.keys(mutant)).toEqual([
        "mutantId",
        "target",
        "operation",
        "expectedPhase",
        "expectedCode",
      ]);
      const rows = FIXTURE.cases.filter(({ mutantId }) => mutantId === mutant.mutantId);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.expected.phase).toBe(mutant.expectedPhase);
      expect(rows[0]?.expected.errorCode).toBe(mutant.expectedCode);
    }

    const current = getCurrentRuntimeModuleRegistrySnapshot();
    expect(current).toEqual({
      schemaVersion: 1,
      descriptors: FIXTURE.currentRegistryOracle.descriptors,
      snapshotDigest: FIXTURE.currentRegistryOracle.expectedSnapshotDigest,
    });
    expect(current).not.toBe(FIXTURE.currentRegistryOracle);
    assertDeepFrozen(current);
  });

  for (const row of FIXTURE.cases) {
    it(`[${row.caseId}] is driven by registry/request/Host/mutant operation and matches its literal oracle`, () => {
      const outcome = executeMatrixRow(row);
      const expected = row.expected;
      expect(outcome.phase).toBe(expected.phase);
      if (expected.phase !== "receipt") {
        expect(expected.errorCode).not.toBeNull();
        expect(expected.causeRef).not.toBeNull();
        expectStableCompositionError(
          outcome.error,
          expected.errorCode!,
          expected.causeRef!,
        );
        expect(outcome.receipt).toBeUndefined();
        if (expected.phase === "resolver-error") {
          expect(outcome.plan).toBeUndefined();
        } else {
          expect(outcome.plan).toBeDefined();
        }
        expect(expected.requestedModules).toEqual([]);
        expect(expected.disabledModules).toEqual([]);
        expect(expected.readyModules).toEqual([]);
        expect(expected.unavailableModules).toEqual([]);
        expect(expected.missingRequiredHostCapabilityIds).toEqual([]);
        expect(expected.missingOptionalHostCapabilityIds).toEqual([]);
        expect(expected.ready).toBeNull();
        expect(expected.planDigest).toBeNull();
        expect(expected.receiptDigest).toBeNull();
        return;
      }

      expect(outcome.error).toBeUndefined();
      expect(outcome.plan).toBeDefined();
      expect(outcome.receipt).toBeDefined();
      const plan = outcome.plan!;
      const receipt = outcome.receipt!;
      expect(plan.requestedModules).toEqual(expected.requestedModules);
      expect(plan.disabledModules).toEqual(expected.disabledModules);
      expect(plan.planDigest).toBe(expected.planDigest);
      const projected = projectReceipt(receipt);
      expect(projected.readyModules).toEqual(expected.readyModules);
      expect(projected.unavailableModules).toEqual(expected.unavailableModules);
      expect(receipt.missingRequiredHostCapabilityIds).toEqual(
        expected.missingRequiredHostCapabilityIds,
      );
      expect(receipt.missingOptionalHostCapabilityIds).toEqual(
        expected.missingOptionalHostCapabilityIds,
      );
      expect(receipt.ready).toBe(expected.ready);
      expect(receipt.receiptDigest).toBe(expected.receiptDigest);
      expect(receipt.effectiveModules).toHaveLength(MODULE_ORDER.length);
      expect(receipt.effectiveModules.map(({ module }) => module)).toEqual(MODULE_ORDER);
      assertDeepFrozen(plan);
      assertDeepFrozen(receipt);

      const registryDigest = registryDigestOracle(outcome.oracleRegistry);
      expect(registryDigest).toBe(outcome.oracleRegistry.snapshotDigest);
      if (findMutant(row)?.operation === "make_function_unavailable_and_recompute") {
        expect(registryDigest).toBe(MUTATED_UNAVAILABLE_REGISTRY_DIGEST);
      }
      const requirements = mergeRequirementsOracle(
        outcome.oracleRegistry,
        expected.requestedModules,
      );
      const planOracle: Omit<PlanCandidate, "planDigest"> = {
        schemaVersion: 1,
        preset: row.request.preset,
        moduleRegistryDigest: registryDigest,
        requestedModules: [...expected.requestedModules],
        disabledModules: [...expected.disabledModules],
        requiredHostCapabilities: requirements.required,
        optionalHostCapabilities: requirements.optional,
      };
      expect(planDigestOracle(planOracle)).toBe(expected.planDigest);
      expect(planDigestOracle(planOracle)).toBe(plan.planDigest);

      const receiptOracle = {
        schemaVersion: 1,
        compositionPlanDigest: expected.planDigest!,
        moduleRegistryDigest: registryDigest,
        hostManifestDigest: outcome.oracleHost.manifestDigest,
        ready: expected.ready!,
        effectiveModules: effectiveRowsOracle(expected, outcome.oracleRegistry),
        missingRequiredHostCapabilityIds: expected.missingRequiredHostCapabilityIds,
        missingOptionalHostCapabilityIds: expected.missingOptionalHostCapabilityIds,
      };
      expect(truthDigestOracle(receiptOracle)).toBe(expected.receiptDigest);
      expect(truthDigestOracle(receiptOracle)).toBe(receipt.receiptDigest);
    });
  }

  it("merges duplicate Host IDs by strongest version with required-wins semantics", () => {
    const registry = registryFromSection(FIXTURE.syntheticImplementedRegistry);
    requireDescriptor(registry, "function").requiredHostCapabilities = [{
      id: "clock.monotonic@1",
      minMajor: 1,
      minMinor: 2,
      required: true,
    }];
    requireDescriptor(registry, "app-data").optionalHostCapabilities = [{
      id: "storage.atomic@1",
      minMajor: 1,
      minMinor: 5,
      required: false,
    }];
    registry.snapshotDigest = registryDigestOracle(registry);
    const plan = resolveRuntimePreset({
      request: { preset: "finite_ai_workflow", enable: [], disable: [] },
      moduleRegistry: productRegistry(registry),
    });
    expect(plan.requiredHostCapabilities).toEqual([
      { id: "clock.monotonic@1", minMajor: 1, minMinor: 2, required: true },
      { id: "storage.atomic@1", minMajor: 1, minMinor: 5, required: true },
    ]);
    expect(plan.optionalHostCapabilities).toEqual([
      { id: "secure-content@1", minMajor: 1, minMinor: 0, required: false },
    ]);
    const truth = createRuntimeCapabilityTruth({
      compositionPlan: plan,
      moduleRegistry: productRegistry(registry),
      hostManifest: productManifest(findHost("complete")),
    });
    expect(truth.ready).toBe(false);
    expect(truth.missingRequiredHostCapabilityIds).toEqual([
      "clock.monotonic@1",
      "storage.atomic@1",
    ]);
    expect(truth.effectiveModules.find(({ module }) => module === "function")).toEqual({
      module: "function",
      state: "unavailable",
      reasonCode: "HOST_CAPABILITY_MISSING",
      missingCapabilityIds: ["clock.monotonic@1"],
    });
    expect(truth.effectiveModules.find(({ module }) => module === "app-data")?.state).toBe(
      "ready",
    );
    expect(truth.effectiveModules.find(({ module }) => module === "session")?.state).toBe(
      "ready",
    );

    const driftedPlan = mutablePlan(plan);
    const clockRequirement = driftedPlan.requiredHostCapabilities.find(
      ({ id }) => id === "clock.monotonic@1",
    );
    if (!clockRequirement) {
      throw new Error("fixture plan missing clock requirement");
    }
    clockRequirement.minMinor = 1;
    driftedPlan.planDigest = planDigestOracle(driftedPlan);
    let driftError: unknown;
    try {
      createRuntimeCapabilityTruth({
        compositionPlan: driftedPlan as unknown as RuntimeCompositionPlan,
        moduleRegistry: productRegistry(registry),
        hostManifest: productManifest(findHost("complete")),
      });
    } catch (error) {
      driftError = error;
    }
    expectStableCompositionError(
      driftError,
      "CAPABILITY_PLAN_INVALID",
      "composition-plan",
    );
    assertDeepFrozen(plan);
    assertDeepFrozen(truth);
  });

  it("validates synthetic and current plans before Host input and returns copied deep-frozen data", () => {
    const syntheticRegistry = registryFromSection(FIXTURE.syntheticImplementedRegistry);
    const syntheticPlanInput = mutablePlan(resolveRuntimePreset({
      request: { preset: "finite_ai_workflow", enable: [], disable: [] },
      moduleRegistry: productRegistry(syntheticRegistry),
    }));
    const accepted = validateRuntimeCompositionPlan({
      compositionPlan: syntheticPlanInput as unknown as RuntimeCompositionPlan,
      moduleRegistry: productRegistry(syntheticRegistry),
    });

    expect(accepted).toEqual(syntheticPlanInput);
    expect(accepted).not.toBe(syntheticPlanInput);
    expect(accepted.requestedModules).not.toBe(syntheticPlanInput.requestedModules);
    expect(accepted.disabledModules).not.toBe(syntheticPlanInput.disabledModules);
    expect(accepted.requiredHostCapabilities).not.toBe(
      syntheticPlanInput.requiredHostCapabilities,
    );
    expect(accepted.optionalHostCapabilities).not.toBe(
      syntheticPlanInput.optionalHostCapabilities,
    );
    expect(accepted.requiredHostCapabilities[0]).not.toBe(
      syntheticPlanInput.requiredHostCapabilities[0],
    );
    expect(accepted.optionalHostCapabilities[0]).not.toBe(
      syntheticPlanInput.optionalHostCapabilities[0],
    );
    assertDeepFrozen(accepted);

    const acceptedBeforeCallerMutation = JSON.stringify(accepted);
    syntheticPlanInput.requestedModules.reverse();
    syntheticPlanInput.requiredHostCapabilities[0]!.minMinor += 1;
    syntheticRegistry.descriptors.reverse();
    requireDescriptor(syntheticRegistry, "model").implementationFingerprint =
      "fixture-module:model:caller-mutated";
    expect(JSON.stringify(accepted)).toBe(acceptedBeforeCallerMutation);

    const currentRegistry = getCurrentRuntimeModuleRegistrySnapshot();
    const currentPlan = resolveRuntimePreset({
      request: { preset: "model_only" },
      moduleRegistry: currentRegistry,
    });
    const acceptedCurrent = validateRuntimeCompositionPlan({
      compositionPlan: currentPlan,
      moduleRegistry: currentRegistry,
    });
    expect(acceptedCurrent).toEqual(currentPlan);
    expect(acceptedCurrent).not.toBe(currentPlan);
    expect(Object.keys(acceptedCurrent)).toEqual([
      "schemaVersion",
      "preset",
      "moduleRegistryDigest",
      "requestedModules",
      "disabledModules",
      "requiredHostCapabilities",
      "optionalHostCapabilities",
      "planDigest",
    ]);
    assertDeepFrozen(acceptedCurrent);
  });

  it("rejects every invalid pre-Host validator outer shape with one redacted plan error", () => {
    const registry = productRegistry(
      registryFromSection(FIXTURE.syntheticImplementedRegistry),
    );
    const plan = resolveRuntimePreset({
      request: { preset: "model_only", enable: [], disable: [] },
      moduleRegistry: registry,
    });
    const validInput = { compositionPlan: plan, moduleRegistry: registry };

    const extra = { ...validInput, unexpected: "secret-/absolute/path" };
    const symbol = { ...validInput };
    Object.defineProperty(symbol, Symbol("injected"), {
      enumerable: true,
      value: "secret-/absolute/path",
    });
    const inherited = Object.create(validInput) as object;
    let accessorReads = 0;
    const accessor = { moduleRegistry: registry } as Record<string, unknown>;
    Object.defineProperty(accessor, "compositionPlan", {
      enumerable: true,
      get() {
        accessorReads += 1;
        throw new Error("secret-/absolute/path");
      },
    });
    const nonEnumerable = { compositionPlan: plan } as Record<string, unknown>;
    Object.defineProperty(nonEnumerable, "moduleRegistry", {
      enumerable: false,
      value: registry,
    });
    const classInput = Object.assign(new (class ValidatorInput {})(), validInput);
    const proxy = new Proxy(validInput, {
      ownKeys() {
        throw new Error("secret-/absolute/path");
      },
    });
    const revoked = Proxy.revocable(validInput, {});
    revoked.revoke();

    for (const candidate of [
      {},
      { compositionPlan: plan },
      extra,
      symbol,
      inherited,
      accessor,
      nonEnumerable,
      [plan, registry],
      classInput,
      proxy,
      revoked.proxy,
    ]) {
      let captured: unknown;
      try {
        validateRuntimeCompositionPlan(candidate as never);
      } catch (error) {
        captured = error;
      }
      expectStableCompositionError(
        captured,
        "CAPABILITY_PLAN_INVALID",
        "composition-plan",
      );
    }
    expect(accessorReads).toBe(0);
  });

  it("preserves registry phase for MUT-003/004 and plan phase for MUT-007/008", () => {
    const canonicalRegistry = registryFromSection(FIXTURE.syntheticImplementedRegistry);
    const canonicalPlan = resolveRuntimePreset({
      request: { preset: "finite_ai_workflow", enable: [], disable: [] },
      moduleRegistry: productRegistry(canonicalRegistry),
    });
    const invalidPlan = mutablePlan(canonicalPlan);
    invalidPlan.planDigest = flipDigestLastHex(invalidPlan.planDigest);

    for (const mutantId of ["MUT-003", "MUT-004"] as const) {
      const registry = registryFromSection(FIXTURE.syntheticImplementedRegistry);
      const mutant = FIXTURE.mutants.find((candidate) => candidate.mutantId === mutantId);
      expect(mutant).toBeDefined();
      applyPreResolverMutation(mutant!.operation, registry, findHost("complete"));
      let captured: unknown;
      try {
        validateRuntimeCompositionPlan({
          compositionPlan: invalidPlan as unknown as RuntimeCompositionPlan,
          moduleRegistry: productRegistry(registry),
        });
      } catch (error) {
        captured = error;
      }
      expectStableCompositionError(
        captured,
        "CAPABILITY_REGISTRY_INVALID",
        "module-registry",
      );
    }

    for (const mutantId of ["MUT-007", "MUT-008"] as const) {
      const plan = mutablePlan(canonicalPlan);
      const mutant = FIXTURE.mutants.find((candidate) => candidate.mutantId === mutantId);
      expect(mutant).toBeDefined();
      applyPostResolverMutation(mutant!.operation, plan);
      let captured: unknown;
      try {
        validateRuntimeCompositionPlan({
          compositionPlan: plan as unknown as RuntimeCompositionPlan,
          moduleRegistry: productRegistry(canonicalRegistry),
        });
      } catch (error) {
        captured = error;
      }
      expectStableCompositionError(
        captured,
        "CAPABILITY_PLAN_INVALID",
        "composition-plan",
      );
    }
  });

  it("rejects re-signed partition, dependency, and Host requirement drift", () => {
    const registry = registryFromSection(FIXTURE.syntheticImplementedRegistry);
    const finitePlan = mutablePlan(resolveRuntimePreset({
      request: { preset: "finite_ai_workflow", enable: [], disable: [] },
      moduleRegistry: productRegistry(registry),
    }));

    const partitionDrift = clone(finitePlan);
    partitionDrift.requestedModules = partitionDrift.requestedModules
      .map((module) => module === "app-data" ? "artifact" : module)
      .sort(compareCodeUnits);
    partitionDrift.planDigest = planDigestOracle(partitionDrift);

    const dependencyDrift = mutablePlan(resolveRuntimePreset({
      request: { preset: "finite_ai_workflow", enable: ["skill"], disable: [] },
      moduleRegistry: productRegistry(registry),
    }));
    dependencyDrift.requestedModules = dependencyDrift.requestedModules
      .filter((module) => module !== "tool");
    dependencyDrift.disabledModules = [...dependencyDrift.disabledModules, "tool"]
      .sort(compareCodeUnits);
    dependencyDrift.planDigest = planDigestOracle(dependencyDrift);

    const requiredDrift = clone(finitePlan);
    requiredDrift.requiredHostCapabilities[0]!.minMinor += 1;
    requiredDrift.planDigest = planDigestOracle(requiredDrift);

    const optionalDrift = clone(finitePlan);
    optionalDrift.optionalHostCapabilities[0]!.minMinor += 1;
    optionalDrift.planDigest = planDigestOracle(optionalDrift);

    for (const candidate of [
      partitionDrift,
      dependencyDrift,
      requiredDrift,
      optionalDrift,
    ]) {
      let captured: unknown;
      try {
        validateRuntimeCompositionPlan({
          compositionPlan: candidate as unknown as RuntimeCompositionPlan,
          moduleRegistry: productRegistry(registry),
        });
      } catch (error) {
        captured = error;
      }
      expectStableCompositionError(
        captured,
        "CAPABILITY_PLAN_INVALID",
        "composition-plan",
      );
    }
  });

  it("rejects closed-shape, accessor, class, array, and Proxy attacks with stable redacted errors", () => {
    const registry = productRegistry(
      registryFromSection(FIXTURE.syntheticImplementedRegistry),
    );
    const host = productManifest(findHost("complete"));
    const validInput = {
      request: { preset: "model_only" as const, enable: [], disable: [] },
      moduleRegistry: registry,
    };

    const outerProxy = new Proxy(validInput, {
      ownKeys() {
        throw new Error("raw-proxy-secret-/absolute/path");
      },
    });
    let captured: unknown;
    try {
      resolveRuntimePreset(outerProxy);
    } catch (error) {
      captured = error;
    }
    expectStableCompositionError(captured, "CAPABILITY_PRESET_UNKNOWN", "request");

    const revoked = Proxy.revocable(validInput, {});
    revoked.revoke();
    captured = undefined;
    try {
      resolveRuntimePreset(revoked.proxy);
    } catch (error) {
      captured = error;
    }
    expectStableCompositionError(captured, "CAPABILITY_PRESET_UNKNOWN", "request");

    let accessorReads = 0;
    const accessorRequest = { enable: [] as string[], disable: [] as string[] };
    Object.defineProperty(accessorRequest, "preset", {
      enumerable: true,
      get() {
        accessorReads += 1;
        throw new Error("raw-accessor-secret");
      },
    });
    captured = undefined;
    try {
      resolveRuntimePreset({
        request: accessorRequest as unknown as RuntimePresetRequest,
        moduleRegistry: registry,
      });
    } catch (error) {
      captured = error;
    }
    expect(accessorReads).toBe(0);
    expectStableCompositionError(captured, "CAPABILITY_PRESET_UNKNOWN", "request");

    for (const request of [
      [],
      new (class RequestClass {
        preset = "model_only";
        enable: string[] = [];
        disable: string[] = [];
      })(),
      Object.create({ preset: "model_only", enable: [], disable: [] }),
      { preset: "model_only", enable: undefined, disable: [] },
      { preset: "model_only", enable: null, disable: [] },
    ]) {
      captured = undefined;
      try {
        resolveRuntimePreset({ request, moduleRegistry: registry } as never);
      } catch (error) {
        captured = error;
      }
      const expectedCode = Array.isArray(request) || Object.getPrototypeOf(request) !== Object.prototype
        ? "CAPABILITY_PRESET_UNKNOWN"
        : "CAPABILITY_MODULE_UNKNOWN";
      expectStableCompositionError(captured, expectedCode, "request");
    }

    const registryProxy = new Proxy(registry, {
      ownKeys() {
        throw new Error("raw-registry-secret");
      },
    });
    captured = undefined;
    try {
      resolveRuntimePreset({
        request: { preset: "model_only", enable: [], disable: [] },
        moduleRegistry: registryProxy,
      });
    } catch (error) {
      captured = error;
    }
    expectStableCompositionError(captured, "CAPABILITY_REGISTRY_INVALID", "module-registry");

    const descriptorExtra = registryFromSection(FIXTURE.syntheticImplementedRegistry);
    const extraModel = requireDescriptor(descriptorExtra, "model") as DescriptorFixture & {
      unexpected?: string;
    };
    extraModel.unexpected = "injected";

    const descriptorSymbol = registryFromSection(FIXTURE.syntheticImplementedRegistry);
    Object.defineProperty(requireDescriptor(descriptorSymbol, "model"), Symbol("injected"), {
      enumerable: true,
      value: "injected",
    });

    let descriptorAccessorReads = 0;
    const descriptorAccessor = registryFromSection(FIXTURE.syntheticImplementedRegistry);
    Object.defineProperty(requireDescriptor(descriptorAccessor, "model"), "implementationFingerprint", {
      configurable: true,
      enumerable: true,
      get() {
        descriptorAccessorReads += 1;
        throw new Error("raw-descriptor-secret");
      },
    });

    const descriptorClass = registryFromSection(FIXTURE.syntheticImplementedRegistry);
    class DescriptorClass {}
    const classIndex = descriptorClass.descriptors.findIndex(({ module }) => module === "model");
    descriptorClass.descriptors[classIndex] = Object.assign(
      new DescriptorClass(),
      clone(requireDescriptor(descriptorClass, "model")),
    ) as DescriptorFixture;

    const descriptorArray = registryFromSection(FIXTURE.syntheticImplementedRegistry);
    const arrayIndex = descriptorArray.descriptors.findIndex(({ module }) => module === "model");
    descriptorArray.descriptors[arrayIndex] = [] as unknown as DescriptorFixture;

    const descriptorRevoked = registryFromSection(FIXTURE.syntheticImplementedRegistry);
    const revokedIndex = descriptorRevoked.descriptors.findIndex(({ module }) => module === "model");
    const revokedDescriptor = Proxy.revocable(requireDescriptor(descriptorRevoked, "model"), {});
    revokedDescriptor.revoke();
    descriptorRevoked.descriptors[revokedIndex] = revokedDescriptor.proxy;

    for (const candidate of [
      descriptorExtra,
      descriptorSymbol,
      descriptorAccessor,
      descriptorClass,
      descriptorArray,
      descriptorRevoked,
    ]) {
      captured = undefined;
      try {
        resolveRuntimePreset({
          request: { preset: "model_only", enable: [], disable: [] },
          moduleRegistry: productRegistry(candidate),
        });
      } catch (error) {
        captured = error;
      }
      expectStableCompositionError(
        captured,
        "CAPABILITY_REGISTRY_INVALID",
        "module-registry",
      );
    }
    expect(descriptorAccessorReads).toBe(0);

    const plan = resolveRuntimePreset(validInput);
    const planProxy = new Proxy(plan, {
      ownKeys() {
        throw new Error("raw-plan-secret");
      },
    });
    captured = undefined;
    try {
      createRuntimeCapabilityTruth({
        compositionPlan: planProxy,
        moduleRegistry: registry,
        hostManifest: host,
      });
    } catch (error) {
      captured = error;
    }
    expectStableCompositionError(captured, "CAPABILITY_PLAN_INVALID", "composition-plan");

    const hostProxy = new Proxy(host, {
      ownKeys() {
        throw new Error("raw-host-secret");
      },
    });
    captured = undefined;
    try {
      createRuntimeCapabilityTruth({
        compositionPlan: plan,
        moduleRegistry: registry,
        hostManifest: hostProxy,
      });
    } catch (error) {
      captured = error;
    }
    expectStableCompositionError(captured, "CAPABILITY_TRUTH_INVALID", "host-manifest");

    const truthOuterProxy = new Proxy({
      compositionPlan: plan,
      moduleRegistry: registry,
      hostManifest: host,
    }, {
      ownKeys() {
        throw new Error("raw-truth-outer-secret");
      },
    });
    captured = undefined;
    try {
      createRuntimeCapabilityTruth(truthOuterProxy);
    } catch (error) {
      captured = error;
    }
    expectStableCompositionError(captured, "CAPABILITY_TRUTH_INVALID", "truth");
  });

  it("keeps validateRuntimeCompositionPlan source-internal and public API unchanged", () => {
    expect(Object.keys(presetSourceValues).sort(compareCodeUnits)).toEqual([
      "CapabilityCompositionError",
      "getCurrentRuntimeModuleRegistrySnapshot",
      "resolveRuntimePreset",
    ]);
    expect(Object.keys(truthSourceValues).sort(compareCodeUnits)).toEqual([
      "createCurrentRuntimeCapabilityTruth",
      "createRuntimeCapabilityTruth",
      "validateRuntimeCompositionPlan",
    ]);

    const packageJsonSource = readFileSync(PACKAGE_JSON_URL, "utf8");
    const packageJson = JSON.parse(packageJsonSource) as {
      name: string;
      exports: Record<string, unknown>;
    };
    const packageInfoSource = readFileSync(PACKAGE_INFO_URL, "utf8");
    const exportManifestSource = readFileSync(EXPORT_MANIFEST_URL, "utf8");
    const exportManifest = JSON.parse(exportManifestSource) as {
      packageName: string;
      exports: Array<{ specifier: string }>;
    };
    const apiReportSource = readFileSync(API_REPORT_URL, "utf8");
    const truthSource = readFileSync(CAPABILITY_TRUTH_SOURCE_URL, "utf8");
    const validatorStart = truthSource.indexOf(
      "export function validateRuntimeCompositionPlan",
    );
    const truthStart = truthSource.indexOf(
      "export function createRuntimeCapabilityTruth",
      validatorStart,
    );
    expect(validatorStart).toBeGreaterThanOrEqual(0);
    expect(truthStart).toBeGreaterThan(validatorStart);
    const validatorSource = truthSource.slice(validatorStart, truthStart);
    expect(validatorSource).not.toContain("validateHostManifest");
    expect(validatorSource).not.toContain("hostManifest");

    expect(packageJson.name).toBe("@prologue/sdk");
    expect(exportManifest.packageName).toBe("@prologue/sdk");
    expect(Object.keys(packageJson.exports)).not.toContain("./composition");
    expect(Object.keys(packageJson.exports)).not.toContain("./capability-presets");
    expect(exportManifest.exports.map(({ specifier }) => specifier)).not.toContain(
      "@prologue/sdk/composition",
    );
    expect(packageInfoSource).not.toContain("capability-presets");
    expect(packageInfoSource).not.toContain("capability-truth");
    expect(packageInfoSource).not.toContain("createRuntimeCapabilityTruth");
    expect(packageInfoSource).not.toContain("resolveRuntimePreset");
    expect(packageJsonSource).not.toContain("validateRuntimeCompositionPlan");
    expect(exportManifestSource).not.toContain("validateRuntimeCompositionPlan");
    expect(packageInfoSource).not.toContain("validateRuntimeCompositionPlan");
    expect(apiReportSource).not.toContain("validateRuntimeCompositionPlan");
  });
});

import type { ExactRef, OwnerScope } from "../../../kernel/identity.js";
import {
  assertExpectedSession,
  assertFactoryOwner,
  assertFrozenCommandKeyRelation,
  assertRequirementMatch,
  computeCapabilityContextDigestFromInput,
  computeCapabilityContextDigestFromReceipt,
  copyResolutionReceipt,
  createModelResolutionError,
  decodeModelResolutionReadByCommandKeyResult,
  extractFrozenResolutionFacts,
  finalizeResolutionError,
  historicalResolveInputFor,
  inspectCredentialOrThrow,
  mapAttachmentError,
  mapModelLookupError,
  mapPurposeLookupError,
  parseModelResolutionReceipt,
  parseReplayModelResolutionByKeyInput,
  parseResolveModelInput,
  projectResolutionReceipt,
  purposeCatalogRefFromBinding,
  type ModelResolutionCommandKeyCommand,
  type ModelResolutionReceiptV1,
  type ModelResolutionService,
  type ModelResolvedUseV1,
  type ReplayModelResolutionByKeyInputV1,
  type ReplayModelResolutionByKeyResultV1,
  type ResolveModelInputV1,
} from "../domain/resolution.js";
import {
  projectModelSnapshot,
  type ModelSnapshot,
} from "../domain/model.js";
import type { ModelAdminService } from "./model-admin.js";
import type { ProviderAdapterRegistry } from "../ports/provider-adapter-registry.js";
import type {
  ModelResolutionCredentialPort,
  ModelResolutionFreezeInput,
  ModelResolutionFreezePort,
  ModelResolutionFrozenReceipt,
  ModelResolutionFrozenUse,
  ModelResolutionReadBundleInput,
  ModelResolutionReadByCommandKeyInput,
} from "../ports/model-resolution.js";

type ModelsPort = Pick<ModelAdminService, "get" | "getPurposeBinding">;
type CredentialsPort = ModelResolutionCredentialPort;
type FreezePort = ModelResolutionFreezePort;
type AttachmentsPort = Pick<ProviderAdapterRegistry, "resolveUseLease">;

const FACTORY_REQUIRED = ["owner", "models", "credentials", "freeze", "attachments"] as const;
const FACTORY_ALLOWED = ["owner", "models", "credentials", "freeze", "attachments", "expectedSessionRef"] as const;
const MODEL_KEYS = ["get", "getPurposeBinding"] as const;
const CREDENTIAL_KEYS = ["inspect"] as const;
const FREEZE_KEYS = ["freeze", "readBundle", "readByCommandKey", "resolveForUse"] as const;
const ATTACHMENT_KEYS = ["resolveUseLease"] as const;

type PreparedFactory = Readonly<{
  owner: OwnerScope;
  get: ModelsPort["get"];
  getPurposeBinding: ModelsPort["getPurposeBinding"];
  inspect: CredentialsPort["inspect"];
  freeze: FreezePort["freeze"];
  readBundle: FreezePort["readBundle"];
  readByCommandKey: FreezePort["readByCommandKey"];
  resolveForUse: FreezePort["resolveForUse"];
  resolveUseLease: AttachmentsPort["resolveUseLease"];
  expectedSessionRef?: ExactRef<"session">;
}>;

function invalid(): never {
  throw createModelResolutionError("MODEL_INPUT_INVALID");
}

function readDataMember(input: unknown, key: string): unknown {
  if ((typeof input !== "object" || input === null) && typeof input !== "function") return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (descriptor && "value" in descriptor) return descriptor.value;
    return Reflect.get(input as object, key);
  } catch {
    return undefined;
  }
}

function readExactObject(
  input: unknown,
  allowed: readonly string[],
  required: readonly string[],
): Record<string, unknown> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return invalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return invalid();
    const keys = Reflect.ownKeys(input);
    for (const key of keys) {
      if (typeof key !== "string" || !allowed.includes(key)) return invalid();
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (
        !descriptor || !("value" in descriptor) || descriptor.enumerable !== true ||
        descriptor.value === undefined
      ) return invalid();
    }
    for (const key of required) {
      if (!Object.prototype.hasOwnProperty.call(input, key)) return invalid();
    }
    const copy: Record<string, unknown> = {};
    for (const key of allowed) {
      if (Object.prototype.hasOwnProperty.call(input, key)) {
        copy[key] = (input as Record<string, unknown>)[key];
      }
    }
    return copy;
  } catch {
    return invalid();
  }
}

function prepareFactory(input: unknown): PreparedFactory {
  const values = readExactObject(input, FACTORY_ALLOWED, FACTORY_REQUIRED);
  const owner = assertFactoryOwner(values.owner);
  const models = values.models;
  const credentials = values.credentials;
  const freeze = values.freeze;
  const attachments = values.attachments;
  const get = readDataMember(models, "get");
  const getPurposeBinding = readDataMember(models, "getPurposeBinding");
  const inspect = readDataMember(credentials, "inspect");
  const freezeFn = readDataMember(freeze, "freeze");
  const readBundle = readDataMember(freeze, "readBundle");
  const readByCommandKey = readDataMember(freeze, "readByCommandKey");
  const resolveForUse = readDataMember(freeze, "resolveForUse");
  const resolveUseLease = readDataMember(attachments, "resolveUseLease");
  if (
    typeof get !== "function" || typeof getPurposeBinding !== "function" ||
    typeof inspect !== "function" || typeof freezeFn !== "function" ||
    typeof readBundle !== "function" || typeof readByCommandKey !== "function" ||
    typeof resolveForUse !== "function" || typeof resolveUseLease !== "function"
  ) return invalid();
  const prepared: {
    owner: OwnerScope;
    get: ModelsPort["get"];
    getPurposeBinding: ModelsPort["getPurposeBinding"];
    inspect: CredentialsPort["inspect"];
    freeze: FreezePort["freeze"];
    readBundle: FreezePort["readBundle"];
    readByCommandKey: FreezePort["readByCommandKey"];
    resolveForUse: FreezePort["resolveForUse"];
    resolveUseLease: AttachmentsPort["resolveUseLease"];
    expectedSessionRef?: ExactRef<"session">;
  } = {
    owner,
    get: get.bind(models) as ModelsPort["get"],
    getPurposeBinding: getPurposeBinding.bind(models) as ModelsPort["getPurposeBinding"],
    inspect: inspect.bind(credentials) as CredentialsPort["inspect"],
    freeze: freezeFn.bind(freeze) as FreezePort["freeze"],
    readBundle: readBundle.bind(freeze) as FreezePort["readBundle"],
    readByCommandKey: readByCommandKey.bind(freeze) as FreezePort["readByCommandKey"],
    resolveForUse: resolveForUse.bind(freeze) as FreezePort["resolveForUse"],
    resolveUseLease: resolveUseLease.bind(attachments) as AttachmentsPort["resolveUseLease"],
  };
  if (Object.prototype.hasOwnProperty.call(values, "expectedSessionRef")) {
    try {
      prepared.expectedSessionRef = Object.freeze({
        kind: "session" as const,
        id: (values.expectedSessionRef as ExactRef<"session">).id,
        revision: (values.expectedSessionRef as ExactRef<"session">).revision,
      });
      if (
        prepared.expectedSessionRef.kind !== "session" ||
        typeof prepared.expectedSessionRef.id !== "string" ||
        !Number.isInteger(prepared.expectedSessionRef.revision)
      ) return invalid();
    } catch {
      return invalid();
    }
  }
  void MODEL_KEYS;
  void CREDENTIAL_KEYS;
  void FREEZE_KEYS;
  void ATTACHMENT_KEYS;
  return Object.freeze(prepared);
}

function freezeInputFor(
  parsed: ResolveModelInputV1,
  resources: readonly Readonly<{
    ref: ExactRef<"model">;
    expectedFingerprint: `sha256:${string}`;
  }>[],
  capabilityContextDigest: `sha256:${string}`,
): ModelResolutionFreezeInput {
  if (parsed.operationRef !== undefined) {
    return Object.freeze({
      sessionRef: parsed.sessionRef,
      operationRef: parsed.operationRef,
      resources,
      capabilityContextDigest,
      idempotencyKey: parsed.idempotencyKey,
    });
  }
  return Object.freeze({
    sessionRef: parsed.sessionRef,
    resources,
    capabilityContextDigest,
    idempotencyKey: parsed.idempotencyKey,
  });
}

function readBundleInputFor(
  receipt: ModelResolutionReceiptV1,
  capabilityContextDigest: `sha256:${string}`,
): ModelResolutionReadBundleInput {
  if (receipt.operationRef !== undefined) {
    return Object.freeze({
      bundleRef: receipt.frozenBundleRef,
      expectedReceiptDigest: receipt.frozenBundleReceiptDigest,
      sessionRef: receipt.sessionRef,
      operationRef: receipt.operationRef,
      capabilityContextDigest,
    });
  }
  return Object.freeze({
    bundleRef: receipt.frozenBundleRef,
    expectedReceiptDigest: receipt.frozenBundleReceiptDigest,
    sessionRef: receipt.sessionRef,
    capabilityContextDigest,
  });
}

export function createModelResolutionService(input: Readonly<{
  owner: OwnerScope;
  models: ModelsPort;
  credentials: CredentialsPort;
  freeze: FreezePort;
  attachments: AttachmentsPort;
  expectedSessionRef?: ExactRef<"session">;
}>): ModelResolutionService {
  const factory = prepareFactory(input);

  const commandKeyPortInput = (
    command: ModelResolutionCommandKeyCommand,
  ): ModelResolutionReadByCommandKeyInput => Object.freeze({
    sessionRef: command.sessionRef,
    operationRef: command.operationRef,
    selection: command.selection,
    requiredCapabilities: command.requiredCapabilities,
    idempotencyKey: command.idempotencyKey,
  });

  const resolveFromCurrentCatalog = async (
    parsed: ResolveModelInputV1,
  ): Promise<ModelResolutionReceiptV1> => {
    const capabilityContextDigest = computeCapabilityContextDigestFromInput(parsed);
    const resources: Array<Readonly<{
      ref: ExactRef<"model">;
      expectedFingerprint: `sha256:${string}`;
    }>> = [];
    if (parsed.selection.kind === "exact") {
      let snapshot: ModelSnapshot;
      try {
        snapshot = await factory.get(parsed.selection.modelRef);
      } catch (error) {
        return mapModelLookupError(error);
      }
      resources.push(Object.freeze({
        ref: Object.freeze({
          kind: snapshot.ref.kind,
          id: snapshot.ref.id,
          revision: snapshot.ref.revision,
        }),
        expectedFingerprint: snapshot.fingerprint,
      }));
    } else {
      let binding;
      try {
        binding = await factory.getPurposeBinding(parsed.selection.purpose);
      } catch (error) {
        return mapPurposeLookupError(error);
      }
      let snapshot: ModelSnapshot;
      try {
        snapshot = await factory.get(binding.modelRef);
      } catch (error) {
        return mapModelLookupError(error);
      }
      resources.push(Object.freeze({
        ref: purposeCatalogRefFromBinding(binding),
        expectedFingerprint: binding.catalogFingerprint,
      }));
      resources.push(Object.freeze({
        ref: Object.freeze({
          kind: snapshot.ref.kind,
          id: snapshot.ref.id,
          revision: snapshot.ref.revision,
        }),
        expectedFingerprint: snapshot.fingerprint,
      }));
    }
    const bundle = await factory.freeze(
      freezeInputFor(parsed, Object.freeze(resources), capabilityContextDigest),
    );
    const facts = extractFrozenResolutionFacts(bundle, parsed);
    const credential = await factory.inspect(facts.binding.credentialRef);
    inspectCredentialOrThrow(credential, facts.binding.providerId);
    assertRequirementMatch(
      parsed.requiredCapabilities,
      facts.model.capabilities,
      facts.binding.descriptor,
    );
    return projectResolutionReceipt({
      resolveInput: parsed,
      facts,
      bundle,
    });
  };

  const projectPresentReceipt = (
    command: ModelResolutionCommandKeyCommand,
    decoded: ReturnType<typeof decodeModelResolutionReadByCommandKeyResult> & { kind: "present" },
  ): ModelResolutionReceiptV1 => {
    assertFrozenCommandKeyRelation(command, decoded, "RECONCILIATION_REQUIRED");
    const historicalInput = historicalResolveInputFor(command, decoded);
    const facts = extractFrozenResolutionFacts(decoded.bundle, historicalInput);
    assertRequirementMatch(
      command.requiredCapabilities,
      facts.model.capabilities,
      facts.binding.descriptor,
    );
    return projectResolutionReceipt({
      resolveInput: historicalInput,
      facts,
      bundle: decoded.bundle,
    });
  };

  const readCommandKeyOnce = async (command: ModelResolutionCommandKeyCommand) => {
    const raw = await factory.readByCommandKey(commandKeyPortInput(command));
    return decodeModelResolutionReadByCommandKeyResult(raw);
  };

  const resolve = async (rawInput: ResolveModelInputV1): Promise<ModelResolutionReceiptV1> => {
    try {
      const parsed = parseResolveModelInput(rawInput);
      assertExpectedSession(parsed, factory.expectedSessionRef);
      if (parsed.operationRef === undefined) {
        return resolveFromCurrentCatalog(parsed);
      }
      const command: ModelResolutionCommandKeyCommand = Object.freeze({
        sessionRef: parsed.sessionRef,
        operationRef: parsed.operationRef,
        selection: parsed.selection,
        requiredCapabilities: parsed.requiredCapabilities,
        idempotencyKey: parsed.idempotencyKey,
      });
      const decoded = await readCommandKeyOnce(command);
      if (decoded.kind === "present") {
        const historicalInput = historicalResolveInputFor(command, decoded);
        assertFrozenCommandKeyRelation(command, decoded, "RECONCILIATION_REQUIRED");
        const facts = extractFrozenResolutionFacts(decoded.bundle, historicalInput);
        const credential = await factory.inspect(facts.binding.credentialRef);
        inspectCredentialOrThrow(credential, facts.binding.providerId);
        assertRequirementMatch(
          parsed.requiredCapabilities,
          facts.model.capabilities,
          facts.binding.descriptor,
        );
        return projectResolutionReceipt({
          resolveInput: historicalInput,
          facts,
          bundle: decoded.bundle,
        });
      }
      return resolveFromCurrentCatalog(parsed);
    } catch (error) {
      return finalizeResolutionError(error);
    }
  };

  const replayByKey = async (
    rawInput: ReplayModelResolutionByKeyInputV1,
  ): Promise<ReplayModelResolutionByKeyResultV1> => {
    try {
      const parsed = parseReplayModelResolutionByKeyInput(rawInput);
      assertExpectedSession(parsed, factory.expectedSessionRef);
      const command: ModelResolutionCommandKeyCommand = Object.freeze({
        sessionRef: parsed.sessionRef,
        operationRef: parsed.operationRef,
        selection: parsed.selection,
        requiredCapabilities: parsed.requiredCapabilities,
        idempotencyKey: parsed.idempotencyKey,
      });
      const decoded = await readCommandKeyOnce(command);
      if (decoded.kind === "absent") {
        return Object.freeze({ kind: "absent" as const });
      }
      const receipt = projectPresentReceipt(command, decoded);
      return Object.freeze({
        kind: "present" as const,
        receipt: copyResolutionReceipt(receipt),
      });
    } catch (error) {
      return finalizeResolutionError(error);
    }
  };

  const prepareUse = async (rawReceipt: ModelResolutionReceiptV1): Promise<ModelResolvedUseV1> => {
    try {
      const receipt = parseModelResolutionReceipt(rawReceipt);
      const capabilityContextDigest = computeCapabilityContextDigestFromReceipt(receipt);
      try {
        await factory.readBundle(readBundleInputFor(receipt, capabilityContextDigest));
      } catch (error) {
        throw error;
      }
      let modelLease: ModelResolutionFrozenUse;
      try {
        modelLease = receipt.operationRef !== undefined
          ? await factory.resolveForUse(Object.freeze({
            bundleRef: receipt.frozenBundleRef,
            expectedReceiptDigest: receipt.frozenBundleReceiptDigest,
            sessionRef: receipt.sessionRef,
            operationRef: receipt.operationRef,
            resourceRef: receipt.modelRef,
            capabilityContextDigest,
          }))
          : await factory.resolveForUse(Object.freeze({
            bundleRef: receipt.frozenBundleRef,
            expectedReceiptDigest: receipt.frozenBundleReceiptDigest,
            sessionRef: receipt.sessionRef,
            resourceRef: receipt.modelRef,
            capabilityContextDigest,
          }));
      } catch (error) {
        throw error;
      }
      let frozenModel: ModelSnapshot;
      try {
        frozenModel = projectModelSnapshot(modelLease.snapshot);
      } catch {
        throw createModelResolutionError("RECONCILIATION_REQUIRED");
      }
      if (
        frozenModel.ref.id !== receipt.modelRef.id ||
        frozenModel.ref.revision !== receipt.modelRef.revision ||
        frozenModel.fingerprint !== receipt.modelFingerprint ||
        frozenModel.provider.descriptor.providerId !== receipt.providerId ||
        frozenModel.credentialRef.id !== receipt.credentialRef.id ||
        frozenModel.credentialRef.revision !== receipt.credentialRef.revision
      ) {
        throw createModelResolutionError("RECONCILIATION_REQUIRED");
      }
      let providerUseLease;
      try {
        providerUseLease = factory.resolveUseLease({
          descriptor: frozenModel.provider.descriptor,
          expectedDescriptorDigest: frozenModel.provider.descriptorDigest,
        });
      } catch (error) {
        return mapAttachmentError(error);
      }
      return Object.freeze({
        schemaVersion: 1 as const,
        receipt: copyResolutionReceipt(receipt),
        frozenModel,
        modelUseDigest: modelLease.useDigest,
        providerLeaseDigest: providerUseLease.leaseDigest,
        providerUseLease,
      });
    } catch (error) {
      return finalizeResolutionError(error);
    }
  };

  return Object.freeze({ resolve, replayByKey, prepareUse });
}

export type { ModelResolutionService, ModelResolvedUseV1 };

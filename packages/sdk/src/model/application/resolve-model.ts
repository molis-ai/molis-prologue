import type { ExactRef, OwnerScope } from "../../kernel/identity.js";
import type {
  AdminFreezeService,
  FreezeExactInput,
  FrozenResourceReceipt,
  FrozenResourceUseLease,
  ReadFrozenBundleInput,
} from "../../kernel/admin/freeze-service.js";
import type { CredentialAdminService } from "../application/credential-admin.js";
import type { ModelAdminService } from "./model-admin.js";
import type { ProviderAdapterRegistry } from "./provider-adapter-registry.js";
import {
  assertExpectedSession,
  assertFactoryOwner,
  assertRequirementMatch,
  computeCapabilityContextDigestFromInput,
  computeCapabilityContextDigestFromReceipt,
  copyResolutionReceipt,
  createModelResolutionError,
  extractFrozenResolutionFacts,
  finalizeResolutionError,
  inspectCredentialOrThrow,
  mapAttachmentError,
  mapFreezeError,
  mapInspectError,
  mapModelLookupError,
  mapPurposeLookupError,
  parseModelResolutionReceipt,
  parseResolveModelInput,
  projectResolutionReceipt,
  purposeCatalogRefFromBinding,
  type ModelResolutionReceiptV1,
  type ModelResolutionService,
  type ModelResolvedUseV1,
  type ResolveModelInputV1,
} from "../domain/resolution.js";
import {
  projectModelSnapshot,
  type ModelCatalogDefinitionV1,
  type ModelSnapshot,
} from "../domain/model.js";

type ModelsPort = Pick<ModelAdminService, "get" | "getPurposeBinding">;
type CredentialsPort = Pick<CredentialAdminService, "inspect">;
type FreezePort = AdminFreezeService<"model", ModelCatalogDefinitionV1>;
type AttachmentsPort = Pick<ProviderAdapterRegistry, "resolveUseLease">;

const FACTORY_REQUIRED = ["owner", "models", "credentials", "freeze", "attachments"] as const;
const FACTORY_ALLOWED = ["owner", "models", "credentials", "freeze", "attachments", "expectedSessionRef"] as const;
const MODEL_KEYS = ["get", "getPurposeBinding"] as const;
const CREDENTIAL_KEYS = ["inspect"] as const;
const FREEZE_KEYS = ["freeze", "readBundle", "resolveForUse"] as const;
const ATTACHMENT_KEYS = ["resolveUseLease"] as const;

type PreparedFactory = Readonly<{
  owner: OwnerScope;
  get: ModelsPort["get"];
  getPurposeBinding: ModelsPort["getPurposeBinding"];
  inspect: CredentialsPort["inspect"];
  freeze: FreezePort["freeze"];
  readBundle: FreezePort["readBundle"];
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
  const resolveForUse = readDataMember(freeze, "resolveForUse");
  const resolveUseLease = readDataMember(attachments, "resolveUseLease");
  if (
    typeof get !== "function" || typeof getPurposeBinding !== "function" ||
    typeof inspect !== "function" || typeof freezeFn !== "function" ||
    typeof readBundle !== "function" || typeof resolveForUse !== "function" ||
    typeof resolveUseLease !== "function"
  ) return invalid();
  const prepared: {
    owner: OwnerScope;
    get: ModelsPort["get"];
    getPurposeBinding: ModelsPort["getPurposeBinding"];
    inspect: CredentialsPort["inspect"];
    freeze: FreezePort["freeze"];
    readBundle: FreezePort["readBundle"];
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
): FreezeExactInput<"model"> {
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
): ReadFrozenBundleInput {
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

  const resolve = async (rawInput: ResolveModelInputV1): Promise<ModelResolutionReceiptV1> => {
    try {
      const parsed = parseResolveModelInput(rawInput);
      assertExpectedSession(parsed, factory.expectedSessionRef);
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
      let bundle: FrozenResourceReceipt<"model", ModelCatalogDefinitionV1>;
      try {
        bundle = await factory.freeze(freezeInputFor(parsed, Object.freeze(resources), capabilityContextDigest));
      } catch (error) {
        return mapFreezeError(error);
      }
      const facts = extractFrozenResolutionFacts(bundle, parsed);
      let credential;
      try {
        credential = await factory.inspect(facts.binding.credentialRef);
      } catch (error) {
        return mapInspectError(error);
      }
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
        return mapFreezeError(error);
      }
      let modelLease: FrozenResourceUseLease<"model", ModelCatalogDefinitionV1>;
      try {
        modelLease = receipt.operationRef !== undefined
          ? await factory.resolveForUse({
            bundleRef: receipt.frozenBundleRef,
            expectedReceiptDigest: receipt.frozenBundleReceiptDigest,
            sessionRef: receipt.sessionRef,
            operationRef: receipt.operationRef,
            resourceRef: receipt.modelRef,
            capabilityContextDigest,
          })
          : await factory.resolveForUse({
            bundleRef: receipt.frozenBundleRef,
            expectedReceiptDigest: receipt.frozenBundleReceiptDigest,
            sessionRef: receipt.sessionRef,
            resourceRef: receipt.modelRef,
            capabilityContextDigest,
          });
      } catch (error) {
        return mapFreezeError(error);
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

  return Object.freeze({ resolve, prepareUse });
}

export type { ModelResolutionService, ModelResolvedUseV1 };

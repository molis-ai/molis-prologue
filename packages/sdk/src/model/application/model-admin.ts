import type { ExactRef } from "../../kernel/identity.js";
import type { AdminMutationReceipt } from "../../kernel/admin/mutation-service.js";
import {
  createModelAdminError,
  mapModelAdminError,
  parseBindModelPurposeInput,
  parseClearModelPurposeBindingInput,
  parseModelCatalogFilter,
  parseModelCatalogSummary,
  parseModelCreateInput,
  parseModelDeleteInput,
  parseModelListInput,
  parseModelUpdateInput,
  projectModelDeleteReceipt,
  projectModelMutationReceipt,
  projectModelSnapshot,
  projectPurposeBindingReceipt,
  purposeBindingSnapshot,
  validateModelPublicRef,
  validateModelPurpose,
  type ModelCatalogDefinitionV1,
  type ModelCatalogSummaryV1,
  type BindModelPurposeInput,
  type ClearModelPurposeBindingInput,
  type ModelCreateInput,
  type ModelDeleteInput,
  type ModelDeleteReceipt,
  type ModelListInput,
  type ModelMutationReceipt,
  type ModelPurposeBindingReceipt,
  type ModelPurposeBindingSnapshot,
  type ModelSnapshot,
  type ModelUpdateInput,
} from "../domain/model.js";
import type { ModelCatalogAdminPort } from "../ports/model-admin.js";

type ModelCatalogListPage = Awaited<
  ReturnType<ModelCatalogAdminPort["list"]>
>;

type ModelListPage = Readonly<{
  items: readonly ModelSnapshot[];
  snapshotDigest: string;
  nextCursor?: string;
}>;

export interface ModelAdminService {
  create(input: ModelCreateInput): Promise<ModelMutationReceipt>;
  update(input: ModelUpdateInput): Promise<ModelMutationReceipt>;
  delete(input: ModelDeleteInput): Promise<ModelDeleteReceipt>;
  get(ref: ExactRef<"model">): Promise<ModelSnapshot>;
  list(input: ModelListInput): Promise<ModelListPage>;
  getPurposeBinding(purpose: string): Promise<ModelPurposeBindingSnapshot>;
  bindPurpose(input: BindModelPurposeInput): Promise<ModelPurposeBindingReceipt>;
  clearPurposeBinding(input: ClearModelPurposeBindingInput): Promise<ModelPurposeBindingReceipt>;
}

const PURPOSE_CATALOG_ID = "model-purpose-bindings";

function inputInvalid(): never {
  throw createModelAdminError("MODEL_INPUT_INVALID");
}

function exactFactoryInput(input: unknown): ModelCatalogAdminPort {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return inputInvalid();
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype) return inputInvalid();
    const keys = Reflect.ownKeys(input);
    if (keys.length !== 1 || keys[0] !== "admin") return inputInvalid();
    const descriptor = Object.getOwnPropertyDescriptor(input, "admin");
    if (
      !descriptor || !("value" in descriptor) || descriptor.enumerable !== true ||
      descriptor.get !== undefined || descriptor.set !== undefined ||
      descriptor.value === undefined || typeof descriptor.value !== "object" ||
      descriptor.value === null
    ) return inputInvalid();
    const admin = descriptor.value as ModelCatalogAdminPort;
    if (
      typeof admin.create !== "function" ||
      typeof admin.update !== "function" ||
      typeof admin.delete !== "function" ||
      typeof admin.get !== "function" ||
      typeof admin.list !== "function"
    ) return inputInvalid();
    return admin;
  } catch {
    return inputInvalid();
  }
}

function purposeCatalogRef(revision: number): ExactRef<"model"> {
  return Object.freeze({ kind: "model", id: PURPOSE_CATALOG_ID, revision });
}

function purposeCatalogDefinition(
  purpose: string,
  modelRef: ExactRef<"model">,
): ModelCatalogDefinitionV1 {
  return Object.freeze({
    schemaVersion: 1 as const,
    entryType: "purpose_catalog" as const,
    bindings: Object.freeze([Object.freeze({
      purpose,
      modelRef: Object.freeze({ kind: modelRef.kind, id: modelRef.id, revision: modelRef.revision }),
    })]),
  });
}

const PURPOSE_PAGE_DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/;

function closedPurposePageItems(input: unknown): readonly unknown[] | undefined {
  if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype) return undefined;
  const lengthDescriptor = Object.getOwnPropertyDescriptor(input, "length");
  if (
    !lengthDescriptor || !("value" in lengthDescriptor) ||
    !Number.isInteger(lengthDescriptor.value) || lengthDescriptor.value < 0 || lengthDescriptor.value > 1 ||
    lengthDescriptor.enumerable !== false
  ) return undefined;
  const length = lengthDescriptor.value as number;
  const keys = Reflect.ownKeys(input);
  if (keys.length !== length + 1 || !keys.includes("length")) return undefined;
  const items: unknown[] = [];
  for (let index = 0; index < length; index += 1) {
    const key = String(index);
    if (!keys.includes(key)) return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) return undefined;
    items.push(descriptor.value);
  }
  return Object.freeze(items);
}

function purposeSummaryFromPage(
  page: ModelCatalogListPage,
): Extract<ModelCatalogSummaryV1, { entryType: "purpose_catalog" }>["purposeCatalog"] | null {
  try {
    if (typeof page !== "object" || page === null || Object.getPrototypeOf(page) !== Object.prototype) {
      throw createModelAdminError("RECONCILIATION_REQUIRED");
    }
    const keys = Reflect.ownKeys(page);
    if (
      keys.length !== 2 || !keys.includes("items") || !keys.includes("snapshotDigest") ||
      keys.some((key) => typeof key !== "string")
    ) throw createModelAdminError("RECONCILIATION_REQUIRED");
    const itemsDescriptor = Object.getOwnPropertyDescriptor(page, "items");
    const digestDescriptor = Object.getOwnPropertyDescriptor(page, "snapshotDigest");
    if (
      !itemsDescriptor || !("value" in itemsDescriptor) || itemsDescriptor.enumerable !== true ||
      !digestDescriptor || !("value" in digestDescriptor) || digestDescriptor.enumerable !== true ||
      typeof digestDescriptor.value !== "string" || !PURPOSE_PAGE_DIGEST_PATTERN.test(digestDescriptor.value)
    ) throw createModelAdminError("RECONCILIATION_REQUIRED");
    const items = closedPurposePageItems(itemsDescriptor.value);
    if (!items) throw createModelAdminError("RECONCILIATION_REQUIRED");
    if (items.length === 0) return null;
    const summary = parseModelCatalogSummary(items[0]);
    if (summary.entryType !== "purpose_catalog") throw createModelAdminError("RECONCILIATION_REQUIRED");
    if (summary.purposeCatalog.ref.id !== PURPOSE_CATALOG_ID) throw createModelAdminError("RECONCILIATION_REQUIRED");
    return summary.purposeCatalog;
  } catch {
    throw createModelAdminError("RECONCILIATION_REQUIRED");
  }
}

function projectModelListPage(page: ModelCatalogListPage): ModelListPage {
  try {
    if (
      typeof page !== "object" ||
      page === null ||
      !Array.isArray(page.items) ||
      typeof page.snapshotDigest !== "string" ||
      page.snapshotDigest.length < 1 ||
      new TextEncoder().encode(page.snapshotDigest).byteLength > 4096
    ) {
      throw createModelAdminError("RECONCILIATION_REQUIRED");
    }
    const items: ModelSnapshot[] = [];
    for (const item of page.items) {
      const parsed = parseModelCatalogSummary(item);
      if (parsed.entryType !== "model") {
        throw createModelAdminError("RECONCILIATION_REQUIRED");
      }
      items.push(parsed.snapshot);
    }
    const output: {
      items: readonly ModelSnapshot[];
      snapshotDigest: string;
      nextCursor?: string;
    } = {
      items: Object.freeze(items),
      snapshotDigest: page.snapshotDigest,
    };
    if (Object.prototype.hasOwnProperty.call(page, "nextCursor")) {
      if (
        typeof page.nextCursor !== "string" ||
        page.nextCursor.length < 1 ||
        new TextEncoder().encode(page.nextCursor).byteLength > 4096
      ) {
        throw createModelAdminError("RECONCILIATION_REQUIRED");
      }
      output.nextCursor = page.nextCursor;
    }
    return Object.freeze(output);
  } catch {
    throw createModelAdminError("RECONCILIATION_REQUIRED");
  }
}

export function createModelAdminService(input: Readonly<{
  admin: ModelCatalogAdminPort;
}>): ModelAdminService {
  const admin = exactFactoryInput(input);

  const create = async (inputValue: ModelCreateInput): Promise<ModelMutationReceipt> => {
    try {
      const command = parseModelCreateInput(inputValue);
      const receipt = await admin.create({
        resourceId: "model:" + command.definition.modelId,
        definition: Object.freeze({
          schemaVersion: 1 as const,
          entryType: "model" as const,
          model: command.definition,
        }),
        idempotencyKey: command.idempotencyKey,
      });
      return projectModelMutationReceipt(receipt);
    } catch (error) {
      throw mapModelAdminError(error);
    }
  };

  const update = async (inputValue: ModelUpdateInput): Promise<ModelMutationReceipt> => {
    try {
      const command = parseModelUpdateInput(inputValue);
      const receipt = await admin.update({
        ref: command.ref,
        expectedRevision: command.expectedRevision,
        patch: Object.freeze({
          schemaVersion: 1 as const,
          entryType: "model" as const,
          replacement: command.replacement,
        }),
        idempotencyKey: command.idempotencyKey,
      });
      return projectModelMutationReceipt(receipt);
    } catch (error) {
      throw mapModelAdminError(error);
    }
  };

  const remove = async (inputValue: ModelDeleteInput): Promise<ModelDeleteReceipt> => {
    try {
      const command = parseModelDeleteInput(inputValue);
      const receipt = await admin.delete(command);
      return projectModelDeleteReceipt(receipt);
    } catch (error) {
      throw mapModelAdminError(error);
    }
  };

  const get = async (refInput: ExactRef<"model">): Promise<ModelSnapshot> => {
    try {
      const ref = validateModelPublicRef(refInput);
      return projectModelSnapshot(await admin.get(ref));
    } catch (error) {
      throw mapModelAdminError(error);
    }
  };

  const list = async (inputValue: ModelListInput): Promise<ModelListPage> => {
    try {
      const command = parseModelListInput(inputValue);
      const filter = parseModelCatalogFilter({
        schemaVersion: 1,
        entryType: "model",
        ...(command.enabled === undefined ? {} : { enabled: command.enabled }),
        ...(command.providerId === undefined ? {} : { providerId: command.providerId }),
        ...(command.adapterRef === undefined ? {} : { adapterRef: command.adapterRef }),
      });
      const page = command.cursor === undefined
        ? await admin.list({ filter, limit: command.limit })
        : await admin.list({ filter, limit: command.limit, cursor: command.cursor });
      return projectModelListPage(page);
    } catch (error) {
      throw mapModelAdminError(error);
    }
  };

  const getPurposeBinding = async (purposeInput: string): Promise<ModelPurposeBindingSnapshot> => {
    try {
      const purpose = validateModelPurpose(purposeInput);
      const page = await admin.list({
        filter: Object.freeze({ schemaVersion: 1 as const, entryType: "purpose_catalog" as const }),
        limit: 1,
      });
      const catalog = purposeSummaryFromPage(page);
      if (catalog === null) throw createModelAdminError("MODEL_NOT_FOUND");
      return purposeBindingSnapshot(catalog, purpose);
    } catch (error) {
      throw mapModelAdminError(error);
    }
  };

  const bindPurpose = async (
    inputValue: Readonly<{
      purpose: string;
      modelRef: ExactRef<"model">;
      expectedBindingRevision: number;
      idempotencyKey: string;
    }>,
  ): Promise<ModelPurposeBindingReceipt> => {
    try {
      const command = parseBindModelPurposeInput(inputValue);
      let receipt: AdminMutationReceipt<"model", ModelCatalogDefinitionV1>;
      if (command.expectedBindingRevision === 0) {
        receipt = await admin.create({
          resourceId: PURPOSE_CATALOG_ID,
          definition: purposeCatalogDefinition(command.purpose, command.modelRef),
          idempotencyKey: command.idempotencyKey,
        });
      } else {
        receipt = await admin.update({
          ref: purposeCatalogRef(command.expectedBindingRevision),
          expectedRevision: command.expectedBindingRevision,
          patch: Object.freeze({
            schemaVersion: 1 as const,
            entryType: "purpose_catalog" as const,
            operation: Object.freeze({
              kind: "bind" as const,
              purpose: command.purpose,
              modelRef: command.modelRef,
            }),
          }),
          idempotencyKey: command.idempotencyKey,
        });
      }
      return projectPurposeBindingReceipt(receipt, command.purpose, "bound");
    } catch (error) {
      throw mapModelAdminError(error);
    }
  };

  const clearPurposeBinding = async (
    inputValue: Readonly<{
      purpose: string;
      expectedBindingRevision: number;
      idempotencyKey: string;
    }>,
  ): Promise<ModelPurposeBindingReceipt> => {
    try {
      const command = parseClearModelPurposeBindingInput(inputValue);
      const receipt = await admin.update({
        ref: purposeCatalogRef(command.expectedBindingRevision),
        expectedRevision: command.expectedBindingRevision,
        patch: Object.freeze({
          schemaVersion: 1 as const,
          entryType: "purpose_catalog" as const,
          operation: Object.freeze({ kind: "clear" as const, purpose: command.purpose }),
        }),
        idempotencyKey: command.idempotencyKey,
      });
      return projectPurposeBindingReceipt(receipt, command.purpose, "unbound");
    } catch (error) {
      throw mapModelAdminError(error);
    }
  };

  return Object.freeze({
    create,
    update,
    delete: remove,
    get,
    list,
    getPurposeBinding,
    bindPurpose,
    clearPurposeBinding,
  });
}

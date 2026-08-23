import type { ModelAdminService } from "../application/model-admin.js";

export type ModelCreateInput = Parameters<ModelAdminService["create"]>[0];
export type ModelUpdateInput = Parameters<ModelAdminService["update"]>[0];
export type ModelDeleteInput = Parameters<ModelAdminService["delete"]>[0];
export type ModelListInput = Parameters<ModelAdminService["list"]>[0];
export type ModelMutationReceipt = Awaited<ReturnType<ModelAdminService["create"]>>;
export type ModelDeleteReceipt = Awaited<ReturnType<ModelAdminService["delete"]>>;
export type ModelSnapshot = Awaited<ReturnType<ModelAdminService["get"]>>;
export type BindModelPurposeInput = Parameters<ModelAdminService["bindPurpose"]>[0];
export type ClearModelPurposeBindingInput = Parameters<
  ModelAdminService["clearPurposeBinding"]
>[0];
export type ModelPurposeBindingSnapshot = Awaited<
  ReturnType<ModelAdminService["getPurposeBinding"]>
>;
export type ModelPurposeBindingReceipt = Awaited<
  ReturnType<ModelAdminService["bindPurpose"]>
>;

export interface ModelCatalogP0ApiV1 {
  create(input: ModelCreateInput): Promise<ModelMutationReceipt>;
  update(input: ModelUpdateInput): Promise<ModelMutationReceipt>;
  delete(input: ModelDeleteInput): Promise<ModelDeleteReceipt>;
  get(ref: Parameters<ModelAdminService["get"]>[0]): Promise<ModelSnapshot>;
  list(input: ModelListInput): ReturnType<ModelAdminService["list"]>;
  getPurposeBinding(
    purpose: Parameters<ModelAdminService["getPurposeBinding"]>[0],
  ): Promise<ModelPurposeBindingSnapshot>;
  bindPurpose(input: BindModelPurposeInput): Promise<ModelPurposeBindingReceipt>;
  clearPurposeBinding(
    input: ClearModelPurposeBindingInput,
  ): Promise<ModelPurposeBindingReceipt>;
}

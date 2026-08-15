import type { StablePage } from "../../host/contract.js";
import type { AdminDeleteReceipt } from "../../kernel/admin/mutation-service.js";
import type { AdminSnapshot } from "../../kernel/admin/snapshot.js";
import type { ExactRef } from "../../kernel/identity.js";
import type {
  CanonicalToolManifestV1,
  CapabilityDescriptor,
  EffectClass,
} from "../domain/tool-manifest.js";
import type { ToolAttachmentState } from "../domain/tool-attachment.js";

export const TOOL_KIND = "tool" as const;
export type ToolKind = typeof TOOL_KIND;

export type ToolCapabilityKind = CapabilityDescriptor["kind"];

export interface ToolCatalogFilterV1 {
  readonly schemaVersion: 1;
  readonly effectClasses?: readonly EffectClass[];
  readonly requiredCapabilityKinds?: readonly ToolCapabilityKind[];
}

export interface ToolCatalogSummaryV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"tool">;
  readonly manifest: CanonicalToolManifestV1;
  readonly updatedAtMs: number;
}

export interface ToolSnapshot {
  readonly ref: ExactRef<"tool">;
  readonly manifest: CanonicalToolManifestV1;
  readonly attachmentState: ToolAttachmentState;
  readonly revision: number;
}

export interface ToolCatalogQuery {
  readonly effectClasses?: readonly EffectClass[];
  readonly requiredCapabilityKinds?: readonly ToolCapabilityKind[];
  readonly afterCursor?: string;
  readonly limit: number;
}

export interface ToolCatalogPage {
  readonly items: readonly ToolSnapshot[];
  readonly nextCursor?: string;
  readonly snapshotRevision: number;
}

export interface ToolAdminCreateInput {
  readonly definition: CanonicalToolManifestV1;
  readonly idempotencyKey: string;
}

export interface ToolAdminUpdateInput {
  readonly ref: ExactRef<"tool">;
  readonly expectedRevision: number;
  readonly definition: CanonicalToolManifestV1;
  readonly idempotencyKey: string;
}

export interface ToolAdminDeleteInput {
  readonly ref: ExactRef<"tool">;
  readonly expectedRevision: number;
  readonly idempotencyKey: string;
}

export interface ToolAdminListInput {
  readonly filter: ToolCatalogFilterV1;
  readonly limit: number;
  readonly cursor?: string;
}

export interface ToolAdminPort {
  create(input: ToolAdminCreateInput): Promise<AdminSnapshot<"tool", CanonicalToolManifestV1>>;
  update(input: ToolAdminUpdateInput): Promise<AdminSnapshot<"tool", CanonicalToolManifestV1>>;
  delete(input: ToolAdminDeleteInput): Promise<AdminDeleteReceipt<"tool">>;
  get(ref: ExactRef<"tool">): Promise<AdminSnapshot<"tool", CanonicalToolManifestV1>>;
  list(input: ToolAdminListInput): Promise<StablePage<ToolCatalogSummaryV1>>;
}

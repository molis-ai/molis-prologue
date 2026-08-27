import type { StablePage } from "../../host/contract.js";
import type { AdminDeleteReceipt } from "../../admin/core/index.js";
import type { AdminSnapshot } from "../../admin/core/index.js";
import type { ExactRef } from "../../kernel/identity.js";
import type { CanonicalToolManifestV1 } from "../core/domain/tool-manifest.js";
import type {
  ToolAdminCreateInput,
  ToolAdminDeleteInput,
  ToolAdminListInput,
  ToolAdminUpdateInput,
  ToolCatalogSummaryV1,
} from "../core/ports/tool-snapshot.js";

export {
  TOOL_KIND,
  type ToolAdminCreateInput,
  type ToolAdminDeleteInput,
  type ToolAdminListInput,
  type ToolAdminUpdateInput,
  type ToolCapabilityKind,
  type ToolCatalogFilterV1,
  type ToolCatalogPage,
  type ToolCatalogQuery,
  type ToolCatalogSummaryV1,
  type ToolKind,
  type ToolSnapshot,
} from "../core/ports/tool-snapshot.js";

export interface ToolAdminPort {
  create(input: ToolAdminCreateInput): Promise<AdminSnapshot<"tool", CanonicalToolManifestV1>>;
  update(input: ToolAdminUpdateInput): Promise<AdminSnapshot<"tool", CanonicalToolManifestV1>>;
  delete(input: ToolAdminDeleteInput): Promise<AdminDeleteReceipt<"tool">>;
  get(ref: ExactRef<"tool">): Promise<AdminSnapshot<"tool", CanonicalToolManifestV1>>;
  list(input: ToolAdminListInput): Promise<StablePage<ToolCatalogSummaryV1>>;
}

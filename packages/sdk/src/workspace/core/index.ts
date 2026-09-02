export {
  createWorkspace,
  isReadOnlyMetadata,
  READ_ONLY_METADATA,
  type AuthorizedRoot,
  type Workspace,
  type WorkspaceReader,
} from "./root.js";
export {
  createWorkspaceMutator,
  type CommandPlan,
  type PatchPlan,
  type WorkspaceMutator,
} from "./mutate.js";

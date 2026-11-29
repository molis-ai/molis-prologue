export {
  createSkillRegistry,
  type Skill,
  type SkillCatalogEntry,
  type SkillFound,
  type SkillPart,
  type SkillReadResult,
  type SkillResource,
  type SkillRouterInput,
  type SkillRouterResult,
  type SkillSelection,
  type SkillManifest,
  type SkillRegistry,
  type SkillShape,
} from "../core/index.js";
export {
  DEFAULT_SKILL_DIRS,
  discoverSkills,
  type DirectoryReader,
  type DiscoveryIndex,
  type SkillBodyReader,
  type SkillCandidate,
} from "../core/index.js";
export {
  assertIntentUnchanged,
  prepareSkillIntent,
  type PrepareInput,
  type SkillIntent,
  type SkillInvocationMode,
  type SkillReceipt,
  type SkillInvocationSource,
} from "../core/index.js";
export { fillSkillBody } from "../core/index.js";
export {
  assertSkillSource,
  DEFAULT_DANGER_PATTERNS,
  DEFAULT_INSTALL_LIMITS,
  installSkill,
  scanPackage,
  type DangerPattern,
  type FetchedPackage,
  type InstalledIndex,
  type InstalledSkill,
  type InstallLimits,
  type ScanFinding,
  type SkillFetcher,
  type SkillSource,
} from "../core/index.js";
export {
  assertRecipeMayNotDispatch,
  assertRecipeShape,
  MAX_RECIPE_STEPS,
  precheckRecipe,
  runRecipe,
  type Recipe,
  type RecipeRun,
  type RecipeStep,
  type StepOutcome,
  type StepRunner,
} from "../core/index.js";
export { createGitSkillFetcher, type SkillFetchPort } from "../plugin/git.js";
export type { GitEgress } from "../plugin/git-target.js";

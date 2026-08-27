# ITEM-35 Scenario / Capability Pack Contract

## 1. 边界与版本

- Public subpath（目标）：`@prologue/sdk/scenario-pack`（最终以 ITEM-01 export cut 为准）。
- Public facade（目标）：`runtime.scenarioPacks`；未装配 → `CAPABILITY_UNAVAILABLE`。该落点与 public subpath 的 export/API report 仍须由 ITEM-01 的 owner cut 接受，在此之前 WO-008 保持 blocked。
- Durable schemas：`scenario-capability-pack/v1`、`scenario-pack-install-intent/v1`、`scenario-pack-snapshot/v1`。
- Contract version：`1.0.0-draft`（诉求优先；字段可在首个 ready WO 前微调，但 **§2 节诉求字段不可删类**）。
- Consumers：App 场景安装/切换、Runtime composition、Agent Start 默认解析、Admin 列表、Catalog adapter（staged）。

## 2. 标准包结构（诉求级 schema）

> 目标：App 与包作者面对 **同一结构**；SDK 校验与 explain 基于此结构。实现可用 JSON/YAML 映射到下列类型。

```ts
/** 顶层：一次安装的场景/能力包 */
interface ScenarioCapabilityPackManifest {
  schemaVersion: 1;
  /** 稳定 id，如 "coding" | "research" | "data-analysis" | app-defined */
  packId: string;
  version: string; // semver
  displayName?: string; // 可选；产品文案归 App
  description?: string;

  /** 装此包需要的 Runtime modules / Host capabilities；缺则 enable fail closed */
  requires: PackRequirementSpec;

  /** 内容贡献：Skill/Hook/MCP/Tool 声明等 —— 委托 ITEM-22 / 各域 */
  contributions: PackContributionSection;

  /**
   * 执行底层剖面：选用哪些 strategy slots / named profile。
   * 不内嵌策略实现代码；只引用 exact strategy refs 或 registry 内 profile id。
   */
  executionProfile: PackExecutionProfileSection;

  /**
   * Character Fleet（角色队/团队）：多个 Character + 每角色独立 Skill Set。
   * 持久实体仍是 Character（ITEM-18）；Fleet 是包内编排结构，不是第二身份 kind。
   */
  characterFleet?: PackCharacterFleetSection;

  /**
   * Plan 模式相关（引擎已有 A-07/A-08/A-08b）：
   * 场景特定的任务拆分偏好、planning Character、是否 plan-first。
   * 不实现第二套 Plan 状态机。
   */
  planConfig?: PackPlanConfigSection;

  /** @deprecated 使用 characterFleet；保留别名兼容早期草稿 */
  agentProfiles?: PackCharacterFleetSection;

  /** Prompt 装配：recipe/material —— 机制归 ITEM-11/R51，此处打包绑定 */
  promptAssembly?: PackPromptSection;

  /** 权限建议 / 默认 posture；effective 仍经 ITEM-12 */
  permissions?: PackPermissionSection;

  /** Memory 注入与可选自动提炼 —— 委托 19/34 */
  memory?: PackMemorySection;

  /** 新 Run 默认旋钮（可被 StartInput 再收紧） */
  startDefaults?: PackStartDefaultsSection;

  provenance?: PackProvenance;
}

interface PackRequirementSpec {
  modules?: readonly string[]; // e.g. agent, tool, memory
  hostCapabilities?: readonly string[];
  /** 可选：最低 Core/profile 声明，仅作 explain，不作第二 Core gate */
  notes?: string;
}

interface PackContributionSection {
  /** 内嵌 plugin-shaped contribution，或指向已校验的 plugin package ref */
  pluginRef?: ExactRef<"plugin">;
  inline?: {
    skills?: readonly ExactRef<"skill">[] | readonly SkillPackageDescriptor[];
    hooks?: readonly ExactRef<"hook">[] | readonly HookDefinitionDraft[];
    mcpServers?: readonly ExactRef<"mcp-server">[];
    dynamicToolDeclarations?: readonly DynamicToolDeclaration[];
    requiredSecrets?: readonly PluginSecretRequirement[];
  };
}

interface PackExecutionProfileSection {
  /**
   * 引用 ITEM-01 已注册的 named strategy composition，
   * 或逐 slot 列出 exact strategy implementation refs（P1）。
   */
  strategyProfileId?: string; // e.g. "standard", "coding-oriented", "research-oriented"
  strategySlots?: Partial<
    Record<
      | "agent-loop-driver"
      | "tool-scheduler"
      | "compaction"
      | "context-pack-assembler"
      | "model-resolution"
      | "taskboard-plan-ingestion"
      | "background-scheduler"
      | "refinement"
      | "ui-control",
      ExactRef<"strategy-implementation">
    >
  >;
  /** 场景意图说明，仅 explain；不改变硬边界 */
  intentNotes?: string;
}

/**
 * Fleet = 场景内可指派的角色集合。
 * - 每个 member 对应一个 Character（draft 或 exact ref）
 * - skillSet 等绑定在 **该 Character** 上，角色之间可不相同
 * - role 是包内稳定槽名（planner/builder/reviewer/…），供 Board assignment 与 Start 解析
 */
interface PackCharacterFleetSection {
  /** 默认主执行角色槽，如 "builder" 或 "primary" */
  primaryRole: string;
  members: readonly PackFleetMember[];
}

interface PackFleetMember {
  /** 包内稳定角色槽，如 "planner" | "builder" | "reviewer" | "researcher" | app-defined */
  role: string;
  displayName?: string; // 产品文案归 App；SDK 可选存
  /** 已有 Character，或 enable 时委托 ITEM-18 创建的 draft */
  characterRef?: ExactRef<"character">;
  characterDraft?: CharacterPresetDraft;

  /**
   * 本角色专用 Skill Set（诉求核心）：
   * 与 contributions 全局 skills 的关系 = 本角色 **允许/默认携带** 的子集或专属集。
   * 解析后写入该 Character 的 skill 绑定（ITEM-18），不是运行时第二 Skill registry。
   */
  skillSet: {
    skillRefs?: readonly ExactRef<"skill">[];
    /** 包内 skill 逻辑 id，enable 时解析为 exact ref */
    skillIds?: readonly string[];
    /** 是否允许 invoke-skill 再发现包内其他 skill；默认 false = 仅 skillSet */
    allowExtraFromPackContributions?: boolean;
  };

  /** 可选：本角色进一步收紧（不可扩大 pack/Host 上限） */
  toolAllowlist?: readonly ExactRef<"tool">[];
  toolDenylist?: readonly ExactRef<"tool">[];
  mcpServerRefs?: readonly ExactRef<"mcp-server">[];
  memoryPolicyRef?: ExactRef<"memory-policy">;
  permissionProfileId?: string;
  modelResolutionHint?: string; // purpose 或 exact model ref 字符串策略，落地时钉死为 exact
  sandboxMode?: string;
  developerInstructionsRef?: ExactRef<"result-resource">;
}

/**
 * 场景 Plan 配置 —— 消费引擎 Plan/TaskBoard，不新建状态机。
 * Plan 模式：mode=plan（A-08）+ Exit Plan 门（A-08b）+ 子任务规划（A-07）。
 */
interface PackPlanConfigSection {
  /** 是否推荐/默认 plan-first（Start 未传 mode 时可用） */
  defaultPlanFirst?: boolean;
  /** 规划角色：必须是 characterFleet.members[].role */
  plannerRole: string;
  /** 规划完成后默认切换的执行角色；缺省 = primaryRole */
  builderRole?: string;
  /**
   * 任务拆分 / plan 摄入策略：
   * 引用 ITEM-01 strategy slot `taskboard-plan-ingestion` 的实现，
   * 或包内 named planRecipe（仅描述偏好，由 ITEM-09 ingest 消费）。
   */
  planIngestionStrategyRef?: ExactRef<"strategy-implementation">;
  planIngestionProfileId?: string;
  /**
   * 场景特定的拆分提示/模板（有界，进 Context 的 untrusted 或 developer 材料，
   * 不得变成可关 hard_safety 的旁路）。大正文用 ResultResource ref。
   */
  decompositionHintsRef?: ExactRef<"result-resource">;
  /** planner 在 plan 模式建议的 tool 面（仍 ⊆ 系统闭集 ∩ 权限） */
  plannerToolAllowlist?: readonly ExactRef<"tool">[];
  /** 是否要求 A-08b 批准后才允许 builder 写路径；默认 true（对齐安全默认） */
  requireExitPlanApproval?: boolean;
}

interface PackPromptSection {
  recipeRef?: ExactRef<"prompt-recipe">;
  materialDefaults?: readonly ExactRef<"prompt-material">[];
  /** 不得声明关闭 hard_safety / system-tooling */
  forbiddenOverrides?: readonly string[];
}

interface PackPermissionSection {
  suggestedPermissionProfileId?: string;
  requestedPermissions?: PermissionDeclaration;
  /** 仅建议；不能减少 hardline deny */
}

interface PackMemorySection {
  injectDefault?: boolean;
  scopes?: readonly ("session" | "character" | "app" | "owner")[]; // P1 Domain classifyScenarioPackMemoryScopeV1({ scope })；未知字面 SCENARIO_PACK_INVALID_MANIFEST
  writePolicy?: "deny" | "explicit-only" | "policy-governed"; // P1 Domain classifyScenarioPackMemoryWritePolicyV1({ writePolicy })；未知字面 SCENARIO_PACK_INVALID_MANIFEST
  /** 可选：ITEM-34 auto-refine policy ref；默认建议 off */
  autoRefinePolicyRef?: ExactRef<"memory-auto-refine-policy">;
}

interface PackStartDefaultsSection {
  mode?: "plan" | "build" | "ask" | "debug";
  /** 默认使用的 fleet 角色槽；可被 StartInput.characterRef 覆盖 */
  characterRole?: string;
  refinement?: "off" | "on";
  toolAllowlist?: readonly ExactRef<"tool">[];
  toolDenylist?: readonly ExactRef<"tool">[];
  budgetHints?: { maxIterations?: number; maxTokens?: number };
  /** 多角色协作时默认带上的 collaborator 角色槽列表 */
  collaboratorRoles?: readonly string[];
}

interface PackProvenance {
  contentDigest: `sha256:${string}`;
  sourceKind: "local" | "fixed-git" | "catalog-draft" | "app-embedded"; // P1 Domain classifyScenarioPackSourceKindV1({ sourceKind })；未知字面 SCENARIO_PACK_INVALID_MANIFEST
  license?: string;
  signatureRef?: ExactRef<"attestation">;
}
```

### 2.1 结构原则（合同约束）

1. **可扩展场景 id**：`packId` 不限于 coding/research；App 可定义 `data-analysis` 等。
2. **无可执行载荷**：不得包含 eval 脚本、raw handler 字节、明文 secret。
3. **引用优先**：策略/档案/Skill 尽量 exact ref；draft 必须经各域 validate 后才 commit。
4. **硬边界不可编码为可关**：manifest 若声明关闭 system-tooling / hard deny → `SCENARIO_PACK_HARD_BOUNDARY_VIOLATION`。
5. **Skill 非唯一节**：仅有 `contributions.skills` 而无 execution/fleet/plan 的包合法，但 explain 必须标明 **「内容-only，非完整场景剖面」**。
6. **Fleet 约束**：`members[].role` 包内唯一；`skillSet` 中的 skill 必须 ∈ 包 contributions 可解析集合或已存在 exact ref；`planConfig.plannerRole` 必须 ∈ members。
7. **Plan 约束**：`requireExitPlanApproval !== false` 时，explain 与 Start 默认不得暗示「plan 可直接写盘」；写路径仍归 A-08b / Policy。
8. **无第二实体**：不引入 `ExactRef<"fleet">` 作为与 Character 并列的 durable 身份；list 导出的是 pack 内 fleet 投影。

## 3. Facade（纲要）

```ts
interface ScenarioPackFacade {
  inspect(input: ScenarioPackInspectInput): Promise<ScenarioPackInspection>;
  prepareInstall(input: ScenarioPackPrepareInput): Promise<ScenarioPackInstallIntent>;
  acceptInstall(input: ScenarioPackAcceptInput): Promise<ScenarioPackMutationReceipt>;
  enable(input: ScenarioPackLifecycleInput): Promise<ScenarioPackMutationReceipt>;
  disable(input: ScenarioPackLifecycleInput): Promise<ScenarioPackMutationReceipt>;
  uninstall(input: ScenarioPackLifecycleInput): Promise<ScenarioPackMutationReceipt>;
  get(ref: ExactRef<"scenario-pack">): Promise<ScenarioPackSnapshot>;
  list(input: ScenarioPackListQuery): Promise<ScenarioPackPage>;
  /** 安全可读：effective sections、unavailable 原因、与硬边界求交结果 */
  explain(ref: ExactRef<"scenario-pack">): Promise<ScenarioPackExplainReport>;
}
```

## 4. Contract catalog

| ID | Contract | 说明 |
|---|---|---|
| `CTR-ITEM-35-001` | pack schema / codec | §2 结构；非法/硬边界违例 fail closed |
| `CTR-ITEM-35-002-P` | source / delegate application ports | 只接 opaque source 与 owner use-case receipt；不暴露 repository / Host authority |
| `CTR-ITEM-35-002` | inspect / prepare | 零或 staging-only 副作用；digest 绑定 |
| `CTR-ITEM-35-003` | accept / enable 编排 | 委托单写；部分失败非 enabled |
| `CTR-ITEM-35-004` | disable / uninstall | 撤回贡献；frozen Run 不漂移 |
| `CTR-ITEM-35-005` | explain / list | 安全投影；无 secret/正文 |
| `CTR-ITEM-35-006-SAMPLE` | official sample packs | coding / research 走同一 production codec；不伪造 foreign exact ref |
| `CTR-ITEM-35-007` | TestKit / conformance | 与 production 共用 validator、canonicalizer 与 lifecycle reducer；Mock 不声称真实 Host 安全或 durable 效果 |
| `CTR-ITEM-35-008` | public surface / composition | 仅 public root/subpath；未装配 typed unavailable；packed clean consumer 禁止 deep import |

## CTR-ITEM-35-009 Scenario pack sourceKind domain（001-A）

`WO-ITEM-35-001-A` 已验收 `classifyScenarioPackSourceKindV1` 的四字面。不实现 digest、codec 或 store。

- **Surface：** `packages/sdk/src/scenario-pack/core/domain/source-kind.ts#classifyScenarioPackSourceKindV1`。无 public export。
- **输入 / 输出：** closed `{ sourceKind }` → frozen `{ sourceKind }`。
- **稳定错误：** `SCENARIO_PACK_INVALID_MANIFEST`。
- **Mock / 消费方：** focused `FX-ITEM-35-001`。后继 001 schema。
- **版本：** `1`。digest/codec/store/001 整页进入本切片为 breaking。

## CTR-ITEM-35-010 Scenario pack memory writePolicy domain（001-B）

`WO-ITEM-35-001-B` 已验收 `classifyScenarioPackMemoryWritePolicyV1` 的三字面。不实现 digest、codec 或 store。

- **Surface：** `packages/sdk/src/scenario-pack/core/domain/memory-write-policy.ts#classifyScenarioPackMemoryWritePolicyV1`。无 public export。
- **输入 / 输出：** closed `{ writePolicy }` → frozen `{ writePolicy }`。
- **稳定错误：** `SCENARIO_PACK_INVALID_MANIFEST`。
- **Mock / 消费方：** focused `FX-ITEM-35-002`。后继 001 schema。
- **版本：** `1`。digest/codec/store/001 整页进入本切片为 breaking。

## CTR-ITEM-35-011 Scenario pack memory scope domain（001-C）

`WO-ITEM-35-001-C` 已验收 `classifyScenarioPackMemoryScopeV1` 的四字面。不实现 digest、codec 或 store。

- **Surface：** `packages/sdk/src/scenario-pack/core/domain/memory-scope.ts#classifyScenarioPackMemoryScopeV1`。无 public export。
- **输入 / 输出：** closed `{ scope }` → frozen `{ scope }`。
- **稳定错误：** `SCENARIO_PACK_INVALID_MANIFEST`。
- **Mock / 消费方：** focused `FX-ITEM-35-003`。后继 001 schema。
- **版本：** `1`。digest/codec/store/001 整页进入本切片为 breaking。

## CTR-ITEM-35-012 Scenario-pack module-local core（009）

`WO-ITEM-35-009` 把已验收 Domain 收入 `scenario-pack/core/{domain,index.ts}`。不改变 sourceKind / writePolicy / scope 分类行为与错误码；无 public export、无 application/ports/adapter 空壳、无旧路径 shim。

- **Surface：** source-internal `packages/sdk/src/scenario-pack/core/index.ts`。既有文件改挂 `core/domain/` 下同名路径。不是 package public。
- **输入 / 输出：** 既有函数/类型/错误保持；只改 specifier。core index 精选导出，不用 `export *`。
- **稳定错误：** 不新增、删除或映射产品错误码。
- **Mock / 消费方：** item-35/p0 topology + 既有 focused suites。无真实 public/composition consumer。
- **版本：** topology revision `1`。恢复旧路径 shim、core 再 import Host/Admin/adapters、空 application/ports 壳为 breaking。

## 5. 错误（初版闭集）

| code | 含义 |
|---|---|
| `SCENARIO_PACK_INVALID_MANIFEST` | schema/字段非法 |
| `SCENARIO_PACK_REQUIREMENT_UNAVAILABLE` | module/Host 不满足 |
| `SCENARIO_PACK_HARD_BOUNDARY_VIOLATION` | 试图削弱硬边界 |
| `SCENARIO_PACK_DELEGATE_FAILED` | 下游 22/18/… 失败 |
| `SCENARIO_PACK_REVISION_CONFLICT` | CAS |
| `SCENARIO_PACK_RECONCILIATION_REQUIRED` | 编排未知窗口 |
| `SCENARIO_PACK_NOT_FOUND` | |
| `CAPABILITY_UNAVAILABLE` | 模块未装 |

## 6. Mock

`createScenarioPackTestKit`：虚拟 pack 源、脚本化 delegate ports、与 production 同一 validate、canonical fingerprint 与 lifecycle reducer；默认无真实 Host、Policy、OS sandbox 或 durable store 保证；不得在无 delegate receipt 时声称 Skill、Character、Memory、Tool 或其他 owner state 已写入。

TestKit 的 fault script 是封闭 outcome 表，不接受 callback、raw handler、动态代码或 filesystem path。它只能模拟 owner Contract 已冻结的 success / known failure / unknown / conflict / cancel / timeout / crash cut，不得扩张 production 错误闭集。

## 7. Versioning

- 新增 optional section = minor。
- 删除 section、改变 enable 事务语义、放宽硬边界检查 = major/security review。
- 官方样例 pack 版本与 schemaVersion 独立。
- public subpath、root facade 成员或 DTO 的增加须由 ITEM-01 owner 更新 API report、package export 与 clean-consumer matrix；ITEM-35 不直接修改这些 owner 文件。

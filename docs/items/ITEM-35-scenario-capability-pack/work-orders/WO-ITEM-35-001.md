# WO-ITEM-35-001 技术任务书

> 本文件是这个 Work Order 的唯一开工入口。当前 Contract 的字段闭包与 durable owner 尚未冻结，因此本任务只完成设计审计，不能开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-35` / `ACT-ITEM-35-001` |
| 主题 | Scenario Capability Pack schema、validator 与 canonical codec |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 | `P1`（`SCEN-05` P0 security gate） |

## 当前结论

当前源码没有 ITEM-35 domain、codec、fixture 或 consumer。Item Contract 仍为 `1.0.0-draft`，且引用了当前依赖 Contract 中不存在或未同名冻结的 `SkillPackageDescriptor`、`HookDefinitionDraft`、`CharacterPresetDraft` 与若干 string 型权限/模型/sandbox 字段。不得据此生成 wire codec。独立切片 [`WO-ITEM-35-001-A`](./WO-ITEM-35-001-A.md) 已验收 `sourceKind` 的 `local|fixed-git|catalog-draft|app-embedded`。独立切片 [`WO-ITEM-35-001-B`](./WO-ITEM-35-001-B.md) 已验收 memory `writePolicy` 的 `deny|explicit-only|policy-governed`。独立切片 [`WO-ITEM-35-001-C`](./WO-ITEM-35-001-C.md) 已验收 memory `scope` 的 `session|character|app|owner`。**本页仍 `incomplete/blocked`，不得标 ready。不得再冻 001-D。**

**解除阻塞的精确条件：** ITEM-35 先冻结完整 DTO 闭包、所有字符串/数组/字节上限、unknown-field 规则、canonical bytes preimage、digest 算法、错误投影，并明确 pack durable record 是否使用 ITEM-06 还是 ITEM-35 自有 store。依赖类型只能引用已接受的 exact Contract 版本，不能按相似名称猜测。

## 1. 功能与目标

交付一个纯逻辑边界，把不可信 manifest 值解析为不可变、封闭且确定的 `ScenarioCapabilityPackManifest`，并产生可复算的 canonical bytes 与 content fingerprint。它要保留 SCEN-01/03/04/05/07/08 要求的全部字段类：identity/version、requires、contributions、execution profile、Character Fleet（每角色独立 Skill Set）、Plan config、prompt、permission、memory、start defaults 与 provenance。

本任务不读取文件/网络，不安装内容，不创建 Character，不求值 Policy，不启用 pack，也不写任何 registry。

## 2. 必要背景与系统边界

- 场景包是组合安装物，不是仅含 Skill 的压缩包；只含内容的包可以合法，但必须能被后续 explain 标记为 content-only。
- `packId` 必须可扩展，不能枚举为 `coding | research`；官方样例只是消费者。
- manifest 是 inert data：不得携带 callback、handler、脚本、`eval` 字节、secret value、credential、裸路径或 owner/principal override。
- Fleet 只是 pack 内角色槽到 Character 的组合，不创建 `fleet` durable kind。
- Plan 段只能引用 A-07/A-08/A-08b 的既有能力；不得编码第二 Plan/TaskBoard 状态机。
- system-tooling、hard deny、Effect→Policy/Approval→Host、单写 owner 都不是可覆盖字段；任何削弱声明必须 fail closed。

### 当前真实 source audit

| 路径 / surface | 当前事实 | 对本任务的影响 |
|---|---|---|
| `packages/sdk/src/kernel/admin/exact-ref.ts` | 仅提供 exact-ref 校验/canonical bytes；不是 pack codec | 可作为候选前置，不能替代 manifest schema |
| `packages/sdk/src/kernel/admin/snapshot.ts` | 仅提供 generic immutable definition/snapshot；没有 command/query/store | 不能证明 pack durability 或 lifecycle |
| `packages/sdk/src/scenario-pack/**` | 不存在 | implementation source 未冻结 |
| `packages/sdk/test/item-35/**` | 不存在 | 没有可接受行为证据 |
| `@prologue/sdk/scenario-pack` | 不在当前 21-entry export truth 中 | public surface 留给 WO-008 + ITEM-01 cut |

## 3. 架构位置与调用链

```text
App / source adapter 提交 inert unknown value
  → ITEM-35 manifest validator（本任务）
  → closed immutable manifest
  → canonical encoder + fingerprint（本任务）
  → WO-003 inspect / prepare
  → WO-004 lifecycle orchestration
```

| 组件 | Owner | 输入 → 输出 | 副作用 |
|---|---|---|---|
| manifest validator | ITEM-35 domain | `unknown` → closed copied manifest | 0 |
| canonical encoder | ITEM-35 domain | validated manifest → fresh bytes | 0 |
| fingerprint derivation | ITEM-35 domain | versioned preimage → `sha256:…` | 0 |
| ExactRef validator | ITEM-06 shared kernel | candidate ref → copied exact ref | 0；仅在 accepted 后消费 |
| source parser | WO-003 / source owner | bounded source → unknown value | 不属于本任务 |

## 4. 技术逻辑

### 必须冻结后才能实现的算法

1. 只接受 ordinary data object/array 与明确 primitive；拒绝 accessor、symbol key、Proxy trap、class instance、cycle、sparse array、non-finite number、共享可变别名及 unknown field。
2. 先完整校验并复制，再做 cross-field checks：唯一 role、primary/planner/builder/collaborator role 存在、每角色 Skill Set 可解析、Plan strategy 两种选择不冲突、deprecated alias 与 canonical 字段不能产生歧义。
3. 对所有 exact refs 逐 kind 校验；禁止 name/latest。字符串标识、semver、digest、resource ref 和 provenance 必须各有独立 closed grammar 与 UTF-8 上限。
4. 对 canonical value 采用唯一字段顺序、数组稳定顺序规则和 versioned preimage；同语义输入 permutation 的结果必须由 Contract 明确是“相同”还是“不同”。不能默认采用 JSON stringify/JCS，除非 Contract 冻结。
5. canonical encoder 每次返回 detached fresh bytes；调用两次必须 byte-equal；输入/输出深冻结且不可被调用方后改。
6. validator 不查 module/Host/registry availability；这些是 WO-003 的 snapshot-consistent inspect/prepare 责任。

### 未冻结项与 owner

| 缺口 | 当前冲突/空白 | Owner / unlock |
|---|---|---|
| contribution DTO | draft 名称与 ITEM-15/18/20/22 当前类型不闭合 | 对应 owner 接受 DTO 后，ITEM-35 以 exact type/version 重签 |
| execution/profile DTO | `strategyProfileId`、model/sandbox/profile string 尚无 closed grammar/precedence | ITEM-01/07/12 + ITEM-35 Contract review |
| canonical preimage | domain tag、字段顺序、normalization、size bounds 未定义 | ITEM-35 Contract |
| lifecycle identity | pack ref id/revision 与 semantic version 的关系未定义 | ITEM-35 + ITEM-06 owner cut |
| deprecated `agentProfiles` | alias 读取、双字段冲突、canonical output 规则未定义 | ITEM-35 Contract |

### 候选未来 write allowlist（不是当前授权）

- `packages/sdk/src/scenario-pack/domain/manifest.ts`
- `packages/sdk/src/scenario-pack/domain/manifest-codec.ts`
- `packages/sdk/src/scenario-pack/domain/errors.ts`
- `packages/sdk/test/item-35/manifest-codec.test.ts`
- `packages/sdk/test/fixtures/item-35/manifest-codec-v1.json`

### 永久 denylist

- ITEM-01 strategy implementation、export registry、generator 与 package manifest
- ITEM-06 repository/store internals
- ITEM-07/09/11/12/14/15/18/19/20/21/22/34 source
- Host、Policy、Effect、TaskBoard、Character、Skill、Memory repositories
- product docs、其他 Item docs、lockfile、`node_modules`

## 5. Contract

### CTR-ITEM-35-001（待闭合）

- **Surface：** manifest validator、canonical encoder、fingerprint derivation；不公开 source/path API。
- **输入 / 输出：** 当前只能冻结“`unknown` inert value → copied immutable manifest + fresh canonical bytes + digest”；精确 TypeScript DTO、bounds 与 preimage 尚未闭合，故不得实现。
- **稳定错误：** 当前只可引用 `SCENARIO_PACK_INVALID_MANIFEST` 与 `SCENARIO_PACK_HARD_BOUNDARY_VIOLATION`；field/reason safe context、retry/recovery 六元语义尚待 ITEM-35 Contract 冻结。
- **Mock / 消费方：** production validator 同一函数供 WO-003、WO-006 fixtures、WO-007 TestKit 使用；Mock 不另写宽松 parser。
- **版本：** 目标 `scenario-capability-pack/v1`；在 exact preimage 与 DTO 闭合前仍是 draft，不得写兼容承诺。

### Contract 不变量

- §2 中的字段类别不得删除；可以在冻结时把 unresolved foreign draft 改为已接受 exact ref/use-case input。
- 新增 optional section 只在默认不扩权、unknown-field/版本协商规则已冻结时才可能是 minor。
- 放宽 hard-boundary 检查、改变 canonical bytes/digest、Fleet role/Skill Set 或 Plan 默认语义是 breaking/security review。

## 6. 行为与边界

| 类别 | 场景 | 必须观察到的结果 |
|---|---|---|
| 正向 | 最小 content-only manifest | validation 成功；后续可判定 content-only；无 I/O |
| 正向 | Fleet 含 planner/builder 且 Skill Set 不同 | 两组 refs 独立保留，不自动 union |
| 负向 | unknown field、accessor、Proxy、cycle、非法 semver/ref/digest | 单一稳定 validation error；getter/handler/registry 调用为 0 |
| 边界 | 所有字符串/数组/嵌套/总 canonical bytes 在 exact max 与 `max+1` | exact max 成功，`max+1` 拒绝；这些 max 尚待 Contract 冻结 |
| 恢复 | validator/encoder 抛错、cancel 或调用方后改输入 | 无 durable state；丢弃局部值；已返回对象不变化 |
| 并发 | 同一值并发/不同 key order 重算 | 结果按冻结 canonical 规则确定；无共享 mutable cache |
| 安全 | 试图关闭 system-tooling/hard deny/Effect/Exit Plan 门 | `SCENARIO_PACK_HARD_BOUNDARY_VIOLATION`；下游调用为 0 |
| 脱敏 | secret/path/stack canary 出现在非法输入 | error 仅 code + bounded field/reason；canary 命中为 0 |

## 7. 验收

### 验收矩阵

- `CASE-001`：最小 manifest roundtrip、fresh bytes、deep copy/freeze。
- `CASE-002`：所有字段类各一条有效向量，删除任一 required 字段逐项失败。
- `CASE-003`：Fleet role duplicate/missing、Skill Set 串套、planner 不在 fleet。
- `CASE-004`：hard boundary、executable payload、secret/path/owner override 对抗。
- `CASE-005`：getter/Proxy/symbol/sparse/cycle/shared/resizable/detached input 对抗。
- `CASE-006`：每个 bound 的 exact/`+1`、canonical nondeterminism 与 digest mutation。

### 当前可运行的设计校验

```sh
node scripts/check-docs.mjs
```

### 解锁后必跑的直接 argv

以下路径当前不存在；只在 blocker 全部解除、WO 改为 `ready/ready` 后运行，不得把当前缺文件当作通过：

```sh
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-35/manifest-codec.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024 --types node,vitest --skipLibCheck false packages/sdk/src/scenario-pack/domain/manifest.ts packages/sdk/src/scenario-pack/domain/manifest-codec.ts packages/sdk/src/scenario-pack/domain/errors.ts packages/sdk/test/item-35/manifest-codec.test.ts
node scripts/check-architecture.mjs --verify-only
node scripts/check-architecture.mjs --verify-only --json
```

### Definition of Done

- [ ] 所有 unresolved DTO、bounds、preimage、error shape 与 lifecycle identity 已在 Item Contract 冻结。
- [ ] validator/encoder 是 pure、closed、copy-freeze、deterministic，并覆盖 SCEN-01/03/04/05/07/08。
- [ ] focused、strict TS、architecture text/JSON 全绿，且 diff 只在最终 allowlist。
- [ ] 向 WO-002/003 交付 exact manifest type、codec version、fingerprint preimage 与错误闭集。

## 8. 失败与恢复

- 当前任一 blocker 未解除：保持 `incomplete/blocked`，零产品写入。
- 纯校验失败不补偿、不落盘、不产生 install intent；不得 catch 后返回部分 manifest。
- canonical callback 两次输出不一致、返回共享/可变 bytes 或超限时 fail closed，不能选择其中一次。
- 若实现需要 raw source/path、foreign repository、可执行 handler、silent latest 或安全例外，停止并回到 Contract review。

## 9. 开工顺序

1. ITEM-15/18/20/22/01/07/12 接受本 manifest 实际引用的 foreign DTO/use-case Contract。
2. ITEM-35 Contract 重签 DTO 闭包、bounds、canonical preimage、error/version 和 pack identity。
3. ITEM-06 或 ITEM-35 明确 durable pack owner；本任务本身仍只实现 pure codec。
4. 把候选 allowlist 改为 exact allowlist并将页首改为 `ready/ready`；否则不得创建源码。
5. 实现后运行 §7 全部命令；通过 review 后把 exact output handoff 给 WO-002/003。

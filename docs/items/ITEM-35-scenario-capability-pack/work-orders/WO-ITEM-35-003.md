# WO-ITEM-35-003 技术任务书

> 本文件是这个 Work Order 的唯一开工入口。Manifest codec、delegate ports、install-intent wire 与 capability truth 均未冻结，当前不能实现。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-35` / `ACT-ITEM-35-003` |
| 主题 | `inspect` 与 `prepareInstall` 的零执行预检 |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 | `P1`（`SCEN-05` P0 security gate） |

## 当前结论

当前没有 Scenario Pack source parser、application service、intent store、capability truth resolver 或 accepted delegate prepare ports。`ScenarioPackInspectInput`、`ScenarioPackPrepareInput`、`ScenarioPackInspection`、`ScenarioPackInstallIntent` 也只在 facade 纲要中被引用，未定义字段、bounds、expiry、idempotency与错误 precedence。

**解除阻塞的精确条件：** WO-001/002 accepted；ITEM-35 Contract 冻结 inspect/prepare 四个 DTO、source trust、permission diff、intent identity/fingerprint/expiry、read epoch、错误 precedence与零执行 oracle；ITEM-01 capability truth 和所需 delegate prepare surfaces accepted。

## 1. 功能与目标

实现两段严格分离的预执行能力：

- `inspect`：读取 bounded inert source，校验 manifest/requirement/hard-boundary，并返回安全诊断；不创建 intent、不写任何 state。
- `prepareInstall`：在同一冻结 read epoch 内解析所有 refs、permission diff、strategy/Fleet/Plan/Prompt/Memory delegate plans，持久化一个有 expiry 的 install intent；仍不 activate任何 contribution。

用户结果是 App 能在确认安装前看到“将安装什么、哪些能力不可用、会请求什么权限、Fleet/Plan如何组合”的有界事实，而不是把 prepare 当安装成功。

## 2. 必要背景与系统边界

- Source 只能是 opaque local/fixed-git/package-draft/app-embedded authority；public input不得是 filesystem path、URL credential、branch latest或 handler。
- inspect/prepare 不执行包代码、不注册 Tool/Skill/Hook/MCP、不创建 Character、不修改 strategy/prompt/memory/TaskBoard。
- Permission 是 request/diff；hard deny 和 Host capability不能由 pack授予。
- 所有 exact refs与 capability truth必须来自一个可证明的 snapshot/freeze boundary；不能拼接新旧 registry revision。
- prepare intent 是一次性、owner-bound、content-bound、policy-bound且有 expiry 的审查事实，不是 Host/Policy/Effect authority。
- content-only pack 合法；inspection必须明确 `content-only`，不能声称完整 scenario profile。

## 3. 架构位置与调用链

```text
App → inspect(opaque source ref, limits)
  → source port read inert bytes/value
  → WO-001 validate + canonical fingerprint
  → requirement/hard-boundary read-only checks
  → safe ScenarioPackInspection（writes=0）

App → prepareInstall(source ref, expected digests, key, deadline)
  → 重做 source/manifest validation
  → freeze capability/policy/registry epoch
  → WO-002 delegate prepare calls（writes=0 或 owner-defined staging only）
  → freeze permission/setup/dependency/Fleet/Plan plan
  → commit one ScenarioPackInstallIntent
```

| 层 | Owner | 职责 | 明确禁止 |
|---|---|---|---|
| source adapter | ITEM-22/App | bounded inert read + provenance | execute/eval/install |
| validator | ITEM-35 WO-001 | schema/canonical/hard-boundary | capability lookup |
| prepare application service | ITEM-35 | order reads、aggregate plans、commit intent | foreign registry write |
| delegate prepare | foreign owners via WO-002 | validate exact refs/requirements | activation |
| intent store | owner待冻结 | CAS/idempotency/expiry | pack enabled truth |

## 4. 技术逻辑

### 必须冻结的控制顺序

1. 验证 public command closed shape、Runtime-derived owner、source authority、limits/deadline/key；非法 command 不触达 source。
2. bounded read source并核对 expected content/provenance digest；source drift立即失败。
3. 调用 WO-001 validator/encoder，先拒绝 hard-boundary/executable/secret字段。
4. 获取一个冻结的 module/Host capability truth、Policy/permission snapshot、strategy/registry read epoch。
5. 按 manifest section 的 canonical顺序解析 exact refs并调用 delegate `prepare`；任一 unavailable必须精确归属 section/ref/reason。
6. 校验 Fleet role closure、per-role Skill Set、Plan planner/builder、Start default与permission/mode交集；不创建 Character/Run/Board。
7. 生成 safe permission/setup/dependency diff和 ordered delegate plan；大正文只保留 ResultResource ref/digest。
8. `prepareInstall` 以 owner+source+manifest+requirements+policy+delegate-plan+action+key+expiry 的 versioned fingerprint 做单次 CAS；同 key同 fingerprint replay，同 key异 fingerprint冲突。

### 必须在 Contract 中补齐的 DTO facts

| DTO | 缺失字段类别 |
|---|---|
| inspect input | source ref union、expected digest、limits、deadline/AbortSignal |
| inspection | validation state、manifest safe projection、content-only、requirements、permission/setup/dependency diff、warnings bounds |
| prepare input | source/digest、action、idempotency key、expiry、policy/expected snapshot facts |
| install intent | exact ref/revision、owner binding、manifest/source/diff/epoch/delegate fingerprints、expiry、state、replayed |

### 候选状态（待 Contract 冻结）

```text
unvalidated → inspected
unvalidated/inspected → prepared
any pre-commit validation/deny/cancel/timeout → rejected（无公开持久 snapshot）
prepared → expired（不自动重prepare）
```

### 候选未来 write allowlist（不是当前授权）

- `packages/sdk/src/scenario-pack/application/inspect.ts`
- `packages/sdk/src/scenario-pack/application/prepare-install.ts`
- `packages/sdk/src/scenario-pack/domain/install-intent.ts`
- `packages/sdk/src/scenario-pack/ports/install-intent-store.ts`
- `packages/sdk/test/item-35/inspect-prepare.test.ts`
- `packages/sdk/test/fixtures/item-35/inspect-prepare-v1.json`

### 永久 denylist

- foreign repositories/registries、Host/Policy evaluator、Effect pipeline、TaskBoard、Run store
- Tool/Hook/Character/Memory/Skill/MCP implementation与 loader
- ITEM-01 export/package/strategy source
- package/lock、`node_modules`、product docs、其他 Item docs

## 5. Contract

### CTR-ITEM-35-002（待闭合）

- **Surface：** internal/public facade-backed `inspect` 与 `prepareInstall`；public command无 owner/path/handler。
- **输入 / 输出：** bounded opaque source + expected facts → safe inspection；owner/key/expiry-bound prepare command → immutable install intent。精确 DTO 尚未定义，故当前不可实现。
- **稳定错误：** `SCENARIO_PACK_INVALID_MANIFEST`、`SCENARIO_PACK_REQUIREMENT_UNAVAILABLE`、`SCENARIO_PACK_HARD_BOUNDARY_VIOLATION`、`SCENARIO_PACK_DELEGATE_FAILED`；intent expired/hash/policy/key冲突是否映射到新增 code 尚待闭集冻结。
- **Mock / 消费方：** WO-007使用 production validator/reducer + scripted source/delegates；App安装确认页与 WO-004是消费者。
- **版本：** inspection/install-intent schema目标 `1`；改变 source trust、prepare side effect、fingerprint/expiry或 permission diff语义为 breaking/security review。

### 错误 precedence（待 exact codes 重签）

closed command shape → source authority/digest → manifest/hard boundary → requirement truth → ref/delegate validation → permission diff → intent CAS。前层失败时后层读/写计数必须为0；实现者不得以 promise race决定错误。

## 6. 行为与边界

| 类别 | 场景 | 必须观察到的结果 |
|---|---|---|
| 正向 | 最小 content-only包 inspect | safe report标 content-only；intent/registry writes=0 |
| 正向 | 完整 Fleet/Plan包 prepare | ordered plan含每角色独立 Skill Set与 planner/builder facts；activation=0 |
| 负向 | source digest/manifest/ref/policy/capability stale | stable error；intent commit=0；后续delegate=0 |
| 边界 | source bytes、refs、members、diff rows、warnings exact max/`+1` | max可判定，`+1`早拒绝；bounds需先冻结 |
| 取消 | source read/delegate prepare前后 cancel/timeout | 停止后续调用；无 intent或只返回已原子 committed intent，不后台补写 |
| 恢复 | intent commit前/后 crash | 前者不存在；后者同 key replay原 intent且不重读/重prepare |
| 并发 | source/policy/registry在 prepare 中变更 | 全部来自一个 epoch或 `REF_STALE`等 accepted error；绝无混合 receipt |
| 安全 | 包含 secret/path/executable/hard-boundary override | source code执行=0、delegate=0、safe error无 canary |

## 7. 验收

### 验收矩阵

- `CASE-001`：inspect happy/content-only/complete，全部 writes=0。
- `CASE-002`：prepare exact plan与 intent fingerprint、replay/conflict/expiry。
- `CASE-003`：source replacement、policy/capability/ref/registry drift。
- `CASE-004`：每个 delegate known unavailable/deny及错误 precedence。
- `CASE-005`：cancel/timeout/commit kill window/restart。
- `CASE-006`：Fleet/Plan/hard boundary/secret/path/handler adversarial vectors。

### 当前可运行的设计校验

```sh
node scripts/check-docs.mjs
```

### 解锁后必跑的直接 argv

```sh
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-35/inspect-prepare.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --types node,vitest --skipLibCheck false packages/sdk/src/scenario-pack/application/inspect.ts packages/sdk/src/scenario-pack/application/prepare-install.ts packages/sdk/src/scenario-pack/domain/install-intent.ts packages/sdk/src/scenario-pack/ports/install-intent-store.ts packages/sdk/test/item-35/inspect-prepare.test.ts
node scripts/check-architecture.mjs --verify-only
node scripts/check-architecture.mjs --verify-only --json
```

上述 source/test 路径当前不存在；只有本 WO 改为 `ready/ready` 后才是验收 argv。

### Definition of Done

- [ ] 四个 DTO、bounds、fingerprint/expiry/idempotency、read epoch与error precedence已冻结。
- [ ] inspect 全程零写；prepare 仅提交一个 intent，所有 foreign activation计数为0。
- [ ] source/policy/ref/capability drift、cancel、crash/restart与redaction矩阵通过。
- [ ] 向 WO-004交付 exact intent、delegate plan、expiry与revalidation contract。

## 8. 失败与恢复

- blocker存在时零源码写入；不得用 fixture 私自定义 production wire。
- source/delegate临时 staging 由其 owner清理；ITEM-35 只记录安全 receipt ref，不能宣称外部清理成功。
- committed intent 可重放但不可自动 accept；expired/drifted必须重新显式 prepare。
- dispatch后若 delegate prepare本身可能有外部未知副作用，说明该 Port违反本任务边界，停止并修订 WO-002 Contract。

## 9. 开工顺序

1. WO-001/002 accepted，foreign owner surfaces与 source trust accepted。
2. ITEM-35 Contract 冻结 DTO、intent store owner、bounds、expiry/error/idempotency与 multi-pack selection facts。
3. 将候选路径固化为 exact allowlist并改为 `ready/ready`；否则不得实现。
4. 按 §4顺序实现，运行 §7全部命令。
5. Review接受后把 exact intent wire与revalidation handoff给 WO-004。

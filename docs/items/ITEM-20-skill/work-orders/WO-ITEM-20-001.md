# WO-ITEM-20-001 技术任务书

> 本文件是这个 Work Order 的唯一入口，但当前逐任务设计尚未完成，不能用于开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-20` / `ACT-ITEM-20-001` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M6` |

## 当前结论

**不可开始开发。** 不得标 `ready/ready`。完整 ACT-001 含 manifest、INLINE/FORK、DAG 与 fingerprint。

独立切片 [`WO-ITEM-20-001-A`](./WO-ITEM-20-001-A.md) 已验收 finite `limits` 三键。独立切片 [`WO-ITEM-20-001-B`](./WO-ITEM-20-001-B.md) 已验收 `execution.kind` 三字面。独立切片 [`WO-ITEM-20-001-C`](./WO-ITEM-20-001-C.md) 已验收 `idempotency` 三字面。独立切片 [`WO-ITEM-20-001-D`](./WO-ITEM-20-001-D.md) 已验收 `onError` 三字面。独立切片 [`WO-ITEM-20-001-E`](./WO-ITEM-20-001-E.md) 已验收单步 `deadlineMs 1..300000`。独立切片 [`WO-ITEM-20-001-F`](./WO-ITEM-20-001-F.md) 已验收 discovery budget 两界。独立切片 [`WO-ITEM-20-001-G`](./WO-ITEM-20-001-G.md) 已验收 `SkillState` 三字面。独立切片 [`WO-ITEM-20-001-H`](./WO-ITEM-20-001-H.md) 已验收 `SkillIntentState` 四字面。独立切片 [`WO-ITEM-20-001-I`](./WO-ITEM-20-001-I.md) 已验收 source-entry `kind` 四字面。独立切片 [`WO-ITEM-20-001-J`](./WO-ITEM-20-001-J.md) 已验收 binding `from` 的 `args|step`。独立切片 [`WO-ITEM-20-001-K`](./WO-ITEM-20-001-K.md) 已验收 register `origin` 的 `app|directory|git-pack`。独立切片 [`WO-ITEM-20-001-INLINE`](./WO-ITEM-20-001-INLINE.md) 已验收 leftover **INLINE/FORK content 闭集 Domain** 半边。独立切片 [`WO-ITEM-20-001-EXEC`](./WO-ITEM-20-001-EXEC.md) 已验收 leftover **execution 信封 Domain** 半边。独立切片 [`WO-ITEM-20-001-CAP`](./WO-ITEM-20-001-CAP.md) 已验收 leftover **finite step capabilityRef Domain** 半边。独立切片 [`WO-ITEM-20-001-BIND`](./WO-ITEM-20-001-BIND.md) 已验收 leftover **FiniteSkillBinding 信封 Domain** 半边（必须调用 001-J；不解 JSON Pointer / step id）。独立切片 [`WO-ITEM-20-001-STEP`](./WO-ITEM-20-001-STEP.md) 已验收 leftover **FiniteSkillStep 信封 Domain** 半边（必须调用 001-D / 001-E / CAP / BIND；不解 DAG cycle / persist）。独立切片 [`WO-ITEM-20-001-DAG`](./WO-ITEM-20-001-DAG.md) 已验收 leftover **finite steps DAG Domain** 半边（必须调用 STEP；不解 persist / 001 整页）。独立切片 [`WO-ITEM-20-001-FINITE`](./WO-ITEM-20-001-FINITE.md) 已验收 leftover **finite execution + DAG 信封 Domain** 半边（必须调用 EXEC / DAG；不解 persist / INLINE 正文 / 001 整页）。独立切片 [`WO-ITEM-20-001-CORE`](./WO-ITEM-20-001-CORE.md) 已验收 leftover **SkillManifest 核心信封 Domain** 半边（必须调用 001-C / EXEC；finite 必须调用 FINITE；`timeoutMs` / `requiredSecrets` extra；不解 persist / 001 整页）。独立切片 [`WO-ITEM-20-001-ID`](./WO-ITEM-20-001-ID.md) 已验收 leftover **SkillManifest 身份信封 Domain** 半边（schemaVersion `"1"` + 三身份串；不解 timeout / secrets / persist / 001 整页）。独立切片 [`WO-ITEM-20-001-TRIGGER`](./WO-ITEM-20-001-TRIGGER.md) 已验收 leftover **SkillManifest trigger 信封 Domain** 半边（闭集 `{ trigger }`；`userInvocable`/`autoInvocable` typeof boolean；不解 timeout 数值界 / secrets 数组 / persist / 001 整页）。独立切片 [`WO-ITEM-20-001-REQ`](./WO-ITEM-20-001-REQ.md) 已验收 leftover **SkillSecretRequirement 信封 Domain** 半边（闭集五键；不解数组冲突 / Host 注入 / persist / 001 整页）。独立切片 [`WO-ITEM-20-001-BODY`](./WO-ITEM-20-001-BODY.md) 已验收 leftover **SkillManifest body 信封 Domain** 半边（闭集恰好 `{ execution, idempotency, trigger }`；必须抽出 CORE 两键与 TRIGGER 一键；不解 timeout 数值界 / secrets 数组 / persist / 001 整页）。独立切片 [`WO-ITEM-20-001-HEAD`](./WO-ITEM-20-001-HEAD.md) 已验收 leftover **SkillManifest head 信封 Domain** 半边（闭集恰好 `{ schemaVersion, id, version, description, execution, idempotency, trigger }`；必须抽出 ID 四键与 BODY 三键；不解 timeout 数值界 / secrets 数组 / persist / 独立 ID wrap / 独立 BODY wrap / 001 整页）。独立切片 [`WO-ITEM-20-001-ENTRY`](./WO-ITEM-20-001-ENTRY.md) 已验收 leftover **SkillSourceEntry 信封 Domain** 半边（必须调用 001-I；`entryRef` leftover 钉 ExactRef；`ignored` leftover 钉 boolean；不解 byteLength 数值界 / contentHash / persist / SkillResourceDeclaration / allowedToolRefs 数组 / 001 整页）。独立切片 [`WO-ITEM-20-001-META`](./WO-ITEM-20-001-META.md) 已验收 leftover **Skill register meta 信封 Domain** 半边（必须调用 001-K；三串 leftover 钉 identity；不解 timeout 数值界 / secrets 数组 / persist / manifest / 001 整页）。独立切片 [`WO-ITEM-20-001-UPDATE`](./WO-ITEM-20-001-UPDATE.md) 已验收 leftover **Skill update meta 信封 Domain** 半边（`skillRef` leftover 钉 ExactRef；不解 timeout 数值界 / secrets 数组 / persist / manifest / 调用 META / 001 整页）。独立切片 [`WO-ITEM-20-001-DISCOVER`](./WO-ITEM-20-001-DISCOVER.md) 已验收 leftover **Skill discovery 信封 Domain** 半边（必须调用 001-F；两枚 ExactRef leftover 钉；不解 deadlineAt / persist / source I/O / 001 整页）。独立切片 [`WO-ITEM-20-001-UNREGISTER`](./WO-ITEM-20-001-UNREGISTER.md) 已验收 leftover **Skill unregister meta 信封 Domain** 半边（`skillRef` leftover 钉 ExactRef；不解 persist / 调用 UPDATE / 001 整页）。独立切片 [`WO-ITEM-20-001-PACK`](./WO-ITEM-20-001-PACK.md) 已验收 leftover **Skill register pack 信封 Domain** 半边（闭集恰好 `{ origin, provenance, licenseId, idempotencyKey, manifest }`；必须抽出 META 四键与 HEAD 七键；不解 persist / `prologue.skill.input.v1` / 001 整页）。独立切片 [`WO-ITEM-20-001-REWRITE`](./WO-ITEM-20-001-REWRITE.md) 已验收 leftover **Skill update pack 信封 Domain** 半边（闭集恰好 `{ skillRef, expectedRevision, provenance, licenseId, idempotencyKey, manifest }`；必须抽出 UPDATE 五键与 HEAD 七键；不解 persist / `prologue.skill.input.v1` / 调用 PACK/META / 001 整页）。独立切片 [`WO-ITEM-20-001-STATUS`](./WO-ITEM-20-001-STATUS.md) 已验收 leftover **Skill snapshot status 信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, state, registryRevision, semanticVersion }`；必须抽出 `{ state }` 调用 001-G；不解 persist / fingerprint digest / `prologue.skill.input.v1` / 调用 HEAD/PACK / 001 整页）。独立切片 [`WO-ITEM-20-001-SNAP`](./WO-ITEM-20-001-SNAP.md) 已验收 leftover **Skill snapshot 信封 Domain** 半边（闭集恰好 `{ schemaVersion, ref, state, registryRevision, semanticVersion, manifest }`；必须抽出 STATUS 五键与 HEAD 七键；不解 persist / fingerprint digest / `prologue.skill.input.v1` / 调用 PACK/001-G / 001 整页）。独立切片 [`WO-ITEM-20-001-DEADLINE`](./WO-ITEM-20-001-DEADLINE.md) 已验收 leftover **Skill discovery deadlineAt 信封 Domain** 半边（闭集恰好 `{ sourceRef, ignoreSnapshotRef, maxEntries, maxBytes, deadlineAt }`；必须抽出 DISCOVER 四键；`deadlineAt` leftover 钉 identity；不解 Date / persist / `prologue.skill.input.v1` / 调用 001-F / 001 整页）。独立切片 [`WO-ITEM-20-001-RESOLVE`](./WO-ITEM-20-001-RESOLVE.md) 已验收 leftover **Skill pack resolve 信封 Domain** 半边（闭集恰好 `{ packSourceRef, requestedRef, deadlineAt }`；ExactRef + 两身份串；不解 Date / persist / `prologue.skill.input.v1` / 调用 PACK/DISCOVER/DEADLINE / 001 整页）。独立切片 [`WO-ITEM-20-001-EXACT`](./WO-ITEM-20-001-EXACT.md) 已验收 leftover **Skill pack exact-commit 信封 Domain** 半边（闭集恰好 `{ packSourceRef, provenance, licenseId }`；ExactRef + 两身份串；`commitHash` extra；不解 Date / persist / digest / `prologue.skill.input.v1` / 调用 RESOLVE/PACK/META / 001 整页）。独立切片 [`WO-ITEM-20-001-FETCH`](./WO-ITEM-20-001-FETCH.md) 已验收 leftover **Skill pack fetch 信封 Domain** 半边（闭集恰好 `{ exactCommit, deadlineAt, idempotencyKey }`；必须抽出 nested exactCommit 调用 EXACT；两身份串 leftover；`expectedDigest` extra；不解 Date / persist / digest / `prologue.skill.input.v1` / 调用 RESOLVE/PACK/META / 001 整页）。独立切片 [`WO-ITEM-20-001-RESUME`](./WO-ITEM-20-001-RESUME.md) 已验收 leftover **finite skill resume 信封 Domain** 半边（闭集恰好 `{ runRef, expectedRevision, idempotencyKey }`；`runRef` leftover 钉 ExactRef finite-skill-run；`expectedRevision` leftover 钉正整数非 `-0`；`idempotencyKey` leftover 钉 identity；`abortSignal` extra；不解 persist / timeout / digest / `prologue.skill.input.v1` / 调用 FETCH/EXACT / 独立 `{ runRef }` / 001 整页）。独立切片 [`WO-ITEM-20-001-INTENT`](./WO-ITEM-20-001-INTENT.md) 已验收 leftover **Skill intent 核心信封 Domain** 半边（闭集恰好 `{ ref, skillRef, expiresAt }`；两枚 ExactRef leftover；`expiresAt` leftover 钉 identity；hashes / runRef extra；不解 Date / persist / digest / `prologue.skill.input.v1` / 调用 RESUME/001-H / 独立 `{ ref }` / 两键 `{ ref, skillRef }` / 缺 expiresAt 退回两键 / 001 整页）。独立切片 [`WO-ITEM-20-001-RUN`](./WO-ITEM-20-001-RUN.md) 已验收 leftover **Skill intent runRef 信封 Domain** 半边（闭集恰好 INTENT 三键 + `runRef`；必须抽出 INTENT 三键；`runRef` leftover 钉 ExactRef `"agent-run"`；不解 Date / persist / digest / `prologue.skill.input.v1` / 调用 RESUME/001-H / 独立 `{ runRef }` / 缺 runRef 退回 INTENT / 001 整页）。独立切片 [`WO-ITEM-20-001-TURN`](./WO-ITEM-20-001-TURN.md) 已验收 leftover **Skill intent turnRef 信封 Domain** 半边（闭集恰好 RUN 四键 + `turnRef`；必须抽出 RUN 四键；`turnRef` leftover 钉 ExactRef `"turn"`；不解 Date / persist / digest / `prologue.skill.input.v1` / 调用 INTENT/RESUME/001-H / 独立 `{ turnRef }` / 缺 turnRef 退回 RUN / 001 整页）。独立切片 [`WO-ITEM-20-001-BLOB`](./WO-ITEM-20-001-BLOB.md) 已验收 leftover **Skill register pack blob 信封 Domain** 半边（闭集恰好 PACK 五键 + `contentRef`；必须抽出 PACK 五键；`contentRef` leftover 钉 ExactRef `"result-resource"`；`content` extra 禁止 dual-required；不解 persist / timeout 数值界 / secrets 数组 / hashes / `prologue.skill.input.v1` / 调用 INLINE/META/HEAD / 独立 `{ contentRef }` / 缺 contentRef 退回 PACK / 001 整页）。独立切片 [`WO-ITEM-20-001-PATCH`](./WO-ITEM-20-001-PATCH.md) 已验收 leftover **Skill update pack blob 信封 Domain** 半边（闭集恰好 REWRITE 六键 + `contentRef`；必须抽出 REWRITE 六键；`contentRef` leftover 钉 ExactRef `"result-resource"`；`content` extra 禁止 dual-required；不解 persist / timeout 数值界 / secrets 数组 / hashes / `prologue.skill.input.v1` / 调用 PACK/BLOB/META/HEAD/INLINE / 独立 `{ contentRef }` / 缺 contentRef 退回 REWRITE / 001 整页）。独立切片 [`WO-ITEM-20-001-INVOKE`](./WO-ITEM-20-001-INVOKE.md) 已验收 leftover **SkillInvocationHandle 核心信封 Domain** 半边（闭集恰好 `{ invocationRef, operationRef, state, mode, replayed }`；必须抽出 `{ kind: mode }` 调用 001-B；两枚 ExactRef leftover；`state` leftover 钉七字面；`replayed` leftover 钉 boolean；childRef/resultRef extra；不解 persist / digest / timeout / `prologue.skill.input.v1` / 调用 001-H/PATCH/TURN / 独立 `{ kind }` / leftover 钉 childRef+resultRef 双 NEW optional / 缺 mode 退回 001-B / 001 整页）。独立切片 [`WO-ITEM-20-001-CHILD`](./WO-ITEM-20-001-CHILD.md) 已验收 leftover **SkillInvocationHandle childRef 信封 Domain** 半边（闭集恰好 INVOKE 五键 + `childRef`；必须抽出 INVOKE 五键；`childRef` leftover 钉 ExactRef `"subagent-run"`；`resultRef` extra 禁止 dual-required；不解 persist / digest / timeout / hashes / `content` identity / `prologue.skill.input.v1` / 调用 001-B/001-H/PATCH/TURN / 独立 `{ childRef }` / leftover 钉 resultRef / 缺 childRef 退回 INVOKE / 001 整页）。PACK / REWRITE 已验收。**本页仍 `incomplete/blocked`，不得标 ready。** 10-002 / 08-004 / 22-001-A / 28-001 / 31-001 / 23-001-A 不得借本页标 ready。

最小 I/O 纠偏（不可冻）：`inputFingerprint` / `contentHash` / `sourceFingerprint` / `snapshotFingerprint` / `argsHash` / `effectivePermissionHash` 均无 tag、FRAME、排除集。persist-intent 信封键未写。禁止发明 `prologue.skill.input.v1`。DAG unique/exists/DFS leftover 已由 001-DAG 关闭。finite execution+DAG 信封由 001-FINITE 领取。SkillManifest 核心信封由 001-CORE 领取。SkillManifest 身份信封由 001-ID 领取。SkillManifest trigger 信封已由 001-TRIGGER 关闭。SkillSecretRequirement 信封已由 001-REQ 关闭。SkillManifest body 信封已由 001-BODY 关闭。SkillManifest head 信封已由 001-HEAD 关闭。SkillSourceEntry 信封已由 001-ENTRY 关闭。Skill register meta 信封已由 001-META 关闭。Skill update meta 信封已由 001-UPDATE 关闭。Skill discovery 信封已由 001-DISCOVER 关闭。Skill unregister meta 信封已由 001-UNREGISTER 关闭。Skill register pack 信封已由 001-PACK 关闭。Skill register pack blob 信封已由 001-BLOB 关闭。Skill update pack 信封已由 001-REWRITE 关闭。Skill update pack blob 信封已由 001-PATCH 关闭。SkillInvocationHandle 核心信封已由 001-INVOKE 关闭。SkillInvocationHandle childRef 信封已由 001-CHILD 关闭。Skill snapshot status 信封已由 001-STATUS 关闭。Skill snapshot 信封已由 001-SNAP 关闭。Skill intent 核心信封已由 001-INTENT 领取。Skill intent runRef 信封已由 001-RUN 领取。Skill intent turnRef 信封已由 001-TURN 领取。SkillRegisterInput.content SafeInlineText identity 未钉。timeoutMs 数值界未钉。requiredSecrets 数组冲突未钉。SkillResourceDeclaration.maxBytes 数值界未钉，不得冻 resources 信封。allowedToolRefs 数组长度未钉。INLINE content 闭集由 001-INLINE 领取。execution 信封由 001-EXEC 领取。capabilityRef 由 001-CAP 领取。binding 信封由 001-BIND 领取。step 信封已由 001-STEP 关闭。

开工前必须补齐：必要背景、架构调用链、模块职责、控制逻辑、精确 Contract/Behavior、文件范围、前置任务、验收案例与测试命令。

## 1. 功能与目标

Deliver Skill manifest, intent, invocation and finite domain with exact refs, bounded outputs, stable errors and evidence for the frozen ACT-ITEM-20-001 boundary.

> 这是候选描述，不代表 Contract 已冻结。

## 2. 必要背景与系统边界

待设计：说明为什么做、处于哪一层、真实消费者、上游/下游 owner，以及明确不做什么。

## 3. 架构位置与调用链

待设计：给出实际组件、输入输出、副作用边界，以及从 public/application/domain/port/adapter 到 receipt/event 的完整调用链。

## 4. 技术逻辑

待设计：写清模块职责、关键算法和顺序、状态转换、幂等/并发/失败/恢复机制，以及禁止的替代实现。

## 5. Contract

待设计：逐项写出本任务消费或产出的 Contract，包括 input、output、stable error、Mock、consumer 和 versioning。

Contract 未完成前不得编码；实现者不能自行补猜公共 API 或 Port 语义。

## 6. 行为与边界

待设计：覆盖正常、校验失败、取消/超时、并发、崩溃恢复、安全与隐私行为，并列出唯一允许修改的文件。

## 7. 验收

待设计：至少提供正向、负向、边界、恢复和并发案例，以及可直接运行的 typecheck/lint/test 命令与 Definition of Done。

## 8. 失败与恢复

- 当前状态下任何产品写入都属于越界。
- 若已有试验代码，只能作为设计输入，不能用它反向替代 Contract 或验收标准。
- 设计完成后将本页更新为 `设计状态=ready`；前置完成后再将执行状态更新为 `ready`。

## 9. 开工顺序

1. 维护者补齐第 1～8 节，并确认前置 Work Order。
2. 评审功能目标、技术逻辑、Contract、边界、文件清单和验收案例。
3. 只有页首同时为 `ready / ready` 时，执行者才开始修改代码。

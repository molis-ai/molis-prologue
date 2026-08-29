# ITEM-20 Skill 行为

## 状态约束

SkillIntent 状态为 prepared → accepted | expired | rejected；accepted 后绑定 exact Skill snapshot 与权限 hash。调用 Operation 复用公共状态机，FORK 额外绑定唯一 `childRef: ExactRef<"subagent-run">`。

`WO-ITEM-20-001-A` 已验收 Domain 三键：`totalSteps 1..64`、`modelCalls 0..16`、`capabilityCalls 0..64`。steps / deadline / discovery / INLINE / FORK 仍归 001 整页。

`WO-ITEM-20-001-B` 已验收 Domain execution `kind`：`finite|INLINE|FORK`。未知字面为 `SKILL_INVALID_MANIFEST`。DAG / content / fingerprint 仍归 001 整页。

`WO-ITEM-20-001-C` 已验收 Domain `idempotency`：`none|caller_key|pure`。未知字面为 `SKILL_INVALID_MANIFEST`。persist / receipt replay 仍归 001 整页。

`WO-ITEM-20-001-D` 已验收 Domain `onError`：`stop|continue_with_error|compensate`。未知字面为 `SKILL_INVALID_MANIFEST`。DAG / compensate 目标仍归 001 整页。

`WO-ITEM-20-001-E` 已验收 Domain 单步 `deadlineMs 1..300000`。decode 为 `SKILL_INVALID_MANIFEST`，越界为 `SKILL_LIMIT_EXCEEDED`。DAG / Clock 仍归 001 整页。

`WO-ITEM-20-001-F` 已验收 Domain discovery budget：`maxEntries 1..10000`、`maxBytes 1..67108864`。decode 为 `SKILL_INVALID_MANIFEST`，越界为 `SKILL_LIMIT_EXCEEDED`。source / fingerprint 仍归 001 整页。

`WO-ITEM-20-001-G` 已验收 Domain `SkillState`：`active|disabled|tombstoned`。未知字面为 `SKILL_INVALID_MANIFEST`。转移表 / fingerprint 仍归 001 整页。

`WO-ITEM-20-001-H` 已验收 Domain `SkillIntentState`：`prepared|accepted|rejected|expired`。未知字面为 `SKILL_INVALID_MANIFEST`。转移表 / persist 仍归 001 整页。

`WO-ITEM-20-001-I` 已验收 Domain source-entry `kind`：`regular-file|directory|symlink|device`。未知字面为 `SKILL_INVALID_MANIFEST`。source I/O / fingerprint 仍归 001 整页。

`WO-ITEM-20-001-J` 已验收 Domain binding `from`：`args|step`。未知 kind 为 `SKILL_INVALID_MANIFEST`。pointer / DAG 仍归 001 整页。

`WO-ITEM-20-001-K` 已验收 Domain register `origin`：`app|directory|git-pack`。未知字面为 `SKILL_INVALID_MANIFEST`。source I/O / git pack 仍归 001 整页。

`WO-ITEM-20-001-INLINE` 只证明 INLINE/FORK `contentRef` 闭集。必须调用 001-B。`finite` / extra `steps` 为 `SKILL_INVALID_MANIFEST`。不读正文。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-20-023`。

`WO-ITEM-20-001-EXEC` 只证明 execution 信封。必须调用 001-A / 001-B / 001-INLINE。finite `totalSteps` 必须等于 `steps.length`。不解码 step 成员。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-20-024`。

`WO-ITEM-20-001-CAP` 只证明 finite step `capabilityRef` 四 kind ExactRef。未知 kind / extra / 空 id 为 `SKILL_INVALID_MANIFEST`。不解 step id。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-20-025`。

`WO-ITEM-20-001-BIND` 只证明 `FiniteSkillBinding` 信封：必须调用 001-J。pointer leftover 钉 identity UTF-8 `1..256`。不解 JSON Pointer。unknown from / extra / 空 pointer 为 `SKILL_INVALID_MANIFEST`。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-20-026`。

`WO-ITEM-20-001-STEP` 已验收 `FiniteSkillStep` 信封：必须调用 001-D / 001-E / CAP / BIND。deadline 越界为 `SKILL_LIMIT_EXCEEDED`。不解 DAG cycle。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-20-027`。

`WO-ITEM-20-001-DAG` 已验收 finite `steps` DAG：必须调用 STEP。跨步 unique / exists leftover 钉。环为 `SKILL_DAG_CYCLE`。65 步为 `SKILL_LIMIT_EXCEEDED`。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-20-028`。

`WO-ITEM-20-001-FINITE` 只证明 finite execution + DAG 信封：必须调用 EXEC / DAG。INLINE extra。EXEC 合法 `{}` 成员仍为 `SKILL_INVALID_MANIFEST`。环为 `SKILL_DAG_CYCLE`。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-20-029`。

`WO-ITEM-20-001-CORE` 只证明 SkillManifest 核心信封：必须调用 001-C / EXEC；finite 必须调用 FINITE。`timeoutMs` / `requiredSecrets` extra。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-20-030`。

`WO-ITEM-20-001-ID` 只证明 SkillManifest 身份信封：`schemaVersion` leftover 钉 `"1"`。id/version/description leftover 钉 identity。`timeoutMs` / `requiredSecrets` / `execution` extra。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-20-031`。

`WO-ITEM-20-001-TRIGGER` 只证明 SkillManifest trigger 信封：闭集 `{ trigger }`。`trigger` 闭集恰好 `{ userInvocable, autoInvocable }`。两键 leftover 钉 `typeof === "boolean"`。`0` / `1` / `"true"` 非法。`timeoutMs` / `execution` / `requiredSecrets` / `schedule` extra。不 persist。不调用 CORE / ID / EXEC / 001-C。不得把 001 整页标 ready。fixture `FX-ITEM-20-032`。

`WO-ITEM-20-001-REQ` 只证明 SkillSecretRequirement 信封：闭集 `{ id, kind, injectionName, required, setupHintCode }`。`kind` leftover 钉 `environment|credential-file`。三串 leftover 钉 identity。`required` leftover 钉 boolean。`value` / `path` extra。不解数组冲突。不注入。不 persist。不调用 plugin Domain。不得把 001 整页标 ready。fixture `FX-ITEM-20-033`。

`WO-ITEM-20-001-BODY` 只证明 SkillManifest body 信封：闭集 `{ execution, idempotency, trigger }`。必须抽出 CORE 两键与 TRIGGER 一键。不得把 trigger 喂给 CORE。CORE 合法两键缺 trigger 为 `SKILL_INVALID_MANIFEST`。`timeoutMs` / `requiredSecrets` extra。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-20-034`。

`WO-ITEM-20-001-HEAD` 只证明 SkillManifest head 信封：闭集 `{ schemaVersion, id, version, description, execution, idempotency, trigger }`。必须抽出 ID 四键与 BODY 三键。不得把同一根对象整包喂给 ID/BODY。BODY 合法三键缺身份为 `SKILL_INVALID_MANIFEST`。ID 合法四键缺 body 为 `SKILL_INVALID_MANIFEST`。`timeoutMs` / `requiredSecrets` extra。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-20-035`。

`WO-ITEM-20-001-ENTRY` 只证明 SkillSourceEntry 信封：闭集 `{ entryRef, kind, ignored }`。必须抽出 `{ kind }` 调用 001-I。不得把 `entryRef` / `ignored` 喂给 001-I。001-I 合法一键缺 `entryRef`/`ignored` 为 `SKILL_INVALID_MANIFEST`。`entryRef` leftover 钉 ExactRef。`ignored` leftover 钉 boolean。`byteLength` / `contentHash` extra。不 persist。不得把 001 整页标 ready。fixture `FX-ITEM-20-036`。

`WO-ITEM-20-001-META` 只证明 Skill register meta 信封：闭集 `{ origin, provenance, licenseId, idempotencyKey }`。必须抽出 `{ origin }` 调用 001-K。不得把三串喂给 001-K。001-K 合法 `{ origin:"app" }` 缺三串为 `SKILL_INVALID_MANIFEST`。三串 leftover 钉 identity。`manifest` / `content` / `contentRef` extra。不解 timeout 数值界 / secrets 数组 / persist。不发明 `SKILL_REGISTER_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-20-037`。

`WO-ITEM-20-001-UPDATE` 已验收 Skill update meta 信封：闭集 `{ skillRef, expectedRevision, provenance, licenseId, idempotencyKey }`。`skillRef` leftover 钉 ExactRef `"skill"`。`expectedRevision` leftover 钉正整数非 `-0`。三串 leftover 钉 identity。`manifest` / `origin` / `content` extra。不解 timeout 数值界 / secrets 数组 / persist。不调用 META。不发明 `SKILL_UPDATE_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-20-038`。

`WO-ITEM-20-001-DISCOVER` 已验收 Skill discovery 信封：闭集 `{ sourceRef, ignoreSnapshotRef, maxEntries, maxBytes }`。必须抽出 `{ maxEntries, maxBytes }` 调用 001-F。不得把两枚 ExactRef 喂给 001-F。001-F 合法两键缺 ExactRef 为 `SKILL_INVALID_MANIFEST`。`sourceRef` leftover 钉 ExactRef `"skill-source"`。`ignoreSnapshotRef` leftover 钉 ExactRef `"ignore-snapshot"`。`deadlineAt` / `abortSignal` extra。不解 persist / source I/O。不发明 `SKILL_DISCOVERY_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-20-039`。

`WO-ITEM-20-001-UNREGISTER` 已验收 Skill unregister meta 信封：闭集 `{ skillRef, expectedRevision, idempotencyKey }`。`skillRef` leftover 钉 ExactRef `"skill"`。`expectedRevision` leftover 钉正整数非 `-0`。`idempotencyKey` leftover 钉 identity。`provenance` / `origin` extra。不解 persist。不调用 UPDATE。不发明 `SKILL_UNREGISTER_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-20-040`。

`WO-ITEM-20-001-PACK` 已验收 Skill register pack 信封：闭集 `{ origin, provenance, licenseId, idempotencyKey, manifest }`。必须抽出 META 四键与 HEAD 七键。不得把 manifest 喂给 META。`content` / `contentRef` extra。不解 persist。不发明 `SKILL_REGISTER_INVALID` / `prologue.skill.input.v1`。不得把 001 整页标 ready。fixture `FX-ITEM-20-041`。

`WO-ITEM-20-001-REWRITE` 已验收 Skill update pack 信封：闭集 `{ skillRef, expectedRevision, provenance, licenseId, idempotencyKey, manifest }`。必须抽出 UPDATE 五键与 HEAD 七键。不得把 manifest 喂给 UPDATE。`content` / `origin` extra。不解 persist。不调用 META / PACK。不发明 `SKILL_REWRITE_INVALID` / `prologue.skill.input.v1`。不得把 001 整页标 ready。fixture `FX-ITEM-20-042`。

`WO-ITEM-20-001-STATUS` 已验收 Skill snapshot status 信封：闭集 `{ schemaVersion, ref, state, registryRevision, semanticVersion }`。必须抽出 `{ state }` 调用 001-G。不得把 `ref` / `schemaVersion` 喂给 001-G。001-G 合法 `{ state }` 缺其余四键为 `SKILL_INVALID_MANIFEST`。`schemaVersion` leftover 钉数字 `1`。`ref` leftover 钉 ExactRef `"skill"`。`registryRevision` leftover 钉正整数非 `-0`。`semanticVersion` leftover 钉 identity。`manifest` / `contentHash` extra。不解 persist / fingerprint digest。不调用 HEAD / PACK。不发明 `SKILL_SNAPSHOT_INVALID` / `prologue.skill.input.v1`。不得把 001 整页标 ready。fixture `FX-ITEM-20-043`。

`WO-ITEM-20-001-SNAP` 已验收 Skill snapshot 信封：闭集 `{ schemaVersion, ref, state, registryRevision, semanticVersion, manifest }`。必须抽出 STATUS 五键与 HEAD 七键。不得把 manifest 喂给 STATUS。STATUS 合法五键缺 manifest 为 `SKILL_INVALID_MANIFEST`。HEAD 合法七键作为根为 `SKILL_INVALID_MANIFEST`。hashes extra。不解 persist / fingerprint digest。不调用 PACK / 001-G。不发明 `SKILL_SNAPSHOT_INVALID` / `prologue.skill.input.v1`。不得把 001 整页标 ready。fixture `FX-ITEM-20-044`。

`WO-ITEM-20-001-DEADLINE` 已验收 Skill discovery deadlineAt 信封：闭集 `{ sourceRef, ignoreSnapshotRef, maxEntries, maxBytes, deadlineAt }`。必须抽出 DISCOVER 四键。不得把 `deadlineAt` 喂给 DISCOVER。DISCOVER 合法四键缺 `deadlineAt` 为 `SKILL_INVALID_MANIFEST`。`deadlineAt` leftover 钉 identity。`abortSignal` extra。不解 Date / persist。不调用 001-F。不发明 `SKILL_DISCOVERY_INVALID` / `prologue.skill.input.v1`。不得把 001 整页标 ready。fixture `FX-ITEM-20-045`。

`WO-ITEM-20-001-RESOLVE` 已验收 Skill pack resolve 信封：闭集 `{ packSourceRef, requestedRef, deadlineAt }`。`packSourceRef` leftover 钉 ExactRef `"skill-pack-source"`。`requestedRef` leftover 钉 identity。`deadlineAt` leftover 钉 identity。digest extra。不解 Date / persist。不调用 PACK / DISCOVER / DEADLINE。不发明 `SKILL_PACK_INVALID` / `prologue.skill.input.v1`。不得把 001 整页标 ready。fixture `FX-ITEM-20-046`。

`WO-ITEM-20-001-EXACT` 已验收 Skill pack exact-commit 信封：闭集 `{ packSourceRef, provenance, licenseId }`。`packSourceRef` leftover 钉 ExactRef `"skill-pack-source"`。`provenance` leftover 钉 identity。`licenseId` leftover 钉 identity。`commitHash` extra。不解 Date / persist / digest。不调用 RESOLVE / PACK / META。不发明 `SKILL_PACK_INVALID` / `prologue.skill.input.v1`。不得把 001 整页标 ready。fixture `FX-ITEM-20-047`。

`WO-ITEM-20-001-FETCH` 已验收 Skill pack fetch 信封：闭集 `{ exactCommit, deadlineAt, idempotencyKey }`。必须抽出 nested `exactCommit` 调用 EXACT。不得把 `deadlineAt`/`idempotencyKey` 喂给 EXACT。EXACT 合法三键作为根为 `SKILL_INVALID_MANIFEST`。`deadlineAt` leftover 钉 identity。`idempotencyKey` leftover 钉 identity。`expectedDigest` extra。不解 Date / persist / digest。不调用 RESOLVE / PACK / META。不发明 `SKILL_PACK_INVALID` / `prologue.skill.input.v1`。不得把 001 整页标 ready。fixture `FX-ITEM-20-048`。

`WO-ITEM-20-001-RESUME` 已验收 finite skill resume 信封：闭集 `{ runRef, expectedRevision, idempotencyKey }`。`runRef` leftover 钉 ExactRef `"finite-skill-run"`。`expectedRevision` leftover 钉正整数非 `-0`。`idempotencyKey` leftover 钉 identity。`abortSignal` extra。FETCH 合法三键对本刀非法。本刀合法三键对 FETCH 非法。不解 persist / timeout / digest。不调用 FETCH / EXACT / PACK。不发明 `SKILL_RESUME_INVALID` / `prologue.skill.input.v1`。不得把 001 整页标 ready。fixture `FX-ITEM-20-049`。

`WO-ITEM-20-001-INTENT` 已验收 Skill intent 核心信封：闭集 `{ ref, skillRef, expiresAt }`。`ref` leftover 钉 ExactRef `"skill-intent"`。`skillRef` leftover 钉 ExactRef `"skill"`。`expiresAt` leftover 钉 identity。`runRef` / hashes extra。RESUME 合法三键对本刀非法。本刀合法三键对 RESUME 非法。001-H 合法 `{ state }` 对本刀非法。缺 `expiresAt` 不得退回两键。不解 Date / persist / digest。不调用 RESUME / 001-H / FETCH。不发明 `SKILL_INTENT_INVALID` / `prologue.skill.input.v1`。不得把 001 整页标 ready。fixture `FX-ITEM-20-050`。

`WO-ITEM-20-001-RUN` 已验收 Skill intent runRef 信封：闭集 INTENT 三键 + `runRef`。必须抽出 INTENT 三键。不得把 `runRef` 喂给 INTENT。INTENT 合法三键缺 `runRef` 为 `SKILL_INVALID_MANIFEST`。本刀合法四键对 INTENT 非法。`runRef` leftover 钉 ExactRef `"agent-run"`。`turnRef` / hashes extra。不解 Date / persist / digest。不调用 RESUME / 001-H / FETCH。不发明 `SKILL_INTENT_INVALID` / `prologue.skill.input.v1`。不得把 001 整页标 ready。fixture `FX-ITEM-20-051`。

`WO-ITEM-20-001-TURN` 已验收 Skill intent turnRef 信封：闭集 RUN 四键 + `turnRef`。必须抽出 RUN 四键。不得把 `turnRef` 喂给 RUN。RUN 合法四键缺 `turnRef` 为 `SKILL_INVALID_MANIFEST`。本刀合法五键对 RUN 非法。`turnRef` leftover 钉 ExactRef `"turn"`。hashes extra。不解 Date / persist / digest。不调用 INTENT / RESUME / 001-H / FETCH。不发明 `SKILL_INTENT_INVALID` / `SKILL_TURN_INVALID` / `prologue.skill.input.v1`。不得把 001 整页标 ready。fixture `FX-ITEM-20-052`。

`WO-ITEM-20-001-BLOB` 已验收 Skill register pack blob 信封：闭集 PACK 五键 + `contentRef`。必须抽出 PACK 五键。不得把 `contentRef` 喂给 PACK。PACK 合法五键缺 `contentRef` 为 `SKILL_INVALID_MANIFEST`。本刀合法六键对 PACK 非法。`contentRef` leftover 钉 ExactRef `"result-resource"`。`content` extra，禁止 dual-required。不解 persist / timeout 数值界 / secrets 数组 / hashes。不调用 INLINE / META / HEAD。不发明 `SKILL_BLOB_INVALID` / `SKILL_REGISTER_INVALID` / `prologue.skill.input.v1`。不得把 001 整页标 ready。fixture `FX-ITEM-20-053`。

`WO-ITEM-20-001-PATCH` 已验收 Skill update pack blob 信封：闭集 REWRITE 六键 + `contentRef`。必须抽出 REWRITE 六键。不得把 `contentRef` 喂给 REWRITE。REWRITE 合法六键缺 `contentRef` 为 `SKILL_INVALID_MANIFEST`。本刀合法七键对 REWRITE 非法。`contentRef` leftover 钉 ExactRef `"result-resource"`。`content` extra，禁止 dual-required。不解 persist / timeout 数值界 / secrets 数组 / hashes。不调用 PACK / BLOB / META / HEAD / INLINE。不发明 `SKILL_PATCH_INVALID` / `SKILL_REWRITE_INVALID` / `prologue.skill.input.v1`。不得把 001 整页标 ready。fixture `FX-ITEM-20-054`。

`WO-ITEM-20-001-INVOKE` 已验收 SkillInvocationHandle 核心信封：闭集 `{ invocationRef, operationRef, state, mode, replayed }`。必须抽出 `{ kind: mode }` 调用 001-B。不得把 refs / `state` / `replayed` 喂给 001-B。001-B 合法 `{ kind:"INLINE" }` 缺五键为 `SKILL_INVALID_MANIFEST`。本刀合法五键对 001-B 非法。`invocationRef` leftover 钉 ExactRef `"skill-invocation"`。`operationRef` leftover 钉 ExactRef `"operation"`。`state` leftover 钉七字面。`replayed` leftover 钉 boolean。`childRef` extra。`resultRef` extra 仍为本刀 extra；wrapping leftover 已由 001-JOIN 领取。extra-result 仍为本刀 extra。PATCH 合法七键对本刀非法。TURN 合法五键对本刀非法。001-H 合法 `{ state:"prepared" }` 对本刀非法。缺 `mode` 不得退回 001-B。不解 persist / digest / timeout。不发明 `SKILL_INVOCATION_INVALID` / `SKILL_HANDLE_INVALID` / `prologue.skill.input.v1`。不得 leftover 钉 childRef+resultRef 双 NEW optional / hashes / timeoutMs。不得把 001 整页标 ready。fixture `FX-ITEM-20-055`。

`WO-ITEM-20-001-CHILD` 已验收 SkillInvocationHandle childRef 信封：闭集 INVOKE 五键 + `childRef`。必须抽出 INVOKE 五键。不得把 `childRef` 喂给 INVOKE。INVOKE 合法五键缺 `childRef` 为 `SKILL_INVALID_MANIFEST`。本刀合法六键对 INVOKE 非法。`childRef` leftover 钉 ExactRef `"subagent-run"`。`resultRef` extra，禁止 dual-required。PATCH 合法七键对本刀非法。TURN 合法五键对本刀非法。001-B 合法 `{ kind:"INLINE" }` 对本刀非法。001-H 合法 `{ state:"prepared" }` 对本刀非法。缺 `childRef` 不得退回 INVOKE。不解 persist / digest / timeout。不发明 `SKILL_CHILD_INVALID` / `SKILL_INVOCATION_INVALID` / `prologue.skill.input.v1`。不得 leftover 钉 resultRef / hashes / timeoutMs / content identity。不得把 001 整页标 ready。fixture `FX-ITEM-20-056`。

`WO-ITEM-20-001-YIELD` 已验收 SkillInvocationHandle resultRef 信封：闭集 CHILD 六键 + `resultRef`。必须抽出 CHILD 六键。不得把 `resultRef` 喂给 CHILD。CHILD 合法六键缺 `resultRef` 为 `SKILL_INVALID_MANIFEST`。本刀合法七键对 CHILD 非法。`resultRef` leftover 钉 ExactRef `"result-resource"`。INVOKE 合法五键对本刀非法。PATCH 合法七键对本刀非法。TURN 合法五键对本刀非法。001-B 合法 `{ kind:"INLINE" }` 对本刀非法。001-H 合法 `{ state:"prepared" }` 对本刀非法。缺 `resultRef` 不得退回 CHILD。不解 persist / digest / timeout。不发明 `SKILL_YIELD_INVALID` / `SKILL_CHILD_INVALID` / `prologue.skill.input.v1`。不得 leftover 钉 hashes / timeoutMs / content identity。不得 dual-required。不得独立 `{ resultRef }` wrap。不得把 001 整页标 ready。fixture `FX-ITEM-20-057`。

`WO-ITEM-20-001-JOIN` 冻结 SkillInvocationHandle INVOKE+resultRef 信封：闭集 INVOKE 五键 + `resultRef`。必须抽出 INVOKE 五键调用 `validateSkillInvocationHandleCoreV1`。不得把 `resultRef` 喂给 INVOKE。INVOKE 合法五键缺 `resultRef` 为 `SKILL_INVALID_MANIFEST`。本刀合法六键对 INVOKE 非法。CHILD 合法六键对本刀非法。YIELD 合法七键对本刀非法。`resultRef` leftover 钉 ExactRef `"result-resource"`。CHILD 已 leftover 钉 INVOKE+childRef 兄弟信封；JOIN 是 INVOKE 五键 + resultRef。YIELD wrapping CHILD leftover-pin resultRef 是另一闭集，不得重冻。缺 `resultRef` 不得退回 INVOKE。不解 persist / digest / timeout。不调用 CHILD / YIELD / 001-B / 001-H / PATCH / TURN / kernel `validateExactRef`。不发明 `SKILL_JOIN_INVALID` / `SKILL_YIELD_INVALID` / `SKILL_CHILD_INVALID`。禁止 wrapping INVOKE leftover-pin childRef。禁止 wrapping CHILD leftover-pin resultRef。禁止 wrapping YIELD leftover-pin hashes/timeoutMs/content identity。禁止 dual-required。不得 leftover 钉 hashes / timeoutMs / content identity / childRef / persist。不得把 001 整页标 ready。fixture `FX-ITEM-20-058`。产品未写。

### BEH-ITEM-20-001 — happy path

Given 一个通过 discovery 得到的有效 Skill manifest
When App 注册 exact version、prepare intent 并 accept
Then accept 复验 args/content/permission hash；INLINE 输出有界 ContextFragment，FORK 输出 child ref、摘要与结果 ref。

### BEH-ITEM-20-002 — validation / deny

Given manifest schema 非法、Skill 请求未允许 Tool、自动触发被关闭或源路径越 root
When register/discover/invoke
Then 分别返回稳定 validation/deny 错误，执行次数为零，deny 审计只包含 ref/hash。

### BEH-ITEM-20-003 — cancel / timeout

Given INLINE 内容加载或 FORK 子任务运行中
When deadline 到达或父调用取消
Then INLINE 停止组装且不提交 ContextPack；FORK 向 child 发取消并等待有界时间，超时后父 receipt 标注 child 状态未知而不重建 child。

### BEH-ITEM-20-004 — idempotency

Given 重复 register 或 accept 使用同一 idempotencyKey
When 输入指纹一致
Then 返回原 snapshot/Operation；指纹不一致返回 IDEMPOTENCY_CONFLICT。FORK 只能产生一个 `childRef`。

### BEH-ITEM-20-005 — crash / recovery

Given accept 已写 dispatched，但进程在 ContextPack commit 或 child receipt 前崩溃
When 重启恢复
Then 根据 journal 和 `childRef` 完成对账；不确定时进入 SKILL_RECONCILIATION_REQUIRED，不自动再次注入或再派生。

### BEH-ITEM-20-006 — concurrency

Given update/unregister 与 invoke 同时发生
When Run 已冻结 snapshot
Then Run 使用冻结内容或显式失败，绝不换到新 revision；registry 写通过 CAS 保证一个 winner。

### BEH-ITEM-20-007 — redaction

Given Skill 参数或正文含 secret、路径或私人内容
When 产生 trace、错误、Plugin 权限 diff 或父任务摘要
Then 仅保留 schema field 名、hash、大小、来源 kind 和 redaction marker；git credential 与 FORK 原始 transcript 永不进入事件。

### BEH-ITEM-20-008 — hash 漂移与权限收紧

Given prepare 后文件内容或上层权限发生变化
When acceptIntent
Then contentHash 或 effectivePermissionHash 不匹配会拒绝；若变化只进一步收紧权限，可要求重新 prepare，不能在旧 intent 上静默接受。

### BEH-ITEM-20-009 — finite recipe 正常与上限

Given Collision 类固定 Tool→Function→MCP recipe，When注册并调用，Then只按冻结 DAG 和 exact refs 运行，调用计数不超过 manifest limit，每步 receipt/typed binding 可查询；模型输出不能插入第四步或选择 catalog 外能力。

### BEH-ITEM-20-010 — finite crash / unknown / compensate

Given finite step 已 committed，When进程重启，Then从下一步恢复且不重放已提交调用。Given side-effect step dispatch 后 unknown，Then整个 Skill reconciliation_required，后续及 compensation 调用为零。Given已知失败且 policy=compensate，Then只运行 manifest 明列的 compensation step，并明示原外部副作用是否已撤销。

### BEH-ITEM-20-011 — arguments 与 semantic version

Given args 通过 schema 且内容含恰好一个完整 `$ARGUMENTS` token，When prepare/accept，Then以 JCS-v1 canonical JSON text 替换并冻结 hash；多个 token、非空 args 未使用或 schema invalid 分别稳定拒绝。Given同 semanticVersion 对应不同 contentHash，Then SKILL_SEMVER_CONFLICT 且 registry write=0；更新只能创建新 registry revision。

### BEH-ITEM-20-012 — finite 与 full package 不混淆

Given finite recipe，When模型/步骤尝试动态追加 DAG、discover Tool、spawn Subagent 或读取未声明 context，Then执行次数为零并稳定失败。Given INLINE/FORK full package，Then instruction content/provenance/permission island 按各自 Contract 运行，但不能转换成 finite snapshot、旁路 Agent/Effect 或把 raw child transcript回父；两类转换必须显式新 version。

### BEH-ITEM-20-013 — Runtime/Mock/consumer parity

Given 同一 manifest/source/args/permission/finite DAG/FORK crash fixture 进入 Runtime 与 Mock，When discover/register/prepare/accept/recover 执行，Then validator、hash、状态、稳定错误、step/child receipt 与 public projection 相同；Mock capability manifest 必须明确不证明 Host network、git credential、filesystem sandbox 或 child OS isolation。Given consumer 仅经 public facade，Then不得取得 source/runner/repository handle、执行 discovery candidate、deep import 或读取 child raw transcript。

### BEH-ITEM-20-014 — Run/Turn binding 与 retry/replay

Given SkillIntent 绑定 exact Run/Turn，When stop 后 retry、restore 或 branch replay 试图 accept 旧 intent，Then返回 stale/expired 且 invocation/step/child dispatch=0；新 Turn 必须重新 prepare 并冻结新 permission/content/args hashes。Given full package消费 partial/unavailable lane source，Then只以 canonical safe ref/receipt进入 Context，不补写 lane truth；finite/full runner 不拥有 Model Call/Iteration/Run 状态。

### BEH-ITEM-20-015 — `invoke-skill` system Tool

Given 模型传入 exact SkillRef 或当前 Run/Turn 绑定的未过期 SkillIntent，When ITEM-14 薄 adapter 调用 ITEM-20 target，Then 只产生一个原生 Skill invocation，权限为 parent/Runtime/Host/Policy/Plugin/manifest 交集，可与 parent 相等但不扩大。Given stale/latest-name/other-owner/other-run intent 或 model_only 姿态，Then invocation/child/effect=0，catalog 与 `system-tooling` 可见集中该 Tool count=0。

### BEH-ITEM-20-016 — 渐进式 listIndex / view / readResource

Given registry 中存在大量 Skill 与 declared resources，When 当前 Run 先 `listIndex`、再用 exact ref `view`、最后以 expected fingerprints `readResource`，Then index/page/view/resource bytes 都受独立上限约束，正文只在最后一步经 Host 直写 ITEM-04 staging，并返回有 provenance 的 `ResultResourceRef`；list/view 不读正文，resource 不自动成为 instruction。Given Skill/resource fingerprint 漂移、越 root symlink、device、undeclared id、media/size mismatch、`modelVisible=false` 或 Run index 不含该 snapshot，Then返回 stable stale/deny/validation error，staging publish/model injection/execution=0；不得退回名称 latest 或全量扫描。

### BEH-ITEM-20-017 — requiredSecrets setup 与 Host-only 注入

Given manifest 声明 required environment/credential-file requirements 且 App 已在 Host 配置 matching bindings，When prepare/accept/invoke，Then public preview 只显示 requirement id/kind/status，Host 在 current Effect/Policy/lease/fence 下直接注入 allowlisted target，Skill/SDK/Plugin/Tool/model 无法读回值或路径，receipt 只含 binding fingerprint 与状态。Given required binding missing、stale、denied、wrong owner/Skill/attempt、保留 injection name 或 Host kind unavailable，Then `SKILL_SETUP_REQUIRED`/`SKILL_SECRET_BINDING_MISMATCH` 且 invocation/effect/child/process=0；optional missing 不继承父进程环境、不注入空串，错误/事件/audit/Mock fixture 的 secret value 命中数为 0。

### BEH-ITEM-20-018 — M3 invoke-skill thin target

`invoke` 只编译 finite prepared handle。`model_only` → `SKILL_MODE_UNAVAILABLE` 且 handle=0。exact Skill ref 或 Run/Turn-bound intent；intent run/turn mismatch → `SKILL_INVALID_MANIFEST`。session/run/turn/operation/skill ref 走 in-domain leftover-pin，不调用 kernel `validateExactRef`：own keys 恰 `kind,id,revision`；kind `"session"` / `"agent-run"` / `"turn"` / `"operation"` / `"skill"`；id regex `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$` 且 UTF-8 `1..256`；revision `Number.isInteger` 且 `Number.isSafeInteger`、非 `-0`、`1..2147483647`。same key 绑定首次 ok `operationRef`；第二次 `replayed=true` 且 digest 不变（即使 skill/args/session/run/turn 不同）；同 key 不同 operationRef → `SKILL_INVALID_MANIFEST`。失败 invoke 不占用 replay Map。handleDigest 不是 skill/args 证明。不执行正文、不 spawn child、不写 Effect。

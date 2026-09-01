# ITEM-05 Contract Product Function Behavior

Behavior version：`1.0.0-rc.16`。

`WO-ITEM-05-008` 状态分层：历史完整父 Action 仍 `incomplete/blocked`；已 BOUND `run.executeIntent` 上一次 Host execute 交出三态 `open` 的 leftover 与同页 detached snapshot correction 均已 `ready/done/accepted`。correction 修复十九键 caller-owned execute 在校验与 `read.project` await 之间的 TOCTOU。Function 必须按 03-012 stable Contract 校验十九键的调用前闭集结构：成功即复制七个 fresh frozen ExactRef、按值复制其余 string/number primitive并冻结 fresh outer；await 后 durable 对账与 Host 只消费该 snapshot。caller 修改原 outer、nested ref 或 `body` 不得改变 Host input。既有 test helper 的 ref-shaped `useTokenRef` / object `body` 已改为 Host-valid string / canonical body string。未 BOUND / extra-key / `origin` / `path` / mismatch 仍在 Function 层 Host execute=0。Rust Host 继续唯一拥有 canonical-base64 解码、正文 digest 对账与执行前安全复验；Function 不复制这些逻辑，不发明 sink。不得把 007 / 12-005 / 03-012 整页标 ready。

`WO-ITEM-05-001-B` 已验收 Domain `direction`：`input|output`。未知字面为 `CONTRACT_DIRECTION_INVALID`。compiler / fingerprint 仍归 001。不得把 007 整页标 ready。

`WO-ITEM-05-006-D` 已验收 Domain retry override：`timeouts|budget|model_selection`。未知字面为 `FUNCTION_RETRY_OVERRIDE_INVALID`。数组 / 顺序 / digest 仍归 006。不得把 007 整页标 ready。

`WO-ITEM-05-007-A` 已验收 Domain prepare-key 预像：closed `{ ownerNamespaceDigest, idempotencyKey }` → `prepareKeyDigest` + `pfop:`/`pfat:`/`pfin:` id。形状非法为 `FUNCTION_PREPARE_INPUT_INVALID`。prepare / Ports / Host 仍归 007。不得把 007 整页标 ready。

`WO-ITEM-05-007-B` 已验收 Domain prepare-command 预像：closed 五键 → `commandFingerprint`。形状非法为 `FUNCTION_PREPARE_INPUT_INVALID`。prepare / Ports / Host 仍归 007。不得把 007 整页标 ready。

`WO-ITEM-05-007-C` 已验收 Domain prepare-subkey 预像：closed `{ prepareKeyDigest, label }` → `pfp:<label>:<hex>`。未知 label 为 `FUNCTION_PREPARE_INPUT_INVALID`。prepare / Ports / Host 仍归 007。不得把 007 整页标 ready。

`WO-ITEM-05-007-D` 已验收 Domain prepare-deadline 预像：closed `{ operationId, attemptId, startedAtMonotonicMs, expiresAtMonotonicMs, clockFingerprint }` → `operationDeadlineDigest`。形状非法为 `FUNCTION_PREPARE_INPUT_INVALID`。prepare / Ports / Host Clock 仍归 007。不得把 007 整页标 ready。

`WO-ITEM-05-007-E` 已验收 Domain prepared-input receipt 预像：closed 七键 → `preparedInputResourceReceiptDigest`。形状非法为 `FUNCTION_PREPARE_INPUT_INVALID`。Resource persist / Ports / Host 仍归 007。不得把 007 整页标 ready。

`WO-ITEM-05-007-E2` 已验收 Domain prepared-input receipt canonical bytes：同七键 → `preparedInputResourceReceiptCanonicalBytes`。007-E digest 返回不变。不得把 007 整页标 ready。

`WO-ITEM-05-007-F` 已验收 Domain prepare-failure 预像：closed 四键 + 可选 `safeCauseDigest` → `failureFingerprint`。形状非法为 `FUNCTION_PREPARE_INPUT_INVALID`。错误映射 / Ports / Host 仍归 007。不得把 007 整页标 ready。

`WO-ITEM-05-007-G` 已验收 Application `freezeFunctionForPreparation`：closed 五键 → 一次 Function `freeze()`。不带 callContext。不走 1+2 persist。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-H` 已验收 Application `freezeContractsForPreparation`：closed 七键 → 一次 Contract `freeze()`。两 distinct entries，按 005-A 排序。不带 callContext。不走 1+2 persist。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-I` 已验收 Application `recoverFunctionForPreparation`：closed 四键 → 一次 Function `readBundle()`。不带 callContext。不调用 `freeze()` / `resolveForUse`。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-J` 已验收 Application `recoverContractsForPreparation`：closed 四键 → 一次 Contract `readBundle()`。不带 callContext。不调用 `freeze()` / `resolveForUse`。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-K` 已验收 Domain prepared-core 预像：closed 十九必选 + 可选 validator bytes → `preparedFingerprint`。形状非法为 `FUNCTION_PREPARE_INPUT_INVALID`。`bindingDigest` / Ports / Host 仍归 007。不得把 007 整页标 ready。

`WO-ITEM-05-007-K2` 已验收 Domain prepared-core bytes：同闭集 → `{ preparedCoreBytes, preparedFingerprint }`。007-K digest 返回不变。不得把 007 整页标 ready。

`WO-ITEM-05-007-L` 已验收 Domain binding digest 预像：closed 三键 → `bindingDigest`。形状非法为 `FUNCTION_PREPARE_INPUT_INVALID`。binding persist / Ports / Host 仍归 007。不得把 007 整页标 ready。

`WO-ITEM-05-007-L2` 已验收 Domain binding digest 装配：007-K 同键 + command fingerprint → 一次 K2 + 一次 L。不 persist。不改 K/L 返回。不得把 007 整页标 ready。

`WO-ITEM-05-007-S2` 已验收 Application finalize 从 L2 装配：L2 键 + `expectedStage` + `stageIdempotencyKey` → 一次 L2 + 一次 007-S。不改 007-S 六键。不带 callContext。不得把 007 整页标 ready。

`WO-ITEM-05-007-M` 已验收 Domain prepare error policy：closed `{ publicCode }` → `{ retry, recovery }`。十一字面。未知字面为 `FUNCTION_PREPARE_INPUT_INVALID`。source 映射 / Ports / Host 仍归 007。不得把 007 整页标 ready。

`WO-ITEM-05-007-N` 已验收 Application `resolveModelForPreparation`：closed 五键 → 一次 `resolve()`。不带 callContext。不实现 `recover`。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-O` 已验收 Application `failPreparation`：closed 五键 → 一次已有 `failProductFunctionPreparation()`。不带 callContext。不重算 007-F。不实现 inspect。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-P` 已验收 Application `inspectPreparation`：closed `{ operationRef }` → 一次已有 inspect。resume 与 failed 原样转发。不带 callContext。不改 ITEM-04。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-Q` 已验收 Application `beginPreparation`：closed 七键 → 一次已有 `beginProductFunctionPreparation()`。不带 callContext。不重算 fingerprint。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-R` 已验收 Application `recordStage`：closed 六键 → 一次已有 `recordProductFunctionPreparationStage()`。不带 callContext。四邻接字面本页拒绝非法。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-S` 已验收 Application `finalizePreparationBinding`：closed 六键 → 一次已有 `finalizeProductFunctionPreparationBinding()`。不带 callContext。不重算 digest。不组装完整 binding。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-T` 已验收 Application `writePreparedInputForPreparation`：closed 八键 → 一次已有 `writePreparedInput()`。不带 callContext。不装配 007-E。不包 recover/read。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-U` 已验收 Application `recoverPreparedInputForPreparation`：closed 五键 → 一次已有 `recoverPreparedInput()`。不带 callContext。不读正文。不装配 007-E。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-V` 已验收 Application `checkDeadline`：closed 三键 → 一次已有 `checkProductFunctionPreparationDeadline()`。不带 callContext。不 persist total。不重算 007-D。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-W` 已验收 Application `assembleDeadline`：004-Y 三元组 + 007-D → `DeadlineV1`。`deadlineDigest` = `operationDeadlineDigest`。不带 `callContext.signal`。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-Z` 已验收 Application `mintPreparationContext`：四键 → 一次 007-W + 一次 004-AB。外层冻结，`signal` 不 freeze。无 phantom own key。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-V2` 已验收 Application `checkDeadlineFromContext`：007-Z 五键 → `expires-started` 得 total → 一次 007-V。不改 007-V 三键。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-R2` 已验收 Application `recordStageFromContext`：007-Z 五键 + 007-R 后四键 → 一次 007-R。不改 007-R 六键。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-S3` 已验收 Application `finalizePreparationBindingFromContext`：007-Z 五键 + 007-S 后四键 → 一次 007-S。不改 007-S 六键。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-G2` 已验收 Application `freezeFunctionFromContext`：007-Z 五键 + 007-G 后三键 → 一次 007-G 同款 `freeze()`。不改 007-G 五键。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-H2` 已验收 Application `freezeContractsFromContext`：007-Z 五键 + 007-H 后五键 → 一次 007-H 同款 `freeze()`。不改 007-H 七键。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-T2` 已验收 Application `writePreparedInputFromContext`：007-Z 五键 + 007-T 后五键 → 一次 007-T 八键。不改 007-T 八键。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-N2` 已验收 Application `resolveModelFromContext`：007-Z 五键 + 007-N 后三键 → 一次 007-N 同款 `resolve()`。不改 007-N 五键。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-I2` 已验收 Application `recoverFunctionFromContext`：007-Z 五键 + 007-I 后两键 → 一次 007-I 同款 `readBundle()`。不改 007-I 四键。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-J2` 已验收 Application `recoverContractsFromContext`：007-Z 五键 + 007-J 后两键 → 一次 007-J 同款 `readBundle()`。不改 007-J 四键。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-U2` 已验收 Application `recoverPreparedInputFromContext`：007-Z 五键 + 007-U 后两键 → 一次 007-U 五键。不改 007-U 五键。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-AA` 已验收 Domain `verifyProductFunctionPreparationBindingInputResourceV1`：十一键 `inputResource` 闭集 + 外层三 ref exact + 一次 007-E。不实现完整 BindingV1。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-AB` 已验收 Domain `verifyProductFunctionPreparationBindingInputValidationV1`：007-AA + valid 十二键 `inputValidationReceipt` 对账 `valueFingerprint` / 字节数。不重算 WO-002 digest。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-AC` 已验收 Domain `verifyProductFunctionPreparationBindingPromptBuilderV1`：007-AB 五键 + `promptBuilder` → 一次 005 `compilePromptBuilderDescriptorV1`。syntax error 映射 `CONTRACT_MISMATCH`。不调用 `promptBuilderBindingFingerprintV1`。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-AD` 已验收 Domain `verifyProductFunctionPreparationBindingFunctionContractRefsV1`：007-AC 六键 + `functionRef` / `inputContractRef` / `outputContractRef` → 一次 exact-ref owner，拒绝 same input/output ref。不复制 001 validator compiler。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-AE` 已验收 Domain `verifyProductFunctionPreparationBindingFingerprintsV1`：007-AD 九键 + 三 fingerprint + `operationDeadlineDigest` 只验 `sha256:`+64 hex。不重算 007-D/K。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-001-C` 已验收 Domain `compileContractSemanticValidatorDescriptorV1`：一次已有 `parseSemanticValidator`，失败仍为 `CONTRACT_INVALID` + `CONTRACT_ATTACHMENT_DESCRIPTOR_INVALID`。不改 parser 规则。不得把 001/007 整页标 ready。

`WO-ITEM-05-007-AF` 已验收 Domain `verifyProductFunctionPreparationBindingOutputValidatorV1`：007-AE 十三键 + 可选 `outputSemanticValidator` → 一次 001-C。缺省不写该 own key。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-AG` 已验收 Domain `verifyProductFunctionPreparationBindingBundleRefsV1`：007-AF + 两 bundle ref/digest，拒绝 same function/contract bundle。不打开 FrozenResourceReceipt。007 整页仍归后继。不得把 007 / 06-008 / 06-010 整页标 ready。

`WO-ITEM-05-007-AH` 已验收 Domain `verifyProductFunctionPreparationBindingModelResolutionV1`：007-AG + 一次 03 `parseModelResolutionReceipt`，session/operation exact。不发明第二 ledger。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-AI` 已验收 Domain `verifyProductFunctionPreparationBindingSchemaKindV1`：007-AH + `schemaVersion===1` + `bindingKind==="product_function_v1"`。不重算 digest。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-AJ` 已验收 Domain `verifyProductFunctionPreparationBindingClaimedDigestsV1`：007-AI + 三串 claimed digest 只验 `sha256:`+64 hex。不重算 007-B/K/L。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-AK` 已验收 Domain `verifyProductFunctionPreparationBindingFreezeEntriesV1`：007-AJ + 声称 1+2 `{ref,expectedFingerprint}` → 一次 06-005-C。005-C `status!=="ok"` 映射 `CONTRACT_MISMATCH`。不打开 FrozenResourceReceipt。007 整页仍归后继。不得把 007 / 06-008 / 06-010 整页标 ready。

`WO-ITEM-05-007-ORCH` 冻结 prepare 编排：source Port code 映射到 007-M public 政策；Application 按 begin→freeze/stage→write/stage→model/stage→finalize→inspect 组合已有 Ports。重启后只凭 Operation ref inspect 同一 ready binding。不得把 007 整页标 ready。

`WO-ITEM-05-007-TERM`：begin 后已知 deny 必须先 fail，inspect 为 `failed`；`RECONCILIATION_REQUIRED` 保留 prepared。不得把 007 整页标 ready。

`WO-ITEM-05-007-RESUME`：停在 `function_frozen`（或更后未 ready 的 prepared stage）后，只凭 Operation ref recover 已提交 receipt，从未提交 stage 继续到 ready。已提交 Function freeze 不重放。`ready`/`failed`/`cancelled` 只 inspect 不写。缺 fact / recover 对不上走 `RECONCILIATION_REQUIRED` 且不 fail。不得把 007 整页标 ready。

`WO-ITEM-05-007-GATE`：在 RESUME 控制序上，每个未提交 stage 前一次 checkDeadline。过期必须 fail 为 `FUNCTION_TIMEOUT`，已提交 freeze 不重放。`ready`/`failed`/`cancelled` 只 inspect。不得把 007 整页标 ready。

`WO-ITEM-05-007-BIND`：finalize 走一次 007-S2/L2，ready 两 digest 等于同键装配结果。调用方再传 `bindingDigest`/`preparedFingerprint` 视为 extra-key。不得把 007 整页标 ready。

`WO-ITEM-05-007-COMPILE`：一次 007-AK 投影冻结 BindingV1。own key 闭集，不含 `functionEntries`/`contractEntries`。不 persist。不得把 007 整页标 ready。

`WO-ITEM-05-007-PROJ`：ready inspect facts + receipts 一次 COMPILE。bundle 只来自 facts，两 digest 只来自 inspect.binding。非 ready 不写。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-007-PUT`：BIND 接续后一次 L2 + COMPILE + 004-AC。inspect.binding.object 与 digest 对齐。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-007-HALT`：prepared stage 一次 cancel；之后 persist 只读 `FUNCTION_CANCELLED`，已提交 freeze 不重放。ready 上 halt 零写。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-007-PIPE`：ready inspect + `binding.object` 投影 `PreparedProductFunctionRunV1`。同 Store 重启 handle 相等。prepared / 缺 object 走 `RECONCILIATION_REQUIRED`。halt 后不可投影。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-BEGIN`：ready Operation 上 begin=`execute`，同 key=`join_running`，release 后=`resume`。换 key 为 `FUNCTION_RUN_ALREADY_BOUND`。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-FENCE`：`run_reserved` 后 fence 到 `builder_invocation_fenced`。不调 PromptBuilder。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-PROMPT`：fence 后 persist 到 `prompt_persisted`。不写正文。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-WRITE`：fence 后写 007-K 正文再 record。未 fenced 不写正文。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-RECOVER`：`prompt_persisted` 后读回同一 bytes。不 parse。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-PARSE`：recover 后 009-D parse 成 messages。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-ENCODE`：fence 后 compile messages 再写正文。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-BUILD`：fenced 上 builder 至多一次；新实例无 prompt 则 reconcile。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-ASSEMBLE`：fence 后 build 再 encode。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-RESOLVE`：`prompt_persisted` 后 PARSE 再 resolve。不得发明 `resourceGuardSetDigest`。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-RECEIPT`：recover 后按 008 已写死预像算 `receiptDigest`。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-FACT`：fence fingerprint + receipt 按 008 已写死预像算 `promptFactDigest`。不得改 004-AG。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-PACKAGE`：fence 后一次 assemble→resolve→receipt→fact。不得 dispatch。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-POLICY`：010-C 三整数 + 空 tools 交出 closed policy。不得发明 timeout 拆分。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-PREFLIGHT`：PACKAGE 再 POLICY。不得 dispatch。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-HANDLE`：inspect 投影 same handle。不得发明 result 正文。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-03-010-D`：existing-attempt intent，新 Operation/Attempt 计数恒 0。不得把 010 / 008 整页标 ready。

`WO-ITEM-05-008-ATTEMPT`：HANDLE 后注入 010-D compile。不得 dispatch。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-READY`：PREFLIGHT 再 ATTEMPT。不得 dispatch。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-04-004-AH` 已验收 `recordProductFunctionPreparedAttempt`：`prompt_persisted` 后记下 existing-attempt 三键。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-RECORD` 已验收：008-READY 后再调 004-AH。inspect `run.attempt` 三键。不得 dispatch。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-CONFIRM` 已验收：inspect 必须看到 durable `run.attempt` 三键。不得 dispatch。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-SEAL` 已验收：RECORD 后再 CONFIRM。一次 persist 交出 handle + attempt。不得 dispatch。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-03-010-E` 已验收：existing-attempt 注入 adapter.prepare，Provider effect=0。不得 execute / Host。不得把 010 / 012 / 008 整页标 ready。

`WO-ITEM-05-008-WIRE` 已验收：CONFIRM 后再注入 010-E prepare。Provider effect=0。不得 execute / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-04-004-AI` 已验收 `recordProductFunctionPreparedRequest`：`prompt_persisted` 后记下 `requestBodyDigest`。不改 run.stage。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-STORE` 已验收：008-WIRE 后再调 004-AI。inspect `run.request` 两键。不得 execute / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-PROOF` 已验收：inspect 必须看到 durable `run.request` 两键。不得 execute / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-CLOSE` 已验收：STORE 后再 PROOF。一次 persist 交出 handle + request。不得 execute / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-03-012-A` 已验收：Domain 编译 prepare 阶段 intent，`providerEffect=0`。不得 Host / execute。不得把 012 / 010 / 008 整页标 ready。

`WO-ITEM-05-008-PREP` 已验收：PROOF 后再注入 012-A compile。`providerEffect=0`。不得 Host / execute。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-PRIME` 已验收：CLOSE 后再 PREP。一次 persist 交出 handle + `phase=prepare`。`providerEffect=0`。不得 Host / execute。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-04-004-AJ` 已验收 `recordProductFunctionDispatchPrepare`：`prompt_persisted` 后记下 dispatch-prepare 两键。不改 run.stage。不得 mark-dispatched。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-STAMP` 已验收：008-PRIME 后再调 004-AJ。inspect `run.prepare` 两键。不得 Host / execute。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-SIGHT` 已验收：inspect 必须看到 durable `run.prepare` 两键。不得 Host / execute。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-LOCK` 已验收：STAMP 后再 SIGHT。一次 persist 交出 handle + `run.prepare`。不得 Host / execute。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-03-012-B` 已验收：不调 Host 的 dispatch-prepare Port。`providerEffect=0`。不得 execute。不得把 012 / 010 / 008 整页标 ready。

`WO-ITEM-05-008-HOOK` 已验收：SIGHT 后再注入 012-B prepare Port。`providerEffect=0`。不得 Host / execute。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-TIE` 已验收：LOCK 后再 HOOK。一次 persist 交出 handle + 官方 prepare Port。不得 Host / execute。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-QUIT` 已验收：durable prepare 后再走已有 `cancel`。execute=0。不得 Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-STOP` 已验收：TIE 后再 QUIT。一次 persist 交出 cancelled handle。execute=0。不得 Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-FAIL` 已验收：durable prepare 后再走已有 `failProductFunctionPreparation`。execute=0。不得 Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-HALT` 已验收：TIE 后再 FAIL。一次 persist 交出 failed handle。execute=0。不得 Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-ROUTE` 已验收：SIGHT 后再注入 012-C。两键交出 handle + P0 `routeKey`。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-SEAT` 已验收：LOCK 后再 004-AK。一次 persist 交出 handle + durable `run.route`。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-VIEW` 已验收：inspect 必须看到 durable `run.route`。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-HOLD` 已验收：SEAT 后再 VIEW。一次 persist 交出 handle + 核验过的 `run.route`。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-PIN` 已验收：VIEW 后再注入 012-C，用 durable `routeKey`。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-TACK` 已验收：HOLD 后再 PIN。一次 persist 交出 handle + 官方 route Port。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-DROP` 已验收：TACK 后再 FAIL。一次 persist 交出 failed handle。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-SLIP` 已验收：TACK 后再 QUIT。一次 persist 交出 cancelled handle。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-AUTH` 已验收：VIEW 后再注入 012-D。一键交出 `method=POST` 与 P0 `authScheme`。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-CLAMP` 已验收：TACK 后再 004-AL。一次 persist 交出 handle + durable `run.auth`。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-LOOK` 已验收：inspect 必须看到 durable `run.auth`。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-GRIP` 已验收：CLAMP 后再 LOOK。一次 persist 交出 handle + 核验过的 `run.auth`。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-SNAP` 已验收：GRIP 后再 FAIL。一次 persist 交出 failed handle。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-SLIDE` 已验收：GRIP 后再 QUIT。一次 persist 交出 cancelled handle。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-PEG` 已验收：LOOK 后再注入 012-D。官方 method/authScheme 必须等于 durable `run.auth`。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-RIVET` 已验收：GRIP 后再 PEG。一次 persist 交出 handle + 官方 method/authScheme Port。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-CRACK` 已验收：RIVET 后再 FAIL。一次 persist 交出 failed handle。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-SPLIT` 已验收：RIVET 后再 QUIT。一次 persist 交出 cancelled handle。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-BAND` 已验收：LOOK 后再注入 012-E。一键交出唯一 `content-type: application/json`。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-WRAP` 已验收：CLAMP 后再 004-AM。一次 persist 写下唯一 `content-type: application/json`，inspect `run.header`。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-FACE` 已验收：LOOK 后再投影 durable `run.header`。一键交出唯一 `content-type: application/json`。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-FOLD` 已验收：WRAP 后再 FACE。一次 persist 交出 handle + durable `run.header`。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-TEAR` 已验收：FOLD 后再 FAIL。一次 persist 交出 failed handle。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-RIP` 已验收：FOLD 后再 QUIT。一次 persist 交出 cancelled handle。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-HEM` 已验收：FACE 后再注入 012-E。官方 content-type 必须等于 durable `run.header`。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-SEAM` 已验收：FOLD 后再 HEM。一次 persist 交出 handle + 官方 content-type Port。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-FRAY` 已验收：SEAM 后再 FAIL。一次 persist 交出 failed handle。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-SNAG` 已验收：SEAM 后再 QUIT。一次 persist 交出 cancelled handle。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-CITE` 已验收：WRAP 后再 004-AN。一次 persist 写下官方 012-E 闭集，inspect `run.profile`。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-PEEK` 已验收：FACE 后再投影 durable `run.profile`。一键交出官方 012-E 闭集。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-NOTE` 已验收：CITE 后再 PEEK。一次 persist 交出 handle + durable `run.profile`。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-SCAN` 已验收：NOTE 后再 FAIL。一次 persist 交出 failed handle。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-CAST` 已验收：NOTE 后再 QUIT。一次 persist 交出 cancelled handle。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-LACE` 已验收：PEEK 后再注入 012-E。官方七键必须等于 durable `run.profile`。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-STITCH` 已验收：NOTE 后再 LACE。一次 persist 交出 handle + 官方七键。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-REND` 已验收：STITCH 后再 FAIL。一次 persist 交出 failed handle。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-YANK` 已验收：STITCH 后再 QUIT。一次 persist 交出 cancelled handle。execute=0。不得 origin / digest / Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-BIND` 已验收：PEEK 后再 012-F。一键核验不透明 `profileRef`。execute=0。不得把 origin / path 放进 JS。不得 Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-KNOT` 已验收：NOTE 后再 BIND。一次 persist 交出 handle + 不透明 `profileRef`。execute=0。不得把 origin / path 放进 JS。不得 Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-SLASH` 已验收：KNOT 后再 FAIL。一次 persist 交出 failed handle。execute=0。不得把 origin / path 放进 JS。不得 Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-LOOSE` 已验收：KNOT 后再 QUIT。一次 persist 交出 cancelled handle。execute=0。不得把 origin / path 放进 JS。不得 Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-DOCK` 已验收：PEEK 后再 012-H。一键核验两阶段 prepare 的不透明 `profileRef`。execute 不可达。不得把 origin / path 放进 JS。不得 Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-MOOR` 已验收：NOTE 后再 DOCK。一次 persist 交出 handle + 不透明 `profileRef`。execute=0。不得把 origin / path 放进 JS。不得 Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-TWINE` 已验收：MOOR 后再 FAIL。一次 persist 交出 failed handle。execute=0。不得把 origin / path 放进 JS。不得 Host。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-CLEAT` 已验收：MOOR 后再 QUIT。一次 persist 交出 cancelled handle。execute=0。不得把 origin / path 放进 JS。不得 Host。不得把 007 / 008 / 04-011 整页标 ready。JS 侧两阶段 prepare 失败/取消孪生已收口。

`WO-ITEM-05-008-SPLICE` 已验收：CONFIRM 后再注入整把 010-F。一次 prepare 交出 handle + `request + requestBodyDigest + profileRef`。`execute` 不可达。不得 Host / 发网 / 三态。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-FUSE` 已验收：CONFIRM 后再注入整把 010-G。一次 prepare 交出 handle + `intent + request + requestBodyDigest + profileRef`。`execute` 不可达。不得 Host / 发网 / 三态。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-WELD` 已验收：CONFIRM 后再注入整把 010-I。一次 prepare 交出 handle + `profile` 七键。`execute` 不可达。不得 Host / 发网 / 三态。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-SEIZE` 已验收：PEEK 后再注入整把 010-I，活七键和 digest 必须等于 durable。`execute` 不可达。不得 persist。不得 Host / 发网 / 三态。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-BELAY` 已验收：SEAL 后只 prepare 一次官方 010-I，再用它的 digest 和七键走已有 004-AI…004-AN。`execute` 不可达。不得 persist `profileRef`。不得 Host / 发网 / 三态。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-ATTEST` 已验收：BELAY 后再 PEEK。同一把 factory 既能第一次官方写入，也能只凭 Operation ref 核验。`execute` 不可达。不得 persist `profileRef`。不得 Host / 发网 / 三态。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-ADMIT` 已验收：PEEK 后再注入 010-J compile。一次 compile 交出 `phase=execute`，digest 与七键原样。无 `execute()`。不得 persist `profileRef`。不得 Host / 发网 / 三态。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-APPLY` 已验收：ATTEST 后再 ADMIT。SEAL 一次 persist 交出 `phase=execute`。无 `execute()`。不得 persist `profileRef`。不得 Host / 发网 / 三态。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-BOUND` 已验收：APPLY 后再 004-AP。SEAL 一次 persist 写出 durable `run.executeIntent`。无 `execute()`。不得 persist `profileRef`。不得 Host / 发网 / 三态。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-008-READ` 已验收：只凭 Operation ref 核验 durable `run.executeIntent`。无 `execute()`。不得 persist。不得 Host / 发网 / 三态。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-05-007-X` 已验收 Application `cancelPreparation`：closed 四键 → 一次已有 `cancel()`。不带 `AbortSignal`。不转发 `reasonCode`。007 整页仍归后继。不得把 007 整页标 ready。

`WO-ITEM-05-007-Y` 已验收 Application `projectCancelledSignal`：closed 五键 → 一次 004-AA。`aborted===true`。不建 controller 登记。不装配 `callContext`。007 整页仍归后继。不得把 007 整页标 ready。

| Behavior ID | 类别 | 场景 | 可观察结果 / oracle |
|---|---|---|---|
| BEH-ITEM-05-001 | Happy path | valid input→prepare→run→valid structured output | one Operation/Attempt；typed/result resource、exact refs、usage、validation lineage 同步可查 |
| BEH-ITEM-05-002 | Pre-dispatch deny | malformed/unsupported Contract schema、bad local ref/limit，invalid instance input，或 validator/builder missing/mismatch | definition compiler 以 `CONTRACT_INVALID` + exactly one safe issue 在 hash/output/Admin I/O 前失败；其他 prepare deny 为 prepare error/failed Operation；provider call count 0 |
| BEH-ITEM-05-003 | Output deny | syntax/schema/semantic validation fails | Operation failed；invalid body only controlled resource evidence；no typed value |
| BEH-ITEM-05-004 | Cancel/timeout | builder、provider、validator、total deadline 超时/cancel | single terminal；pre-dispatch zero call；post-dispatch 按 ITEM-04 receipt cancelled/failed/reconcile |
| BEH-ITEM-05-005 | Idempotency | same function/input/key prepare/run repeated | same Operation join/replay；builder/provider call count 不增；异 input conflict |
| BEH-ITEM-05-006 | Crash/recovery | provider completed、result commit前 crash | durable provider/result receipt→local settle；otherwise reconciliation；never automatic request |
| BEH-ITEM-05-007 | Concurrency/version | 等价 schema 只改 object insertion order，Product Function same-semantic update，same-ref Contract role guard，concurrent compile/caller 在返回后修改原 input，caller 在 `read.project` pending 时修改已校验十九键 execute，或 Function/Contract/model update/delete while running | compile canonical JSON/fingerprints byte-identical 且返回值 detached deep-frozen；Function Host execute 只收到校验时构造的 detached frozen十九键 snapshot，mutation 不改变 durable 对账/Host input且 extra/origin/path Host=0；Function application不pre-read/cache/public fingerprint，repository exact-current reducer以一次Port call durable reject no-op且row/relation/Clock为0、replay Contract truth增量0；role精确且row+relation all-or-zero；Operation uses frozen exact snapshots；new calls explicit new refs；never silent latest |
| BEH-ITEM-05-008 | Retry | terminal failed/cancelled explicit retry | old Operation immutable；new linked Operation；new Attempt only after new run；old evidence retained |
| BEH-ITEM-05-009 | Redaction | builder/validator throw contains input/output/secret | public error only attachment/exact refs、issue code/path、causeRef；body/stack absent |
| BEH-ITEM-05-010 | Mock parity | scripted builder/provider/validator/faults | same Operation/Event/Error/result lineage as production orchestration；no fake Host guarantees |
| BEH-ITEM-05-011 | Product/UI boundary | ITEM-27/30/four consumers compose AppData/product entities or draft/split/status views | App service passes typed input/refs only；view state lives in ITEM-27 typed AppData/view profile and restores from ITEM-04 snapshots；Function domain/commands remain product-neutral |
| BEH-ITEM-05-012 | Typed finite command | 同一 prepare/run/replay/retry 通过 direct method 与 schema-v1 command dispatch | command/direct fingerprint、receipt、state/error 相同；unknown action/version 零副作用；无 Agent/Shell/UI DTO |
| BEH-ITEM-05-013 | Fallback extension split（P1） | P0 retry携带fallback字段、P1 valid/stale/unauthorized confirmation、direct/schema-v2 command replay | P0 schema在写入前拒绝未知字段且不依赖CTR-ITEM-03-008；P1全量重验后只创建new Operation，stale/unauthorized dispatch=0；direct/command receipt相同 |
| BEH-ITEM-05-014 | Agent shared Session/Resource（P1） | 同一owner/session的Agent调用ProductFunction，跨owner/session伪造，Function/Agent并发完成与restart | success只有ITEM-04一个Operation/Attempt/Resource writer与source-first refs；Agent只消费handle/result；跨scope零Provider/写入；restart无duplicate Operation/Resource |
| BEH-ITEM-05-015 | Canonical JSON bytes owner | Function compiler/validator、Effect identity或prepared-input对同一accepted CanonicalJson graph编码；hostile descriptor/Proxy、limit boundary、caller mutation | 所有consumer只调用`kernel/canonical-json.ts#encodeCanonicalJsonValueV1`；accepted output是同一JCS-compatible subset UTF-8 bytes，getter reads=0、invalid不throw/无partial output；value detached frozen、bytes fresh copy；无第二canonicalizer或package export |
| BEH-ITEM-05-016 | Compiled schema output provenance | AppData 或其他 kernel consumer 提交声称的 `CompiledJsonSchemaV1`；compiler 真输出、canonical 文本 C 不等于 encode(S) 但 fingerprint 按 UTF8(C) 成帧、wrapper/metrics extra-before-missing、错误 dialect、uppercase digest、forged metrics | 只调用`kernel/compiled-schema.ts#validateCompiledJsonSchemaOutputV1`；compiler 输出 valid 且 fingerprint 逐字节相同；hash-text 篡改稳定 `COMPILED_SCHEMA_CANONICAL_MISMATCH` `/schemaCanonicalJson`；extra 先于 missing；不 throw、无 Function Domain import、不解释 keyword |
| BEH-ITEM-05-017 | Function P0 type-only prepare+run | 已验收 prepare/run producer 组成 public type；replay/retry/command/typed T 缺席 | type-only `ProductFunctionP0PartialV1` keys exact prepare/run；value=[]；两 Port assignable；不 wrapping leftover-pin 为 command 或 `@prologue/sdk/function` |
| BEH-ITEM-05-018 | Function catalog module-core consolidation | Contract/ProductFunction/schema/Admin/attachment accepted调用经旧flat路径迁入core，registry generic Admin实现归adapter；CRUD-only或legacy-extra repository注入；malformed/surrogate/accessor/extra-key/unfrozen ExactRef及进程在Admin CAS/attachment生命周期各阶段失败或重启 | proper调用的输入、输出、digest、错误、call count、CAS/reference guard、response-loss/restart与attachment lease行为逐字不变；factory只要求CRUD五方法，missing CRUD pre-I/O拒绝、legacy extra无影响；八个ExactRef site共用Kernel checked owner，历史局部parser错误接受的非canonical id显式fail closed且下游调用为0；producer原始frozen要求逐字段保持，既不放宽也不扩张到当前未检查的Function Admin nested ref；旧路径/双owner/SCC为0；core无Host/Admin/reverse edge；public/API/capability truth不变，007～015与M2仍冻结 |
| BEH-ITEM-05-019 | Function prepare module-core consolidation | accepted prepare正常、非法ref、Function/Contract freeze部分失败、same-key replay、response loss/restart，以及十个context wrapper合法/非法调用 | 59个prepare source与三个ProductFunction freeze owner归Function core；20个foreign receipt经method-specific generic Port透传且不复制owner；输入输出、stage/digest/error/fallback priority、调用顺序、幂等和恢复不变；Function freeze失败则Contract=0，recovery只readBundle；39个helper importer+8个local reader共用Kernel checked owner且失败点后续副作用=0；十个context wrapper各委托base恰好一次、invalid为0；旧flat/kernel-admin path、legacy decoder、core反向边与新增SCC为0；public/API/fixture/007～015/M2不变 |
| BEH-ITEM-05-020 | Function prompt module-core consolidation | fenced builder、write/record、recover/read、compile/parse/resolve、policy、receipt/fact/package/preflight在正常、sync/Promise foreign result、malformed ref、response loss与restart下执行 | 15 source归Function core；9个new method-specific generic Port接受sync或PromiseLike，017 inspect Port保持Promise且不复制foreign receipt；保持receiver/payload/call count/fulfilled value及throw/reject mapping；既有prompt-core的process-local fence内builder至多一次且missing durable不重放，write先body后record，recover只读；该accepted事实不冒充M2跨重启at-most-once，021另需same Model pair durable claim/fence并在claimed-unknown时reconcile；22 ref site以共享hostile matrix按原错误/调用位置fail closed；package caller operation invalid时assemble=0，只有returned attempt invalid才保持assemble错误优先；Domain bytes/digest、stage、idempotency与API不变；旧path/second decoder/core reverse/SCC为0；prepared/run/M2仍冻结 |
| BEH-ITEM-05-021 | Function prepared-attempt module-core consolidation | prompt后prepared-attempt按既有persist/inspect/Model prepare/Session record/readback链运行；sync/Promise、malformed ref、coded/uncoded failure、response loss与restart | 75 Application归Function core；24 new+12 reused method-specific dependency method保持receiver/payload/count/result/error；20 owner/45 ref site按原错误和副作用位置fail closed，profile继续绑定routeKey/revision；cancel/fail/reconcile、cache/idempotency与不可达execute不变；旧path/second decoder/core reverse/SCC为0；run shell/M2仍冻结 |
| BEH-ITEM-05-022 | Function run shell module-core consolidation and flat closure | begin/release/fence与existing-attempt Host run在正常、malformed ref、coded/uncoded failure、response loss与restart下运行 | 5 source归Function core；4 new+1 reused method-specific dependency保持receiver/frozen payload/count/Promise result；3 owner/13 ref site按mutation/execute前后位置fail closed；caller invalid零副作用，foreign side effect后invalid response进入reconcile且不重放；CTR-017 classifier显式退役但ProductFunction compiler的三字面/definition bytes/fingerprint不变；Function flat production path、second decoder、Admin ref边、core reverse与新增SCC为0；M2仍冻结 |

## Architecture owner corrections

- Contract schema五type cluster只在`kernel/contract-schema.ts`声明；Function Contract source只type-import并显式type re-export以保持原source compatibility。任一duplicate declaration、runtime export或compiler behavior漂移都fail closed。
- CanonicalJson subset与bytes只在`kernel/canonical-json.ts`实现；`contract.ts`删除private canonical text/graph truth，`schema-validation.ts`删除private graph copier/byte counter并消费该owner。其private CVF只服务`prologue-json-value-frame-v1` equality/fingerprint，不是JCS encoder。ITEM-10/后续prepared input不得import Function Domain或复制sort/escape。
- Compiled schema output provenance只在`kernel/compiled-schema.ts`实现。`contract-schema.ts`保持 type-only；Function `compileJsonSchemaV1` 仍是唯一 keyword-interpreting producer。跨 Domain consumer（ITEM-27）只 import 该 kernel path，不得复制 ITEM-03 `parseCompiledJsonSchema`、不得信任 caller digest、不得重写 `prologue-json-schema-2020-12-v1` preimage。
- Contract Admin与Product Function Admin的list runtime行为不变；两个Application source分别从同域Repository Port `list` ReturnType派生page type。Host import、local page shape、第二owner或Port变更都是验收失败。
- ITEM-03继续语义拥有model-input cluster，其WO-009-C只steward Contract与docs-only delegation。ITEM-05 WO-006-C以唯一串行owner在exact5中同时创建kernel source、删除old Model Domain source、更新declaration test并切换两个Function consumers；partial move、old-path shim、duplicate union或中间broken tree均不可交付。

## Contract schema compilation matrix

- Happy path：对 closed dialect-1 definition 做一次纯同步 compile，返回 detached
  deep-frozen definition/schema、canonical JSON、metrics 与三个 domain-separated SHA-256。
- Hostile/boundary：outer shape、descriptor、hard/configured limit、unknown keyword、keyword
  consistency、local-ref missing/cycle 按 Contract 固定优先级只返回第一个 safe
  RFC 6901 path；无 schema fragment、caller value、stack 或 raw cause。
- Idempotency/concurrency：compiler 无 key、clock、random 或 mutable cache；same semantic input
  在任意并发和 object insertion order 下返回 byte-identical canonical/fingerprint。
  改变输入的 schema/limits/descriptor identity 必须改变对应 fingerprint。
- Cancel/timeout：compiler 不接受 `AbortSignal`，不 yield 且不启动外部操作；
  caller 只能在调用前取消。schema hard limits 是 bounded-work 安全门，不是 timeout。
- Crash/recovery：compiler 无 durable/process state 且失败时无部分输出；进程中止后
  以同一 accepted input 重跑即得同一结果，无 reconciliation/replay 状态。
- Security：compiler 只消费由 trusted application boundary 交付的 plain data graph；
  extension/IPC/Host 的 untrusted object 先 JSON-decode/copy。domain 不触碰 network、
  filesystem、secret、absolute path 或 executable callback。

## Canonical JSON kernel matrix

- Happy/equivalence：null/boolean、accepted number/string、nested array/object与不同object insertion order返回byte-identical UTF-8；object raw key按UTF-16 code units排序，array保序，string不normalize。Existing schema/limits/definition canonical text、fingerprint与value receipt bytes不变。
- JCS boundary：对accepted subset输出与RFC 8785 primitive/sort/UTF-8规则一致；`-0`、绝对值大于`Number.MAX_SAFE_INTEGER`的finite number与non-closed JS graph仍拒绝，因此不声称full JCS。小数在safe magnitude内保留，`integer`仍是schema assertion。
- Descriptor/security：outer、limits与每个container先检查ordinary prototype、全部own descriptors，再读取descriptor value；accessor/symbol/hidden non-enumerable/custom或null prototype及其inherited application field/sparse/extra array/cycle/unsafe Unicode稳定invalid，getter invocation=0；array intrinsic `length`和标准`Object.prototype`成员不是graph data。throwing/revoked Proxy不throw且不泄trap；transparent Proxy只按可观察plain-data行为裁决，不伪称检测identity或trap=0。
- Bounds/allocation：root depth/node=`1`；value consumer逐项传Contract value limits，compiled schema保持semantic depth/nodes/properties优先后才判canonical bytes，ITEM-10使用自己的更窄profile。先detached graph与六项bounds，后byte-count，再exact single allocation/direct token write；无整树string、recursive join、growable unbounded buffer或partial success。
- Ownership/copy：success value recursively frozen且不保留caller alias；每次bytes有fresh `ArrayBuffer`，caller mutation不影响value/其他call/future output。Typed array不冒充runtime frozen；invalid union无value/bytes/count。
- Idempotency/concurrency/restart：模块无key/cache/Clock/I/O；same input/limits任意repeat/interleaving byte-identical。return前crash无事实，同input重算；consumer hash/resource durability由各自owner负责。

## Compiled schema output provenance matrix

- Happy/compiler：`compileJsonSchemaV1` 的 accepted 输出经本 seam 必须 `status=valid`，`schemaFingerprint` / `schemaCanonicalJson` / `metrics.canonicalBytes` 与 compiler 逐字节相同；返回值 detached frozen，不保留 caller alias。FX-001 `scalar-null` / `object-closed` 的 fingerprint 由本 seam 复用；两 property 反向插入仍同一 canonical。
- Tamper/self-proof：`C ≠ encode(S)` 但 `fingerprint = SHA(...||FRAME(UTF8(C)))` 必须 `COMPILED_SCHEMA_CANONICAL_MISMATCH` `/schemaCanonicalJson`（杀死 hash-text mutant）。改 fingerprint、uppercase hex、extra/missing key、错误 dialect、非 object schema、`metrics.canonicalBytes` 与真实 encoder bytes 不符均稳定 invalid；禁止 ITEM-03 式“形状对就信 caller digest”。
- Extra/missing：wrapper 与 metrics 都是 extra-first（code-unit），再 missing（声明顺序）。`invalid-wrapper-extra-before-missing` path=`/zzz`；`invalid-metrics-extra-before-missing` path=`/metrics/zzz`。
- Metrics：只 range-check `maxDepth/nodeCount/propertyDeclarationCount/maxRefHops`；不解释 keyword，因此不重算这些字段。`canonicalBytes` 必须等于 encoder byteLength。
- Descriptor/security：compiled wrapper 与 metrics 的 getter reads=0；frozen enumerable data descriptor（writable/configurable=false）可接受；throwing/revoked Proxy 不 throw、不泄 trap。issue 只有 code/path，使用 WO-002-A `boundPath`/`childPath`，无 schema/canonical/fingerprint/stack。
- Oracle/runner：candidate import 前必须对 `input.schema` 调用 accepted `encodeCanonicalJsonValueV1`，只用 encoder bytes 做 valid FRAME/SHA；禁止按 `caseId` 分派。
- Idempotency/concurrency/restart：无 cache/I/O；same input 任意 repeat/interleave byte-identical。return 前 crash 无事实，同 input 重算。

## Semantic validator attachment matrix

- Happy/idempotent：same exact Contract ref + descriptor + same function identity重复attach返回同一
  receipt；resolve返回原function identity，lifecycle从不执行或inspect callback。
- Mismatch/duplicate：kind、version、callback fingerprint任一变化都因kind-bound binding产生
  `VALIDATOR_FINGERPRINT_MISMATCH`；same descriptor下different function为`VALIDATOR_DUPLICATE`，
  old function仍是current owner，不允许last-writer-wins。
- Linearization：resolve先于detach时已发lease保持old callback；detach先于resolve时future resolve
  `VALIDATOR_MISSING`；detach必须带current attachment receipt，旧receipt不能删除reattach的新slot。
- Restart：new Runtime的唯一ITEM-06 registry为空，durable descriptor不能伪恢复callback；exact
  reattach后才能resolve。Attach本身不查询Contract repository，不证明definition exists/active。
- Safety/redaction：callback、lease、runtime slot永不持久化；function own property/name/body/closure、
  generic raw error、runtime ID和digest不进入public error。Lifecycle只产生invalid/missing/mismatch/
  duplicate/contract-mismatch；callback issue/throw/timeout/cancel归结果验证owner。
- Resolution seam：attachment lifecycle只拥有ITEM-05 bounded resolution context的type，不构造或读取
  context，也不依赖未落地ITEM-03 receipt；WO-009在invocation时复制四项safe facts并负责validation。

## Contract Admin matrix

- Create/update：definition先经WO-001 compiler，invalid时Admin I/O为0；resource ID exact等于
  `contractId`。Update只替换exact revision且禁止rename/no-op/latest/automatic CAS retry；application在compiler与rename检查后只调用repository update一次，不pre-get或吞掉get错误。same-definition由ITEM-06 ledger-first exact-current reducer返回durable `ADMIN_INPUT_INVALID`，再投影为`CONTRACT_INVALID` + `/replacement`。
- Get/list：get只认caller exact ref；tombstone不返回旧definition。List只消费Host一个raw page，
  direction过滤后允许sparse/empty page + nextCursor，不解析、缓存或自动replay opaque cursor；Contract完整definition summary canonical bytes上限524288，filter上限仍为65536。
- Delete/reference：policy固定`deny_while_referenced`；reference add/remove与guarded tombstone只由注入的
  relation truth owner线性化。reference先赢则in-use/conflict，delete先赢则future add失败；不能双方成功。
- Idempotency/concurrency：same owner/command/key/fingerprint重放原terminal；same identity/different
  payload在resource/reference/Clock前conflict。不同key的same-revision mutations最多一个CAS winner。
- Crash/restart：prepared intent、resource/tombstone commit和terminal receipt由ITEM-06 ledger恢复；
  application不建memory replay flag，不猜response-loss结果，不复活tombstone。
- Security：public snapshot只为active metadata，不是freeze/use/attachment lease；error/receipt不含
  definition/schema/key/cursor/owner/reference set/Store bytes/raw cause。Value validator和attachment calls恒0。

## PromptBuilder attachment matrix

- Readiness：lifecycle API/registry/error/state已冻结；builder output引用ITEM-03-owned `ModelMessageInputV1`。WO-005已accepted；WO-006-C是declaration cluster与kernel consumers的唯一原子迁移owner。ITEM-05不得复制message grammar、保留old-path re-export或以`unknown`绕过typed output。
- Happy/idempotent：same exact Function ref + `prompt_builder_v1` descriptor + same function identity重复
  attach返回同一receipt；resolve返回原function identity，lifecycle从不调用或inspect builder。
- Mismatch/duplicate：kind/version/original fingerprint任一变化都改变kind-bound binding；same descriptor下
  different function为`PROMPT_BUILDER_DUPLICATE`，old function仍current，不允许last-writer-wins。
- Linearization：resolve先于detach时issued lease保持old builder；detach先于resolve时future resolve
  `PROMPT_BUILDER_MISSING`；detach必须带current receipt，旧receipt不能删除reattach后的new generation。
- Restart/orphan：new Runtime唯一ITEM-06 registry为空；durable descriptor不能伪恢复callback。Attach可先于
  durable Function存在，但不是use proof；真正use只由后续frozen exact Function definition驱动。
- Invocation handoff：builder invocation、outer output validation、ITEM-03 message resolution、timeout/cancel、
  late output和dispatch fence唯一归WO-008；WO-005只拥有descriptor/callable/receipt/use lease lifecycle。
- Dependency direction：WO-009-A不消费ITEM-05 source；WO-005只type-import其declaration。ITEM-03后置
  resource resolver/codec/durable intent/fence继续阻塞WO-008 invocation，但不反向阻塞attachment lifecycle。
- Safety/redaction：callback/lease/receipt/runtime ID不持久化；function own properties/body/closure、generic raw
  error、prompt/input/messages/digest不进入public error。Lifecycle只产生invalid/missing/mismatch/duplicate/
  contract-mismatch，不产生builder throw/timeout/output-invalid。

## Product Function definition declaration handoff

- `ProductFunctionDefinition.structuredMode`只从原子迁移后的`packages/sdk/src/kernel/model-input.ts#StructuredMode` type-import。三variant与exact output Contract ref仍由ITEM-03语义拥有；ITEM-05不得复制union、建立alias owner、re-export或保留old Domain source。
- Source declaration本身不证明runtime closed validation、native capability、schema/semantic validation或dispatch。
  WO-006 compiler仍负责definition closed shape、structured output Contract equality与safe issue；后置ModelCall owner
  负责capability和执行。
- WO-009-B与正常顺序的WO-005均已`done / accepted`，因此WO-006设计与execution现均为`ready`。
  ModelCall、resolution、Provider和ITEM-04 dispatch fence不反向阻塞Product Function Admin。

## Product Function Admin no-op matrix

- Contract guard：missing/tombstoned/direction failure使用Function repository专属closed role-bearing rejection，
  application先验证role与exact input/output ref cross-link，再映射四个safe issue。input/output为同一exact ref时，
  `role=input`与`role=output`仍分别准确；不得按ref先匹配input或复用generic `ADMIN_INPUT_INVALID`猜role。
- Public ergonomics：`ProductFunctionUpdateInput`保持`ref,expectedRevision,replacement,idempotencyKey`，
  不新增current/expected fingerprint。Application compile与rename检查后只调用`repository.update`一次，
  不为no-op调用`get`、latest、第二Store、cache或prior-read seam。
- Linearization：ledger absent时repository先证明exact current live/revision，再在同一CAS/reference owner边界
  比较current/replacement definition fingerprint。相同则generic reducer返回closed
  `ADMIN_INPUT_INVALID`并durable commit `rejected-r1`；Function row write、Contract truth/relation call/write、
  Clock call均为0。Repository Port拒绝Promise，不伪造revision N+1 snapshot或mutation receipt。
- Projection：Application只把该closed repository rejection映射为`FUNCTION_INVALID / never / fix_input`
  与单一issue `FUNCTION_ADMIN_INPUT_INVALID /replacement`；foreign、malformed或unknown repository结果仍为
  `RECONCILIATION_REQUIRED`，不能按message/name猜no-op。
- Idempotency/restart：same owner/update/key/command fingerprint重放同一terminal public error；第二次
  application调用仍有一次repository Port call，但current row/reducer/Contract truth/relation/Clock增量0。same key/different
  command先于resource/reference/Clock返回`IDEMPOTENCY_CONFLICT`。response loss/restart后只以same key replay，
  不换key、不补偿、不重新写row/relation。
- Concurrency：真实different-key update先线性化时，旧exact no-op caller得到revision conflict而非no-op；
  no-op先线性化时只记录自己的rejected terminal，随后真实update仍可CAS成功。不同key的same-semantic
  requests可各自durable reject，但均不改变Function revision或Contract relations。
- Delete/reference：delete result的normalized references必须经domain唯一helper重算digest；ref/role/order/digest
  任一不一致均reconcile。Memory oracle维护真实active/tombstone row与relation set，证明delete后不resurrect、
  row+relation fault all-or-zero，以及Function relation add与Contract tombstone两种先后均只有一个winner。
- Bounded/redaction：definition parser先closed outer再按固定字段深度读取，不递归扫描extra graph；repository
  success/rejection所有`Object.isFrozen`、`Array.isArray`、prototype/key/descriptor reflection均fail-safe，throwing或
  revoked Proxy只产生`RECONCILIATION_REQUIRED`，不泄raw TypeError/stack。
- Fixture strength：FX-014 runner消费30 case的全部literal字段；18个mutant均有实际执行的mutation，并由其
  named `killedBy` oracle失败。Restart用共享durable state重建new repository + new service，不以同一process
  object replay冒充恢复；FADM-19 replay显式证明Contract truth增量0。

## 实现期 failure 与 handoff 行为

**作用域：** 本节下列“本地终止 / retry uses new Operation”只描述accepted legacy `CTR-ITEM-05-005` prepare/run与`CTR-ITEM-05-006/009` explicit-new-retry surface。`ACT-ITEM-05-021 / CTR-ITEM-05-178 / BEH-ITEM-05-023`不继承Function本地builder terminal、Function-owned Operation或same-key new Operation；其唯一规则是Model owner在同一pair上pre-builder claim，builder失败走generic abandon，same key只replay或reconciliation。

- durable definition commit 与 process attachment registration 分开；attachment failure 不删除 definition，只使其不可执行。
- pre-dispatch builder/validation failure 可本地终止；post-dispatch crash 只能由 ITEM-04 evidence settle/reconcile。
- terminal result、provider request、destroyed key 不可回滚；retry uses new Operation，validation failure保留 immutable evidence。
- 任何 callback serialization、Host/Tool access、product entity、silent latest 或第二 Operation/Event owner 触发 contract review。
- Handoff 缺 attachment restart、provider call-count、crash/replay、invalid-output leakage、consumer-shape、API diff 或 unresolved 非空时 reviewer 拒绝。

### BEH-ITEM-05-023 — M2 typed Function纵切

Given合法exact Function/Session ref、typed input与Model call IDs，When future source进入03-037，Thenprepared fingerprint跨Attempt稳定但attemptId仍由caller提供。只有owner-confirmed fresh Attempt且resolution成功交出continuation；same retryable Attempt返回`retry_required_without_context`且builder=0，fresh attemptId被04-034 successor owner接受后才可再次resolution。builder messages仍只经single-consumer resume进入029，durable binding前dispatch=0。

Given caller/input、Function/Contract relation或attachment在Model前invalid，Then Model/Session Resource调用为0且无typed value。Given Model failed/cancelled/reconciliation，Then closed映射并保留已有evidence；不读取output、不运行validator。Given Model completed后output invalid，Then返回`FUNCTION_OUTPUT_INVALID`且保留Model Operation/Attempt/Resource/Usage evidence，raw body不进入terminal/error/log。

Given pre-prepare cancel/timeout，Then Model=0。Given same canonical command已prepare，Then只有owner `prepareAttempt=applied`可mint original-source/runtime-bound ephemeral continuation并授权callback恰一次；`replayed/no_change`、restart或response loss不授权，不能证明terminal/binding只reconcile。Given continuation，Then任何下游I/O前核对provenance、same prepared context、caller/command fingerprint、owned messages与single consumption；same/different messages、copied/cross-runtime/revoked/consumed handle及resume-vs-abandon并发都由03-037 closed裁决。callback/owner binding/dispatch前后crash不得产生第二authority或dispatch；不新增Function ledger、第二pair或durable prompt artifact。Given Resource过大、truncated、digest/ref/session/attempt drift或read response loss，Then以不超过4 MiB的连续ranges有界停止并reconcile。

Given revision 4 actual projection，ThenFunction从validated definition固定派生text-only/no-tools/no-reasoning capability，`nativeStructuredOutput`只随`native_required`为true；maxOutputTokens present时exact写入Model option与minOutputTokens。Function用Model canonical requirement digest核对purpose `requirementsFingerprint`。connect/idle/total三项逐字等于modelTotalMs且只接受`100..120000`，不clamp/猜默认；maxCostMicros present因无P0 enforcement seam在Model前fail closed/unavailable，不能静默丢弃或post-hoc冒充预算。

Given builder throw或`PROMPT_OUTPUT_INVALID`，ThenFunction提交对应neutral disposition；Model分别以distinct code调用04 final `failAttemptPreparation(causeRef=reasonDigest)`且settle=0。Givencancel/timeout，Then继续cancel+distinct bounded reasonCode。fresh replay从code+cause或reason恢复映射，并以不含stored fingerprint的terminal facts重算proof。

Given prepare claim response loss、callback中crash、callback返回后resume/bind前crash、resume/bind response loss或两并发claim，When restart/并发路径inspect same owner facts，Then只有首次`prepareAttempt=applied`可授权builder，builder全局调用次数≤1且owner binding前dispatch=0；其他claim为non-authorizing replay/no-change或closed conflict。每条路径必须收敛并可用same key重放owner-proven terminal或reconciliation。

Given Model terminal或retry fact，WhenFunction投影，ThenOperation terminal proof只重算legacy DTO可见kind/code/cause/reason/terminalResult/result+usage refs/digests与resolution binding，不绑定retryEligible/final或注入hidden flags；retryable nonterminal `true/false`只来自inspect projection。current frontier为06与04 revision 4两个`ready/ready` implementation，均尚未实现；两份Contract review均0/0/0。03-038/037/021状态继续`incomplete/blocked`，其余后继边界不变。

### BEH-ITEM-05-024 — Function direct-strict baseline correction

Given真实consumer沿accepted public→core index路径编译，Then baseline 29项/10 source由A级`WO-ITEM-05-022`归零且不新增diagnostic。Given合法输入、既有成功/错误、response loss或restart，Then output/error/frozen object、refs、bytes/digest/preimage、dependency payload/receiver/count与恢复结果逐字不变。

Given prepare ready outcome含unknown/missing/symbol/accessor/throwing或descriptor-violating Proxy field或foreign-kind/drift ref，Then top-level/binding wrapper closed validation后，完整raw compiled BindingV1只交同Domain owner的`verifyCompiledProductFunctionPreparationBindingV1`一次；owner closed读取22 required + 1 optional字段，从`inputResource` fail-safe提取三项refs、映射resources→entries并复用compiler，ref验证仍唯一归compiler chain；失败稳定`RECONCILIATION_REQUIRED / never / reconcile`，inspect=1且mutation/后继/handle=0。Given accepted真实producer包含required `commandFingerprint/functionResources/contractResources`，Then command digest、Function exact 1-tuple与按ref升序的Contract exact 2-tuple均canonical-valid，ready/restart handle相等且不投影这三个内部字段；handle使用inspect live Operation/Attempt refs，nested snapshot只比较kind+id，revision不同仍成功，任一ID drift或其他missing/malformed/ref-fingerprint/tuple order drift均reconcile。Given seize foreign success的wire request为`null/{}`、accessor、throwing/revoked/descriptor-violating Proxy、unknown field，或`adapter result / foreign result / durable peek`三方body digest任一漂移，Then Function core经exact generic Result/Port调用Function adapter，只有adapter named import Model owner wire validator；factory required keys exact=`operation,intentProfilePrepare,providerWireRequestValidation`，Result success/error与sync validate method exact，最终value以`Omit<PeekValue,"request">`后由同一validated generic value替换。core不得import Model、cast或重读opaque request内部，返回同一reconciliation，prepare=1、validator=1而providerEffect/execute/network/后继=0。tiny adapter的optional-chain、generic/import-type/attributes或dynamic dependency mutant同时在AST与direct strict矩阵拒绝。可观察行为等同plain data的transparent Proxy按owner validator结果处理，不虚构不可实现的身份拒绝。Given prepare-core canonical bytes由SharedArrayBuffer backing或为spoofed cross-shape，Then稳定`FUNCTION_PREPARE_INPUT_INVALID`；ordinary ArrayBuffer进入owner copy，caller后续mutation不改变返回bytes/fingerprint。prompt fact direct test须保持fact preimage与digest不变。

Given修正需要public deep import、core index/API、§3以外运行时Contract或non-allowlist变更，Then停止并回到Contract review，不以ignore、`any`、双重cast、裸handle cast或测试改写掩盖。revision 11 Contract review=`ACCEPT 0/0/0`；首轮implementation review的byte-brand P1已由intrinsic校验与三类对抗用例关闭，fresh re-review=`ACCEPT 0/0/0`，现为`ready/done/accepted`。27-013与021 strict门已关闭，跨Item/GOAL/roadmap状态由协调者同步。

### BEH-ITEM-05-025 — Output Contract schema owner use case

Given trusted composition authority注入actual `ContractAdminServiceV1`，When factory执行，Then root own-data keys恰为`schemaVersion,contracts`，service own-data keys恰为`create,update,delete,get,list`且均function；只捕获`get`与original receiver。结构检查不声称证明actual provenance；get-only/extra/symbol/accessor/inherited/non-function factory shape稳定discriminated `OUTPUT_CONTRACT_RESOLVER_INVALID / never / recompose_runtime`且dependency call=0。

Given accepted get与合法active output Contract exact ref，When resolver执行，Then以captured receiver恰调用一次get，依赖其typed detached snapshot/error Contract，只核对same-ref、active、output direction与compiler-output fingerprints；resolver source在gate后direct调用唯一Function Domain compiler implementation恰一次并返回五键frozen result。accepted get内部的验证性compiler invocation不计入resolver direct invocation，whole-chain compiler总数不作1次断言。Given合法active input Contract，Then get=1、resolver direct compiler=0并稳定`OUTPUT_CONTRACT_RELATION_MISMATCH / never / reconcile`。

Given malformed resolve wrapper/ref或hostile input shape，Then get前稳定`OUTPUT_CONTRACT_INPUT_INVALID / never / fix_input`。Given accepted get抛`CONTRACT_NOT_FOUND|CONTRACT_REVISION_CONFLICT`，Then稳定`OUTPUT_CONTRACT_STALE / never / refresh_ref`；Given accepted get unknown throw、direction mismatch、compile failure或same-ref/active/fingerprint relation drift，Then稳定`OUTPUT_CONTRACT_RELATION_MISMATCH / never / reconcile`。四类error为code/recovery固定配对的discriminated union，无非法组合、raw schema/definition/cause/stack、第二get、retry、latest、cache或partial result；不为typed Admin snapshot/error复制第二decoder。

Given same exact input repeat、并发或new resolver instance，Then每次各自single get并得到byte-equivalent owner result；本use case无持久化、Clock、random、I/O owner或replay ledger，response loss只由caller重新调用owner get，不产生外部副作用。Given 05-023 topology验收，Then只证明new Function source singleton SCC、Function core→Model=`0`、05-022 unchanged与public/API零投影；当前03-029 rev27 production SCC仍存在。Given后继rev28，Then Model schema adapter对Function module的value/type/export/importType/dynamic import全部为0，本地closed校验unknown单方法object并捕获resolve；01-026 composition以建议key`outputContractSchemas`注入actual Function resolver。full production SCC=`0`只由03-029 rev28验收。Given任何实现需要public/package/API、Function/Model状态机、05-022 wire adapter、compiler injection或第二reader/compiler变化，Then停止并回到Contract review。

Given revision 3 static gate，When扫描exact four，Then通用`@ts-*`、`any`与double-cast禁令覆盖source/index/focused/boundary test；production dependency/import与second validator/compiler禁令只读new source和core index。Given boundary test包含accepted 05-022 wire predicate/mutant所需的`model/core`或validator fixture字面量，Then不得以production禁令rg拒绝它；必须由AST parsed import、graph与05-022 expected assertion证明new source边界和unchanged行为。Given 05-022冻结四文件，Then独立diff gate输出为0。该修正已通过fresh scoped A级implementation review=`ACCEPT 0/0/0`并`ready/done/accepted`；不允许Model import、compiler injection、second reader/compiler或public projection。

### BEH-ITEM-05-026 — public Function catalog create leftover-pin

| 场景 | 输入 | 期望 | 不变量 |
|---|---|---|---|
| catalog 缺席 | public `run({functionRef: catalog.get})` 且从未 create | `kind=failed` `FUNCTION_NOT_FOUND` | 零 catalog 写 |
| catalog create 后 run | public `create({definition,idempotencyKey})` 再 `run(snapshot.ref)` | run **不是** `FUNCTION_NOT_FOUND` | 只走 accepted Admin create；不解冻 007 prepare |
| 畸形 create | extra-key / 缺 definition | `FUNCTION_INVALID` | catalog 零写 |
| 同 key replay | 同 definition + 同 idempotencyKey | 同一 snapshot.ref | Admin CAS |
| 007 父页 | 本页落地 | 007/008/012 整页仍 blocked；无 `007-PUBLIC` | 不得把 prepare 包成 public |

### BEH-ITEM-05-027 — public Contract catalog create leftover-pin

| 场景 | 输入 | 期望 | 不变量 |
|---|---|---|---|
| Contract 缺席 | Function 已 create，未 createContract | `run`=`kind=failed` `CONTRACT_NOT_FOUND` | 零 Contract 写 |
| create→contract→run | public Function create + input/output createContract + run | run **不是** `CONTRACT_NOT_FOUND` | 只走 accepted Contract Admin create |
| 畸形 createContract | extra-key / 缺 definition | `CONTRACT_INVALID` | 零写 |
| get-only | get-only contracts 上 createContract() | `CONTRACT_INVALID`；factory 仍能构造 | 构造时不调 Admin |
| 007 父页 | 本页落地 | 007/008/012 仍 blocked；无 `007-PUBLIC` | 不新增 Runtime 键 |

### BEH-ITEM-05-028 — PromptBuilder lifecycle leftover-pin

Given shipped `createRuntime` 已 leftover-pin `createPromptBuilderAttachmentLifecycleV1`，When 尚未 attach PromptBuilder 且 `functions.run`（空 catalog 或 catalog seed），Then `kind=failed` `PROMPT_BUILDER_MISSING`，`model.prepare`=0，不得再是 `PROMPT_BUILDER_THREW`，空 catalog 也不得再是 `MODEL_REF_STALE`。

Given 已 attach 的 builder 在调用后 throw，When `run`，Then 仍 `PROMPT_BUILDER_THREW`。本页不把 THREW 改成 MISSING。

Given 空 catalog，When `runtime.model.prepare` / `start` purpose=`chat` 或 exact 缺行，Then 仍 `MODEL_RESOLUTION_AMBIGUOUS` / `MODEL_REF_STALE`。Function `run` 不走这条。

Given Host/Provider 条件缺失，When 本切片验收，Then smoke 保持 `not_run`；不解冻 05-007；本页不是 M2 complete。

### BEH-ITEM-05-029 — public attachPromptBuilder leftover-pin

Given shipped `createRuntime` 且 PromptBuilder 未 attach，When `functions.run`，Then 仍 `PROMPT_BUILDER_MISSING`。

Given public `attachPromptBuilder({functionRef,descriptor,builder})` 成功，When 同一 Runtime 再 `run`，Then 不得再是 `PROMPT_BUILDER_MISSING`。不得用随后 `run` 是否 typed 成功证明 attach。

Given extra-key 或缺 `builder`，When `attachPromptBuilder`，Then 抛 `FUNCTION_INVALID`，不是 `run` terminal。

Given resolve-only promptBuilders stub，When `attachPromptBuilder`，Then 抛 `FUNCTION_NOT_EXECUTABLE`；factory 仍能构造。

Given Host/Provider 条件缺失，When 本切片验收，Then smoke 保持 `not_run`；不解冻 05-007；本页不是 M2 complete。

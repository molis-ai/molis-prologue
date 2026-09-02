# WO-ITEM-03-005-A 技术任务书

> 这是 Credential Admin conformance activation 的唯一开工入口。它不是 Credential CRUD/lifecycle 的补丁任务；只有下列三个 production 前置全部 accepted 后，才允许在同一 registration owner 上做本页两文件增量。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-005-A` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 唯一执行 blocker | `无`；exact两文件已实现并独立复审accepted |

## 1. 功能与目标

在已经验收的 Credential concrete Admin registration 上，增量导出 ITEM-06 domain matrix要求的 `credentialAdminConformanceFactory`，让accepted production conformance runner直接验证真实 Credential CRUD/query/delete/freeze/read/use组合。

完成后的唯一结果：

- exact named factory的`implementationKind="production_adapter"`，descriptor固定kind/schema/registration/delete policy/capability；
- 每个scenario使用真实`createCredentialAdminRegistration`与accepted `createAdminFreezeService`，`frozenUse.readBundle/resolveForUse`直接绑定同一owner、Store、Clock、codec和delete policy；
- direct focused gate调用accepted `runAdminConformanceKit`并得到`domainMatrixEligible=true`的production result；
- Credential public API、lifecycle、tombstone与receipt schema完全不变。

本任务覆盖CTR-ITEM-03-002的testing activation，并消费CTR-ITEM-06-005/007、BEH-ITEM-06-012；不新建public Contract、generic Admin能力或Host安全声明。

## 2. 必要背景与系统边界

### Accepted前置

| 前置 | 必须消费的actual source / fact |
|---|---|
| `WO-ITEM-03-005` | `admin-registration.ts`已交付真实`createCredentialAdminRegistration`、Credential codecs/reducer/query/delete composition；20-case focused/strict/scoped已accepted |
| `WO-ITEM-06-005` | `freeze-service.ts`已交付真实`createAdminFreezeService`、`freeze/readBundle/resolveForUse`和required frozen-use types |
| `WO-ITEM-06-007` | `testing/admin-conformance.ts`已交付production factory/adapter/fixture/result types与`runAdminConformanceKit`；scripted self-test不能进入domain matrix |
| `WO-ITEM-06-007-A` | runner必须用fixture-owned完整`expectedSummaries`比较query projection/order，删除generic Summary顶层`id`假设；完成前本activation不可通过focused |

当前`WO-ITEM-03-005`、`WO-ITEM-06-005/007/007-A`与本activation均已accepted。exact两文件交付真实production factory并直接运行accepted kit；原CRUD 24/24与activation 1/1联跑25/25，strict、whitespace和独立复审全绿。generic query oracle比较fixture-owned完整`expectedSummaries`，Credential summary未添加fake字段或替代runner；registration与freeze/read/resolve共用同一owner/Store/Clock/codec/policy，无第二owner或handle泄露。

### Owner与非目标

- ITEM-03仍唯一拥有Credential Definition/Patch/Filter/Summary、fixture builder与production factory。
- ITEM-06仍唯一拥有freeze算法、frozen-use decision、runner、scenario order、result资格和Host exclusions。
- ITEM-02仍唯一拥有AtomicStore/Clock Port语义。scenario composition可以使用accepted deterministic Port实现，但不得把它包装成真实跨进程/OS安全证据。
- 本任务不改`domain/credential.ts`、`application/credential-admin.ts`、Host adapter、lifecycle fixture、public entrypoint、API Report、ITEM-06 source/test或roadmap状态。
- 不增加attachment capability：Credential registration没有process-local executable callback，descriptor与adapter都必须明确attachment absent。

## 3. 架构位置与调用链

```text
credentialAdminConformanceFactory.create(fixed scenario coordinates)
→ one isolated scenario owner namespace + one accepted AtomicStore/Clock composition
→ createCredentialAdminRegistration({ owner, store, clock })
→ createAdminFreezeService({ same owner/store/clock/credential codec/policy })
→ adapter.service = real create/update/delete/get/list/freeze surface
→ adapter.frozenUse = same freeze service readBundle/resolveForUse narrow driver
→ accepted runAdminConformanceKit
→ production result (domainMatrixEligible=true) or stable runner failure
```

restart scenario必须创建新process-local adapter object，但复用同scenario seed/lane对应的durable namespace与Store facts；不能复制、seed、reset或修复rows。foreign lane必须使用不同owner namespace。runner以外没有第二scenario order、evidence digest或result owner。

## 4. 技术逻辑

### 4.1 文件职责与allowlist

| 文件 | 唯一职责 |
|---|---|
| `packages/sdk/src/model/admin-registration.ts` | 在accepted Credential registration后增量导出descriptor、typed scenario fixture builder与`credentialAdminConformanceFactory`；复用同一codec/reducer/query/delete composition并接入real freeze/frozenUse |
| `packages/sdk/test/item-03/credential-admin-conformance.test.ts` | 直接调用accepted runner，断言production/domain-matrix资格、descriptor、freeze/frozenUse call path、attachment absence与Host exclusions |

两文件之外均禁止修改。尤其不能回改WO-005的fixture/test来把focused CRUD结果伪装成conformance；不能复制`admin-conformance.ts`、`freeze-service.ts`或ITEM-06 canonical preimage。

### 4.2 Descriptor与factory

descriptor exact facts：

- `suiteVersion="1"`；`evidenceScope="typed_adapter_contract_and_behavior"`；
- `kind="credential"`；definition/filter/summary schema均为`"1"`；`registrationVersion=1`；
- capabilities按ITEM-06固定顺序exact为`["create","update","delete","get","list","freeze"]`；无`attachment`；
- delete exact为`enabled / revoke_on_next_use`；sort exact为`["id","revision"]`；
- `excludedHostClaims`逐字复用CTR-ITEM-06-007固定七项，不能删减或追加自报安全能力。

`credentialAdminConformanceFactory` outer own surface与accepted `AdminConformanceProductionAdapterFactory` exact：固定`implementationKind`、frozen descriptor和`create(input)`。factory input只能是accepted closed scenario coordinates；不得增加owner、Store、Clock、policy、callback、runtime ID、fault hook或fixture override。

### 4.3 Scenario composition与fixture

1. 每个fresh scenario从accepted input确定性取得isolated namespace、deterministic Clock与一个AtomicStore composition；registration与freeze service必须共享该exact owner/store/clock/stored-record codec/delete policy，不能各建repository或ledger。
2. adapter service精确组合registration的`create/update/delete/get/list`与同一freeze service的`freeze`；`frozenUse`只bind该freeze service的`readBundle/resolveForUse`。不得暴露Store、codec、ledger、reference adapter、policy evaluator或callback executor。
3. fixture由Credential closed codecs按scenario seed构造Definition/Patch/Filter/Summary、resource IDs、keys、frozen scope/context与expected errors；无secret、secure-content ref、owner、Clock reading、cursor正文、callback或raw Host cause进入fixture/evidence digest。
4. disabled fixture使用Credential既有`reauth_required`phase，并经WO-005唯一映射得到generic Admin `state="disabled"`；不增加第二public state或conformance-only patch。delete-use oracle精确体现`revoke_on_next_use`。
5. `inspectDurableState`只投影accepted runner要求的bounded ref/digest/call counts；它不写、repair、seed、purge或返回definition/repository handle。counter观察真实service/Store/Clock/freeze边界，不提供reset/fault control。
6. restart只从same namespace的accepted durable facts恢复；attachment始终absent，callback count恒为0。Memory/deterministic Port只证明typed semantics，七项Host-only claim全部保持excluded。

### 4.4 Direct conformance gate

test必须直接执行：

```ts
const result = await runAdminConformanceKit(
  credentialAdminConformanceFactory,
  { suiteVersion: "1", seed: "item03-credential-admin-conformance-v1" },
);
```

并断言`implementationKind="production_adapter"`、`domainMatrixEligible=true`、kind/descriptor/capability/delete/sort exact、passed Contract含CTR-ITEM-06-001～005与007而不含006、attachment absence assertion成立、全部七项Host claim仍excluded。不得调用scripted self-test、伪造result或只测试factory shape。

## 5. Contract

### CTR-ITEM-03-002

- **Surface：** source-internal `credentialAdminConformanceFactory`，实现accepted `AdminConformanceProductionAdapterFactory<"credential", CredentialDefinitionV1, CredentialPatchV1, CredentialFilterV1, CredentialLiveSnapshot, never>`；不从App public entrypoint导出。
- **输入 / 输出：** accepted closed scenario coordinates → 真实Credential typed service + real freeze/read/resolve driver + typed fixture/read-only projection → accepted runner的frozen production result；无secret、callback、Store/repository handle或Host authority output。
- **稳定错误：** factory/fixture/setup drift只由accepted runner返回`CONFORMANCE_SETUP_INVALID`；typed semantic/call-count/receipt drift为`CONTRACT_MISMATCH`；scripted冒充production或Host exclusion漂移为`SECURITY_CLAIM_INVALID`；underlying Admin/Runtime errors保持原owner。
- **Mock / 消费方：** direct test与ITEM-06 domain matrix/CI消费production result；scripted factory仅是ITEM-06 runner self-test，不能替代本factory或进入matrix。
- **版本：** Credential registrationVersion/filter/summary schema均`1`；Admin conformance suite major`1`；factory input/descriptor/capability/frozen-use/result资格变化需Contract review。

## 6. 行为与边界

| 场景 | 必须结果 |
|---|---|
| Happy CRUD/query | 所有调用经过真实Credential registration，revision/receipt/query order与WO-005一致 |
| Freeze/use | `service.freeze → frozenUse.readBundle → frozenUse.resolveForUse`；同owner/store/codec/policy；delete后use=`RESOURCE_REVOKED` |
| Restart/response loss | same seed/lane恢复durable mutation/freeze事实；不reset、换seed或自动repair |
| Owner isolation | foreign lane同形not-found且零cross-owner write/projection |
| Attachment absence | descriptor无attachment、fixture attachment null、adapter无registry；不pass CTR-ITEM-06-006 |
| Security claim | deterministic/Memory composition仍保留七项Host-only exclusion；不声称OS/cross-process/transaction authority |

本任务没有public timeout/cancel或外部副作用。runner中途失败可能留下scenario-local durable facts，修复后必须用显式新root seed重跑；不能rollback或静默换seed覆盖失败。

## 7. 验收

### Definition of Done

- [ ] `credentialAdminConformanceFactory` descriptor、factory/adapter/fixture outer shapes与accepted CTR-ITEM-06-007 byte-equivalent。
- [ ] service调用真实Credential CRUD/query/delete/freeze，frozenUse调用real read/resolve；没有scripted/fake pass。
- [ ] registration与freeze共享同一owner/store/clock/codec/policy；restart/foreign lane与call counts exact。
- [ ] attachment exact absent；`revoke_on_next_use`与七项Host exclusions不漂移。
- [ ] Credential public/lifecycle/receipt/tombstone、ITEM-06 source与其他文件零改动。
- [ ] 以下三条direct gate全部exit 0，scoped diff只含两文件。

### 必跑命令

- **VAL-ITEM-03-022-C focused conformance**：`node node_modules/vitest/vitest.mjs run --no-cache --pool=forks --maxWorkers=1 packages/sdk/test/item-03/credential-admin-conformance.test.ts`（cwd仓库根目录，timeout 240秒）
- **VAL-ITEM-03-022-D strict TypeScript**：`node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024 --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/kernel/admin/freeze-service.ts packages/sdk/src/testing/admin-conformance.ts packages/sdk/src/model/domain/credential.ts packages/sdk/src/model/admin-registration.ts packages/sdk/test/item-03/credential-admin-conformance.test.ts`（timeout 180秒）
- **VAL-ITEM-03-022-E scoped whitespace**：`git diff --check -- packages/sdk/src/model/admin-registration.ts packages/sdk/test/item-03/credential-admin-conformance.test.ts`（timeout 60秒）

## 8. 失败与恢复

- 任一前置未accepted或actual export与本页不一致：保持`blocked`，零产品写入，报告exact symbol/type drift。
- conformance失败：保留两文件scoped diff和runner stable code；不得改expected、删scenario、换scripted factory、移除Host exclusion或把failure记partial pass。
- factory需要第二Store/ledger/codec/freeze owner、public authority input、attachment callback或generic tombstone扩展：停止并回到Contract review。
- runner中途留下的scenario-local durable fact不rollback/reset/purge；修复后用新explicit root seed重新运行。
- 回滚只删除本Action新增factory/activation test，保留accepted WO-005 registration与lifecycle代码。

## 9. 开工顺序

1. 等待`WO-ITEM-03-005`与`WO-ITEM-06-007`完成验收；同时核对已accepted`WO-ITEM-06-005` actual exports。
2. 因`admin-registration.ts`与WO-005/WO-007共享owner，必须在二者accepted后串行增量；不得并行写或覆盖已有Model/Credential registration。
3. 先固定descriptor与scenario composition，再接real freeze/frozenUse、fixture/projection，最后写direct conformance test。
4. 只运行第7节三条门；全部通过后本WO才可从`blocked`改为`done`，不能以WO-005 focused CRUD或ITEM-06 scripted self-test替代。

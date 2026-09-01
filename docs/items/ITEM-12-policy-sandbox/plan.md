# ITEM-12 Policy 与 Sandbox Plan

## 1. Outcome 与边界

建立唯一Policy evaluator，将Host physical capability、sandbox、approval、rules、capability island、StartInput ceiling和hard deny求交，并要求Host对每次path/process/network执行做assert。ITEM-12同时拥有唯一durable、content-addressed `permission-snapshot` aggregate：它绑定完整求交source并向ITEM-10只交付复验后的单一ref+hash，不替代Host live authority。Effect class只使用X-01 canonical vocabulary；Security posture只展开为两轴+rules，不是第三求值器。

覆盖 `A-16/A-17`、`P-01～P-08`、`H-07/H-08`、`T-20`、`AC-7/8`、`SEC-02/03/04/08/10/11/15`。本Item不拥有Host file/process实现、HITL ledger、Tool broker或UI。

Nexus capability disposition：为 `NXC-005/NXC-006/NXC-008` 提供通用 Policy/Sandbox enforcement；不迁移 Nexus permission UI、Shell composition、产品规则 DTO 或产品 owner。

## 2. Frozen prerequisites / decisions

| 前置 | Version/state | 使用 |
|---|---|---|
| WO-ITEM-02-001 / CTR-ITEM-02-001 | `done/accepted`；source current | 唯一同步 `sha256Digest`；ACT-001只消费pure hash，不消费Host/storage |
| WO-ITEM-02-002-D / CTR-ITEM-02-001 | `done/accepted`；source current | `ExactRef<K>`唯一declaration owner；ACT-001不需要`OwnerScope` |
| WO-ITEM-06-001 / CTR-ITEM-06-001 | `done/accepted`；source current | exact-ref validator/canonical bytes与typed snapshot primitive；ACT-001只消费exact ref validator |
| WO-ITEM-12-001 / CTR-ITEM-12-001 | `done/accepted`；focused `41/41` | ACT-003消费两轴与唯一safe policy error，不改domain |
| WO-ITEM-12-002 / CTR-ITEM-12-002 | `done/accepted`；focused `29/29` | ACT-003只保证consumer compatibility且不二次求值；resolver不调用evaluator |
| CTR-ITEM-02-002/005；CTR-ITEM-06-002～006 | accepted source current | Host handshake/secret不反向阻塞pure domain；ACT-004直接消费Admin mutation/query/delete/no-active-reference primitives |
| ITEM-06 permission registration topology | `done/accepted`；source current | owner已接受`permission-rule-set` single-row aggregate kind、`enabled/revoke_on_next_use`与no-active declaration；ACT-004已完成 |
| WO-ITEM-12-004-A / CTR-ITEM-12-006 | `done/accepted`；focused `9/9`、Admin `23/23`、fresh review `0/0/0` | accepted definition serializer与direct SHA-256 content digest已收敛到domain唯一owner；Admin topology、codec、fixture与active-reference relation未改 |
| WO-ITEM-13-001 / CTR-ITEM-13-001 | `ready/done/accepted`；union22与真实selected/cancel Gate4均通过 | ACT-005的`workspace_write/read_only` lease可绑定accepted Host-owned opaque authorized-root revision；ITEM-13 file/process仍是后置consumer |
| WO-ITEM-12-008 / CTR-ITEM-12-003 | `ready/done/accepted`；exact union20、23/8 topology与Host process-private authority source current | ACT-005不能把shape-valid ref当authority；后继必须调用accepted private active-assert seam并继续验证Effect/fence/lease/physical truth |
| Requirements P-04c/P-06/T-20/SCEN-05/SEC-02/03/04；Architecture §9/§10 | current；无需新增requirement或architecture修订 | ACT-006-A只冻结不可减少的semantic corpus source；Host physical classification与single-evaluator/per-touch integration不由source冒充 |
| Architecture §9/§10；ITEM-10 WO-002 `BLOCK-10-002-02` | architecture current；consumer blocked | ACT-009唯一拥有permission snapshot value/source/version/ref↔hash/store/revalidation；content publication不等于context current，ITEM-10只消费同时通过current binding与source复验的handoff，不定义issuer/hash |
| ITEM-07/18/20 permission composition sources | 均`incomplete/blocked`且owner未闭合 | ACT-009等待profile current/precedence、context exact locator及其owner-owned CAS current relation、单snapshot lineage、Character/Skill/Subagent/Start exact source与subset representation；不从相邻shape猜Contract |
| ITEM-12 WO-006-A + Host permission ceiling source | hard-deny pure source已`done/accepted`；Host integration与stable Host semantic digest仍未accepted | ACT-009 required `hardDeny`已可消费v1 singleton version+digest，但自身仍等待ACT-006-B/Host ceiling；不能用catalog query、PolicyReceipt、Host instance manifest或空值替代physical enforcement |
| ACT-004 rule-set reference truth | WO-004-A已`done/accepted`并交付唯一definition bytes/content digest owner；WO-009-A已把production adapter切到required typed relation truth | Digest与relation transaction两半均已解除；这些edges不声明context current，AtomicStore单row CAS或第二reverse index不能代替 |
| WO-ITEM-02-008-C / CTR-ITEM-02-002/003 additive projection | `ready/done/accepted`；optional `permission-snapshot-relation@1`、exact4、27/9、exact union31 | ACT-009-A逐项消费accepted wire/SQLite/replay/legacy/error facts；typed get是唯published read，generic commit/list reserved fence，generic get无authority，不重新设计Host/storage Contract |
| ITEM-10 Effect/fence authority source | WOs均`incomplete/blocked` | ACT-005同一native command必须验证current Effect revision/executor/input hash/dispatch fence，不能先assert再独立execute |
| ITEM-02 additive sandbox Host topology correction | 未登记；accepted Host仍exact 16 commands/6 capabilities | ACT-005需要owner接受sandbox capability/command IDs、composition、bridge/ACL/plugin/workspace registration与shared-file ownership；原Host语义不得漂移 |
| X-01/X-06 | resolved_design | canonical Effect class；lower-kebab refs；public无owner |
| D-02/D-08/D-09 | SSOT decision source | 已确认 macOS 首发、executable+argv；P0 只声称 Host 可证明的 root/network/process/workspace boundary + truth，完整 OS/process isolation 为 P1；尚未冻结的 Windows/Linux adapter 细节不得自行选择 |

Decision改变时本Contract先`contract_review`，执行者不能自行选OS/shell/soft sandbox fallback。

## 3. 原子 Actions

| Action | 精确输入 | 唯一输出 / 完成条件 | 前置 CTR | BEH |
|---|---|---|---|---|
| ACT-ITEM-12-001 | accepted SHA/exact-ref owners + frozen rule/capability/target/source/effect-class schemas + `FX-ITEM-12-002` | five pure domain modules + hand-authored closed fixture/focused test；total matcher/specificity comparator；stable safe error；无I/O/receipt | WO-ITEM-02-001、WO-ITEM-02-002-D、WO-ITEM-06-001均`done/accepted` | BEH-ITEM-12-002、BEH-ITEM-12-004、BEH-ITEM-12-007、BEH-ITEM-12-010 |
| ACT-ITEM-12-002 | accepted `policy-domain-v1` + `FX-ITEM-12-001` | pure evaluator；fixed hard deny→deny→ask→allow→default deny；never只把ask变deny；bounded deterministic decision/explanation | WO-ITEM-12-001 `done/accepted` | BEH-ITEM-12-012～BEH-ITEM-12-017 |
| ACT-ITEM-12-003 | accepted policy axes/error + exact-ref owner + named posture request | pure `permission-profile-v1` resolver；fixed strict/auto/dangerous→sandbox/approval；canonical rule-set refs；不二次求值 | WO-ITEM-12-001/002 `done/accepted`；WO-ITEM-06-001 current | BEH-ITEM-12-018～BEH-ITEM-12-023 |
| ACT-ITEM-12-004 | accepted rule/profile domain + Admin mutation/query/delete primitives + Runtime-derived owner | internal `permission-rule-set-admin-v1` single-row aggregate registration；immutable set revision、full exact get、bounded safe list；无public/evaluate/receipt；已`done/accepted` | WO-ITEM-12-001～003、ITEM-06 topology correction均done | BEH-ITEM-12-024～BEH-ITEM-12-029 |
| ACT-ITEM-12-004-A | accepted ACT-004 canonical definition value、serializer frame与SHA owner | domain-owned canonical definition bytes + direct content digest；Admin删除第二serializer并复用同一bytes owner；无fixture/topology/relation/public改变；`done/accepted` | WO-ITEM-12-004 `done/accepted` | BEH-ITEM-12-054～BEH-ITEM-12-058 |
| ACT-ITEM-12-008 | accepted evaluator/rule canonicalizer + ITEM-02 policy-receipt topology delegation + current attested Host identity | internal evaluate→Host issue/inspect/revoke；`policy-receipt-v1` snapshot与Host process-private authority table；TTL/revoke/restart/idempotency/capacity fail-closed；不签grant/fence、不touch；已`done/accepted` | WO-ITEM-12-001～004、WO-ITEM-02-008-B、WO-ITEM-13-001/002 accepted | BEH-ITEM-12-030～BEH-ITEM-12-037 |
| ACT-ITEM-12-009 | authoritative composition exact ref + stable Host/hard-deny/rule-set/island/Start source bindings + parent lineage | `permission-snapshot-v1` pure canonical value/hash + content-addressed revision-1 store；issue只发布candidate，context owner CAS attach/replace唯一current ref，revalidate精确核对current binding后才交verified ref/hash；当前只完成design，implementation blocked | 见WO-009 剩余 `BLOCK-12-009-01/02/04/06`；03/05 已解除，其余 source/context owner accepted 后才可 ready | BEH-ITEM-12-038～BEH-ITEM-12-046 |
| ACT-ITEM-12-009-A | accepted WO-ITEM-02-008-C exact4/union31 + ACT-004-A digest owner + ITEM-06 Admin guarded-delete Contract | 一次性snapshot row+publication marker+rule-set edges+guard heads+specialized/atomic receipts relation transaction；Admin factory required `referenceTruth`；typed publish/get/inspect/tombstone；已`done/accepted`并关闭`BLOCK-12-009-05` | WO-ITEM-02-008-C、WO-ITEM-12-004-A、ITEM-06 stored-record/delete Contract均accepted | BEH-ITEM-12-059～BEH-ITEM-12-066 |
| ACT-ITEM-12-005 | candidate Host capability truth、authorized-root-bound mode、ephemeral lease、Policy/Effect/fence/target authority binding | readiness design only；最终`HostSandboxPort` TS/Rust protocol/adapter尚未冻结；必须same native command assert+touch、fail closed且P0 truth不冒充P1 isolation | ITEM-12 PolicyReceipt与ITEM-13 root authority已accepted；仍等待ITEM-10 Effect/fence source与ITEM-02 sandbox Host topology；见WO-005 remaining blockers | candidate BEH-ITEM-12-001/003/005/009/011 |
| ACT-ITEM-12-006-A | existing security requirements/architecture + accepted SHA owner；不消费Host candidate facts | `hard-deny-corpus-v1` domain-discriminated closed value、逐class normative semantics、guarantee-inclusive canonical bytes/digest、required singleton current lookup与descriptor-safe metadata query；compile-time不可减少；已`done/accepted` | WO-ITEM-02-001、WO-ITEM-12-001/002 accepted | BEH-ITEM-12-047～BEH-ITEM-12-053 |
| ACT-ITEM-12-006-B | accepted command semantic classifier + ITEM-13 root-guard projection + ITEM-03/Host network DNS/IP/redirect facts + effective-policy/same-touch seam | blocked Host integration；每touch验证current corpus version+digest与owner fact，single evaluator且Host仍为physical authority | command executor未冻结；ITEM-13只有physical guard无projection；ITEM-03 WO-012/022 blocked | candidate BEH-ITEM-12-002/007/009/011 |
| ACT-ITEM-12-007 | FX-ITEM-12-001～FX-ITEM-12-005、production evaluator/profile | P0 写 `packages/sdk/src/policy/testing/mock-policy.ts`、`mock-sandbox-host.ts`、`packages/sdk/test/item-12/p0/policy-contract.test.ts`、`mock-parity.test.ts`、`crates/prologue-sandbox/tests/policy_conformance.rs`、`boundary_truth.rs`；P1 写 `packages/sdk/test/item-12/p1/split-policy.test.ts`、`os-isolation-unavailable.test.ts`；禁止目录 glob | CTR-ITEM-12-001～CTR-ITEM-12-010 | BEH-ITEM-12-001～BEH-ITEM-12-023 |
| ACT-ITEM-12-010 | 已验收 Policy source、27-file/346-test行为基线、WO-ITEM-01-024 module-core gate | module-local `core/{domain,application,ports,index.ts}` + `adapters` + `testing`；清除flat layer、外国production deep import与重复relation binding owner；public/Host/wire/行为零变化；已`done/accepted` | 当前所有已装配Policy切片 + CTR-ITEM-12-032 | BEH-ITEM-12-088～091 |
| ACT-ITEM-12-011 | Policy core 仍经 Admin ExactRef helper 消费 Kernel grammar；R-C 要求 core 零 `kernel/admin` import | core ExactRef object/byte 站点改用 Kernel decoder/encoder；`invalid` 映射既有 Policy 错误；Admin 类型留在 adapter；不闭合 AppData/R-F/M2 | `WO-ITEM-12-010 done/accepted` + Kernel ExactRef owner current + CTR-ITEM-12-033 | BEH-ITEM-12-092～094 |

## 4. 唯一 future file owner

| Action | write allowlist |
|---|---|
| 001 | `packages/sdk/src/policy/core/domain/policy.ts`、`rule.ts`、`decision.ts`、`target.ts`、`effect-class.ts`、`packages/sdk/test/fixtures/item-12/target-specificity.v1.json`、`packages/sdk/test/item-12/p0/policy-domain.test.ts` |
| 002 | `packages/sdk/src/policy/core/application/policy-evaluator.ts`、`packages/sdk/test/fixtures/item-12/policy-matrix.v1.json`、`packages/sdk/test/item-12/p0/policy-evaluator.test.ts` |
| 003 | `packages/sdk/src/policy/core/domain/profile.ts`、`packages/sdk/src/policy/core/application/profile-resolver.ts`、`packages/sdk/test/fixtures/item-12/permission-profile.v1.json`、`packages/sdk/test/item-12/p0/permission-profile.test.ts` |
| 004 | `packages/sdk/src/policy/core/domain/rule-set.ts`、`packages/sdk/src/policy/adapters/admin-registration.ts`、`packages/sdk/test/fixtures/item-12/permission-rule-set-admin.v1.json`、`packages/sdk/test/item-12/p0/permission-rule-set-admin.test.ts` |
| 004-A | `packages/sdk/src/policy/core/domain/rule-set.ts`、`packages/sdk/src/policy/adapters/admin-registration.ts`、`packages/sdk/test/item-12/p0/permission-rule-set-digest.test.ts`；明确禁止修改ACT-004 fixture/admin test、ITEM-06、barrel/API Report与任何relation owner |
| 008 | WO-ITEM-02-008-B §4 exact union20：ITEM-12 semantic8 + 一次性delegated ITEM-02 shared12；WO-ITEM-13-002已accepted且shared Host writer退出，本WO现获串行产品write owner |
| 009 | **仍未冻结 / 当前无aggregate产品写授权**；只确认ITEM-12拥有pure snapshot canonicalizer、application issue/current-binding revalidate与immutable content semantics；context-current mutable relation仍由context owner唯一写入，exact aggregate owner/files/fixtures/tests必须等其他blocker accepted后重新冻结 |
| 009-A | WO-ITEM-02-008-C §4.4 **exact union31**，只允许该shared18 + physical5 + semantic8；不允许glob；四个generated command TOML与`reference.md`只由accepted `build.rs` exact27输入生成 |
| 005 | **未冻结 / 当前无产品写授权**；candidate八文件与外部shared-owner修正见WO-005 §6.1，必须在四个blocker accepted后以真实symbols重新冻结 |
| 006-A | `packages/sdk/src/policy/core/domain/hard-deny.ts`、`packages/sdk/test/fixtures/item-12/hard-deny.v1.json`、`packages/sdk/test/item-12/p0/hard-deny.test.ts` |
| 006-B | **未冻结 / 当前无产品写授权**；不得创建`prologue-network`、改ITEM-13 root guard、Provider transport、accepted evaluator或Host shared topology；等exact owner fact vocabulary与same-touch consumer accepted后再JIT建WO |
| 007 | `packages/sdk/src/policy/testing/mock-policy.ts`、`mock-sandbox-host.ts`、`packages/sdk/test/item-12/p0/policy-contract.test.ts`、`packages/sdk/test/item-12/p0/mock-parity.test.ts`、`packages/sdk/test/item-12/p1/split-policy.test.ts`、`packages/sdk/test/item-12/p1/os-isolation-unavailable.test.ts`、`crates/prologue-sandbox/tests/policy_conformance.rs`、`crates/prologue-sandbox/tests/boundary_truth.rs` |
| 010 | `packages/sdk/src/policy/**`、三个Policy-owned `packages/sdk/src/policy/testing/mock-policy*.ts`、WO列出的真实Host/Agent/testing consumers与Item-02/12/13/14 path/topology tests；fixture value、public entrypoint、Host Rust/wire/ACL禁止修改 |
| 011 | `packages/sdk/src/policy/core/**`、`packages/sdk/src/policy/testing/mock-sandbox-host.ts`、`packages/sdk/test/item-12/p0/policy-module-core.test.ts` 及本切片 ExactRef owner oracle；Admin adapter 保持 Admin types；禁止 M2、AppData closure、`kernel/admin` 搬家 |

Deny：ITEM-10 ledger/grants、ITEM-13 file/process/root、ITEM-14 tool adapters、ITEM-15 Hook、Provider transport、shared composition/barrels、共享文档、未登记vendor。Rust shared crate files未列入allowlist不得修改。

## 5. Fixtures

| ID | Path | Owner / 验收测试 |
|---|---|---|
| FX-ITEM-12-001 | `packages/sdk/test/fixtures/item-12/policy-matrix.v1.json` | ACT-002；14个closed case + 8 mutants；approval/rule/target的exact decision/reason/winner/target fingerprint；不含profile/Host/ceiling/island/receipt |
| FX-ITEM-12-002 | `packages/sdk/test/fixtures/item-12/target-specificity.v1.json` | ACT-001；24个closed case + 8 mutants；path/argv/origin/tool matcher、literal/wildcard/source/ref total ordering与safe error |
| FX-ITEM-12-003 | candidate `packages/sdk/test/fixtures/item-12/lease-lifecycle.v1.json` | ACT-005 readiness plan；16 cases/8 mutants IDs已封闭，但外部authority/wire fields未冻结，不得创建fixture或声称exact oracle |
| FX-ITEM-12-004 | `packages/sdk/test/fixtures/item-12/hard-deny.v1.json` | ACT-006-A；hand-authored closed-union catalog/semantic guarantee/digest/query oracle，不含fixed case count或raw command/path/URL/IP；至少覆盖normal/wrong-domain null、descriptor/Proxy precedence、process false-positive、Host-class boundary、all-posture不可减少与代表mutants |
| FX-ITEM-12-005 | `packages/sdk/test/fixtures/item-12/permission-profile.v1.json` | ACT-003；10个closed case + 6 mutants；三组posture mapping、exact rule-set ref sort/dedupe与safe error |
| FX-ITEM-12-006 | `packages/sdk/test/fixtures/item-12/permission-rule-set-admin.v1.json` | ACT-004；14个closed case + 8 mutants；aggregate create/replace/remove/get/list、replay/concurrency/restart、ref alignment与safe error |
| FX-ITEM-12-007 | `packages/sdk/test/fixtures/item-12/policy-receipt.v1.json` | ACT-008；18个closed case + 8 mutants；issue/inspect/revoke、TTL/restart/owner/capability/target binding、capacity、descriptor security与ACL truth；已随WO-008 accepted source执行 |
| FX-ITEM-12-008 | `packages/sdk/test/fixtures/item-12/permission-snapshot-relation.v1.json` | ACT-009-A；hand-authored protocol/race oracle，exact root keys=`schemaVersion,fixtureId,relationVersion,cases,mutants`；case/mutant ID按code-unit严格升序且唯一，不维护fixed count；覆盖four DTO own-key、sort/duplicate、replay/CAS/crash、publish-delete race、legacy与ACL/security |

FX-001/002/003/004/005均hand-authored；无真实敏感path/credentials。每份fixture由上表唯一Action写owner维护，不允许ACT-007用目录glob改写前置fixture；hard-deny corpus更新需security review与release note。

ACT-006-A修订后，FX-004不再由seed生成：corpus literal与expected digest必须hand-authored，test以独立serializer/Node crypto核对且不从candidate生成expected。Fixture不维护`caseCount/mutantCount`；新增class时增加真实representative，而非为了固定数字补case。ACT-006-B不得修改FX-004来反配Host candidate；它未来另以owner真实facts做integration oracle。

ACT-004-A不分配新fixture，也不得改`FX-ITEM-12-006`的14 cases/8 mutants。新focused test以hand-coded fixed-key serializer和Node `crypto`作为独立oracle，验证domain bytes/content digest及Admin refactor byte identity；candidate不得生成expected或把Admin fingerprint冒充content digest。

ACT-009 aggregate/current部分当前仍不分配fixture ID/path，也不冻结case数量。FX-008只属于009-A relation transaction，不得放入issue composition、context attach/replace、revalidate/handoff或GC expected。Fixture literal/expected digest必须独立hand-authored，candidate不得按caseId分派或从production helper生成expected。

## 6. Exact validation

`cwd=/Users/yijunwang/code/prologue`，expected exit `[0]`。

| ID | argv | Timeout | Proves | Evidence |
|---|---|---:|---|---|
| VAL-ITEM-12-001 | `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/policy-domain.test.ts` | 180s | ACT-001 focused：domain schemas、matcher、total ordering、stable safe error；24/24 cases + 8/8 mutants | Git/CI test result |
| VAL-ITEM-12-005 | `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/policy-evaluator.test.ts` | 180s | ACT-002 focused：14/14 policy matrix、8/8 mutants、fixed precedence/never/winner/safe error | Git/CI test result |
| VAL-ITEM-12-009 | `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/permission-profile.test.ts` | 180s | ACT-003 focused：10/10 profile cases、6/6 mutants、mapping/ref canonicalization/safe error | Git/CI test result |
| VAL-ITEM-12-013 | `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/permission-rule-set-admin.test.ts` | 240s | ACT-004 focused：14/14 aggregate cases、8/8 mutants、CAS/replay/restart/ref immutability | Git/CI test result |
| VAL-ITEM-12-023～029 | WO-ITEM-12-008 §7 exact七门：focused、strict TS、Rust authority、plugin ACL、workspace all-targets、accepted regressions、union20 diff | 30～420s | ACT-008 Host-verifiable PolicyReceipt；已通过并accepted | Git/CI test result |
| VAL-ITEM-12-030 | `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/hard-deny.test.ts` | 180s | ACT-006-A closed union/pair coherence、semantic classes、current/version/digest/query precedence、安全边界与independent fixture oracle；已通过`10/10` | Git/CI test result |
| VAL-ITEM-12-031 | WO-ITEM-12-006 §7.1 exact strict TypeScript argv | 120s | hard-deny exact internal surface、closed authoritative output/open canonical query、readonly/detached output；已通过 | Git/CI test result |
| VAL-ITEM-12-032 | WO-ITEM-12-006 §7.1 accepted SHA/domain/evaluator regression argv | 240s | 未复制SHA或建立第二evaluator；accepted owner未漂移；已通过`82/82` | Git/CI test result |
| VAL-ITEM-12-033 | `git diff --check -- packages/sdk/src/policy/core/domain/hard-deny.ts packages/sdk/test/fixtures/item-12/hard-deny.v1.json packages/sdk/test/item-12/p0/hard-deny.test.ts` | 30s | ACT-006-A exact三文件diff健康；已通过 | Git/CI test result |
| VAL-ITEM-12-034～038 | WO-ITEM-12-004-A §7 exact focused/admin regression/strict/source-boundary/scoped-diff五门 | 30～240s | canonical definition bytes/content digest唯一owner、independent oracle、Admin byte identity与exact三文件边界 | Git/CI test result |
| VAL-ITEM-12-039～049 | WO-ITEM-12-009-A §7 exact十一门（与accepted WO-ITEM-02-008-C §7同argv） | 30～600s | exact4/27·9/ACL、typed relation Port/Admin injection、SQLite all-or-none/replay/legacy/race/security、workspace/fmt、union31与public zero-diff | Git/CI test result |
| VAL-ITEM-12-002 | blocked；由WO-005 §7.2的`VAL-ITEM-12-017～022`在owner corrections accepted后替代 | — | 当前crate/workspace/Host transport不存在，不能运行或声称Host enforcement | — |
| VAL-ITEM-12-003 | `pnpm --filter @prologue/sdk test:contract -- policy-sandbox` | 180s | evaluator/Tauri/Mock parity | Git/CI test result |
| VAL-ITEM-12-004 | `pnpm --filter @prologue/sdk api-report` | 120s | public permissions API v1 | Git/CI test result |

ACT-009 aggregate/current当前唯一可运行门仍是文档结构与scoped diff；它不证明产品行为。ACT-009-A的VAL-039～049已通过并只证明relation transaction，不变成aggregate/context-current/ITEM-10 integration验收。

## 7. Failure / rollback / handoff

- Pure domain/evaluator/profile Action失败不发布snapshot；各Action只回退自己的code+fixture+focused test patch。
- Host `apply/assert`失败或timeout不产生可用lease/receipt；partial OS setup必须adapter内部best-effort revoke并返回失败，不能报告降级success。
- PolicyReceipt issue在Host commit前失败为零ref；response loss只允许same-key显式replay；Host restart清空authority，旧ref不得从AtomicStore恢复或猜成active。
- Hard-deny v1 source无runtime rollback/current mutation；package downgrade遇到future snapshot sourceVersion必须version-unavailable。Catalog hit/null均不证明Host fact或授权，ACT-006-B未accepted时execution integration仍blocked。
- ACT-009-A publication在COMMIT前失败或abort必须row/marker/edges/heads/receipts全0；COMMIT后response loss只same fingerprint replay并交叉验证durable truth。除exact legacy same-command completion外，任一half-state都`STORAGE_CORRUPT`，不扫描、adopt或补偿remove。
- Permission snapshot issue在content-addressed CAS前source drift则不发布candidate；same facts/replay得到同ref，changed facts得到新ref。发布后的多个durable row可跨restart `get`，但只有context owner CAS attach的唯一ref可在同时通过current binding、source/parent/Host/hard-deny revalidate后产生handoff；未attach或replace loser仍是historical content，不恢复grant/lease/receipt。
- Lease/PolicyReceipt不是可重放physical authority；crash/restart必须re-apply/re-assert。已发生external effect不由Policy rollback。
- 需要soft sandbox fallback、shell string、allow覆盖deny、source-specific第二evaluator、lease无expiry/revoke或public owner字段时立即`contract_review`。
- Handoff：Action scoped diff、direct validation结果、closed fixture case/mutant覆盖、Host negative/call-count/capability-truth测试结果和必要API Report；明确区分P0 proven boundary与P1 full isolation。不要生成独立artifact/evidence manifest、checksum、签名链或模型/Runtime绑定记录。

## 8. 退出门

Rule comparator total；hard deny不可覆盖；never把ask变deny而非allow；Effect class唯一；hard-deny source compile-time不可减少且sourceRef固定null，但catalog metadata不能冒充command/path/network truth。Permission snapshot content只经typed relation publish/get；row+marker+edges+heads+receipts all-or-none，generic Atomic无publication authority。Immutable snapshot rows可并存，content/active-reference publication不声明current；每个可执行context由其owner CAS绑定且只绑定一个current permission snapshot，任一适用source或current relation变化都令旧ref不能产生新handoff；ITEM-10不接受未attach、未复验或caller hash。Lease绑定owner/runtime/mode/capability digest且每dispatch assert；Host不能证明所声称 boundary 时 fail closed；P0 receipt不得冒充完整 OS isolation，Mock不关闭真实 Host conformance gate。

## ACT-ITEM-12-013 — M3 Policy evaluate-only source

| Action | 输出 | 前置 / 后继 |
|---|---|---|
| `ACT-ITEM-12-013` | `CTR-ITEM-12-035` M3 Policy decision source | 24-015 + 10-009 accepted → `ready/done/accepted`（Contract `ACCEPT 0/0/3`，implementation `ACCEPT 0/0/2`）→ 10-010 / 13-012 / 01-027 |

ITEM-12保留 M3 Policy 决策 handle 的唯一owner。本页只包装 `evaluatePolicy`；不 mint PolicyReceipt、不 apply Host lease。共享Host注册仍归ITEM-01-027。12-005 整页仍 blocked。

## ACT-ITEM-12-014 — M2 PolicyReceipt leftover-pin

| Action | 输出 | 前置 / 后继 |
|---|---|---|
| `ACT-ITEM-12-014` | `CTR-ITEM-12-036` composition `createPolicyReceiptService` + in-memory Port | 12-002 / 12-007-C / 03-051 accepted → `ready/done/accepted`；persist `item-12-014-observe-2`=`NETWORK_DENIED`；不解冻 12-005 / 03-012 |

051 persist 后 authority 因 evaluator 未接线永远 unavailable。本 Action 把 `createPolicyReceiptService` 接到 M2 composition，空 rules 诚实 default deny。不发网。12-005 整页仍 blocked。

## ACT-ITEM-12-015 — M2 sandbox honest-none leftover-pin

| Action | 输出 | 前置 / 后继 |
|---|---|---|
| `ACT-ITEM-12-015` | `CTR-ITEM-12-037` composition honest-none sandbox + network allow | 12-014 / 007-C / 005-D / 03-051 accepted → `ready/done/accepted`；persist `item-12-015-observe-1`=`NETWORK_DENIED`；不解冻 12-005 / 007-B / 03-012 |

014 后 empty rules 在 policy 先 deny，sandbox 未跑。加 allow 后诚实 none 被标 unavailable。本 Action 把 none 快照收成 deny。不发网。12-005 整页仍 blocked。

## ACT-ITEM-12-016 — M2 sandbox logical-lease leftover-pin

| Action | 输出 | 前置 / 后继 |
|---|---|---|
| `ACT-ITEM-12-016` | `CTR-ITEM-12-038` composition in-memory 005-D lease apply/assert | 12-015 / 005-A / 005-D / 03-051 accepted → `ready/done/accepted`；persist `item-12-016-observe-1`=`NETWORK_ENFORCEMENT_UNAVAILABLE`；不解冻 12-005 / 007-B / 03-012 |

015 把诚实 none 当成不得 apply。本 Action 签发逻辑 lease，OS isolation 仍 none。不发网。12-005 / 007-B 整页仍 blocked。

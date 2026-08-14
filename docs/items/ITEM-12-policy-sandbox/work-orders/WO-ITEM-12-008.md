# WO-ITEM-12-008 — Host-verifiable PolicyReceipt Authority

> 本页已交付并验收PolicyReceipt schema、issuer与Host process-private authority。它不签发approval grant/dispatch fence，不实现sandbox或任何external touch。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-12` / `ACT-ITEM-12-008` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | `accepted`；TS focused 10/10、Rust authority 7/7、plugin 6/6、accepted predecessor 124/124、strict TypeScript、workspace all-targets与union20 diff均通过；fresh final review Blocker/P1/必要P2=`0/0/0` |
| 执行前置 | WO-ITEM-13-001/002均`done/accepted`；root guard exact3与20/7回归已通过，shared Host writer已退出，本WO union20串行owner已解锁 |
| 优先级 / Milestone | `P0` / `M3` |
| Contract / fixture | `CTR-ITEM-12-003` / `policy-receipt-v1` / `FX-ITEM-12-007` |
| 前置 | WO-ITEM-12-001～004、WO-ITEM-02-008-B、WO-ITEM-13-001/002均`done/accepted` |
| 迁移分类 | `全新实现`；Adeptify只有JS permission checker/direct execute与approval receipt，无Runtime-bound Host authority；不复制vendor代码 |

## 1. 功能与目标

Policy evaluator目前只返回JS内的logical decision。Future ITEM-10/12/13即使拿到形状合法的`ExactRef<"policy-receipt">`，Host也无法证明它由当前owner/runtime/Host签发、仍active且绑定同一capability/target/rules。结果是native executor可能在authority不可证明时touch。

本WO交付最小闭环：internal service唯一调用accepted `evaluatePolicy`，为本次canonical facts计算rules fingerprint，再让Host签发opaque receipt；Rust在process-private单一owner中保存attested owner/runtime/host-epoch binding，并提供issue/inspect/revoke与future same-command可调用的private active-assert seam。JS拿到的snapshot只用于编排/显示，不是执行通行证。

明确非目标：ITEM-10 Pending/approval grant/Effect/dispatch fence/reconcile，WO-005 sandbox lease，ITEM-13 root/file/process/network executor，hard-deny corpus，profile current/rule-set dereference，public `runtime.permissions`、Mock、API Report、audit persistence、跨Host restart恢复、Elsewhere/FlyLeaf迁移。

## 2. 必要背景与系统边界

WO-001～004只提供pure policy domain/evaluator/profile/Admin，没有产生Host-verifiable receipt。ITEM-02 WO-008-B随后接受shared topology委托；本WO现已交付typed receipt capability、lookup与process-private authority source。

本WO的系统边界止于PolicyReceipt issue/inspect/revoke与private active-assert seam。ITEM-10拥有approval/fence，WO-005拥有sandbox，ITEM-13拥有native executor；本WO不import或实现这些owner的source。

## 3. 架构位置与调用链

```text
unknown IssuePolicyReceiptInput
→ ITEM-12 closed decoder
→ accepted evaluatePolicy exactly once
→ canonical capability/target + rulesFingerprint
→ PolicyReceiptPort.issue
→ ITEM-02 typed bridge + explicit `policy-receipt` ACL
→ ITEM-12 Rust Host-private table binds attested owner/runtime/host epoch
→ frozen PolicyReceiptSnapshotV1

future ITEM-10 consumes ref and creates grant/fence
→ future native executor, in one command:
   assert_active_policy_receipt + assert current fence/lease/physical fact + touch
```

ITEM-12不import ITEM-10 source，receipt不含`effectRef/grantRef/dispatchFenceRef/sandboxLeaseRef`，因此依赖只为`12-008 → 10 → 12-005/13 executor`，没有10→12→10环。PolicyReceipt只证明pinned logical decision；`allow`也不能单独执行，`ask`必须由ITEM-10产生Pending，`deny`保持deny。

## 4. 技术逻辑

Service固定执行descriptor-safe closed decode → accepted evaluator exactly once → canonical rules fingerprint → typed Port。Host从attested session派生owner/runtime/epoch，独立重算issue fingerprint，在单一mutex内完成expiry、idempotency、mint、inspect、revoke和future active assert。JS snapshot与digest只作安全投影，不能成为authority。

实现必须同时闭合TS service/Port/adapter、ITEM-02 bridge/manifest/ACL、Rust process-private state和literal fixture，不能先写shape-only JS对象或把AtomicStore当过渡authority。

## 5. Contract

### CTR-ITEM-12-003

**Surface：** internal `createPolicyReceiptService`、`PolicyReceiptPort.issue/inspect/revoke`、closed `PolicyReceiptSnapshotV1`与Rust private `assert_active`；无public facade或package export。

**输入 / 输出：** issue只接受closed approval policy/capability/target/rules/TTL/idempotency key并由service求值；inspect/revoke只接受closed exact ref/key。输出是Host-minted、detached、deep-frozen snapshot或closed error。

**稳定错误：** closed集合为`POLICY_RECEIPT_INPUT_INVALID`、`POLICY_RECEIPT_NOT_FOUND`、`POLICY_RECEIPT_EXPIRED`、`POLICY_RECEIPT_REVOKED`、`POLICY_RECEIPT_AUTHORITY_INVALID`、`POLICY_RECEIPT_IDEMPOTENCY_CONFLICT`、`POLICY_RECEIPT_UNAVAILABLE`、`POLICY_RECEIPT_PROTOCOL_INVALID`，retry/recovery按本节表固定。

**Mock / 消费方：** 本WO不交付Mock；JS consumer是future ITEM-10，Host-private consumer是future sandbox/native executor same-command检查。Snapshot/ref/digest均不能替代Host lookup。

**版本：** schemaVersion=`1`、receiptVersion=`policy-receipt-v1`、evaluatorVersion=`policy-v1`；identity binding、canonical fingerprint、TTL/revoke/restart、wire/error或authority语义变化均需security Contract review。

```ts
interface IssuePolicyReceiptInputV1 {
  readonly schemaVersion: 1;
  readonly approvalPolicy: ApprovalPolicy;
  readonly capability: CapabilityDescriptor;
  readonly target: PolicyTarget;
  readonly rules: readonly PermissionRuleSnapshot[];
  readonly ttlMs: number;
  readonly idempotencyKey: string;
}

type PolicyReceiptStatus = "active" | "expired" | "revoked";

interface PolicyReceiptSnapshotV1 {
  readonly schemaVersion: 1;
  readonly receiptVersion: "policy-receipt-v1";
  readonly ref: ExactRef<"policy-receipt">;
  readonly evaluatorVersion: "policy-v1";
  readonly decision: PolicyDecisionKind;
  readonly reasonCode: PolicyDecisionReasonCode;
  readonly hard: boolean;
  readonly capability: CapabilityDescriptor;
  readonly targetFingerprint: `sha256:${string}`;
  readonly rulesFingerprint: `sha256:${string}`;
  readonly issuedAtMonotonicMs: number;
  readonly expiresAtMonotonicMs: number;
  readonly status: PolicyReceiptStatus;
  readonly receiptDigest: `sha256:${string}`;
}

interface PolicyReceiptPort {
  issue(input: unknown): Promise<PolicyReceiptSnapshotV1>;
  inspect(ref: unknown): Promise<PolicyReceiptSnapshotV1>;
  revoke(input: unknown): Promise<PolicyReceiptSnapshotV1>;
}
```

`createPolicyReceiptService({receiptPort})`是application factory；caller不能提供decision、fingerprint、owner、runtime、host epoch或Clock。Service issue exact keys如上；`ttlMs`是safe integer `1..300000`，key为1..256-byte accepted safe ASCII。Inspect service input exact keys=`schemaVersion,ref`；revoke exact keys=`schemaVersion,ref,idempotencyKey`。

Typed Port/wire issue envelope exact key order=`schemaVersion,receiptVersion,evaluatorVersion,decision,reasonCode,hard,capability,targetFingerprint,rulesFingerprint,ttlMs,idempotencyKey`；values中三个version固定为`1,"policy-receipt-v1","policy-v1"`。Inspect wire exact keys=`schemaVersion,ref`，revoke wire exact keys=`schemaVersion,ref,idempotencyKey`。Rust serde/TS bridge wire字段使用同一camelCase，snapshot success exact keys按`PolicyReceiptSnapshotV1`声明顺序；wire error exact keys只为`code,retry,recovery`，adapter按实际method添加`operation=issue|inspect|revoke`，不信任caller/Host提供operation。任一missing/extra/symbol/accessor/coercion或版本错在对应boundary拒绝。

Service先用descriptor-safe exact decoder复制输入，再调用accepted `evaluatePolicy` exactly once；failure时Port调用0。`fingerprintPolicyReceiptRules`逐项运行accepted permission-rule canonicalizer，按exact ref kind/id code-unit+revision numeric排序，same exact ref+fingerprint collapse，same ref不同fingerprint拒绝。Fingerprint preimage固定为UTF-8 `prologue-policy-receipt-rules-v1\0` + compact fixed-key JSON `{"schemaVersion":1,"rules":[{"ref":<accepted exact-ref fixed keys>,"fingerprint":<digest>},...]}`。它不是新的`permission-snapshot` resource，也不读取latest。

Port issue只接收service产生的closed facts：schema/versions、decision/reason/hard、canonical capability、target/rules fingerprints、TTL与key。Host ledger scope exact=`(ownerDigest,runtimeInstance,hostInstanceEpoch,idempotencyKey)`；issue fingerprint exact为UTF-8 `prologue-policy-receipt-issue-v1\0` + compact no-whitespace fixed-key JSON，key order exact `schemaVersion,receiptVersion,evaluatorVersion,decision,reasonCode,hard,capability,targetFingerprint,rulesFingerprint,ttlMs`。`capability`使用accepted canonical `CapabilityDescriptor` fixed-key JSON；idempotency key由ledger scope承载，不进入fingerprint。Rust只从decoded wire facts独立重算该fingerprint，不能接受caller digest。

Immutable receipt digest exact为UTF-8 `prologue-policy-receipt-v1\0` + compact no-whitespace fixed-key JSON，key order exact `schemaVersion,receiptVersion,ref,evaluatorVersion,decision,reasonCode,hard,capability,targetFingerprint,rulesFingerprint,issuedAtMonotonicMs,expiresAtMonotonicMs,issuedStatus,ownerDigest,runtimeInstance,hostInstanceEpoch`；`issuedStatus`固定`"active"`，ref/capability使用accepted canonical fixed-key JSON。Preimage明确排除`receiptDigest`自身、idempotency key/issue fingerprint及live `status`。Expiry/revoke只改变Host row的live status，receipt digest保持不变；inspect/issue replay返回同ref与immutable issuance facts，但status必须反映该锁内current active/expired/revoked state。JS不能重构含private binding的preimage，digest也不能替代Host lookup。

### Host authority

唯一authority owner是`HostState`内`PolicyReceiptState`。每行私有绑定owner digest、runtime instance、host instance/epoch、public facts、issue idempotency fingerprint与status。Ref由Host CSPRNG mint，kind=`policy-receipt`、revision=`1`。AtomicStore、ITEM-06 Admin、JS cache/closure、MAC key或Mock均不是authority。

Host表每个attested authority最多`16384`行；达到上限返回`POLICY_RECEIPT_UNAVAILABLE`且零mutation，不evict active/terminal row，不破坏same-key replay。Host restart清空表和replay；旧ref稳定`POLICY_RECEIPT_NOT_FOUND`，必须重新evaluate/issue。Monotonic `now >= expiresAt`时同一锁内把active推进expired；expired/revoked不复活，inspect在该Host epoch持续返回terminal snapshot。

Rust private `assert_active(authority, ref, expectedCapability, expectedTargetFingerprint)`与issue/inspect/revoke使用同一mutex。它先验证attested authority/epoch和row status，再比较canonical capability/target；任一missing/expired/revoked/mismatch都返回closed error，future executor count=0。它不读Effect/fence/lease，不touch，也不通过IPC返回可重放authority。

### 5.1 控制、并发、失败与安全

Fixed order：closed JS validation → evaluate once → rules fingerprint → ready/capability gate → typed IPC → Host attested authority → Host monotonic expiry promotion → idempotency/CAS lookup → mint/inspect/revoke → closed decode/freeze。Normal closed domain error不改变adapter lifecycle。Malformed typed envelope current call映射existing `HOST_RESPONSE_INVALID`；well-formed `POLICY_RECEIPT_PROTOCOL_INVALID`保留domain code；两者均永久quarantine整个Tauri adapter，之后所有Port调用=`HOST_RESPONSE_INVALID`且IPC=0。不得创建PolicyReceipt-local lifecycle、generic invoke或fallback。

Same authority+same issue key+same full facts replay同ref/immutable issuance facts和current live status且不读第二次CSPRNG；changed facts=`POLICY_RECEIPT_IDEMPOTENCY_CONFLICT`。Revoke same key/ref replay原terminal snapshot；same key换ref conflict。Inspect与revoke/expiry由同一mutex线性化；revoke winner后active assert永远0 success。Issue response loss只能caller显式inspect既知ref，或在没有ref时以same service input/key重新调用；后者会再次执行pure evaluator但Host只replay同ref、不再次mint。Runtime不得在transport reject后自动二次evaluate、invoke或mint。

Closed errors：

| code | retry | recovery |
|---|---|---|
| `POLICY_RECEIPT_INPUT_INVALID` | `never` | `fix_input` |
| `POLICY_RECEIPT_NOT_FOUND` | `never` | `re_evaluate` |
| `POLICY_RECEIPT_EXPIRED` | `same_input` | `re_evaluate` |
| `POLICY_RECEIPT_REVOKED` | `never` | `re_evaluate` |
| `POLICY_RECEIPT_AUTHORITY_INVALID` | `never` | `reopen_runtime` |
| `POLICY_RECEIPT_IDEMPOTENCY_CONFLICT` | `never` | `fix_input` |
| `POLICY_RECEIPT_UNAVAILABLE` | `after_restart` | `reopen_runtime` |
| `POLICY_RECEIPT_PROTOCOL_INVALID` | `after_restart` | `reopen_runtime` |

Error只含`code/retry/recovery/operation`，operation=`issue|inspect|revoke|assert`；无raw capability/target/rules/path/argv/origin/owner/runtime/cause。Outer/nested Proxy、accessor、symbol/inherited/extra/missing/sparse/oversize在evaluate/IPC前拒绝。Outputs copied、detached、deep-frozen；caller mutation不改变Host row。

## 6. 行为与边界

### 6.1 Exact write allowlist

只允许WO-ITEM-02-008-B §4 exact union20。Shared12长期owner仍ITEM-02，semantic8归ITEM-12；本WO一次串行写完并验收。`permissions/default.toml`、`authorized-root.toml`、Cargo/workspace/lock、public/barrels/API Report、accepted WO-001～004 source、ITEM-10/13 product、`crates/prologue-sandbox/**`与其他Item docs/source全部deny。

WO-ITEM-13-001/002均已`done/accepted`；WO-002以20/7 topology完成`lib.rs` root-guard registration、workspace与`plugin_contract`回归，writer已退出。主Session随后先把本页执行状态改为ready，并在union20实现、全部门与fresh review通过后更新为`done/accepted`；Contract与allowlist未因状态推进重写。

## 7. 验收

### 7.1 Fixture

`FX-ITEM-12-007`是hand-authored closed JSON，root exact keys=`schemaVersion,fixtureId,receiptVersion,caseCount,mutantCount,cases,mutants`，literal为`1,"FX-ITEM-12-007","policy-receipt-v1",18,8`。18 rows顺序固定：

`ISSUE-ALLOW`、`ISSUE-ASK`、`ISSUE-DENY`、`ISSUE-REPLAY`、`ISSUE-CONFLICT`、`INSPECT-ACTIVE`、`REVOKE-ACTIVE`、`REVOKE-REPLAY`、`EXPIRE-TTL-ONE`、`TTL-MAX`、`TTL-ZERO-INVALID`、`TTL-OVER-INVALID`、`RESTART-NOT-FOUND`、`OWNER-MISMATCH`、`CAPABILITY-MISMATCH`、`TARGET-MISMATCH`、`HOSTILE-DESCRIPTOR-ZERO-IPC`、`CAPACITY-FAIL-CLOSED`。

8 behavioral mutants：`M01-trust-caller-decision`、`M02-shape-only-ref`、`M03-ignore-runtime-binding`、`M04-ignore-expiry`、`M05-ignore-revoke`、`M06-ignore-capability-target`、`M07-retain-across-restart`、`M08-default-acl-allows-receipt`。Runner必须实际调用candidate、独立model/expected fields，禁止caseId分派、expected反向配置fake或candidate自证。

Direct gates，`cwd=/Users/yijunwang/code/prologue`、`CI=1 NO_COLOR=1`、expected exit 0：

1. `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/policy-receipt.test.ts`
2. `node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false --resolveJsonModule --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest/globals packages/sdk/src/policy/domain/policy-receipt.ts packages/sdk/src/policy/application/policy-receipt-service.ts packages/sdk/src/policy/ports/policy-receipt-port.ts packages/sdk/src/host/tauri/policy-receipt.ts packages/sdk/test/item-12/p0/policy-receipt.test.ts`
3. `cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test item_12_policy_receipt -- --test-threads=1`
4. `cargo test --locked --manifest-path crates/Cargo.toml -p tauri-plugin-prologue-host --test plugin_contract -- --test-threads=1`
5. `cargo test --locked --manifest-path crates/Cargo.toml --workspace --all-targets -- --test-threads=1`
6. `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/policy-domain.test.ts packages/sdk/test/item-12/p0/policy-evaluator.test.ts packages/sdk/test/item-12/p0/permission-profile.test.ts packages/sdk/test/item-12/p0/permission-rule-set-admin.test.ts packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts`
7. `git diff --check -- packages/sdk/src/host/contract.ts packages/sdk/src/host/manifest.ts packages/sdk/src/host/tauri/bridge.ts packages/sdk/src/host/tauri/adapter.ts packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts crates/prologue-host-contract/src/lib.rs crates/prologue-host-contract/tests/fixtures/protocol-v1.bundle.json crates/prologue-host-contract/tests/protocol_v1.rs crates/prologue-host-tauri/build.rs crates/prologue-host-tauri/permissions/policy-receipt.toml crates/prologue-host-tauri/src/lib.rs crates/prologue-host-tauri/tests/plugin_contract.rs packages/sdk/src/policy/domain/policy-receipt.ts packages/sdk/src/policy/application/policy-receipt-service.ts packages/sdk/src/policy/ports/policy-receipt-port.ts packages/sdk/src/host/tauri/policy-receipt.ts packages/sdk/test/fixtures/item-12/policy-receipt.v1.json packages/sdk/test/item-12/p0/policy-receipt.test.ts crates/prologue-host-tauri/src/policy_receipt.rs crates/prologue-host-tauri/tests/item_12_policy_receipt.rs`

### 7.2 Definition of Done

- [x] 18/18 fixture rows与8/8 mutants真实消费/kill；descriptor/security/capacity字段无闲置。
- [x] Rust plugin证明23 commands/8 capabilities、default16、root4、receipt3 pairwise disjoint；absent opt-in在handler/state前deny。
- [x] Host-private binding、TTL、revoke、restart、same-key replay/conflict与capacity fail-closed通过；shape-only ref/Store row不能authority lookup。
- [x] `ask/allow/deny`均可形成pinned receipt，但任何receipt单独executor=0；ITEM-10/fence/sandbox/touch仍未实现。
- [x] 七条direct gates全绿，fresh scoped review Blocker/P1=0；WO/README/roadmap已同步为`done/accepted`。

## 8. 失败与恢复

### 8.1 Adeptify disposition

窄域调研基线`/Users/yijunwang/code/adeptify` commit `02401953a1a0bcf0962a35b8ad7382fb6529e621`：`client-core/ts/tool/permission.ts`只可借鉴deny优先/fail-closed；`ts/tool/executor/pipeline.ts`是evaluate后直接execute，缺durable Host复验；`ts/ai/task-command/intervention-approval.ts`的一次性approval receipt归ITEM-10语义；`nexus_local_script_sandbox.rs`与本authority无关。故本WO=`全新实现`、无vendor copy/VENDOR登记。

失败恢复只回退union20 patch；Host table仅process memory，failed issue零ref，restart清空全部authority。不得用AtomicStore补恢复、扩default ACL、软fallback、自动重放evaluate/issue或把receipt升级为approval/fence/sandbox/touch authority。

## 9. 开工顺序

1. 已完成：WO-ITEM-13-001/002均`done/accepted`，root guard 20/7回归通过且shared Host writer退出。
2. 已完成：单一writer按exact union20完成垂直切片，并通过focused TS/Rust与七条direct gates。
3. 已完成：fresh scoped reviewer只消费本WO、union20 diff和测试结果；最终Blocker/P1/必要P2=`0/0/0`。
4. 已完成：主Session串行验收并同步WO、ITEM README与roadmap；未生成artifact/evidence/checksum、模型绑定或第二事实源。

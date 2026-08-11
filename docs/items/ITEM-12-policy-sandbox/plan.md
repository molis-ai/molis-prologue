# ITEM-12 Policy 与 Sandbox Plan

## 1. Outcome 与边界

建立唯一Policy evaluator，将Host physical capability、sandbox、approval、rules、capability island、StartInput ceiling和hard deny求交，并要求Host对每次path/process/network执行做assert。Effect class只使用X-01 canonical vocabulary；Security posture只展开为两轴+rules，不是第三求值器。

覆盖 `A-16/A-17`、`P-01～P-08`、`H-07/H-08`、`T-20`、`AC-7/8`、`SEC-02/03/04/08/10/11/15`。本Item不拥有Host file/process实现、HITL ledger、Tool broker或UI。

Nexus capability disposition：为 `NXC-005/NXC-006/NXC-008` 提供通用 Policy/Sandbox enforcement；不迁移 Nexus permission UI、Shell composition、产品规则 DTO 或产品 owner。

## 2. Frozen prerequisites / decisions

| 前置 | Version/state | 使用 |
|---|---|---|
| CTR-ITEM-02-001/002/005 | 1 | Runtime owner/Host handshake/error shape |
| CTR-ITEM-06-001～006 | 1 | Permission rule CRUD/CAS/exact snapshot |
| X-01/X-06 | resolved_design | canonical Effect class；lower-kebab refs；public无owner |
| D-02/D-08/D-09 | SSOT decision source | 已确认 macOS 首发、executable+argv；P0 只声称 Host 可证明的 root/network/process/workspace boundary + truth，完整 OS/process isolation 为 P1；尚未冻结的 Windows/Linux adapter 细节不得自行选择 |

Decision改变时本Contract先`contract_review`，执行者不能自行选OS/shell/soft sandbox fallback。

## 3. 原子 Actions

| Action | 精确输入 | 唯一输出 / 完成条件 | 前置 CTR | BEH |
|---|---|---|---|---|
| ACT-ITEM-12-001 | frozen rule/capability/target/source/effect-class schemas | pure domain + total matcher/specificity comparator | CTR-ITEM-02-002；CTR-ITEM-06-001 | BEH-ITEM-12-002、BEH-ITEM-12-004、BEH-ITEM-12-007、BEH-ITEM-12-010 |
| ACT-ITEM-12-002 | domain + FX policy matrix | fixed precedence evaluator；decision/explanation deterministic | CTR-ITEM-06-005 | BEH-ITEM-12-001、BEH-ITEM-12-002、BEH-ITEM-12-004、BEH-ITEM-12-008、BEH-ITEM-12-010 |
| ACT-ITEM-12-003 | named posture inputs | profile resolver展开sandbox/approval/rule refs且不二次求值 | CTR-ITEM-12-001；CTR-ITEM-12-002 | BEH-ITEM-12-004、BEH-ITEM-12-008 |
| ACT-ITEM-12-004 | Admin snapshots + Runtime identity | public rules/evaluate/explain facade；owner Runtime-derived | CTR-ITEM-06-001～CTR-ITEM-06-006 | BEH-ITEM-12-004、BEH-ITEM-12-006、BEH-ITEM-12-007 |
| ACT-ITEM-12-005 | Host capability manifest、mode、lease/assert bindings | `HostSandboxPort` TS/Rust protocol + adapter；fail-closed lease lifecycle；P0 proven-boundary truth 不冒充 P1 isolation | CTR-ITEM-02-001 | BEH-ITEM-12-001、BEH-ITEM-12-003、BEH-ITEM-12-005、BEH-ITEM-12-009、BEH-ITEM-12-011 |
| ACT-ITEM-12-006 | hard deny path/command/network corpus | versioned security rules/oracles；Dangerous/never也deny | CTR-ITEM-12-001；CTR-ITEM-12-002 | BEH-ITEM-12-002、BEH-ITEM-12-007、BEH-ITEM-12-008、BEH-ITEM-12-009 |
| ACT-ITEM-12-007 | FX-ITEM-12-001～FX-ITEM-12-004、production evaluator | P0 写 `packages/sdk/src/testing/mock-policy.ts`、`mock-sandbox-host.ts`、`packages/sdk/test/item-12/p0/policy-contract.test.ts`、`mock-parity.test.ts`、`crates/prologue-sandbox/tests/policy_conformance.rs`、`boundary_truth.rs`；P1 写 `packages/sdk/test/item-12/p1/split-policy.test.ts`、`os-isolation-unavailable.test.ts`；禁止目录 glob | CTR-ITEM-12-001～CTR-ITEM-12-010 | BEH-ITEM-12-001～BEH-ITEM-12-011 |

## 4. 唯一 future file owner

| Action | write allowlist |
|---|---|
| 001 | `packages/sdk/src/policy/domain/policy.ts`、`rule.ts`、`decision.ts`、`target.ts`、`effect-class.ts` |
| 002 | `packages/sdk/src/policy/application/policy-evaluator.ts` |
| 003 | `packages/sdk/src/policy/domain/profile.ts`、`packages/sdk/src/policy/application/profile-resolver.ts` |
| 004 | `packages/sdk/src/public/permissions.ts`、`packages/sdk/src/policy/application/permission-facade.ts` |
| 005 | `packages/sdk/src/policy/ports/host-sandbox-port.ts`、`packages/sdk/src/host/tauri/policy.ts`、`crates/prologue-sandbox/src/lib.rs`、`lease.rs` |
| 006 | `packages/sdk/src/policy/domain/hard-deny.ts`、`crates/prologue-network/src/policy/mod.rs`、`packages/sdk/test/fixtures/item-12/hard-deny.v1.json` |
| 007 | `packages/sdk/src/testing/mock-policy.ts`、`mock-sandbox-host.ts`、`packages/sdk/test/item-12/**`、`crates/prologue-sandbox/tests/**` |

Deny：ITEM-10 ledger/grants、ITEM-13 file/process/root、ITEM-14 tool adapters、ITEM-15 Hook、Provider transport、shared composition/barrels、共享文档、未登记vendor。Rust shared crate files未列入allowlist不得修改。

## 5. Fixtures

| ID | Path | 验收测试 |
|---|---|---|
| FX-ITEM-12-001 | `packages/sdk/test/fixtures/item-12/policy-matrix.v1.json` | effect/sandbox/approval/rule/island组合的exact decision/winner/fingerprint |
| FX-ITEM-12-002 | `packages/sdk/test/fixtures/item-12/target-specificity.v1.json` | path/argv/origin matcher、literal/wildcard/source tie ordering |
| FX-ITEM-12-003 | `packages/sdk/test/fixtures/item-12/lease-lifecycle.v1.json` | apply/assert/revoke/expiry/restart/capability-loss exact errors；executor count0 on invalid |
| FX-ITEM-12-004 | `packages/sdk/test/fixtures/item-12/hard-deny.v1.json` | generated/public synthetic commands/paths/URLs；Strict/Auto/Dangerous×all approval均hard deny |

Fixtures hand-authored/generative，无真实敏感path/credentials，schema `item-12-fixture/1`；hard-deny corpus更新需security review与release note。

## 6. Exact validation

`cwd=/Users/yijunwang/code/prologue`，expected exit `[0]`。

| ID | argv | Timeout | Proves | Evidence |
|---|---|---:|---|---|
| VAL-ITEM-12-001 | `pnpm --filter @prologue/sdk test -- item-12` | 180s | CTR-ITEM-12-001～CTR-ITEM-12-010；BEH-ITEM-12-001～BEH-ITEM-12-011 | Git/CI test result |
| VAL-ITEM-12-002 | `cargo test -p prologue-sandbox` | 300s | Host lease/enforcement/hard deny | Git/CI test result |
| VAL-ITEM-12-003 | `pnpm --filter @prologue/sdk test:contract -- policy-sandbox` | 180s | evaluator/Tauri/Mock parity | Git/CI test result |
| VAL-ITEM-12-004 | `pnpm --filter @prologue/sdk api-report` | 120s | public permissions API v1 | Git/CI test result |

## 7. Failure / rollback / handoff

- Pure evaluator/profile Action失败不发布snapshot；code+fixture+test同提交失败`revert_patch`。
- Host `apply/assert`失败或timeout不产生可用lease/receipt；partial OS setup必须adapter内部best-effort revoke并返回失败，不能报告降级success。
- Lease/PolicyReceipt不是可重放physical authority；crash/restart必须re-apply/re-assert。已发生external effect不由Policy rollback。
- 需要soft sandbox fallback、shell string、allow覆盖deny、source-specific第二evaluator、lease无expiry/revoke或public owner字段时立即`contract_review`。
- Handoff：Action diff、4 validation receipts、4 fixture digests、decision matrix coverage、Host negative/call-count/capability-truth evidence、API Report、ITEM-07/10/13/14 consumer types；明确区分 P0 proven boundary 与 P1 full isolation，D decisions/evidence状态明确且未决implementation问题为空。

## 8. 退出门

Rule comparator total；hard deny不可覆盖；never把ask变deny而非allow；Effect class唯一；lease绑定owner/runtime/mode/capability digest且每dispatch assert；Host不能证明所声称 boundary 时 fail closed；P0 receipt 不得冒充完整 OS isolation，Mock 不关闭真实 Host conformance gate。

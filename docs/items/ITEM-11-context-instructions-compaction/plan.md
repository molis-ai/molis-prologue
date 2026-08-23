# ITEM-11 Context、Instructions 与 Compaction Plan

## 1. Outcome 与边界

交付 deterministic `ContextPack`、嵌套 instructions/glob rules/ignore、P0 compaction，以及 P1 branch summary/root-cwd/model switch/portability。上下文机制只消费opaque path/resource refs，不能扩大authorized root、Policy或暴露正文。

覆盖 `A-14/A-15/A-15b/A-25/A-25b/A-26～A-28/A-30`与 R50 已确认的 `system-tooling` atom。ITEM-13 拥有 I/O enforcement，ITEM-03 拥有 model transport，ITEM-15 拥有 Hook bus，ITEM-04 拥有 Session/event journal，ITEM-14 拥有 Tool catalog/snapshot。

**staged consumer（非 hard prerequisite）**：ITEM-33 消费本 Item 的 `packFingerprint` / compaction / model-switch receipt，以产生 prompt-cache invalidation；本 Item **不**实现 cache wire、不拥有 cache usage 字段。compaction 完成后只需保证 fingerprint 变化可观测；失效策略 owner = ITEM-33。

Nexus capability disposition：`NXC-007 context-instructions-compaction = reshape`；保留 ContextPack/source exact refs/rule precedence/compaction，排除 workspace UI、产品 prompt/source wording、Shell composition 与产品 DTO。

当前 JIT 复杂度结论：必须先把 accepted reduce/classification/provenance/token-count validators 接成一个无 I/O 的 prepared builder core；source discovery、Tokenizer、rule/ignore/system-tooling producer、Session CAS、public/composition 延后到各自 foreign Contract 闭合后；删除本阶段的 Store、Clock、第二 ledger/packing reducer与 provisional public API。对应 `WO-ITEM-11-001-E` 为 `ready/ready`，父 ACT-001 仍 incomplete。

## 2. 冻结前置

| 前置 | Version | 使用 |
|---|---:|---|
| CTR-ITEM-03-002/004 | 1 | exact model capability/summarizer transport |
| CTR-ITEM-04-002/004/005 | 1 | Session CAS、ResultResource、event/outbox |
| CTR-ITEM-08-005/006 | 1 | turn/token budget与canonical transcript facts |
| CTR-ITEM-13-002/003 | 1 | opaque path/source discovery/read；无裸路径 |
| CTR-ITEM-15 hook port | 1 before optional activation | M4/P0 compaction 不以 ITEM-15 为 hard prerequisite；未装配时冻结 `hooks=unavailable` 且零 hook call，M5/P1 Pre/PostCompact slice 启用后才消费 exact Hook port |

## 3. 原子 Actions

| Action | 精确输入 | 唯一输出 / 完成条件 | 前置 CTR | BEH |
|---|---|---|---|---|
| ACT-ITEM-11-001 | ContextEntry/provenance/classification/budget schema | accepted reducer/validators + prepared builder core；final snapshot/receipt后置；required-entry overflow确定失败 | prepared core无foreign hard prerequisite；final writer再消费CTR-ITEM-04-002、CTR-ITEM-08-005 | BEH-ITEM-11-001、BEH-ITEM-11-003、BEH-ITEM-11-004、BEH-ITEM-11-007、BEH-ITEM-11-014 |
| ACT-ITEM-11-002 | nested instruction/rule source snapshots、target opaque paths | instruction/rule resolver；完整precedence与same-level conflict | CTR-ITEM-13-002；CTR-ITEM-13-003 | BEH-ITEM-11-002、BEH-ITEM-11-006、BEH-ITEM-11-008 |
| ACT-ITEM-11-003 | configured/project ignore snapshots、target opaque path | ignore matcher；source/depth/last-match算法冻结 | CTR-ITEM-13-002；CTR-ITEM-13-003 | BEH-ITEM-11-002、BEH-ITEM-11-008 |
| ACT-ITEM-11-004 | Session revision、cut cursor、budget、summarizer、optional hook port | compaction service；old-or-new atomic snapshot、required refs preserved | CTR-ITEM-03-004；CTR-ITEM-04-004；CTR-ITEM-08-005 | BEH-ITEM-11-003～BEH-ITEM-11-007 |
| ACT-ITEM-11-005 | P1 cut point/root/cwd/model refs | branch summary + switch receipts；无新root grant | CTR-ITEM-03-002；CTR-ITEM-13-001 | BEH-ITEM-11-006、BEH-ITEM-11-009 |
| ACT-ITEM-11-006 | P1 export manifest/resource list/owner remap policy | atomic redacted export/import service | CTR-ITEM-04-002；CTR-ITEM-04-004 | BEH-ITEM-11-003、BEH-ITEM-11-005、BEH-ITEM-11-007、BEH-ITEM-11-010 |
| ACT-ITEM-11-007 | FX-ITEM-11-001～FX-ITEM-11-005、production reducers/ports | P0 写 `packages/sdk/src/public/agent/context.ts`、`packages/sdk/src/testing/mock-context-source.ts`、`packages/sdk/test/item-11/p0/context-contract.test.ts`、`mock-parity.test.ts`；P1 写 `packages/sdk/test/item-11/p1/portability.test.ts`、`switch.test.ts`；禁止目录 glob | CTR-ITEM-11-001～CTR-ITEM-11-010 | BEH-ITEM-11-001～BEH-ITEM-11-010 |
| ACT-ITEM-11-008 | R50/T-21、frozen Tool snapshot、mode/Pending/Effect/strategy facts | 不可关闭 `system-tooling` PromptAtom resolver + receipt；任何 overlay/compaction 无法删除 | CTR-ITEM-14-014；CTR-ITEM-01-010；CTR-ITEM-10-001 | BEH-ITEM-11-011、BEH-ITEM-11-012 |
| ACT-ITEM-11-009 | exact model resolution、canonical messages、frozen Tool definitions、`FX-ITEM-11-007` | `TokenizerPort` + conservative budget counter + immutable count receipt；Runtime/Mock 同 contract | CTR-ITEM-03-003、CTR-ITEM-03-004；CTR-ITEM-11-001、CTR-ITEM-11-012 | BEH-ITEM-11-001、BEH-ITEM-11-003、BEH-ITEM-11-013 |

P1 Actions 005/006不得成为P0 001～004/007的prerequisite或退出门。

## 4. 唯一 future file owner

| Action | write allowlist |
|---|---|
| 001 | `packages/sdk/src/agent/domain/context-pack.ts`、`context-budget.ts`、`packages/sdk/src/agent/application/context-pack-builder.ts` |
| 002 | `packages/sdk/src/agent/application/instruction-loader.ts`、`rule-resolver.ts`、`packages/sdk/src/agent/ports/context-source-port.ts` |
| 003 | `packages/sdk/src/agent/application/ignore-matcher.ts` |
| 004 | `packages/sdk/src/agent/application/compaction-service.ts` |
| 005 | `packages/sdk/src/agent/application/branch-summary-service.ts`、`packages/sdk/src/session/application/model-switch-service.ts` |
| 006 | `packages/sdk/src/session/application/session-portability.ts`、`packages/sdk/src/public/session-portability.ts` |
| 007 | `packages/sdk/src/public/agent/context.ts`、`packages/sdk/src/testing/mock-context-source.ts`、`packages/sdk/test/item-11/**` |
| 008 | `packages/sdk/src/agent/domain/system-tooling-atom.ts`、`packages/sdk/src/agent/application/resolve-system-tooling-atom.ts`、`packages/sdk/test/item-11/system-tooling-atom.test.ts` |
| 009 | `packages/sdk/src/agent/ports/tokenizer-port.ts`、`packages/sdk/src/agent/application/context-token-counter.ts`、`packages/sdk/src/testing/tokenizer.ts`、`packages/sdk/test/item-11/tokenizer-contract.test.ts` |

Deny：Host files/root implementation、ITEM-03 provider adapter、ITEM-04 journal、ITEM-15 hook registry、TaskBoard/branch owner、shared composition/barrels、共享文档和未登记vendor。

## 5. Fixtures

| ID | Path | 验收测试 |
|---|---|---|
| FX-ITEM-11-001 | `packages/sdk/test/fixtures/item-11/context-pack.v1.json` | fixed entry order/fingerprint/omissions；required overflow exact error |
| FX-ITEM-11-002 | `packages/sdk/test/fixtures/item-11/nested-rules.v1.bundle.json` | virtual-file bundle；root→leaf override、same-directory duplicate error、manual no-auto、glob match；bundle member path exact |
| FX-ITEM-11-003 | `packages/sdk/test/fixtures/item-11/ignore-tree.v1.bundle.json` | virtual-file bundle；hard sensitive、source precedence、nested negation、symlink/out-of-root decisions；bundle member path exact |
| FX-ITEM-11-004 | `packages/sdk/test/fixtures/item-11/compaction-crash.v1.json` | required refs survive、old/new atomic snapshot、no duplicate summarize after terminal commit |
| FX-ITEM-11-005 | `packages/sdk/test/fixtures/item-11/portability.v1.json` | P1 roundtrip/integrity/owner remap；secret/path/reasoning matches=0 |
| FX-ITEM-11-006 | `packages/sdk/test/fixtures/item-11/system-tooling-atom.v1.json` | enabled/unavailable Tool、mode、Pending/Effect、overlay remove、compaction 的 exact atom/fingerprint 与 fail-closed oracle |
| FX-ITEM-11-007 | `packages/sdk/test/fixtures/item-11/tokenizer-count.v1.json` | exact/estimated model counters、messages+Tool schema、overflow/unavailable/fingerprint drift；Runtime/Mock exact oracle |
| FX-ITEM-11-013 | `packages/sdk/test/fixtures/item-11/context-pack-builder.v1.json` | prepared builder golden、input reorder、derived entry refs/fingerprints、invalid/overflow/boundary；无 I/O/persist |

本地synthetic fixtures，无真实repo/secret；tree fixture许可`generated/CC0`，schema `item-11-fixture/1`。

## 6. Exact validation

`cwd=当前 Prologue 仓库根目录`，expected exit `[0]`。以下是对应完整 Action 的里程碑门；单份 JIT WO 只运行自己列出的 focused/regression/typecheck/architecture/diff 命令。

| ID | argv | Timeout | Proves | Evidence |
|---|---|---:|---|---|
| VAL-ITEM-11-001 | `pnpm --filter @prologue/sdk test -- item-11` | 180s | CTR-ITEM-11-001～CTR-ITEM-11-012；BEH-ITEM-11-001～BEH-ITEM-11-013 | Git/CI test result |
| VAL-ITEM-11-002 | `pnpm --filter @prologue/sdk test:contract -- context-compaction` | 180s | resolver/Mock/compaction parity | Git/CI test result |
| VAL-ITEM-11-003 | `pnpm --filter @prologue/sdk api-report` | 120s | Context P0与portability P1 surface | Git/CI test result |
| VAL-ITEM-11-004 | `pnpm --filter @prologue/sdk test -- item-11/tokenizer-contract` | 180s | CTR-ITEM-11-012；BEH-ITEM-11-013；exact/estimated distinction、fingerprint drift/overflow/unavailable pre-dispatch deny、Runtime/Mock parity | Git/CI test result |

## 7. 失败、partial、crash、rollback、handoff

- Pack/rule/ignore为纯计算；失败不发布snapshot。fixture与实现同提交失败即`revert_patch`。
- Compaction新snapshot、refs/outbox为atomic commit；commit前crash读旧，commit后只补event不再次summarize。Summarizer external usage已发生不可rollback，必须保留Attempt/usage receipt。
- Required safety/HITL/Effect/Task ref超预算时整个build/compact失败；不得裁掉required entry换成功。
- Import原子失败不产生Session；export本身不改变Session。Root/model switch只写receipt，不创建grant。
- 需改变precedence、ignore semantics、required facts、pack idempotency、redaction或P0/P1边界时`contract_review`。
- Handoff：相关 Action diff、focused/related gate 实际结果、pack/precedence/ignore golden、crash external-call counters、API Report 与真实 consumer symbol；不生成独立 receipt/digest/evidence 目录，未运行与未决项如实列出。

## 8. 退出门

Build input 包含 idempotency/revision；pack 顺序与 omission 确定；required entries 绝不静默丢；每个 Agent recipe 恒有唯一不可关闭 `system-tooling` atom；rules/ignore 不能授权；compaction old-or-new 且不重复 summarize；root 切换不扩 grant；Mock 与 production reducers 对等。

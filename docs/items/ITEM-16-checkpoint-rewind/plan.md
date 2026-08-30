# ITEM-16 Checkpoint 与 Rewind 计划

本文件定义交付方法；实时状态、目标里程碑和关闭证据只以 ../../development/ssot.md 为准。

## 1. 目标

为 Prologue 发起的文件变更提供 Session 隔离、可审计、冲突安全的 checkpoint/rewind；文件回退与 Tool receipt 精确关联，同时明确不回滚网络、命令或其他外部副作用。

## 2. 范围

P0 包含文件 mutation 前基线 checkpoint、批次后 checkpoint、list/get、rewind preview/confirm、Tool/Effect receipt 关联。P1 包含与 Artifact mutation revert 的统一展示/关联。

P0 首先保证 authorized root 内常规文件与 Prologue 已跟踪 mutation。二进制、symlink、权限位、超大文件和外部并发修改必须显式分类，不能静默假装可回退。

## 3. 契约依赖

- ITEM-04：Session、Operation、ResultResource、journal。
- ITEM-13：opaque path、fingerprint、atomic file mutation、mutation queue。
- ITEM-14：Tool receipt 与 mutation batch。
- CP-04 消费 ITEM-23 的 Artifact revert receipt，但两个存储事务不宣称原子。

## 4. 未来文件落点

| 职责 | 文件 |
|---|---|
| checkpoint domain | packages/sdk/src/checkpoint/domain/checkpoint.ts、rewind.ts、file-manifest.ts |
| application | packages/sdk/src/checkpoint/application/checkpoint-service.ts、rewind-service.ts |
| Host port | packages/sdk/src/checkpoint/ports/checkpoint-host-port.ts |
| storage adapter | packages/sdk/src/checkpoint/adapters/checkpoint-repository.ts |
| Rust file snapshots | crates/prologue-storage/src/checkpoint/ |
| public facade | packages/sdk/src/public/agent/checkpoints.ts |
| Mock | packages/sdk/src/testing/mock-checkpoints.ts |
| tests | packages/sdk/test/item-16/、crates/prologue-storage/tests/checkpoint/ |

## 5. Actions

| Action | 工作 | 产出 | 验证 |
|---|---|---|---|
| SUMMARY-ITEM-16-001 | 定义 checkpoint manifest、coverage、exclusion、lineage 与状态机 | domain/types | schema/state table tests |
| SUMMARY-ITEM-16-002 | 在 ITEM-13 mutation 前后捕获 content-addressed baseline/result | Host integration | create/edit/delete/rename fixtures |
| SUMMARY-ITEM-16-003 | 实现 list/get、retention 与 Session/owner isolation | repository/facade | owner leak、cursor、purge tests |
| SUMMARY-ITEM-16-004 | 实现 rewind preview 为反向 mutation proposals | rewind service | middle-point golden fixture |
| SUMMARY-ITEM-16-005 | 通过 ITEM-10/12/13 confirm/apply，逐文件写 receipt | effect integration | deny、approval、partial/crash tests |
| SUMMARY-ITEM-16-006 | 实现冲突检测、外部变更保护与 reconcile | recovery | concurrent editor/unknown outcome tests |
| SUMMARY-ITEM-16-007 | 建 Mock parity、Tauri integration 和 consumer 示例 | testing/docs | API Report + AC-10 fixture |
| SUMMARY-ITEM-16-008 | 固定 16 MiB regular-file 支持矩阵、stable lease order 与 all-preflight-before-write | domain/Host conformance fixtures | text/binary/create/delete/rename + unsupported/partial-crash matrix |

建议实现命令：

    pnpm --filter @prologue/sdk test -- item-16
    cargo test -p prologue-storage checkpoint
    pnpm --filter @prologue/sdk test:integration -- checkpoint-rewind

## 6. 测试矩阵

- create/edit/delete/rename 和空文件。
- 两次编辑后回到中间点。
- 外部编辑、stale fingerprint、部分覆盖和 unsupported kind。
- approval deny、cancel、timeout。
- 每个多文件 dispatch crash point。
- 同 Session 并发 rewind/mutation，不同 Session 同路径竞争。
- manifest/event/error redaction。
- 16 MiB 边界、binary bytes、symlink/hardlink/directory/device/ACL/xattr exclusion 与跨 root rename。

## 7. 退出门

- 每个受支持文件 mutation receipt 可回答 before/after checkpoint。
- rewind 是新的受控副作用，不可绕过 approval/policy。
- 外部变更默认保留并报告冲突，不被静默覆盖。
- 外部网络、命令与不可逆效果明确列为 excluded。
- crash 后能逐文件证明结果；未知项进入 reconcile，不重复写。
- Runtime/Mock parity 与真实 Host 中间点 rewind 证据通过。

## 8. 冻结执行规范

本节是唯一派发依据；前文 Actions 为产品摘要。

### 8.1 精确前置 Contract

- `CTR-ITEM-02-003`、`CTR-ITEM-02-004`、`CTR-ITEM-02-005`、`CTR-ITEM-02-007`：CAS/journal/lease、SecureContent 与 schema recovery。
- `CTR-ITEM-04-001`、`CTR-ITEM-04-002`、`CTR-ITEM-04-003`、`CTR-ITEM-04-004`、`CTR-ITEM-04-005`、`CTR-ITEM-04-006`、`CTR-ITEM-04-007`、`CTR-ITEM-04-008`、`CTR-ITEM-04-011`：Session/Operation/event/ResultResource/recovery、retry linkage 与 read-only replay。
- `CTR-ITEM-08-002`、`CTR-ITEM-08-003`：Turn continuation/control；rewind/restore 不改写旧 Turn 或跨 Turn 复用 retry identity。
- `CTR-ITEM-10-003`、`CTR-ITEM-10-004`、`CTR-ITEM-10-005`、`CTR-ITEM-10-007`、`CTR-ITEM-10-009`、`CTR-ITEM-10-010`：approval、canonical Effect 与 event/consumer/version。
- `CTR-ITEM-12-001`、`CTR-ITEM-12-002`、`CTR-ITEM-12-003`、`CTR-ITEM-12-004`、`CTR-ITEM-12-005`、`CTR-ITEM-12-010`：Policy 与 Host enforcement。
- `CTR-ITEM-13-001`、`CTR-ITEM-13-002`、`CTR-ITEM-13-003`、`CTR-ITEM-13-004`、`CTR-ITEM-13-007`、`CTR-ITEM-13-008`、`CTR-ITEM-13-009`、`CTR-ITEM-13-010`、`CTR-ITEM-13-011`、`CTR-ITEM-13-012`：root/path/file mutation/checkpoint/receipt/queue/error/consumer/version。
- `CTR-ITEM-14-003`、`CTR-ITEM-14-004`、`CTR-ITEM-14-008`、`CTR-ITEM-14-011`：Tool receipt/proposal/resource/consumer。
- `CTR-ITEM-24-005`、`CTR-ITEM-24-009`、`CTR-ITEM-24-010`：redaction、evidence 与 pre-write secret scan。
- P1 展示关联另依赖 `CTR-ITEM-23-004`、`CTR-ITEM-23-007`、`CTR-ITEM-23-008`；不阻塞 P0。

### 8.2 owner、fixtures 与 deny

ITEM-16 独占 `packages/sdk/src/checkpoint/**`、`packages/sdk/src/public/agent/checkpoints.ts`、`packages/sdk/src/testing/checkpoint-test-kit.ts`、`packages/sdk/test/item-16/**`、`crates/prologue-storage/src/checkpoint/**`、`crates/prologue-storage/tests/checkpoint/**`。共享 Rust `lib.rs`、public barrel、ITEM-13 mutation pipeline 由各 owner 合入本 Item 生成的 adapter fragment。

Deny：共享真相源、其他 Item 文档/owner 文件、任意 consumer 文件、未登记 vendor、直接 filesystem/path、无 checkpoint 的 mutation bypass。

| ID | Path | Source / sensitivity | 验收测试 |
|---|---|---|---|
| `FX-ITEM-16-001` | `packages/sdk/test/item-16/fixtures/file-support-v1.json` | hand-authored；无敏感 | ≤16 MiB regular bytes/create/update/delete/same-root rename supported；其他 closed exclusions |
| `FX-ITEM-16-002` | `packages/sdk/test/item-16/fixtures/middle-point-v1.json` | synthetic bytes；无敏感 | 两次编辑 rewind 后精确 bytes hash/existence/name lineage |
| `FX-ITEM-16-003` | `packages/sdk/test/item-16/fixtures/multi-file-preflight-v1.json` | generated seed `rewind-preflight-v1` | canonical opaque-path-hash lease order；任一 stale/unsupported 时 writes=0 |
| `FX-ITEM-16-004` | `packages/sdk/test/item-16/fixtures/dispatch-crash-v1.json` | generated crash schedule | 每一 started/committed/unknown/not-started 分类唯一 |
| `FX-ITEM-16-005` | `packages/sdk/test/item-16/fixtures/concurrent-editor-v1.json` | deterministic race | physical path queue 跨 Session fencing；外部内容不覆盖 |
| `FX-ITEM-16-006` | `crates/prologue-storage/tests/checkpoint/fixtures/host-bytes-v1.json` | synthetic binary/canary；sensitive-test | Rust/TS hash/length/existence 与 16 MiB 边界一致 |

全部 fixture 为 project-owned，使用 `fixture-schema-v1`；任何真实用户内容、Adeptify/CodePilot/Pi/qm 源码或未登记第三方样本都不得进入 fixture。

### 8.3 原子 Actions

| Action | Exact input | 单一 output/owner | Deny / partial/crash/handoff |
|---|---|---|---|
| `ACT-ITEM-16-001` | `CTR-ITEM-16-001`、`CTR-ITEM-16-002`、`CTR-ITEM-16-003`、`CTR-ITEM-16-004`、`CTR-ITEM-16-005`、`CTR-ITEM-16-006`、`CTR-ITEM-16-007`、`CTR-ITEM-16-008`、`CTR-ITEM-16-009`、`CTR-ITEM-16-010`、`CTR-ITEM-16-011`、`FX-ITEM-16-001` | `packages/sdk/src/checkpoint/domain/types.ts`、`packages/sdk/src/checkpoint/domain/reducer.ts`、`packages/sdk/src/checkpoint/domain/file-support.ts`；ITEM-16 | 纯逻辑；支持矩阵/状态不完整即 contract_review |
| `ACT-ITEM-16-002` | `ACT-ITEM-16-001`、`CTR-ITEM-02-003`、`CTR-ITEM-02-004`、`CTR-ITEM-13-003`、`CTR-ITEM-13-006`、`CTR-ITEM-13-011` | `packages/sdk/src/checkpoint/ports/repository.ts`、`packages/sdk/src/checkpoint/ports/host.ts`；ITEM-16 | 禁止 raw path/transaction；Port 变化交 `维护者` |
| `ACT-ITEM-16-003` | `ACT-ITEM-16-001`、`ACT-ITEM-16-002`、`FX-ITEM-16-001`、`FX-ITEM-16-006` | `crates/prologue-storage/src/checkpoint/store.rs`；ITEM-16 | 单文件 capture commit 前无可见 manifest；orphan blobs 仅 GC |
| `ACT-ITEM-16-004` | `ACT-ITEM-16-002`、`ACT-ITEM-16-003` | `packages/sdk/src/checkpoint/application/checkpoint-service.ts`；ITEM-16 | before-checkpoint 非 ready 时 mutation dispatch=0；commit 后 event 可补发 |
| `ACT-ITEM-16-005` | `ACT-ITEM-16-004`、`CTR-ITEM-16-002`、`CTR-ITEM-16-005`、`CTR-ITEM-16-009` | `packages/sdk/src/checkpoint/application/checkpoint-query-service.ts`、`packages/sdk/src/checkpoint/application/checkpoint-retention-service.ts`；ITEM-16 | owner/session cursor fail closed；purge unknown 对账不重做 |
| `ACT-ITEM-16-006` | `ACT-ITEM-16-001`、`ACT-ITEM-16-005`、`FX-ITEM-16-002`、`FX-ITEM-16-003` | `packages/sdk/src/checkpoint/application/rewind-preview-service.ts`；ITEM-16 | preview 只读；任一 preflight failure 不生成可 confirm proposal |
| `ACT-ITEM-16-007` | `ACT-ITEM-16-006`、`CTR-ITEM-10-003`、`CTR-ITEM-10-004`、`CTR-ITEM-10-005`、`CTR-ITEM-10-007`、`CTR-ITEM-13-003`、`CTR-ITEM-13-006`、`FX-ITEM-16-003`、`FX-ITEM-16-004` | `packages/sdk/src/checkpoint/application/rewind-apply-service.ts`；ITEM-16 | all-preflight-before-write；dispatch 后 partial 不补偿已提交文件，unknown→reconciliation-required |
| `ACT-ITEM-16-008` | `ACT-ITEM-16-007`、`FX-ITEM-16-004`、`FX-ITEM-16-005` | `packages/sdk/src/checkpoint/application/rewind-recovery.ts`；ITEM-16 | 只继续 not-started+fingerprint-valid；started/no receipt 不重写 |
| `ACT-ITEM-16-009` | `ACT-ITEM-16-004`、`ACT-ITEM-16-006`、`ACT-ITEM-16-007`、`ACT-ITEM-16-008` | `packages/sdk/src/public/agent/checkpoints.ts`、`packages/sdk/src/composition/checkpoint-module.ts`；ITEM-16 | public 只含 opaque refs/safe counts；barrel 交 ITEM-01 |
| `ACT-ITEM-16-010` | `ACT-ITEM-16-009`、`CTR-ITEM-16-008`、`FX-ITEM-16-001`、`FX-ITEM-16-002`、`FX-ITEM-16-003`、`FX-ITEM-16-004`、`FX-ITEM-16-005`、`FX-ITEM-16-006` | `packages/sdk/src/testing/checkpoint-test-kit.ts`、`packages/sdk/test/item-16/{domain,checkpoint-service,rewind-preview,rewind-apply,recovery,parity}.test.ts`；ITEM-16 | Mock 不证明真实 FS atomicity/symlink/metadata |
| `ACT-ITEM-16-011` | `ACT-ITEM-16-010`、`CTR-ITEM-13-011`、`CTR-ITEM-24-009`、`CTR-ITEM-24-010`、`FX-ITEM-16-006` | `packages/sdk/test/item-16/completion.test.ts`；ITEM-16 | 16 MiB、多文件、AC-10、secret scan、API report 全部 receipt 后交 维护者 |

### 8.4 精确验证

| ID | argv | cwd | timeout | exit | proves/evidence |
|---|---|---|---:|---|---|
| `VAL-ITEM-16-001` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-16/domain.test.ts","packages/sdk/test/item-16/checkpoint-service.test.ts","packages/sdk/test/item-16/rewind-preview.test.ts"]` | `/Users/yijunwang/code/prologue` | 240s | `[0]` | `CTR-ITEM-16-001`、`CTR-ITEM-16-002`、`CTR-ITEM-16-003`、`CTR-ITEM-16-005`、`CTR-ITEM-16-006`、`CTR-ITEM-16-007`、`CTR-ITEM-16-009`、`CTR-ITEM-16-010`、`CTR-ITEM-16-011`；`BEH-ITEM-16-001`、`BEH-ITEM-16-002`、`BEH-ITEM-16-007`、`BEH-ITEM-16-008`、`BEH-ITEM-16-009`、`BEH-ITEM-16-010`、`BEH-ITEM-16-011`；Git/CI test result |
| `VAL-ITEM-16-002` | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-16/rewind-apply.test.ts","packages/sdk/test/item-16/recovery.test.ts","packages/sdk/test/item-16/parity.test.ts"]` | `/Users/yijunwang/code/prologue` | 300s | `[0]` | `CTR-ITEM-16-004`、`CTR-ITEM-16-005`、`CTR-ITEM-16-006`、`CTR-ITEM-16-007`、`CTR-ITEM-16-008`、`CTR-ITEM-16-011`；`BEH-ITEM-16-002`、`BEH-ITEM-16-003`、`BEH-ITEM-16-004`、`BEH-ITEM-16-005`、`BEH-ITEM-16-006`、`BEH-ITEM-16-010`、`BEH-ITEM-16-011`、`BEH-ITEM-16-012`、`BEH-ITEM-16-013`、`BEH-ITEM-16-014`；Git/CI test result |
| `VAL-ITEM-16-003` | `["cargo","test","--locked","-p","prologue-storage","checkpoint","--","--test-threads=1"]` | `/Users/yijunwang/code/prologue` | 600s | `[0]` | `CTR-ITEM-16-002`、`CTR-ITEM-16-004`、`CTR-ITEM-16-005`、`CTR-ITEM-16-011`；`BEH-ITEM-16-005`、`BEH-ITEM-16-006`、`BEH-ITEM-16-010`、`BEH-ITEM-16-012`；Git/CI test result |
| `VAL-ITEM-16-004` | `["corepack","pnpm","exec","tsc","-p","packages/sdk/tsconfig.json","--noEmit"]` | `/Users/yijunwang/code/prologue` | 120s | `[0]` | exact public/port/API types；Git/CI test result |

### 8.5 失败与交接

capture/preview commit 前失败可清理 orphan；ready manifest 不可原地修改。多文件 dispatch 后不做假事务 rollback：保留 committed、对账 started、停止 not-started；不可逆外部效果列 exclusion。合同、16 MiB/文件类型、lease order、checkpoint mandatory 或 canonical Effect 语义变化立即 `contract_review`。

实现者 提交 diff、Rust/TS receipts、fixture digests、crash matrix、API report、Mock capability manifest与 无未决问题；维护者审查 Contract/Behavior/Host安全/恢复。WO 设计未完成时不开始实现。

### 8.6 Nexus capability mine / 缺口修正

| Nexus evidence family | Disposition | Canonical target / 修正 |
|---|---|---|
| checkpoint/history/rewind | `reshape` | `CTR-ITEM-16-001`、`CTR-ITEM-16-002`、`CTR-ITEM-16-003`、`CTR-ITEM-16-004`、`CTR-ITEM-16-005`、`CTR-ITEM-16-006`、`CTR-ITEM-16-007`、`CTR-ITEM-16-008`、`CTR-ITEM-16-009`、`CTR-ITEM-16-010`；统一 Session/Operation lineage 与 safe preview |
| mandatory before-mutation checkpoint | `reshape` | `CTR-ITEM-16-011`、`BEH-ITEM-16-010`、`BEH-ITEM-16-011`、`BEH-ITEM-16-012`；修正旧 optional checkpoint 逃生路径 |
| multi-file recovery/replay evidence | `reshape` | all-preflight + per-file receipt/reconcile；不宣称跨文件原子 rollback |
| from-middle/snapshot/event replay/retry | `reshape` | `CTR-ITEM-04-008`、`CTR-ITEM-04-011`、`CTR-ITEM-08-002`、`CTR-ITEM-08-003` → `BEH-ITEM-16-014`；restore 是新 Operation，不改旧 event/Turn truth |

只排除 Nexus timeline/checkpoint UI、Shell command wiring 与产品文件 DTO；可复用 capture/rewind/recovery 语义必须下沉。

## ACT-ITEM-16-013 — M3 durable checkpoint source

| Action | 输出 | 前置 / 后继 |
|---|---|---|
| `ACT-ITEM-16-013` | `CTR-ITEM-16-045` M3 before-mutation checkpoint source | 24-015 + 001-E/G/CREATE + 012 done → `ready/done/accepted`（Contract `ACCEPT 0/0/3`，implementation `ACCEPT 0/0/4`）→ 13-012 / 01-027 |

ITEM-16保留 durable before-mutation checkpoint 的唯一owner。Host process-private 表不是 durable evidence。文件 write 仍归 ITEM-13。

## ACT-ITEM-16-014 — Checkpoint private-root bare-command narrowing correction

| Action | 输出 | 前置 / 后继 |
|---|---|---|
| `ACT-ITEM-16-014` | 真实`m2-runtime.ts` Checkpoint-owned TS2322 `1→0`；`isBareKind`与`BARE_KINDS`同源窄化；JavaScript/declaration emit与runtime behavior不变 | 001-F / 012 / 013、03-040、08-022 accepted；revision 1 design=`ACCEPT 0/0/2`、implementation=`ACCEPT 0/0/0`，现`ready/done/accepted` → ITEM-01 composition owner correction / 01-111 |

真实private root的Checkpoint owner唯一诊断已由`WO-ITEM-16-014`关闭：`persist-rewind.ts`返回谓词改为`(typeof BARE_KINDS)[number]`，新增真实root owner gate；仅TypeScript私有谓词注解变化，Contract/Behavior/fixture/domain/index/M3 source/composition/public/API与JavaScript/declaration emit均不变。完整private root现余ITEM-01 composition owner 12条。

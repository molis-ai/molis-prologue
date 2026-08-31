# WO-ITEM-02-047 production leaseful atomic commit receipt

> 让真实 `atomic_commit_v1` 在 commit 携带 `leaseKey/leaseFence` 时，success receipt 也带上同一 fence；JS adapter 投影成 bigint。不是新 command、不是改 ITEM-04 `validateReceipt`、不是 01-109 实现。Memory Host 不能关闭本切片。

| 项目 | 值 |
|---|---|
| Item / Action / Contract / Behavior / Oracle | `ITEM-02` / `ACT-ITEM-02-048` / `CTR-ITEM-02-033` / `BEH-ITEM-02-033` / focused adapter + `plugin_contract` leased commit |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 blocker | 无。实现已落地；01-109 persist `model.start` 不再因 prepare `STORAGE_CORRUPT` throw。返回 `kind=reconciliation_required` `stage=dispatch_prepare` 是后继缺口，不在本页。不把 M2 标 complete |
| 设计复核 | revision 1 fresh scoped A 级 `ACCEPT 0/0/1` |
| 实现复核 | fresh scoped A 级 `ACCEPT 0/0/1`；adapter focused `16/16`，`plugin_contract` `15/15`；614-path tarball `item-02-047-observe-1` digest `sha256:b65d5f20d331c8a1108b15ce26709ff64472b141010b76c49519962e36a3f29c`。授权 WebView persist：`createRuntime` ready 52ms，`model.start` **return** 24ms `kind=reconciliation_required` `stage=dispatch_prepare` `operation.m2.observe` rev 2；不再 throw。同库 recover `createRuntime` 34ms + `resumeSession`/`appData.get` exact-ref 成功。P2=inspect/recovery 五键 later |
| 风险 / 完成等级 | `A` / `功能可用：Host-backed Operation prepare 不再因五键 receipt 缺 leaseFence 变成 STORAGE_CORRUPT` |
| 直接前置 | `WO-ITEM-02-003`、`WO-ITEM-02-008`、`WO-ITEM-02-046` 均 `done/accepted`；`WO-ITEM-01-109` 观察 WebView `model.start` `STORAGE_CORRUPT` |
| 后继 | `WO-ITEM-01-109` 用含本页的 RC tarball 重跑 persist+recover；不把 M2 标 complete |
| 迁移分类 | `适配复用`：复用已冻结 `StoreCommitReceipt.leaseFence?` 与 Memory `frozenReceipt`；vendor copy=`0` |

本页 `ready/done/accepted` 不计 executable buffer。实现改 Tauri 生产 receipt 投影；01-109 重跑是后继观察，本页不把 M2 标 complete。

## 1. 功能与目标

授权 Elsewhere 工作副本在真实 Wry WebView 里 `createRuntime` 已 ready，encrypted Session 与 AppData 已写入 sqlite。`model.start` 在 `operations.prepare` 失败：Host `atomic_commit_v1` 已经成功，但 receipt own keys 只有 `ref,previousRevision,revision,inputFingerprint,valueDigest`。ITEM-04 Operation repository 对该次 commit 传了 `leaseKey` + `leaseFence=1n`，`validateReceipt` 要求 receipt 也有同一 bigint fence，缺席则 `STORAGE_CORRUPT`。ITEM-03 把该码映射成 `RECONCILIATION_REQUIRED` throw。

完成后：leaseful commit 的生产 receipt 必须带 `leaseFence`（wire 为 canonical u64 decimal string，JS 投影 bigint，值等于本次 commit 的 fence）。lease-less commit 仍省略该键。ITEM-04 `validateReceipt` 不改。Memory kernel 已按 `frozenReceipt` 这样做，本页只纠偏 Tauri 生产路径。

非目标：新 command / ACL / public export / `createTauriHost` 签名；改 ITEM-04 repository；改 Memory `atomic-store.ts`；持久化 `AtomicReceipt` 新列；改 inspect/recovery JSON（可 later）；改 JS canonical fingerprint；Mock transport 当 WebView 证据；在 01-109 里改 SDK；把 M2 标 complete。

## 2. 必要背景与系统边界

已确认生产路径（scratch `observe-run-043-site.json`，chunk `m2-runtime-D92WcPLP.js`）：

```text
model.start
→ operations.prepare
→ OperationApplicationService.mutate
→ repository.openMutation（lease acquire 成功，fence=1n）
→ repository.commit
   → capturedAtomicCommit 成功
   → validateReceipt 看到 receiptKeys=
      ["ref","previousRevision","revision","inputFingerprint","valueDigest"]
     expectedLeaseFence=1n
     hasSnapshot=false
   → STORAGE_CORRUPT
→ mapBeforePair → RECONCILIATION_REQUIRED throw
```

CTR-ITEM-02-003 已写：`StoreCommit` 的 lease 是闭集 union；receipt lease presence/value 必须与对应 commit input exact 匹配。Memory `frozenReceipt` 在 `command.lease?.fence` 有值时加 `leaseFence`，否则五键。`handle_atomic_commit` 与 JS adapter `readExact(..., five keys)` 丢掉了这个键，plugin `plugin_contract` 对 leased commit 只断言 `revision=1`，所以门绿不能证明生产 Operation prepare。

owner=ITEM-02 Host adapter + `atomic_commit_v1` JSON。ITEM-04 消费面保持 `STORAGE_CORRUPT` 当 presence 不匹配。禁止为迁就五键 receipt 放松 `validateReceipt`。

## 3. 架构位置与调用链

```text
createOperationRepository.commit
→ host.atomicStore.commit({ ..., leaseKey, leaseFence })
→ adapter 把 leaseFence 编成 decimal string 交给 atomic_commit_v1
→ handle_atomic_commit 在 atomic::commit 成功后构造 JSON
   → leaseful：五键 + leaseFence=<canonical decimal string>
   → lease-less：恰好五键，leaseFence 键缺席（不是 null）
→ adapter readAllowed 投影
   → leaseful：receipt.leaseFence === input.leaseFence（bigint）
   → lease-less：无 leaseFence own key
→ ITEM-04 validateReceipt 接受
```

所属层：Host adapter + 已有 `atomic_commit_v1`。不是 public facade、不是 ITEM-04、不是 ITEM-01。

## 4. 技术逻辑

`crates/prologue-host-tauri/src/lib.rs` `handle_atomic_commit`：`atomic::commit` 成功后，若本次 payload 解析出 `Some(lease_fence)`，在 success object 插入 `leaseFence`，值为 canonical unsigned decimal **string**（与 commit 入参、journal wire 一致），不得用 JSON number。`None` 时不插入该键、不写 `null`。

`packages/sdk/src/host/tauri/adapter.ts` `atomicStore.commit`：把 `readExact` 五键改成 `readAllowed`，required 仍是五键，allowed 加 `leaseFence`。`wantLease = input.leaseKey !== undefined` 必须等于 `projected.has("leaseFence")`。leaseful 时 raw 必须是 unsigned decimal string 且 `BigInt(raw) === input.leaseFence`，否则 `HOST_RESPONSE_INVALID`。成功对象只在 leaseful 时 own `leaseFence` bigint。lease-less 路径字节兼容今日五键 receipt。

测试：JS adapter 用 fake bridge 覆盖 leaseful 投影、lease-less 五键、缺席/多余/错 fence/`HOST_RESPONSE_INVALID` 后 quarantine。Rust `plugin_contract` 对已有 leased `atomic_commit_v1` 断言 `/value/leaseFence` 等于 acquire 得到的 fence string，且 lease-less commit 的 success object 无该键。

禁止：改 `validateReceipt`；改 Memory kernel；把 fence 编成 JSON number；lease-less 写 `leaseFence: null`；新 command。

## 5. Contract

### CTR-ITEM-02-033

- **Surface：** 无新 public export、command、ACL。`StoreCommitReceipt.leaseFence?` 类型不变。
- **输入 / 输出：** leaseful `atomic_commit_v1` success value 必须 own `leaseFence` 为 canonical u64 decimal string，且等于本次 commit 入参 fence。JS `atomicStore.commit` 投影 bigint，presence/value 与 input union exact 匹配。lease-less success 恰好五键。
- **稳定错误：** 生产 adapter 对 presence/value 不匹配或非 decimal string 返回既有 `HOST_RESPONSE_INVALID`（随后 quarantine）。ITEM-04 若仍看到五键 leaseful receipt，继续 `STORAGE_CORRUPT`。不发明新码。
- **Mock / 消费方：** focused fake-bridge 证明投影；`plugin_contract` 证明真实 plugin JSON。Memory 已符合，不能关闭本条。真实消费者是 01-109 WebView `operations.prepare`。
- **版本：** 澄清 CTR-ITEM-02-003 生产路径必须服从 Memory 已实现的 receipt presence 规则。把 leaseful 五键当成合法生产 receipt 为 breaking。

## 6. 行为与边界

| 场景 | 输入 | 期望 |
|---|---|---|
| 正向 leaseful | commit 带 `leaseKey` + `leaseFence=1n`，Host 回 `leaseFence:"1"` | JS receipt own 六键，`leaseFence===1n` |
| 正向 lease-less | commit 无 lease pair，Host 回五键 | JS receipt 无 `leaseFence` own key |
| 负向 缺席 | leaseful input，Host 仍回五键 | `HOST_RESPONSE_INVALID`；随后同 adapter 再调用被 quarantine |
| 负向 多余 | lease-less input，Host 带回 `leaseFence` | `HOST_RESPONSE_INVALID` |
| 负向 错值 | leaseful input fence `1n`，Host `"2"` 或 JSON number `1` | `HOST_RESPONSE_INVALID` |
| 边界 大 fence | canonical decimal string 等于 u64 max | 投影 bigint 逐字相等 |
| 恢复 | 同一 adapter 同 leaseful input 重放 | 仍带同一 fence；不改 idempotency |
| 并发 | N/A | 本页不改 CAS/lease 线性化；理由：只投影已成功 commit 的 receipt 形状 |

设计阶段允许修改：

```text
docs/items/ITEM-02-runtime-host-storage/README.md
docs/items/ITEM-02-runtime-host-storage/plan.md
docs/items/ITEM-02-runtime-host-storage/contract.md
docs/items/ITEM-02-runtime-host-storage/behavior.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-047.md
docs/items/ITEM-01-repository-governance/roadmap.md
```

实现阶段额外允许：

```text
packages/sdk/src/host/tauri/adapter.ts
packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts
crates/prologue-host-tauri/src/lib.rs
crates/prologue-host-tauri/tests/plugin_contract.rs
```

禁止：`packages/sdk/src/session/**`、`packages/sdk/src/storage/atomic-store.ts`、`permissions/default.toml`、public/API、01-109 改 SDK、push、把 Memory 升格为 WebView 证据。

## 7. 验收

设计-ready：

1. 九个必需章节存在；`### CTR-ITEM-02-033` 五字段闭合。
2. 页首冻死「leaseful receipt 必须带 fence；不改 ITEM-04」。
3. `node scripts/check-docs.mjs` 退出 0。
4. fresh scoped A 级 design review=`ACCEPT` 且 Blocker/P1=`0/0`。

实现（review 通过且执行状态=`ready` 后）：

```bash
node --disable-warning=ExperimentalWarning node_modules/vitest/vitest.mjs run \
  packages/sdk/test/item-02/tauri-host-adapter.contract.test.ts
cargo test --locked --manifest-path crates/Cargo.toml \
  -p tauri-plugin-prologue-host --test plugin_contract -- --test-threads=1
```

DoD：

- [x] leaseful fake-bridge commit 投影 `leaseFence` bigint
- [x] lease-less 五键；缺席/多余/错值=`HOST_RESPONSE_INVALID`
- [x] `plugin_contract` leased commit `/value/leaseFence` 等于 acquire fence string
- [x] `plugin_contract` lease-less commit success 无 `leaseFence` 键
- [x] 不改 public/API/ACL/`createTauriHost`/ITEM-04
- [x] `node scripts/check-docs.mjs` 退出 0
- [x] 授权 worktree WebView `model.start` 不再因 prepare `STORAGE_CORRUPT` throw（persist return `kind=reconciliation_required` `stage=dispatch_prepare`；本页不把 M2 标 complete）

## 8. 失败与恢复

adapter 对畸形 receipt 保持既有 `HOST_RESPONSE_INVALID` + quarantine，不把 Host 五键当成成功。Storage commit 已成功时，caller 必须用同一 idempotency/fingerprint 重放；本页不改 replay-first。实现失败回滚 adapter/`lib.rs`/两个测试文件。

## 9. 开工顺序

1. `handle_atomic_commit` 按 lease pair 插入或省略 `leaseFence` string。
2. JS adapter `readAllowed` + presence/value 匹配。
3. focused adapter 测试与 `plugin_contract` leased/lease-less 断言。
4. `check-docs`；01-109 用新 tarball 重跑 persist。
5. 不把 M2 标 complete。

现在的问题：生产 Host 对 leaseful atomic commit 返回五键 receipt，Operation repository 当成存储损坏。完成后调用方能在真实 WebView 里走完 Host-backed `operations.prepare`。保留 ITEM-04 对 mismatch 的 `STORAGE_CORRUPT`。改变的是 Tauri 生产 receipt 必须与 Memory 一样带 fence。不改 repository、不改 Memory、不把 M2 标 complete。

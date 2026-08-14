# WO-ITEM-02-012 技术任务书

| 字段 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-012` |
| Work Order revision | `3` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 已完成前置 | `WO-ITEM-02-002-C`、`WO-ITEM-02-008`、`WO-ITEM-02-009`、`WO-ITEM-02-009-A` 均 `done/accepted`（009-A checkpoint `74b8e63`） |
| 当前 blocker | `[]` |
| Design projection | Plan `1.0.0-rc.35`；Contract `1.0.0-rc.37`；Behavior `1.0.0-rc.33` |
| Migration | `借鉴 + 全新实现`；vendor-in `0` |

Runtime、MemoryHost 与测试消费者必须共享同一 `ClockPort` 事实。测试时钟只由显式输入推进或重启；Tauri 只从 Host baseline 与同 adapter monotonic elapsed 投影；回拨、指纹漂移、非有限值、`-0` 或溢出 fail closed，不得 clamp 或回落到系统时钟。

## 1. 功能与目标

additive 交付 `projectClockReading`、source-only `VirtualClock`、`FX-ITEM-02-010` 17-row literal fixture，以及 `init_for_test` Rust two-sample proof。不激活 `@prologue/sdk/testing`。

## 2. 必要背景与系统边界

Adeptify 没有统一 `ClockPort` / `VirtualClock` / Tauri projection；只借鉴“构造时注入测试时间”。分类 `借鉴 + 全新实现`，vendor-in `0`。

已冻结 owner：`host/contract.ts` 唯一 public `ClockReading`/`ClockPort`；`kernel/clock.ts` 唯一 `validateClockReading`/`assertClockContinuity`（含拒绝 `-0`）；adapter 拥有 baseline/`monotonicNow`/floor/quarantine；Rust `HostClock` 在 `clock.rs`；MemoryHost 只接受 caller `ClockPort`。本 WO 不得改这些 predecessor 的语义或文件。

**非目标：** 第二 public Clock / error owner；timer/Cron/lease/Heartbeat；从 `Date.now()`/`new Date()`/`performance.timeOrigin`/random/env 派生测试时钟；把 VirtualClock/MemoryHost/MockRuntime/`init_for_test` 说成 WebView、OS restart 或 production Keychain 证据；改 WO-010 candidate 文件；激活 testing package。

### 2.4 Blocker 关闭

| ID | 裁决 |
|---|---|
| `BLOCK-01` | closed。WO-009/`009-A` 已 accepted；只曾阻塞执行。 |
| `BLOCK-02` | closed。删除未登记的 `VAL-ITEM-02-028`。唯一 TS 门=`VAL-007` focused Vitest；唯一 Rust 门=`VAL-031`。oracle 是 CTR 冻结 literals，不另建 `--candidate` runner。 |
| `BLOCK-03` | closed。保留 exact 17 行，literals 在 CTR-ITEM-02-009；Rust 用 `include_str!` 同一 JSON 且只执行 `target=="rust"`。 |
| `BLOCK-04` | closed。选 **(A)**：VAL-031 必须走已验收 `plugin_under_test::init_for_test()`（`KeychainVault::isolated("com.prologue.test.item02.synthetic")` + in-memory SQLite）。禁止 `prologue_host_tauri::init()`。cleanup owner=测试进程 drop `HostState`。production Keychain 仍归 `VAL-029`。 |
| `BLOCK-05` | closed。VirtualClock 仅 `packages/sdk/src/testing/virtual-clock.ts` source fragment；验证 relative-import。`@prologue/sdk/testing` 激活留 ITEM-01。 |
| `BLOCK-06` | closed。precedence=outer → baseline → elapsed/options/control。`-0`：Host reading / projection baseline → `HOST_RESPONSE_INVALID`；`elapsedMs`/`advanceBy` → `CLOCK_UNSAFE`；VirtualClock factory/restart options → `RUNTIME_OPTIONS_INVALID`。 |

**最终验收：`ACCEPT`。** VAL-007 `4/4`、VAL-020 `30/30`、VAL-031 `1/1`；fresh scoped review Blocker/P1/P2=`0/0/1`（P2 later）。002-C validator 未改；testing package 未激活；`init_for_test` 未触碰 production Keychain。

## 3. 架构位置与调用链

```text
validateClockReading / assertClockContinuity     # 002-C，只读
→ projectClockReading({baseline,elapsedMs})      # 本 WO additive
→ createVirtualClock → now/advanceBy/restart     # source-only
→ MemoryHost(clock) / createTauriHostFactory(monotonicNow)
→ VAL-031: init_for_test → handshake_v1 → clock_sample_v1 ×2
```

JS projection 只影响 scheduling/read-only verdict。durable mutation 仍由 Rust Host 复验 current Clock/fence。

## 4. 技术逻辑

1. `projectClockReading` 加入 `kernel/clock.ts` 第三 export。outer keys 恰好 `baseline/elapsedMs`。失败码见 §2.4/CTR。成功：两字段加 exact elapsed，fingerprint 不变，fresh freeze。
2. `createVirtualClock` 无默认值。seed exact `^sha256:[a-f0-9]{64}$`。`FP0=virtual-clock:<64hex>:0`。`now()` 无 mutation。`advanceBy` 非法/`-0`/overflow=`CLOCK_UNSAFE` 且 state 不变；`0` 不换 epoch。`restart` 允许更小数值，epoch+1 → `FP1`；options 非法=`RUNTIME_OPTIONS_INVALID`。
3. Fixture 必须与 CTR 17-row table byte-equivalent；candidate 不得生成 expected。行独立，不隐式接力。JSON 不编码 `NaN`/`-0`。
4. `clock-port.contract.test.ts` 不复制 production 算法。relative-import kernel/VirtualClock/`createTauriHostFactory`/`createMemoryHost`。Tauri 行注入 fixture baseline + `localSamples`；`CLK-12` 必须等于 `projectClockReading({baseline,elapsedMs:2})`。`CLK-16` 用 fixture `hostOptions`+同一 VirtualClock 建 MemoryHost，handshake 的 `requiredCapabilities` 恰好是那两个 capability 且 `required:true`，`owner={appId:com.prologue.clock-port,ownerSubjectId:owner:clock-port}` 先 acquire 再 restart 再 renew；`CLOCK_UNSAFE` 且 mutation=0。`CLK-17` 只核对 fixture literal。
5. `item_02_clock.rs` 按 `plugin_contract.rs` 用 `#[path = "../src/lib.rs"] mod plugin_under_test`，安装 `init_for_test()`，ACL 只放行 `handshake_v1`/`clock_sample_v1`，nonce=`A`×43，required=`clock.monotonic@1`。两次 sample：closed reading、same fingerprint、non-decreasing。禁止 production `init()`、private clock backdoor、硬编码 absolute wall/monotonic。

## 5. Contract

### CTR-ITEM-02-009

**Surface：** accepted public `ClockReading` / `ClockPort` remain ITEM-02 Host contract only; this WO additively exports `projectClockReading` from `kernel/clock.ts` and source-only `createVirtualClock` / `VirtualClock`. Neither is `@prologue/sdk` or `@prologue/sdk/testing` public.

**输入 / 输出：** closed `{baseline,elapsedMs}` or VirtualClock options / `advanceBy` / `restart` → frozen `ClockReading` or the stable codes below. Fixture `FX-ITEM-02-010` 17-row literals plus PREC-01..10.

**稳定错误：** `HOST_RESPONSE_INVALID` (outer/baseline, including baseline `-0`)；`CLOCK_UNSAFE` (`elapsedMs`/`advanceBy` `-0`/NaN/non-integer/overflow)；`RUNTIME_OPTIONS_INVALID` (VirtualClock factory/restart options including `-0`)。

**Mock / 消费方：** relative-source Vitest + MemoryHost + injected Tauri factory + `init_for_test` Rust command. Mock is not production Keychain/WebView/OS-restart evidence.

**版本：** capability `clock.monotonic@1`；reading/fixture schema `1`。projection / VirtualClock / `-0` precedence / testing activation changes are breaking.

稳定事实以 CTR-ITEM-02-009 / BEH-ITEM-02-016 为准。本切片冻结：

- Surface：第三 kernel export + VirtualClock source-export；二者都不是 package public。
- 输入：closed options / `{baseline,elapsedMs}` / fixture rows / `PREC-*`。
- 输出：frozen `ClockReading` 或下表稳定码。
- Mock：injected Tauri / Memory / `init_for_test` 只证明 deterministic / synthetic-plugin command。

### PREC 案例（test boundary 构造，不进 JSON）

| ID | 触发 | expected |
|---|---|---|
| PREC-01 | `projectClockReading` extra key + 坏 baseline + elapsed `-0` | `HOST_RESPONSE_INVALID` |
| PREC-02 | 合法 outer + baseline `wallTimeMs=-0` + elapsed `-0` | `HOST_RESPONSE_INVALID` |
| PREC-03 | 合法 baseline + elapsed `-0` | `CLOCK_UNSAFE` |
| PREC-04 | 合法 baseline + elapsed `NaN` | `CLOCK_UNSAFE` |
| PREC-05 | 合法 baseline + elapsed `1.5` | `CLOCK_UNSAFE` |
| PREC-06 | `createVirtualClock` extra key | `RUNTIME_OPTIONS_INVALID` |
| PREC-07 | options `wallTimeMs=-0` | `RUNTIME_OPTIONS_INVALID` |
| PREC-08 | `advanceBy(-0)`，state 保持 initial | `CLOCK_UNSAFE` |
| PREC-09 | `restart` extra key | `RUNTIME_OPTIONS_INVALID` |
| PREC-10 | `restart({wallTimeMs:-0,monotonicMs:0})` | `RUNTIME_OPTIONS_INVALID` |

## 6. 行为与边界

`now()` 无 mutation。失败不得部分更新 clock state。同 epoch 不回退；restart 新 fingerprint，旧 authority 不跨 epoch。VAL-031 只走 `init_for_test`，禁止 production `init()`。VirtualClock / MemoryHost / fixture 不能替代真实 Keychain 或 OS crash 证据。

### 6.1 文件范围

**允许：**

- `packages/sdk/src/kernel/clock.ts`（只 additive `projectClockReading`）
- `packages/sdk/src/testing/virtual-clock.ts`（create）
- `packages/sdk/test/fixtures/item-02/clock-port-v1.json`（create；CTR literals）
- `packages/sdk/test/item-02/clock-port.contract.test.ts`（create）
- `crates/prologue-host-tauri/tests/item_02_clock.rs`（create）

**禁止：** `host/contract.ts`、`adapter.ts`、`memory-host.ts`、`clock.rs`/`lib.rs`、package/API Report、WO-010 四文件、`roadmap.md`、ITEM-02 README、Adeptify vendor-in。

## 7. 验收

| Case | 期望 |
|---|---|
| CLK-01..17 | 与 CTR literals 一致；CLK-12 = kernel project elapsed 2 |
| PREC-01..10 | 上表 exact code；失败无 partial clock |
| source scan | 新 TS 无 `Date.now`/`new Date(`/`performance.timeOrigin`/`Math.random`；Rust 文件含 `init_for_test`、不含 `prologue_host_tauri::init(` |
| package | 无 `@prologue/sdk/testing` 导入，API report 零变化 |

### 验证命令

cwd=`/Users/yijunwang/code/prologue`，exit `0`，无 network。

| ID | argv | timeout |
|---|---|---:|
| VAL-ITEM-02-007 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-02/clock-port.contract.test.ts"]` | 180s |
| VAL-ITEM-02-031 | `["cargo","test","--locked","--manifest-path","crates/Cargo.toml","-p","tauri-plugin-prologue-host","--test","item_02_clock","--","--test-threads=1"]` | 300s |
| VAL-ITEM-02-020 | `["corepack","pnpm","exec","vitest","run","packages/sdk/test/item-02/clock-validation.test.ts","packages/sdk/test/item-02/handshake.test.ts"]` | 120s |

另跑 focused tsc（`clock.ts`、`virtual-clock.ts`、`clock-port.contract.test.ts`，ES2024/NodeNext/strict，与 VAL-004 同一 flag 集）与 `node scripts/check-docs.mjs`。scoped `git diff --exit-code HEAD --` 覆盖 §6 禁止路径及 WO-010 四文件。不存在 VAL-028。

### Definition of Done

- [x] 只改 §6 allowlist；002-C 两 validator 语义不变。
- [x] fixture 与 CTR 17-row literals 一致；PREC 码与 §5 一致。
- [x] VAL-007 / VAL-031 / VAL-020、tsc、check-docs、scoped diff 全绿。
- [x] 无 production Keychain、无 testing package 激活、无第二 Clock owner。

## 8. 失败与恢复

缺 fixture literal、需要改 predecessor/package/安全入口，或 VAL-031 只能靠 `init()` 时停止并 `contract_review_required`。不得缩小断言、私建 expected、加 Keychain backdoor 或把 candidate test 当独立 oracle。

## 9. 开工顺序

1. 只读 CTR 17-row / PREC 与 accepted clock source。
2. additive `projectClockReading` + VirtualClock + 手写 fixture。
3. 写 contract test 与 `init_for_test` Rust proof。
4. 跑 §7 命令并核对 allowlist。

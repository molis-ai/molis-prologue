# WO-ITEM-02-002-C Clock validation source Contract amendment

> 本文件是 Clock validation/continuity 的唯一 source-sync 任务书；不包含 VirtualClock、projection 或 lifecycle。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-002-C` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 直接前置 | `WO-ITEM-02-002-B` 验收完成 |
| 后继 | `WO-ITEM-02-006-A`、`WO-ITEM-02-007`、`WO-ITEM-02-012` |
| 冻结设计版本 | ITEM-02 plan `1.0.0-rc.15`；contract `1.0.0-rc.17`；behavior `1.0.0-rc.12` |

## 1. 功能与目标

建立唯一 internal `ClockReading` closed validator 与 same-epoch continuity validator，并让已验收 handshake receipt validator 改为只调用这一 source owner。

用户结果：Host handshake、Runtime lifecycle 与后续 VirtualClock/projection 共享一套精确的 shape、fingerprint、rollback 与 stable error 语义；不会由各消费者自行 clamp、fallback 或复制 private parser。

## 2. 必要背景与系统边界

### 2.1 唯一允许读取的 accepted source

```text
packages/sdk/src/host/contract.ts       # ClockReading/ClockPort 唯一 public type owner
packages/sdk/src/host/errors.ts         # HOST_RESPONSE_INVALID/CLOCK_UNSAFE 唯一 owner
packages/sdk/src/host/manifest.ts       # accepted handshake validator；删除 private duplicate clock parser
packages/sdk/test/item-02/handshake.test.ts
```

`WO-ITEM-02-002-B` 必须先验收，以避免两份 amendment 并发修改 `manifest.ts`。

### 2.2 非目标

- 不重声明/扩展 public `ClockReading`/`ClockPort`，不改 error policy/code。
- 不实现 `projectClockReading`、VirtualClock、Tauri sampling/quarantine、MemoryHost、deadline 或 timer。
- 不修改 handshake 的其他 receipt/digest/identity/capability 语义。
- 不修改 package exports/API report，不生成额外结果目录或安全声明。

## 3. 架构位置与调用链

```text
unknown Host clock reading
→ validateClockReading                         # kernel/clock.ts unique owner
→ copied frozen ClockReading
→ assertClockContinuity({previous,current})    # 需要 timeline continuity 时
→ copied frozen current | CLOCK_UNSAFE
```

handshake baseline 只走第一步；lifecycle ready/shutdown 同时走两步；ACT-012 以后只在同文件 additive 增加 projection。

## 4. 技术逻辑

### 4.1 Exact source surface

`packages/sdk/src/kernel/clock.ts` 在本任务验收后只 source-export：

```ts
export function validateClockReading(input: unknown): ClockReading;
export function assertClockContinuity(input: Readonly<{
  previous: ClockReading;
  current: ClockReading;
}>): ClockReading;
```

它们是 internal seams，不从 package root 或 public subpath 导出。

### 4.2 `validateClockReading` 固定规则

1. input 必须是 `Object.prototype` plain object，own enumerable data keys 恰好为 `wallTimeMs/monotonicMs/clockFingerprint`。
2. 拒绝 missing/extra/symbol/inherited/accessor/class/array/null/Proxy trap exception；不调用 coercion、getter、`toJSON` 或 trim。
3. 两个 time 必须是 `0..Number.MAX_SAFE_INTEGER` integer 且不是 `-0`。
4. fingerprint 必须是 UTF-8 1..256 bytes，exact `^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,255}$`。
5. 成功返回 fresh frozen copy；不合法统一 `HOST_RESPONSE_INVALID`，不回显 raw input/cause。

### 4.3 `assertClockContinuity` 固定规则

1. outer input 也是 exact plain own-data two-key object，先独立调用 `validateClockReading` 验证 `previous`、`current`。
2. 只接受 exact same fingerprint，且 current wall/monotonic 分别 `>=` previous。
3. 成功返回 fresh frozen current copy。fingerprint drift、wall rollback 或 monotonic rollback 统一 `CLOCK_UNSAFE`。
4. 不 clamp、`Math.max`、用一个字段补偿另一个、替换 fingerprint、读 system clock 或修改 input。

### 4.4 Handshake source convergence

`manifest.ts` 必须删除/不再保留任何 private `ClockReading` parser。`validateHostHandshakeReceipt` 对 `clockBaseline` 只调用 `validateClockReading`，并保持既有 outer receipt validation/error ordering。

## 5. Contract

### CTR-ITEM-02-009

- **Surface：** internal `validateClockReading` / `assertClockContinuity` in `packages/sdk/src/kernel/clock.ts`
- **输入 / 输出：** unknown exact Host reading or exact previous/current pair → fresh frozen `ClockReading`
- **稳定错误：** shape/value invalid=`HOST_RESPONSE_INVALID`；fingerprint drift/rollback=`CLOCK_UNSAFE`
- **Mock / 消费方：** focused pure test + existing handshake regression；handshake validator、Runtime lifecycle、ACT-012 projection/VirtualClock
- **版本：** capability `clock.monotonic@1`、reading schema `1`；grammar/continuity/error interpretation 变更需 Contract review

CTR-ITEM-02-009 的 public type、wall/monotonic role、restart fingerprint 与 durable Host recheck 语义不变。本 amendment 只使 validator/continuity 成为 accepted source Contract；ACT-012 仅可在同 owner 下增加 exact `projectClockReading` 并不得改写前两个 symbol。

## 6. 行为与边界

| 场景 | 结果 |
|---|---|
| valid exact reading | fresh frozen copy |
| invalid shape/value | `HOST_RESPONSE_INVALID` |
| same fingerprint + nondecreasing pair | fresh frozen current |
| fingerprint drift/field rollback | `CLOCK_UNSAFE`；不修复 |
| malformed handshake clock baseline | accepted handshake path 返回 `HOST_RESPONSE_INVALID` |

**允许修改**

- `packages/sdk/src/kernel/clock.ts` (create)
- `packages/sdk/src/host/manifest.ts` (modify)
- `packages/sdk/test/item-02/clock-validation.test.ts` (create)
- `packages/sdk/test/item-02/handshake.test.ts` (modify；只同步 clock baseline owner regression)

**禁止修改**：上述清单外全部文件；尤其是 `host/contract.ts`、`host/errors.ts`、runtime/Tauri/MemoryHost、package exports/API report、fixture 和额外结果目录。

## 7. 验收

| Case | 触发 | 期望 |
|---|---|---|
| CASE-01 | boundary `0`/`MAX_SAFE_INTEGER` reading | valid frozen copy |
| CASE-02 | negative/fraction/nonfinite/unsafe/-0 | `HOST_RESPONSE_INVALID` |
| CASE-03 | extra/inherited/accessor/symbol/proxy | safe `HOST_RESPONSE_INVALID` |
| CASE-04 | equal current reading | valid frozen copy |
| CASE-05 | wall 或 monotonic 单字段回退 | `CLOCK_UNSAFE` |
| CASE-06 | fingerprint drift | `CLOCK_UNSAFE` |
| CASE-07 | mutate input/output | accepted output 不变 |
| CASE-08 | existing valid/invalid handshake baselines | 与 accepted result byte-equivalent |

### Definition of Done

- [ ] `kernel/clock.ts` 唯一声明并 source-export exact two functions。
- [ ] `manifest.ts` 不再保留 private duplicate reading parser。
- [ ] shape/value 与 continuity error 边界按第 4 节分层，无 raw leak/fallback/clamp。
- [ ] focused 与 existing handshake tests 通过，ACT-012 有明确 additive owner 边界。

### 必跑命令

- **VAL-ITEM-02-020** `corepack pnpm exec vitest run packages/sdk/test/item-02/clock-validation.test.ts packages/sdk/test/item-02/handshake.test.ts` (cwd `.`, timeout 120s, exit 0)

## 8. 失败与恢复

前置未验收、accepted source 漂移或需改 public Clock/error/handshake 其他语义时，保持零产品写入并报告 `contract_review_required`。测试失败不得通过保留第二 parser、改 error code 或放宽输入解决。本 pure amendment 不执行外部副作用。

## 9. 开工顺序

1. 确认 `WO-ITEM-02-002-B` 已验收，并核对第 2.1 节 source。
2. 先在 `kernel/clock.ts` 建立 exact validator/continuity与 focused tests。
3. 只把 `manifest.ts` baseline validation 收敛到新 seam，不改其他 handshake 行为。
4. 运行 VAL-ITEM-02-020，检查 allowlist/diff，报告结果。

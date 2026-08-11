# WO-ITEM-02-002-B Runtime Host handshake request source Contract amendment

> 本文件是本 source amendment 的唯一技术任务书；不是 lifecycle 实现任务。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-02` / `ACT-ITEM-02-002-B` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 已完成前置 | `WO-ITEM-02-001`、`WO-ITEM-02-002`、`WO-ITEM-02-002-A` |
| 后继 | `WO-ITEM-02-002-C`、`WO-ITEM-02-007` |
| 冻结设计版本 | ITEM-02 plan `1.0.0-rc.15`；contract `1.0.0-rc.17`；behavior `1.0.0-rc.12` |

## 1. 功能与目标

在已验收的 `packages/sdk/src/host/manifest.ts` 中增加唯一的 internal Runtime handshake request builder，使后继 lifecycle 无需自行构造 protocol range、复制 capability request validation 或接受 App 覆盖。

用户结果：Runtime 只能用 current protocol exact `[1.0,1.0]`、validated App identity 和 current composition plan 的 required/optional Host requests 建立一个 copied/deep-frozen request；任何重复、跨组冲突或非法 input 在 Host I/O 之前 fail closed。

## 2. 必要背景与系统边界

### 2.1 唯一允许读取的 accepted source

```text
packages/sdk/src/host/manifest.ts
packages/sdk/src/host/contract.ts
packages/sdk/src/host/errors.ts
packages/sdk/src/kernel/identity.ts
packages/sdk/test/item-02/handshake.test.ts
```

`manifest.ts` 继续是 request/receipt canonical validation owner；`contract.ts` 继续是 `AppIdentity`、`HostCapabilityRequest`、`HostHandshakeRequest` 的 public type owner；`errors.ts` 继续是稳定 error owner。

### 2.2 非目标

- 不修改 receipt validation、manifest digest、identity proof、command map、ACL、Host adapter 或 Rust。
- 不实现 Runtime lifecycle，不读 registry，不调用 `host.handshake`。
- 不增加 package export、public protocol override、fallback minor 或 negotiation retry。
- 不生成额外结果目录或安全声明，不改 package metadata/API report。

## 3. 架构位置与调用链

```text
createRuntime preflight                              # WO-007
→ createRuntimeHostHandshakeRequest({app, requiredCapabilities, optionalCapabilities})
→ one frozen HostHandshakeRequest                # 本任务唯一 owner
→ host.handshake(request)                        # WO-007
→ validateHostHandshakeReceipt                   # accepted ACT-002
```

builder 是 pure internal seam：不保留 caller alias，不读时钟/环境/文件，不产生 I/O。

## 4. 技术逻辑

### 4.1 Exact source surface

`packages/sdk/src/host/manifest.ts` 唯一 source-export：

```ts
export function createRuntimeHostHandshakeRequest(input: Readonly<{
  app: AppIdentity;
  requiredCapabilities: readonly HostCapabilityRequest[];
  optionalCapabilities: readonly HostCapabilityRequest[];
}>): Readonly<HostHandshakeRequest>;
```

输出 protocol range exact 为：

```ts
Readonly<{
  min: Readonly<{ major: 1; minor: 0 }>;
  max: Readonly<{ major: 1; minor: 0 }>;
}>
```

### 4.2 固定顺序

1. **先**把 `input` 验证为 exact plain own-data three-key object，并从同一次 descriptor snapshot 取得三个值；禁止 symbol/accessor/inherited/extra/missing key。不得在此前求值 `input.app` 或任一数组属性；Proxy trap 抛错统一安全失败，getter 调用数必须为 `0`。
2. 把 descriptor snapshot 中的 App 值交给 accepted `validateAppIdentity` 验证并复制；不得复制 App grammar。
3. 按 CTR-ITEM-02-002 现有 request grammar逐项验证并复制 required/optional；数组与每个 row 都必须是 exact plain own-data shape，不 trim、不 coerce。
4. 先拒绝组内 duplicate，再拒绝跨组同 capability identity；required flag 必须与所在组一致。两组合法 rows 随后都按 capability `id` 的 UTF-16 code-unit 升序 canonicalize；caller 数组顺序没有语义权威，禁止 `localeCompare`。
5. 构造 exact `[1.0,1.0]` range，返回 fresh recursively frozen request。

所有非法 input 使用既有 `RUNTIME_OPTIONS_INVALID` 安全错误，不回显 App/capability raw value。

### 4.3 禁止替代实现

- 不把 builder 复制到 `create-runtime.ts`、test helper 或 adapter。
- 不使用 `[1.0,1.x]`、Host receipt max、环境变量或运行时猜测 current minor。
- 不 silent dedupe 以修复 caller input；duplicate 必须拒绝。只执行 CTR-ITEM-02-002 已冻结的 capability `id` code-unit canonical sort，不保留 input array/object reference。

## 5. Contract

### CTR-ITEM-02-002

- **Surface：** internal `createRuntimeHostHandshakeRequest` in `packages/sdk/src/host/manifest.ts`
- **输入 / 输出：** exact copied `app/requiredCapabilities/optionalCapabilities` → recursively frozen `HostHandshakeRequest` with exact client range `[1.0,1.0]`
- **稳定错误：** invalid builder input 统一 `RUNTIME_OPTIONS_INVALID`；不产生 partial request 或 raw cause
- **Mock / 消费方：** focused pure builder test；`createRuntime`、MemoryHost/Tauri Host handshake test helpers
- **版本：** Host protocol `1.0`；current max minor、request grammar/digest preimage 变更需 protocol Contract review

CTR-ITEM-02-002 的 receipt/manifest schema、stable errors 与 compatibility policy 保持不变。本 amendment 只将 current Runtime request construction 固定到上述 symbol；若 current max minor 改变，必须先修订 Contract、fixture digest oracle 和所有 Host adapter，不得只改 builder constant。

## 6. 行为与边界

| 场景 | 结果 |
|---|---|
| valid App + disjoint arrays | fresh deeply frozen request，exact `[1.0,1.0]`，两组各自按 capability `id` code-unit canonical order |
| same valid input replay | byte-equivalent request，但不复用 caller reference |
| valid rows 以不同 caller 顺序输入 | 输出 byte-equivalent canonical request |
| duplicate/cross-group overlap/flag mismatch | `RUNTIME_OPTIONS_INVALID`；无 partial request |
| caller 修改原 input | 已返回 request 不变 |
| outer/nested accessor、Proxy throw、symbol/extra/inherited key | safe fail closed，不泄漏 raw cause；accessor getter 调用数为 `0` |

**允许修改**

- `packages/sdk/src/host/manifest.ts` (modify)
- `packages/sdk/test/item-02/handshake.test.ts` (modify；只同步 builder regression)
- `packages/sdk/test/item-02/runtime-handshake-request.test.ts` (create)

**禁止修改**：上述清单外全部文件；尤其是 product docs、package exports/API report、adapter/Rust、fixture 和额外结果目录。

## 7. 验收

| Case | 触发 | 期望 |
|---|---|---|
| CASE-01 | minimum valid App，required/optional 各一项 | exact frozen request + `[1.0,1.0]` |
| CASE-02 | empty capability arrays | valid exact empty arrays |
| CASE-03 | duplicate 或 cross-group overlap | stable invalid；output 不存在 |
| CASE-04 | required flag 与 group 冲突 | stable invalid |
| CASE-05 | nested mutation 尝试 | output byte semantics 不变 |
| CASE-06 | valid rows 以相反顺序输入 | 两次输出 byte-equivalent，且两组按 code-unit 排序 |
| CASE-07 | outer/nested illegal descriptor、Proxy throw、accessor、symbol、inherited key | stable invalid；raw cause 不可见；getter 调用数 `0` |

### Definition of Done

- [ ] 只有 `manifest.ts` 声明并 source-export exact builder。
- [ ] current range exact `[1.0,1.0]`，App/public 无 override。
- [ ] builder 返回 fresh recursively frozen value并复用 accepted validation/error owner。
- [ ] 既有 handshake tests 不回归，focused cases 全部通过。

### 必跑命令

- **VAL-ITEM-02-019** `corepack pnpm exec vitest run packages/sdk/test/item-02/runtime-handshake-request.test.ts packages/sdk/test/item-02/handshake.test.ts` (cwd `.`, timeout 120s, exit 0)

## 8. 失败与恢复

开工前核对 accepted source 与冻结版本；漂移则零产品写入并报告 `contract_review_required`。测试失败不得通过放宽 range/grammar、删除断言或新建第二 builder 解决。本任务无外部副作用，不产生 reconciliation 状态。

## 9. 开工顺序

1. 确认页首两个状态均为 `ready`，核对第 2.1 节 accepted source。
2. 只修改 allowlist，先写 focused test，再增加 exact builder。
3. 运行 VAL-ITEM-02-019；确认 diff 无其他 handshake 语义变更。
4. 报告改动文件、命令结果和未决项；验收后再更新状态。

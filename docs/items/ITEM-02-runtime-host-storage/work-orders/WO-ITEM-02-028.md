# WO-ITEM-02-028 Host permission-ceiling semantic digest

> 本页是 ITEM-02 对 `BLOCK-12-009-02` 的唯一开工入口：Host-owned 跨 instance 稳定的 `hostPhysicalCapability` producer。实现者只读本页与 CTR-ITEM-02-020。ITEM-12 只消费 `current(): PermissionSourceBindingV1`。**不得把 12-009 / 12-005 / 03-012 / 13-004 / 02-011 整页标 ready。** 不得用 `HostCapabilityManifest.manifestDigest`、raw path、grant 或 PolicyReceipt 替代。不得新建字母 leftover WO。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-02` / `ACT-ITEM-02-028` / `CTR-ITEM-02-020` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M3` |
| 覆盖 | Host-owned canonical bytes + `sha256Digest`；`current()` 返回与 `PermissionSourceBindingV1` 同构的 binding。**不覆盖** OS sandbox-exec、live send、file-write 产品、public facade、12-009 `issue` |
| 已完成前置 | `WO-ITEM-02-001` SHA；`WO-ITEM-13-001` opaque `authorized-root` ExactRef；file-read 产品 accepted；`12-005-D` `osAdapter="none"`；model.network execute 仍 `MODEL_NETWORK_SEND_CLOSED`；无 process exec capability |
| 直接后继 | ITEM-12 `issue` 读 `current()`。12-009 整页仍 blocked（01/04/06） |
| 迁移分类 | `全新实现`；vendor copy=`0`。Adeptify 无跨 instance Host permission-ceiling digest |

## 0. Blockers

| Blocker | 状态 |
|---|---|
| `01` Host manifest 含 instance/attestation，不能当 ceiling | **closed by this page**：新 preimage 排除 instance/attestation/clock |
| `02` 所选 opaque authorized-root exact revision | **closed**：factory 只收 `ExactRef<"authorized-root">`，无 raw path |
| `03` 可证明 capability semantics | **closed**：v1 诚实表冻死为 file-read proven、file-write closed、sandbox `osAdapter=none`、network send closed、process exec none |
| `04` OS sandbox-exec / live send / file-write 产品 / 12-009 issue | **out of scope** |

本页关闭 `BLOCK-12-009-02` 的 **ITEM-02 producer 半边**。不解 01/04/06，不把 12-009 标 ready。

## 1. 功能与目标

给 ITEM-12 snapshot `issue` 一条 Host-owned、跨 Host instance 稳定的 permission-ceiling identity：

1. `createHostPhysicalCapabilitySourceV1({schemaVersion:1,selectedAuthorizedRoot})` 校验闭集输入并冻结所选 opaque root。
2. `source.current()` 返回 deep-frozen `{schemaVersion:1,sourceVersion:"host-physical-capability-v1",sourceRef,contentDigest}`。`sourceRef` 是所选 `authorized-root` ExactRef 的拷贝，不是 `null`。
3. `contentDigest = sha256Digest(canonical preimage)`。preimage 只覆盖 root exact revision 与当前诚实可证明 semantics。

用户可观察结果：同一 root + 同一诚实表，两个 source 实例得到同一 digest；换 root id 或 revision 则 digest 变；错误/日志无 path、grant、instance、attestation、clock。

### 1.1 非目标

OS `sandbox-exec` / `prologue-sandbox` / `osAdapter≠none`；live send / streaming；file-write 产品（`13-004`）；`PrologueHost` field / public facade / 新 command / 改 42/13；把 grant.capabilities 当物理 ceiling；复用 `manifestDigest`；12-009 `issue` / attach / revalidate；标 12-009 / 12-005 / 03-012 / 13-004 ready。

## 2. 必要背景与系统边界

`HostCapabilityManifest.manifestDigest` 绑定 `hostInstanceId` 与 `attestationRef`，跨 instance 必变，且不含所选 root revision。PolicyReceipt / grant / lease 是短期执行权，不是 durable ceiling。ITEM-13 grant 可声明 `write`/`execute`，但 file-write 产品未 accepted、process exec 不存在，故 v1 不得把 grant 元组写进 preimage（CTR-ITEM-12-011：不得携带可执行 grant）。

v1 诚实表是 Host 常量，不是 caller 可覆盖字段：

| slot | v1 literal | 证据 |
|---|---|---|
| fileRead | `proven` | `file-read@1` 产品 accepted |
| fileWrite | `closed` | `13-004` 未 accepted；02-027 只登记 topology |
| sandboxOsAdapter | `none` | `12-005-D` 诚实 `osAdapter="none"`；`provenBoundaries=[]` |
| networkSend | `closed` | execute 仍 `MODEL_NETWORK_SEND_CLOSED` |
| processExec | `none` | 无 process capability / command |

换这些诚实事实必须新 `sourceVersion`（`host-physical-capability-v2`）并 Contract review。ITEM-12 不成为第二 Host 事实源；本模块不 import `policy/**`。

## 3. 架构位置与调用链

```text
ITEM-12 issue（本页不实现）
→ composition 已选 ExactRef<"authorized-root">
→ createHostPhysicalCapabilitySourceV1({schemaVersion:1,selectedAuthorizedRoot})
→ source.current() → HostPhysicalCapabilityBindingV1
→ ITEM-12 当作 PermissionSourceBindingV1 写入 hostPhysicalCapability
```

无 I/O、无 Promise、无 Clock、无 IPC、无 `PrologueHost` field。Domain 不做 I/O；本页是 Host 纯 producer。

### 3.1 只读 accepted source

`kernel/sha256.ts#sha256Digest`；`kernel/admin/exact-ref.ts#canonicalExactRefBytes` / `validateExactRef`；`kernel/runtime-error.ts#createRuntimeHostError`。禁止 import `policy/domain`、`host/manifest.ts`、`host/contract.ts`、ITEM-13 Port。

## 4. 技术逻辑

允许修改：

```text
packages/sdk/src/host/physical-capability.ts
packages/sdk/test/fixtures/item-02/host-physical-capability-v1.json
packages/sdk/test/item-02/host-physical-capability.test.ts
docs/items/ITEM-02-runtime-host-storage/contract.md
docs/items/ITEM-02-runtime-host-storage/behavior.md
docs/items/ITEM-02-runtime-host-storage/README.md
docs/items/ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-028.md
```

禁止改 `host/contract.ts`、`host/tauri.ts`、`lib.rs`、ACL、42/13、MemoryHost、12-009 / 13-004 / 03-012 页首、roadmap。

### 4.1 Surface

```ts
export type HostPhysicalCapabilityBindingV1 = Readonly<{
  readonly schemaVersion: 1;
  readonly sourceVersion: "host-physical-capability-v1";
  readonly sourceRef: ExactRef<"authorized-root">;
  readonly contentDigest: `sha256:${string}`;
}>;
export interface HostPhysicalCapabilitySourceV1 {
  current(): HostPhysicalCapabilityBindingV1;
}
export function createHostPhysicalCapabilitySourceV1(input: unknown): HostPhysicalCapabilitySourceV1;
```

无 public export。无第二函数微切片。

### 4.2 Input

descriptor-safe closed object：prototype=`Object.prototype`；own enumerable data keys **恰好** `schemaVersion,selectedAuthorizedRoot`。`schemaVersion===1`（整数，禁 `-0`）。`selectedAuthorizedRoot` 经 `validateExactRef(..., "authorized-root")`；其 ADMIN 错误映射 `RUNTIME_OPTIONS_INVALID`。拒绝 extra/missing/symbol/accessor、raw `path`/`absolutePath`/`nativePath`、`grant`/`capabilities`/`purpose`、`hostInstanceId`/`attestationRef`/`clock`/`manifestDigest`/`nonce`/`platform`、PolicyReceipt。无 root → 不得返回 binding。

### 4.3 Canonical preimage

`U32` 四字节 big-endian；`F(bytes)=U32(len)||bytes`；`T(s)=F(UTF8(s))`；`X(ref)=F(canonicalExactRefBytes(ref,"authorized-root"))`。字段名不另编码。禁止 JCS / `JSON.stringify` 当 preimage。本文件私有实现 U32/F/T；不得从 `permission-snapshot-hash.ts` 复制模块。

```text
UTF8("prologue-host-physical-capability-v1\0")
|| U32(1)
|| T("host-physical-capability-v1")
|| X(selectedAuthorizedRoot)
|| T("proven")
|| T("closed")
|| T("none")
|| U32(0)
|| T("closed")
|| T("none")
```

顺序语义：schemaVersion、sourceVersion、root、fileRead、fileWrite、sandboxOsAdapter、empty provenBoundaries、networkSend、processExec。`contentDigest=sha256Digest(preimage)`。preimage **不得**含 host instance、attestation、nonce、clock、platform、raw path、grant、PolicyReceipt、`manifestDigest`。

`current()` 每次返回新拷贝并 recursive freeze；改 caller input 或上次返回值不得改变下次 digest/`sourceRef`。两个 factory 对 byte-equivalent root 必须同 digest。

## 5. Contract

### CTR-ITEM-02-020

**Surface：** `packages/sdk/src/host/physical-capability.ts` 的 `createHostPhysicalCapabilitySourceV1` / `current()`。无 public export。无 `PrologueHost` field。

**输入 / 输出：** closed `{schemaVersion:1,selectedAuthorizedRoot}` → `{current(): HostPhysicalCapabilityBindingV1}`。binding 四键与 ITEM-12 `PermissionSourceBindingV1` 同构。

**稳定错误：** 非法输入 `RUNTIME_OPTIONS_INVALID` / `never` / `fix_input`。不回显 path、root id、grant、instance。不发明新 error code。

**Mock / 消费方：** focused `FX-ITEM-02-021`。ITEM-12 `issue` 后继消费 `current()`。Memory ≠ 物理 enforcement。不得当 OS isolation 或 live send 已通。

**版本：** `1` / `host-physical-capability-v1`。改 tag/顺序/诚实字面、把 write/send/exec 标 proven、加 `PrologueHost` field、复用 `manifestDigest`、或把 12-009 / 13-004 / 03-012 整页标 ready，均为 breaking。

## 6. 行为与边界

同 root 跨两个 source 实例 digest 相同。换 id 或 revision digest 变。N/A：Store、IPC、secret、Clock、并发 mutation。无 `Date.now`。日志/error 无绝对路径。诚实表源码必须含 `proven` / `closed` / `none`，且不得含 `seatbelt` / `sandbox-exec` / `prologue-sandbox`。

## 7. 验收

`host-physical-capability-v1.json` root `{schemaVersion:1,fixtureId:"FX-ITEM-02-021",contractVersion:1,cases:[...]}`。case id 闭集按序：

`current-legal`、`current-instance-stable`、`current-root-id`、`current-root-revision`、`current-extra-key`、`current-path`、`current-grant`、`current-instance-fields`、`current-wrong-kind`。

legal 用 root `{kind:"authorized-root",id:"root:ceiling-a",revision:1}`。`expected.contentDigest` 必须是测试内 **独立 encoder** 对 §4.3 算出的手写 `sha256:<64hex>`，禁止从 production `current()` 回填。独立 encoder 只准 import `sha256Digest` 与 `canonicalExactRefBytes`，不得 import `physical-capability.ts` 私有 helper。

至少：legal `current()` 四键合法且 digest=fixture；两 factory 同 digest；id/revision 变化 digest 变；extra-key / path / grant / instance+attestation+clock / 错 kind 均 `RUNTIME_OPTIONS_INVALID` 且无 binding。组合：把 `current()` 结果写入 009-B snapshot `hostPhysicalCapability` 后 hash 成功，换 root revision 则 snapshot hash 变。源码扫描：含 tag 与诚实字面；不含 `manifestDigest` / `Date.now` / `policy/domain` / `seatbelt`。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02/host-physical-capability.test.ts packages/sdk/test/item-12/p0/permission-snapshot-hash.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --noEmitOnError --forceConsistentCasingInFileNames --skipLibCheck false --resolveJsonModule --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node,vitest packages/sdk/src/host/physical-capability.ts packages/sdk/test/item-02/host-physical-capability.test.ts
node scripts/check-architecture.mjs --verify-only
node scripts/check-docs.mjs
git diff --check -- packages/sdk/src/host/physical-capability.ts packages/sdk/test/fixtures/item-02/host-physical-capability-v1.json packages/sdk/test/item-02/host-physical-capability.test.ts
```

DoD：仅本切片；42/13 不变；12-009 / 12-005 / 03-012 / 13-004 整页仍 blocked；review Blocker/P1=0。

## 8. 失败与恢复

需要 OS adapter、live send、file-write proven、`PrologueHost` field、复用 manifest digest、或把 12-009 整页标 ready 时停止 `contract_review`。

## 9. 开工顺序

1. 确认本页 `ready/ready`。
2. 先写测试独立 encoder 与 fixture 手写 digest，再写 `physical-capability.ts`。
3. 跑 §7。不得改 42/13，不得改 12-009 页首。

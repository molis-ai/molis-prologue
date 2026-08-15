# WO-ITEM-04-007-B ResultResource `bindForUse`

> 这是 accepted `WO-ITEM-04-007` 的最窄 ACT-007 amendment：只实现已声明的 `ResultResourceUseBindingPort.bindForUse`。不重做 create/get/list/read/regenerate，不实现 fence / purge / in-use，不改 ITEM-03 `WO-ITEM-03-009` 状态。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-007-B` |
| 设计状态 | `ready` |
| 执行状态 | `done` |

**最终验收：`ACCEPT`。** focused 28/28；007 回归 142/142；review Blocker/P1=`0/0`。metadata-only `bindForUse`；hex 抄自 §5.2，真 spy `bodyReadsDuringBind=0`。
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-04 Contract `1.0.0-rc.14` / Behavior `1.0.0-rc.15` / Plan `1.0.0-rc.14` / use-guard preimage `1` / `FX-ITEM-04-023` `1` |
| 直接前置 | `WO-ITEM-04-007` `done/accepted`（untracked backlog source 可设计、不可本 WO checkpoint） |
| 直接后继 | ITEM-03 `BLOCK-03-009-07` 在本页 accepted 后关闭；`BLOCK-03-009-04` 与 `WO-ITEM-04-008` **仍 blocked** |
| 迁移分类 | Port type=`适配复用`（007 已声明，不得改名/改字段）；bind 实现与 guard preimage=`全新实现`。无 Adeptify vendor 写入 |

## 0. 裁决

**可开始开发。** `bindForUse` 只读 published manifest metadata，不需要 ACT-008 purge、ACT-004 fence 或任何 JS in-use map。`BLOCK-04-007-B-01` 已用 accepted `encodeCanonicalJsonValueV1` + `sha256Digest` 独立算出 §5.2 五枚 hex。`BLOCK-03-009-04` 不是本 WO。

| ID | 状态 | 事实 |
|---|---|---|
| `BLOCK-04-007-B-01` | **closed** | 第 5.2 节五枚 hex 由 accepted kernel 独立算出，已写入本页与 Contract |
| `BLOCK-03-009-04` | **out of scope** | fence 同事务 in-use 仍归 ACT-004/008。禁止用 boolean / Memory map 顶替 |

## 1. 功能与目标

给 ITEM-03/05/14/23/27 一条 metadata-only bind：同一 Session、已 published 的 exact refs，一次返回同序 bindings 与可复验 guard。调用方拿不到 body、path、stage、Store read capability 或 durable in-use。

用户结果：

- `refs` first-occurrence 去重，`1..32`，结果同序同数。
- 只接受 same exact Session 的 published generation。foreign / absent / purged 同形 `RESOURCE_NOT_FOUND`。
- expired / unavailable / integrity 分码：`RESOURCE_EXPIRED` / `RESOURCE_UNAVAILABLE` / `RECONCILIATION_REQUIRED`。
- `openVerifiedRead` 与任何 body/path read 的真实 spy 为 0，不是 `const bodyReadsDuringBind: 0 = 0`。
- bind 成功不写 Operation、retention、manifest 或 in-use。`BLOCK-03-009-04` 仍由 ACT-004/008 关闭。

### 1.1 非目标

- 不实现 create/get/list/read/regenerate、retention/purge/GC、Host intake、public facade。
- 不改 `ResultResourceUseBinding` / `bindForUse` 字段名、`purpose` 闭集。
- 不把 bind 加进 public `ResultResourceApi` 五方法。
- 不改 ITEM-03 WO-009 状态，不改 ITEM-07 / ITEM-27 / `roadmap.md`。
- 不 checkpoint / commit 007 untracked backlog。

## 2. 必要背景与系统边界

007 已 `done/accepted` 但只声明了 Port。current untracked source：

- `resource-prerequisites.ts` 已有 exact Port。本 WO **不改该文件**。
- `resource-service.ts` factory 只返回 `{create,regenerate,get,list,read}`。
- `result-resource.test.ts` 的 `const bodyReadsDuringBind: 0 = 0` **不是** no-body-read 证据。
- Store `getPublished` 对 missing 返回 `null`。purged 在 008 之前同样表现为 `null`；本 WO 的 purged 行只证明同形 not-found，不实现 purge。

Owner：ITEM-04 Resource 仍是唯一 metadata/guard producer。ACT-004 以后写 durable use；ACT-008 以后读 in-use。本 WO 二者 calls=0。

```text
ITEM-03/05/14/23/27
→ ResultResourceUseBindingPort.bindForUse({sessionRef, refs, purpose})
→ ResultResource application（007 factory 加方法）
→ Session bind mode "read" + Clock once + getPublished×N
→ Domain use/batch digest
→ {bindings, batchGuardDigest}
```

`openVerifiedRead` / `listPublished` / stage/publish / Attempt / Operation / Event / Usage / retention = 0。

## 3. 架构位置与调用链

| 模块 | 职责 | 禁止 |
|---|---|---|
| `domain/result-resource.ts` | `RESULT_RESOURCE_MAX_BIND_REFS=32`、limits、pure `computeResultResourceUseGuardDigest` / `computeResultResourceBatchGuardDigest` | I/O、Clock、Store、第二 encoder |
| `application/resource-service.ts` | closed-copy、Session/Clock/getPublished、error map、factory 返回 `ResultResourceApi & ResultResourceUseBindingPort` | 把 bind 加进 `ResultResourceApi`；读 body；写 in-use |
| `FX-ITEM-04-023` | 24-row literal oracle | 改 FX-006；从 candidate 回填 hex |
| `result-resource-use-binding.test.ts` | fixture + 真实 spy + independent kernel oracle | import 新 Domain digest 当 expected；改 007 test dummy |

007 六文件里的 Port/Store/FX-006/007 test 不是本 WO write owner。

## 4. 技术逻辑

### 4.1 控制顺序

1. 同步 closed-copy `sessionRef` / `refs` / `purpose`。plain own enumerable，恰好三键。失败 `RESOURCE_INVALID`，Clock/Port/iterator=0。
2. `purpose` 闭集 exact：`model-input | function-input | tool-input | artifact-read | export`。`refs` 为 `Array.prototype` 数组，长度 `1..32`，每项 valid `ExactRef<"result-resource">`。first-occurrence 去重（`id\0revision`）。去重后 `0` 或 `>32` 不可达（空/超长已在本步拒绝）。失败 `RESOURCE_INVALID`，I/O=0。
3. `bindForResource({sessionRef, mode:"read"})`。archived 合法。missing/foreign/purging → `RESOURCE_NOT_FOUND`。malformed receipt → `RECONCILIATION_REQUIRED`。此后 Clock/store=0。
4. 恰好 sample Clock 一次并 `validateClockReading`。失败 `CLOCK_UNSAFE`，store=0。
5. 按 first-occurrence 顺序对每个 unique ref `getPublished`。第一处失败即停，后续 refs 不读。
   - `null`（absent 与 purged 同）→ `RESOURCE_NOT_FOUND`
   - 返回 published 但 `sessionRef` 不等 → `RESOURCE_NOT_FOUND`（不泄漏存在性）
   - `validateResultResourcePublishedManifest` 失败或 `manifest.ref` 不等于请求 ref → `RECONCILIATION_REQUIRED`
   - `retention.kind==="until"` 且 `expiresAtMs <= clock.wallTimeMs` → `RESOURCE_EXPIRED`
   - 冻结 `RESOURCE_UNAVAILABLE` store error → `RESOURCE_UNAVAILABLE`
   - 其他 throw → `RECONCILIATION_REQUIRED`
6. 对每个成功 manifest 调 Domain `computeResultResourceUseGuardDigest`；再调 `computeResultResourceBatchGuardDigest`。encoder invalid → `RECONCILIATION_REQUIRED`。
7. 返回 fresh frozen `{bindings, batchGuardDigest}`。每个 binding 字段 exact：`ref, sessionRef, kind, mediaType, byteLength, contentDigest, manifestDigest, useGuardDigest`。无 extra、无 capability、无 path。
8. 全程 `openVerifiedRead=0`。不得读 stored bytes、`arrayBuffer`、path、stage ref。

### 4.2 错误优先级

| 顺序 | 条件 | code | 后续 |
|---:|---|---|---|
| 1 | 输入畸形 / purpose 非法 / refs 空或 >32 / unsafe ref | `RESOURCE_INVALID` | 全部 I/O=0 |
| 2 | Session missing/foreign/purging | `RESOURCE_NOT_FOUND` | Clock/store=0 |
| 3 | Clock unsafe | `CLOCK_UNSAFE` | store=0 |
| 4 | 当前 ref absent/foreign/purged | `RESOURCE_NOT_FOUND` | 后续 getPublished=0 |
| 5 | 当前 ref expired | `RESOURCE_EXPIRED` | 后续 getPublished=0 |
| 6 | substrate definite unavailable | `RESOURCE_UNAVAILABLE` | 后续 getPublished=0 |
| 7 | manifest/digest/ref 畸形或 encoder fail | `RECONCILIATION_REQUIRED` | 后续 getPublished=0 |

`message===code`。retry/recovery 沿 007：invalid/not-found/expired=`never`+`fix_input`；unavailable=`same_input`+`repair_storage`；reconcile=`after_reconcile`+`reconcile`。safe context 只允许本次 `sessionRef` 与失败 `resourceRef`。禁止 media/body/digest/owner/path/stage/raw cause。

foreign / absent / purged 的 enumerable 字段集必须相同。batch 失败不返回 partial bindings。

## 5. Contract

### CTR-ITEM-04-005

- **Surface：** 在 accepted ACT-007 Resource owner 上实现已声明 `ResultResourceUseBindingPort.bindForUse`。factory 返回 `ResultResourceApi & ResultResourceUseBindingPort`。`ResultResourceApi` 五方法不变。Port 类型不改。
- **输入 / 输出：** Runtime-bound owner + exact `sessionRef` + first-occurrence `refs`（raw `1..32`）+ closed `purpose` → frozen bindings（同序同数）+ `batchGuardDigest`。只经 `getPublished`。
- **稳定错误：** 第 4.2 节。integrity 对 bind 映射为 `RECONCILIATION_REQUIRED`，与 expired/unavailable 分码。
- **Mock / 消费方：** `FX-ITEM-04-023` exact24 + 真实 body-read spy；ITEM-03 只消费 Port；scripted fake 不声称 purge/fence。
- **版本：** use-guard / use-batch preimage `1`。preimage、max32、error trigger、no-body-read 变化为 breaking/security review。

### 5.1 已冻结 Port（不得改）

与 `resource-prerequisites.ts` / WO-03-009 §4.2 逐字相同：`purpose` 五值；binding 八字段；返回 `{bindings, batchGuardDigest}`。

### 5.2 preimage（算法已冻；hex 由 accepted kernel 独立算出）

只许 `encodeCanonicalJsonValueV1` + `sha256Digest`。禁止 007 Domain 本地 `canonical()`。

```ts
export const RESULT_RESOURCE_USE_GUARD_CANONICAL_LIMITS_V1 = Object.freeze({
  maxDepth: 8,
  maxNodes: 256,
  maxObjectProperties: 16,
  maxArrayItems: 32,
  maxStringUtf8Bytes: 512,
  maxCanonicalBytes: 16384,
});
```

```text
useGuardValue = {
  domain: "prologue.result-resource.use-guard.v1",
  manifestDigest, ownerScopeDigest,
  ref, retention,          // published manifest.retention；until 含 expiresAtMs
  schemaVersion: 1,
  sessionRef
}
batchValue = {
  domain: "prologue.result-resource.use-batch.v1",
  ownerScopeDigest, purpose, schemaVersion: 1, sessionRef,
  useGuardDigests          // first-occurrence 顺序的 useGuardDigest[]
}
digest(value) = sha256Digest(encodeCanonicalJsonValueV1({
  schemaVersion: 1, value, limits: RESULT_RESOURCE_USE_GUARD_CANONICAL_LIMITS_V1
}).bytes)
status!=="valid" → Domain TypeError
```

encoder 按 code-unit 排序键；purpose 只进 batch，不进 useGuard。008 current control 不进入本 digest。

**Golden 输入（U-001，必须算出字面 hex）：**

| 符号 | 值 |
|---|---|
| owner | `{appId:"prologue.fixture",ownerSubjectId:"fixture-owner"}` |
| `sessionRef` | `{kind:"session",id:"session-main",revision:1}` |
| `ref` | `{kind:"result-resource",id:"resource-one",revision:1}` |
| `manifestDigest` | `sha256:7a1c632a8efcf518e98e62b2538da2008f26f66a4b46843e9048cea451672332` |
| `retention` | `{kind:"session"}` |
| `purpose` | `model-input` |

必须写入本页与 `contract.md` 的 5 个 hex：

1. `FIXTURE_OWNER_SCOPE_DIGEST` = `deriveOwnerNamespaceDigest(owner)`
2. `U-001-useGuardDigest`
3. `U-001-batchGuardDigest`（purpose=`model-input`，`useGuardDigests=[#2]`）
4. `U-004-export-batchGuardDigest`（purpose=`export`，同一 `#2`；必须 ≠ `#3`）
5. `U-002-batchGuardDigest`（purpose=`model-input`，`[resource-one, resource-two-chunks]` 的两个 useGuard）

`resource-two-chunks` 的 published `manifestDigest` exact `sha256:0c6d971266521fb45f10dda3ee28dff047bb38cd28c17a251e3cabd35c66c044`。

独立算出的字面 hex（只抄这些；禁止 candidate 回填）：

| 符号 | hex |
|---|---|
| `FIXTURE_OWNER_SCOPE_DIGEST` | `sha256:d2128b661a37215b0087900c9639449e6226850e24b395624222f5df171d0b4d` |
| `U-001-useGuardDigest` | `sha256:06440c4e2b9c9ce764e47d5510c7ec9d481c24aef6dfc0cd1740e5296b6b58cb` |
| `U-001-batchGuardDigest` | `sha256:f84be841412716ec8c3a746f4742fd20a39a04696ea20eba989c79c3ebe84869` |
| `U-004-export-batchGuardDigest` | `sha256:d2e75efdac7726376cea97cfb4f2659973ebf8999adf61eece73075ccb103116` |
| `U-002-batchGuardDigest` | `sha256:4a02c4f53fbc0419a5f196332b502b9a311ce77d40a5c3d3fe0bb95219dd861d` |

`U-004` batch ≠ `U-001` batch。recipe 只用 accepted `deriveOwnerNamespaceDigest` / `encodeCanonicalJsonValueV1` / `sha256Digest`。禁止 Node `JSON.stringify` 冒充 encoder。

## 6. 行为与边界

- same detached input + same published manifests → byte-equivalent bindings/guards。
- bind 无 durable mutation。response loss 可重调 exact refs。
- 同 ref 多 occurrence 只 bind 一次。不同 revision 是两个 ref。
- 并发 bind 不得共享 mutable output。无 module cache。
- archived Session 可 bind published。purging/purged Session → not-found。
- 禁止 JS boolean / Memory in-use map / 反查 Operation / 把 use relation 写入 manifest。
- Domain/Application 不 `fetch` / `node:fs` / `Date.now` / `arrayBuffer` / base64。

## 7. 验收

### 7.1 `FX-ITEM-04-023`

path：`packages/sdk/test/fixtures/item-04/result-resource-use-binding-v1.json`

root keys exact 顺序：`schemaVersion, fixtureId, sourceContractVersion, constants, cases`

`schemaVersion=1`，`fixtureId="FX-ITEM-04-023"`，`sourceContractVersion="1.0.0-rc.14+use-guard.1"`。`constants` exact：`maxBindRefs=32` 与第 5.2 节六 limits。

`cases` exact 24，全局唯一 `caseId` 且 lexicographic 排序：

```text
U-001,U-002,U-003,U-004,U-005,U-006,U-007,U-008,U-009,U-010,
U-011,U-012,U-013,U-014,U-015,U-016,U-017,U-018,U-019,U-020,
U-021,U-022,U-023,U-024
```

| caseId | 意图 | expected |
|---|---|---|
| U-001 | resource-one + `model-input` | bindings=1；hex `#2/#3`；`getPublished=1`；`openVerifiedRead=0`；`bodyReadsDuringBind=0` |
| U-002 | refs `[one,one,two-chunks]` | bindings=`[one,two]`；hex `#5`；`getPublished=2` |
| U-003 | 32 unique empty-byte resources | bindings=32；`getPublished=32`；template 见下 |
| U-004 | 同 U-001，`purpose=export` | useGuard=`#2`；batch=`#4` ≠ `#3` |
| U-005 | archived Session + resource-one | success；`sessionBind=1` |
| U-006 | `until.expiresAtMs > clock` | success |
| U-007 | unknown purpose | `RESOURCE_INVALID`；I/O=0 |
| U-008 | extra/missing key | `RESOURCE_INVALID`；I/O=0 |
| U-009 | `refs=[]` | `RESOURCE_INVALID`；I/O=0 |
| U-010 | 33 unique refs | `RESOURCE_INVALID`；I/O=0 |
| U-011 | absent | `RESOURCE_NOT_FOUND` |
| U-012 | foreign Session published | 同形 `RESOURCE_NOT_FOUND` |
| U-013 | given `presence:"purged"` → `getPublished=null` | 同形 `RESOURCE_NOT_FOUND` |
| U-014 | FX-006 B-004 expired manifest，clock=1000，expiresAtMs=900 | `RESOURCE_EXPIRED` |
| U-015 | getPublished definite unavailable | `RESOURCE_UNAVAILABLE` |
| U-016 | malformed manifest / digest drift | `RECONCILIATION_REQUIRED` |
| U-017 | session missing/foreign/purging | `RESOURCE_NOT_FOUND`；store=0 |
| U-018 | getPublished unknown throw | `RECONCILIATION_REQUIRED` |
| U-019 | 两次 exact bind | 两次 byte-equivalent；write=0 |
| U-020 | copy 后 mutation input | 结果不受影响 |
| U-021 | 并行 bind | 无 alias |
| U-022 | Proxy/accessor | `RESOURCE_INVALID`；getter=0；I/O=0 |
| U-023 | 失败 error 不含 path/secret/digest | 安全字段 |
| U-024 | 五 purpose 各一次 | useGuard 全等；五个 batch 互异 |

U-003 template：id `resource-bind-01`..`resource-bind-32`，其余字段同 resource-one 但 `byteLength=0`、`contentDigest=sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`、`chunkCount=0`。每行 `manifestDigest` 用 accepted 007 `computeResultResourceManifestDigest` 写成字面量。given 驱动 fake，禁止 `caseId` 分派。

每行 `expectedPortCalls` 必含：`sessionBind, clockSample, getPublished, openVerifiedRead, listPublished, beginStage, publish, attemptBind, operationWrite, eventWrite, usageWrite, retentionWrite, bodyReadsDuringBind`。后 9 项恒 `0`，`bodyReadsDuringBind` 必须来自 spy。

### 7.2 真实 spy

测试包装 `store.openVerifiedRead`：每次调用 `bodyReadsDuringBind += 1`。`getPublished` 只回 manifest，不得碰 `bytes`。断言 `bodyReadsDuringBind === 0` 且 `openVerifiedRead === 0`。禁止 `const bodyReadsDuringBind: 0 = 0`。007 test dummy 保持不动，不算本 WO 证据。

independent oracle 只 import kernel `encodeCanonicalJsonValueV1` / `sha256Digest` / `deriveOwnerNamespaceDigest`。禁止 import 本 WO 新增 Domain digest 当 expected。

### 7.3 allowlist / denylist

```text
packages/sdk/src/session/domain/result-resource.ts
packages/sdk/src/session/application/resource-service.ts
packages/sdk/test/fixtures/item-04/result-resource-use-binding-v1.json
packages/sdk/test/item-04/result-resource-use-binding.test.ts
```

禁止：`resource-prerequisites.ts`、`resource-store.ts`、FX-006、`result-resource.test.ts`、retention/Host/public、ITEM-03/07/27、`roadmap.md`、007 untracked 的无关重构。

### 7.4 argv

cwd=`/Users/yijunwang/code/prologue`，`CI=1`，`NO_COLOR=1`，exit 0。

`VAL-ITEM-04-015` focused（180s）：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-04/result-resource-use-binding.test.ts"]
```

007 回归（300s）：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-04/result-resource.test.ts"]
```

strict tsc（180s）：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024,DOM,DOM.Iterable","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/kernel/canonical-json.ts","packages/sdk/src/kernel/sha256.ts","packages/sdk/src/kernel/identity.ts","packages/sdk/src/session/domain/result-resource.ts","packages/sdk/src/session/ports/resource-prerequisites.ts","packages/sdk/src/session/ports/resource-store.ts","packages/sdk/src/session/application/resource-service.ts","packages/sdk/test/item-04/result-resource-use-binding.test.ts"]
```

fixture counts（60s）：

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const x=JSON.parse(fs.readFileSync('packages/sdk/test/fixtures/item-04/result-resource-use-binding-v1.json','utf8'));const keys=['schemaVersion','fixtureId','sourceContractVersion','constants','cases'];if(JSON.stringify(Object.keys(x))!==JSON.stringify(keys))throw new Error('root');if(x.schemaVersion!==1||x.fixtureId!=='FX-ITEM-04-023'||x.sourceContractVersion!=='1.0.0-rc.14+use-guard.1'||!Array.isArray(x.cases)||x.cases.length!==24)throw new Error('meta');const ids=x.cases.map(v=>v.caseId);const exp=['U-001','U-002','U-003','U-004','U-005','U-006','U-007','U-008','U-009','U-010','U-011','U-012','U-013','U-014','U-015','U-016','U-017','U-018','U-019','U-020','U-021','U-022','U-023','U-024'];if(ids.join(',')!==exp.join(','))throw new Error('ids');"]
```

spy/source gate（60s）：

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const t=fs.readFileSync('packages/sdk/test/item-04/result-resource-use-binding.test.ts','utf8');if(t.includes('const bodyReadsDuringBind: 0 = 0'))throw new Error('dummy spy');if(!t.includes('openVerifiedRead')||!t.includes('bodyReadsDuringBind'))throw new Error('spy missing');const a=fs.readFileSync('packages/sdk/src/session/application/resource-service.ts','utf8');const i=a.indexOf('bindForUse');if(i<0)throw new Error('no bindForUse');const slice=a.slice(i,a.indexOf('return Object.freeze',i));for(const q of ['openVerifiedRead','arrayBuffer','base64','node:fs'])if(slice.includes(q))throw new Error(q);"]
```

whitespace（60s）：

```json
["git","diff","--check","--","packages/sdk/src/session/domain/result-resource.ts","packages/sdk/src/session/application/resource-service.ts","packages/sdk/test/fixtures/item-04/result-resource-use-binding-v1.json","packages/sdk/test/item-04/result-resource-use-binding.test.ts"]
```

## 8. 失败与恢复

- hex 未写入前 **零产品写入**。
- 实现中若必须读 body、写 in-use、改 Port 字段、改 007 136-row、或依赖 008/004，停止并回设计。
- bind 无 durable commit；失败无 partial。
- 007 回归失败先修本 amendment，不放宽 136-case oracle。

Definition of Done（hex 解锁且实现后）：

- [ ] 5 个 hex 已用 accepted encoder 独立算出并写入本页 + Contract。
- [ ] 四文件 only；Port 类型 byte-equivalent；`ResultResourceApi` 无 bind 方法。
- [ ] 24 rows + 真实 spy；U-011/012/013 同形；U-014/015/016 分码。
- [ ] 第 7.4 节命令全绿；007 focused 不回退。
- [ ] 不改 ITEM-03 WO-009 状态；不声称关闭 `BLOCK-03-009-04`。

## 9. 开工顺序

1. 关闭 `BLOCK-04-007-B-01`：算出 5 个 hex，更新本页与 `contract.md`，页首改 `ready/ready`。未完成不得写产品。
2. preflight：007 source 仍在 allowlist 路径；Port 字段未漂。
3. 先写红灯 fixture/test（含真实 spy），再加 Domain digest 与 `bindForUse`。
4. 跑第 7.4 节。不实现 fence/purge，不改 03-009。

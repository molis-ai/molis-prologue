# WO-ITEM-04-007-C Publish-time retention control seed

> 关闭 `BLOCK-04-008-02` 的最小 ACT-007 amendment：同一 publish transaction 声明并初始化 `ResultResourceRetentionControlV1` revision `1` / `state="available"`。不实现 setRetention / purge / GC。不改 007-B bind 与 004-B fence。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-007-C` |
| 设计状态 | `ready` |
| 执行状态 | `done` |

**最终验收：`ACCEPT`。** seed 5/5；007 回归 142/142；007-B bind 28/28；tsc 绿。review Blocker/P1=`0/0`。同一 publish 种子 control revision 1。
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-04 Contract `1.0.0-rc.14` / 007 accepted / 008 §5.1 control schema |
| 直接前置 | `WO-ITEM-04-007` / `007-B` `done/accepted`；`WO-ITEM-02-014` `done/accepted`（`4860cba`） |
| 直接后继 | `WO-ITEM-04-008` 在本页 **accepted** 后关 `BLOCK-04-008-02` |
| 迁移分类 | 008 §5.1 schema=`适配复用`；publish seed=`全新实现`。vendor=`0` |

## 1. 功能与目标

publish 成功后，008 能读到独立 control row：`retentionRevision=1`、`state="available"`、retention 抄自 manifest、不改 content `ref.revision` / manifestDigest。

### 1.1 非目标

- 不实现 setRetention / purge / runGc / destroy。
- 不改 bindForUse、004-B、013、014。
- 不把 control 写入 immutable manifest。
- 不改 007 bundle oracle 行数语义（142 回归必须绿）。

## 2. 必要背景与系统边界

008 §5.1 已冻 `ResultResourceRetentionControlV1`。accepted 007 publish 只写 manifest+head+command fact，没有 control。本页在 **同一 store.publish 调用** 内多种植 control；禁止 Application 第二次 commit。

## 3. 架构位置与调用链

```text
resource-service create
→ store.publish(manifest…)
   └ same invocation: write published generation + control{revision:1,state:available}
→ snapshot.retentionRevision === 1
008 以后 getControl / CAS expectedRetentionRevision
```

| 文件 | 职责 | 禁止 |
|---|---|---|
| `domain/result-resource.ts` | 声明 008 §5.1 三态 control + `validateResultResourceRetentionControl` + snapshot 增 `retentionRevision` | purge transition |
| `ports/resource-store.ts` | publish 同调用写 control；`getControl(ref)` | 第二 publish |
| `application/resource-service.ts` | 成功 publish 后 snapshot 带 `retentionRevision:1` | 自己写 control Map |
| `result-resource.test.ts` | Memory 实现新 Port 方法；142 绿 | 改 FX-006 行语义 |
| 新 fixture + 新 test | seed / replay / 不进 manifest | 008 purge |

## 4. 技术逻辑

允许修改：

```text
packages/sdk/src/session/domain/result-resource.ts
packages/sdk/src/session/ports/resource-store.ts
packages/sdk/src/session/application/resource-service.ts
packages/sdk/test/item-04/result-resource.test.ts
packages/sdk/test/fixtures/item-04/resource-retention-control-seed-v1.json
packages/sdk/test/item-04/resource-retention-control-seed.test.ts
```

denylist：007-B 四文件、004-B、008 五文件、ITEM-02。

### 4.1 Domain

逐字接受 008 §5.1 `RetentionControlBaseV1` / `ResultResourceRetentionControlV1` / `validateResultResourceRetentionControl`。publish seed 只构造 `state:"available"`。`projectResultResourceSnapshot` 增加 required `retentionRevision: number`（published 后恒从 control 读；缺 control → `RECONCILIATION_REQUIRED`，不得默认 0）。007 `result-resource.test.ts` 里对 snapshot 的 exact 断言必须 **additive** 接受该字段；禁止删减 FX-006 行。

### 4.2 Store

在 `ResultResourceStorePort` 增加：

```ts
getControl(ref: ExactRef<"result-resource">): Promise<ResultResourceRetentionControlV1 | null>;
```

`publish` 成功（含 replay）必须使 `getControl(manifest.ref)` 返回 available/revision1，字段：

- `schemaVersion:1`
- `ref` / `sessionRef` / `manifestDigest` 与 published 一致
- `retentionRevision:1`
- `retention` 深拷贝 manifest.retention
- `updatedAtMs` = publish accepted clock
- `state:"available"`

replay 同 key 不新建 revision。缺 control 的旧行（本切片测试不种）`getControl` 返 `null`。

### 4.3 控制顺序

1. 既有 007 closed-copy / stage / publish。
2. publish 内部：写 generation **并且** upsert control revision1。任一步失败则二者都没有。
3. service 读 `getControl`；null/畸形 → `RECONCILIATION_REQUIRED`。
4. snapshot `retentionRevision=control.retentionRevision`。

### 4.4 错误

沿用 007 码。本页新增只在 seed 漂移：`RECONCILIATION_REQUIRED`。`message===code`。

## 5. Contract

### CTR-ITEM-04-005

**Surface：** 007 `publish` + `getControl` + snapshot.`retentionRevision`。control writer=本页 seed；008 以后才 CAS 到 purging/purged。

**输入 / 输出：** 既有 create/publish → snapshot 含 `retentionRevision:1` 与 available control。无 key/path/body。

**稳定错误：** 既有 007 码 + seed 漂移 `RECONCILIATION_REQUIRED`。

**Mock / 消费方：** 007 Memory Store 扩展；008 只读 control。Memory 不声称 crash。

**版本：** control schema `1`；manifest schema 不改。

## 6. 行为与边界

- control 与 content revision 分离；content `ref.revision` 不因 seed 改变。
- 同 key publish replay：control 仍 revision1 / available。
- manifest canonical bytes 不含 control。
- 无 `Date.now`；clock 用 007 accepted clock。

## 7. 验收

`FX-ITEM-04-025`：`packages/sdk/test/fixtures/item-04/resource-retention-control-seed-v1.json`。root `{schemaVersion:1,fixtureId:"FX-ITEM-04-025",cases}`。

| id | 区分 | expected |
|---|---|---|
| `seed-on-publish` | 一次 create | control available / revision 1；snapshot.retentionRevision=1 |
| `replay-keeps-revision-1` | 同 key 再 create | replay；control 仍 1 |
| `control-not-in-manifest` | 成功 publish | manifest JSON 无 `retentionRevision`/`state` |
| `missing-control-reconcile` | 测试抽掉 control | `RECONCILIATION_REQUIRED` |

cwd 仓库根，`CI=1`，`NO_COLOR=1`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-04/resource-retention-control-seed.test.ts"]
```

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","--pool=forks","--maxWorkers=1","packages/sdk/test/item-04/result-resource.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/session/domain/result-resource.ts","packages/sdk/src/session/ports/resource-store.ts","packages/sdk/src/session/application/resource-service.ts","packages/sdk/test/item-04/resource-retention-control-seed.test.ts"]
```

Definition of Done：

- [x] 六文件 only；007 focused 142/142 绿。
- [x] publish 与 control 同一 store 调用；无第二 commit。
- [x] 不实现 008 purge。review Blocker/P1=0。

## 8. 失败与恢复

publish 失败 = 无 generation 且无 control。response-loss 走 007 inspect；成功 replay 必须仍见 revision1。必须做 purge transition 时停止，交给 008。

## 9. 开工顺序

1. Domain control + snapshot 字段先红灯 fixture。
2. Store publish 同调用 seed；Memory / 007 test 补 `getControl`。
3. 跑第 7 节三条命令。不改 008 页首（accepted 后主 Session 关 02）。

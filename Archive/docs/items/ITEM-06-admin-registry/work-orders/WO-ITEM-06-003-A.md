# WO-ITEM-06-003-A query summary byte ceiling correction

> 这是 accepted WO-ITEM-06-003 的窄 owner correction：把filter与summary codec配置上限拆开，只允许summary canonical bytes声明到524288。它不改变filter、cursor、raw-page、sort、query fingerprint或Store ownership。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-06` / `ACT-ITEM-06-003-A` |
| Design anchor / revision | `admin-query-summary-bound-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 唯一前置 | `WO-ITEM-06-003` 已 `done / accepted` |

**完成状态：`ready / done`。** exact两文件correction已实现并通过focused 9/9、strict TypeScript、scoped whitespace及独立代码复审。filter ceiling保持65536，summary ceiling独立放宽到524288；fixture、query fingerprint、cursor与raw-page语义未变。

## 1. 功能与目标

ITEM-05 Contract definition codec合法接受最多524288 canonical bytes，Contract list summary又必须携带完整canonical definition及metadata，因此summary registration需要声明`maxCanonicalSummaryBytes=524288`。accepted ITEM-06 query owner当前拒绝任何summary max大于65536，迫使consumer截断、降级或违反自身Contract。

本correction冻结两个独立范围：

```text
maxCanonicalFilterBytes  = integer 1..65536
maxCanonicalSummaryBytes = integer 1..524288
```

只扩大registration descriptor可声明的summary ceiling。filter、query identity、single raw page、sparse/empty continuation、Host cursor与safe-copy/canonical double-encode行为完全不变。

## 2. 必要背景与系统边界

accepted query owner已经实现safe copy、double canonicalization、one raw page与opaque cursor；缺口只是registration descriptor把两种不同用途的byte ceiling共用65536 hard cap。Contract summary需要容纳完整definition，但filter没有同样需求，因此只允许owner拆分上限。

## 3. 架构位置与调用链

```text
domain query codec (fixed filter/summary bounds)
→ createAdminQueryService
→ AtomicStore.list one fixed raw page
→ skip tombstones / matches / projectSummary
→ bounded safe copy
→ canonicalSummaryBytes twice + equality/ceiling check
→ detached frozen StablePage
```

- ITEM-06仍唯一拥有generic descriptor validation、safe copy和canonical-byte enforcement。
- Domain registration仍唯一拥有typed Summary shape、summary schema version与projection。
- Host仍唯一拥有raw page order、snapshot digest与opaque cursor。
- 不允许consumer把definition截断、把正文移到error/cursor，或建立overscan/refill/second query owner。

## 4. 技术逻辑

`AdminQueryCodec` TypeScript surface与descriptor key set不变。`prepareQueryCodec`必须分别验证两个max；不能复用一个common constant让filter随summary一起放宽。

summary projected value仍须通过既有bounded safe-value copy；`canonicalSummaryBytes`仍exact调用两次，两个detached `Uint8Array`必须byte-identical、长度`1..codec.maxCanonicalSummaryBytes`。descriptor声明524288不豁免既有plain graph、depth/node、prototype、cycle、accessor/Proxy、finite number或detached-copy约束。callback throw、unsafe graph、non-Uint8Array、empty/oversize或两次bytes不等仍为fresh `CONTRACT_MISMATCH`，不返回partial page。

`filterDigest`、`sortDigest`、`queryFingerprint` preimage不增加max字段；filter/schema/sort/owner facts不变。summary max只校验projection output，不由Host cursor签发/消费，因此不改cursor或Store schema。summary schema的语义变化仍须由domain递增`summarySchemaVersion`；本correction本身不改变任何domain summary shape。

## 5. Contract

### CTR-ITEM-06-004

- **Surface：** `AdminQueryCodec` key set与method signatures不变；filter/summary max仍是registration-fixed integer。
- **输入 / 输出：** filter上限65536，summary上限524288；projection成功仍返回detached frozen one-raw-page result。
- **稳定错误：** descriptor或canonical bytes越界为`CONTRACT_MISMATCH`；不返回partial page、不自动replay cursor。
- **Mock / 消费方：** 原9-case focused test与typed domain codecs消费；Contract Admin是首个524288 summary consumer。
- **版本：** query/cursor/stored-record schema继续version 1；summary shape变化仍由domain `summarySchemaVersion`拥有。

## 6. 行为与边界

### Exact implementation allowlist

只允许修改：

- `packages/sdk/src/kernel/admin/queries.ts`
- `packages/sdk/test/item-06/query-cursor.test.ts`

`packages/sdk/test/fixtures/item-06/cursor-windows-v1.json`逐字不改；不修改mutation/delete/freeze/conformance source、domain consumer、Host/Store、package export/API Report/config/docs。若实现需要新cursor字段、query preimage/schema或第三文件，立即停止回到Contract review。

## 7. 验收

保持现有9个top-level focused CASE与fixture row集合不变，在既有codec/boundary CASE内增加test-local deterministic summary：

- descriptor `maxCanonicalFilterBytes=65536,maxCanonicalSummaryBytes=524288` accepted；canonical summary exact 524288 bytes成功返回且detached/frozen page事实保持；
- canonical summary 524289 bytes在projection后以`CONTRACT_MISMATCH`关闭，不返回partial item/page；
- descriptor summary max 524289在任何Store call前`CONTRACT_MISMATCH`；
- descriptor filter max 65537仍在任何Store call前`CONTRACT_MISMATCH`，证明filter没有被误放宽；
- 65536以下既有fixture、one-page sparse/empty、cursor/error/redaction assertions逐字继续通过。

全部命令`cwd=/Users/yijunwang/code/prologue`、expected exit 0：

```text
["node","node_modules/vitest/vitest.mjs","run","--no-cache",
 "packages/sdk/test/item-06/query-cursor.test.ts"]

["node","node_modules/typescript/bin/tsc",
 "--noEmit","--pretty","false","--strict","--noUncheckedIndexedAccess",
 "--exactOptionalPropertyTypes","--useUnknownInCatchVariables",
 "--verbatimModuleSyntax","--isolatedModules","--noEmitOnError",
 "--forceConsistentCasingInFileNames","--skipLibCheck","false",
 "--target","ES2024","--module","NodeNext","--moduleResolution","NodeNext",
 "--lib","ES2024,DOM,DOM.Iterable","--types","node,vitest","--resolveJsonModule",
 "packages/sdk/src/kernel/admin/queries.ts",
 "packages/sdk/test/item-06/query-cursor.test.ts"]

["git","diff","--check","--",
 "packages/sdk/src/kernel/admin/queries.ts",
 "packages/sdk/test/item-06/query-cursor.test.ts"]
```

Definition of Done：actual diff恰好两文件；filter/summary upper bound精确分离；524288 accepted、524289 rejected、filter 65537仍rejected；9-case focused、strict tsc、scoped diff-check全绿；fixture/query preimage/cursor/raw-page语义零改；未决项为无。

## 8. 失败与恢复

- correction accepted前，声明524288的合法Contract query codec仍在service factory失败；consumer不得临时降为65536、截断definition或复制generic query implementation。
- list在Store响应后若summary codec违约，仍按原Contract不返回partial page；cursor不得自动replay。
- handoff只报告两文件diff、三条direct gate、fixture零改与未决项；不创建checksum/evidence/spec/model绑定或修改domain consumer。

## 9. 开工顺序

1. 确认页首仍为`ready / ready`且WO-003 source accepted。
2. 只拆开descriptor max validation；不动filter/cursor/preimage/page algorithm。
3. 在既有9 CASE内补boundary subcase，不改fixture。
4. 依次运行三条direct gate并做scoped diff；成功后由owner复审签收。

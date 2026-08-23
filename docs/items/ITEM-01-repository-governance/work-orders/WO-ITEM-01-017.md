# WO-ITEM-01-017 Restore the JIT documentation gate

> 本 WO 是文档治理 correction 的唯一需求书。它恢复 `check-docs` 的诚实阻塞能力，不改产品、bootstrap、Vitest 配置、release artifact 或 roadmap。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-01` / `ACT-ITEM-01-017` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `governance correction` / `M1` |
| 直接前置 | current `AGENTS.md` JIT WO lifecycle；无产品实现前置 |
| 后继 | CI、全部引用 `node scripts/check-docs.mjs` 的 Work Order |
| 迁移分类 | `全新实现`：修正 Prologue current governance semantics；不复制 Adeptify 或第三方源码，vendor-in=`0` |
| 冻结设计版本 | ITEM-01 plan `1.0.0-rc.31`、contract `1.0.0-rc.31`、behavior `1.0.0-rc.25` |
| 完成等级 | `功能可用`：本 WO 的 lifecycle、suffix、link 与 current/history ownership 语义完成并由 focused regression 固定；全仓门仍会对并发新增且不合规的 active WO fail closed |

## 1. 功能与目标

恢复当前常态红灯的文档门，同时保留真正应该阻塞开发的检查：

1. 接受仓库已合法使用的 uppercase/alphanumeric 长后缀与多段后缀，如 `AA`、`E2`、`DELETE-B`；仍拒绝 lowercase、空段和非 alphanumeric 后缀。
2. 对每份 WO 先解析页首设计/执行状态，后文历史 revision 状态不覆盖页首。只有 `ready + ready|implementing|verifying` 是当前可执行态，并强制现代九章、无设计占位和至少一份精确 CTR 五字段。
3. `incomplete/blocked` 可保留稳定目标、owner、blocker与退出条件；`ready/blocked` 可保留冻结但尚不可执行的设计；历史 `ready/done` 不批量回填后来出现的模板。
4. 全部 WO 仍必须被对应 Item README 链接；状态组合、当前事实源链接、current governance 退役结构、36 Item、303 requirement counts 与 ITEM-23→32 映射仍 fail closed。
5. 修复 ITEM-05 README 两条真实跨 Item 坏链接。历史 accepted WO 与 ox 审计正文中的旧流程描述保留原意，不被 scanner 误认成 current truth。

## 2. 必要背景与系统边界

变更前 `check-docs` 对 1311 份 WO 无条件应用现代九章，并对所有 `design=ready` 文档要求 exact Contract；同时文件名只接受单字母后缀，generic retired-process scanner遍历全部历史与审计 Markdown。2026-08-24 基线 `/tmp/prologue-check-docs-current.txt` 有 813 行；并发新增合法 WO 后 live run 为 824 行。已核对的原始分类为：385 个长后缀文件名假阳性、310 个历史/blocked/done WO 的章节追溯、60 个非当前可执行态 exact Contract 假阳性、51 个相同范围 Contract 字段假阳性、2 个 ITEM-05 README 真坏链接、2 个历史/审计退休词误归属。

非目标：不修改历史 WO 正文/状态，不改各 Item README 状态投影（ITEM-01 新 WO 登记与 ITEM-05 两条链接除外），不改 roadmap、requirements、architecture、ox disposition、bootstrap、release scripts、Vitest 配置或产品代码；不新增 warning 模式、配置文件、第二状态库或审计产物。

## 3. 架构位置与调用链

```text
repository Markdown
→ check-docs filename + Item README ownership
→ primary lifecycle parse
   ├─ ready + ready|implementing|verifying
   │  → nine sections + no placeholder + exact CTR five fields
   └─ blocked/incomplete/done
      → status-combination validation only
→ current fact-source retired-token + link validation
→ 36 Item / 303 requirement / migration mapping gates
→ DOCS_VALID or bounded repository-relative DOCS_INVALID lines
```

`scripts/check-docs.mjs` 是唯一实现 owner。focused Vitest 只消费其 pure inspection seam；测试不能复制 production regex 或按期望结果分派。审计目录提供历史诊断，不进入 current fact-source owner set。

## 4. 技术逻辑

文件名 grammar 固定为 `^WO-ITEM-\d{2}-\d{3}(?:-[A-Z0-9]+)*$`。设计状态 exact union 为 `ready|incomplete`，执行状态 exact union 为 `ready|blocked|implementing|verifying|done`；页首第一组状态必须合法，后文历史 revision 表可保留。`incomplete` 只能配 `blocked`，任一可执行执行态必须配 `ready`。

结构/Contract gate 的 predicate 恰为 `design === "ready" && execution ∈ {ready, implementing, verifying}`。它仍检查九个 canonical heading、`待设计：|缺少逐任务` 占位、`## 5. Contract` 内至少一个 `### CTR-ITEM-\d{2}-\d{3}`，以及每个 block 的 `Surface / 输入输出 / 稳定错误 / Mock消费方 / 版本` 五字段。`done` 只表达历史完成记录；不以现代模板重判旧 accepted 结论。

generic retired-process token只扫描 AGENTS/root README、docs/product、docs/items入口、各 Item README/plan/contract/behavior、ITEM-01 roadmap及全部 `execution != done` 的 current WO。链接扫描覆盖这些 current fact source和全部 README。`done` WO与审计正文属于 history，不进入 generic current-doc scan。current-governance 专用 retired token closed list、目录/Item/requirement/migration gates保持原实现。输出仍不含正文、绝对路径或机器状态。

允许修改：

```text
scripts/check-docs.mjs
packages/sdk/test/governance/check-docs.test.ts
docs/items/ITEM-01-repository-governance/README.md
docs/items/ITEM-01-repository-governance/plan.md
docs/items/ITEM-01-repository-governance/contract.md
docs/items/ITEM-01-repository-governance/behavior.md
docs/items/ITEM-01-repository-governance/work-orders/WO-ITEM-01-017.md
docs/items/ITEM-05-contract-product-function/README.md
```

禁止修改 roadmap、ox files、其他 Item WO/状态、production source、bootstrap/release、package/lock或测试配置。

## 5. Contract

### CTR-ITEM-01-034

**Surface：** build-time internal `scripts/check-docs.mjs` 与 pure `inspectWorkOrderDocument(id, markdown)`；无 public SDK export。

**输入 / 输出：** Work Order ID/Markdown、Item README和current fact sources → immutable inspection `{design,execution,executable,current,issues}`；`current` exact 为 `execution !== "done"`，因此 malformed/blocked/incomplete/current executable 都保持 fail-closed current scan，只有合法 `done` 是 history；CLI聚合为 `DOCS_VALID ...` exit 0或repository-relative `DOCS_INVALID` exit 1。

**稳定错误：** invalid filename；缺失/非法页首状态；`incomplete` 非 blocked；可执行态设计非 ready；可执行九章/占位/CTR五字段缺口；README归属、current links/retired structures、Item/requirement/migration invariant失败。

**Mock / 消费方：** focused in-memory Markdown matrix；真实消费者为本地开发、CI和各 WO docs gate。历史记录不作为 current process truth。

**版本：** internal semantic contract `1`；取消 active exact Contract、当前链接或治理退役检查为 breaking governance change。

## 6. 行为与边界

- 相同 immutable tree 重复运行产生相同 verdict/count/findings；无写入、缓存、时间、网络或外部进程依赖。
- filename、status、active structure、README/link/current governance 与 registry/count/mapping 按固定顺序累计，不能遇到第一族错误后跳过其他真实错误。
- audit/history ownership 只影响 retired-process 和链接扫描的 current scope，不豁免任何当前 Item design、README 或 active WO。
- malformed primary status fail closed；不能通过在后文添加一条合法历史状态掩盖非法页首行。
- N/A concurrency/recovery：read-only同步扫描无共享 mutable state；中断后从头重跑。rollback只回退本 WO scoped diff。
- N/A secret：报告只含repository-relative ref与稳定描述，不回显文件正文或绝对路径。

## 7. 验收

1. Focused test覆盖：无后缀、`AA`、`E2`、多段后缀合法；lowercase/空段非法；`ready/ready|implementing|verifying` 缺结构失败且完整CTR通过；`incomplete/blocked`、`ready/blocked`、`ready/done` 不追溯；非法页首状态与非法组合仍失败。
2. frozen 813-line baseline 中本 WO 负责的 suffix、lifecycle、Contract 与 historical-retired false positive 归零；当前 live run 若仍失败，只能来自本 allowlist 外、且被新语义正确识别的 active/current 文档，必须逐条报告，不能用过滤 stderr 或忽略 exit code达成假绿。
3. 两条 ITEM-05 README链接可从其真实 dirname resolve到 ITEM-03目标。
4. current governance retired-token closed list、36 Item、303 requirement counts和ITEM-23→32 migration mapping逻辑在diff中保留。
5. `node scripts/check-architecture.mjs --verify-only` 与 scoped `git diff --check` exit 0；diff只含§4 allowlist。

验证命令：

```text
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/governance/check-docs.test.ts
node scripts/check-docs.mjs --verify-only
node scripts/check-architecture.mjs --verify-only
git diff --check -- <§4 exact allowlist>
```

Definition of Done：focused、architecture 与 scoped diff门通过；frozen baseline中本WO负责的false positive归零；live docs门若只剩allowlist外并发active/current文档的真实错误，则精确handoff给其owner，不越界代改；没有历史批量回填、roadmap/ox/产品改动、删门或常绿特判；不提交commit。

## 8. 失败与恢复

若 lifecycle parser 不能识别页首主状态，或修改后仍有错误，先按 filename/status/section/Contract/link/retired分类定位，不追加 path-specific allowlist。若真实 current executable WO缺 modern Contract，应修 owner WO或报告 blocker，不能扩展 history豁免；若历史文档重新成为 current事实源，必须显式加入current set并接受同一门。

脚本与docs patch中断不会留下durable partial state；重跑focused与全仓门即可恢复判断。测试失败只回退本WO allowlist，不触碰并发产品改动。发现需要修改roadmap、requirements、其他 Item状态或生产代码时停止，交主 Session裁决。

## 9. 开工顺序

1. 复核 AGENTS JIT规则、ITEM-01设计、813行基线和ox P5/D1-D3，冻结本WO与CTR/BEH。
2. 先提取pure lifecycle inspection并补focused negative matrix，再切换主扫描的filename、status-first与active predicate。
3. 分离current fact source与history/audit ownership，修ITEM-05两条真实链接，保留专用current-governance检查。
4. 跑focused、全仓docs、architecture与scoped diff；对实际diff逐条核对allowlist和DoD。
5. 向主 Session提交错误数前后、规则差异、命令结果与剩余风险；不commit、不改roadmap/ox disposition。

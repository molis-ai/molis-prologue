# WO-ITEM-35-006 技术任务书

> 本文件是这个 Work Order 的唯一开工入口。Schema、official content refs、provenance/license与canonical bytes未冻结，当前不得编造“官方包”。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-35` / `ACT-ITEM-35-006` |
| 主题 | P1 official `coding` / `research` sample pack bytes |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 | `P1`（`SCEN-05` P0 security gate） |

## 当前结论

仓库没有 ITEM-35 fixtures或可引用的accepted Skill/Character/strategy/prompt/memory exact refs。若现在写 sample，只能伪造 foreign identity或绑定未冻结 draft字段，也无法计算 Contract认可的content digest。`data-analysis`是可选扩展示例，不得被拿来替代必需的 coding/research pair。

**解除阻塞的精确条件：** WO-001–005 accepted；ITEM-20/18/01/09/11/19（以及样例实际启用的其他域）交付accepted exact refs或accepted inert draft安装路径；产品owner确认样例内容/provenance/license；ITEM-35冻结fixture byte format和digest。

## 1. 功能与目标

交付至少两个同构、可校验、可解释的官方结构样例：`coding`与`research`。二者必须证明场景差异不只来自Skill文本：至少在execution profile、Character Fleet/每角色Skill Set、Plan config、prompt/memory/start defaults中的一个非Skill维度存在可观察差异，同时安全硬边界完全相同。

若样例声称multi-role，每个样例至少两个角色，且planner与builder/researcher的Skill Set不同；共享Skill必须在每个角色显式声明，不能自动传播。

## 2. 必要背景与系统边界

- 样例是versioned inert data，不是产品UI、IDE shell、科研工作台、market listing或运行时代码。
- `coding`/`research`不是closed enum；App自定义`data-analysis`或其他pack无需改SDK内核。
- 样例不能携带secret、credential/path、handler、script、root grant、hard-deny例外或关闭system-tooling的字段。
- 样例只引用owner accepted exact refs，或走manifest明确支持且owner接受的draft prepare路径；不得写假 revision/hash。
- Plan只配置 planner、ingestion preference、plan-first/Exit Plan expectation；不内嵌第二Board状态机。
- 所有展示文案是bounded safe metadata；长材料使用 ResultResource ref且需来源/许可。

## 3. 架构位置与调用链

```text
version-controlled official sample bytes
  → WO-001 production codec + digest
  → WO-003 inspect/prepare（与第三方包同一路径）
  → WO-004 explicit accept/enable
  → WO-005 explain diff
  → App选择 exact pack/Character启动已有 Agent/Plan路径
```

样例无特权 parser、内置 enable、特殊 fallback或安全豁免；它们必须与第三方/app-defined pack走同一 production path。

## 4. 技术逻辑

### 两个样例必须保持的结构同构

| Section | coding | research | Oracle |
|---|---|---|---|
| identity/requires/provenance | exact且独立version/digest | exact且独立version/digest | 同schema、不同content digest |
| execution profile | accepted coding-oriented选择 | accepted research-oriented选择 | 非Skill差异可解释 |
| Character Fleet | planner + builder/reviewer候选 | planner + researcher/reviewer候选 | 每包≥2成员；roles唯一 |
| per-role Skill Set | planner与执行角色不同 | planner与research角色不同 | 不自动union |
| Plan config | planner role、ingest ref/profile、plan-first | 同字段类，值可不同 | 复用A-07/A-08/A-08b |
| prompt/memory/start | 至少一个安全差异 | 至少一个安全差异 | 不扩大Host/Policy ceiling |
| contributions | owner accepted refs/drafts | owner accepted refs/drafts | 无executable payload |

### Exact bytes冻结前必须回答

- 使用JSON还是其他唯一wire；换行、UTF-8、key order、trailing newline与digest preimage。
- 每个foreign ref/draft的accepted owner/version/fingerprint与license/provenance。
- displayName/description是否属于official bytes，及其国际化/版本策略。
- 样例是否默认plan-first、Exit Plan requirement能否显式为false；安全默认不得被样例放宽。
- official sample是在test fixture、public data export还是独立package；当前 owner未冻结。

### 候选未来 write allowlist（不是当前授权）

- `packages/sdk/test/fixtures/item-35/coding.pack.v1.json`
- `packages/sdk/test/fixtures/item-35/research.pack.v1.json`
- `packages/sdk/test/fixtures/item-35/official-pack-oracle.v1.json`
- `packages/sdk/test/item-35/official-packs.test.ts`

可选 `data-analysis` 只有在上述两包accepted后另行加入exact allowlist；不能在本 WO偷偷创建 production content registry。

### 永久 denylist

- `packages/sdk/src/**` production runtime/owner registries（本任务只交付样例bytes/test）
- foreign Item source、product UI/brand shell、market/catalog account/ranking/publish API
- secrets、credentials、absolute paths、handlers/scripts、package lifecycle code
- package/export/lock、`node_modules`、product docs、其他 Item docs

## 5. Contract

### CTR-ITEM-35-006-SAMPLE（待闭合）

- **Surface：** official inert sample bytes + immutable fixture oracle；是否public export尚待 owner cut。
- **输入 / 输出：** exact checked-in bytes → WO-001 manifest/digest → WO-005 safe explain；当前foreign refs与canonical bytes未冻结，故不能创建。
- **稳定错误：** 样例与普通包共用 `SCENARIO_PACK_INVALID_MANIFEST`、`SCENARIO_PACK_REQUIREMENT_UNAVAILABLE`、`SCENARIO_PACK_HARD_BOUNDARY_VIOLATION`；没有“official bypass”错误或fallback。
- **Mock / 消费方：** WO-007/TestKit、App示例与contract tests；Mock仍走production codec/lifecycle。
- **版本：** sample semantic version独立于schemaVersion；任何bytes/content/ref变化必须新digest，breaking scene behavior需新major。

### Sample truth invariant

测试必须从tracked sample bytes解析每一行并驱动production codec/inspect/explain；不得把预期对象复制进test后只比较其自身，也不得仅断言文件存在或packId。

## 6. 行为与边界

| 类别 | 场景 | 必须观察到的结果 |
|---|---|---|
| 正向 | coding与research逐字节解析 | 同schema成功、digest不同、所有oracle rows被消费 |
| 差异 | 相同表面任务下explain | 至少一个非Skill section差异 + Fleet per-role差异可见 |
| 负向 | 每个sample一处ref/version/digest/role变异 | production validator/prepare稳定拒绝 |
| 边界 | 样例bytes/roles/skills/diff rows在max/`+1` | 与普通包同bounds，无official豁免 |
| 恢复 | 样例来源ref不可用/disabled | prepare unavailable、enable=0；不fallback到同名latest |
| 并发 | 样例ref在prepare后更新 | old intent stale；必须重新prepare，不silent更新 |
| 安全 | hard deny/system-tooling/Exit Plan/secret mutants | 全部fail closed；Host/foreign mutation=0 |
| 扩展 | app-defined `data-analysis`同schema | 不需修改packId enum或SDK parser |

## 7. 验收

### 验收矩阵

- `CASE-001`：tracked coding/research bytes、digest与逐row consumption。
- `CASE-002`：每包≥2角色、role closure、per-role Skill isolation。
- `CASE-003`：非Skill execution/Plan/prompt/memory/start difference。
- `CASE-004`：foreign exact ref availability与no-latest mutation。
- `CASE-005`：hard-boundary、secret/path/handler、bounds adversarial mutants。
- `CASE-006`：App-defined新packId通过同codec，不改official fixture truth。

### 当前可运行的设计校验

```sh
node scripts/check-docs.mjs
```

### 解锁后必跑的直接 argv

```sh
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-35/official-packs.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --types node,vitest --skipLibCheck false packages/sdk/test/item-35/official-packs.test.ts
node scripts/check-architecture.mjs --verify-only
node scripts/check-architecture.mjs --verify-only --json
```

上述fixture/test路径当前不存在；未解锁时不得创建占位bytes来让命令变绿。

### Definition of Done

- [ ] schema/foreign refs/provenance/license/canonical bytes与fixture owner已accepted并exact pinned。
- [ ] 两包逐row真实驱动同一 production path，结构同构且非Skill/Fleet差异有证明。
- [ ] hard-boundary、bounds、drift、no-latest、redaction mutants全部被杀。
- [ ] 向 WO-007 handoff exact sample vectors；若public exposure需要WO-008/ITEM-01另行授权。

## 8. 失败与恢复

- 任一 exact ref/content/provenance/license未冻结：保持blocked，不写“临时官方”数据。
- 样例失效返回普通unavailable/validation；不得在Runtime内替换同名latest或内建 fallback。
- 样例bytes变更必须重算digest并review oracle；不能只更新expected hash掩盖行为漂移。
- 若样例需要专有执行通道、品牌UI、secret、root grant或安全例外，停止并回产品/Contract review。

## 9. 开工顺序

1. WO-001–005 accepted并提供production codec/inspect/explain。
2. Foreign owners接受样例所需refs/drafts；内容owner确认license/provenance与exact bytes。
3. ITEM-35冻结sample location/wire/digests并把候选路径改为exact allowlist、状态改为 `ready/ready`。
4. 先写oracle与mutation matrix，再增量加入coding/research bytes；运行 §7。
5. Accepted samples交给 WO-007；public exposure仅由 WO-008 + ITEM-01 cut决定。

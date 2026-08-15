# WO-ITEM-04-001-B — Session Domain inventory gate correction

> 这是 accepted `WO-ITEM-04-001-A` 的最窄 test-owner correction。它只修正 source-conformance oracle 把“两份已接受 source 的 exact import contract”误当成“整个 Domain 目录永远只能有两份文件”的冲突；不改变任何产品、Domain、fixture、Contract 或 Behavior 语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-04` / `ACT-ITEM-04-001-B` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| Contract / Behavior | `CTR-ITEM-04-001`、`CTR-ITEM-04-002`；`BEH-ITEM-04-002` |
| 设计基线 | ITEM-04 `1.0.0-rc.9` / source-conformance oracle correction `1` |
| 已完成直接前置 | `WO-ITEM-04-001-A` `done/accepted`；`WO-ITEM-04-003` exact五文件candidate已存在并可运行 |
| 直接后继 | `WO-ITEM-04-003` integrated acceptance；随后 `WO-ITEM-04-004` |
| 迁移分类 | `correction`；无Adeptify源码迁移或vendor登记 |

**最终裁决：`ready / done / accepted`。** exact一文件修正、Session Domain `21/21`、source-conformance strict TypeScript、WO-ITEM-04-003四门与独立Sol合并终验全部通过，Blocker/P1/P2=`0/0/0`。

## 1. 功能与目标

保持 accepted Session Domain source-conformance 的两层语义，同时允许后续合法 Domain source 出现：

- `FX-ITEM-04-016` 的两行 import oracle继续逐行 exact验证 `operation-ref.ts` 与 `session.ts` 的 accepted kernel type imports。
- `packages/sdk/src/session/domain/**` 当前和未来发现的每一份 `.ts` source继续接受 `/host/`、`/storage/`、`/adapters/`、`/providers/`、`/ports/`、`/application/` forbidden dependency scan。
- 删除“Domain目录完整文件清单必须exact等于fixture两行”的错误耦合；fixture只描述其拥有的两份source事实，不再冒充目录registry。
- 在原 `[AMENDMENT-03]` 内增加一个最小synthetic forbidden-import负向proof，证明实际使用的判定谓词没有被改成恒false；不增加新fixture、`it` case或矩阵。

用户结果是：WO003合法增加 `attempt.ts`、`operation.ts`、`transitions.ts` 后，Session source-conformance仍能阻止越层依赖，但不会因目录文件数量变化而误报。

### 1.1 背景与问题证据

accepted test当前先递归扫描整个 Domain root，得到五份source；随后却执行：

```ts
expect(records.map((record) => record.source)).toEqual(
  fixture.imports.map((row) => row.source),
);
```

`FX-ITEM-04-016.imports` 按其accepted contract恰好只有 `operation-ref.ts` 与 `session.ts` 两行，因此WO003三份合法Domain source使 `[AMENDMENT-03]` 失败；其余20个Session Domain tests通过。失败证明是旧test inventory ownership过宽，不是WO003 aggregate语义或forbidden-edge失败。

### 1.2 非目标

- 不修改 `FX-ITEM-04-016`，不把WO003三份source加入其两行import contract。
- 不修改 `session.ts`、`operation-ref.ts`、WO003 exact五文件或任何产品代码。
- 不改变 kernel-only import要求、forbidden segment集合、proof cases、Session/Operation API、state、error、validator或projection。
- 不新增通用architecture scanner、fixture registry、目录manifest、测试矩阵、snapshot或evidence目录。
- 不更新roadmap、其他Item、package/API Report、Rust或迁移登记。

## 2. 必要背景与系统边界

本任务没有external source blocker。执行只依赖：

1. `WO-ITEM-04-001-A` 已 `done/accepted`，其 `session-domain.test.ts`、`FX-ITEM-04-016`、`session.ts` 与 `operation-ref.ts` 是current source owner。
2. WO003 exact五文件candidate已存在；其中三份新Domain source使旧inventory equality稳定复现失败，focused 36-case、operation-ref、strict tsc与其scoped diff gate可独立运行。
3. `FX-ITEM-04-016` 两行只拥有accepted source import事实；Domain目录发现结果由test运行时扫描拥有，二者不是同一registry。

边界固定为：

```text
FX-ITEM-04-016 two accepted import rows
  └─ exact import assertion for operation-ref.ts + session.ts

session/domain/**/*.ts discovered at test runtime
  └─ every discovered module specifier checked against all forbidden segments
```

本任务不生产或消费Runtime、Host、repository、network、Clock、secret、owner数据或业务状态。

## 3. 架构位置与调用链

```text
reviewer / CI
→ session-domain.test.ts [AMENDMENT-03]
→ load accepted FX-ITEM-04-016
→ recursively scan current session/domain/**/*.ts
→ assert two fixture sources present + exact kernel imports
→ assert every discovered source has zero forbidden dependency
→ test verdict only
```

| Owner | 生产事实 | 消费方 |
|---|---|---|
| `FX-ITEM-04-016` | 两份accepted source的exact kernel import rows与forbidden segment literals | `[AMENDMENT-03]` |
| Domain runtime scanner | current目录全部`.ts` source records | global forbidden-edge loop |
| `session-domain.test.ts` | source-conformance test verdict | reviewer / CI / WO003 integrated acceptance |

测试不得把fixture两行扩展成目录inventory，也不得只扫描fixture列出的两份source而漏掉新增Domain文件。

## 4. 技术逻辑

只在现有 `[AMENDMENT-03]` 内完成以下控制顺序：

1. 原样load并closed-validate `FX-ITEM-04-016`。
2. 原样递归扫描整个 `packages/sdk/src/session/domain`，保留现有code-unit稳定排序和TypeScript parse检查。
3. 对fixture每一行调用现有 `sourceRecord(records, row.source)`；missing或duplicate source仍使test失败。不得比较`records`完整source数组与fixture数组相等。
4. 对fixture两行继续逐字执行现有 `typeOnlyImportedNames(...).toEqual(row.typeNames)`；保留 `operation-ref.ts` first import和`session.ts` proof/export的后续specific assertions。
5. 对 `records` 的每一份source、每一个 `allModuleSpecifiers` result执行全部 `fixture.forbiddenDependencySegments` 检查。新增source自动进入同一循环，不能有exemption。
6. 在同一个 `[AMENDMENT-03]` 内构造一份不写盘的minimal synthetic TypeScript source，含一个命中现有forbidden segment的import；用与第5步相同predicate断言其被识别。该proof只验证deny predicate，不增加production source、fixture row或case matrix。

### 4.1 不变量

- fixture two-row exactness保持不变：row数量、source、moduleSpecifier、typeNames与parser均不改。
- actual Domain scan coverage只可保持或扩大；新增source不能因不在fixture imports中而跳过forbidden-edge检查。
- negative proof与actual scan复用同一个forbidden predicate，禁止复制一份只为测试通过的平行判定。
- test correction不读取getter/执行被扫描source，也不resolve/import module；只解析source text并检查module specifier。
- 不新增skip/todo/only，不改变其余20个Session Domain tests。

## 5. Contract

### 5.1 Contract 六要素

| Surface | Input | Output | Stable failure | Mock / consumer | Version |
|---|---|---|---|---|---|
| `[AMENDMENT-03]` source-conformance oracle | accepted `FX-ITEM-04-016` + current Domain `.ts` records | Vitest pass/fail；无产品输出 | fixture source missing/import drift、任一current source命中forbidden segment或synthetic deny proof失效时test失败 | direct Vitest；reviewer / CI / WO003 acceptance | oracle correction 1；产品schema/API版本不变 |

### CTR-ITEM-04-001

- **Surface：** 仅修订 `packages/sdk/test/item-04/session-domain.test.ts` 内accepted source-conformance oracle；production Contract不变。
- **输入 / 输出：** `FX-ITEM-04-016` 的 `session.ts` accepted import row与current完整Domain目录source records进入同一个AMENDMENT-03；输出只有source-conformance test verdict，不产生Session record或snapshot。
- **稳定错误：** 不新增或改变任何SDK error。测试失败必须能区分fixture source/import drift、actual forbidden edge与synthetic deny predicate失效，不回显业务正文或secret。
- **Mock / 消费方：** synthetic source只证明Session Domain deny predicate；不能证明production Host安全或架构本身。真实消费者是reviewer、CI及WO003 integrated acceptance。
- **版本：** source-conformance oracle correction `1`；`FX-ITEM-04-016`与Session core schema版本不变。

### CTR-ITEM-04-002

- **Surface：** 仅修订同一 `[AMENDMENT-03]` 对accepted `operation-ref.ts` import row和新增Operation/Attempt Domain files的source scan；Operation/Attempt production Contract不变。
- **输入 / 输出：** `FX-ITEM-04-016` 的 `operation-ref.ts` accepted import row继续exact验证；`attempt.ts`、`operation.ts`、`transitions.ts`及未来发现的Domain `.ts` 只进入global forbidden-edge loop；输出只有test verdict。
- **稳定错误：** 不新增或改变Operation SDK error。fixture source missing/import drift、任一Domain source forbidden edge或synthetic predicate失效均使test失败；不把合法目录扩展映射成产品error。
- **Mock / 消费方：** local synthetic forbidden import是单个deny-oracle，不是状态矩阵；真实消费者是WO003 reviewer、CI和后继WO004开工门。
- **版本：** source-conformance oracle correction `1`；Operation ref grammar/verdict与Operation/Attempt aggregate schema `1`不变。

这不是Contract/Behavior语义修订：`BEH-ITEM-04-002` 已要求整个production Domain root零Host/Port/Adapter/Storage/Application edge；本任务只修正测试如何持续验证该既有语义。

## 6. 行为与边界

- **正向：** 目录含accepted两份source和WO003三份合法Domain source时，fixture exact imports与五份source forbidden scan都通过。
- **负向：** 任意被扫描source出现一个forbidden module specifier即失败；synthetic forbidden import必须被同一predicate命中。
- **边界：** fixture source missing仍失败；新增合法Domain source无需修改fixture即可被扫描；non-`.ts`与目录由现有scanner规则处理，不扩大本WO。
- **并发：** test只读当前工作树；不加锁、不写缓存。共享树变化由一次test运行的filesystem snapshot自然反映，未要求分布式一致性。
- **失败 / 恢复：** assertion前无产品写入；修正失败可只回退本test文件。不得用fixture扩容、scanner exemption或skip恢复绿色。
- **安全：** 不执行被扫描source；错误只含repo-relative source/module信息，不读取绝对业务路径、正文、凭据或环境secret。

### 6.1 Exact执行allowlist

执行者唯一允许修改：

```text
packages/sdk/test/item-04/session-domain.test.ts
```

明确禁止修改：

```text
packages/sdk/test/fixtures/item-04/session-domain-source-conformance-v1.json
packages/sdk/src/session/domain/session.ts
packages/sdk/src/session/domain/operation-ref.ts
packages/sdk/src/session/domain/attempt.ts
packages/sdk/src/session/domain/operation.ts
packages/sdk/src/session/domain/transitions.ts
packages/sdk/test/fixtures/item-04/operation-attempt-transitions-v1.json
packages/sdk/test/item-04/operation-state.test.ts
```

以及其他product、fixture、test、docs、package、API、Rust与Item文件。若需要第二执行文件、改变fixture或豁免某个Domain source，立即停止并回到设计。

## 7. 验收

### 7.1 Focused oracle

不增加新`it` case或fixture matrix。现有 `[AMENDMENT-03]` 必须同时证明：

1. `FX-ITEM-04-016` 两份source均present且其kernel type imports exact。
2. current Domain root所有发现的`.ts` source均逐个执行forbidden dependency scan；至少包含candidate `attempt.ts`、`operation.ts`、`transitions.ts`。
3. 一个local synthetic forbidden import被实际predicate识别，证明新增source scan没有通过恒false或只扫fixture rows实现。
4. 其余20个Session Domain tests保持不变，总计exact `21/21`。

### 7.2 Direct validation argv

全部在`/Users/yijunwang/code/prologue`执行，network off，expected exit `0`：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/session-domain.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--pretty","false","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--noEmitOnError","--forceConsistentCasingInFileNames","--skipLibCheck","false","--target","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--lib","ES2024,DOM,DOM.Iterable","--types","node,vitest","packages/sdk/src/kernel/identity.ts","packages/sdk/src/session/domain/session.ts","packages/sdk/src/session/domain/operation-ref.ts","packages/sdk/test/item-04/session-domain.test.ts","packages/sdk/test/item-04/operation-ref.test.ts"]
```

WO003四门必须在同一current tree继续通过：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/operation-state.test.ts"]
```

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-04/operation-ref.test.ts"]
```

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/session/domain/operation-ref.ts","packages/sdk/src/session/domain/operation.ts","packages/sdk/src/session/domain/attempt.ts","packages/sdk/src/session/domain/transitions.ts","packages/sdk/test/item-04/operation-state.test.ts"]
```

```json
["git","diff","--check","--","packages/sdk/src/session/domain/operation.ts","packages/sdk/src/session/domain/attempt.ts","packages/sdk/src/session/domain/transitions.ts","packages/sdk/test/fixtures/item-04/operation-attempt-transitions-v1.json","packages/sdk/test/item-04/operation-state.test.ts"]
```

本WO exact一文件diff gate：

```json
["git","diff","--check","--","packages/sdk/test/item-04/session-domain.test.ts"]
```

### 7.3 Definition of Done

- [x] execution diff恰好一文件，fixture、production与WO003 exact五文件byte-identical。
- [x] 删除whole-directory与fixture two-row exact inventory equality；fixture两行present + exact import assertions保留。
- [x] all discovered Domain sources仍逐一接受完整forbidden segment scan，无exemption。
- [x] 原 `[AMENDMENT-03]` 内一个minimal synthetic negative proof命中同一predicate；无新matrix/fixture/`it`。
- [x] Session Domain exact `21/21`，source-conformance strict tsc、WO003四门与exact一文件diff gate全部exit `0`。

## 8. 失败与恢复

- 如果fixture两份accepted source缺失、import contract漂移或Domain出现真实forbidden edge，本WO不得把失败解释为inventory误报；保持red并交给对应source owner修复。
- 如果synthetic proof未命中，说明deny predicate被削弱；停止，不得删除proof、放宽segment或加exemption。
- 如果WO003任一direct gate失败，分别按WO003 owner修复；本correction不得修改其exact五文件。
- 如果exact一文件外出现执行diff，停止并移除越界变更；共享工作树其他已有改动不回滚、不stash、不clean。
- test-only修正没有durable product state、rollback、reconciliation或外部副作用；失败恢复只重跑current source上的direct gates。

## 9. 开工顺序

1. 核对 `WO-ITEM-04-001-A` accepted状态、current `FX-ITEM-04-016`与WO003 exact五文件candidate存在。
2. 只领取 `packages/sdk/test/item-04/session-domain.test.ts`。
3. 在原 `[AMENDMENT-03]` 删除exact inventory equality，改为fixture两份source逐行presence lookup。
4. 将forbidden dependency loop覆盖到全部`records`，保留两行exact import与后续operation/session specific assertions。
5. 在同一test内加入一个复用实际predicate的synthetic forbidden-import proof，不新增test/fixture/matrix。
6. 运行第7.2节全部direct argv；核对exact一文件scoped diff与禁止范围byte-identical。
7. 向WO003 reviewer交付绿色Session 21/21 + WO003四门；随后WO003可accepted并解锁WO004。

### 9.1 Terra handoff

最短Terra handoff：读取本WO和 `WO-ITEM-04-001-A` 的AMENDMENT-03意图；只改 `session-domain.test.ts`。保留fixture两行exact kernel imports，把forbidden-edge loop移到全部scanned Domain records，删除目录inventory equality，并在同一AMENDMENT-03加入一个synthetic forbidden import负向proof。跑Session 21/21、source-conformance tsc、WO003四门和exact一文件diff；不得改fixture、product或WO003 exact五文件。

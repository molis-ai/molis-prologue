# WO-ITEM-03-028 ModelCall application core 与 typed dependency boundary

> 本 WO 是 R-D Model 主链整理的第四份生产切片。它只移动已有ModelCall Application与canonical Tauri-facing ModelNetwork Host Port，并冻结当前六个调用角色；行为、public/Port产品Contract、状态机、安全、wire与恢复语义不变。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-03` / `ACT-ITEM-03-028` / `CTR-ITEM-03-084` |
| 设计修订 | `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收状态 | `accepted`；fresh scoped review Blocker/P1/P2=`0/0/0` |
| 优先级 / Milestone | `P0` / `R-D M2 mainline module-core consolidation` |
| 直接前置 | `WO-ITEM-03-010/027`、`WO-ITEM-04-023`均`done/accepted` |
| 后继 | 唯一ModelCall production integration WO；依§4.4 foreign Contract blocker关闭后再ready |
| 迁移分类 | `直接迁移 + dependency inversion`；复用现有source/tests，vendor copy=`0` |
| 风险等级 | `A`：Operation terminal、network三态与unknown recovery位于主链 |
| 完成等级 | `功能可用 / internal_implemented`；不声称production composition或package capability |

## 1. 功能与目标

当前`createModelCallV1`虽已具备prepare、dispatch、三态与terminal流程，但仍位于flat Application，并在函数内部重复声明六组`unknown` duck types。Tauri-facing network Port也留在flat `ports/`。这使真实composition无法在编译期看见依赖角色，也让Model core边界在主链处断开。

本刀建立可独立验收的ModelCall core：移动两条production source，新增唯一ModelCall dependency Port文件，全部真实consumer原子切换，旧路径删除无shim。用户可获得更清楚、可组装的source topology；对外能力和runtime行为完全不变。

## 2. 必要背景与系统边界

目标结构仅创建有真实production code的路径：

```text
packages/sdk/src/model/core/
├── application/call-model.ts
├── ports/model-call.ts
├── ports/model-network-host.ts
└── index.ts
```

删除`model/application/call-model.ts`与`model/ports/model-network-host-port.ts`。不创建空`extensions/public/testing`目录，不保留re-export、deprecated alias或旧deep-import compatibility。

非目标：不移动`model/domain/model-call.ts` option preflight；不移动prepared-call、network preparation/factory、usage、structured-output或result-resource实现；不改Tauri/Rust命令；不增加Runtime facade、package export或API Report；不解决foreign payload不兼容；不使用Memory/TestKit拼装production smoke。

## 3. 架构位置与调用链

```text
future public/composition
→ model/core/index.ts
→ core/application/call-model.ts
   → ModelCallOperationPort          → ITEM-04 Operation owner
   → ModelCallNetworkPort            → canonical ModelNetwork Host adapter
   → ModelCallResultResourcePort     → ITEM-04 ResultResource owner
   → ModelCallProviderTransitionPort → Provider adapter
   → ModelCallStructuredOutputPort   → Model structured-output owner
   → ModelCallUsageCommitPort        → Model usage owner
→ Operation/Attempt/result/usage receipts
```

Core只可依赖同一Model core、`kernel/core`及稳定Kernel ref seam。Host/Tauri与其他模块production consumer必须从`model/core/index.ts`或冻结的独立Port seam导入，不得deep-importcore子层；core不得反向读取Host、Session Application、adapter、public、testing、composition或extensions。

## 4. 技术逻辑

### 4.1 Typed dependency Ports

`core/ports/model-call.ts`具名声明六个角色及factory依赖对象。Operation Port精确列出`prepare/prepareAttempt/markDispatched/settleAttempt/markAttemptUnknown`和ModelCall实际发出/读取的anti-corruption DTO子集；它不是Operation entity、repository或service owner，production adapter后继必须证明与owner Contract兼容。Network Port的`execute`返回`ModelNetworkOpenResultV1`。ResultResource冻结当前call-side `{schemaVersion,resourceId} → {ref}`，Usage冻结`{schemaVersion,kind,attemptRef} → {ref,receiptDigest}`并带static assembly discriminator；compile-time negative必须证明真实owner services不能直接赋值。Provider transition与StructuredOutput只冻结本Application当前真实调用形状。

`createModelCallV1`仍接受`unknown`以保持hostile factory validation，并由现有closed reader把值窄化为这些interfaces。不得借类型化之名改变payload、添加默认、删除runtime validator、信任foreign返回或把opaque结果cast成已兼容的owner DTO。

### 4.2 行为基线

以下顺序和call count必须逐字保持：

1. `prepare(kind="model_call")`；非`applied`直接返回operation ref。
2. `prepareAttempt`后`markDispatched`；非`applied`不执行network。
3. `execute`返回`unknown`时只`markAttemptUnknown`；不得重发。
4. `known_not_dispatched`时settle fixed failed outcome。
5. `dispatched`时consume frames、adapter finalize、resource create、structured finalize、usage commit，最后completed settle。

Factory/start exact keys、digest/ref/id pattern、open三态、result/public open投影、错误和throw行为保持ACT-010现状。现有accepted fixture与tests仅更新路径/owner断言，不改expected bytes、caseId或行为oracle。

### 4.3 Network Port owner

`core/ports/model-network-host.ts`是Tauri-facing `ModelNetworkHostOperationV1`、route key、preparation snapshot、open result和`ModelNetworkHostPort`的唯一canonical declaration。`host/contract.ts`与`host/tauri/model-network.ts`改从`model/core/index.ts`消费。

现有`model/ports/network-host.ts`是另一套legacy preparation factory，本刀不扩大到其调用链；不得让ModelCall导入它。后继network consolidation必须删除或重命名重复抽象并证明唯一owner，不能在028静默合并两个不同Contract。

### 4.4 明确的production composition blocker

028不伪造success composition。唯一直接后继只有在以下owner事实冻结后才能`ready/ready`：

- canonical provider result到`ResultResourceCreateInput`的typed adapter Contract；
- provider usage observation到Usage commit input/source/idempotency的映射；
- Host/Runtime如何暴露并attachment canonical ModelNetwork Port；
- production ResultResource Store adapter；
- Resolution/provider prepare结果如何进入ModelCall start/execute input。

这些缺口不允许用`src/testing` memory、caller-supplied低层execute/state或新的第二DTO owner绕过。

### 4.5 修改范围

产品exact allowlist：

```text
packages/sdk/src/model/application/call-model.ts                 # 删除
packages/sdk/src/model/ports/model-network-host-port.ts          # 删除
packages/sdk/src/model/core/application/call-model.ts            # 新路径
packages/sdk/src/model/core/ports/model-call.ts                   # 新增
packages/sdk/src/model/core/ports/model-network-host.ts           # 新路径
packages/sdk/src/model/core/index.ts
packages/sdk/src/model/public/model-call-p0-api.ts
packages/sdk/src/host/contract.ts
packages/sdk/src/host/tauri/model-network.ts
```

测试exact allowlist：

```text
packages/sdk/test/item-03/model-call-dispatch.test.ts
packages/sdk/test/item-03/model-call-core.typecheck.ts
packages/sdk/test/item-03/model-call-p0-api.test.ts
packages/sdk/test/item-03/model-network-host-port.test.ts
packages/sdk/test/item-03/model-core-boundary.test.ts
packages/sdk/test/item-02/fault-host.contract.test.ts
packages/sdk/test/item-02/shared-kernel-type-owner.test.ts
```

以及本WO、Item README/plan/contract/behavior；roadmap只在accepted后由主Session更新。禁止修改fixture、package manifest、API Report baseline、Runtime capability、Rust/command、Operation/Resource/Usage/StructuredOutput实现或其他WO状态。

## 5. Contract

### CTR-ITEM-03-084

- **Surface：** `model/core/index.ts`显式导出ModelCall Application、六个Model-owned dependency interfaces与canonical Tauri-facing ModelNetwork Host Port；旧两条flat source删除无shim。
- **输入 / 输出：** `createModelCallV1/start`、factory/start keys、Operation payload、network三态、Resource/StructuredOutput/Usage顺序、terminal settle与result逐字段保持CTR-ITEM-03-004现状。
- **稳定错误：** 既有`MODEL_INPUT_INVALID`与foreign owner错误/throw语义不变；unknown不自动重放，topology或能力误报由architecture/capability gate拒绝。
- **Mock / 消费方：** scripted dispatch baseline、real Tauri Host factory consumer、Operation core type consumer和public type facade；testing Memory不作为production composition证据。
- **版本：** source topology revision`4`；ModelCall/network/Operation/Resource/Usage schema与package/API/runtime capability不变。

同时适用`CTR-ITEM-03-004`、`CTR-ITEM-04-002/003/005/007`。六个dependency interfaces是ModelCall consumer Port，不复制foreign entity/repository/service owner；若实现发现必须改变foreign input/output或terminal sequence，立即停止并先设计唯一后继integration Contract。

## 6. 行为与边界

适用`BEH-ITEM-03-005～008/012/049`。Factory root/start/open继续按既有closed data-key reader fail closed；dependency method discovery与foreign回执只保持历史已消费字段投影，不宣称全面accessor/Proxy/extra/symbol closure。Network unknown不自动重放；secret/raw body/path不进入error或event；Operation/ResultResource/Usage写owner各唯一。Runtime继续诚实报告ModelCall facade未装配，clean-installed package/API capability projection保持原值。

## 7. 验收

1. `VAL-ITEM-03-060`通过；另跑`model-core-boundary`的mutation topology cases。
2. `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03`通过。
3. `node node_modules/typescript/bin/tsc --project tsconfig.typecheck.json --pretty false`通过，并真实编译`model-call-core.typecheck.ts`的两个positive adapter与两个direct-owner negative关系。
4. `node scripts/check-architecture.mjs --verify-only`、`node scripts/check-api-compat.mjs --release-type patch --format json`、`node scripts/check-docs.mjs`通过。
5. 在fresh repository-external scratch运行`node scripts/build-sdk-rc.mjs --scratch <root> --build-id item-03-model-call-core`，从builder JSON提取`rcCandidateLocatorRef`后运行`node scripts/test-clean-consumer.mjs --candidate-root <root> --candidate-build-id item-03-model-call-core --candidate-locator-ref <ref>`；两者通过并清理scratch。它们只证明public/package无漂移，不证明ModelCall已production composed。
6. `git diff --check`通过；旧两文件不存在，repo内旧specifier为0，core反向依赖和外国production core子层deep import为0。
7. fresh scoped reviewer只读取本WO、scoped diff和测试结果，风险A Blocker/P1清零；P2若不阻塞进入later。

Definition of Done：exact allowlist内完成移动/typed Port/consumer更新；行为与API基线不变；所有门通过；README/roadmap状态由主Session同步；形成聚焦本地checkpoint。

## 8. 失败与恢复

移动途中任何consumer未切换、旧路径仍可达或core出现Host/Application反向边，整刀不验收。若typed Port暴露foreign Contract不兼容，只记录§4.4 blocker，不以`unknown` cast、adapter壳或测试double填洞。回滚只恢复本WO exact文件，不动已accepted 025～027/04-023或用户其他改动。

## 9. 开工顺序

1. baseline focused/strict与consumer/import inventory；2. 原子移动两条source并新增typed Port；3. 更新core index和全部consumer；4. 增强topology gate；5. focused→Item full→strict/architecture/API/docs→RC clean consumer；6. fresh review/correction；7. 主Session同步状态并checkpoint。

## 10. 验收记录

2026-08-25 已完成并验收：

- `VAL-ITEM-03-060`：6 files / 107 tests通过；ModelCall路径、terminal行为、Tauri Host consumer、旧specifier与module-core topology均保持绿色。
- ITEM-03 full：63 files / 816 tests通过，包含`model-call-core.typecheck.ts`；两个正向adapter关系与两个真实foreign owner direct-assignment negative均由strict compiler证明。
- root strict、`ARCHITECTURE_VALID`、`DOCS_VALID`、`git diff --check`通过；API baseline/candidate同为`sha256:a2a97c663464f0343dad1e650ad870f7e4efc7e1103379bba618548383df6f54`且changes为空。
- RC builder `status=verified`，tarball digest=`sha256:a82fbfc87586be524bbd1832ab057321d824eb9d04135fdf919fa9076051dbcd`；fresh repository-external clean consumer 21个public specifier全部按既有implemented/unavailable投影通过，scratch已删除。
- fresh A级scoped review最终`ACCEPT`，Blocker/P1/P2=`0/0/0`；路径shim、core反向边、foreign deep import、重复Tauri-facing Port、行为/API漂移与allowlist越界均为0。

Remaining integration blockers仍为§4.4四项和Resolution/provider prepare→start链接；它们不阻塞本刀`internal_implemented`，但在后继Contract关闭前禁止声称ModelCall已production composed。

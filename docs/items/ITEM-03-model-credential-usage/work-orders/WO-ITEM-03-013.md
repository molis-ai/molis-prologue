# WO-ITEM-03-013 技术任务书

> 本页已完成逐任务技术审计，但 Usage/Attempt/storage source Contract 尚未形成 fixed point。候选 API、preimage、状态机与验收矩阵只用于上游收敛，不能授权开发。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-03` / `ACT-ITEM-03-013` |
| 设计状态 | `incomplete` |
| 执行状态 | `blocked` |
| 优先级 / Milestone | `P0` / `M2` |

## 当前结论

**不可开始开发。** P0 Usage不是可丢弃analytics埋点，而是一次可能计费Attempt的immutable canonical fact。它必须保留reported/estimated/unknown的真实来源、调用时冻结的Model/price、exact Operation/Attempt关系和稳定cost unknown原因；同时不能成为第二Operation owner，也不能因usage storage失败把已确定的Model业务结果改写为失败。

独立切片 [`WO-ITEM-03-013-A`](./WO-ITEM-03-013-A.md) 只做 Domain cost 预检。独立切片 [`WO-ITEM-03-013-B`](./WO-ITEM-03-013-B.md) 只做 Domain receipt identity + `receiptDigest` FRAME（`ready/done/accepted`）。独立切片 [`WO-ITEM-03-013-C`](./WO-ITEM-03-013-C.md) 只做 Domain cost stored-record decimal codec（`ready/done/accepted`）。独立切片 [`WO-ITEM-03-013-D`](./WO-ITEM-03-013-D.md) 冻 persist/get Application（`ready/done/accepted`）。独立切片 [`WO-ITEM-03-013-E`](./WO-ITEM-03-013-E.md) 冻 commit Application：source → 013-B prepare → 013-D persist，无 settle（`ready/done/accepted`）。独立切片 [`WO-ITEM-03-013-G`](./WO-ITEM-03-013-G.md) 冻 Budget 只见 terminal refs Domain（`ready/done/accepted`）。**本页仍 `incomplete/blocked`，不得标 ready。**

### 2026-08-19 leftover 核对（013-E accepted）

013-B 已关 **receipt identity / digest Domain 半边**。[`013-C`](./WO-ITEM-03-013-C.md) 已关 **cost stored-record decimal Domain 半边**（`ready/done/accepted`）。[`013-D`](./WO-ITEM-03-013-D.md) 已关 **repository persist/get Application 半边**（`ready/done/accepted`）：已冻 `UsageReceiptV1` → 013-C encode cost → AtomicStore CAS `expectedRevision=0`；get decode 后再交 receipt。same digest replay；same Attempt 不同 digest = `IDEMPOTENCY_CONFLICT`。不写 Host。无 list。不接线 terminal / Clock / 008。不占用 `FX-ITEM-03-008`。

[`013-E`](./WO-ITEM-03-013-E.md) 已关 **commit Application**（`ready/done/accepted`）：source 闭集对齐 013-B 已冻键 + `idempotencyKey` → `prepareUsageReceiptV1` → 013-D persist；成功可用 013-D get 读回。这是 §4.4 步 2–3，不是对 persist 再包一层。不 settle。不读 Clock Port / current Model / Tokenizer。不占用 `FX-ITEM-03-008` / `044` / `045` / `046`。

| 半边 | 状态 |
|---|---|
| Domain cost（013-A / CTR-017 / `FX-008` Domain 行） | **closed** |
| Domain identity + `receiptDigest` FRAME（013-B / CTR-052 / `FX-044`） | **closed** |
| Domain cost stored-record decimal（013-C / CTR-053 / `FX-045`） | **closed** |
| repository / `appendOnce` / AtomicStore（013-D / CTR-054 / `FX-046` persist/get） | **closed** |
| commit Application source→prepare→persist，无 settle（013-E / CTR-055 / `FX-047`） | **closed** |
| orphan 对 Budget 不可见 Domain（013-G / CTR-056 / `FX-048`） | **closed** |
| terminal CAS / `usageReceiptRefs` / 04-004 | **open** |
| Clock authenticity / 008 pricing producer / Tokenizer observation | **open** |

`BLOCK-03-013-05` 的 Domain `receiptDigest` 预像半边已关；storage-safe cost encoding 的 Domain 半边已由 013-C 收口；Clock proof + public CTR-005 仍开。`BLOCK-03-013-10` 的 Domain decimal grammar 已由 013-C 收口；persist/get 接线已由 013-D 收口，terminal 写入仍开。`BLOCK-03-013-11` 的 deterministic ref 半边已关；013-D 已实现 expectedRevision=0 append / exact get / digest 冲突；orphan 对 Budget 不可见 Domain 半边已由 013-G 收口，ledger / query 仍开。013-E 已关 §4.4 步 2–3。步 4 terminal CAS 仍开。ITEM-04 [`004-AQ`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AQ.md) 已验收 digest 绑定 Domain 半边。[`004-AR`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AR.md) 已验收接线半边（命令形 + Application）。[`004-AS`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AS.md) 已验收 Attempt digest 字段半边（写入 stored Attempt / inspect 读回）；不查 013 store。[`004-AT`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AT.md) 已验收 store 核对半边（注入 get，CAS 前只读）。[`013-G`](./WO-ITEM-03-013-G.md) 已关 orphan 对 Budget 不可见 Domain 半边（`ready/done/accepted`）。013 整页仍 blocked。步 4 整条 terminal CAS / Clock / 008 / Tokenizer 仍开。整页仍 blocked。**不得冻 `013-F`**：再包一层 commit / 再 get 一次过薄。页首仍 `incomplete/blocked`。不得把 013 / 010 / 012 整页标 ready。

### 2026-08-19 leftover 线（013-E accepted / HEAD `b19cf4b5`；缓冲=0；不冻）

对照 `03-012-S` / `005-D` / `009-D`：只有独立可观察半边 + 外国 blocker 可诚实标 out of scope 才能冻字母页。**本 leftover 不是那种半边。不建 `013-F`。不解 blocker。不把页首改为 ready。** 不得冻 HMAC / Port.list / `005-E` / `007-PUBLIC` / `009-E` / `010-L` / `011-A`。不得改 `usage.ts` / `commit-usage.ts` / `usage-receipt-store.ts`。不得把 013 / 010 / 012 / 12-005 / 05-007 / 05-008 / 27-008 / 27-009 / 13-004 / 04-011 整页标 ready。

013 剩余：terminal CAS / Clock / 008 pricing / Tokenizer。本 leftover 线先否决 `013-F`，再核对 policy / Function persist / AppData / Host execute。**无一可冻。**

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| `013-F` 再包 commit / 再 get | **过薄，不新建** | 013-E 已关 source→prepare→persist。再包一层无新可观察行为。字母 `F` 空闲，留给 blocker 关闭后的 fresh 设计 |
| terminal CAS / `usageReceiptRefs` | **ITEM-04 半边已关** | 004-AQ～AT 已验收。013 不得发明 Attempt terminal writer。orphan 可见性 Domain 半边已由 [`013-G`](./WO-ITEM-03-013-G.md) 关闭 |
| Clock authenticity | **不能冻** | 013-E 已收 caller `recordedAtMs` / `clockFingerprint` 原样。Clock proof 要 Host `ClockPort`；再 stamp 会改 013-E 闭集。CTR-005 public schema 仍开 |
| 008 pricing producer | **不能冻** | 外国 owner = ACT-008。008 已 accepted，无 frozen pricing snapshot。013 只验证并复制；禁止读 current Model |
| Tokenizer observation | **不能冻** | 外国 owner = ITEM-11。013 不实现第二 tokenizer。`011-A` 是 04-011 native Session ledger，禁冻 |
| HMAC / `Port.list` | **禁止** | 04-012 leftover 否决发明 HMAC / queryDigest FRAME / `AtomicStorePort.list`。013-D 已无 list |
| policy 12-005 per-touch | **不能冻** | leftover 否决 `005-E`。真 leftover 要 `executorRef` / `targetFingerprint` 预像或 OS / live DNS / 写触点。零 touch 再 assert 过薄 |
| policy 12-009 issue / inspect | **不能冻** | leftover 否决 `009-E`。`compositionRef` / `contextRef` 仍归 07/08/17/18/20 |
| Function persist 05-007 public prepare | **不能冻** | persist 已由 `007-G`/`007-H` + PUT + PIPE 关。leftover 否决 `007-PUBLIC`。四键 public prepare 仍缺 `requiredCapabilities` / BEH-002 / CTR-005 |
| Function 05-008 Host execute | **不能冻** | leftover 否决再建航海词。JS execute-intent 已停。Host 仍 `SEND_CLOSED`。per-touch 必须在 DNS 之前 |
| AppData 27-008 Host / `app-data@1` | **不能冻** | leftover 否决 `008-B`。`02-015` 不加 `app-data@1`。Memory `008-A` 已关。不得第二 writer |
| AppData 27-009 public / `runtime.appData` | **不能冻** | leftover 否决 `009-E`。必须绑 ITEM-01 export。再包 `009-D` 过薄 |
| Host execute `012-Z` | **不能冻** | 012 leftover 否决。execute→planted resolver 禁止。live write / after-dispatch cancel / 三态仍开 |
| Host execute `13-004-C` | **不能冻** | leftover 否决 `004-C`。M3；Domain 信封已抽完。same-command assert+touch 仍绑 12-005 |
| `04-011-A` native Session ledger | **不能冻** | leftover 否决。字母 `A` 仍空 |
| `03-010-L` JS execute | **不能冻** | leftover 否决。JS execute-intent 半边已停 |

外国事实仍缺（关不了本 leftover）：ITEM-04 terminal CAS；Host Clock proof + CTR-005 public；ACT-008 frozen pricing snapshot；ITEM-11 Tokenizer；12-005 OS / same-command+touch；03-012 live write / 三态。

本 leftover 没有产品 allowlist、没有新 CTR/FX。占用禁止：`FX-ITEM-03-008` / `044`～`047`。页首保持 `incomplete/blocked`。

### 2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 之后；不冻）

03-010 leftover remaining unique 已关：dispatched create 后 duck-type `structuredOutput.finalize` leftover-pin `{schemaVersion, resultRef}`。010 leftover 已 duck-type `usage.commit` leftover-pin `{ref, receiptDigest}`。本轮再核：

- wrapping leftover-pin finalize 当 `013-F` 再包 commit **过薄**。`013-F` 已否决。
- wrapping leftover-pin finalize 当 Clock / 008 pricing / Tokenizer **过薄**。013-E 已收 caller `recordedAtMs` / `clockFingerprint` 原样。
- wrapping leftover-pin finalize 当 013-B FRAME **过薄**。010 leftover 不 import `commit-usage`，不构造 FRAME。
- wrapping leftover-pin finalize 当 terminal CAS **过薄**。004-AQ～AT 已关 Attempt 半边；010 leftover 已写 refs + digests。
- **KEEP_BLOCKED。** 禁止 `013-F` / `010-H` / `010-L`。不得占用 `FX-ITEM-03-008` / `044`～`047` / `FX-ITEM-03-022` / `FX-ITEM-03-007`。页首保持 `incomplete/blocked`。不得把 013 / 010 / 012 整页标 ready。

### leftover remaining unique（2026-08-24；children A–I accepted；KEEP_BLOCKED）

013-A～E / G / I 已关 Domain cost/identity/codec、persist/get、commit、orphan 可见性与 `observationDigest`。本 leftover remaining unique **不是**再切字母页。

| 候选半边 | 裁决 | 理由 |
|---|---|---|
| `013-F` 再包 commit / 再 get / 再接线 010 leftover `usage.commit` | **过薄，不新建** | 013-E 已关 source→prepare→persist。010 leftover 已 duck-type `{ref,receiptDigest}`。再包一层无新可观察行为。字母 `F` 空闲 |
| type-only `UsageReceiptP0ApiV1` 把 013-D persist/get 当 public | **过薄 / 第二事实源** | P0 `ModelRuntimeApi` 键是 `modelUsageBudgets`，不是 usage-receipt store。03-019 leftover 已 KEEP_BLOCKED budget producer。不得把 source-internal persist/get 冒充 public |
| Clock authenticity | **不能冻** | 013-E 已收 caller `recordedAtMs` / `clockFingerprint` 原样。Host `ClockPort` proof + CTR-005 public schema 仍开。再 stamp 会改 013-E 闭集 |
| 008 frozen pricing snapshot | **不能冻** | 外国 owner = ACT-008。013 只验证并复制；禁止读 current Model |
| ITEM-11 Tokenizer observation | **不能冻** | 外国 owner = ITEM-11。013 不实现第二 tokenizer |
| terminal CAS 整条 | **ITEM-04 半边已关** | 004-AQ～AT 已验收。013 不得发明 Attempt terminal writer。ledger / query 消费 013-G 选择器仍开 |

**leftover remaining unique exact：** Host Clock proof + CTR-005 public schema 上收；ACT-008 frozen pricing snapshot；ITEM-11 Tokenizer observation；Budget/query 消费 013-G 选择器。外国事实关不了本 leftover，不得诚实标 out of scope 还声称关闭 ACT-013。

**KEEP_BLOCKED。** 禁止 `013-F`。不得占用 `FX-ITEM-03-008` / `044`～`047` / `FX-ITEM-03-022` / `FX-ITEM-03-007`。本 leftover 没有产品 allowlist、没有新 CTR/FX。页首保持 `incomplete/blocked`。不得把 013 / 010 / 012 / 017 / 019 / 04-011 整页标 ready。迁移分类=`全新实现`（本 leftover 不冻；Clock/pricing/tokenizer owner 与 Adeptify 计费埋点不可直接搬）。

### Source blocker

| Blocker | 当前缺口 | 唯一 owner | 最小修订与解锁条件 |
|---|---|---|---|
| `BLOCK-03-013-01` | Plan要求“terminal Attempt后append receipt”，但CTR-ITEM-04-002又要求`settleAttempt.usageReceiptRefs`与terminal同事务；terminal后不能再修改Attempt，形成不可执行循环。§4.4 步 2–3 已由 [`013-E`](./WO-ITEM-03-013-E.md) 实现为 source→prepare→persist（`ready/done/accepted`）；步 4 terminal CAS 仍开 | ITEM-04 terminal state；ITEM-03 usage producer | 接受本页第4.4节顺序：ITEM-03先幂等commit canonical receipt（013-E），ITEM-04随后以exact ref+digest做terminal CAS；write failure只延迟settle，不改变planned terminal outcome。013-E 不关步 4 |
| `BLOCK-03-013-02` | 直接前置WO-ITEM-04-004仍`incomplete / blocked`；当前Operation/Attempt snapshot无revision，Attempt无terminal fingerprint/settled time，调用却要求expected revisions | ITEM-04 ACT-004 | WO04-004 accepted并提供revision-bearing prepared/dispatched/receiving/terminal handle、terminal proposal/fingerprint、settle new/join/replay/inspect语义 |
| `BLOCK-03-013-03` | Plan依赖WO-ITEM-06-003/CTR-ITEM-06-004，但它只提供14类Admin registration的get/list query；`usage-receipt`不在registration matrix，也没有append/create owner | ITEM-03 narrow repository消费ITEM-02；ITEM-06保持不变 | 移除错误的Admin write依赖，改为accepted CTR-ITEM-02-003/009 typed AtomicStore+Clock source与本页narrow repository；不得把Usage伪装为可更新/删除Admin资源 |
| `BLOCK-03-013-04` | 第五文件 Port + persist/get factory 已由 [`013-D`](./WO-ITEM-03-013-D.md) 实现（`ready/done/accepted`）。commit Application 已由 [`013-E`](./WO-ITEM-03-013-E.md) 实现（`ready/done/accepted`）。无 list。Application 捕获 AtomicStore `get`/`commit`，不碰 `storage/atomic-store.js` | ITEM-03 ACT-013 切片 013-D / 013-E | persist/get 已关。013-E 关 source→prepare→persist 编排。terminal / list 仍禁 |
| `BLOCK-03-013-05` | Domain `receiptDigest` 预像已由 013-B 闭合。storage-safe cost encoding Domain 半边已由 013-C 收口（`ready/done/accepted`）。persist/get 由 013-D 冻结。仍缺 Clock authenticity、CTR-005 public schema 上收 | ITEM-03 CTR-005；Clock leftover | 013-B/C/D 不关 Clock proof + public CTR-005。P1 query只消费既有time，不回读wall clock |
| `BLOCK-03-013-06` | 单一`provenance`同时描述token与cost，但真实常见组合是“token=reported，cost=由冻结price estimated”；缺price时也必须保留reported token并把cost typed unknown | ITEM-03 CTR-005 | 拆成closed `tokenUsage`与`cost`两个事实；保持M-06 reported/estimated/unknown token truth，cost独立`estimated|unknown`；禁止用0表示unknown |
| `BLOCK-03-013-07` | WO03-008候选resolution receipt没有调用时冻结的pricing snapshot/digest。append时读取current Model会用新价格重算历史，Model删除后还无法恢复 | ITEM-03 ACT-008 resolution source | resolution receipt/terminal usage source冻结exact Model ref/fingerprint、providerId与optional pricing snapshot/digest；ACT-013只验证并复制，调用current Model Admin=0 |
| `BLOCK-03-013-08` | Architecture明确estimated token来自ITEM-11 TokenizerPort且不得伪装reported；ACT-013无Tokenizer observation/source，Provider adapter只可靠产生reported或unknown | ITEM-11 Tokenizer；ACT-010只转交 | accepted post-dispatch `TokenUsageObservationV1`：reported来自Provider，estimated必须携带exact tokenizer/rule fingerprint，unknown携带closed reason；ACT-013不实现第二tokenizer |
| `BLOCK-03-013-09` | 未冻结cost整数算法、rounding、overflow、price mismatch、partial token关系；Adeptify基线也指出`input+output==total`的旧假设会误伤reasoning/cache细分 | ITEM-03 usage domain | 接受第4.3节独立input/output计价、half-up micros或明确替代算法、20-digit bound、known/unknown relation；不要求Provider私有total等于简单相加 |
| `BLOCK-03-013-10` | public `bigint costMicros`不能直接进入CTR-ITEM-02-003 live graph。Domain stored decimal 已由 [`013-C`](./WO-ITEM-03-013-C.md) 收口（`ready/done/accepted`）。encode→Store→decode 已由 [`013-D`](./WO-ITEM-03-013-D.md) 收口（`ready/done/accepted`） | ITEM-03 013-D，消费 013-C + ITEM-02 | 013-D：persist 先 encode cost 再 CAS；get decode 后重建 bigint。无float/JSON bigint。terminal 仍开 |
| `BLOCK-03-013-11` | Domain deterministic ref 已由 013-B 闭合。expectedRevision=0 append / exact get / same-Attempt digest 冲突已由 [`013-D`](./WO-ITEM-03-013-D.md) 冻结。orphan 对 Budget 不可见 Domain 半边已由 [`013-G`](./WO-ITEM-03-013-G.md) 收口。仍缺 ledger / public query 消费该选择器 | ITEM-03 013-D / 013-G；terminal绑定消费ITEM-04 | 013-G 只关候选 ∩ terminal 公式。013-D 不关 Budget/query visibility。只有ITEM-04 terminal引用的receipt可进入budget/public consumer |
| `BLOCK-03-013-12` | `USAGE_UNAVAILABLE|IDEMPOTENCY_CONFLICT|RECONCILIATION_REQUIRED`没有closed error shape/precedence，也未说明Host Store/Clock code如何安全映射 | ITEM-03 error policy；Host code保持ITEM-02 owner | 上收第5.2节映射；known Store/Clock error保持安全code或映射USAGE_UNAVAILABLE，malformed/conflicting durable fact只能reconcile；无raw cause/body |
| `BLOCK-03-013-13` | FX-008只有名称/目标，无closed schema、counts、independent oracle或focused validation IDs | ITEM-03 ACT-013 Plan | 接受第7节FX-008、五文件allowlist与四条direct argv；aggregate VAL-003不能替代focused gate |

十三项全部关闭、Item三文档与WO03-008/010/ITEM04 source byte-equivalent后，设计才可改为`ready / blocked`；全部direct producers accepted后才可`ready / ready`。

## 1. 功能与目标

### 1.1 用户结果

每个真实进入terminal settlement的Model Attempt恰好对应零或一个P0 Usage receipt ref：

- Provider给出完整usage时，保存exact reported token counts；
- Provider缺usage但accepted Tokenizer observation存在时，保存estimated token counts及不可变rule/fingerprint；
- 两者都不能证明时保存typed unknown，input/output与cost保持`null`，绝不填0；
- 调用时存在且匹配exact Model revision的USD pricing时，以整数算法生成estimated cost；缺价/漂移/usage unknown时cost独立typed unknown，已知token仍保留；
- same Attempt/same terminal fact重放返回byte-equivalent receipt，storage/response-loss/restart不产生第二条Usage事实。

### 1.2 Owner 与非目标

| Owner | 拥有 | 不拥有 |
|---|---|---|
| ITEM-03 `domain/usage.ts` | closed observation/receipt/cost schema、relation validator、integer estimator、ref/digest/codec preimage | Clock、Store、Attempt transition、Tokenizer、Provider parser |
| ITEM-03 `ports/usage-repository.ts` | append-once/exact-get窄Port、owner-bound AtomicStore adapter | list/filter/query、Admin registration、budget aggregate |
| ITEM-03 `application/commit-usage.ts` | terminal proposal→receipt commit编排、replay/recovery/error projection | settleAttempt、Operation/Attempt mutation、Event/Resource写入 |
| ITEM-04 | Attempt dispatch/terminal CAS和其`usageReceiptRefs` binding | Usage字段/cost算法或receipt repository |
| ITEM-11 / Provider adapter | estimated / reported observation source | P0 receipt storage或cost price选择 |

非目标：time/model/provider list、cursor、summary、trend（ACT-021 P1）；UsageBudget聚合/deny（ACT-017）；商业billing/invoice/plan/quota后台；exchange rate；产品analytics/entity；provider私有cache/reasoning token breakdown；回写Attempt；public UsageApi；自动重试Model call。

## 2. 必要背景与系统边界

Usage在调用链末端，但仍是canonical execution fact。它不同于Operation terminal：Model业务结果可能已经确定，而usage store暂时不可用。正确处理是保留planned terminal outcome、以原command identity恢复Usage commit，再执行同一个terminal CAS；不能把completed改成failed，也不能跳过Usage后让预算误认为0。

同时，receipt不能回读“现在的Model价格”。Model可能更新或删除，价格也会变化。历史cost只允许消费dispatch时resolution冻结的exact pricing snapshot。Adeptify现有实现可以作为行为参考：缺价或version mismatch时cost是unknown而token仍可见；价格计算使用整数/定点数，不用浮点。Prologue不复制Adeptify代码，并修复其把token total过度约束为`input+output`的风险。

安全边界：Usage只含计数、金额、exact refs与safe digests；不含prompt、response、reasoning正文、Tool arguments、credential、endpoint/header、产品entity、owner raw value或Provider raw usage object。

## 3. 架构位置与调用链

```text
Provider Adapter canonical usage event
        reported complete | unknown
                │
ITEM-11 accepted Tokenizer observation（仅Provider未reported时可用）
                │
WO03-008 frozen resolution receipt
  modelRef/providerId/modelFingerprint/pricing snapshot+digest
                │
ACT-010 creates AttemptTerminalUsageSourceV1
  exact Operation/Attempt + terminal fingerprint + Clock reading
                │
ACT-013 prepareUsageReceipt(source)          # pure, I/O 0
→ UsageReceiptProposalV1 + deterministic ref/digest
                │
ACT-013 UsageReceiptRepository.appendOnce   # expectedRevision=0
→ immutable UsageReceiptV1
                │
ITEM-04 settleAttempt(...usageReceiptRefs=[exact ref],
                       usageReceiptDigests=[exact digest])
→ terminal Operation/Attempt CAS
                │
ACT-017 budget / ACT-019 public receipt type / ACT-021 P1 query
```

Repository receipt先于terminal CAS并不使它自动可消费：P0无list surface，exact ref只通过accepted terminal snapshot传播。usage append成功、terminal commit前崩溃时，same terminal command读取同一receipt并继续settle；若Attempt最终没有引用该ref，该row是不可达事实，不能进入Budget或P1 query，cleanup策略不属于本WO。

禁止替代链：Application direct AtomicStore、Usage作为ITEM-06 Admin kind、从current Model读取price、usage write failure后settle空ref并把unknown当0、terminal后修改Attempt、从Event全文重建prompt/token、或创建第二Attempt repository。

## 4. 技术逻辑

### 4.1 Closed observation / receipt target

```ts
export type TokenUsageObservationV1 = Readonly<
  | {
      schemaVersion: 1;
      provenance: "reported";
      inputTokens: number;
      outputTokens: number;
      observationDigest: `sha256:${string}`;
    }
  | {
      schemaVersion: 1;
      provenance: "estimated";
      inputTokens: number;
      outputTokens: number;
      estimateRuleVersion: string;
      estimatorFingerprint: `sha256:${string}`;
      observationDigest: `sha256:${string}`;
    }
  | {
      schemaVersion: 1;
      provenance: "unknown";
      inputTokens: null;
      outputTokens: null;
      reasonCode: "provider_missing" | "provider_partial" | "tokenizer_unavailable" | "tokenizer_drift" | "counter_overflow" | "attempt_unknown";
      observationDigest: `sha256:${string}`;
    }
>;

export type UsageCostV1 = Readonly<
  | {
      status: "estimated";
      currency: "USD";
      amountMicros: bigint;
      priceVersion: string;
      pricingSnapshotDigest: `sha256:${string}`;
      calculationRuleVersion: "usage-cost-usd-micros-half-up-v1";
    }
  | {
      status: "unknown";
      amountMicros: null;
      reasonCode: "usage_unknown" | "price_unavailable" | "price_mismatch" | "arithmetic_overflow";
    }
>;

export interface UsageReceiptV1 {
  readonly schemaVersion: 1;
  readonly ref: ExactRef<"usage-receipt">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly terminalFingerprint: `sha256:${string}`;
  readonly resolutionRef: ExactRef<"model-resolution-receipt">;
  readonly resolutionReceiptDigest: `sha256:${string}`;
  readonly modelRef: ExactRef<"model">;
  readonly modelFingerprint: `sha256:${string}`;
  readonly providerId: string;
  readonly tokenUsage: TokenUsageObservationV1;
  readonly cost: UsageCostV1;
  readonly recordedAtMs: number;
  readonly clockFingerprint: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}

export interface AttemptTerminalUsageSourceV1 {
  readonly schemaVersion: 1;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly expectedOperationRevision: number;
  readonly expectedAttemptRevision: number;
  readonly terminalFingerprint: `sha256:${string}`;
  readonly resolution: ModelResolutionReceiptV1;
  readonly tokenUsage: TokenUsageObservationV1;
  readonly terminalClock: Readonly<{
    wallTimeMs: number;
    monotonicMs: number;
    clockFingerprint: `sha256:${string}`;
  }>;
}
```

所有对象plain/closed own-enumerable data；拒绝missing/extra/symbol/inherited/accessor/class/proxy/coercion/显式undefined/cycle。numbers必须primitive integer、非negative zero；token counts `0..Number.MAX_SAFE_INTEGER`。reported/estimated两个counts都必须存在；partial Provider usage归unknown，不把known单边补0。providerId沿CTR-001 exact grammar。time为`0..Number.MAX_SAFE_INTEGER`且Clock continuity已由source证明。

当前public `UsageReceipt`必须由CTR-005升级或以byte-equivalent schema替换，不能保留单一provenance+裸`costMicros`后在实现里暗藏第二事实。

### 4.2 Repository Port、stored record 与identity

```ts
export interface UsageReceiptRepository {
  appendOnce(input: Readonly<{
    receipt: UsageReceiptV1;
    idempotencyKey: string;
  }>): Promise<Readonly<UsageReceiptV1>>;
  get(ref: ExactRef<"usage-receipt">): Promise<Readonly<UsageReceiptV1>>;
}

export declare function createUsageReceiptRepository(input: Readonly<{
  owner: OwnerScope;
  store: AtomicStorePort;
}>): UsageReceiptRepository;

export interface UsageCommitService {
  commit(input: Readonly<{
    source: AttemptTerminalUsageSourceV1;
    idempotencyKey: string;
  }>): Promise<Readonly<UsageReceiptV1>>;
  get(ref: ExactRef<"usage-receipt">): Promise<Readonly<UsageReceiptV1>>;
}
```

一个Attempt恰好一个canonical receipt identity：

```text
usageIdentityDigest = SHA256(
  UTF8("prologue-model-usage-identity-v1\0")
  || FRAME(canonicalExactRefBytes(operationRef, "operation"))
  || FRAME(canonicalExactRefBytes(attemptRef, "attempt"))
)

ref = {
  kind: "usage-receipt",
  id: "usage-receipt:" + lowercaseHex(usageIdentityDigest),
  revision: 1
}
```

AtomicStore exact固定：kind=`model.usage-receipt`、id=`ref.id`、codecId=`prologue.model.usage-receipt`、codecVersion=`1`、expectedRevision=`0`，不使用lease。same key/same receipt replay原值；same Attempt任意key/different digest为`IDEMPOTENCY_CONFLICT`且旧row不变；update/delete/list永不存在。

Stored record字段与receipt相同，但`cost.amountMicros`在estimated variant编码为canonical decimal string `0|[1-9][0-9]{0,19}`，unknown为null。domain encode两次byte-identical→Store→decode→re-encode round-trip；leading zero、sign、decimal/exponent、20位越界、bigint live graph或关系漂移是`STORAGE_CORRUPT`。返回domain receipt重新构造bigint并deep-freeze。**Domain encode/decode 半边见 [`013-C`](./WO-ITEM-03-013-C.md)（`ready/done/accepted`）。** persist/get 接线见 [`013-D`](./WO-ITEM-03-013-D.md)（`ready/done/accepted`）。commit Application 见 [`013-E`](./WO-ITEM-03-013-E.md)（`ready/done`，待独立评审）。terminal 仍 leftover。

### 4.3 Price/cost关系与整数算法

resolution source需冻结：

```ts
type FrozenUsagePricingV1 = Readonly<{
  currency: "USD";
  inputUsdMicrosPerMillion: number;
  outputUsdMicrosPerMillion: number;
  priceVersion: string;
  pricingSnapshotDigest: `sha256:${string}`;
}>;
```

两个rate均`0..Number.MAX_SAFE_INTEGER` integer，version `1..64` safe token；digest绑定modelRef/modelFingerprint及全部pricing字段。ACT-013不查询Model。

若tokenUsage known且pricing存在并与resolution digest匹配：

```text
weightedMicrosMillion =
  BigInt(inputTokens) * BigInt(inputUsdMicrosPerMillion)
  + BigInt(outputTokens) * BigInt(outputUsdMicrosPerMillion)

amountMicros = (weightedMicrosMillion + 500000n) / 1000000n
```

这是nearest、ties向上；不使用float。结果必须`0..99999999999999999999n`。pricing缺省→`price_unavailable`；digest/model mismatch→`price_mismatch`；token unknown→`usage_unknown`；合法输入仍越界→`arithmetic_overflow`。四者都产生cost unknown而不是整个receipt失败。Provider私有total/cache/reasoning breakdown不参与v1 cost；input/output counts各自计价，不能用`total == input + output`作为额外拒绝条件。

### 4.4 Commit 与 terminal binding顺序

推荐最小闭环：

1. ACT-010在Provider/output result已确定、调用ITEM-04 settle前，向ITEM-04取得一次closed `AttemptTerminalUsageSourceV1`；source带expected revisions、terminal fingerprint和同terminal command的accepted Clock reading。
2. ACT-013 pure-validate source、resolution/pricing/observation关系，生成deterministic ref/receipt/digest；I/O=0。
3. `repository.appendOnce`。若response loss，按deterministic ref exact get；bytes相同即原receipt，absent才允许same command append，冲突/畸形进入reconcile。
4. ACT-010把`usageReceiptRefs=[receipt.ref]`及accepted digest binding交ITEM-04原terminal CAS。CAS loser不创建新receipt或新Attempt；读取winner。
5. terminal success后receipt成为可消费truth。Budget/P1 query只能从terminal refs进入，不得scan未绑定row。

Usage write transient failure使Operation保持当前nonterminal state，planned completed/failed/cancelled outcome不变；同command恢复后继续。不得把storage failure设为Provider failure，也不得settle空usage ref后在terminal Attempt上补写。

如果唯一owner最终选择不同顺序，必须同时证明：terminal immutable、write failure不改业务outcome、receipt可恢复、Attempt ref不悬空成为永久公开值、budget不消费orphan、response loss不创建第二receipt。否则本页不解锁。

### 4.5 Receipt preimage

`FRAME(bytes)=u32be(length)||bytes`；ordinary strings使用UTF-8；nested union使用字段声明顺序的canonical bytes。receipt digest不含raw idempotency key、owner、Store envelope/digest。

**Domain 半边已由 [`013-B`](./WO-ITEM-03-013-B.md) §4.3 冻结。** tag 与字段序保持下列公式；`canonicalCostBytes` 现为 `UsageCostV1` 七槽（`status, currency, amountMicros, priceVersion, pricingSnapshotDigest, calculationRuleVersion, reasonCode`），缺席槽 `EMPTY`。指纹/providerId/digest 字面 `FRAME(UTF8(s))`；整数/micros `FRAME(UTF8(canonicalDecimal(n)))`。不含完整 resolution 正文、Clock proof、`schemaVersion`、`receiptDigest` 自身。stored-record decimal Domain 半边见 [`013-C`](./WO-ITEM-03-013-C.md)（`ready/done/accepted`）；persist/get 见 [`013-D`](./WO-ITEM-03-013-D.md)（`ready/done/accepted`）；commit Application 见 [`013-E`](./WO-ITEM-03-013-E.md)（`ready/done`，待独立评审）；terminal 仍 leftover。

```text
tokenObservationDigest = SHA256(
  UTF8("prologue-model-token-usage-observation-v1\0")
  || FRAME(provenance)
  || FRAME(inputTokens === null ? EMPTY : canonicalDecimal(inputTokens))
  || FRAME(outputTokens === null ? EMPTY : canonicalDecimal(outputTokens))
  || FRAME(estimateRuleVersion ?? EMPTY)
  || FRAME(estimatorFingerprint ?? EMPTY)
  || FRAME(reasonCode ?? EMPTY)
)

pricingSnapshotDigest = SHA256(
  UTF8("prologue-model-usage-pricing-v1\0")
  || FRAME(canonicalExactRefBytes(modelRef, "model"))
  || FRAME(modelFingerprint) || FRAME("USD")
  || FRAME(inputRate) || FRAME(outputRate) || FRAME(priceVersion)
)

usageReceiptDigest = SHA256(
  UTF8("prologue-model-usage-receipt-v1\0")
  || FRAME(canonicalExactRefBytes(ref, "usage-receipt"))
  || FRAME(canonicalExactRefBytes(operationRef, "operation"))
  || FRAME(canonicalExactRefBytes(attemptRef, "attempt"))
  || FRAME(terminalFingerprint)
  || FRAME(canonicalExactRefBytes(resolutionRef, "model-resolution-receipt"))
  || FRAME(resolutionReceiptDigest)
  || FRAME(canonicalExactRefBytes(modelRef, "model"))
  || FRAME(modelFingerprint) || FRAME(providerId)
  || FRAME(tokenObservationDigest) || FRAME(canonicalCostBytes)
  || FRAME(recordedAtMs) || FRAME(clockFingerprint)
)
```

## 5. Contract

### 5.1 控制顺序

1. closed-copy command/source/key before first await；invalid时repository/Clock/Operation调用0。
2. 验证Attempt/Operation/resolution exact relation、terminal fingerprint/revisions和Clock source；失败不读Store。
3. 验证token observation relationship/digest；reported优先于estimated，不能由caller降级/升级。
4. 验证frozen pricing与resolution；pure计算cost或closed unknown reason。
5. 生成deterministic ref、receipt与digest。
6. `appendOnce`一次；success后复验returned ref/revision/digest/full bytes。
7. 只返回receipt；本service不调用`settleAttempt`。ACT-010/ITEM-04随后完成terminal binding。

`get`只接受exact ref并调用repository exact get一次；不存在/foreign同形`USAGE_UNAVAILABLE`，不list、不从Attempt猜latest、不合成unknown receipt。

### 5.2 Error precedence

| 顺序 | condition | stable result | 后续I/O |
|---:|---|---|---|
| 1 | malformed command/key/ref/number/union | `MODEL_INPUT_INVALID`或CTR-005新增`USAGE_INVALID` | 0 |
| 2 | Operation/Attempt/source relation mismatch | `RECONCILIATION_REQUIRED` | Store 0 |
| 3 | resolution/model/provider/terminal digest drift | `RECONCILIATION_REQUIRED` | Store 0 |
| 4 | observation relationship/digest invalid | `RECONCILIATION_REQUIRED`；不能静默unknown | Store 0 |
| 5 | pricing absent/mismatch或usage unknown | **valid receipt with typed cost unknown** | append 1 |
| 6 | same idempotency identity different fingerprint | `IDEMPOTENCY_CONFLICT` | new write 0 |
| 7 | same Attempt existing different receipt | `IDEMPOTENCY_CONFLICT`或durable shape矛盾时`RECONCILIATION_REQUIRED` | old row不变 |
| 8 | Store unavailable/not found on exact get | `USAGE_UNAVAILABLE` | Operation不由本service改写 |
| 9 | Clock/Store corrupt/malformed receipt/round-trip | accepted safe Host code或`RECONCILIATION_REQUIRED` | 无自动retry |

CTR-005必须加入/选择唯一invalid code；执行者不能自行在`MODEL_INPUT_INVALID`与`USAGE_INVALID`间选择。Error只含code、optional operation/model refs与opaque causeRef；不含owner、raw observation、price table、prompt/response/header/endpoint/credential、idempotency key、Store bytes或path。

### 5.3 Contract六要素

- **Surface：** internal `UsageCommitService` + `UsageReceiptRepository`；P0 public只在ACT-019导出immutable receipt type，不导出commit/get API或UsageApi。
- **Input/output：** accepted terminal source + frozen resolution/pricing + closed observation + key → one immutable receipt；exact ref → same receipt。
- **Errors：** 第5.2节closed policy；typed cost unknown是成功值，不是exception。
- **Mock：** in-memory append-once repository运行production domain/preimage/codec；不声称Rust durability、Clock authenticity或ITEM-04 atomic terminal。
- **Consumers：** ACT-010/017/019/021、Function/Agent经ModelCall、ITEM-11 compaction usage link与四迁移consumer。
- **Version：** receipt/observation/stored codec/preimage/cost rule schema 1；字段、provenance relation、rounding、identity、terminal binding、error precedence变化为breaking/contract review。

## 6. 行为与边界

### 6.1 Idempotency / CAS / concurrency

- same key/same source并发：AtomicStore expectedRevision=0恰好一个winner，其余exact read原row；receipt byte-equivalent，revision始终1。
- same key/different source：在write前idempotency conflict；different key/same Attempt/same receipt可返回existing；different key/different receipt永远不能覆盖。
- same Attempt两个terminal candidate竞争：ITEM-04 revision/CAS决定唯一winner；ACT-013可能只为candidate winner提交。若两个不同receipt都被提议，second append conflict，不能让last-writer-wins决定usage。
- Model/pricing update/delete与commit并发不读取current row，所以old resolution产生old frozen cost；新Attempt才使用new revision/price。
- reported与estimated observation同时到达：accepted source必须在terminal proposal前裁决reported优先；ACT-013只接受一个closed observation，不merge event stream。
- UsageBudget/query并发只读terminal-bound immutable refs；未绑定row不可见；receipt永不update/delete。
- no JS mutex/Map/timer/random/Date；CAS只属于AtomicStore/ITEM-04。

### 6.2 Crash / response-loss / restart

| 窗口 | durable truth | 恢复 | 禁止 |
|---|---|---|---|
| source validation前 | none | caller重做 | 猜ref/time |
| terminal source取得前 | ITEM-04 nonterminal | ITEM-04 same command inspect | ACT-013读Attempt repository |
| pure proposal后/append前 | none | deterministic重算相同bytes | 新Clock reading/price |
| append commit前crash | absent | same command append | settle假ref |
| append commit response loss | absent或exact receipt r1 | exact get deterministic ref；equal→replay，absent→same append | new ref/revision |
| append后/terminal CAS前 | immutable row存在但未绑定 | same terminal command读取row并settle | Budget/query scan orphan |
| terminal CAS response loss | terminal可能绑定ref | ITEM-04 inspect winner；不再append | 第二terminal/Attempt |
| terminal CAS loser | winner terminal truth | 保留winner；candidate row不可消费 | 覆盖winner refs |
| Store transient unavailable | no new receipt | planned outcome保持，explicit same command resume | 将completed改failed/unknown=0 |
| malformed/corrupt existing row | durable conflict | reconcile/manual storage policy | 删除/重建/覆盖 |
| Runtime restart | exact receipt/terminal rows保留 | exact refs/digests恢复；Clock不重采 | 读取current Model price重算 |
| Provider usage missing after restart | source frozen unknown | commit同unknown receipt | 用message length或0猜 |

### 6.3 Security / limits

- receipt和fixture只含exact refs、safe providerId、counts、USD micros、versions、Clock/digests；无正文/secret/URL/path/owner。
- token counts与rates在bigint乘法前均完成bounds validation；任何Number arithmetic不得用于金额。
- receipt最大canonical bytes 16KiB；estimate rule/version各`1..64` safe ASCII；causeRef不进入digest。
- `recordedAtMs`只来自accepted terminal Clock reading；P1 query不能用query time或filesystem mtime替换。
- input/output为0可以是reported/estimated真实值；unknown必须null。`cost=0n`只有known counts/rates算法确实得0，不能表示缺价。
- no product analytics tags、user/team/subscription/invoice、prompt category、model display label或session title。

## 7. 验收

### 7.1 FX-ITEM-03-008 closed independent oracle

Path保持`packages/sdk/test/fixtures/item-03/usage-v1.json`，top-level exact：

```ts
interface UsageFixtureV1 {
  schemaVersion: 1;
  positiveCases: readonly UsageCaseV1[];    // exact 12
  negativeCases: readonly UsageCaseV1[];    // exact 30
  recoveryCases: readonly UsageCaseV1[];    // exact 12
  concurrencyCases: readonly UsageCaseV1[]; // exact 10
}
interface UsageCaseV1 {
  caseId: string;
  family: "reported" | "estimated" | "unknown" | "cost" | "identity" | "storage" | "terminal" | "concurrency";
  schedule: readonly string[];
  expected: Readonly<{
    receiptCount: 0 | 1;
    storeCommitCount: 0 | 1;
    terminalSettleCount: 0 | 1;
    provenance: "reported" | "estimated" | "unknown" | "none";
    costStatus: "estimated" | "unknown" | "none";
    safeCode: string;
  }>;
}
```

Fixture oracle独立实现exact ref/observation/pricing/receipt digests、bigint half-up与stored decimal round-trip，不import candidate helper。覆盖：reported priced/unpriced、estimated priced/unpriced、unknown全部reason、0/boundary/half tie/max/overflow、price drift、partial usage、relation/digest/ref/time/codec invalid、same/different key、A→B→A、12 crash窗口及10 concurrency schedule。Mutation kills至少：unknown→0、current price lookup、float cost、floor/ceil替代half-up、接受partial、复用Admin、terminal后回写、duplicate receipt、orphan进入budget、bigint直写Store。

### 7.2 最终五文件 allowlist

- `packages/sdk/src/model/domain/usage.ts` (`create_or_modify`)
- `packages/sdk/src/model/ports/usage-repository.ts` (`create`)
- `packages/sdk/src/model/application/commit-usage.ts` (`create_or_modify`)
- `packages/sdk/test/fixtures/item-03/usage-v1.json` (`create_or_modify`)
- `packages/sdk/test/item-03/usage-ledger.test.ts` (`create_or_modify`)

永久deny：ITEM-02/04/06/08/10/11 source/tests；ITEM-03其他domain/application/ports/provider/adapter/public/testing/barrel/API report/fixtures；Admin registration、raw Store import outside repository file、Operation/Attempt/Event/Resource repository、budget/query/list/filter/cursor、current Model lookup、Date/random/env/path/network/secret；第二ledger/Clock/tokenizer；任何附属交付目录或旁路状态文件。

若Plan不接受第五文件或上游没有terminal source，保持`BLOCK-03-013-01/04`，不能把Port塞进domain或让Application direct Store。

### 7.3 Zero-drift direct argv

全部命令`cwd=/Users/yijunwang/code/prologue`、environment exact `CI=1`、`NO_COLOR=1`、expected exit0；Plan分配focused validation IDs后才成为accepted gate。

FX-008 Node gate，timeout 60s：

```json
["node","--input-type=module","--eval","import fs from 'node:fs';const p='packages/sdk/test/fixtures/item-03/usage-v1.json';const x=JSON.parse(fs.readFileSync(p,'utf8'));const g=[['positiveCases',12],['negativeCases',30],['recoveryCases',12],['concurrencyCases',10]];if(x.schemaVersion!==1||Object.keys(x).sort().join(',')!=='concurrencyCases,negativeCases,positiveCases,recoveryCases,schemaVersion')process.exit(1);const r=g.flatMap(([k,n])=>{if(!Array.isArray(x[k])||x[k].length!==n)process.exit(1);return x[k]});const ids=r.map(v=>v.caseId);if(new Set(ids).size!==ids.length||/authorization|api[_-]?key|secret|prompt|responseBody|endpoint|ownerSubject|\/Users\//i.test(JSON.stringify(x)))process.exit(1);for(const v of r){if(!v||Object.keys(v).sort().join(',')!=='caseId,expected,family,schedule'||!Array.isArray(v.schedule))process.exit(1);}"]
```

Vitest focused gate，timeout 180s：

```json
["node","node_modules/vitest/vitest.mjs","run","--no-cache","packages/sdk/test/item-03/usage-ledger.test.ts"]
```

ES2024 / NodeNext strict TypeScript gate，timeout 180s：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--noEmitOnError","--target","ES2024","--lib","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--strict","--noUncheckedIndexedAccess","--exactOptionalPropertyTypes","--useUnknownInCatchVariables","--verbatimModuleSyntax","--isolatedModules","--forceConsistentCasingInFileNames","--resolveJsonModule","--skipLibCheck","false","--types","node,vitest/globals","packages/sdk/src/model/domain/usage.ts","packages/sdk/src/model/ports/usage-repository.ts","packages/sdk/src/model/application/commit-usage.ts","packages/sdk/test/item-03/usage-ledger.test.ts"]
```

Allowlist whitespace gate，timeout 60s：

```json
["git","diff","--check","--","packages/sdk/src/model/domain/usage.ts","packages/sdk/src/model/ports/usage-repository.ts","packages/sdk/src/model/application/commit-usage.ts","packages/sdk/test/fixtures/item-03/usage-v1.json","packages/sdk/test/item-03/usage-ledger.test.ts"]
```

## 8. 失败与恢复

### Definition of Done

只有同时满足以下条件才可关闭：

1. 第0节十三项blocker全部由唯一owner关闭；Item三文档、WO03-008/010/013、ITEM04 accepted source的order/schema/preimage/error/argv byte-equivalent。
2. 五文件是全部产品diff；denylist零修改；无Admin usage kind、raw Store越层、current price lookup、第二Clock/tokenizer/Attempt owner。
3. FX-008 exact 64 cases及independent oracle/mutation kills通过；fixture无敏感/正文/产品entity。
4. reported/estimated/unknown关系、partial→unknown、known token+unknown cost、0与unknown区别逐项通过。
5. cost全程bigint、half-up、frozen price/digest、20-digit bound；stored decimal round-trip与corruption拒绝通过。
6. same Attempt receipt count至多1；same/different key、CAS、response loss、restart无duplicate/overwrite。
7. usage write failure不改变planned terminal outcome；只有accepted terminal-bound refs进入Budget/query；orphan不可见。
8. 十二个crash窗口与十个concurrency schedule全部有exact call count/winner；无自动Model retry。
9. public/error/log/fixture正文、secret、owner、endpoint、raw observation零泄漏；P0不导出UsageApi/query。
10. 第7.3节四个direct命令exact exit0；aggregate VAL-003不得替代focused gate。

实现发现需要改变Usage/Attempt public或Port Contract、provenance/cost关系、pricing/terminal source、preimage/codec、rounding、storage/terminal顺序、error precedence或allowlist时立即停止。报告exact symbol/case、唯一owner、最小修订和解锁条件；不得在本WO顺手修改上游。

Handoff只包含scoped Git diff、四个命令结果和未决问题；不生成附属交付目录、manifest或旁路状态文件。

## 9. 开工顺序

1. ITEM-04关闭WO-004并接受revision-bearing terminal source及usage ref/digest binding顺序。
2. ITEM-03 WO008冻结pricing snapshot/digest；ITEM-11/ACT010接受token observation source。
3. ITEM-03维护者上收CTR-005 schema/error/preimage/cost rule；Plan移除WO06-003 write依赖，增加ITEM02 AtomicStore/Clock producer、第五文件与focused IDs。
4. Sol复审第4～8节与accepted source byte-equivalent，只把设计改为`ready / blocked`。
5. 所有direct producer实现accepted后，执行状态才改为`ready`。
6. 执行者只改五个allowlist文件并运行四个direct命令；任何漂移按第8节停止。

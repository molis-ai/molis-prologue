# WO-ITEM-06-008-A 技术任务书（permission rule-set topology correction）

> 本页是一次docs-only owner correction：current bytes已接受ITEM-12的immutable aggregate registration，不创建runtime registry或产品实现。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-06` / `ACT-ITEM-06-008-A` |
| Design anchor / revision | `permission-rule-set-topology-correction-v1` / `1` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | `accepted`；docs-only correction，无产品allowlist |
| 优先级 / Milestone | `P0 correction` / `M2` |
| 精确前置 | WO-ITEM-06-004/007均`done/accepted`；ITEM-12 WO-001/002/003均`done/accepted`；`CTR-ITEM-12-006` current |
| 迁移分类 | ITEM-06 topology correction=`N/A`；下游ITEM-12 registration=`全新实现`；Adeptify无对应Admin aggregate，不复制代码 |

## 1. 功能与目标

把ITEM-06 14-row domain topology中的ITEM-12行从逐rule resource `permission-rule`纠正为immutable single-row aggregate `permission-rule-set`。一个set revision的完整canonical rules数组只存在于一个Admin row；成员变化通过set revision+1完成，不建立逐rule rows。

Correction exact接受：owner=`ITEM-12`，registration path=`packages/sdk/src/policy/admin-registration.ts`，delete capability=`enabled`，delete policy=`revoke_on_next_use`，current no-active declaration由`CTR-ITEM-12-006`支撑。结果只解除ITEM-12 WO-004的唯一external Contract blocker，不完成或部分完成ACT-008 domain matrix。

## 2. 必要背景与系统边界

### 2.1 Current source gap与编号裁决

完整审计ITEM-06 README/Plan/Contract/Behavior及`work-orders/` registry后，现有ID依次为001、002/A/B、003/A、004、005、006/A、007/A、008、009、010；`008-A`未占用，且语义位于accepted generic/conformance primitives与blocked ACT-008 aggregate之间，因此选择`WO-ITEM-06-008-A`，不覆盖或复用其他correction ID。

Actual source没有runtime registration registry：ITEM-06 Plan明确每个domain唯一拥有definition、validator、repository adapter、application Admin service与registration source；ACT-008只拥有三个future test-only shared matrix文件。Current gap只是ITEM-06 docs topology仍写逐rule kind/factory，而ITEM-12 WO-004已经闭合single-row aggregate Contract。

### 2.2 精确owner与非目标

- ITEM-06拥有generic mutation/query/delete/no-active seams与topology declaration，不写ITEM-12 product source。
- ITEM-12 WO-004唯一拥有`rule-set.ts`、`admin-registration.ts`、hand-authored fixture与focused test；同一source不分配给本correction。
- ACT-008未来只静态消费另行交付的`permissionRuleSetAdminConformanceFactory`，其shared matrix fixture/manifest/test继续由ACT-008唯一owner串行修改且当前blocked。
- 不改Kernel/generic API、public/Host、Store/Clock、conformance runner、profile/evaluator/approval ledger；不建逐rule rows、第二Store、第二writer或第15个matrix row。

## 3. 架构位置与调用链

```text
ITEM-06 current topology owner
→ register one domain kind: permission-rule-set
→ owner path: ITEM-12 packages/sdk/src/policy/admin-registration.ts
→ ITEM-12 WO-004 composes accepted ITEM-06 mutation/query/delete
→ delete uses accepted no-active adapter for current CTR-ITEM-12-006 declaration
→ one immutable permission-rule-set row per exact set revision

future ACT-008 (still blocked)
→ static import permissionRuleSetAdminConformanceFactory after a domain owner WO supplies it
→ read-only aggregate matrix; never writes ITEM-12 registration source
```

Owner/runtime identity只在ITEM-12 registration factory composition注入；public input不带owner、policy、capability或no-active override。Generic ITEM-06 algorithm、error与durability bytes保持accepted source不变。

## 4. 技术逻辑

### 4.1 Exact topology replacement

本correction是replace而非add：14-row index 3从`permission-rule`改为`permission-rule-set`，owner/CTR/path/capability/policy保持ITEM-12、`CTR-ITEM-12-001/006`、policy registration path、`enabled/revoke_on_next_use`。ACT-008 future named export同步为`permissionRuleSetAdminConformanceFactory`，但不加入ITEM-12 WO-004 core implementation allowlist；未有独立domain conformance WO前ACT-008仍blocked。

### 4.2 Single-row与no-active eligibility

Topology只允许一个aggregate Admin resource row承载一个exact set revision；child `permission-rule` ref只是aggregate value内的domain fact，不是Admin resource kind。Generic create/update/query/delete/no-active services由accepted ITEM-06 source提供，不复制算法、error、codec或Store。

Current declaration exact为`{schemaVersion:1,kind:"permission-rule-set",registrationVersion:1,contractId:"CTR-ITEM-12-006",activeReferenceCreatePaths:"none"}`。WO-003 pure profile resolver与ephemeral evaluator input不创建durable active relation，因此current no-active资格成立；未来profile/Character/Runtime persistence新增第一条active ref前，ITEM-12必须先替换为同一relation transaction adapter。

### 4.3 Exact write owner与allowlist

本correction的产品execution allowlist为empty：不创建或修改任何`packages/**`、`scripts/**`或config/package文件。Docs correction只触及：

1. ITEM-06 `README.md`、`plan.md`、`contract.md`、`behavior.md`、本WO与WO-008 topology projection；
2. ITEM-12 WO-004与README的blocker/readiness projection；
3. roadmap中ITEM-12的一行必要状态投影。

下游ITEM-12 WO-004仍是产品唯一write owner，exact allowlist保持四个path：

1. `packages/sdk/src/policy/domain/rule-set.ts`
2. `packages/sdk/src/policy/admin-registration.ts`
3. `packages/sdk/test/fixtures/item-12/permission-rule-set-admin.v1.json`
4. `packages/sdk/test/item-12/p0/permission-rule-set-admin.test.ts`

其中registration source只能由WO-004串行创建；本correction与ACT-008都不得写。Adeptify disposition为N/A/全新实现，无vendor copy或登记需求。

## 5. Contract

### CTR-ITEM-06-003

**Surface：** accepted generic delete/no-active Contract上的domain topology registration；不新增generic type、function、error或runtime registry。

**输入 / 输出：** ITEM-12 current `permission-rule-set` aggregate declaration + registration-fixed `enabled/revoke_on_next_use` + no-active declaration → accepted generic target-row tombstone/delete行为；topology仍恰好14 rows。

**稳定错误：** 全部复用CTR-ITEM-06-003既有Admin/Runtime errors；本docs correction无runtime call、partial result或新error code。

**Mock / 消费方：** ITEM-12 WO-004 production registration与focused fixture消费accepted seams；future ACT-008只消费domain conformance factory/result，不是core consumer或writer。

**版本：** generic delete/no-active schema仍为1；`permission-rule-set` registration version为1。Kind、single-row semantics、delete policy或active-reference eligibility变化需要owner Contract review。

## 6. 行为与边界

| Case | Trigger | Exact result |
|---|---|---|
| `CASE-01 ID` | enumerate all ITEM-06 WO IDs | `008-A`唯一、collision-free，README顺序位于007-A与008之间 |
| `CASE-02 cardinality` | replace current ITEM-12 row | matrix topology仍14 kinds；无`permission-rule` Admin row与第15行 |
| `CASE-03 owner/path` | inspect topology | `permission-rule-set`唯一owner ITEM-12，path exact为policy `admin-registration.ts` |
| `CASE-04 delete` | inspect registration facts | capability/policy exact `enabled/revoke_on_next_use`，public无override |
| `CASE-05 aggregate` | add/remove/change a child rule | future WO-004创建set revision+1 single row；不mutate child Admin row |
| `CASE-06 no-active` | current pure profile/evaluator inputs | declaration `CTR-ITEM-12-006/none` eligible；generic target-row adapter可用 |
| `CASE-07 future relation` | durable profile/Character/Runtime active ref becomes reachable | activation前必须替换为domain transaction adapter；不能继续count=0 |
| `CASE-08 owner isolation` | correction accepted | product diff 0；ITEM-12 exact四文件唯一；ACT-008 matrix files仍blocked/unmodified |

必须杀死六个design mutant：`M01-keep-per-rule-kind`、`M02-add-fifteenth-row`、`M03-item06-writes-domain-source`、`M04-change-delete-policy`、`M05-per-rule-or-second-store`、`M06-no-active-forever`。CASE-02～08与VAL-ITEM-06-029直接绑定这些错误；不能用文案近似、alias kind或future ACT-008通过替代current owner acceptance。

安全/并发/恢复边界不增加runtime状态：docs correction没有I/O、CAS、clock、mutex、rollback或reconciliation。下游并发/idempotency/restart沿accepted generic seams；ACT-008 shared files只能由其owner未来串行修改。

## 7. 验收

### Direct validation

全部`cwd=/Users/yijunwang/code/prologue`，argv逐元素直传，expected exit `0`。

### VAL-ITEM-06-028 docs gate（120s）

```json
["node","scripts/check-docs.mjs"]
```

### VAL-ITEM-06-029 topology/owner gate（30s）

```json
["node","--input-type=module","--eval","import fs from'node:fs';const ps={plan:'docs/items/ITEM-06-admin-registry/plan.md',matrix:'docs/items/ITEM-06-admin-registry/work-orders/WO-ITEM-06-008.md',correction:'docs/items/ITEM-06-admin-registry/work-orders/WO-ITEM-06-008-A.md',item12:'docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-004.md'};const t=Object.fromEntries(Object.entries(ps).map(([k,p])=>[k,fs.readFileSync(p,'utf8')]));for(const k of ['plan','matrix'])if(t[k].includes('permissionRuleAdminConformanceFactory'))throw new Error('OLD_FACTORY:'+k);for(const k of ['plan','matrix','correction','item12'])for(const v of ['permission-rule-set','packages/sdk/src/policy/admin-registration.ts','enabled','revoke_on_next_use'])if(!t[k].includes(v))throw new Error('MISSING:'+k+':'+v);const n=t.plan.split('\\n').filter(l=>l.startsWith('| ')&&l.includes('permission-rule-set')&&l.includes('| ITEM-12 / CTR-ITEM-12-001')).length;if(n!==1)throw new Error('ROW_COUNT:'+n);for(const p of ['packages/sdk/src/policy/domain/rule-set.ts','packages/sdk/test/fixtures/item-12/permission-rule-set-admin.v1.json','packages/sdk/test/item-12/p0/permission-rule-set-admin.test.ts'])if(!t.item12.includes(p))throw new Error('ALLOWLIST:'+p);"]
```

### VAL-ITEM-06-030 argv syntax（30s）

```json
["node","--input-type=module","--eval","import fs from'node:fs';const s=fs.readFileSync('docs/items/ITEM-06-admin-registry/work-orders/WO-ITEM-06-008-A.md','utf8');const bs=[...s.matchAll(/```json\\n([\\s\\S]*?)\\n```/gu)].map(m=>m[1]);if(bs.length!==4)throw new Error('ARGV_COUNT:'+bs.length);for(const [i,b]of bs.entries()){const a=JSON.parse(b);if(!Array.isArray(a)||a.some(v=>typeof v!=='string'))throw new Error('ARGV_'+i)}"]
```

### VAL-ITEM-06-031 scoped diff / whitespace（30s）

```json
["node","--input-type=module","--eval","import fs from'node:fs';import{spawnSync}from'node:child_process';const ps=['docs/items/ITEM-06-admin-registry/README.md','docs/items/ITEM-06-admin-registry/plan.md','docs/items/ITEM-06-admin-registry/contract.md','docs/items/ITEM-06-admin-registry/behavior.md','docs/items/ITEM-06-admin-registry/work-orders/WO-ITEM-06-008.md','docs/items/ITEM-06-admin-registry/work-orders/WO-ITEM-06-008-A.md','docs/items/ITEM-12-policy-sandbox/README.md','docs/items/ITEM-12-policy-sandbox/work-orders/WO-ITEM-12-004.md','docs/items/ITEM-01-repository-governance/roadmap.md'];for(const p of ps){const s=fs.readFileSync(p,'utf8');if(!s.endsWith('\\n'))throw new Error('EOF:'+p);for(const[l,n]of s.split('\\n').map((v,i)=>[v,i+1]))if(/[ \\t]+$/u.test(l))throw new Error('WS:'+p+':'+n)}const r=spawnSync('git',['diff','--check','--',...ps],{stdio:'inherit'});if(r.status!==0)process.exit(r.status??1);"]
```

### Definition of Done

- [x] collision-free `008-A`登记并位于007-A后、008前；设计`ready`、docs correction`done/accepted`。
- [x] ITEM-12 topology只替换为single-row `permission-rule-set`，14-row cardinality不变。
- [x] owner/path、`enabled/revoke_on_next_use`与current no-active eligibility exact；future active path replacement gate明确。
- [x] correction产品allowlist为空；generic Kernel/API、domain source与ACT-008 shared matrix文件零修改。
- [x] ITEM-12 WO-004 exact四文件仍是唯一产品write owner并投影`ready/ready`。
- [x] CASE-01～08、M01～M06由current docs/VAL-029闭合；VAL-028～031全部exit0。

## 8. 失败与恢复

若current owner audit发现`008-A`碰撞、14-row cardinality漂移、ITEM-12另有durable active-reference create path或registration source已由其他WO占用，本correction必须停止并回到owner review，不能加alias row、第二Store或临时factory。

Docs correction没有durable partial state。Markdown patch中断由check-docs、topology gate与scoped diff暴露；只修正本页第4.3节doc scope，不回滚其他agent/user已有改动。ACT-008未来执行失败只影响其shared matrix owner，不反向撤销本topology acceptance或WO-004已commit的domain rows。

## 9. 开工顺序

1. 已完成：枚举全部WO ID与actual registration topology，选择collision-free `008-A`。
2. 已完成：替换ITEM-12 topology row、factory projection、no-active eligibility与owner边界；产品source零修改。
3. 已完成：投影ITEM-12 WO-004/README为`ready/ready`，roadmap只更新一行；ACT-008仍blocked。
4. 已完成：运行VAL-028～031并对照CASE/Mutant/DoD；交付给Terra只需读取ITEM-12 WO-004 exact四文件，不依赖本聊天。

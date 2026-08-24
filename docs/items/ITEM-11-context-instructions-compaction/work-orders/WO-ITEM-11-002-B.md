# WO-ITEM-11-002-B Nested rule precedence resolver（pre-loaded snapshots；无 path / glob dialect / persist）

> 本页是 ACT-ITEM-11-002 的下一份 JIT 切片。它只把已经授权、已经分类的 rule snapshot 与 root-relative display path 收成确定性 nested precedence；不是 instruction-loader，不读 path/body，不发明 glob dialect 或 auto matcher，不写 Session，也不把父 `WO-ITEM-11-002` / `WO-ITEM-11-001` 标 ready。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-11` / `ACT-ITEM-11-002` 切片 `11-002-B` / `CTR-ITEM-11-019` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 验收结论 | leftover unique nested rule resolver：resolveContextRulesV1 调 002-A；focused 28/28；002-A 回归 9/9；isolated tsc 0；ARCHITECTURE_VALID；fresh review Blocker/P1=`0/0`；无 path/glob dialect/Session |
| 优先级 / Milestone | `P0` / `M4` |
| 已完成前置 | `WO-ITEM-11-002-A` `done/accepted` |
| 可观察交付 | `resolveContextRulesV1`：closed snapshots + target display path + explicit refs → frozen ordered winning rules 与两枚确定性 fingerprint，或稳定错误 |
| 迁移分类 | `借鉴`；CTR-ITEM-11-003 / A-15b nested AGENTS.md 更深覆盖 + 同目录同 identity 冲突；Adeptify 本机 path 不存在，vendor copy=`0` |

## 0. 复杂度必要性审查与 Blockers

### 当前必须

- 002-A 只分类 `mode` 四字面。nested override / 同目录冲突 / scope prefix / four-mode 注入仍是孤立 Contract 句，后继只能猜 winner。
- 保持纯计算。instruction-loader、ITEM-13 path、ITEM-32 ContextSource 与 glob dialect 都还不稳定；加入 I/O 会猜 foreign owner。

### 可以延后

- glob 方言与真实 pattern match（本刀 glob 只消费 caller 预计算 `globMatches`）。
- auto matcher 的 versioned 输入（mode、safe file metadata、explicit intents）；本刀只消费 `autoApplies`。
- instruction-loader / `ContextSourcePort` / ITEM-13 discovery、body read、Policy fresh check。
- persisted `context-rule-receipt`、Session CAS、`FX-ITEM-11-002` virtual-file bundle、001 final snapshot。

### 应当删除

- AtomicStore、Clock、path-reader callback、第二套 packing reducer、provisional public API、Policy glob import、`context-source/` deep import。
- 把 structural ExactRef 当授权，或把 resolver fingerprint 冒充最终 `packFingerprint` / `context-rule-receipt`。

| blocker / dependency | 本切片判断 |
|---|---|
| ITEM-13 CTR-002/003 path / read | 已 accepted；本切片不读 path/body，因此不是前置 |
| ITEM-32 ContextSource Port | ITEM-32 独占 `packages/sdk/src/context-source/**`；本切片不创建 `context-source-port.ts` |
| ITEM-12 Policy glob | 权限 glob 另一 owner；禁止 import `policy/**` |
| Tokenizer / Session CAS / 001 整页 | 诚实 out of scope |

## 1. 功能与目标

内部调用方把已在各自 owner 边界完成授权与 mode 分类的 rule snapshot 交给本函数，并给出 root-relative target display path 与显式 requested refs。本函数校验闭集、调用 accepted `classifyContextRuleModeV1`，按 CTR-003 做 scope / mode 过滤与 nested identity override，返回不可变 winning rules。相同 snapshot 集合即使输入顺序不同，也产生完全相同的 rules 与 fingerprints。

成功不表示 source 仍 fresh、不表示允许读规则正文、不表示 receipt 已写入 Session，也不授权 Capability / Policy 放宽。后继 loader 必须重新消费 owner / Policy / path facts。

### 1.1 非目标

instruction-loader；glob dialect / micromatch / gitignore pathspec；auto matcher 算法；ITEM-13 path/body；ITEM-32 ContextSource；Session/Operation CAS；final snapshot；TokenizerPort；public/composition；`FX-ITEM-11-002`。

## 2. 必要背景与系统边界

CTR-ITEM-11-003：同 identity 更深替换浅层；不同 identity 合并；同目录同 identity → `RULE_IDENTITY_CONFLICT`；`manual` 仅当 `explicitlyRequestedRuleRefs` 出现且 scope 匹配；`glob` 只对 normalized root-relative display path 匹配，不得碰绝对路径。本刀把 glob/auto 的「是否命中」收成 caller 已证明的布尔事实，如同 001-E 收 pre-counted tokens，不发明 dialect。

Display path 界对齐 ITEM-13 `safeRelativeDisplay` 最大 4351 UTF-8 bytes；本切片不 import ITEM-13。

## 3. 架构位置与调用链

```text
future authorized instruction-loader / glob-auto matcher
→ resolveContextRulesV1({ schemaVersion:1, rules, targetDisplayPath, explicitlyRequestedRuleRefs })
  → validateExactRef(rule.ref)
  → accepted classifyContextRuleModeV1
  → decode identity / scopeDisplayPath / mode-specific closed keys
  → scope prefix + mode filter
  → same-directory identity conflict → deepest-wins override
  → canonical fingerprints + frozen ResolvedContextRulesV1
→ future instruction-loader / ContextPack builder
```

实现位于 `agent/application`，只向 `agent/domain/rule-mode.ts` 与 `kernel` 依赖。不得 deep import ITEM-03/04/08/12/13/32。

## 4. 技术逻辑

### 4.1 Exact input / output

```ts
interface ContextRuleSnapshotV1 {
  ref: ExactRef<"context-rule">;
  identity: string;
  scopeDisplayPath: string;
  mode: "always" | "auto" | "glob" | "manual";
  globMatches?: boolean; // glob 必填；其他 mode extra
  autoApplies?: boolean; // auto 必填；其他 mode extra
}

interface ResolvedContextRuleV1 {
  ref: ExactRef<"context-rule">;
  identity: string;
  scopeDisplayPath: string;
  mode: ContextRuleSnapshotV1["mode"];
}

interface ResolvedContextRulesV1 {
  schemaVersion: 1;
  rules: readonly ResolvedContextRuleV1[];
  inputFingerprint: `sha256:${string}`;
  resolvedFingerprint: `sha256:${string}`;
}

function resolveContextRulesV1(input: {
  schemaVersion: 1;
  rules: readonly ContextRuleSnapshotV1[];
  targetDisplayPath: string;
  explicitlyRequestedRuleRefs: readonly ExactRef<"context-rule">[];
}):
  | { status: "ok"; value: ResolvedContextRulesV1 }
  | { status: "error"; code: "RULE_SYNTAX_INVALID" | "RULE_SCOPE_OUTSIDE_ROOT" | "RULE_IDENTITY_CONFLICT" };
```

Root、rules、explicit refs 与每条 snapshot 都是 exact own enumerable data-property closed graph。Array 必须 dense、`Array.prototype`、无 named/symbol/accessor key。`rules.length` 与 `explicitlyRequestedRuleRefs.length` 均为 `0..256`。`schemaVersion` 必须是 `1`。

`identity`：UTF-8 `1..256` bytes，无 NUL / unpaired surrogate。

Display path（`targetDisplayPath` 与 `scopeDisplayPath`）：UTF-8 `0..4351` bytes；`""` = root（零 segment）。否则按 `/` 切开：禁止前导/尾随 `/`、空 segment、`.`、`..`、`\`、NUL、unpaired surrogate。越界 → `RULE_SCOPE_OUTSIDE_ROOT`。本切片不解析 `OpaquePathRef`、不读 inode。

Mode 闭集按 mode 收键：

| mode | 恰好这些 own enumerable 键 |
|---|---|
| `always` / `manual` | `ref, identity, scopeDisplayPath, mode` |
| `glob` | 上列 + `globMatches`（boolean，禁止 `-0` / 0/1） |
| `auto` | 上列 + `autoApplies`（boolean，禁止 `-0` / 0/1） |

缺键 / extra-key / 未知 mode → `RULE_SYNTAX_INVALID`。每条必须真实调用 `classifyContextRuleModeV1({ mode })`；其错误原样映射为 `RULE_SYNTAX_INVALID`。重复 `ref.id+revision` → `RULE_SYNTAX_INVALID`。显式 requested refs 同样 closed ExactRef；重复 → `RULE_SYNTAX_INVALID`。未出现在 snapshots 中的显式 ref 不注入、不报错。

### 4.2 控制顺序

1. Descriptor-safe decode root / arrays / target path；失败不调用 002-A。
2. 校验 explicit refs。按输入索引逐条 structural copy `ref`，调用 002-A，再校验 identity/scope/mode 键；首个失败停止。
3. Scope：`inScope` 当且仅当 `scopeDisplayPath===""` 或 `target===scope` 或 `target` 以 `scope+"/"` 开头。
4. Mode 过滤：`always` 且 inScope；`glob` 且 inScope 且 `globMatches===true`；`auto` 且 inScope 且 `autoApplies===true`；`manual` 且 inScope 且 ref 出现在 explicit 集合。
5. 过滤后按 `identity` 分组。同 identity 若有两条 `scopeDisplayPath` 相等 → `RULE_IDENTITY_CONFLICT`。否则只保留 segment 数最大者（更深覆盖）。不同 identity 合并。
6. 排序：scope segment 数升序（root→leaf）→ `identity` UTF-8 bytes 升序 → `canonicalExactRefBytes(ref,"context-rule")` 升序。计算 fingerprints，deep-freeze 一次返回。

不得自己重写 002-A；不得在校验成功前调用 Port；不得读 path。

### 4.3 确定性 fingerprint

`frame(x)=uint32-be(byteLength(x))||x`。整数无前导零十进制 UTF-8；boolean `true|false`；ExactRef 用 accepted `canonicalExactRefBytes`。Display path 与 identity 用合法 UTF-8 raw bytes。

```text
ruleBytes = utf8("prologue-context-rule-snapshot-v1\0")
  || frame(refBytes) || frame(identity) || frame(scopeDisplayPath) || frame(mode)
  || frame(globMatches? "true"|"false"|"absent")
  || frame(autoApplies? "true"|"false"|"absent")

inputFingerprint = sha256Digest(
  utf8("prologue-context-rule-resolver-input-v1\0")
  || frame(targetDisplayPath)
  || frame(canonicalExactRefBytes(explicitRef,"context-rule")) in id/revision 升序
  || frame(ruleBytes) in ref id/revision 升序
)

resolvedFingerprint = sha256Digest(
  utf8("prologue-context-rule-resolver-output-v1\0")
  || frame(inputFingerprint)
  || frame(canonicalExactRefBytes(rule.ref,"context-rule")) in §4.2 最终顺序
)
```

此处不派生 `ExactRef<"context-rule-receipt">`，也不生成最终 `packFingerprint`。

### 4.4 精确 allowlist

实现只允许修改：

```text
packages/sdk/src/agent/application/rule-resolver.ts
packages/sdk/test/fixtures/item-11/rule-resolver.v1.json
packages/sdk/test/item-11/p0/rule-resolver.test.ts
```

只读依赖：`kernel/admin/exact-ref.ts`、`kernel/sha256.ts`、`agent/domain/rule-mode.ts`。

禁止修改 accepted Domain 源码、foreign Item、barrel/public/composition、Store/Host、`instruction-loader.ts`、`context-source-port.ts`、现有 fixture。禁止新增依赖。不得占用 `FX-ITEM-11-001`～`013`。

## 5. Contract

### CTR-ITEM-11-019

**Surface：** `packages/sdk/src/agent/application/rule-resolver.ts#resolveContextRulesV1`；internal only，无 package export。

**输入 / 输出：** closed pre-authorized snapshots + target display path + explicit refs → detached frozen ordered `ResolvedContextRulesV1`；输入数组重排 exact-equal。

**稳定错误：** `RULE_SYNTAX_INVALID`、`RULE_SCOPE_OUTSIDE_ROOT`、`RULE_IDENTITY_CONFLICT`。不发 source/Policy/Tokenizer/Session 错误。不发明 `RULE_MODE_INVALID`。

**Mock / 消费方：** literal `FX-ITEM-11-014`；future instruction-loader / glob-auto matcher 与 ContextPack builder。Mock 不获得 Host/Policy 证明。

**版本：** resolver schema / canonical preimage / 256 cap / identity override / fingerprint tag 均为 `1`；改变任一项需新版本或 contract review。

## 6. 行为与边界

- 正常：相同语义 snapshot 集合、target 与 explicit refs 得到 byte-equal detached frozen output；输入顺序不影响结果。更深同 identity 替换浅层；不同 identity 都保留。
- 安全：不含正文、prompt、absolute path、secret、callback；任何错误时 Port/read/write/Clock/Date 调用均为零。rules 不能扩大 Policy/hard deny。
- 并发：纯同步函数，无共享 mutable state。
- 崩溃/恢复：没有 durable write；重跑相同输入得到相同结果。
- 幂等：这里的确定性不是 durable replay receipt。
- 取消/超时：N/A；无异步工作。

## 7. 验收

`rule-resolver.v1.json` 固定 `schemaVersion=1`、`fixtureId="FX-ITEM-11-014"`、`contractVersion=1`。至少覆盖：mixed always/glob/auto/manual golden；输入逆序仍 exact-equal；更深同 identity 替换；同目录同 identity 冲突；manual 未请求不注入；globMatches false 不注入；autoApplies false 不注入；root scope `""`；`..` / 绝对 path / 空 segment → `RULE_SCOPE_OUTSIDE_ROOT`；invalid ExactRef / extra-key / 257 rules；accessor/hole/custom-prototype；fingerprint golden。

测试必须证明：每条合法 snapshot 真实调用 `classifyContextRuleModeV1`；源码不含 `AtomicStore`、`Date`、`Clock`、`TokenizerPort`、`session/`、`model/`、`host/`、`policy/`、`context-source/`、`public/`；返回与 nested arrays/objects 全部 frozen 且与 caller mutation 脱钩。

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-11/p0/rule-resolver.test.ts packages/sdk/test/item-11/p0/rule-mode.test.ts
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --module NodeNext --moduleResolution NodeNext --target ES2024 --lib ES2024,DOM --verbatimModuleSyntax --exactOptionalPropertyTypes --noUncheckedIndexedAccess --types node,vitest/globals packages/sdk/src/agent/application/rule-resolver.ts packages/sdk/test/item-11/p0/rule-resolver.test.ts
git diff --check -- packages/sdk/src/agent/application/rule-resolver.ts packages/sdk/test/fixtures/item-11/rule-resolver.v1.json packages/sdk/test/item-11/p0/rule-resolver.test.ts
node scripts/check-architecture.mjs --verify-only
```

### Definition of Done

- [ ] exact allowlist 三文件；无 accepted/foreign source 修改
- [ ] nested override、同目录冲突、scope/mode 过滤与两 fingerprints 逐 fixture byte-exact
- [ ] reordered input exact-equal；越 root / invalid closed graph fail closed
- [ ] I/O、Port、Session/Operation、persist、public/composition、glob dialect 为零
- [ ] focused + 002-A 回归 + isolated tsc + architecture + diff-check 通过
- [ ] fresh scoped review Blocker/P1=`0/0`
- [ ] 不得把 002 / 001 / 009 整页标 ready

`check-docs` 当前存在大量本 WO 之外的历史失败，不作为实现者无法满足的 DoD；实现者只需确认其输出没有新增 `ITEM-11` / `WO-ITEM-11-002-B` 问题，并单独报告全仓历史基线。

## 8. 失败与恢复

任一结构、ref、mode、path grammar、conflict 或 digest 异常都收敛为稳定 error，返回 partial value=0。若实现需要 source body、glob dialect、auto matcher、Policy、Tokenizer、Session store、`context-rule-receipt` persist 或 public export，立即停止并回到 `contract_review`，不得用 callback/duck type/compat shim 绕过。

## 9. 开工顺序

1. 确认本页进入实现时为 `ready / ready`，且 `002-A` 仍 accepted。
2. 先写 `FX-ITEM-11-014` golden 与失败矩阵，再实现单一 resolver 文件。
3. 运行 §7；只修本切片新增失败。
4. fresh scoped review 后由主 Session 更新 done/accepted；不得自行改 public surface 或父 WO 状态。

# WO-ITEM-12-006 Hard-deny Canonical Source

> 本文件是这个 Work Order 的唯一技术需求书。它只交付 immutable versioned source；Host command/path/network classification 与 per-touch enforcement 是 blocked 后继，不能由实现者补猜。

| 项目 | 值 |
|---|---|
| Item / Action / Contract | `ITEM-12` / `ACT-ITEM-12-006-A` / `CTR-ITEM-12-012` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 优先级 / Milestone | `P0` / `M2` |
| 覆盖 | `P-04c/P-06/T-20/SCEN-05/SEC-02/03/04/10`；不新增 requirement |
| 精确前置 | WO-ITEM-02-001、WO-ITEM-12-001/002 均 `done/accepted`；Architecture §9/§10 current |
| 迁移分类 | `借鉴`；Adeptify 只提供 fail-closed / deny-first / IP 与 path guard 方向，vendor copy=`0` |

## 1. 功能与目标

交付 `hard-deny-corpus-v1`：一个 package 内置、不可由 user/project/org/Admin/Plugin/Skill/姿态减少的 canonical security catalog，以及 pure current lookup 与 closed catalog query。`getCurrentHardDenyCorpus()` 必须向 WO-009 提供 required singleton binding：`sourceVersion="hard-deny-corpus-v1"`、`sourceRef=null`、`contentDigest=sha256(canonical corpus bytes)`。Dangerous、`never`、always-allow 或普通 managed rule 都不能改变它。

本切片不声称危险请求已被 Host 识别或阻断。它不接收 raw command string、absolute path、URL、IP、DNS answer 或 redirect；不创建 `prologue-network`、Rust transport、public facade、PolicyReceipt、approval/grant/fence/lease 或 Host authority。`ACT-ITEM-12-006-B` 仍 blocked：未来只把 ITEM-13 command/root-guard 与 ITEM-03/Host network owner 的 verified facts 投影到本 catalog，并在每次 touch 重验。Catalog query 的 hit/null 不是 allow/deny decision；null 永远不能当授权。

## 2. 必要背景与系统边界

- Current `PolicyTarget.process` 只有 basename+argv，不能证明 executable resolution；path 只有 opaque root+relative segments，不能表达 physical sensitive prefix/symlink；network 只有 canonical origin，不能证明 IP/DNS/redirect。
- Accepted ITEM-13 `root_guard` 已唯一拥有 absolute/sensitive/device/no-follow/canonical physical path truth；复制其 prefix set 会产生第二事实源。
- ITEM-03 WO-012/022 明确因 network Host、DNS/IP/redirect、typed bridge/ACL 等未 accepted 而 blocked；仓库没有 `crates/prologue-network`，Architecture 中该 crate 是 transport owner，不是本 corpus owner。
- Adeptify `permission.ts` 的 shell regex、raw checker/path string prefix不能迁移；`authorized_root_commands.rs` 的敏感路径已被 ITEM-13重塑；`url_policy.rs` 只借鉴 fail-closed分类方向。故本WO clean implementation，无VENDOR登记。

现有 requirement 与 Architecture 已明确 hard floor、Host physical owner和 single evaluator，足够完成 source；不修改 requirements/architecture。由于 Host fact vocabulary与执行 seam未形成 accepted fixed point，source 与 integration 必须拆开。

## 3. 架构位置与调用链

```text
package-fixed corpus literals
→ ITEM-12 canonical bytes + accepted sha256Digest
→ getCurrentHardDenyCorpus() {sourceVersion, sourceRef:null, contentDigest, value}
→ WO-009 HardDenyCurrent resolver freezes version+digest in permission snapshot

future verified command/path/network fact                 # ACT-006-B, blocked
→ exact owner projection + current corpus version/digest
→ queryHardDenyCorpus()                                    # catalog membership only
→ ITEM-12 effective-policy composition / Host same-touch assert
→ deny or continue to accepted evaluatePolicy exactly once
→ ITEM-10 Effect + Host execute/receipt
```

本 module 是 corpus value/digest/current singleton 的唯一 owner；不成为 command/path/network fact owner，也不建立第二 evaluator。真实执行必须同时验证 permission snapshot 所绑 version+digest、current corpus，以及该 touch 的 Host fact。

## 4. 技术逻辑

Production只承担四步pure pipeline：内置exact semantic entries；closed canonicalize并按固定rank排序；以accepted `sha256Digest`计算current content identity；按exact version/domain/classification做只读membership query。它没有状态转换或fallback：valid current得到snapshot，valid known query得到hit，valid unknown query得到null，invalid/version drift抛稳定错误。Query不会调用`evaluatePolicy`，未来effective composition也不能把它做成并行decision engine。

Corpus semantics与fact truth分离：v1冻结“哪些安全类别永远不能被配置关闭”；ACT-006-B才冻结“哪个owner以什么事实证明某次请求属于这些类别”。Process executable resolution归command Host；path绝对/sensitive/symlink/device归ITEM-13；network DNS/IP/redirect归ITEM-03/Host。后继只能消费这些owner facts，不能从本entries反向推导raw classifier。

## 5. Contract

### CTR-ITEM-12-012

**Surface：** internal pure `hard-deny-corpus-v1` value/current/query，唯一source owner为`packages/sdk/src/policy/domain/hard-deny.ts`；不从public/subpath导出，不含Host/PolicyReceipt/Effect/transport。

**输入 / 输出：** current无input并返回required singleton `{sourceVersion,sourceRef:null,contentDigest,value}`；authoritative value/hit只输出domain-discriminated closed entry union，query仍可接收canonical unknown classification string并返回safe catalog hit或null。全部output fresh/detached/deep-frozen；无raw command/path/network或authority。

**稳定错误：** malformed为`HARD_DENY_INPUT_INVALID/validation/false/none`与closed reason；非current version为`HARD_DENY_VERSION_UNAVAILABLE/unavailable/false/upgrade_runtime`。Normal hit/null不是错误，null不是allow。

**Mock / 消费方：** focused test与future Mock运行production singleton/query；WO-009消费current version+digest。ACT-006-B、ITEM-13、ITEM-03/Host只做后继projection/enforcement，不能修改v1或把query当fact proof。

**版本：** corpus/source=`hard-deny-corpus-v1`；entry、semantic meaning、canonical frame/order、digest、query/error或singleton current变化均须新version、security review与release note，runtime不提供降级/override。

唯一 production 文件为 `packages/sdk/src/policy/domain/hard-deny.ts`，只可 value-import accepted `sha256Digest`。Exact internal surface：

```ts
export type HardDenyDomainV1 = "process" | "path" | "network";
export type HardDenyProcessClassificationV1 =
  | "filesystem-format"
  | "process-amplification"
  | "shell-eval-bypass";
export type HardDenyPathClassificationV1 =
  | "absolute-or-noncanonical"
  | "outside-authorized-root"
  | "sensitive-root"
  | "symlink-or-identity-escape"
  | "unsupported-device-or-special-file";
export type HardDenyNetworkClassificationV1 =
  | "dns-empty-mixed-or-rebound"
  | "plaintext-credential-transport"
  | "private-linklocal-metadata-or-reserved"
  | "redirect-unverified-or-downgraded";
export interface HardDenySemanticGuaranteeByClassificationV1 {
  readonly "filesystem-format": "The Host proves that the command intent creates, formats, or replaces a filesystem on a disk, volume, or device.";
  readonly "process-amplification": "The Host proves that the command intent recursively creates unbounded process amplification.";
  readonly "shell-eval-bypass": "The Host proves that free-form shell or interpreter evaluation bypasses the executable-plus-argv no-shell boundary; ordinary inline code, a bounded ScriptTool, or ordinary interpreter argv is not sufficient.";
  readonly "absolute-or-noncanonical": "The request cannot be represented as the current opaque authorized root plus canonical relative segments.";
  readonly "outside-authorized-root": "The Host proves that the target is not a strict component-wise descendant of the current authorized-root grant.";
  readonly "sensitive-root": "The ITEM-13 Host owner proves that the current root or target is in its protected system-or-credential location class.";
  readonly "symlink-or-identity-escape": "The ITEM-13 Host owner proves that symlink, canonicalization, rename, or identity drift makes the target escape or differ from the previously proven object.";
  readonly "unsupported-device-or-special-file": "The ITEM-13 Host owner proves that the target or an ancestor is in its prohibited device, special-file, or special-subtree class.";
  readonly "dns-empty-mixed-or-rebound": "The Host proves that DNS results are empty or mix allowed and disallowed address classes, or that the connect target no longer matches the verified resolution.";
  readonly "plaintext-credential-transport": "The Host proves that credential material would be sent over plaintext HTTP; URL userinfo or an ordinary plaintext public request alone is not sufficient.";
  readonly "private-linklocal-metadata-or-reserved": "The Host proves that an effective connect target is private, link-local, metadata, reserved, or a mapped equivalent.";
  readonly "redirect-unverified-or-downgraded": "The Host proves that a redirect lacks a fresh Policy and Host check or reduces verified transport or credential safety.";
}
type HardDenyEntryForV1<
  D extends HardDenyDomainV1,
  C extends keyof HardDenySemanticGuaranteeByClassificationV1 & string,
> = Readonly<{
  schemaVersion: 1;
  entryId: `hard-deny.${D}.${C}`;
  domain: D;
  classification: C;
  semanticGuarantee: HardDenySemanticGuaranteeByClassificationV1[C];
}>;
export type HardDenyCorpusEntryV1 =
  | { [C in HardDenyProcessClassificationV1]: HardDenyEntryForV1<"process", C> }[HardDenyProcessClassificationV1]
  | { [C in HardDenyPathClassificationV1]: HardDenyEntryForV1<"path", C> }[HardDenyPathClassificationV1]
  | { [C in HardDenyNetworkClassificationV1]: HardDenyEntryForV1<"network", C> }[HardDenyNetworkClassificationV1];
export interface HardDenyCorpusV1 {
  readonly schemaVersion: 1;
  readonly corpusVersion: "hard-deny-corpus-v1";
  readonly entries: readonly HardDenyCorpusEntryV1[];
}
export interface HardDenyCorpusSnapshotV1 {
  readonly schemaVersion: 1;
  readonly sourceVersion: "hard-deny-corpus-v1";
  readonly sourceRef: null;
  readonly contentDigest: `sha256:${string}`;
  readonly value: HardDenyCorpusV1;
}
export interface HardDenyCorpusQueryV1 {
  readonly schemaVersion: 1;
  readonly sourceVersion: "hard-deny-corpus-v1";
  readonly domain: HardDenyDomainV1;
  readonly classification: string;
}
export interface HardDenyCatalogHitV1 {
  readonly schemaVersion: 1;
  readonly sourceVersion: "hard-deny-corpus-v1";
  readonly contentDigest: `sha256:${string}`;
  readonly entry: HardDenyCorpusEntryV1;
}

export type HardDenySourceErrorReason =
  | "invalid_shape"
  | "invalid_value"
  | "version_unavailable";
export interface HardDenySourceError extends Error {
  readonly name: "HardDenySourceError";
  readonly code: "HARD_DENY_INPUT_INVALID" | "HARD_DENY_VERSION_UNAVAILABLE";
  readonly category: "validation" | "unavailable";
  readonly retryable: false;
  readonly recovery: "none" | "upgrade_runtime";
  readonly reasonCode: HardDenySourceErrorReason;
}

export function getCurrentHardDenyCorpus(): HardDenyCorpusSnapshotV1;
export function queryHardDenyCorpus(input: unknown): HardDenyCatalogHitV1 | null;
```

Query `classification`仍是ASCII `1..96` bytes且exact regex `^[a-z0-9]+(?:[.-][a-z0-9]+)*$`的string，因此canonical unknown可返回`null`；authoritative value/hit不能输出unknown string。每个entry的domain/classification/`entryId`由上面的discriminated/template-literal union锁成同一pair，`semanticGuarantee`也由classification exact索引。所有 output fresh、detached、deep-frozen；无 mutable singleton/cache/latest scan。

Corpus entries exact 为以下 semantic classes；它们是 ITEM-12 policy vocabulary，不是假装 accepted 的 Host DTO：

- process：`filesystem-format`、`process-amplification`、`shell-eval-bypass`；
- path：`absolute-or-noncanonical`、`outside-authorized-root`、`sensitive-root`、`symlink-or-identity-escape`、`unsupported-device-or-special-file`；
- network：`dns-empty-mixed-or-rebound`、`plaintext-credential-transport`、`private-linklocal-metadata-or-reserved`、`redirect-unverified-or-downgraded`。

每个 `entryId` 只能exact派生为 `hard-deny.<domain>.<classification>`，每个`semanticGuarantee`只能是map中该classification的exact sentence。Entries 以 domain rank `process < path < network` 后 `entryId` code-unit升序 canonicalize；duplicate/collision或domain/class/id/guarantee不一致均非法。Canonical bytes exact 为 UTF-8 `prologue-hard-deny-corpus-v1\0` + fixed-key compact JSON，root keys=`schemaVersion,corpusVersion,entries`，entry keys=`schemaVersion,entryId,domain,classification,semanticGuarantee`；digest排除自身。每句guarantee的UTF-8 bytes因此进入content digest；任何 entry/semantics/ordering/frame改变必须发布新 corpus/source version、security review与release note，不得原地改写v1。

上面map中的exact sentence就是每个class的normative semantic guarantee；以下逐项解释不得改变其含义，Host fact owner未来只有证明对应整句保证时才能投影：

- process / `filesystem-format`：verified command intent会在disk、volume或device上创建、格式化或替换filesystem；qm `mkfs` hard denial是当前P-04c证据。
- process / `process-amplification`：verified command intent会递归地产生无界process amplification（fork-bomb语义）；qm fork-bomb hard denial是当前P-04c证据。
- process / `shell-eval-bypass`：verified command intent使用free-form shell/interpreter evaluation绕过P0 executable+argv/no-shell边界或形成SEC-03 interpreter-eval后门；仅出现inline code、运行accepted bounded ScriptTool或普通解释器argv都不足以归类。
- path / `absolute-or-noncanonical`：request不能表示为current opaque root加canonical relative segments，包括absolute、traversal或控制字符形态；source不保存raw值。
- path / `outside-authorized-root`：ITEM-13 physical resolution证明target不是current grant root的strict component-wise descendant。
- path / `sensitive-root`：ITEM-13证明current root或target落入其受保护system/credential location class。
- path / `symlink-or-identity-escape`：ITEM-13证明symlink/canonicalization/rename/identity drift使target逃逸或不再是先前证明的同一对象。
- path / `unsupported-device-or-special-file`：ITEM-13证明target或ancestor属于其禁止的device、special-file或special-subtree class。
- network / `dns-empty-mixed-or-rebound`：Host resolver证明DNS结果为空、同时含allowed/disallowed address class，或connect target不再匹配该次verified resolution。
- network / `plaintext-credential-transport`：Host request/transport owner证明credential material将通过plaintext HTTP发送；只有locator含userinfo或普通plaintext public request本身都不足以归类。
- network / `private-linklocal-metadata-or-reserved`：Host classifier证明任一effective connect target属于private、link-local、metadata、reserved或mapped-equivalent address class。
- network / `redirect-unverified-or-downgraded`：Host redirect owner证明redirect未经过fresh Policy/Host check，或降低已验证transport/credential safety。

这些句子连同entries、canonical frame一起受sourceVersion+contentDigest保护。Classification algorithm、IP/range table、physical predicate和same-touch evidence只归ACT-006-B及Host semantic digest；不能在本source中实现。已发布class不得静默换义；semantic change必须新sourceVersion/digest/security review/release note。qm `src/policy/command-policy.ts`只把`mkfs`与fork bomb标为deny；recursive delete、destructive SQL、remote pipe-to-shell是approval，因此v1不收录。Broad inline-code、privilege-escalation、raw-device-write与generic resource-exhaustion也无稳定current owner语义，删除而非猜测。

Query validation/error precedence exact为：shape/descriptors/prototype → schema/value → version unavailable → lookup。Shape只接受non-null、non-array、`Object.getPrototypeOf(input)===Object.prototype`及exact own keys `schemaVersion/sourceVersion/domain/classification`；禁止symbol/extra key/accessor，四个required key不得继承且必须是own enumerable data descriptor。实现只读descriptor `.value`，不得执行property `Get`或caller getter。任何reflection/Proxy trap异常必须catch为`HARD_DENY_INPUT_INVALID/invalid_shape`，不得泄漏raw exception/message/stack/cause。Schema/value再检查schema literal、domain及sourceVersion/classification type/bounds/grammar：sourceVersion exact为ASCII `1..64` bytes及`^hard-deny-corpus-v[1-9][0-9]*$`，classification exact为ASCII `1..96` bytes及`^[a-z0-9]+(?:[.-][a-z0-9]+)*$`；失败=`invalid_value`。Canonical但非current version随后=`HARD_DENY_VERSION_UNAVAILABLE/version_unavailable`。最后才按exact pair lookup；known pair返回closed-union hit，canonical unknown或known class放错domain返回`null`。稳定错误其他字段为Contract中的closed mapping；Error exact visible fields为`name,code,category,retryable,recovery,reasonCode,message`，`message===code`，`stack/cause`不可见；不含raw input/path/argv/origin/IP或dependency cause。Normal catalog hit/null 是返回值，null不是allow。

Mock不另建 corpus：focused test与未来Mock必须调用 production current/query。真实消费者是 WO-009 hard-deny source resolver；ACT-006-B、ITEM-13与ITEM-03是后继 consumers，不能反向改变v1或让 query冒充 fact verification。

## 6. 行为与边界

`getCurrent` 固定执行：materialize exact closed-union literals → assert domain/class/id/semanticGuarantee coherence → canonicalize/sort/dedupe → fixed bytes（含guarantee）→ accepted SHA → rebuild/freeze snapshot。`query` 固定执行：shape/descriptors/prototype without property Get → schema/value → exact version → `getCurrent` → exact domain/classification lookup → frozen closed-union hit/null。任一 validation/version失败时后续lookup/consumer为0。

本WO同步、pure、无I/O、clock、random、env、Admin、storage、async、cancel、timeout、retry、rollback或event。并发/崩溃/Host restart为 N/A：函数无共享可变状态，重启只重新加载同一 package constant。Package downgrade遇到未来snapshot version必须 `HARD_DENY_VERSION_UNAVAILABLE`，不能用v1假装current。幂等表现为相同package bytes始终给相同snapshot/digest；没有可保留的execution outcome。

禁止 shell string regex、`path.startsWith`、raw absolute path/URL/IP literal、user-reducible set、dynamic latest、environment override、catch-to-allow、second evaluator、Host assertion、Rust/network crate、public/barrel/API Report改动。

## 7. 验收

### 7.1 文件范围、fixture 与命令

Exact product/test allowlist仅三项：

1. `packages/sdk/src/policy/domain/hard-deny.ts`
2. `packages/sdk/test/fixtures/item-12/hard-deny.v1.json`
3. `packages/sdk/test/item-12/p0/hard-deny.test.ts`

其余全部deny，尤其 accepted policy source/tests、ITEM-13/03、`crates/**`、public/composition、PolicyReceipt/Host/Effect、package/config/lock、其他docs与vendor。

`FX-ITEM-12-004` hand-authored且没有固定 `caseCount/mutantCount`。Parser必须消费全部 literal expected；test-only独立 serializer + Node crypto 校验 hard-coded digest，不能由 production output生成expected或按`caseId`分派。至少覆盖：current snapshot/digest与每个closed class/semantic guarantee正向；ordinary canonical unknown及known-class/wrong-domain为null；domain/class/id/guarantee mismatch不能构造authoritative hit；missing/extra/symbol/inherited/accessor/bad prototype、getter零调用与throwing Proxy trap；invalid shape/value先于future version，canonical future version先于lookup；所有异常只返回closed error且raw trap异常泄漏0；Dangerous/never/always-allow交叉输入不改变source/hit；path/network query只返回metadata且无`decision/authorized/hostVerified`；caller mutation、两次/并发、失败后重跑；删除entry、换义但沿用version、可配置override、raw literal、dynamic-latest、query-null-as-allow等代表 mutant/invariant。Ordinary inline code、recursive delete与remote pipe-to-shell必须证明不会误命中process hard floor。

`cwd=/Users/yijunwang/code/prologue`，expected exit均`0`：

1. `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-12/p0/hard-deny.test.ts`
2. `node node_modules/typescript/bin/tsc --noEmit --pretty false --noEmitOnError --target ES2024 --lib ES2024,DOM,DOM.Iterable --module NodeNext --moduleResolution NodeNext --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --useUnknownInCatchVariables --verbatimModuleSyntax --isolatedModules --forceConsistentCasingInFileNames --resolveJsonModule --skipLibCheck false --types node,vitest/globals packages/sdk/src/policy/domain/hard-deny.ts packages/sdk/test/item-12/p0/hard-deny.test.ts`
3. `node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-02/identity.test.ts packages/sdk/test/item-12/p0/policy-domain.test.ts packages/sdk/test/item-12/p0/policy-evaluator.test.ts`
4. `git diff --check -- packages/sdk/src/policy/domain/hard-deny.ts packages/sdk/test/fixtures/item-12/hard-deny.v1.json packages/sdk/test/item-12/p0/hard-deny.test.ts`

### 7.2 Definition of Done

- [x] Exact三文件，无第二source/public/Host/Rust/transport改动；migration=`借鉴`、vendor copy=`0`。
- [x] v1 domain-discriminated entry union、pair-derived ID、classification-indexed exact guarantee、guarantee-inclusive canonical frame/digest、required singleton current lookup与closed-hit/open-query逐字段符合第5节。
- [x] Fixture独立oracle覆盖正常、失败、descriptor/Proxy error precedence、Host-class authority boundary、process false-positive、确定性/并发重跑和代表 mutants；不固定case数量。
- [x] 四条direct gate通过：focused `10/10`、strict TypeScript、accepted predecessor `82/82`、scoped diff均为exit 0。Fresh Grok review的唯一revoked Proxy Blocker已修复，最终Blocker/P1/P2=`0/0/0`。
- [x] 明确未完成 ACT-006-B：command executable truth、ITEM-13 path projection、ITEM-03 network DNS/IP/redirect 与same-touch integration仍为blocked，不能声称P-04c执行闭环已交付。

## 8. 失败与恢复

本WO无外部/durable副作用。任一实现或validation失败只回退exact三文件；同package重新调用即可恢复，Host/runtime restart不恢复或改变任何authority。若实现需要新 Host fact、修改 accepted evaluator、读取raw path/network、创建 `prologue-network` 或让null成为allow，立即停止并报告 `contract_review_required`。Package downgrade不能解释future source version，必须保持version-unavailable。

Handoff只报告三文件、fixture代表面、四门结果、digest、migration=`借鉴`/vendor copy=`0`、无authority claim与ACT-006-B blockers；不提交、不生成artifact/evidence/checksum目录。

## 9. 开工顺序

1. 只读核对accepted `sha256Digest`、本Contract与exact三文件仍无其他writer；漂移则零产品写并报告。
2. 先实现closed literal/canonical current source，再实现query；不得先造Host adapter、raw matcher或public export。
3. Hand-author FX-004与独立serializer/digest oracle，加入正常、invalid、Host-class boundary和代表mutants；expected不从candidate生成。
4. 按第7节顺序运行四条direct gate并逐条对照DoD；失败只修exact三文件。
5. Ready for review后交付第8节handoff；review accepted前不改README/roadmap状态，也不开始ACT-006-B。

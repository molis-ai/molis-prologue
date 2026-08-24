# ITEM-11 Context、Instructions 与 Compaction Behavior

| Behavior ID | 场景 | 验收测试 |
|---|---|---|
`WO-ITEM-11-002-A` 已验收 Domain Rules `mode`：`always|auto|glob|manual`。未知字面为 `RULE_SYNTAX_INVALID`。nested resolver / path 仍归 002 整页。

`WO-ITEM-11-002-B` 冻结 nested precedence resolver：只消费 pre-authorized/pre-classified snapshots，调用 accepted 002-A，输出确定性 winning rules 与 fingerprints。它不读 path/body、不发明 glob dialect 或 auto matcher、不写 Session，不把 structural ExactRef 当授权，也不把 resolver fingerprint 冒充最终 `packFingerprint`。

`WO-ITEM-11-001-B` 已验收 Domain `classification`：`system|private|untrusted|public`。未知字面为 `CONTEXT_PACK_INPUT_INVALID`。builder / fingerprint 仍归 001 整页。

`WO-ITEM-11-001-C` 已验收 Domain `provenanceKind`：`explicit-resource|authorized-root|memory|transcript|rule`。未知字面为 `CONTEXT_PACK_INPUT_INVALID`。reduce / fingerprint 仍归 001。

`WO-ITEM-11-001-D` 只证明 TokenCountResult 三键。负数 / 溢出发 `TOKEN_COUNT_OVERFLOW`。未知 quality / extra-key 发 `CONTEXT_PACK_INPUT_INVALID`。不调 Port。不得把 001 / 009 整页标 ready。fixture `FX-ITEM-11-012`。

`WO-ITEM-11-001-E` 冻结 prepared builder core：只消费 pre-authorized/pre-counted metadata，调用 accepted 001-A/B/C/D，输出确定性 prepared entries/omissions/fingerprints。它不读 source/path/body、不调 TokenizerPort、不写 Session，不把 structural ExactRef 当授权，也不把 prepared fingerprint 冒充最终 `packFingerprint`。

| BEH-ITEM-11-001 | valid refs/revision/budget构建pack | entries按冻结tiers/order；fingerprint确定；optional omissions安全有界；正文resource-only |
| BEH-ITEM-11-002 | invalid rule、越root glob、stale/unauthorized ref、manual未请求 | fail closed且unauthorized content read=0；manual不注入；Policy hard deny不受影响 |
| BEH-ITEM-11-003 | discovery/summarizer timeout/cancel | 停止后续read/model；pack/compaction commit=0；旧Session可用；已发生model usage保留receipt |
| BEH-ITEM-11-004 | 同Session/source revisions/budget/mode/key重复；同key异输入 | 同input原pack/receipt且不重读；异input `IDEMPOTENCY_CONFLICT` |
| BEH-ITEM-11-005 | compaction新snapshot commit前/后crash | 前者读旧；后者读新并只补event；summarizer dispatch不重复；无半Session |
| BEH-ITEM-11-006 | compaction与new turn/model switch/source update并发 | Session CAS仅一方成功；失败方显式重建；不覆盖新消息，不混source fingerprints |
| BEH-ITEM-11-007 | source含secret/path/reasoning/large body | pack/snapshot/event/export只classification/hash/size/ref；未授权正文与absolute path泄漏0 |
| BEH-ITEM-11-008 | nested rules/ignore/negation/symlink | root→leaf same-id override；same-level duplicate error；ignore按source/depth/last-match；symlink不可越root |
| BEH-ITEM-11-009 | P1 branch summary/cwd-root-model switch | summary只覆盖cut point前authorized facts并有provenance；无root grant则switch拒绝；旧Attempt不变 |
| BEH-ITEM-11-010 | P1 export/import valid或tampered/incompatible | valid exact refs按manifest映射且integrity可验；invalid atomic fail，Session/resource writes=0 |
| BEH-ITEM-11-011 | Agent recipe 组装、Plugin/material/rule overlay 或 compaction | 输出 pack 恒有唯一 `system-tooling` atom exact ref/fingerprint；overlay 试图删除/替换时整体 fail closed |
| BEH-ITEM-11-012 | Tool module 未装配、Run 中 registry 变更或 prompt 预算紧张 | atom 只投影 frozen Tool snapshot 与 unavailable facts；新 Tool 不进入当前 Run；atom 不被 compaction/预算裁剪 |
| BEH-ITEM-11-013 | Tokenizer exact/estimated/unavailable | 同一 model resolution、messages 与 Tool definitions 由 Runtime/Mock 计数；adapter 漂移、溢出或 unavailable | exact/estimated 值与 tokenizer fingerprint 进入 pack receipt；estimated 不冒充 reported usage；漂移/异常时 pack/provider dispatch=0；同 input fingerprint 重放返回同 count |
| BEH-ITEM-11-014 | prepared candidates 有效、重排、重复、超界或 nested invalid | descriptor-safe 校验 refs/classification/provenance/count，派生 entry refs，调用 accepted reducer，再计算 prepared fingerprints | 相同集合重排 exact-equal；invalid/duplicate/513/required overflow 返回稳定错误且 partial/Port/read/write=0；返回值 detached deep-frozen |
| BEH-ITEM-11-015 | pre-loaded rule snapshots 有效、重排、更深覆盖、同目录冲突、越 root 或 nested invalid | descriptor-safe 校验 refs/mode/identity/scope，调用 accepted 002-A，再 nested override 与 fingerprints | 相同集合重排 exact-equal；更深同 identity 替换浅层；同目录冲突 / `..` / extra-key / 257 返回稳定错误且 partial/Port/read/write=0；返回值 detached deep-frozen |

## Required-over-budget rule

当 required tier 任一 entry 或总 required token 超过可用 budget，pack/compaction 必须返回 `CONTEXT_REQUIRED_ENTRY_TOO_LARGE`。禁止通过裁掉 system safety、`system-tooling`、Pending、Effect/Task ref 或 current user turn 来产生“成功”pack；Consumer 只能增加 budget、缩小显式 input 或终结 Pending facts 后重试。

`WO-ITEM-11-001-A` 已验收 Domain reduce：已分类 entry 按冻结 tiers/order first-fit 装入，required overflow 失败。builder / tokenizer / path I/O / pack snapshot 仍归 001 整页。

## Crash and rollback

Pack纯计算失败直接丢弃。Compaction的new transcript/resource refs/receipt/outbox同transaction；provider summary call是不可回滚external usage，但invalid summary不得提交。Hook失败策略由ITEM-15 event contract决定；无Hook attachment时不调用，不构造假success Hook。若实现需要不同packing/ignore winner、fallback summarizer改变语义、跨root读取或partial import，停止`contract_review`。

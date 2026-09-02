# ITEM-18 Character 行为

`WO-ITEM-18-001-A` 已验收 Domain `limit 1..200`。draft / binding / cursor / fingerprint 仍归 001 整页。

`WO-ITEM-18-001-B` 已验收 Domain `CharacterState`：`active|disabled|tombstoned`。未知字面为 `CHARACTER_INPUT_INVALID`。转移表 / persist 仍归 001 整页。

`WO-ITEM-18-001-C` 已验收 Domain binding `availability`：`available|missing|disabled|stale|denied`。未知字面为 `CHARACTER_INPUT_INVALID`。binding persist / fingerprint 仍归 001 整页。

`WO-ITEM-18-001-D` 已验收 Domain executor `kind`：`character|default`。未知字面为 `CHARACTER_INPUT_INVALID`。resolution / fingerprint 仍归 001 整页。

`WO-ITEM-18-001-E` 已验收 Domain execution-profile `preset`：`default|worker|explorer`。未知字面为 `CHARACTER_INPUT_INVALID`。fingerprint / effort / sandbox 仍归 001 / 07 / 12。

`WO-ITEM-18-001-OWNER` 已验收：draft 闭集 + fingerprint + persist-intent。不写 Host。不解析 binding 存在性。不得把 001 整页标 ready。

`WO-ITEM-18-003-A` 已验收：persist-intent 写入 AtomicStore。不解析 binding 存在性。不得把 003 整页标 ready。

`WO-ITEM-18-003-B` 已验收：按 exact ref 读回 persist-intent。revision 对不上发 `CHARACTER_NOT_FOUND`，禁止 silent latest。不得把 003 整页标 ready。

`WO-ITEM-18-003-C` 已验收：raw list 窗口 + Host cursor 原样往返。重放 cursor 发 `CHARACTER_CURSOR_INVALID`。不 states 过滤。不得把 003 整页标 ready。

合同纠偏（CTR-ITEM-18-023）：public `delete` 是 `active → tombstoned` 一条 CAS。`disabled` 不是删除中间态。无 public `disable()`。不得把 001 / 003 整页标 ready。

`WO-ITEM-18-001-DELETE` 已验收：单条 delete 装配 `tombstoned` persist-intent。不 purge。不写 Store。不得把 001 / 003 整页标 ready。

`WO-ITEM-18-001-DELETE-B` 已验收：同一条 delete 允许 `disabled` 源状态。不新 command。001 整页仍 blocked。

`WO-ITEM-18-003-D` 已验收：tombstone persist-intent 写入 AtomicStore。不 disable。不得把 003 整页标 ready。

`WO-ITEM-18-001-DISABLE` 已验收：`active → disabled` persist-intent。不 enable。不写 Store。不得把 001 / 003 整页标 ready。

`WO-ITEM-18-003-E` 已验收：disabled persist-intent 写入 AtomicStore。不 enable。不得把 003 整页标 ready。

`WO-ITEM-18-001-ENABLE` 已验收：`disabled → active` persist-intent。不写 Store。不复活 tombstone。不得把 001 / 003 整页标 ready。

`WO-ITEM-18-003-F` 已验收：enable persist-intent 写入 AtomicStore。不复活 tombstone。不得把 003 整页标 ready。

`WO-ITEM-18-001-BINDING` 只证明 replaceBindings persist-intent：注入 resolvedTargets，必须调用 001-C。全 available 才出 persist-intent；missing/stale/denied/disabled 分别映射 CTR-007 binding 码。不写 Host。不读 Skill/Tool/MCP 仓库。不得把 001 / 003 整页标 ready。fixture `FX-ITEM-18-025`。

`WO-ITEM-18-001-SNAP` 已验收 CharacterSnapshot 核心信封：闭集 `{ schemaVersion, ref, state, revision, metadata }`。必须抽出 `{ state }` 调用 001-B。`schemaVersion` leftover 钉数字 `1`。`ref` leftover 钉 ExactRef `"character"`。`revision` leftover 钉整数 `1..2147483647` 非 `-0`，不要求等于 `ref.revision`。`metadata` leftover 钉 `{ name }` UTF-8 `0..1024`。`integrityFingerprint` extra。001-B 合法 `{ state }` 对本刀非法。缺 `state` 不得退回 001-B。不解 persist / digest / Date / 数组。不发明 `CHARACTER_SNAPSHOT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-18-029`。

`WO-ITEM-18-001-BIND` 已验收 CharacterSnapshot binding 数组信封：闭集 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs }`。必须抽出 SNAP 五键。三数组 leftover 钉 dense `0..128` ExactRef `"skill"` / `"tool"` / `"mcp-server"`。空数组合法。不发明 unique。`integrityFingerprint` extra。SNAP 合法五键对本刀非法。缺三数组不得退回 SNAP。不解 persist / digest / Date / unique。不发明 `CHARACTER_SNAPSHOT_INVALID` / `CHARACTER_BIND_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-18-030`。

`WO-ITEM-18-001-TIME` 已验收 CharacterSnapshot createdAt 信封：闭集 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt }`。必须抽出 BIND 八键。`createdAt` leftover 钉 identity UTF-8 `1..256`。不解 Date。`updatedAt` extra。BIND 合法八键对本刀非法。缺 `createdAt` 不得退回 BIND。不解 persist / digest / Date。不发明 `CHARACTER_TIME_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-18-031`。

`WO-ITEM-18-001-STAMP` 已验收 CharacterSnapshot updatedAt 信封：闭集 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt }`。必须抽出 TIME 九键。`updatedAt` leftover 钉 identity UTF-8 `1..256`。不解 Date。`integrityFingerprint` extra。TIME 合法九键对本刀非法。缺 `updatedAt` 不得退回 TIME。不解 persist / digest / Date。不发明 `CHARACTER_STAMP_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-18-032`。

`WO-ITEM-18-001-PROMPT` 已验收 CharacterSnapshot promptRef 信封：闭集 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef }`。必须抽出 STAMP 十键。`promptRef` leftover 钉 ExactRef `"prompt-template"`。`integrityFingerprint` extra。STAMP 合法十键对本刀非法。缺 `promptRef` 不得退回 STAMP。不解 persist / digest / Date。不发明 `CHARACTER_PROMPT_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-18-033`。

`WO-ITEM-18-001-INSTR` 已验收 CharacterSnapshot developerInstructionsRef 信封：闭集 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef }`。必须抽出 PROMPT 十一键。`developerInstructionsRef` leftover 钉 ExactRef `"result-resource"`。`integrityFingerprint` extra。PROMPT 合法十一键对本刀非法。缺 `developerInstructionsRef` 不得退回 PROMPT。不解 persist / digest / Date。不发明 `CHARACTER_INSTR_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。不得把 001 整页标 ready。fixture `FX-ITEM-18-034`。

`WO-ITEM-18-001-PERM` 已验收 CharacterSnapshot permissionProfileRef 信封：闭集 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef, permissionProfileRef }`。必须抽出 INSTR 十二键。`permissionProfileRef` leftover 钉 ExactRef `"permission-profile"`。`integrityFingerprint` extra。INSTR 合法十二键对本刀非法。缺 `permissionProfileRef` 不得退回 INSTR。不解 persist / digest / Date。不发明 `CHARACTER_PERM_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。不得 leftover 钉 sandboxMode / memoryPolicyRef。不得把 001 整页标 ready。fixture `FX-ITEM-18-035`。

`WO-ITEM-18-001-MPOL` 已验收 CharacterSnapshot memoryPolicyRef 信封：闭集 `{ schemaVersion, ref, state, revision, metadata, skillRefs, toolRefs, mcpServerRefs, createdAt, updatedAt, promptRef, developerInstructionsRef, permissionProfileRef, memoryPolicyRef }`。必须抽出 PERM 十三键。`memoryPolicyRef` leftover 钉 ExactRef `"memory-policy"`。`integrityFingerprint` extra。PERM 合法十三键对本刀非法。本刀合法十四键对 PERM 非法。缺 `memoryPolicyRef` 不得退回 PERM。不解 persist / digest / Date。不发明 `CHARACTER_MPOL_INVALID` / `CHARACTER_SNAPSHOT_INVALID`。不得 leftover 钉 sandboxMode / modelBinding。不得 wrapping INSTR leftover-pin 两枚 NEW optional。不得把 001 整页标 ready。fixture `FX-ITEM-18-036`。

`WO-ITEM-18-001-JOIN` 已验收 CharacterSnapshot INSTR+memoryPolicyRef 信封：闭集 INSTR 十二键 + `memoryPolicyRef`。必须抽出 INSTR 十二键调用 `validateCharacterSnapshotInstrV1`。不得把 `memoryPolicyRef` 喂给 INSTR。INSTR 合法十二键缺 `memoryPolicyRef` 为 `CHARACTER_INPUT_INVALID`。本刀合法十三键对 INSTR 非法。PERM 合法十三键对本刀非法。MPOL 合法十四键对本刀非法。PROMPT 合法十一键对本刀非法。`memoryPolicyRef` leftover 钉 ExactRef `"memory-policy"`。PERM 已 leftover 钉 INSTR+permissionProfileRef 兄弟信封；JOIN 是 INSTR 十二键 + memoryPolicyRef。MPOL wrapping PERM leftover-pin memoryPolicyRef 是另一闭集，不得重冻。缺 `memoryPolicyRef` 不得退回 INSTR。不解 persist / digest / Date。不调用 PERM / MPOL / PROMPT / STAMP / kernel `validateExactRef`。不发明 `CHARACTER_JOIN_INVALID` / `CHARACTER_MPOL_INVALID` / `CHARACTER_PERM_INVALID`。禁止 wrapping INSTR leftover-pin permissionProfileRef。禁止 wrapping PERM leftover-pin memoryPolicyRef。禁止 wrapping MPOL leftover-pin digest/modelBinding/sandboxMode。禁止 wrapping PROMPT leftover-pin memoryPolicyRef。禁止 dual-required。不得 leftover 钉 digest / modelBinding / sandboxMode / persist / permissionProfileRef。不得把 001 整页标 ready。fixture `FX-ITEM-18-037`。

`WO-ITEM-18-003-G` 只证明 replaceBindings persist-intent 可 durable：Store 读 current → 001-BINDING → CAS。missing 目标写 0。不 live resolve。不得把 003 整页标 ready。fixture `FX-ITEM-18-026`。

`WO-ITEM-18-008-A` 只证明 catalog install persist-intent：注入 catalog 条目，复验 digest/license/latest 后必须调用 001-OWNER `create`。不写 Host。不读 catalog Port。不计算 SHA。不得把 001 / 003 / 008 整页标 ready。fixture `FX-ITEM-18-027`。

`WO-ITEM-18-008-B` 只证明 builtin catalog list/resolve：注入 catalog 表，未装配 / miss 发 `CHARACTER_CATALOG_UNAVAILABLE`，list 必须调用 001-A，draft 可选。不写 Host。不读 live Port。不调 008-A。不发明 cursor。不得把 001 / 003 / 008 整页标 ready。fixture `FX-ITEM-18-028`。

## BEH-ITEM-18-001 Happy path：绑定后执行

Given 有效 Character 与 model/Skill/Tool/MCP/Memory exact bindings，When Agent start 指定 characterRef，Then resolver 冻结完整 ExecutorSnapshot，TaskBoard assignment 和 Run receipt 引用同一 fingerprint。

## BEH-ITEM-18-002 Validation 与 deny

Given绑定不存在、stale、跨 owner 或要求未授权 capability，When create/update/resolve，Then原子拒绝且不产生部分 binding。Start override 试图扩权时返回 policy deny。

## BEH-ITEM-18-003 Cancel 与 timeout

Given executor resolution 期间依赖查询 timeout/cancel，Then不创建 Run 或半冻结 snapshot。Character CRUD 本身是短事务；cancel 后无后台补写。

## BEH-ITEM-18-004 Idempotency

Given同一 create/update idempotencyKey 和 canonical draft 已提交，When重复调用，Then返回原 snapshot；同 key 不同 draft 返回冲突。相同 Session/start receipt replay 不重新解析 latest。

## BEH-ITEM-18-005 Crash 与 recovery

Given Character update 在 CAS commit 前崩溃，Then旧 revision 保持；commit 后事件未发则恢复补发。Given Run 已冻结后进程崩溃，Then使用持久 resolution receipt恢复，不重新读取当前 Character。

## BEH-ITEM-18-006 Concurrency

Given两个 updater 使用同一 expectedRevision，Then只有一个成功，另一方得到 stale conflict。Given Character 删除与 Agent start 竞态，Then要么 start 完整冻结旧 snapshot，要么明确 not found；不存在半绑定。

## BEH-ITEM-18-007 Redaction

Given prompt/description 或绑定 metadata 含敏感内容，When list/event/error/audit，Then仅返回 safe metadata、exact refs 和 fingerprint；prompt 正文不进入列表、事件或日志。

## BEH-ITEM-18-008 删除后运行不漂移

Given Run 已冻结 Character revision，When管理员更新或删除该 Character，Then现有 Run 保持原 snapshot；新 Run 必须显式使用仍存在的 exact revision，绝不切换到同名最新。

## BEH-ITEM-18-009 Default executor

Given characterRef 省略且 default executor 启用，When Agent start，Then使用 Runtime default 与 StartInput/Policy 求交后的匿名 snapshot执行；Character list 不新增记录。

## BEH-ITEM-18-010 多 Character assignment

Given TaskBoard 将不同任务分配给两个 Character，When按 P0 串行调度，Then每个任务使用自己的 frozen snapshot并独立计费/审计。是否并行由 ITEM-17 capability决定，Character 本身不暗示并发。

## BEH-ITEM-18-011 Catalog opt-in

Given built-in catalog 未装配、entry 已漂移或含越权 bindings，When list/resolve/install，Then分别 unavailable/stale/deny 且 Character registry 写入为零。Given用户显式选择合法 exact entry，Then仍经普通 create 产生新 owner-scoped revision；后续 catalog 更新不改写已创建 Character。

## BEH-ITEM-18-012 Availability / version binding

Given Character active 但任一 prompt/model/Skill/Tool/MCP/Memory binding missing、disabled、revision/hash mismatch 或跨 owner，When create/replaceBindings/resolve，Then全量 preflight 后零 partial mutation/Run，并返回稳定 binding error。Given所有 target available，Then FrozenExecutorSnapshot 固定每个 exact ref/revision/fingerprint；target 后续更新/删除不触发 latest 解析。

## BEH-ITEM-18-013 Prompt source ownership

Given App-owned prompt-template attachment 缺失、fingerprint 漂移、返回超界正文或未授权 resource，When resolver 解析，Then CHARACTER_PROMPT_UNAVAILABLE/FINGERPRINT_MISMATCH 且不创建 Run。Character registry 只保存 exact ref/fingerprint，不复制 prompt repository、产品人格文案或 UI DTO。

## BEH-ITEM-18-014 Runtime/Mock/consumer parity

Given 同一 Character draft、binding availability、catalog entry 与 resolution fixture 进入 Runtime 与 Mock，When create/update/resolve/install、stale 与 dependency missing 路径执行，Then CAS、状态、稳定错误、availability matrix、frozen fingerprint 与 public projection 相同；Mock 不自动创建 binding、prompt 或 catalog。Given Agent/Admin consumer 仅经 public facade，Then不得取得 repository handle、prompt正文、产品 Character DTO 或名称解析 latest。

## BEH-ITEM-18-015 Replacement、协作分配与 Synthesis

Given Character revision/binding replacement 在 Run/child 已冻结后提交，When TaskBoard 后续 assignment 或 Synthesis 执行，Then既有 Run/child/result envelope 继续引用原 Character/executor fingerprint；replacement 只影响明确请求新 exact revision 的新 resolution。Character 仅向 ITEM-09/17 提供 frozen executor ref，不写 Board/child/Synthesis state；缺失/partial child 由冻结 Synthesis policy处理，不能用新 Character revision 重算旧结果。

## BEH-ITEM-18-016 Execution profile resolution

Given Character execution defaults、explicit Start/spawn selection、Runtime defaults 与 parent/Host/Policy ceilings，When ITEM-07 冻结，Then 按合同优先级产生唯一 effort/sandbox/permission/developer-instruction profile fingerprint，后三层只收紧。Given unsupported effort/sandbox/profile 或越权，Then Run/model/Tool dispatch=0 且说明拒绝层。

## BEH-ITEM-18-017 Built-in profiles

Given `default | worker | explorer` preset，When resolve，Then descriptor/fingerprint 稳定且 Character registry create/list count=0；worker 预算/权限不宽于 default，explorer 只改变上下文/读搜策略，不新增 root/network/write 或覆盖 hard deny。

## BEH-ITEM-18-018 Profile update and Run freeze

Given Character/profile preset 在 Run 已冻结后更新/删除，When current Run 继续，Then 使用原 execution profile receipt 或明确 unavailable，不追 latest；只有新 Run 可解析新 revision。

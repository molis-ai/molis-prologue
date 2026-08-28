# ITEM-04 Session Operation Resource Behavior

Behavior version：`1.0.0-rc.23`。

Canonical event source 现分为三个闭集：已验收 `operation-command-fact`、设计已冻但未实现的 `board-mutation-fact`，以及只冻结 ITEM-04 一侧、仍等 ITEM-08 foreign Contract 的 `agent-run-transition-fact`。三者只经同一 canonical journal 获得 sequence/cursor；设计冻结不等于代码或产品能力已验收。

`WO-ITEM-04-005-A` 冻结最小 additive seam：generic validator对Board/Agent分别校验`evt_board_`/`evt_run_`与primary ID，并执行Board operation/attempt absent、Agent operation exact/attempt absent；Operation generic validator/wire/fingerprint保持byte-compatible，`evt_${commandId hex}` exact relation继续只由accepted Operation repository验证。三分支intent fingerprint排除producer fingerprint；generic seam只证明结构，不能证明foreign Board/Run fact。

`WO-ITEM-04-011` leftover Host fail-closed get/commit（CTR-ITEM-04-112 / `FX-ITEM-04-122` / `BEH-ITEM-04-033`）现为 `ready/done/accepted`：`item04-session@1` 两 typed command 只接 closed `{schemaVersion:1,sessionId}`；非法输入在 bridge/handler 前 `RUNTIME_OPTIONS_INVALID` 且 effect=0；未授 explicit ACL 时 handler=0；授权后合法输入到 handler 并稳定 `STORAGE_UNAVAILABLE`，Session/SQL/codec/persist=0。accepted topology 51/17，default16 不变。无 `PrologueHost` field、public factory、Session 表或 `04-011-A`；父页仍 blocked。

`WO-ITEM-04-011` leftover `Item04Storage::attach`（CTR-ITEM-04-111 / `FX-ITEM-04-121` / `BEH-ITEM-04-032`）：crate-internal attach 消费 leftover-pin handle；namespace `item04-storage` 必须已 apply `item04-storage-v1`；无 schema / 错 step / 他 owner = `RUNTIME_OPTIONS_INVALID`；reopen 仍 attached；JS/command=0；无 item04 Session 表。不 wrapping handle 当 native Session ledger。04-011 整页仍 blocked。禁止 `04-011-A`。不得占用 `FX-ITEM-04-021` / `113`～`120`。

`WO-ITEM-04-014-A` leftover type-only `SessionP0ApiV1`（CTR-ITEM-04-103 / `FX-ITEM-04-113`）：source-internal 五 type / 零 value；methods exact `create,get,setArchiveState`；`SessionApplicationService` assignable；internal purge/recovery 与 directory/list/preview/purge/P1 `update` exact absent。不 wrapping `projectModule`，不加 `runtime.sessions`，不绑定 `@prologue/sdk/session`。014-A 整页仍 blocked。禁止 `014-C`。不得占用 `FX-ITEM-04-021`。

`WO-ITEM-04-014-A` leftover type-only `OperationP0ApiV1`（CTR-ITEM-04-104 / `FX-ITEM-04-114`）：source-internal 五 type / 零 value；methods exact `prepare,get,cancel`；`OperationApplicationService` assignable；leftover-pin `markDispatched` / list / replay / retry / settle / ProductFunction begin exact-absent。不 wrapping AtomicStore 当 native ledger，不加 `runtime.operations`，不绑定 `@prologue/sdk/session` value barrel。014-A 整页仍 blocked。禁止 `014-C` / `04-011-A`。不得占用 `FX-ITEM-04-021` / `113`。

`WO-ITEM-04-014-A` leftover type-only `ResultResourceP0ApiV1`（CTR-ITEM-04-105 / `FX-ITEM-04-115`）：source-internal 五 type / 零 value；methods exact `create,get,read`；`ResultResourceApi` assignable；list / regenerate / GC / `leaseFence` exact-absent。不 wrapping AtomicStore 当 native ledger，不激活 ITEM-01 barrel，不加 `runtime.resultResources`。014-A 整页仍 blocked。禁止 `014-C` / `04-011-A`。不得占用 `FX-ITEM-04-021` / `113` / `114`。

`WO-ITEM-04-014-A` leftover type-only `RecoveryStatusP0ApiV1`（CTR-ITEM-04-106 / `FX-ITEM-04-116`）：source-internal 五 type / 零 value；methods exact `inspect`；`RecoveryStatusApi` assignable；resume / retry / reconcile / cleanup / GC / leftover-pin `markDispatched` exact-absent。不 wrapping AtomicStore 当 native ledger，不 wrapping 05-012 command，不激活 ITEM-01 barrel。014-A 整页仍 blocked。禁止 `014-C` / `04-011-A`。不得占用 `FX-ITEM-04-021` / `113` / `114` / `115`。

`WO-ITEM-04-014-A` leftover type-only `EventP0ApiV1`（CTR-ITEM-04-107 / `FX-ITEM-04-117`）：source-internal 五 type / 零 value；methods exact `subscribe`；`CanonicalEventSubscriber` assignable；leftover-pin `append` / page `read` / `markDispatched` exact-absent。不 wrapping AtomicStore 当 native ledger，不 wrapping 05-012 command，不激活 ITEM-01 barrel。014-A 整页仍 blocked。禁止 `014-C` / `04-011-A`。不得占用 `FX-ITEM-04-021` / `113`～`116`。

`WO-ITEM-04-014-A` leftover type-only `SessionDirectoryP0ApiV1`（CTR-ITEM-04-108 / `FX-ITEM-04-118`）：source-internal 五 type / 零 value；methods exact `getDirectoryEntry`；`SessionDirectoryOwnerBoundGetApiV1` assignable；list / purge / HMAC / leftover-pin `markDispatched` exact-absent。不 wrapping AtomicStore 当 native ledger，不 wrapping 05-012 command，不激活 ITEM-01 barrel。014-A 整页仍 blocked。禁止 `014-C` / `04-011-A` / `012-K`。不得占用 `FX-ITEM-04-021` / `113`～`117`。

`WO-ITEM-04-014-A` leftover type-only `SessionP0PartialV1`（CTR-ITEM-04-109 / `FX-ITEM-04-119`）：source-internal 四 type / 零 value；keys exact `sessions` / `operations` / `resultResources`；三 014-A leftover producer assignable；events / recovery / directory / five-key / `runtime.sessions` value exact-absent。不 wrapping AtomicStore 当 native ledger，不 wrapping 05-012 command，不激活 ITEM-01 barrel。014-A 整页仍 blocked。禁止 `014-C` / `04-011-A`。不得占用 `FX-ITEM-04-021` / `113`～`118`。

`WO-ITEM-04-014-A` leftover type-only `SessionRecoverP0PartialV1`（CTR-ITEM-04-110 / `FX-ITEM-04-120`）：source-internal 四 type / 零 value；keys exact `sessions` / `operations` / `recovery`；三 014-A leftover producer assignable；resume / retry / reconcile / resultResources / native ledger exact-absent。不 wrapping leftover-pin handle 当 native Session ledger，不 wrapping leftover-pin 当 resume。不激活 ITEM-01 barrel。014-A 整页仍 blocked。禁止 `014-C` / `04-011-A`。不得占用 `FX-ITEM-04-021` / `113`～`119`。不得把 04-011 整页标 ready。

`WO-ITEM-04-001-C` 已验收 Domain `persistence`：`ephemeral|encrypted`。未知字面为 `SESSION_INVALID`。key destroy / Host 仍归 001 / 011。不得把 011 整页标 ready。

`WO-ITEM-04-001-D` 已验收 Domain `state`：`active|archived|purging|purged`。未知字面为 `SESSION_INVALID`。转移表 / purge 仍归 001。

`WO-ITEM-04-012-C` 已交付 Domain `compileSessionPurgePreviewDigestV1`（CTR-ITEM-04-070）：012-A §4.7 NUL preimage → `impactDigest`。不 list、不 purge、不 Clock。012-A 整页仍 blocked。fixture `FX-ITEM-04-080`。

`WO-ITEM-04-012-D` 已交付 Domain preview TTL / stale（CTR-ITEM-04-071）：`expiresAtMs = nowMs + 300000`；`now >= expires` → `SESSION_PURGE_PREVIEW_STALE`。不采样 Clock。012-A 整页仍 blocked。fixture `FX-ITEM-04-081`。

`WO-ITEM-04-012-E` 已交付 Domain directory operation 分桶 / 计数（CTR-ITEM-04-072）：六字面三桶；`states` 累加。不 list。012-A 整页仍 blocked。fixture `FX-ITEM-04-082`。

`WO-ITEM-04-012-F` 已交付 Domain lastActivity max（CTR-ITEM-04-073）：session + 已过滤 ops/events 取 max。不读 backlink。012-A 整页仍 blocked。fixture `FX-ITEM-04-083`。

`WO-ITEM-04-012-G` 已交付 Domain P0 filter 拒绝（CTR-ITEM-04-074）：own `tagsAny`/`favorite` → `SESSION_FILTER_UNSUPPORTED`。空数组 / `false` 也拒绝。不 list。012-A 整页仍 blocked。fixture `FX-ITEM-04-084`。

`WO-ITEM-04-012-H` 已交付 Domain sort 主字段（CTR-ITEM-04-075）：`updated_desc`→`lastActivityAtMs`，`created_desc`→`createdAtMs`，方向恒 `descending`。不编 cursor。012-A 整页仍 blocked。fixture `FX-ITEM-04-085`。

`WO-ITEM-04-012-I` 已交付 Domain cursor logical 九键（CTR-ITEM-04-076）：经 012-H 校验 `sort` 后冻结同形。不 HMAC。012-A 整页仍 blocked。fixture `FX-ITEM-04-086`。

`WO-ITEM-04-012-J` 已交付 Domain P0 query 规范化（CTR-ITEM-04-077）：先 012-G 再 012-H；缺省 states 为三字面。不发明 `queryDigest`。012-A 整页仍 blocked。fixture `FX-ITEM-04-087`。

`WO-ITEM-04-012-L` 已交付 Domain P0 entry 投影（CTR-ITEM-04-078）：经 012-F / 012-E 冻结安全条目。无 `safeTitle`。012-A 整页仍 blocked。fixture `FX-ITEM-04-088`。

`WO-ITEM-04-012-M` 已交付 Domain P0 首页投影（CTR-ITEM-04-079）：012-J + 012-L + 012-H；无 nextCursor。012-A 整页仍 blocked。fixture `FX-ITEM-04-089`。

`WO-ITEM-04-012-N` 已交付 Domain cursor↔query sort 绑定（CTR-ITEM-04-080）：012-J + 012-I；sort 不一致为 `CURSOR_INVALID`。不 HMAC。012-A 整页仍 blocked。fixture `FX-ITEM-04-090`。

`WO-ITEM-04-012-O` 是 historical get-entry fragment（CTR-ITEM-04-081，superseded by CTR-124）：current get链由CTR-090/091/094覆盖，原source/test与`FX-ITEM-04-091`退役，不得恢复第二binding owner。012-A整页仍blocked。

`WO-ITEM-04-012-P` 已交付 Domain cursor 窗口上界（CTR-ITEM-04-082）：012-I 后 `lastPrimaryAtMs <= snapshotUpperBoundAtMs`。越界 = `CURSOR_INVALID`。不 HMAC。012-A 整页仍 blocked。fixture `FX-ITEM-04-092`。

`WO-ITEM-04-012-Q` 已交付 Domain cursor 严格 after 比较（CTR-ITEM-04-083）：012-P cursor + 012-L observation → `before|equal|after`。012-A §4.3 primary 降序，id UTF-16 升序，revision 降序。不 HMAC。012-A 整页仍 blocked。fixture `FX-ITEM-04-093`。

`WO-ITEM-04-012-R` 已交付 Domain continuation page（CTR-ITEM-04-084）：012-N bind + 012-P 窗口 + 012-Q after + 012-L；只保留 `after`；截断 `limit`；无 nextCursor。不 HMAC。012-A 整页仍 blocked。fixture `FX-ITEM-04-094`。

`WO-ITEM-04-012-S` 已交付 Domain cursor 窗口身份绑定（CTR-ITEM-04-085）：012-P 后 owner / generation / queryDigest 不透明相等；任一不等 = `CURSOR_INVALID`。不发明 queryDigest。012-A 整页仍 blocked。fixture `FX-ITEM-04-095`。

`WO-ITEM-04-012-T` 已交付 Domain cursor last-tuple 锚点（CTR-ITEM-04-086）：entries 中必须恰好一条 012-Q `equal`。0 条 = `CURSOR_INVALID`；多于一条 = `SESSION_INVALID`。不 HMAC。012-A 整页仍 blocked。fixture `FX-ITEM-04-096`。

`WO-ITEM-04-012-U` 已交付 Domain page ref 去重（CTR-ITEM-04-087）：012-L entries 不得出现相同 `ref`。重复 = `SESSION_INVALID`。不 HMAC。012-A 整页仍 blocked。fixture `FX-ITEM-04-097`。

`WO-ITEM-04-012-V` 已交付 Domain page 顺序校验（CTR-ITEM-04-088）：先 012-U，再按 012-H primary 降序 + id 升序 + revision 降序检查相邻项。逆序 = `SESSION_INVALID`。不 HMAC。012-A 整页仍 blocked。fixture `FX-ITEM-04-098`。

`WO-ITEM-04-012-W` 已交付 Session directory Source Port get-one（CTR-ITEM-04-089）：闭集 factory 捕获 `get`；请求只有 `sessionRef`；坏观察 = `STORAGE_CORRUPT`。不 list、不 HMAC、不发明 queryDigest。012-A 整页仍 blocked。fixture `FX-ITEM-04-099`。

`WO-ITEM-04-012-X` 已交付 Application source→entry 投影（CTR-ITEM-04-090）：012-W observation + request ref → P0 entry。purged / mismatch = `SESSION_NOT_FOUND`。不 HMAC。012-A 整页仍 blocked。fixture `FX-ITEM-04-100`。

`WO-ITEM-04-012-Y` 已交付 Application getDirectoryEntry（CTR-ITEM-04-091）：捕获 012-W `get` 再走 012-X。Port null / purged = `SESSION_NOT_FOUND`。不 list、不 HMAC。012-A 整页仍 blocked。fixture `FX-ITEM-04-101`。

`WO-ITEM-04-012-Z` 是 historical archive delegate（CTR-ITEM-04-092，superseded by CTR-124）：surviving/external production consumer为0；当前仅有CTR-093/095两个同批退役的internal production consumer。Archive唯一owner为Session core `setArchiveState`；原source/test与`FX-ITEM-04-102`退役，S-01行为保持。012-A整页仍blocked。

`WO-ITEM-04-012-AA` 是 historical无owner get+archive factory（CTR-ITEM-04-093，superseded by CTR-124）：production consumer为0；owner-bound get requirement继续由current链承载，archive归Session core。原source/test与`FX-ITEM-04-103`退役。012-A整页仍blocked。

`WO-ITEM-04-012-AB` 已交付 Application owner / runtimeIdentity 绑定（CTR-ITEM-04-094）：捕获 RuntimeIdentity，在 012-W 观察上比较 `ownerNamespaceDigest`。foreign / miss 同形 `SESSION_NOT_FOUND`。不 list、不 HMAC。012-A 整页仍 blocked。fixture `FX-ITEM-04-104`。

`WO-ITEM-04-012-AC` 是 historical owner-bound get+archive factory（CTR-ITEM-04-095，superseded by CTR-124）：production consumer为0；CTR-094 owner-bound get继续current，archive归Session core。原source/test与`FX-ITEM-04-105`退役。012-A整页仍blocked。

`WO-ITEM-04-012-AD` 已交付 Application list 首页（CTR-ITEM-04-096）：捕获 entries，调用 012-M 并对投影去重。无 nextCursor / HMAC / queryDigest。012-A 整页仍 blocked。fixture `FX-ITEM-04-106`。

`WO-ITEM-04-012-AE` 已交付 Application list continuation（CTR-ITEM-04-097）：捕获 entries，调用 012-R 并对投影去重。cursor `queryDigest` 只原样绑定。无 HMAC / Port.list。012-A 整页仍 blocked。fixture `FX-ITEM-04-107`。

`WO-ITEM-04-012-AF` 已交付 Application list pages kit（CTR-ITEM-04-098）：一次 bind 调用 012-AD + 012-AE。无 HMAC / Port.list。012-A 整页仍 blocked。fixture `FX-ITEM-04-108`。

`WO-ITEM-04-003-B` 已验收 Domain operation `kind`：7 字面闭集。未知字面为 `OPERATION_INVALID`。aggregate / 转移表仍归 003。

`WO-ITEM-04-003-C` 已验收 Domain attempt `state`：`prepared|dispatched|receiving|committed|failed|cancelled|unknown`。**`unknown` 合法**。其余未知字面为 `OPERATION_INVALID`。aggregate / 转移表仍归 003。

`WO-ITEM-04-003-D` 已验收 Domain ProductFunction `recordStage` 四邻接：closed `{ currentStage, nextStage, factKind }`。跳边 / 错 fact 为 `OPERATION_INVALID`。Port / CAS / 003 转移表仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-007-D` 已验收 Domain resource `kind`：`text|binary|json|multimodal|evidence`。未知字面为 `RESOURCE_INVALID`。body / digest / bind 仍归 007。

`WO-ITEM-04-007-E` 已验收 Domain resource `purpose`：`model-input|function-input|tool-input|artifact-read|export`。未知字面为 `RESOURCE_INVALID`。bind 仍归 007-B。

`WO-ITEM-04-007-F` 已验收 Domain `preparation_input` write 意图：closed 四键 → 字面 `role`/`mediaType`。形状非法为 `RESOURCE_INVALID`。persist / body / Port 仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-007-G` 已验收 Domain persist 记录：size `1..16777216`、`contentDigest=sha256Digest(source)`、字面 `json`/`session` retention。形状非法为 `RESOURCE_INVALID`。Store write 仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-007-H` 已验收 Application `preparation_input` Store write：closed 八键 → 已有 publish；preparation fence 代替 `bindDispatchedAttempt`。形状非法为 `RESOURCE_INVALID`。不加入 `ResultResourceApi` 五方法。callContext / 007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-007-I` 已验收 Application recover 007-H receipt：closed 五键 → refs/role/bytes/contentDigest，无 valueFingerprint。digest 不符为 `IDEMPOTENCY_CONFLICT`；absent/foreign 同形 `RESOURCE_NOT_FOUND`。Clock/publish=0。callContext / body read / 007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-007-J` 已验收 Application 读回 `preparation_input` bytes：007-I 校验后 `openVerifiedRead` 全长；digest 不符为 `IDEMPOTENCY_CONFLICT`；integrity 失败为 `RESOURCE_INTEGRITY_FAILED`；publish=0。返回 fresh `Uint8Array` copy。callContext / 007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-007-K`：写/recover/read `product_function_prompt_intent` opaque bytes。不 parse messages。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-04-004-C` 已验收 Domain ProductFunction `begin` 意图：closed 七键 + 字面 `product_function`。形状非法为 `OPERATION_INVALID`。CAS / Clock / Port 仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-D` 已验收 Domain 一次 after-record：create `product_function` + `prepare-attempt` → Operation `running` + Attempt `prepared` ordinal 1。形状非法为 `OPERATION_INVALID`。Store CAS / Clock 仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-E` 已验收 Domain `checkDeadline`：`now < expires` 为 `active`，否则 `expired`。形状非法为 `OPERATION_INVALID`。Clock / timer 仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-F` 已验收 Application ProductFunction `begin` 一次 CAS：closed 七键 → 一次 Clock + 一次 store commit 写入 004-D after-record（Operation `running` rev 2 + Attempt `prepared` ordinal 1；envelope rev 1 + 两条 fact）。same key replay；不同 key 冲突。形状非法为 `OPERATION_INVALID`。callContext / recordStage / 007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-G` 已验收 Application `checkDeadline`：closed 三键 → begin 的 accepted Clock 作 started，`expires=started+operationTotalMs`，再采样 now 交给 004-E。commit=0。callContext / recordStage / 007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-H` 已验收 Application inspect：closed `operationRef` → `operation_prepared` + 空 facts。Clock/commit=0。callContext / recordStage / 007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-I` 已验收 Domain recordStage after-record：Attempt revision +1 使 Operation revision 合法 +1，状态仍 `running` / `prepared`。跳边为 `OPERATION_INVALID`。不扩 003 转移表。CAS / 007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-J` 已验收 Application recordStage 一次 CAS：第一邻接 → Operation rev 3 / Attempt rev 2，状态仍 `running` / `prepared`。same key replay。callContext / 后继三边 / 007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-K` 已验收 Application recordStage 后继三边：`contracts_frozen` 后 Operation rev 4；四邻接写完 rev 6。currentStage 不符推导为 `RECONCILIATION_REQUIRED`。callContext / finalize / 007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-L` 已验收 Application inspect 按 `record-preparation-stage` 条数投影当前 stage。第一边后为 `function_frozen`；四边后为 `model_resolved`。facts 仍空。callContext / finalize / 007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-M` 已验收 Domain finalize after-record：Attempt/Operation revision +1，投影 `ready`，状态仍 `running` / `prepared`。不扩 003 转移表。binding / CAS / 007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-N` 已验收 Application finalize 一次 CAS：四条 stage fact 之后提交 004-M after-record，Operation rev 7 / Attempt rev 6。same key replay。未满四边为 `RECONCILIATION_REQUIRED`。不写 binding。callContext / 007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-O` 已验收 Application inspect 在 `finalize-preparation` 后投影 `ready`。未 finalize 仍走 004-L。facts 仍空。callContext / binding / 007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-P` 已验收 Application finalize 带 binding digest：004-N 同前缀闸 + payload 两 digest。不改 004-N 四键。完整 binding 对象 / callContext 仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-Q` 已验收 Application inspect binding digest 投影：004-P finalize 后带两 digest；004-N finalize 无该键。完整 binding 对象 / callContext 仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-003-E` 已验收 Domain `fail-preparation`：running + last prepared → failed/failed。不改 `fail-validation`。CAS / callContext 仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-003-F` 已验收 Domain `failed` Attempt 可无 `dispatchFingerprint`：003-E after-record 可 copy。不改 `transitions.ts`。CAS / callContext 仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-R` 已验收 Application `failProductFunctionPreparation`：closed 五键 → 一次 Clock + 一次 CAS 提交 003-E after-record。same key replay。未知 errorCode 为 `OPERATION_INVALID`。prepared+零 Attempt 为 `INVALID_TRANSITION`。不改 `fail-validation`。callContext / binding / 007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-S` 已验收 Application inspect fail 投影：`fail-preparation` 后 `outcome=failed` + 原 `errorCode`。Clock/CAS=0。004-Q resume 不变。callContext / 完整 binding / 007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-T` 已验收 Application checkDeadline 后继 stage 前缀：`0..4` 条 `record-preparation-stage` 后仍可 check；started 取 begin fact Clock。finalize / fail 为 `RECONCILIATION_REQUIRED`。不 persist total。callContext / 007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-U` 已验收 Application recordStage fact payload：004-J fingerprint 三元组写入 `record-preparation-stage` fact。get 后仍在。inspect `facts` 投影归 004-V。004-P finalize payload 不变。callContext / 007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-V` 已验收 Application inspect facts 前缀：resume 按 stage payload.fact 投影 durable prefix；begin / fail 仍 `[]`。Clock/CAS=0。callContext / 007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-W` 已验收 Application begin persist `operationTotalMs`：写入 `prepare-operation` fact.payload。fingerprint 三键不变。checkDeadline 仍吃调用方 total。callContext / 007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-X` 已验收 Application checkDeadline 读 stored total：三键不变；payload 缺失或 ≠ caller 为 `RECONCILIATION_REQUIRED`，Clock=0。callContext / 007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-Y` 已验收 Application 读 durable deadline Clock 三元组：004-X 同闸，零 Clock sample。不装配 007-D / `DeadlineV1` / `callContext`。007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-Z` 已验收 Application inspect cancel 投影：`cancel-operation` 后 `outcome=cancelled` + 固定 `FUNCTION_CANCELLED`。Clock/CAS=0。fail / resume 不变。不投影 `reasonCode`。不注入 `AbortSignal`。007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-AA` 已验收 Application cancelled → 已中止 process-local signal：004-Z 五键 → `{ signal }` 且 `aborted===true`。不传 abort reason。fail / resume 为 `OPERATION_INVALID`。不建 controller 登记。不装配 `callContext`。007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-AB` 已验收 live signal 登记：inspect resume 下惰性 mint；cancel `applied` 后 abort 且不传 reason。读路径 Clock/CAS=0。不装配 `callContext`。007 整页仍归后继。不得把 007 / 011 整页标 ready。

`WO-ITEM-04-004-AC` 已验收 BindingV1 对象 finalize/inspect：payload 多 `bindingObject`，inspect 投影 `binding.object`。004-P 六键不变。不 import `function/**`。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-04-004-AD`：ready object 上 begin-run 到 `run_reserved`。同一 Operation，Attempt 仍 prepared。不同 key 为 `FUNCTION_RUN_ALREADY_BOUND`。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-04-004-AE`：hold 下同 key begin 为 `join_running`；release 后为 `resume`。lease 不进 Store。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-04-004-AF`：`run_reserved` 后 fence 到 `builder_invocation_fenced`。不调 PromptBuilder。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-04-004-AG`：fence 后 recordPrompt 到 `prompt_persisted`。正文不进 Operation。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-04-004-AH` 已验收 `recordProductFunctionPreparedAttempt`：`prompt_persisted` 后记下 existing-attempt 三键。不改 run.stage。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-04-004-AI` 已验收 `recordProductFunctionPreparedRequest`：`prompt_persisted` 后记下 `requestBodyDigest`。不改 run.stage。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-04-004-AJ` 已验收 `recordProductFunctionDispatchPrepare`：`prompt_persisted` 后记下 dispatch-prepare 两键。不改 run.stage。不得 mark-dispatched。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-04-004-AK` 已验收 `recordProductFunctionDispatchRoute`：`prompt_persisted` 后记下 P0 `routeKey`，inspect `run.route`。不改 run.stage。不得 mark-dispatched。不得 origin / digest。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-04-004-AL` 已验收 `recordProductFunctionDispatchAuth`：`prompt_persisted` 且已有 `run.route` 后记下 `method=POST` 与 P0 `authScheme`，inspect `run.auth`。不改 run.stage。不得 mark-dispatched。不得 origin / digest。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-04-004-AM` 已验收 `recordProductFunctionDispatchHeader`：`prompt_persisted` 且已有 `run.auth` 后记下唯一 `content-type: application/json`，inspect `run.header`。不改 run.stage。不得 mark-dispatched。不得 origin / digest。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-04-004-AN` 已验收 `recordProductFunctionDispatchProfile`：`prompt_persisted` 且已有 `run.header` 后记下官方 012-E 闭集，inspect `run.profile`。不改 run.stage。不得 mark-dispatched。不得 origin / digest。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-04-004-AP` 已验收 `recordProductFunctionExecuteIntent`：`prompt_persisted` 且已有 `run.profile` 后记下 010-K 五键，inspect `run.executeIntent`。不改 run.stage。不得 mark-dispatched。不得 origin / digest。字母跳过 `004-AO`。不得把 007 / 008 / 04-011 整页标 ready。

`WO-ITEM-04-004-AQ` 已验收 Domain `compileUsageSettleBindingV1`（CTR-ITEM-04-099）：闭集 `schemaVersion + usageReceiptRefs + usageReceiptDigests` 等长绑定。空+空合法。不改 `transitions.ts`。不查 013 store。不得把 007 / 008 / 04-011 整页标 ready。fixture `FX-ITEM-04-109`。

`WO-ITEM-04-004-AR` 已验收 Application `settleAttempt` 接线 `compileUsageSettleBindingV1`，并最小修订 Domain `settle-attempt` 命令形加 `usageReceiptDigests`。空 refs 缺键或 `[]` 兼容。不改 Attempt 记录字段。不查 013 store。不得把 007 / 008 / 04-011 整页标 ready。fixture `FX-ITEM-04-110`。

`WO-ITEM-04-004-AS` 已验收 Attempt `usageReceiptDigests` 字段半边（CTR-ITEM-04-101）：`nextAttempt` 写入 compile 后数组；copy/project / completed `replayTerminal` 读回等长 digest（含空）。Domain copy 缺键默认 `[]`。不改 `usage-settle-binding.ts`。不查 013 store。不得把 007 / 008 / 04-011 整页标 ready。fixture `FX-ITEM-04-111`。

`WO-ITEM-04-004-AT` 已验收 store 核对半边（CTR-ITEM-04-102）：factory optional `usageReceipts:{get}`；compile 后、现有单次 CAS 前核对 stored `receiptDigest`。缺该键保持 004-AS。miss/throw/不等 → `OPERATION_INVALID`，Clock/commit=`0`。不是再包一层 CAS。禁止 import `model/**`。不得把 007 / 008 / 04-011 整页标 ready。fixture `FX-ITEM-04-112`。

| Behavior ID | 类别 | 场景 | 可观察结果 / oracle |
|---|---|---|---|
| BEH-ITEM-04-001 | Happy path | Runtime-derived owner创建encrypted/ephemeral Session、typed Operation、Attempt、大结果 | pure Session core先产出active revision-1 immutable record；encrypted绑定opaque SecureContent ref、ephemeral无key ref；P0 projection固定title absent/tags[]/favorite=false；terminal/resource/usage各由自身aggregate原子提交，producer随后提供immutable safe event intent，ACT-005 eventual journal sequence可精确关联且滞后不回滚business fact；正文只在resource |
| BEH-ITEM-04-002 | Validation / deny | malformed Session core/ref/persistence/key/time/proof、malformed/aliased operation ref、非 owner、archived Session update、非法 transition，或Domain/Application尝试依赖Host/Adapter/Storage | Session/Operation Domain只从shared kernel import ref/owner types且静态零Host/Port/Adapter/Storage/Application edge；Session与ResultResource Application只依赖same-domain Domain/Application/Ports或Kernel，type/value edge同规则，无scanner exemption。ResultResource内部accepted clock类型只取`ReturnType<typeof validateClockReading>`，零`host/**` import；其Store Port继续消费ITEM-02唯一`ClockReading` Contract，不构成Application越层。`SessionEffectsPort` 只有sample/provision/destroy三个use-case method，零Host Contract/error re-export、零generic invoke/fail/public export。Session narrow destruction proof只接受exact ref relation与literal true，旧Host receipt及`cleanup`/`idempotencyKey`字段不能进入Domain。pure source对closed invalid稳定返回`SESSION_INVALID`，owner mismatch只返回not-found，CAS冲突只带currentRevision，零throw/I/O/partial record；operation-ref verdict fresh frozen；Runtime gate active set与Operation persistence均零变化 |
| BEH-ITEM-04-003 | Cancel / timeout | prepared Operation/prepared Attempt取消；dispatch后cancel/timeout无known receipt | pre-dispatch通过ACT-004的single aggregate CAS到cancelled且external call 0；dispatch后只有已验证terminal fact才terminal，否则显式`markAttemptUnknown`使Attempt→unknown、Operation→reconciliation_required；cancel/timeout request本身不是proof |
| BEH-ITEM-04-004 | Idempotency | same raw key的首次、并发、response-loss/restart replay与changed binding；terminal same binding | ACT-004只在同`operation.aggregate`内append bounded command fact；same command ID/fingerprint返`replayed`且Clock/Domain/commit 0，changed返conflict；terminal same binding返`no_change`且零fact/零revision；无第二record/index/ledger |
| BEH-ITEM-04-005 | Crash / recovery | operation lease/read/proposal/commit/release与event lease/tail/append/receipt/producer-mark每个崩溃点；Board/Agent additive intent append前与response loss；`markDispatched` response loss；dispatch后receipt缺失 | Operation commit前无partial record；commit durable时aggregate+fact同时可见，same-key restart仅读fact；known commit后release loss不rollback；lost `markDispatched` response不再dispatch；dispatch后无receipt只unknown/reconcile。三分支event append前都重交same durable intent；append response loss只能由retained identity+exact committed bytes恢复原receipt，unknown不blind append；record codec不依赖source。generic seam不读foreign fact、不回写projected；event lag不回滚business truth；startup/background auto dispatch/retry 0 |
| BEH-ITEM-04-006 | Resource crash | stage reserve、逐chunk/index、authoritative publish invoke/response、resource published后terminal未写各点崩溃；key destroy/cleanup后置ACT-008/011 | unpublished stage永不出现在get/list；stage durable保存完整accepted ClockReading，same-command restart从inspection复用原reading且Clock calls0，再按retained fingerprint显式resume；这个durable Port fact不授权Application直接依赖Host source。publish response loss后，inspect证明同fingerprint已published则replay原snapshot；signal已abort且仍为staging则`RESOURCE_CANCELLED`；signal未abort且仍为staging则`RESOURCE_UNAVAILABLE`（`same_input` / `repair_storage`），由caller显式same-command resume；`absent`、矛盾、malformed或不可证明则`RECONCILIATION_REQUIRED`。fake inspection必须反映真实durable state，不能先commit manifest/head再脚本化为staging；published whole且不因terminal/event失败回滚；ACT-007不主动delete/rollback或声称native crash durability |
| BEH-ITEM-04-007 | Concurrency | 同Operation same/different command在同service或两Runtime竞争；不同Operation并发 | same service按Operation ID FIFO，same command一`applied`一fact `replayed`；cross-runtime由internal 30s lease + Atomic fence/CAS唯一winner，竞争者可先得`LEASE_HELD`并只能显式same-key重调后replay；different command不silent rebase；old/expired fence write 0；different Operations无global lock |
| BEH-ITEM-04-008 | Retry | Provider明确安全的non-final failed Attempt；terminal failed/cancelled公开retry | 前者用独立`prepareAttempt`命令在同aggregate追加ordinal+1 Attempt，恰好一CAS；后者对新target aggregate恰好一CAS创建`retryOf=sourceRef`的prepared Operation，source不变；unknown不重试；caller不传lease fence，不使用第二index/ledger |
| BEH-ITEM-04-009 | Event/backpressure | exact stream/filter/after的lazy subscriber先读durable backlog再经wake hint持续读取；slow subscriber下一event使queue超caller buffer `1..256`或encoded safe payload 1MiB | pending `next()`直接交付不计queue；equal cap合法，trigger event不入queue；subscriber得`SUBSCRIPTION_OVERFLOW`+last-delivered cursor且后续done，journal/producer/其他subscriber不丢event；queued/trigger event从last cursor可at-least-once重投；Runtime/stream active caps 64/16，cancel/return释放一次。ACT-006 Application是八个subscription errors的唯一source owner，其private implementation结构符合public `SessionOperationError` closed union；reader cursor/gap error只分类后fresh safe映射，不透传raw cause或原对象 |
| BEH-ITEM-04-010 | Purge | active/archived begin purge；Application收到encrypted Host destroy receipt、unknown outcome或cipher deletion failed | begin后只到purging；Application只有在accepted Host receipt exact validated、ref kind/id/revision匹配且`keyDestroyed=true`时，才复制 `{ref,keyDestroyed:true}` narrow proof给Domain；Host receipt `cleanup`/`idempotencyKey`永不进入Domain。unknown保持purging+`PURGE_UNCERTAIN`且不自动destroy/replay；public read永久失败；Host cleanup pending只继续cleanup、不重建key |
| BEH-ITEM-04-011 | Redaction | title/event/resource metadata 含正文/secret | public list/event/error 只 allowlist metadata/ref；unsafe event append 被拒绝 |
| BEH-ITEM-04-012 | Mock parity | Memory composition 运行同 crash/CAS/event/resource/recovery suite；`crashAndReopen`；one-shot semantic fault；capacity / foreign owner / descriptor | state/error/sequence/status digest 对等。capability 固定 `securityEvidence=none`、`durability=process_memory_only`、`processRestart=false`。factory 只报 `RUNTIME_OPTIONS_INVALID` / `RUNTIME_IDENTITY_REJECTED`；其余错误归原 CTR。timeout 只经 VirtualClock→abort；无 Date/setTimeout。same-runtime reopen 保留 logical state、丢 ephemeral waiter；new-runtime 使旧 lease/wake 失效。recovery window 一次 generation，禁止顺序拼接。只有真实 Host 证明 encryption/durability/跨进程 |
| BEH-ITEM-04-013 | Event single owner | ITEM-03/05/08/09/10 emit，ITEM-15/24 project | Operation command在same aggregate fact内保留intent；Board mutation在同一authoritative Board CAS内保留mutation fact + full intent；Agent lifecycle在同一authoritative Run CAS内保留transition fact + deterministic Operation binding，ITEM-04对账exact Operation fact后编译intent。generic seam校验Board/Agent ID/ref结构但不证明foreign fact；Operation exact ID/fact relation仍只归accepted repository。三者drain只经internal `CanonicalEventWriter.append({intent})`，三分支fingerprint排除producer fingerprint，retained Journal identity是projected truth且不回写business CAS。CAS后/append前崩溃重交same intent；append后响应丢失replay原receipt；changed identity/conflict/relation gap fail closed。ACT-005唯一分配sequence/digest/cursor，ACT-006拥有subscribe/backpressure；08-007、ITEM-15、ITEM-24只读。无Operation-fact workaround、第二outbox/sequence/cursor、projected marker、双CAS假原子或HookEvent source |
| BEH-ITEM-04-014 | Migration/AppData boundary | ITEM-27/30 保存/迁移 product refs | ref/lineage 可保存；产品 entity/index/migration mapping 不写入 Session/Resource domain |
| BEH-ITEM-04-015 | Nexus-shaped Session directory core（P0） | stable list/get safe summary、active↔archived restore CAS、同target/terminal非法transition、purge preview 后并发变化/expiry | pure transition只产revision+1 proposal且不拥有并发winner；AtomicStore CAS决定唯一durable结果；directory只含bounded safe summary/count/ref；archive可逆且版本单调；same-target、purging/purged restore拒绝；stale preview拒绝；purge key-first；tags/favorite filter未安装时显式unsupported |
| BEH-ITEM-04-016 | Read-only Session replay | exact Session/cursor restore，含 complete/partial/gap/restart | 同 journal 得同 projection digest；partial 不猜缺项；Provider/Tool/mutation count 全为 0 |
| BEH-ITEM-04-017 | ResultResource semantic lifecycle | create/get/list/full+range read/regenerate、bounded source iterator、staging crash/response loss、corrupt proof、cancel与CAS race；`bindForUse` metadata batch | ACT-007只经readonly Session/Attempt prerequisite Ports与一个authoritative ResourceStore publish；regenerate绑定与source不同的`{attemptRef,attemptFenceDigest}` producer identity + source-first lineage + CAS，同Attempt ref但不同fence合法；public只见完整新manifest，旧结果不覆盖；unpublished stage只留给ACT-008 fenced cleanup；fake证明semantic state/error/recovery，真实encrypted codec/range adapter与process-crash durability由ACT-011证明。`bindForUse`（ACT-007-B）只读 published same-Session manifest metadata，first-occurrence max32，`openVerifiedRead`/body/path=0；foreign/absent/purged 同形 `RESOURCE_NOT_FOUND`；expired/unavailable/malformed 分码；不写 durable in-use；literal use/batch guard已闭合 |
| BEH-ITEM-04-018 | Status/recovery + UI boundary | Runtime startup 或 App `inspect`；prepared / known-not-dispatched / live-observe / terminal-local / unknown / source-or-capability gap / cleanup-pending / cancel / torn window | 同一 window 只能是 mutation 前完整 old 或后完整 new。pure `classify` 输出 `decision + health` 与最多 8 个 closed reason（18 码 priority）。status 固定 `degraded > attention_required > running > idle`。full six counts 由 source 一次给出，`itemLimit` 只裁 items。缺 required projection/capability → degraded，不伪装 idle。`resumable` 只表示 source owner 可从其既有显式流程继续，startup/inspect 的 Provider/Tool/Effect/retry/reconcile/cleanup/Host destroy 恒 0。`checkedAtMs` 不进入 `stateDigest`。foreign/absent Session 同形 `SESSION_NOT_FOUND`。DLG draft/split/status bar 只由 ITEM-27 typed AppData/view profile 组合 snapshot，不进入 SDK |
| BEH-ITEM-04-019 | Session metadata extension（P1） | title/tags/favorite create/update/filter、same-key replay、concurrent revision change | metadata normalize + 同 revision 原子更新；directory filter cursor 绑定 owner/query/sort/revision；stale update conflict；不写 App view state |
| BEH-ITEM-04-020 | Sync staging import（P2） | ITEM-26 pull staging valid/owner mismatch/digest corrupt/base conflict/crash after local append | 只有 verified projection 经 ITEM-04 use-case 写入；invalid/conflict 零 journal write；append receipt 决定 old/new，unknown 只对账不重复 import；offline local history/replay 始终可用且 Sync network=0 |
| BEH-ITEM-04-021 | Host large-file intake（P0） | 8–30 opaque files；128MiB成功、per-item/total 512MiB边界、source replacement/grant revoke/MIME drift、cancel与每个chunk/manifest fence崩溃 | native Host逐chunk直写不可见staging，JS heap/IPC无file bytes/path；任一项失败整批public count=0；成功原子发布全部exact resources；取消/partial只留fenced orphan；unknown不自动重读；Pocket Museum original→preview lineage可复验 |
| BEH-ITEM-04-022 | Session application/repository orchestration | same owner create ephemeral/encrypted、exact-ref get、archive/restore、begin/finish purge；same-key replay、two-key create race、CAS/FIFO race、Clock drift、claim/command/Session/effect before+after response loss、restart inspect、different owner probing、receipt lease presence、current/key/proposal/command fact rewrite | service source唯一拥有create/archive/mutation API input/receipt types；three typed codecs + retained command/create-claim rows先fence再副作用。claim reservation以`...:claim` CAS 0→1/raw reserved，Session revision 1持久后以独立`...:claim:committed` CAS 1→2/raw committed；get不合成status。Session repository的commit input全为lease-less，receipt任意present lease均corrupt。command allowed edge只允许唯一新fact；dispatch key必须exact来自current Session，proposal必须以accepted Domain+current Session重算后canonical exact，所有已durable Host/proposal/result/Clock facts保留，changedFieldsDigest重算；stage合法但fact/cross-row relation rewrite也fail closed且下一effect 0。factory exact注入`RuntimeIdentity/SessionRepository/SessionEffectsPort`；new command通过窄Port只采Clock一次，replay零采样；encrypted key只由Host provision且JS无key bytes；raw destroy receipt仍在Application exact校验后只投影narrow Domain proof；claim/CAS各一个winner；same-key恢复原logical result、changed conflict；unknown destroy保持purging并只在caller显式same-command重调时effect replay；inspect只读。get对missing/foreign/purged同not-found，可见stale revision只返conflict/currentRevision，绝不返latest；24 schedule/18 negative fixture必须逐row literal驱动observed counters/facts，不能以self-hash consumption替代；Memory fake只证明编排，不证明Host security/durability |
| BEH-ITEM-04-023 | ResultResource retention / key-first purge / orphan GC | setRetention session/until/pinned、explicit purge、expired/cleanup/orphan GC、bind/read/attachment race、destroy unknown、cleanup pending、lease lost/restart | content `ref.revision`/manifest digest永不因 retention 变化；CAS 只认 `expectedRetentionRevision`；set 返回 narrow receipt 不返回 snapshot。expired 不可 rescue；pinned 只挡 automatic GC，不挡 explicit 或 confirmed Session purge。纯 lineage 不阻止正文 purge。purge prepare 与 new bind/read/attachment 只允许一个 winner；in-use 时 Host 0。success 只接受 `keyDestroyed:true`；unknown 保持 purging+`PURGE_UNCERTAIN` 且不自动 destroy；cleanup pending 仍是 success。`runGc` 无 raw `leaseFence`/`expiresBeforeMs`，一次 Clock sample，TTL 30s / renew 10s，一 candidate in flight。orphan 24h grace 且 unknown stage 不因“够老”变 releasable。ACT-008 无 timer；abort 在 prepare/destroy durable 后不回滚 |
| BEH-ITEM-04-024 | Public Session P0 type-only facade（014-A leftover） | compile-time consumer 只 type-import `session-p0-api.ts`；accepted Session application 可赋给 `SessionP0ApiV1`；P1/internal/directory/purge method 出现在 object literal | 五 named type、零 value、三方法；assignable；tsc 拒绝 `update`/`list`/`beginPurge`；无 Runtime call、无 package subpath、无 factory/WeakMap；014-A 整页仍 blocked |
| BEH-ITEM-04-025 | Public Operation P0 type-only persist facade（014-A leftover） | compile-time consumer 只 type-import `operation-p0-api.ts`；accepted Operation application 可赋给 `OperationP0ApiV1`；leftover-pin `markDispatched` / list / replay 出现在 object literal | 五 named type、零 value、三方法 prepare/get/cancel；assignable；tsc 拒绝 `markDispatched`/`list`/`replayTerminal`；无 native ledger、无 package subpath、无 factory/WeakMap；014-A 整页仍 blocked |
| BEH-ITEM-04-026 | Public ResultResource P0 type-only persist facade（014-A leftover） | compile-time consumer 只 type-import `result-resource-p0-api.ts`；accepted ResultResource application 可赋给 `ResultResourceP0ApiV1`；list / regenerate / gc 出现在 object literal | 五 named type、零 value、三方法 create/get/read；assignable；tsc 拒绝 `list`/`regenerate`/`gc`；无 native ledger、无 ITEM-01 barrel、无 factory/WeakMap；014-A 整页仍 blocked |
| BEH-ITEM-04-027 | Public RecoveryStatus P0 type-only persist-recover facade（014-A leftover） | compile-time consumer 只 type-import `recovery-status-p0-api.ts`；accepted RecoveryStatusApi 可赋给 `RecoveryStatusP0ApiV1`；resume / retry / reconcile 出现在 object literal | 五 named type、零 value、一方法 inspect；assignable；tsc 拒绝 `resume`/`retry`/`reconcile`；无 native ledger、无 05-012 command、无 ITEM-01 barrel、无 factory/WeakMap；014-A 整页仍 blocked |
| BEH-ITEM-04-028 | Public Event P0 type-only Handle.events facade（014-A leftover） | compile-time consumer 只 type-import `event-p0-api.ts`；accepted CanonicalEventSubscriber 可赋给 `EventP0ApiV1`；leftover-pin `append` / page `read` 出现在 object literal | 五 named type、零 value、一方法 subscribe；assignable；tsc 拒绝 `append`/`read`；无 native ledger、无 05-012 command、无 ITEM-01 barrel、无 factory/WeakMap；014-A 整页仍 blocked |
| BEH-ITEM-04-029 | Public Session directory P0 type-only get facade（014-A leftover） | compile-time consumer 只 type-import `session-directory-p0-api.ts`；accepted owner-bound get 可赋给 `SessionDirectoryP0ApiV1`；list / purge 出现在 object literal | 五 named type、零 value、一方法 getDirectoryEntry；assignable；tsc 拒绝 `list`/`purge`；无 native ledger、无 05-012 command、无 ITEM-01 barrel、无 factory/WeakMap；014-A 整页仍 blocked |
| BEH-ITEM-04-030 | Public Session P0 type-only three-key persist partial（014-A leftover） | compile-time consumer 只 type-import `session-p0-partial.ts`；accepted Session/Operation/ResultResource P0 可赋给 Partial 对应 key；events / recovery / directory 出现在 object literal | 四 named type、零 value、三键 sessions/operations/resultResources；assignable；tsc 拒绝 `events`/`recovery`/`directory`；无 native ledger、无 05-012 command、无 ITEM-01 barrel、无 factory/WeakMap；014-A 整页仍 blocked |
| BEH-ITEM-04-031 | Public Session/Operation persist+recover type-only partial（014-A leftover） | compile-time consumer 只 type-import `session-recover-p0-partial.ts`；accepted Session/Operation/Recovery P0 可赋给 Partial 对应 key；resume / resultResources 出现在 object literal | 四 named type、零 value、三键 sessions/operations/recovery；assignable；tsc 拒绝 `resume`/`resultResources`；无 native ledger、无 04-011 attach、无 ITEM-01 barrel、无 factory/WeakMap；014-A 整页仍 blocked |
| BEH-ITEM-04-033 | Host fail-closed Session get/commit（011 leftover） | closed 合法 get/commit、extra/origin/path/fetch/非法 sessionId、未授/已授 `prologue-host:item04-session`、并发与 restart | 非法输入 `RUNTIME_OPTIONS_INVALID` 且 bridge/invoke=0 或 handler 前拒绝；未授 ACL handler=0；已授 ACL 合法请求 handler=1 且 `STORAGE_UNAVAILABLE`，Session/SQL/codec/persist=0；并发各自同形稳定失败，无 state/unknown/replay；51/17 target、default16 不变；无 public factory/Host field/Session 表；父页仍 blocked |
| BEH-ITEM-04-034 | Operation / Attempt aggregate module-core重组 | 相同record/command/Clock/schedule、全部合法/非法transition、terminal/unknown/reconcile、usage binding、response-loss与并发回归 | Domain result、record/snapshot、revision、terminal、usage ref/digest与stable invalid逐字段不变；重组新增I/O/Clock/async/retry/state=0；旧七source/specifier、多节点SCC、重复kind/state union与Session-local ExactRef parser=0；Application/repository/Host/Storage/public/runtime truth不变 |
| BEH-ITEM-04-035 | Session lifecycle module-core重组 | 相同Runtime identity/record/command/time、create/archive/purge/proof、descriptor/alias与service/repository/directory回归 | Domain result、record/snapshot、revision、metadata fingerprint与stable error逐字段不变；重组新增I/O/Clock/async/retry/state=0；旧三source/specifier、重复state/persistence literal union与core reverse edge=0；Application/repository/Host/Storage/public/runtime truth不变 |
| BEH-ITEM-04-036 | Session Application/Port/Atomic adapter重组 | 相同Runtime identity、repository/effects、18-case schedule/fault、codec/command oracle、Memory/public consumer与response-loss/restart回归 | snapshot/receipt/error逐字段与三codec bytes相同；fixture已冻结的Clock/Host/Store counts、durable facts、edge-specific fault结果、revision/digest、CAS/unknown/recovery不变，不新增跨Port全局ordered-trace Contract；旧三source/specifier、core反向边、Port内Store/codec/lease/fence type与第二semantic/codec owner=0；public/API/runtime maturity不变 |
| BEH-ITEM-04-037 | Canonical Event semantic core / Journal adapter重组 | 相同identity、Journal/Lease/Clock、intent/page/subscription、literal fixture schedule与fault plan | receipt/page/event/error/call count逐字段、record/cursor/fingerprint/digest逐字节及sequence/FIFO/idempotency/conflict/gap/response-loss/restart/backpressure/Abort结果不变；含`/`的Event ref grammar保留；旧五source/specifier、Application private Store mirror、模块内重复ref decoder、core反向边、Port内Host/Storage/lease/fence事实与第二codec/Journal owner=0；public/API/runtime maturity不变 |
| BEH-ITEM-04-038 | ResultResource current-retention projection | create initial retention后setRetention，再get/list/read/bindForUse/published replay；list mutation race；purging/purged/absent/malformed/drift；same Memory shared-state reopen | snapshot retention/revision、list filter、expiry与use-guard一致消费current available control；manifest/ref/content/digest不变；get/read/bind/replay按purged not-found、purging unavailable、expired分码，list late三态/filter mismatch隐藏，corrupt/drift reconciliation；失败路径正文读与durable in-use写为0；不改schema/wire/Port/public/API/runtime |
| BEH-ITEM-04-039 | ResultResource semantic core / operation-use adapter重组 | 相同manifest/control/command/Clock/Session/Attempt/Store/transaction schedule与fault plan，含021全部current-control race/replay | snapshot/page/receipt/error/call count逐字段及manifest/control/command/use/batch/retention/Operation codec逐字节相同；staging/publish/response-loss/CAS/expiry/list late visibility/bind/replay/purge/GC/restart不变；旧14source、core reverse/Admin边、Operation Application→adapter/Storage边、production Operation raw txn第二翻译、testing local Operation codec/parser、duplicate ref/classifier/write owner与多节点SCC=0；Memory ResultResource仍与Operation repository/readWindow共享同generation/raw transaction；public/API/runtime maturity不变 |
| BEH-ITEM-04-040 | Operation Application / repository module-core重组 | 相同Runtime identity、Operation/Attempt record、command、Clock、Atomic/Lease/Resource transaction schedule与fault plan | snapshot/receipt/error/call count/facts逐字段、codec/fingerprint/digest逐字节及preparation deadline/stage/finalize、run lease/abort、FIFO/CAS/idempotency/response-loss/restart/reconciliation/usage/resource-use结果不变；旧11source、core reverse/Admin/Host/Storage边、Port内physical事实、重复stage union/decoder/codec/write owner、跨模块Application deep import与production多节点SCC=0；public/API/runtime maturity不变 |
| BEH-ITEM-04-041 | Production ResultResource Store | begin/append/finalize/publish/get/list/read，same/different replay，cancel/response-loss/restart，two-writer head race；foreign owner/ACL/command optional与字段类型、physical schema、manifest scalar/current-control/head/authority、cipher/index/cursor篡改；fresh/existing/additive/destructive SQLite shape；三项真实pagination | publish前public不可见，publish一个transaction全成或全不成；same command显式resume/replay且Clock不重采样，publish replay复用完整read relation，append replay验证durable prefix。只有fresh空库可安装DDL；existing footprint任何missing/destructive shape在DDL/business/crypto前拒绝，只放行安全additive，旧module marker始终0。所有published读取同snapshot验证manifest/control/command与initial-retention Head；available再验active authority，nonavailable按021映射且不要求active key。foreign/tamper/nonavailable返回0 manifest/plaintext。cursor exact76 ASCII且`<=256`，第二页/reopen/watermark无重无漏。range index/offset/digest符合Store Port；SQLite/WAL无已知plaintext/raw DEK。accepted只提升production Store adapter/factory，production consumer仍0；不自动激活ModelCall/Runtime/retention/GC/recovery |
| BEH-ITEM-04-042 | Production ResultResource Session/Attempt binding + Application composition | exact active/archived/stale/purging Session；两个Operation含相同Attempt ID；wrong Operation/revision/session；dispatch、receiving、settled-after-publish、restart；source/next同Attempt+同fence、同Attempt+不同fence；same/different Resource command与publish response loss；missing/foreign/stale/corrupt repository fact；Host未ready/capability/storage unavailable/invalid response/owner drift | Session fence逐字节绑定owner namespace、exact current ref/state/value digest；Attempt只按显式Operation ID direct read并验证exact retained dispatch/receiving fact，owner-wide list calls=0，fence恒为唯一mark-dispatched command fingerprint。producer identity固定为`{attemptRef,attemptFenceDigest}`：两项都same→`RESOURCE_REGENERATION_ATTEMPT_INVALID`，其row固定`store.getPublished(sourceRef)=1`、其他ResultResource Store methods/Clock/body=0；同Attempt ref+不同fence允许publish；Operation relation不进入manifest v1。terminal/restart后same Resource command仍能按历史fact+024 inspection恢复，different command不借旧fact越过Store conflict。Session missing/foreign/stale→`RESOURCE_NOT_FOUND`；Attempt relation missing/foreign/stale→`RESOURCE_REGENERATION_ATTEMPT_INVALID`；Host not-ready/capability/storage unavailable→`RESOURCE_UNAVAILABLE`；corrupt envelope/fact/invalid Host response→`RECONCILIATION_REQUIRED`；这些binding/composition失败全部Store/Clock/body=0。composition只消费Session/Operation adapter internal seam、024 Store与同一Host Clock；无Memory production、第二index/ledger、foreign Application deep import、public/API/runtime maturity变化 |
| BEH-ITEM-04-043 | Operation event command retained-fact replay canonicalization | `mark-receiving / settle-attempt / mark-unknown / reconcile-attempt / cancel prepared Attempt`首次applied；same original refs/key进程内、commit response-loss与fresh service/repository restart重进；五类command全部已冻结有效payload等价类逐类drift，其中settle含outcome所有variant/optional字段、Store-valid Usage ref+digest pair、resource ref、terminal fingerprint，其他command含适用event/evidence/reason；existing binding mismatch与`fail-validation`/无Attempt cancel controls | first/replay共用唯一Operation-specific command-fact projection bytes，retained match返回historical refs与`replayed`且第二次Clock/Domain/CAS=0；031真实consumer固定`applied→replayed→new-key no_change`；既有schema-1 fingerprint/fact及accepted generic Event wire/fingerprint byte-compatible。different payload仍`IDEMPOTENCY_CONFLICT`且零Clock/Domain/CAS；corrupt relation仍fail closed；不以invalid/source/AST断言冒充行为，不改Usage get顺序、generic Event排序、repository codec、state/public/Port/security或幂等语义 |
| BEH-ITEM-04-044 | Recovery status module-core重组 | 相同Recovery window、capability truth、Clock reading、Abort/fault schedule与Runtime/Session scope；含`/`的valid event-stream ref及各类invalid ref | classification/status/error/call order/count与digest逐字段/逐字节不变，`checkedAtMs`不进state digest；`readWindow→inspectRequired→Clock once→classify`；含`/`event-stream改为按accepted Event grammar通过，其他invalid fail closed；旧三source、Host reverse type edge、局部ref grammar、重复owner与SCC=0；无resume/retry/reconcile/cleanup/GC/auto-dispatch或public/native/runtime maturity变化 |
| BEH-ITEM-04-045 | Directory extension重组 / Session flat closure | 相同012-C～AF surviving input/fixture、owner identity与closed dependency；四个historical duplicate surface不再调用；archive wrapper仅有CTR-093/095两个同批退役internal production consumer | surviving result/error、own descriptor、freeze/copy、call order/count、digest/preimage不变。entry坏ref时state/persistence/activity/count仍为1/1/1/1，最终`SESSION_INVALID`；canonical Source Port坏request时backing get=0，planted坏observation时get=1后`STORAGE_CORRUPT`；Application get的invalid requested ref + 合法source observation为get=1后`SESSION_INVALID`。owner-bound foreign/missing仍NOT_FOUND；page无nextCursor/HMAC/queryDigest/Port.list；purge-preview Clock/effect/write=0。29旧path、local Session ref parser、duplicate archive/composition owner、core reverse、public/runtime attachment与SCC=0；012-A保持blocked/unavailable |
| BEH-ITEM-04-047 | Operation terminal replay complete evidence | settle三variant、fail-validation、fail-preparation、cancel有/无Attempt、reconcile三variant；same service/fresh service restart/concurrency；nonterminal/reconciliation/stale/malformed relation | completed与attempt-bound failed/cancelled返回final Operation/Attempt ref、stored fingerprint与Result/Usage arrays；zero-attempt failed/cancelled为互斥empty-tuple arms。final controlling Attempt relation严格校验；exact-ref arrays拒绝重复，digest允许相同值并按Usage ref位置绑定。fresh restart逐字段一致，commit/Clock/lease/外部I/O=0；corrupt/Usage长度不等=`STORAGE_CORRUPT`且无部分输出；不改write Contract/schema/public/runtime |

BEH-ITEM-04-043 的 exact schedule 观察值为：首次 `Clock/Domain/CAS=1/1/1`；same-fact read/replay、response-loss后的恢复 replay 与 fresh restart replay 均为 `0/0/0`；settle drift仍先完成所声明的 Usage `get` 次数，再以 `Clock/Domain/CAS=0/0/0` 冲突退出。

BEH-ITEM-04-047 的终态选择只允许accepted aggregate最后、controlling Attempt；不按ID扫描、不要求历史Attempt的terminal字段全局唯一、不采用higher revision、不重排或修复arrays。completed没有Attempt、attempt-bound terminal的kind/fingerprint/code/reason/cause/retry不匹配、completed terminal result不在Attempt results、Usage ref/digest不等长或任何closed copy失败都fail closed为`STORAGE_CORRUPT`。两个exact-ref arrays仍唯一；digest数组允许相同digest按位置绑定不同Usage refs。zero-attempt failed/cancelled在类型和值上都固定无Attempt与empty tuples，因此后继可以区分“合法无Attempt终态”和“证据被吞掉”。该projection覆盖settle/fail-validation/fail-preparation/cancel/reconcile全部accepted terminal producers；M2 public receipt digest由Model在拿到最终pair后独立计算。

## 实现期 failure 与 handoff 行为

- 每个 Action 未有 validation receipt 即未提交；partial data outcome 只看 durable revision/sequence/fence/manifest/purge receipt。
- canonical journal append、terminal Operation、published resource、destroyed key 不回滚；用 linked retry、new resource revision、cleanup 或 reconciliation。
- Session application crash只依据command/raw claim revision 1或2/Session CAS与Host provision/destroy receipt恢复；claim committed绝不从Session合成，dispatch fence后unknown不自动重放。WO-ITEM-02-002-D与WO-ITEM-04-001-A未accepted并回填真实source pins时ACT-ITEM-04-002保持零产品写入；Host receipt不直接进入Domain。
- 任何 terminal reopen、sequence 重写、payload 正文、第二 event owner 或 ITEM-24 write request 都触发 contract review 并停止。
- Handoff 必须含 exhaustive transition oracle、every-fence report、event gap/overflow/cursor report、resource integrity/purge/regeneration-Attempt report、status/recovery snapshot、Rust/Memory parity、architecture owner proof 和 无未决问题；缺一项 reviewer 拒绝。

### BEH-ITEM-04-046 — M2 Session source恢复（design revision 2）

Given合法`SessionCreateInput`，When `createSession`调用accepted `SessionApplicationService.create`，Then返回owner `SessionSnapshot`且own keys中没有`disposition`；Given exact current Session ref，When `resumeSession`调用`SessionApplicationService.get`，Then只返回该exact revision，stale为`REVISION_CONFLICT`、foreign/absent同形`SESSION_NOT_FOUND`，不查或合成latest。

Given合法Operation/Attempt输入，When `createOperation/prepareAttempt`分别调用accepted `prepare/prepareAttempt`，Then只有这两个Operation mutation返回含`applied|replayed|no_change`的`OperationMutationReceipt`，current Operation/Attempt refs只来自owner receipt；same-key response-loss/restart readback复用historical receipt，different payload保持conflict。Given event read，Then exact stream/filter/cursor/limit交给唯一canonical reader并只返回bounded page。

Given exact ResultResource ref，When `inspectResultResource`完成owner `get`，Then返回fresh frozen `{snapshot,read}`；handle内`read({range?,signal?})`永远使用`snapshot.ref`，caller不能注入另一ref，正文/binary只通过owner stream；stale/foreign/corrupt按ResultResource owner fail closed。

Given `inspectRecovery`，Then它exact委托`RecoveryStatusApi.inspect`并保持`source.readWindow→capability.inspectRequired→Clock once→classify`；production source只capture Session get、Operation list、Event owner intent inspection、Resource published/control reads与schema-1 safe Host capability truth。Session scope要求owner-bound get返回的current ref与requested ref exact相等；Operation用CTR-127固定query fingerprint/200 limit扫完同一snapshot的所有cursor。所有get-latest/commit/openMutation/append/publish/stage/delete/lease/execute/Provider/Tool/auto-retry/auto-reconcile/new-Attempt调用均为0。

Given `resumeSession` direct exact-get收到same Session ID但current revision不同，Then保持Session owner `REVISION_CONFLICT(currentRevision)`；Given `inspectRecovery` session scope的repository evidence返回same ID不同revision，Then这是window source drift并经RecoveryStatus `mapPortError`成为`RECOVERY_EVIDENCE_CORRUPT`，capability/Clock/classify=0。`readWindow|inspectRequired`已识别的`SESSION_NOT_FOUND|RECOVERY_CAPABILITY_MISSING|RECOVERY_STATUS_CANCELLED|RECOVERY_EVIDENCE_CORRUPT`保持原码，其他malformed/unrecognized/raw rejection也fold为`RECOVERY_EVIDENCE_CORRUPT`而非`HOST_RESPONSE_INVALID`；Event/Resource已识别`STORAGE_UNAVAILABLE`留在coverage/sourceHealth并返回degraded snapshot，abort仍为`RECOVERY_STATUS_CANCELLED`。

Given validated durable Operation envelope含`0..64` Attempts，When source投影observation，Then全部Attempts都按ordinal投影，operation/attempt aggregate digest都来自同一envelope value digest，不截断。唯一nonterminal为controlling，否则最高ordinal terminal为controlling。prepared无Attempt或prepared Attempt=`not-applicable`；dispatched/receiving=`outcome-unknown + external unavailable`；显式unknown使用其evidence digest；matching terminal Attempt按有无dispatch分别=`terminal-receipt|not-applicable`。Given Operation=`running`且最高Attempt=`failed/retryEligible=true`，Then该Attempt合法controlling；matching dispatched failure receipt或pre-dispatch failure在其他evidence完整时都classify=`resumable`，不判corrupt、不把Operation当terminal，也不自动创建Attempt。`running+failed+retryEligible=false`与其他非法state/fence/binding才在capability/Clock/classify前corrupt。

Given Operation append-only commandFacts中存在任意历史或current retained event intents，When recovery inspection，Thenadapter只按原fact index传`{retainedIndex,intent}`，Event owner检查全部`0..258` rows、要求同一exact stream并以identity+fingerprint exact dedupe；`retained/inspected/committed/pending`分别固定为原row数、unique数、exact committed unique数和其差值，只有Store committed结果relation exact才算已投影。任一conflict=corrupt；否则fold precedence为accepted safe unavailable→gap unavailable、reconciliation→gap complete、absent→projection-pending、all committed→complete、零intent→not-required；unknown/malformed Store结果不能降格成unavailable。pending set、committed prefix与total inspection digest都由Event owner exact preimage生成；adapter不hash、不猜旧pending、不写marker/journal。

Given Operation闭包最多64 Attempts且每个最多64 resource refs，When recovery读取，Thenexact去重闭集最大4096且全部读取；Recovery owner接受`publishedCount<=4096`，4097才corrupt。Resource builder先验证全部facts/relation并生成binding/stage/unknown digests，再按total precedence折叠：任一missing/safe-unavailable/purged-complete→outcome-unknown/unavailable，优先于任一purging/cleanup-pending→cleanup-pending，之后才是全部available→complete，空集→not-required。因此purging与purged-complete共存必须outcome-unknown。当前read set绝不声称resource publish-pending、writing/releasable、external active或known-not-dispatched。

Given observation/window/Host/Resource read seed，When生成canonical DTO，Thenadapter只调用Recovery owner `buildRecoveryOperationObservationV1`、`buildRecoveryResourceProjectionV1`、`buildRecoveryStatusWindowV1`、`buildRecoveryCapabilityTruthV1`与Event owner retained-intent reader，本地没有evidence preimage/frame/hash/zero-digest占位。counts、sourceHealth、status和required-capability union exact按CTR-127逐字段规则生成；running+retryable-failed计running、不因自身计reconciliation；任一degraded evidence使status先为degraded。真实Host truth producer与production wiring留给01-026；031测试producer不构成foreign exit已关闭。现有durable fact不能证明staged、external liveness、dispatch或terminal outcome时只投影既有degraded/outcome-unknown/reconciliation，不合成latest或自动mutation；page snapshot drift、malformed/foreign/corrupt fact、abort与concurrent inspect均按CTR-127稳定错误和只读边界退出。

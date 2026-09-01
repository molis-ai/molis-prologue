# ITEM-03-model-credential-usage

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## 相关但不属于本 Item

- Prompt cache 控制 / usage 归一 / compaction 后失效：**[ITEM-33](../ITEM-33-prompt-cache-usage/README.md)**（M-11 / R11）。本 Item P0 adapter 仍不实现 prompt cache。

## Work Orders

主链按下表顺序推进。带字母后缀的窄拆分 WO 只遵守自身显式前置，不反向阻塞不消费其输出的主链任务；`ready`只表示逐任务技术设计完整，只有执行状态也为`ready`时才允许写代码。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-03-001](./work-orders/WO-ITEM-03-001.md) | `ready` | `done` |
| 2 | [WO-ITEM-03-001-A](./work-orders/WO-ITEM-03-001-A.md) | `ready` | `done` |
| 2B | [WO-ITEM-03-001-B](./work-orders/WO-ITEM-03-001-B.md) | `ready` | `done` |
| 3 | [WO-ITEM-03-002](./work-orders/WO-ITEM-03-002.md) | `ready` | `done` |
| 4 | [WO-ITEM-03-003](./work-orders/WO-ITEM-03-003.md) | `ready` | `done` |
| 5 | [WO-ITEM-03-004](./work-orders/WO-ITEM-03-004.md) | `ready` | `done` |
| 6 | [WO-ITEM-03-005](./work-orders/WO-ITEM-03-005.md) | `ready` | `done` |
| 7 | [WO-ITEM-03-005-A](./work-orders/WO-ITEM-03-005-A.md) | `ready` | `done` |
| 7B | [WO-ITEM-03-005-B](./work-orders/WO-ITEM-03-005-B.md) | `ready` | `done` |
| 8 | [WO-ITEM-03-006](./work-orders/WO-ITEM-03-006.md) | `ready` | `done` |
| 9 | [WO-ITEM-03-007](./work-orders/WO-ITEM-03-007.md) | `ready` | `done` |
| 9A | [WO-ITEM-03-007-A](./work-orders/WO-ITEM-03-007-A.md) | `ready` | `done` |
| 10 | [WO-ITEM-03-008](./work-orders/WO-ITEM-03-008.md) | `ready` | `done` |
| 11 | [WO-ITEM-03-009-A](./work-orders/WO-ITEM-03-009-A.md) | `ready` | `done` |
| 12 | [WO-ITEM-03-009-B](./work-orders/WO-ITEM-03-009-B.md) | `ready` | `done` |
| 12C | [WO-ITEM-03-009-C](./work-orders/WO-ITEM-03-009-C.md) | `ready` | `done` |
| 13 | [WO-ITEM-03-009](./work-orders/WO-ITEM-03-009.md) | `ready` | `done` |
| 13D | [WO-ITEM-03-009-D](./work-orders/WO-ITEM-03-009-D.md) | `ready` | `done` |
| 14 | [WO-ITEM-03-010](./work-orders/WO-ITEM-03-010.md) | `ready` | `done` |
| 14A | [WO-ITEM-03-010-A](./work-orders/WO-ITEM-03-010-A.md) | `ready` | `done` |
| 14B | [WO-ITEM-03-010-B](./work-orders/WO-ITEM-03-010-B.md) | `ready` | `done` |
| 14C | [WO-ITEM-03-010-C](./work-orders/WO-ITEM-03-010-C.md) | `ready` | `done` |
| 14D | [WO-ITEM-03-010-D](./work-orders/WO-ITEM-03-010-D.md) | `ready` | `done` |
| 14E | [WO-ITEM-03-010-E](./work-orders/WO-ITEM-03-010-E.md) | `ready` | `done` |
| 14F | [WO-ITEM-03-010-F](./work-orders/WO-ITEM-03-010-F.md) | `ready` | `done` |
| 14G | [WO-ITEM-03-010-G](./work-orders/WO-ITEM-03-010-G.md) | `ready` | `done` |
| 14I | [WO-ITEM-03-010-I](./work-orders/WO-ITEM-03-010-I.md) | `ready` | `done` |
| 14J | [WO-ITEM-03-010-J](./work-orders/WO-ITEM-03-010-J.md) | `ready` | `done` |
| 14K | [WO-ITEM-03-010-K](./work-orders/WO-ITEM-03-010-K.md) | `ready` | `done` |
| 15 | [WO-ITEM-03-011](./work-orders/WO-ITEM-03-011.md) | `incomplete` | `blocked` |
| 16A | [WO-ITEM-03-012-A](./work-orders/WO-ITEM-03-012-A.md) | `ready` | `done` |
| 16B | [WO-ITEM-03-012-B](./work-orders/WO-ITEM-03-012-B.md) | `ready` | `done` |
| 16C | [WO-ITEM-03-012-C](./work-orders/WO-ITEM-03-012-C.md) | `ready` | `done` |
| 16D | [WO-ITEM-03-012-D](./work-orders/WO-ITEM-03-012-D.md) | `ready` | `done` |
| 16E | [WO-ITEM-03-012-E](./work-orders/WO-ITEM-03-012-E.md) | `ready` | `done` |
| 16F | [WO-ITEM-03-012-F](./work-orders/WO-ITEM-03-012-F.md) | `ready` | `done` |
| 16H | [WO-ITEM-03-012-H](./work-orders/WO-ITEM-03-012-H.md) | `ready` | `done` |
| 16I | [WO-ITEM-03-012-I](./work-orders/WO-ITEM-03-012-I.md) | `ready` | `done` |
| 16J | [WO-ITEM-03-012-J](./work-orders/WO-ITEM-03-012-J.md) | `ready` | `done` |
| 16K | [WO-ITEM-03-012-K](./work-orders/WO-ITEM-03-012-K.md) | `ready` | `done` |
| 16L | [WO-ITEM-03-012-L](./work-orders/WO-ITEM-03-012-L.md) | `ready` | `done` |
| 16M | [WO-ITEM-03-012-M](./work-orders/WO-ITEM-03-012-M.md) | `ready` | `done` |
| 16N | [WO-ITEM-03-012-N](./work-orders/WO-ITEM-03-012-N.md) | `ready` | `done` |
| 16O | [WO-ITEM-03-012-O](./work-orders/WO-ITEM-03-012-O.md) | `ready` | `done` |
| 16P | [WO-ITEM-03-012-P](./work-orders/WO-ITEM-03-012-P.md) | `ready` | `done` |
| 16Q | [WO-ITEM-03-012-Q](./work-orders/WO-ITEM-03-012-Q.md) | `ready` | `done` |
| 16S | [WO-ITEM-03-012-S](./work-orders/WO-ITEM-03-012-S.md) | `ready` | `done` |
| 16T | [WO-ITEM-03-012-T](./work-orders/WO-ITEM-03-012-T.md) | `ready` | `done` |
| 16U | [WO-ITEM-03-012-U](./work-orders/WO-ITEM-03-012-U.md) | `ready` | `done` |
| 16V | [WO-ITEM-03-012-V](./work-orders/WO-ITEM-03-012-V.md) | `ready` | `done` |
| 16W | [WO-ITEM-03-012-W](./work-orders/WO-ITEM-03-012-W.md) | `ready` | `done` |
| 16X | [WO-ITEM-03-012-X](./work-orders/WO-ITEM-03-012-X.md) | `ready` | `done` |
| 16Y | [WO-ITEM-03-012-Y](./work-orders/WO-ITEM-03-012-Y.md) | `ready` | `done` |
| 16 | [WO-ITEM-03-012](./work-orders/WO-ITEM-03-012.md) | `ready` | `done` |
| 17 | [WO-ITEM-03-013](./work-orders/WO-ITEM-03-013.md) | `incomplete` | `blocked` |
| 17A | [WO-ITEM-03-013-A](./work-orders/WO-ITEM-03-013-A.md) | `ready` | `done` |
| 17B | [WO-ITEM-03-013-B](./work-orders/WO-ITEM-03-013-B.md) | `ready` | `done` |
| 17C | [WO-ITEM-03-013-C](./work-orders/WO-ITEM-03-013-C.md) | `ready` | `done` |
| 17D | [WO-ITEM-03-013-D](./work-orders/WO-ITEM-03-013-D.md) | `ready` | `done` |
| 17E | [WO-ITEM-03-013-E](./work-orders/WO-ITEM-03-013-E.md) | `ready` | `done` |
| 17G | [WO-ITEM-03-013-G](./work-orders/WO-ITEM-03-013-G.md) | `ready` | `done` |
| 17I | [WO-ITEM-03-013-I](./work-orders/WO-ITEM-03-013-I.md) | `ready` | `done` |
| 18 | [WO-ITEM-03-014](./work-orders/WO-ITEM-03-014.md) | `incomplete` | `blocked` |
| 18A | [WO-ITEM-03-014-A](./work-orders/WO-ITEM-03-014-A.md) | `ready` | `done` |
| 19 | [WO-ITEM-03-015](./work-orders/WO-ITEM-03-015.md) | `incomplete` | `blocked` |
| 20 | [WO-ITEM-03-016](./work-orders/WO-ITEM-03-016.md) | `incomplete` | `blocked` |
| 21 | [WO-ITEM-03-017](./work-orders/WO-ITEM-03-017.md) | `incomplete` | `blocked` |
| 21A | [WO-ITEM-03-017-A](./work-orders/WO-ITEM-03-017-A.md) | `ready` | `done` |
| 21B | [WO-ITEM-03-017-B](./work-orders/WO-ITEM-03-017-B.md) | `ready` | `done` |
| 21C | [WO-ITEM-03-017-C](./work-orders/WO-ITEM-03-017-C.md) | `ready` | `done` |
| 21D | [WO-ITEM-03-017-D](./work-orders/WO-ITEM-03-017-D.md) | `ready` | `done` |
| 22 | [WO-ITEM-03-018](./work-orders/WO-ITEM-03-018.md) | `incomplete` | `blocked` |
| 23 | [WO-ITEM-03-019](./work-orders/WO-ITEM-03-019.md) | `incomplete` | `blocked` |
| 24 | [WO-ITEM-03-020](./work-orders/WO-ITEM-03-020.md) | `incomplete` | `blocked` |
| 25 | [WO-ITEM-03-021](./work-orders/WO-ITEM-03-021.md) | `incomplete` | `blocked` |
| 26 | [WO-ITEM-03-022](./work-orders/WO-ITEM-03-022.md) | `incomplete` | `blocked` |
| 27 | [WO-ITEM-03-023](./work-orders/WO-ITEM-03-023.md) | `ready` | `done` |
| 28 | [WO-ITEM-03-024](./work-orders/WO-ITEM-03-024.md) | `ready` | `done` |
| 29 | [WO-ITEM-03-025](./work-orders/WO-ITEM-03-025.md) | `ready` | `done` |
| 30 | [WO-ITEM-03-026](./work-orders/WO-ITEM-03-026.md) | `ready` | `done` |
| 31 | [WO-ITEM-03-027](./work-orders/WO-ITEM-03-027.md) | `ready` | `done` |
| 32 | [WO-ITEM-03-028](./work-orders/WO-ITEM-03-028.md) | `ready` | `done` |
| 33 | [WO-ITEM-03-029](./work-orders/WO-ITEM-03-029.md) | `ready` | `done` |
| 34 | [WO-ITEM-03-030](./work-orders/WO-ITEM-03-030.md) | `ready` | `done` |
| 35 | [WO-ITEM-03-031](./work-orders/WO-ITEM-03-031.md) | `ready` | `done` |
| 36 | [WO-ITEM-03-032](./work-orders/WO-ITEM-03-032.md) | `ready` | `done` |
| 37 | [WO-ITEM-03-033](./work-orders/WO-ITEM-03-033.md) | `ready` | `done` |
| 38 | [WO-ITEM-03-034](./work-orders/WO-ITEM-03-034.md) | `ready` | `done` |
| 39 | [WO-ITEM-03-035](./work-orders/WO-ITEM-03-035.md) | `ready` | `done` |
| 40 | [WO-ITEM-03-036](./work-orders/WO-ITEM-03-036.md) | `ready` | `done` |
| 41 | [WO-ITEM-03-037](./work-orders/WO-ITEM-03-037.md) | `ready` | `done` |
| 42 | [WO-ITEM-03-038](./work-orders/WO-ITEM-03-038.md) | `ready` | `done` |
| 43 | [WO-ITEM-03-039](./work-orders/WO-ITEM-03-039.md) | `ready` | `done` |
| 44 | [WO-ITEM-03-040](./work-orders/WO-ITEM-03-040.md) | `ready` | `done` |
| 45 | [WO-ITEM-03-041](./work-orders/WO-ITEM-03-041.md) | `ready` | `done` |
| 46 | [WO-ITEM-03-042](./work-orders/WO-ITEM-03-042.md) | `ready` | `done` |
| 47 | [WO-ITEM-03-043](./work-orders/WO-ITEM-03-043.md) | `ready` | `done` |
| 48 | [WO-ITEM-03-044](./work-orders/WO-ITEM-03-044.md) | `ready` | `done` |
| 49 | [WO-ITEM-03-045](./work-orders/WO-ITEM-03-045.md) | `ready` | `done` |
| 50 | [WO-ITEM-03-046](./work-orders/WO-ITEM-03-046.md) | `ready` | `done` |
| 51 | [WO-ITEM-03-047](./work-orders/WO-ITEM-03-047.md) | `ready` | `done` |
| 52 | [WO-ITEM-03-048](./work-orders/WO-ITEM-03-048.md) | `ready` | `done` |
| 53 | [WO-ITEM-03-049](./work-orders/WO-ITEM-03-049.md) | `ready` | `done` |
| 54 | [WO-ITEM-03-050](./work-orders/WO-ITEM-03-050.md) | `ready` | `done` |
| 55 | [WO-ITEM-03-051](./work-orders/WO-ITEM-03-051.md) | `ready` | `done` |
| 56 | [WO-ITEM-03-052](./work-orders/WO-ITEM-03-052.md) | `ready` | `done` |
| 57 | [WO-ITEM-03-053](./work-orders/WO-ITEM-03-053.md) | `ready` | `done` |
| 58 | [WO-ITEM-03-054](./work-orders/WO-ITEM-03-054.md) | `ready` | `ready` |

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

`WO-ITEM-03-040` revision 1/2 design reviews依次=`REJECT 0/2/2`、`REJECT 0/1/2`，revision 3 fresh A级design review=`ACCEPT 0/0/0`。实现保持legacy CTR-092 settlement-intent，prepared completed/failed/cancelled恢复写CTR-093 non-null proof，并以actual Operation settle→owner reopen→fresh prepare roundtrip验收；三类timeout现稳定投影`MODEL_TIMEOUT`。implementation first=`REJECT 0/1/0`，唯一P1为foreign bridge-count oracle；owner-scoped C correction `c3cefdd0`关闭后，final=`ACCEPT 0/0/0`。focused `103/103`、ITEM-03 `73 files / 1109 tests`、Type Errors `0`，typecheck/architecture/write-owner/API/docs/diff全绿；Model diagnostics `22→0`，真实private root总诊断`36→14`。现为`ready / done / accepted`；composition/public/Port/wire/API、完整private root、tarball与M2仍未闭合。

`WO-ITEM-03-041` revision 1 为 `ready / done / accepted`：pair 后、mark 前用 `failAttemptPreparation` 把未组装 Resolution 收成 `kind=failed` `ATTACHMENT_MISSING`。真实 resolve 码透传。mark/execute 后未知仍 reconcile。composition 只透传已有 `failAttemptPreparation`。design `REJECT 1/2/1` → `ACCEPT 0/0/1`；implementation `ACCEPT 0/0/1`。focused `11/11`，production `86/86`，prepared-seam `26/26`，`check-docs` 退出 0。01-109 WebView 重跑仍后继。不发网、不解锁 03-018/019，不把 M2 标 complete。Host/Provider smoke 仍 `not_run`。

`WO-ITEM-03-042` revision 2 为 `ready / done / accepted`：生产 `projectM2ModelReplayTerminalRefV1` closed 解包 `{schemaVersion, operationRef}` → ITEM-04 ExactRef。design revision 1=`REJECT 0/1/2`；implementation=`ACCEPT 0/0/2` 后已补多余键向量与 BEH-062 畸形行。focused `8/8`。01-109 WebView 仍后继。不把 M2 标 complete。

`WO-ITEM-03-043` revision 2 为 `ready / done / accepted`：public `model.prepare` leftover-pin，把未组装 Resolution 收成 `terminal_without_context` `ATTACHMENT_MISSING`，使 `functions.run` 不再是 `MODEL_RESOLUTION_FAILED`。composition 只投影/透传已有 `inspectRetryableAttemptFailure`；`resolveAndMint` 复用 CTR-097 三码表。revision 1 design=`REJECT 0/1/0`；revision 2 design=`ACCEPT 0/0/0`；implementation=`ACCEPT 0/0/1`。focused prepare `10/10`、start `12/12`、composition `14/14`、01-110 `20/20`。01-109 WebView persist create→contract→run=`ATTACHMENT_MISSING`。不解冻 05-007 / 03-012，不把 M2 标 complete。Host/Provider smoke 仍 `not_run`。

`WO-ITEM-03-044` revision 2 为 `ready / done / accepted`：public Model catalog/Provider/Resolution leftover-pin。design revision 1=`REJECT 0/3/2`；revision 2=`ACCEPT 0/0/1`；implementation fresh scoped A 级 `ACCEPT 0/0/2`。focused `6/6`、043 `10/10`、composition `14/14`、01-110 `20/20`、`check-docs` 退出 0。空 catalog `functions.run` exact=`MODEL_RESOLUTION_FAILED`/`MODEL_REF_STALE`；purpose=`chat` `prepare()`=`MODEL_RESOLUTION_AMBIGUOUS`。P2：01-109 persist 与 missing-lease `start()`/`prepareUse` 仍后继。不解冻 03-012/018/019/05-007。不把 M2 标 complete。Host/Provider smoke 仍 `not_run`。

`WO-ITEM-03-045` revision 1 为 `ready / done / accepted`：JSC thrown Error extra keys leftover-pin。design=`ACCEPT 0/0/1`；implementation=`ACCEPT 0/0/0`。focused `22/22` + adapters `139/139` + compose `6/6`。干净 persist purpose=`MODEL_RESOLUTION_AMBIGUOUS`、exact=`MODEL_REF_STALE`、run=`MODEL_RESOLUTION_FAILED`/`MODEL_REF_STALE`。不解冻 05-007，不改 Host，不把 M2 标 complete。Host/Provider smoke 仍 `not_run`。

`WO-ITEM-03-046` revision 1 为 `ready / done / accepted`：JSC credential inspect extra keys leftover-pin。design=`ACCEPT 0/0/1`；implementation=`ACCEPT 0/0/0`。focused credential-admin `27/27` + adapters `141/141` + compose `6/6`。干净 persist seed prepare=`CREDENTIAL_NOT_FOUND`；空 catalog purpose=`MODEL_RESOLUTION_AMBIGUOUS`、exact=`MODEL_REF_STALE`。afterCredential 仍 `CREDENTIAL_NOT_FOUND`（definition 钉 rev 1，createCredential 返回 rev 2）不是本页。不解冻 05-007，不改 Host，不把 M2 标 complete。Host/Provider smoke 仍 `not_run`。

`WO-ITEM-03-047` revision 1 为 `ready / done / accepted`：start pair-after-prepare missing attach leftover-pin。implementation=`ACCEPT 0/0/1`。focused start `13/13` + adapters `144/144` + compose `6/6`。persist prepare=`ready` 后 start=`kind=failed` `ATTACHMENT_MISSING`，不再是 `operation_settle` recon。Memory Host `dispatch_prepare` 不是本页。不解冻 05-007，不把 M2 标 complete。Host/Provider smoke 仍 `not_run`。

`WO-ITEM-03-048` revision 1 为 `ready / done / accepted`：catalog seed `maxOutputTokens` leftover-pin。design=`ACCEPT 0/0/2`；implementation=`ACCEPT 0/0/2`。focused compose `7/7`。persist `functions.run`=`PROMPT_BUILDER_THREW`，不再是 `MODEL_CAPABILITY_MISMATCH`。start 仍 `ATTACHMENT_MISSING`。不改 ITEM-05 映射，不 attachProvider，不解冻 05-007。不把 M2 标 complete。Host/Provider smoke 仍 `not_run`。

`WO-ITEM-03-049` revision 1 为 `ready / done / accepted`：public `createOpenAIProvider` leftover-pin。design=`ACCEPT 0/0/3`；implementation=`ACCEPT 0/0/1`。focused compose `7/7`；01 composition `14/14`。composition import `openai.ts`，clean consumer 拿到 `{descriptor,adapter}` 再 `attachProvider`。01-116 persist：factory ok；attach receipt `sha256:ec59ed6f…`；start 仍 `ATTACHMENT_MISSING`；`functions.run` 仍 `stage=model_resume`。不自动 attach，不 entrypoint re-export，不解冻 05-007 / 03-012。不把 M2 标 complete。Host/Provider smoke 仍 `not_run`。

`WO-ITEM-03-050` revision 1 为 `ready / done / accepted`：ModelCall `credential.authorizeUse` leftover-pin。design=`ACCEPT 0/0/2`；implementation=`ACCEPT 0/0/1`。focused compose `8/8`。wrap 已组装 Admin authorizeUse。persist identity `item-03-050-observe-1`：start=`operation_settle` recon，不再是 `ATTACHMENT_MISSING`；`functions.run` 仍 `stage=model_resume`。不解冻 05-007 / 03-012。不把 M2 标 complete。Host/Provider smoke 仍 `not_run`。

`WO-ITEM-03-054` revision 1 为 `ready / ready`：M2 in-memory bindPrepared leftover-pin。composition 一律 in-memory 十三键 `phase=bound`，替换 Tauri bind。不解冻 03-012 execute。Gate 0 空对象仍 `RUNTIME_OPTIONS_INVALID`。不把 M2 标 complete。

`WO-ITEM-03-053` revision 1 为 `ready / done / accepted`：M2 model-network prepare leftover-pin。design=`ACCEPT 0/0/2`；implementation=`ACCEPT 0/0/2`。composition 一律 in-memory `prepare` 九键 `status=prepared`；`execute` 仍 throw。compose `8/8`。persist identity `item-03-053-observe-1` VERIFIED 623-path digest `sha256:9314332c7f911f7333aee86690eca7012ee24341265ec58f7423fa40f07c2594` sourceRevision `7600f587402acbec9605aff61064a9f11468997e` scratch `/Users/yijunwang/code/prologue-rc-m2-053obs`：start=`kind=reconciliation_required` `stage=network_execute` attempt `m2.observe` rev 2 op rev 3 receipt `sha256:27912170f2bb576440d8f075ac979858942f7ba40494452d2266c1dd69b8f434`；`inspectRefs.networkPreparationRef`=`mnprep:attempt.m2.observe`；`functions.run`=`kind=reconciliation_required` `stage=model_resume` receipt `sha256:ec46763adf0db90fba9ead1979bee62576132695111af100d80805972b8c1374`。frontend=`main-NIV1PsaC.js`。不再是 012/052 `network_prepare`。P2：unused `ownHostPort` later。不解冻 03-012。不把 M2 标 complete。Memory bindPrepared throw ≠ 本条。Host/Provider smoke 仍 `not_run`。

`WO-ITEM-03-052` revision 1 为 `ready / done / accepted`：M2 authority dispatchFingerprint leftover-pin。design=`ACCEPT 0/0/1`；implementation=`ACCEPT 0/0/1`。fence active 后用 `computeModelNetworkDispatchFingerprintV1` 签发 fingerprint，替换 execute-tag hash。compose `8/8`。persist identity `item-03-052-observe-1` VERIFIED 623-path digest `sha256:2007a966d1b34ae7e05451eb13fd25595e1f067dfd58af47ec8a086f3f840afd` sourceRevision `541c91255028c86a59813e118dc2269db062d7e4` scratch `/Users/yijunwang/code/prologue-rc-m2-052obs`：start 仍 `kind=reconciliation_required` `stage=network_prepare` receipt `sha256:358098757b7add920723244b0b11b9a91adbfc620a7159240531a62a3d39e4e6`；`functions.run` 仍 `model_resume` receipt `sha256:8726860c3632eb2b3c8297a245ae49744d1ab80c0532fde819fa29c094e2caa5`。frontend=`main-CZuR-Dab.js`。该 stage 同时覆盖比较失败与 `host.prepare`；persist 不能单独证明比较门已过。P2：下一针要 `host.prepare` 可区分信号。不解冻 03-012 / 05-007。不把 M2 标 complete。Memory bindPrepared throw ≠ 本条。Host/Provider smoke 仍 `not_run`。

`WO-ITEM-03-051` revision 2 为 `ready / done / accepted`：pre-dispatch `authority.prepare` `deny|ask|unavailable` leftover-pin。design=`REJECT 0/1/2` → `ACCEPT 0/0/1`；implementation=`ACCEPT 0/0/1`。focused start `20/20` + compose `8/8`。persist identity `item-03-051-observe-1`：start=`kind=failed` `NETWORK_ENFORCEMENT_UNAVAILABLE`；`functions.run`=`FUNCTION_NOT_EXECUTABLE` issue `/model`=`NETWORK_ENFORCEMENT_UNAVAILABLE`。不再是 `operation_settle` / `model_resume`。Memory Host `start` `dispatch_prepare` 不修。不解冻 05-007 / 03-012。不把 M2 标 complete。Host/Provider smoke 仍 `not_run`。

`WO-ITEM-03-039` revision 5 已 `ready / done / accepted`：revision 2 Contract与revision 5 governance reviews均=`ACCEPT 0/0/0`，fresh implementation review=`ACCEPT 0/0/0`。两份Rust test已删除过时whole-tree source scan，但完整保留CTR-050/051 Host-private fixture、hard-deny、route与resolver行为；既有production ModelCall harness的legacy `start`与独立`prepare → resume`都对OpenAI/Anthropic exact authority target做strict closed正向oracle。focused Rust `6/6`、focused TypeScript `61/61`、repository typecheck与full workspace Cargo通过，architecture/write-owner/API/docs/diff gates全绿；production/public/Host/Policy/ACL/API diff为0。前序`WO-ITEM-02-044`已由checkpoint `02cef203`独立提交，039只保留自己的scanner/test/Contract correction。

`WO-ITEM-03-036` 已 `ready / done`：R-F Model adapter 脱离 Host contract / Tauri model-network 迁出。`createTauriModelNetworkHostPort` 归 `model/adapters/tauri-model-network.ts`；Host production零`model/`specifier。Clock/Store类型走Kernel。03-035 usage store adapter承认Kernel fingerprint owner。item-03两次`66 files / 931 tests`，`ARCHITECTURE_VALID`，生产多节点SCC为0。R-F随后在`c6c677ed` accepted；02-015-B shared Host/SQLite baseline、10-011 implementation与04-033 terminal replay均已accepted。029 revision 19 implementation review=`REJECT 0/6/1`；revision 20/21/22 Contract review依次为`REJECT 0/2/0`、`REJECT 0/1/1`与`REJECT 0/1/0`。revision 23 Contract review=`ACCEPT 0/0/0`，但candidate fresh implementation review=`REJECT 0/2/0`；revision 24/25/26 Contract review依次为`REJECT 0/3/1`、`REJECT 0/1/1`与`REJECT 0/1/1`；revision 27 Contract review=`ACCEPT 0/0/0`后仍由全局topology发现Function↔Model SCC。current revision 28首次implementation review=`REJECT 0/1/0`（revoked Proxy raw TypeError），correction review=`ACCEPT 0/0/0`；focused schema+boundary=`93/93`、canonical topology=`5/5`、ITEM-03=`71 files / 1018 tests`，Cargo沿用candidate storage=`6/6`与Host=`48/48`，strict/architecture/write-owner/API/docs/diff全绿。Model production Function specifier=`0`、05-023 diff=`0`，当前`ready/done/accepted`；public/composition仍unavailable，01-026仍是唯一激活owner。

`WO-ITEM-03-038` revision 2 已 `ready / done / accepted`：06-018已`done/accepted`，actual-export preflight match，fresh Contract review=`ACCEPT 0/0/3`，implementation review=`ACCEPT 0/0/2`。operation-scoped ordinary resolve bundle-first：present用historical refs重证selection/requirements/purpose与original frozen Model/Provider capabilities，并只对current Credential重验exact ref/state/provider relation；absent始终current catalog/purpose→freeze，含并发freeze未可见场景，由freeze/idempotency owner裁决。只有historical replay absent/corrupt/uncertain无current fallback。

`WO-ITEM-03-037` revision 3 已 `ready / done / accepted`：03-038与04-034已accepted，actual-export preflight match，fresh Contract review=`ACCEPT 0/0/0`，implementation review=`ACCEPT 0/0/2`。Operation terminal proof只绑定legacy DTO可见kind/code/cause/reason/result/refs/digests与resolution binding，排除terminalFingerprint、retryEligible、final且不注入hidden flags；retryable nonterminal true/false只读inspect projection。generic failed abandon禁止settle，按distinct code走04-034 final `failAttemptPreparation`并写causeRef；cancel继续distinct bounded reasonCode。safeRetryFingerprint由Model计算，04只投影inputs并绑定new command，不重算prior proof。

06-018与04-034 revision 4 Contract review均=`ACCEPT 0/0/0`，随后分别在`06fd91d6`与`edc8844b`完成并accepted；04历史review为joint `REJECT 0/4/1`、revision 3 fresh `REJECT 0/1/0`。DAG不变，03-038与03-037又分别在`1594f77c`与`8c8d02c4`完成并accepted。

`WO-ITEM-03-032～035` 是 module consolidation freeze 下的 Model 收口 DAG：Credential Admin/Host detachment → Input/Call primitive 归位 → Network preparation Port/adapter 拆分 → Usage repository/预算 extension 归位，现已全部`done/accepted`。035把最后九个flat source归位为三个Usage core target、一个Atomic Store adapter与五个未装配Budget extension target，terminal adapter原位换向；commit use case只注入repository，四个ExactRef site归Kernel core owner。Focused`267/267`、ITEM-03 full`65 files / 928 tests`、strict/static、RC与clean-installed 21-specifier consumer、fresh A级终审全部通过，Blocker/P1/P2=`0/0/0`；外部production incoming保持0。Model旧flat生产目录已清空，closure gate通过。当时029与M2仍冻结；R-F 后继现已 accepted，029 的产品依赖已全关闭。

`WO-ITEM-03-001` production surface与两份raw Provider fixture correction均已完成，状态恢复为 `ready / done`。OpenAI独立empty-choices usage chunk、Anthropic named-SSE完整字段与独立oracle已通过focused 5/5、strict、scoped及Grok byte-exact复验；production protocol/registry bytes未因correction改变。

`WO-ITEM-03-001-A` owner-convergence correction已`ready / done / accepted`：exact四文件、focused 5/5、strict、source-owner与scoped diff均通过，final Sol复审Blocker/P1/P2=`0/0/0`。Runtime composition注入同一个ITEM-06 registry，Provider facade只做full descriptor、receipt/use-lease与closed error projection；旧Map/WeakMap/tombstone/receipt mint/直接resolve已删除，detach使用ITEM-06 current receipt guard并继承ABA/restart语义；不得恢复callable wrapper/cache/第二identity或兼容shim。

`WO-ITEM-03-001-B`已`ready / done / accepted`：`CompiledJsonSchemaV1`只在`kernel/contract-schema.ts`声明，Canonical Model与Anthropic只做NodeNext type-only direct import。Focused 33/33、strict、full architecture、diff与独立终验全绿，Blocker/P1/P2=`0/0/0`；无runtime/parser/wire/fingerprint/API漂移。

`WO-ITEM-03-002/003/004` 已实现并完成交叉验收：OpenAI focused 26/26、Anthropic focused 28/28、OpenAI-compatible focused 16/16，三者 exact-source strict TypeScript 与 scoped diff-check均通过。004严格复用002 accepted shared core，只实现exact三文件compatible thin wrapper且零修订，Grok cross-accept=`ACCEPT`；002/003均未复制Adeptify源码，迁移分类分别为greenfield与行为/测试partial migration + production greenfield。

`WO-ITEM-03-005` exact六文件实现已`done/accepted`：focused 24/24、strict、scoped与有效空白检查均通过，独立Sol复审确认create/replace/delete恢复、same-revision CAS、secret copy/zeroization、same-Store owner isolation及20-case literal oracle闭合。它仍只用one shared ledger/same codec/no-active adapter；未引入第二Store或Host secret旁路。

`WO-ITEM-03-005-A` exact两文件activation已`done/accepted`：真实Credential registration与freeze/read/resolve共用同一owner/Store/Clock/codec/policy，direct accepted kit得到10 scenario与`domainMatrixEligible=true`。原CRUD 24/24与activation 1/1联跑25/25，strict、whitespace、独立复审全绿；无fake Summary字段、scripted pass、第二Store/ledger/freeze owner或handle泄露。

`WO-ITEM-03-005-B`已`ready / done / accepted`：Port declaration移入`model/ports/credential-admin.ts`，Application从Credential Host Port参数派生secret type并拥有secret-bearing commands/copy/zeroize，Domain删除Host edge；nested Proxy/getter也fail closed。Focused 24/24、strict、architecture、diff与独立复审全绿，已释放共享`admin-registration.ts`并解锁007-A。

`WO-ITEM-03-006` exact两文件实现已`done/accepted`：focused 15/15、strict、scoped/effective whitespace和独立复审全绿。canonical RuntimeHostError重建、accessor/method capture、每场景单一Host invocation、expiry/idempotency drift均已闭合；真实 Tauri/Rust、Keychain、AEAD、16-command ACL 与 native ledger仍由ITEM-02唯一拥有。

`WO-ITEM-03-007` 现为 `ready / done / accepted`：它只实现Model typed CRUD/catalog；provider以Model revision内的validated `ProviderAdapterBindingV1`持久化，purpose以同一`model` registration/ledger内的bounded singleton catalog做weak binding。exact五文件已通过focused 22/22、strict TypeScript、scoped diff-check与final Sol `ACCEPT`（Blocker/P1/P2=`0/0/0`）；Definition/Patch/Filter/Summary canonical bytes、22+19 fixture executions、shared ledger/CAS/crash/restart/no-active composition、purpose cursor fail-closed及adversarial error mapping均已闭合。它不依赖testing-only `TypedAdminService`，也不实现freeze/use/dispatch；后者仍属于`incomplete / blocked`的WO-008。

`WO-ITEM-03-007-A`已`ready / done / accepted`：Model Admin Port唯一移入Ports，service/list page projection归还Application，Domain删除Host/Application/Ports edge；purpose singleton与错误投影保持closed。Focused 22/22、strict、full architecture、diff与独立终验全绿，Blocker/P1/P2=`0/0/0`。

`WO-ITEM-03-008` 已 `done / accepted`：exact/purpose resolution 投影 ITEM-06 frozen bundle 为唯一 durable truth；receipt 无 Policy proof、无第二 ledger；`prepareUse` 只发当次 lease。focused 3/3、38-row oracle、`ARCHITECTURE_VALID`；Domain 不依赖 Application。ITEM-12 proof 与 ITEM-04 fence 仍归 ACT-010/012。

`WO-ITEM-03-009-A` 是编号无碰撞的declaration foundation：exact two-file实现已`done/accepted`，`model-input.ts`与冻结声明逐字一致，最小compile-time test覆盖`TYPE-01～06`，strict、unique declaration/runtime-zero与scoped diff均exit 0。它冻结ITEM-03唯一拥有的`ModelMessageInputPartV1` / `ModelMessageInputV1` source-level named exports，不实现runtime validator、codec、durable intent或package public export；其accepted source已解除ITEM-05 WO-005的type source执行门。

`WO-ITEM-03-009-B` 是同一declaration owner上的最小correction，现已`ready / done / accepted`：exact two-file diff补充Contract已冻结的named `StructuredMode`三variant并保持runtime-zero，final Sol review=`ACCEPT`、Blocker/P1/P2=`0/0/0`且三条direct gate全绿。它不等待ModelCall、resolution、Provider或structured-output runtime；其accepted source已解除ITEM-05 WO-006的type source执行门，WO-005也已accepted。

`WO-ITEM-03-009-C`已按owner-safe DAG作为`ready / done / accepted`的docs-only delegation收口：产品allowlist为空，冻结`kernel/model-input.ts`为未来唯一物理owner，并把“创建kernel owner、删除旧owner、更新compile-time test、切换两个Function consumers”的exact五文件原子union唯一委托给ITEM-05 WO-006-C；不得先删旧source留下broken shared tree，也不得保留compat shim。

`WO-ITEM-03-009` 已 `done / accepted`：五文件 resolved input 消费 accepted `bindForUse`（`purpose` 恒 `"model-input"`）。focused 18/18，VAL-046/048 绿，review Blocker/P1=`0/0`。不实现 fence / purge / adapter multipart，不读 body/path，不改 kernel 三 type。

`WO-ITEM-03-009-D` 已 `ready / done / accepted`：Domain compile/parse `ModelMessageInputV1` durable JSON + codec fingerprint。focused 6/6，009 resolve 18/18。不调用 `bindForUse`，不改 kernel 三 type。009 / 010 / 007 / 008 / 04-011 整页保持原状态。

`WO-ITEM-03-010` leftover consume 已 `ready / done`：`projectFrozenModelToolsForCallV1`。fixture `FX-ITEM-03-054` / `CTR-ITEM-03-062`。

`WO-ITEM-03-010` leftover dispatch 已 `ready / done`：`createModelCallV1` prepare→markDispatched→execute。fixture `FX-ITEM-03-055` / `CTR-ITEM-03-063`。

`WO-ITEM-03-010` leftover settle 已 `ready / done`：dispatched 后一次 `resources.create` + `settleAttempt`。fixture `FX-ITEM-03-056` / `CTR-ITEM-03-064`。这不是 typed output。

`WO-ITEM-03-010` leftover adapter.finalize 已 `ready / done`：factory duck-type `adapter.finalize`；dispatched finalize=1 且 create 吃 finalize 输出；两帧 consume=2。fixture `FX-ITEM-03-057` / `CTR-ITEM-03-065` / `BEH-ITEM-03-036`。

`WO-ITEM-03-010` leftover usage.commit 已 `ready / done`：factory duck-type `usage.commit`；dispatched commit=1。fixture `FX-ITEM-03-059` / `CTR-ITEM-03-067` / `BEH-ITEM-03-037`。

`WO-ITEM-03-010` leftover-pin `{ref}` 已 `ready / done`：dispatched `usageReceiptRefs` 恰好一枚。fixture `FX-ITEM-03-060` / `CTR-ITEM-03-068` / `BEH-ITEM-03-038`。

`WO-ITEM-03-010` leftover-pin digest pairing 已 `ready / done`：dispatched `usageReceiptDigests` 与 refs 同长度 1。fixture `FX-ITEM-03-061` / `CTR-ITEM-03-069` / `BEH-ITEM-03-039`。

`WO-ITEM-03-010` leftover remaining unique 现为 `ready / done`：dispatched create 后 duck-type `structuredOutput.finalize` leftover-pin `{schemaVersion, resultRef}`。focused 44/44，structured-output 11/11，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-03-064` / `CTR-ITEM-03-072` / `BEH-ITEM-03-042`。不 iterate 正文。typed `T` / public / Clock 仍后继。禁止 `010-H` / `010-L` / `013-F`。不得占用 `FX-ITEM-03-022` / `FX-ITEM-03-007`。不得把 03-011 / 03-019 / 04-011 整页标 ready。

`WO-ITEM-03-010-A` 已 `done/accepted`：空 tools Domain `preflightModelCallOptionsV1`。focused 12/12。不把 010 整页标 ready。

`WO-ITEM-03-010-B` 已 `ready / done / accepted`：纯 Domain `classifyModelReasoningEffortV1`（`minimal|low|medium|high|xhigh`）。focused 10/10，010-A 回归 12/12，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-03-025`。不得把 010 整页或 07-009 / 10-002 / 08-004 标 ready。

`WO-ITEM-03-010-C` 已 `ready / done / accepted`：纯 Domain `classifyModelCallTimeoutsV1`（connect `100..120000`、idle `100..300000`、total `100..1800000`，且 connect/idle ≤ total）。focused 8/8，010-B 回归 10/10，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-03-026`。不得把 010 整页标 ready。

`WO-ITEM-03-010-D` 已 `ready / done / accepted`：existing-attempt ModelCall intent，新 Operation/Attempt 计数恒 0。focused 5/5，010-A 12/12。不调 transport。010 / 012 / 008 整页仍 blocked。

`WO-ITEM-03-010-E` 已 `ready / done / accepted`：existing-attempt 注入 adapter.prepare，Provider effect=0。focused 5/5，010-D 5/5。不调 Host / execute。010 / 012 / 008 整页仍 blocked。

`WO-ITEM-03-010-F` 已 `ready / done / accepted`：`BLOCK-03-010-07` prepare 消费半边。010-E 后再 012-H。一次 prepare 交出 `request + requestBodyDigest + profileRef`。`execute` 不可达。focused 8/8，010-E 5/5，012-H 6/6。不调 Host / 发网。010 / 012 / 008 整页仍 blocked。[`WO-ITEM-05-008-SPLICE`](../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SPLICE.md) 已 `done`。

`WO-ITEM-03-010-G` 已 `ready / done / accepted`：010 `runPreparedAttempt` prepare 收口半边。010-D 后再整把 010-F。focused 7/7，010-D 5/5，010-F 8/8，SPLICE 7/7。一次 prepare 交出 `intent + request + requestBodyDigest + profileRef`。`execute` 不可达。不调 Host / 发网。010 / 012 / 008 整页仍 blocked。[`WO-ITEM-05-008-FUSE`](../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-FUSE.md) 已 `done`。

`WO-ITEM-03-010-I` 已 `ready / done / accepted`：官方 010 Port 的 012-E 闭集投影半边。010-G 后再外层 012-H。focused 7/7，010-G 7/7，012-H 6/6，FUSE 8/8。一次 prepare 交出 `profile` 七键。`execute` 不可达。不调 Host / 发网。字母跳过 `010-H`。010 / 012 / 008 整页仍 blocked。[`WO-ITEM-05-008-WELD`](../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-WELD.md)、[`WO-ITEM-05-008-SEIZE`](../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-SEIZE.md)、[`WO-ITEM-05-008-BELAY`](../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-BELAY.md) 与 [`WO-ITEM-05-008-ATTEST`](../ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008-ATTEST.md) 已 `done`。

`WO-ITEM-03-010-J` 已 `ready / done / accepted`：execute-intent 编译半边。只编译 existing-attempt execute-intent 闭集，输入必须是 ATTEST 已冻的 digest + 七键。focused 5/5，010-I 7/7，010-D 5/5，012-A 5/5，ATTEST 12/12。无 `execute()`。不 persist `profileRef`。不调 Host / 发网。字母跳过 `010-H`。010 / 012 / 008 整页仍 blocked。

`WO-ITEM-03-010-K` 已 `ready / done / accepted`：execute-intent 绑定 timeout 三界与 existing-attempt 身份半边。010-C 后再 010-J。一次 compile 交出 execute-intent + 两 ref + 三 timeout。focused 6/6，010-J 5/5，010-C 8/8，010-D 5/5。无 `execute()`。不 persist。不调 Host / 发网。字母跳过 `010-H`。010 / 012 / 008 整页仍 blocked。`WO-ITEM-03-010` leftover：JS execute-intent 半边已停。2026-08-23 leftover 核对：03-012 planted send 与 05-008 Function Host-execute compose 已关，再冻「再调一次 execute」过薄。仍开 `05`（ITEM-14+06 Tool freeze）与 sink/ResultResource。不得新建 `010-H`。不得把 010 / 12-005 / 04-011 整页标 ready。

`WO-ITEM-03-011` leftover contracts.validate 已 `ready / done`：factory duck-type `contracts.validate`；finalize leftover-pin `resultRef` 后 validate=1。fixture `FX-ITEM-03-062` / `CTR-ITEM-03-070` / `BEH-ITEM-03-040`。

`WO-ITEM-03-011` leftover remaining unique 现为 `ready / done`：finalize 先 duck-type `resources.readBounded` 再 leftover validate。focused 11/11，dispatch 38/38，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-03-063` / `CTR-ITEM-03-071` / `BEH-ITEM-03-041`。不 iterate 正文。iterate / semantic / public 仍后继。禁止 `011-A`。不得占用 `FX-ITEM-03-007` / `FX-ITEM-03-022`。不得把 05-009 / 03-019 / 04-011 整页标 ready。整页仍不得标为完整 typed `T`。2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 之后；不冻）：wrapping leftover-pin finalize 当 iterate / semantic / public / typed `T` **过薄**。KEEP_BLOCKED。禁止 `011-A`。2026-08-24 leftover remaining unique：**KEEP_BLOCKED** iterate Resource 正文 / OutputContractValidationPort invoke / semantic at-most-once / public typed `T`。页首 leftover 仍 `ready/done`；整页仍 `incomplete/blocked`。禁止 `011-A`。

`WO-ITEM-03-011` 已完成structured-output逐任务审计并写出ModelCall output plan/receipt、native-required与validated-json encoding、syntax→schema→semantic顺序、Contract/attachment/resource guards、invalid-body retention、crash/restart矩阵、FX-007与focused命令，但仍为 `incomplete / blocked`：OutputContractValidationPort invoke、ITEM-04 validation-read、semantic at-most-once 与 public typed `T` 仍开。不得在ITEM-03创建第二schema engine/validator registry、直接读Resource repository或把未验证值cast为typed result。

`WO-ITEM-03-012-A` 已 `ready / done / accepted`：Domain 编译 prepare 阶段 intent，`providerEffect=0`。focused 5/5，010-E 5/5。不调 Host / execute。012 / 010 / 008 整页仍 blocked。

`WO-ITEM-03-012-B` 已 `ready / done / accepted`：注入 012-A compile 的 prepare Port，`providerEffect=0`。focused 5/5，012-A 5/5。不调 Host / execute。012 / 010 / 008 整页仍 blocked。

`WO-ITEM-03-012-C` 已 `ready / done / accepted`：Domain compile + Application Port 一次收 P0 `routeKey`。focused 6/6，012-B 5/5。compatible 为 P0 unavailable。`providerEffect=0`。不发明 origin / digest。不调 Host / execute。012 / 010 / 008 整页仍 blocked。

`WO-ITEM-03-012-D` 已 `ready / done / accepted`：Domain compile + Application Port 一次收已冻 `method=POST` 与 P0 `authScheme`。focused 6/6，012-C 6/6。openai→bearer，anthropic→x-api-key。不发明 origin / digest。不调 Host / execute。012 / 010 / 008 整页仍 blocked。

`WO-ITEM-03-012-E` 已 `ready / done / accepted`：Domain compile + Application Port 一次收已冻唯一 public header `content-type: application/json`。focused 6/6，012-D 6/6。不发明 origin / digest。不调 Host / execute。012 / 010 / 008 整页仍 blocked。

`WO-ITEM-03-012-F` 已 `ready / done / accepted`：`BLOCK-03-012-05` Contract 半边。Host-owned P0 origin/path 表已冻；JS 只交不透明 `profileRef`。focused 6/6，012-E 6/6。compatible 保持 P0 unavailable。Domain 不含 `https://`。不调 Host / execute。012 / 010 / 008 整页仍 blocked。

`WO-ITEM-03-012-H` 已 `ready / done / accepted`：`BLOCK-03-012-01` Contract prepare 半边。两阶段 Port 替换一阶段 `dispatch()`；`prepare` 注入 012-F，`execute` 不可达。focused 6/6，012-F 6/6。不调 Host / 发网。012 / 010 / 008 整页仍 blocked。

`WO-ITEM-03-012-I` 已 `ready / done / accepted`：`BLOCK-03-012-01` JS inspect 投影半边。`createModelNetworkHostInspect` 增加 `inspect`，只投影脚本化 native 事实；execute 仍不可达。focused 6/6，012-H 回归 6/6，`ARCHITECTURE_VALID`。fixture `FX-ITEM-03-028`。不得占用 `012-G`。012 整页仍 blocked。

`WO-ITEM-03-012-J` 已 `ready / done / accepted`：`BLOCK-03-012-01` JS cancel 投影半边。`createModelNetworkHostCancel` 增加 `cancel`，只投影脚本化 native 事实；execute 仍不可达。focused 6/6，012-I 回归 6/6，012-H 回归 6/6，`ARCHITECTURE_VALID`。fixture `FX-ITEM-03-029`。不得占用 `012-G`。不得再拆 008 航海词孪生。012 整页仍 blocked。

`WO-ITEM-03-012-K` 已 `ready / done / accepted`：`BLOCK-03-012-06` `networkRequestDigest` 公式半边。Domain 只按 §4.3 已写死 tag 复算 digest；不消费 token，不发网。focused 6/6，010-C 回归 8/8，012-J 回归 6/6，`ARCHITECTURE_VALID`。fixture `FX-ITEM-03-030`。不得占用 `012-G`。012 整页仍 blocked。

`WO-ITEM-03-012-L` 已 `ready / done / accepted`：`BLOCK-03-012-06` `guardDigest` 公式半边。Domain 只按 §4.3 已写死 tag 复算 digest；`targetFingerprint` 原样绑定，不消费 token，不发网。focused 6/6，012-K 回归 6/6，`ARCHITECTURE_VALID`。fixture `FX-ITEM-03-031`。不得占用 `012-G`。012 整页仍 blocked。

`WO-ITEM-03-012-M` 已 `ready / done / accepted`：`BLOCK-03-012-07` `dispatchFingerprint` 公式半边。Domain 只按 §4.3 已写死 tag 复算 digest；`dispatchFenceRef` 只校验形，不查 fence 表。focused 6/6，012-L 回归 6/6，`ARCHITECTURE_VALID`。fixture `FX-ITEM-03-032`。不得占用 `012-G`。012 整页仍 blocked。

`WO-ITEM-03-012-N` 已 `ready / done / accepted`：`BLOCK-03-012-06` `preparationReceiptDigest` 公式半边。Domain 只按 §4.3 已写死 tag 对 preparation 闭集做一次 FRAME。focused 6/6，012-M 回归 6/6，`ARCHITECTURE_VALID`。fixture `FX-ITEM-03-033`。不得占用 `012-G`。012 整页仍 blocked。

`WO-ITEM-03-012-O` 已 `ready / done / accepted`：`BLOCK-03-012-06` prepare 三 digest 一次收口。Domain 按 012-K → 012-L → 012-N 交出三 digest。不消费 token，不发网。focused 6/6，012-N 回归 6/6，`ARCHITECTURE_VALID`。fixture `FX-ITEM-03-034`。不得占用 `012-G`。012 整页仍 blocked。

`WO-ITEM-03-012-P` 已 `ready / done / accepted`：`BLOCK-03-012-03` Host-private prepare 表 + private assert 半边（方案 A）。不登记 JS command。34/11 不变。`execute` 不可达。零 HTTP。不领取 02-018 §4.3 十六文件。focused Rust 9/9，`COMMAND_NAMES.len()==34`，`CAPABILITY_COMMANDS.len()==11`，`ARCHITECTURE_VALID`。fixture `FX-ITEM-03-035`。不得占用 `012-G`。012 整页仍 blocked。后继 [`WO-ITEM-03-012-Q`](./work-orders/WO-ITEM-03-012-Q.md) 交付 Host-private revoke prepared 行。

`WO-ITEM-03-012-Q` 已 `ready / done / accepted`：`BLOCK-03-012-01` Host-private cancel-prepared（revoke prepared 行）半边。不重做 inspect。不登记 JS command。34/11 不变。`execute` 不可达。零 HTTP。不领取 02-018 §4.3 十六文件。fixture `FX-ITEM-03-036`。不得占用 `012-G`。after-dispatch Host cancel / 真实三态 / ledger 仍开。012 整页仍 blocked。后继 [`WO-ITEM-03-012-S`](./work-orders/WO-ITEM-03-012-S.md) 领取 02-018 §4.3。

`WO-ITEM-03-012-S` 已 `ready / done / accepted`：`BLOCK-03-012-03` JS command 产品接线半边已关闭。`createTauriModelNetworkHostPort` + 四 command + `HostState.model_network`。prepare/inspect/cancel 到达 012-P/Q 表；`execute` 当时任意输入 `MODEL_INPUT_INVALID`。012-S 当时拓扑 **42/13**。**13-004 后当前 accepted 为 44/14**。fixture `FX-ITEM-03-037`。不得占用 `012-G` / `012-R` / `FX-ITEM-03-022`。不得第五 command。012 整页仍 blocked。

`WO-ITEM-03-012-T` 已 `ready / done`：`BLOCK-03-012-04` crate + fail-closed client / 0 request byte 半边已关闭。Cargo 由 [`WO-ITEM-02-022`](../ITEM-02-runtime-host-storage/work-orders/WO-ITEM-02-022.md) 委托并写入。execute 当时六键 decode 后 `MODEL_NETWORK_SEND_CLOSED`；012-U 后六键 invoke=0。mint/行不变；零 request byte。fixture `FX-ITEM-03-038`。consume+ambiguous 已由 012-V 关。live DNS/TLS/HTTP write 仍开。当前 accepted 为 **44/14**。012 整页仍 blocked。

`WO-ITEM-03-012-U` 已 `ready / done`：`BLOCK-03-012-08` 的 execute → durable `claimed` 半边已关闭。012-U 当时七键 + prepared → `claim_dispatch` 后仍 `MODEL_NETWORK_SEND_CLOSED`；012-V 后七键 invoke=0。本切片未改拓扑；当前 accepted 为 **44/14**。fixture `FX-ITEM-03-039`。不得 live send。不得把 012 整页标 ready。

`WO-ITEM-03-012-V` 已 `ready / done`：`BLOCK-03-012-08` 的 execute → consume+ambiguous 半边已关闭。八键 + matching token → claim + promote 后仍 `SEND_CLOSED`；inspect=`dispatching_ambiguous`；token `consumed=1`。当前 accepted 为 **44/14**。fixture `FX-ITEM-03-040`。不得 live send。不得写 streaming。不得把 012 整页标 ready。

`WO-ITEM-03-012-W` 已 `ready / done`：`BLOCK-03-012-02` 的 IP 分类闭集半边已关闭。Host-private `classify_network_address` 只吃 octet 数组。不查 DNS、不 connect。当前 accepted 为 **44/14**。fixture `FX-ITEM-03-041`。不得 live send。不得把 012 整页标 ready。

`WO-ITEM-03-012-X` 已 `ready / done`：`BLOCK-03-012-05` 的 Host 查表半边已关闭。Host-private `lookup_route_profile` 两行 P0；compatible 拒绝。不查 DNS、不发网。当前 accepted 为 **44/14**。fixture `FX-ITEM-03-042`。不得 live send。不得把 012 整页标 ready。

`WO-ITEM-03-012-Y` 已 `ready / done`：`BLOCK-03-012-02` 的 in-memory planted resolver 半边已关闭。`origin_host` + `PlantedResolver`；empty / Denied / mixed fail-closed。不查 live DNS、不接线 execute。当前 accepted 为 **44/14**。fixture `FX-ITEM-03-043`。不得 live send。不得把 012 整页标 ready。

2026-08-19 主 Session 选定 012.md §4.4/§6.2 **方案 1**：durable `claimed` 在 consume 之前。012-U / 012-V 已接线。012-W～Y 已关。13-004 file-write 已 `ready/done`；当前 accepted 拓扑 **44/14**。10-002 `done/accepted`。12-005 leftover 否决 `005-E`：per-touch 归本页 `execute`，不是 12 字母。`WO-ITEM-02-030` 已关 `BLOCK-03-012-09` 的 ITEM-02 Channel 登记半边。

`WO-ITEM-03-012` live send 已 `ready / done`：same-command execute 十九键；八键 invoke=0。`assert_active` 在 DNS 前。planted Public → `dispatched` + fake write header names；empty/loopback/missing touch → `known_not_dispatched`、0 write。Channel `frames` 挂在 `model_network_execute_v1`。fixture `FX-ITEM-03-053`。`osAdapter="none"`。012-H 脚本化 execute 仍不可达。拓扑 live send 当时 **44/14**；当前 accepted **49/16**。

`WO-ITEM-03-012` leftover remaining unique 现为 `ready / done`：JS factory 把 Channel 译成 `AsyncIterable`；dispatched yield=3；known_not_dispatched 无 frames；gap 停 iterate。focused 20/20，FX-053/037/008 回归，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-03-058` / `CTR-ITEM-03-066`。禁止 `012-Z`。05-008 copyOpen leftover-pin 忽略 extra `frames`。不得把 12-005 / 03-010 / 03-019 整页标 ready。

`WO-ITEM-03-013` 已完成P0 immutable usage/cost基础切片，但整页仍为 `incomplete / blocked`。历史013-B/E schema 1已由[`WO-ITEM-03-031`](./work-orders/WO-ITEM-03-031.md)原子替换为schema/codec 2：030 finished artifact + exact Session/Operation/Attempt + bundle-backed Resolution + frozen Model pricing +同一Host Clock，经唯一Usage Store CAS后供ITEM-04 terminal核对；旧durable `model-resolution-receipt`、V1 shim与双读均为0。031只关闭029的Usage source predecessor，013整页的public/query/Budget/Tokenizer后继仍保持blocked。禁止`013-F`、current Model价格lookup、Map/cache、第二ledger/Clock/pricing owner、terminal后回写Attempt或让orphan receipt进入Budget/query。

`WO-ITEM-03-013-A` 已 `done/accepted`：Domain `prepareUsageCostV1`；unknown 不填 0。focused 12/12。不把 013 整页标 ready。

`WO-ITEM-03-013-B` 已 `ready / done / accepted`：Domain `prepareUsageReceiptV1`（identity + `receiptDigest` FRAME）。必须调用 013-A。I/O=0。focused 13/13，013-A 回归 12/12，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-03-044` / `CTR-ITEM-03-052`。独立复核 ACCEPT，Blocker/P1=`0/0`。不写 repository / stored-record / terminal CAS。不得占用 `FX-ITEM-03-008`。013 / 010 / 012 整页仍 blocked。

`WO-ITEM-03-013-C` 已 `ready / done / accepted`：Domain `encodeUsageCostStoredRecordV1` / `decodeUsageCostStoredRecordV1`。estimated `amountMicros` bigint ↔ canonical unsigned decimal；unknown 恒 `null`；畸形 stored = `STORAGE_CORRUPT`。I/O=0。focused 18/18，013-A 12/12，013-B 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-03-045` / `CTR-ITEM-03-053`。独立复核 ACCEPT，Blocker/P1=`0/0`。不写 AtomicStore / `appendOnce` / terminal / Clock。不得把 013 / 010 / 012 整页标 ready。

`WO-ITEM-03-013-D` 已 `ready / done / accepted`：Application `bindUsageReceiptStoreV1` persist/get。caller 给已冻 013-B `UsageReceiptV1`；persist 先 013-C encode cost 再 AtomicStore CAS `expectedRevision=0`；get decode 后再交 `UsageReceiptV1`。same digest replay 原值；same Attempt 不同 digest = `IDEMPOTENCY_CONFLICT`。测试注入 `createAtomicStoreKernel`。focused 10/10，013-C/B/A 回归 43/43，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-03-046` / `CTR-ITEM-03-054`。独立复核 ACCEPT，Blocker/P1=`0/0`。不写 Host。无 list / update / delete。不接线 terminal / Clock / 008 pricing。不得占用 `FX-ITEM-03-008` / `044` / `045`。不得把 013 / 010 / 012 整页标 ready。

`WO-ITEM-03-013-E` 已 `ready / done / accepted`：Application `bindUsageReceiptCommitV1`。source（013-B 已冻键）→ `prepareUsageReceiptV1` → 013-D persist；成功可用 013-D get 读回。测试注入 `createAtomicStoreKernel`。focused 10/10，013-D/C/B/A 回归 53/53，合计 63/63，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-03-047` / `CTR-ITEM-03-055`。独立复核 ACCEPT-WITH-P2，Blocker/P1=`0/0`。不 settle。不读 Clock Port / current Model / Tokenizer。不得占用 `FX-ITEM-03-008` / `044` / `045` / `046`。不得把 013 / 010 / 012 整页标 ready。

`WO-ITEM-03-013-G` 已 `ready / done / accepted`：Domain `selectBudgetVisibleUsageReceiptsV1`（orphan 对 Budget 不可见半边）。候选 ∩ terminal refs，保持候选序。空 terminal → `[]`。不查 Store。不写 ledger。字母跳过已否决的 `013-F`。focused 13/13，commit 10/10，identity 13/13，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-03-048` / `CTR-ITEM-03-056`。独立复核 ACCEPT，Blocker/P1=`0/0`。013 / 017 / 010 / 012 整页仍 blocked。

`WO-ITEM-03-013-I` 已 `ready / done / accepted`：reported / estimated / unknown 的 `observationDigest` 必须等于同一 observation 的 canonical tag + 六个 FRAME；mismatch 在 cost/receipt/Store 前稳定拒绝 `MODEL_INPUT_INVALID`，Store `get/commit/list/settle=0`。pricing digest、half-up 与 unknown policy 不变。focused 5 files / 70 tests、strict TypeScript、architecture、diff check 全绿；fresh Sol review 的槽位文案 P1 已修正并复核关闭，最终 Blocker/P1=`0/0`。013 整页仍保持原状态。

`WO-ITEM-03-023` 已 `ready / done / accepted`：ITEM-06 继续唯一拥有 Admin conformance seven-claim tuple、deep-freeze 与 testing surface，并委托中立 kernel runtime seam；ITEM-03 production consumer 不再 value-import testing。AST/module-resolution gate覆盖 static import、transitive export、`import = require`、dynamic `import()` 与 `require()` 五类 runtime edge。focused 54/54 + 23/23、strict TypeScript、architecture与fresh review通过，Blocker/P1/P2=`0/0/0`。

`WO-ITEM-03-024` 已 `ready / done / accepted`：Model input的177行compile-time assertions逐字迁到`.typecheck.ts`，由direct strict tsc与Vitest typecheck pool共同执行；治理scanner拒绝空runtime test及bare `.each` builder。governance 3/3、runtime 24/24、full discovery、docs、architecture与fresh review通过，Blocker/P1/P2=`0/0/0`。

`WO-ITEM-03-025` 已 `ready / done / accepted`。它是R-D首个Model切片：Model/Provider pure domain、Model Catalog application与Model-owned Port已进入真实`model/core`，Model Admin registration已归adapter；四条旧flat source、旧Model registration、core反向依赖与外国production core子层deep import均为0，唯一Admin Store/ledger/write owner与`facadeBound:false`truth保持不变。Focused `10 files / 136 tests`、ITEM-03 full `61 files / 674 tests`、strict、architecture、API、docs/diff、RC build、clean-installed consumer与fresh correction review通过，Blocker/P1/P2=`0/0/0`。本刀只达到`internal_implemented`，不代表整个25875 LOC Model或package/Runtime能力已完成。

`WO-ITEM-03-026` 已 `ready / done / accepted`。Canonical Provider protocol与ProviderAdapter/Registry Ports已进入真实Model core，ITEM-06 attachment registry implementation归adapter；三条旧flat source、Provider target same-module direct import、foreign production core deep import、重复registry interface/factory/importer/runtime export/state均为0。Focused `11 files / 132 tests`、ITEM-03 full `61 files / 681 tests`、strict、architecture、API、docs/diff、RC clean consumer与fresh correction review通过，Blocker/P1/P2=`0/0/0`。本刀只达到`internal_implemented`；Resolution、ModelCall、Network/Usage/public composition仍由后继切片负责。

`WO-ITEM-03-027`已`ready / done / accepted`。Model Resolution domain/application与Model-owned freeze/Credential Ports已进入真实Model core，Admin freeze与Credential inspect归两个adapter trust boundary；唯一stored-record codec、Admin/Runtime decoder与snapshot projector由Catalog/Resolution共用，三条legacy flat source与旧consumer path均清零。历史test-only codec误分类只纠正目标row的`expectedCode/frozenResourceCount`两字段。Focused `216/216`、ITEM-03 full `812/812`、strict、architecture、API、docs/diff、RC clean consumer与fresh correction review通过，Blocker/P1/P2=`0/0/0`。本刀只达到Resolution `internal_implemented`；下一刀继续收敛ModelCall纵向链。

`WO-ITEM-03-028`已`ready / done / accepted`。ModelCall Application与Tauri-facing ModelNetwork Host Port已进入Model core，六个调用角色已冻结为Model-owned semantic Port；ResultResource/Usage call-side DTO以compiler positive/negative证明必须经显式adapter，旧两条flat source、旧specifier、core反向边与foreign deep import均为0。Focused `107/107`、ITEM-03 full `816/816`、strict、architecture、API、docs/diff、RC build、clean-installed 21-specifier consumer与fresh A级review通过，Blocker/P1/P2=`0/0/0`。本刀保持`internal_implemented`与Runtime facade未装配事实；唯一直接后继须先关闭ResultResource create、Usage commit、Host network attachment、production ResultResource Store及Resolution/provider prepare链接，不得用testing Memory冒充production composition。

`WO-ITEM-03-029` current revision 28为`ready / done / accepted`。首次implementation review=`REJECT 0/1/0`（revoked Proxy raw TypeError），correction review=`ACCEPT 0/0/0`。direct predecessor `WO-ITEM-05-023`已`done/accepted`并形成checkpoint `cf1c73f1`。revision 28只修改`m2-model-call-schema-resolution.ts`及必要的schema focused test、Model core boundary test与fixture：Structured Output factory exact key改为`outputContractSchemas`，Model本地closed捕获unknown一方法object的`resolve`与original receiver；01-026后继trusted composition构造actual Function resolver并object injection，029不改composition。Model production source对Function module的static value/type、export-from、`importType`、dynamic import、`require`所有specifier为0，不允许`import type`例外；全production多节点SCC为0且scanner无exemption，05-023 diff为0。revision 27其余27-file candidate、public/API、状态机与行为逐字保持；public/composition仍unavailable，01-026唯一激活owner。

`WO-ITEM-03-030`已`ready / done / accepted`：唯一canonical result/finished-artifact validator、跨batch immutable decoder state、typed text/tool/reasoning/usage、三terminal union及production ResultResource writer均已实现。OpenAI/Anthropic经真实ResultResource Application组合、begin/publish response-loss、replay/drift、forged graph/Proxy/accessor/cycle、完整上限与增量CPU边界共focused `225/225`；strict、architecture、API baseline、docs/diff通过，fresh A级review最终`0/0/0`。它只关闭029的canonical Provider artifact前置，不实现Usage terminal source、call-model composition、public或Runtime。

`WO-ITEM-03-031`已`ready / done / accepted`：schema/codec 2 Usage Domain/Repository/Application与唯一Provider terminal source已实现；finished artifact、bundle-backed Resolution、frozen Model pricing、exact current refs、同Host Clock、Atomic Store与Operation `applied→replayed→new-key no_change`组合闭合。Store envelope重新绑定owner/ref/codec/value digest，foreign inspect/commit result closed decode且accessor/Proxy/cycle不执行或泄漏；FX-070全部结构行实际驱动。Focused `8 files / 119 tests`、strict、architecture、API baseline、docs/diff通过，fresh A级review及correction review最终`0/0/0`。它只关闭029 Usage predecessor，不做029 composition/public激活。

`WO-ITEM-03-032`已`ready / done / accepted`：Credential Domain/Application/semantic Admin与Host Ports已进入Model module-local core；generic Admin composition归production adapter，conformance归testing，旧五路径删除且无shim。Admin raw snapshot/mutation/delete/error在adapter按owner、operation、调用输入、canonical command/digest/receipt关系closed decode，core local/domain error使用模块私有provenance拒绝同形伪造；SecretIngress继续消费Kernel唯一owner，secret copy/zeroize、CAS、tombstone/restart、public/API与持久化语义不变。Focused `7 files / 221 tests`、exact十源strict TypeScript、write-owner、architecture、API、docs/diff、RC build与clean-installed 21-specifier consumer通过，fresh A级最终review Blocker/P1/P2=`0/0/0`。下一刀`WO-ITEM-03-033`的自包含设计与验收章节已补齐，fresh scoped A级设计review为`0/0/0`并已同步为`ready/ready`；029在当时的revision 10仍冻结，之后foreign product producer均accepted，current revision 28状态以本页当前段和WO页首为准。

`WO-ITEM-03-014` 已完成P0 Model availability逐任务审计并写出configuration-readiness边界、closed五态/reason/digest、单raw-page bounded parallel、Clock/cursor/error优先级、restart/race矩阵、exact 42-case FX-010与focused命令，但仍为 `incomplete / blocked`：WO008没有无session/无bundle的readiness source，CTR-ITEM-06-006没有零lease/callback的read-only attachment inspect，CTR-007的open reason/P1 diagnostic/states cursor binding与Plan四文件/Clock/focused gate尚未收敛。不得用resolution/attachment lease探活、创建availability cache/第二cursor/registry、执行network diagnostic或把unknown/last-known-good当ready。2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 之后；不冻）：wrapping leftover-pin finalize 当 014 availability probe **过薄**。shipped `createModelCallV1` 无 availability/readiness/probe seam（callCount 不可独立观察为 0）。KEEP_BLOCKED。不得占用 `FX-ITEM-03-010` / `FX-ITEM-03-022` / `FX-ITEM-03-007`。不得把 014 整页标 ready。2026-08-24 leftover remaining unique（014-A accepted）：**KEEP_BLOCKED** 008 只读 `ModelReadinessProbeSourceV1` + 006 zero-mutation inspect + Host Clock。catalog+inspect+classify 会发明第二 readiness source。整页仍 `incomplete/blocked`。

`WO-ITEM-03-014-A` 已 `done/accepted`：五态 Domain `classifyModelAvailabilityV1`。focused 19/19。不把 014 整页标 ready。

`WO-ITEM-03-015` 已完成P1 explicit Model diagnostic逐任务审计并写出fixed one-token/reasoning-disabled profile、normal Operation typed projection、closed receipt/error/preimage、Policy/Host/usage控制链、cancel/timeout/crash矩阵、exact 48-case FX-011与TS/Rust focused命令，但仍为 `incomplete / blocked`：ITEM-04没有`model_diagnostic`与safe projection/recovery source，WO010/012/014未accepted，current Provider版本没有可证明的reasoning-disable capability，Plan的独立diagnostic repository会形成第二lifecycle且Cargo target尚不存在，真实请求的usage/budget也未绑定。不得用省略reasoning字段、独立testing/terminal store、floating Promise、direct network或history→availability feedback补实现。

`WO-ITEM-03-016` 已完成P1 explicit Model fallback逐任务审计并写出canonical failed Operation/Attempt evidence、single-page候选、selected-only confirmation、closed schema/preimage/error、Policy/compatibility重验、crash/race矩阵、exact 52-case FX-012与direct Node/Vitest/ES2024 gates，但仍为 `incomplete / blocked`：`WO-ITEM-04-014-A`没有typed failure/retry projection，CTR-ITEM-04-008只接受自由override fingerprint，WO008/010/011/014与ITEM-12 authorization尚未形成accepted source，current caller-supplied failure/capabilities/resolution、single-use cursor和无owner的`idempotencyReplay`也无法证明。不得保存advice/confirmation、为每个candidate创建resolution、自动翻页/retry/failover、接受caller proof，或让confirmation直接创建Operation/Attempt/Provider请求。

`WO-ITEM-03-017` 已完成P0 Runtime/Session UsageBudget逐任务审计并写出trusted ModelCall maximum、multi-budget durable reservation、terminal settle/release/reconcile、closed schema/preimage/error、owner交集、crash/race矩阵、exact 76-case FX-013与direct Node/Vitest/ES2024 gates，但仍为 `incomplete / blocked`：WO013 immutable usage/terminal binding未accepted，current caller-supplied receipt/proposed maximum可漏报低报，ITEM06 matrix没有`usage-budget` registration，Plan缺唯一ledger Port/production transaction，ACT010/ITEM04没有budget guard，ITEM11 tokenizer、frozen pricing与ITEM08 Run-budget对齐也未形成source fixed point。Domain `maxCostMicros` stored decimal 半边见 [`017-A`](./work-orders/WO-ITEM-03-017-A.md)，四槽 limits Domain 半边见 [`017-B`](./work-orders/WO-ITEM-03-017-B.md)，不解本页。不得把unknown算0、用read-only evaluate授权dispatch、direct AtomicStore/Map逐row伪造原子账本、释放未知dispatch reservation、暂停/停止Run或创建第二Usage/Agent-budget owner。2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 之后；不冻）：wrapping leftover-pin finalize 当 017 ledger reserve **过薄**。shipped `createModelCallV1` 无 budget/reserve seam（callCount 不可独立观察为 0）。KEEP_BLOCKED。不得占用 `FX-ITEM-03-013` / `FX-ITEM-03-022` / `FX-ITEM-03-007`。不得把 017 整页标 ready。

`WO-ITEM-03-017-A` 已 `ready / done / accepted`：Domain `encodeUsageBudgetLimitStoredRecordV1` / `decodeUsageBudgetLimitStoredRecordV1`。live bigint `maxCostMicros` ↔ canonical unsigned decimal；unknown 恒 `null` 永不 0；畸形 stored = `STORAGE_CORRUPT`。I/O=0。focused 20/20，013-C 回归 18/18，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-03-049` / `CTR-ITEM-03-057`。独立复核 ACCEPT，Blocker/P1=`0/0`。字面复制 013-C grammar，不改 `usage.ts`。不是 `013-F`。不写 ledger / reserve / settle。不得把 017 / 013 / 010 / 012 整页标 ready。

`WO-ITEM-03-017-B` 已 `ready / done / accepted`：Domain `validateUsageBudgetLimitsV1` / `encodeUsageBudgetLimitsStoredV1` / `decodeUsageBudgetLimitsStoredV1`。四槽闭集至少一键；token `1..9007199254740991`；配置 cost `1n..MAX` 不得 0/null；total 不得小于已给 input/output；input+output overflow 拒绝；`limitsStored` cost 必须调用 017-A。I/O=0。focused 24/24，017-A 回归 20/20，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-03-050` / `CTR-ITEM-03-058`。独立复核 ACCEPT，Blocker/P1=`0/0`。不是 `013-F`。不写 ledger / reserve / settle。不得把 017 / 013 / 010 / 012 整页标 ready。

`WO-ITEM-03-017-C` 已 `ready / done / accepted`：Domain `encodeUsageBudgetConfigStoredV1` / `decodeUsageBudgetConfigStoredV1`。配置 identity + 017-B limitsStored + 注入 digest 形。不计算 SHA。不写 accounting / ledger。focused 14/14，017-B 回归 24/24，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-03-051` / `CTR-ITEM-03-059`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 017 整页标 ready。

`WO-ITEM-03-017-D` 已 `ready / done / accepted`：Domain `encodeUsageBudgetAccountingStoredV1` / `decodeUsageBudgetAccountingStoredV1`。会计九键 + 017-A cost + 注入 digest。known-zero 合法。不计算 SHA。不写 ledger。focused 14/14，017-A 回归 20/20，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-03-052` / `CTR-ITEM-03-060`。独立复核 ACCEPT，Blocker/P1=`0/0`。不得把 017 整页标 ready。

`WO-ITEM-03-018` 已完成P1 ordered multi-Provider automatic failover逐任务审计并写出default-disabled immutable policy、unique-provider exact targets、closed failure evidence、same-Operation/new-Attempt推进、fresh resolution/guard、attempt/total liability、atomic CAS、crash/restart矩阵、exact 80-case FX-009与direct Node/Vitest/ES2024 gates，但仍为 `incomplete / blocked`：ITEM04没有原子终结失败Attempt并创建下一Attempt的命令/identity/projection，ACT010将unsafe Provider failures压成粗码且没有P1 integration seam，ACT013/017 usage-budget truth未accepted，current enabled/identity/duration/Retry-After/三文件scope也未收敛。不得在policy service dispatch或写Operation、信任`retryEligible` boolean、复用旧resolution/guard/budget、在partial/unknown后切换、skip stale target、用timer/Map补恢复或修改P0/public facade。

`WO-ITEM-03-019` leftover remaining unique 现为 `ready / done`：type-only `CredentialP0ApiV1`（create/replace/inspect/delete）来自已验收 `CredentialAdminService`，`authorizeUse` exact-absent。focused 7/7，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-03-065` / `CTR-ITEM-03-073`。不 wrapping `projectModule`。不加 `runtime.models`。ModelRuntimeApi / availability / budget **仍 KEEP_BLOCKED**。禁止 `019-A`。不得占用 `FX-ITEM-03-022`。019 整页仍 `incomplete / blocked`。

`WO-ITEM-03-019` leftover remaining unique 现为 `ready / done`：type-only `ModelRuntimeP0PartialV1` 三键 `credentials` / `models` / `modelCalls`，availability/budget exact-absent。fixture `FX-ITEM-03-069` / `CTR-ITEM-03-077`。不加 `runtime.models`。禁止 `019-A`。019 整页仍 `incomplete / blocked`。

`WO-ITEM-03-019` leftover remaining unique 现为 `ready / done`：type-only `ModelResolutionP0ApiV1`（`resolve` only，`prepareUse` exact-absent）。fixture `FX-ITEM-03-068` / `CTR-ITEM-03-076`。不得改 `public/resolution.ts`。禁止 `019-A`。019 整页仍 `incomplete / blocked`。

`WO-ITEM-03-019` leftover remaining unique 现为 `ready / done`：type-only `ModelCatalogP0ApiV1`（catalog+purpose 八方法，`resolve` exact-absent）与 `ModelCallP0ApiV1`（`start(unknown)`，无 generic `T` / `OperationHandle`）。focused 14/14，isolated tsc 0，`ARCHITECTURE_VALID`。fixture `FX-ITEM-03-066` / `FX-ITEM-03-067` / `CTR-ITEM-03-074` / `CTR-ITEM-03-075`。不 wrapping leftover-pin finalize。不加 `runtime.models`。禁止 `019-A`。不得占用 `FX-ITEM-03-022`。019 整页仍 `incomplete / blocked`。

`WO-ITEM-03-019` 已完成P0 Model public facade/TestKit/consumer逐任务审计并写出five-service facade、exact P0/P1 split、named export/source-owner矩阵、capability-honest TestKit、four baseline preimages、crash/concurrency边界、exact 76-case FX-022与direct Node/Vitest/ES2024 gates，但仍为 `incomplete / blocked`：ITEM02 Runtime/attachment没有Model facade publish/read机制，current P0 call/error混入P1，Model provider binding无public producer，WO013/014/017 public types未accepted，Plan四文件缺contract test，TestKit缺ITEM04/Host/Policy composition，ITEM01 model/testing entrypoint仍unavailable且example无public-package compile gate。不得用export-star/alias/ambient type、global registry、unsafe evaluate、empty entrypoint、relative/deep import、Mock安全声明或修改package/API Report补实现。2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 之后；不冻）：wrapping leftover-pin finalize 当 `@prologue/sdk/model` **过薄**。Runtime publication / P1 leak / ITEM-01 unavailable 仍开。KEEP_BLOCKED。不得占用 `FX-ITEM-03-022`。不得把 019 整页标 ready。2026-08-23 leftover 核对（02-007 leftover projectModule 之后；不冻）：wrapping `projectModule` / `facadeBound:false` / 五键 `unknown` **过薄**。`packages/sdk/src` 缺 `CredentialApi` / `ModelApi` / `ModelCallApi` / `ModelAvailabilityApi` / `UsageBudgetApi`。KEEP_BLOCKED。禁止 `019-A`。不得占用 `FX-ITEM-03-022`。不得把 019 整页标 ready。

`WO-ITEM-03-020` 已完成additive P1 Model public/testing facade逐任务审计并写出same-module six-service projection、P0/P1 ModelCall与error隔离、exact named source-owner manifest、single-composition P1 TestKit、four additive preimages、crash/concurrency边界、exact 88-case FX-023与direct Node/Vitest/ES2024 gates，但仍为 `incomplete / blocked`：WO019尚无accepted P0 baseline/Runtime acquisition，WO015/016/018/021/022 source designs仍blocked且与current Contract漂移，P1 TestKit/ITEM01 aggregation也无accepted source。不得修改P0五文件或重签baseline、export-star/alias/ambient/module augmentation、外挂第二Runtime、公开internal Port/evidence、伪造Host/network安全或修改package/API Report补实现。

`WO-ITEM-03-021` 已完成P1 Usage detail/trend query逐任务审计并写出terminal-bound receipt交集、Runtime-owner read-only projection Port、half-open time/exact Model/provider filter、snapshot/single-use cursor、bigint aggregate/fixed buckets、closed schema/preimage/error、response-loss/restart/race矩阵、exact 84-case FX-015与direct Node/Vitest/ES2024 gates，但仍为 `incomplete / blocked`：WO013 immutable receipt及WO04-004 terminal binding未accepted，ITEM-04没有跨Session Runtime-owner Usage membership projection，current receipt/query/summary缺time/digest/trend且reported-cost语义与WO013漂移，Plan三文件也没有Domain/Port owner，ACT020/Runtime/package acquisition尚未闭合。不得直接扫receipt Store、让orphan/nonterminal receipt可见、自建第二索引/cursor、silent reopen drifted window、读取current Model/pricing、把unknown当0或写receipt/Attempt/Budget/Event。

`WO-ITEM-03-022` 已完成P1 local/custom OpenAI-compatible endpoint逐任务审计并写出Host-only locator/profile proof、public HTTPS与verified loopback规则、closed auth/route、typed Admin+native dual-ledger、P0-isolated weak Model binding、resolve/retire线性化、closed schema/preimage/error、crash/restart/race矩阵、exact 96-case FX-014与direct Node/Vitest/ES2024/Rust gates，但仍为 `incomplete / blocked`：ACT012/ITEM12 network enforcement未accepted，ITEM02固定Host没有endpoint/network capability且仓库无Rust workspace，WO06-005/006与Provider/Model producer未执行，current `bindModel→ModelMutationReceipt`会破坏P0 Model baseline，local no-auth与强制credential也尚未裁决，Plan七文件缺Admin registration/Tauri adapter。不得公开或重解析executable URL、direct invoke/fetch、改P0 Model/Resolution、自建第二Policy/Model owner、把registration DNS当dispatch授权、在stale/unavailable时fallback Provider default，或用scripted/孤立Rust module冒充Host安全。

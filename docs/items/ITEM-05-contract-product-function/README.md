# ITEM-05-contract-product-function

这里是本 Item 的开工页。理解整个能力时读三份 Item 设计；执行具体任务时只打开对应的 `WO-*.md`。

## Item 设计

- [Plan：目标、范围、依赖与迭代顺序](./plan.md)
- [Contract：输入、输出、错误、Mock、消费者与版本](./contract.md)
- [Behavior：正常、失败、恢复、并发与安全行为](./behavior.md)

## Work Orders

按下表顺序推进。`ready` 只表示逐任务技术设计完整；只有执行状态也为 `ready` 时才允许写代码。

已停止继续拆 `WO-ITEM-05-007` 单函数微 WO。后续只在能独立交付可观察行为、拥有稳定 Contract、包含组合测试并通过架构门时新建 WO；内部函数拆分留在同一 WO。父级组合验收见 `packages/sdk/test/item-05/prepare-pipeline.test.ts`（begin → stage → Store/CAS → freeze persist → binding → recovery）。007 整页仍 `incomplete/blocked`。

**2026-08-19 leftover：Function persist / public prepare 不能再冻 ready/ready 字母页。** persist 半边已由 `007-G` / `007-H` + `007-PUT` + `007-PIPE` + parent pipeline 收口。把 PIPE 再包一层 public 过薄。四键 public prepare 仍缺 `requiredCapabilities` 抽取、BEH-002、CTR-005 public 类型、metadata Port；`FX-ITEM-05-015` 44 cases 仍绑未验收外国 owner，不得冻整表。不得新建 `007-PUBLIC`。详见 [`WO-ITEM-05-007.md`](./work-orders/WO-ITEM-05-007.md) §0.1。2026-08-24 leftover remaining unique：**KEEP_BLOCKED** 四键 public prepare。05-012 type-only Partial 已关，不解 007 leftover。禁止 `007-PUBLIC`。007 整页仍 `incomplete/blocked`。

**2026-08-23 leftover remaining unique（05-012）：KEEP_BLOCKED wrapping leftover-pin 当 command / public barrel / typed T。** 本 leftover 领取闭集 type-only `ProductFunctionP0PartialV1`（prepare+run）。详见 [`WO-ITEM-05-012.md`](./work-orders/WO-ITEM-05-012.md) leftover remaining unique。禁止 `007-PUBLIC`。不得占用 `FX-ITEM-05-015`。页首仍 `incomplete/blocked`。2026-08-24 leftover remaining unique：type-only Partial 已 `ready/done`；typed command **KEEP_BLOCKED**。不得再冻同一 type surface。012 整页仍 `incomplete/blocked`。

**2026-09-01 01-109 观察：** 含 `WO-ITEM-03-043` 的 WebView persist 为 create→contract→run：Function `catalog.get` 与 input/output Contract 均 active；`run`=`kind=failed` `ATTACHMENT_MISSING`。已越过 `FUNCTION_NOT_FOUND`/`CONTRACT_NOT_FOUND`/`MODEL_RESOLUTION_FAILED`。007 整页仍 `incomplete/blocked`。不得新建 `007-PUBLIC`。不把 M2 标 complete。

**2026-08-24 `WO-ITEM-05-008` 状态分层：** 历史完整父 Action 仍 `incomplete/blocked`；commit `0ad6f3f9` 的 Host execute leftover 与本轮 detached execute snapshot 安全 correction 均已 `ready/done/accepted`。correction scoped allowlist 仅 `run-function.ts`、既有 focused test 与本 Item 四份文档；不改 domain / Port / public / error / state / Effect，不新增 wrapper、ledger、sink 或 WO。focused 10/10、ITEM-03 Host 20/20、architecture/diff green；strict TypeScript 相对 pre-correction HEAD 新增诊断为 0，但全仓历史 strict/docs debt 仍未关闭。

| 顺序 | Work Order | 设计 | 执行 |
|---:|---|---|---|
| 1 | [WO-ITEM-05-001](./work-orders/WO-ITEM-05-001.md) | `ready` | `done` |
| 1A | [WO-ITEM-05-001-A](./work-orders/WO-ITEM-05-001-A.md) | `ready` | `done` |
| 1B | [WO-ITEM-05-001-B](./work-orders/WO-ITEM-05-001-B.md) | `ready` | `done` |
| 1C | [WO-ITEM-05-001-C](./work-orders/WO-ITEM-05-001-C.md) | `ready` | `done` |
| 2 | [WO-ITEM-05-002](./work-orders/WO-ITEM-05-002.md) | `ready` | `done` |
| 2A | [WO-ITEM-05-002-A](./work-orders/WO-ITEM-05-002-A.md) | `ready` | `done` |
| 2B | [WO-ITEM-05-002-B](./work-orders/WO-ITEM-05-002-B.md) | `ready` | `done` |
| 2C | [WO-ITEM-05-002-C](./work-orders/WO-ITEM-05-002-C.md) | `ready` | `done` |
| 3 | [WO-ITEM-05-003](./work-orders/WO-ITEM-05-003.md) | `ready` | `done` |
| 4 | [WO-ITEM-05-004](./work-orders/WO-ITEM-05-004.md) | `ready` | `done` |
| 5 | [WO-ITEM-05-005](./work-orders/WO-ITEM-05-005.md) | `ready` | `done` |
| 6 | [WO-ITEM-05-006](./work-orders/WO-ITEM-05-006.md) | `ready` | `done` |
| 6A | [WO-ITEM-05-006-A](./work-orders/WO-ITEM-05-006-A.md) | `ready` | `done` |
| 6B | [WO-ITEM-05-006-B](./work-orders/WO-ITEM-05-006-B.md) | `ready` | `done` |
| 6C | [WO-ITEM-05-006-C](./work-orders/WO-ITEM-05-006-C.md) | `ready` | `done` |
| 6D | [WO-ITEM-05-006-D](./work-orders/WO-ITEM-05-006-D.md) | `ready` | `done` |
| 7 | [WO-ITEM-05-007](./work-orders/WO-ITEM-05-007.md) | `incomplete` | `blocked` |
| 7A | [WO-ITEM-05-007-A](./work-orders/WO-ITEM-05-007-A.md) | `ready` | `done` |
| 7B | [WO-ITEM-05-007-B](./work-orders/WO-ITEM-05-007-B.md) | `ready` | `done` |
| 7C | [WO-ITEM-05-007-C](./work-orders/WO-ITEM-05-007-C.md) | `ready` | `done` |
| 7D | [WO-ITEM-05-007-D](./work-orders/WO-ITEM-05-007-D.md) | `ready` | `done` |
| 7E | [WO-ITEM-05-007-E](./work-orders/WO-ITEM-05-007-E.md) | `ready` | `done` |
| 7E2 | [WO-ITEM-05-007-E2](./work-orders/WO-ITEM-05-007-E2.md) | `ready` | `done` |
| 7F | [WO-ITEM-05-007-F](./work-orders/WO-ITEM-05-007-F.md) | `ready` | `done` |
| 7G | [WO-ITEM-05-007-G](./work-orders/WO-ITEM-05-007-G.md) | `ready` | `done` |
| 7G2 | [WO-ITEM-05-007-G2](./work-orders/WO-ITEM-05-007-G2.md) | `ready` | `done` |
| 7H | [WO-ITEM-05-007-H](./work-orders/WO-ITEM-05-007-H.md) | `ready` | `done` |
| 7H2 | [WO-ITEM-05-007-H2](./work-orders/WO-ITEM-05-007-H2.md) | `ready` | `done` |
| 7I | [WO-ITEM-05-007-I](./work-orders/WO-ITEM-05-007-I.md) | `ready` | `done` |
| 7I2 | [WO-ITEM-05-007-I2](./work-orders/WO-ITEM-05-007-I2.md) | `ready` | `done` |
| 7J | [WO-ITEM-05-007-J](./work-orders/WO-ITEM-05-007-J.md) | `ready` | `done` |
| 7J2 | [WO-ITEM-05-007-J2](./work-orders/WO-ITEM-05-007-J2.md) | `ready` | `done` |
| 7K | [WO-ITEM-05-007-K](./work-orders/WO-ITEM-05-007-K.md) | `ready` | `done` |
| 7K2 | [WO-ITEM-05-007-K2](./work-orders/WO-ITEM-05-007-K2.md) | `ready` | `done` |
| 7L | [WO-ITEM-05-007-L](./work-orders/WO-ITEM-05-007-L.md) | `ready` | `done` |
| 7L2 | [WO-ITEM-05-007-L2](./work-orders/WO-ITEM-05-007-L2.md) | `ready` | `done` |
| 7M | [WO-ITEM-05-007-M](./work-orders/WO-ITEM-05-007-M.md) | `ready` | `done` |
| 7N | [WO-ITEM-05-007-N](./work-orders/WO-ITEM-05-007-N.md) | `ready` | `done` |
| 7N2 | [WO-ITEM-05-007-N2](./work-orders/WO-ITEM-05-007-N2.md) | `ready` | `done` |
| 7O | [WO-ITEM-05-007-O](./work-orders/WO-ITEM-05-007-O.md) | `ready` | `done` |
| 7P | [WO-ITEM-05-007-P](./work-orders/WO-ITEM-05-007-P.md) | `ready` | `done` |
| 7Q | [WO-ITEM-05-007-Q](./work-orders/WO-ITEM-05-007-Q.md) | `ready` | `done` |
| 7R | [WO-ITEM-05-007-R](./work-orders/WO-ITEM-05-007-R.md) | `ready` | `done` |
| 7R2 | [WO-ITEM-05-007-R2](./work-orders/WO-ITEM-05-007-R2.md) | `ready` | `done` |
| 7S | [WO-ITEM-05-007-S](./work-orders/WO-ITEM-05-007-S.md) | `ready` | `done` |
| 7S2 | [WO-ITEM-05-007-S2](./work-orders/WO-ITEM-05-007-S2.md) | `ready` | `done` |
| 7S3 | [WO-ITEM-05-007-S3](./work-orders/WO-ITEM-05-007-S3.md) | `ready` | `done` |
| 7T | [WO-ITEM-05-007-T](./work-orders/WO-ITEM-05-007-T.md) | `ready` | `done` |
| 7T2 | [WO-ITEM-05-007-T2](./work-orders/WO-ITEM-05-007-T2.md) | `ready` | `done` |
| 7U | [WO-ITEM-05-007-U](./work-orders/WO-ITEM-05-007-U.md) | `ready` | `done` |
| 7U2 | [WO-ITEM-05-007-U2](./work-orders/WO-ITEM-05-007-U2.md) | `ready` | `done` |
| 7V | [WO-ITEM-05-007-V](./work-orders/WO-ITEM-05-007-V.md) | `ready` | `done` |
| 7V2 | [WO-ITEM-05-007-V2](./work-orders/WO-ITEM-05-007-V2.md) | `ready` | `done` |
| 7W | [WO-ITEM-05-007-W](./work-orders/WO-ITEM-05-007-W.md) | `ready` | `done` |
| 7X | [WO-ITEM-05-007-X](./work-orders/WO-ITEM-05-007-X.md) | `ready` | `done` |
| 7Y | [WO-ITEM-05-007-Y](./work-orders/WO-ITEM-05-007-Y.md) | `ready` | `done` |
| 7Z | [WO-ITEM-05-007-Z](./work-orders/WO-ITEM-05-007-Z.md) | `ready` | `done` |
| 7AA | [WO-ITEM-05-007-AA](./work-orders/WO-ITEM-05-007-AA.md) | `ready` | `done` |
| 7AB | [WO-ITEM-05-007-AB](./work-orders/WO-ITEM-05-007-AB.md) | `ready` | `done` |
| 7AC | [WO-ITEM-05-007-AC](./work-orders/WO-ITEM-05-007-AC.md) | `ready` | `done` |
| 7AD | [WO-ITEM-05-007-AD](./work-orders/WO-ITEM-05-007-AD.md) | `ready` | `done` |
| 7AE | [WO-ITEM-05-007-AE](./work-orders/WO-ITEM-05-007-AE.md) | `ready` | `done` |
| 7AF | [WO-ITEM-05-007-AF](./work-orders/WO-ITEM-05-007-AF.md) | `ready` | `done` |
| 7AG | [WO-ITEM-05-007-AG](./work-orders/WO-ITEM-05-007-AG.md) | `ready` | `done` |
| 7AH | [WO-ITEM-05-007-AH](./work-orders/WO-ITEM-05-007-AH.md) | `ready` | `done` |
| 7AI | [WO-ITEM-05-007-AI](./work-orders/WO-ITEM-05-007-AI.md) | `ready` | `done` |
| 7AJ | [WO-ITEM-05-007-AJ](./work-orders/WO-ITEM-05-007-AJ.md) | `ready` | `done` |
| 7AK | [WO-ITEM-05-007-AK](./work-orders/WO-ITEM-05-007-AK.md) | `ready` | `done` |
| 7ORCH | [WO-ITEM-05-007-ORCH](./work-orders/WO-ITEM-05-007-ORCH.md) | `ready` | `done` |
| 7TERM | [WO-ITEM-05-007-TERM](./work-orders/WO-ITEM-05-007-TERM.md) | `ready` | `done` |
| 7RESUME | [WO-ITEM-05-007-RESUME](./work-orders/WO-ITEM-05-007-RESUME.md) | `ready` | `done` |
| 7GATE | [WO-ITEM-05-007-GATE](./work-orders/WO-ITEM-05-007-GATE.md) | `ready` | `done` |
| 7BIND | [WO-ITEM-05-007-BIND](./work-orders/WO-ITEM-05-007-BIND.md) | `ready` | `done` |
| 7COMPILE | [WO-ITEM-05-007-COMPILE](./work-orders/WO-ITEM-05-007-COMPILE.md) | `ready` | `done` |
| 7PROJ | [WO-ITEM-05-007-PROJ](./work-orders/WO-ITEM-05-007-PROJ.md) | `ready` | `done` |
| 7PUT | [WO-ITEM-05-007-PUT](./work-orders/WO-ITEM-05-007-PUT.md) | `ready` | `done` |
| 7HALT | [WO-ITEM-05-007-HALT](./work-orders/WO-ITEM-05-007-HALT.md) | `ready` | `done` |
| 7PIPE | [WO-ITEM-05-007-PIPE](./work-orders/WO-ITEM-05-007-PIPE.md) | `ready` | `done` |
| 8BEGIN | [WO-ITEM-05-008-BEGIN](./work-orders/WO-ITEM-05-008-BEGIN.md) | `ready` | `done` |
| 8FENCE | [WO-ITEM-05-008-FENCE](./work-orders/WO-ITEM-05-008-FENCE.md) | `ready` | `done` |
| 8PROMPT | [WO-ITEM-05-008-PROMPT](./work-orders/WO-ITEM-05-008-PROMPT.md) | `ready` | `done` |
| 8WRITE | [WO-ITEM-05-008-WRITE](./work-orders/WO-ITEM-05-008-WRITE.md) | `ready` | `done` |
| 8RECOVER | [WO-ITEM-05-008-RECOVER](./work-orders/WO-ITEM-05-008-RECOVER.md) | `ready` | `done` |
| 8PARSE | [WO-ITEM-05-008-PARSE](./work-orders/WO-ITEM-05-008-PARSE.md) | `ready` | `done` |
| 8ENCODE | [WO-ITEM-05-008-ENCODE](./work-orders/WO-ITEM-05-008-ENCODE.md) | `ready` | `done` |
| 8BUILD | [WO-ITEM-05-008-BUILD](./work-orders/WO-ITEM-05-008-BUILD.md) | `ready` | `done` |
| 8ASSEMBLE | [WO-ITEM-05-008-ASSEMBLE](./work-orders/WO-ITEM-05-008-ASSEMBLE.md) | `ready` | `done` |
| 8RESOLVE | [WO-ITEM-05-008-RESOLVE](./work-orders/WO-ITEM-05-008-RESOLVE.md) | `ready` | `done` |
| 8RECEIPT | [WO-ITEM-05-008-RECEIPT](./work-orders/WO-ITEM-05-008-RECEIPT.md) | `ready` | `done` |
| 8FACT | [WO-ITEM-05-008-FACT](./work-orders/WO-ITEM-05-008-FACT.md) | `ready` | `done` |
| 8PACKAGE | [WO-ITEM-05-008-PACKAGE](./work-orders/WO-ITEM-05-008-PACKAGE.md) | `ready` | `done` |
| 8POLICY | [WO-ITEM-05-008-POLICY](./work-orders/WO-ITEM-05-008-POLICY.md) | `ready` | `done` |
| 8PREFLIGHT | [WO-ITEM-05-008-PREFLIGHT](./work-orders/WO-ITEM-05-008-PREFLIGHT.md) | `ready` | `done` |
| 8HANDLE | [WO-ITEM-05-008-HANDLE](./work-orders/WO-ITEM-05-008-HANDLE.md) | `ready` | `done` |
| 8ATTEMPT | [WO-ITEM-05-008-ATTEMPT](./work-orders/WO-ITEM-05-008-ATTEMPT.md) | `ready` | `done` |
| 8READY | [WO-ITEM-05-008-READY](./work-orders/WO-ITEM-05-008-READY.md) | `ready` | `done` |
| 8RECORD | [WO-ITEM-05-008-RECORD](./work-orders/WO-ITEM-05-008-RECORD.md) | `ready` | `done` |
| 8CONFIRM | [WO-ITEM-05-008-CONFIRM](./work-orders/WO-ITEM-05-008-CONFIRM.md) | `ready` | `done` |
| 8SEAL | [WO-ITEM-05-008-SEAL](./work-orders/WO-ITEM-05-008-SEAL.md) | `ready` | `done` |
| 8WIRE | [WO-ITEM-05-008-WIRE](./work-orders/WO-ITEM-05-008-WIRE.md) | `ready` | `done` |
| 8STORE | [WO-ITEM-05-008-STORE](./work-orders/WO-ITEM-05-008-STORE.md) | `ready` | `done` |
| 8PROOF | [WO-ITEM-05-008-PROOF](./work-orders/WO-ITEM-05-008-PROOF.md) | `ready` | `done` |
| 8CLOSE | [WO-ITEM-05-008-CLOSE](./work-orders/WO-ITEM-05-008-CLOSE.md) | `ready` | `done` |
| 8PREP | [WO-ITEM-05-008-PREP](./work-orders/WO-ITEM-05-008-PREP.md) | `ready` | `done` |
| 8PRIME | [WO-ITEM-05-008-PRIME](./work-orders/WO-ITEM-05-008-PRIME.md) | `ready` | `done` |
| 8STAMP | [WO-ITEM-05-008-STAMP](./work-orders/WO-ITEM-05-008-STAMP.md) | `ready` | `done` |
| 8SIGHT | [WO-ITEM-05-008-SIGHT](./work-orders/WO-ITEM-05-008-SIGHT.md) | `ready` | `done` |
| 8LOCK | [WO-ITEM-05-008-LOCK](./work-orders/WO-ITEM-05-008-LOCK.md) | `ready` | `done` |
| 8HOOK | [WO-ITEM-05-008-HOOK](./work-orders/WO-ITEM-05-008-HOOK.md) | `ready` | `done` |
| 8TIE | [WO-ITEM-05-008-TIE](./work-orders/WO-ITEM-05-008-TIE.md) | `ready` | `done` |
| 8QUIT | [WO-ITEM-05-008-QUIT](./work-orders/WO-ITEM-05-008-QUIT.md) | `ready` | `done` |
| 8STOP | [WO-ITEM-05-008-STOP](./work-orders/WO-ITEM-05-008-STOP.md) | `ready` | `done` |
| 8FAIL | [WO-ITEM-05-008-FAIL](./work-orders/WO-ITEM-05-008-FAIL.md) | `ready` | `done` |
| 8HALT | [WO-ITEM-05-008-HALT](./work-orders/WO-ITEM-05-008-HALT.md) | `ready` | `done` |
| 8ROUTE | [WO-ITEM-05-008-ROUTE](./work-orders/WO-ITEM-05-008-ROUTE.md) | `ready` | `done` |
| 8SEAT | [WO-ITEM-05-008-SEAT](./work-orders/WO-ITEM-05-008-SEAT.md) | `ready` | `done` |
| 8VIEW | [WO-ITEM-05-008-VIEW](./work-orders/WO-ITEM-05-008-VIEW.md) | `ready` | `done` |
| 8HOLD | [WO-ITEM-05-008-HOLD](./work-orders/WO-ITEM-05-008-HOLD.md) | `ready` | `done` |
| 8PIN | [WO-ITEM-05-008-PIN](./work-orders/WO-ITEM-05-008-PIN.md) | `ready` | `done` |
| 8TACK | [WO-ITEM-05-008-TACK](./work-orders/WO-ITEM-05-008-TACK.md) | `ready` | `done` |
| 8DROP | [WO-ITEM-05-008-DROP](./work-orders/WO-ITEM-05-008-DROP.md) | `ready` | `done` |
| 8SLIP | [WO-ITEM-05-008-SLIP](./work-orders/WO-ITEM-05-008-SLIP.md) | `ready` | `done` |
| 8AUTH | [WO-ITEM-05-008-AUTH](./work-orders/WO-ITEM-05-008-AUTH.md) | `ready` | `done` |
| 8CLAMP | [WO-ITEM-05-008-CLAMP](./work-orders/WO-ITEM-05-008-CLAMP.md) | `ready` | `done` |
| 8LOOK | [WO-ITEM-05-008-LOOK](./work-orders/WO-ITEM-05-008-LOOK.md) | `ready` | `done` |
| 8GRIP | [WO-ITEM-05-008-GRIP](./work-orders/WO-ITEM-05-008-GRIP.md) | `ready` | `done` |
| 8SNAP | [WO-ITEM-05-008-SNAP](./work-orders/WO-ITEM-05-008-SNAP.md) | `ready` | `done` |
| 8SLIDE | [WO-ITEM-05-008-SLIDE](./work-orders/WO-ITEM-05-008-SLIDE.md) | `ready` | `done` |
| 8PEG | [WO-ITEM-05-008-PEG](./work-orders/WO-ITEM-05-008-PEG.md) | `ready` | `done` |
| 8RIVET | [WO-ITEM-05-008-RIVET](./work-orders/WO-ITEM-05-008-RIVET.md) | `ready` | `done` |
| 8CRACK | [WO-ITEM-05-008-CRACK](./work-orders/WO-ITEM-05-008-CRACK.md) | `ready` | `done` |
| 8SPLIT | [WO-ITEM-05-008-SPLIT](./work-orders/WO-ITEM-05-008-SPLIT.md) | `ready` | `done` |
| 8BAND | [WO-ITEM-05-008-BAND](./work-orders/WO-ITEM-05-008-BAND.md) | `ready` | `done` |
| 8WRAP | [WO-ITEM-05-008-WRAP](./work-orders/WO-ITEM-05-008-WRAP.md) | `ready` | `done` |
| 8FACE | [WO-ITEM-05-008-FACE](./work-orders/WO-ITEM-05-008-FACE.md) | `ready` | `done` |
| 8FOLD | [WO-ITEM-05-008-FOLD](./work-orders/WO-ITEM-05-008-FOLD.md) | `ready` | `done` |
| 8TEAR | [WO-ITEM-05-008-TEAR](./work-orders/WO-ITEM-05-008-TEAR.md) | `ready` | `done` |
| 8RIP | [WO-ITEM-05-008-RIP](./work-orders/WO-ITEM-05-008-RIP.md) | `ready` | `done` |
| 8HEM | [WO-ITEM-05-008-HEM](./work-orders/WO-ITEM-05-008-HEM.md) | `ready` | `done` |
| 8SEAM | [WO-ITEM-05-008-SEAM](./work-orders/WO-ITEM-05-008-SEAM.md) | `ready` | `done` |
| 8FRAY | [WO-ITEM-05-008-FRAY](./work-orders/WO-ITEM-05-008-FRAY.md) | `ready` | `done` |
| 8SNAG | [WO-ITEM-05-008-SNAG](./work-orders/WO-ITEM-05-008-SNAG.md) | `ready` | `done` |
| 8CITE | [WO-ITEM-05-008-CITE](./work-orders/WO-ITEM-05-008-CITE.md) | `ready` | `done` |
| 8PEEK | [WO-ITEM-05-008-PEEK](./work-orders/WO-ITEM-05-008-PEEK.md) | `ready` | `done` |
| 8NOTE | [WO-ITEM-05-008-NOTE](./work-orders/WO-ITEM-05-008-NOTE.md) | `ready` | `done` |
| 8SCAN | [WO-ITEM-05-008-SCAN](./work-orders/WO-ITEM-05-008-SCAN.md) | `ready` | `done` |
| 8CAST | [WO-ITEM-05-008-CAST](./work-orders/WO-ITEM-05-008-CAST.md) | `ready` | `done` |
| 8LACE | [WO-ITEM-05-008-LACE](./work-orders/WO-ITEM-05-008-LACE.md) | `ready` | `done` |
| 8STITCH | [WO-ITEM-05-008-STITCH](./work-orders/WO-ITEM-05-008-STITCH.md) | `ready` | `done` |
| 8REND | [WO-ITEM-05-008-REND](./work-orders/WO-ITEM-05-008-REND.md) | `ready` | `done` |
| 8YANK | [WO-ITEM-05-008-YANK](./work-orders/WO-ITEM-05-008-YANK.md) | `ready` | `done` |
| 8BIND | [WO-ITEM-05-008-BIND](./work-orders/WO-ITEM-05-008-BIND.md) | `ready` | `done` |
| 8KNOT | [WO-ITEM-05-008-KNOT](./work-orders/WO-ITEM-05-008-KNOT.md) | `ready` | `done` |
| 8SLASH | [WO-ITEM-05-008-SLASH](./work-orders/WO-ITEM-05-008-SLASH.md) | `ready` | `done` |
| 8LOOSE | [WO-ITEM-05-008-LOOSE](./work-orders/WO-ITEM-05-008-LOOSE.md) | `ready` | `done` |
| 8DOCK | [WO-ITEM-05-008-DOCK](./work-orders/WO-ITEM-05-008-DOCK.md) | `ready` | `done` |
| 8MOOR | [WO-ITEM-05-008-MOOR](./work-orders/WO-ITEM-05-008-MOOR.md) | `ready` | `done` |
| 8TWINE | [WO-ITEM-05-008-TWINE](./work-orders/WO-ITEM-05-008-TWINE.md) | `ready` | `done` |
| 8CLEAT | [WO-ITEM-05-008-CLEAT](./work-orders/WO-ITEM-05-008-CLEAT.md) | `ready` | `done` |
| 8SPLICE | [WO-ITEM-05-008-SPLICE](./work-orders/WO-ITEM-05-008-SPLICE.md) | `ready` | `done` |
| 8FUSE | [WO-ITEM-05-008-FUSE](./work-orders/WO-ITEM-05-008-FUSE.md) | `ready` | `done` |
| 8WELD | [WO-ITEM-05-008-WELD](./work-orders/WO-ITEM-05-008-WELD.md) | `ready` | `done` |
| 8SEIZE | [WO-ITEM-05-008-SEIZE](./work-orders/WO-ITEM-05-008-SEIZE.md) | `ready` | `done` |
| 8BELAY | [WO-ITEM-05-008-BELAY](./work-orders/WO-ITEM-05-008-BELAY.md) | `ready` | `done` |
| 8ATTEST | [WO-ITEM-05-008-ATTEST](./work-orders/WO-ITEM-05-008-ATTEST.md) | `ready` | `done` |
| 8ADMIT | [WO-ITEM-05-008-ADMIT](./work-orders/WO-ITEM-05-008-ADMIT.md) | `ready` | `done` |
| 8APPLY | [WO-ITEM-05-008-APPLY](./work-orders/WO-ITEM-05-008-APPLY.md) | `ready` | `done` |
| 8BOUND | [WO-ITEM-05-008-BOUND](./work-orders/WO-ITEM-05-008-BOUND.md) | `ready` | `done` |
| 8READ | [WO-ITEM-05-008-READ](./work-orders/WO-ITEM-05-008-READ.md) | `ready` | `done` |
| 8 | [WO-ITEM-05-008](./work-orders/WO-ITEM-05-008.md) | `ready` | `done` |
| 9 | [WO-ITEM-05-009](./work-orders/WO-ITEM-05-009.md) | `incomplete` | `blocked` |
| 10 | [WO-ITEM-05-010](./work-orders/WO-ITEM-05-010.md) | `incomplete` | `blocked` |
| 11 | [WO-ITEM-05-011](./work-orders/WO-ITEM-05-011.md) | `incomplete` | `blocked` |
| 12 | [WO-ITEM-05-012](./work-orders/WO-ITEM-05-012.md) | `incomplete` | `blocked` |
| 13 | [WO-ITEM-05-013](./work-orders/WO-ITEM-05-013.md) | `incomplete` | `blocked` |
| 14 | [WO-ITEM-05-014](./work-orders/WO-ITEM-05-014.md) | `incomplete` | `blocked` |
| 15 | [WO-ITEM-05-015](./work-orders/WO-ITEM-05-015.md) | `incomplete` | `blocked` |
| 16 | [WO-ITEM-05-016](./work-orders/WO-ITEM-05-016.md) | `ready` | `done` |
| 17 | [WO-ITEM-05-017](./work-orders/WO-ITEM-05-017.md) | `ready` | `done` |
| 18 | [WO-ITEM-05-018](./work-orders/WO-ITEM-05-018.md) | `ready` | `done` |
| 19 | [WO-ITEM-05-019](./work-orders/WO-ITEM-05-019.md) | `ready` | `done` |
| 20 | [WO-ITEM-05-020](./work-orders/WO-ITEM-05-020.md) | `ready` | `done` |
| 21 | [WO-ITEM-05-021](./work-orders/WO-ITEM-05-021.md) | `ready` | `done` |
| 22 | [WO-ITEM-05-022](./work-orders/WO-ITEM-05-022.md) | `ready` | `done` |
| 23 | [WO-ITEM-05-023](./work-orders/WO-ITEM-05-023.md) | `ready` | `done` |
| 24 | [WO-ITEM-05-024](./work-orders/WO-ITEM-05-024.md) | `ready` | `done` |
| 25 | [WO-ITEM-05-025](./work-orders/WO-ITEM-05-025.md) | `ready` | `done` |
| 26 | [WO-ITEM-05-026](./work-orders/WO-ITEM-05-026.md) | `ready` | `done` |
| 27 | [WO-ITEM-05-027](./work-orders/WO-ITEM-05-027.md) | `ready` | `done` |

`WO-ITEM-05-027` revision 1 为 `ready / done / accepted`：public `attachPromptBuilder` leftover-pin。design=`ACCEPT 0/0/3`；implementation=`ACCEPT 0/0/3`。focused `26/26`。identity `item-05-027-observe-1` digest `sha256:d563a4be…ba14308c`。persist attach 后 `functions.run`=`reconciliation_required` `stage=model_resume`，不再是 MISSING。start 仍 `ATTACHMENT_MISSING`。不解冻 05-007 整页，不新建 `007-PUBLIC`。不把 M2 标 complete。Host/Provider smoke 仍 `not_run`。

`WO-ITEM-05-026` revision 3 为 `ready / done / accepted`：PromptBuilder lifecycle leftover-pin。design r3=`ACCEPT 0/0/2`；implementation=`ACCEPT 0/0/2`。focused compose `23/23`。identity `item-05-026-observe-1` digest `sha256:6c4942c7…ca31950`。persist `functions.run`=`PROMPT_BUILDER_MISSING`，不再是 THREW。start 仍 `ATTACHMENT_MISSING`。不解冻 05-007 整页，不新建 `007-PUBLIC`，不做 public attach。不把 M2 标 complete。Host/Provider smoke 仍 `not_run`。

`WO-ITEM-05-025` revision 1 已 `ready / done / accepted`：public `functions.createContract` leftover-pin accepted Contract Admin catalog write。source factory 仍只 capture `get`；`createContract()` 才对 original contracts receiver 构造 Admin。composition create→createContract×2→run 不再是 `CONTRACT_NOT_FOUND`。fresh scoped A 级 design `ACCEPT 0/0/2`、implementation `ACCEPT 0/0/2`。不解冻 05-007 整页，不新建 `007-PUBLIC`，不新增 Runtime 键。不把 M2 标 complete。

`WO-ITEM-05-024` revision 1 已 `ready / done / accepted`：public `functions.create` leftover-pin accepted Admin catalog write。source factory 仍只 capture `get`；`create()` 才对 original repository receiver 构造 Admin。composition public create 后再 run 同一 ref 不是 `FUNCTION_NOT_FOUND`。fresh scoped A 级 design correction `ACCEPT 0/0/3`、implementation `ACCEPT 0/0/3`。不解冻 05-007 整页，不新建 `007-PUBLIC`。不把 M2 标 complete。

`WO-ITEM-05-021` revision 4 已 `ready/done/accepted`：`BLOCK-05-021-MODEL-CONTEXT-01` 由 accepted `WO-ITEM-03-037` `8c8d02c4` 满足；Function factory `createM2ProductFunctionSourceV1` 消费 Model `prepare/resume/abandon`（不调用 `start`），actual Model prepared-call + Session Memory 完成 typed JSON，failure matrix #1–33 与五窗 builder≤1 由 focused tests 证明。fresh scoped A级implementation review=`ACCEPT 0/0/2`；focused `73/73`、ITEM-05 `1905/1905`，strict、architecture、write-owner、API/docs/diff全绿。Module Kit 仍 `internal_implemented`；public/composition/package 仍 unavailable。后继仍为 `WO-ITEM-01-026`。

`WO-ITEM-05-023` revision 3 已 `ready/done/accepted`：Function core新增output Contract schema internal use case，trusted composition注入actual `ContractAdminServiceV1`，factory捕获`get`+original receiver，单次exact get后闸output direction并direct调用唯一compiler owner；结果/错误保持closed且无public/API投影。fresh scoped A级implementation review=`ACCEPT 0/0/0`；focused `19/19`、05-022 regression `209/209`、ITEM-05 full `1842/1842`，strict、architecture、write-owner、API/docs/diff全绿，05-022冻结四文件diff=0。023只证明new Function source singleton与Function core→Model=0；全production SCC仍由03-029 revision 28以Model zero Function-import + composition object injection关闭。

`WO-ITEM-05-016`已`done/accepted`：Function首个真实`core`完成Contract/ProductFunction catalog、schema validation、Admin repository与PromptBuilder/Validator attachment seam归位，16条flat source、两个Application↔Port SCC、重复registry factory/page/snapshot/ExactRef owner清零；007～015父页与M2未解冻。final focused`15/174`、ITEM-05+governance`169/925`、ITEM-27`7/99`、strict/static/API/docs、RC与clean-installed consumer全绿；fresh A级实现终审Blocker/P1=`0/0`，唯一P2误导断言已删除并复验。下一步JIT冻结并实现Function prepare core整理。

`WO-ITEM-05-017`已`done/accepted`：59个flat prepare source、三个ProductFunction-specific freeze owner、20条foreign public type边、39个Admin helper importer与8个local reader、10个context wrapper和94个production consumer完成归位/收敛；旧路径、core反向边、第二decoder/owner与新增SCC为0。Prepare`364/364`、ITEM-05`925/925`、ITEM-27`99/99`、strict/static/API、RC与clean-installed consumer全绿；fresh A级实现终审Blocker/P1/P2=`0/0/0`。007/008高层状态机、public/API、fixture和M2保持冻结；下一刀转入Function prompt/run与prepared-attempt整理。

`WO-ITEM-05-018`已`done/accepted`：15个prompt source、9个new+1个reused method-specific foreign dependency Port、8个ExactRef owner/22 site、2个production与90个test consumer全部归位/换向；旧path、第二decoder/owner与core反向边为0。Prompt`14/316`、direct`90/673`、foreign`5/61`、ITEM-05+governance`171/1184`、strict/static/API、RC与clean-installed consumer全绿；fresh A级实现终审Blocker/P1/P2=`0/0/0`。prepared-attempt/run shell和M2保持冻结，下一刀JIT冻结019。

`WO-ITEM-05-019`已`done/accepted`：75个prepared-attempt Application、24 new+12 reused dependency methods、20个ExactRef owner/45 site、1个production与76个test consumer全部归位/换向；旧path、第二decoder/owner、foreign implementation边与新增SCC为0。Focused`76/985`、foreign`25/290`、ITEM-05+governance`172/1817`、strict/static/API、RC与clean-installed consumer全绿；fresh A级实现终审Blocker/P1/P2=`0/0/0`。Function只剩6个run shell flat source，下一刀020关闭；M2保持冻结。

`WO-ITEM-05-001-B` 已 `ready / done / accepted`：纯 Domain `classifyContractDirectionV1`（`input|output`）。focused 7/7，001 schema 回归 6/6，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-019`。不得把 007 整页标 ready。

`WO-ITEM-05-001-C` 已 `ready / done / accepted`：导出 `compileContractSemanticValidatorDescriptorV1`（一次已有 `parseSemanticValidator`）。focused 5/5，001 schema 6/6，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-066`。不改 parser 规则。不得把 001/007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-006-D` 已 `ready / done / accepted`：历史纯 Domain `classifyFunctionRetryOverrideV1`（`timeouts|budget|model_selection`）曾通过focused 8/8、001-B 7/7与review `0/0`；该零production-consumer surface现已由`WO-ITEM-05-020`显式退役，真实三字面与definition validation继续由ProductFunction compiler拥有。历史WO/fixture记录保留，current source/test/fixture已删除。不得把 007 整页标 ready。

`WO-ITEM-05-020`已`done/accepted`：最后五个run production source与四个new+一个reused dependency Port进入Function core，三个reader/13 ref site统一Kernel owner，93个surviving direct tests换向，旧retry classifier三件套显式退役；Function flat application/domain/ports production path、shim、第二decoder、Admin ref边、reverse/deep import与新增SCC为0。Focused`5/41`、foreign`13/99`、ITEM-05+六项governance`172/1823`、strict/static/API、RC/clean全绿；fresh A级实现终审Blocker/P1/P2=`0/0/0`。Function closure完成但成熟度仍为`internal_implemented`，下一前沿转入Session Recovery cleanup，M2继续冻结。

`WO-ITEM-05-007-A` 已 `ready / done / accepted`：纯 Domain `digestProductFunctionPrepareKeyV1`（007 §4.3 prepare-key / derived id）。focused 7/7，006-D 回归 8/8，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-021`。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-B` 已 `ready / done / accepted`：纯 Domain `digestProductFunctionPrepareCommandV1`（007 §4.3 command fingerprint）。focused 7/7，007-A 回归 7/7，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-022`。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-C` 已 `ready / done / accepted`：纯 Domain `digestProductFunctionPrepareSubkeyV1`（007 §4.3 11 label subkey）。focused 6/6，007-B 回归 7/7，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-023`。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-D` 已 `ready / done / accepted`：纯 Domain `digestProductFunctionPrepareDeadlineV1`（007 §4.3 `operationDeadlineDigest`）。focused 6/6，007-C 回归 6/6，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-024`。消费 accepted `canonicalSafeIntegerDecimalBytes`。不实现 prepare / Ports / Clock sample。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-E` 已 `ready / done / accepted`：纯 Domain `digestProductFunctionPreparedInputResourceReceiptV1`（007 §4.7 receipt digest）。focused 6/6，007-D 回归 6/6，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-025`。不实现 Resource persist / Ports / `preparedCoreBytes`。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-E2` 已 `ready / done / accepted`：纯 Domain 同七键导出 `preparedInputResourceReceiptCanonicalBytes`。focused 5/5，007-E 6/6，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-046`。不改 007-E digest 返回。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-F` 已 `ready / done / accepted`：纯 Domain `digestProductFunctionPrepareFailureV1`（007 §4.7 failure fingerprint）。focused 6/6，007-E 回归 6/6，allowlist tsc 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-026`。不实现错误映射 / Ports / `preparedCoreBytes`。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-G` 已 `ready / done / accepted`：Application `freezeFunctionForPreparation`（无 callContext，一次 Function `freeze()`）。focused 6/6，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-027`。不走 1+2 persist。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-G2` 已 `ready / done / accepted`：Application `freezeFunctionFromContext`（007-Z 五键 + 007-G 后三键 → 一次 007-G 同款 `freeze()`）。focused 5/5，007-G 6/6，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-054`。不改 007-G 五键。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-H` 已 `ready / done / accepted`：Application `freezeContractsForPreparation`（无 callContext，两 distinct Contract、一次 `freeze()`）。focused 8/8，007-G 回归 6/6，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-028`。不走 1+2 persist。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-H2` 已 `ready / done / accepted`：Application `freezeContractsFromContext`（007-Z 五键 + 007-H 后五键 → 一次 007-H 同款 `freeze()`）。focused 5/5，007-H 8/8，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-055`。不改 007-H 七键。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-I` 已 `ready / done / accepted`：Application `recoverFunctionForPreparation`（无 callContext，一次 Function `readBundle()`）。focused 5/5，007-G 回归 6/6，007-H 回归 8/8，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-029`。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-I2` 已 `ready / done / accepted`：Application `recoverFunctionFromContext`（007-Z 五键 + 007-I 后两键 → 一次 007-I 同款 `readBundle()`）。focused 5/5，007-I 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-058`。不改 007-I 四键。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-J` 已 `ready / done / accepted`：Application `recoverContractsForPreparation`（无 callContext，一次 Contract `readBundle()`）。focused 5/5，007-I 回归 5/5，007-H 回归 8/8，007-G 回归 6/6，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-030`。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-J2` 已 `ready / done / accepted`：Application `recoverContractsFromContext`（007-Z 五键 + 007-J 后两键 → 一次 007-J 同款 `readBundle()`）。focused 5/5，007-J 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-059`。不改 007-J 四键。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-K` 已 `ready / done / accepted`：纯 Domain `digestProductFunctionPreparedCoreV1`（007 §4.7 `preparedFingerprint`）。focused 7/7，007-E 回归 6/6，007-F 回归 6/6，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-031`。不实现 `bindingDigest` / Ports。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-K2` 已 `ready / done / accepted`：纯 Domain 同 007-K 闭集导出 `preparedCoreBytes` + fingerprint。focused 5/5，007-K 7/7，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-047`。不改 007-K digest 返回。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-L` 已 `ready / done / accepted`：纯 Domain `digestProductFunctionPreparationBindingV1`（007 §4.7 `bindingDigest`）。focused 6/6，007-K 回归 7/7，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-032`。不实现 binding persist / Ports。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-L2` 已 `ready / done / accepted`：纯 Domain 007-K 同键 + command fingerprint → 一次 K2 + 一次 L。focused 5/5，007-K2 5/5，007-L 6/6，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-048`。不 persist。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-M` 已 `ready / done / accepted`：纯 Domain `classifyProductFunctionPrepareErrorPolicyV1`（007 §5.3 十一字面 retry/recovery）。focused 16/16，007-F 回归 6/6，007-L 回归 6/6，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-033`。不实现 source→public 映射。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-N` 已 `ready / done / accepted`：Application `resolveModelForPreparation`（无 callContext，一次已有 `resolve()`）。focused 6/6，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-034`。不实现 `recover`。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-N2` 已 `ready / done / accepted`：Application `resolveModelFromContext`（007-Z 五键 + 007-N 后三键 → 一次 007-N 同款 `resolve()`）。focused 5/5，007-N 6/6，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-057`。不改 007-N 五键。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-O` 已 `ready / done / accepted`：Application `failPreparation`（无 callContext，一次已有 004-R）。focused 6/6，007-N 回归 6/6，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-035`。不重算 007-F，不实现 inspect。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-P` 已 `ready / done / accepted`：Application `inspectPreparation`（无 callContext，一次已有 004 inspect，含 fail）。focused 5/5，007-O 回归 6/6，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-036`。resume 与 failed 原样转发。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-Q` 已 `ready / done / accepted`：Application `beginPreparation`（无 callContext，一次已有 004-F）。focused 5/5，007-P 回归 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-037`。不重算 fingerprint。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-R` 已 `ready / done / accepted`：Application `recordStage`（无 callContext，一次已有 004-J/K 四邻接）。focused 5/5，007-Q 回归 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-038`。不改 ITEM-04。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-R2` 已 `ready / done / accepted`：Application `recordStageFromContext`（007-Z 五键 + 007-R 后四键 → 一次 007-R）。focused 5/5，007-R 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-052`。不改 007-R 六键。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-S` 已 `ready / done / accepted`：Application `finalizePreparationBinding`（无 callContext，一次已有 004-P 两 digest）。focused 5/5，007-R 回归 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-039`。不组装完整 binding。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-S2` 已 `ready / done / accepted`：Application 先 L2 再一次 007-S 六键。focused 4/4，007-S 5/5，007-L2 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-049`。不改 007-S。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-S3` 已 `ready / done / accepted`：Application `finalizePreparationBindingFromContext`（007-Z 五键 + 007-S 后四键 → 一次 007-S）。focused 5/5，007-S 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-053`。不改 007-S 六键。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-T` 已 `ready / done / accepted`：Application `writePreparedInputForPreparation`（无 callContext，一次已有 04-007-H）。focused 5/5，007-S 回归 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-040`。不重算 007-E，不包 recover/read。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-T2` 已 `ready / done / accepted`：Application `writePreparedInputFromContext`（007-Z 五键 + 007-T 后五键 → 一次 007-T 八键）。focused 5/5，007-T 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-056`。不改 007-T 八键。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-U` 已 `ready / done / accepted`：Application `recoverPreparedInputForPreparation`（无 callContext，一次已有 04-007-I）。focused 5/5，007-T 回归 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-041`。不读正文，不装配 007-E。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-U2` 已 `ready / done / accepted`：Application `recoverPreparedInputFromContext`（007-Z 五键 + 007-U 后两键 → 一次 007-U 五键）。focused 5/5，007-U 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-060`。不改 007-U 五键。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-AA` 已 `ready / done / accepted`：纯 Domain `verifyProductFunctionPreparationBindingInputResourceV1`（十一键 `inputResource` + 外层三 ref + 一次 007-E）。focused 6/6，007-E 6/6，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-061`。不实现完整 BindingV1。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-AB` 已 `ready / done / accepted`：纯 Domain `verifyProductFunctionPreparationBindingInputValidationV1`（007-AA + valid 十二键对账 bytes/fingerprint）。focused 6/6，007-AA 6/6，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-062`。不重算 WO-002 digest。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-AC` 已 `ready / done / accepted`：纯 Domain `verifyProductFunctionPreparationBindingPromptBuilderV1`（007-AB 五键 + `promptBuilder` → 一次 005 `compilePromptBuilderDescriptorV1`）。focused 5/5，007-AB 6/6，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-063`。不实现完整 BindingV1。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-AD` 已 `ready / done / accepted`：纯 Domain `verifyProductFunctionPreparationBindingFunctionContractRefsV1`（007-AC + 三 ref + same input/output 拒绝）。focused 5/5，007-AC 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-064`。不实现完整 BindingV1。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-AE` 已 `ready / done / accepted`：纯 Domain `verifyProductFunctionPreparationBindingFingerprintsV1`（007-AD + 三 fingerprint + `operationDeadlineDigest` 语法闸）。focused 5/5，007-AD 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-065`。不重算 007-D/K。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-AF` 已 `ready / done / accepted`：纯 Domain `verifyProductFunctionPreparationBindingOutputValidatorV1`（007-AE + 可选 `outputSemanticValidator` → 一次 001-C）。focused 6/6，007-AE 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-067`。不实现完整 BindingV1。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-AG` 已 `ready / done / accepted`：纯 Domain `verifyProductFunctionPreparationBindingBundleRefsV1`（007-AF + 两 bundle ref/digest，拒绝 same bundle）。focused 5/5，007-AF 6/6，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-068`。不打开 FrozenResourceReceipt。不得把 007 / 06-008 / 06-010 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-AH` 已 `ready / done / accepted`：纯 Domain `verifyProductFunctionPreparationBindingModelResolutionV1`（007-AG + 一次 `parseModelResolutionReceipt`，session/operation exact）。focused 5/5，007-AG 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-069`。不发明第二 ledger。不得把 007 / 06-008 / 06-010 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-AI` 已 `ready / done / accepted`：纯 Domain `verifyProductFunctionPreparationBindingSchemaKindV1`（007-AH + `schemaVersion===1` + `bindingKind==="product_function_v1"`）。focused 5/5，007-AH 5/5，007-AG 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-070`。不重算 digest。不得把 007 / 06-008 / 06-010 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-AJ` 已 `ready / done / accepted`：纯 Domain `verifyProductFunctionPreparationBindingClaimedDigestsV1`（007-AI + 三串 claimed digest 语法闸）。focused 5/5，007-AI 5/5，007-AH 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-071`。不重算 007-B/K/L。不得把 007 / 06-008 / 06-010 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-AK` 已 `ready / done / accepted`：纯 Domain `verifyProductFunctionPreparationBindingFreezeEntriesV1`（007-AJ + 声称 1+2 entries → 一次 06-005-C）。focused 5/5，007-AJ 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-072`。不打开 FrozenResourceReceipt。不得把 007 / 06-008 / 06-010 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-ORCH` 已 `ready / done / accepted`：source→public 映射 + Application `createProductFunctionPrepare` 组合 begin/freeze/write/model/finalize/inspect。focused 5/5，组合 4/4，architecture 绿。不是单函数微 WO。007 整页仍 blocked。不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-TERM` 已 `ready / done / accepted`：begin 后已知 deny 先 007-F 再一次 007-O，inspect 为 `failed`；未知 code 保留 prepared。组合 5/5，architecture 绿。007 整页仍 blocked。

`WO-ITEM-05-007-RESUME` 已 `ready / done / accepted`：inspect facts 已提交只 recover，从未提交 stage 接 ORCH 到 ready。function_frozen 后 resume 的 function freeze commit 仍为 1；ready 上 resume 零写。007 整页仍 blocked。不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-GATE` 已 `ready / done / accepted`：RESUME 控制序上每个未提交 stage 前一次 007-V。begin total=1 且 Clock 已过期 → `FUNCTION_TIMEOUT` + inspect failed，function freeze 仍为 1。007 整页仍 blocked。不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-BIND` 已 `ready / done / accepted`：finalize 走一次 007-S2/L2，ready 两 digest 等于同键装配；调用方 `bindingDigest` 为 extra-key。function freeze 仍为 1。007 整页仍 blocked。不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-COMPILE` 已 `ready / done / accepted`：一次 007-AK 投影冻结 BindingV1 own-key 闭集，不含 entries。focused 5/5，AK 5/5。007 整页仍 blocked。不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-PROJ` 已 `ready / done / accepted`：ready inspect facts + receipts → 一次 COMPILE。bundle 来自 facts，两 digest 来自 inspect.binding。007 / 008 / 04-011 整页仍 blocked。不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-PUT` 已 `ready / done / accepted`：BIND 接续后一次 L2 + COMPILE + 004-AC。inspect.binding.object 与 digest 对齐；function freeze=1。007 / 008 / 04-011 整页仍 blocked。

`WO-ITEM-05-007-HALT` 已 `ready / done / accepted`：prepared stage 一次 007-F + 007-X；之后 PUT 只读 `FUNCTION_CANCELLED`，function freeze 不增。007 / 008 / 04-011 整页仍 blocked。

`WO-ITEM-05-007-PIPE` 已 `ready / done / accepted`：ready inspect + `binding.object` 投影 `PreparedProductFunctionRunV1`。focused 6/6，HALT 4/4，PUT 5/5。同 Store 重启 handle 相等；halt 后不可投影。007 / 008 / 04-011 整页仍 blocked。不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007` 2026-08-19 leftover：Function persist / public prepare **不能冻** `ready/ready` 字母页。persist 已关；再包 PIPE 过薄；四键 public prepare 与 FX-015 整表仍缺外国事实。007 整页保持 `incomplete/blocked`。不得新建 `007-PUBLIC`。2026-08-24 leftover remaining unique：**KEEP_BLOCKED** 四键 public prepare（`requiredCapabilities` / BEH-002 / CTR-005 / metadata Port / FX-015 外国行）。禁止 `007-PUBLIC`。

`WO-ITEM-05-012` leftover remaining unique 现为 `ready / done`：type-only `ProductFunctionP0PartialV1`（prepare+run）来自已验收 `ProductFunctionPreparePort` / `ProductFunctionRunPort`。focused 6/6，isolated tsc allowlist，`ARCHITECTURE_VALID`。不 wrapping leftover-pin 为 command / `@prologue/sdk/function` / typed `T`。fixture `FX-ITEM-05-172` / `CTR-ITEM-05-172` / `BEH-ITEM-05-017`。禁止 `007-PUBLIC`。不得占用 `FX-ITEM-05-015`。012 整页仍 `incomplete / blocked`。不得把 007 / 008 / 009 / 010 / 013 / 04-011 整页标 ready。2026-08-24 leftover remaining unique：type-only 已关；typed command **KEEP_BLOCKED**。不得再冻同一 type surface。

`WO-ITEM-05-008-BEGIN` 已 `ready / done / accepted`：05 编排 004-AD/AE begin/release。focused 5/5，004-AE 6/6，PIPE 5/5。execute / join / resume 可观察。007 / 008 / 04-011 整页仍 blocked。不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-008-FENCE` 已 `ready / done / accepted`：05 编排 004-AF fence。focused 4/4，004-AF 7/7，008-BEGIN 5/5。不调 PromptBuilder。007 / 008 / 04-011 整页仍 blocked。不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-008-PROMPT` 已 `ready / done / accepted`：05 编排 004-AG recordPrompt 到 `prompt_persisted`。focused 5/5，004-AG 7/7，008-FENCE 4/4。不写正文，不调 PromptBuilder。007 / 008 / 04-011 整页仍 blocked。不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-008-WRITE` 已 `ready / done / accepted`：fence 后 inspect → 007-K write → 008-PROMPT record。focused 4/4，007-K 7/7，008-PROMPT 5/5。不发明 codec，不调 PromptBuilder。007 / 008 / 04-011 整页仍 blocked。不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-008-RECOVER` 已 `ready / done / accepted`：`prompt_persisted` 后 recover/read 同一正文。focused 4/4，008-WRITE 4/4，007-K 7/7。不 parse，不调 PromptBuilder。007 / 008 / 04-011 整页仍 blocked。不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-008-PARSE` 已 `ready / done / accepted`：recover bytes 后走 009-D parse。focused 4/4，008-WRITE 4/4，008-RECOVER 4/4，009-D 6/6。不调 PromptBuilder。007 / 008 / 04-011 整页仍 blocked。

`WO-ITEM-05-008-ENCODE` 已 `ready / done / accepted`：fence 后 009-D compile messages 再 008-WRITE。focused 5/5，008-PARSE 4/4，009-D 6/6。不调 PromptBuilder。007 / 008 / 04-011 整页仍 blocked。

`WO-ITEM-05-008-BUILD` 已 `ready / done / accepted`：fenced 上至多一次注入 builder；无 prompt 的新实例不重调。focused 5/5，ENCODE 5/5，FENCE 4/4。007 / 008 / 04-011 整页仍 blocked。

`WO-ITEM-05-008-ASSEMBLE` 已 `ready / done / accepted`：fence 后一次 build 再 encode 到 `prompt_persisted`。focused 5/5，BUILD 5/5，ENCODE 5/5。007 / 008 / 04-011 整页仍 blocked。

`WO-ITEM-05-008-RESOLVE` 已 `ready / done / accepted`：`prompt_persisted` 后 PARSE 再注入 009 resolve。focused 5/5，ASSEMBLE 5/5，PARSE 4/4。不发明 `resourceGuardSetDigest`。007 / 008 / 04-011 整页仍 blocked。

`WO-ITEM-05-008-RECEIPT` 已 `ready / done / accepted`：recover 后按 008 已写死预像算 `receiptDigest`。focused 5/5，RESOLVE 5/5，RECOVER 4/4。007 / 008 / 04-011 整页仍 blocked。

`WO-ITEM-05-008-FACT` 已 `ready / done / accepted`：inspect fence fingerprint + receipt core 按 008 已写死预像算 `promptFactDigest`。focused 5/5，RECEIPT 5/5。不改 004-AG。007 / 008 / 04-011 整页仍 blocked。

`WO-ITEM-05-008-PACKAGE` 已 `ready / done / accepted`：fence 后一次 assemble→resolve→receipt→fact。focused 5/5，四刀回归 20/20。write-time attemptRef 先 inspect 再 assemble。007 / 008 / 04-011 整页仍 blocked。

`WO-ITEM-05-008-POLICY` 已 `ready / done / accepted`：注入 010-C 三整数 + 空 tools 交出 closed policy。focused 5/5，PACKAGE 5/5。不发明 timeout 拆分。007 / 008 / 04-011 / 03-010 整页仍 blocked。

`WO-ITEM-05-008-PREFLIGHT` 已 `ready / done / accepted`：PACKAGE 再 POLICY。focused 6/6，PACKAGE 5/5，POLICY 5/5。非法 timeout 保留 prompt。007 / 008 / 04-011 / 03-010 整页仍 blocked。

`WO-ITEM-05-008-HANDLE` 已 `ready / done / accepted`：`prompt_persisted` 后 inspect 投影 same handle。focused 4/4，PREFLIGHT 6/6。不发明 result 正文。007 / 008 / 04-011 整页仍 blocked。

`WO-ITEM-03-010-D` 已 `ready / done / accepted`：existing-attempt ModelCall intent，新 Operation/Attempt 计数恒 0。focused 5/5，010-A 12/12。不调 transport。010 / 008 整页仍 blocked。

`WO-ITEM-05-008-ATTEMPT` 已 `ready / done / accepted`：HANDLE 后注入 010-D compile。focused 4/4，HANDLE 4/4，010-D 5/5。不调 dispatch。007 / 008 / 04-011 / 03-010 整页仍 blocked。

`WO-ITEM-05-008-READY` 已 `ready / done / accepted`：PREFLIGHT 再 ATTEMPT。focused 6/6，PREFLIGHT 6/6，ATTEMPT 4/4。不调 dispatch。007 / 008 / 04-011 / 03-010 整页仍 blocked。

`WO-ITEM-04-004-AH` 已 `ready / done / accepted`：`prompt_persisted` 后记下 existing-attempt 三键。focused 6/6，004-AG 7/7。不改 run.stage。04-011 / 008 / 03-010 整页仍 blocked。

`WO-ITEM-05-008-RECORD` 已 `ready / done / accepted`：008-READY 后再调 004-AH。focused 6/6，READY 6/6，004-AH 6/6。不调 dispatch。007 / 008 / 04-011 / 03-010 整页仍 blocked。

`WO-ITEM-05-008-CONFIRM` 已 `ready / done / accepted`：inspect 必须看到 durable `run.attempt` 三键。focused 4/4，RECORD 6/6，HANDLE 4/4。不调 dispatch。007 / 008 / 04-011 / 03-010 整页仍 blocked。

`WO-ITEM-05-008-SEAL` 已 `ready / done / accepted`：008-RECORD 后再 008-CONFIRM。focused 6/6，RECORD 6/6，CONFIRM 4/4。不调 dispatch。007 / 008 / 04-011 / 03-010 整页仍 blocked。

`WO-ITEM-03-010-E` 已 `ready / done / accepted`：existing-attempt 注入 adapter.prepare，Provider effect=0。focused 5/5，010-D 5/5。不调 Host / execute。010 / 012 / 008 整页仍 blocked。

`WO-ITEM-05-008-WIRE` 已 `ready / done / accepted`：CONFIRM 后再注入 010-E prepare。focused 4/4，CONFIRM 4/4，010-E 5/5。Provider effect=0。不调 execute / Host。007 / 008 / 04-011 / 03-010 整页仍 blocked。

`WO-ITEM-04-004-AI` 已 `ready / done / accepted`：`prompt_persisted` 后记下 `requestBodyDigest`。focused 6/6，004-AH 6/6。不改 run.stage。04-011 / 008 / 03-010 整页仍 blocked。

`WO-ITEM-05-008-STORE` 已 `ready / done / accepted`：008-WIRE 后再调 004-AI。focused 4/4，WIRE 4/4，004-AI 6/6。不调 execute / Host。007 / 008 / 04-011 / 03-010 整页仍 blocked。

`WO-ITEM-05-008-PROOF` 已 `ready / done / accepted`：inspect 必须看到 durable `run.request` 两键。focused 4/4，STORE 4/4，CONFIRM 4/4，WIRE 4/4，004-AI 6/6。不调 execute / Host。007 / 008 / 04-011 / 03-010 整页仍 blocked。

`WO-ITEM-05-008-CLOSE` 已 `ready / done / accepted`：008-STORE 后再 008-PROOF。focused 4/4，STORE 4/4，PROOF 4/4。不调 execute / Host。007 / 008 / 04-011 / 03-010 整页仍 blocked。

`WO-ITEM-03-012-A` 已 `ready / done / accepted`：Domain 编译 prepare 阶段 intent，`providerEffect=0`。focused 5/5，010-E 5/5。不调 Host / execute。012 / 010 / 008 整页仍 blocked。

`WO-ITEM-05-008-PREP` 已 `ready / done / accepted`：PROOF 后再注入 012-A compile。focused 4/4，PROOF 4/4，012-A 5/5。`providerEffect=0`。不调 Host / execute。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-PRIME` 已 `ready / done / accepted`：CLOSE 后再 PREP。focused 4/4，CLOSE 4/4，PREP 4/4。一次 persist 交出 handle + `phase=prepare`。`providerEffect=0`。不调 Host / execute。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-04-004-AJ` 已 `ready / done / accepted`：`prompt_persisted` 后记下 dispatch-prepare 两键。focused 6/6，004-AI 6/6。不改 run.stage。04-011 / 008 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-STAMP` 已 `ready / done / accepted`：008-PRIME 后再调 004-AJ。focused 4/4，PRIME 4/4，004-AJ 6/6。inspect `run.prepare` 两键。不调 Host / execute。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-SIGHT` 已 `ready / done / accepted`：inspect 必须看到 durable `run.prepare` 两键。focused 4/4，STAMP 4/4，PROOF 4/4。不调 Host / execute。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-LOCK` 已 `ready / done / accepted`：STAMP 后再 SIGHT。focused 4/4，STAMP 4/4，SIGHT 4/4。一次 persist 交出 handle + `run.prepare`。不调 Host / execute。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-03-012-B` 已 `ready / done / accepted`：注入 012-A compile 的 prepare Port。focused 5/5，012-A 5/5。不调 Host / execute。012 / 010 / 008 整页仍 blocked。

`WO-ITEM-05-008-HOOK` 已 `ready / done / accepted`：SIGHT 后再注入 012-B prepare Port。focused 4/4，SIGHT 4/4，012-B 5/5。`providerEffect=0`。不调 Host / execute。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-TIE` 已 `ready / done / accepted`：LOCK 后再 HOOK。focused 4/4，LOCK 4/4，HOOK 4/4。一次 persist 交出 handle + 官方 prepare Port。不调 Host / execute。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-QUIT` 已 `ready / done / accepted`：durable prepare 后再走已有 `cancel`。focused 4/4，TIE 4/4，SIGHT 4/4。execute=0。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-STOP` 已 `ready / done / accepted`：TIE 后再 QUIT。focused 4/4，TIE 4/4，QUIT 4/4。一次 persist 交出 cancelled handle。execute=0。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-FAIL` 已 `ready / done / accepted`：durable prepare 后再走已有 `failProductFunctionPreparation`。focused 4/4，STOP 4/4，SIGHT 4/4。execute=0。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-HALT` 已 `ready / done / accepted`：TIE 后再 FAIL。focused 4/4，TIE 4/4，FAIL 4/4。一次 persist 交出 failed handle。execute=0。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-ROUTE` 已 `ready / done / accepted`：SIGHT 后再注入 012-C。focused 4/4，SIGHT 4/4，012-C 6/6。两键交出 handle + P0 `routeKey`。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-SEAT` 已 `ready / done / accepted`：LOCK 后再 004-AK。focused 4/4，LOCK 4/4，004-AK 6/6。一次 persist 交出 handle + durable `run.route`。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-VIEW` 已 `ready / done / accepted`：inspect 必须看到 durable `run.route`。focused 4/4，SEAT 4/4，SIGHT 4/4。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-HOLD` 已 `ready / done / accepted`：SEAT 后再 VIEW。focused 4/4，SEAT 4/4，VIEW 4/4。一次 persist 交出 handle + 核验过的 `run.route`。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-PIN` 已 `ready / done / accepted`：VIEW 后再注入 012-C。focused 4/4，VIEW 4/4，012-C 6/6。用 durable `routeKey`。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-TACK` 已 `ready / done / accepted`：HOLD 后再 PIN。focused 4/4，HOLD 4/4，PIN 4/4。一次 persist 交出 handle + 官方 route Port。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-DROP` 已 `ready / done / accepted`：TACK 后再 FAIL。focused 4/4，TACK 4/4，FAIL 4/4。一次 persist 交出 failed handle。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-SLIP` 已 `ready / done / accepted`：TACK 后再 QUIT。focused 4/4，TACK 4/4，QUIT 4/4。一次 persist 交出 cancelled handle。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-AUTH` 已 `ready / done / accepted`：VIEW 后再注入 012-D。focused 4/4，VIEW 4/4，012-D 6/6。一键交出 `method=POST` 与 P0 `authScheme`。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-CLAMP` 已 `ready / done / accepted`：TACK 后再 004-AL。focused 4/4，TACK 4/4，004-AL 6/6。一次 persist 交出 handle + durable `run.auth`。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-LOOK` 已 `ready / done / accepted`：inspect 必须看到 durable `run.auth`。focused 4/4，CLAMP 4/4，VIEW 4/4。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-GRIP` 已 `ready / done / accepted`：CLAMP 后再 LOOK。focused 4/4，CLAMP 4/4，LOOK 4/4。一次 persist 交出 handle + 核验过的 `run.auth`。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-SNAP` 已 `ready / done / accepted`：GRIP 后再 FAIL。focused 4/4，GRIP 4/4，FAIL 4/4。一次 persist 交出 failed handle。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-SLIDE` 已 `ready / done / accepted`：GRIP 后再 QUIT。focused 4/4，GRIP 4/4，QUIT 4/4。一次 persist 交出 cancelled handle。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-PEG` 已 `ready / done / accepted`：LOOK 后再注入 012-D。focused 4/4，LOOK 4/4，012-D 6/6。官方 method/authScheme 必须等于 durable `run.auth`。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-RIVET` 已 `ready / done / accepted`：GRIP 后再 PEG。focused 4/4，GRIP 4/4，PEG 4/4。一次 persist 交出 handle + 官方 method/authScheme Port。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-CRACK` 已 `ready / done / accepted`：RIVET 后再 FAIL。focused 4/4，RIVET 4/4，FAIL 4/4。一次 persist 交出 failed handle。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-SPLIT` 已 `ready / done / accepted`：RIVET 后再 QUIT。focused 4/4，RIVET 4/4，QUIT 4/4。一次 persist 交出 cancelled handle。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-BAND` 已 `ready / done / accepted`：LOOK 后再注入 012-E。focused 4/4，LOOK 4/4，012-E 6/6。一键交出唯一 `content-type: application/json`。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-WRAP` 已 `ready / done / accepted`：CLAMP 后再 004-AM。focused 4/4，CLAMP 4/4，004-AM 6/6。一次 persist 写下唯一 `content-type: application/json`，inspect `run.header`。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-FACE` 已 `ready / done / accepted`：LOOK 后再投影 durable `run.header`。focused 4/4，WRAP 4/4，LOOK 4/4。一键交出唯一 `content-type: application/json`。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-FOLD` 已 `ready / done / accepted`：WRAP 后再 FACE。focused 4/4，WRAP 4/4，FACE 4/4。一次 persist 交出 handle + durable `run.header`。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-TEAR` 已 `ready / done / accepted`：FOLD 后再 FAIL。focused 4/4，FOLD 4/4，FAIL 4/4。一次 persist 交出 failed handle。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-RIP` 已 `ready / done / accepted`：FOLD 后再 QUIT。focused 4/4，FOLD 4/4，QUIT 4/4。一次 persist 交出 cancelled handle。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-HEM` 已 `ready / done / accepted`：FACE 后再注入 012-E。focused 4/4，FACE 4/4，012-E 6/6。官方 content-type 必须等于 durable `run.header`。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-SEAM` 已 `ready / done / accepted`：FOLD 后再 HEM。focused 4/4，FOLD 4/4，HEM 4/4。一次 persist 交出 handle + 官方 content-type Port。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-FRAY` 已 `ready / done / accepted`：SEAM 后再 FAIL。focused 4/4，SEAM 4/4，FAIL 4/4。一次 persist 交出 failed handle。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-SNAG` 已 `ready / done / accepted`：SEAM 后再 QUIT。focused 4/4，SEAM 4/4，QUIT 4/4。一次 persist 交出 cancelled handle。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-CITE` 已 `ready / done / accepted`：WRAP 后再 004-AN。focused 4/4，WRAP 4/4，004-AN 7/7。一次 persist 写下官方 012-E 闭集，inspect `run.profile`。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-PEEK` 已 `ready / done / accepted`：FACE 后再投影 durable `run.profile`。focused 4/4，CITE 4/4，FACE 4/4。一键交出官方 012-E 闭集。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-NOTE` 已 `ready / done / accepted`：CITE 后再 PEEK。focused 4/4，CITE 4/4，PEEK 4/4。一次 persist 交出 handle + durable `run.profile`。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-SCAN` 已 `ready / done / accepted`：NOTE 后再 FAIL。focused 4/4，NOTE 4/4，FAIL 4/4。一次 persist 交出 failed handle。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-CAST` 已 `ready / done / accepted`：NOTE 后再 QUIT。focused 4/4，NOTE 4/4，QUIT 4/4。一次 persist 交出 cancelled handle。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-LACE` 已 `ready / done / accepted`：PEEK 后再注入 012-E。focused 4/4，PEEK 4/4，012-E 6/6。官方七键必须等于 durable `run.profile`。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-STITCH` 已 `ready / done / accepted`：NOTE 后再 LACE。focused 4/4，NOTE 4/4，LACE 4/4。一次 persist 交出 handle + 官方七键。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-REND` 已 `ready / done / accepted`：STITCH 后再 FAIL。focused 4/4，STITCH 4/4，FAIL 4/4。一次 persist 交出 failed handle。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-YANK` 已 `ready / done / accepted`：STITCH 后再 QUIT。focused 4/4，STITCH 4/4，QUIT 4/4。一次 persist 交出 cancelled handle。execute=0。不发明 origin / digest。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-BIND` 已 `ready / done / accepted`：PEEK 后再 012-F。focused 4/4，PEEK 4/4，012-F 6/6。一键核验不透明 `profileRef`。execute=0。不把 origin / path 放进 JS。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-KNOT` 已 `ready / done / accepted`：NOTE 后再 BIND。focused 4/4，NOTE 4/4，BIND 4/4。一次 persist 交出 handle + 不透明 `profileRef`。execute=0。不把 origin / path 放进 JS。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-SLASH` 已 `ready / done / accepted`：KNOT 后再 FAIL。focused 4/4，KNOT 4/4，FAIL 4/4。一次 persist 交出 failed handle。execute=0。不把 origin / path 放进 JS。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-LOOSE` 已 `ready / done / accepted`：KNOT 后再 QUIT。focused 4/4，KNOT 4/4，QUIT 4/4。一次 persist 交出 cancelled handle。execute=0。不把 origin / path 放进 JS。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-DOCK` 已 `ready / done / accepted`：PEEK 后再 012-H。focused 4/4，PEEK 4/4，012-H 6/6。一键核验两阶段 prepare 的不透明 `profileRef`。execute 不可达。不把 origin / path 放进 JS。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-MOOR` 已 `ready / done / accepted`：NOTE 后再 DOCK。focused 4/4，NOTE 4/4，DOCK 4/4。一次 persist 交出 handle + 不透明 `profileRef`。execute=0。不把 origin / path 放进 JS。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-TWINE` 已 `ready / done / accepted`：MOOR 后再 FAIL。focused 4/4，MOOR 4/4，FAIL 4/4。一次 persist 交出 failed handle。execute=0。不把 origin / path 放进 JS。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-CLEAT` 已 `ready / done / accepted`：MOOR 后再 QUIT。focused 4/4，MOOR 4/4，QUIT 4/4。一次 persist 交出 cancelled handle。execute=0。不把 origin / path 放进 JS。不调 Host。007 / 008 / 04-011 / 03-012 整页仍 blocked。JS 侧两阶段 prepare 失败/取消孪生已收口。

`WO-ITEM-05-008-SPLICE` 已 `ready / done / accepted`：`BLOCK-05-008-05` 官方两阶段 prepare 消费半边。CONFIRM 后再注入整把 010-F。focused 7/7，CONFIRM 4/4，010-F 8/8。一次 prepare 交出 handle + `request + requestBodyDigest + profileRef`。`execute` 不可达。不调 Host / 发网。007 / 008 / 04-011 / 03-012 整页仍 blocked。[`WO-ITEM-03-010-G`](../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-G.md) 已 `done`。

`WO-ITEM-05-008-FUSE` 已 `ready / done / accepted`：`BLOCK-05-008-05` 官方 010 Port 消费半边。CONFIRM 后再注入整把 010-G。focused 8/8，CONFIRM 4/4，010-G 7/7，SPLICE 7/7。一次 prepare 交出 handle + `intent + request + requestBodyDigest + profileRef`。`execute` 不可达。不调 Host / 发网。007 / 008 / 04-011 / 03-012 整页仍 blocked。[`WO-ITEM-03-010-I`](../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-I.md) 已 `done`。

`WO-ITEM-05-008-WELD` 已 `ready / done / accepted`：`BLOCK-05-008-05` 官方 010 Port 012-E 闭集消费半边。CONFIRM 后再注入整把 010-I。focused 8/8，CONFIRM 4/4，010-I 7/7，FUSE 8/8。一次 prepare 交出 handle + `profile` 七键。`execute` 不可达。不调 Host / 发网。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-SEIZE` 已 `ready / done / accepted`：`BLOCK-05-008-05` 官方 010-I 与 durable 004-AN/004-AI 对账半边。PEEK 后再注入整把 010-I。focused 9/9，WELD 8/8，PEEK 4/4，010-I 7/7，LACE 4/4。一次 prepare 对账活七键和 digest 等于 durable。`execute` 不可达。不 persist。不调 Host / 发网。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-BELAY` 已 `ready / done / accepted`：`BLOCK-05-008-05` 官方 010-I 作为 digest + profile 唯一写入源半边。SEAL 后只 prepare 一次官方 010-I，再用它的 digest 和七键走已有 004-AI…004-AN。focused 10/10，WELD 8/8，SEIZE 9/9，STORE 4/4，CITE 4/4，010-I 7/7。inspect digest 和七键等于本次 010-I。`execute` 不可达。不 persist `profileRef`。不调 Host / 发网。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-ATTEST` 已 `ready / done / accepted`：`BLOCK-05-008-05` 官方 010-I 写入结果可只凭 Operation ref 核验半边。BELAY 后再 PEEK。focused 12/12，BELAY 10/10，PEEK 4/4，WELD 8/8，010-I 7/7。新 factory 不得再跑 010-I。`execute` 不可达。不 persist `profileRef`。不调 Host / 发网。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-ADMIT` 已 `ready / done / accepted`：`BLOCK-05-008-05` 官方 execute-intent 编译消费半边。PEEK 后再注入 010-J compile。focused 7/7，ATTEST 12/12，010-J 5/5，010-I 7/7。一次 compile 交出 `phase=execute`，digest 与七键原样。无 `execute()`。不 persist `profileRef`。不调 Host / 发网。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-APPLY` 已 `ready / done / accepted`：`BLOCK-05-008-05` 官方写入与 execute-intent 编译可由 SEAL 一次 persist 收口半边。ATTEST 后再 ADMIT。focused 7/7，ADMIT 7/7，ATTEST 12/12，010-J 5/5，010-I 7/7。SEAL 一次 persist 交出 `phase=execute`。无 `execute()`。不 persist `profileRef`。不调 Host / 发网。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-BOUND` 已 `ready / done / accepted`：APPLY 后再 004-AP。focused 8/8，APPLY 7/7，004-AP 8/8，010-K 6/6。SEAL 一次 persist 写出 durable `run.executeIntent`。无 `execute()`。不 persist `profileRef`。不调 Host / 发网。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-008-READ` 已 `ready / done / accepted`：`BLOCK-05-008-05` execute-intent 五键可只凭 Operation ref 核验半边。PEEK 后再核验 durable `run.executeIntent`。focused 5/5，BOUND 8/8，PEEK 4/4，004-AP 8/8。无 `execute()`。不 persist。不调 Host / 发网。007 / 008 / 04-011 / 03-012 整页仍 blocked。

`WO-ITEM-05-007-V` 已 `ready / done / accepted`：Application `checkDeadline`（无 callContext，一次已有 004-T 三键）。focused 5/5，007-U 回归 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-042`。不 persist total。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-V2` 已 `ready / done / accepted`：Application `checkDeadlineFromContext`（007-Z 五键 → expires-started → 一次 007-V）。focused 5/5，007-V 5/5，007-Z 6/6，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-051`。不改 007-V 三键。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-W` 已 `ready / done / accepted`：Application `assembleDeadline`（004-Y 三元组 + 007-D → `DeadlineV1`）。focused 5/5，007-D 6/6，007-V 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-043`。无 `callContext.signal`。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-X` 已 `ready / done / accepted`：Application `cancelPreparation`（无 signal，一次已有 `cancel()`）。focused 6/6，007-W 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-044`。不转发 `reasonCode`。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-Y` 已 `ready / done / accepted`：Application `projectCancelledSignal` 一次转发 004-AA。focused 5/5，004-AA 5/5，007-X 6/6，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-045`。不建 controller 登记，不装配 `callContext`。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

`WO-ITEM-05-007-Z` 已 `ready / done / accepted`：Application `mintPreparationContext`（007-W + 004-AB）。focused 6/6，007-W 5/5，`git diff --check` 0。review Blocker/P1=`0/0`。fixture `FX-ITEM-05-050`。无 phantom own key。不得把 007 整页标 ready，不得占用 `FX-ITEM-05-015`。

当前 handoff：WO-001～006均已accepted。WO-004 exact五文件已通过focused 30/30、冻结六门与独立复审；
ledger-first invalid rejection、summary 524288、active-only codec、24-case literal truth、10个真实behavior mutants、
same-key no-op replay与metadata/cross-link adversarial均闭合，没有新增产品Contract或扩大allowlist。
WO-005的attachment lifecycle与跨Item type owner已实现并accepted，第二次Sol final review=`ACCEPT`。
Descriptor compiler按可观察plain-target语义处理完全透明Proxy，并拒绝trap/unreadable或无法完成closed
own-data复制/验证的Proxy；不声称检测Proxy identity。ITEM-05只type-import ITEM-03 accepted
`ModelMessageInputV1`，不得复制message grammar，也不等待后置resource resolver/codec/fence。

WO-006 exact四文件已完成definition compiler、Admin/Port、Contract reference truth、错误/恢复、
embedded FX-014与direct gates；final Sol review=`ACCEPT`，第7.4节G1～G6全绿、focused `19/19`。
ITEM-03 `WO-ITEM-03-009-B`交付的唯一`StructuredMode` source与WO-004/005前置均已accepted；
WO-006现为`ready / done`。WO-007仍为`incomplete / blocked`，其他blocker不变。

WO-006-A已`done / accepted`：exact1只把accepted `function-admin.test.ts`两处dependency-position import改为exact static literal，保持fixture-first、19 titles、30 cases、18个真实executable mutants与production bytes不变；独立终验focused `19/19`、strict、aggregate architecture `ARCHITECTURE_VALID`与diff-check全绿，未修改scanner或其他Item。

WO-001-A已`ready / done / accepted`：`kernel/contract-schema.ts`是五个schema types的唯一declaration source，`function/domain/contract.ts`只type-import并显式type re-export以保持原source compatibility；exact3 focused `6/6`、strict、scoped architecture、whitespace与独立复审全绿。它已解锁ITEM-03 WO-001-B。

WO-002-A已`ready / done / accepted`：ITEM-05不新增requirement或architecture scope，在`kernel/canonical-json.ts`建立唯一同步、descriptor-safe、bounded CanonicalJson→fresh canonical UTF-8 bytes/value owner，并把Contract compiler与instance validator的private canonical JSON usage收敛到该owner。Adeptify迁移分类=`借鉴`、vendor copy=0；focused `9/9`、两个accepted consumer regression `15/15`、strict、owner/architecture与diff全绿，fresh Grok scoped review Blocker/P1/P2=`0/0/0`。ITEM-10 `BLOCK-10-002-01`已关闭。

WO-002-B已`ready / done / accepted`：`kernel/compiled-schema.ts#validateCompiledJsonSchemaOutputV1`；FX-017 encoder-bytes oracle；focused 7/7。已关闭 ITEM-27 `BLOCK-27-001-02`。

WO-002-C已`ready / done / accepted`：`validateJsonValueAgainstCompiledSchemaV1`；`CTR-ITEM-05-015` / `FX-ITEM-05-018`。focused 3/3、002/002-B regression 16/16、allowlist tsc 0。fresh review Blocker/P1=`0/0`。不复制 keyword engine，不改 007。ITEM-27 `BLOCK-27-003-04` 现可关闭；003 仍缺 factory/codec/`FX-ITEM-27-009`。

WO-006-B已`done / accepted`：exact2仅改`contract-admin.ts`与`function-admin.ts`，页面类型分别从同域Repository Port `list` ReturnType派生，不新建page owner、不导入Host；独立终验focused `49/49`、strict、scoped architecture与diff-check全绿。WO-006-C已`done / accepted`：ITEM-03 WO-009-C只steward语义Contract并docs-only delegated；本WO以唯一串行implementation owner原子交付exact5，kernel bytes与accepted 009-A/B declarations逐字一致（只改`ExactRef` import path），old source/path/shim/duplicate为0，runtime emission为0；独立终验focused `33/33`、strict、owner/architecture与diff-check全绿。

如果某行是 `incomplete`，打开对应 WO 会直接看到缺失的设计项；不要用实现代码替它补设计。

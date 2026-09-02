# WO-ITEM-05-008 Product Function run orchestration

> 本页同时保留 ACT-ITEM-05-008 历史父 Action 设计和已验收的最小安全纠偏。历史完整 run 目标仍为 `incomplete/blocked`；字母页 BEGIN～READ、Host execute leftover 与 detached execute snapshot correction 均保持 accepted。**不得**借本次验收新建航海词切片、wrapper、ledger、sink 或新状态，不得改变 public/Port/error/Effect 语义。

| 项目 | 值 |
|---|---|
| Item / Action | `ITEM-05` / `ACT-ITEM-05-008` |
| 设计状态 | `ready` |
| 执行状态 | `done` |
| 当前 correction 验收 | `accepted`；fresh review Blocker/P1/P2=`0/0/0` |
| 优先级 / Milestone | `P0` / `M2` |
| 当前基线 | ITEM-05 Contract / Behavior `1.0.0-rc.13` / CTR-ITEM-05-171 version `1` / 03-012十九键 Host execute Contract |
| 唯一 application owner | ACT-ITEM-05-008；只拥有 Product Function-specific run 编排与 pure run preimages |
| 当前领取范围 | detached execute snapshot 安全 correction；迁移分类 `借鉴`，Adeptify vendor copy `0` |
| 历史父 Action 状态 | `incomplete / blocked`；原完整 run、sink、finalizer、public 与 60/30 历史目标不因本 correction 解锁 |
| 已验收基线 | Host execute leftover `ready / done / accepted`（`0ad6f3f9`）；直接消费 008-READ 与 03-012 Host execute，均 `ready / done / accepted` |

## 0. 当前裁决与精确 blockers

**不可开始开发整页。** 独立切片 [`WO-ITEM-05-008-BEGIN`](./WO-ITEM-05-008-BEGIN.md) 只编排 004-AD/AE begin/release。独立切片 [`WO-ITEM-05-008-FENCE`](./WO-ITEM-05-008-FENCE.md) 只编排 004-AF fence。独立切片 [`WO-ITEM-05-008-PROMPT`](./WO-ITEM-05-008-PROMPT.md) 只编排 004-AG recordPrompt。独立切片 [`WO-ITEM-05-008-WRITE`](./WO-ITEM-05-008-WRITE.md) 编排 007-K 正文 write 再 record。独立切片 [`WO-ITEM-05-008-RECOVER`](./WO-ITEM-05-008-RECOVER.md) 只恢复已提交正文。独立切片 [`WO-ITEM-05-008-PARSE`](./WO-ITEM-05-008-PARSE.md) 把正文 parse 成 009-A messages。独立切片 [`WO-ITEM-05-008-ENCODE`](./WO-ITEM-05-008-ENCODE.md) 把 messages compile 后再 write。独立切片 [`WO-ITEM-05-008-BUILD`](./WO-ITEM-05-008-BUILD.md) 在 fence 后至多调用一次 builder。独立切片 [`WO-ITEM-05-008-ASSEMBLE`](./WO-ITEM-05-008-ASSEMBLE.md) 把 build 和 encode 编成一次 persist。独立切片 [`WO-ITEM-05-008-RESOLVE`](./WO-ITEM-05-008-RESOLVE.md) 在 `prompt_persisted` 后 PARSE 再注入 009 resolve。独立切片 [`WO-ITEM-05-008-RECEIPT`](./WO-ITEM-05-008-RECEIPT.md) 按 008 已写死预像算 `receiptDigest`。独立切片 [`WO-ITEM-05-008-FACT`](./WO-ITEM-05-008-FACT.md) 按 008 已写死预像算 `promptFactDigest`。独立切片 [`WO-ITEM-05-008-PACKAGE`](./WO-ITEM-05-008-PACKAGE.md) 把 assemble/resolve/receipt/fact 收成一次 persist。独立切片 [`WO-ITEM-05-008-POLICY`](./WO-ITEM-05-008-POLICY.md) 用 010-C 三整数交出空 tools policy。独立切片 [`WO-ITEM-05-008-PREFLIGHT`](./WO-ITEM-05-008-PREFLIGHT.md) 把 PACKAGE 和 POLICY 编成一次 persist。独立切片 [`WO-ITEM-05-008-HANDLE`](./WO-ITEM-05-008-HANDLE.md) 投影 same handle。独立切片 [`WO-ITEM-03-010-D`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-D.md) 编译 existing-attempt intent。独立切片 [`WO-ITEM-05-008-ATTEMPT`](./WO-ITEM-05-008-ATTEMPT.md) 在 `prompt_persisted` 后注入 010-D。独立切片 [`WO-ITEM-05-008-READY`](./WO-ITEM-05-008-READY.md) 把 PREFLIGHT 和 ATTEMPT 编成一次 persist。独立切片 [`WO-ITEM-04-004-AH`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AH.md) 记下 existing-attempt 三键。独立切片 [`WO-ITEM-05-008-RECORD`](./WO-ITEM-05-008-RECORD.md) 编排 004-AH 把 existing-attempt 三键写成 durable fact。独立切片 [`WO-ITEM-05-008-CONFIRM`](./WO-ITEM-05-008-CONFIRM.md) 投影 handle 且必须带 `run.attempt`。独立切片 [`WO-ITEM-05-008-SEAL`](./WO-ITEM-05-008-SEAL.md) 把 RECORD 和 CONFIRM 编成一次 persist。独立切片 [`WO-ITEM-03-010-E`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-E.md) 注入 adapter.prepare 且 Provider effect=0。独立切片 [`WO-ITEM-05-008-WIRE`](./WO-ITEM-05-008-WIRE.md) 编排 010-E。独立切片 [`WO-ITEM-04-004-AI`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AI.md) 记下 `requestBodyDigest`。独立切片 [`WO-ITEM-05-008-STORE`](./WO-ITEM-05-008-STORE.md) 编排 004-AI。独立切片 [`WO-ITEM-05-008-PROOF`](./WO-ITEM-05-008-PROOF.md) 投影 handle 且必须带 `run.request`。独立切片 [`WO-ITEM-05-008-CLOSE`](./WO-ITEM-05-008-CLOSE.md) 把 STORE 和 PROOF 编成一次 persist。独立切片 [`WO-ITEM-03-012-A`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-A.md) 编译 prepare 阶段 intent。独立切片 [`WO-ITEM-05-008-PREP`](./WO-ITEM-05-008-PREP.md) 编排 012-A。独立切片 [`WO-ITEM-05-008-PRIME`](./WO-ITEM-05-008-PRIME.md) 把 CLOSE 和 PREP 编成一次 persist。独立切片 [`WO-ITEM-04-004-AJ`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AJ.md) 记下 dispatch-prepare 两键。独立切片 [`WO-ITEM-05-008-STAMP`](./WO-ITEM-05-008-STAMP.md) 编排 004-AJ。独立切片 [`WO-ITEM-05-008-SIGHT`](./WO-ITEM-05-008-SIGHT.md) 投影 handle 且必须带 `run.prepare`。独立切片 [`WO-ITEM-05-008-LOCK`](./WO-ITEM-05-008-LOCK.md) 把 STAMP 和 SIGHT 编成一次 persist。独立切片 [`WO-ITEM-03-012-B`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-B.md) 交付不调 Host 的 prepare Port。独立切片 [`WO-ITEM-05-008-HOOK`](./WO-ITEM-05-008-HOOK.md) 编排 012-B。独立切片 [`WO-ITEM-05-008-TIE`](./WO-ITEM-05-008-TIE.md) 把 LOCK 和 HOOK 编成一次 persist。独立切片 [`WO-ITEM-05-008-QUIT`](./WO-ITEM-05-008-QUIT.md) 在 durable prepare 后走已有 cancel。独立切片 [`WO-ITEM-05-008-STOP`](./WO-ITEM-05-008-STOP.md) 把 TIE 和 QUIT 编成一次 persist。独立切片 [`WO-ITEM-05-008-FAIL`](./WO-ITEM-05-008-FAIL.md) 在 durable prepare 后走已有 fail-preparation。独立切片 [`WO-ITEM-05-008-HALT`](./WO-ITEM-05-008-HALT.md) 把 TIE 和 FAIL 编成一次 persist。独立切片 [`WO-ITEM-03-012-C`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-C.md) 只收 P0 `routeKey`，不发明 origin / digest / Host。独立切片 [`WO-ITEM-05-008-ROUTE`](./WO-ITEM-05-008-ROUTE.md) 编排 012-C。独立切片 [`WO-ITEM-04-004-AK`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AK.md) 记下 P0 routeKey。独立切片 [`WO-ITEM-05-008-SEAT`](./WO-ITEM-05-008-SEAT.md) 编排 004-AK。独立切片 [`WO-ITEM-05-008-VIEW`](./WO-ITEM-05-008-VIEW.md) 投影 handle 且必须带 `run.route`。独立切片 [`WO-ITEM-05-008-HOLD`](./WO-ITEM-05-008-HOLD.md) 把 SEAT 和 VIEW 编成一次 persist。独立切片 [`WO-ITEM-05-008-PIN`](./WO-ITEM-05-008-PIN.md) 编排 012-C 用 durable routeKey。独立切片 [`WO-ITEM-05-008-TACK`](./WO-ITEM-05-008-TACK.md) 把 HOLD 和 PIN 编成一次 persist。独立切片 [`WO-ITEM-05-008-DROP`](./WO-ITEM-05-008-DROP.md) 把 TACK 和 FAIL 编成一次 persist。独立切片 [`WO-ITEM-05-008-SLIP`](./WO-ITEM-05-008-SLIP.md) 把 TACK 和 QUIT 编成一次 persist。独立切片 [`WO-ITEM-03-012-D`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-D.md) 只收已冻 method/authScheme。独立切片 [`WO-ITEM-05-008-AUTH`](./WO-ITEM-05-008-AUTH.md) 编排 012-D。独立切片 [`WO-ITEM-04-004-AL`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AL.md) 记下 P0 method/authScheme。独立切片 [`WO-ITEM-05-008-CLAMP`](./WO-ITEM-05-008-CLAMP.md) 编排 004-AL。独立切片 [`WO-ITEM-05-008-LOOK`](./WO-ITEM-05-008-LOOK.md) 投影 handle 且必须带 `run.auth`。独立切片 [`WO-ITEM-05-008-GRIP`](./WO-ITEM-05-008-GRIP.md) 把 CLAMP 和 LOOK 编成一次 persist。独立切片 [`WO-ITEM-05-008-SNAP`](./WO-ITEM-05-008-SNAP.md) 把 GRIP 和 FAIL 编成一次 persist。独立切片 [`WO-ITEM-05-008-SLIDE`](./WO-ITEM-05-008-SLIDE.md) 把 GRIP 和 QUIT 编成一次 persist。独立切片 [`WO-ITEM-05-008-PEG`](./WO-ITEM-05-008-PEG.md) 编排 012-D 且必须匹配 durable `run.auth`。独立切片 [`WO-ITEM-05-008-RIVET`](./WO-ITEM-05-008-RIVET.md) 把 GRIP 和 PEG 编成一次 persist。独立切片 [`WO-ITEM-05-008-CRACK`](./WO-ITEM-05-008-CRACK.md) 把 RIVET 和 FAIL 编成一次 persist。独立切片 [`WO-ITEM-05-008-SPLIT`](./WO-ITEM-05-008-SPLIT.md) 把 RIVET 和 QUIT 编成一次 persist。独立切片 [`WO-ITEM-03-012-E`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-E.md) 只收已冻 content-type。独立切片 [`WO-ITEM-05-008-BAND`](./WO-ITEM-05-008-BAND.md) 编排 012-E。独立切片 [`WO-ITEM-04-004-AM`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AM.md) 记下 P0 content-type。独立切片 [`WO-ITEM-05-008-WRAP`](./WO-ITEM-05-008-WRAP.md) 编排 004-AM。独立切片 [`WO-ITEM-05-008-FACE`](./WO-ITEM-05-008-FACE.md) 投影 handle 且必须带 `run.header`。独立切片 [`WO-ITEM-05-008-FOLD`](./WO-ITEM-05-008-FOLD.md) 把 WRAP 和 FACE 编成一次 persist。独立切片 [`WO-ITEM-05-008-TEAR`](./WO-ITEM-05-008-TEAR.md) 把 FOLD 和 FAIL 编成一次 persist。独立切片 [`WO-ITEM-05-008-RIP`](./WO-ITEM-05-008-RIP.md) 把 FOLD 和 QUIT 编成一次 persist。独立切片 [`WO-ITEM-05-008-HEM`](./WO-ITEM-05-008-HEM.md) 编排 012-E 且必须匹配 durable `run.header`。独立切片 [`WO-ITEM-05-008-SEAM`](./WO-ITEM-05-008-SEAM.md) 把 FOLD 和 HEM 编成一次 persist。独立切片 [`WO-ITEM-05-008-FRAY`](./WO-ITEM-05-008-FRAY.md) 把 SEAM 和 FAIL 编成一次 persist。独立切片 [`WO-ITEM-05-008-SNAG`](./WO-ITEM-05-008-SNAG.md) 把 SEAM 和 QUIT 编成一次 persist。独立切片 [`WO-ITEM-04-004-AN`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AN.md) 记下官方 012-E 闭集。独立切片 [`WO-ITEM-05-008-CITE`](./WO-ITEM-05-008-CITE.md) 编排 004-AN。独立切片 [`WO-ITEM-05-008-PEEK`](./WO-ITEM-05-008-PEEK.md) 投影 handle 且必须带 `run.profile`。独立切片 [`WO-ITEM-05-008-NOTE`](./WO-ITEM-05-008-NOTE.md) 把 CITE 和 PEEK 编成一次 persist。独立切片 [`WO-ITEM-05-008-SCAN`](./WO-ITEM-05-008-SCAN.md) 把 NOTE 和 FAIL 编成一次 persist。独立切片 [`WO-ITEM-05-008-CAST`](./WO-ITEM-05-008-CAST.md) 把 NOTE 和 QUIT 编成一次 persist。独立切片 [`WO-ITEM-05-008-LACE`](./WO-ITEM-05-008-LACE.md) 编排 012-E 且必须匹配 durable `run.profile`。独立切片 [`WO-ITEM-05-008-STITCH`](./WO-ITEM-05-008-STITCH.md) 把 NOTE 和 LACE 编成一次 persist。独立切片 [`WO-ITEM-05-008-REND`](./WO-ITEM-05-008-REND.md) 把 STITCH 和 FAIL 编成一次 persist。独立切片 [`WO-ITEM-05-008-YANK`](./WO-ITEM-05-008-YANK.md) 把 STITCH 和 QUIT 编成一次 persist。独立切片 [`WO-ITEM-03-012-F`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-F.md) 冻 Host-owned P0 profileRef。独立切片 [`WO-ITEM-05-008-BIND`](./WO-ITEM-05-008-BIND.md) 编排 012-F 且必须匹配 opaque `profileRef`。独立切片 [`WO-ITEM-05-008-KNOT`](./WO-ITEM-05-008-KNOT.md) 把 NOTE 和 BIND 编成一次 persist。独立切片 [`WO-ITEM-05-008-SLASH`](./WO-ITEM-05-008-SLASH.md) 把 KNOT 和 FAIL 编成一次 persist。独立切片 [`WO-ITEM-05-008-LOOSE`](./WO-ITEM-05-008-LOOSE.md) 把 KNOT 和 QUIT 编成一次 persist。独立切片 [`WO-ITEM-05-008-DOCK`](./WO-ITEM-05-008-DOCK.md) 编排 012-H 且必须匹配 opaque `profileRef`。独立切片 [`WO-ITEM-05-008-MOOR`](./WO-ITEM-05-008-MOOR.md) 把 NOTE 和 DOCK 编成一次 persist。独立切片 [`WO-ITEM-05-008-TWINE`](./WO-ITEM-05-008-TWINE.md) 把 MOOR 和 FAIL 编成一次 persist。独立切片 [`WO-ITEM-05-008-CLEAT`](./WO-ITEM-05-008-CLEAT.md) 把 MOOR 和 QUIT 编成一次 persist。独立切片 [`WO-ITEM-05-008-SPLICE`](./WO-ITEM-05-008-SPLICE.md) 已验收：CONFIRM 后再注入整把 010-F。独立切片 [`WO-ITEM-03-010-G`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-G.md) 已验收：010-D 后再整把 010-F。独立切片 [`WO-ITEM-05-008-FUSE`](./WO-ITEM-05-008-FUSE.md) 已验收：CONFIRM 后再注入整把 010-G。独立切片 [`WO-ITEM-03-010-I`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-I.md) 已验收：010-G 后再外层 012-H。独立切片 [`WO-ITEM-05-008-WELD`](./WO-ITEM-05-008-WELD.md) 已验收：CONFIRM 后再注入整把 010-I。独立切片 [`WO-ITEM-05-008-SEIZE`](./WO-ITEM-05-008-SEIZE.md) 已验收：PEEK 后再注入整把 010-I 并对账 durable。独立切片 [`WO-ITEM-05-008-BELAY`](./WO-ITEM-05-008-BELAY.md) 已验收：SEAL 后只 prepare 一次官方 010-I，再用它的 digest 和七键走已有 004-AI…004-AN。独立切片 [`WO-ITEM-05-008-ATTEST`](./WO-ITEM-05-008-ATTEST.md) 已验收：BELAY 后再 PEEK，只凭 Operation ref 核验官方写入。独立切片 [`WO-ITEM-03-010-J`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-J.md) 已验收：只编译 existing-attempt execute-intent 闭集。独立切片 [`WO-ITEM-05-008-ADMIT`](./WO-ITEM-05-008-ADMIT.md) 已验收：PEEK 后再注入 010-J compile。独立切片 [`WO-ITEM-05-008-APPLY`](./WO-ITEM-05-008-APPLY.md) 已验收：ATTEST 后再 ADMIT，SEAL 一次 persist 交出 `phase=execute`。独立切片 [`WO-ITEM-03-010-K`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-010-K.md) 已验收：execute-intent 绑定 timeout 三界与 Attempt 身份。独立切片 [`WO-ITEM-04-004-AP`](../../ITEM-04-session-operation-resource/work-orders/WO-ITEM-04-004-AP.md) 已验收：010-K 五键写成 durable `run.executeIntent`。独立切片 [`WO-ITEM-05-008-BOUND`](./WO-ITEM-05-008-BOUND.md) 已验收：APPLY 后再 004-AP。独立切片 [`WO-ITEM-05-008-READ`](./WO-ITEM-05-008-READ.md) 已验收：只凭 Operation ref 核验 durable `run.executeIntent`。本 Action 不是“再创建一次 ModelCall”。它必须消费 WO-007 已经持久化的同一 Product Function Operation、同一 prepared Attempt 与 exact preparation binding，完成一次 run command、PromptBuilder、canonical Model input、既有 Attempt 的 ModelCall dispatch、output finalization 与同一 handle handoff。任何新建 ModelCall Operation / Attempt 的实现都会破坏 F-02、BEH-001、BEH-005 与 ITEM-04 single-writer 边界。

下列 blockers 只描述历史完整父 Action 的 source / Contract 缺口；实现者不得用 cast、callback retry、第二 resource row 或近似 Port 补猜。`run-function.ts` 的 closed parser 可继续使用不跨调用保存状态的短生命周期 `Map` / `Set`；禁止的是 retained process state、第二事实源与跨调用缓存，不是解析容器本身。

| ID | exact gap | 唯一 owner | 最小上游修订与 exact unlock |
|---|---|---|---|
| `BLOCK-05-008-01` | Plan 只列 application/test 两文件，漏掉 pure run binding、type-only Port、closed fixture；direct predecessors 只写 ACT-007 与 broad CTR，未列 ACT-003/005/006、ITEM-03/04/06 的真实 source | ITEM-05 Plan / ACT-008 owner | 接受第 3.3、6.5、7.1 节五文件 allowlist、`FX-ITEM-05-005` closed schema 与 direct prerequisite graph；Plan action/fixture/validation 表和本页逐字一致 |
| `BLOCK-05-008-02` | CTR-ITEM-05-005 的 public `run` 没有 `schemaVersion`；`ProductFunctionResult`、stable errors、prompt/output/result preimages和 post-begin rejection policy均未冻结，并与 WO-007 V1 preparation binding drift | ITEM-05 CTR-005 / shared public error owner | 接受第 4.1、4.8、5.1～5.4 节；同步 Contract/Behavior、command schema与后继 WO-010/012/013；public/runtime shape byte-equivalent |
| `BLOCK-05-008-03` | WO-007 只是 conditional design；当前 ITEM-04 aggregate不能按 Operation ref inspect `product_function_v1` ready binding，真实 source和 prepared input reader均不存在 | ITEM-04 CTR-002/005 + WO-007 owner | WO-007 blockers 全关；`ProductFunctionPreparationBindingV1`、`ProductFunctionOperationPreparationPort.inspect`、`PreparedInputResourcePort.read`和真实 source accepted；restart只凭 Operation ref重建，不能相信 caller receipt |
| `BLOCK-05-008-04` | ITEM-04 没有“在现有 prepared Operation / Attempt 上 begin run”的 new/join/terminal/reconcile outcome、worker lease、builder stage、pre-dispatch fail、typed handle与 CAS revision | ITEM-04 Operation aggregate / WO-004 owner；ITEM-05只定义 consumer projection | 接受第 3.4、4.4～4.6 节 `ProductFunctionOperationRunPort` 或 byte-equivalent seam；它不得创建第二 Operation/Attempt，且每 edge 是同一 aggregate 的 single CAS。**`run_reserved` begin CAS 半边已由 `WO-ITEM-04-004-AD` 关闭**。**process-local execute/join/resume 半边已由 `WO-ITEM-04-004-AE` 关闭**。**builder-invocation fence CAS 半边已由 `WO-ITEM-04-004-AF` 关闭**。**prompt fact persist 半边已由 `WO-ITEM-04-004-AG` 关闭**。**`prompt_persisted` 编排半边已由 `WO-ITEM-05-008-PROMPT` 关闭**。**prompt-intent body writer 半边已由 `WO-ITEM-04-007-K` 关闭**。**fenced write+record 编排半边已由 `WO-ITEM-05-008-WRITE` 关闭**。**prompt body recover 半边已由 `WO-ITEM-05-008-RECOVER` 关闭**。**intent codec 半边已由 `WO-ITEM-03-009-D` 关闭**。**prompt parse 编排半边已由 `WO-ITEM-05-008-PARSE` 关闭**。**messages encode 编排半边已由 `WO-ITEM-05-008-ENCODE` 关闭**。**PromptBuilder at-most-once 半边已由 `WO-ITEM-05-008-BUILD` 关闭**。**builder→encode 编排半边已由 `WO-ITEM-05-008-ASSEMBLE` 关闭**。**prompt → 009 resolve 半边已由 `WO-ITEM-05-008-RESOLVE` 关闭**。**prompt-intent receiptDigest 半边已由 `WO-ITEM-05-008-RECEIPT` 关闭**。**promptFactDigest 半边已由 `WO-ITEM-05-008-FACT` 关闭**。**prompt 一次收口半边已由 `WO-ITEM-05-008-PACKAGE` 关闭**。**空 tools policy 半边已由 `WO-ITEM-05-008-POLICY` 关闭**。**prompt+policy 预检半边已由 `WO-ITEM-05-008-PREFLIGHT` 关闭**。**same handle 投影半边已由 `WO-ITEM-05-008-HANDLE` 关闭**。**existing-attempt intent 半边已由 `WO-ITEM-03-010-D` 关闭**。**008 existing-attempt 编排半边已由 `WO-ITEM-05-008-ATTEMPT` 关闭**。**preflight+attempt 一次 persist 半边已由 `WO-ITEM-05-008-READY` 关闭**。**existing-attempt persist 半边已由 `WO-ITEM-04-004-AH` 关闭**。**008 existing-attempt record 半边已由 `WO-ITEM-05-008-RECORD` 关闭**。**durable attempt handle 半边已由 `WO-ITEM-05-008-CONFIRM` 关闭**。**handle+attempt 一次 persist 半边已由 `WO-ITEM-05-008-SEAL` 关闭**。**existing-attempt adapter.prepare 半边已由 `WO-ITEM-03-010-E` 关闭**。**008 wire prepare 编排半边已由 `WO-ITEM-05-008-WIRE` 关闭**。**prepared-request persist 半边已由 `WO-ITEM-04-004-AI` 关闭**。**008 request persist 编排半边已由 `WO-ITEM-05-008-STORE` 关闭**。**durable request handle 半边已由 `WO-ITEM-05-008-PROOF` 关闭**。**handle+request 一次 persist 半边已由 `WO-ITEM-05-008-CLOSE` 关闭**。**dispatch prepare intent 半边已由 `WO-ITEM-03-012-A` 关闭**。**008 prepare 编排半边已由 `WO-ITEM-05-008-PREP` 关闭**。**handle+prepare 一次 persist 半边已由 `WO-ITEM-05-008-PRIME` 关闭**。**dispatch-prepare persist 半边已由 `WO-ITEM-04-004-AJ` 关闭**。**008 dispatch-prepare 编排半边已由 `WO-ITEM-05-008-STAMP` 关闭**。**durable prepare handle 半边已由 `WO-ITEM-05-008-SIGHT` 关闭**。**handle+prepare 一次 persist 半边已由 `WO-ITEM-05-008-LOCK` 关闭**。**012 prepare Port 半边已由 `WO-ITEM-03-012-B` 关闭**。**008 prepare Port 编排半边已由 `WO-ITEM-05-008-HOOK` 关闭**。**handle+Port 一次 persist 半边已由 `WO-ITEM-05-008-TIE` 关闭**。**durable prepare 后 cancel 半边已由 `WO-ITEM-05-008-QUIT` 关闭**。**prepare 后一次 cancel persist 半边已由 `WO-ITEM-05-008-STOP` 关闭**。**durable prepare 后 fail 半边已由 `WO-ITEM-05-008-FAIL` 关闭**。**prepare 后一次 fail persist 半边已由 `WO-ITEM-05-008-HALT` 关闭**。**P0 routeKey 半边已由 `WO-ITEM-03-012-C` 关闭**。**008 route 编排半边已由 `WO-ITEM-05-008-ROUTE` 关闭**。**P0 route persist 半边已由 `WO-ITEM-04-004-AK` 关闭**。**008 route persist 编排半边已由 `WO-ITEM-05-008-SEAT` 关闭**。**durable route handle 半边已由 `WO-ITEM-05-008-VIEW` 关闭**。**handle+route 一次 persist 半边已由 `WO-ITEM-05-008-HOLD` 关闭**。**008 durable route Port 编排半边已由 `WO-ITEM-05-008-PIN` 关闭**。**handle+Port 一次 persist 半边已由 `WO-ITEM-05-008-TACK` 关闭**。**durable route 后 fail persist 半边已由 `WO-ITEM-05-008-DROP` 关闭**。**durable route 后 cancel persist 半边已由 `WO-ITEM-05-008-SLIP` 关闭**。**P0 method/authScheme 半边已由 `WO-ITEM-03-012-D` 关闭**；dispatch / 008 整页仍 open |
| `BLOCK-05-008-05` | ITEM-03 WO-010 的唯一 candidate `prepareOrReplay` 会新建 `model_call` Operation 与 Attempt；没有在 existing Product Function Attempt 上运行同一 ModelCall reducer/transport/output sink的入口 | ITEM-03 ACT-010 + ITEM-04 fence owner | **官方两阶段 prepare 消费半边已由 `WO-ITEM-05-008-SPLICE` 关闭**。**prepare 收口半边已由 `WO-ITEM-03-010-G` 关闭**。**官方 010 Port 消费半边已由 `WO-ITEM-05-008-FUSE` 关闭**。**官方 010 Port 012-E 闭集消费半边已由 `WO-ITEM-05-008-WELD` 关闭**。**官方 010-I 与 durable 004-AN/004-AI 对账半边已由 `WO-ITEM-05-008-SEIZE` 关闭**。**官方 010-I 作为 digest + profile 唯一写入源半边已由 `WO-ITEM-05-008-BELAY` 关闭**。**官方 010-I 写入结果可只凭 Operation ref 核验半边已由 `WO-ITEM-05-008-ATTEST` 关闭**。**execute-intent 编译半边已由 `WO-ITEM-03-010-J` 关闭**。**官方 execute-intent 编译消费半边已由 `WO-ITEM-05-008-ADMIT` 关闭**。**官方写入与 execute-intent 编译可由 SEAL 一次 persist 收口半边已由 `WO-ITEM-05-008-APPLY` 关闭**。**execute-intent 绑定 timeout 三界与 existing-attempt 身份半边已由 `WO-ITEM-03-010-K` 关闭**。**execute-intent 五键可 durable 半边已由 `WO-ITEM-04-004-AP` 关闭**。**execute-intent 五键可由 SEAL 一次 persist 写成 durable 半边已由 `WO-ITEM-05-008-BOUND` 关闭**。**execute-intent 五键可只凭 Operation ref 核验半边已由 `WO-ITEM-05-008-READ` 关闭**：PEEK 后再核验 durable `run.executeIntent`。JS execute-intent 编译 / 绑定 / durable / Operation-ref 核验半边已停。**execute → consume+ambiguous 半边已由 [`012-V`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012-V.md) 关闭**（仍 `SEND_CLOSED`；`dispatching_ambiguous` 不是 `runPreparedAttempt` 三态）。剩余缺口是三态 / sink / live write / `12-005` per-touch。见本节 leftover。不得再拆 008 航海词孪生，不得建 Host-private 表，不得占用 `010-H` / `012-G` / `004-AO`，不得让 JS `execute()` 可达外呼，不得把 `007` / `008` / `04-011` / `03-010` / `03-012` / `12-005` 整页标 ready |
| `BLOCK-05-008-06` | arbitrary App PromptBuilder closure不具备可证明 purity。当前无 durable pre-invocation fence；crash在 callback开始后、output持久化前会迫使 retry重复调用，和 BEH-005“same key builder count不增”矛盾 | ITEM-04 run aggregate stage owner + ITEM-05 CTR-003/005 behavior owner | 接受第 4.5/6.2 节 `builder_invocation_fenced`：fence后 callback最多调用一次；若无 durable prompt fact即崩溃，进入 reconciliation且绝不自动重调。若产品选择可重调，必须先把 callback purity/idempotency改为显式 public Contract，不能靠 Mock 假设 |
| `BLOCK-05-008-07` | PromptBuilder output只在JS stack；ITEM-03 WO-009没有 closed `ModelMessageInputV1` intent codec/bytes receipt。**`product_function_prompt_intent` body write/recover/read 半边已由 `WO-ITEM-04-007-K` 关闭**。**`ModelMessageInputV1` intent codec 半边已由 `WO-ITEM-03-009-D` 关闭**。**receiptDigest 半边已由 `WO-ITEM-05-008-RECEIPT` 关闭**。**promptFactDigest 半边已由 `WO-ITEM-05-008-FACT` 关闭**；dispatch 仍 open | ITEM-03 ACT-009 owns message grammar/codec；ITEM-04 ACT-007 owns resource bytes；ACT-008 only composes | 接受第 3.6/4.5 节 durable prompt-intent Port：ITEM-03唯一 encode/decode/fingerprint，ITEM-04唯一 write/read/receipt；prompt fact提交后 restart callback calls=0，bytes/ref/digest drift fail closed |
| `BLOCK-05-008-08` | Function定义只有 `modelTotalMs`，而 ITEM-03 ModelCall需要 connect/idle/total；现有范围也不兼容。Builder/validator phase没有 trusted Clock wake-up/AbortSignal arbiter，JS timer不能证明 timeout | ITEM-05 CTR-004/005 + ITEM-02 Clock + ITEM-04 deadline + ITEM-03 timeout owner | 接受第 4.2/4.3/6.1 节 exact six-field timeout schema与 `ProductFunctionPhaseDeadlinePort`；无 clamp/default/`Date`/sleep。Clock wait只能唤醒，terminal由 aggregate CAS裁决 |
| `BLOCK-05-008-09` | Function/Contract frozen decisions、Contract active-use guard与delete race未能和 ITEM-04 dispatch fence同事务提交；当前 WO-006明确没有 exact Port | ITEM-05 WO-006 relation transaction + ITEM-06 WO-005 decision + ITEM-04 fence Host transaction | 接受第 3.5/4.7 节 guard set：dispatch transaction原子复验 Function、两个 Contract current-row guards并建立 Contract active-use guard；terminal proof同事务释放，unknown/reconcile不释放 |
| `BLOCK-05-008-10` | Model resolution receipt存在candidate，但 `resolveForDispatch` / provider attachment lease / actual record guard仍未accepted；candidate只返回 guard digest，ITEM-04无法真实复验row | ITEM-03 WO-008 + ITEM-06 WO-005 + ITEM-04 fence | `ModelResolutionUseLeaseV1`提供 actual opaque guard capability或完整 accepted guard value；same fence复验；existing fence调用 resolve/adapter/authorize 0；WO-008 design/source accepted |
| `BLOCK-05-008-11` | PromptBuilder/semantic validator lifecycle仍 conditional；shared types仍是object methods。validator在post-dispatch crash后旧process lease丢失，新Runtime exact reattach是否可继续validation没有单一语义 | ITEM-05 WO-003/005 + CTR-002/003/005 + ITEM-03 output recovery owner | callable descriptor/lifecycle source accepted；第 4.6/6.3 节 restart rule上收：pre-fence missing terminal deny；post-fence不重发Provider，只有durable output evidence + exact descriptor reattach可走 explicit reconcile，其他保持 reconciliation |
| `BLOCK-05-008-12` | WO-009仍是占位页。没有 schema→semantic→result-policy finalizer Port、validator deadline、issue normalization、invalid body evidence、inline/resource result或 validation receipt preimage | ITEM-05 ACT-009；ACT-008只拥有 consumer Port | 先把第 3.8/4.8 最小 consumer seam上收至 CTR-005，再由 WO-009冻结/实现 byte-equivalent producer；ACT-008 focused test只用 scripted Port，不复制 validator/schema/resource逻辑 |
| `BLOCK-05-008-13` | ITEM-03 output sink、ITEM-04 ResultResource publish、terminal typed projection、Event/Usage order与crash recovery全部仍 blocked；无法证明 provider-complete→validated result→single terminal | ITEM-03 WO-010/011/013 + ITEM-04 WO-004/005/007 | source owners接受一个 durable output/evidence/usage/terminal chain；typed result有closed codec/bounds；publish response loss可inspect；无正文journal或第二terminal latch |
| `BLOCK-05-008-14` | upstream errors没有 Product Function run-specific一一映射、retry/recovery、安全own-key shape与 fixed precedence；`FUNCTION_NOT_EXECUTABLE`当前混合prepared state、attachment、model与guard deny | ITEM-05 shared error owner；source owners保留原code | 接受第 5.3/5.4 表；每个source code唯一映射；begin前 reject、begin后 terminal、post-dispatch reconcile分开；unknown/foreign throw不按message猜 |
| `BLOCK-05-008-15` | 所有直接产品 source均不存在：当前只有 host/kernel/storage/session基础文件；ITEM-05 function、ITEM-03 model-call、ITEM-04 Operation/Resource、ITEM-06 freeze/attachment source与本fixture全缺 | 各 predecessor WO唯一 source owner | 各自只完成 accepted allowlist/tests并达到 `ready / done`；在本页 2.3 替换 actual source pins。source不存在是 execution blocker，不替代以上 design blockers |

解锁顺序固定：先关闭 ITEM-04/06/Clock/Resource transaction source（03/04/06/07/08/09），再关闭 ITEM-03 existing-attempt/model-input/model-use/output source（05/07/10/13），再关闭 ITEM-05 shared API/attachments/finalizer/errors/Plan（01/02/11/12/14），最后核验全部 direct source（15）。这 15 项只约束历史完整父 Action；它们未全部关闭，所以历史父 Action保持 `incomplete/blocked`。页首 `ready/done/accepted` 只表示第 0.8 节 detached snapshot correction 已验收，不表示完整父 Action 解锁。

**2026-08-23 Host execute leftover 已关。** [`WO-ITEM-03-012`](../../ITEM-03-model-credential-usage/work-orders/WO-ITEM-03-012.md) planted live send 与本页 Host compose 均已 `ready/done/accepted`。当前 correction 只修复 caller-owned十九键对象在校验与 Host 调用之间跨 `await` 可变的问题。**仍否决再建航海词切片。** 不得占用 `010-H` / `012-G` / `004-AO` / `FX-ITEM-05-015`。不得建 Host-private 表。Function JS 不得 `fetch`。不得把 `007` / `04-011` / `03-010` / `03-012` / `12-005` 整页标 ready。

| 外国 owner | 现状 | 本页动作 |
|---|---|---|
| `012-01` 三态 | **closed**（03-012 父页 planted send） | 本页只映射，不发明第四态 |
| `012-04` live write | planted Public → `dispatched`；empty plant → `known_not_dispatched`。生产 TLS 仍 03-012 owner | 本页调 Host Port，不发网 |
| sink | `BLOCK-05-008-13` 仍开 | **out of scope**。本页不发明 incremental sink / ResultResource / WO-009 finalizer |
| `12-005` OS | 03-012 same-command `assert_active` 已消费。12-005 整页仍 blocked | **out of scope**。不得标 ready |
| 007 / 04-011 / 03-010 | 字母半边已关；整页仍 blocked | **out of scope** |

### 0.7 已验收 Host execute leftover

**覆盖：** `createProductFunctionRun`：008-READ 核验 durable `run.executeIntent` → 一次 `ModelNetworkHostPort.execute(十九键)` → 冻结三态 `open`。**不覆盖** sink、public facade、007 整页、12-005、04-011 Attempt 表。

```text
createProductFunctionRun({ operation, modelNetwork })
run({ schemaVersion, operationRef, execute })
→ READ.project({ operationRef })
→ execute.attemptRef / timeouts 必须等于 durable executeIntent
→ modelNetwork.execute(execute) 恰好一次
→ { ...read, open:{ schemaVersion:1, status, dispatchReceiptRef? } }
```

合法十九键不得被本页改写成 `SEND_CLOSED`。Host 三态原样上收。extra-key / `origin` / `path` / `fetch` / `Date` / `authorization` = `FUNCTION_NOT_EXECUTABLE` 且 Host execute=0。未 BOUND = `RECONCILIATION_REQUIRED` 且 Host execute=0。attempt/timeout mismatch = `FUNCTION_NOT_EXECUTABLE` 且 Host execute=0。

**CTR-ITEM-05-171。** fixture `FX-ITEM-05-171`。不得占用 `FX-ITEM-05-015`。

### 0.8 detached execute snapshot correction（`ready/done/accepted`）

#### 复杂度必要性

- **当前必须：** 在 `run-function.ts` 首次接受 closed 十九键时，按 `PRODUCT_FUNCTION_RUN_EXECUTE_KEYS` 声明顺序完成 03-012 Host execute Contract 的调用前闭集结构 consumer admission，并同时构造 snapshot：`schemaVersion=1`；七个 ExactRef（`attemptRef`、`ref`、`credentialRef`、`sandboxLeaseRef`、`policyReceiptRef`、`effectRef`、`dispatchFenceRef`）通过既有 `validateExactRef` 复制为 fresh frozen ref，其中 preparation `ref.revision=1` 且 id 以 `mnprep:` 开头；六个 digest 为 lowercase `sha256:` + 64 hex；`useTokenRef` 为 1～256 UTF-8 bytes、首字节 ASCII alphanumeric、后续只允许 alphanumeric / `.` / `_` / `:` / `@` / `-` 的 string；`connectTimeoutMs` 100～120000、`idleTimeoutMs` 100～300000、`totalTimeoutMs` 100～1800000，且 connect/idle 均不大于 total；`body` 为非空 string。所有 primitive 按值进入 fresh outer object，再冻结 outer。`read.project`、attempt/timeout 对账和 Host 调用只消费该 snapshot；caller 在任意 `await` 窗口修改、删除或增加原对象字段，都不能改变 Host input。Rust Host 仍唯一负责 canonical-base64 解码、正文 digest 对账与执行前安全复验，本 correction 不复制这些逻辑。
- **可以延后：** 第 0 节 15 个历史父 Action blocker、ResultResource sink、output finalizer、public facade、60 cases/30 mutants，继续按原 DAG 与各自 owner 关闭；本 correction 不替它们补实现或改状态。
- **应当删除：** 新微 WO、新 wrapper/Port、第二 Contract/validation owner、ledger/journal/cache、重新定义十九键、以及为通过 grep 而禁止所有短生命周期 `Map`/`Set`。03-012 仍是十九键语义和 Host 最终安全复验 owner；Function 这里只做同一稳定 Contract 的调用前结构 admission 与 detached snapshot，不建立第二 body/digest 验证器。解析函数内部不跨调用保存状态的 `Map`/`Set` 不是 process state；guard 只禁止持久化或跨调用的第二事实源。

#### 固定控制顺序与安全边界

```text
run(raw)
→ closed-read root + execute
→ validate all nineteen execute fields
→ construct one fresh closed detached frozen executeSnapshot
→ READ.project({ operationRef })
→ compare durable attemptRef/timeouts against executeSnapshot
→ modelNetwork.execute(executeSnapshot) exactly once
→ copy/freeze the existing three-state open projection
```

- 校验失败、missing/extra/symbol/inherited/accessor/class/array/Proxy trap、`origin`、`path`、`fetch`、`Date`、`authorization` 仍在 Function 层返回 `FUNCTION_NOT_EXECUTABLE`，Host execute=0。
- caller 在 `READ.project` pending 时修改原十九键对象，不得改变 `executeSnapshot`，不得让 mutation 后对象进入 Host，也不得依赖 Host/Tauri 再次拒绝。
- snapshot 必须保持 accepted十九键与每个 accepted nested value 的语义和值；七个 ref 为 fresh frozen copies，string/number primitive 按值复制；不改写 digest、ref、body、timeout，不加字段，不删除字段，不创建新 fingerprint。现有 focused helper 的 `useTokenRef: ExactRef` 与 `body: {}` 不是 03-012 Host-valid 输入，必须在同一 test allowlist 内分别改成 `"tok:legal-1"` 与非空 canonical body string（例如空 JSON object 的 base64 `"e30="`）；不得把旧 fake shape 当成要保留的行为。
- 不改变 `ProductFunctionRunPort`、`ProductFunctionRunResultV1`、`ProductFunctionRunOpenV1`、stable error、Operation state、Effect 或三态语义。现有 domain/port source无需修改。
- factory、READ、Host owner不变；无持久化、无 rollback。snapshot 只活在单次调用中，调用失败后由普通 JS 生命周期释放。

#### 迁移分类

`借鉴`，Adeptify vendor copy=`0`。窄域基线为 Adeptify commit `e5de83932891b4cde9c8a8bb3c416081090390ac` 的 `adeptify-next/client-core/ts/ai/provider-call-lifecycle/owner.ts`、`types.ts` 与 `tests/ai/provider-call-lifecycle.test.ts`；只借鉴 fail-closed / reconciliation / no-redispatch 行为。Adeptify 没有 Prologue closed十九键、ExactRef 或同一 TOCTOU surface，故不直接迁移 source/test，不登记 VENDOR copy。

### 2026-08-23 leftover 核对（03-010 leftover structuredOutput.finalize 之后；不冻）

03-010 leftover remaining unique 已关：`createModelCallV1` dispatched `resources.create` 后 duck-type `structuredOutput.finalize` leftover-pin `{schemaVersion, resultRef}`。本页 leftover Host execute 已 `ready/done`。`copyOpen` leftover-pin 忽略 extra `frames`。factory 仍 `{operation, modelNetwork}`。本轮再核：

- wrapping Function Host execute 当 `createModelCallV1` **过薄**。本 Action 不是再创建一次 ModelCall。
- wrapping leftover-pin 当 typed `T` **过薄**。`WO-ITEM-05-009` / OutputContractValidationPort 仍开。
- wrapping leftover-pin 当 public **过薄**。`WO-ITEM-05-012` / `013` 仍占位。
- wrapping leftover-pin extra frames 当 iterate **过薄**。03-010 leftover consume 已在 ModelCall 上收 frames。
- wrapping leftover-pin 当 `resources.create` / ResultResource sink **过薄**。本页 leftover Host execute 已 **禁止 ResultResource sink**。`BLOCK-05-008-13` 仍开。
- wrapping leftover-pin 当 `structuredOutput.finalize` 且无 Function-owned `resultRef` from Function-owned create **过薄**。这是 wrapping 03-010 leftover unique。今天 Function factory 无 `resources` / `structuredOutput`。
- **KEEP_BLOCKED。** **仍否决再建航海词切片。** 不得新建 `007-PUBLIC`。不得占用 `FX-ITEM-05-015`。不解历史 blocker。Host execute leftover 与第 0.8 节安全 correction 均保持 `ready/done/accepted`；历史完整父 Action不因此解锁。不得把 `007` / `008` / `009` / `04-011` / `03-010` / `03-012` / `12-005` 整页标 ready。

## 1. 功能与目标

本任务交付 Product Function 的唯一 run application orchestrator。它从 exact prepared Operation恢复 frozen Function、input/output Contract、validated input resource、Model resolution和descriptors，安全产生一次prompt，随后把同一 prepared Attempt交给 ITEM-03 ModelCall execution path。

用户结果：

- `prepare`与`run`之间可跨调用、并发和process restart；run不要求caller重传input、Function snapshot、Contract、Model、descriptor或prepared fingerprint。
- 同一owner + same run key + same prepared Operation只绑定一个run command；running caller join同一handle，terminal caller replay同一handle，changed command稳定 conflict。
- PromptBuilder invocation前有durable fence；callback最多一次。callback output经ITEM-03唯一grammar变为durable prompt intent，restart后从resource恢复而不是重调builder。
- builder/attachment/Contract/Model/resource/options/structured-output任一 pre-dispatch deny时Provider call count为0。
- Provider外呼只由ITEM-03/Host在ITEM-04同一 prepared Attempt 的dispatch fence后执行一次；outcome unknown进入reconciliation，绝不自动request。
- output只有在WO-009 schema与semantic validation、result policy和ITEM-04 resource/terminal commit完成后成为typed `ProductFunctionResultV1<T>`。
- cancel/phase timeout/operation deadline/callback/Provider/crash race只有ITEM-04 aggregate terminal或reconciliation fact是winner；Promise drop不取消。

### 1.1 明确非目标

- 不实现 public facade、command router、replay/retry、harness、Agent integration或consumer migration；分别属于WO-010～015。
- 不创建、更新、删除 Function或Contract；不freeze新snapshot；不切换latest revision或重跑prepare。
- 不实现Contract schema/value/semantic rules、PromptBuilder/validator registry、Model selection/input grammar、Provider adapter、network、Credential/Policy、ResultResource、Event、Usage或Operation repository。
- 不调用raw Provider/Host/Store/repository/Clock；不读取secret、endpoint、header、path、environment或native capability。
- 不承诺callback sandbox/purity/host preemption。Builder可观察副作用正是必须有invocation fence的原因。
- 不自动retry、failover、rerun、rebuild prompt、re-resolvepurpose或在unknown后创建新Attempt。
- 不把input/prompt/output/provider frame写进Operation/Event/error/log/fixture；正文只进controlled ResultResource或authorized in-memory path。

## 2. 必要背景与系统边界

### 2.1 需求与架构约束

本任务实现 F-02 的执行段，依赖 F-01 exact Contract、F-03 optional input-aware semantic validation、M-05 cancellation/timeout、M-07 ResultResource、M-08 structured options、S-02 finite command/restart、S-04 Operation/Attempt、S-05 typed replay与 SEC-01/04/05/06/14。全局调用链只能是：

```text
App adapter
→ ProductFunction public facade（future WO-013）
→ ACT-008 run application service
→ narrow ITEM-05/03/04/06 Ports
→ Host / Provider execution boundary
→ ResultResource / Usage / Event / Operation terminal receipts
```

Domain无I/O；Application只编排；Port定义owner边界；Adapter/Host实现外部交互。Operation/Attempt/Event/ResultResource只有ITEM-04可写，Model/Provider只由ITEM-03解释，Admin/freeze/attachment slots只有ITEM-06及其domain projection可写。

### 2.2 历史完整父 Action 的设计/source审计 pins

下表是历史完整父 Action draft 当时的设计快照，不是当前 correction 输入、source acceptance 或 mutable gate；本 correction 不更新、消费或新增这些 SHA。未来父 Action 重开时应直接复核当时 current docs/source，而不是只更新字符串。`roadmap.md`仍是 Item/milestone/status source，禁止引入第二 SSOT。

| Source | 本任务消费事实 | SHA-256 |
|---|---|---|
| `AGENTS.md` | WO单入口、single owner、Host/Port/Operation安全边界 | `9ec4f5490330206013503e6967609897809a74f2d4892765831411cf4d5399f5` |
| `docs/product/requirements.md` | F-02/F-03、M-05/07/08、S-02/04/05、SEC requirements | `01c4215e5a4de6f058185e98ad2c03b7108ee2201b4482e0234cfb8b152c70fc` |
| `docs/product/architecture.md` | application→Port、same Attempt fence、unknown/reconcile、Resource正文边界 | `7a334b5adb192bc016cc999b157a1a85386071e72ecf255780ac2a394d31e35d` |
| `docs/items/ITEM-01-repository-governance/roadmap.md` relevant projection | exact `M2` row + LF + exact `ITEM-05` row + LF；ITEM-05=M2、hard dependency ITEM-03/04/06 | `fd3ea2178d9a56854f605aa32c4b583a5fef60eb5214e9da3ac73e995c2512b9` |
| ITEM-05 `plan.md` / `contract.md` / `behavior.md` | current ACT-008/CTR-005/BEH rows；存在本页 blocker | `0e026c599d27efc2221b3287eeb67f289c6a740a454ea8c96de357653a354c39` / `4574f292ec916b2c2c8eddf14ed8658c0504cd036fe25dc6bc454c8606180937` / `0a0eb06518017abdce042a255cc4a3e11b7d25006cc07c07a2adeb339771c161` |
| WO-ITEM-05-003 / 005 / 006 / 007 | validator lease、builder lease、Function relation/guard、durable preparation binding | `e59970bbaecf8cdd347fd31a2eb854203e86c82a5d50af61e84c6ce52837d6cb` / `5838c1e54bf90292131a7692e710bbc315ebc131fa1a214bbaae508a5ff2ca38` / `88af3bc013d0ea8d9f669d3a124ba32ed9f4f824b352304f84b502da2b003353` / `f4c099a4eab99007322b67455a18d03782d989b39f2a370e33cb02aad9515aea` |
| ITEM-03 WO-008 / 009 / 010 / 011 | resolution use、canonical input、ModelCall、output-mode gaps | `7f625ca965d32e18340de4d8a8a6a202b0473604e8a03d46794706b3426255fa` / `706a0b0e06177790f8b9caea9f9a1af122a34a8d625c07f85836fa3119520186` / `7410d91ffbafeb7eac920555dad374393daef232dd567055792504757f4e8290` / `14af284a6837a119e71a8cfa7c320157106edf5c40cdd4957fd4ccfde7626022` |
| ITEM-04 WO-004 / 007 | Operation aggregate/fence/handle；ResultResource lifecycle/use guards | `43cbcecad9ea25b94d00a1991c43ad21de785043f7c718743e1a89be6ce33928` / `4a6d4d5ade89fd1deeddc91c6fca61b44a0a9ddd9ef65958a9e07d88a2fe51d6` |
| ITEM-06 WO-005 / 006 | frozen use decision/current row guard；process-local attachment lease | `fa8b4a7a8653919178d1e387dff843ef01f7cf94502249674cd0b7465ec4911f` / `2840c13a18b876ffaebcbb81a11d022d1161fb9185d1bfb64139c14b7ac8644c` |

### 2.3 历史完整父 Action 的 source truth 与 consumer审计

以下“source 不存在”清单是历史父 Action draft 当时的快照，**不代表当前仓库**；当前 correction 的真实 source/test 已存在，并由第 6.5 节 exact allowlist 与第 7.0.1 节 gates直接核对：

```text
packages/sdk/src/function/**
packages/sdk/src/model/**
packages/sdk/src/session/application/operation-service.ts
packages/sdk/src/session/ports/operation-repository.ts
packages/sdk/src/session/application/result-resource-service.ts
packages/sdk/src/admin/**
packages/sdk/test/fixtures/item-05/function-run-v1.json
packages/sdk/test/item-05/run-function.test.ts
```

因此下面的 historical parent consumer/owner 设计只在未来完整父 Action 重开时复核。当前 correction 不创建 source pins，也不得用 WO Markdown SHA 冒充 source acceptance。

真实直接consumer：

| Consumer | 只允许消费 | 禁止依赖 |
|---|---|---|
| WO-009 result validation | 本页定义的output-finalizer Port input/context；held validator lease与original typed input | Operation repository、Provider、builder registry、raw prompt |
| WO-010 replay/retry | ITEM-04 terminal/result binding与run command identity | reopen旧Attempt、自动重发、rebuild prompt |
| WO-011 harness | recording Ports、same fixture/state/error contract | fake Host durability、第二state machine |
| WO-012 command port | exact public run V1 input与same application service | second command fingerprint/ledger/writer |
| WO-013 public facade | `RunProductFunctionInputV1`、handle/result types、stable errors | deep import internal Ports/repositories |
| ITEM-03 ACT-010/011 | existing-attempt request与ProductFunction output finalizer | new ModelCall Operation、ProductFunction repository |
| ITEM-04 Operation/Resource | typed run binding/terminal projection与resource roles | Function-specific callback/Model semantics |

### 2.4 唯一 owner矩阵

| Fact / capability | 唯一 owner | ACT-008行为 |
|---|---|---|
| ProductFunction run command/preimages/control order | ACT-008 | 生产pure values并调用Ports |
| Operation/Attempt refs/state/revision/CAS/worker lease/handle/fence/terminal | ITEM-04 | 只消费closed outcome/capability |
| preparation binding/input Resource | WO-007 + ITEM-04 | exact inspect/read；不重写 |
| Function/Contract frozen snapshot/current-row guard | ITEM-06 + ITEM-05 Admin projection | resolveForUse；不latest lookup |
| active Contract use relation | WO-006 transaction owner | 请求fence transaction建立/释放；不建index |
| PromptBuilder / validator slot and lease | WO-005 / WO-003 over ITEM-06 registry | exact resolve；stack-held；不缓存/serialize |
| Model resolution/use/Provider adapter | ITEM-03 WO-008 | exact receipt→use lease；不re-resolvepurpose |
| message grammar/resource binding/fingerprint | ITEM-03 WO-009 | 调service/codec；不解析第二遍 |
| Provider request/network/stream/output sink | ITEM-03 WO-010/012 + Host | existing Attempt driver；无raw network |
| schema/semantic output finalization | WO-002/003/009 | 调`ProductFunctionOutputFinalizerPort` |
| ResultResource/Event/Usage/terminal projection | ITEM-04 + ITEM-03 usage owner | 传verified facts；不直接write |

## 3. 架构位置与调用链

### 3.1 Full happy-path call chain

```text
ProductFunctionApi.run({schemaVersion, preparedOperationRef, idempotencyKey})
→ compileRunProductFunctionInputV1                         [ACT-008 pure]
→ ProductFunctionOperationRunPort.begin                   [ITEM-04]
   ├─ join_running / replay_terminal / reconcile → same handle; downstream 0
   └─ execute/resume → exact WO-007 binding + run lease/context + same handle
→ PreparedInputResourcePort.read                          [ITEM-04]
→ parseAndValidateJsonValueV1 with frozen input Contract  [WO-002]
→ ProductFunctionFrozenUsePort.resolveFunction/contracts [ITEM-06/WO-006]
→ ModelResolutionService.resolveForDispatch               [ITEM-03 WO-008]
→ builder phase deadline                                  [ITEM-04/Clock]
→ ProductFunctionOperationRunPort.fenceBuilderInvocation  [ITEM-04 aggregate CAS]
→ PromptBuilderUseLeaseV1.builder exactly once            [App callback]
→ ModelInputIntentCodecV1 encode/verify                    [ITEM-03 WO-009]
→ ProductFunctionPromptIntentPort.write                   [ITEM-04 Resource]
→ ProductFunctionOperationRunPort.recordPrompt            [ITEM-04 aggregate CAS]
→ ModelInputService.resolve + resource guards             [ITEM-03 WO-009/ITEM-04]
→ ProductFunctionPreparedModelCallPort.runPreparedAttempt [ITEM-03 WO-010]
   → output-mode/options/adapter/authorization preflight
   → ITEM-04 dispatch fence atomically rechecks all guards + adds Contract active-use
   → Host Provider execute once
   → controlled output sink / ResultResource
   → ProductFunctionOutputFinalizerPort.finalize           [WO-009]
   → ITEM-04 settle / unknown / reconcile + active-use release policy
→ same OperationHandle<ProductFunctionResultV1<TOutput>>
```

### 3.2 Recovery short-circuits

```text
run begin outcome
├─ join_running         → return same handle; builder/model/provider 0
├─ replay_terminal      → return same handle; all callbacks/provider 0
├─ reconciliation      → return same handle; automatic work 0
├─ run_reserved        → safe resume before builder fence
├─ builder_fenced + no prompt fact
│                       → reconciliation; builder/provider 0
├─ prompt_persisted + no dispatch fence
│                       → read/decode intent; builder 0; resume preflight
└─ dispatch_fenced      → ITEM-03/04 existing receipt/status path only;
                          builder and new Provider execute 0
```

### 3.3 历史完整父 Action conditional execution files and responsibilities

只有 `BLOCK-05-008-01` 的 Plan修订accepted后，owner才恰好为：

| Conditional path | 唯一职责 | 永久不得包含 |
|---|---|---|
| `packages/sdk/src/function/domain/function-run.ts` | closed public/run values、run/prompt/dispatch/result preimages、safe compilers | I/O、callback、timer、Operation state implementation |
| `packages/sdk/src/function/ports/run-function.ts` | 本页窄 consumer Ports/type imports | Store/Host/provider implementation、state、casts |
| `packages/sdk/src/function/application/run-function.ts` | fixed control order、source error mapping、call-count checks | repository/retained process state/Clock/network/schema/registry implementation；短生命周期 closed parser Map/Set 允许 |
| `packages/sdk/test/fixtures/item-05/function-run-v1.json` | closed literal preimage/state/race/crash/mutation oracle | body/prompt/output/secret/path/callback、production-derived expected |
| `packages/sdk/test/item-05/run-function.test.ts` | recording Port orchestration、independent hash/state/mutation tests | second production state machine、real Host claim、upstream source edits |

历史完整父 Action 仍 design incomplete，所以本表只是未来 conditional allowlist，不是当前开工授权；当前 correction 只使用第 6.5 节六个 exact paths。

### 3.4 Operation run consumer Port target

下列是 ITEM-04 source owner必须接受的最小语义。ACT-008只声明type-only consumer projection；不能实现aggregate或lease。

```ts
declare const productFunctionRunCallContextType: unique symbol;
declare const productFunctionRunExecutionLeaseType: unique symbol;

export interface ProductFunctionRunCallContextV1 {
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly operationDeadline: ProductFunctionPreparationDeadlineV1;
  readonly signal: AbortSignal;
  readonly [productFunctionRunCallContextType]: true;
}

export interface ProductFunctionRunExecutionLeaseV1 {
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly leaseDigest: `sha256:${string}`;
  readonly [productFunctionRunExecutionLeaseType]: true;
}

export type ProductFunctionRunStageV1 =
  | "run_reserved"
  | "builder_invocation_fenced"
  | "prompt_persisted"
  | "model_call_active"
  | "terminal"
  | "reconciliation_required";

export interface ProductFunctionBuilderInvocationFactV1 {
  readonly schemaVersion: 1;
  readonly builderDescriptor: PromptBuilderDescriptorV1;
  readonly attachmentReceiptDigest: `sha256:${string}`;
  readonly attachmentLeaseDigest: `sha256:${string}`;
  readonly functionUseDecisionDigest: `sha256:${string}`;
  readonly inputContractUseDecisionDigest: `sha256:${string}`;
  readonly outputContractUseDecisionDigest: `sha256:${string}`;
  readonly modelUseDecisionDigest: `sha256:${string}`;
  readonly builderDeadlineDigest: `sha256:${string}`;
  readonly invocationFingerprint: `sha256:${string}`;
}

export interface ProductFunctionPromptFactV1 {
  readonly schemaVersion: 1;
  readonly promptIntentResource: ProductFunctionPromptIntentReceiptV1;
  readonly messageIntentFingerprint: `sha256:${string}`;
  readonly promptFactDigest: `sha256:${string}`;
}

export interface ProductFunctionRunProgressV1 {
  readonly stage: Exclude<ProductFunctionRunStageV1,
    "terminal" | "reconciliation_required">;
  readonly binding: ProductFunctionPreparationBindingV1;
  readonly builderInvocation?: ProductFunctionBuilderInvocationFactV1;
  readonly prompt?: ProductFunctionPromptFactV1;
  readonly callContext: ProductFunctionRunCallContextV1;
  readonly executionLease: ProductFunctionRunExecutionLeaseV1;
  readonly handle: OperationHandle<ProductFunctionResultV1<unknown>>;
}

export interface ProductFunctionOperationRunPort {
  begin(input: Readonly<{
    schemaVersion: 1;
    operationRef: ExactRef<"operation">;
    commandFingerprint: `sha256:${string}`;
    idempotencyKey: string;
  }>): Promise<
    | Readonly<{ outcome: "execute" | "resume";
        progress: ProductFunctionRunProgressV1 }>
    | Readonly<{ outcome: "join_running" | "replay_terminal" |
        "reconciliation_required";
        handle: OperationHandle<ProductFunctionResultV1<unknown>> }>
  >;

  fenceBuilderInvocation(input: Readonly<{
    callContext: ProductFunctionRunCallContextV1;
    executionLease: ProductFunctionRunExecutionLeaseV1;
    expectedStage: "run_reserved";
    fact: ProductFunctionBuilderInvocationFactV1;
    stageIdempotencyKey: string;
  }>): Promise<ProductFunctionRunProgressV1 | Readonly<{
    outcome: "terminal" | "reconciliation_required";
    handle: OperationHandle<ProductFunctionResultV1<unknown>>;
  }>>;

  recordPrompt(input: Readonly<{
    callContext: ProductFunctionRunCallContextV1;
    executionLease: ProductFunctionRunExecutionLeaseV1;
    expectedStage: "builder_invocation_fenced";
    fact: ProductFunctionPromptFactV1;
    stageIdempotencyKey: string;
  }>): Promise<ProductFunctionRunProgressV1 | Readonly<{
    outcome: "terminal" | "reconciliation_required";
    handle: OperationHandle<ProductFunctionResultV1<unknown>>;
  }>>;

  failPreDispatch(input: Readonly<{
    callContext: ProductFunctionRunCallContextV1;
    executionLease: ProductFunctionRunExecutionLeaseV1;
    expectedStage: "run_reserved" | "builder_invocation_fenced" |
      "prompt_persisted";
    errorCode: ProductFunctionRunPreDispatchTerminalCodeV1;
    failureFingerprint: `sha256:${string}`;
    stageIdempotencyKey: string;
  }>): Promise<Readonly<{
    outcome: "terminal" | "reconciliation_required";
    handle: OperationHandle<ProductFunctionResultV1<unknown>>;
  }>>;
}
```

`begin`只接受已经ready的 `product_function_v1` preparation binding；它复验binding compiler、Operation/Attempt/session cross-link与prepared fingerprint。它不接受caller传attempt、binding、owner、deadline、signal、lease或handle。single aggregate原子保存run key/fingerprint；same key同bytes返回原stage/handle，same key异fingerprint `IDEMPOTENCY_CONFLICT`，different key对已绑定run稳定`FUNCTION_RUN_ALREADY_BOUND`。只有一个current execution lease holder得到`execute|resume`；并发其他caller得到`join_running`。

execution lease只序列化application worker，不是external dispatch authorization，不进入public output、codec或log。Lease失效后，ITEM-04只能在第 3.2 节安全阶段发新lease；`builder_invocation_fenced`无prompt fact不能发可再次invoke的lease，`dispatch_fenced`不能发可再次execute的lease。raw lease token/fence/holder不可暴露给ACT-008。

### 3.5 Frozen use与active-use guard Port target

```ts
export interface ProductFunctionFrozenUseDecisionV1 {
  readonly functionSnapshot: ProductFunctionSnapshot;
  readonly recordGuard: FrozenAdminRecordGuard<"product-function">;
  readonly decisionDigest: `sha256:${string}`;
  readonly builderLease: PromptBuilderUseLeaseV1<CanonicalJson>;
}

export interface ProductFunctionContractUseDecisionV1 {
  readonly role: "input" | "output";
  readonly contractSnapshot: ContractSnapshot<unknown>;
  readonly recordGuard: FrozenAdminRecordGuard<"contract">;
  readonly decisionDigest: `sha256:${string}`;
  readonly validatorLease?: ValidatorUseLeaseV1;
}

export interface ProductFunctionFrozenUsePort {
  resolveFunction(input: Readonly<{
    binding: ProductFunctionPreparationBindingV1;
    callContext: ProductFunctionRunCallContextV1;
  }>): Promise<ProductFunctionFrozenUseDecisionV1>;
  resolveContract(input: Readonly<{
    binding: ProductFunctionPreparationBindingV1;
    role: "input" | "output";
    callContext: ProductFunctionRunCallContextV1;
  }>): Promise<ProductFunctionContractUseDecisionV1>;
}

export interface ProductFunctionContractActiveUseRequestV1 {
  readonly schemaVersion: 1;
  readonly functionRef: ExactRef<"product-function">;
  readonly contractRefs: readonly [ExactRef<"contract">, ExactRef<"contract">];
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly preparedFingerprint: `sha256:${string}`;
  readonly dispatchContextDigest: `sha256:${string}`;
}
```

Function resolve必须由exact Function bundle entry驱动并返回typed builder lease；input/output resolve必须由exact Contract bundle entries驱动。Application复验snapshots、fingerprints、directions、descriptors与binding逐字段相等。Output descriptor absent时`validatorLease`物理absent且registry call0；present时必须exact matching lease。Input Contract永远不得有semantic descriptor。

`ProductFunctionContractActiveUseRequestV1`只是dispatch transaction的closed request，不是已建立guard的证明。ITEM-04/Host同一 dispatch-fence transaction必须复验三个Admin record guards、Model/resource/authorization guards，并调用WO-006唯一relation owner建立active-use fact；任何失败时fence与Provider均0。terminal durable proof同事务释放；unknown/reconciliation保留。

### 3.6 Prompt intent codec与Resource Port target

Prompt output grammar只能由 ITEM-03 ACT-009解释。为关闭callback fence后的crash window，ITEM-03必须导出下面byte-equivalent pure codec；ACT-008不得用 `JSON.stringify`、自行读message/resource或复制role/part规则。

```ts
export interface CompiledModelInputIntentV1 {
  readonly schemaVersion: 1;
  readonly messages: readonly ModelMessageInputV1[];
  readonly messageIntentFingerprint: `sha256:${string}`;
  readonly canonicalUtf8Bytes: number;
  readonly canonicalBytes: Readonly<Uint8Array>;
}

export interface ModelInputIntentCodecV1 {
  compileBuilderOutput(input: unknown): CompiledModelInputIntentV1;
  parse(input: Readonly<{
    source: Readonly<Uint8Array>;
    expectedMessageIntentFingerprint: `sha256:${string}`;
  }>): CompiledModelInputIntentV1;
}

export interface ProductFunctionPromptIntentReceiptV1 {
  readonly schemaVersion: 1;
  readonly resourceRef: ExactRef<"result-resource">;
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly role: "product_function_prompt_intent";
  readonly mediaType: "application/vnd.prologue.model-input-intent-v1+json";
  readonly canonicalUtf8Bytes: number;
  readonly messageIntentFingerprint: `sha256:${string}`;
  readonly contentDigest: `sha256:${string}`;
  readonly receiptDigest: `sha256:${string}`;
}

export interface ProductFunctionPromptIntentPort {
  write(input: Readonly<{
    callContext: ProductFunctionRunCallContextV1;
    resourceId: string;
    source: Readonly<Uint8Array>;
    canonicalUtf8Bytes: number;
    messageIntentFingerprint: `sha256:${string}`;
    idempotencyKey: string;
  }>): Promise<ProductFunctionPromptIntentReceiptV1>;

  recoverReceipt(input: Readonly<{
    callContext: ProductFunctionRunCallContextV1;
    resourceId: string;
    idempotencyKey: string;
  }>): Promise<ProductFunctionPromptIntentReceiptV1 | null>;

  read(input: Readonly<{
    callContext: ProductFunctionRunCallContextV1;
    receipt: ProductFunctionPromptIntentReceiptV1;
  }>): Promise<Readonly<Uint8Array>>;
}
```

`compileBuilderOutput`先验证outer own keys exact `schemaVersion,messages`、literal `1`，再复用ITEM-03 role/part/resource-ref grammar与hard bounds。它返回fresh/deep-frozen messages及fresh immutable bytes；callback object、getter、alias或caller mutation不能进入结果。`parse`执行fatal UTF-8、duplicate-key-aware strict JSON与同一grammar，重算fingerprint/bytes；两入口对同一semantic intent byte-identical。invalid builder wrapper/message统一由ACT-008映射`PROMPT_OUTPUT_INVALID`，不暴露message正文。

Prompt intent resource是immutable、same Session/Operation/Attempt、retention=session、lineage只绑定prepared input resource；它不是provider output，也不是dispatch proof。`write` same key/same bytes返回原receipt，different bytes conflict；`recoverReceipt`只用于已存在 `builder_invocation_fenced` fact。返回null表示可以证明该deterministic resource未commit，此时ACT-008必须reconciliation，不能再次调用builder。unknown/corrupt/storage failure也reconciliation。ACT-008读完立即丢弃byte reference，但不宣称JS heap zeroization。

### 3.7 Existing prepared Attempt ModelCall Port target

ITEM-03 ACT-010必须复用其唯一request/transport/output reducer，同时提供一个不会创建 Operation / Attempt 的narrow consumer seam：

```ts
export interface ProductFunctionModelCallPolicyV1 {
  readonly schemaVersion: 1;
  readonly structuredMode: StructuredMode;
  readonly maxOutputTokens?: number;
  readonly maxCostMicros?: number;
  readonly connectTimeoutMs: number;
  readonly idleTimeoutMs: number;
  readonly totalTimeoutMs: number;
  readonly tools: readonly [];
  readonly toolChoice: "none";
  readonly parallelToolCalls: false;
}

export interface ProductFunctionPreparedModelCallInputV1<TInput, TOutput> {
  readonly schemaVersion: 1;
  readonly callContext: ProductFunctionRunCallContextV1;
  readonly executionLease: ProductFunctionRunExecutionLeaseV1;
  readonly binding: ProductFunctionPreparationBindingV1;
  readonly prompt: ProductFunctionPromptFactV1;
  readonly resolvedInput: ResolvedModelInputV1;
  readonly functionUse: ProductFunctionFrozenUseDecisionV1;
  readonly inputContractUse: ProductFunctionContractUseDecisionV1;
  readonly outputContractUse: ProductFunctionContractUseDecisionV1;
  readonly modelUse: ModelResolutionUseLeaseV1;
  readonly activeUseRequest: ProductFunctionContractActiveUseRequestV1;
  readonly policy: ProductFunctionModelCallPolicyV1;
  readonly dispatchContextDigest: `sha256:${string}`;
  readonly originalInput: Readonly<TInput>;
  readonly outputFinalizer: ProductFunctionOutputFinalizerPort<TInput, TOutput>;
}

export interface ProductFunctionPreparedModelCallPort {
  runPreparedAttempt<TInput, TOutput>(
    input: ProductFunctionPreparedModelCallInputV1<TInput, TOutput>,
  ): Promise<OperationHandle<ProductFunctionResultV1<TOutput>>>;
}
```

Port必须先复验exact Operation/Attempt处于本run的`prompt_persisted`或existing ModelCall stage、binding/facts/guard/lease/policy/preimage全部一致。它绝不调用ITEM-04 `prepareOrReplay`、reserve新Attempt、resolve Function/Contract/purpose、invoke builder或解析Contract schema。

新fence分支固定为：output-mode/options/adapter pure preflight → Host authorization prepare（Provider effect0）→同一ITEM-04 transaction复验Function/Contract/Model/resource/credential/policy guards并建立Contract active-use → dispatch fence → `execute`一次。existing fence/terminal/reconcile分支中所有resolve/authorize/execute调用0，只使用durable receipt/status/recovery owner。`execute` Promise pending时crash或malformed outcome是unknown，不得被cancel/timeout改称known-not-dispatched。

### 3.8 Output finalizer consumer Port target

WO-009必须实现以下ACT-008-owned consumer seam或先共同修订CTR-005；ACT-008 test只注入scripted implementation。

```ts
export interface ProductFunctionProviderOutputEvidenceV1 {
  readonly schemaVersion: 1;
  readonly resourceRef: ExactRef<"result-resource">;
  readonly mediaType: string;
  readonly encodedBytes: number;
  readonly contentDigest: `sha256:${string}`;
  readonly providerResultFingerprint: `sha256:${string}`;
}

export type ProductFunctionValidatedOutputV1<TOutput> =
  | Readonly<{
      kind: "inline";
      value: Readonly<TOutput>;
      canonicalJsonUtf8Bytes: number;
      valueFingerprint: `sha256:${string}`;
      validationReceiptDigest: `sha256:${string}`;
      validatedOutputDigest: `sha256:${string}`;
    }>
  | Readonly<{
      kind: "resource";
      resourceRef: ExactRef<"result-resource">;
      mediaType: string;
      encodedBytes: number;
      contentDigest: `sha256:${string}`;
      valueFingerprint: `sha256:${string}`;
      validationReceiptDigest: `sha256:${string}`;
      validatedOutputDigest: `sha256:${string}`;
    }>;

export interface ProductFunctionOutputFinalizeContextV1<TInput> {
  readonly schemaVersion: 1;
  readonly functionRef: ExactRef<"product-function">;
  readonly inputContractRef: ExactRef<"contract">;
  readonly outputContractRef: ExactRef<"contract">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly modelResolution: ModelResolutionReceiptV1;
  readonly originalInput: Readonly<TInput>;
  readonly validatorLease?: ValidatorUseLeaseV1;
  readonly signal: AbortSignal;
}

export interface ProductFunctionOutputFinalizerPort<TInput, TOutput> {
  finalize(input: Readonly<{
    binding: ProductFunctionPreparationBindingV1;
    outputContractUse: ProductFunctionContractUseDecisionV1;
    evidence: ProductFunctionProviderOutputEvidenceV1;
    context: ProductFunctionOutputFinalizeContextV1<TInput>;
  }>): Promise<ProductFunctionValidatedOutputV1<TOutput>>;
}
```

finalizer唯一顺序必须由WO-009冻结为controlled resource read → strict syntax/schema via WO-002 → optional held semantic validator → issue normalization → result policy。ACT-008/ITEM-03只复验closed result与digests；不读取output body、不调用validator。Inline超 `maxEncodedBytes`稳定`FUNCTION_OUTPUT_INVALID`，不得silent变resource；resource policy始终只返回exact controlled ref/metadata。Invalid/throw/timeout保留bounded evidence ref但无typed value、raw issue value、callback stack或body。

## 4. 技术逻辑

### 4.1 Conditional public input与terminal result

```ts
export interface RunProductFunctionInputV1 {
  readonly schemaVersion: 1;
  readonly preparedOperationRef: ExactRef<"operation">;
  readonly idempotencyKey: string;
}

export type ProductFunctionResultV1<TOutput> =
  | Readonly<{
      schemaVersion: 1;
      kind: "inline";
      value: Readonly<TOutput>;
      functionRef: ExactRef<"product-function">;
      inputContractRef: ExactRef<"contract">;
      outputContractRef: ExactRef<"contract">;
      modelResolutionRef: ExactRef<"model-resolution-receipt">;
      modelResolutionReceiptDigest: `sha256:${string}`;
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
      preparedFingerprint: `sha256:${string}`;
      validationReceiptDigest: `sha256:${string}`;
      resultDigest: `sha256:${string}`;
    }>
  | Readonly<{
      schemaVersion: 1;
      kind: "resource";
      resourceRef: ExactRef<"result-resource">;
      mediaType: string;
      encodedBytes: number;
      contentDigest: `sha256:${string}`;
      functionRef: ExactRef<"product-function">;
      inputContractRef: ExactRef<"contract">;
      outputContractRef: ExactRef<"contract">;
      modelResolutionRef: ExactRef<"model-resolution-receipt">;
      modelResolutionReceiptDigest: `sha256:${string}`;
      operationRef: ExactRef<"operation">;
      attemptRef: ExactRef<"attempt">;
      usageReceiptRefs: readonly ExactRef<"usage-receipt">[];
      preparedFingerprint: `sha256:${string}`;
      validationReceiptDigest: `sha256:${string}`;
      resultDigest: `sha256:${string}`;
    }>;
```

`run` public target：

```ts
export interface ProductFunctionRunApi {
  run<TOutput>(
    input: RunProductFunctionInputV1,
  ): Promise<OperationHandle<ProductFunctionResultV1<TOutput>>>;
}
```

input wrapper plain/closed own enumerable exact keys `schemaVersion,preparedOperationRef,idempotencyKey`；拒绝missing/extra/symbol/inherited/accessor/class/array/Proxy trap/coercion/explicit undefined。`schemaVersion=1`；ref只用accepted exact-ref validator；key UTF-8 `1..256` bytes且regex `^[A-Za-z0-9][A-Za-z0-9._:@-]{0,255}$`，不trim/casefold/default。caller不能提交attempt、session、binding、prepared fingerprint、owner、deadline、signal、model、descriptor、lease或guard。

result exact keys按variant如上；phantom `TOutput`不增加runtime key。全部metadata fresh/deep-frozen；inline value必须是WO-002/009 detached frozen safe graph；resource result物理上没有`value`。`usageReceiptRefs`保持ITEM-03 durable append order、unique、最多16项；若usage owner不能接受该bound，必须在BLOCK-13关闭前共同修订，不能让ACT-008用unbounded array。

### 4.2 Function timeout与ModelCall policy修订

`ProductFunctionDefinitionV1.timeouts`必须从当前四字段修订为exact六字段（五个phase/transport timer加一个outer operation deadline）：

```ts
export interface ProductFunctionTimeoutsV1 {
  readonly builderMs: number;
  readonly modelConnectMs: number;
  readonly modelIdleMs: number;
  readonly modelTotalMs: number;
  readonly validatorMs: number;
  readonly operationTotalMs: number;
}
```

| Field | exact range / relation |
|---|---|
| `builderMs` | integer `100..30000` |
| `modelConnectMs` | integer `100..120000`，`<= modelTotalMs` |
| `modelIdleMs` | integer `100..300000`，`<= modelTotalMs` |
| `modelTotalMs` | integer `100..600000` |
| `validatorMs` | integer `100..30000` |
| `operationTotalMs` | integer `100..900000`，分别`>= builderMs,modelConnectMs,modelIdleMs,modelTotalMs,validatorMs`；不要求phase和`<=`它 |

canonical key order exact `builderMs,modelConnectMs,modelIdleMs,modelTotalMs,validatorMs,operationTotalMs`。不能把 `modelTotalMs`复制或clamp成connect/idle；不能使用Provider default。P0 Product Function没有Tool：definitions exact `[]`、choice `none`、parallel `false`。request `maxOutputTokens` exact等于Function budget field（absent保持absent）；其他temperature/topP/stop/seed/reasoning options全部absent。`maxCostMicros`只作为budget guard，不进Provider option。No failover/retry policy进入本run。

### 4.3 Phase deadline capability

```ts
declare const productFunctionPhaseDeadlineType: unique symbol;

export interface ProductFunctionPhaseDeadlineV1 {
  readonly phase: "builder" | "validator";
  readonly startedAtMonotonicMs: number;
  readonly expiresAtMonotonicMs: number;
  readonly operationExpiresAtMonotonicMs: number;
  readonly deadlineDigest: `sha256:${string}`;
  readonly signal: AbortSignal;
  readonly expired: Promise<"phase_timeout" | "operation_timeout" | "cancelled">;
  readonly [productFunctionPhaseDeadlineType]: true;
}

export interface ProductFunctionPhaseDeadlinePort {
  open(input: Readonly<{
    callContext: ProductFunctionRunCallContextV1;
    phase: "builder" | "validator";
    timeoutMs: number;
  }>): Promise<ProductFunctionPhaseDeadlineV1>;
  classify(input: Readonly<{
    callContext: ProductFunctionRunCallContextV1;
    phaseDeadline: ProductFunctionPhaseDeadlineV1;
  }>): Promise<
    | Readonly<{ outcome: "active" }>
    | Readonly<{ outcome: "phase_timeout" | "operation_timeout" |
        "cancelled" }>
    | Readonly<{ outcome: "terminal" | "reconciliation_required";
        handle: OperationHandle<ProductFunctionResultV1<unknown>> }>
  >;
}
```

Port从accepted monotonic Clock与durable operation deadline创建phase capability，`expires=min(start+timeout,operationExpiry)`；加法需safe integer无溢出。`expired`只是trusted wake-up，不是terminal proof。Application可用它与callback Promise做first-observed wake-up，但随后必须调用`classify`并让ITEM-04 CAS裁决；不得凭`Promise.race`结果自行写timeout。Signal只能请求cooperative abort，不能宣称preempt App callback。late resolve/reject必须被观察且丢弃，不能产生unhandled rejection或第二terminal。

### 4.4 Fixed input capture与begin顺序

1. 第一个`await`前closed-copy wrapper、schema/ref/key；invalid直接throw `FUNCTION_INVALID`，Operation/Resource/attachment/model/provider calls=0。
2. 调WO-007 `operationPreparation.inspect({operationRef})`一次。只有`ready`继续；failed/cancelled/reconcile映射原truth；resume表示prepare未完成，稳定`FUNCTION_NOT_EXECUTABLE`且run aggregate write0。重编译binding并逐字段复验。
3. 计算run key/command/subkeys。调`operationRun.begin`一次：conflict或wrong kind在downstream前reject；join/replay/reconcile直接返回same handle。只有execute/resume继续。
4. 对progress的binding/refs/stage/facts/context/lease/handle做closed复验；任何malformed source进入`CONTRACT_MISMATCH`或reconciliation，不用cast继续。
5. `run_reserved`进入第4.5节；`builder_invocation_fenced`只允许recover prompt receipt，不能invoke builder；`prompt_persisted`进入第4.6节；`model_call_active`直接交ITEM-03 existing status path。

只有步骤1 malformed、步骤2非ready/wrong truth、步骤3 idempotency conflict/run already bound可让`run` Promise reject。run command一旦accepted，后续known failure必须先经ITEM-04形成same handle terminal；unknown形成reconciliation并返回same handle。caller已经拥有prepared Operation ref；Promise drop不撤销command、callback fence、resource或dispatch。

### 4.5 New run与builder固定控制顺序

`run_reserved` only，顺序不可交换：

1. `phaseDeadline.classify(callContext)`确认operation仍active；cancel/operation timeout先经`failPreDispatch`形成handle truth。
2. 按 Function → input Contract → output Contract 顺序调用`ProductFunctionFrozenUsePort`各一次。逐字段复验frozen refs/fingerprints/directions/descriptors和prepared binding。Input Contract带semantic descriptor是`CONTRACT_MISMATCH`。
3. Output descriptor present时必须取得exact validator lease；absent时registry call0。Builder lease必须descriptor exact且callback identity不进入任何 durable bytes。任一missing/mismatch在input Resource read/builder/Provider前terminal。
4. 调`ModelResolutionService.resolveForDispatch`一次，只提交binding内exact resolution ref/receipt digest/session/operation；不提交selection/purpose/model override。复验receipt byte-equivalent、actual guard capability、adapter descriptor/lease和decision digest。
5. 调`PreparedInputResourcePort.read`一次；source exact matchbinding receipt。用frozen input Contract的compiled definition调用`parseAndValidateJsonValueV1`；必须得到same value fingerprint与validation receipt digest。差异是durable corruption/reconciliation，不是新的`FUNCTION_INPUT_INVALID`。保留detached frozen `originalInput`到finalizer；立即丢弃bytes。
6. `phaseDeadline.open(builder,builderMs)`一次；复验same Operation deadline。构造第3.4节builder fact并重算invocation fingerprint。
7. `operationRun.fenceBuilderInvocation`一次。只有返回same `builder_invocation_fenced` progress才可调用callback；terminal/reconcile直接返回handle。
8. 调held builder exact一次：context own keys exact `functionRef,inputContractRef,outputContractRef,value,sessionRef,operationRef,modelResolution,signal`。不传Function full snapshot、Runtime、Host、Tool、Store、Clock/random/repository/owner/attempt lease。
9. callback Promise与trusted `phaseDeadline.expired`只做wake-up；随后调用`classify`。callback先完成且classify active才接受result。throw/reject、builder timeout、operation timeout、cancel分别成为单一candidate；late result/reject被观察并discard。
10. `ModelInputIntentCodecV1.compileBuilderOutput`一次。invalid outer/message/resource ref映射`PROMPT_OUTPUT_INVALID`；codec不能调用ResultResource bind或Provider。
11. 用deterministic prompt resource ID/key调用`promptIntent.write`一次，复验receipt/content/fingerprint/refs。write response unknown时只允许`recoverReceipt`一次；matching committed receipt继续，null/corrupt/unknown进入reconciliation，绝不重新invoke builder。
12. 构造prompt fact并`operationRun.recordPrompt`一次。CAS response loss后`begin`/ITEM-04 inspect必须返回same `prompt_persisted` fact；不得重写resource或callback。
13. drop callback output graph与canonical bytes引用，进入第4.6节。

Builder callback wrapper、result、throw、late result都不写Event。`causeRef`只能由accepted bounded safe-cause owner产生；ACT-008不得hash raw error message、stack或callback source。已提交invocation fence、prompt resource或stage不可rollback/delete。

### 4.6 Resume、prompt recovery与preflight顺序

#### `builder_invocation_fenced`

1. 不resolve或invokebuilder；用derived resource ID/key调用`recoverReceipt`一次。
2. receipt存在时read→ITEM-03 codec parse→复验fingerprint/content/refs，随后`recordPrompt`。这覆盖resource commit后、aggregate fact前crash。
3. receipt可证明absent时，Operation进入`RECONCILIATION_REQUIRED`：callback可能已运行但result未durable。Provider、builder、validator calls=0。
4. storage/binding outcome unknown或corrupt同样reconciliation；不得把absence猜成callback未运行。

#### `prompt_persisted`

1. read prompt intent并用ITEM-03 codec parse；重算message intent/prompt fact。builder call0。
2. read prepared input并重验original input，供future validator；不读取Function latest。
3. 重新取得Function/input Contract/output Contract/Model use decisions与exact attachment leases。Restart后registry为空时，full descriptor reattach前稳定pre-dispatch deny；即使builder不会再调用，也必须证明frozen executable binding仍由当前Runtime接受。此规则若产品要放宽，必须先共同修订ITEM-06 attachment use Contract。
4. `ModelInputService.resolve({sessionRef,messages})`恰好一次；resource refs由ITEM-04 metadata-only batch Port绑定，body read0。`ResolvedModelInputV1` source revision必须增加closed `resourceGuardSetDigest`（无resource为固定empty-set digest），供dispatch preimage/fence复验。
5. 构造structured mode、empty Tool policy、exact model timeouts/budget。复验output Contract与structured output ref/schema fingerprint exact；capability不足或option不支持Provider0。
6. 构造第4.7节dispatch context/active-use request；调用existing Attempt ModelCall Port一次。之后terminal、unknown、output validation与active guard release只读该Port返回的same handle truth。

Prompt fact成立后任何路径builder增量call恒0。Prompt/resource guard drift发生在dispatch前时本Operation known failure；不自动refresh循环、不重build、不另建Attempt。App可按future WO-010 policy显式retry为new Operation。

### 4.7 Dispatch、output与terminal固定边界

ITEM-03 driver执行以下唯一顺序：

1. 验证same Operation/Attempt/binding/run stage；existing dispatch/terminal/reconcile直接short-circuit。
2. pure output-mode/options/request/adaptor prepare；任何deny经ITEM-04 predispatch fail，Host authorization/Provider0。
3. Host authorization `prepare`，Provider effect0；取得credential/policy/network guards与expiry。
4. 构造 `dispatchContextDigest`；ITEM-04 dispatch transaction原子复验：
   - Function current-row guard；
   - input/output Contract current-row guards；
   - Model current-row guard；
   - each ResultResource use guard + set digest；
   - credential/policy/network guards；
   - current run execution lease/fingerprint/prompt fact；
   - WO-006 Contract active-use add request。
5. 任一guard/CAS drift：fence0、Provider0、active-use0，按第5.3节形成known terminal；本Action无automatic refresh/retry loop。
6. fence success后`execute` exact一次。`known_not_dispatched`可known failure；`dispatched` consume frames；`unknown`或execute Promise不确定进入reconciliation。cancel/timeout不能覆盖unknown。
7. body只进authorized live output sink/ResultResource；journal只写bounded ref/count/digest。Provider finalize后调用WO-009 output finalizer exact一次。
8. finalizer success后绑定validated output、usage refs与result digest，ITEM-04 aggregate single CAS同时terminal Operation/Attempt。active-use只在同一durable terminal proof下release。
9. finalizer invalid/throw/timeout形成failed terminal并保留bounded evidence；post-dispatch process crash从durable output/dispatch receipt恢复。exact validator reattach可由explicit reconciliation继续validation，Provider execute增量0；无证据保持reconciliation。
10. terminal CAS loser读取current handle truth；late Provider frame/timer/cancel/finalizer结果写入增量0。

已有dispatch fence时绝不重新resolve Function/Contract/Model/attachments或authorize/execute。若恢复需要semantic validator而旧lease已随process丢失，只有exact descriptor reattach + durable provider output evidence可进入ITEM-04 explicit reconcile；该路径记录新的validation-resume receipt，但不改变original dispatch context或调用Provider。普通`run`只返回reconciliation handle，不自行假装完成reconcile。

### 4.8 Canonical IDs、preimages与result binding

`UTF8`无BOM；`FRAME(x)`为4-byte unsigned big-endian length后接bytes；`EMPTY`是zero bytes；optional absent=`FRAME(EMPTY)`，present=`FRAME(value bytes)`。ExactRef与safe integer decimal只复用accepted kernel canonical bytes；所有SHA只调用accepted browser-safe helper。Object insertion order、`localeCompare`、`toJSON`、Clock wall time、callback identity、raw key/body/owner/path不参与。

```text
runKeyDigest = SHA256(
  UTF8("prologue-product-function-run-key-v1\0")
  || FRAME(UTF8(ownerNamespaceDigest))
  || FRAME(UTF8(rawRunIdempotencyKey))
)

runCommandFingerprint = SHA256(
  UTF8("prologue-product-function-run-command-v1\0")
  || FRAME(canonicalExactRefBytes(operationRef,"operation"))
  || FRAME(canonicalExactRefBytes(attemptRef,"attempt"))
  || FRAME(UTF8(bindingDigest))
  || FRAME(UTF8(preparedFingerprint))
)

promptIntentResourceId = "pfprompt:" + digestHex(SHA256(
  UTF8("prologue-product-function-prompt-intent-id-v1\0")
  || FRAME(UTF8(runKeyDigest))
  || FRAME(canonicalExactRefBytes(operationRef,"operation"))
))

runSubkey(label) = "pfr:" + label + ":" + digestHex(SHA256(
  UTF8("prologue-product-function-run-subkey-v1\0")
  || FRAME(UTF8(runKeyDigest))
  || FRAME(UTF8(label))
))
```

label闭集=`begin,builder-fence,prompt-write,prompt-stage,predispatch-fail`。每个stage/owner写使用自己的label，不能在同一idempotency key上换bytes。raw key不进入Operation snapshot、error/log/resource ID。

```text
builderInvocationFingerprint = SHA256(
  UTF8("prologue-product-function-builder-invocation-v1\0")
  || FRAME(UTF8(runCommandFingerprint))
  || FRAME(UTF8(preparedFingerprint))
  || FRAME(promptBuilderDescriptorCanonicalBytes)
  || FRAME(UTF8(attachmentReceiptDigest))
  || FRAME(UTF8(attachmentLeaseDigest))
  || FRAME(UTF8(functionUseDecisionDigest))
  || FRAME(UTF8(inputContractUseDecisionDigest))
  || FRAME(UTF8(outputContractUseDecisionDigest))
  || FRAME(UTF8(modelUseDecisionDigest))
  || FRAME(UTF8(builderDeadlineDigest))
)

promptIntentReceiptCoreBytes =
  UTF8("prologue-product-function-prompt-intent-resource-v1\0")
  || FRAME(canonicalExactRefBytes(resourceRef,"result-resource"))
  || FRAME(canonicalExactRefBytes(sessionRef,"session"))
  || FRAME(canonicalExactRefBytes(operationRef,"operation"))
  || FRAME(canonicalExactRefBytes(attemptRef,"attempt"))
  || FRAME(UTF8("product_function_prompt_intent"))
  || FRAME(UTF8("application/vnd.prologue.model-input-intent-v1+json"))
  || FRAME(canonicalSafeIntegerDecimalBytes(canonicalUtf8Bytes))
  || FRAME(UTF8(messageIntentFingerprint))
  || FRAME(UTF8(contentDigest))

promptIntentReceiptDigest = SHA256(
  UTF8("prologue-product-function-prompt-intent-receipt-v1\0")
  || FRAME(promptIntentReceiptCoreBytes)
)

promptFactDigest = SHA256(
  UTF8("prologue-product-function-prompt-fact-v1\0")
  || FRAME(UTF8(builderInvocationFingerprint))
  || FRAME(promptIntentReceiptCoreBytes)
  || FRAME(UTF8(promptIntentReceiptDigest))
  || FRAME(UTF8(messageIntentFingerprint))
)
```

ITEM-03 `messageIntentFingerprint`必须在resource metadata I/O前只绑定caller/builder intent；`messagesFingerprint`另绑定resolved resource metadata/guards。两者不可互换。

```text
validatorUseBytes = validatorLease
  ? validatorDescriptorCanonicalBytes
    || FRAME(UTF8(validatorLease.attachmentReceiptDigest))
    || FRAME(UTF8(validatorLease.leaseDigest))
  : EMPTY

dispatchContextDigest = SHA256(
  UTF8("prologue-product-function-dispatch-context-v1\0")
  || FRAME(UTF8(runCommandFingerprint))
  || FRAME(UTF8(preparedFingerprint))
  || FRAME(UTF8(promptFactDigest))
  || FRAME(UTF8(resolvedInput.messagesFingerprint))
  || FRAME(UTF8(resolvedInput.resourceGuardSetDigest))
  || FRAME(UTF8(functionUse.decisionDigest))
  || FRAME(UTF8(inputContractUse.decisionDigest))
  || FRAME(UTF8(outputContractUse.decisionDigest))
  || FRAME(UTF8(modelUse.decisionDigest))
  || FRAME(validatorUseBytes)
  || FRAME(structuredModeCanonicalBytes)
  || FRAME(productFunctionModelCallPolicyCanonicalBytes)
)

activeUseRequestDigest = SHA256(
  UTF8("prologue-product-function-contract-active-use-request-v1\0")
  || FRAME(canonicalExactRefBytes(functionRef,"product-function"))
  || FRAME(canonicalExactRefBytes(inputContractRef,"contract"))
  || FRAME(canonicalExactRefBytes(outputContractRef,"contract"))
  || FRAME(canonicalExactRefBytes(operationRef,"operation"))
  || FRAME(canonicalExactRefBytes(attemptRef,"attempt"))
  || FRAME(UTF8(preparedFingerprint))
  || FRAME(UTF8(dispatchContextDigest))
)
```

input/output Contract refs是distinct且固定role order，不按lexical sort；这与WO-007/006 conditional rule一致。若未来允许同exact Contract承担双direction，必须先改Contract direction model与全部preimage，不能在此dedupe。

```text
validatedOutputDigest = SHA256(
  UTF8("prologue-product-function-validated-output-v1\0")
  || FRAME(UTF8(kind))
  || FRAME(UTF8(valueFingerprint))
  || FRAME(UTF8(validationReceiptDigest))
  || FRAME(resourceRef ? canonicalExactRefBytes(resourceRef,"result-resource") : EMPTY)
  || FRAME(mediaType ? UTF8(mediaType) : EMPTY)
  || FRAME(encodedBytes === undefined
      ? EMPTY : canonicalSafeIntegerDecimalBytes(encodedBytes))
  || FRAME(contentDigest ? UTF8(contentDigest) : EMPTY)
)

productFunctionResultDigest = SHA256(
  UTF8("prologue-product-function-result-v1\0")
  || FRAME(UTF8(kind))
  || FRAME(canonicalExactRefBytes(functionRef,"product-function"))
  || FRAME(canonicalExactRefBytes(inputContractRef,"contract"))
  || FRAME(canonicalExactRefBytes(outputContractRef,"contract"))
  || FRAME(canonicalExactRefBytes(modelResolutionRef,"model-resolution-receipt"))
  || FRAME(UTF8(modelResolutionReceiptDigest))
  || FRAME(canonicalExactRefBytes(operationRef,"operation"))
  || FRAME(canonicalExactRefBytes(attemptRef,"attempt"))
  || FRAME(UTF8(preparedFingerprint))
  || FRAME(UTF8(validatedOutputDigest))
  || FRAME(base10UsageReceiptCount)
  || FRAME(canonicalExactRefBytes(usageReceiptRef[0],"usage-receipt")) || ...
)

runFailureFingerprint = SHA256(
  UTF8("prologue-product-function-run-failure-v1\0")
  || FRAME(canonicalExactRefBytes(operationRef,"operation"))
  || FRAME(canonicalExactRefBytes(attemptRef,"attempt"))
  || FRAME(UTF8(runStage))
  || FRAME(UTF8(publicTerminalCode))
  || FRAME(safeCauseDigest ? UTF8(safeCauseDigest) : EMPTY)
)
```

Inline value bytes不进入Operation/Event/result digest第二次；`valueFingerprint + validationReceiptDigest`是canonical content binding，public inline value由same validated receipt projection。Resource content由ref/content digest绑定。Usage refs必须在usage owner确认durable后才进入terminal result；缺/unknown不可猜empty success。

## 5. Contract

### CTR-ITEM-05-171

- **Surface：** internal `packages/sdk/src/function/application/run-function.ts#createProductFunctionRun`；无 public export，factory 与 `ProductFunctionRunPort` 形状不变。
- **输入 / 输出：** `run({schemaVersion:1,operationRef,execute})` 的 execute 必须是 03-012 exact十九键；Function 按第 0.8 节全部校验，并在第一次 closed read 同步构造 detached frozen snapshot；`read.project` await 后只凭 snapshot 对账并调用一次 Host，返回既有 READ value + 三态 `open`。
- **稳定错误：** canonical invalid、extra / `origin` / `path`、attempt/timeout mismatch 为既有 `FUNCTION_NOT_EXECUTABLE` 且 Host=0；未 BOUND 为既有 `RECONCILIATION_REQUIRED` 且 Host=0；不新增或改写错误。
- **Mock / 消费方：** 既有 `FX-ITEM-05-171` / `run-function.test.ts` recording Host；helper 先改成 Host-valid string token/body，再用 deferred `read.project` mutation red/green；ITEM-03 `model-network-host-port.test.ts` 为真实十九键 Host regression。
- **版本：** `1`。security-conforming correction；public / Port / error / Operation state / Effect / open三态版本不变。

### 5.1 CTR-ITEM-05-005 run slice六要素

| 要素 | Conditional fixed target |
|---|---|
| Surface | public `ProductFunctionApi.run<TOutput>(RunProductFunctionInputV1)`；internal `ProductFunctionOperationRunPort`、`ProductFunctionFrozenUsePort`、`ProductFunctionPromptIntentPort`、`ProductFunctionPreparedModelCallPort`、`ProductFunctionOutputFinalizerPort` |
| Input | exact prepared Operation ref + run key；所有Function/Contract/input/Model/descriptors/deadline从durable preparation binding恢复；public不能补交 |
| Output | same ITEM-04 `OperationHandle<ProductFunctionResultV1<TOutput>>`；run不创建Operation/Attempt；typed terminal result只来自validated output receipt |
| Stable error | 第5.3/5.4节closed mapping；begin前reject与begin后handle terminal/reconcile严格分开 |
| Mock / consumers | recording Operation/freeze/attachment/model/input/resource/model-call/finalizer Ports；WO-009/010/011/012/013、ITEM-03/04；Mock不声称Host transaction/network/durability/callback purity |
| Version | invocation/run/prompt/result schema `1`；state/preimage/guard/timeout/error/result key变化均为breaking + security review |

### 5.2 Required source-level terminal codes

```ts
export type ProductFunctionRunPreDispatchTerminalCodeV1 =
  | "PROMPT_BUILDER_MISSING"
  | "PROMPT_BUILDER_FINGERPRINT_MISMATCH"
  | "VALIDATOR_MISSING"
  | "VALIDATOR_FINGERPRINT_MISMATCH"
  | "PROMPT_BUILDER_THREW"
  | "PROMPT_BUILDER_TIMEOUT"
  | "PROMPT_OUTPUT_INVALID"
  | "FUNCTION_NOT_EXECUTABLE"
  | "MODEL_RESOLUTION_FAILED"
  | "FUNCTION_CANCELLED"
  | "FUNCTION_TIMEOUT";

export type ProductFunctionRunTerminalCodeV1 =
  | ProductFunctionRunPreDispatchTerminalCodeV1
  | "VALIDATOR_THREW"
  | "VALIDATOR_TIMEOUT"
  | "FUNCTION_OUTPUT_INVALID"
  | "FUNCTION_EXECUTION_FAILED"
  | "RECONCILIATION_REQUIRED";
```

shared `ContractFunctionError.code`必须新增 `IDEMPOTENCY_CONFLICT`与`FUNCTION_EXECUTION_FAILED`，不能把它们伪装成`FUNCTION_INVALID`或`MODEL_RESOLUTION_FAILED`。`IDEMPOTENCY_CONFLICT`只表示same run identity已有different command bytes；`FUNCTION_EXECUTION_FAILED`只表示known provider/transport/output-sink/usage/terminal dependency failure且dispatch certainty已由source receipt证明。Provider outcome uncertain永远是`RECONCILIATION_REQUIRED`。

Retry/recovery target：

| Code | retry | recovery |
|---|---|---|
| input/ref/schema malformed、`PROMPT_OUTPUT_INVALID`、`FUNCTION_OUTPUT_INVALID` | `never` | `fix_input` |
| attachment missing/mismatch | `after_reattach` | `reattach` |
| `MODEL_RESOLUTION_FAILED`、`FUNCTION_EXECUTION_FAILED`、builder/validator throw或phase timeout | `new_operation` | `retry_as_new` |
| `FUNCTION_CANCELLED`、`FUNCTION_TIMEOUT` | `new_operation` | `retry_as_new` |
| `IDEMPOTENCY_CONFLICT`、`CONTRACT_MISMATCH` | `never` | `contract_review` |
| `RECONCILIATION_REQUIRED` | `never` | `reconcile` |

本Action不决定future WO-010 retry eligibility或override；表只给public guidance，实际retry仍必须由terminal receipt与Function policy共同授权。

### 5.3 Source error mapping与唯一优先级

#### Begin前（Promise可reject）

| Priority | condition / source | public code | writes / downstream |
|---:|---|---|---|
| 1 | wrapper/schema/ref/key malformed | `FUNCTION_INVALID` + one safe issue | all 0 |
| 2 | Operation absent/foreign/wrong kind，或preparation未ready | `FUNCTION_NOT_EXECUTABLE` | run writes0；Function/Model/attachment/Provider0 |
| 3 | durable preparation binding/handle/source shape corrupt | `CONTRACT_MISMATCH` | run writes0；owner recovery required |
| 4 | same run key different command，或Operation已由different key绑定 | `IDEMPOTENCY_CONFLICT` | existing aggregate unchanged；downstream0 |
| 5 | begin commit outcome无法证明且无handle truth | `RECONCILIATION_REQUIRED` | 不自动begin；所有后续0 |

Absent与foreign owner必须同形同code；error可回显caller提交的Operation ref，不回显owner/current state/Function/Contract/model。已有failed/cancelled/terminal/reconcile Operation不是new error source：ITEM-04返回same handle truth。

#### Accepted run command后（必须先形成handle truth）

固定检查顺序：existing terminal/reconcile → operation cancel/deadline → Function use → input Contract use → output Contract use → builder attachment → validator attachment → Model use → prepared input integrity → builder fence/callback/deadline → prompt codec/resource → Model input/resource → options/adapter/authorization → dispatch guards → Provider/output/finalizer/usage/terminal。

| Source condition | Product Function terminal code | Provider calls |
|---|---|---:|
| Function/Contract tombstone policy deny、scope/ref/fingerprint/guard drift | `FUNCTION_NOT_EXECUTABLE` | 0 |
| builder slot absent | `PROMPT_BUILDER_MISSING` | 0 |
| builder descriptor/binding drift | `PROMPT_BUILDER_FINGERPRINT_MISMATCH` | 0 |
| output validator slot absent | `VALIDATOR_MISSING` | 0 |
| output validator descriptor/binding drift | `VALIDATOR_FINGERPRINT_MISMATCH` | 0 |
| Model resolution/use/capability/credential/adapter deny before fence | `MODEL_RESOLUTION_FAILED` | 0 |
| prepared input/resource/prompt fact corrupt或source success shape malformed | `RECONCILIATION_REQUIRED` | 0 |
| builder throws/rejects safe known result | `PROMPT_BUILDER_THREW` | 0 |
| builder phase expiry whileoperation active | `PROMPT_BUILDER_TIMEOUT` | 0 |
| outer operation expiry / trusted lifecycle cancel | `FUNCTION_TIMEOUT` / `FUNCTION_CANCELLED` | 0 before fence |
| builder output/message grammar invalid | `PROMPT_OUTPUT_INVALID` | 0 |
| prompt/input resource known unavailable/stale or Model input resource unsupported | `FUNCTION_NOT_EXECUTABLE` | 0 |
| request/options/structured mode unsupported | `MODEL_RESOLUTION_FAILED` | 0 |
| known transport/provider/output-sink/usage failure | `FUNCTION_EXECUTION_FAILED` | 0 or 1 according durable dispatch receipt |
| JSON syntax/schema/semantic issues | `FUNCTION_OUTPUT_INVALID` | 1 |
| semantic callback throws / phase timeout | `VALIDATOR_THREW` / `VALIDATOR_TIMEOUT` | 1 |
| execute/publish/terminal outcome uncertain、post-fence crash无可判receipt | `RECONCILIATION_REQUIRED` | never increment on recovery |

Source error只按closed `code/outcome`映射；不读message、stack、cause或duck-type。`CONTRACT_MISMATCH`或foreign throw发生在run command accepted后不能以reject留下running Operation：它先使aggregate进入reconciliation，再由handle公开`RECONCILIATION_REQUIRED`；内部review记录不含body。

#### Async race precedence

- 每个await先复验source outcome；malformed/unknown commit先reconciliation，不能被较晚cancel/timeout覆盖。
- verified owner receipt先提交对应aggregate CAS；CAS若观察existing terminal/reconcile，existing truth获胜。
- known-no-commit error才调用deadline classifier；classifier返回active后才提交business failure。
- Builder/result Promise与deadline wake-up的settlement顺序不是terminal线性化点；ITEM-04 CAS才是。
- dispatch fence后Host `unknown`高于later cancel/timeout/known parser failure；只能reconcile。
- terminal一旦存在，late callback/frame/timer/abort/resource result全部write0。

### 5.4 Error shape、safe context与redaction

所有公开error `message===code`，`name/message` non-enumerable，`stack=undefined`，object与nested refs/issues frozen，无`cause`。Enumerable own keys exact：

| Error family | own enumerable keys |
|---|---|
| malformed public input | `code,retry,recovery,issueRefs`；singleton issue `{code,path}` |
| inspect/idempotency/begin error with validated ref | `code,retry,recovery,operationRef` |
| Function attachment/use terminal | `code,retry,recovery,functionRef,operationRef` |
| Contract attachment/use/output terminal | `code,retry,recovery,contractRef,operationRef`；只允许output Contract ref用于validator/output错误 |
| Model/provider known terminal | `code,retry,recovery,operationRef,causeRef`；`causeRef`若source absent则物理absent |
| reconcile terminal | `code,retry,recovery,operationRef,causeRef`；optional absent物理absent |

Safe input issue codes仅允许：

```ts
export type RunProductFunctionInputIssueCodeV1 =
  | "FUNCTION_RUN_INPUT_INVALID"
  | "FUNCTION_RUN_SCHEMA_VERSION_INVALID"
  | "FUNCTION_RUN_OPERATION_REF_INVALID"
  | "FUNCTION_RUN_IDEMPOTENCY_KEY_INVALID";
```

path precedence exact outer shape → `/schemaVersion` → `/preparedOperationRef` → `/idempotencyKey`；extra own key取UTF-16 code-unit最小并RFC6901 escape。Proxy trap/unsafe introspection path=`""`。issue/path ≤256 UTF-8 bytes，不含field value。

Error、Event、log、fixture、result metadata不得含raw key、owner namespace、input、prompt/messages/tool arguments、output/provider frame、schema fragment、callback/function text、stack、credential/authorization/header/endpoint、runtime lease/token、absolute path。Exact refs、bounded code/path、digests、counts与Host-minted safe `causeRef`允许。

### 5.5 State/CAS/idempotency/lease invariant

```text
preparation ready
  --begin run command CAS--------------------> run_reserved
run_reserved
  --builder invocation fence CAS------------> builder_invocation_fenced
builder_invocation_fenced
  --prompt resource + prompt fact CAS--------> prompt_persisted
prompt_persisted
  --ITEM-03 preflight/fence------------------> model_call_active
model_call_active
  --durable success/failure/cancel CAS-------> terminal
any pre-dispatch stage
  --known deny/cancel/timeout CAS------------> terminal
builder fenced without recoverable prompt
  --crash/unknown----------------------------> reconciliation_required
dispatch fenced without certain terminal
  --crash/unknown----------------------------> reconciliation_required
terminal / reconciliation_required----------> immutable to ordinary run
```

- Operation aggregate唯一保存run command/stage/facts；prompt resource、frozen bundles、model receipt各自留在其owner，ACT-008无ledger/index/cache。
- same key/same command并发只允许一个execution lease；others join。same key/different command conflict；different key不能给同Operation第二run。
- execution lease current-holder/fencing由ITEM-04/LeaseStore owner实现；ACT-008无mutex/Map/TTL计算。Lease expiry不释放Contract active-use、不取消Provider、不授权重调callback。
- `builder_invocation_fenced`是at-most-once fence，不是callback completed proof；`prompt_persisted`才允许无builder恢复。
- dispatch fence是Provider at-most-once fence，不是Provider completed proof；只有Host receipt/evidence可settle。
- terminal/result immutable；ordinary run不能从reconcile回到active。explicit reconcile/retry分别由ITEM-04/WO-010 owner处理。

## 6. 行为与边界

### 6.1 Cancel、phase timeout与Promise drop

- Public run没有`AbortSignal`。Caller在调用前不调用即0 effect；begin后丢弃Promise不取消run，Runtime仍必须观察continuation避免unhandled rejection。
- Caller已知prepared Operation ref，可通过ITEM-04公开Operation/Session lifecycle请求cancel；ACT-008只接收callContext.signal与aggregate outcome。
- Builder/validator signal是cooperative；callback忽略signal时trusted phase wake-up可推进terminal CAS，late callback结果discard。JS无法杀死arbitrary closure，Contract不声称preemption。
- Fence前cancel可terminal cancelled且Provider0。Fence后cancel必须由Host closed dispatch outcome判断；无法证明not-dispatched时reconciliation，不覆盖可能计费请求。
- Operation deadline从WO-007 begin首次accepted Clock reading开始，prepare耗时已经消耗budget；run不得重新起算。Builder/model/validator phase timeout均受outer deadline上限。
- 不使用`Date.now`、`performance.now`、`setTimeout`、sleep或test wall time作为事实。Clock Port wake-up与aggregate CAS是唯一裁决链。

### 6.2 Crash/restart恢复矩阵

| Crash point | Durable truth | Explicit same-key run / owner recovery | callback / Provider increment |
|---|---|---|---:|
| before run begin | preparation ready | begin normally | 0 / 0 before progress |
| begin response loss | none或run_reserved | ITEM-04 same key inspect；不能自动second begin | 0 / 0 |
| after run_reserved before builder fence | run_reserved | new execution lease may resume | builder may become1 / Provider0 |
| builder fence before callback call | builder_invocation_fenced | cannot know process instruction boundary；reconcile, no call | 0 / 0 on recovery |
| callback pending/completed before prompt write | builder_invocation_fenced | recover deterministic resource；absent→reconcile | 0 / 0 on recovery |
| prompt write committed before prompt fact | resource + builder fence | recover receipt/read/parse→record fact | 0 / 0 |
| prompt fact response loss | prompt_persisted maybe | begin/inspect original fact | 0 / 0 |
| prompt persisted before dispatch fence | prompt fact | reattach exact descriptors、read prompt/input、resume preflight | 0 / at most1 later |
| dispatch fence commit response loss | fenced maybe | ITEM-04/Host inspect only | 0 / 0 on recovery |
| Provider completed before output publish | fence + Host receipt/evidence | owner settles or reconcile；never request | 0 / 0 |
| output published before validation/terminal | output ref + fence | explicit recovery with exact validator reattach | 0 / 0 |
| terminal commit response loss | terminal maybe | same handle replay | 0 / 0 |

在builder fence与dispatch fence两个unknown窗口，availability让位于at-most-once。任何“crash后重调builder/Provider”的测试替代实现必须被mutation oracle杀死。

### 6.3 Attachment、delete与guard races

- resolve builder/validator先linearize，随后detach时当前stack-held lease仍可用；detach先linearize则missing/mismatch，callback/Provider0。
- process restart使lease全部丢失。Prompt未持久化时不能重调builder；prompt已持久化时仍需exact descriptor reattach才能继续本target的frozen-use proof，但builder call0。
- Function preserve-delete在dispatch前可继续old frozen snapshot，但current tombstone guard必须参与fence；不能换latest。
- Contract delete在active-use guard建立前赢则run deny、Provider0；dispatch fence/guard先赢则delete见in-use。terminal durable release后future delete才可成功；unknown不释放。
- Model preserve-delete遵循ITEM-03 decision/fence guard；Credential/Policy mutation必须在Host authorization/fence复验。old receipt不是永久执行权。
- ResultResource purge先赢则resource guard/fence失败；fence/use relation先赢则purge拒绝。ACT-008不读manifest或自建lease。

### 6.4 Security/trust boundary

- App PromptBuilder/validator closure是explicit trusted App code，不是sandbox。Runtime只缩小传入capability，不检查function source、purity、determinism或side effect。
- callback不clone/freeze/bind/wrap/hash/serialize；lease metadata可copy/freeze，function identity不进digest。不得用wrapper解决callback shape。
- Prepared input/prompt/output bytes通过controlled ResultResource；public result/error/event只携带safe ref/digest/count。JS不接触secret、Host token、endpoint/header/path。
- `AbortSignal`、execution lease、provider adapter、validator/builder function与deadline promise均process-local；不可编码、postMessage、Store、Event、log或public export。
- Mock只证明call order、state/preimage/error parity；不证明Host atomicity、encryption、network dispatch certainty、Clock accuracy、callback authenticity或process crash durability。

### 6.5 当前 write allowlist / denylist

页首 `ready/ready` 只授权 detached execute snapshot correction，exact allowlist 为：

```text
packages/sdk/src/function/application/run-function.ts
packages/sdk/test/item-05/run-function.test.ts
docs/items/ITEM-05-contract-product-function/contract.md
docs/items/ITEM-05-contract-product-function/behavior.md
docs/items/ITEM-05-contract-product-function/README.md
docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md
```

`function-run.ts` domain 与 `run-function.ts` Port 的十九键、三态和公开类型已经足够；本 correction 不需要也不允许修改 domain / Port。若实现必须改它们，说明 correction 已越过稳定 Contract，应停止并回到设计复核。禁止改 BEGIN～READ 产品、03-012 execute、12-005、007 整页、`permissions/default.toml`。禁止 `fetch` / `origin` / `path` / `Date`。禁止 ResultResource sink。

永久denylist：

- 其他ITEM-05 source/test/fixture、WO-001～007/009以后实现、shared public/testing entrypoint、API Report、example、consumer migration。
- ITEM-02/03/04/06 source；缺symbol必须回唯一owner修订，不能复制到Function目录。
- package/lock/tsconfig/export/generated bundle/coverage/cache/node_modules。
- Rust/Tauri/Host/Store/Provider/Credential/Policy/Tool/Agent source或raw repository。
- second Operation/Attempt/Event/Resource/Usage writer、second attachment registry/freeze truth、retained `Map`/`WeakMap`/mutex/ledger/journal/terminal latch。closed parser 内不跨调用保存状态的局部 `Map` / `Set` 允许继续使用。
- raw `fetch`/network/fs/path/env/secret、ambient Clock/random、automatic retry/failover、latest/name-only lookup、callback serialization/wrapper。
- schema/message/resource/provider parser、output validation engine或Function/Contract Admin mutation。

## 7. 验收

### 7.0 已验收 Host execute leftover baseline

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-function.test.ts
node scripts/check-architecture.mjs --verify-only
```

现有 focused baseline 必须保持：合法十九键 + matching executeIntent → Host execute=1 且 `open.status` 为三态之一；extra-key / origin / path / fetch Host=0；未 BOUND `RECONCILIATION_REQUIRED` Host=0；attempt 或 timeout mismatch Host=0；`SEND_CLOSED` 不得作为合法十九键的期望。不占用 `FX-ITEM-05-015`。

字母页 BEGIN～READ 的历史验收仍有效。sink / 007 / 12-005 不在本页 DoD。

### 7.0.1 当前 correction 的首个红灯与 direct gates

先把既有 `legalExecute` 对齐真实 Host Contract：`useTokenRef="tok:legal-1"`，`body="e30="`；其余十九键保持 03-012 Host-valid。首个红灯必须加在同一 `packages/sdk/test/item-05/run-function.test.ts`：用 deferred barrier 让 `operation.inspectProductFunctionPreparation`（即 `read.project` 的 await 窗口）保持 pending；调用 `run` 时传入由该 helper 值构造但 outer 与 `attemptRef` 可变的合法十九键 execute；确认校验已经发生且 Host 尚未调用后，修改原 outer 与 nested ref（至少修改 `attemptRef.revision`，并新增 `origin` 或把 `body` 改为另一 string），再释放 barrier。当前实现应使该测试失败；修复后必须同时证明：

1. Host 收到的不是 caller 原对象，而是校验时值构造的 fresh closed snapshot；
2. snapshot outer 与七个 nested ExactRef 均 frozen，十九键顺序和值等于 mutation 前输入；`body` 是 immutable string primitive；
3. caller mutation 不改变 durable 对账或 Host input，Host execute 仍恰好一次；
4. mutation 前就带 extra / `origin` / `path` 的输入仍在 Function 层拒绝，Host execute=0；不得把安全责任下推给 Host 二次拒绝。
5. focused 还必须按 03-012 分组覆盖 consumer admission：wrong-kind/非 closed ref、preparation ref revision/prefix、bad digest、invalid safe identifier、三个 timeout 的各自边界及 connect/idle>total、empty/non-string body；每组 canonical invalid 都是 `FUNCTION_NOT_EXECUTABLE` 且 Host execute=0。无需机械复制 19 个 case，但十九键必须全部由 snapshot oracle逐键核对，不能把未解释 object 原样透传。

当前 correction 的 absolute gates 固定为：

```bash
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-05/run-function.test.ts
node node_modules/vitest/vitest.mjs run --no-cache packages/sdk/test/item-03/model-network-host-port.test.ts
node scripts/check-architecture.mjs --verify-only
git diff --check
```

下列两条全仓可见性命令继续运行，但当前基线不是 green，不能伪报 exit 0：

```bash
node node_modules/typescript/bin/tsc --noEmit --pretty false --strict --target ES2024 --module NodeNext --moduleResolution NodeNext --lib ES2024,DOM,DOM.Iterable --types node --skipLibCheck false packages/sdk/src/function/application/run-function.ts packages/sdk/test/item-05/run-function.test.ts
node scripts/check-docs.mjs
```

本 correction 开工前，上述 strict TypeScript 命令已有 `54` 条诊断、`check-docs` 也被仓库历史 WO 文件名/章节债阻塞；两者不属于本次六文件安全修复的产品范围。验收不得把它们删除或称为通过，而是由 fresh scoped reviewer 在同一 compiler config 下比较 pre-correction HEAD 与候选的 `file + TS code + message` 诊断多重集，要求新增诊断为 `0`；同时要求六个 allowlist path 没有新增 `DOCS_INVALID`。历史 `54` 条 TypeScript debt 与全仓 docs debt 仍保留为后续 owner closure，不能因本 correction accepted 而关闭。

最后核对实际 diff 只含第 6.5 节六个 allowlist path。focused 必须先见到上述 mutation 红灯，再实现转绿；其余 gate 只在 correction 候选稳定后运行一次。不创建 baseline 文件、evidence artifact、checksum 或专用比较 runner。

### 7.1 FX-ITEM-05-005 closed schema（历史整页目标；本剩余产品不占用）

`packages/sdk/test/fixtures/item-05/function-run-v1.json` top-level own keys exact `schemaVersion,fixtureId,source,seeds,cases,mutants`；`schemaVersion=1`、`fixtureId="FX-ITEM-05-005"`。所有object plain/closed，arrays保持声明顺序；optional字段用explicit union而不是extra/undefined。

```ts
interface ProductFunctionRunFixtureV1 {
  readonly schemaVersion: 1;
  readonly fixtureId: "FX-ITEM-05-005";
  readonly source: Readonly<{
    preparationFixtureId: "FX-ITEM-05-015";
    preparationFixtureSha256: `sha256:${string}`;
    modelResolutionUseFixtureId: "FX-ITEM-03-024";
    modelResolutionUseFixtureSha256: `sha256:${string}`;
    modelInputFixtureId: "FX-ITEM-03-021";
    modelInputFixtureSha256: `sha256:${string}`;
    operationContractSha256: `sha256:${string}`;
    resourceContractSha256: `sha256:${string}`;
    freezeContractSha256: `sha256:${string}`;
    modelCallContractSha256: `sha256:${string}`;
  }>;
  readonly seeds: readonly ProductFunctionRunSeedV1[];
  readonly cases: readonly ProductFunctionRunCaseV1[];
  readonly mutants: readonly ProductFunctionRunMutantV1[];
}

interface ProductFunctionRunSeedV1 {
  readonly seedId:
    | "inline-text"
    | "resource-output"
    | "semantic-output"
    | "restart-prompt";
  readonly sessionRef: ExactRef<"session">;
  readonly operationRef: ExactRef<"operation">;
  readonly attemptRef: ExactRef<"attempt">;
  readonly functionRef: ExactRef<"product-function">;
  readonly inputContractRef: ExactRef<"contract">;
  readonly outputContractRef: ExactRef<"contract">;
  readonly runKeyDigest: `sha256:${string}`;
  readonly runCommandFingerprint: `sha256:${string}`;
  readonly preparedFingerprint: `sha256:${string}`;
  readonly builderInvocationFingerprint: `sha256:${string}`;
  readonly promptIntentResourceRef: ExactRef<"result-resource">;
  readonly messageIntentFingerprint: `sha256:${string}`;
  readonly promptFactDigest: `sha256:${string}`;
  readonly messagesFingerprint: `sha256:${string}`;
  readonly resourceGuardSetDigest: `sha256:${string}`;
  readonly dispatchContextDigest: `sha256:${string}`;
  readonly validatedOutputDigest: `sha256:${string}`;
  readonly resultDigest: `sha256:${string}`;
}

type ProductFunctionRunFixtureStageV1 =
  | "preparation_ready"
  | "run_reserved"
  | "builder_invocation_fenced"
  | "prompt_persisted"
  | "model_call_active"
  | "terminal"
  | "reconciliation_required";

interface ProductFunctionRunCallCountsV1 {
  readonly operation: number;
  readonly preparedInput: number;
  readonly functionUse: number;
  readonly inputContractUse: number;
  readonly outputContractUse: number;
  readonly builderRegistry: number;
  readonly validatorRegistry: number;
  readonly modelUse: number;
  readonly builder: number;
  readonly promptResource: number;
  readonly modelInput: number;
  readonly modelCall: number;
  readonly provider: number;
  readonly finalizer: number;
}

interface ProductFunctionRunCaseV1 {
  readonly caseId: ProductFunctionRunCaseIdV1;
  readonly seedId: ProductFunctionRunSeedV1["seedId"];
  readonly startStage: ProductFunctionRunFixtureStageV1;
  readonly fault: ProductFunctionRunCaseIdV1 | null;
  readonly expectedOutcome: "handle" | "reject";
  readonly expectedCode: ProductFunctionRunTerminalCodeV1 |
    "FUNCTION_INVALID" | "IDEMPOTENCY_CONFLICT" |
    "CONTRACT_MISMATCH" | null;
  readonly expectedFinalStage: ProductFunctionRunFixtureStageV1;
  readonly expectedCalls: ProductFunctionRunCallCountsV1;
  readonly expectedDigest: `sha256:${string}`;
}

interface ProductFunctionRunMutantV1 {
  readonly mutantId: ProductFunctionRunMutantIdV1;
  readonly mutation: ProductFunctionRunMutantIdV1;
  readonly expectedCaseIds: readonly [
    ProductFunctionRunCaseIdV1,
    ...ProductFunctionRunCaseIdV1[],
  ];
  readonly mustNotCall: readonly (keyof ProductFunctionRunCallCountsV1)[];
}
```

`source`每个 SHA 是lowercase `sha256:<64 hex>`，必须在fixture authoring review中从accepted upstream实际文件离线取得。`seeds` exact顺序为 `inline-text,resource-output,semantic-output,restart-prompt`。Fixture无input/prompt/output/provider body、resource bytes、secret、credential、endpoint/header、raw owner/key、callback、cause、stack或absolute path。

### 7.2 Exact 60 cases

`ProductFunctionRunCaseIdV1`闭集及顺序：

```text
RUN-01-inline-happy
RUN-02-resource-happy
RUN-03-semantic-happy
RUN-04-same-key-running-join
RUN-05-same-key-terminal-replay
RUN-06-invalid-wrapper
RUN-07-invalid-schema-version
RUN-08-invalid-operation-ref
RUN-09-invalid-key
RUN-10-preparation-not-ready
RUN-11-wrong-operation-kind
RUN-12-idempotency-conflict
RUN-13-function-use-denied
RUN-14-input-contract-use-denied
RUN-15-output-contract-use-denied
RUN-16-builder-missing
RUN-17-builder-fingerprint-mismatch
RUN-18-validator-missing
RUN-19-validator-fingerprint-mismatch
RUN-20-model-use-denied
RUN-21-prepared-input-corrupt
RUN-22-builder-fence-cas-loss
RUN-23-builder-throws
RUN-24-builder-timeout
RUN-25-operation-timeout-before-builder
RUN-26-cancel-before-builder
RUN-27-prompt-output-wrapper-invalid
RUN-28-prompt-message-invalid
RUN-29-prompt-resource-happy
RUN-30-prompt-resource-response-loss-committed
RUN-31-prompt-resource-response-loss-absent
RUN-32-prompt-fact-cas-response-loss
RUN-33-restart-before-builder-fence
RUN-34-restart-after-builder-fence-with-resource
RUN-35-restart-after-builder-fence-no-resource
RUN-36-restart-after-prompt-builder-detached
RUN-37-model-input-text-only
RUN-38-model-input-resource-guard
RUN-39-model-input-resource-stale
RUN-40-structured-capability-denied
RUN-41-option-preflight-denied
RUN-42-dispatch-guard-contract-delete-wins
RUN-43-dispatch-fence-wins-contract-delete
RUN-44-provider-known-not-dispatched
RUN-45-provider-dispatched-success
RUN-46-provider-open-unknown
RUN-47-provider-crash-after-dispatch
RUN-48-output-schema-invalid
RUN-49-output-semantic-invalid
RUN-50-validator-throws
RUN-51-validator-timeout
RUN-52-output-resource-publish-response-loss
RUN-53-usage-commit-failure
RUN-54-terminal-cas-response-loss
RUN-55-cancel-vs-dispatch-fence
RUN-56-timeout-vs-provider-unknown
RUN-57-concurrent-run-single-worker
RUN-58-detach-before-vs-after-lease
RUN-59-promise-drop-no-cancel
RUN-60-redaction-private-marker
```

Cases必须精确证明：

- RUN-01～05：same Operation/Attempt/handle、typed/resource result、same-key增量callback/provider=0。
- RUN-06～12：begin前reject/preparation/wrong kind/conflict precedence，Function/attachment/Provider0。
- RUN-13～21：exact use/attachment/Model/input deny顺序和safe mapping。
- RUN-22～36：builder fence、at-most-once、prompt resource、response loss与restart；RUN-35 builder/provider增量0且reconcile。
- RUN-37～43：ITEM-03 canonical input、resource guards、structured/options、Contract delete/fence不能both-success。
- RUN-44～47：known-not-dispatched/dispatched/unknown/crash certainty；recovery Provider增量0。
- RUN-48～54：schema/semantic/validator/resource/usage/terminal；invalid无typed value，response lossinspect original。
- RUN-55～60：CAS race、single worker、lease/detach、Promise drop、redaction。Race脚本必须指定winner，不允许“任一结果都可”。

### 7.3 Exact 30 mutation targets与独立oracle

`ProductFunctionRunMutantIdV1`闭集及顺序：

```text
RMUT-01-create-second-operation
RMUT-02-create-second-attempt
RMUT-03-trust-caller-binding
RMUT-04-skip-prepared-fingerprint
RMUT-05-use-latest-function
RMUT-06-use-latest-contract
RMUT-07-reresolve-purpose
RMUT-08-skip-builder-invocation-fence
RMUT-09-reinvoke-builder-after-crash
RMUT-10-keep-prompt-memory-only
RMUT-11-json-stringify-prompt
RMUT-12-skip-prompt-content-digest
RMUT-13-use-message-intent-as-resolved-fingerprint
RMUT-14-skip-builder-lease
RMUT-15-skip-validator-lease
RMUT-16-wrapper-or-bind-callback
RMUT-17-copy-model-total-to-connect-idle
RMUT-18-js-timer-terminal
RMUT-19-skip-function-record-guard
RMUT-20-skip-contract-record-guard
RMUT-21-skip-model-record-guard
RMUT-22-skip-resource-record-guard
RMUT-23-add-active-use-after-fence
RMUT-24-release-active-use-on-unknown
RMUT-25-dispatch-before-fence
RMUT-26-repeat-provider-after-unknown
RMUT-27-typed-value-before-validation
RMUT-28-inline-overflow-to-resource
RMUT-29-late-callback-overwrites-terminal
RMUT-30-leak-private-marker
```

Oracle independence要求：

1. literal expected digest由test author用Node built-in `crypto`的独立FRAME实现离线生成后写死；运行fixture test时不得调用production hash/canonical helper生成expected。
2. independent reducer oracle只接受fixture stage/fault和recorded owner outcomes，按本页transition table计算expected call order/final state；不import production reducer/service。
3. recording Ports保存method name与safe digests，正文/callback/secret不进入recording。它们不实现Host transaction；delete/fence winner由fixture脚本显式给定。
4. 每个mutant至少一个`expectedCaseIds`杀死；suite必须验证30个全部被杀、case references有效、`mustNotCall`无duplicate。
5. focused test除fixture驱动外，必须用source mutation harness或test-local strategy injection真实证明mutant改变会失败；仅grep source字符串不算mutation kill。
6. preimage oracle对每个ref revision、field order、optional absence、lease/decision/guard/message/result digest一位变化敏感；hash equality不替代canonical bytes equality。

### 7.4 历史完整父 Action 的 Exact direct argv（当前不运行）

本节只保留历史完整父 Action 的未完成验收目标，不属于第 0.8 节 correction DoD。历史父 Action 仍 `incomplete/blocked` 时，第 1 条必须抛 `HISTORICAL_PARENT_NOT_ACCEPTED`，后续第 2～6 条不得执行；不能因为页首当前 correction 为 `ready/ready` 而误跑。未来 15 个 blockers 全部关闭后，先把“历史父 Action 状态”更新为 `ready / ready` 并重新逐字段设计这些命令。

1. Design/source gate：

```json
["node","--input-type=module","--eval","import{existsSync,readFileSync}from'node:fs';import{createHash}from'node:crypto';const w=readFileSync('docs/items/ITEM-05-contract-product-function/work-orders/WO-ITEM-05-008.md','utf8'),h=w.slice(0,w.indexOf('## 0.'));if(!h.includes('| 历史父 Action 状态 | `ready / ready`'))throw new Error('HISTORICAL_PARENT_NOT_ACCEPTED');const fs=['packages/sdk/src/function/domain/function-run.ts','packages/sdk/src/function/ports/run-function.ts','packages/sdk/src/function/application/run-function.ts','packages/sdk/test/fixtures/item-05/function-run-v1.json','packages/sdk/test/item-05/run-function.test.ts'];for(const p of fs)if(!existsSync(p))throw new Error('SOURCE_MISSING:'+p);const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');for(const p of fs)if(!/^[a-f0-9]{64}$/.test(sha(p)))throw new Error('SOURCE_SHA:'+p)"]
```

2. Closed fixture shape/order/sensitive scan：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const p='packages/sdk/test/fixtures/item-05/function-run-v1.json',x=JSON.parse(readFileSync(p,'utf8')),keys=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===[...k].sort().join(','),dig=v=>typeof v==='string'&&/^sha256:[a-f0-9]{64}$/.test(v),seeds='inline-text,resource-output,semantic-output,restart-prompt'.split(','),cases='RUN-01-inline-happy,RUN-02-resource-happy,RUN-03-semantic-happy,RUN-04-same-key-running-join,RUN-05-same-key-terminal-replay,RUN-06-invalid-wrapper,RUN-07-invalid-schema-version,RUN-08-invalid-operation-ref,RUN-09-invalid-key,RUN-10-preparation-not-ready,RUN-11-wrong-operation-kind,RUN-12-idempotency-conflict,RUN-13-function-use-denied,RUN-14-input-contract-use-denied,RUN-15-output-contract-use-denied,RUN-16-builder-missing,RUN-17-builder-fingerprint-mismatch,RUN-18-validator-missing,RUN-19-validator-fingerprint-mismatch,RUN-20-model-use-denied,RUN-21-prepared-input-corrupt,RUN-22-builder-fence-cas-loss,RUN-23-builder-throws,RUN-24-builder-timeout,RUN-25-operation-timeout-before-builder,RUN-26-cancel-before-builder,RUN-27-prompt-output-wrapper-invalid,RUN-28-prompt-message-invalid,RUN-29-prompt-resource-happy,RUN-30-prompt-resource-response-loss-committed,RUN-31-prompt-resource-response-loss-absent,RUN-32-prompt-fact-cas-response-loss,RUN-33-restart-before-builder-fence,RUN-34-restart-after-builder-fence-with-resource,RUN-35-restart-after-builder-fence-no-resource,RUN-36-restart-after-prompt-builder-detached,RUN-37-model-input-text-only,RUN-38-model-input-resource-guard,RUN-39-model-input-resource-stale,RUN-40-structured-capability-denied,RUN-41-option-preflight-denied,RUN-42-dispatch-guard-contract-delete-wins,RUN-43-dispatch-fence-wins-contract-delete,RUN-44-provider-known-not-dispatched,RUN-45-provider-dispatched-success,RUN-46-provider-open-unknown,RUN-47-provider-crash-after-dispatch,RUN-48-output-schema-invalid,RUN-49-output-semantic-invalid,RUN-50-validator-throws,RUN-51-validator-timeout,RUN-52-output-resource-publish-response-loss,RUN-53-usage-commit-failure,RUN-54-terminal-cas-response-loss,RUN-55-cancel-vs-dispatch-fence,RUN-56-timeout-vs-provider-unknown,RUN-57-concurrent-run-single-worker,RUN-58-detach-before-vs-after-lease,RUN-59-promise-drop-no-cancel,RUN-60-redaction-private-marker'.split(','),mutants=Array.from({length:30},(_,i)=>'RMUT-'+String(i+1).padStart(2,'0')+'-'+['create-second-operation','create-second-attempt','trust-caller-binding','skip-prepared-fingerprint','use-latest-function','use-latest-contract','reresolve-purpose','skip-builder-invocation-fence','reinvoke-builder-after-crash','keep-prompt-memory-only','json-stringify-prompt','skip-prompt-content-digest','use-message-intent-as-resolved-fingerprint','skip-builder-lease','skip-validator-lease','wrapper-or-bind-callback','copy-model-total-to-connect-idle','js-timer-terminal','skip-function-record-guard','skip-contract-record-guard','skip-model-record-guard','skip-resource-record-guard','add-active-use-after-fence','release-active-use-on-unknown','dispatch-before-fence','repeat-provider-after-unknown','typed-value-before-validation','inline-overflow-to-resource','late-callback-overwrites-terminal','leak-private-marker'][i]);if(!keys(x,['schemaVersion','fixtureId','source','seeds','cases','mutants'])||x.schemaVersion!==1||x.fixtureId!=='FX-ITEM-05-005'||x.seeds.map(v=>v.seedId).join(',')!==seeds.join(',')||x.cases.map(v=>v.caseId).join(',')!==cases.join(',')||x.mutants.map(v=>v.mutantId).join(',')!==mutants.join(',')||new Set(cases).size!==60||new Set(mutants).size!==30)throw new Error('FIXTURE_SHAPE');const raw=JSON.stringify(x);if(/authorization|bearer|secret|credential|endpoint|header|promptBody|responseBody|callback|stack|rawOwner|rawKey|\\/Users\\//i.test(raw))throw new Error('SENSITIVE_FIXTURE');for(const s of x.seeds)for(const[k,v]of Object.entries(s))if(k.endsWith('Digest')||k.endsWith('Fingerprint'))if(!dig(v))throw new Error('SEED_DIGEST:'+s.seedId+':'+k)"]
```

3. Fixture semantic/closed-record validation：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const x=JSON.parse(readFileSync('packages/sdk/test/fixtures/item-05/function-run-v1.json','utf8')),keys=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===[...k].sort().join(','),dig=v=>typeof v==='string'&&/^sha256:[a-f0-9]{64}$/.test(v),seedIds=new Set(x.seeds.map(v=>v.seedId)),caseIds=new Set(x.cases.map(v=>v.caseId)),stages=new Set(['preparation_ready','run_reserved','builder_invocation_fenced','prompt_persisted','model_call_active','terminal','reconciliation_required']),calls=['operation','preparedInput','functionUse','inputContractUse','outputContractUse','builderRegistry','validatorRegistry','modelUse','builder','promptResource','modelInput','modelCall','provider','finalizer'];if(!keys(x.source,['preparationFixtureId','preparationFixtureSha256','modelResolutionUseFixtureId','modelResolutionUseFixtureSha256','modelInputFixtureId','modelInputFixtureSha256','operationContractSha256','resourceContractSha256','freezeContractSha256','modelCallContractSha256'])||!Object.entries(x.source).filter(([k])=>k.endsWith('Sha256')).every(([,v])=>dig(v)))throw new Error('SOURCE');for(const c of x.cases)if(!keys(c,['caseId','seedId','startStage','fault','expectedOutcome','expectedCode','expectedFinalStage','expectedCalls','expectedDigest'])||!seedIds.has(c.seedId)||!stages.has(c.startStage)||!stages.has(c.expectedFinalStage)||!(c.fault===null||c.fault===c.caseId)||!['handle','reject'].includes(c.expectedOutcome)||!keys(c.expectedCalls,calls)||!Object.values(c.expectedCalls).every(v=>Number.isInteger(v)&&v>=0&&v<=8)||c.expectedCalls.builder>1||c.expectedCalls.provider>1||!dig(c.expectedDigest))throw new Error('CASE:'+c.caseId);for(const m of x.mutants)if(!keys(m,['mutantId','mutation','expectedCaseIds','mustNotCall'])||m.mutation!==m.mutantId||!Array.isArray(m.expectedCaseIds)||m.expectedCaseIds.length<1||!m.expectedCaseIds.every(v=>caseIds.has(v))||!Array.isArray(m.mustNotCall)||!m.mustNotCall.every(v=>calls.includes(v))||new Set(m.mustNotCall).size!==m.mustNotCall.length)throw new Error('MUTANT:'+m.mutantId)"]
```

4. Focused Vitest：

```json
["node","node_modules/vitest/vitest.mjs","run","packages/sdk/test/item-05/run-function.test.ts","--pool=forks","--maxWorkers=1"]
```

5. Exact strict TypeScript：

```json
["node","node_modules/typescript/bin/tsc","--noEmit","--strict","--target","ES2024","--module","NodeNext","--moduleResolution","NodeNext","--lib","ES2024,DOM,DOM.Iterable","--types","node","--skipLibCheck","false","packages/sdk/src/function/domain/function-run.ts","packages/sdk/src/function/ports/run-function.ts","packages/sdk/src/function/application/run-function.ts","packages/sdk/test/item-05/run-function.test.ts"]
```

6. Architecture/source guard：

```json
["node","--input-type=module","--eval","import{readFileSync}from'node:fs';const fs=['packages/sdk/src/function/domain/function-run.ts','packages/sdk/src/function/ports/run-function.ts','packages/sdk/src/function/application/run-function.ts'],s=fs.map(p=>readFileSync(p,'utf8')).join('\\n');for(const[x,r]of[['node crypto',/node:crypto|createHash\\s*\\(/],['ambient time',/Date\\.now|performance\\.now|setTimeout|setInterval/],['dynamic effect',/\\beval\\s*\\(|new Function|\\bfetch\\s*\\(|import\\s*\\(/],['retained process state',/WeakMap|mutex|ledger|journal|terminal latch|latest/i],['generic bag',/Record\\s*<\\s*string\\s*,\\s*unknown\\s*>/],['raw repository',/OperationRepository|ResourceStore|AtomicStorePort|JournalStorePort|LeaseStorePort/],['unsafe cast',/\\bas any\\b|as unknown as/]])if(r.test(s))throw new Error('FORBIDDEN:'+x);const a=readFileSync(fs[2],'utf8');for(const q of ['prepareOrReplay','reserveAttempt','createOperation','resolvePurpose','JSON.stringify'])if(a.includes(q))throw new Error('FORBIDDEN_APPLICATION:'+q)"]
```

### 7.5 Acceptance matrix

| 类别 | 必须通过的exact oracle |
|---|---|
| Happy | inline/resource/semantic output；same Operation/Attempt/handle；result preimage/usage/validation exact |
| Negative | public shape、preparation、use/attachment/Model/input/options/guard/output按第5.3节first failure；downstream call0 |
| Boundary | keys/refs/timeouts/message/resource/result/usage counts在min/max与一位越界；no clamp/truncate |
| Idempotency | same key new/join/replay；different bytes conflict；builder/provider各≤1；stage subkey不复用 |
| Concurrency | single worker、detach/lease、delete/fence、cancel/fence、timeout/unknown有唯一winner |
| Crash | 每个stage response loss/restart；builder fence无prompt与dispatch unknown只reconcile；无callback/request replay |
| Security | private marker/body/secret/path/stack不进error/event/result/fixture；process capability不encode |
| Mutation | 第7.3节30 mutants全部被杀，literal preimage不由production helper生成 |

## 8. 失败与恢复

### 8.1 历史完整父 Action Definition of Done（仍 blocked）

- [ ] `DOD-01` `BLOCK-05-008-01`～`15`全部关闭；Plan/Contract/Behavior/README及affected upstream/downstream WO逐字段一致，设计状态`ready`。
- [ ] `DOD-02` 全部direct predecessors `ready / done`；第2.3节actual source pins齐全且reviewed，执行状态才可`ready`。
- [ ] `DOD-03` 五个conditional allowlist path是本任务全部产品diff；denylist、package/lock/config/generated/其他Item零写。
- [ ] `DOD-04` public input/result/error与Port types exact；source/test无cast、generic bag、第二owner或deep import。
- [ ] `DOD-05` same WO-007 Operation/Attempt全程复用；Operation/Attempt create count0，single handle/terminal owner。
- [ ] `DOD-06` builder invocation fence + prompt intent resource证明callback≤1与restart no-reinvoke；所有response-loss cases通过。
- [ ] `DOD-07` six-field timeout schema、Clock phase arbiter、cancel/late result/Promise drop真实；无ambient timer事实。
- [ ] `DOD-08` Function/Contract/Model/resource/credential/policy guards和Contract active-use在同一dispatch transaction；delete/purge/fence races no both-success。
- [ ] `DOD-09` existing Attempt ModelCall source证明fence后Provider≤1、unknown无retry、output/finalizer/usage/terminal crash recovery exact。
- [ ] `DOD-10` FX-005 closed 4 seeds/60 cases/30 mutants；独立preimage/state oracle、sensitive scan、mutation kill全部通过。
- [ ] `DOD-11` 第7.4节六条direct argv全部exit0；`node scripts/check-docs.mjs` exit0；focused no-index whitespace/diff只含allowlist。
- [ ] `DOD-12` public API/type review完成；breaking changes有explicit version/security review，WO-009/010/012/013 handoff accepted。

以上十二项只定义历史完整父 Action 的退出门，不是当前 correction 的混合 DoD，也不得因 correction 完成而勾选。

### 8.1.1 当前 detached snapshot correction Definition of Done

- [x] `CORR-DOD-01` 首个 `read.project` await-window caller-mutation 测试在旧实现真实红灯，再在修复后转绿；不是 source grep 或 Host 自拒绝。
- [x] `CORR-DOD-02` 校验完成即构造十九键 fresh closed frozen snapshot；七个 ExactRef 为 fresh frozen copies，其余 primitive 按值复制；await 后只把 snapshot 交给 Host。
- [x] `CORR-DOD-03` caller 在 pending 窗口修改 outer、nested ref 或 `body` 均不改变 durable 对账与 Host input；Host execute 恰好一次。
- [x] `CORR-DOD-04` extra / symbol / inherited / accessor / `origin` / `path` 等 canonical invalid 仍在 Function 层 fail closed，Host execute=0；不依赖 Host 二次拒绝。
- [x] `CORR-DOD-05` correction scoped diff 只含第 6.5 节六个 path；domain / Port / public API / stable error / Operation state / Effect / 三态零变化；无 wrapper、ledger、sink、新状态或新 WO。主 Session 的 roadmap accepted 投影不属于 writer allowlist。
- [x] `CORR-DOD-06` 第 7.0.1 节 focused、ITEM-03 Host regression、architecture、diff absolute gates 全部通过；strict TypeScript 相对 pre-correction HEAD 新增诊断为 `0`，六个 allowlist path 新增 docs 诊断为 `0`；全仓 strict/docs 未伪报 green；fresh scoped review Blocker/P1/P2=`0/0/0`。

### 8.2 Handoff content

当前 correction 完成实现时只报告：第 6.5 节实际 diff、红灯到绿灯、absolute gates、TypeScript/docs differential 结论、fresh review 与未决问题。下面七项只保留给未来历史完整父 Action，不得混入本 correction 的完成声明：

1. 五个allowlist文件及actual SHA；
2. six direct argv、docs与scoped check结果；
3. exact Operation/Attempt/fence/active-use/Resource/ModelCall source owner和真实transaction test位置；
4. fixture SHA、4/60/30 counts与mutation kill summary；
5. callback≤1、Provider≤1、unknown no replay、redaction结果；
6. public API report/compatibility review；
7. unresolved items（必须为`无`）。

不生成artifact/evidence/manifest目录，不修改package/lock，不把Mock结果表述成Host/network/crash证据。任一历史 blocker、source pin drift、transaction只由Memory/JS lock模拟、fixture expected来自production helper，均使历史父 Action 保持 `incomplete / blocked`。当前 correction 若需要第 6.5 节之外的文件，立即停止并回到 contract review，不能扩 allowlist。

### 8.3 Rollback与不可回滚事实

- Begin前失败无write可rollback。
- Run aggregate stage、builder fence、prompt resource/fact、dispatch fence、Provider request、output resource、usage receipt、terminal receipt均不可由ACT-008删除/覆盖/补偿。
- Pre-dispatch known failure只追加同aggregate terminal；不会删除preparation binding/input/frozen bundles。
- Prompt resource已commit但fact未commit由same deterministic ID recover；orphan cleanup只归ResultResource retention owner。
- Dispatch后output/result uncertain保持reconciliation与active-use guard；不得用wall-clock、process exit、lease expiry释放或标failed。
- Explicit retry创建new Operation；old Operation/Attempt/evidence immutable。Ordinary run不承担rollback/retry/reconcile mutation。

## 9. 开工顺序

当前 correction 按以下顺序执行：

1. 只改既有 `run-function.test.ts`，用 deferred `inspectProductFunctionPreparation` 制造 `read.project` await 窗口，修改 caller-owned execute，先确认旧实现红灯。
2. 只改 `run-function.ts`：十九键首次校验时完成 exact ref copies 与 closed frozen snapshot；后续 durable 对账和 `modelNetwork.execute` 只消费 snapshot。
3. 运行第 7.0.1 节 absolute + differential gates 与 exact allowlist diff；fresh scoped review Blocker/P1=`0/0` 后，才可把当前 correction 标 `done/accepted`。历史父 Action状态不变。

未来历史完整父 Action 仍按原顺序：source owners关闭第 0 节 blockers → reviewer逐 symbol 核对第 3～5 节 → 全关后重新冻结 source pins、allowlist 和第 7.4 节 gates → 实现完整 run/output 链。不得借当前页首 `ready/ready` 提前执行该历史顺序。

# ITEM-13 Authorized Root、File、Command 与 Script Host Behavior

| Behavior ID | 场景 | Oracle |
|---|---|---|
| BEH-ITEM-13-001 | valid root/Policy/lease/Effect/fence/checkpoint/secret-scan decision读改测 | 每touch Host reassert；patch atomic；command bounded receipt；refs opaque且关联完整 |
| BEH-ITEM-13-002 | absolute/`..`/NUL/device/outside symlink/hard-deny executable/free-form或产品 Command DTO/`-e` script | file/process/script dispatch=0；stable policy/validation error；invalid patch不创建Effect |
| BEH-ITEM-13-003 | queued mutation cancel、command/script timeout/cancel | queued item移除write=0；process tree终止；known no-effect→failed，unknown→reconcile |
| BEH-ITEM-13-004 | repeated patch/execution key + same input；same key changed input | terminal原receipt/fingerprint不变；异input conflict；write/process count不增 |
| BEH-ITEM-13-005 | replace/fence/process/receipt kill windows | replace前旧file；replace后按journal+fingerprint对账；unknown不重写/重跑；checkpoint 或 secret-scan decision failure write=0 |
| BEH-ITEM-13-006 | same canonical path mutations并发、different path并发 | same path FIFO且后项复验fingerprint；different可并行；不宣称cross-file atomic |
| BEH-ITEM-13-007 | path/env/argv/output含secret | event/error/audit只opaque ref/basename/class/size/resource；absolute path/env/raw sensitive argv泄漏0 |
| BEH-ITEM-13-008 | Policy后target rename/symlink swap | execution canonicalization/assert拒绝；old PolicyReceipt不可绕过；actual I/O count=0 |
| BEH-ITEM-13-009 | queue holder crash/lease expiry | unstarted可reclaim；started无receipt→reconcile；后续queue可进展且无duplicate write |
| BEH-ITEM-13-010 | Git/LSP adapter未装配 | `CAPABILITY_UNAVAILABLE`；不fallback command/full-disk scan；process/read count=0 |
| BEH-ITEM-13-011 | Opaque native file source stream | 128MiB file、512MiB/Host cap越界、grant revoke、identity replacement、device/sensitive source、cancel与每chunk/receipt crash | Host只把bounded chunks直送opaque staging sink；JS/IPC bytes/path=0；越界/漂移在publish前拒绝；cancel/partial/unknown有receipt且不自动重读；ITEM-13从不publish resource |

## ScriptTool behavior (T-16)

- Valid：source resource fingerprint/MIME/size验证→private temp file→allowlisted interpreter exact fingerprint→`tempFile + argv`；stdout/stderr resource-bound，temp path不公开。
- Invalid source、unsupported interpreter、`-e/-c`、stdin code、dynamic path、timeout/output overflow在dispatch前或受控execution内产生精确error；不得切到shell。
- Script默认Effect=`unknown`、network denied。任何declared output少一个matching checkpoint，整次script dispatch=0；执行后发现undeclared mutation时receipt failed/reconcile并触发security audit，不能把改动当成功。
- Temp cleanup失败仅记录Host-private diagnostic ref；不能在public error泄漏path，也不能把workspace file删除作为cleanup补偿。

## Checkpoint and non-rollbackable rules

Checkpoint create/ready/scope/fingerprint验证是file mutation dispatch前硬门；missing/stale/mismatch均无写。Atomic replace完成后checkpoint可用于后续rewind，但command/network/external process effects永不由checkpoint回滚。Command/script unknown属于不可回滚fact，由ITEM-10 reconcile。

Secret scan 是另一个独立硬门：ITEM-13 只消费 ITEM-24 owner 的 exact decision receipt，不自行实现或缓存扫描器。Receipt 必须绑定当前 proposal/content fingerprint、Runtime-derived owner 与 policy version；missing、blocked、expired、stale 或 fingerprint drift 均在 dispatch fence 前拒绝且 write count=0。Warning 是否可继续由 ITEM-24 policy 归一为明确 allow/block decision，Host 不解释自由文本。

任何实现引入public filesystem/process API、builtin adapter、shell/eval、把checkpoint改为可选、JS path authority、automatic unknown replay或隐藏partial multi-file success，必须停止并进入`contract_review`。
